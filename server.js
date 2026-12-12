const { createAiInputPreparation, plainText } = require('./lib/ai-input-preparation');
const { createWorkerRecovery } = require('./lib/worker-recovery');
const express = require('express');
const path = require('path');
const fs = require('fs');
const { fork } = require('child_process');
const compression = require('compression');
const fetcher = require('./lib/fetcher');
const deepseek = require('./lib/deepseek');
const documentPipeline = require('./lib/document-pipeline');
const { createOnepageModule } = require('./lib/onepage');
const { createSourceDiscovery, VERIFIED_SHOWS } = require('./lib/source-discovery');
const { createSourceIngestion } = require('./lib/source-ingestion');
const sourceBackfill = require('./lib/source-backfill');
const {
  parseSourceHistoryLimit,
  parseSourceHistorySort,
  decodeSourceHistoryCursor,
} = require('./lib/source-history');
const { requestAiConfig } = require('./lib/request-ai-config');
const { SITE_AI_TASKS, SECRET_ENV: SITE_AI_SECRET_ENV } = require('./lib/site-ai-store');
const store = require('./lib/store');
const translationJobs = require('./lib/translation-jobs');
const translationRollout = require('./lib/translation-rollout');
const {
  currentTranslationJob,
  publicTranslationJob,
  translationResponse,
  versionedTranslationState,
} = require('./lib/translation-reading');
const { enqueueDocumentTranslation } = require('./lib/translation-job-request');
const { getVersionedPipelineStatus } = require('./lib/versioned-pipeline-status');

const app = express();
const onepageService = createOnepageModule({
  store,
  generatePayload: deepseek.generateOnepagePayload,
});
const sourceDiscovery = createSourceDiscovery({
  store,
  isSourceOnline: sourceId => {
    const source = fetcher.getSourceById(sourceId);
    return Boolean(source && fetcher.isEnabled(source));
  },
  fetchCatalogText: url => fetcher.fetchText(url, 20000, 5 * 1024 * 1024),
});
const sourceIngestion = createSourceIngestion({ store, sourceDiscovery, fetcher });
app.disable('x-powered-by');
const PORT = process.env.PORT || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const SITE_URL = (() => {
  try {
    return new URL(String(process.env.SITE_URL || 'https://rss.namooca.com').trim()).toString().replace(/\/$/, '');
  } catch {
    return 'https://rss.namooca.com';
  }
})();
const SITE_HOSTNAME = new URL(SITE_URL).hostname;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAILY_REFRESH_HOUR_SHANGHAI = 8;
const STARTUP_REFRESH_DELAY_MS = parseInt(process.env.STARTUP_REFRESH_DELAY_MS || '30000', 10);
const SOURCE_INTERACTION_REFRESH_COOLDOWN_MS = parseInt(process.env.SOURCE_INTERACTION_REFRESH_COOLDOWN_MS || `${5 * MINUTE_MS}`, 10);
const FRESHNESS_SWEEP_INTERVAL_MS = parseInt(process.env.FRESHNESS_SWEEP_INTERVAL_MS || `${5 * MINUTE_MS}`, 10);
const SOURCE_CATALOG_REFRESH_INTERVAL_MS = parseInt(process.env.SOURCE_CATALOG_REFRESH_INTERVAL_MS || `${24 * HOUR_MS}`, 10);
const FRESHNESS_STARTUP_DELAY_MS = parseInt(process.env.FRESHNESS_STARTUP_DELAY_MS || `${2 * MINUTE_MS}`, 10);
const FRESHNESS_SWEEP_BATCH_SIZE = parseInt(process.env.FRESHNESS_SWEEP_BATCH_SIZE || '3', 10);
const FRESHNESS_SWEEP_MAX_COST = parseInt(process.env.FRESHNESS_SWEEP_MAX_COST || '6', 10);
const PERIODICAL_SWEEP_INTERVAL_MS = parseInt(process.env.PERIODICAL_SWEEP_INTERVAL_MS || `${HOUR_MS}`, 10);
const NEWS_REFRESH_INTERVAL_MS = parseInt(process.env.NEWS_REFRESH_INTERVAL_MS || `${30 * MINUTE_MS}`, 10);
const ARTICLE_REFRESH_INTERVAL_MS = parseInt(process.env.ARTICLE_REFRESH_INTERVAL_MS || `${2 * HOUR_MS}`, 10);
const PODCAST_REFRESH_INTERVAL_MS = parseInt(process.env.PODCAST_REFRESH_INTERVAL_MS || `${6 * HOUR_MS}`, 10);
const TITLE_TRANSLATION_LIMIT = parseInt(process.env.TITLE_TRANSLATION_LIMIT || '80', 10);
const AUTO_REWRITE_SOURCE_IDS = new Set(String(process.env.AUTO_REWRITE_SOURCE_IDS || '')
  .split(',')
  .map(id => id.trim())
  .filter(Boolean));
const SESSION_COOKIE = 'namoo_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;
const INDEX_PATH = path.join(__dirname, 'public', 'index.html');
const DOMPURIFY_PATH = require.resolve('dompurify/dist/purify.min.js');
const DOMPURIFY_VERSION = JSON.parse(fs.readFileSync(
  path.join(path.dirname(require.resolve('dompurify')), '..', 'package.json'),
  'utf8',
)).version;
const REFRESH_WORKER_PATH = path.join(__dirname, 'scripts', 'refresh-worker.js');
const TEST_TRANSLATION_WORKER_PATH = process.env.NODE_ENV === 'test'
  ? String(process.env.TRANSLATION_WORKER_PATH || '').trim()
  : '';
const TRANSLATION_WORKER_PATH = TEST_TRANSLATION_WORKER_PATH
  || path.join(__dirname, 'scripts', 'translation-worker.js');
const TEST_PERIODICAL_WORKER_PATH = process.env.NODE_ENV === 'test'
  ? String(process.env.PERIODICAL_WORKER_PATH || '').trim()
  : '';
const PERIODICAL_WORKER_PATH = TEST_PERIODICAL_WORKER_PATH
  || path.join(__dirname, 'scripts', 'periodical-worker.js');
const BACKFILL_WORKER_PATH = path.join(__dirname, 'scripts', 'source-backfill-worker.js');
const PERIODICAL_WORKER_SAFE_LOG = /^\[periodical-build\] issue=(?:periodical:(?:daily|weekly|monthly):[0-9W-]+|-) job=(?:periodical-job:[a-f0-9]{64}|-) source=(?:[a-f0-9]{1,12}|-) input=(?:[a-f0-9]{1,12}|-) revision=\d+ candidates=\d+ events=\d+ state=(?:queued|running|retry_wait|succeeded|failed|superseded|noop|worker_failed|check_failed) durationMs=\d+(?: inputs=(?:periodical:daily:\d{4}-\d{2}-\d{2}|-):[a-z0-9_]{1,40}(?:,(?:periodical:daily:\d{4}-\d{2}-\d{2}|-):[a-z0-9_]{1,40}){0,4}(?:,\+\d+)?)?$/;
const DEFAULT_TITLE = 'Namoo Reader · RSS 阅读器';
const DEFAULT_DESCRIPTION = '围绕 RSS 文章沉淀中文翻译、Namoo 创作草稿、人工点评和文章对话的公开阅读站。';
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const UMAMI_WEBSITE_ID = String(process.env.UMAMI_WEBSITE_ID || '').trim();
const UMAMI_SRC = String(process.env.UMAMI_SRC || '').trim();
const ARTICLE_SHORT_ID_LENGTH = 12;
const ENTRY_CONTENT_RESPONSE_MAX_CHARS = 500000;
const INDEX_TEMPLATE = fs.readFileSync(INDEX_PATH, 'utf8');
const PUBLIC_PROJECTION_TTL_MS = 5 * MINUTE_MS;
const publicProjectionCache = new Map();
const publicEntryListCache = new Map();
const PUBLIC_ENTRY_LIST_CACHE_MAX = 128;
const publicSourceHistoryCache = new Map();
const PUBLIC_SOURCE_HISTORY_CACHE_MAX = 256;
const ASSET_DIRECTORY_META = {
  translation: {
    label: '中文翻译',
    description: 'Namoo Reader 已沉淀中文双语对照翻译的公开 RSS 文章目录。',
  },
  rewrite: {
    label: 'Namoo 创作草稿',
    description: 'Namoo Reader 已沉淀围绕原文事实、创作角度和真人补充位生成的公开创作草稿目录。',
  },
  onepage: {
    label: '速览',
    description: 'Namoo Reader 已沉淀基于稳定原文证据生成并由用户主动发布的速览目录。',
  },
  comments: {
    label: '人工点评',
    description: 'Namoo Reader 已沉淀人工点评的公开 RSS 文章目录。',
  },
  annotations: {
    label: '划线点评',
    description: 'Namoo Reader 已沉淀文章划线点评和段落讨论的公开 RSS 文章目录。',
  },
  chat: {
    label: '文章对话',
    description: 'Namoo Reader 已沉淀公开 AI 文章对话的 RSS 文章目录。',
  },
};

app.set('trust proxy', 1);
app.use(compression());
app.use(express.json({ limit: '2mb' }));
// Body-parser errors echo fragments of the raw body (which may hold a BYOK key);
// answer them here so Express never prints that stack.
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: '请求体 JSON 格式无效' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: '请求体过大' });
  return next(err);
});
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (String(req.get('sec-fetch-site') || '').toLowerCase() === 'cross-site') {
    return res.status(403).json({ error: '拒绝跨站操作' });
  }
  const origin = String(req.get('origin') || '').trim();
  if (!origin) return next();
  try {
    if (new URL(origin).host !== req.get('host')) return res.status(403).json({ error: '拒绝跨站操作' });
  } catch {
    return res.status(403).json({ error: '请求来源无效' });
  }
  return next();
});
function requestMutatesPublicProjection(req) {
  const requestPath = String(req.path || '');
  if (requestPath === '/api/me/profile') return true;
  if (requestPath === '/api/me/entry-state') return typeof (req.body && req.body.starred) === 'boolean';
  if (requestPath.startsWith('/api/admin/')) return true;
  if (requestPath.startsWith('/api/onepages/')) return true;
  if (requestPath.startsWith('/api/entry/')) return !requestPath.endsWith('/view');
  if (requestPath === '/api/translate-titles') return true;
  if (requestPath === '/api/sources') return true;
  if (requestPath.startsWith('/api/sources/')) return !requestPath.endsWith('/refresh-hint');
  return false;
}

app.use((req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && requestMutatesPublicProjection(req)) {
    res.once('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) clearPublicProjectionCaches();
    });
  }
  next();
});
app.use((req, res, next) => {
  try {
    req.user = store.getUserBySessionToken(cookieValue(req, SESSION_COOKIE));
  } catch (error) {
    console.warn('Session lookup skipped:', error.message || error);
    req.user = null;
  }
  next();
});

let refreshing = false;
let refreshProgress = { done: 0, total: 0 };
let refreshWorker = null;
let refreshJob = null;
let refreshLast = null;
let aiWorker = null;
let aiJob = null;
let aiLast = null;
let periodicalFinalizationTimer = null;
const aiQueuedSourceIds = new Set();
let autoRewriteRunning = false;
let autoRewriteLast = null;
const sourceInteractionRefreshAt = new Map();
const faviconCache = new Map();
const FAVICON_MAX_BYTES = 256 * 1024;
const RATE_LIMIT_MAX_BUCKETS = 2048;

function createRateLimiter({ windowMs, max, message, key: keyForRequest = null }) {
  const buckets = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = String(typeof keyForRequest === 'function'
      ? keyForRequest(req)
      : (req.ip || req.socket.remoteAddress || 'unknown'));
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.startedAt >= windowMs) {
      if (!bucket && buckets.size >= RATE_LIMIT_MAX_BUCKETS) {
        buckets.delete(buckets.keys().next().value);
      }
      bucket = { startedAt: now, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count <= max) return next();
    const retryAfter = Math.max(1, Math.ceil((bucket.startedAt + windowMs - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({ error: message || '请求过于频繁，请稍后再试' });
  };
}

const translationRecovery = createWorkerRecovery({
  enabled: () => !(process.env.NODE_ENV === 'test' && process.env.TRANSLATION_WORKER_DISABLED === '1'),
  hasWork: () => store.hasActiveTranslationJobs(),
  start: () => fork(TRANSLATION_WORKER_PATH, [], {
    cwd: __dirname, env: process.env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  }),
  stdout: chunk => {
    for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) console.log(`[translation-worker] ${line}`);
  },
  stderr: chunk => {
    for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) console.warn(`[translation-worker] ${line}`);
  },
  failed: (code, error) => {
    if (error) console.warn('Translation worker failed:', error.message || error);
    if (code) console.warn(`Translation worker exited with code ${code}`);
  },
  checkFailed: error => console.warn('Translation worker active-job check failed:', error.message || error),
});

function wakeTranslationWorker() {
  return translationRecovery.wake();
}

function wakeTranslationWorkerIfNeeded() {
  return translationRecovery.wakeIfNeeded();
}

const periodicalRecovery = createWorkerRecovery({
  enabled: () => store.periodicals.mode !== 'off'
    && !(process.env.NODE_ENV === 'test' && process.env.PERIODICAL_WORKER_DISABLED === '1'),
  hasWork: () => store.periodicals.hasActiveBuildJobs(),
  start: () => fork(PERIODICAL_WORKER_PATH, [], {
    cwd: __dirname, env: process.env, stdio: ['ignore', 'pipe', 'ignore', 'ipc'],
  }),
  stdout: chunk => {
    for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) {
      if (PERIODICAL_WORKER_SAFE_LOG.test(line)) console.log(line);
    }
  },
  failed: (code, error) => {
    if (error || code) {
      console.warn('[periodical-build] issue=- job=- source=- input=- revision=0 candidates=0 events=0 state=worker_failed durationMs=0');
    }
  },
});

function wakePeriodicalWorker() {
  return periodicalRecovery.wake();
}

function wakePeriodicalWorkerIfNeeded() {
  return periodicalRecovery.wakeIfNeeded();
}

let activeBackfillChild = null;
const backfillRecovery = createWorkerRecovery({
  enabled: () => !(process.env.NODE_ENV === 'test' && process.env.BACKFILL_WORKER_DISABLED === '1'),
  hasWork: () => store.sourceBackfill.hasActiveRuns(),
  start: () => {
    const child = fork(BACKFILL_WORKER_PATH, [], {
      cwd: __dirname, env: process.env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    activeBackfillChild = child;
    child.on('message', message => {
      if (activeBackfillChild !== child) return;
      if (message && message.type === 'backfillProgress') {
        clearPublicProjectionCaches();
      }
    });
    child.once('exit', () => {
      if (activeBackfillChild === child) activeBackfillChild = null;
      clearPublicProjectionCaches();
    });
    return child;
  },
  stdout: chunk => {
    for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) {
      if (line.startsWith('[source-backfill]')) console.log(line);
    }
  },
  stderr: chunk => {
    for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) {
      console.warn(`[source-backfill-worker] ${line}`);
    }
  },
  failed: (code, error) => {
    clearPublicProjectionCaches();
    if (error) console.warn('Backfill worker failed:', error.message || error);
    if (code) console.warn(`Backfill worker exited with code ${code}`);
  },
  checkFailed: error => console.warn('Backfill worker active-run check failed:', error.message || error),
});

function wakeBackfillWorker() {
  return backfillRecovery.wake();
}

function wakeBackfillWorkerIfNeeded() {
  return backfillRecovery.wakeIfNeeded();
}

const registerRateLimit = createRateLimiter({
  windowMs: HOUR_MS,
  max: 5,
  message: '该网络注册账号过于频繁，请稍后再试',
});
const loginRateLimit = createRateLimiter({
  windowMs: 15 * MINUTE_MS,
  max: 30,
  message: '登录尝试过于频繁，请稍后再试',
});
const submissionHourlyRateLimit = createRateLimiter({
  windowMs: HOUR_MS,
  max: 6,
  message: '投稿过于频繁，请稍后再试',
  key: req => req.user && req.user.id || req.ip || req.socket.remoteAddress,
});
const submissionDailyRateLimit = createRateLimiter({
  windowMs: 24 * HOUR_MS,
  max: 20,
  message: '今日投稿次数已达上限，请明天再试',
  key: req => req.user && req.user.id || req.ip || req.socket.remoteAddress,
});
const onepageDailyRateLimit = createRateLimiter({
  windowMs: 24 * HOUR_MS,
  max: 20,
  message: '今日速览生成次数已达上限，请明天再试',
  key: req => req.user && req.user.id || req.ip || req.socket.remoteAddress,
});
const originalContentRateLimit = createRateLimiter({
  windowMs: 10 * MINUTE_MS,
  max: 20,
  message: '原文抓取请求过于频繁，请稍后再试',
  key: req => req.user && req.user.id || req.ip || req.socket.remoteAddress,
});
const faviconRateLimit = createRateLimiter({
  windowMs: MINUTE_MS,
  max: 120,
  message: '图标请求过于频繁，请稍后再试',
});

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => HTML_ESCAPES[char]);
}

function safeJsonForHtml(value) {
  const escapes = {
    '<': '\\u003c',
    '>': '\\u003e',
    '&': '\\u0026',
    '\u2028': '\\u2028',
    '\u2029': '\\u2029',
  };
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, char => escapes[char]);
}

function normalizeFaviconTarget(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function fallbackFaviconSvg(target = '') {
  const host = (() => {
    try { return new URL(target).hostname; } catch { return ''; }
  })();
  const letter = (host.replace(/^www\./, '').trim()[0] || 'Q').toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#f1f1ef"/><text x="32" y="39" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="28" font-weight="700" fill="#71716d">${escapeHtml(letter)}</text></svg>`;
}

function faviconCandidates(target, size) {
  const encoded = encodeURIComponent(target);
  return [
    `https://www.google.com/s2/favicons?domain_url=${encoded}&sz=${size}`,
    `${target}/favicon.ico`,
    `${target}/favicon.svg`,
    `${target}/apple-touch-icon.png`,
    `${target}/apple-touch-icon-precomposed.png`,
  ];
}

async function fetchFaviconCandidate(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Namoo Reader favicon proxy/1.0' },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const type = String(response.headers.get('content-type') || '').toLowerCase();
    if (!type.includes('image/') && !type.includes('octet-stream')) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length || buffer.length > FAVICON_MAX_BYTES) return null;
    return { buffer, type: type.split(';')[0] || 'image/png' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function jsonLdScript(value) {
  if (!value) return '';
  return `<script type="application/ld+json">${safeJsonForHtml(value)}</script>`;
}

function clipText(value, max = 180) {
  const text = String(value || '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trim()}…`;
}

function slugifyForUrl(value, fallback = 'article') {
  const slug = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’"“”‘]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || fallback;
}

function entrySlug(entry) {
  return slugifyForUrl(entry && entry.title, 'article');
}

function entryShortId(entryOrId) {
  const id = typeof entryOrId === 'string' ? entryOrId : entryOrId && entryOrId.id;
  return String(id || '').trim().slice(0, ARTICLE_SHORT_ID_LENGTH);
}

function encodePathSegment(value) {
  return encodeURIComponent(String(value || '').trim());
}

function entryArticleLocator(entry) {
  const shortId = entryShortId(entry);
  return `${entrySlug(entry)}--${shortId}`;
}

function decodePathSegment(value) {
  try {
    return decodeURIComponent(value).trim();
  } catch {
    return String(value || '').trim();
  }
}

function splitArticleLocator(locator) {
  const value = String(locator || '').trim();
  const marker = value.lastIndexOf('--');
  if (marker <= 0) return null;
  const slug = value.slice(0, marker).replace(/^-+|-+$/g, '');
  const shortId = value.slice(marker + 2).trim();
  if (!slug || shortId.length < 6) return null;
  return { slug, shortId };
}

function translationBlockText(pair) {
  if (!pair) return '';
  return String(pair.target || '').trim() || clipText(pair.targetHtml || '', 240);
}

function publicUrl(req, target = req.originalUrl || '/') {
  const host = req.get('host') || SITE_HOSTNAME;
  const proto = req.protocol || (req.get('x-forwarded-proto') || 'https').split(',')[0];
  return `${proto}://${host}${target}`;
}

function absolutePublicUrl(req, value) {
  if (!value) return '';
  try {
    return new URL(value, publicUrl(req, '/')).href;
  } catch {
    return '';
  }
}

function normalizeAssetDirectoryType(value) {
  return ASSET_DIRECTORY_META[value] ? value : '';
}

function requestAssetDirectoryType(req) {
  const queryType = normalizeAssetDirectoryType(String(req.query.asset || ''));
  if (queryType) return queryType;
  const match = String(req.path || '').match(/^\/assets\/([^/.]+)\/?$/);
  return normalizeAssetDirectoryType(match ? match[1] : '');
}

function requestAssetSort(req) {
  return String(req.query.sort || '') === 'helpful' ? 'helpful' : 'latest';
}

function isAssetDirectoryRequest(req) {
  if (String(req.query.view || '') === 'assets') return true;
  return /^\/assets(?:\/[^/.]+)?\/?$/.test(String(req.path || ''));
}

function isContributorDirectoryRequest(req) {
  return /^\/contributors\/?$/.test(String(req.path || ''));
}

function contributorIdFromRequest(req) {
  const match = String(req.path || '').match(/^\/contributors\/([^/?#]+)\/?$/);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]).trim();
  } catch {
    return String(match[1] || '').trim();
  }
}

function articleRouteFromRequest(req) {
  const match = String(req.path || '').match(/^\/articles\/(.+?)\/?$/);
  if (!match) return null;
  const segments = String(match[1] || '').split('/').filter(Boolean).map(decodePathSegment);
  const first = segments[0] || '';
  if (!first) return null;
  const locator = splitArticleLocator(first);
  if (locator) {
    const focus = normalizeAssetDirectoryType(segments[1] || '');
    return {
      id: locator.shortId,
      shortId: locator.shortId,
      slug: locator.slug,
      focus,
      itemId: focus ? (segments[2] || '') : '',
      legacy: false,
    };
  }
  const id = first;
  const raw = segments.slice(1);
  let focus = '';
  let itemId = '';
  const firstAssetIndex = raw.findIndex(value => normalizeAssetDirectoryType(value));
  let slug = raw[0] || '';
  if (firstAssetIndex >= 0) {
    focus = normalizeAssetDirectoryType(raw[firstAssetIndex]);
    slug = raw.slice(0, firstAssetIndex).filter(Boolean).join('-');
    itemId = raw[firstAssetIndex + 1] || '';
  }
  return { id, shortId: '', slug, focus, itemId, legacy: true };
}

function entryForArticleRoute(route, viewer = null) {
  if (!route || !route.id) return null;
  return route.shortId
    ? fetcher.getEntryByIdPrefix(route.shortId, viewer)
    : fetcher.getEntryById(route.id, viewer);
}

function entryByIdOrPrefix(id, viewer = null) {
  const clean = String(id || '').trim();
  if (!clean) return null;
  return fetcher.getEntryById(clean, viewer) || fetcher.getEntryByIdPrefix(clean, viewer);
}

function articleCanonicalPathForRoute(entry, route, { includeHash = false } = {}) {
  if (!entry) return '/';
  return entryPublicPath(entry, route && route.focus, route && route.itemId, { includeHash });
}

function normalizePathForCompare(value) {
  const path = String(value || '').replace(/\/+$/, '');
  return path || '/';
}

function requestAssetItemId(req, focus = '') {
  const assetFocus = normalizeAssetDirectoryType(focus);
  const articleRoute = articleRouteFromRequest(req);
  if (articleRoute && articleRoute.focus === assetFocus && articleRoute.itemId) return articleRoute.itemId;
  if (assetFocus === 'translation' || assetFocus === 'rewrite') return String(req.query.assetId || '').trim();
  if (assetFocus === 'onepage') return String(req.query.onepageId || req.query.assetId || '').trim();
  if (assetFocus === 'comments') return String(req.query.comment || '').trim();
  if (assetFocus === 'annotations') return String(req.query.annotation || '').trim();
  if (assetFocus === 'chat') return String(req.query.chat || '').trim();
  return '';
}

function requestAssetFocus(req) {
  const articleRoute = articleRouteFromRequest(req);
  if (articleRoute && articleRoute.focus) return articleRoute.focus;
  if (String(req.query.comment || '').trim()) return 'comments';
  if (String(req.query.annotation || '').trim()) return 'annotations';
  if (String(req.query.chat || '').trim()) return 'chat';
  if (String(req.query.onepageId || '').trim()) return 'onepage';
  const focus = normalizeAssetDirectoryType(String(req.query.focus || ''));
  if (focus) return focus;
  const tab = String(req.query.tab || '');
  if (tab === 'translation') return 'translation';
  if (tab === 'rewrite') return 'rewrite';
  if (tab === 'onepage') return 'onepage';
  return '';
}

function assetDirectoryMeta(req) {
  if (!isAssetDirectoryRequest(req)) return null;
  const type = requestAssetDirectoryType(req);
  const sort = requestAssetSort(req);
  const sortPrefix = sort === 'helpful' ? '有用 · ' : '';
  const sortDescription = sort === 'helpful' ? '按读者“有用”反馈优先浏览。' : '';
  const q = clipText(String(req.query.q || '').trim(), 48);
  const stats = assetDirectoryStats(type, q);
  const searchSuffix = stats.summary || '';
  const latestSuffix = stats.latestText || '';
  if (!type) {
    if (q) {
      return {
        title: `${sortPrefix}公开资产搜索：${q} · Namoo Reader`,
        description: `搜索“${q}”相关的公开资产，包含中文翻译、Namoo 创作草稿、速览、划线点评、人工点评和文章对话。${sortDescription}${searchSuffix}`,
      };
    }
    return {
      title: stats.assetCount ? `${sortPrefix}公开资产（${stats.assetCount} 条） · Namoo Reader` : `${sortPrefix}公开资产 · Namoo Reader`,
      description: stats.assetCount
        ? `Namoo Reader 已沉淀 ${stats.assetCount} 条公开资产，覆盖 ${stats.entryCount} 篇文章，包括中文翻译、Namoo 创作草稿、速览、划线点评、人工点评和文章对话。${sortDescription}${latestSuffix}`
        : DEFAULT_DESCRIPTION,
    };
  }
  const meta = ASSET_DIRECTORY_META[type];
  if (q) {
    return {
      title: `${sortPrefix}${meta.label}资产搜索：${q} · Namoo Reader`,
      description: `搜索“${q}”相关的${meta.label}资产。${sortDescription}${searchSuffix}`,
    };
  }
  return {
    title: stats.assetCount ? `${sortPrefix}${meta.label}资产（${stats.assetCount} 条） · Namoo Reader` : `${sortPrefix}${meta.label}资产 · Namoo Reader`,
    description: stats.assetCount
      ? `Namoo Reader 已沉淀 ${stats.assetCount} 条${meta.label}资产，覆盖 ${stats.entryCount} 篇文章，可通过网页或 RSS 浏览。${sortDescription}${latestSuffix}`
      : meta.description,
  };
}

function normalizeContributorSort(sort = '') {
  return ['helpful', 'assets'].includes(String(sort || '').trim()) ? String(sort || '').trim() : 'latest';
}

function contributorDirectoryMeta(req = null) {
  const sort = normalizeContributorSort(req && req.query && req.query.sort);
  const contributors = store.getContributors({ limit: 200, sort });
  const totalAssets = contributors.reduce((sum, contributor) => sum + Number(contributor.assetCount || 0), 0);
  const totalHelpful = contributors.reduce((sum, contributor) => sum + Number(contributor.helpfulCount || 0), 0);
  const latestAt = contributors.reduce((latest, contributor) => Math.max(latest, Number(contributor.latestAt) || 0), 0);
  const helpfulSuffix = totalHelpful ? `获得 ${totalHelpful} 次有用反馈。` : '';
  const sortTitle = sort === 'helpful' ? '有用贡献榜' : sort === 'assets' ? '高产贡献榜' : '公开贡献榜';
  const sortDescription = sort === 'helpful'
    ? '当前按读者有用反馈排序。'
    : sort === 'assets'
    ? '当前按公开资产数量排序。'
    : '';
  return {
    contributors,
    title: contributors.length ? `${sortTitle}（${contributors.length} 人） · Namoo Reader` : `${sortTitle} · Namoo Reader`,
    description: contributors.length
      ? `Namoo Reader 有 ${contributors.length} 位用户沉淀了 ${totalAssets} 条公开翻译、创作草稿、速览、划线点评、点评和文章对话。${helpfulSuffix}${sortDescription}${latestAt ? `最新更新 ${formatShanghaiMinute(latestAt)}。` : ''}`
      : '浏览在 Namoo Reader 沉淀过公开翻译、创作草稿、速览、划线点评、点评和文章对话的贡献榜。',
    latestAt,
  };
}

function contributorPageMeta(req) {
  return contributorPageMetaForId(contributorIdFromRequest(req), {
    type: normalizeAssetDirectoryType(String(req.query.type || req.query.asset || '')),
    sort: String(req.query.sort || '') === 'helpful' ? 'helpful' : 'latest',
  });
}

function contributorPageMetaForId(id, { type = '', sort = 'latest' } = {}) {
  if (!id) return null;
  const assetType = normalizeAssetDirectoryType(type);
  const assetSort = sort === 'helpful' ? 'helpful' : 'latest';
  const contributor = store.getContributor(id);
  if (!contributor) return null;
  const translations = store.getUserTranslations(id, { limit: 200 });
  const rewrites = store.getUserRewrites(id, { limit: 200 });
  const onepages = store.getUserOnepages(id, { limit: 200 });
  const comments = store.getUserComments(id, { limit: 200 });
  const annotations = store.getUserAnnotations(id, { limit: 200 });
  const messages = store.getUserChatMessages(id, { limit: 200 });
  const translationCount = translations.length;
  const rewriteCount = rewrites.length;
  const onepageCount = onepages.length;
  const commentCount = comments.length;
  const annotationCount = annotations.length;
  const chatCount = messages.length;
  const assetCount = translationCount + rewriteCount + onepageCount + annotationCount + commentCount + chatCount;
  const typeCounts = { translation: translationCount, rewrite: rewriteCount, onepage: onepageCount, annotations: annotationCount, comments: commentCount, chat: chatCount };
  const visibleAssetCount = assetType ? typeCounts[assetType] || 0 : assetCount;
  const latestAt = Math.max(
    translations.reduce((latest, item) => Math.max(latest, Number(item.updatedAt || item.createdAt) || 0), 0),
    rewrites.reduce((latest, item) => Math.max(latest, Number(item.updatedAt || item.createdAt) || 0), 0),
    onepages.reduce((latest, item) => Math.max(latest, Number(item.publishedAt || item.createdAt) || 0), 0),
    annotations.reduce((latest, annotation) => Math.max(latest, Number(annotation.updatedAt || annotation.createdAt) || 0), 0),
    comments.reduce((latest, comment) => Math.max(latest, Number(comment.updatedAt || comment.createdAt) || 0), 0),
    messages.reduce((latest, message) => Math.max(latest, Number(message.createdAt) || 0), 0),
  );
  const typeLatestAt = assetType === 'translation'
    ? translations.reduce((latest, item) => Math.max(latest, Number(item.updatedAt || item.createdAt) || 0), 0)
    : assetType === 'rewrite'
    ? rewrites.reduce((latest, item) => Math.max(latest, Number(item.updatedAt || item.createdAt) || 0), 0)
    : assetType === 'onepage'
    ? onepages.reduce((latest, item) => Math.max(latest, Number(item.publishedAt || item.createdAt) || 0), 0)
    : assetType === 'annotations'
    ? annotations.reduce((latest, annotation) => Math.max(latest, Number(annotation.updatedAt || annotation.createdAt) || 0), 0)
    : assetType === 'comments'
    ? comments.reduce((latest, comment) => Math.max(latest, Number(comment.updatedAt || comment.createdAt) || 0), 0)
    : assetType === 'chat'
    ? messages.reduce((latest, message) => Math.max(latest, Number(message.createdAt) || 0), 0)
    : latestAt;
  const displayName = clipText(contributor.displayName || '读者', 48);
  const typeMeta = assetType ? ASSET_DIRECTORY_META[assetType] : null;
  const sortPrefix = assetSort === 'helpful' ? '有用 · ' : '';
  const helpfulSentence = Number(contributor.helpfulCount || 0)
    ? `获得 ${Number(contributor.helpfulCount || 0)} 次有用反馈。`
    : '';
  const sortSentence = assetSort === 'helpful' ? '当前按读者有用反馈优先浏览。' : '';
  const title = typeMeta
    ? `${sortPrefix}${displayName} 的${typeMeta.label}（${visibleAssetCount} 条） · Namoo Reader`
    : `${sortPrefix}${displayName} 的公开资产（${assetCount} 条） · Namoo Reader`;
  const description = typeMeta
    ? `${displayName} 在 Namoo Reader 沉淀了 ${visibleAssetCount} 条${typeMeta.label}资产。${helpfulSentence}${sortSentence}${typeLatestAt ? `最新更新 ${formatShanghaiMinute(typeLatestAt)}。` : ''}`
    : assetCount
      ? `${displayName} 在 Namoo Reader 沉淀了 ${assetCount} 条公开资产，包括 ${translationCount} 条中文翻译、${rewriteCount} 条 Namoo 创作草稿、${onepageCount} 条速览、${annotationCount} 条划线点评、${commentCount} 条人工点评和 ${chatCount} 条文章对话。${helpfulSentence}${sortSentence}${latestAt ? `最新更新 ${formatShanghaiMinute(latestAt)}。` : ''}`
      : `${displayName} 的 Namoo Reader 个人主页。`;
  return {
    contributor: { ...contributor, displayName },
    translations,
    rewrites,
    onepages,
    annotations,
    comments,
    messages,
    translationCount,
    rewriteCount,
    onepageCount,
    annotationCount,
    commentCount,
    chatCount,
    assetCount,
    visibleAssetCount,
    assetType,
    assetSort,
    latestAt: typeLatestAt || latestAt,
    title,
    description,
  };
}

function publicAssetEntries({ assetItemLimit = 3 } = {}) {
  const key = String(assetItemLimit);
  const cached = publicProjectionCache.get(key);
  if (cached && Date.now() - cached.createdAt < PUBLIC_PROJECTION_TTL_MS) return cached.entries;
  const entries = fetcher.getEntries({ limit: 1000, includeContent: false, assetItemLimit });
  publicProjectionCache.set(key, { createdAt: Date.now(), entries });
  return entries;
}

function clearPublicProjectionCaches() {
  publicProjectionCache.clear();
  publicEntryListCache.clear();
  publicSourceHistoryCache.clear();
}

function publicEntryWithoutAutoAiMarker(entry) {
  const projected = { ...entry };
  delete projected.autoAiExcludedAt;
  return projected;
}

function publicEntryListResponse(options) {
  const key = JSON.stringify([
    options.sourceId || '',
    options.category || '',
    options.q || '',
    options.limit || '',
  ]);
  const cached = publicEntryListCache.get(key);
  if (cached && Date.now() - cached.createdAt < PUBLIC_PROJECTION_TTL_MS) {
    return { entries: cached.entries, body: cached.body, cacheStatus: 'hit' };
  }
  if (cached) publicEntryListCache.delete(key);

  const entries = fetcher.getEntries(options).map(({ content, ...entry }) => (
    publicEntryWithoutAutoAiMarker(entry)
  ));
  const body = JSON.stringify({ entries });
  if (!publicEntryListCache.has(key) && publicEntryListCache.size >= PUBLIC_ENTRY_LIST_CACHE_MAX) {
    publicEntryListCache.delete(publicEntryListCache.keys().next().value);
  }
  publicEntryListCache.set(key, { createdAt: Date.now(), entries, body });
  return { entries, body, cacheStatus: 'miss' };
}

function publicSourceHistoryResponse(options) {
  const key = JSON.stringify([
    options.sourceId || '',
    options.cursor || '',
    options.limit || '',
    options.sort || '',
  ]);
  const cached = publicSourceHistoryCache.get(key);
  if (cached && Date.now() - cached.createdAt < PUBLIC_PROJECTION_TTL_MS) {
    return {
      entries: cached.entries,
      hasMore: cached.hasMore,
      nextCursor: cached.nextCursor,
      body: cached.body,
      cacheStatus: 'hit',
    };
  }
  if (cached) publicSourceHistoryCache.delete(key);

  const page = fetcher.getSourceHistory({ ...options, viewer: null, includeContent: false });
  const entries = page.entries.map(({ content, ...entry }) => (
    publicEntryWithoutAutoAiMarker(entry)
  ));
  const payload = {
    entries,
    hasMore: Boolean(page.hasMore),
    nextCursor: page.nextCursor || null,
  };
  const body = JSON.stringify(payload);
  if (!publicSourceHistoryCache.has(key) && publicSourceHistoryCache.size >= PUBLIC_SOURCE_HISTORY_CACHE_MAX) {
    publicSourceHistoryCache.delete(publicSourceHistoryCache.keys().next().value);
  }
  publicSourceHistoryCache.set(key, {
    createdAt: Date.now(),
    entries,
    hasMore: payload.hasMore,
    nextCursor: payload.nextCursor,
    body,
  });
  return {
    entries,
    hasMore: payload.hasMore,
    nextCursor: payload.nextCursor,
    body,
    cacheStatus: 'miss',
  };
}

function assetDirectoryStats(type = '', q = '', providedEntries = null) {
  const assetType = normalizeAssetDirectoryType(type);
  const query = normalizeSearchText(q);
  const entries = (providedEntries || publicAssetEntries())
    .filter(entry => entry && entry.id && hasPublicAssets(entry))
    .filter(entry => !assetType || hasPublicAssetType(entry, assetType))
    .filter(entry => !query || normalizeSearchText(entryDirectorySearchText(entry)).includes(query));
  let assetCount = 0;
  let latestAt = 0;
  for (const entry of entries) {
    assetCount += entryAssetCount(entry, assetType);
    latestAt = Math.max(latestAt, entryAssetTypeTimestamp(entry, assetType));
  }
  const latestText = latestAt ? `最新更新 ${formatShanghaiMinute(latestAt)}。` : '';
  const summary = assetCount ? `${assetCount} 条 · ${entries.length} 篇文章。${latestText}` : '';
  return {
    assetCount,
    entryCount: entries.length,
    latestAt,
    latestText,
    summary,
    entries,
  };
}

function entryAssetCount(entry, type = '') {
  const assets = entry && entry.assets ? entry.assets : {};
  if (type === 'translation') return aiAssetCount(assets, 'translation');
  if (type === 'rewrite') return aiAssetCount(assets, 'rewrite');
  if (type === 'onepage') return aiAssetCount(assets, 'onepage');
  if (type === 'comments') return Number(assets.comments) || 0;
  if (type === 'annotations') return Number(assets.annotations) || 0;
  if (type === 'chat') return Number(assets.chatMessages) || 0;
  return Object.keys(ASSET_DIRECTORY_META).reduce((sum, itemType) => sum + entryAssetCount(entry, itemType), 0);
}

function aiAssetCount(assets, type) {
  const count = Number(assets && assets[`${type}Count`]) || 0;
  if (count) return count;
  const items = assets && assets.items && Array.isArray(assets.items[type]) ? assets.items[type] : [];
  if (items.length) return items.length;
  return assets && assets[type] ? 1 : 0;
}

function entryDirectorySearchText(entry) {
  const assets = entry && entry.assets ? entry.assets : {};
  const parts = [entry.title, entry.titleZh, entry.summary, entry.summaryZh];
  for (const preview of Object.values(assets.previews || {})) {
    parts.push(preview.type, preview.author, preview.title, preview.model, preview.role, preview.text);
  }
  for (const items of Object.values(assets.items || {})) {
    for (const item of items || []) parts.push(item.type, item.author, item.title, item.model, item.role, item.text);
  }
  return parts.filter(Boolean).join(' ');
}

function normalizeSearchText(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function formatShanghaiMinute(timestamp) {
  const t = Number(timestamp) || 0;
  if (!t) return '';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(t));
  } catch {
    return '';
  }
}

function socialMetaTags(req, entry) {
  const directoryMeta = entry ? null : assetDirectoryMeta(req);
  const contributorPage = !entry && !directoryMeta ? contributorPageMeta(req) : null;
  const contributorMeta = !entry && !directoryMeta && !contributorPage && isContributorDirectoryRequest(req) ? contributorDirectoryMeta(req) : null;
  const focus = entry ? requestAssetFocus(req) : '';
  const title = entry
    ? entryShareTitle(entry, focus, req)
    : (directoryMeta?.title || contributorPage?.title || contributorMeta?.title || DEFAULT_TITLE);
  const description = entry
    ? entryShareDescription(entry, focus, req)
    : clipText(directoryMeta?.description || contributorPage?.description || contributorMeta?.description || DEFAULT_DESCRIPTION);
  const modifiedTime = entry
    ? entryShareModifiedTime(entry, focus, req)
    : timestampIso(directoryMeta?.latestAt || contributorPage?.latestAt || contributorMeta?.latestAt);
  const url = canonicalUrlForRequest(req, entry, focus);
  const image = entry ? absolutePublicUrl(req, entry.image) : '';
  const tags = [
    `<meta name="description" content="${escapeHtml(description)}" />`,
    shouldNoindexRequest(req, entry) ? `<meta name="robots" content="noindex,follow" />` : '',
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta property="og:site_name" content="Namoo Reader" />`,
    `<meta property="og:type" content="${entry ? 'article' : contributorPage ? 'profile' : 'website'}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
  ].filter(Boolean);
  if (image) {
    tags.push(`<meta property="og:image" content="${escapeHtml(image)}" />`);
    tags.push(`<meta name="twitter:image" content="${escapeHtml(image)}" />`);
  }
  if (entry && entry.published) {
    tags.push(`<meta property="article:published_time" content="${escapeHtml(entry.published)}" />`);
  }
  if (modifiedTime) {
    if (entry) tags.push(`<meta property="article:modified_time" content="${escapeHtml(modifiedTime)}" />`);
    tags.push(`<meta property="og:updated_time" content="${escapeHtml(modifiedTime)}" />`);
  }
  const structuredData = shareStructuredData(req, {
    entry,
    focus,
    directoryMeta,
    contributorPage,
    title,
    description,
    modifiedTime,
    image,
    url,
  });
  if (structuredData) tags.push(jsonLdScript(structuredData));
  return { title, tags: tags.join('\n  ') };
}

function canonicalUrlForRequest(req, entry, focus = '') {
  if (entry) {
    const assetFocus = normalizeAssetDirectoryType(focus);
    const itemId = requestAssetItemId(req, assetFocus);
    if (assetFocus && itemId) {
      return entryAssetItemUrl(req, entry, assetFocus, { id: itemId }, { includeHash: false });
    }
    return entryPublicUrl(req, entry, assetFocus);
  }
  if (isAssetDirectoryRequest(req)) return assetDirectoryUrl(req, requestAssetDirectoryType(req), requestAssetSort(req));
  const contributorId = contributorIdFromRequest(req);
  if (contributorId) return contributorPageUrl(req, contributorId);
  if (isContributorDirectoryRequest(req)) {
    const sort = normalizeContributorSort(req && req.query && req.query.sort);
    const query = sort === 'latest' ? '' : `?sort=${encodeURIComponent(sort)}`;
    return publicUrl(req, `/contributors${query}`);
  }
  return publicUrl(req, '/');
}

function shouldNoindexRequest(req, entry) {
  if (String(req.query.q || '').trim()) return true;
  if (entry && !hasPublicAssets(entry)) return true;
  return false;
}

function shareStructuredData(req, { entry, focus, directoryMeta, contributorPage, title, description, modifiedTime, image, url }) {
  if (entry) return entryStructuredData(req, entry, { focus, title, description, modifiedTime, image, url });
  if (directoryMeta) return assetDirectoryStructuredData(req, directoryMeta, { title, description, url });
  if (contributorPage) return contributorPageStructuredData(req, contributorPage, { title, description, url });
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Namoo Reader',
    url,
    description,
  };
}

function contributorAssetStructuredItems(req, contributorPage) {
  const translationItems = (contributorPage.translations || []).map(item => ({
    type: 'translation',
    id: item.id,
    text: item.contentSnippet || item.summaryZh || '',
    at: item.updatedAt || item.createdAt,
    helpfulCount: Number(item.helpfulCount) || 0,
    entry: item.entry,
  }));
  const rewriteItems = (contributorPage.rewrites || []).map(item => ({
    type: 'rewrite',
    id: item.id,
    text: item.bodySnippet || '',
    at: item.updatedAt || item.createdAt,
    helpfulCount: Number(item.helpfulCount) || 0,
    entry: item.entry,
  }));
  const onepageItems = (contributorPage.onepages || []).map(item => ({
    type: 'onepage',
    id: item.id,
    text: item.previewText || '',
    at: item.publishedAt || item.createdAt,
    helpfulCount: Number(item.helpfulCount) || 0,
    entry: item.entry,
  }));
  const commentItems = (contributorPage.comments || []).map(comment => ({
    type: 'comments',
    id: comment.id,
    text: comment.bodySnippet || comment.body || '',
    at: comment.updatedAt || comment.createdAt,
    helpfulCount: Number(comment.helpfulCount) || 0,
    entry: comment.entry,
  }));
  const annotationItems = (contributorPage.annotations || []).map(annotation => ({
    type: 'annotations',
    id: annotation.id,
    text: `${annotation.quote || annotation.quoteSnippet || ''}\n${annotation.bodySnippet || annotation.body || ''}`,
    at: annotation.updatedAt || annotation.createdAt,
    helpfulCount: Number(annotation.helpfulCount) || 0,
    entry: annotation.entry,
  }));
  const chatItems = (contributorPage.messages || []).map(message => ({
    type: 'chat',
    id: message.id,
    text: message.contentSnippet || message.content || '',
    at: message.createdAt,
    helpfulCount: Number(message.helpfulCount) || 0,
    entry: message.entry,
  }));
  return [...translationItems, ...rewriteItems, ...onepageItems, ...annotationItems, ...commentItems, ...chatItems]
    .filter(item => item.entry && item.entry.id)
    .filter(item => !contributorPage.assetType || item.type === contributorPage.assetType)
    .sort((a, b) => {
      if (contributorPage.assetSort === 'helpful') {
        const helpfulDelta = Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0);
        if (helpfulDelta) return helpfulDelta;
      }
      return (Number(b.at) || 0) - (Number(a.at) || 0);
    })
    .slice(0, 10)
    .map((item, index) => {
      const label = ASSET_DIRECTORY_META[item.type]?.label || (item.type === 'chat' ? '文章对话' : '人工点评');
      return {
        '@type': 'ListItem',
        position: index + 1,
        url: entryAssetItemUrl(req, { id: item.entry.id }, item.type, item, { includeHash: false }),
        name: `${label}：${clipText(item.entry.titleZh || item.entry.title || '文章', 90)}`,
        description: clipText(item.text, 180),
        dateModified: timestampIso(item.at) || undefined,
      };
    });
}

function contributorPageStructuredData(req, contributorPage, { title, description, url }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    name: title.replace(/\s·\sNamoo Reader$/, ''),
    description,
    url,
    isPartOf: siteStructuredData(req),
    dateModified: timestampIso(contributorPage.latestAt) || undefined,
    mainEntity: {
      '@type': 'Person',
      name: contributorPage.contributor.displayName || '读者',
      identifier: contributorPage.contributor.id,
      url,
    },
    hasPart: {
      '@type': 'ItemList',
      name: contributorPage.assetType ? `${ASSET_DIRECTORY_META[contributorPage.assetType].label}资产` : '公开资产',
      numberOfItems: typeof contributorPage.visibleAssetCount === 'number'
        ? contributorPage.visibleAssetCount
        : contributorPage.assetCount || 0,
      itemListElement: contributorAssetStructuredItems(req, contributorPage),
    },
  };
}

function siteStructuredData(req) {
  return {
    '@type': 'WebSite',
    name: 'Namoo Reader',
    url: publicUrl(req, '/'),
  };
}

function assetDirectoryStructuredData(req, directoryMeta, { title, description, url }) {
  const type = requestAssetDirectoryType(req);
  const stats = directoryMeta.stats || assetDirectoryStats(type, String(req.query.q || '').trim());
  const label = type ? `${ASSET_DIRECTORY_META[type].label}资产` : '公开资产';
  const items = (stats.entries || [])
    .flatMap(entry => {
      const assets = entry.assets || {};
      const previews = assets.previews || {};
      const types = type ? [type] : publicAssetTypes(entry);
      return types
        .filter(itemType => hasPublicAssetType(entry, itemType))
        .flatMap(itemType => assetFeedPreviews(entry, itemType, previews).map(preview => ({
          entry,
          type: itemType,
          preview,
          at: Number(preview.at) || entryAssetTypeTimestamp(entry, itemType),
        })));
    })
    .sort((a, b) => Number(b.at || 0) - Number(a.at || 0))
    .slice(0, 10);
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: title.replace(/\s·\sNamoo Reader$/, ''),
    description,
    url,
    isPartOf: siteStructuredData(req),
    dateModified: timestampIso(stats.latestAt) || undefined,
    mainEntity: {
      '@type': 'ItemList',
      name: label,
      numberOfItems: stats.assetCount || 0,
      itemListElement: items.map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: entryAssetItemUrl(req, item.entry, item.type, item.preview, { includeHash: false }),
        name: assetFeedTitle(item.entry, item.type, item.preview),
        description: clipText(item.preview && item.preview.text, 180),
        dateModified: timestampIso(item.at) || entryAssetTypeLastModified(item.entry, item.type) || entryLastModified(item.entry) || undefined,
      })),
    },
  };
}

function entryStructuredData(req, entry, { focus, title, description, modifiedTime, image, url }) {
  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: clipText(entry.titleZh || entry.title || title, 120),
    alternativeHeadline: entry.titleZh && entry.title ? clipText(entry.title, 120) : undefined,
    description,
    url,
    mainEntityOfPage: url,
    datePublished: entry.published || undefined,
    dateModified: modifiedTime || entryLastModified(entry) || entry.published || undefined,
    image: image || undefined,
    author: structuredAuthor(entry.author || sourceNameForEntry(entry) || 'Namoo Reader'),
    publisher: {
      '@type': 'Organization',
      name: 'Namoo Reader',
      url: publicUrl(req, '/'),
    },
    inLanguage: entry.titleZh || entry.summaryZh ? 'zh-CN' : undefined,
  };
  const part = entryAssetStructuredPart(req, entry, focus);
  if (part) article.hasPart = part;
  return article;
}

function entryAssetStructuredPart(req, entry, focus) {
  const type = normalizeAssetDirectoryType(focus);
  if (!type) return null;
  const exactPreview = exactAssetPreview(entry, type, req);
  const preview = exactPreview || entry.assets?.previews?.[type];
  if (!preview || !preview.text) return null;
  const itemUrl = entryAssetItemUrl(req, entry, type, preview);
  const itemIdUrl = entryAssetItemUrl(req, entry, type, preview, { includeHash: false });
  const base = {
    '@id': `${itemIdUrl}#structured`,
    name: assetShareIdentity(type, preview) || ASSET_DIRECTORY_META[type]?.label || '公开资产',
    text: clipText(preview.text, 500),
    url: itemUrl,
    dateCreated: timestampIso(preview.at) || undefined,
    dateModified: timestampIso(preview.at) || undefined,
    author: structuredAuthor(preview.author || preview.model || 'Namoo Reader'),
    isPartOf: entryPublicUrl(req, entry),
  };
  if (type === 'comments' || type === 'annotations') return { '@type': 'Comment', ...base };
  if (type === 'chat') {
    const schemaType = preview.role === 'user' ? 'Question' : preview.role === 'assistant' ? 'Answer' : 'CreativeWork';
    return { '@type': schemaType, ...base };
  }
  return {
    '@type': 'CreativeWork',
    ...base,
    about: ASSET_DIRECTORY_META[type]?.label || '公开资产',
  };
}

function structuredAuthor(name) {
  const text = clipText(name || 'Namoo Reader', 80);
  const isOrg = /ai|deepseek|openai|anthropic|claude|gemini|gpt|namoo reader/i.test(text);
  return {
    '@type': isOrg ? 'Organization' : 'Person',
    name: text,
  };
}

function sourceNameForEntry(entry) {
  const source = fetcher.getSourceById(entry && entry.sourceId);
  return source ? source.name : '';
}

function entryShareTitle(entry, focus = '', req = null) {
  return assetShareTitle(entry, focus, exactAssetPreview(entry, focus, req));
}

function assetShareTitle(entry, focus = '', preview = null) {
  const snapshotTitle = (focus === 'translation' || focus === 'rewrite') && preview && preview.title
    ? preview.title
    : '';
  const articleTitle = clipText(snapshotTitle || entry.titleZh || entry.title || '文章', 72);
  const label = ASSET_DIRECTORY_META[focus]?.label || '';
  if (!label) return `${articleTitle} · Namoo Reader`;
  const identity = assetShareIdentity(focus, preview);
  return `${identity || label} · ${articleTitle} · Namoo Reader`;
}

function assetShareIdentity(focus = '', preview = null) {
  if (!preview) return '';
  const author = clipText(preview.author || preview.model || '', 24);
  if (focus === 'translation') return author ? `${author}的中文翻译` : '中文翻译';
  if (focus === 'rewrite') return author ? `${author}的创作草稿` : 'Namoo 创作草稿';
  if (focus === 'annotations') return author ? `${author}的划线点评` : '划线点评';
  if (focus === 'comments') return author ? `${author}的点评` : '人工点评';
  if (focus === 'chat') {
    const roleLabel = preview.role === 'user' ? '提问' : '回答';
    const speaker = author || (preview.role === 'user' ? '读者' : 'AI');
    return `${speaker}的${roleLabel}`;
  }
  return '';
}

function assetFeedTitle(entry, type, preview = null) {
  return assetShareTitle(entry, type, preview)
    .replace(/\s·\sNamoo Reader$/, '')
    .replace(/\s·\s/, '：');
}

function assetFeedPreviews(entry, type, previews = {}) {
  const items = entry && entry.assets && entry.assets.items && entry.assets.items[type];
  if (Array.isArray(items) && items.length) return items;
  const preview = previews[type] || {};
  return preview && preview.text ? [preview] : [];
}

function entryShareDescription(entry, focus = '', req = null) {
  const exactPreview = exactAssetPreview(entry, focus, req);
  if (exactPreview && exactPreview.text) return assetPreviewDescription(focus, exactPreview);
  const assets = entry && entry.assets ? entry.assets : {};
  const previews = assets.previews || {};
  const preview = focus && previews[focus] ? previews[focus] : null;
  if (preview && preview.text) return assetPreviewDescription(focus, preview);
  return clipText(entry.summaryZh || entry.summary || DEFAULT_DESCRIPTION);
}

function entryShareModifiedTime(entry, focus = '', req = null) {
  const exactPreview = exactAssetPreview(entry, focus, req);
  if (exactPreview && exactPreview.at) return timestampIso(exactPreview.at);
  const focusedAt = focus ? entryAssetTypeTimestamp(entry, focus) : 0;
  return timestampIso(focusedAt || entryAssetTypeTimestamp(entry));
}

function assetPreviewDescription(focus, preview) {
  const label = ASSET_DIRECTORY_META[focus]?.label || '公开资产';
  const source = [preview.author, preview.model].filter(Boolean).join(' · ');
  const prefix = source ? `${label}（${source}）` : label;
  return clipText(`${prefix}：${preview.text}`, 220);
}

function exactAssetPreview(entry, focus, req) {
  if (!entry || !req) return null;
  if (focus === 'translation' || focus === 'rewrite') {
    const asset = store.getAiAssetContribution(requestAssetItemId(req, focus), focus);
    if (!asset || asset.entryId !== entry.id) return null;
    return {
      type: focus,
      id: asset.id,
      author: asset.contributorName || asset.author || asset.createdBy || '',
      title: focus === 'translation' ? asset.titleZh || '' : asset.title || '',
      model: asset.model || '',
      text: focus === 'translation'
        ? clipText((asset.content || []).map(translationBlockText).find(Boolean) || asset.summaryZh || '', 220)
        : asset.body,
      at: asset.updatedAt || asset.createdAt,
      helpfulCount: Number(store.getEntryAssetReaction(entry.id, focus, null, asset.id).helpfulCount) || 0,
    };
  }
  if (focus === 'onepage') {
    const onepage = onepageService.getOnepage(requestAssetItemId(req, focus), { viewer: null });
    if (!onepage || onepage.entryId !== entry.id) return null;
    return {
      type: 'onepage',
      id: onepage.id,
      author: onepage.author,
      title: onepage.title,
      model: onepage.model,
      text: onepage.previewText,
      at: onepage.publishedAt || onepage.createdAt,
      helpfulCount: Number(store.getEntryAssetReaction(entry.id, 'onepage', null, onepage.id).helpfulCount) || 0,
    };
  }
  if (focus === 'comments') {
    const comment = store.getComment(entry.id, requestAssetItemId(req, focus));
    if (!comment) return null;
    return {
      type: 'comments',
      id: comment.id,
      author: comment.author,
      model: comment.model || '',
      text: comment.body,
      at: comment.updatedAt || comment.createdAt,
    };
  }
  if (focus === 'annotations') {
    const annotation = store.getAnnotation(entry.id, requestAssetItemId(req, focus));
    if (!annotation) return null;
    return {
      type: 'annotations',
      id: annotation.id,
      role: annotation.surface,
      author: annotation.author,
      model: '',
      text: `${annotation.quote}\n${annotation.body}`,
      at: annotation.updatedAt || annotation.createdAt,
      helpfulCount: Number(annotation.helpfulCount) || 0,
      replyCount: Number(annotation.replyCount) || 0,
    };
  }
  if (focus === 'chat') {
    const message = store.getChatMessage(entry.id, requestAssetItemId(req, focus));
    if (!message) return null;
    return {
      type: 'chat',
      id: message.id,
      role: message.role,
      author: message.author,
      model: message.model || '',
      text: message.content,
      at: message.createdAt,
      helpfulCount: Number(message.helpfulCount) || 0,
    };
  }
  return null;
}

function hasPublicAssets(entry) {
  const assets = entry && entry.assets ? entry.assets : {};
  return Boolean(aiAssetCount(assets, 'translation') || aiAssetCount(assets, 'rewrite') || aiAssetCount(assets, 'onepage') || assets.annotations || assets.comments || assets.chatMessages);
}

function hasPublicAssetType(entry, type) {
  const assets = entry && entry.assets ? entry.assets : {};
  if (type === 'translation') return Boolean(aiAssetCount(assets, 'translation'));
  if (type === 'rewrite') return Boolean(aiAssetCount(assets, 'rewrite'));
  if (type === 'onepage') return Boolean(aiAssetCount(assets, 'onepage'));
  if (type === 'annotations') return Boolean(assets.annotations);
  if (type === 'comments') return Boolean(assets.comments);
  if (type === 'chat') return Boolean(assets.chatMessages);
  return hasPublicAssets(entry);
}

function publicAssetTypes(entry) {
  return Object.keys(ASSET_DIRECTORY_META).filter(type => hasPublicAssetType(entry, type));
}

function timestampIso(timestamp) {
  const t = Number(timestamp) || 0;
  if (!t) return '';
  try {
    return new Date(t).toISOString();
  } catch {
    return '';
  }
}

function entryLastModified(entry) {
  const assets = entry && entry.assets ? entry.assets : {};
  const timestamp = Math.max(Number(assets.latestAt) || 0, Number(entry && entry.publishedTs) || 0);
  return timestampIso(timestamp);
}

function entryAssetTypeTimestamp(entry, type = '') {
  const assetType = normalizeAssetDirectoryType(type);
  const assets = entry && entry.assets ? entry.assets : {};
  if (!assetType) return Math.max(Number(assets.latestAt) || 0, Number(entry && entry.publishedTs) || 0);
  if (!hasPublicAssetType(entry, assetType)) return 0;
  const itemAt = Number(assets.items?.[assetType]?.[0]?.at || 0);
  const previewAt = Number(assets.previews?.[assetType]?.at || 0);
  const latestAt = Array.isArray(assets.latestTypes) && assets.latestTypes.includes(assetType)
    ? Number(assets.latestAt) || 0
    : 0;
  return Math.max(itemAt, previewAt, latestAt);
}

function entryAssetTypeLastModified(entry, type = '', fallback = '') {
  return timestampIso(entryAssetTypeTimestamp(entry, type)) || fallback;
}

function latestAssetTypeLastModified(entries, type = '') {
  let latest = 0;
  for (const entry of entries) latest = Math.max(latest, entryAssetTypeTimestamp(entry, type));
  return timestampIso(latest);
}

function assetItemLastModified(item, fallback = '') {
  return timestampIso(item && (item.updatedAt || item.createdAt)) || fallback;
}

function sitemapUrlXml(loc, { lastmod = '', changefreq = 'weekly', priority = '0.7' } = {}) {
  const parts = [
    `  <url>`,
    `    <loc>${escapeHtml(loc)}</loc>`,
    lastmod ? `    <lastmod>${escapeHtml(lastmod)}</lastmod>` : '',
    changefreq ? `    <changefreq>${escapeHtml(changefreq)}</changefreq>` : '',
    priority ? `    <priority>${escapeHtml(priority)}</priority>` : '',
    `  </url>`,
  ];
  return parts.filter(Boolean).join('\n');
}

function entryPublicPath(entry, focus = '', itemId = '', { includeHash = true } = {}) {
  if (!entry || !entry.id) return '/';
  const parts = ['/articles', encodePathSegment(entryArticleLocator(entry))];
  const assetFocus = normalizeAssetDirectoryType(focus);
  const safeItemId = String(itemId || '').trim();
  let hash = '';
  if (assetFocus) parts.push(assetFocus);
  if (assetFocus && safeItemId) {
    parts.push(encodePathSegment(safeItemId));
    if (includeHash && assetFocus === 'comments') hash = `#comment-${encodePathSegment(safeItemId)}`;
    if (includeHash && assetFocus === 'annotations') hash = `#annotation-${encodePathSegment(safeItemId)}`;
    if (includeHash && assetFocus === 'chat') hash = `#chat-${encodePathSegment(safeItemId)}`;
  }
  return `${parts.join('/')}${hash}`;
}

function entryPublicUrl(req, entry, focus = '') {
  return publicUrl(req, entryPublicPath(entry, focus));
}

function assetDirectoryUrl(req, type = '', sort = 'latest') {
  const assetType = normalizeAssetDirectoryType(type);
  const path = assetType ? `/assets/${assetType}` : '/assets';
  const query = sort === 'helpful' ? '?sort=helpful' : '';
  return publicUrl(req, `${path}${query}`);
}

function contributorPageUrl(req, contributorId) {
  return publicUrl(req, `/contributors/${encodeURIComponent(contributorId)}`);
}

function assetFeedUrl(req, type = '', sort = 'latest') {
  const assetType = normalizeAssetDirectoryType(type);
  const path = assetType ? `/assets/${assetType}.xml` : '/assets.xml';
  const query = sort === 'helpful' ? '?sort=helpful' : '';
  return publicUrl(req, `${path}${query}`);
}

function contributorFeedUrl(req, contributorId) {
  return publicUrl(req, `/contributors/${encodeURIComponent(contributorId)}.xml`);
}

function rssAlternateTag(req) {
  const contributorId = contributorIdFromRequest(req);
  if (contributorId) {
    const contributorPage = contributorPageMeta(req);
    if (contributorPage) {
      const title = `${contributorPage.contributor.displayName || '读者'} 的公开资产 RSS`;
      return `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(title)}" href="${escapeHtml(contributorFeedUrl(req, contributorId))}" />`;
    }
  }
  const type = isAssetDirectoryRequest(req) ? requestAssetDirectoryType(req) : '';
  const sort = isAssetDirectoryRequest(req) ? requestAssetSort(req) : 'latest';
  const meta = type ? ASSET_DIRECTORY_META[type] : null;
  const sortPrefix = sort === 'helpful' ? '有用 · ' : '';
  const title = meta ? `Namoo Reader ${sortPrefix}${meta.label}资产 RSS` : `Namoo Reader ${sortPrefix}公开资产 RSS`;
  return `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(title)}" href="${escapeHtml(assetFeedUrl(req, type, sort))}" />`;
}

function entryAssetItemUrl(req, entry, type, preview = {}, { includeHash = true } = {}) {
  const assetFocus = normalizeAssetDirectoryType(type);
  const itemId = String(preview.id || '').trim();
  return publicUrl(req, entryPublicPath(entry, assetFocus, itemId, { includeHash }));
}

function publicExactAssetSitemapUrls(req, entry, lastmod = '') {
  const urls = [];
  const assets = entry && entry.assets ? entry.assets : {};
  const previews = assets.previews || {};
  for (const type of Object.keys(ASSET_DIRECTORY_META)) {
    if (!hasPublicAssetType(entry, type)) continue;
    const typeLastmod = entryAssetTypeLastModified(entry, type, lastmod);
    for (const preview of assetFeedPreviews(entry, type, previews)) {
      urls.push(sitemapUrlXml(entryAssetItemUrl(req, entry, type, preview, { includeHash: false }), {
        lastmod: assetItemLastModified(preview, typeLastmod),
        changefreq: 'monthly',
        priority: '0.72',
      }));
    }
  }
  return urls;
}

function rssDate(timestamp) {
  const t = Number(timestamp) || 0;
  if (!t) return '';
  try {
    return new Date(t).toUTCString();
  } catch {
    return '';
  }
}

function publicAssetFeedItems(req, type = '') {
  const assetType = normalizeAssetDirectoryType(type);
  const sort = requestAssetSort(req);
  return publicAssetEntries({ assetItemLimit: 500 })
    .filter(entry => entry && entry.id && hasPublicAssets(entry))
    .flatMap(entry => {
      const assets = entry.assets || {};
      const previews = assets.previews || {};
      const types = assetType ? [assetType] : publicAssetTypes(entry);
      return types
        .filter(itemType => hasPublicAssetType(entry, itemType))
        .flatMap(itemType => assetFeedPreviews(entry, itemType, previews).map(preview => {
          const label = ASSET_DIRECTORY_META[itemType].label;
          const at = Number(preview.at) || Number(assets.latestAt) || Number(entry.publishedTs) || Date.now();
          const source = [preview.author, preview.model].filter(Boolean).join(' · ');
          const helpfulCount = Number(preview.helpfulCount) || 0;
          const baseDescription = preview.text
            ? assetPreviewDescription(itemType, preview)
            : clipText(`${label}：${entry.summaryZh || entry.summary || entry.titleZh || entry.title || ''}`, 220);
          const description = helpfulCount ? `有用 ${helpfulCount} 次｜${baseDescription}` : baseDescription;
          const title = assetFeedTitle(entry, itemType, preview);
          const link = entryAssetItemUrl(req, entry, itemType, preview);
          return {
            type: itemType,
            title,
            link,
            description,
            source,
            at,
            helpfulCount,
            guid: `namoo-reader:${entry.id}:${itemType}:${preview.id || at}`,
          };
        }));
    })
    .sort((a, b) => {
      if (sort === 'helpful') {
        const helpfulDelta = Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0);
        if (helpfulDelta) return helpfulDelta;
      }
      return b.at - a.at;
    })
    .slice(0, 80);
}

function contributorFeedItems(req, contributorPage) {
  const translations = (contributorPage.translations || []).map(item => {
    const preview = {
      id: item.id,
      author: item.contributorName || item.author || contributorPage.contributor.displayName || '读者',
      model: item.model || '',
      text: item.contentSnippet || item.summaryZh || '',
      at: item.updatedAt || item.createdAt,
      helpfulCount: Number(item.helpfulCount) || 0,
    };
    const entry = item.entry || {};
    const helpfulCount = Number(preview.helpfulCount) || 0;
    const baseDescription = assetPreviewDescription('translation', preview);
    return {
      type: 'translation',
      title: assetFeedTitle(entry, 'translation', preview),
      link: entryAssetItemUrl(req, entry, 'translation', preview),
      description: helpfulCount ? `有用 ${helpfulCount} 次｜${baseDescription}` : baseDescription,
      source: [preview.author, preview.model].filter(Boolean).join(' · '),
      at: Number(preview.at) || 0,
      guid: `namoo-reader:contributor:${contributorPage.contributor.id}:translation:${item.id}`,
    };
  });
  const rewrites = (contributorPage.rewrites || []).map(item => {
    const preview = {
      id: item.id,
      author: item.contributorName || item.author || contributorPage.contributor.displayName || '读者',
      model: item.model || '',
      text: item.bodySnippet || '',
      at: item.updatedAt || item.createdAt,
      helpfulCount: Number(item.helpfulCount) || 0,
    };
    const entry = item.entry || {};
    const helpfulCount = Number(preview.helpfulCount) || 0;
    const baseDescription = assetPreviewDescription('rewrite', preview);
    return {
      type: 'rewrite',
      title: assetFeedTitle(entry, 'rewrite', preview),
      link: entryAssetItemUrl(req, entry, 'rewrite', preview),
      description: helpfulCount ? `有用 ${helpfulCount} 次｜${baseDescription}` : baseDescription,
      source: [preview.author, preview.model].filter(Boolean).join(' · '),
      at: Number(preview.at) || 0,
      guid: `namoo-reader:contributor:${contributorPage.contributor.id}:rewrite:${item.id}`,
    };
  });
  const onepages = (contributorPage.onepages || []).map(item => {
    const preview = {
      id: item.id,
      author: item.author || contributorPage.contributor.displayName || '读者',
      model: item.model || '',
      text: item.previewText || '',
      at: item.publishedAt || item.createdAt,
      helpfulCount: Number(item.helpfulCount) || 0,
    };
    const entry = item.entry || {};
    const helpfulCount = Number(preview.helpfulCount) || 0;
    const baseDescription = assetPreviewDescription('onepage', preview);
    return {
      type: 'onepage',
      title: assetFeedTitle(entry, 'onepage', preview),
      link: entryAssetItemUrl(req, entry, 'onepage', preview),
      description: helpfulCount ? `有用 ${helpfulCount} 次｜${baseDescription}` : baseDescription,
      source: [preview.author, preview.model].filter(Boolean).join(' · '),
      at: Number(preview.at) || 0,
      guid: `namoo-reader:contributor:${contributorPage.contributor.id}:onepage:${item.id}`,
    };
  });
  const comments = (contributorPage.comments || []).map(comment => {
    const preview = {
      id: comment.id,
      author: comment.contributorName || comment.author || contributorPage.contributor.displayName || '读者',
      model: comment.model || '',
      text: comment.body || comment.bodySnippet || '',
      at: comment.updatedAt || comment.createdAt,
      helpfulCount: Number(comment.helpfulCount) || 0,
    };
    const entry = comment.entry || {};
    const helpfulCount = Number(preview.helpfulCount) || 0;
    const baseDescription = assetPreviewDescription('comments', preview);
    return {
      type: 'comments',
      title: assetFeedTitle(entry, 'comments', preview),
      link: entryAssetItemUrl(req, entry, 'comments', preview),
      description: helpfulCount ? `有用 ${helpfulCount} 次｜${baseDescription}` : baseDescription,
      source: preview.author,
      at: Number(preview.at) || 0,
      guid: `namoo-reader:contributor:${contributorPage.contributor.id}:comments:${comment.id}`,
    };
  });
  const annotations = (contributorPage.annotations || []).map(annotation => {
    const preview = {
      id: annotation.id,
      role: annotation.surface,
      author: annotation.contributorName || annotation.author || contributorPage.contributor.displayName || '读者',
      model: '',
      text: `${annotation.quote || annotation.quoteSnippet || ''}\n${annotation.body || annotation.bodySnippet || ''}`,
      at: annotation.updatedAt || annotation.createdAt,
      helpfulCount: Number(annotation.helpfulCount) || 0,
    };
    const entry = annotation.entry || {};
    const helpfulCount = Number(preview.helpfulCount) || 0;
    const baseDescription = assetPreviewDescription('annotations', preview);
    return {
      type: 'annotations',
      title: assetFeedTitle(entry, 'annotations', preview),
      link: entryAssetItemUrl(req, entry, 'annotations', preview),
      description: helpfulCount ? `有用 ${helpfulCount} 次｜${baseDescription}` : baseDescription,
      source: preview.author,
      at: Number(preview.at) || 0,
      guid: `namoo-reader:contributor:${contributorPage.contributor.id}:annotations:${annotation.id}`,
    };
  });
  const messages = (contributorPage.messages || []).map(message => {
    const preview = {
      id: message.id,
      role: message.role,
      author: message.contributorName || message.author || contributorPage.contributor.displayName || '读者',
      model: message.model || '',
      text: message.content || message.contentSnippet || '',
      at: message.createdAt,
      helpfulCount: Number(message.helpfulCount) || 0,
    };
    const entry = message.entry || {};
    const helpfulCount = Number(preview.helpfulCount) || 0;
    const baseDescription = assetPreviewDescription('chat', preview);
    return {
      type: 'chat',
      title: assetFeedTitle(entry, 'chat', preview),
      link: entryAssetItemUrl(req, entry, 'chat', preview),
      description: helpfulCount ? `有用 ${helpfulCount} 次｜${baseDescription}` : baseDescription,
      source: [preview.author, preview.model].filter(Boolean).join(' · '),
      at: Number(preview.at) || 0,
      guid: `namoo-reader:contributor:${contributorPage.contributor.id}:chat:${message.id}`,
    };
  });
  return [...translations, ...rewrites, ...onepages, ...annotations, ...comments, ...messages]
    .filter(item => item.link && item.description)
    .sort((a, b) => b.at - a.at)
    .slice(0, 80);
}

function renderRssChannel({ title, link, description, selfUrl, items }) {
  const lastBuildDate = rssDate(items.reduce((latest, item) => Math.max(latest, Number(item.at) || 0), 0) || Date.now());
  const itemXml = items.map(item => [
    '    <item>',
    `      <title>${escapeHtml(item.title)}</title>`,
    `      <link>${escapeHtml(item.link)}</link>`,
    `      <guid isPermaLink="false">${escapeHtml(item.guid)}</guid>`,
    `      <pubDate>${escapeHtml(rssDate(item.at))}</pubDate>`,
    `      <category>${escapeHtml(ASSET_DIRECTORY_META[item.type]?.label || '公开资产')}</category>`,
    item.source ? `      <dc:creator>${escapeHtml(item.source)}</dc:creator>` : '',
    `      <description>${escapeHtml(item.description)}</description>`,
    '    </item>',
  ].filter(Boolean).join('\n')).join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    '  <channel>',
    `    <title>${escapeHtml(title)}</title>`,
    `    <link>${escapeHtml(link)}</link>`,
    `    <description>${escapeHtml(description)}</description>`,
    '    <language>zh-CN</language>',
    `    <lastBuildDate>${escapeHtml(lastBuildDate)}</lastBuildDate>`,
    `    <atom:link href="${escapeHtml(selfUrl)}" rel="self" type="application/rss+xml" />`,
    itemXml,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

function renderAssetFeed(req, type = '') {
  const assetType = normalizeAssetDirectoryType(type);
  const sort = requestAssetSort(req);
  const meta = assetType ? ASSET_DIRECTORY_META[assetType] : null;
  const items = publicAssetFeedItems(req, assetType);
  const sortPrefix = sort === 'helpful' ? '有用 · ' : '';
  const title = meta ? `${sortPrefix}${meta.label}资产 · Namoo Reader` : `${sortPrefix}Namoo Reader 公开资产`;
  const description = `${meta ? meta.description : DEFAULT_DESCRIPTION}${sort === 'helpful' ? ' 当前订阅按读者“有用”反馈优先排序。' : ''}`;
  const selfUrl = assetFeedUrl(req, assetType, sort);
  const directoryUrl = assetDirectoryUrl(req, assetType, sort);
  return renderRssChannel({ title, link: directoryUrl, description, selfUrl, items });
}

function renderContributorFeed(req, contributorPage) {
  const displayName = contributorPage.contributor.displayName || '读者';
  const items = contributorFeedItems(req, contributorPage);
  return renderRssChannel({
    title: `${displayName} 的公开资产 · Namoo Reader`,
    link: contributorPageUrl(req, contributorPage.contributor.id),
    description: `${contributorPage.description} 当前订阅包含该贡献主页的公开翻译、创作草稿、速览、划线点评、点评和文章对话。`,
    selfUrl: contributorFeedUrl(req, contributorPage.contributor.id),
    items,
  });
}

function renderSitemap(req) {
  const entries = publicAssetEntries({ assetItemLimit: 500 })
    .filter(entry => entry && entry.id)
    .sort((a, b) => {
      const assetDelta = Number(hasPublicAssets(b)) - Number(hasPublicAssets(a));
      if (assetDelta) return assetDelta;
      return Math.max(Number(b.assets?.latestAt) || 0, Number(b.publishedTs) || 0)
        - Math.max(Number(a.assets?.latestAt) || 0, Number(a.publishedTs) || 0);
    });

  const urls = [
    [
      `  <url>`,
      `    <loc>${escapeHtml(publicUrl(req, '/'))}</loc>`,
      `    <changefreq>daily</changefreq>`,
      `    <priority>1.0</priority>`,
      `  </url>`,
    ].join('\n'),
  ];

  const assetEntries = entries.filter(hasPublicAssets);
  if (assetEntries.length) {
    const latestAssetLastmod = latestAssetTypeLastModified(assetEntries);
    urls.push([
      `  <url>`,
      `    <loc>${escapeHtml(assetDirectoryUrl(req))}</loc>`,
      latestAssetLastmod ? `    <lastmod>${escapeHtml(latestAssetLastmod)}</lastmod>` : '',
      `    <changefreq>daily</changefreq>`,
      `    <priority>0.7</priority>`,
      `  </url>`,
    ].filter(Boolean).join('\n'));

    for (const type of Object.keys(ASSET_DIRECTORY_META)) {
      const typeEntries = assetEntries.filter(entry => hasPublicAssetType(entry, type));
      if (!typeEntries.length) continue;
      const typeLastmod = latestAssetTypeLastModified(typeEntries, type);
      urls.push([
        `  <url>`,
        `    <loc>${escapeHtml(assetDirectoryUrl(req, type))}</loc>`,
        typeLastmod ? `    <lastmod>${escapeHtml(typeLastmod)}</lastmod>` : '',
        `    <changefreq>weekly</changefreq>`,
        `    <priority>0.65</priority>`,
        `  </url>`,
      ].filter(Boolean).join('\n'));
    }
  }

  const contributors = store.getContributors({ limit: 100 });
  if (contributors.length) {
    const latestContributorAt = contributors.reduce((latest, contributor) => Math.max(latest, Number(contributor.latestAt) || 0), 0);
    urls.push([
      `  <url>`,
      `    <loc>${escapeHtml(publicUrl(req, '/contributors'))}</loc>`,
      latestContributorAt ? `    <lastmod>${escapeHtml(new Date(latestContributorAt).toISOString())}</lastmod>` : '',
      `    <changefreq>daily</changefreq>`,
      `    <priority>0.7</priority>`,
      `  </url>`,
    ].filter(Boolean).join('\n'));
    for (const contributor of contributors) {
      urls.push([
        `  <url>`,
        `    <loc>${escapeHtml(publicUrl(req, `/contributors/${encodeURIComponent(contributor.id)}`))}</loc>`,
        contributor.latestAt ? `    <lastmod>${escapeHtml(new Date(contributor.latestAt).toISOString())}</lastmod>` : '',
        `    <changefreq>weekly</changefreq>`,
        `    <priority>0.65</priority>`,
        `  </url>`,
      ].filter(Boolean).join('\n'));
    }
  }

  for (const entry of assetEntries) {
    const lastmod = entryLastModified(entry);
    urls.push([
      `  <url>`,
      `    <loc>${escapeHtml(entryPublicUrl(req, entry))}</loc>`,
      lastmod ? `    <lastmod>${escapeHtml(lastmod)}</lastmod>` : '',
      `    <changefreq>weekly</changefreq>`,
      `    <priority>0.8</priority>`,
      `  </url>`,
    ].filter(Boolean).join('\n'));

    for (const type of publicAssetTypes(entry)) {
      const typeLastmod = entryAssetTypeLastModified(entry, type, lastmod);
      urls.push([
        `  <url>`,
        `    <loc>${escapeHtml(entryPublicUrl(req, entry, type))}</loc>`,
        typeLastmod ? `    <lastmod>${escapeHtml(typeLastmod)}</lastmod>` : '',
        `    <changefreq>weekly</changefreq>`,
        `    <priority>0.75</priority>`,
        `  </url>`,
      ].filter(Boolean).join('\n'));
    }
    urls.push(...publicExactAssetSitemapUrls(req, entry, lastmod));
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls.join('\n'),
    '</urlset>',
    '',
  ].join('\n');
}

function renderIndex(req, entry = null) {
  const { title, tags } = socialMetaTags(req, entry);
  const umami = umamiScriptTag();
  return INDEX_TEMPLATE
    .replace(
      '<body data-periodicals-mode="off">',
      `<body data-periodicals-mode="${store.periodicals.isPublic ? 'on' : 'off'}">`,
    )
    .replace(/src="\/purify\.min\.js(?:\?v=[^"]*)?"/, `src="/purify.min.js?v=${escapeHtml(DOMPURIFY_VERSION)}"`)
    .replace(/<link rel="alternate" type="application\/rss\+xml" title="[^"]*" href="[^"]*" \/>/, rssAlternateTag(req))
    .replace(/<title>.*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
    .replace(
      /  <!-- social-meta:start -->[\s\S]*?  <!-- social-meta:end -->/,
      `  <!-- social-meta:start -->\n  ${tags}\n  <!-- social-meta:end -->`,
    )
    .replace('</head>', `${umami ? `  ${umami}\n` : ''}</head>`);
}

function renderLlmsTxt(req) {
  const assetEntries = publicAssetEntries({ assetItemLimit: 500 })
    .filter(entry => entry && entry.id && hasPublicAssets(entry))
    .sort((a, b) => entryAssetTypeTimestamp(b) - entryAssetTypeTimestamp(a));
  const stats = assetDirectoryStats('', '', assetEntries);
  const recent = assetEntries.slice(0, 12).map(entry => {
    const types = publicAssetTypes(entry).map(type => ASSET_DIRECTORY_META[type].label).join('、');
    const title = entry.titleZh || entry.title || entry.id;
    return `- ${title}\n  URL: ${entryPublicUrl(req, entry)}\n  Assets: ${types || '公开资产'}`;
  });
  return [
    '# Namoo Reader',
    '',
    'Namoo Reader is a public Chinese RSS reading and knowledge asset site curated around article translation, Namoo creation drafts, inline text annotations, human comments, and article-context AI conversations.',
    '',
    'Primary language: zh-CN',
    `Canonical site: ${publicUrl(req, '/')}`,
    `Sitemap: ${publicUrl(req, '/sitemap.xml')}`,
    '',
    'Important public directories:',
    `- All public assets: ${assetDirectoryUrl(req)}`,
    `- Chinese translations: ${assetDirectoryUrl(req, 'translation')}`,
    `- Namoo creation drafts: ${assetDirectoryUrl(req, 'rewrite')}`,
    `- Inline annotations: ${assetDirectoryUrl(req, 'annotations')}`,
    `- Human comments: ${assetDirectoryUrl(req, 'comments')}`,
    `- Article conversations: ${assetDirectoryUrl(req, 'chat')}`,
    `- Contributor leaderboard: ${publicUrl(req, '/contributors')}`,
    '',
    'RSS feeds:',
    `- All public assets: ${assetFeedUrl(req)}`,
    `- Chinese translations: ${assetFeedUrl(req, 'translation')}`,
    `- Namoo creation drafts: ${assetFeedUrl(req, 'rewrite')}`,
    `- Inline annotations: ${assetFeedUrl(req, 'annotations')}`,
    `- Human comments: ${assetFeedUrl(req, 'comments')}`,
    `- Article conversations: ${assetFeedUrl(req, 'chat')}`,
    '',
    'Citation guidance:',
    '- Prefer canonical /articles/<readable-slug>--<short-id> URLs over legacy ID-first or query-parameter URLs.',
    '- Prefer pages with public assets over raw RSS-only entries.',
    '- Attribute inline annotations, human comments, translations, rewrites, and AI conversations to the displayed contributor or model metadata on the page.',
    '',
    `Current public asset count: ${stats.assetCount || 0}`,
    `Covered article count: ${stats.entryCount || assetEntries.length}`,
    '',
    'Recent public asset pages:',
    recent.length ? recent.join('\n') : '- No public asset pages are available yet.',
    '',
  ].join('\n');
}

function umamiScriptTag() {
  if (!UMAMI_WEBSITE_ID || !UMAMI_SRC) return '';
  if (!/^[0-9a-f-]{36}$/i.test(UMAMI_WEBSITE_ID)) return '';
  let src;
  try {
    src = new URL(UMAMI_SRC).toString();
  } catch {
    return '';
  }
  if (!/^https:\/\//i.test(src)) return '';
  return `<script defer src="${escapeHtml(src)}" data-website-id="${escapeHtml(UMAMI_WEBSITE_ID)}" data-domains="${escapeHtml(SITE_HOSTNAME)}"></script>`;
}

app.get('/purify.min.js', (req, res) => {
  const versioned = String(req.query.v || '') === DOMPURIFY_VERSION;
  res.setHeader('Cache-Control', versioned
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=0, must-revalidate');
  res.type('application/javascript').sendFile(DOMPURIFY_PATH);
});

app.get('/', (req, res) => {
  const entryId = String(req.query.entry || '').trim();
  const entry = entryId ? fetcher.getEntryById(entryId) : null;
  if (entry) return res.redirect(301, entryPublicUrl(req, entry));
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(renderIndex(req, entry));
});

app.get(['/periodicals', '/periodicals/:cadence', '/periodicals/:cadence/:periodKey'], (req, res) => {
  if (!store.periodicals.isPublic) return res.status(404).type('text/plain').send('Not found');
  if (req.params.cadence && !['daily', 'weekly', 'monthly'].includes(req.params.cadence)) {
    return res.status(404).type('text/plain').send('Not found');
  }
  res.setHeader('Cache-Control', 'no-cache');
  return res.type('html').send(renderIndex(req));
});

app.get(/^\/articles\/.+$/, (req, res) => {
  const route = articleRouteFromRequest(req);
  const entry = entryForArticleRoute(route, req.user);
  if (!entry) return res.status(404).type('text/plain').send('Not found');
  const canonicalPath = articleCanonicalPathForRoute(entry, route);
  if (normalizePathForCompare(req.path) !== normalizePathForCompare(canonicalPath)) {
    return res.redirect(301, publicUrl(req, canonicalPath));
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(renderIndex(req, entry));
});

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send([
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: ChatGPT-User',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    'User-agent: Claude-SearchBot',
    'Allow: /',
    '',
    'User-agent: *',
    'Allow: /',
    `Sitemap: ${publicUrl(req, '/sitemap.xml')}`,
    `LLMs: ${publicUrl(req, '/llms.txt')}`,
    '',
  ].join('\n'));
});

app.get('/llms.txt', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=900');
  res.type('text/plain').send(renderLlmsTxt(req));
});

app.get('/favicon.ico', (req, res) => {
  res.redirect(302, '/favicon.svg');
});

app.get('/favicons', faviconRateLimit, async (req, res) => {
  const target = normalizeFaviconTarget(req.query.domain_url);
  const size = Math.max(16, Math.min(parseInt(req.query.sz || '64', 10) || 64, 128));
  if (!target) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.type('image/svg+xml').send(fallbackFaviconSvg(''));
  }
  const cacheKey = `${target}:${size}`;
  const cached = faviconCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 1000 * 60 * 60 * 24) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type(cached.type).send(cached.buffer);
    return;
  }
  for (const url of faviconCandidates(target, size)) {
    const result = await fetchFaviconCandidate(url);
    if (!result) continue;
    faviconCache.set(cacheKey, { ...result, at: Date.now() });
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type(result.type).send(result.buffer);
    return;
  }
  const svg = Buffer.from(fallbackFaviconSvg(target));
  faviconCache.set(cacheKey, { buffer: svg, type: 'image/svg+xml', at: Date.now() });
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.type('image/svg+xml').send(svg);
});

app.get('/sitemap.xml', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=900');
  res.type('application/xml').send(renderSitemap(req));
});

app.get('/assets.xml', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=900');
  res.type('application/rss+xml').send(renderAssetFeed(req));
});

app.get('/assets/:type.xml', (req, res) => {
  const type = normalizeAssetDirectoryType(String(req.params.type || ''));
  if (!type) return res.status(404).type('text/plain').send('Not found');
  res.setHeader('Cache-Control', 'public, max-age=900');
  res.type('application/rss+xml').send(renderAssetFeed(req, type));
});

app.get('/assets', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(renderIndex(req));
});

app.get('/assets/:type', (req, res) => {
  const type = normalizeAssetDirectoryType(String(req.params.type || ''));
  if (!type) return res.status(404).type('text/plain').send('Not found');
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(renderIndex(req));
});

app.get('/contributors', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(renderIndex(req));
});

app.get('/contributors/:id.xml', (req, res) => {
  const contributorPage = contributorPageMetaForId(req.params.id);
  if (!contributorPage) return res.status(404).type('text/plain').send('Not found');
  res.setHeader('Cache-Control', 'public, max-age=900');
  res.type('application/rss+xml').send(renderContributorFeed(req, contributorPage));
});

app.get('/contributors/:id', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(renderIndex(req));
});

app.get(['/me', '/dashboard', '/admin'], (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(renderIndex(req));
});

app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, file) {
    const base = path.basename(file);
    if (file.endsWith('.html') || base === 'sw.js' || base === 'manifest.webmanifest') {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (res.req && res.req.query && res.req.query.v) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  },
}));

function cookieValue(req, name) {
  const header = String(req.headers.cookie || '');
  const parts = header.split(';').map(part => part.trim()).filter(Boolean);
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx) === name) return decodeURIComponent(part.slice(idx + 1));
  }
  return '';
}

function secureCookie(req) {
  return req.secure || req.get('x-forwarded-proto') === 'https' || process.env.COOKIE_SECURE === '1';
}

function setSessionCookie(req, res, token, expiresAt) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(1, Math.floor((expiresAt - Date.now()) / 1000))}`,
  ];
  if (secureCookie(req)) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req, res) {
  const attrs = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secureCookie(req)) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function sendError(res, error, fallback = 'request failed') {
  const status = Number(error && error.statusCode) || 500;
  if (status >= 500) console.error(fallback, error);
  const body = { error: status >= 500 ? fallback : (error.message || fallback) };
  if (status === 409 && error.currentImpact) body.currentImpact = error.currentImpact;
  if (status === 409 && Number.isInteger(error.currentVisibleSubmissionCount)) {
    body.currentVisibleSubmissionCount = error.currentVisibleSubmissionCount;
  }
  res.status(status).json(body);
}

function requireLogin(req, res, next) {
  if (req.user) return next();
  res.status(401).json({ error: '请先登录或注册账号' });
}

function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  res.status(403).json({ error: '需要管理员权限' });
}

function onepageMode() {
  const mode = String(process.env.ONEPAGE_MODE || 'off').trim().toLowerCase();
  return ['admin', 'all'].includes(mode) ? mode : 'off';
}

function onepageEnabledFor(user) {
  if (!user) return false;
  const mode = onepageMode();
  return mode === 'all' || (mode === 'admin' && user.role === 'admin');
}

function requireOnepageAccess(req, res, next) {
  if (onepageEnabledFor(req.user)) return next();
  return res.status(403).json({ error: '速览当前未对该账号开放' });
}

function siteAiMetadata(user = null) {
  const config = deepseek.getConfig();
  return {
    configured: config.configured,
    provider: config.provider,
    providerTitle: config.providerTitle,
    providerType: config.providerType,
    model: config.model,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    managed: Boolean(config.managed),
    onepageMode: onepageMode(),
    onepageEnabled: onepageEnabledFor(user),
  };
}

function requestAuthor(req) {
  return req.user ? req.user.displayName : '读者';
}

const prepareEntryForAiAsset = createAiInputPreparation({
  fetcher,
  intent: 'interactive',
  wake: wakeTranslationWorkerIfNeeded,
});

function rewriteResponse(entry, viewer = null, assetId = '') {
  const exactAssetId = String(assetId || '').trim();
  const rewrite = exactAssetId
    ? store.getAiAssetContribution(exactAssetId, 'rewrite')
    : store.getRewrite(entry.id);
  if (rewrite && exactAssetId && rewrite.entryId !== entry.id) return null;
  if (!rewrite) return null;
  const contentHash = deepseek.rewriteContentHash(entry);
  const reaction = store.getEntryAssetReaction(entry.id, 'rewrite', viewer, exactAssetId);
  const stale = entry && entry.sourceId === 'producthunt'
    ? false
    : Boolean(rewrite.contentHash && rewrite.contentHash !== contentHash);
  return {
    ...rewrite,
    ...reaction,
    stale,
  };
}

function onepageResponse(onepage, viewer = null) {
  if (!onepage) return null;
  return {
    ...onepage,
    ...store.getEntryAssetReaction(onepage.entryId, 'onepage', viewer, onepage.id),
  };
}

function isUnregisteredWechatCatalogSourceId(sourceId) {
  const source = fetcher.getSourceById(sourceId);
  return Boolean(source
    && sourceDiscovery.wechatCatalogKeyForSource(source)
    && !store.getSourceIngestionBySourceId(source.id));
}

async function translateMissingTitles(limit = TITLE_TRANSLATION_LIMIT) {
  if (!deepseek.getConfig().configured) return 0;
  const sourceEligibility = new Map();
  const entries = fetcher.getEntries({
    limit: 1000,
    includeContent: false,
    includeAssetSummaries: false,
    includeStats: false,
    excludeAutoAi: true,
    excludeUnregisteredWechatCatalogSources: true,
  })
    .filter(entry => {
      const sourceId = String(entry && entry.sourceId || '').trim();
      if (!sourceId) return true;
      if (!sourceEligibility.has(sourceId)) {
        sourceEligibility.set(sourceId, !isUnregisteredWechatCatalogSourceId(sourceId));
      }
      return sourceEligibility.get(sourceId);
    })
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

function queueSubmittedRewrite(entry) {
  if (!entry || !entry.id || !deepseek.getConfig().configured) return;
  setTimeout(async () => {
    try {
      const latest = fetcher.getEntryById(entry.id) || entry;
      const prepared = await prepareEntryForAiAsset(latest, 'Submitted link rewrite');
      await deepseek.rewriteEntry(prepared.entry, {
        author: String(process.env.ADMIN_NAME || '大月 Namoo').trim() || '大月 Namoo',
        temperature: 0.6,
        maxTokens: 9000,
      });
      console.log(`Submitted link rewritten: ${entry.id}`);
    } catch (error) {
      console.warn(`Submit link rewrite skipped for ${entry.id}:`, error.message || error);
    }
  }, 0);
}

function notifyTarget(target, actor, { type, objectType, entryId, fallbackMessage }) {
  if (!target || !target.userId || !actor || !actor.id) return;
  store.createNotification({
    userId: target.userId,
    actorId: actor.id,
    type,
    objectType,
    objectId: target.objectId || '',
    entryId,
    message: target.message || fallbackMessage,
  });
}

function seedAdminFromEnv() {
  const email = String(process.env.ADMIN_EMAIL || '').trim();
  const password = String(process.env.ADMIN_PASSWORD || '').trim();
  if (!email || !password) return;
  try {
    store.ensureAdminUser({
      email,
      password,
      displayName: process.env.ADMIN_NAME || '大月 Namoo',
    });
    console.log(`Admin user ready: ${email}`);
  } catch (error) {
    console.warn('Admin user seed skipped:', error.message || error);
  }
}

function normalizeBackgroundJob(job = {}) {
  const kind = String(job.kind || 'refresh').trim();
  const sourceId = String(job.sourceId || '').trim();
  const reason = String(job.reason || '').trim();
  const sourceIds = Array.isArray(job.sourceIds)
    ? job.sourceIds.map(id => String(id || '').trim()).filter(Boolean)
    : [];
  return {
    kind,
    sourceId,
    sourceIds,
    reason,
    fetchOnly: Boolean(job.fetchOnly),
    requestedAt: Date.now(),
  };
}

function defaultAutoRewriteSourceIds() {
  if (AUTO_REWRITE_SOURCE_IDS.size) return Array.from(AUTO_REWRITE_SOURCE_IDS);
  return fetcher.getSourcesMeta()
    .filter(source => source && source.enabled)
    .map(source => source.id)
    .filter(Boolean);
}

function defaultRefreshSourceIds() {
  return fetcher.getSourcesMeta()
    .filter(source => {
      const src = fetcher.getSourceById(source.id);
      return source && source.enabled && src && !src.manual;
    })
    .map(source => source.id)
    .filter(Boolean);
}

function backgroundJobState() {
  return {
    running: Boolean(refreshWorker || aiWorker),
    job: refreshJob || aiJob,
    last: refreshLast,
    fetch: {
      running: Boolean(refreshWorker),
      job: refreshJob,
      last: refreshLast,
      progress: refreshProgress,
    },
    ai: {
      running: Boolean(aiWorker),
      job: aiJob,
      last: aiLast,
      queuedSourceIds: Array.from(aiQueuedSourceIds),
    },
  };
}

function reloadFetcherAfterWorker() {
  try {
    fetcher.loadDisk();
  } catch (error) {
    console.warn('Reload refreshed cache skipped:', error.message || error);
  } finally {
    clearPublicProjectionCaches();
  }
}

function autoRewriteSourceIdsFromRefresh(refresh, job = {}) {
  if (!refresh || typeof refresh !== 'object') return [];
  if (!Number(refresh.changedEntryCount || 0)) return [];
  if (Array.isArray(refresh.changedSourceIds) && refresh.changedSourceIds.length) return refresh.changedSourceIds;
  if (refresh.sourceId) return [refresh.sourceId];
  if (Array.isArray(refresh.sourceIds) && refresh.sourceIds.length) return refresh.sourceIds;
  if (job && job.sourceId) return [job.sourceId];
  if (job && Array.isArray(job.sourceIds) && job.sourceIds.length) return job.sourceIds;
  return [];
}

function queueAutoRewriteForRefresh(refresh, job = {}) {
  const sourceIds = autoRewriteSourceIdsFromRefresh(refresh, job);
  if (!sourceIds.length) return { started: false, skipped: 'no changed sources' };
  return startAutoRewriteJob({
    kind: 'auto-rewrite',
    sourceIds,
    reason: `after-${job.reason || 'refresh'}`,
  });
}

function finishFetchJob({ result = null, error = null, code = 0, signal = '' } = {}) {
  const finishedAt = Date.now();
  const finalLast = {
    ...(result || {}),
    job: refreshJob,
    finishedAt,
    error: error ? String(error.message || error).slice(0, 300) : (code ? `worker exited with code ${code}${signal ? ` (${signal})` : ''}` : ''),
  };
  if (refreshLast && refreshLast.fetchedAt && !finalLast.error) {
    refreshLast = {
      ...refreshLast,
      ...finalLast,
      refresh: finalLast.refresh || refreshLast.refresh,
      postProcessingQueued: refreshLast.postProcessingQueued,
    };
  } else {
    refreshLast = finalLast;
  }
  if (refreshing && refreshProgress.total && refreshProgress.done < refreshProgress.total && !refreshLast.error) {
    refreshProgress.done = refreshProgress.total;
  }
  if (refreshing) refreshing = false;
  refreshWorker = null;
  refreshJob = null;
  reloadFetcherAfterWorker();
  wakeTranslationWorkerIfNeeded();
  wakePeriodicalWorkerIfNeeded();
  wakeBackfillWorkerIfNeeded();
}

function finishAiJob({ result = null, error = null, code = 0, signal = '' } = {}) {
  const finishedAt = Date.now();
  aiLast = {
    ...(result || {}),
    job: aiJob,
    finishedAt,
    error: error ? String(error.message || error).slice(0, 300) : (code ? `AI worker exited with code ${code}${signal ? ` (${signal})` : ''}` : ''),
  };
  autoRewriteRunning = false;
  autoRewriteLast = {
    ...(result && result.autoRewrite || autoRewriteLast || {}),
    translated: result && result.translated || 0,
    sourceIds: aiJob && aiJob.sourceIds || [],
    startedAt: autoRewriteLast && autoRewriteLast.startedAt || aiJob && aiJob.startedAt || finishedAt,
    finishedAt,
    running: false,
    error: aiLast.error || '',
  };
  aiWorker = null;
  aiJob = null;
  reloadFetcherAfterWorker();
  if (aiQueuedSourceIds.size) {
    const queued = Array.from(aiQueuedSourceIds);
    aiQueuedSourceIds.clear();
    setTimeout(() => startAutoRewriteJob({
      kind: 'auto-rewrite',
      sourceIds: queued,
      reason: 'queued',
    }), 0);
  }
}

function startFetchJob(job = {}) {
  if (refreshWorker) {
    return {
      started: false,
      running: true,
      job: refreshJob,
      progress: refreshProgress,
      autoRewrite: { running: autoRewriteRunning, last: autoRewriteLast },
    };
  }

  const normalized = { ...normalizeBackgroundJob(job), kind: 'refresh', fetchOnly: true };
  const startedAt = Date.now();
  refreshJob = { ...normalized, startedAt };
  refreshLast = null;
  refreshing = true;
  refreshProgress = normalized.sourceId
    ? { done: 0, total: 1, sourceId: normalized.sourceId }
    : { done: 0, total: normalized.sourceIds.length || 0, sourceId: '' };

  const worker = fork(REFRESH_WORKER_PATH, [], {
    cwd: __dirname,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  refreshWorker = worker;
  let workerResult = null;
  let workerError = null;

  worker.stdout.on('data', chunk => {
    for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) {
      console.log(`[refresh-worker] ${line}`);
    }
  });
  worker.stderr.on('data', chunk => {
    for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) {
      console.warn(`[refresh-worker] ${line}`);
    }
  });
  worker.on('message', message => {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'progress') {
      refreshProgress = {
        done: Number(message.done) || 0,
        total: Number(message.total) || 0,
        sourceId: message.sourceId || '',
      };
      return;
    }
    if (message.type === 'fetchDone') {
      if (refreshProgress.total && refreshProgress.done < refreshProgress.total) {
        refreshProgress.done = refreshProgress.total;
      }
      refreshLast = {
        kind: 'refresh',
        sourceId: refreshJob && refreshJob.sourceId || '',
        refresh: message.refresh || null,
        job: refreshJob,
        fetchedAt: message.finishedAt || Date.now(),
        postProcessing: false,
        postProcessingQueued: false,
        error: '',
      };
      const queued = queueAutoRewriteForRefresh(message.refresh, refreshJob);
      refreshLast.postProcessingQueued = Boolean(queued.started || queued.running);
      if (message.periodical && message.periodical.action === 'queued') {
        wakePeriodicalWorkerIfNeeded();
      }
      return;
    }
    if (message.type === 'done') {
      workerResult = message.result || {};
      return;
    }
    if (message.type === 'error') {
      workerError = message.error || { message: 'worker failed' };
    }
  });
  worker.on('error', error => {
    workerError = error;
  });
  worker.on('exit', (code, signal) => {
    const failed = workerError || code;
    if (failed) console.warn('Refresh worker exited with error:', workerError && workerError.message ? workerError.message : code);
    finishFetchJob({ result: workerResult, error: workerError, code, signal });
  });
  worker.send({ type: 'run', job: normalized });

  return {
    started: true,
    running: true,
    job: refreshJob,
    progress: refreshProgress,
    autoRewrite: { running: autoRewriteRunning, last: autoRewriteLast },
  };
}

function startAutoRewriteJob(job = {}) {
  const normalized = { ...normalizeBackgroundJob(job), kind: 'auto-rewrite' };
  const sourceIds = normalized.sourceIds.length ? normalized.sourceIds : defaultAutoRewriteSourceIds();
  const uniqueSourceIds = [...new Set(sourceIds)];
  if (!uniqueSourceIds.length) return { started: false, skipped: 'no sources configured' };
  if (aiWorker) {
    for (const id of uniqueSourceIds) aiQueuedSourceIds.add(id);
    return {
      started: false,
      running: true,
      queuedSourceIds: Array.from(aiQueuedSourceIds),
      job: aiJob,
      autoRewrite: { running: autoRewriteRunning, last: autoRewriteLast },
    };
  }

  const startedAt = Date.now();
  aiJob = { ...normalized, sourceIds: uniqueSourceIds, startedAt };
  aiLast = null;
  autoRewriteRunning = true;
  autoRewriteLast = { sourceIds: uniqueSourceIds, startedAt, finishedAt: 0, running: true };

  const worker = fork(REFRESH_WORKER_PATH, [], {
    cwd: __dirname,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  aiWorker = worker;
  let workerResult = null;
  let workerError = null;

  worker.stdout.on('data', chunk => {
    for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) {
      console.log(`[ai-worker] ${line}`);
    }
  });
  worker.stderr.on('data', chunk => {
    for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) {
      console.warn(`[ai-worker] ${line}`);
    }
  });
  worker.on('message', message => {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'autoRewriteStart') {
      autoRewriteRunning = true;
      autoRewriteLast = {
        sourceIds: message.sourceIds || uniqueSourceIds,
        startedAt: message.startedAt || startedAt,
        finishedAt: 0,
        running: true,
      };
      return;
    }
    if (message.type === 'autoRewriteDone') {
      autoRewriteRunning = false;
      autoRewriteLast = {
        ...(message.autoRewrite || {}),
        sourceIds: (autoRewriteLast && autoRewriteLast.sourceIds) || uniqueSourceIds,
        startedAt: (autoRewriteLast && autoRewriteLast.startedAt) || startedAt,
        finishedAt: message.finishedAt || Date.now(),
        running: false,
      };
      return;
    }
    if (message.type === 'done') {
      workerResult = message.result || {};
      return;
    }
    if (message.type === 'error') {
      workerError = message.error || { message: 'AI worker failed' };
    }
  });
  worker.on('error', error => {
    workerError = error;
  });
  worker.on('exit', (code, signal) => {
    const failed = workerError || code;
    if (failed) console.warn('AI worker exited with error:', workerError && workerError.message ? workerError.message : code);
    finishAiJob({ result: workerResult, error: workerError, code, signal });
  });
  worker.send({ type: 'run', job: { ...normalized, sourceIds: uniqueSourceIds } });

  return {
    started: true,
    running: true,
    job: aiJob,
    autoRewrite: { running: autoRewriteRunning, last: autoRewriteLast },
  };
}

function startBackgroundJob(job = {}) {
  const normalized = normalizeBackgroundJob(job);
  if (normalized.kind === 'auto-rewrite') return startAutoRewriteJob(normalized);
  return startFetchJob(normalized);
}

function doRefreshAll() {
  return startBackgroundJob({
    kind: 'refresh',
    sourceIds: defaultRefreshSourceIds(),
    reason: 'full-refresh',
  });
}

function triggerSourceInteractionRefresh(sourceId, reason = 'interaction') {
  const id = String(sourceId || '').trim();
  if (!id) return { started: false, skipped: 'missing sourceId' };
  const src = fetcher.getSourceById(id);
  if (!src) return { started: false, skipped: 'source not found' };
  if (src.manual) return { started: false, skipped: 'manual source' };
  if (!fetcher.isEnabled(src)) return { started: false, skipped: 'source disabled' };
  if (refreshWorker) {
    return { started: false, running: true, skipped: 'refresh already running', job: refreshJob };
  }
  const cooldown = Number.isFinite(SOURCE_INTERACTION_REFRESH_COOLDOWN_MS)
    ? Math.max(0, SOURCE_INTERACTION_REFRESH_COOLDOWN_MS)
    : 15 * 60 * 1000;
  const now = Date.now();
  const last = sourceInteractionRefreshAt.get(id) || 0;
  if (cooldown && now - last < cooldown) {
    return { started: false, skipped: 'cooldown', nextAllowedAt: last + cooldown };
  }
  const result = startBackgroundJob({
    kind: 'refresh',
    sourceId: src.id,
    sourceIds: [src.id],
    reason,
  });
  if (result.started) sourceInteractionRefreshAt.set(id, now);
  return result;
}

function sourceRefreshInterval(source) {
  if (!source || source.manual) return 0;
  if (Number.isFinite(source.refreshIntervalMs) && source.refreshIntervalMs > 0) {
    return Math.max(60 * 1000, source.refreshIntervalMs);
  }
  if (source.category === 'news') return Math.max(5 * MINUTE_MS, NEWS_REFRESH_INTERVAL_MS || 0);
  if (source.category === 'podcast') return Math.max(30 * MINUTE_MS, PODCAST_REFRESH_INTERVAL_MS || 0);
  return Math.max(15 * MINUTE_MS, ARTICLE_REFRESH_INTERVAL_MS || 0);
}

function sourceRefreshPriority(source) {
  if (source && Number.isFinite(source.refreshPriority) && source.refreshPriority > 0) return source.refreshPriority;
  if (source && source.category === 'news') return 2;
  if (source && source.category === 'podcast') return 0.8;
  return 1.2;
}

function sourceRefreshCost(source) {
  if (source && Number.isFinite(source.refreshCost) && source.refreshCost > 0) return source.refreshCost;
  if (source && source.id === 'hackernews') return 3;
  return 1;
}

function freshnessCandidates() {
  const now = Date.now();
  return fetcher.getSourcesMeta()
    .map(meta => {
      const source = fetcher.getSourceById(meta.id);
      const interval = sourceRefreshInterval(source);
      const fetchedAt = Number(meta.fetchedAt) || 0;
      const age = fetchedAt ? now - fetchedAt : Infinity;
      const overdueRatio = interval ? age / interval : 0;
      const priority = sourceRefreshPriority(source);
      const cost = sourceRefreshCost(source);
      const starvationBoost = overdueRatio >= 2 ? Math.min(4, overdueRatio - 1) : 0;
      const score = (overdueRatio * priority) + starvationBoost - (cost * 0.15);
      return { meta, source, interval, age, overdueRatio, priority, cost, score };
    })
    .filter(item => (
      item.source
      && item.interval
      && item.meta.enabled
      && !item.source.manual
      && item.age >= item.interval
    ))
    .sort((a, b) => (
      b.score - a.score
      || b.overdueRatio - a.overdueRatio
      || b.age - a.age
    ));
}

function triggerFreshnessRefresh() {
  if (refreshWorker) return { started: false, running: true, skipped: 'refresh already running', job: refreshJob };
  const candidates = freshnessCandidates();
  const batchSize = Number.isFinite(FRESHNESS_SWEEP_BATCH_SIZE) && FRESHNESS_SWEEP_BATCH_SIZE > 0 ? FRESHNESS_SWEEP_BATCH_SIZE : 1;
  const maxCost = Number.isFinite(FRESHNESS_SWEEP_MAX_COST) && FRESHNESS_SWEEP_MAX_COST > 0 ? FRESHNESS_SWEEP_MAX_COST : Infinity;
  const selected = [];
  let cost = 0;
  for (const item of candidates) {
    if (selected.length >= batchSize) break;
    if (selected.length && cost + item.cost > maxCost) continue;
    selected.push(item);
    cost += item.cost;
  }
  if (!selected.length) return { started: false, skipped: 'no stale sources' };
  return startBackgroundJob({
    kind: 'refresh',
    sourceIds: selected.map(item => item.source.id),
    reason: 'freshness-sweep',
  });
}

function nextShanghaiRefreshDelay() {
  const now = new Date();
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(now).map(part => [part.type, part.value]));
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour);
  const addDay = hour >= DAILY_REFRESH_HOUR_SHANGHAI ? 1 : 0;
  const targetUtc = Date.UTC(year, month - 1, day + addDay, DAILY_REFRESH_HOUR_SHANGHAI - 8, 0, 0);
  return Math.max(targetUtc - now.getTime(), 60 * 1000);
}

function scheduleDailyRefresh() {
  const delay = nextShanghaiRefreshDelay();
  setTimeout(() => {
    doRefreshAll();
    scheduleDailyRefresh();
  }, delay);
}

function scheduleStartupRefresh() {
  if (Number.isFinite(STARTUP_REFRESH_DELAY_MS) && STARTUP_REFRESH_DELAY_MS < 0) {
    console.log('Startup refresh disabled');
    return;
  }
  const delay = Number.isFinite(STARTUP_REFRESH_DELAY_MS) ? Math.max(0, STARTUP_REFRESH_DELAY_MS) : 30000;
  setTimeout(() => {
    doRefreshAll();
  }, delay);
}

function scheduleFreshnessRefresh() {
  if (!Number.isFinite(FRESHNESS_SWEEP_INTERVAL_MS) || FRESHNESS_SWEEP_INTERVAL_MS < 0) {
    console.log('Freshness sweep disabled');
    return;
  }
  const interval = Math.max(60 * 1000, FRESHNESS_SWEEP_INTERVAL_MS);
  const delay = Number.isFinite(FRESHNESS_STARTUP_DELAY_MS) ? Math.max(0, FRESHNESS_STARTUP_DELAY_MS) : 2 * MINUTE_MS;
  setTimeout(() => {
    triggerFreshnessRefresh();
    setInterval(triggerFreshnessRefresh, interval);
  }, delay);
}

function checkPeriodicalBuilds(trigger) {
  const startedAt = Date.now();
  try {
    store.periodicals.finalizeDueIssues({ now: startedAt });
    store.periodicals.syncWeeklyRollup({ now: startedAt, trigger });
    store.periodicals.syncMonthlyRollup({ now: startedAt, trigger });
    const result = store.periodicals.syncOpenDaily({ now: startedAt, trigger });
    wakePeriodicalWorkerIfNeeded();
    scheduleNextPeriodicalFinalization();
    return result;
  } catch {
    console.warn(`[periodical-build] issue=- job=- source=- input=- revision=0 candidates=0 events=0 state=check_failed durationMs=${Date.now() - startedAt}`);
    return null;
  }
}

function scheduleNextPeriodicalFinalization() {
  if (periodicalFinalizationTimer) {
    clearTimeout(periodicalFinalizationTimer);
    periodicalFinalizationTimer = null;
  }
  if (store.periodicals.mode === 'off') return;
  const wakeAt = store.periodicals.getNextFinalizationWakeAt();
  if (wakeAt === null) return;
  periodicalFinalizationTimer = setTimeout(() => {
    periodicalFinalizationTimer = null;
    checkPeriodicalBuilds('daily-boundary');
  }, Math.max(0, wakeAt - Date.now()));
}

function schedulePeriodicalBuilds() {
  if (store.periodicals.mode === 'off') return;
  checkPeriodicalBuilds('startup');
  if (!Number.isFinite(PERIODICAL_SWEEP_INTERVAL_MS) || PERIODICAL_SWEEP_INTERVAL_MS < 0) {
    return;
  }
  const minimum = process.env.NODE_ENV === 'test' ? 25 : MINUTE_MS;
  const interval = Math.max(minimum, PERIODICAL_SWEEP_INTERVAL_MS);
  setInterval(() => checkPeriodicalBuilds('hourly-sweep'), interval);
}

app.get('/api/periodicals', (req, res) => {
  if (!store.periodicals.isPublic) return res.status(404).json({ error: 'Not found' });
  try {
    res.setHeader('Cache-Control', 'no-store');
    return res.json(store.periodicals.listIssues({
      cadence: req.query.cadence,
      cursor: req.query.cursor,
      limit: req.query.limit,
    }));
  } catch (error) {
    return sendError(res, error, 'periodical index unavailable');
  }
});

app.get('/api/periodicals/:cadence/:periodKey/evidence-availability', (req, res) => {
  if (!store.periodicals.isPublic) return res.status(404).json({ error: 'Not found' });
  res.setHeader('Cache-Control', 'no-store');
  try {
    return res.json(store.periodicals.getEvidenceAvailability(req.params));
  } catch (error) {
    return sendError(res, error, 'periodical evidence availability unavailable');
  }
});

app.get('/api/periodicals/:cadence/:periodKey', (req, res) => {
  if (!store.periodicals.isPublic) return res.status(404).json({ error: 'Not found' });
  res.setHeader('Cache-Control', 'no-store');
  try {
    const result = store.periodicals.getIssue(req.params);
    if (result.issue.status !== 'frozen') {
      return res.json(result);
    }
    const etag = `"${result.issue.contentHash}"`;
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.setHeader('ETag', etag);
    if (req.get('if-none-match') === etag) return res.status(304).end();
    return res.json(result);
  } catch (error) {
    return sendError(res, error, 'periodical detail unavailable');
  }
});

app.get('/api/sources', (req, res) => {
  const isAdmin = Boolean(req.user && req.user.role === 'admin');
  res.json({
    sources: fetcher.getSourcesMeta({ includeDisabled: isAdmin, includeConfig: isAdmin, includeBackfill: isAdmin }),
    refreshing,
    progress: refreshProgress,
    autoRewrite: { running: autoRewriteRunning, last: autoRewriteLast },
    backgroundJob: backgroundJobState(),
  });
});

app.get('/api/admin/sources/:id/backfill', requireAdmin, (req, res) => {
  try {
    res.json(sourceBackfill.getAdminBackfillStatus(req.params.id));
  } catch (e) {
    sendError(res, e, 'source backfill status unavailable');
  }
});

app.post('/api/admin/sources/:id/backfill', requireAdmin, (req, res) => {
  try {
    const result = sourceBackfill.applyAdminBackfillAction(req.params.id, req.body);
    if (result && result.status === 'queued') {
      wakeBackfillWorkerIfNeeded();
    }
    res.json(result);
  } catch (e) {
    sendError(res, e, 'source backfill action failed');
  }
});

app.get('/api/sources/:id/history', (req, res) => {
  const startedAt = process.hrtime.bigint();
  try {
    const sourceId = String(req.params.id || '').trim();
    const source = fetcher.getSourceById(sourceId);
    if (!source || !fetcher.isEnabled(source)) {
      return res.status(404).json({ error: 'source not found' });
    }
    const sort = parseSourceHistorySort(req.query.sort);
    const limit = parseSourceHistoryLimit(req.query.limit);
    const cursor = req.query.cursor === undefined ? '' : req.query.cursor;
    decodeSourceHistoryCursor(cursor, { expectedSourceId: source.id, expectedSort: sort });
    const result = publicSourceHistoryResponse({
      sourceId: source.id,
      cursor,
      limit,
      sort,
    });
    res.setHeader('Cache-Control', 'no-store');
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    if (!req.user) {
      res.setHeader('Server-Timing', `source-history;dur=${durationMs.toFixed(1)};desc="${result.cacheStatus}"`);
      return res.type('application/json').send(result.body);
    }

    const stats = store.getEntryStats(result.entries.map(entry => entry.id), req.user);
    const entries = result.entries.map(entry => ({
      ...entry,
      stats: stats[entry.id] || entry.stats || null,
    }));
    res.setHeader('Server-Timing', `source-history;dur=${durationMs.toFixed(1)};desc="${result.cacheStatus}-overlay"`);
    return res.json({
      entries,
      hasMore: result.hasMore,
      nextCursor: result.nextCursor,
    });
  } catch (error) {
    return sendError(res, error, 'source history unavailable');
  }
});

app.post('/api/sources/:id/refresh-hint', (req, res) => {
  try {
    const refresh = triggerSourceInteractionRefresh(req.params.id, 'source-interaction');
    res.json({ ok: true, refresh });
  } catch (e) {
    sendError(res, e, 'source refresh hint failed');
  }
});

app.get('/api/me', (req, res) => {
  res.json({ user: req.user || null, siteAi: siteAiMetadata(req.user) });
});

// Personal AI profile metadata follows the account; API keys stay on each device
// and are rejected by the store. Request bodies on these routes are never logged.
const aiProfileSyncRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'AI 配置同步过于频繁，请稍后再试',
  key: req => req.user && req.user.id || req.ip || req.socket.remoteAddress,
});

app.get('/api/me/ai-profiles', requireLogin, aiProfileSyncRateLimit, (req, res) => {
  try {
    res.json(store.aiProfiles.snapshot(req.user.id, req.query.since));
  } catch (e) {
    sendError(res, e, 'ai profile sync failed');
  }
});

app.post('/api/me/ai-profiles/sync', requireLogin, aiProfileSyncRateLimit, (req, res) => {
  try {
    res.json(store.aiProfiles.sync(req.user.id, req.body || {}));
  } catch (e) {
    sendError(res, e, 'ai profile sync failed');
  }
});

app.patch('/api/me/profile', requireLogin, (req, res) => {
  try {
    const user = store.updateUserProfile(req.user.id, {
      displayName: req.body && req.body.displayName,
      bio: req.body && req.body.bio,
      avatarUrl: req.body && req.body.avatarUrl,
      links: req.body && req.body.links,
      defaultReaderTab: req.body && req.body.defaultReaderTab,
    });
    res.json({ user });
  } catch (e) {
    sendError(res, e, 'profile update failed');
  }
});

app.post('/api/me/password', requireLogin, (req, res) => {
  try {
    const user = store.updateUserPassword(req.user.id, {
      currentPassword: req.body && req.body.currentPassword,
      newPassword: req.body && req.body.newPassword,
    });
    res.json({ user });
  } catch (e) {
    sendError(res, e, 'password update failed');
  }
});

app.get('/api/me/notifications', requireLogin, (req, res) => {
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 80));
  res.json({
    notifications: store.getUserNotifications(req.user.id, { limit }),
    unreadCount: req.user.notificationUnreadCount || 0,
  });
});

app.post('/api/me/notifications/read', requireLogin, (req, res) => {
  const changed = store.markNotificationsRead(req.user.id);
  const user = store.getUserBySessionToken(cookieValue(req, SESSION_COOKIE)) || req.user;
  res.json({ ok: true, changed, user });
});

app.post('/api/auth/register', registerRateLimit, (req, res) => {
  try {
    const user = store.createUser({
      email: req.body && req.body.email,
      password: req.body && req.body.password,
      displayName: req.body && req.body.displayName,
    });
    const session = store.createSession(user.id, SESSION_TTL_MS);
    setSessionCookie(req, res, session.token, session.expiresAt);
    res.json({ user, siteAi: siteAiMetadata(user) });
  } catch (e) {
    sendError(res, e, 'register failed');
  }
});

app.post('/api/auth/login', loginRateLimit, (req, res) => {
  try {
    const user = store.authenticateUser(req.body && req.body.email, req.body && req.body.password);
    const session = store.createSession(user.id, SESSION_TTL_MS);
    setSessionCookie(req, res, session.token, session.expiresAt);
    res.json({ user, siteAi: siteAiMetadata(user) });
  } catch (e) {
    sendError(res, e, 'login failed');
  }
});

app.post('/api/auth/logout', (req, res) => {
  store.deleteSession(cookieValue(req, SESSION_COOKIE));
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/me/entry-states', requireLogin, (req, res) => {
  res.json({ states: store.getUserEntryStates(req.user.id) });
});

app.get('/api/me/comments', requireLogin, (req, res) => {
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  res.json({ comments: store.getUserComments(req.user.id, { limit }) });
});

app.get('/api/me/annotations', requireLogin, (req, res) => {
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  res.json({ annotations: store.getUserAnnotations(req.user.id, { limit }) });
});

app.get('/api/me/translations', requireLogin, (req, res) => {
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  res.json({ translations: store.getUserTranslations(req.user.id, { limit }) });
});

app.get('/api/me/rewrites', requireLogin, (req, res) => {
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  res.json({ rewrites: store.getUserRewrites(req.user.id, { limit }) });
});

app.get('/api/me/onepages', requireLogin, (req, res) => {
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  res.json({ onepages: store.getUserOnepages(req.user.id, { limit }) });
});

app.get('/api/me/chat-messages', requireLogin, (req, res) => {
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  res.json({ messages: store.getUserChatMessages(req.user.id, { limit }) });
});

function publicUserSourceRequest(request) {
  if (!request) return null;
  return {
    id: request.id,
    requestKind: 'source',
    catalogKey: request.catalogKey,
    platform: request.catalogPlatform,
    name: request.catalogName,
    note: request.note || '',
    status: request.status,
    reviewReason: request.reviewReason || '',
    sourceId: request.sourceId || '',
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    reviewedAt: request.reviewedAt,
  };
}

app.get('/api/me/source-requests', requireLogin, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const status = String(req.query.status || 'all').trim();
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  const requests = store.getUserSourceRequests(req.user.id, { status, limit }).map(publicUserSourceRequest);
  res.json({ requests });
});

app.get('/api/contributors', (req, res) => {
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  const sort = normalizeContributorSort(req.query.sort);
  res.json({ contributors: store.getContributors({ limit, sort }), sort });
});

app.get('/api/admin/submission-requests', requireAdmin, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const status = String(req.query.status || 'pending').trim();
    const limit = Math.max(1, Math.min(500, Number.parseInt(req.query.limit, 10) || 200));
    res.json({ requests: store.getSubmissionRequests({ status, limit }), status });
  } catch (e) {
    sendError(res, e, 'submission requests failed');
  }
});

function adminOverview(user) {
  const pending = store.getSubmissionRequests({ status: 'pending', limit: 500 });
  const sources = fetcher.getSourcesMeta({ includeDisabled: true });
  const enabled = sources.filter(source => source.enabled);
  const failing = enabled.filter(source => source.status === 'error');
  const providers = store.siteAi.listProviders();
  const site = siteAiMetadata(user);
  let jobs = null;
  try {
    jobs = getVersionedPipelineStatus().jobs;
  } catch {
    jobs = null;
  }
  let periodicalsMode = 'off';
  try {
    periodicalsMode = store.periodicals.getAdminStatus().mode || 'off';
  } catch {
    periodicalsMode = 'off';
  }
  return {
    generatedAt: Date.now(),
    moderation: {
      pending: pending.length,
      oldestCreatedAt: pending.length ? Math.min(...pending.map(request => Number(request.createdAt) || Infinity)) : null,
    },
    sources: {
      total: sources.length,
      enabled: enabled.length,
      failing: failing.length,
      failingNames: failing.slice(0, 3).map(source => source.name),
    },
    users: store.getAdminUsersPage({ page: 1, limit: 1 }).summary,
    siteAi: {
      configured: site.configured,
      managed: site.managed,
      providerTitle: site.providerTitle,
      model: site.model,
      secretsKeyConfigured: store.siteAi.secretsKeyConfigured(),
      staleModels: providers.flatMap(provider => provider.staleModels.map(model => ({ providerName: provider.name, model }))).slice(0, 5),
      unusableKeys: providers.filter(provider => provider.hasKey && !provider.keyUsable).map(provider => provider.name),
    },
    translation: {
      mode: translationRollout.mode(),
      queued: jobs ? jobs.queued + jobs.retry : null,
      running: jobs ? jobs.running : null,
      failed: jobs ? jobs.failed : null,
    },
    onepage: { mode: onepageMode() },
    periodicals: { mode: periodicalsMode },
  };
}

app.get('/api/admin/overview', requireLogin, requireAdmin, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    res.json(adminOverview(req.user));
  } catch (error) {
    sendError(res, error, 'admin overview failed');
  }
});

app.get('/api/admin/versioned-pipeline-status', requireAdmin, (req, res) => {
  try {
    res.json(getVersionedPipelineStatus());
  } catch (error) {
    sendError(res, error, 'versioned pipeline status failed');
  }
});

app.get('/api/admin/periodicals-status', requireAdmin, (req, res) => {
  try {
    res.json(store.periodicals.getAdminStatus());
  } catch (error) {
    sendError(res, error, 'periodicals status failed');
  }
});

app.post('/api/admin/submission-requests/:id/approve', requireAdmin, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const existing = store.getSubmissionRequest(req.params.id);
    if (!existing) return res.status(404).json({ error: 'submission request not found' });
    if (existing.requestKind === 'source') {
      if (existing.status !== 'pending') {
        const source = existing.sourceId ? fetcher.getSourceById(existing.sourceId) : null;
        return res.json({
          ok: true,
          request: existing,
          resultType: 'source',
          entry: null,
          source,
        });
      }
      let activation;
      try {
        activation = await sourceIngestion.activateCatalogKey(existing.catalogKey, {
          restore: Boolean(req.body && req.body.restore === true),
        });
      } catch (err) {
        const status = Number(err && err.statusCode) || 500;
        const fallbackMessage = status === 504
          ? '供给方响应超时，请稍后重试'
          : '来源校验暂时失败，请稍后重试';
        const safeMessage = status >= 500 ? fallbackMessage : (err.message || '来源校验失败');
        store.recordSubmissionRequestError(existing.id, safeMessage);
        return sendError(res, err, fallbackMessage);
      }
      wakeBackfillWorkerIfNeeded();
      clearPublicProjectionCaches();
      const reviewed = store.reviewSubmissionRequest(existing.id, {
        status: 'approved',
        reviewedBy: req.user.id,
        reason: (existing.catalogPlatform === 'podcast' || activation.platform === 'podcast')
          ? '管理员审核通过并接入播客来源'
          : '管理员审核通过并接入公众号来源',
        sourceId: activation.source.id,
      });
      return res.json({
        ok: true,
        request: reviewed,
        resultType: 'source',
        entry: null,
        source: activation.source,
        activation: {
          created: activation.created,
          restored: activation.restored,
          alreadyActivated: activation.alreadyActivated,
          entryCount: activation.entryCount,
          activationCutoff: activation.activationCutoff,
          contentScope: activation.contentScope,
          historyCoverage: activation.historyCoverage,
        },
      });
    }
    const result = await fetcher.approveSubmissionRequest(req.params.id, {
      adminUserId: req.user.id,
    });
    if (result.entry) {
      await translateSubmittedTitle(result.entry);
      queueSubmittedRewrite(result.entry);
    }
    res.json({ ok: true, ...result });
  } catch (e) {
    sendError(res, e, 'approve submission request failed');
  }
});

app.post('/api/admin/submission-requests/:id/reject', requireAdmin, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const request = fetcher.rejectSubmissionRequest(req.params.id, {
      adminUserId: req.user.id,
      reason: String(req.body && req.body.reason || '').trim(),
    });
    res.json({ ok: true, request });
  } catch (e) {
    sendError(res, e, 'reject submission request failed');
  }
});

function adminPositiveInteger(value, { fallback, maximum, name }) {
  const clean = value === undefined ? String(fallback) : String(value || '').trim();
  if (!/^\d+$/.test(clean) || Number(clean) < 1) {
    const error = new Error(`invalid ${name}`);
    error.statusCode = 400;
    throw error;
  }
  return Math.min(maximum, Number(clean));
}

function adminConfirmedReason(req) {
  const confirmUserId = String(req.body && req.body.confirmUserId || '').trim();
  if (confirmUserId !== String(req.params.id || '').trim()) {
    const error = new Error('confirmUserId does not match');
    error.statusCode = 400;
    throw error;
  }
  const reason = String(req.body && req.body.reason || '').trim();
  if (!reason || reason.length > 300) {
    const error = new Error('reason is required and must be at most 300 characters');
    error.statusCode = 400;
    throw error;
  }
  return reason;
}

function adminExpectedImpact(req) {
  const value = req.body && req.body.expectedImpact;
  const keys = ['revokedSessionCount', 'rejectedPendingCount', 'hiddenSubmissionCount'];
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || keys.some(key => !Number.isInteger(value[key]) || value[key] < 0)) {
    const error = new Error('expectedImpact is required');
    error.statusCode = 400;
    throw error;
  }
  return Object.fromEntries(keys.map(key => [key, value[key]]));
}

function disableAdminUser(req, res) {
  try {
    const reason = adminConfirmedReason(req);
    const expectedImpact = adminExpectedImpact(req);
    const result = fetcher.moderateUser(req.params.id, {
      adminUserId: req.user.id,
      reason,
      expectedImpact,
    });
    res.json({ ok: true, result });
  } catch (e) {
    sendError(res, e, 'disable user failed');
  }
}

function siteAiAdminState(user) {
  return {
    secretsKeyConfigured: store.siteAi.secretsKeyConfigured(),
    secretsKeyEnv: SITE_AI_SECRET_ENV,
    providers: store.siteAi.listProviders(),
    routing: store.siteAi.getRouting(),
    tasks: SITE_AI_TASKS,
    siteAi: siteAiMetadata(user),
  };
}

function siteAiProviderInput(req, id) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const input = { id };
  for (const key of ['name', 'providerType', 'apiKey', 'models', 'enabled']) {
    if (body[key] !== undefined) input[key] = body[key];
  }
  if (body.baseUrl !== undefined) input.baseUrl = deepseek.assertPublicHttpsBaseUrl(String(body.baseUrl || '').trim());
  return input;
}

function assertSiteAiSecretsKey() {
  if (store.siteAi.secretsKeyConfigured()) return;
  const error = new Error(`服务端未配置 ${SITE_AI_SECRET_ENV}（至少 16 个字符），无法保存 API Key`);
  error.statusCode = 409;
  throw error;
}

function siteAiProviderOrThrow(id) {
  const credentials = store.siteAi.providerCredentials(id);
  if (credentials) return credentials;
  const error = new Error('供应商不存在');
  error.statusCode = 404;
  throw error;
}

function usableStoredKey(credentials) {
  if (credentials.apiKey) return credentials.apiKey;
  const error = new Error('已保存的 API Key 无法解密，请重新填写 Key');
  error.statusCode = 409;
  throw error;
}

function logSiteAiChange(req, action, detail = {}) {
  console.log(JSON.stringify({ event: 'site_ai_admin_change', action, actorUserId: req.user.id, ...detail }));
}

app.get('/api/admin/ai', requireLogin, requireAdmin, (req, res) => {
  try {
    res.json(siteAiAdminState(req.user));
  } catch (e) {
    sendError(res, e, 'site AI settings failed');
  }
});

app.post('/api/admin/ai/providers/models-preview', requireLogin, requireAdmin, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const providerId = String(body.providerId || '').trim();
    const stored = providerId ? siteAiProviderOrThrow(providerId) : null;
    const apiKey = String(body.apiKey || '').trim() || (stored ? usableStoredKey(stored) : '');
    if (!apiKey) return res.status(400).json({ error: '请填写 API Key' });
    const models = await deepseek.listProviderModels({
      name: body.name || (stored && stored.name),
      providerType: body.providerType || (stored && stored.providerType),
      baseUrl: body.baseUrl || (stored && stored.baseUrl),
      apiKey,
    });
    return res.json({ models });
  } catch (e) {
    return sendError(res, e, 'site AI models preview failed');
  }
});

app.post('/api/admin/ai/providers', requireLogin, requireAdmin, async (req, res) => {
  try {
    assertSiteAiSecretsKey();
    const input = siteAiProviderInput(req, req.body && req.body.id);
    if (!String(input.apiKey || '').trim()) return res.status(400).json({ error: '请填写 API Key' });
    input.availableModels = await deepseek.listProviderModels(input);
    input.modelsFetchedAt = Date.now();
    const provider = store.siteAi.saveProvider(input, { actorId: req.user.id, create: true });
    logSiteAiChange(req, 'provider.create', { providerId: provider.id });
    res.status(201).json({ provider, ...siteAiAdminState(req.user) });
  } catch (e) {
    sendError(res, e, 'site AI provider create failed');
  }
});

app.put('/api/admin/ai/providers/:id', requireLogin, requireAdmin, async (req, res) => {
  try {
    const input = siteAiProviderInput(req, req.params.id);
    const stored = siteAiProviderOrThrow(input.id);
    const existing = store.siteAi.getProvider(input.id);
    const connectionChanged = Boolean(String(input.apiKey || '').trim())
      || (input.baseUrl !== undefined && input.baseUrl !== stored.baseUrl)
      || (input.providerType !== undefined && input.providerType !== stored.providerType);
    if (connectionChanged || (input.models !== undefined && !existing.availableModels.length)) {
      if (input.apiKey) assertSiteAiSecretsKey();
      input.availableModels = await deepseek.listProviderModels({
        name: input.name || stored.name,
        providerType: input.providerType || stored.providerType,
        baseUrl: input.baseUrl || stored.baseUrl,
        apiKey: String(input.apiKey || '').trim() || usableStoredKey(stored),
      });
      input.modelsFetchedAt = Date.now();
    }
    const provider = store.siteAi.saveProvider(input, { actorId: req.user.id });
    logSiteAiChange(req, 'provider.update', { providerId: provider.id });
    res.json({ provider, ...siteAiAdminState(req.user) });
  } catch (e) {
    sendError(res, e, 'site AI provider update failed');
  }
});

app.delete('/api/admin/ai/providers/:id', requireLogin, requireAdmin, (req, res) => {
  try {
    store.siteAi.deleteProvider(req.params.id);
    logSiteAiChange(req, 'provider.delete', { providerId: req.params.id });
    res.json(siteAiAdminState(req.user));
  } catch (e) {
    sendError(res, e, 'site AI provider delete failed');
  }
});

app.post('/api/admin/ai/providers/:id/models', requireLogin, requireAdmin, async (req, res) => {
  try {
    const stored = siteAiProviderOrThrow(req.params.id);
    const models = await deepseek.listProviderModels({ ...stored, apiKey: usableStoredKey(stored) });
    const provider = store.siteAi.recordModelFetch(stored.id, models, { actorId: req.user.id });
    logSiteAiChange(req, 'provider.models_refresh', { providerId: stored.id, modelCount: models.length });
    res.json({ models, provider, ...siteAiAdminState(req.user) });
  } catch (e) {
    sendError(res, e, 'site AI models request failed');
  }
});

app.post('/api/admin/ai/providers/:id/test', requireLogin, requireAdmin, async (req, res) => {
  try {
    const model = String(req.body && req.body.model || '').trim();
    if (!model) return res.status(400).json({ error: '请选择要测试的模型' });
    return res.json(await deepseek.testConnection({ siteProviderId: req.params.id, model }));
  } catch (e) {
    return sendError(res, e, 'site AI connection test failed');
  }
});

app.put('/api/admin/ai/routing', requireLogin, requireAdmin, (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const routing = store.siteAi.setRouting({ default: body.default, tasks: body.tasks }, { actorId: req.user.id });
    logSiteAiChange(req, 'routing.update', { routing });
    res.json(siteAiAdminState(req.user));
  } catch (e) {
    sendError(res, e, 'site AI routing update failed');
  }
});

app.get('/api/admin/users', requireLogin, requireAdmin, (req, res) => {
  try {
    const page = adminPositiveInteger(req.query.page, { fallback: 1, maximum: Number.MAX_SAFE_INTEGER, name: 'page' });
    const limit = adminPositiveInteger(req.query.limit, { fallback: 50, maximum: 100, name: 'limit' });
    res.json(store.getAdminUsersPage({
      q: req.query.q,
      status: req.query.status,
      role: req.query.role,
      sort: req.query.sort,
      page,
      limit,
    }));
  } catch (e) {
    sendError(res, e, 'admin users failed');
  }
});

app.get('/api/admin/users/:id', requireLogin, requireAdmin, (req, res) => {
  try {
    res.json(store.getAdminUserDetail(req.params.id));
  } catch (e) {
    sendError(res, e, 'admin user detail failed');
  }
});

app.get('/api/admin/users/:id/submissions', requireLogin, requireAdmin, (req, res) => {
  try {
    const page = adminPositiveInteger(req.query.page, { fallback: 1, maximum: Number.MAX_SAFE_INTEGER, name: 'page' });
    const limit = adminPositiveInteger(req.query.limit, { fallback: 50, maximum: 100, name: 'limit' });
    res.json(store.getAdminUserSubmissions(req.params.id, { page, limit }));
  } catch (e) {
    sendError(res, e, 'user submissions failed');
  }
});

app.delete('/api/admin/users/:id/submissions', requireLogin, requireAdmin, (req, res) => {
  try {
    const reason = adminConfirmedReason(req);
    const expectedVisibleSubmissionCount = req.body && req.body.expectedVisibleSubmissionCount;
    if (!Number.isInteger(expectedVisibleSubmissionCount) || expectedVisibleSubmissionCount < 0) {
      const error = new Error('expectedVisibleSubmissionCount is required');
      error.statusCode = 400;
      throw error;
    }
    const result = fetcher.deleteUserSubmissions(req.params.id, {
      deletedBy: req.user.id,
      reason,
      expectedVisibleSubmissionCount,
    });
    res.json({ ok: true, result });
  } catch (e) {
    sendError(res, e, 'delete user submissions failed');
  }
});

app.post('/api/admin/users/:id/disable', requireLogin, requireAdmin, disableAdminUser);

app.post('/api/admin/users/:id/restore', requireLogin, requireAdmin, (req, res) => {
  try {
    const user = store.restoreModeratedUser(req.params.id, {
      adminUserId: req.user.id,
      reason: String(req.body && req.body.reason || '').trim(),
    });
    res.json({ ok: true, user });
  } catch (e) {
    sendError(res, e, 'restore user failed');
  }
});

app.get('/api/contributors/:id', (req, res) => {
  const contributor = store.getContributor(req.params.id, req.user);
  if (!contributor) return res.status(404).json({ error: 'contributor not found' });
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  const translations = store.getUserTranslations(contributor.id, { limit });
  const rewrites = store.getUserRewrites(contributor.id, { limit });
  const onepages = store.getUserOnepages(contributor.id, { limit });
  const comments = store.getUserComments(contributor.id, { limit });
  const annotations = store.getUserAnnotations(contributor.id, { limit });
  const messages = store.getUserChatMessages(contributor.id, { limit });
  const likedEntries = store.getUserEntryReactions(contributor.id, { limit, reaction: 'like' });
  res.json({
    contributor,
    translations,
    rewrites,
    onepages,
    comments,
    annotations,
    messages,
    likedEntries,
    counts: {
      translation: translations.length,
      rewrite: rewrites.length,
      onepage: onepages.length,
      annotations: annotations.length,
      comments: comments.length,
      chat: messages.length,
      likes: likedEntries.length,
      helpful: Number(contributor.helpfulCount) || 0,
      helpfulAssets: Number(contributor.helpfulAssets) || 0,
    },
  });
});

app.post('/api/contributors/:id/follow', requireLogin, (req, res) => {
  try {
    const follow = req.body && typeof req.body.follow === 'boolean' ? req.body.follow : true;
    const contributor = store.setUserFollow(req.user.id, req.params.id, follow);
    res.json({ contributor });
  } catch (e) {
    sendError(res, e, 'follow failed');
  }
});

app.post('/api/me/entry-state', requireLogin, (req, res) => {
  const { entryId, read, starred, viewed } = req.body || {};
  const entry = fetcher.getEntryById(entryId, req.user);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const entryState = store.setUserEntryState(req.user.id, entry.id, {
      read: typeof read === 'boolean' ? read : undefined,
      starred: typeof starred === 'boolean' ? starred : undefined,
      viewed: typeof viewed === 'boolean' ? viewed : undefined,
    });
    res.json({ entryState, stats: store.getEntryStats([entry.id], req.user)[entry.id] });
  } catch (e) {
    sendError(res, e, 'entry state update failed');
  }
});

app.post('/api/me/entry-states/read', requireLogin, (req, res) => {
  const requested = Array.isArray(req.body && req.body.entryIds) ? req.body.entryIds : [];
  const entryIds = requested
    .map(id => fetcher.getEntryById(id))
    .filter(Boolean)
    .map(entry => entry.id);
  try {
    res.json({ states: store.markEntriesRead(req.user.id, entryIds) });
  } catch (e) {
    sendError(res, e, 'entry states update failed');
  }
});

app.post('/api/ai/models', requireLogin, async (req, res) => {
  try {
    const result = await deepseek.listModels(requestAiConfig(req));
    res.json(result);
  } catch (e) {
    sendError(res, e, 'models request failed');
  }
});

app.post('/api/ai/test', requireLogin, async (req, res) => {
  try {
    const result = await deepseek.testConnection(requestAiConfig(req));
    res.json(result);
  } catch (e) {
    sendError(res, e, 'AI connection test failed');
  }
});

// List endpoint omits full content to keep the payload small; fetch it per-entry on open.
app.get('/api/entries', (req, res) => {
  const startedAt = process.hrtime.bigint();
  const { source, category, q, limit } = req.query;
  const parsedLimit = Number.parseInt(limit, 10);
  const options = {
    sourceId: source || undefined,
    category: category || undefined,
    q: q || undefined,
    limit: Number.isFinite(parsedLimit) ? Math.max(1, Math.min(5000, parsedLimit)) : undefined,
    viewer: req.user,
    includeContent: false,
  };
  const result = publicEntryListResponse({ ...options, viewer: null });
  if (!req.user) {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    res.setHeader('Server-Timing', `entries;dur=${durationMs.toFixed(1)};desc="${result.cacheStatus}"`);
    return res.type('application/json').send(result.body);
  }

  const stats = store.getEntryStats(result.entries.map(entry => entry.id), req.user);
  const entries = result.entries.map(entry => ({
    ...entry,
    stats: stats[entry.id] || entry.stats || null,
  }));
  const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
  res.setHeader('Server-Timing', `entries;dur=${durationMs.toFixed(1)};desc="${result.cacheStatus}-overlay"`);
  return res.json({ entries });
});

// Entry ids behind each sidebar tab's first list page. The client subtracts its
// own read set, so unread counts cover exactly what the list can show.
const UNREAD_SCOPE_LIMIT = 100;
const UNREAD_SCOPE_CATEGORIES = ['all', 'article', 'news', 'podcast'];

app.get('/api/entries/unread-scope', (req, res) => {
  const categories = {};
  for (const category of UNREAD_SCOPE_CATEGORIES) {
    const result = publicEntryListResponse({
      category: category === 'all' ? undefined : category,
      limit: UNREAD_SCOPE_LIMIT,
      viewer: null,
      includeContent: false,
    });
    categories[category] = result.entries.map(entry => entry.id);
  }
  res.json({ limit: UNREAD_SCOPE_LIMIT, categories });
});

app.get('/api/entry/:id', (req, res) => {
  const entry = entryByIdOrPrefix(req.params.id, req.user);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  const publicEntry = publicEntryWithoutAutoAiMarker(entry);
  const content = String(publicEntry.content || '');
  res.json({
    entry: content.length <= ENTRY_CONTENT_RESPONSE_MAX_CHARS
      ? publicEntry
      : {
          ...publicEntry,
          content: content.slice(0, ENTRY_CONTENT_RESPONSE_MAX_CHARS),
          contentTruncated: true,
          contentOriginalLength: content.length,
        },
  });
});

app.delete('/api/entry/:id', requireAdmin, (req, res) => {
  try {
    const result = fetcher.deleteEntry(req.params.id, {
      userId: req.user && req.user.id,
      reason: req.body && req.body.reason,
    });
    if (!result) return res.status(404).json({ error: 'entry not found' });
    res.json({ ok: true, entryId: result.id, deletedAt: result.deletedAt || null, alreadyDeleted: Boolean(result.alreadyDeleted) });
  } catch (e) {
    sendError(res, e, 'delete entry failed');
  }
});

app.post('/api/entry/:id/view', (req, res) => {
  const entry = fetcher.getEntryById(req.params.id, req.user);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    store.recordEntryView(entry.id);
    triggerSourceInteractionRefresh(entry.sourceId, 'entry-view');
    res.json({ stats: store.getEntryStats([entry.id], req.user)[entry.id] });
  } catch (e) {
    sendError(res, e, 'record entry view failed');
  }
});

app.post('/api/entry/:id/reaction', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id, req.user);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const reaction = String((req.body && req.body.reaction) || '').trim().toLowerCase();
    const stats = store.setEntryReaction(entry.id, req.user.id, reaction);
    if (reaction) {
      notifyTarget(store.getEntrySubmissionOwner(entry.id), req.user, {
        type: `entry_${reaction}`,
        objectType: 'entry',
        entryId: entry.id,
        fallbackMessage: `有人反馈了你提交的链接：${entry.titleZh || entry.title}`,
      });
    }
    res.json({ stats });
  } catch (e) {
    sendError(res, e, 'entry reaction failed');
  }
});

app.post('/api/submit-link', requireLogin, submissionHourlyRateLimit, submissionDailyRateLimit, async (req, res) => {
  const url = String((req.body && req.body.url) || '').trim();
  const note = String((req.body && req.body.note) || '').trim();
  if (!url) return res.status(400).json({ error: '请填写要提交的链接' });
  try {
    const request = await fetcher.queueSubmittedLink(url, req.user, { note });
    res.status(202).json({ pending: true, request });
  } catch (e) {
    sendError(res, e, 'submit link failed');
  }
});

app.post('/api/entry/:id/content', originalContentRateLimit, async (req, res) => {
  const entry = fetcher.getEntryById(req.params.id, req.user);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const updated = await fetcher.fetchEntryOriginal(entry);
    wakeTranslationWorkerIfNeeded();
    res.json({ entry: publicEntryWithoutAutoAiMarker(updated) });
  } catch (e) {
    sendError(res, e, 'fetch original content failed');
  }
});

app.get('/api/entry/:id/translation', (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  if (!translationRollout.usesV2Translation(req)) {
    return res.json({ translation: translationResponse(entry, req.user, req.query.assetId) });
  }
  try {
    return res.json(versionedTranslationState(entry, req.user, {
      assetId: req.query.assetId,
      job: req.query.assetId ? null : currentTranslationJob(entry, req.user),
    }));
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'versioned_translation_read_failed',
      mode: translationRollout.mode(),
      entryId: entry.id,
      code: error.code || 'ERR_VERSIONED_TRANSLATION_READ',
      message: String(error.message || error).slice(0, 200),
    }));
    return sendError(res, error, 'versioned translation read failed');
  }
});

app.get('/api/translation-jobs/:jobId', (req, res) => {
  const job = translationJobs.getStatus(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'translation job not found' });
  if (job.ownerType === 'system') return res.json({ job: publicTranslationJob(job) });
  if (!req.user) return res.status(401).json({ error: '请先登录或注册账号' });
  const ownsJob = job.ownerType === 'user' && job.userId === req.user.id;
  if (!ownsJob && req.user.role !== 'admin') {
    return res.status(403).json({ error: '无权查看该翻译任务' });
  }
  return res.json({ job: publicTranslationJob(job) });
});

app.post('/api/entry/:id/translation', requireLogin, async (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const prepared = await prepareEntryForAiAsset(entry, 'Translation', { productHuntOfficialSite: false });
    if (translationRollout.usesV2Translation(req)) {
      const document = store.getCurrentArticleDocument(prepared.entry.id);
      if (!document) {
        const missingDocument = new Error('versioned translation document is unavailable');
        missingDocument.code = 'ERR_TRANSLATION_DOCUMENT_UNAVAILABLE';
        missingDocument.statusCode = 409;
        throw missingDocument;
      }
      const job = enqueueDocumentTranslation({
        entryId: prepared.entry.id,
        document,
        ownerType: 'user',
        userId: req.user.id,
        author: requestAuthor(req),
        priority: 100,
        force: Boolean(req.body && req.body.force),
      });
      wakeTranslationWorker();
      res.setHeader('Location', `/api/translation-jobs/${job.id}`);
      return res.status(202).json({
        jobId: job.id,
        ...versionedTranslationState(prepared.entry, req.user, { job }),
        originalFetched: prepared.fetched,
        originalFetchError: prepared.error || null,
        entry: prepared.fetched ? publicEntryWithoutAutoAiMarker(prepared.entry) : undefined,
      });
    }
    const result = await deepseek.translateEntry(prepared.entry, {
      ...requestAiConfig(req),
      author: requestAuthor(req),
      userId: req.user.id,
      force: Boolean(req.body && req.body.force),
    });
    res.json({
      ...result,
      translation: translationResponse(prepared.entry, req.user) || result.translation,
      originalFetched: prepared.fetched,
      originalFetchError: prepared.error || null,
      entry: prepared.fetched ? publicEntryWithoutAutoAiMarker(prepared.entry) : undefined,
    });
  } catch (e) {
    console.warn(`translation failed for ${entry.id}:`, e.message || e);
    sendError(res, e, 'translation failed');
  }
});

app.get('/api/entry/:id/rewrite', (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  res.json({ rewrite: rewriteResponse(entry, req.user, req.query.assetId) });
});

app.post('/api/entry/:id/rewrite', requireLogin, async (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const prepared = await prepareEntryForAiAsset(entry, 'Rewrite');
    const result = await deepseek.rewriteEntry(prepared.entry, {
      ...requestAiConfig(req),
      author: requestAuthor(req),
      userId: req.user.id,
      force: Boolean(req.body && req.body.force),
    });
    res.json({
      ...result,
      rewrite: rewriteResponse(prepared.entry, req.user) || result.rewrite,
      originalFetched: prepared.fetched,
      officialSiteFetched: Boolean(prepared.officialSiteFetched),
      originalFetchError: prepared.error || null,
      entry: prepared.fetched ? publicEntryWithoutAutoAiMarker(prepared.entry) : undefined,
    });
  } catch (e) {
    sendError(res, e, 'rewrite failed');
  }
});

app.get('/api/entry/:id/onepage', (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  const onepageId = String(req.query.onepageId || '').trim();
  const onepage = onepageId
    ? onepageService.getOnepage(onepageId, { viewer: req.user })
    : onepageService.getLatestOnepage(entry.id, { viewer: req.user });
  if (onepageId && !onepage) return res.status(404).json({ error: 'onepage not found' });
  return res.json({ onepage: onepageResponse(onepage, req.user) });
});

app.post('/api/entry/:id/onepage', requireLogin, requireOnepageAccess, onepageDailyRateLimit, async (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const prepared = await prepareEntryForAiAsset(entry, 'Onepage', { productHuntOfficialSite: false });
    const authoritativeEntry = store.getEntry(prepared.entry.id);
    if (!authoritativeEntry) return res.status(404).json({ error: 'entry not found' });
    if (!store.getCurrentArticleDocument(authoritativeEntry.id)) {
      await documentPipeline.captureFeed({ entry: authoritativeEntry, forceCapture: true });
    }
    const result = await onepageService.generateOnepage(authoritativeEntry, {
      viewer: req.user,
      force: Boolean(req.body && req.body.force),
      aiConfig: requestAiConfig(req),
    });
    return res.json({
      ...result,
      onepage: onepageResponse(result.onepage, req.user),
      originalFetched: prepared.fetched,
      originalFetchError: prepared.error || null,
      entry: prepared.fetched ? publicEntryWithoutAutoAiMarker(prepared.entry) : undefined,
    });
  } catch (error) {
    return sendError(res, error, 'onepage generation failed');
  }
});

app.post('/api/onepages/:onepageId/publish', requireLogin, requireOnepageAccess, (req, res) => {
  try {
    const onepage = onepageService.publishOnepage(req.params.onepageId, { viewer: req.user });
    clearPublicProjectionCaches();
    return res.json({ onepage: onepageResponse(onepage, req.user) });
  } catch (error) {
    return sendError(res, error, 'onepage publication failed');
  }
});

app.post('/api/entry/:id/assets/:type/helpful', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  const type = normalizeAssetDirectoryType(String(req.params.type || ''));
  if (!['translation', 'rewrite', 'onepage'].includes(type)) {
    return res.status(404).json({ error: 'asset not found' });
  }
  try {
    const helpful = req.body && typeof req.body.helpful === 'boolean'
      ? req.body.helpful
      : true;
    const assetId = String((req.body && req.body.assetId) || req.query.assetId || '').trim();
    const reaction = store.setEntryAssetHelpful(entry.id, type, req.user.id, helpful, assetId);
    if (!reaction) return res.status(404).json({ error: 'asset not found' });
    if (helpful) {
      notifyTarget(store.getEntryAssetNotificationTarget(entry.id, type, assetId), req.user, {
        type: 'asset_helpful',
        objectType: type,
        entryId: entry.id,
        fallbackMessage: `有人觉得你的${type === 'translation' ? '中文翻译' : type === 'onepage' ? '速览' : '创作草稿'}有用`,
      });
    }
    res.json({
      reaction: {
        helpfulCount: Number(reaction.helpful_count) || 0,
        helpfulByMe: Boolean(reaction.helpful_by_me),
      },
      translation: type === 'translation' ? translationResponse(entry, req.user, assetId) : undefined,
      rewrite: type === 'rewrite' ? rewriteResponse(entry, req.user, assetId) : undefined,
    });
  } catch (e) {
    sendError(res, e, 'asset feedback failed');
  }
});

app.get('/api/entry/:id/comments', (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  res.json({ comments: store.getComments(entry.id, req.user) });
});

app.post('/api/entry/:id/comments', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  const body = String((req.body && req.body.body) || '').trim();
  if (!body) return res.status(400).json({ error: 'comment body is required' });
  const comment = store.addComment(entry.id, {
    userId: req.user.id,
    author: requestAuthor(req),
    body,
  });
  res.json({ comment, comments: store.getComments(entry.id, req.user) });
});

app.patch('/api/entry/:id/comments/:commentId', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const comment = store.updateComment(entry.id, req.params.commentId, {
      body: req.body && req.body.body,
    }, req.user);
    if (!comment) return res.status(404).json({ error: 'comment not found' });
    res.json({ comment, comments: store.getComments(entry.id, req.user) });
  } catch (e) {
    sendError(res, e, 'update comment failed');
  }
});

app.post('/api/entry/:id/comments/:commentId/helpful', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const helpful = req.body && typeof req.body.helpful === 'boolean'
      ? req.body.helpful
      : true;
    const reaction = store.setCommentHelpful(entry.id, req.params.commentId, req.user.id, helpful);
    if (!reaction) return res.status(404).json({ error: 'comment not found' });
    if (helpful) {
      notifyTarget(store.getCommentNotificationTarget(entry.id, req.params.commentId), req.user, {
        type: 'comment_helpful',
        objectType: 'comment',
        entryId: entry.id,
        fallbackMessage: '有人觉得你的点评有用',
      });
    }
    res.json({
      reaction: {
        helpfulCount: Number(reaction.helpful_count) || 0,
        helpfulByMe: Boolean(reaction.helpful_by_me),
      },
      comments: store.getComments(entry.id, req.user),
    });
  } catch (e) {
    sendError(res, e, 'comment feedback failed');
  }
});

app.delete('/api/entry/:id/comments/:commentId', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const deleted = store.deleteComment(entry.id, req.params.commentId, req.user);
    if (!deleted) return res.status(404).json({ error: 'comment not found' });
    res.json({ ok: true, comments: store.getComments(entry.id, req.user) });
  } catch (e) {
    sendError(res, e, 'delete comment failed');
  }
});

app.get('/api/entry/:id/annotations', (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  res.json({ annotations: store.getAnnotations(entry.id, req.user) });
});

app.post('/api/entry/:id/annotations', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const quote = String((req.body && req.body.quote) || '').trim();
    if (!quote) return res.status(400).json({ error: 'annotation quote is required' });
    const annotation = store.addAnnotation(entry.id, {
      userId: req.user.id,
      author: requestAuthor(req),
      surface: req.body && req.body.surface,
      assetId: req.body && req.body.assetId,
      quote,
      prefix: req.body && req.body.prefix,
      suffix: req.body && req.body.suffix,
      body: req.body && req.body.body,
      contentHash: req.body && req.body.contentHash,
    });
    res.json({ annotation, annotations: store.getAnnotations(entry.id, req.user) });
  } catch (e) {
    sendError(res, e, 'annotation failed');
  }
});

app.post('/api/entry/:id/annotations/:annotationId/replies', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const body = String((req.body && req.body.body) || '').trim();
    if (!body) return res.status(400).json({ error: 'reply body is required' });
    const annotation = store.addAnnotationReply(entry.id, req.params.annotationId, {
      userId: req.user.id,
      author: requestAuthor(req),
      body,
    });
    if (!annotation) return res.status(404).json({ error: 'annotation not found' });
    notifyTarget(store.getAnnotationNotificationTarget(entry.id, req.params.annotationId, '回复了'), req.user, {
      type: 'annotation_reply',
      objectType: 'annotation',
      entryId: entry.id,
      fallbackMessage: '有人回复了你的划线点评',
    });
    res.json({ annotation, annotations: store.getAnnotations(entry.id, req.user) });
  } catch (e) {
    sendError(res, e, 'annotation reply failed');
  }
});

app.post('/api/entry/:id/annotations/:annotationId/helpful', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const helpful = req.body && typeof req.body.helpful === 'boolean'
      ? req.body.helpful
      : true;
    const reaction = store.setAnnotationHelpful(entry.id, req.params.annotationId, req.user.id, helpful);
    if (!reaction) return res.status(404).json({ error: 'annotation not found' });
    if (helpful) {
      notifyTarget(store.getAnnotationNotificationTarget(entry.id, req.params.annotationId, '觉得'), req.user, {
        type: 'annotation_helpful',
        objectType: 'annotation',
        entryId: entry.id,
        fallbackMessage: '有人觉得你的划线点评有用',
      });
    }
    res.json({
      reaction: {
        helpfulCount: Number(reaction.helpful_count) || 0,
        helpfulByMe: Boolean(reaction.helpful_by_me),
      },
      annotations: store.getAnnotations(entry.id, req.user),
    });
  } catch (e) {
    sendError(res, e, 'annotation feedback failed');
  }
});

app.delete('/api/entry/:id/annotations/:annotationId', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const deleted = store.deleteAnnotation(entry.id, req.params.annotationId, req.user);
    if (!deleted) return res.status(404).json({ error: 'annotation not found' });
    res.json({ ok: true, annotations: store.getAnnotations(entry.id, req.user) });
  } catch (e) {
    sendError(res, e, 'delete annotation failed');
  }
});

app.post('/api/entry/:id/chat', requireLogin, async (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const result = await deepseek.chatWithEntry(entry, req.body && req.body.messages, {
      ...requestAiConfig(req),
      author: requestAuthor(req),
      userId: req.user.id,
    });
    res.json(result);
  } catch (e) {
    sendError(res, e, 'chat failed');
  }
});

app.get('/api/entry/:id/chat', (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  res.json({ messages: store.getChatMessages(entry.id, req.user) });
});

app.post('/api/entry/:id/chat/:messageId/helpful', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const helpful = req.body && typeof req.body.helpful === 'boolean'
      ? req.body.helpful
      : true;
    const reaction = store.setChatMessageHelpful(entry.id, req.params.messageId, req.user.id, helpful);
    if (!reaction) return res.status(404).json({ error: 'chat message not found' });
    if (helpful) {
      notifyTarget(store.getChatNotificationTarget(entry.id, req.params.messageId), req.user, {
        type: 'chat_helpful',
        objectType: 'chat',
        entryId: entry.id,
        fallbackMessage: '有人觉得你的文章对话有用',
      });
    }
    res.json({
      reaction: {
        helpfulCount: Number(reaction.helpful_count) || 0,
        helpfulByMe: Boolean(reaction.helpful_by_me),
      },
      messages: store.getChatMessages(entry.id, req.user),
    });
  } catch (e) {
    sendError(res, e, 'chat feedback failed');
  }
});

app.delete('/api/entry/:id/chat/:messageId', requireLogin, (req, res) => {
  const entry = fetcher.getEntryById(req.params.id);
  if (!entry) return res.status(404).json({ error: 'entry not found' });
  try {
    const deleted = store.deleteChatMessage(entry.id, req.params.messageId, req.user);
    if (!deleted) return res.status(404).json({ error: 'chat message not found' });
    res.json({ ok: true, messages: store.getChatMessages(entry.id, req.user) });
  } catch (e) {
    sendError(res, e, 'delete chat message failed');
  }
});

app.post('/api/translate-titles', requireAdmin, async (req, res) => {
  try {
    const translated = await translateMissingTitles(parseInt((req.body && req.body.limit) || TITLE_TRANSLATION_LIMIT, 10));
    res.json({ translated });
  } catch (e) {
    sendError(res, e, 'title translation failed');
  }
});

app.post('/api/auto-rewrite', requireAdmin, async (req, res) => {
  try {
    const requested = Array.isArray(req.body && req.body.sourceIds) ? req.body.sourceIds : [];
    const sourceIds = requested.length ? requested : defaultAutoRewriteSourceIds();
    const result = startBackgroundJob({ kind: 'auto-rewrite', sourceIds });
    res.json({ autoRewrite: result });
  } catch (e) {
    sendError(res, e, 'auto rewrite failed');
  }
});

app.post('/api/refresh', requireLogin, async (req, res) => {
  const { sourceId } = req.body || {};
  if (sourceId) {
    const src = fetcher.getSourceById(sourceId);
    if (!src) return res.status(404).json({ error: 'source not found' });
    if (!fetcher.isEnabled(src) && req.user.role !== 'admin') {
      return res.status(403).json({ error: '这个信息源暂未启用' });
    }
    const result = startBackgroundJob({
      kind: 'refresh',
      sourceId: src.id,
      sourceIds: [src.id],
    });
    return res.json({ started: result.started, running: result.running, job: result.job, progress: result.progress, autoRewrite: result.autoRewrite });
  }
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: '需要管理员权限' });
  }
  const result = doRefreshAll();
  res.json({ started: result.started, running: result.running, job: result.job, progress: result.progress, autoRewrite: result.autoRewrite });
});

app.post('/api/admin/source-catalog/:key/activate', requireAdmin, async (req, res) => {
  try {
    const result = await sourceIngestion.activateCatalogKey(req.params.key, {
      restore: Boolean(req.body && req.body.restore === true),
    });
    wakeBackfillWorkerIfNeeded();
    clearPublicProjectionCaches();
    res.status(result.created ? 201 : 200).json(result);
  } catch (e) {
    const key = String(req.params.key || '').trim();
    const fallback = (key.startsWith('podcast:') || key.startsWith('xiaoyuzhou:'))
      ? 'Podcast source activation failed'
      : 'WeChat source activation failed';
    sendError(res, e, fallback);
  }
});

app.post('/api/sources', requireAdmin, async (req, res) => {
  try {
    const requestedFeedUrl = req.body && req.body.feedUrl;
    const catalogKey = sourceDiscovery.wechatCatalogKeyForFeedUrl(requestedFeedUrl)
      || (typeof sourceDiscovery.verifiedShowKeyForFeedUrl === 'function'
        ? sourceDiscovery.verifiedShowKeyForFeedUrl(requestedFeedUrl)
        : '');
    if (catalogKey) {
      const result = await sourceIngestion.activateCatalogKey(catalogKey);
      wakeBackfillWorkerIfNeeded();
      clearPublicProjectionCaches();
      return res.status(result.created ? 201 : 200).json(result);
    }
    const source = fetcher.createCustomSource(req.body);
    const refresh = startBackgroundJob({
      kind: 'refresh',
      sourceId: source.id,
      sourceIds: [source.id],
      reason: 'custom-source-created',
    });
    res.status(201).json({
      source,
      refresh,
      sources: fetcher.getSourcesMeta({ includeDisabled: true, includeConfig: true, includeBackfill: true }),
    });
  } catch (e) {
    sendError(res, e, 'custom source creation failed');
  }
});

app.post('/api/sources/:id/toggle', requireAdmin, async (req, res) => {
  const src = fetcher.getSourceById(req.params.id);
  if (!src) return res.status(404).json({ error: 'source not found' });
  const enabled = !fetcher.isEnabled(src);
  if (enabled && !src.manual && (!Array.isArray(src.feeds) || !src.feeds.length)) {
    return res.status(400).json({ error: '这个信息源没有可用的订阅地址' });
  }
  const source = fetcher.setEnabled(src.id, enabled);
  if (enabled) startBackgroundJob({
    kind: 'refresh',
    sourceId: src.id,
    sourceIds: [src.id],
  });
  res.json({
    id: src.id,
    enabled,
    source,
    sources: fetcher.getSourcesMeta({ includeDisabled: true, includeConfig: true, includeBackfill: true }),
  });
});

app.patch('/api/sources/:id', requireAdmin, (req, res) => {
  try {
    const current = fetcher.getSourceById(req.params.id);
    if (!current) return res.status(404).json({ error: 'source not found' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const hasEnabled = Object.prototype.hasOwnProperty.call(body, 'enabled');
    const hasPriority = Object.prototype.hasOwnProperty.call(body, 'editorialPriority');
    const customFields = ['name', 'feedUrl', 'siteUrl', 'category', 'description', 'labels'];
    const hasCustomConfig = customFields.some(field => Object.prototype.hasOwnProperty.call(body, field));
    const hasFeedUrlUpdate = Object.prototype.hasOwnProperty.call(body, 'feedUrl');
    const requestedFeedUrl = hasFeedUrlUpdate ? String(body.feedUrl || '').trim() : '';
    const ingestion = hasFeedUrlUpdate ? store.getSourceIngestionBySourceId(current.id) : null;
    if (ingestion && requestedFeedUrl !== ingestion.feedUrl) {
      return res.status(409).json({
        error: 'Catalog or verified source feed URL is pinned to its verified ingestion URL; use catalog-key activation for catalog changes',
      });
    }
    if (hasFeedUrlUpdate) {
      const requestedCatalogKey = sourceDiscovery.wechatCatalogKeyForFeedUrl(requestedFeedUrl);
      const requestedVerifiedKey = typeof sourceDiscovery.verifiedShowKeyForFeedUrl === 'function'
        ? sourceDiscovery.verifiedShowKeyForFeedUrl(requestedFeedUrl)
        : '';
      const matchedKey = requestedCatalogKey || requestedVerifiedKey;
      if (matchedKey && (!ingestion
          || ingestion.catalogKey !== matchedKey
          || ingestion.feedUrl !== requestedFeedUrl)) {
        return res.status(409).json({
          error: 'Catalog and verified feeds must be activated by catalog key through /api/admin/source-catalog/:key/activate',
        });
      }
      const requestedVerifiedShow = sourceDiscovery.verifiedShowForFeedUrl(requestedFeedUrl);
      if (requestedVerifiedShow && (!ingestion
          || ingestion.catalogKey !== requestedVerifiedShow.key
          || ingestion.feedUrl !== requestedFeedUrl)) {
        return res.status(409).json({
          error: 'Verified podcast feeds must be activated by catalog key through /api/admin/source-catalog/:key/activate',
        });
      }
    }
    if (!hasEnabled && !hasPriority && !hasCustomConfig) {
      return res.status(400).json({ error: 'source update requires preferences or custom source configuration' });
    }
    if (hasCustomConfig && !fetcher.isCustomSource(current.id)) {
      return res.status(400).json({ error: 'built-in sources can only change enable state, priority, and order' });
    }
    if (hasEnabled && body.enabled === true && !current.manual && (!Array.isArray(current.feeds) || !current.feeds.length)) {
      return res.status(400).json({ error: '这个信息源没有可用的订阅地址' });
    }
    let source = hasCustomConfig ? fetcher.updateCustomSource(current.id, body) : current;
    if (hasEnabled || hasPriority) {
      source = fetcher.updateSourcePreference(source.id, {
        ...(hasEnabled ? { enabled: body.enabled } : {}),
        ...(hasPriority ? { editorialPriority: body.editorialPriority } : {}),
      });
    }
    if (source.enabled && (!current.enabled || hasCustomConfig)) {
      startBackgroundJob({
        kind: 'refresh',
        sourceId: source.id,
        sourceIds: [source.id],
      });
    }
    res.json({ source, sources: fetcher.getSourcesMeta({ includeDisabled: true, includeConfig: true, includeBackfill: true }) });
  } catch (e) {
    sendError(res, e, 'source preference update failed');
  }
});

app.delete('/api/sources/:id', requireAdmin, (req, res) => {
  try {
    const archived = fetcher.archiveCustomSource(req.params.id);
    res.json({
      ok: true,
      archived,
      sources: fetcher.getSourcesMeta({ includeDisabled: true, includeConfig: true, includeBackfill: true }),
    });
  } catch (e) {
    sendError(res, e, 'custom source archive failed');
  }
});

app.post('/api/sources/:id/move', requireAdmin, (req, res) => {
  try {
    const result = fetcher.moveSource(
      req.params.id,
      req.body && req.body.direction,
      req.body && req.body.scope,
    );
    res.json({
      moved: result.moved,
      neighborId: result.neighborId || '',
      source: result.source,
      sources: fetcher.getSourcesMeta({ includeDisabled: true, includeConfig: true, includeBackfill: true }),
    });
  } catch (e) {
    sendError(res, e, 'source move failed');
  }
});

// The persisted catalog remains publicly browsable. Only admins receive
// activation/restore affordances; the mutation itself is guarded below.
app.get('/api/source-catalog', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Cookie');
  try {
    await sourceDiscovery.ensureSourceCatalogFresh();
    const projection = sourceDiscovery.getPublicSourceCatalog({
      platform: req.query.platform,
      q: req.query.q,
      cursor: req.query.cursor,
      limit: req.query.limit,
      admin: Boolean(req.user && req.user.role === 'admin'),
      authenticated: Boolean(req.user),
    });
    res.json(projection);
  } catch (e) {
    sendError(res, e, 'source catalog unavailable');
  }
});

app.post('/api/source-catalog/:key/requests', requireLogin, submissionHourlyRateLimit, submissionDailyRateLimit, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const key = String(req.params.key || '').trim();
    const verifiedShowConfig = typeof sourceDiscovery.resolveVerifiedShowConfig === 'function'
      ? sourceDiscovery.resolveVerifiedShowConfig(key)
      : null;
    if (verifiedShowConfig) {
      const existingRequest = store.getUserSourceRequestByCatalogKey(req.user.id, verifiedShowConfig.key);
      if (existingRequest) {
        return res.status(200).json({
          pending: existingRequest.status === 'pending',
          existing: true,
          request: publicUserSourceRequest(existingRequest),
        });
      }
      const sourceStatus = sourceIngestion.getCatalogSourceStatus(verifiedShowConfig.key);
      if (sourceStatus.online) {
        return res.status(409).json({
          error: '该来源已上线，可直接阅读',
          sourceId: sourceStatus.source.id,
        });
      }
      const created = store.createSourceCatalogRequest({
        userId: req.user.id,
        author: req.user.displayName || req.user.email || '读者',
        catalogKey: verifiedShowConfig.key,
        platform: verifiedShowConfig.platform,
        name: verifiedShowConfig.name,
        note: req.body && req.body.note,
      });
      return res.status(created.existing ? 200 : 202).json({
        pending: created.request.status === 'pending',
        existing: created.existing,
        request: publicUserSourceRequest(created.request),
      });
    }
    const verifiedShow = VERIFIED_SHOWS.find(show => show.key === key);
    if (verifiedShow) {
      const onlineSource = verifiedShow.sourceId ? fetcher.getSourceById(verifiedShow.sourceId) : null;
      if (onlineSource && fetcher.isEnabled(onlineSource)) {
        return res.status(409).json({ error: '该来源已上线，可直接阅读', sourceId: onlineSource.id });
      }
      if (!verifiedShow.verifiedFeedUrl) {
        return res.status(422).json({ error: '该目录来源暂不支持自助申请接入' });
      }
      const existingRequest = store.getUserSourceRequestByCatalogKey(req.user.id, verifiedShow.key);
      if (existingRequest) {
        return res.status(200).json({
          pending: existingRequest.status === 'pending',
          existing: true,
          request: publicUserSourceRequest(existingRequest),
        });
      }
      const sourceStatus = sourceIngestion.getCatalogSourceStatus(verifiedShow.key);
      if (sourceStatus.online) {
        return res.status(409).json({
          error: '该来源已上线，可直接阅读',
          sourceId: sourceStatus.source.id,
        });
      }
      const created = store.createSourceCatalogRequest({
        userId: req.user.id,
        author: req.user.displayName || req.user.email || '读者',
        catalogKey: verifiedShow.key,
        platform: verifiedShow.platform,
        name: verifiedShow.name,
        note: req.body && req.body.note,
      });
      return res.status(created.existing ? 200 : 202).json({
        pending: created.request.status === 'pending',
        existing: created.existing,
        request: publicUserSourceRequest(created.request),
      });
    }
    if (!/^wechat:[A-Za-z0-9_-]{6,80}$/.test(key)) {
      return res.status(400).json({ error: '无效的来源目录标识' });
    }
    await sourceDiscovery.ensureSourceCatalogFresh();
    const catalogEntry = sourceDiscovery.resolveWechatCatalogEntry(key);
    if (!catalogEntry) {
      return res.status(404).json({ error: '未找到对应的来源目录条目' });
    }
    const existingRequest = store.getUserSourceRequestByCatalogKey(req.user.id, catalogEntry.key);
    if (existingRequest) {
      return res.status(200).json({
        pending: existingRequest.status === 'pending',
        existing: true,
        request: publicUserSourceRequest(existingRequest),
      });
    }
    const sourceStatus = sourceIngestion.getCatalogSourceStatus(catalogEntry.key);
    if (sourceStatus.online) {
      return res.status(409).json({
        error: '该来源已上线，可直接阅读',
        sourceId: sourceStatus.source.id,
      });
    }
    const created = store.createSourceCatalogRequest({
      userId: req.user.id,
      author: req.user.displayName || req.user.email || '读者',
      catalogKey: catalogEntry.key,
      platform: catalogEntry.platform,
      name: catalogEntry.name,
      note: req.body && req.body.note,
    });
    res.status(created.existing ? 200 : 202).json({
      pending: created.request.status === 'pending',
      existing: created.existing,
      request: publicUserSourceRequest(created.request),
    });
  } catch (e) {
    sendError(res, e, 'source request failed');
  }
});

function scheduleSourceCatalogRefresh() {
  if (!Number.isFinite(SOURCE_CATALOG_REFRESH_INTERVAL_MS) || SOURCE_CATALOG_REFRESH_INTERVAL_MS <= 0) {
    console.log('Source catalog daily refresh disabled');
    return;
  }
  const interval = Math.max(60 * 1000, SOURCE_CATALOG_REFRESH_INTERVAL_MS);
  const timer = setInterval(() => {
    sourceDiscovery.ensureSourceCatalogFresh().catch(error => {
      console.warn(`[source-catalog] scheduled check failed: ${error && error.message || error}`);
    });
  }, interval);
  if (typeof timer.unref === 'function') timer.unref();
}

app.listen(PORT, HOST, () => {
  console.log(`Namoo Reader listening on http://${HOST}:${PORT}`);
  seedAdminFromEnv();
  fetcher.loadDisk();
  try {
    const cleaned = fetcher.cleanupHackerNewsOriginalSummaries();
    if (cleaned) console.info(`[hackernews] cleaned ${cleaned} original summaries`);
  } catch (error) {
    console.warn('[hackernews] summary cleanup skipped:', error.message || error);
  }
  scheduleStartupRefresh();
  scheduleDailyRefresh();
  scheduleFreshnessRefresh();
  scheduleSourceCatalogRefresh();
  if (process.env.NODE_ENV !== 'test' || process.env.PERIODICAL_WORKER_STARTUP === '1') {
    schedulePeriodicalBuilds();
  }
  if (process.env.NODE_ENV !== 'test' || process.env.TRANSLATION_WORKER_STARTUP === '1') {
    wakeTranslationWorker();
  }
  if (process.env.NODE_ENV !== 'test' || process.env.BACKFILL_WORKER_DISABLED !== '1') {
    wakeBackfillWorkerIfNeeded();
  }
});

function shutdownChildWorkers() {
  for (const child of [refreshWorker, aiWorker, activeBackfillChild]) {
    if (child && child.exitCode === null) {
      try { child.kill('SIGTERM'); } catch { /* already exited */ }
    }
  }
}

process.once('SIGTERM', () => {
  shutdownChildWorkers();
  process.exit(0);
});
process.once('SIGINT', () => {
  shutdownChildWorkers();
  process.exit(0);
});
