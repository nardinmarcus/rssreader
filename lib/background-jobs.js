const { createAiInputPreparation, plainText, entryPlainText } = require('./ai-input-preparation');
const fetcher = require('./fetcher');
const deepseek = require('./deepseek');
const sourceDiscovery = require('./source-discovery');
const store = require('./store');

const TITLE_TRANSLATION_LIMIT = parseInt(process.env.TITLE_TRANSLATION_LIMIT || '80', 10);
const CREATION_AUTHOR = String(process.env.ADMIN_NAME || '大月 Namoo').trim() || '大月 Namoo';
const FETCH_SOURCE_CONCURRENCY = Math.max(1, Math.min(8, parseInt(process.env.FETCH_SOURCE_CONCURRENCY || '6', 10) || 6));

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

function sourceIdsFrom(value) {
  const raw = Array.isArray(value) || value instanceof Set ? Array.from(value) : [];
  const ids = raw.map(id => String(id || '').trim()).filter(Boolean);
  return ids.length ? ids : fetcher.getEnabledSourceIds();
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

  if (kind === 'title-translation') {
    const sourceIds = sourceIdsFrom(job.sourceIds);
    let translated = 0;
    try {
      translated = await translateMissingTitles(sourceIds.length ? Math.min(TITLE_TRANSLATION_LIMIT, sourceIds.length * 20) : TITLE_TRANSLATION_LIMIT, sourceIds);
    } catch (error) {
      console.warn('AI post-process title translation skipped:', error.message || error);
    }
    fetcher.flushDisk();
    return { kind, sourceIds, translated, startedAt, finishedAt: Date.now() };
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

  fetcher.flushDisk();
  return {
    kind,
    sourceId,
    refresh,
    translated,
    periodical,
    startedAt,
    finishedAt: Date.now(),
  };
}

module.exports = {
  plainText,
  entryPlainText,
  prepareEntryForAiAsset,
  translateMissingTitles,
  translateSubmittedTitle,
  queueSubmittedContentTranslation,
  runRefreshJob,
};
