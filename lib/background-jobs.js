const { createAiInputPreparation, plainText, entryPlainText } = require('./ai-input-preparation');
const fetcher = require('./fetcher');
const deepseek = require('./deepseek');
const sourceDiscovery = require('./source-discovery');
const store = require('./store');

const TITLE_TRANSLATION_LIMIT = parseInt(process.env.TITLE_TRANSLATION_LIMIT || '80', 10);
const CREATION_AUTHOR = String(process.env.ADMIN_NAME || '大月 Namoo').trim() || '大月 Namoo';
const AUTO_REWRITE_SOURCE_IDS = new Set(String(process.env.AUTO_REWRITE_SOURCE_IDS || '')
  .split(',')
  .map(id => id.trim())
  .filter(Boolean));
const AUTO_REWRITE_LIMIT_PER_SOURCE = parseInt(process.env.AUTO_REWRITE_LIMIT_PER_SOURCE || '3', 10);
const AUTO_REWRITE_LIMIT_BY_SOURCE = {
  hackernews: parseInt(process.env.AUTO_REWRITE_LIMIT_HACKERNEWS || '10', 10),
};
const FETCH_SOURCE_CONCURRENCY = Math.max(1, Math.min(8, parseInt(process.env.FETCH_SOURCE_CONCURRENCY || '6', 10) || 6));

function autoRewriteLimitForSource(sourceId) {
  const override = AUTO_REWRITE_LIMIT_BY_SOURCE[sourceId];
  if (Number.isFinite(override) && override > 0) return override;
  return Number.isFinite(AUTO_REWRITE_LIMIT_PER_SOURCE) && AUTO_REWRITE_LIMIT_PER_SOURCE > 0
    ? AUTO_REWRITE_LIMIT_PER_SOURCE
    : Infinity;
}

function autoRewriteEligible(entry) {
  if (!entry || entry.autoAiExcludedAt) return false;
  const isWechat = String(entry.platformIdentity || '').startsWith('wechat:');
  return !isWechat || entry.contentScope === 'feed-body';
}

function autoRewriteSkipReason(entry) {
  if (!entry) return 'entry missing';
  const text = entryPlainText(entry);
  if (entry.sourceId === 'hackernews') {
    const content = String(entry.content || '');
    const hasHnContext = /class=["']hn-original-article["']|讨论摘录|作者回复|提交正文/i.test(content);
    if (!hasHnContext && text.length < 600) return 'Hacker News 内容还只有元信息，跳过自动生成创作草稿';
  }
  if (text.length < 80) return '正文太短，无法自动生成创作草稿';
  return '';
}

function isUnregisteredWechatCatalogSource(sourceId) {
  const source = fetcher.getSourceById(sourceId);
  return Boolean(source
    && sourceDiscovery.wechatCatalogKeyForSource(source)
    && !store.getSourceIngestionBySourceId(source.id));
}

function filterAutomaticAiEntries(entries = []) {
  const sourceEligibility = new Map();
  return entries.filter(entry => {
    const sourceId = String(entry && entry.sourceId || '').trim();
    if (!sourceId) return true;
    if (!sourceEligibility.has(sourceId)) {
      sourceEligibility.set(sourceId, !isUnregisteredWechatCatalogSource(sourceId));
    }
    return sourceEligibility.get(sourceId);
  });
}

const prepareEntryForAiAsset = createAiInputPreparation({
  fetcher,
  intent: 'background',
});

async function translateMissingTitles(limit = TITLE_TRANSLATION_LIMIT, sourceIds = []) {
  if (!deepseek.getConfig().configured) return 0;
  const sourceSet = new Set((sourceIds || []).map(id => String(id || '').trim()).filter(Boolean));
  const entries = filterAutomaticAiEntries(fetcher.getEntries({
    limit: 1000,
    includeContent: false,
    includeAssetSummaries: false,
    includeStats: false,
    excludeAutoAi: true,
    excludeUnregisteredWechatCatalogSources: true,
  }))
    .filter(entry => !sourceSet.size || sourceSet.has(entry.sourceId))
    .filter(entry => !entry.autoAiExcludedAt)
    .filter(entry => deepseek.isLikelyEnglish(entry.title) && !entry.titleZh)
    .slice(0, limit);
  let translated = 0;
  for (let i = 0; i < entries.length; i += 20) {
    const result = await deepseek.translateTitleBatch(entries.slice(i, i + 20), { author: 'system' });
    translated += result.translations.length;
  }
  return translated;
}

async function translateSubmittedTitle(entry) {
  if (!entry || !entry.id || !deepseek.getConfig().configured || !deepseek.isLikelyEnglish(entry.title)) return null;
  try {
    const result = await deepseek.translateTitleBatch([entry], { author: 'system' });
    return result.translations && result.translations[0] ? result.translations[0] : null;
  } catch (error) {
    console.warn(`Submit link title translation skipped for ${entry.id}:`, error.message || error);
    return null;
  }
}

function queueSubmittedContentTranslation(entry) {
  if (!entry || !entry.id || !deepseek.getConfig().configured) return;
  if (!deepseek.isLikelyEnglish(`${entry.title || ''}\n${plainText(entry.content || entry.summary || '').slice(0, 2000)}`)) return;
  setTimeout(async () => {
    try {
      const latest = fetcher.getEntryById(entry.id) || entry;
      await deepseek.translateEntry(latest, {
        author: CREATION_AUTHOR,
        temperature: 0.15,
        maxTokens: 6000,
      });
      console.log(`Submitted link translated: ${entry.id}`);
    } catch (error) {
      console.warn(`Submit link content translation skipped for ${entry.id}:`, error.message || error);
    }
  }, 0);
}

function normalizeRewriteEntries(entries = []) {
  const byId = new Map();
  for (const item of entries || []) {
    const entry = typeof item === 'string'
      ? fetcher.getEntryById(item)
      : (item && item.id ? item : null);
    if (entry && entry.id) byId.set(entry.id, entry);
  }
  return Array.from(byId.values());
}

async function autoRewriteEntries(entries = [], { skipped = 'no changed entries' } = {}) {
  const normalized = normalizeRewriteEntries(entries);
  const targets = filterAutomaticAiEntries(normalized.filter(autoRewriteEligible));
  const skippedEntries = 0;
  if (!targets.length) {
    return {
      rewritten: 0,
      cached: 0,
      failed: [],
      changed: 0,
      skipped: skippedEntries ? 'no rewrite-eligible entries' : skipped,
      skippedEntries,
    };
  }
  const config = deepseek.getConfig({ task: 'rewrite' });
  if (!config.configured) return { rewritten: 0, cached: 0, failed: [], changed: targets.length, skipped: 'AI not configured', skippedEntries };
  let rewritten = 0;
  let cached = 0;
  const failed = [];
  const skippedItems = [];
  for (const entry of targets) {
    const prepared = await prepareEntryForAiAsset(entry, 'Auto rewrite');
    const targetEntry = prepared.entry || entry;
    const skipReason = autoRewriteSkipReason(targetEntry);
    if (skipReason) {
      skippedItems.push({ entryId: entry.id, title: entry.title, reason: skipReason });
      continue;
    }
    const existing = store.getRewrite(targetEntry.id);
    if (existing && existing.contentHash === deepseek.rewriteContentHash(targetEntry)) {
      cached++;
      continue;
    }
    try {
      const result = await deepseek.rewriteEntry(targetEntry, {
        author: CREATION_AUTHOR,
        temperature: config.temperature,
        maxTokens: Math.max(config.maxTokens, 7000),
      });
      if (result.cached) cached++;
      else rewritten++;
    } catch (error) {
      failed.push({
        entryId: entry.id,
        title: entry.title,
        error: String(error.message || error).slice(0, 200),
      });
    }
  }
  return { rewritten, cached, failed, changed: targets.length, skippedEntries: skippedEntries + skippedItems.length, skipped: skippedItems };
}

async function autoRewriteSources(sourceIds = AUTO_REWRITE_SOURCE_IDS) {
  const ids = sourceIds instanceof Set ? sourceIds : new Set(sourceIds);
  if (!ids.size) return { rewritten: 0, cached: 0, failed: [], skipped: 'no sources configured' };
  const eligibleSourceIds = Array.from(ids)
    .map(id => String(id || '').trim())
    .filter(id => id && !isUnregisteredWechatCatalogSource(id));
  if (!eligibleSourceIds.length) {
    return { rewritten: 0, cached: 0, failed: [], changed: 0, skipped: 'no eligible sources', skippedEntries: 0 };
  }

  const entries = [];
  for (const sourceId of eligibleSourceIds) {
    const limit = autoRewriteLimitForSource(sourceId);
    entries.push(...fetcher.getEntries({
      sourceId,
      limit,
      includeAssetSummaries: false,
      includeStats: false,
      excludeAutoAi: true,
      excludeUnverifiedWechatAutoAi: true,
    }).filter(autoRewriteEligible));
  }
  return autoRewriteEntries(entries, { skipped: 'no matching entries' });
}

function autoRewriteSourceIds(value) {
  const raw = Array.isArray(value) || value instanceof Set ? Array.from(value) : [];
  const ids = raw.map(id => String(id || '').trim()).filter(Boolean);
  if (ids.length) return ids;
  return AUTO_REWRITE_SOURCE_IDS.size ? [...AUTO_REWRITE_SOURCE_IDS] : fetcher.getEnabledSourceIds();
}

function refreshSucceeded(refresh) {
  if (!refresh || typeof refresh !== 'object') return false;
  if (refresh.all === true) return true;
  if (Number(refresh.okCount) > 0) return true;
  return refresh.status === 'ok';
}

function compactPeriodicalResult(result) {
  if (!result || typeof result !== 'object') return result;
  const job = result.job && typeof result.job === 'object'
    ? { id: result.job.id, status: result.job.status }
    : null;
  return {
    action: result.action,
    job,
  };
}

async function refreshSource(source, changedEntries) {
  let result;
  try {
    result = await fetcher.fetchSource(source);
  } catch (error) {
    result = fetcher.recordSourceFailure(source, error) || {
      status: 'error', error: String(error.message || error).slice(0, 200),
    };
  }
  const changes = Array.isArray(result.changedEntries) ? result.changedEntries : [];
  changedEntries.push(...changes);
  return {
    sourceId: source.id,
    status: result.status,
    error: result.error || null,
    entryCount: result.entries?.length || 0,
    changedEntryCount: changes.length,
  };
}

async function runRefreshJob(job = {}, hooks = {}) {
  fetcher.loadDisk();
  const kind = String(job.kind || 'refresh').trim();
  const startedAt = Date.now();

  if (kind === 'auto-rewrite') {
    const sourceIds = autoRewriteSourceIds(job.sourceIds);
    let translated = 0;
    try {
      translated = await translateMissingTitles(sourceIds.length ? Math.min(TITLE_TRANSLATION_LIMIT, sourceIds.length * 20) : TITLE_TRANSLATION_LIMIT, sourceIds);
    } catch (error) {
      console.warn('AI post-process title translation skipped:', error.message || error);
    }
    if (hooks.onAutoRewriteStart) hooks.onAutoRewriteStart(sourceIds);
    const autoRewrite = await autoRewriteSources(sourceIds);
    if (hooks.onAutoRewriteDone) hooks.onAutoRewriteDone(autoRewrite);
    fetcher.flushDisk();
    return { kind, sourceIds, translated, autoRewrite, startedAt, finishedAt: Date.now() };
  }

  if (kind !== 'refresh') {
    const err = new Error(`Unknown background job kind: ${kind}`);
    err.statusCode = 400;
    throw err;
  }

  const sourceId = String(job.sourceId || '').trim();
  const sourceIds = Array.isArray(job.sourceIds)
    ? job.sourceIds.map(id => String(id || '').trim()).filter(Boolean)
    : [];
  let changedEntries = [];
  let refresh;
  if (sourceId) {
    const source = fetcher.getSourceById(sourceId);
    if (!source) {
      const err = new Error('source not found');
      err.statusCode = 404;
      throw err;
    }
    if (hooks.onProgress) hooks.onProgress(0, 1, source.id);
    refresh = await refreshSource(source, changedEntries);
    if (hooks.onProgress) hooks.onProgress(1, 1, source.id);
  } else if (sourceIds.length) {
    const refreshed = new Array(sourceIds.length);
    if (hooks.onProgress) hooks.onProgress(0, sourceIds.length, '');
    let done = 0;
    let next = 0;
    async function worker() {
      while (next < sourceIds.length) {
        const index = next++;
        const id = sourceIds[index];
        const source = fetcher.getSourceById(id);
        // Resolve preferences at dispatch, not when the batch was queued.
        if (source?.enabled && !source.manual) {
          refreshed[index] = await refreshSource(source, changedEntries);
        }
        done++;
        if (hooks.onProgress) hooks.onProgress(done, sourceIds.length, id);
      }
    }
    await Promise.all(Array.from({ length: Math.min(FETCH_SOURCE_CONCURRENCY, sourceIds.length) }, worker));
    const completed = refreshed.filter(Boolean);
    const okCount = completed.filter(item => item.status === 'ok').length;
    const staleCount = completed.filter(item => item.status === 'stale').length;
    const errorCount = completed.filter(item => item.status === 'error').length;
    const nonOkCount = completed.length - okCount;
    const status = okCount
      ? (nonOkCount ? 'partial' : 'ok')
      : (staleCount ? 'stale' : (errorCount ? 'error' : 'skipped'));
    refresh = {
      sourceIds,
      refreshed: completed,
      status,
      error: nonOkCount ? `${nonOkCount}/${completed.length} 个信息源未成功刷新` : null,
      okCount,
      staleCount,
      errorCount,
      entryCount: completed.reduce((sum, item) => sum + (Number(item.entryCount) || 0), 0),
    };
  } else {
    const result = await fetcher.refreshAll((...args) => hooks.onProgress?.(...args));
    changedEntries = result?.changedEntries || [];
    refresh = { all: true };
  }

  if (!sourceId) {
    refresh.changedEntryCount = changedEntries.length;
    refresh.changedSourceIds = [...new Set(changedEntries.map(entry => entry?.sourceId).filter(Boolean))];
  }
  refresh.changedEntryIds = changedEntries.map(entry => entry?.id).filter(Boolean);
  const periodical = refreshSucceeded(refresh)
    ? compactPeriodicalResult(store.periodicals.syncOpenDaily({ now: Date.now(), trigger: 'rss-refresh' }))
    : null;

  if (job.fetchOnly) {
    fetcher.flushDisk();
    if (hooks.onFetchDone) hooks.onFetchDone(refresh, periodical);
    return {
      kind,
      sourceId,
      sourceIds,
      refresh,
      translated: 0,
      autoRewrite: { rewritten: 0, cached: 0, failed: [], changed: 0, skipped: 'fetch only' },
      fetchOnly: true,
      periodical,
      startedAt,
      finishedAt: Date.now(),
    };
  }

  if (hooks.onFetchDone) hooks.onFetchDone({ ...refresh }, periodical);

  if (sourceId && isUnregisteredWechatCatalogSource(sourceId)) {
    fetcher.flushDisk();
    return {
      kind,
      sourceId,
      refresh,
      translated: 0,
      autoRewrite: {
        rewritten: 0,
        cached: 0,
        failed: [],
        changed: 0,
        skipped: 'catalog-key activation required',
        skippedEntries: 0,
      },
      periodical,
      startedAt,
      finishedAt: Date.now(),
    };
  }

  let translated = 0;
  try {
    translated = await translateMissingTitles(sourceId ? 20 : TITLE_TRANSLATION_LIMIT, sourceId ? [sourceId] : sourceIds);
  } catch (error) {
    refresh.titleTranslationError = String(error.message || error).slice(0, 200);
  }

  let autoRewrite = null;
  if (sourceId || changedEntries.length) {
    const targets = sourceId ? [sourceId] : refresh.changedSourceIds;
    if (hooks.onAutoRewriteStart) hooks.onAutoRewriteStart(targets);
    autoRewrite = sourceId ? await autoRewriteSources(targets) : await autoRewriteEntries(changedEntries);
    if (hooks.onAutoRewriteDone) hooks.onAutoRewriteDone(autoRewrite);
  } else {
    autoRewrite = { rewritten: 0, cached: 0, failed: [], changed: 0, skipped: 'no changed entries' };
  }

  fetcher.flushDisk();
  return {
    kind,
    sourceId,
    refresh,
    translated,
    autoRewrite,
    periodical,
    startedAt,
    finishedAt: Date.now(),
  };
}

module.exports = {
  AUTO_REWRITE_SOURCE_IDS,
  autoRewriteSourceIds,
  plainText,
  entryPlainText,
  prepareEntryForAiAsset,
  translateMissingTitles,
  translateSubmittedTitle,
  queueSubmittedContentTranslation,
  autoRewriteSources,
  runRefreshJob,
};
