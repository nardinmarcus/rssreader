const Parser = require('rss-parser');
const cheerio = require('cheerio');
const crypto = require('crypto');
const dns = require('dns').promises;
const fs = require('fs');
const iconv = require('iconv-lite');
const net = require('net');
const path = require('path');
const { TextDecoder } = require('util');
const { Agent } = require('undici');
const { SOURCES, RSSHUB_INSTANCES } = require('./sources');
const {
  assertEditorialPriority,
  mergeSourcesWithPreferences,
  moveSourceInOrder,
  moveSourceWithinCategory,
  normalizeLabels,
} = require('./source-preferences');
const documentPipeline = require('./document-pipeline');
const sourceDiscovery = require('./source-discovery');
const {
  verifyRegisteredFeed,
  computePodcastScopeStatus,
} = require('./source-ingestion');
const { SOURCE_HISTORY_SORT } = require('./source-history');
const store = require('./store');

const DATA_DIR = process.env.NAMOO_READER_DATA_DIR
  ? path.resolve(process.env.NAMOO_READER_DATA_DIR)
  : path.join(__dirname, '..', 'data');
const CACHE_FILE = path.join(DATA_DIR, 'cache.json');
const CACHE_LOCK_DIR = `${CACHE_FILE}.lock`;
const CACHE_LOCK_OWNER_FILE = path.join(CACHE_LOCK_DIR, 'owner');
const CACHE_LOCK_STALE_MS = 15000;
const CACHE_LOCK_WAIT_ARRAY = new Int32Array(new SharedArrayBuffer(4));
const TIMEOUT_MS = 20000;
const CONCURRENCY = 8;
const MAX_TEXT_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_HTML_RESPONSE_BYTES = 3 * 1024 * 1024;
const USER_SUBMITTED_SOURCE_ID = 'user-submitted';
const HUGGINGFACE_SOURCE_ID = 'huggingface';
const PRODUCTHUNT_SOURCE_ID = 'producthunt';
const PRODUCTHUNT_API_URL = 'https://api.producthunt.com/v2/api/graphql';
const PRODUCTHUNT_API_BATCH_SIZE = 20;
const HACKERNEWS_SOURCE_ID = 'hackernews';
const HACKERNEWS_DISCUSSION_FETCH_LIMIT = 4;
const HACKERNEWS_AUTHOR_LOOKUP_LIMIT = 2;
const HACKERNEWS_THREAD_COMMENT_FETCH_COUNT = 30;
const HACKERNEWS_DISCUSSION_COMMENT_LIMIT = 8;
const HACKERNEWS_AUTHOR_REPLY_LIMIT = 5;
const HACKERNEWS_API_COMMENT_FETCH_LIMIT = 10;
const HNRSS_REQUEST_GAP_MS = 1500;
const ORIGINAL_AUTO_HYDRATE_SOURCE_IDS = new Set(['tldrai', 'openai', 'google-deepmind', 'huggingface-blog']);
const ORIGINAL_FEED_EXCERPT_SOURCE_IDS = new Set(['lilian-weng', 'openrouter']);
const ORIGINAL_AUTO_HYDRATE_RETRY_MS = 6 * 60 * 60 * 1000;
const AIHOT_DAILY_SOURCE_ID = 'aihot-daily';
const AIHOT_DAILY_API_BASE = 'https://aihot.virxact.com/api/v1/dailies';
const AIHOT_DAILY_API_HEADERS = {
  'User-Agent': 'namoo-reader/1.0 (+https://rss.namooca.com)',
  Accept: 'application/json,text/plain,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
};
const AIHOT_DAILY_DATE_RE = /\b(20\d{2}-\d{2}-\d{2})\b/;
const AIHOT_DAILY_FULL_CONTENT_RE = /class=["']aihot-daily-brief["']/i;
const SOURCE_CATEGORIES = new Set(['article', 'news', 'podcast']);
const CUSTOM_SOURCE_ID_PREFIX = 'custom-';
const RAW_FETCH_EVIDENCE = Symbol('rawFetchEvidence');
const DOCUMENT_SOURCE_COMPONENTS = Symbol('documentSourceComponents');
const RAW_FEED_BUFFER = Symbol('rawFeedBuffer');
const RAW_FEED_XML = Symbol('rawFeedXml');
const RAW_FEED_URL = Symbol('rawFeedUrl');
const RAW_FEED_HEADERS = Symbol('rawFeedHeaders');
let lastHnrssRequestAt = 0;
const originalFetchesInFlight = new Map();
const submittedFeedSourcesInFlight = new Map();
let productHuntBackfillInFlight = null;

const RSS_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 Namoo Reader/1.0',
  'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
};

const PODCAST_RSS_HEADERS = {
  'User-Agent': 'NamooReader/1.0 (+https://rss.namooca.com)',
  'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
};

const parser = new Parser({
  timeout: TIMEOUT_MS,
  headers: RSS_HEADERS,
  customFields: {
    feed: [
      ['podcast:license', 'podcastLicense'],
      ['podcast:guid', 'podcastGuid'],
      ['itunes:author', 'itunesAuthor'],
      ['generator', 'generator'],
    ],
    item: [
      ['media:content', 'mediaContent', { keepArray: true }],
      ['media:thumbnail', 'mediaThumbnail'],
      ['media:group', 'mediaGroup'],
      ['content:encoded', 'contentEncoded'],
      ['comments', 'comments'],
      ['dc:creator', 'dcCreator'],
    ],
  },
});

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isHnrssUrl(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, '').toLowerCase() === 'hnrss.org';
  } catch {
    return false;
  }
}

async function waitForHnrssRequestSlot() {
  const gap = Number.isFinite(HNRSS_REQUEST_GAP_MS) ? HNRSS_REQUEST_GAP_MS : 1500;
  const elapsed = Date.now() - lastHnrssRequestAt;
  if (elapsed < gap) await sleep(gap - elapsed);
  lastHnrssRequestAt = Date.now();
}

function computeCacheExpiresAt(headers, nowAt = Date.now()) {
  const cacheControl = responseHeaderValue(headers, 'cache-control');
  if (/\b(?:no-store|no-cache)\b/i.test(cacheControl)) return 0;
  const maxAgeMatch = /\bmax-age\s*=\s*(\d+)/i.exec(cacheControl);
  if (maxAgeMatch) {
    const seconds = Number.parseInt(maxAgeMatch[1], 10);
    if (!Number.isFinite(seconds) || seconds <= 0) return 0;
    const ageRaw = Number.parseInt(responseHeaderValue(headers, 'age'), 10);
    const ageSeconds = Number.isFinite(ageRaw) && ageRaw > 0 ? ageRaw : 0;
    const remainingSeconds = Math.max(0, Math.min(seconds - ageSeconds, 24 * 60 * 60));
    return remainingSeconds > 0 ? nowAt + remainingSeconds * 1000 : 0;
  }
  const expiresHeader = responseHeaderValue(headers, 'expires');
  if (expiresHeader) {
    const parsed = Date.parse(expiresHeader);
    if (Number.isFinite(parsed) && parsed > nowAt) {
      return Math.min(parsed, nowAt + 24 * 60 * 60 * 1000);
    }
  }
  return 0;
}

function recordHttpCacheFromHeaders(feedUrl, headers, nowAt = Date.now()) {
  if (!feedUrl || !headers || typeof store.saveSourceHttpCache !== 'function') return null;
  const etag = responseHeaderValue(headers, 'etag').trim();
  const lastModified = responseHeaderValue(headers, 'last-modified').trim();
  const cacheControl = responseHeaderValue(headers, 'cache-control').trim();
  const expiresAt = computeCacheExpiresAt(headers, nowAt);
  return store.saveSourceHttpCache({
    feedUrl,
    etag,
    lastModified,
    cacheControl,
    expiresAt,
    updatedAt: nowAt,
  });
}

async function parseRssUrl(url, options = {}) {
  const maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0 ? options.maxBytes : MAX_TEXT_RESPONSE_BYTES;
  const headers = { ...(options.headers || RSS_HEADERS) };
  if (options.ifNoneMatch) headers['If-None-Match'] = options.ifNoneMatch;
  if (options.ifModifiedSince) headers['If-Modified-Since'] = options.ifModifiedSince;
  const fetched = await fetchTextWithRaw(url, isHnrssUrl(url) ? 7000 : TIMEOUT_MS, maxBytes, {
    headers,
    allowNotModified: options.allowNotModified === true,
  });
  if (fetched.notModified) {
    return {
      notModified: true,
      headers: fetched.headers,
      finalUrl: fetched.finalUrl || url,
    };
  }
  const { text, buffer, finalUrl } = fetched;
  const feed = await parser.parseString(text);
  if (feed && typeof feed === 'object') {
    feed[RAW_FEED_BUFFER] = buffer;
    feed[RAW_FEED_XML] = text;
    feed[RAW_FEED_URL] = finalUrl || url;
    feed[RAW_FEED_HEADERS] = fetched.headers;
  }
  return feed;
}

// cache: { [sourceId]: { fetchedAt, feedUrl, status, error, entries: [] } }
let cache = {};
const pendingCacheSourceIds = new Set();
const pendingCacheEntryPatches = new Map();
let activeCacheLockToken = '';

function customSourceCatalog(row, index = 0) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    siteUrl: row.siteUrl,
    feeds: [row.feedUrl],
    description: row.description,
    labels: normalizeLabels(row.labels),
    enabled: true,
    editorialPriority: 'normal',
    displayOrder: SOURCES.length + index,
    limit: 30,
    isCustom: true,
  };
}

function configuredSources() {
  return [...SOURCES, ...store.getCustomSources().map(customSourceCatalog)];
}

function mergedSources() {
  return mergeSourcesWithPreferences(configuredSources(), store.getSourcePreferences());
}

function loadDisk() {
  if (saveTimer || pendingCacheSourceIds.size || pendingCacheEntryPatches.size) flushDisk();
  try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch { cache = {}; }
  pendingCacheSourceIds.clear();
  pendingCacheEntryPatches.clear();
}

let saveTimer = null;

function markCacheSourceChanged(sourceId) {
  const id = String(sourceId || '').trim();
  if (!id) return;
  pendingCacheSourceIds.add(id);
  pendingCacheEntryPatches.delete(id);
}

function markCacheEntryChanged(sourceId, entryId, fields) {
  const source = String(sourceId || '').trim();
  const entry = String(entryId || '').trim();
  if (!source || !entry || pendingCacheSourceIds.has(source)) return;
  if (!pendingCacheEntryPatches.has(source)) pendingCacheEntryPatches.set(source, new Map());
  const patches = pendingCacheEntryPatches.get(source);
  patches.set(entry, { ...(patches.get(entry) || {}), ...(fields || {}) });
}

function mergeCacheSources(latest, local, sourceIds) {
  const merged = { ...(latest && typeof latest === 'object' ? latest : {}) };
  for (const sourceId of sourceIds || []) {
    if (Object.prototype.hasOwnProperty.call(local || {}, sourceId)) {
      const localSource = local[sourceId];
      const latestSource = merged[sourceId];
      if (localSource && latestSource && Array.isArray(localSource.entries) && Array.isArray(latestSource.entries)) {
        const latestById = new Map(latestSource.entries
          .filter(entry => entry && entry.id)
          .map(entry => [entry.id, entry]));
        const entries = localSource.entries.map(entry => {
          const latestEntry = entry && entry.id ? latestById.get(entry.id) : null;
          if (!latestEntry) return entry;
          const localFetchedAt = Number(entry.originalFetchedAt) || 0;
          const latestFetchedAt = Number(latestEntry.originalFetchedAt) || 0;
          const localAttemptedAt = Number(entry.originalFetchAttemptedAt) || 0;
          const latestAttemptedAt = Number(latestEntry.originalFetchAttemptedAt) || 0;
          const attemptFields = latestAttemptedAt > localAttemptedAt
            ? {
              originalFetchAttemptedAt: latestEntry.originalFetchAttemptedAt,
              originalFetchError: latestEntry.originalFetchError,
            }
            : {};
          const contentFields = latestFetchedAt > localFetchedAt
            ? {
              content: latestEntry.content,
              summary: latestEntry.summary,
              image: latestEntry.image,
              contentHash: latestEntry.contentHash,
              originalFetchedAt: latestEntry.originalFetchedAt,
              originalFetchAttemptedAt: latestEntry.originalFetchAttemptedAt,
              originalFetchError: latestEntry.originalFetchError,
            }
            : {};
          return { ...entry, ...attemptFields, ...contentFields };
        });
        merged[sourceId] = { ...localSource, entries };
      } else {
        merged[sourceId] = localSource;
      }
    } else {
      delete merged[sourceId];
    }
  }
  return merged;
}

function mergeCacheEntries(latest, patchesBySource) {
  const merged = { ...(latest && typeof latest === 'object' ? latest : {}) };
  for (const [sourceId, entryPatches] of patchesBySource || []) {
    const currentSource = merged[sourceId];
    if (!currentSource || !Array.isArray(currentSource.entries)) continue;
    const entries = currentSource.entries.slice();
    const indexes = new Map(entries
      .map((entry, index) => [entry && entry.id, index])
      .filter(([id]) => id));
    for (const [entryId, fields] of entryPatches || []) {
      const index = indexes.get(entryId);
      if (index === undefined) continue;
      entries[index] = { ...entries[index], ...(fields || {}) };
    }
    merged[sourceId] = { ...currentSource, entries };
  }
  return merged;
}

function acquireCacheWriteLock(timeoutMs = 500) {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  fs.mkdirSync(path.dirname(CACHE_LOCK_DIR), { recursive: true });
  while (true) {
    try {
      fs.mkdirSync(CACHE_LOCK_DIR);
      const token = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
      try {
        fs.writeFileSync(CACHE_LOCK_OWNER_FILE, token, { flag: 'wx' });
      } catch (error) {
        fs.rmSync(CACHE_LOCK_DIR, { recursive: true, force: true });
        throw error;
      }
      activeCacheLockToken = token;
      return true;
    } catch (error) {
      if (!error || error.code !== 'EEXIST') throw error;
      try {
        const stat = fs.statSync(CACHE_LOCK_DIR);
        if (Date.now() - stat.mtimeMs > CACHE_LOCK_STALE_MS) {
          fs.rmSync(CACHE_LOCK_DIR, { recursive: true, force: true });
          continue;
        }
      } catch (statError) {
        if (statError && statError.code === 'ENOENT') continue;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) return false;
      Atomics.wait(CACHE_LOCK_WAIT_ARRAY, 0, 0, Math.min(25, remaining));
    }
  }
}

function releaseCacheWriteLock() {
  const token = activeCacheLockToken;
  activeCacheLockToken = '';
  if (!token) return;
  let owner = '';
  try { owner = fs.readFileSync(CACHE_LOCK_OWNER_FILE, 'utf8').trim(); } catch { return; }
  if (owner === token) fs.rmSync(CACHE_LOCK_DIR, { recursive: true, force: true });
}

function writeJsonAtomic(file, value) {
  const tempFile = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tempFile, JSON.stringify(value));
    fs.renameSync(tempFile, file);
  } finally {
    try { fs.unlinkSync(tempFile); } catch { /* rename already removed it */ }
  }
}

function writeDiskNow({ lockTimeoutMs = 500 } = {}) {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  const changedSourceIds = [...pendingCacheSourceIds];
  const changedEntries = [...pendingCacheEntryPatches.entries()]
    .filter(([sourceId]) => !pendingCacheSourceIds.has(sourceId))
    .map(([sourceId, patches]) => [sourceId, new Map(patches)]);
  if (!changedSourceIds.length && !changedEntries.length) return true;
  if (!acquireCacheWriteLock(lockTimeoutMs)) return false;
  try {
    let latest = cache;
    try {
      const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) latest = parsed;
    } catch { /* use the in-memory projection */ }
    const merged = mergeCacheEntries(mergeCacheSources(latest, cache, changedSourceIds), changedEntries);
    writeJsonAtomic(CACHE_FILE, merged);
    cache = merged;
    for (const sourceId of changedSourceIds) pendingCacheSourceIds.delete(sourceId);
    for (const [sourceId] of changedEntries) pendingCacheEntryPatches.delete(sourceId);
  } finally {
    releaseCacheWriteLock();
  }
  return true;
}

function saveDisk() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!writeDiskNow()) saveDisk();
  }, 500);
}

function flushDisk() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (!writeDiskNow({ lockTimeoutMs: 5000 })) {
    const error = new Error('cache write lock timed out');
    error.statusCode = 503;
    throw error;
  }
}

function isEnabled(source) {
  const sourceId = source && source.id;
  const current = sourceId ? mergedSources().find(item => item.id === sourceId) : null;
  return current ? current.enabled : Boolean(source && source.enabled);
}

function setEnabled(id, enabled) {
  return updateSourcePreference(id, { enabled });
}

function updateSourcePreference(id, patch = {}) {
  const source = mergedSources().find(item => item.id === id);
  if (!source) {
    const error = new Error('source not found');
    error.statusCode = 404;
    throw error;
  }
  const enabled = Object.prototype.hasOwnProperty.call(patch, 'enabled')
    ? patch.enabled
    : source.enabled;
  if (typeof enabled !== 'boolean') {
    const error = new Error('enabled must be a boolean');
    error.statusCode = 400;
    throw error;
  }
  const editorialPriority = Object.prototype.hasOwnProperty.call(patch, 'editorialPriority')
    ? assertEditorialPriority(patch.editorialPriority)
    : source.editorialPriority;
  store.saveSourcePreference({
    sourceId: source.id,
    enabled,
    editorialPriority,
    displayOrder: source.displayOrder,
  });
  return mergedSources().find(item => item.id === source.id);
}

function customSourceError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function normalizeHttpUrl(value, field, { optional = false } = {}) {
  const raw = String(value || '').trim();
  if (!raw && optional) return '';
  if (!raw) throw customSourceError(`${field} is required`);
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw customSourceError(`${field} must be a valid HTTP(S) URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw customSourceError(`${field} must be a valid HTTP(S) URL`);
  }
  url.hash = '';
  return url.toString();
}

function normalizeCustomSourceInput(input = {}, current = null) {
  const source = input && typeof input === 'object' ? input : {};
  const nextName = String(source.name !== undefined ? source.name : current && current.name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!nextName) throw customSourceError('name is required');
  const feedUrl = normalizeHttpUrl(source.feedUrl !== undefined ? source.feedUrl : current && current.feedUrl, 'feedUrl');
  const rawSiteUrl = source.siteUrl !== undefined ? source.siteUrl : current && current.siteUrl;
  const siteUrl = rawSiteUrl
    ? normalizeHttpUrl(rawSiteUrl, 'siteUrl')
    : new URL(feedUrl).origin;
  const category = String(source.category !== undefined ? source.category : current && current.category || 'article').trim();
  if (!SOURCE_CATEGORIES.has(category)) throw customSourceError('category must be article, news, or podcast');
  const labels = normalizeLabels(source.labels !== undefined ? source.labels : current && current.labels)
    .map(label => label.slice(0, 24))
    .slice(0, 10);
  const description = String(source.description !== undefined ? source.description : current && current.description || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
  return { name: nextName, feedUrl, siteUrl, category, labels, description };
}

function isCustomSource(id) {
  return Boolean(store.getCustomSourceById(id, { includeArchived: true }));
}

function createCustomSource(input = {}) {
  const source = normalizeCustomSourceInput(input);
  const id = `${CUSTOM_SOURCE_ID_PREFIX}${crypto.randomUUID()}`;
  store.createCustomSource({ id, ...source });
  store.saveSourcePreference({
    sourceId: id,
    enabled: true,
    editorialPriority: 'normal',
    displayOrder: Math.max(0, mergedSources().length - 1),
  });
  return getSourceById(id);
}

function updateCustomSource(id, input = {}) {
  const current = store.getCustomSourceById(id);
  if (!current) {
    const error = new Error('custom source not found');
    error.statusCode = 404;
    throw error;
  }
  store.updateCustomSource(current.id, normalizeCustomSourceInput(input, current));
  return getSourceById(current.id);
}

function archiveCustomSource(id) {
  if (!isCustomSource(id)) {
    const error = new Error('only custom sources can be archived');
    error.statusCode = 400;
    throw error;
  }
  return store.archiveCustomSource(id);
}

function moveSource(id, direction, scope = 'category') {
  if (scope !== 'all' && scope !== 'category') {
    const error = new Error('scope must be all or category');
    error.statusCode = 400;
    throw error;
  }
  const moved = scope === 'all'
    ? moveSourceInOrder(mergedSources(), id, direction)
    : moveSourceWithinCategory(mergedSources(), id, direction);
  if (!moved.moved) return { ...moved, source: moved.sources.find(item => item.id === id) };
  store.saveSourcePreferences(moved.sources.map(source => ({
    sourceId: source.id,
    enabled: source.enabled,
    editorialPriority: source.editorialPriority,
    displayOrder: source.displayOrder,
  })));
  const sources = mergedSources();
  return {
    moved: true,
    neighborId: moved.neighborId,
    source: sources.find(item => item.id === id),
    sources,
  };
}

function expandCandidates(feeds) {
  const out = [];
  for (const f of feeds) {
    if (f.includes('{rsshub}')) {
      for (const base of RSSHUB_INSTANCES) out.push(f.replace('{rsshub}', base));
    } else {
      out.push(f);
    }
  }
  return out;
}

function stripHtml(html) {
  return (html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtmlForHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function youtubeVideoId(value) {
  try {
    const url = new URL(String(value || ''));
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    let id = '';
    if (host === 'youtu.be') {
      id = url.pathname.split('/').filter(Boolean)[0] || '';
    } else if (['youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
      else id = (url.pathname.match(/^\/(?:embed|live|shorts)\/([^/?#]+)/i) || [])[1] || '';
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

function youtubeTimestampSeconds(value) {
  const parts = String(value || '').split(':').map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some(part => !Number.isInteger(part) || part < 0)) return null;
  const [hours, minutes, seconds] = parts.length === 3 ? parts : [0, ...parts];
  if (minutes > 59 || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

function linkifyPodcastText(value) {
  const text = String(value || '');
  const pattern = /https?:\/\/[^\s<>"'（）)\]}>，。；、]+/gi;
  let html = '';
  let offset = 0;
  for (const match of text.matchAll(pattern)) {
    html += escapeHtmlForHtml(text.slice(offset, match.index));
    const url = absoluteUrl(match[0]);
    html += url
      ? `<a href="${escapeHtmlForHtml(url)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtmlForHtml(match[0])}</a>`
      : escapeHtmlForHtml(match[0]);
    offset = match.index + match[0].length;
  }
  return html + escapeHtmlForHtml(text.slice(offset));
}

function youtubePodcastDescriptionHtml(description, link) {
  const videoId = youtubeVideoId(link);
  if (!videoId || !String(description || '').trim()) return '';
  const sections = { intro: [], outline: [], links: [], disclaimer: [], contact: [] };
  let active = 'intro';
  for (const rawLine of String(description).replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = line.match(/^(OUTLINE|LINKS|DISCLAIMER|CONTACT)\s*[：:]\s*(.*)$/i);
    if (heading) {
      active = {
        outline: 'outline',
        links: 'links',
        disclaimer: 'disclaimer',
        contact: 'contact',
      }[heading[1].toLowerCase()];
      if (heading[2]) sections[active].push(heading[2]);
      continue;
    }
    sections[active].push(line);
  }

  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const intro = sections.intro.map(line => `<p>${linkifyPodcastText(line)}</p>`).join('\n');
  const outlineItems = sections.outline.map(line => {
    const match = line.match(/^((?:\d{1,2}:)?\d{2}:\d{2})\s+(.+)$/);
    const seconds = match ? youtubeTimestampSeconds(match[1]) : null;
    if (!match || seconds === null) return `<li>${linkifyPodcastText(line)}</li>`;
    const timestampUrl = `${watchUrl}&t=${seconds}s`;
    return `<li><a href="${escapeHtmlForHtml(timestampUrl)}" target="_blank" rel="noopener noreferrer nofollow"><strong>${escapeHtmlForHtml(match[1])}</strong></a><span>${linkifyPodcastText(match[2])}</span></li>`;
  }).join('\n');
  const links = sections.links.map(line => `<p>${linkifyPodcastText(line)}</p>`).join('\n');
  const disclaimer = sections.disclaimer.map(line => `<p>${linkifyPodcastText(line)}</p>`).join('\n');
  const contact = sections.contact.map(line => {
    const email = line.match(/^([^\s@]+@[^\s@]+\.[^\s@]+)$/);
    return email
      ? `<p><a href="mailto:${escapeHtmlForHtml(email[1])}">${escapeHtmlForHtml(email[1])}</a></p>`
      : `<p>${linkifyPodcastText(line)}</p>`;
  }).join('\n');
  const showNotes = [
    intro ? `<div class="youtube-podcast-section"><h2>节目简介</h2>${intro}</div>` : '',
    outlineItems ? `<div class="youtube-podcast-section"><h2>节目时间轴</h2><ol class="youtube-podcast-outline">${outlineItems}</ol></div>` : '',
    links ? `<div class="youtube-podcast-section"><h2>相关链接</h2>${links}</div>` : '',
    disclaimer ? `<div class="youtube-podcast-section youtube-podcast-meta"><h2>免责声明</h2>${disclaimer}</div>` : '',
    contact ? `<div class="youtube-podcast-section youtube-podcast-meta"><h2>联系信息</h2>${contact}</div>` : '',
  ].filter(Boolean).join('\n');

  return [
    `<div class="youtube-podcast-player" data-youtube-video-id="${videoId}"><a href="${watchUrl}" target="_blank" rel="noopener noreferrer nofollow">在 YouTube 打开视频</a></div>`,
    '<p class="youtube-podcast-transcript-note"><strong>文字范围</strong>：YouTube RSS 未提供逐字稿；以下是频道发布的节目简介与时间轴。完整内容请播放上方视频。</p>',
    `<div class="youtube-podcast-notes">${showNotes}</div>`,
  ].join('\n');
}

function absoluteUrl(value, baseUrl) {
  const raw = String(value || '').trim();
  if (!raw || /^data:/i.test(raw)) return null;
  try {
    return new URL(raw, baseUrl || undefined).toString();
  } catch {
    return /^https?:\/\//i.test(raw) ? raw : null;
  }
}

function hostnameOf(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

function isProductHuntUrl(value) {
  const host = hostnameOf(value);
  return host === 'producthunt.com';
}

function isProductHuntRedirectUrl(value) {
  try {
    const url = new URL(value);
    return isProductHuntUrl(url.toString()) && /^\/r\/p\//i.test(url.pathname);
  } catch {
    return false;
  }
}

function arxivIdFromUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host !== 'arxiv.org') return '';
    const match = url.pathname.match(/^\/(?:abs|pdf|html)\/([^/?#]+?)(?:\.pdf)?$/i);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

function sourceContentKind(sourceId) {
  const source = getSourceById(sourceId);
  return source && source.contentKind ? source.contentKind : '';
}

function isPaperSourceEntry(entry) {
  return Boolean(entry && (entry.sourceId === HUGGINGFACE_SOURCE_ID || sourceContentKind(entry.sourceId) === 'paper'));
}

function normalizePaperAbstract(entry) {
  const content = String(entry && entry.content || '');
  const text = stripHtml(content || (entry && entry.summary) || '').replace(/\s+/g, ' ').trim();
  if (!/class=["']paper-brief["']/i.test(content)) return text;
  const match = text.match(/摘要\s+([\s\S]+)/);
  const fromCard = match ? match[1].replace(/\s+/g, ' ').trim() : '';
  if (fromCard && !/^论文信息\b/.test(fromCard)) return fromCard;
  return stripHtml(entry && entry.summary || '').replace(/\s+/g, ' ').trim();
}

function formatDateForPaper(value) {
  const time = Date.parse(value || '');
  if (!Number.isFinite(time)) return '';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(time));
  } catch {
    return '';
  }
}

function linkHtml(url, label) {
  if (!url) return '';
  return `<a href="${escapeHtmlForHtml(url)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtmlForHtml(label)}</a>`;
}

function isHackerNewsSource(source) {
  return Boolean(source && source.id === HACKERNEWS_SOURCE_ID);
}

function isHackerNewsEntry(entry) {
  return Boolean(entry && entry.sourceId === HACKERNEWS_SOURCE_ID);
}

function isHackerNewsItemUrl(value) {
  try {
    const url = new URL(decodeEntities(String(value || '').replace(/&amp;/g, '&')));
    return url.hostname.replace(/^www\./, '').toLowerCase() === 'news.ycombinator.com'
      && /^\/item\/?$/i.test(url.pathname)
      && Boolean(url.searchParams.get('id'));
  } catch {
    return false;
  }
}

function hackerNewsItemIdFromUrl(value) {
  try {
    const url = new URL(decodeEntities(String(value || '').replace(/&amp;/g, '&')));
    if (url.hostname.replace(/^www\./, '').toLowerCase() !== 'news.ycombinator.com') return '';
    if (!/^\/item\/?$/i.test(url.pathname)) return '';
    return /^\d+$/.test(url.searchParams.get('id') || '') ? url.searchParams.get('id') : '';
  } catch {
    const match = /news\.ycombinator\.com\/item\?[^"'<>#\s]*\bid=(\d+)/i.exec(String(value || ''));
    return match ? match[1] : '';
  }
}

function hackerNewsUrlsFromValue(value, baseUrl = '') {
  const urls = [];
  const seen = new Set();
  const add = raw => {
    const url = absoluteUrl(decodeEntities(String(raw || '').replace(/&amp;/g, '&')), baseUrl);
    if (!url || seen.has(url)) return;
    seen.add(url);
    urls.push(url);
  };
  const html = String(value || '');
  if (html) {
    const $ = cheerio.load(html, { decodeEntities: false }, false);
    $('a[href]').each((_, el) => add($(el).attr('href')));
  }
  const urlRe = /https?:\/\/[^\s"'<>）)]+/gi;
  let match;
  while ((match = urlRe.exec(stripHtmlKeepUrls(value)))) add(match[0]);
  return urls;
}

function hackerNewsItemIdFromText(...values) {
  for (const value of values) {
    const fromUrl = hackerNewsItemIdFromUrl(value);
    if (fromUrl) return fromUrl;
    const match = /news\.ycombinator\.com\/item\?[^"'<>#\s]*\bid=(\d+)/i.exec(String(value || ''));
    if (match) return match[1];
  }
  return '';
}

function hackerNewsThreadUrl(itemId) {
  return itemId ? `https://news.ycombinator.com/item?id=${itemId}` : '';
}

function hackerNewsItemIdFromFeedItem(item) {
  return hackerNewsItemIdFromText(
    item && item.comments,
    item && item.guid,
    item && item.link,
    item && item.content,
    item && item.description,
    item && item.summary,
  );
}

function hackerNewsItemIdFromEntry(entry) {
  return hackerNewsItemIdFromText(
    entry && entry.content,
    entry && entry.summary,
    entry && entry.link,
  );
}

function hackerNewsArticleUrlFromItem(item) {
  const link = item && item.link ? String(item.link).trim() : '';
  if (link && !isHackerNewsItemUrl(link)) return link;
  const values = [
    item && item.content,
    item && item.description,
    item && item.summary,
    item && item.contentSnippet,
  ];
  for (const value of values) {
    const url = hackerNewsUrlsFromValue(value, link).find(candidate => !isHackerNewsItemUrl(candidate) && hostnameOf(candidate) !== 'hnrss.org');
    if (url) return url;
  }
  return link;
}

function hackerNewsStatsFromContent(value) {
  const text = stripHtml(value || '').replace(/\s+/g, ' ');
  const numberFrom = pattern => {
    const match = pattern.exec(text);
    return match ? parseInt(match[1].replace(/,/g, ''), 10) || 0 : 0;
  };
  return {
    points: numberFrom(/\bPoints:\s*([\d,]+)/i),
    comments: numberFrom(/#\s*Comments:\s*([\d,]+)/i) || numberFrom(/\bComments:\s*([\d,]+)/i),
  };
}

function hackerNewsEntryStats(entry) {
  return hackerNewsStatsFromContent(`${entry && entry.content || ''}\n${entry && entry.summary || ''}`);
}

function hackerNewsFeedWeight(feedUrl) {
  const value = String(feedUrl || '').toLowerCase();
  if (value.includes('/active')) return 36;
  if (value.includes('/frontpage')) return 28;
  if (value.includes('/best')) return 22;
  return 0;
}

function hackerNewsValueScore(entry) {
  const stats = hackerNewsEntryStats(entry);
  const ageHours = entry && entry.publishedTs ? Math.max(0, (Date.now() - entry.publishedTs) / 3600000) : 48;
  const freshness = Math.max(0, 30 - ageHours) * 0.8;
  return stats.points + stats.comments * 3 + hackerNewsFeedWeight(entry && entry.hnFeedUrl) + freshness;
}

function mergeHackerNewsEntry(existing, incoming) {
  if (!existing) return incoming;
  if (!incoming) return existing;
  const existingScore = hackerNewsValueScore(existing);
  const incomingScore = hackerNewsValueScore(incoming);
  const primary = incomingScore > existingScore ? incoming : existing;
  const secondary = primary === incoming ? existing : incoming;
  const content = stripHtml(incoming.content).length > stripHtml(existing.content).length
    ? incoming.content
    : existing.content;
  const link = primary.link && !isHackerNewsItemUrl(primary.link)
    ? primary.link
    : (secondary.link && !isHackerNewsItemUrl(secondary.link) ? secondary.link : primary.link || secondary.link || '');
  const feedUrl = [existing.hnFeedUrl, incoming.hnFeedUrl].filter(Boolean).join(', ');
  return {
    ...primary,
    link,
    author: primary.author || secondary.author || '',
    content,
    summary: primary.summary && primary.summary.length >= (secondary.summary || '').length ? primary.summary : secondary.summary || primary.summary,
    hnFeedUrl: feedUrl,
  };
}

function rankHackerNewsEntries(entries, limit) {
  const byId = new Map();
  for (const entry of entries || []) {
    const key = hackerNewsItemIdFromEntry(entry) || entry.id;
    byId.set(key, mergeHackerNewsEntry(byId.get(key), entry));
  }
  return Array.from(byId.values())
    .sort((a, b) => hackerNewsValueScore(b) - hackerNewsValueScore(a) || (b.publishedTs - a.publishedTs))
    .slice(0, limit);
}

function paperLinksHtml(entry, arxivId) {
  const links = [];
  if (entry && entry.link) links.push(linkHtml(entry.link, 'arXiv'));
  if (arxivId) {
    links.push(linkHtml(`https://arxiv.org/pdf/${arxivId}.pdf`, 'PDF'));
    links.push(linkHtml(`https://huggingface.co/papers/${arxivId}`, 'Hugging Face'));
  }
  return links.filter(Boolean).join(' · ');
}

function paperEntryContent(entry) {
  if (!isPaperSourceEntry(entry)) return entry && entry.content || '';
  const abstract = normalizePaperAbstract(entry);
  const arxivId = arxivIdFromUrl(entry && entry.link);
  const links = paperLinksHtml(entry, arxivId);
  const rows = [
    arxivId ? `<li><strong>arXiv ID</strong><span>${escapeHtmlForHtml(arxivId)}</span></li>` : '',
    entry && entry.author ? `<li><strong>作者</strong><span>${escapeHtmlForHtml(entry.author)}</span></li>` : '',
    entry && entry.published ? `<li><strong>发布</strong><span>${escapeHtmlForHtml(formatDateForPaper(entry.published) || entry.published)}</span></li>` : '',
    links ? `<li><strong>链接</strong><span>${links}</span></li>` : '',
  ].filter(Boolean).join('');
  return [
    '<article class="paper-brief">',
    '<h2>论文信息</h2>',
    rows ? `<ul class="paper-meta-list">${rows}</ul>` : '',
    '<h2>摘要</h2>',
    abstract ? `<p>${escapeHtmlForHtml(abstract)}</p>` : '<p>RSS 源没有提供摘要。</p>',
    '</article>',
  ].join('');
}

function decorateEntry(entry) {
  if (!entry || !isPaperSourceEntry(entry)) return entry;
  if (/class=["']paper-brief["']/i.test(String(entry.content || ''))) return entry;
  return {
    ...entry,
    content: paperEntryContent(entry),
  };
}

function firstImage(html, baseUrl = '') {
  const m = /<img[^>]+src=["']([^"']+)["']/i.exec(html || '');
  if (m) return absoluteUrl(m[1], baseUrl);
  return null;
}

function firstSrcsetUrl(value) {
  return String(value || '')
    .split(',')
    .map(part => part.trim().split(/\s+/)[0])
    .find(Boolean) || '';
}

function normalizeSrcset(value, baseUrl) {
  return String(value || '')
    .split(',')
    .map(part => {
      const pieces = part.trim().split(/\s+/).filter(Boolean);
      const src = absoluteUrl(pieces[0], baseUrl);
      return src ? [src, ...pieces.slice(1)].join(' ') : '';
    })
    .filter(Boolean)
    .join(', ');
}

function firstUsableImageUrl(img, baseUrl) {
  const candidates = [
    img.attr('src'),
    img.attr('data-src'),
    img.attr('data-original'),
    firstSrcsetUrl(img.attr('srcset')),
  ];
  for (const candidate of candidates) {
    const resolved = absoluteUrl(candidate, baseUrl);
    if (resolved) return resolved;
  }
  return null;
}

function removeArticleChrome($, root = $.root()) {
  const $root = root && typeof root.find === 'function' ? root : $(root || $.root());
  $root.find('script,style,noscript,iframe,object,embed,form,button,input,select,textarea,svg,canvas').remove();
  $root.find('.pencraft,.pc-reset,.icon-container,.image-link-expand,.view-image,[class*="image-link"],[class*="view-image"]').each((_, el) => {
    const node = $(el);
    if (!node.find('img').length && !node.text().replace(/\s+/g, '').trim()) node.remove();
  });
  $root.find('a,div,span').each((_, el) => {
    const node = $(el);
    if (node.find('img,video,audio,table,hr').length) return;
    if (node.text().replace(/\s+/g, '').trim()) return;
    node.remove();
  });
}

function normalizeFeedContent(html, baseUrl = '') {
  const raw = String(html || '');
  if (!raw) return '';
  const $ = cheerio.load(raw, { decodeEntities: false }, false);
  removeArticleChrome($);
  $('img').each((_, el) => {
    const img = $(el);
    const src = firstUsableImageUrl(img, baseUrl);
    if (src) img.attr('src', src);
    const srcset = normalizeSrcset(img.attr('srcset'), baseUrl);
    if (srcset) img.attr('srcset', srcset);
    else img.removeAttr('srcset');
  });
  $('a').each((_, el) => {
    const a = $(el);
    const href = absoluteUrl(a.attr('href'), baseUrl);
    if (href) a.attr('href', href);
  });
  return $.root().html() || raw;
}

function normalizeRenderedContent(html, baseUrl = '') {
  const raw = String(html || '');
  if (!raw) return '';
  const $ = cheerio.load(raw, { decodeEntities: false }, false);
  return cleanExtractedRoot($, $.root(), baseUrl)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function publicHttpUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    const err = new Error('原文链接格式不正确');
    err.statusCode = 400;
    throw err;
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    const err = new Error('只支持 http/https 原文链接');
    err.statusCode = 400;
    throw err;
  }
  const host = url.hostname.toLowerCase();
  const ipType = net.isIP(host);
  const blocked = host === 'localhost'
    || host.endsWith('.local')
    || host === '0.0.0.0'
    || host === '::1'
    || host === '[::1]'
    || /^127\./.test(host)
    || /^10\./.test(host)
    || /^192\.168\./.test(host)
    || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    || /^169\.254\./.test(host)
    || (ipType === 6 && /^(fc|fd|fe80):/i.test(host));
  if (blocked) {
    const err = new Error('原文链接不能指向本机或内网地址');
    err.statusCode = 400;
    throw err;
  }
  return url.toString();
}

function isNonPublicIpAddress(value) {
  let address = String(value || '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (address.startsWith('::ffff:')) {
    const mapped = address.slice(7);
    if (net.isIP(mapped) === 4) return isNonPublicIpAddress(mapped);
    const hex = mapped.split(':');
    if (hex.length === 2 && hex.every(part => /^[0-9a-f]{1,4}$/i.test(part))) {
      const high = Number.parseInt(hex[0], 16);
      const low = Number.parseInt(hex[1], 16);
      return isNonPublicIpAddress(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
    }
    return true;
  }
  const type = net.isIP(address);
  if (!type) return false;
  if (type === 4) {
    const parts = address.split('.').map(Number);
    const [a, b, c] = parts;
    return a === 0
      || a === 10
      || a === 127
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 0 && (c === 0 || c === 2))
      || (a === 192 && b === 168)
      || (a === 198 && (b === 18 || b === 19))
      || (a === 198 && b === 51 && c === 100)
      || (a === 203 && b === 0 && c === 113)
      || a >= 224;
  }
  return address === '::'
    || address === '::1'
    || /^(?:fc|fd)/i.test(address)
    || /^fe[89ab]/i.test(address)
    || /^ff/i.test(address)
    || /^2001:db8(?::|$)/i.test(address);
}

function requestTimeoutError() {
  const error = new Error('request timed out');
  error.name = 'TimeoutError';
  error.statusCode = 504;
  return error;
}

function remainingDeadlineMs(deadline, now = Date.now) {
  if (!Number.isFinite(deadline)) return 2 ** 31 - 1;
  const remaining = Math.floor(deadline - now());
  if (remaining <= 0) throw requestTimeoutError();
  return remaining;
}

function remainingDeadlineMsForWait(deadline, now, requiredDurationMs, insufficientTimeError) {
  const remaining = Number.isFinite(deadline)
    ? Math.floor(deadline - now())
    : 2 ** 31 - 1;
  if (insufficientTimeError && requiredDurationMs > 0
      && (remaining <= 0 || requiredDurationMs >= remaining)) {
    throw insufficientTimeError;
  }
  if (remaining <= 0) throw requestTimeoutError();
  return remaining;
}

async function withDeadline(promise, deadline, now = Date.now, {
  requiredDurationMs = 0,
  insufficientTimeError = null,
} = {}) {
  if (!Number.isFinite(deadline)) {
    return typeof promise === 'function' ? Promise.resolve().then(promise) : promise;
  }
  const remaining = insufficientTimeError && requiredDurationMs > 0
    ? remainingDeadlineMsForWait(deadline, now, requiredDurationMs, insufficientTimeError)
    : remainingDeadlineMs(deadline, now);
  const task = typeof promise === 'function'
    ? Promise.resolve().then(() => {
      if (insufficientTimeError && requiredDurationMs > 0) {
        remainingDeadlineMsForWait(deadline, now, requiredDurationMs, insufficientTimeError);
      }
      return promise();
    })
    : promise;
  let timer = null;
  try {
    return await Promise.race([
      task,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(requestTimeoutError()), remaining);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function resolvePublicTarget(value, { lookup = dns.lookup, deadline = Infinity, now = Date.now } = {}) {
  const normalized = publicHttpUrl(value);
  const url = new URL(normalized);
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const literalFamily = net.isIP(hostname);
  let addresses;
  if (literalFamily) {
    addresses = [{ address: hostname, family: literalFamily }];
  } else {
    try {
      addresses = await withDeadline(
        Promise.resolve().then(() => lookup(hostname, { all: true, verbatim: true })),
        deadline,
        now
      );
    } catch (error) {
      if (error && error.name === 'TimeoutError') throw error;
      const err = new Error('原文链接域名无法解析');
      err.statusCode = 422;
      err.cause = error;
      throw err;
    }
  }
  const normalizedAddresses = (Array.isArray(addresses) ? addresses : [addresses])
    .map(item => {
      const address = String(item && item.address || item || '').trim();
      return { address, family: Number(item && item.family) || net.isIP(address) };
    })
    .filter(item => item.address && (item.family === 4 || item.family === 6));
  if (!normalizedAddresses.length || normalizedAddresses.some(item => isNonPublicIpAddress(item.address))) {
    const err = new Error('原文链接不能解析到本机或内网地址');
    err.statusCode = 400;
    throw err;
  }
  return { url: normalized, hostname, addresses: normalizedAddresses };
}

async function assertPublicHttpUrl(value, options = {}) {
  return (await resolvePublicTarget(value, options)).url;
}

function createPinnedLookup(target) {
  const addresses = (target && target.addresses || []).map(item => ({
    address: item.address,
    family: item.family,
  }));
  return (_hostname, options, callback) => {
    const opts = typeof options === 'number' ? { family: options } : (options || {});
    const requestedFamily = Number(opts.family) || 0;
    const candidates = requestedFamily
      ? addresses.filter(item => item.family === requestedFamily)
      : addresses;
    if (!candidates.length) {
      const error = new Error('No validated address for requested family');
      error.code = 'ENOTFOUND';
      callback(error);
      return;
    }
    if (opts.all) callback(null, candidates.map(item => ({ ...item })));
    else callback(null, candidates[0].address, candidates[0].family);
  };
}

function createPinnedDispatcher(target) {
  return new Agent({
    connect: {
      lookup: createPinnedLookup(target),
    },
  });
}

function cleanExtractedRoot($, root, baseUrl) {
  const $root = root.clone();
  $root.find('script,style,noscript,iframe,object,embed,form,button,input,select,textarea,svg,canvas,nav,aside,footer,header').remove();
  removeArticleChrome($, $root);
  $root.find('[hidden],[aria-hidden="true"]').remove();
  $root.find('img').each((_, el) => {
    const img = $(el);
    const src = firstUsableImageUrl(img, baseUrl);
    if (!src) {
      img.remove();
      return;
    }
    img.attr('src', src);
    img.removeAttr('srcset sizes loading decoding style class id width height data-src data-original');
  });
  $root.find('a').each((_, el) => {
    const a = $(el);
    const href = absoluteUrl(a.attr('href'), baseUrl);
    if (href) a.attr('href', href);
    else a.removeAttr('href');
    a.attr('target', '_blank');
    a.attr('rel', 'noopener noreferrer nofollow');
    a.removeAttr('style class id');
  });

  const allowed = new Set(['p', 'br', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'strong', 'b', 'em', 'i', 'u', 'a', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'hr']);
  $root.find('*').each((_, el) => {
    const node = $(el);
    const tag = String(el.name || '').toLowerCase();
    if (!allowed.has(tag)) {
      node.replaceWith(node.contents());
      return;
    }
    for (const attr of Object.keys(el.attribs || {})) {
      if (tag === 'a' && ['href', 'target', 'rel'].includes(attr)) continue;
      if (tag === 'img' && ['src', 'alt'].includes(attr)) continue;
      node.removeAttr(attr);
    }
  });
  return $root.html() || '';
}

function isPaulGrahamUrl(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, '').toLowerCase() === 'paulgraham.com';
  } catch {
    return false;
  }
}

const MONTHS = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};
const JAMES_CLEAR_NEWSLETTER_RE = /^\/3-2-1\/(january|february|march|april|may|june|july|august|september|october|november|december)-([1-9]|[12]\d|3[01])-(20\d{2})\/?$/i;

function jamesClearNewsletterTimestamp(value) {
  try {
    const url = new URL(value);
    if (url.hostname.replace(/^www\./, '').toLowerCase() !== 'jamesclear.com') return 0;
    const match = JAMES_CLEAR_NEWSLETTER_RE.exec(url.pathname);
    if (!match) return 0;
    const month = MONTHS[match[1].toLowerCase()];
    const day = Number(match[2]);
    const year = Number(match[3]);
    const date = new Date(Date.UTC(year, month, day, 12, 0, 0));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return 0;
    return date.getTime();
  } catch {
    return 0;
  }
}

function isJamesClearNewsletterUrl(value) {
  return Boolean(jamesClearNewsletterTimestamp(value));
}

function extractPaulGrahamContent(html, baseUrl) {
  if (!isPaulGrahamUrl(baseUrl)) return null;
  const $ = cheerio.load(String(html || ''), { decodeEntities: false });
  const roots = [];
  $('td').each((_, el) => {
    const width = String($(el).attr('width') || '').trim();
    if (width === '435') roots.push($(el));
  });
  $('font').each((_, el) => {
    const face = String($(el).attr('face') || '');
    if (/verdana/i.test(face)) roots.push($(el));
  });

  const candidates = roots
    .map(root => {
      const cleaned = cleanExtractedRoot($, root, baseUrl);
      return { content: cleaned, textLength: stripHtml(cleaned).length };
    })
    .filter(c => c.textLength >= 80)
    .sort((a, b) => b.textLength - a.textLength);

  if (!candidates.length) return null;
  const content = candidates[0].content.replace(/\n{3,}/g, '\n\n').trim();
  const title = decodeEntities(
    metaContent(html, ['og:title', 'twitter:title'])
    || $('td[width="435"] img[alt]').first().attr('alt')
    || $('title').first().text()
    || ''
  ).replace(/\s+/g, ' ').trim();
  const metaImage = absoluteUrl(metaContent(html, ['og:image', 'twitter:image']), baseUrl);
  return {
    title,
    content,
    summary: stripHtml(content).slice(0, 320),
    image: metaImage || firstImage(content, baseUrl),
  };
}

function extractJamesClearNewsletterContent(html, baseUrl) {
  if (!isJamesClearNewsletterUrl(baseUrl)) return null;
  const $ = cheerio.load(String(html || ''), { decodeEntities: false });
  const root = $('.container-outmargin__left .page__content').first();
  if (!root.length) return null;
  const content = cleanExtractedRoot($, root, baseUrl).replace(/\n{3,}/g, '\n\n').trim();
  if (stripHtml(content).length < 80) return null;
  const title = decodeEntities(
    metaContent(html, ['og:title', 'twitter:title'])
    || $('.container-outmargin__left h1').first().text()
    || $('title').first().text()
    || ''
  ).replace(/\s+/g, ' ').replace(/\s-\sJames Clear$/, '').trim();
  const metaImage = absoluteUrl(metaContent(html, ['og:image', 'twitter:image']), baseUrl);
  return {
    title,
    content,
    summary: stripHtml(content).slice(0, 320),
    image: metaImage || firstImage(content, baseUrl),
  };
}

function isTldrNewsletterUrl(value) {
  try {
    const url = new URL(value);
    return url.hostname.replace(/^www\./, '').toLowerCase() === 'tldr.tech'
      && /^\/[a-z0-9-]+\/\d{4}-\d{2}-\d{2}\/?$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function extractTldrNewsletterContent(html, baseUrl) {
  if (!isTldrNewsletterUrl(baseUrl)) return null;
  const $ = cheerio.load(String(html || ''), { decodeEntities: false });
  const sections = [];
  $('.content-center.max-w-xl.mt-5 > section').each((_, el) => {
    if (!$(el).children('article').length) return;
    const content = cleanExtractedRoot($, $(el), baseUrl).trim();
    if (stripHtml(content).length >= 80) sections.push(content);
  });
  if (!sections.length) return null;
  const content = sections.join('\n<hr>\n');
  let summaryText = '';
  $('.content-center.max-w-xl.mt-5 > section > article').each((_, el) => {
    if (summaryText || /\bsponsor(?:ed)?\b/i.test($(el).find('h1,h2,h3,h4').first().text())) return;
    const candidate = stripHtml(cleanExtractedRoot($, $(el), baseUrl));
    if (candidate.length >= 80) summaryText = candidate;
  });
  const title = decodeEntities(
    metaContent(html, ['og:title', 'twitter:title'])
    || $('title').first().text()
    || ''
  ).replace(/\s+/g, ' ').trim();
  const metaImage = absoluteUrl(metaContent(html, ['og:image', 'twitter:image']), baseUrl);
  return {
    title,
    content,
    summary: (summaryText || stripHtml(content)).slice(0, 320),
    image: metaImage || firstImage(content, baseUrl),
  };
}

function extractReadableContent(html, baseUrl) {
  const tldr = extractTldrNewsletterContent(html, baseUrl);
  if (tldr) return tldr;

  const jamesClear = extractJamesClearNewsletterContent(html, baseUrl);
  if (jamesClear && stripHtml(jamesClear.content).length >= 80) return jamesClear;

  const paulGraham = extractPaulGrahamContent(html, baseUrl);
  if (paulGraham && stripHtml(paulGraham.content).length >= 80) return paulGraham;

  const $ = cheerio.load(String(html || ''), { decodeEntities: false });
  const title = decodeEntities(
    metaContent(html, ['og:title', 'twitter:title'])
    || $('title').first().text()
    || ''
  ).replace(/\s+/g, ' ').trim();
  const metaImage = absoluteUrl(metaContent(html, ['og:image', 'twitter:image']), baseUrl);
  const candidates = [];
  $('article,[itemprop="articleBody"],main,.post-content,.entry-content,.article-content,.prose,.markdown-body').each((_, el) => {
    const root = $(el);
    const cleaned = cleanExtractedRoot($, root, baseUrl);
    const text = stripHtml(cleaned);
    if (text.length >= 80) candidates.push({ content: cleaned, textLength: text.length });
  });
  if (!candidates.length) {
    $('body').find('script,style,noscript,iframe,object,embed,form,button,input,select,textarea,svg,canvas,nav,aside,footer,header').remove();
    const paragraphs = [];
    $('body').find('h1,h2,h3,h4,p,blockquote,li,pre,img').each((_, el) => {
      const cleaned = cleanExtractedRoot($, $(el), baseUrl);
      if (stripHtml(cleaned).length >= 12 || /<img/i.test(cleaned)) paragraphs.push(cleaned);
    });
    const content = paragraphs.join('\n');
    const text = stripHtml(content);
    if (text.length >= 80) candidates.push({ content, textLength: text.length });
  }
  candidates.sort((a, b) => b.textLength - a.textLength);
  const content = (candidates[0] && candidates[0].content || '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return {
    title,
    content,
    summary: stripHtml(content).slice(0, 320),
    description: decodeEntities(metaContent(html, ['og:description', 'twitter:description', 'description']) || '').replace(/\s+/g, ' ').trim(),
    image: metaImage || firstImage(content, baseUrl),
  };
}

const ORIGINAL_SUMMARY_MAX = 320;

function isSubstantialSummaryText(text) {
  const cjk = (text.match(/[㐀-鿿]/g) || []).length;
  return text.length >= 40 || cjk >= 16;
}

const SUMMARY_CHROME_PATTERN = /you must be signed in|instantly share code, notes, and snippets|\b(log|sign) (in|up)\b|skip to (main )?content|accept (all )?cookies|we use cookies/i;

function isSummaryChrome(text) {
  return text.length < 200 && SUMMARY_CHROME_PATTERN.test(text);
}

function sameSummaryText(a, b) {
  const norm = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  return Boolean(norm(a)) && norm(a) === norm(b);
}

// A page's first 320 characters are often chrome ("Log in Sign up", release
// tag pickers, mail headers). Build the card summary from real body
// paragraphs, then the page's meta description, then a long heading.
function cleanOriginalSummary({ content = '', description = '', title = '' } = {}) {
  const $ = cheerio.load(String(content || ''), { decodeEntities: false }, false);
  const textOf = el => decodeEntities($(el).text()).replace(/\s+/g, ' ').trim();
  const usable = text => isSubstantialSummaryText(text) && !isSummaryChrome(text) && !sameSummaryText(text, title);
  const paragraphs = [];
  let length = 0;
  $('p,blockquote,li').each((_, el) => {
    if (length >= ORIGINAL_SUMMARY_MAX) return false;
    if ($(el).parents('p,blockquote,li').length) return undefined;
    const text = textOf(el);
    if (!usable(text)) return undefined;
    paragraphs.push(text);
    length += text.length + 1;
    return undefined;
  });
  if (paragraphs.length) return paragraphs.join(' ').slice(0, ORIGINAL_SUMMARY_MAX);
  const meta = String(description || '').replace(/\s+/g, ' ').trim();
  if (usable(meta)) return meta.slice(0, ORIGINAL_SUMMARY_MAX);
  const heading = $('h1,h2,h3').toArray().map(textOf).find(usable);
  if (heading) return heading.slice(0, ORIGINAL_SUMMARY_MAX);
  return stripHtml(content).slice(0, ORIGINAL_SUMMARY_MAX);
}

function hackerNewsOriginalArticleHtml(content) {
  const match = String(content || '').match(/<article class="hn-original-article">([\s\S]*?)<\/article>/i);
  return match ? match[1].replace(/<h2>原文正文<\/h2>/, '') : '';
}

function wechatPlatformIdentity(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'mp.weixin.qq.com') return '';
    const biz = String(url.searchParams.get('__biz') || '').trim();
    const mid = String(url.searchParams.get('mid') || '').trim();
    const idx = String(url.searchParams.get('idx') || '').trim();
    if (biz && mid && idx) return `wechat:${encodeURIComponent(biz)}:${encodeURIComponent(mid)}:${encodeURIComponent(idx)}`;
    const sn = String(url.searchParams.get('sn') || '').trim();
    if (sn) return `wechat:sn:${encodeURIComponent(sn)}`;
    const pathId = /^\/s\/([A-Za-z0-9_-]{6,128})\/?$/.exec(url.pathname);
    return pathId ? `wechat:path:${pathId[1]}` : '';
  } catch {
    return '';
  }
}

function wechatFeedContentScope(item = {}) {
  const suppliedBody = item.contentEncoded || item['content:encoded'];
  if (String(suppliedBody || '').trim()) return 'feed-body';
  if ([item.content, item.summary, item.description].some(value => String(value || '').trim())) return 'summary';
  return 'unknown';
}

function canonicalPodcastEpisodeUrl(value, baseUrl = '') {
  const resolved = absoluteUrl(value, baseUrl);
  if (!resolved) return '';
  try {
    const parsed = new URL(resolved);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function podcastCatalogKeyForSource(source = {}, baseUrl = '') {
  const explicit = String(source && source.catalogKey || '').trim();
  if (/^podcast:[a-z0-9_-]{3,80}$/.test(explicit)) return explicit;
  const sourceUrl = (Array.isArray(source && source.feeds) && source.feeds[0]) || baseUrl || '';
  if (typeof sourceDiscovery.verifiedShowKeyForFeedUrl === 'function') {
    const matched = sourceDiscovery.verifiedShowKeyForFeedUrl(sourceUrl);
    return /^podcast:[a-z0-9_-]{3,80}$/.test(matched) ? matched : '';
  }
  return '';
}

function podcastPlatformIdentity(item = {}, source = {}, baseUrl = '') {
  const catalogKey = podcastCatalogKeyForSource(source, baseUrl);
  if (!catalogKey) return '';
  const guid = String(item && item.guid || '').trim();
  if (guid) {
    const hash = crypto.createHash('sha256').update(guid).digest('hex').slice(0, 32);
    return `${catalogKey}:guid:${hash}`;
  }
  const canonicalUrl = canonicalPodcastEpisodeUrl(item && item.link, baseUrl);
  if (canonicalUrl) {
    const hash = crypto.createHash('sha256').update(canonicalUrl).digest('hex').slice(0, 32);
    return `${catalogKey}:url:${hash}`;
  }
  return '';
}

const xiaoyuzhouPlatformIdentity = store.xiaoyuzhouIdentityFromLink;

function resolveVerifiedXyzfmShow(source = {}, feedUrl = '') {
  const key = String(source && source.catalogKey || '').trim();
  if (key && typeof sourceDiscovery.resolveVerifiedShowConfig === 'function') {
    const byKey = sourceDiscovery.resolveVerifiedShowConfig(key);
    if (byKey && byKey.verificationType === 'xyzfm') return byKey;
  }
  const candidateUrl = String(feedUrl || (Array.isArray(source && source.feeds) && source.feeds[0]) || '').trim();
  if (candidateUrl && typeof sourceDiscovery.verifiedShowForFeedUrl === 'function') {
    const byUrl = sourceDiscovery.verifiedShowForFeedUrl(candidateUrl);
    if (byUrl && byUrl.verificationType === 'xyzfm') return byUrl;
  }
  return null;
}

function podcastFeedContentScope(item = {}) {
  const suppliedBody = item.contentEncoded || item['content:encoded'];
  if (String(suppliedBody || '').trim()) return 'feed-body';
  if ([item.content, item.summary, item.description, item.itunes && item.itunes.summary].some(value => String(value || '').trim())) {
    return 'summary';
  }
  return 'unknown';
}

function normalizeItem(item, source, context = {}) {
  const hnItemId = isHackerNewsSource(source) ? hackerNewsItemIdFromFeedItem(item) : '';
  const link = isHackerNewsSource(source) ? (hackerNewsArticleUrlFromItem(item) || item.link || item.guid || '') : (item.link || item.guid || '');
  const baseUrl = link || source.siteUrl || '';
  const mediaGroup = Array.isArray(item.mediaGroup) ? item.mediaGroup[0] : item.mediaGroup;
  const groupDescription = mediaGroup && mediaGroup['media:description'];
  const mediaDescription = Array.isArray(groupDescription)
    ? groupDescription.find(value => typeof value === 'string') || ''
    : typeof groupDescription === 'string' ? groupDescription : '';
  const youtubePodcastContent = source && source.category === 'podcast'
    ? youtubePodcastDescriptionHtml(mediaDescription, link)
    : '';
  const rawContent = youtubePodcastContent || item.contentEncoded || item['content:encoded'] || item.content || item.summary || item.description || (item.itunes && item.itunes.summary) || mediaDescription || '';
  const content = normalizeFeedContent(rawContent, baseUrl);
  const wechatIdentity = wechatPlatformIdentity(link) || wechatPlatformIdentity(item.guid);
  const xyzfmShow = !wechatIdentity ? resolveVerifiedXyzfmShow(source, context.feedUrl) : null;
  const xyzfmIdentity = xyzfmShow
    ? (xiaoyuzhouPlatformIdentity(link, xyzfmShow.pid) || xiaoyuzhouPlatformIdentity(item.guid, xyzfmShow.pid))
    : '';
  const hashedPodcastIdentity = (!wechatIdentity && !xyzfmIdentity) ? podcastPlatformIdentity(item, source, baseUrl) : '';
  const rawGuid = typeof item.guid === 'string'
    ? item.guid.trim()
    : (item.guid && typeof item.guid === 'object' && typeof item.guid._ === 'string' ? item.guid._.trim() : '');
  const plainPodcastIdentity = !wechatIdentity && !xyzfmIdentity && !hashedPodcastIdentity && source && source.category === 'podcast' && rawGuid
    ? (rawGuid.length <= 200
      ? `podcast:guid:${rawGuid}`
      : `podcast:guid:sha256:${crypto.createHash('sha256').update(rawGuid).digest('hex')}`)
    : '';
  const podcastIdentity = xyzfmIdentity || hashedPodcastIdentity || plainPodcastIdentity;
  const platformIdentity = wechatIdentity || podcastIdentity;
  const contentScope = wechatIdentity
    ? wechatFeedContentScope(item)
    : xyzfmIdentity
      ? (String(rawContent || '').trim() ? 'show-notes' : 'unknown')
      : hashedPodcastIdentity
        ? podcastFeedContentScope(item)
        : 'unknown';
  const idKey = hnItemId
    ? `hn:${hnItemId}`
    : (xyzfmIdentity || hashedPodcastIdentity)
      ? (xyzfmIdentity || hashedPodcastIdentity)
      : (item.guid || link || item.title || '');
  const id = crypto.createHash('md5').update(source.id + '|' + idKey).digest('hex');
  const text = stripHtml(content);
  const summaryText = youtubePodcastContent ? stripHtml(mediaDescription) : text;
  let image = firstImage(content, baseUrl) || null;
  if (!image && item.itunes && item.itunes.image) image = item.itunes.image;
  if (!image && item.mediaThumbnail && item.mediaThumbnail.$ && item.mediaThumbnail.$.url) image = item.mediaThumbnail.$.url;
  if (!image && mediaGroup && mediaGroup['media:thumbnail']) {
    const thumbnails = Array.isArray(mediaGroup['media:thumbnail']) ? mediaGroup['media:thumbnail'] : [mediaGroup['media:thumbnail']];
    const thumbnail = thumbnails.find(value => value && value.$ && value.$.url);
    if (thumbnail) image = thumbnail.$.url;
  }
  if (!image && Array.isArray(item.mediaContent)) {
    const mc = item.mediaContent.find(m => m.$ && m.$.url && /image|jpg|jpeg|png|webp/i.test((m.$.medium || '') + (m.$.type || '') + m.$.url));
    if (mc) image = mc.$.url;
  }
  image = absoluteUrl(image, baseUrl);
  let audio = null;
  if (item.enclosure && item.enclosure.url && (
    /audio/i.test(item.enclosure.type || '')
    || (!item.enclosure.type && /\.(?:aac|m4a|mp3|ogg|opus|wav)(?:$|[?#])/i.test(String(item.enclosure.url)))
  )) {
    const resolvedAudioUrl = absoluteUrl(item.enclosure.url, baseUrl);
    if (resolvedAudioUrl && /^https?:\/\//i.test(resolvedAudioUrl)) {
      audio = {
        url: resolvedAudioUrl,
        type: String(item.enclosure.type || 'audio/mpeg').trim() || 'audio/mpeg',
      };
    }
  }
  const rawAuthor = source && source.category === 'podcast' && item.itunes && item.itunes.author
    ? item.itunes.author
    : (item.creator || item.dcCreator || item.author || (item.itunes && item.itunes.author));
  const published = item.isoDate || item.pubDate || null;
  const entry = decorateEntry({
    id,
    sourceId: source.id,
    title: stripHtml(item.title || '(无标题)').slice(0, 300) || '(无标题)',
    link,
    author: normalizeFeedAuthor(rawAuthor || context.feedAuthor),
    published,
    publishedTs: published ? Date.parse(published) || 0 : 0,
    summary: summaryText.slice(0, 320),
    content,
    image,
    audio,
    platformIdentity,
    contentScope,
  });
  if (item[RAW_FETCH_EVIDENCE]) entry[RAW_FETCH_EVIDENCE] = item[RAW_FETCH_EVIDENCE];
  if (hnItemId) entry.hnFeedUrl = context.feedUrl || '';
  return entry;
}

function normalizeFeedAuthor(value) {
  if (Array.isArray(value)) {
    return value.map(normalizeFeedAuthor).filter(Boolean).join('、').slice(0, 240);
  }
  if (value && typeof value === 'object') {
    return normalizeFeedAuthor(value.name || value._ || value.title || '');
  }
  return stripHtml(String(value || '')).replace(/\s+/g, ' ').trim().slice(0, 240);
}

function hasFullEssayContent(entries) {
  return (entries || []).some(entry => stripHtml(entry.content).length >= 600);
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length || 1) }, worker));
  return results;
}

async function hydratePaulGrahamEntry(entry) {
  const originalLength = stripHtml(entry.content).length;
  if (!entry || !entry.link || !isPaulGrahamUrl(entry.link)) return entry;
  try {
    const url = publicHttpUrl(entry.link);
    const fetched = await fetchHtmlWithManualRedirects(url, 15000);
    const extracted = extractReadableContent(fetched.html, fetched.finalUrl);
    const extractedLength = stripHtml(extracted.content).length;
    if (extractedLength < 80 || extractedLength < originalLength * 0.8) return entry;
    const hydrated = {
      ...entry,
      title: entry.title || extracted.title || '(无标题)',
      summary: extracted.summary || entry.summary,
      content: extracted.content,
      image: extracted.image || entry.image,
    };
    hydrated[RAW_FETCH_EVIDENCE] = {
      requestUrl: url,
      finalUrl: fetched.finalUrl,
      statusCode: fetched.status,
      contentType: fetched.contentType,
      charset: fetched.charset,
      responseMeta: fetched.responseMeta,
      buffer: fetched.buffer,
    };
    return hydrated;
  } catch {
    return entry;
  }
}

function formatHackerNewsDate(value) {
  const time = Date.parse(value || '');
  if (!Number.isFinite(time)) return '';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(time));
  } catch {
    return '';
  }
}

function hackerNewsCommentTextHtml(comment) {
  const text = String(comment && comment.text || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length > 760) return `<p>${escapeHtmlForHtml(`${text.slice(0, 760)}...`)}</p>`;
  const html = String(comment && comment.content || '').trim();
  return html || `<p>${escapeHtmlForHtml(text)}</p>`;
}

function hackerNewsCommentListHtml(comments) {
  return (comments || []).map(comment => {
    const meta = [
      comment.author ? escapeHtmlForHtml(comment.author) : '',
      formatHackerNewsDate(comment.published),
      comment.link ? linkHtml(comment.link, '评论链接') : '',
    ].filter(Boolean).join(' · ');
    const body = hackerNewsCommentTextHtml(comment);
    if (!body) return '';
    return [
      '<li class="hn-comment">',
      meta ? `<div class="hn-comment-meta">${meta}</div>` : '',
      `<blockquote>${body}</blockquote>`,
      '</li>',
    ].join('');
  }).filter(Boolean).join('');
}

function hackerNewsEntryContent(entry, discussion = {}) {
  const baseStats = hackerNewsEntryStats(entry);
  const stats = {
    points: discussion.points || baseStats.points,
    comments: discussion.commentsCount || baseStats.comments,
  };
  const itemId = hackerNewsItemIdFromEntry(entry);
  const threadUrl = discussion.threadUrl || hackerNewsThreadUrl(itemId);
  const articleLink = entry && entry.link && !isHackerNewsItemUrl(entry.link) ? linkHtml(entry.link, '原文') : '';
  const threadLink = threadUrl ? linkHtml(threadUrl, 'HN 讨论') : '';
  const submitter = discussion.author || (entry && entry.author) || '';
  const rows = [
    articleLink ? `<li><strong>原文</strong><span>${articleLink}</span></li>` : '',
    threadLink ? `<li><strong>讨论</strong><span>${threadLink}</span></li>` : '',
    submitter ? `<li><strong>提交者</strong><span>${escapeHtmlForHtml(submitter)}</span></li>` : '',
    stats.points ? `<li><strong>Points</strong><span>${stats.points}</span></li>` : '',
    stats.comments ? `<li><strong>Comments</strong><span>${stats.comments}</span></li>` : '',
  ].filter(Boolean).join('');
  const authorReplies = hackerNewsCommentListHtml(discussion.authorReplies || []);
  const comments = hackerNewsCommentListHtml(discussion.comments || []);
  const storyText = discussion.storyTextHtml && stripHtml(discussion.storyTextHtml).length ? discussion.storyTextHtml : '';
  const originalMeta = stripHtml(entry && entry.content || '').length ? entry.content : '';
  return [
    '<article class="hackernews-brief">',
    '<h2>Hacker News 线索</h2>',
    rows ? `<ul class="hn-meta-list">${rows}</ul>` : '',
    originalMeta && !/class=["']hackernews-brief["']/i.test(originalMeta) ? `<section class="hn-feed-meta">${originalMeta}</section>` : '',
    storyText ? '<h2>提交正文</h2>' : '',
    storyText ? `<section class="hn-story-text">${storyText}</section>` : '',
    authorReplies ? '<h2>作者回复</h2>' : '',
    authorReplies ? `<ol class="hn-comment-list hn-author-replies">${authorReplies}</ol>` : '',
    comments ? '<h2>讨论摘录</h2>' : '',
    comments ? `<ol class="hn-comment-list">${comments}</ol>` : '',
    !authorReplies && !comments && stats.comments ? '<p>HN 讨论区有评论，但本次刷新没有取到可用的评论正文。</p>' : '',
    !stats.comments ? '<p>当前还没有 HN 评论。</p>' : '',
    '</article>',
  ].filter(Boolean).join('');
}

// hnrss item bodies are just "Article URL: … Comments URL: … Points: n
// # Comments: n"; the stats are already in the summary prefix.
function stripHackerNewsFeedBoilerplate(text) {
  return String(text || '')
    .replace(/(Article|Comments) URL:\s*\S+/gi, ' ')
    .replace(/(Points|# Comments):\s*\d+/gi, ' ')
    .replace(/(^|。)\s*Comments\s*$/i, '$1')
    .replace(/\s+/g, ' ')
    .replace(/[。\s]+$/, '')
    .trim();
}

function hackerNewsSummary(entry, discussion = {}) {
  const baseStats = hackerNewsEntryStats(entry);
  const stats = {
    points: discussion.points || baseStats.points,
    comments: discussion.commentsCount || baseStats.comments,
  };
  const authorText = (discussion.authorReplies || []).map(comment => comment.text).find(Boolean);
  const commentText = (discussion.comments || []).map(comment => comment.text).find(Boolean);
  const storyText = stripHtml(discussion.storyTextHtml || '').replace(/\s+/g, ' ').trim();
  const lead = authorText ? `作者回复：${authorText}` : (commentText ? `讨论摘录：${commentText}` : (storyText || stripHackerNewsFeedBoilerplate(stripHtml(entry && entry.summary || entry && entry.content || ''))));
  const prefix = [
    stats.points ? `${stats.points} points` : '',
    stats.comments ? `${stats.comments} comments` : '',
  ].filter(Boolean).join(' / ');
  return [prefix ? `Hacker News：${prefix}` : 'Hacker News', lead]
    .filter(Boolean)
    .join('。')
    .slice(0, 320);
}

function hackerNewsDocumentComponents(entry, discussion = {}) {
  const stats = hackerNewsEntryStats(entry);
  const commentProjection = comment => ({
    id: String(comment && comment.id || ''),
    author: String(comment && comment.author || ''),
    text: String(comment && comment.text || ''),
  });
  return [
    {
      type: 'submitted-text',
      content: String(discussion.storyTextHtml || entry && entry.content || entry && entry.summary || ''),
    },
    {
      type: 'author-replies',
      content: (discussion.authorReplies || []).map(commentProjection),
    },
    {
      type: 'discussion-summary',
      content: {
        points: Number(discussion.points || stats.points) || 0,
        commentsCount: Number(discussion.commentsCount || stats.comments) || 0,
        comments: (discussion.comments || []).map(commentProjection),
      },
    },
  ];
}

function withHackerNewsDocumentComponents(result, entry, discussion = {}) {
  result[DOCUMENT_SOURCE_COMPONENTS] = hackerNewsDocumentComponents(entry, discussion);
  return result;
}

function parseHackerNewsCommentItem(item, threadUrl) {
  const rawContent = item && (item.contentEncoded || item['content:encoded'] || item.content || item.summary || item.description) || '';
  const baseUrl = item && (item.link || item.guid) || threadUrl || '';
  const content = normalizeFeedContent(rawContent, baseUrl);
  const text = stripHtml(content).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return {
    id: item && (item.guid || item.id || item.link) || '',
    author: item && (item.creator || item.dcCreator || item.author) || '',
    published: item && (item.isoDate || item.pubDate) || '',
    link: item && (item.link || item.guid) || '',
    content,
    text,
  };
}

function hackerNewsApiItemUrl(itemId) {
  return `https://hacker-news.firebaseio.com/v0/item/${encodeURIComponent(itemId)}.json`;
}

async function fetchHackerNewsApiItem(itemId) {
  const item = await fetchJson(hackerNewsApiItemUrl(itemId), 8000);
  return item && typeof item === 'object' && !item.deleted && !item.dead ? item : null;
}

function hackerNewsApiCommentToComment(item) {
  if (!item || item.deleted || item.dead || item.type !== 'comment' || !item.text) return null;
  const content = normalizeFeedContent(item.text, hackerNewsThreadUrl(item.id));
  const text = stripHtml(content).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return {
    id: String(item.id || ''),
    author: item.by || '',
    published: item.time ? new Date(item.time * 1000).toISOString() : '',
    link: hackerNewsThreadUrl(item.id),
    content,
    text,
  };
}

async function fetchHackerNewsApiComments(ids, limit) {
  const targetIds = (ids || []).slice(0, limit).filter(Boolean);
  const items = await mapLimit(targetIds, 6, id => fetchHackerNewsApiItem(id).catch(() => null));
  return items
    .map(hackerNewsApiCommentToComment)
    .filter(Boolean);
}

function hackerNewsAlgoliaCommentToComment(hit) {
  if (!hit || !hit.comment_text) return null;
  const id = String(hit.objectID || hit.id || '').trim();
  const content = normalizeFeedContent(hit.comment_text, id ? hackerNewsThreadUrl(id) : '');
  const text = stripHtml(content).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return {
    id,
    author: hit.author || '',
    published: hit.created_at || '',
    link: id ? hackerNewsThreadUrl(id) : '',
    content,
    text,
  };
}

async function fetchHackerNewsAlgoliaAuthorReplies(itemId, author) {
  if (!itemId || !author) return [];
  const url = [
    'https://hn.algolia.com/api/v1/search_by_date?',
    `tags=comment,author_${encodeURIComponent(author)},story_${encodeURIComponent(itemId)}`,
    `&hitsPerPage=${HACKERNEWS_AUTHOR_REPLY_LIMIT}`,
  ].join('');
  const data = await fetchJson(url, 6000);
  return uniqueHackerNewsComments((data && data.hits || [])
    .map(hackerNewsAlgoliaCommentToComment)
    .filter(Boolean))
    .slice(0, HACKERNEWS_AUTHOR_REPLY_LIMIT);
}

async function fetchHackerNewsApiDiscussion(itemId) {
  const story = await fetchHackerNewsApiItem(itemId);
  if (!story) throw new Error('HN API item not found');
  const threadUrl = hackerNewsThreadUrl(itemId);
  const author = story.by || '';
  const storyTextHtml = story.text ? normalizeFeedContent(story.text, threadUrl) : '';
  const comments = await fetchHackerNewsApiComments(story.kids || [], HACKERNEWS_API_COMMENT_FETCH_LIMIT);
  let authorReplies = [];
  if (author) {
    try {
      authorReplies = await fetchHackerNewsAlgoliaAuthorReplies(itemId, author);
    } catch { authorReplies = []; }
  }
  const authorReplyKeys = new Set(authorReplies.map(comment => comment.id || `${comment.author}|${comment.text.slice(0, 80)}`));
  return {
    threadUrl,
    author,
    points: story.score || 0,
    commentsCount: story.descendants || 0,
    storyTextHtml,
    authorReplies,
    comments: comments
      .filter(comment => !authorReplyKeys.has(comment.id || `${comment.author}|${comment.text.slice(0, 80)}`))
      .slice(0, HACKERNEWS_DISCUSSION_COMMENT_LIMIT),
    story,
  };
}

function uniqueHackerNewsComments(comments) {
  const seen = new Set();
  return (comments || []).filter(comment => {
    const key = comment.id || `${comment.author}|${comment.text.slice(0, 80)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function fetchHackerNewsThreadComments(itemId, threadUrl) {
  const feed = await parseRssUrl(`https://hnrss.org/item?id=${encodeURIComponent(itemId)}&count=${HACKERNEWS_THREAD_COMMENT_FETCH_COUNT}`);
  return uniqueHackerNewsComments((feed.items || [])
    .map(item => parseHackerNewsCommentItem(item, threadUrl))
    .filter(Boolean));
}

async function fetchHackerNewsAuthorReplies(itemId, author, threadUrl) {
  if (!author) return [];
  const feed = await parseRssUrl(`https://hnrss.org/item?id=${encodeURIComponent(itemId)}&author=${encodeURIComponent(author)}&count=${HACKERNEWS_AUTHOR_REPLY_LIMIT}`);
  return uniqueHackerNewsComments((feed.items || [])
    .map(item => parseHackerNewsCommentItem(item, threadUrl))
    .filter(Boolean));
}

async function hydrateHackerNewsEntry(entry, { allowAuthorLookup = false } = {}) {
  if (!isHackerNewsEntry(entry)) return entry;
  const itemId = hackerNewsItemIdFromEntry(entry);
  const threadUrl = hackerNewsThreadUrl(itemId);
  const stats = hackerNewsEntryStats(entry);
  if (!itemId) {
    return withHackerNewsDocumentComponents({
      ...entry,
      summary: hackerNewsSummary(entry),
      content: hackerNewsEntryContent(entry, { threadUrl }),
    }, entry, { threadUrl });
  }

  try {
    const discussion = await fetchHackerNewsApiDiscussion(itemId);
    const link = entry.link && !isHackerNewsItemUrl(entry.link)
      ? entry.link
      : (discussion.story && discussion.story.url || entry.link || threadUrl);
    return withHackerNewsDocumentComponents({
      ...entry,
      link,
      author: discussion.author || entry.author,
      summary: hackerNewsSummary(entry, discussion),
      content: hackerNewsEntryContent({ ...entry, link, author: discussion.author || entry.author }, discussion),
    }, entry, discussion);
  } catch { /* fall back to HNRSS thread feed */ }

  try {
    const allComments = await fetchHackerNewsThreadComments(itemId, threadUrl);
    let authorReplies = entry.author
      ? allComments.filter(comment => comment.author && comment.author.toLowerCase() === entry.author.toLowerCase())
      : [];
    if (!authorReplies.length && allowAuthorLookup && entry.author) {
      try {
        authorReplies = await fetchHackerNewsAuthorReplies(itemId, entry.author, threadUrl);
      } catch { /* keep general thread comments */ }
    }
    authorReplies = uniqueHackerNewsComments(authorReplies).slice(0, HACKERNEWS_AUTHOR_REPLY_LIMIT);
    const authorReplyKeys = new Set(authorReplies.map(comment => comment.id || `${comment.author}|${comment.text.slice(0, 80)}`));
    const comments = allComments
      .filter(comment => !authorReplyKeys.has(comment.id || `${comment.author}|${comment.text.slice(0, 80)}`))
      .slice(0, HACKERNEWS_DISCUSSION_COMMENT_LIMIT);
    const discussion = { threadUrl, authorReplies, comments };
    return withHackerNewsDocumentComponents({
      ...entry,
      summary: hackerNewsSummary(entry, discussion),
      content: hackerNewsEntryContent(entry, discussion),
    }, entry, discussion);
  } catch {
    const discussion = { threadUrl };
    return withHackerNewsDocumentComponents({
      ...entry,
      summary: hackerNewsSummary(entry),
      content: hackerNewsEntryContent(entry, discussion),
    }, entry, discussion);
  }
}

async function hydrateHackerNewsEntries(entries) {
  const hydrated = [];
  let fetched = 0;
  for (const entry of entries || []) {
    const stats = hackerNewsEntryStats(entry);
    const shouldFetchDiscussion = fetched < HACKERNEWS_DISCUSSION_FETCH_LIMIT
      && hackerNewsItemIdFromEntry(entry)
      && (stats.comments > 0 || fetched < HACKERNEWS_AUTHOR_LOOKUP_LIMIT);
    if (shouldFetchDiscussion) {
      hydrated.push(await hydrateHackerNewsEntry(entry, { allowAuthorLookup: fetched < HACKERNEWS_AUTHOR_LOOKUP_LIMIT }));
      fetched += 1;
    } else {
      const discussion = { threadUrl: hackerNewsThreadUrl(hackerNewsItemIdFromEntry(entry)) };
      hydrated.push(withHackerNewsDocumentComponents({
        ...entry,
        summary: hackerNewsSummary(entry),
        content: hackerNewsEntryContent(entry, discussion),
      }, entry, discussion));
    }
  }
  return hydrated;
}

function isAihotDailySource(source) {
  return Boolean(source && source.id === AIHOT_DAILY_SOURCE_ID);
}

function isAihotDailyFullContent(content) {
  const html = String(content || '');
  if (!AIHOT_DAILY_FULL_CONTENT_RE.test(html)) return false;
  // Assembled digests always carry section headings; bare shell HTML is not "full".
  return /<h2[\s>]/i.test(html) || stripHtml(html).length >= 160;
}

function aihotDailyDateFromEntry(entry) {
  if (!entry || typeof entry !== 'object') return '';
  const candidates = [
    entry.guid,
    entry.link,
    entry.title,
    entry.id,
  ].map(value => String(value || ''));
  for (const candidate of candidates) {
    const match = candidate.match(AIHOT_DAILY_DATE_RE);
    if (match) return match[1];
  }
  return '';
}

function buildAihotDailyHtml(daily) {
  const date = String(daily && daily.date || '').trim();
  const canonical = String(
    (daily && daily.links && daily.links.aihot)
    || (date ? `https://aihot.virxact.com/daily/${date}` : 'https://aihot.virxact.com/daily')
  ).trim();
  const lead = String(daily && daily.lead || '').trim();
  const sections = Array.isArray(daily && daily.sections) ? daily.sections : [];
  const parts = [
    '<article class="aihot-daily-brief">',
    date
      ? `<p class="aihot-daily-meta"><strong>AI HOT 日报</strong> · ${escapeHtmlForHtml(date)}</p>`
      : '<p class="aihot-daily-meta"><strong>AI HOT 日报</strong></p>',
  ];
  if (lead) {
    parts.push(`<p class="aihot-daily-lead">${escapeHtmlForHtml(lead)}</p>`);
  }
  for (const section of sections) {
    const label = String(section && section.label || '').trim();
    const items = Array.isArray(section && section.items) ? section.items : [];
    if (!label && !items.length) continue;
    if (label) parts.push(`<h2>${escapeHtmlForHtml(label)}</h2>`);
    for (const item of items) {
      const title = String(item && item.title || '').trim();
      const summary = String(item && item.summary || '').trim();
      const itemLinks = (item && item.links && typeof item.links === 'object') ? item.links : {};
      const sourceUrl = String(itemLinks.original || '').trim();
      const sourceName = String(item && item.source && item.source.name || '').trim();
      const permalink = String(itemLinks.aihot || '').trim();
      if (!title && !summary) continue;
      if (title) {
        const safeTitle = escapeHtmlForHtml(title);
        if (sourceUrl) {
          parts.push(`<h3><a href="${escapeHtmlForHtml(sourceUrl)}" rel="noopener noreferrer" target="_blank">${safeTitle}</a></h3>`);
        } else {
          parts.push(`<h3>${safeTitle}</h3>`);
        }
      }
      if (summary) parts.push(`<p>${escapeHtmlForHtml(summary)}</p>`);
      if (sourceName || permalink) {
        const sourceBits = [];
        if (sourceName) sourceBits.push(escapeHtmlForHtml(sourceName));
        if (permalink) {
          sourceBits.push(`<a href="${escapeHtmlForHtml(permalink)}" rel="noopener noreferrer" target="_blank">AI HOT</a>`);
        }
        parts.push(`<p class="aihot-daily-source">${sourceBits.join(' · ')}</p>`);
      }
    }
  }
  parts.push(
    `<p class="aihot-daily-footer"><a href="${escapeHtmlForHtml(canonical)}" rel="noopener noreferrer" target="_blank">在 AI HOT 查看完整日报</a></p>`,
    '</article>',
  );
  return parts.join('');
}

function aihotDailySummaryFromHtml(html, fallback = '') {
  const text = stripHtml(html).replace(/\s+/g, ' ').trim();
  if (!text) return String(fallback || '').slice(0, 320);
  return text.slice(0, 320);
}

async function fetchAihotDailyJson(date, dependencies = {}) {
  const fetchTextFn = dependencies.fetchText || fetchText;
  const url = `${AIHOT_DAILY_API_BASE}/${encodeURIComponent(date)}`;
  const text = await fetchTextFn(url, TIMEOUT_MS, MAX_TEXT_RESPONSE_BYTES, {
    headers: AIHOT_DAILY_API_HEADERS,
  });
  const payload = JSON.parse(text);
  const report = payload && typeof payload === 'object' ? payload.report : null;
  if (!report || typeof report !== 'object') throw new Error('aihot daily: invalid payload');
  return report;
}

async function hydrateAihotDailyEntry(entry, dependencies = {}) {
  if (!entry) return entry;
  if (isAihotDailyFullContent(entry.content)) return entry;
  const date = aihotDailyDateFromEntry(entry);
  if (!date) return entry;
  const fetchDaily = dependencies.fetchAihotDailyJson || fetchAihotDailyJson;
  try {
    const daily = await fetchDaily(date, dependencies);
    const content = buildAihotDailyHtml(daily);
    if (!isAihotDailyFullContent(content)) return entry;
    return {
      ...entry,
      link: entry.link || (daily.links && daily.links.aihot) || `https://aihot.virxact.com/daily/${date}`,
      summary: aihotDailySummaryFromHtml(content, entry.summary),
      content,
    };
  } catch {
    // E2: keep RSS teaser when API enrichment fails; later refresh can backfill.
    return entry;
  }
}

async function hydrateAihotDailyEntries(entries, dependencies = {}) {
  return mapLimit(entries || [], 3, entry => hydrateAihotDailyEntry(entry, dependencies));
}

async function hydrateSourceEntries(source, entries) {
  if (isHackerNewsSource(source)) return hydrateHackerNewsEntries(entries);
  if (isAihotDailySource(source)) return hydrateAihotDailyEntries(entries);
  if (!source || source.id !== 'paulgraham') return entries;
  const hydrated = await mapLimit(entries, 4, hydratePaulGrahamEntry);
  if (!hasFullEssayContent(hydrated)) throw new Error('Paul Graham feed did not provide full essay content');
  return hydrated;
}

function storedEntryForCache(entry) {
  if (store.isEntryDeleted(entry.id)) return null;
  const stored = store.getEntry(entry.id);
  if (!stored) return decorateEntry(entry);
  const merged = {
    ...entry,
    ...stored,
    content: isPaperSourceEntry(entry) ? (entry.content || stored.content || '') : (stored.content || entry.content || ''),
    summary: isPaperSourceEntry(entry) ? (entry.summary || stored.summary || '') : (stored.summary || entry.summary || ''),
    image: stored.image || entry.image || null,
    audio: stored.audio || entry.audio || null,
  };
  return decorateEntry(merged);
}

function changedEntriesAfterUpsert(previousHashes, cachedEntries) {
  return (cachedEntries || []).filter(entry => {
    if (!entry || !entry.id) return false;
    const previousHash = previousHashes.get(entry.id);
    return !previousHash || previousHash !== entry.contentHash;
  });
}

function newestEntries(entries, limit) {
  return (entries || [])
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (b.entry.publishedTs - a.entry.publishedTs) || a.index - b.index)
    .slice(0, limit)
    .map(item => item.entry);
}

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

async function cancelResponseBody(response) {
  try { await response?.body?.cancel(); } catch { /* connection is already closed */ }
}

async function readResponseBuffer(response, maxBytes = MAX_TEXT_RESPONSE_BYTES) {
  const contentLength = Number.parseInt(response.headers.get('content-length') || '', 10);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await cancelResponseBody(response);
    const error = new Error(`Response too large (${contentLength} bytes)`);
    error.statusCode = 413;
    throw error;
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      const error = new Error(`Response too large (>${maxBytes} bytes)`);
      error.statusCode = 413;
      throw error;
    }
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  let readerCancelled = false;
  const cancelReader = async () => {
    if (readerCancelled) return;
    readerCancelled = true;
    await reader.cancel().catch(() => {});
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await cancelReader();
        const error = new Error(`Response too large (>${maxBytes} bytes)`);
        error.statusCode = 413;
        throw error;
      }
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    await cancelReader();
    throw error;
  }
  return Buffer.concat(chunks, total);
}

async function closeDispatcher(dispatcher, error = null) {
  if (!dispatcher) return;
  try {
    if (error && typeof dispatcher.destroy === 'function') dispatcher.destroy(error);
    else if (typeof dispatcher.close === 'function') await dispatcher.close();
  } catch { /* the request already tore down the dispatcher */ }
}

async function fetchPublicBuffer(startUrl, options = {}, dependencies = {}) {
  const now = dependencies.now || Date.now;
  const resolveTarget = dependencies.resolvePublicTarget || resolvePublicTarget;
  const createDispatcher = dependencies.createDispatcher || createPinnedDispatcher;
  const fetchImpl = dependencies.fetch || globalThis.fetch;
  const deadline = Number.isFinite(options.deadline)
    ? options.deadline
    : now() + (Number.isFinite(options.timeout) ? options.timeout : TIMEOUT_MS);
  const maxBytes = Number.isFinite(options.maxBytes) ? options.maxBytes : MAX_TEXT_RESPONSE_BYTES;
  const maxRedirects = Number.isFinite(options.maxRedirects) ? Math.max(0, options.maxRedirects) : 6;
  const method = String(options.method || 'GET').trim().toUpperCase();
  if (!['GET', 'HEAD', 'POST'].includes(method)) {
    const error = new Error(`Unsupported request method ${method}`);
    error.statusCode = 400;
    throw error;
  }
  let current = publicHttpUrl(startUrl);

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    remainingDeadlineMs(deadline, now);
    const target = await resolveTarget(current, { deadline, now });
    const dispatcher = createDispatcher(target);
    let response;
    try {
      response = await fetchImpl(target.url, {
        method,
        headers: options.headers || BROWSER_HEADERS,
        body: method === 'GET' || method === 'HEAD' ? undefined : options.body,
        signal: AbortSignal.timeout(remainingDeadlineMs(deadline, now)),
        redirect: 'manual',
        dispatcher,
      });
    } catch (error) {
      await closeDispatcher(dispatcher, error);
      throw error;
    }

    const location = response.headers.get('location');
    if (location && response.status >= 300 && response.status < 400) {
      await cancelResponseBody(response);
      await closeDispatcher(dispatcher);
      if (redirectCount >= maxRedirects) throw new Error('too many redirects');
      current = publicHttpUrl(new URL(location, target.url).toString());
      continue;
    }

    if (!response.ok) {
      await cancelResponseBody(response);
      await closeDispatcher(dispatcher);
      return { url: target.url, status: response.status, headers: response.headers, buffer: Buffer.alloc(0) };
    }

    try {
      const buffer = await readResponseBuffer(response, maxBytes);
      return { url: target.url, status: response.status, headers: response.headers, buffer };
    } finally {
      await closeDispatcher(dispatcher);
    }
  }
  throw new Error('too many redirects');
}

function responseHeaderValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return String(headers.get(name) || '');
  const target = String(name || '').toLowerCase();
  const key = Object.keys(headers).find(candidate => candidate.toLowerCase() === target);
  return key ? String(headers[key] || '') : '';
}

function normalizeTextEncoding(value) {
  const label = String(value || '').trim().replace(/^['"]|['"]$/g, '').toLowerCase();
  if (!label) return '';
  if (['utf8', 'utf-8'].includes(label)) return 'utf-8';
  if (['utf16', 'utf-16', 'utf16le', 'utf-16le', 'ucs2', 'ucs-2'].includes(label)) return 'utf-16le';
  if (['utf16be', 'utf-16be'].includes(label)) return 'utf-16be';
  if (['iso-8859-1', 'iso8859-1', 'latin1', 'latin-1', 'cp1252', 'windows-1252'].includes(label)) {
    return 'windows-1252';
  }
  return label;
}

function supportedTextEncoding(value) {
  const encoding = normalizeTextEncoding(value);
  if (!encoding) return '';
  try {
    new TextDecoder(encoding);
    return encoding;
  } catch {
    return '';
  }
}

function declaredTextEncoding(buffer, headers) {
  const contentType = responseHeaderValue(headers, 'content-type');
  const headerMatch = /\bcharset\s*=\s*["']?\s*([^\s;"']+)/i.exec(contentType);
  const headerEncoding = headerMatch ? supportedTextEncoding(headerMatch[1]) : '';
  if (headerEncoding) return headerEncoding;

  const head = buffer.subarray(0, 8192).toString('latin1');
  const xmlMatch = /<\?xml\b[^>]{0,512}\bencoding\s*=\s*["']\s*([^\s"']+)/i.exec(head);
  const xmlEncoding = xmlMatch ? supportedTextEncoding(xmlMatch[1]) : '';
  if (xmlEncoding) return xmlEncoding;
  const metaTags = head.match(/<meta\b[^>]{0,1024}>/gi) || [];
  for (const tag of metaTags) {
    const metaMatch = /\bcharset\s*=\s*["']?\s*([^\s;"'/>]+)/i.exec(tag);
    const metaEncoding = metaMatch ? supportedTextEncoding(metaMatch[1]) : '';
    if (metaEncoding) return metaEncoding;
  }
  return '';
}

function decodeResponseBufferWithCharset(value, headers) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value || '');
  if (!buffer.length) return { text: '', charset: 'utf-8' };

  let encoding = '';
  let offset = 0;
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    encoding = 'utf-8';
    offset = 3;
  } else if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    encoding = 'utf-16le';
    offset = 2;
  } else if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    encoding = 'utf-16be';
    offset = 2;
  }

  if (!encoding) encoding = declaredTextEncoding(buffer, headers);
  if (!encoding && buffer.length >= 4) {
    if (buffer[0] === 0x3c && buffer[1] === 0x00) encoding = 'utf-16le';
    else if (buffer[0] === 0x00 && buffer[1] === 0x3c) encoding = 'utf-16be';
  }
  if (!encoding) encoding = 'utf-8';

  try {
    const text = encoding === 'windows-1252'
      ? iconv.decode(buffer.subarray(offset), 'windows-1252')
      : new TextDecoder(encoding).decode(buffer.subarray(offset));
    return { text, charset: encoding };
  } catch {
    return {
      text: new TextDecoder('utf-8').decode(buffer.subarray(offset)),
      charset: 'utf-8',
    };
  }
}

function decodeResponseBuffer(value, headers) {
  return decodeResponseBufferWithCharset(value, headers).text;
}

function safeRasterMimeType(value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value || '');
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))) return 'image/gif';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buffer.length >= 6 && buffer.readUInt16LE(0) === 0 && buffer.readUInt16LE(2) === 1 && buffer.readUInt16LE(4) > 0) return 'image/x-icon';
  return '';
}

function retryAfterDelayMs(response, now = Date.now()) {
  const raw = String(response && response.headers && response.headers.get('retry-after') || '').trim();
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

function retryDelayMs(response, attempt, now = Date.now()) {
  const raw = String(response && response.headers && response.headers.get('retry-after') || '').trim();
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const at = Date.parse(raw);
    if (Number.isFinite(at)) return Math.max(0, at - now);
  }
  return 300 * (2 ** attempt) + Math.floor(Math.random() * 150);
}

async function sleepWithinDeadline(delay, deadline, {
  now = Date.now,
  sleepFn = sleep,
  insufficientTimeError = null,
} = {}) {
  if (delay <= 0) return;
  const remaining = insufficientTimeError && delay > 0
    ? remainingDeadlineMsForWait(deadline, now, delay, insufficientTimeError)
    : remainingDeadlineMs(deadline, now);
  if (delay >= remaining) throw insufficientTimeError || requestTimeoutError();
  const sleepTask = insufficientTimeError
    ? () => sleepFn(delay)
    : Promise.resolve().then(() => sleepFn(delay));
  await withDeadline(sleepTask, deadline, now, {
    requiredDurationMs: delay,
    insufficientTimeError,
  });
  remainingDeadlineMs(deadline, now);
}

async function fetchTextWithRaw(url, timeout = TIMEOUT_MS, maxBytes = MAX_TEXT_RESPONSE_BYTES, dependencies = {}) {
  const now = dependencies.now || Date.now;
  const request = dependencies.request || fetchPublicBuffer;
  const waitForSlot = dependencies.waitForHnrssRequestSlot || waitForHnrssRequestSlot;
  const sleepFn = dependencies.sleep || sleep;
  const headers = dependencies.headers || BROWSER_HEADERS;
  const deadline = now() + timeout;
  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response = null;
    try {
      remainingDeadlineMs(deadline, now);
      if (isHnrssUrl(url)) {
        await withDeadline(Promise.resolve().then(() => waitForSlot()), deadline, now);
        remainingDeadlineMs(deadline, now);
      }
      response = await request(url, {
        deadline,
        headers,
        maxBytes,
        maxRedirects: 6,
      });
      if (response.status === 304 && dependencies.allowNotModified === true) {
        return {
          notModified: true,
          text: '',
          buffer: Buffer.alloc(0),
          finalUrl: response.url || url,
          status: 304,
          headers: response.headers,
        };
      }
      if (response.status >= 200 && response.status < 300) {
        return {
          text: decodeResponseBuffer(response.buffer, response.headers),
          buffer: response.buffer,
          finalUrl: response.url || url,
          status: response.status,
          headers: response.headers,
        };
      }
      const error = new Error(`Status code ${response.status}`);
      error.statusCode = response.status;
      error.response = response;
      throw error;
    } catch (error) {
      lastError = error;
      const status = Number(error && error.statusCode) || 0;
      const retryable = status === 408 || status === 429 || status >= 500
        || (!status && (error.name === 'TimeoutError' || error.name === 'AbortError' || error instanceof TypeError));
      if (!retryable || attempt >= 1) throw error;
      const retryStartedAt = now();
      const retryAfterMs = retryAfterDelayMs(error.response, retryStartedAt);
      // Catalog activation may preserve only a received 429 with an explicit Retry-After that cannot fit.
      const preserve429Error = dependencies.preserve429WhenRetryAfterExceedsDeadline === true
        && status === 429
        && Number(error.response && error.response.status) === 429
        && retryAfterMs !== null
        ? error
        : null;
      await sleepWithinDeadline(retryDelayMs(error.response, attempt, retryStartedAt), deadline, {
        now,
        sleepFn,
        insufficientTimeError: preserve429Error,
      });
    }
  }
  throw lastError || new Error('request failed');
}

async function fetchText(url, timeout = TIMEOUT_MS, maxBytes = MAX_TEXT_RESPONSE_BYTES, dependencies = {}) {
  const response = await fetchTextWithRaw(url, timeout, maxBytes, dependencies);
  return response.text;
}

async function fetchJson(url, timeout = TIMEOUT_MS) {
  const text = await fetchText(url, timeout);
  return JSON.parse(text);
}

function collectUrlsFromText(value, baseUrl = '') {
  const urls = [];
  const seen = new Set();
  const add = raw => {
    const url = absoluteUrl(decodeEntities(String(raw || '').replace(/&amp;/g, '&')), baseUrl);
    if (!url || seen.has(url) || /\.(?:png|jpe?g|gif|webp|avif|svg|mp4|mp3|wav|pdf)(?:[?#].*)?$/i.test(url)) return;
    seen.add(url);
    urls.push(url);
  };

  const html = String(value || '');
  if (html) {
    const $ = cheerio.load(html, { decodeEntities: false }, false);
    $('a[href]').each((_, el) => add($(el).attr('href')));
  }

  const urlRe = /https?:\/\/[^\s"'<>）)]+/gi;
  let match;
  while ((match = urlRe.exec(stripHtmlKeepUrls(value)))) add(match[0]);
  return urls;
}

function stripHtmlKeepUrls(value) {
  return String(value || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

const PRODUCTHUNT_READER_POST_FRAGMENT = `
  fragment ProductHuntReaderPost on Post {
    id
    name
    tagline
    description
    url
    website
    votesCount
    commentsCount
    makers { id name username }
    productLinks { type url }
    topics(first: 8) { edges { node { name slug } } }
    comments(last: 10) {
      edges {
        node {
          id
          body
          createdAt
          url
          user { id name username }
        }
      }
    }
    thumbnail { url }
  }
`;

function productHuntApiToken() {
  return String(process.env.PRODUCTHUNT_API_TOKEN || '').trim();
}

function productHuntPostSelector(entry) {
  if (!entry || entry.sourceId !== PRODUCTHUNT_SOURCE_ID) return null;
  const raw = [entry.content, entry.summary, entry.link].filter(Boolean).join('\n');
  const idMatch = raw.match(/https?:\/\/(?:www\.)?producthunt\.com\/r\/p\/(\d+)/i);
  if (idMatch) return { type: 'id', value: idMatch[1] };
  try {
    const url = new URL(entry.link || '');
    if (!isProductHuntUrl(url.toString())) return null;
    const slugMatch = url.pathname.match(/^\/(?:products|posts)\/([a-z0-9][a-z0-9-]{0,199})(?:\/|$)/i);
    return slugMatch ? { type: 'slug', value: slugMatch[1].toLowerCase() } : null;
  } catch {
    return null;
  }
}

function productHuntApiQuery(entries) {
  const requests = [];
  const seenEntries = new Set();
  for (const entry of entries || []) {
    if (!entry || !entry.id || seenEntries.has(entry.id)) continue;
    const selector = productHuntPostSelector(entry);
    if (!selector) continue;
    seenEntries.add(entry.id);
    requests.push({ entry, selector, alias: `p${requests.length}` });
  }
  if (!requests.length) return { query: '', requests };
  const fields = requests.map(({ alias, selector }) => (
    `  ${alias}: post(${selector.type}: "${selector.value}") { ...ProductHuntReaderPost }`
  )).join('\n');
  return {
    requests,
    query: `query ProductHuntReaderBatch {\n${fields}\n}\n${PRODUCTHUNT_READER_POST_FRAGMENT}`,
  };
}

function productHuntConnectionNodes(connection) {
  return Array.isArray(connection && connection.edges)
    ? connection.edges.map(edge => edge && edge.node).filter(Boolean)
    : [];
}

function cleanProductHuntText(value) {
  return stripHtml(String(value || '')).replace(/\s+/g, ' ').trim();
}

function safeProductHuntLink(value) {
  try {
    return publicHttpUrl(value);
  } catch {
    return '';
  }
}

function productHuntContextFromApiPost(entry, post, evidence) {
  if (!post || !post.id) return null;
  const tagline = cleanProductHuntText(post.tagline || entry.summary);
  const description = cleanProductHuntText(post.description);
  const makers = (Array.isArray(post.makers) ? post.makers : []).filter(Boolean);
  const makerIds = new Set(makers.map(maker => String(maker.id || '')).filter(Boolean));
  const makerUsernames = new Set(makers.map(maker => String(maker.username || '').toLowerCase()).filter(Boolean));
  const comments = productHuntConnectionNodes(post.comments)
    .slice()
    .sort((left, right) => Date.parse(left.createdAt || 0) - Date.parse(right.createdAt || 0));
  const makerComment = comments.find(comment => {
    const user = comment && comment.user || {};
    return makerIds.has(String(user.id || ''))
      || makerUsernames.has(String(user.username || '').toLowerCase());
  });
  const makerCommentText = cleanProductHuntText(makerComment && makerComment.body);
  const topics = productHuntConnectionNodes(post.topics)
    .map(topic => cleanProductHuntText(topic.name))
    .filter(Boolean)
    .slice(0, 8);
  const links = [];
  const seenLinks = new Set();
  const addLink = (type, rawUrl) => {
    const url = safeProductHuntLink(rawUrl);
    if (!url || seenLinks.has(url)) return;
    seenLinks.add(url);
    links.push({ type: cleanProductHuntText(type) || '产品链接', url });
  };
  for (const link of Array.isArray(post.productLinks) ? post.productLinks : []) {
    addLink(link && link.type, link && link.url);
  }
  addLink('产品官网', post.website);
  const productHuntUrl = safeProductHuntLink(post.url || entry.link);
  const officialUrl = (links.find(link => !isProductHuntUrl(link.url)) || links[0] || {}).url || '';
  const makerNames = makers.map(maker => cleanProductHuntText(maker.name || maker.username)).filter(Boolean);
  const metaItems = [
    makerNames.length ? `<li><strong>Maker</strong><span>${escapeHtmlForHtml(makerNames.join('、'))}</span></li>` : '',
    topics.length ? `<li><strong>主题</strong><span>${escapeHtmlForHtml(topics.join('、'))}</span></li>` : '',
    Number(post.votesCount) ? `<li><strong>Upvotes</strong><span>${Number(post.votesCount)}</span></li>` : '',
    Number(post.commentsCount) ? `<li><strong>讨论</strong><span>${Number(post.commentsCount)} 条</span></li>` : '',
  ].filter(Boolean).join('');
  const linkItems = [
    ...links.slice(0, 5).map(link => `<li><strong>${escapeHtmlForHtml(link.type)}</strong><span>${linkHtml(link.url, link.url === officialUrl ? '访问产品官网' : '打开链接')}</span></li>`),
    productHuntUrl ? `<li><strong>Product Hunt</strong><span>${linkHtml(productHuntUrl, '查看发布页与讨论')}</span></li>` : '',
  ].filter(Boolean).join('');
  const descriptionDiffers = description && description.toLowerCase() !== tagline.toLowerCase();
  const content = [
    '<article class="producthunt-brief">',
    '<h2>Product Hunt 产品速览</h2>',
    description ? `<p>${escapeHtmlForHtml(description)}</p>` : '',
    tagline && descriptionDiffers ? `<p><strong>一句话：</strong>${escapeHtmlForHtml(tagline)}</p>` : '',
    makerCommentText ? '<h2>Maker 介绍</h2>' : '',
    makerCommentText ? `<blockquote><p>${escapeHtmlForHtml(makerCommentText)}</p></blockquote>` : '',
    metaItems ? '<h2>产品信息</h2>' : '',
    metaItems ? `<ul class="producthunt-meta-list">${metaItems}</ul>` : '',
    linkItems ? '<h2>相关链接</h2>' : '',
    linkItems ? `<ul class="producthunt-link-list">${linkItems}</ul>` : '',
    '</article>',
  ].filter(Boolean).join('\n');
  const context = {
    url: officialUrl || productHuntUrl || entry.link,
    sourceUrl: productHuntUrl || entry.link,
    title: cleanProductHuntText(post.name || entry.title),
    summary: (description || tagline).slice(0, 320),
    content,
    image: safeProductHuntLink(post.thumbnail && post.thumbnail.url) || entry.image || null,
    fetchedVia: 'producthunt-api',
    officialUrls: links.map(link => link.url),
  };
  if (evidence) context[RAW_FETCH_EVIDENCE] = evidence;
  return context;
}

async function fetchProductHuntApiContexts(entries, { timeout = 18000 } = {}) {
  const token = productHuntApiToken();
  if (!token) {
    const error = new Error('未配置 PRODUCTHUNT_API_TOKEN');
    error.statusCode = 503;
    error.code = 'ERR_PRODUCTHUNT_API_UNCONFIGURED';
    throw error;
  }
  const { query, requests } = productHuntApiQuery(entries);
  if (!requests.length) {
    const error = new Error('无法从 Product Hunt 条目识别 post id 或 slug');
    error.statusCode = 422;
    throw error;
  }
  const deadline = Date.now() + timeout;
  const body = JSON.stringify({ query });
  let fetched = null;
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      fetched = await fetchPublicBuffer(PRODUCTHUNT_API_URL, {
        deadline,
        method: 'POST',
        body,
        headers: {
          'User-Agent': 'namoo-reader/1.0 (+https://rss.namooca.com)',
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        maxBytes: 2 * 1024 * 1024,
        maxRedirects: 0,
      });
      if (fetched.status >= 200 && fetched.status < 300) break;
      const message = fetched.status === 401 || fetched.status === 403
        ? 'Product Hunt API token 无效或没有读取权限'
        : `Product Hunt API returned ${fetched.status}`;
      const error = new Error(message);
      error.statusCode = fetched.status;
      error.response = fetched;
      throw error;
    } catch (error) {
      lastError = error;
      const status = Number(error && error.statusCode) || 0;
      const retryable = status === 408 || status === 429 || status >= 500
        || (!status && (error.name === 'TimeoutError' || error.name === 'AbortError' || error instanceof TypeError));
      if (!retryable || attempt >= 1) throw error;
      await sleepWithinDeadline(retryDelayMs(error.response, attempt), deadline);
    }
  }
  if (!fetched) throw lastError || new Error('Product Hunt API request failed');
  const decoded = decodeResponseBufferWithCharset(fetched.buffer, fetched.headers);
  let payload;
  try {
    payload = JSON.parse(decoded.text);
  } catch {
    const error = new Error('Product Hunt API 返回了无效 JSON');
    error.statusCode = 502;
    throw error;
  }
  const evidence = fetchedResponseEvidence(fetched, PRODUCTHUNT_API_URL);
  const contexts = new Map();
  for (const request of requests) {
    const post = payload && payload.data && payload.data[request.alias];
    const context = productHuntContextFromApiPost(request.entry, post, evidence);
    if (context) contexts.set(request.entry.id, context);
  }
  if (!contexts.size) {
    const apiMessage = payload && Array.isArray(payload.errors) && payload.errors[0]
      ? cleanProductHuntText(payload.errors[0].message)
      : '没有返回匹配的产品资料';
    const error = new Error(`Product Hunt API: ${apiMessage}`);
    error.statusCode = 502;
    throw error;
  }
  return contexts;
}

function productHuntOfficialUrlCandidates(entry) {
  if (!entry || entry.sourceId !== PRODUCTHUNT_SOURCE_ID) return [];
  const baseUrl = entry.link || 'https://www.producthunt.com/';
  const rawUrls = [
    ...collectUrlsFromText(entry.content, baseUrl),
    ...collectUrlsFromText(entry.summary, baseUrl),
    entry.link,
  ].filter(Boolean);
  const candidates = [];
  const seen = new Set();
  for (const raw of rawUrls) {
    const url = absoluteUrl(raw, baseUrl);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    let priority = 0;
    if (isProductHuntRedirectUrl(url)) priority = 20;
    else if (isProductHuntUrl(url)) priority = 5;
    else priority = 30;
    candidates.push({ url, priority });
  }
  return candidates
    .sort((a, b) => b.priority - a.priority)
    .map(item => item.url);
}

function titleTerms(value) {
  return String(value || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map(term => term.trim())
    .filter(term => term.length >= 3 && !['the', 'and', 'for', 'with', 'your', 'app'].includes(term))
    .slice(0, 8);
}

function isLikelyAssetHost(host) {
  return /(?:producthunt|githubusercontent|raw\.githubusercontent|shields\.io|cloudfront|imgix|unsplash|gravatar|googleusercontent|twimg|discord|youtube|youtu\.be|linkedin|facebook|instagram|x\.com|twitter)/i.test(host);
}

function inferSiteUrlFromAssetUrl(value, terms = []) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (isLikelyAssetHost(host)) return '';
    if (!/\.(?:png|jpe?g|gif|webp|avif|svg)(?:$|[?#])/i.test(url.pathname)) return '';
    const lower = url.toString().toLowerCase();
    if (terms.length && !terms.some(term => lower.includes(term))) return '';
    const parts = url.pathname.split('/').filter(Boolean);
    const assetIndex = parts.findIndex(part => /^(assets?|images?|img|static|media)$/i.test(part));
    if (assetIndex > 0) {
      url.pathname = `/${parts.slice(0, assetIndex).join('/')}/`;
    } else {
      url.pathname = '/';
    }
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

function normalizeLikelyLandingUrl(value) {
  try {
    const url = new URL(value);
    if (isLikelyAssetHost(url.hostname.replace(/^www\./, '').toLowerCase())) return '';
    if (/\.(?:png|jpe?g|gif|webp|avif|svg|mp4|mp3|wav|pdf|zip|dmg|pkg|exe|sh|json|ya?ml|toml|lock|txt)(?:$|[?#])/i.test(url.pathname)) return '';
    if (/^\/(?:login|signin|sign-in|signup|sign-up|auth|oauth|register)(?:\/|$)/i.test(url.pathname)) {
      url.pathname = '/';
      url.search = '';
      url.hash = '';
      return url.toString();
    }
    return url.toString();
  } catch {
    return '';
  }
}

function likelyOfficialUrlFromReaderMarkdown(markdown, title = '') {
  const terms = titleTerms(title);
  const links = collectUrlsFromText(markdown, '')
    .filter(url => !isProductHuntUrl(url) && hostnameOf(url) !== 'r.jina.ai');
  const landingLinks = links
    .map(normalizeLikelyLandingUrl)
    .filter(Boolean);
  const termHit = landingLinks.find(url => terms.length && terms.some(term => url.toLowerCase().includes(term)));
  if (termHit) return termHit;

  const imageRe = /!\[[^\]\n]*\]\((https?:\/\/[^)\s]+)\)/gi;
  let match;
  while ((match = imageRe.exec(String(markdown || '')))) {
    const inferred = inferSiteUrlFromAssetUrl(match[1], terms);
    if (inferred) return inferred;
  }

  return landingLinks.find(url => !isLikelyAssetHost(hostnameOf(url))) || landingLinks[0] || '';
}

function jinaReaderUrl(targetUrl) {
  const url = publicHttpUrl(targetUrl);
  return `https://r.jina.ai/http://${url}`;
}

function extractJinaReaderContext(markdown, targetUrl) {
  const raw = String(markdown || '').trim();
  if (!raw || /cf-mitigated|Just a moment|Enable JavaScript and cookies/i.test(raw)) return null;
  const title = ((raw.match(/^Title:\s*(.+)$/mi) || [])[1] || '').trim();
  const source = ((raw.match(/^URL Source:\s*(.+)$/mi) || [])[1] || targetUrl || '').trim();
  const content = raw.split(/^\s*Markdown Content:\s*$/mi).slice(1).join('\n').trim();
  const body = content || raw
    .replace(/^Title:.*$/gmi, '')
    .replace(/^URL Source:.*$/gmi, '')
    .replace(/^Published Time:.*$/gmi, '')
    .replace(/^Warning:.*$/gmi, '')
    .trim();
  const text = stripHtml(body);
  if (text.length < 80 && !title) return null;
  const summary = text.slice(0, 320);
  const inferredUrl = likelyOfficialUrlFromReaderMarkdown(body, title);
  return {
    url: publicHttpUrl(inferredUrl || source || targetUrl),
    sourceUrl: targetUrl,
    title: title || hostnameOf(source || targetUrl),
    summary,
    content: body.slice(0, 12000),
    image: firstImage(body, source || targetUrl) || null,
    fetchedVia: 'jina',
  };
}

function extractOfficialContextFromHtml(html, finalUrl, sourceUrl) {
  const raw = String(html || '');
  if (!raw || /cf-mitigated|Just a moment|Enable JavaScript and cookies/i.test(raw)) return null;
  const extracted = extractReadableContent(raw, finalUrl);
  const metaDescription = decodeEntities(metaContent(raw, ['og:description', 'twitter:description', 'description']) || '');
  const title = extracted.title || decodeEntities(metaContent(raw, ['og:title', 'twitter:title']) || '') || hostnameOf(finalUrl);
  const contentText = stripHtml(extracted.content || '');
  if (contentText.length < 80 && !metaDescription) return null;
  return {
    url: finalUrl,
    sourceUrl,
    title,
    summary: extracted.summary || metaDescription || contentText.slice(0, 320),
    content: extracted.content || (metaDescription ? `<p>${escapeHtmlForHtml(metaDescription)}</p>` : ''),
    image: extracted.image || null,
    fetchedVia: 'direct',
  };
}

async function fetchHtmlWithManualRedirects(startUrl, timeout = 15000, maxRedirects = 6) {
  const result = await fetchPublicBuffer(startUrl, {
    timeout,
    maxBytes: MAX_HTML_RESPONSE_BYTES,
    maxRedirects,
    headers: BROWSER_HEADERS,
  });
  if (result.status < 200 || result.status >= 300) {
    const error = new Error(`Status code ${result.status}`);
    error.statusCode = result.status;
    throw error;
  }
  const contentType = result.headers.get('content-type') || '';
  if (contentType && !/html|text|xml|json/i.test(contentType)) throw new Error(`Unsupported content type ${contentType}`);
  const decoded = decodeResponseBufferWithCharset(result.buffer, result.headers);
  const responseMeta = {};
  for (const name of ['etag', 'last-modified', 'content-language', 'content-encoding']) {
    const value = responseHeaderValue(result.headers, name).trim();
    if (value) responseMeta[name] = value;
  }
  return {
    url: result.url,
    html: decoded.text,
    buffer: result.buffer,
    finalUrl: result.url,
    status: result.status,
    charset: decoded.charset,
    contentType,
    responseMeta,
  };
}

function fetchedResponseEvidence(fetched, requestUrl) {
  const headers = fetched && fetched.headers;
  const responseMeta = fetched && fetched.responseMeta ? { ...fetched.responseMeta } : {};
  if (headers) {
    for (const name of ['etag', 'last-modified', 'content-language', 'content-encoding']) {
      const value = responseHeaderValue(headers, name).trim();
      if (value) responseMeta[name] = value;
    }
  }
  const buffer = Buffer.isBuffer(fetched && fetched.buffer) ? fetched.buffer : Buffer.alloc(0);
  const contentType = String(fetched && fetched.contentType || responseHeaderValue(headers, 'content-type') || '');
  const charset = String(fetched && fetched.charset || decodeResponseBufferWithCharset(buffer, headers).charset || '');
  return {
    requestUrl: requestUrl || fetched && fetched.url || '',
    finalUrl: fetched && (fetched.finalUrl || fetched.url) || requestUrl || '',
    statusCode: Number(fetched && (fetched.statusCode || fetched.status)) || 0,
    contentType,
    charset,
    responseMeta,
    buffer,
  };
}

async function fetchProductHuntOfficialContext(entry, { timeout = 18000 } = {}) {
  const errors = [];
  if (productHuntApiToken()) {
    try {
      const contexts = await fetchProductHuntApiContexts([entry], { timeout });
      const context = contexts.get(entry.id);
      if (context) return context;
    } catch (error) {
      errors.push(`Product Hunt API: ${error.message || error}`);
    }
  } else {
    errors.push('Product Hunt API: 未配置 PRODUCTHUNT_API_TOKEN');
  }

  const candidates = productHuntOfficialUrlCandidates(entry);
  for (const candidate of candidates) {
    try {
      const fetched = await fetchHtmlWithManualRedirects(candidate, timeout);
      const context = extractOfficialContextFromHtml(fetched.html, fetched.url, candidate);
      if (context) context[RAW_FETCH_EVIDENCE] = fetchedResponseEvidence(fetched, candidate);
      if (context && !isProductHuntUrl(context.url)) return context;
      if (context && isProductHuntRedirectUrl(candidate)) return context;
      if (!isProductHuntUrl(candidate) && context) return context;
    } catch (error) {
      errors.push(`${candidate}: ${error.message || error}`);
    }

    try {
      const readerUrl = jinaReaderUrl(candidate);
      const fetched = await fetchHtmlWithManualRedirects(readerUrl, timeout);
      const context = extractJinaReaderContext(fetched.html, candidate);
      if (context) context[RAW_FETCH_EVIDENCE] = fetchedResponseEvidence(fetched, readerUrl);
      if (context) return context;
    } catch (error) {
      errors.push(`jina ${candidate}: ${error.message || error}`);
    }
  }

  const err = new Error(errors.length ? errors.slice(0, 3).join('; ') : 'no Product Hunt official URL candidates');
  err.statusCode = 422;
  throw err;
}

function updateCachedEntry(entryId, fields) {
  for (const [sourceId, c] of Object.entries(cache)) {
    const hit = (c.entries || []).find(e => e.id === entryId);
    if (!hit) continue;
    Object.assign(hit, fields);
    markCacheEntryChanged(sourceId, entryId, fields);
    saveDisk();
    return hit;
  }
  return null;
}

function removeCachedEntry(entryId) {
  const id = String(entryId || '').trim();
  if (!id) return false;
  let removed = false;
  for (const [sourceId, c] of Object.entries(cache)) {
    if (!c || !Array.isArray(c.entries)) continue;
    const before = c.entries.length;
    c.entries = c.entries.filter(entry => entry && entry.id !== id);
    if (c.entries.length !== before) {
      removed = true;
      markCacheSourceChanged(sourceId);
    }
  }
  if (removed) saveDisk();
  return removed;
}

function mergeHackerNewsOriginalContent(entry, extracted) {
  if (!isHackerNewsEntry(entry)) return extracted && extracted.content || '';
  const discussion = /class=["']hackernews-brief["']/i.test(String(entry && entry.content || ''))
    ? entry.content
    : hackerNewsEntryContent(entry, { threadUrl: hackerNewsThreadUrl(hackerNewsItemIdFromEntry(entry)) });
  return [
    '<article class="hn-original-article">',
    '<h2>原文正文</h2>',
    extracted && extracted.content ? extracted.content : '',
    '</article>',
    discussion,
  ].filter(Boolean).join('\n');
}

function hackerNewsOriginalSourceComponents(entry) {
  if (!isHackerNewsEntry(entry)) return [];
  const current = store.getCurrentArticleDocument(entry.id);
  if (current && Array.isArray(current.sourceComponents) && current.sourceComponents.length) {
    return current.sourceComponents;
  }
  return hackerNewsDocumentComponents(entry);
}

async function persistFetchedEntryContent(entry, extracted, { response = null, sourceComponents = [] } = {}) {
  if (!extracted || !extracted.content || stripHtml(extracted.content).length < 80) {
    const error = new Error('没有从原文页面提取到可用正文');
    error.statusCode = 422;
    throw error;
  }
  const content = mergeHackerNewsOriginalContent(entry, extracted);
  const summary = isHackerNewsEntry(entry)
    ? cleanOriginalSummary({ content: extracted.content, description: extracted.description, title: entry.title })
    : extracted.summary;
  const updated = store.updateEntryContent(entry.id, {
    content,
    summary: summary || entry.summary,
    image: extracted.image || entry.image,
    originalFetched: true,
  });
  if (updated) updateCachedEntry(entry.id, {
    content: updated.content,
    summary: updated.summary,
    image: updated.image,
    contentHash: updated.contentHash,
    originalFetchedAt: updated.originalFetchedAt,
    originalFetchAttemptedAt: updated.originalFetchAttemptedAt,
    originalFetchError: updated.originalFetchError,
  });
  if (updated && response && Buffer.isBuffer(response.buffer)) {
    try {
      await documentPipeline.captureFetched({ entry: updated, response, sourceComponents });
    } catch (error) {
      console.warn(`[document-shadow] fetched ${entry.id} skipped: ${error.message || error}`);
    }
  }
  return updated;
}

function fetchEntryOriginal(entry, { timeoutMs = 30000 } = {}) {
  if (!entry || !entry.id) {
    const err = new Error('entry is required');
    err.statusCode = 400;
    return Promise.reject(err);
  }
  const existing = originalFetchesInFlight.get(entry.id);
  if (existing) return existing;
  const task = (async () => {
    try {
      if (entry.sourceId === PRODUCTHUNT_SOURCE_ID) {
        const extracted = await fetchProductHuntOfficialContext(entry, { timeout: timeoutMs });
        return persistFetchedEntryContent(entry, extracted, {
          response: extracted[RAW_FETCH_EVIDENCE],
        });
      }
      const fetched = await fetchHtmlWithManualRedirects(entry.link, timeoutMs);
      const extracted = extractReadableContent(fetched.html, fetched.url);
      return persistFetchedEntryContent(entry, extracted, {
        response: fetchedResponseEvidence(fetched, entry.link),
        sourceComponents: hackerNewsOriginalSourceComponents(entry),
      });
    } catch (error) {
      const marked = store.markEntryOriginalFetchAttempt(entry.id, error.message || error);
      if (marked) updateCachedEntry(entry.id, {
        originalFetchAttemptedAt: marked.originalFetchAttemptedAt,
        originalFetchError: marked.originalFetchError,
      });
      throw error;
    }
  })();
  originalFetchesInFlight.set(entry.id, task);
  return task.finally(() => {
    if (originalFetchesInFlight.get(entry.id) === task) originalFetchesInFlight.delete(entry.id);
  });
}

async function hydrateProductHuntBacklog() {
  const stats = { attempted: 0, recovered: 0, skipped: 0, failed: 0 };
  if (!productHuntApiToken()) return stats;
  const candidates = store.getEntriesBySourceIds([PRODUCTHUNT_SOURCE_ID], {
    limit: 5000,
    includeContent: true,
  }).filter(entry => shouldAutoHydrateOriginal(entry, Date.now(), { feedContentIsExcerpt: true }));
  stats.attempted = candidates.length;

  for (let index = 0; index < candidates.length; index += PRODUCTHUNT_API_BATCH_SIZE) {
    const batch = candidates.slice(index, index + PRODUCTHUNT_API_BATCH_SIZE)
      .filter(entry => !originalFetchesInFlight.has(entry.id));
    stats.skipped += Math.min(PRODUCTHUNT_API_BATCH_SIZE, candidates.length - index) - batch.length;
    if (!batch.length) continue;
    let contexts;
    try {
      contexts = await fetchProductHuntApiContexts(batch);
    } catch (error) {
      stats.failed += batch.length;
      throw Object.assign(new Error(`Product Hunt 批量回填失败：${error.message || error}`), {
        cause: error,
        stats,
      });
    }
    for (const entry of batch) {
      const context = contexts.get(entry.id);
      if (!context) {
        const message = 'Product Hunt API 没有返回该产品的详细资料';
        const marked = store.markEntryOriginalFetchAttempt(entry.id, message);
        if (marked) updateCachedEntry(entry.id, {
          originalFetchAttemptedAt: marked.originalFetchAttemptedAt,
          originalFetchError: marked.originalFetchError,
        });
        stats.failed += 1;
        continue;
      }
      try {
        await persistFetchedEntryContent(entry, context, {
          response: context[RAW_FETCH_EVIDENCE],
        });
        stats.recovered += 1;
      } catch (error) {
        const marked = store.markEntryOriginalFetchAttempt(entry.id, error.message || error);
        if (marked) updateCachedEntry(entry.id, {
          originalFetchAttemptedAt: marked.originalFetchAttemptedAt,
          originalFetchError: marked.originalFetchError,
        });
        stats.failed += 1;
      }
    }
  }
  return stats;
}

// Boot-time repair for HN entries whose summary was taken from the first
// characters of the fetched page. Idempotent: only rewrites rows whose
// cleaned summary differs.
function cleanupHackerNewsOriginalSummaries() {
  const entries = store.getEntriesBySourceIds([HACKERNEWS_SOURCE_ID], { limit: 5000, includeContent: true });
  let updated = 0;
  for (const entry of entries) {
    const article = entry.originalFetchedAt ? hackerNewsOriginalArticleHtml(entry.content) : '';
    let summary = '';
    if (article && isSubstantialSummaryText(stripHtml(article))) {
      summary = cleanOriginalSummary({ content: article, title: entry.title });
    } else if (/(Article|Comments) URL:|。\s*Comments\s*$/i.test(entry.summary || '')) {
      summary = stripHackerNewsFeedBoilerplate(entry.summary);
    }
    if (!summary || summary === entry.summary) continue;
    const saved = store.updateEntryContent(entry.id, { content: entry.content, summary });
    if (!saved) continue;
    updateCachedEntry(entry.id, { summary: saved.summary, contentHash: saved.contentHash });
    updated += 1;
  }
  return updated;
}

function startProductHuntBackfill() {
  if (!productHuntApiToken()) return null;
  if (productHuntBackfillInFlight) return productHuntBackfillInFlight;
  const task = hydrateProductHuntBacklog()
    .then(stats => {
      if (stats.attempted) {
        console.info(`[producthunt] backfill recovered ${stats.recovered}/${stats.attempted}, failed ${stats.failed}, skipped ${stats.skipped}`);
      }
      return stats;
    })
    .catch(error => {
      const stats = error && error.stats || { attempted: 0, recovered: 0, skipped: 0, failed: 0 };
      console.warn(`[producthunt] ${error.message || error}`);
      return stats;
    })
    .finally(() => {
      if (productHuntBackfillInFlight === task) productHuntBackfillInFlight = null;
    });
  productHuntBackfillInFlight = task;
  return task;
}

function waitForProductHuntBackfill() {
  return productHuntBackfillInFlight || Promise.resolve(null);
}

function shouldAutoHydrateOriginal(entry, now = Date.now(), { feedContentIsExcerpt = false } = {}) {
  if (!entry || entry.originalFetchedAt) return false;
  if (!feedContentIsExcerpt && stripHtml(entry.content || '').length >= 80) return false;
  if (!/^https?:\/\//i.test(entry.link || '')) return false;
  const attemptedAt = Number(entry.originalFetchAttemptedAt) || 0;
  return !attemptedAt || now - attemptedAt >= ORIGINAL_AUTO_HYDRATE_RETRY_MS;
}

async function autoHydrateOriginalContent(source, entries) {
  if (!source) return;
  if (source.id === PRODUCTHUNT_SOURCE_ID) {
    await startProductHuntBackfill();
    return;
  }
  const feedContentIsExcerpt = ORIGINAL_FEED_EXCERPT_SOURCE_IDS.has(source.id);
  if (!feedContentIsExcerpt && !ORIGINAL_AUTO_HYDRATE_SOURCE_IDS.has(source.id)) return;
  const candidates = (entries || [])
    .filter(entry => shouldAutoHydrateOriginal(entry, Date.now(), { feedContentIsExcerpt }));
  const selected = feedContentIsExcerpt ? candidates : candidates.slice(0, 1);
  await mapLimit(selected, feedContentIsExcerpt ? 4 : 1, async candidate => {
    try {
      await fetchEntryOriginal(store.getEntry(candidate.id) || candidate, { timeoutMs: 10000 });
    } catch (error) {
      console.warn(`[original-content] ${source.id}/${candidate.id} failed: ${error.message || error}`);
    }
  });
}

const SUBMISSION_PROBE_SEGMENTS = new Set([
  'admin', 'actuator', 'debug', 'health', 'healthz', 'info', 'livez', 'metrics',
  'readyz', 'server-status', 'status', 'version',
]);
const SUBMISSION_NON_ARTICLE_EXTENSIONS = /\.(?:css|env|ico|js|json|log|map|toml|txt|ya?ml)(?:$|[?#])/i;
const SUBMISSION_ADMIN_TITLES = /^(?:alist|grafana|jenkins|phpmyadmin|portainer|prometheus|swagger ui)(?:\s*[-–—|:].*)?$/i;

function submissionUrlError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function validateSubmittedUrlShape(value) {
  const url = new URL(publicHttpUrl(value));
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(host)) throw submissionUrlError('提交链接必须使用公开域名，不能直接使用 IP 地址');
  if (host.endsWith('.internal') || host.endsWith('.lan') || host.endsWith('.home')) {
    throw submissionUrlError('提交链接不能指向内部网络域名');
  }
  if (url.port) throw submissionUrlError('提交链接只支持标准 HTTP/HTTPS 端口');
  const segments = url.pathname.split('/').filter(Boolean).map(segment => segment.toLowerCase());
  const first = segments[0] || '';
  if (SUBMISSION_PROBE_SEGMENTS.has(first)
    || (first === 'api' && segments.length <= 2)
    || (first === 'json' && segments[1] === 'list')) {
    throw submissionUrlError('这个地址是接口、健康检查或管理端点，不是可收录文章');
  }
  if (SUBMISSION_NON_ARTICLE_EXTENSIONS.test(url.pathname) || /\/favicon(?:\.ico)?\/?$/i.test(url.pathname)) {
    throw submissionUrlError('这个地址是静态资源，不是可收录文章');
  }
  url.hash = '';
  return url.toString();
}

function normalizeSubmittedUrl(value) {
  return validateSubmittedUrlShape(value);
}

function submittedContentRiskReason({ title = '', url = '' } = {}) {
  const cleanTitle = stripHtml(title).replace(/\s+/g, ' ').trim();
  if (SUBMISSION_ADMIN_TITLES.test(cleanTitle)) return '页面看起来是管理面板，不是公开文章';
  try {
    validateSubmittedUrlShape(url);
  } catch (error) {
    return error.message || '链接不符合投稿要求';
  }
  return '';
}

function submittedFallbackContent({ title = '', description = '', url = '' } = {}) {
  const parts = [
    description ? `<p>${escapeHtmlForHtml(description)}</p>` : '',
    url ? `<p><a href="${escapeHtmlForHtml(url)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtmlForHtml(url)}</a></p>` : '',
  ].filter(Boolean);
  return parts.join('\n') || `<p>${escapeHtmlForHtml(title || url || '读者提交链接')}</p>`;
}

function looksLikeSubmittedFeedXml(value) {
  let head = String(value || '').replace(/^\uFEFF/, '').trimStart().slice(0, 8192);
  head = head.replace(/^<\?xml[\s\S]*?\?>\s*/i, '');
  while (/^<!--/.test(head)) head = head.replace(/^<!--[\s\S]*?-->\s*/, '');
  head = head.replace(/^<!doctype[\s\S]*?>\s*/i, '');
  return /^<(?:rss\b|(?:[a-z_][\w.-]*:)?feed\b|rdf:rdf\b)/i.test(head);
}

async function parseSubmittedFeed(fetched) {
  if (!looksLikeSubmittedFeedXml(fetched && fetched.html)) return null;
  try {
    const feed = await parser.parseString(fetched.html);
    return { ...feed, items: Array.isArray(feed && feed.items) ? feed.items : [] };
  } catch (cause) {
    const error = new Error('这个地址看起来是订阅源，但 RSS/Atom XML 无法解析');
    error.statusCode = 422;
    error.cause = cause;
    throw error;
  }
}

function safeNormalizedHttpUrl(value) {
  try {
    return normalizeHttpUrl(value, 'feedUrl');
  } catch {
    return '';
  }
}

function submittedFeedCandidateUrls(submittedUrl, finalUrl) {
  return [...new Set([finalUrl, submittedUrl].map(safeNormalizedHttpUrl).filter(Boolean))];
}

function sourceFeedUrls(source) {
  return [...(source && source.feeds || []), ...(source && source.fallbackFeeds || [])]
    .map(safeNormalizedHttpUrl)
    .filter(Boolean);
}

function configuredSourceForFeedUrls(urls) {
  const wanted = new Set(urls);
  const sources = mergedSources();
  const matches = source => sourceFeedUrls(source).some(url => wanted.has(url));
  return sources.find(source => !source.isCustom && matches(source))
    || sources.find(source => matches(source))
    || null;
}

function submittedFeedLink(feed) {
  const value = Array.isArray(feed && feed.link)
    ? feed.link.find(Boolean)
    : feed && feed.link;
  if (value && typeof value === 'object') return value.href || value.url || value._ || '';
  return value || '';
}

function submittedFeedSiteUrl(feed, feedUrl) {
  const candidate = absoluteUrl(submittedFeedLink(feed), feedUrl);
  return safeNormalizedHttpUrl(candidate) || new URL(feedUrl).origin;
}

function submittedFeedIsPodcast(feed) {
  if (feed && feed.itunes) return true;
  return (feed && feed.items || []).some(item => {
    const enclosure = item && item.enclosure || {};
    return Boolean(item && item.itunes)
      || /audio/i.test(String(enclosure.type || ''))
      || /\.(?:aac|m4a|mp3|ogg|opus|wav)(?:$|[?#])/i.test(String(enclosure.url || ''));
  });
}

function submittedFeedSourceInput(feed, feedUrl) {
  const fallbackName = hostnameOf(feedUrl) || '读者推荐订阅源';
  return normalizeCustomSourceInput({
    name: stripHtml(String(feed && feed.title || fallbackName)) || fallbackName,
    feedUrl,
    siteUrl: submittedFeedSiteUrl(feed, feedUrl),
    category: submittedFeedIsPodcast(feed) ? 'podcast' : 'article',
    description: stripHtml(String(feed && (feed.description || feed.subtitle) || '')),
    labels: [],
  });
}

function restoreSubmittedCustomSource(existing, fallback) {
  const source = normalizeCustomSourceInput({
    name: existing.name || fallback.name,
    feedUrl: existing.feedUrl || fallback.feedUrl,
    siteUrl: existing.siteUrl || fallback.siteUrl,
    category: existing.category || fallback.category,
    description: existing.description || fallback.description,
    labels: existing.labels && existing.labels.length ? existing.labels : fallback.labels,
  }, existing);
  store.restoreCustomSource(existing.id, source);
  return updateSourcePreference(existing.id, { enabled: true });
}

function ensureSubmittedFeedSource(feed, submittedUrl, finalUrl) {
  const urls = submittedFeedCandidateUrls(submittedUrl, finalUrl);
  const feedUrl = urls[0];
  const configured = configuredSourceForFeedUrls(urls);
  if (configured) {
    const source = configured.enabled ? configured : updateSourcePreference(configured.id, { enabled: true });
    return { source, created: false, restored: false, reused: true };
  }

  const existing = urls.map(url => store.getCustomSourceByFeedUrl(url, { includeArchived: true })).find(Boolean);
  const input = submittedFeedSourceInput(feed, feedUrl);
  if (existing) {
    const restored = Boolean(existing.archivedAt);
    const source = restored
      ? restoreSubmittedCustomSource(existing, input)
      : updateSourcePreference(existing.id, { enabled: true });
    return { source, created: false, restored, reused: !restored };
  }
  return { source: createCustomSource(input), created: true, restored: false, reused: false };
}

async function promoteSubmittedFeed(feed, { submittedUrl, finalUrl }) {
  const key = submittedFeedCandidateUrls(submittedUrl, finalUrl)[0];
  const inFlight = submittedFeedSourcesInFlight.get(key);
  if (inFlight) return inFlight;
  const task = (async () => {
    const selected = ensureSubmittedFeedSource(feed, submittedUrl, finalUrl);
    const refreshed = await persistParsedFeed(selected.source, feed, finalUrl);
    return {
      source: getSourceById(selected.source.id),
      feed: {
        created: selected.created,
        restored: selected.restored,
        reused: selected.reused,
        entryCount: refreshed.entries.length,
        changedEntryCount: refreshed.changedEntries.length,
      },
    };
  })();
  submittedFeedSourcesInFlight.set(key, task);
  return task.finally(() => {
    if (submittedFeedSourcesInFlight.get(key) === task) submittedFeedSourcesInFlight.delete(key);
  });
}

async function submitLink(urlValue, user = {}, { note = '', fetched: prefetched = null } = {}) {
  const submittedUrl = normalizeSubmittedUrl(urlValue);
  const fetched = prefetched || await fetchHtmlWithManualRedirects(submittedUrl, 30000);
  const url = fetched.url;
  const html = fetched.html;
  const extracted = extractReadableContent(html, url);
  const metaDescription = decodeEntities(metaContent(html, ['og:description', 'twitter:description', 'description']) || '');
  const title = stripHtml(extracted.title || metaContent(html, ['og:title', 'twitter:title']) || url)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300) || url;
  const extractedTextLength = stripHtml(extracted.content).length;
  const summary = (extracted.summary || metaDescription || stripHtml(extracted.content) || title).slice(0, 320);
  const content = extractedTextLength >= 80
    ? extracted.content
    : submittedFallbackContent({ title, description: summary, url });
  const riskReason = submittedContentRiskReason({ title, url });
  if (riskReason) throw submissionUrlError(riskReason);
  const t = Date.now();
  const entry = {
    id: crypto.createHash('md5').update(`${USER_SUBMITTED_SOURCE_ID}|${url}`).digest('hex'),
    sourceId: USER_SUBMITTED_SOURCE_ID,
    title,
    link: url,
    author: user.displayName || user.email || '读者',
    published: new Date(t).toISOString(),
    publishedTs: t,
    summary,
    content,
    image: extracted.image || absoluteUrl(metaContent(html, ['og:image', 'twitter:image']), url) || firstImage(content, url),
    audio: null,
  };
  const saved = store.saveSubmittedEntry(entry, {
    userId: user.id || null,
    author: user.displayName || user.email || '读者',
    note,
  });
  if (!saved) {
    const err = new Error('这个链接已被管理员移除，暂不能重新收录');
    err.statusCode = 403;
    throw err;
  }
  try {
    await documentPipeline.captureFetched({
      entry: saved,
      response: {
        requestUrl: submittedUrl,
        finalUrl: fetched.finalUrl,
        statusCode: fetched.status,
        contentType: fetched.contentType,
        charset: fetched.charset,
        responseMeta: fetched.responseMeta,
        buffer: fetched.buffer,
      },
    });
  } catch (error) {
    console.warn(`[document-shadow] submitted ${saved.id} skipped: ${error.message || error}`);
  }
  cache[USER_SUBMITTED_SOURCE_ID] = manualSourceCache(getSourceById(USER_SUBMITTED_SOURCE_ID));
  markCacheSourceChanged(USER_SUBMITTED_SOURCE_ID);
  saveDisk();
  return saved;
}

async function queueSubmittedLink(urlValue, user = {}, { note = '' } = {}) {
  const url = validateSubmittedUrlShape(urlValue);
  return store.createSubmissionRequest({
    url,
    userId: user.id,
    author: user.displayName || user.email || '读者',
    note,
  });
}

async function approveSubmissionRequest(requestId, { adminUserId = '' } = {}) {
  const request = store.getSubmissionRequest(requestId);
  if (!request) {
    const error = new Error('submission request not found');
    error.statusCode = 404;
    throw error;
  }
  if (request.status !== 'pending') {
    const source = request.sourceId ? getSourceById(request.sourceId) : null;
    return {
      request,
      resultType: request.sourceId ? 'source' : 'entry',
      entry: request.sourceId ? null : request.entryId ? getEntryById(request.entryId) : null,
      source,
    };
  }
  const submittedUrl = normalizeSubmittedUrl(request.url);
  const fetched = await fetchHtmlWithManualRedirects(submittedUrl, 30000);
  const feed = await parseSubmittedFeed(fetched);
  if (feed) {
    const promoted = await promoteSubmittedFeed(feed, {
      submittedUrl,
      finalUrl: fetched.finalUrl,
    });
    const reviewed = store.reviewSubmissionRequest(request.id, {
      status: 'approved',
      reviewedBy: adminUserId,
      reason: '管理员审核通过并收录为订阅源',
      sourceId: promoted.source.id,
    });
    return { request: reviewed, resultType: 'source', entry: null, ...promoted };
  }
  const entry = await submitLink(request.url, {
    id: request.userId,
    email: request.email,
    displayName: request.displayName || request.author,
  }, { note: request.note, fetched });
  const reviewed = store.reviewSubmissionRequest(request.id, {
    status: 'approved',
    reviewedBy: adminUserId,
    reason: '管理员审核通过',
    entryId: entry.id,
  });
  return { request: reviewed, resultType: 'entry', entry, source: null };
}

function rejectSubmissionRequest(requestId, { adminUserId = '', reason = '' } = {}) {
  return store.reviewSubmissionRequest(requestId, {
    status: 'rejected',
    reviewedBy: adminUserId,
    reason: String(reason || '').trim() || '管理员拒绝投稿',
  });
}

function manualSourceCache(source) {
  const entries = store.getSubmittedEntries({ limit: source && source.limit || 200 });
  const meta = store.getSubmissionMeta();
  return {
    fetchedAt: meta.latestAt || Date.now(),
    feedUrl: '',
    feedTitle: source && source.name || '读者提交',
    status: 'ok',
    error: null,
    entries,
  };
}

const SITEMAP_SKIP = /\/(archive|authors?|subscribe|upgrade|recommendations|tags?|privacy|terms|about|login|account|category|sitemap)(\/|$)|\/$/i;

function metaContent(html, names) {
  for (const n of names) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]+content=["']([^"']+)["']`, 'i')
      , re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${n}["']`, 'i');
    const m = re.exec(html) || re2.exec(html);
    if (m) return m[1];
  }
  return null;
}

function decodeEntities(s) {
  return (s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
}

function structuredDatePublished(html) {
  const text = String(html || '');
  for (const field of ['datePublished', 'publishedOn', '_createdAt']) {
    const match = new RegExp(`(?:\\\\?")${field}(?:\\\\?")\\s*:\\s*(?:\\\\?")([^"\\\\]+)`).exec(text);
    if (match) return decodeEntities(match[1]);
  }
  return '';
}

function wpJsonDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return /(?:Z|[+-]\d{2}:\d{2})$/i.test(raw) ? raw : `${raw}Z`;
}

function wpJsonPublished(post) {
  const schemaGraph = post && post.yoast_head_json && post.yoast_head_json.schema && post.yoast_head_json.schema['@graph'];
  const schemaDate = Array.isArray(schemaGraph)
    ? (schemaGraph.find(node => node && node.datePublished) || {}).datePublished
    : '';
  return schemaDate || wpJsonDate(post && (post.date_gmt || post.date || post.modified_gmt));
}

function wpJsonImage(post) {
  const yoast = post && post.yoast_head_json;
  const image = yoast && Array.isArray(yoast.og_image) && yoast.og_image[0] && yoast.og_image[0].url;
  return image || (yoast && yoast.thumbnailUrl) || null;
}

function sitemapPublishedTimestamp(item, source) {
  if (source && source.id === 'james-clear') return jamesClearNewsletterTimestamp(item.loc);
  return Date.parse(item.lastmod || 0) || 0;
}

async function parseWpJsonFeed(url, source) {
  const text = await fetchText(url);
  const posts = JSON.parse(text);
  if (!Array.isArray(posts)) throw new Error('wpjson: expected an array of posts');
  const items = posts.map(post => {
    const link = post && post.link ? String(post.link) : '';
    const content = normalizeRenderedContent(post && post.content && post.content.rendered, link)
      || normalizeRenderedContent(post && post.excerpt && post.excerpt.rendered, link);
    const title = decodeEntities(stripHtml(post && post.title && post.title.rendered || '(无标题)'));
    const description = stripHtml(post && post.excerpt && post.excerpt.rendered || content).slice(0, 320);
    const image = absoluteUrl(wpJsonImage(post), link);
    const item = {
      title,
      link,
      guid: link,
      pubDate: wpJsonPublished(post),
      content,
      description,
    };
    if (image) item.mediaThumbnail = { $: { url: image } };
    return item;
  }).filter(item => item.link && (item.title || item.content));
  items.sort((a, b) => (Date.parse(b.pubDate || 0) || 0) - (Date.parse(a.pubDate || 0) || 0));
  if (!items.length) throw new Error('wpjson: no posts found');
  return { title: source.name, items };
}

// Fallback for beehiiv-style sites with no public RSS: walk sitemap.xml, fetch top pages for metadata.
async function parseSitemapFeed(url, source) {
  const xml = await fetchText(url);
  const urls = [];
  const blockRe = /<url>([\s\S]*?)<\/url>/g;
  let m;
  while ((m = blockRe.exec(xml))) {
    const loc = /<loc>\s*([^<\s]+)\s*<\/loc>/.exec(m[1]);
    const mod = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/.exec(m[1]);
    if (loc) urls.push({ loc: loc[1], lastmod: mod ? mod[1] : null });
  }
  let posts = [];
  if (source && source.id === 'james-clear') {
    posts = urls.filter(u => isJamesClearNewsletterUrl(u.loc));
  } else {
    posts = urls.filter(u => {
      try {
        const p = new URL(u.loc).pathname;
        if (source && source.sitemapPathPrefix && !p.startsWith(source.sitemapPathPrefix)) return false;
        return p.length > 1 && !SITEMAP_SKIP.test(p);
      } catch { return false; }
    });
    const withP = posts.filter(u => u.loc.includes('/p/'));
    if (withP.length) posts = withP;
  }
  posts.sort((a, b) => sitemapPublishedTimestamp(b, source) - sitemapPublishedTimestamp(a, source));
  const limit = Math.min(source.limit || 5, 30);
  const top = posts.slice(0, limit);
  const items = [];
  for (const u of top) {
    let title = decodeURIComponent(new URL(u.loc).pathname.split('/').filter(Boolean).pop() || '').replace(/[-_]/g, ' ');
    let description = '', content = '', image = null;
    let rawEvidence = null;
    const slugTimestamp = sitemapPublishedTimestamp(u, source);
    let published = slugTimestamp ? new Date(slugTimestamp).toISOString() : u.lastmod;
    try {
      const fetched = await fetchHtmlWithManualRedirects(u.loc, 12000);
      const html = fetched.html;
      title = decodeEntities(metaContent(html, ['og:title', 'twitter:title']) || (/<title[^>]*>([^<]+)<\/title>/i.exec(html) || [])[1] || title);
      description = decodeEntities(metaContent(html, ['og:description', 'twitter:description', 'description']) || '');
      image = metaContent(html, ['og:image', 'twitter:image']);
      published = metaContent(html, ['article:published_time']) || structuredDatePublished(html) || published || u.lastmod;
      const extracted = extractReadableContent(html, fetched.finalUrl);
      if (extracted && stripHtml(extracted.content).length >= 80) {
        title = extracted.title || title;
        description = extracted.summary || description;
        content = extracted.content;
        image = extracted.image || image;
      }
      rawEvidence = {
        requestUrl: u.loc,
        finalUrl: fetched.finalUrl,
        statusCode: fetched.status,
        contentType: fetched.contentType,
        charset: fetched.charset,
        responseMeta: fetched.responseMeta,
        buffer: fetched.buffer,
      };
    } catch { /* keep slug-derived title */ }
    const item = { title, link: u.loc, guid: u.loc, pubDate: published, content: content || (description ? `<p>${description}</p>` : ''), description };
    if (image) item.mediaThumbnail = { $: { url: image } };
    if (rawEvidence) item[RAW_FETCH_EVIDENCE] = rawEvidence;
    items.push(item);
  }
  if (!items.length) throw new Error('sitemap: no posts found');
  return { title: source.name, items };
}

async function parseFeedUrl(url, source, options = {}) {
  if (url.startsWith('sitemap:')) return parseSitemapFeed(url.slice(8), source);
  if (url.startsWith('wpjson:')) return parseWpJsonFeed(url.slice(7), source);
  return parseRssUrl(url, options);
}

function feedAuthorFromFeed(feed) {
  if (!feed || typeof feed !== 'object') return '';
  return feed.itunesAuthor || (feed.itunes && feed.itunes.author) || feed.author || '';
}

async function readPodcastFeedForIngestion(catalogEntry, sourceId) {
  return readFeedForIngestion(catalogEntry, sourceId, {
    category: 'podcast',
    catalogKey: (catalogEntry && catalogEntry.key) || '',
  });
}

async function readFeedForIngestion(catalogEntry, sourceId, { category = 'article', catalogKey = '' } = {}) {
  const cleanCategory = SOURCE_CATEGORIES.has(category) ? category : 'article';
  const cleanCatalogKey = String(catalogKey || (catalogEntry && catalogEntry.key) || '').trim();
  const source = {
    id: String(sourceId || '').trim(),
    name: String(catalogEntry && catalogEntry.name || '').trim(),
    siteUrl: String(catalogEntry && catalogEntry.siteUrl || '').trim(),
    category: cleanCategory,
    catalogKey: cleanCatalogKey,
    limit: Number.MAX_SAFE_INTEGER,
  };
  if (!source.id || !catalogEntry || !catalogEntry.feedUrl) {
    const error = new Error('catalog feed is required');
    error.statusCode = 400;
    throw error;
  }
  const verifiedShow = cleanCategory === 'podcast' && typeof sourceDiscovery.resolveVerifiedShowConfig === 'function'
    ? sourceDiscovery.resolveVerifiedShowConfig(cleanCatalogKey)
    : null;
  const maxBytes = cleanCategory === 'podcast'
    ? sourceDiscovery.maxRssBytesForVerifiedFeed({ catalogKey: cleanCatalogKey, feedUrl: catalogEntry.feedUrl })
    : MAX_TEXT_RESPONSE_BYTES;
  const headers = (verifiedShow && verifiedShow.usePodcastRssHeaders) ? PODCAST_RSS_HEADERS : RSS_HEADERS;
  const fetched = await fetchTextWithRaw(catalogEntry.feedUrl, TIMEOUT_MS, maxBytes, {
    headers,
    preserve429WhenRetryAfterExceedsDeadline: true,
  });
  let feed;
  try {
    feed = await parser.parseString(fetched.text);
  } catch {
    const error = new Error('订阅地址未返回有效的 RSS/Atom 订阅源，请检查链接后重试。');
    error.statusCode = 422;
    error.code = cleanCategory === 'podcast' ? 'invalid-podcast-feed' : 'invalid-wechat-feed';
    throw error;
  }
  const resolvedFeedUrl = fetched.finalUrl || catalogEntry.feedUrl;
  const feedAuthor = feedAuthorFromFeed(feed);
  const entries = (Array.isArray(feed.items) ? feed.items : []).map(item => normalizeItem(item, source, {
    feedUrl: resolvedFeedUrl,
    feedAuthor,
  }));
  return {
    feedTitle: stripHtml(String(feed.title || '')).replace(/\s+/g, ' ').trim(),
    feedLink: submittedFeedLink(feed),
    feedSiteUrl: submittedFeedSiteUrl(feed, resolvedFeedUrl),
    feedImage: String((feed.itunes && feed.itunes.image) || (feed.image && feed.image.url) || '').trim(),
    feedDescription: stripHtml(String(feed.description || feed.subtitle || '')).slice(0, 400),
    podcastGuid: String(feed.podcastGuid || '').trim(),
    feedAuthor,
    entries,
    headers: fetched.headers,
    rawBuffer: fetched.buffer,
    xml: fetched.text,
    feed,
    feedUrl: resolvedFeedUrl,
  };
}

async function readWechatFeedForIngestion(catalogEntry, sourceId) {
  return readFeedForIngestion(catalogEntry, sourceId, { category: 'article' });
}

async function probeXiaoyuzhouDeclaredCount(verifiedShow, {
  fetchBuffer = fetchPublicBuffer,
  timeoutMs = 5000,
  now = Date.now,
} = {}) {
  if (!verifiedShow || verifiedShow.referencePlatform !== 'xiaoyuzhou' || !verifiedShow.referencePid) {
    return { platformDeclaredCount: null, platformVerifiedAt: null };
  }
  const pid = String(verifiedShow.referencePid || '').trim();
  const url = `https://www.xiaoyuzhoufm.com/podcast/${encodeURIComponent(pid)}`;
  try {
    const response = await fetchBuffer(url, {
      timeout: timeoutMs,
      maxBytes: MAX_HTML_RESPONSE_BYTES,
      maxRedirects: 3,
      headers: BROWSER_HEADERS,
    });
    if (!response || response.status < 200 || response.status >= 300 || !response.buffer || !response.buffer.length) {
      return { platformDeclaredCount: null, platformVerifiedAt: null };
    }
    const html = decodeResponseBuffer(response.buffer, response.headers);
    const $ = cheerio.load(html);
    const nextDataText = $('#__NEXT_DATA__').html() || '';
    if (!nextDataText) return { platformDeclaredCount: null, platformVerifiedAt: null };
    const nextData = JSON.parse(nextDataText);
    const podcast = nextData && nextData.props && nextData.props.pageProps && nextData.props.pageProps.podcast;
    if (!podcast || String(podcast.pid || '').trim() !== pid) {
      return { platformDeclaredCount: null, platformVerifiedAt: null };
    }
    const count = Number(podcast.episodeCount);
    if (!Number.isInteger(count) || count < 0) {
      return { platformDeclaredCount: null, platformVerifiedAt: null };
    }
    return {
      platformDeclaredCount: count,
      platformVerifiedAt: now(),
    };
  } catch {
    return { platformDeclaredCount: null, platformVerifiedAt: null };
  }
}

function sourceLimit(source) {
  return Math.min(source.limit || 20, 30);
}

async function persistParsedFeed(source, feed, feedUrl) {
  const limit = sourceLimit(source);
  const feedAuthor = feedAuthorFromFeed(feed);
  let entries = newestEntries((feed.items || []).map(item => normalizeItem(item, source, { feedUrl, feedAuthor })), limit);
  entries = await hydrateSourceEntries(source, entries);
  entries = isHackerNewsSource(source) ? rankHackerNewsEntries(entries, limit) : newestEntries(entries, limit);
  const finalized = await finalizeFetchedSource(source, entries, {
    feedUrl,
    feedTitle: feed.title || source.name,
  });
  if (feed && Buffer.isBuffer(feed[RAW_FEED_BUFFER])) {
    try {
      const ingestion = source && source.id ? store.getSourceIngestionBySourceId(source.id) : null;
      await require('./source-backfill').discoverFromFeed({
        source,
        feedUrl: (ingestion && ingestion.feedUrl) || feedUrl || feed[RAW_FEED_URL],
        rawBuffer: feed[RAW_FEED_BUFFER],
        xml: feed[RAW_FEED_XML] || '',
        feed,
      });
    } catch (error) {
      console.warn(`[source-backfill] feed discovery skipped for ${source.id}:`, error && error.message || error);
    }
  }
  return finalized;
}

async function captureIngestedDocuments(source, entries) {
  for (const entry of entries || []) {
    const rawEvidence = entry && entry[RAW_FETCH_EVIDENCE];
    const sourceComponents = entry && entry[DOCUMENT_SOURCE_COMPONENTS] || [];
    const persistedEntry = entry && entry.id ? store.getEntry(entry.id) : null;
    const documentEntry = persistedEntry || entry;
    const currentDocument = entry && entry.id ? store.getCurrentArticleDocument(entry.id) : null;
    const preservedFetchedDocument = Boolean(
      persistedEntry && persistedEntry.originalFetchedAt
      && currentDocument && currentDocument.provenance === 'fetched'
      && !sameDocumentProjection(entry, persistedEntry)
    );
    try {
      if (rawEvidence) {
        const setCurrent = sameDocumentProjection(entry, documentEntry);
        await documentPipeline.captureFetched({ entry, response: rawEvidence, sourceComponents, setCurrent });
        if (!setCurrent && !store.getCurrentArticleDocument(entry.id)) {
          await documentPipeline.captureFeed({ entry: documentEntry });
        }
      } else if (!preservedFetchedDocument) {
        await documentPipeline.captureFeed({ entry: documentEntry, sourceComponents });
      }
    } catch (error) {
      console.warn(`[document-shadow] feed ${entry && entry.id || source.id} skipped: ${error.message || error}`);
    } finally {
      if (entry) {
        delete entry[RAW_FETCH_EVIDENCE];
        delete entry[DOCUMENT_SOURCE_COMPONENTS];
      }
    }
  }
}

async function recordIngestedSource(source, entries, { feedUrl = '', feedTitle = '' } = {}) {
  const fetchedAt = Date.now();
  await captureIngestedDocuments(source, entries);
  const cachedEntries = (Array.isArray(entries) ? entries : [])
    .map(storedEntryForCache)
    .filter(Boolean);
  cache[source.id] = {
    fetchedAt,
    lastAttemptAt: fetchedAt,
    nextRetryAt: 0,
    failureCount: 0,
    feedUrl,
    feedTitle: feedTitle || source.name,
    status: 'ok',
    error: null,
    entries: cachedEntries,
  };
  markCacheSourceChanged(source.id);
  saveDisk();
  return { ...cache[source.id], entries: cachedEntries };
}

function sameDocumentProjection(left, right) {
  return ['title', 'summary', 'content'].every(field => (
    String(left && left[field] || '') === String(right && right[field] || '')
  ));
}

async function finalizeFetchedSource(source, entries, { feedUrl = '', feedTitle = '' } = {}) {
  const fetchedAt = Date.now();
  entries = store.reconcileSourceEntries(source.id, entries);
  const previousHashes = new Map(entries.map(entry => {
    const existing = entry && entry.id ? store.getEntry(entry.id) : null;
    return [entry && entry.id, existing && existing.contentHash ? existing.contentHash : ''];
  }));
  store.upsertEntries(entries);
  await captureIngestedDocuments(source, entries);
  cache[source.id] = {
    fetchedAt,
    lastAttemptAt: fetchedAt,
    nextRetryAt: 0,
    failureCount: 0,
    feedUrl,
    feedTitle: feedTitle || source.name,
    status: 'ok',
    error: null,
    entries: entries.map(storedEntryForCache).filter(Boolean),
  };
  markCacheSourceChanged(source.id);
  saveDisk();
  await autoHydrateOriginalContent(source, cache[source.id].entries);
  const cachedEntries = entries.map(storedEntryForCache).filter(Boolean);
  const changedEntries = changedEntriesAfterUpsert(previousHashes, cachedEntries);
  cache[source.id].entries = cachedEntries;
  markCacheSourceChanged(source.id);
  saveDisk();
  return { ...cache[source.id], changedEntries };
}

async function fetchCombinedSource(source) {
  const errors = [];
  const combinedEntries = [];
  const feedUrls = [];
  const feedTitles = [];

  for (const url of expandCandidates(source.feeds)) {
    try {
      const feed = await parseFeedUrl(url, source);
      feedUrls.push(url);
      if (feed.title) feedTitles.push(feed.title);
      combinedEntries.push(...(feed.items || []).map(item => normalizeItem(item, source, { feedUrl: url })));
    } catch (error) {
      errors.push(`${url}: ${error.message || error}`);
    }
  }

  if (!combinedEntries.length && Array.isArray(source.fallbackFeeds)) {
    for (const url of expandCandidates(source.fallbackFeeds)) {
      try {
        const feed = await parseFeedUrl(url, source);
        const limit = sourceLimit(source);
        let entries = newestEntries((feed.items || []).map(item => normalizeItem(item, source, { feedUrl: url })), limit);
        entries = await hydrateSourceEntries(source, entries);
        entries = isHackerNewsSource(source) ? rankHackerNewsEntries(entries, limit) : newestEntries(entries, limit);
        return finalizeFetchedSource(source, entries, {
          feedUrl: url,
          feedTitle: feed.title || source.name,
        });
      } catch (error) {
        errors.push(`${url}: ${error.message || error}`);
      }
    }
  }

  if (!combinedEntries.length) throw new Error(errors.slice(0, 3).join('; ') || 'no feed items');

  const limit = sourceLimit(source);
  let entries = isHackerNewsSource(source)
    ? rankHackerNewsEntries(combinedEntries, limit)
    : newestEntries(combinedEntries, limit);
  entries = await hydrateSourceEntries(source, entries);
  entries = isHackerNewsSource(source) ? rankHackerNewsEntries(entries, limit) : newestEntries(entries, limit);
  return finalizeFetchedSource(source, entries, {
    feedUrl: feedUrls.join(', '),
    feedTitle: feedTitles[0] || source.name,
  });
}

function hasReadableEntriesForSource(sourceId) {
  const prev = cache[sourceId];
  if (prev && Array.isArray(prev.entries) && prev.entries.length > 0) return true;
  const meta = store.getEntryMetaBySource()[sourceId];
  return Boolean(meta && Number(meta.entryCount) > 0);
}

function diskCachedSource(sourceId) {
  try {
    const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' && parsed[sourceId] && typeof parsed[sourceId] === 'object'
      ? parsed[sourceId]
      : null;
  } catch {
    return null;
  }
}

function storedCachedEntriesForSource(source) {
  try {
    return store.getEntriesBySourceIds([source.id], {
      limit: sourceLimit(source),
      includeContent: true,
    }).map(storedEntryForCache).filter(Boolean);
  } catch {
    return [];
  }
}

function recordNotModifiedRefresh(source, url, headers = null) {
  if (headers) recordHttpCacheFromHeaders(url, headers);
  const nowAt = Date.now();
  const prev = cache[source.id] || diskCachedSource(source.id);
  const existingEntries = prev && Array.isArray(prev.entries) && prev.entries.length
    ? prev.entries
    : storedCachedEntriesForSource(source);
  cache[source.id] = {
    ...(prev || {}),
    fetchedAt: nowAt,
    lastAttemptAt: nowAt,
    nextRetryAt: 0,
    failureCount: 0,
    feedUrl: (prev && prev.feedUrl) || url,
    feedTitle: (prev && prev.feedTitle) || source.name,
    status: 'ok',
    error: null,
    entries: existingEntries,
  };
  markCacheSourceChanged(source.id);
  saveDisk();
  return { ...cache[source.id], changedEntries: [], notModified: true };
}

async function fetchSource(source, options = {}) {
  if (source && source.manual) {
    cache[source.id] = manualSourceCache(source);
    markCacheSourceChanged(source.id);
    saveDisk();
    return cache[source.id];
  }
  const ingestion = source && store.getSourceIngestionBySourceId(source.id);
  // Catalog and verified-show feeds require explicit identity verification and cutoff enrollment before generic refresh.
  const unregisteredWechatCatalogKey = ingestion ? '' : sourceDiscovery.wechatCatalogKeyForSource(source);
  if (unregisteredWechatCatalogKey) {
    return recordSourceFailure(source, new Error(
      `WeChat catalog feed requires explicit catalog-key activation before refresh (catalog key: ${unregisteredWechatCatalogKey})`,
    ));
  }
  const unregisteredVerifiedPodcastKey = !ingestion && typeof sourceDiscovery.verifiedShowKeyForFeedUrl === 'function'
    ? (Array.isArray(source && source.feeds) ? source.feeds.map(sourceDiscovery.verifiedShowKeyForFeedUrl).find(Boolean) || '' : '')
    : '';
  if (unregisteredVerifiedPodcastKey) {
    return recordSourceFailure(source, new Error(
      `Verified podcast feed requires explicit catalog-key activation before refresh (catalog key: ${unregisteredVerifiedPodcastKey})`,
    ));
  }
  if (source && source.combineFeeds) return fetchCombinedSource(source);
  const candidates = ingestion ? [ingestion.feedUrl] : expandCandidates(source.feeds);
  const effectiveSource = ingestion ? { ...source, catalogKey: ingestion.catalogKey } : source;
  let lastErr = null;
  for (const url of candidates) {
    try {
      const verifiedShow = ingestion && ingestion.platform === 'podcast' && typeof sourceDiscovery.resolveVerifiedShowConfig === 'function'
        ? sourceDiscovery.resolveVerifiedShowConfig(ingestion.catalogKey)
        : null;
      const maxBytes = ingestion
        ? sourceDiscovery.maxRssBytesForVerifiedFeed({ catalogKey: ingestion.catalogKey, feedUrl: url })
        : MAX_TEXT_RESPONSE_BYTES;
      const headers = (verifiedShow && verifiedShow.usePodcastRssHeaders) ? PODCAST_RSS_HEADERS : RSS_HEADERS;
      const httpCache = ingestion && typeof store.getSourceHttpCache === 'function'
        ? store.getSourceHttpCache(url)
        : null;
      if (!options.bypassCache && httpCache && httpCache.expiresAt > Date.now() && hasReadableEntriesForSource(source.id)) {
        return recordNotModifiedRefresh(source, url, null);
      }
      const feed = await parseFeedUrl(url, effectiveSource, {
        maxBytes,
        headers,
        ifNoneMatch: httpCache ? httpCache.etag : '',
        ifModifiedSince: httpCache ? httpCache.lastModified : '',
        allowNotModified: Boolean(ingestion),
      });
      if (feed && feed.notModified) {
        return recordNotModifiedRefresh(source, url, feed.headers);
      }
      const resolvedFeedUrl = feed[RAW_FEED_URL] || url;
      let verifiedProbe = null;
      if (ingestion) {
        const feedAuthor = feedAuthorFromFeed(feed);
        const parsed = {
          feedTitle: stripHtml(String(feed.title || '')).replace(/\s+/g, ' ').trim(),
          feedLink: submittedFeedLink(feed),
          feedSiteUrl: submittedFeedSiteUrl(feed, resolvedFeedUrl),
          feedImage: String((feed.itunes && feed.itunes.image) || (feed.image && feed.image.url) || '').trim(),
          podcastGuid: String(feed.podcastGuid || '').trim(),
          entries: (Array.isArray(feed.items) ? feed.items : []).map(item => ({
            ...normalizeItem(item, effectiveSource, { feedUrl: resolvedFeedUrl, feedAuthor }),
            guid: typeof (item && item.guid) === 'string'
              ? item.guid.trim()
              : String(item && item.guid && item.guid._ || '').trim(),
          })),
        };
        verifyRegisteredFeed({
          ingestion,
          verifiedShow,
          sourceName: source.name,
          feedTitle: parsed.feedTitle,
          feedLink: parsed.feedLink,
          feedSiteUrl: parsed.feedSiteUrl,
          feedImage: parsed.feedImage,
          podcastGuid: parsed.podcastGuid,
          entries: parsed.entries,
          finalUrl: resolvedFeedUrl,
        });
        if (ingestion.platform === 'podcast' && verifiedShow && verifiedShow.probeDeclaredCount
            && verifiedShow.referencePlatform === 'xiaoyuzhou') {
          verifiedProbe = await probeXiaoyuzhouDeclaredCount(verifiedShow);
        }
      }
      const finalized = await persistParsedFeed(effectiveSource, feed, url);
      if (ingestion && feed && feed[RAW_FEED_HEADERS]) {
        recordHttpCacheFromHeaders(url, feed[RAW_FEED_HEADERS]);
      }
      if (ingestion) {
        const entryStats = store.sourceBackfill.getSourceEntryStats(source.id);
        const update = {
          resolvedFeedUrl,
          lastVerifiedAt: Date.now(),
        };
        if (ingestion.platform === 'podcast') {
          const effectiveDeclaredCount = verifiedProbe && verifiedProbe.platformDeclaredCount != null
            ? verifiedProbe.platformDeclaredCount
            : ingestion.platformDeclaredCount;
          if (verifiedProbe && verifiedProbe.platformDeclaredCount != null) {
            update.platformDeclaredCount = verifiedProbe.platformDeclaredCount;
            update.platformVerifiedAt = verifiedProbe.platformVerifiedAt;
          }
          update.scopeStatus = computePodcastScopeStatus(entryStats.entryCount, effectiveDeclaredCount);
        }
        store.updateSourceIngestionVerification(source.id, update);
      }
      return finalized;
    } catch (e) {
      if (e && ['wechat-account-mismatch', 'wechat-account-identity-changed', 'podcast-account-mismatch', 'podcast-channel-mismatch', 'podcast-episode-mismatch'].includes(e.code)) {
        try {
          store.sourceBackfill.recordCoverageMismatch(source.id, {
            errorCode: 'ERR_BACKFILL_ACCOUNT_MISMATCH',
            errorMessage: '供给账号身份与已验证来源不一致，已保留既有内容',
          });
        } catch { /* best-effort mismatch recording */ }
      }
      lastErr = e;
    }
  }
  return recordSourceFailure(source, lastErr);
}

function recordSourceFailure(source, error) {
  if (!source || !source.id) return null;
  const prev = cache[source.id];
  const attemptedAt = Date.now();
  const failureCount = Math.max(0, Number(prev && prev.failureCount) || 0) + 1;
  const retryDelay = Math.min(30 * 60 * 1000, 60 * 1000 * (2 ** Math.min(4, failureCount - 1)));
  const persistedSourceMeta = store.getEntryMetaBySource()[source.id];
  const persistedEntryCount = Number(persistedSourceMeta && persistedSourceMeta.entryCount) || 0;
  const hasReadableSnapshot = Boolean(prev && prev.entries && prev.entries.length) || persistedEntryCount > 0;
  cache[source.id] = {
    ...(prev || { entries: [] }),
    fetchedAt: prev && prev.fetchedAt || 0,
    lastAttemptAt: attemptedAt,
    nextRetryAt: attemptedAt + retryDelay,
    failureCount,
    status: hasReadableSnapshot ? 'stale' : 'error',
    error: error ? String(error.message || error).slice(0, 200) : 'unknown error',
  };
  markCacheSourceChanged(source.id);
  saveDisk();
  return cache[source.id];
}

async function refreshAll(onProgress) {
  const targets = mergedSources().filter(source => source.enabled);
  let idx = 0, done = 0;
  const changedEntries = [];
  async function worker() {
    while (idx < targets.length) {
      const source = targets[idx++];
      try {
        const result = await fetchSource(source);
        if (result && Array.isArray(result.changedEntries)) changedEntries.push(...result.changedEntries);
      } catch (error) {
        recordSourceFailure(source, error);
        console.error(`[refreshAll] ${source.id} failed`, error);
      } finally {
        done++;
        if (onProgress) onProgress(done, targets.length, source.id);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { changedEntries };
}

function getSourcesMeta({ includeDisabled = true, includeConfig = false, includeBackfill = false } = {}) {
  const persistedMeta = store.getEntryMetaBySource();
  const sourceBackfill = require('./source-backfill');
  const coverageMap = sourceBackfill.getPublicSourcesCoverage();
  const allMerged = mergedSources().filter(source => includeDisabled || source.enabled);
  const adminBackfillMap = includeBackfill ? sourceBackfill.getAdminSourcesBackfillMap(allMerged) : null;
  return allMerged.map(s => {
    const coverage = coverageMap[s.id] || sourceBackfill.buildPublicCoverageSummary(s.id, null, { entryCount: 0 });
    const adminBackfill = adminBackfillMap && adminBackfillMap[s.id] ? { backfill: adminBackfillMap[s.id] } : {};
    if (s.manual) {
      let meta = null;
      try {
        meta = store.getSubmissionMeta();
      } catch (error) {
        const fallback = cache[s.id];
        meta = {
          latestAt: fallback && fallback.fetchedAt || null,
          count: fallback && Array.isArray(fallback.entries) ? fallback.entries.length : 0,
        };
      }
      return {
        id: s.id,
        name: s.name,
        category: s.category,
        siteUrl: s.siteUrl,
        contentKind: s.contentKind || '',
        description: s.description || '',
        note: s.note || '',
        enabled: s.enabled,
        labels: s.labels,
        isCustom: Boolean(s.isCustom),
        ...(includeConfig && s.isCustom ? { feedUrl: s.feeds[0] || '' } : {}),
        editorialPriority: s.editorialPriority,
        displayOrder: s.displayOrder,
        status: 'ok',
        error: null,
        fetchedAt: meta.latestAt,
        entryCount: meta.count,
        coverage,
        ...adminBackfill,
      };
    }
    const c = cache[s.id];
    const stored = persistedMeta[s.id] || { entryCount: 0, latestAt: null };
    const ingestion = s.isCustom ? store.getSourceIngestionBySourceId(s.id) : null;
    const verifiedShow = ingestion && ingestion.platform === 'podcast'
      ? sourceDiscovery.resolveVerifiedShow(ingestion.catalogKey)
      : null;
    return {
      id: s.id,
      name: s.name,
      category: s.category,
      siteUrl: s.siteUrl,
      contentKind: s.contentKind || '',
      description: s.description || '',
      note: s.note || '',
      enabled: s.enabled,
      labels: s.labels,
      isCustom: Boolean(s.isCustom),
      ...(includeConfig && s.isCustom ? { feedUrl: s.feeds[0] || '' } : {}),
      ...(verifiedShow && verifiedShow.license ? { license: verifiedShow.license } : {}),
      editorialPriority: s.editorialPriority,
      displayOrder: s.displayOrder,
      status: c ? c.status : stored.entryCount ? 'cached' : 'pending',
      error: c ? c.error : null,
      fetchedAt: c ? c.fetchedAt : stored.latestAt,
      entryCount: stored.entryCount,
      coverage,
      ...adminBackfill,
    };
  });
}

function normalizeSearchText(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function entrySearchText(entry, source, titleZh = '') {
  return [
    entry && entry.title,
    titleZh,
    entry && entry.summary,
    entry && entry.summaryZh,
    entry && stripHtml(entry.content || ''),
    source && source.name,
    source && source.category,
  ].filter(Boolean).join(' ');
}

function entryMatchesSearch(entry, source, titleZh, query) {
  const terms = normalizeSearchText(query).split(' ').filter(Boolean);
  if (!terms.length) return true;
  const haystack = normalizeSearchText(entrySearchText(entry, source, titleZh));
  return terms.every(term => haystack.includes(term));
}

function entrySortTimestamp(entry) {
  const publishedTs = Number(entry && entry.publishedTs) || 0;
  const identity = String(entry && entry.platformIdentity || '');
  if (identity.startsWith('wechat:') || identity.startsWith('xiaoyuzhou:')) return publishedTs;
  return publishedTs || Number(entry && entry.createdAt) || 0;
}

function getEntries({
  sourceId,
  category,
  q,
  limit = 400,
  viewer = null,
  includeContent = true,
  assetItemLimit = 3,
  includeAssetSummaries = true,
  includeStats = true,
  excludeAutoAi = false,
  excludeUnverifiedWechatAutoAi = false,
  excludeUnregisteredWechatCatalogSources = false,
} = {}) {
  const sources = mergedSources();
  const byId = Object.fromEntries(sources.map(s => [s.id, s]));
  const selectedSourceIds = sources
    .filter(src => src.enabled)
    .filter(src => !sourceId || src.id === sourceId)
    .filter(src => !category || src.category === category)
    .filter(src => !excludeUnregisteredWechatCatalogSources
      || !sourceDiscovery.wechatCatalogKeyForSource(src)
      || Boolean(store.getSourceIngestionBySourceId(src.id)))
    .map(src => src.id);
  const scanLimit = q ? 5000 : Math.max(1, Math.min(5000, Number.parseInt(limit, 10) || 400));
  let all = store.getEntriesBySourceIds(selectedSourceIds, {
    limit: scanLimit,
    includeContent,
    excludeAutoAi,
    excludeUnverifiedWechatAutoAi,
  }).map(decorateEntry);
  if (q) {
    all = all.filter(entry => entryMatchesSearch(entry, byId[entry.sourceId], entry.titleZh, q));
  }
  if (sourceId === HACKERNEWS_SOURCE_ID && !category && !q) {
    all = rankHackerNewsEntries(all, limit);
  } else {
    all.sort((a, b) => entrySortTimestamp(b) - entrySortTimestamp(a));
  }
  return withTranslations(all.slice(0, limit), viewer, {
    assetItemLimit,
    includeAssetSummaries,
    includeStats,
  });
}

function getSourceById(id) {
  return mergedSources().find(s => s.id === id) || null;
}

/**
 * Returns one keyset-paginated page of persisted entries for an enabled source.
 */
function getSourceHistory({
  sourceId,
  cursor = '',
  limit = 50,
  sort = SOURCE_HISTORY_SORT,
  viewer = null,
  includeContent = false,
  assetItemLimit = 3,
  includeAssetSummaries = true,
  includeStats = true,
} = {}) {
  const cleanId = String(sourceId || '').trim();
  const source = cleanId ? getSourceById(cleanId) : null;
  if (!source || !isEnabled(source)) {
    const error = new Error('source not found');
    error.statusCode = 404;
    throw error;
  }
  const page = store.getSourceHistoryPage(source.id, {
    cursor,
    limit,
    sort,
    includeContent,
  });
  const entries = withTranslations(page.entries.map(decorateEntry), viewer, {
    assetItemLimit,
    includeAssetSummaries,
    includeStats,
  });
  return {
    entries,
    hasMore: page.hasMore,
    nextCursor: page.nextCursor,
  };
}

function getEntryById(id, viewer = null) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const stored = store.getEntry(cleanId);
  return stored ? withTranslations([decorateEntry(stored)], viewer)[0] : null;
}

function getEntryByIdPrefix(prefix, viewer = null) {
  const clean = String(prefix || '').trim();
  if (clean.length < 6) return null;
  const stored = store.getEntryByIdPrefix(clean);
  return stored ? withTranslations([decorateEntry(stored)], viewer)[0] : null;
}

function deleteEntry(entryId, { userId = '', reason = '' } = {}) {
  const cleanId = String(entryId || '').trim();
  if (!cleanId) return null;
  const entry = getEntryById(cleanId);
  const result = store.softDeleteEntry(cleanId, { userId, reason });
  if (!result) return null;
  removeCachedEntry(result.id);
  return { ...result, entry };
}

function refreshUserSubmittedProjection() {
  cache[USER_SUBMITTED_SOURCE_ID] = manualSourceCache(getSourceById(USER_SUBMITTED_SOURCE_ID));
  markCacheSourceChanged(USER_SUBMITTED_SOURCE_ID);
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    if (writeDiskNow({ lockTimeoutMs: 500 })) return false;
    saveDisk();
  } catch (error) {
    console.error('[cache] reader-submission projection persistence failed:', error.message);
  }
  return true;
}

function deleteUserSubmissions(userId, {
  deletedBy = '', reason = '', expectedVisibleSubmissionCount,
} = {}) {
  const result = store.softDeleteUserSubmissions(userId, {
    deletedBy,
    reason,
    expectedVisibleSubmissionCount,
  });
  return { ...result, projectionRefreshPending: refreshUserSubmittedProjection() };
}

function moderateUser(userId, { adminUserId = '', reason = '', expectedImpact } = {}) {
  const result = store.disableUserForModeration(userId, { adminUserId, reason, expectedImpact });
  return { ...result, projectionRefreshPending: refreshUserSubmittedProjection() };
}

function withTranslations(entries, viewer = null, {
  assetItemLimit = 3,
  includeAssetSummaries = true,
  includeStats = true,
} = {}) {
  const decorated = entries.map(decorateEntry);
  const ids = decorated.map(e => e.id);
  const assetMap = includeAssetSummaries ? store.getEntryAssetSummaries(ids, { itemLimit: assetItemLimit }) : {};
  const statsMap = includeStats ? store.getEntryStats(ids, viewer) : {};
  return decorated.map(entry => ({
    ...entry,
    titleZh: entry.titleZh || null,
    ...(includeAssetSummaries ? {
      assets: assetMap[entry.id] || entry.assets || { translation: false, rewrite: false, comments: 0, chatMessages: 0, latestAt: 0, latestTypes: [] },
    } : {}),
    ...(includeStats ? { stats: statsMap[entry.id] || entry.stats || null } : {}),
  }));
}

module.exports = {
  loadDisk,
  flushDisk,
  fetchSource,
  fetchText,
  readFeedForIngestion,
  readWechatFeedForIngestion,
  probeXiaoyuzhouDeclaredCount,
  readPodcastFeedForIngestion,
  saveFeedHttpCache: recordHttpCacheFromHeaders,
  recordIngestedSource,
  recordSourceFailure,
  refreshAll,
  getSourcesMeta,
  getEntries,
  getSourceHistory,
  getSourceById,
  createCustomSource,
  updateCustomSource,
  archiveCustomSource,
  isCustomSource,
  getEntryById,
  getEntryByIdPrefix,
  fetchEntryOriginal,
  cleanupHackerNewsOriginalSummaries,
  fetchProductHuntOfficialContext,
  submitLink,
  queueSubmittedLink,
  approveSubmissionRequest,
  rejectSubmissionRequest,
  deleteEntry,
  deleteUserSubmissions,
  moderateUser,
  setEnabled,
  updateSourcePreference,
  moveSource,
  isEnabled,
  normalizeFeedAuthor,
  normalizeItem,
  xiaoyuzhouPlatformIdentity,
  newestEntries,
  sourceLimit,
  publicHttpUrl,
  structuredDatePublished,
  assertPublicHttpUrl,
  createPinnedDispatcher,
  resolvePublicTarget,
  fetchPublicBuffer,
  safeRasterMimeType,
  __test: {
    acquireCacheWriteLock,
    cleanOriginalSummary,
    stripHackerNewsFeedBoilerplate,
    aihotDailyDateFromEntry,
    buildAihotDailyHtml,
    createPinnedLookup,
    decodeResponseBuffer,
    fetchAihotDailyJson,
    fetchHtmlWithManualRedirects,
    fetchPublicBuffer,
    fetchText,
    hydrateAihotDailyEntries,
    isAihotDailyFullContent,
    isNonPublicIpAddress,
    mergeCacheEntries,
    mergeCacheSources,
    parseRssUrl,
    resolvePublicTarget,
    releaseCacheWriteLock,
    safeRasterMimeType,
    submittedContentRiskReason,
    validateSubmittedUrlShape,
    waitForProductHuntBackfill,
  },
};
