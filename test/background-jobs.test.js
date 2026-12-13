const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'namoo-reader-background-test-'));
process.env.NAMOO_READER_DATA_DIR = testDataDir;

const fetcher = require('../lib/fetcher');
const deepseek = require('../lib/deepseek');
const store = require('../lib/store');
const jobs = require('../lib/background-jobs');

after(() => fs.rmSync(testDataDir, { recursive: true, force: true }));

function stub(object, replacements) {
  const originals = {};
  for (const [key, value] of Object.entries(replacements)) {
    originals[key] = object[key];
    object[key] = value;
  }
  return () => Object.assign(object, originals);
}

test('source batches refresh concurrently, persist failures, and flush after completion', async () => {
  let active = 0;
  let maxActive = 0;
  let completed = 0;
  let flushedAt = -1;
  const recordedFailures = [];
  const restore = stub(fetcher, {
    loadDisk: () => {},
    flushDisk: () => { flushedAt = completed; },
    getSourceById: id => ({ id, enabled: true, manual: false }),
    isEnabled: () => true,
    recordSourceFailure: (source, error) => {
      recordedFailures.push({ sourceId: source.id, error: error.message });
      return { status: 'error', error: error.message, entries: [], changedEntries: [] };
    },
    fetchSource: async source => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 15));
      active -= 1;
      completed += 1;
      if (source.id === 'two') throw new Error('one source failed unexpectedly');
      return { status: 'ok', entries: [{ id: source.id }], changedEntries: [] };
    },
  });
  try {
    const result = await jobs.runRefreshJob({
      kind: 'refresh',
      sourceIds: ['one', 'two', 'three'],
      fetchOnly: true,
    });
    assert.ok(maxActive > 1, `expected concurrent refreshes, saw ${maxActive}`);
    assert.equal(result.refresh.entryCount, 2);
    assert.equal(result.refresh.refreshed.find(item => item.sourceId === 'two').status, 'error');
    assert.equal(result.refresh.status, 'partial');
    assert.equal(result.refresh.okCount, 2);
    assert.equal(result.refresh.errorCount, 1);
    assert.deepEqual(recordedFailures, [{ sourceId: 'two', error: 'one source failed unexpectedly' }]);
    assert.equal(flushedAt, 3);
  } finally {
    restore();
  }
});

test('targeted refreshes honor explicit selection while batches skip ineligible sources and report progress', async () => {
  const fetched = [];
  const progress = [];
  const restore = stub(fetcher, {
    loadDisk() {},
    flushDisk() {},
    getSourceById: id => id === 'missing' ? null : { id, enabled: id !== 'disabled', manual: id === 'manual' },
    isEnabled: source => source.enabled,
    async fetchSource({ id }) {
      fetched.push(id);
      return { status: 'ok', entries: [{}], changedEntries: [{ id: `entry-${id}`, sourceId: id, content: 'body' }] };
    },
  });
  const restorePeriodicals = stub(store.periodicals, { syncOpenDaily: () => null });
  try {
    const sourceIds = ['missing', 'disabled', 'manual', 'active'];
    const hooks = { onProgress: (done, total, id) => progress.push([done, total, id]) };
    const batch = await jobs.runRefreshJob({ sourceIds, fetchOnly: true }, hooks);
    assert.deepEqual(fetched, ['active']);
    assert.deepEqual(progress, [[0, 4, ''], ...sourceIds.map((id, i) => [i + 1, 4, id])]);
    assert.deepEqual(batch.refresh.changedSourceIds, ['active']);
    assert.deepEqual(batch.refresh.changedEntryIds, ['entry-active']);
    assert.equal('changedEntries' in batch.refresh, false);
    for (const sourceId of ['disabled', 'manual', 'active']) {
      progress.length = 0;
      const single = await jobs.runRefreshJob({ sourceId, fetchOnly: true }, hooks);
      assert.deepEqual(progress, [[0, 1, sourceId], [1, 1, sourceId]]);
      assert.deepEqual(single.refresh, {
        sourceId, status: 'ok', error: null, entryCount: 1, changedEntryCount: 1,
        changedEntryIds: [`entry-${sourceId}`],
      });
    }
    await assert.rejects(jobs.runRefreshJob({ sourceId: 'missing', fetchOnly: true }), { statusCode: 404 });
  } finally {
    restorePeriodicals();
    restore();
  }
});

test('single-source jobs persist unexpected fetch failures instead of crashing', async () => {
  let flushed = false;
  const restore = stub(fetcher, {
    loadDisk: () => {},
    flushDisk: () => { flushed = true; },
    getSourceById: id => ({ id, enabled: true, manual: false }),
    fetchSource: async () => { throw new Error('unexpected transport failure'); },
    recordSourceFailure: (source, error) => ({
      status: 'error',
      error: `${source.id}: ${error.message}`,
      entries: [],
      changedEntries: [],
    }),
  });
  try {
    const result = await jobs.runRefreshJob({
      kind: 'refresh',
      sourceId: 'one',
      fetchOnly: true,
    });
    assert.equal(result.refresh.status, 'error');
    assert.match(result.refresh.error, /unexpected transport failure/);
    assert.equal(flushed, true);
  } finally {
    restore();
  }
});

test('each successful RSS refresh durably coalesces an open-daily build while failed refreshes do not', async () => {
  const syncCalls = [];
  let shouldFail = false;
  const restoreFetcher = stub(fetcher, {
    loadDisk: () => {},
    flushDisk: () => {},
    getSourceById: id => ({ id, enabled: true, manual: false }),
    fetchSource: async () => {
      if (shouldFail) throw new Error('upstream unavailable');
      return { status: 'ok', entries: [], changedEntries: [] };
    },
    recordSourceFailure: () => ({
      status: 'error',
      error: 'upstream unavailable',
      entries: [],
      changedEntries: [],
    }),
  });
  const restorePeriodicals = stub(store.periodicals, {
    syncOpenDaily(input) {
      syncCalls.push(input);
      return {
        action: 'queued',
        sourceInputHash: 'sensitive-source-input-hash',
        inputHash: 'sensitive-input-hash',
        job: {
          id: 'periodical-job-safe',
          status: 'queued',
          leaseToken: 'sensitive-lease-token',
        },
      };
    },
  });
  try {
    const success = await jobs.runRefreshJob({
      kind: 'refresh',
      sourceId: 'one',
      fetchOnly: true,
    });
    assert.equal(syncCalls.length, 1);
    assert.equal(syncCalls[0].trigger, 'rss-refresh');
    assert.equal(Number.isFinite(syncCalls[0].now), true);
    assert.deepEqual(success.periodical, {
      action: 'queued',
      job: { id: 'periodical-job-safe', status: 'queued' },
    });

    shouldFail = true;
    const failed = await jobs.runRefreshJob({
      kind: 'refresh',
      sourceId: 'one',
      fetchOnly: true,
    });
    assert.equal(failed.refresh.status, 'error');
    assert.equal(syncCalls.length, 1);
    assert.equal(failed.periodical, null);
  } finally {
    restorePeriodicals();
    restoreFetcher();
  }
});

test('short Product Hunt official context never falls back to an RSS rewrite source', async () => {
  const restore = stub(fetcher, {
    fetchProductHuntOfficialContext: async () => ({
      title: 'Tiny page',
      summary: 'Too short',
      content: '<p>Thin</p>',
    }),
    fetchEntryOriginal: async () => {
      throw new Error('RSS fallback should not run');
    },
  });
  try {
    const entry = {
      id: 'producthunt-test',
      sourceId: 'producthunt',
      title: 'Test launch',
      link: 'https://www.producthunt.com/posts/test',
      summary: 'RSS teaser',
      content: '<p>RSS teaser</p>',
    };
    const prepared = await jobs.prepareEntryForAiAsset(entry, 'Test rewrite');
    assert.equal(prepared.entry, entry);
    assert.equal(prepared.officialSiteFetched, false);
    assert.match(prepared.error, /官网正文不足/);
  } finally {
    restore();
  }
});

test('title translation candidates skip article bodies, asset summaries, and stats', async () => {
  let requestedOptions = null;
  const restoreFetcher = stub(fetcher, {
    getEntries: options => {
      requestedOptions = options;
      return [{ id: 'english-title', sourceId: 'one', title: 'An English title', titleZh: null }];
    },
  });
  const restoreDeepseek = stub(deepseek, {
    getConfig: () => ({ configured: true }),
    isLikelyEnglish: () => true,
    translateTitleBatch: async () => ({ translations: [] }),
  });
  try {
    await jobs.translateMissingTitles(1, ['one']);
    assert.deepEqual(requestedOptions, {
      limit: 1000,
      includeContent: false,
      includeAssetSummaries: false,
      includeStats: false,
      excludeAutoAi: true,
      excludeUnregisteredWechatCatalogSources: true,
    });
  } finally {
    restoreDeepseek();
    restoreFetcher();
  }
});

test('auto rewrite candidates keep article bodies but skip list-only metadata', async () => {
  let requestedOptions = null;
  const candidate = {
    id: 'rewrite-candidate',
    sourceId: 'one',
    title: 'Rewrite candidate',
    content: '<p>Enough source content for a rewrite candidate.</p>',
  };
  const restoreFetcher = stub(fetcher, {
    getEntries: options => {
      requestedOptions = options;
      return [candidate];
    },
    getEntryById: () => { throw new Error('existing candidate objects must not be reloaded'); },
  });
  const restoreDeepseek = stub(deepseek, { getConfig: () => ({ configured: false }) });
  try {
    const result = await jobs.autoRewriteSources(new Set(['one']));
    assert.equal(requestedOptions.sourceId, 'one');
    assert.notEqual(requestedOptions.includeContent, false);
    assert.equal(requestedOptions.includeAssetSummaries, false);
    assert.equal(requestedOptions.includeStats, false);
    assert.equal(result.changed, 1);
    assert.equal(result.skipped, 'AI not configured');
  } finally {
    restoreDeepseek();
    restoreFetcher();
  }
});

test('non-fetch-only stale refresh never auto-processes eligible legacy catalog WeChat entries', async () => {
  const sourceId = 'legacy-unregistered-wechat-refresh';
  const legacyTitle = 'An eligible legacy WeChat title without a cutoff';
  const calls = [];
  const source = {
    id: sourceId,
    enabled: true,
    manual: false,
    feeds: ['https://wechat2rss.bestblogs.dev/feed/abcdef123456.xml'],
    fallbackFeeds: [],
  };
  const candidate = {
    id: 'legacy-eligible-feed-body',
    sourceId,
    title: legacyTitle,
    titleZh: null,
    link: 'https://mp.weixin.qq.com/s?__biz=MzA1&mid=12345&idx=1&sn=eligible',
    summary: 'English teaser',
    content: `<p>${'Eligible feed-body content is long enough for automatic rewriting. '.repeat(12)}</p>`,
    platformIdentity: 'wechat:MzA1:12345:1',
    contentScope: 'feed-body',
    autoAiExcludedAt: null,
  };
  const restoreFetcher = stub(fetcher, {
    loadDisk: () => {},
    flushDisk: () => {},
    getSourceById: id => id === sourceId ? source : null,
    fetchSource: async () => ({ status: 'stale', error: 'catalog activation required', entries: [candidate], changedEntries: [] }),
    getEntries: () => [candidate],
  });
  const restoreDeepseek = stub(deepseek, {
    getConfig: () => ({
      configured: true,
      apiKey: 'fixture-only',
      provider: 'openai-compatible',
      providerTitle: 'Fixture AI',
      providerType: 'openai_compatible',
      baseUrl: 'https://mock.example/v1',
      model: 'fixture-model',
      temperature: 0,
      maxTokens: 1000,
    }),
    isLikelyEnglish: () => true,
    translateTitleBatch: async entries => {
      calls.push({ kind: 'title', entryIds: entries.map(entry => entry.id) });
      return { translations: [] };
    },
    rewriteEntry: async entry => {
      calls.push({ kind: 'rewrite', entryId: entry.id });
      return { cached: false };
    },
  });
  const restoreStore = stub(store, { getRewrite: () => null });
  try {
    assert.equal(store.getSourceIngestionBySourceId(sourceId), null,
      'the source has a recognized canonical catalog URL but no verified enrollment');
    const result = await jobs.runRefreshJob({ kind: 'refresh', sourceId });
    assert.equal(result.refresh.status, 'stale');
    assert.deepEqual(calls, [],
      `a stale unregistered catalog source must not trigger title/rewrite AI; attempted=${JSON.stringify(calls)}`);
    assert.equal(result.translated, 0);
    assert.equal(result.autoRewrite.changed, 0);
  } finally {
    restoreStore();
    restoreDeepseek();
    restoreFetcher();
  }
});
