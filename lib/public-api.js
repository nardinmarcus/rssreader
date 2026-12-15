// Read-only public projection behind /api/v1 and /mcp.
//
// This module is the external contract. It never reads the browser session:
// callers pass an explicit viewer resolved from a personal API token, or null
// for anonymous access. It performs no network fetches, AI calls, or writes.
// Field names here are stable; the browser's private /api/* shapes may change
// freely without touching this file.

const cheerio = require('cheerio');

const CATEGORIES = new Set(['article', 'news', 'podcast']);
const CADENCES = new Set(['daily', 'weekly', 'monthly']);
const ASSET_TYPES = new Set(['translation', 'onepage', 'chat']);
const ENTRY_LIST_MAX = 50;
const ENTRY_LIST_DEFAULT = 20;
const PERSONAL_LIST_MAX = 200;
const PERSONAL_LIST_DEFAULT = 50;
const PERIODICAL_LIST_MAX = 30;
const PERIODICAL_LIST_DEFAULT = 10;
const QUERY_MIN_CHARS = 2;
const QUERY_MAX_CHARS = 100;
const SUMMARY_MAX_CHARS = 400;
const SNIPPET_MAX_CHARS = 240;
const CONTENT_MAX_CHARS = 100000;

const BLOCK_SELECTOR = [
  'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'tr',
  'section', 'article', 'header', 'footer', 'figure', 'figcaption', 'table', 'ul', 'ol', 'hr',
].join(', ');

function apiError(status, code, message) {
  const error = new Error(message);
  error.statusCode = status;
  error.apiCode = code;
  return error;
}

const invalid = message => apiError(400, 'invalid_request', message);
const notFound = message => apiError(404, 'not_found', message);

function scalar(value, name) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') throw invalid(`${name} must be a single value`);
  return String(value).trim();
}

function parseLimit(value, { max, fallback }) {
  const raw = scalar(value, 'limit');
  if (!raw) return fallback;
  const number = Number(raw);
  if (!Number.isInteger(number) || number < 1 || number > max) {
    throw invalid(`limit must be an integer between 1 and ${max}`);
  }
  return number;
}

function optionalEnum(value, allowed, name) {
  const raw = scalar(value, name).toLowerCase();
  if (!raw) return '';
  if (!allowed.has(raw)) throw invalid(`${name} must be one of: ${[...allowed].join(', ')}`);
  return raw;
}

function requiredEnum(value, allowed, name) {
  const raw = optionalEnum(value, allowed, name);
  if (!raw) throw invalid(`${name} is required (${[...allowed].join(', ')})`);
  return raw;
}

function iso(ms) {
  const number = Number(ms);
  return Number.isFinite(number) && number > 0 ? new Date(number).toISOString() : null;
}

function normalizeText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v ]+/g, ' ')
    .split('\n')
    .map(line => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function htmlToText(html) {
  const source = String(html || '');
  if (!source.trim()) return '';
  if (!/[<&]/.test(source)) return normalizeText(source);
  const $ = cheerio.load(source, null, false);
  $('script, style, noscript, template, iframe, svg').remove();
  $('br').replaceWith('\n');
  $(BLOCK_SELECTOR).each((_, element) => {
    $(element).prepend('\n').append('\n');
  });
  return normalizeText($.root().text());
}

function clip(text, max) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function textFields(item, fields) {
  const out = {};
  for (const field of fields) {
    if (item && item[field] !== undefined && item[field] !== null && item[field] !== '') out[field] = String(item[field]);
  }
  return out;
}

function toOnepage(onepage, { includeVisibility = false } = {}) {
  if (!onepage || !onepage.payload || typeof onepage.payload !== 'object') return null;
  const payload = onepage.payload;
  const claims = (list, fields) => (Array.isArray(list) ? list : []).map(item => textFields(item, fields));
  return {
    id: onepage.id,
    title: payload.title || onepage.title || '',
    thesis: payload.thesis && payload.thesis.text ? String(payload.thesis.text) : '',
    keyPoints: claims(payload.keyPoints, ['title', 'text']),
    evidence: claims(payload.evidence, ['label', 'text']),
    implications: claims(payload.implications, ['title', 'label', 'text']),
    framework: payload.framework
      ? { title: String(payload.framework.title || ''), steps: claims(payload.framework.steps, ['label', 'text']) }
      : null,
    questions: (Array.isArray(payload.questions) ? payload.questions : []).map(String),
    author: onepage.author || null,
    model: onepage.model || null,
    ...(includeVisibility ? { visibility: onepage.visibility || 'private' } : {}),
    createdAt: iso(onepage.createdAt),
    publishedAt: iso(onepage.publishedAt),
    ...(typeof onepage.stale === 'boolean' ? { stale: onepage.stale } : {}),
  };
}

function toTranslation(translation, { withSource }) {
  if (!translation) return null;
  const items = Array.isArray(translation.content) ? translation.content : [];
  const paragraphs = items.map(item => {
    const target = normalizeText(item && item.target) || htmlToText(item && item.targetHtml);
    if (!target) return null;
    if (!withSource) return { target };
    const source = normalizeText(item && item.source) || htmlToText(item && item.sourceHtml);
    return { source, target };
  }).filter(Boolean);
  if (!paragraphs.length) return null;
  return {
    id: translation.id || null,
    titleZh: translation.titleZh || null,
    summaryZh: translation.summaryZh || null,
    model: translation.model || null,
    contributor: translation.contributorName || null,
    createdAt: iso(translation.createdAt),
    stale: Boolean(translation.stale),
    paragraphs,
  };
}

function createPublicApi({
  fetcher,
  store,
  onepages,
  listEntries: listEntryProjection,
  readTranslation,
  consumeContentQuota,
}) {
  if (!fetcher || !store || !onepages) throw new TypeError('fetcher, store and onepages are required');
  if (typeof listEntryProjection !== 'function') throw new TypeError('listEntries is required');
  if (typeof readTranslation !== 'function') throw new TypeError('readTranslation is required');
  if (typeof consumeContentQuota !== 'function') throw new TypeError('consumeContentQuota is required');

  function sourceRef(sourceId, cache) {
    if (!cache.has(sourceId)) {
      const source = fetcher.getSourceById(sourceId);
      cache.set(sourceId, source
        ? { id: source.id, name: source.name || source.id, category: source.category || null }
        : { id: sourceId, name: sourceId, category: null });
    }
    return cache.get(sourceId);
  }

  function toEntry(entry, ctx, sources, assets = entry.assets) {
    return {
      id: entry.id,
      title: entry.title || '',
      titleZh: entry.titleZh || null,
      summary: clip(htmlToText(entry.summary), SUMMARY_MAX_CHARS),
      summaryZh: entry.summaryZh ? clip(htmlToText(entry.summaryZh), SUMMARY_MAX_CHARS) : null,
      author: entry.author || '',
      url: ctx.urls.entry(entry),
      originalUrl: entry.link || null,
      source: sourceRef(entry.sourceId, sources),
      publishedAt: iso(entry.publishedTs),
      discoveredAt: iso(entry.createdAt),
      assets: {
        translation: Boolean(assets && assets.translation),
        onepage: Boolean(assets && assets.onepage),
      },
    };
  }

  function entryLink(entryId, title, titleZh, ctx) {
    return { title: titleZh || title || '', url: ctx.urls.entry({ id: entryId, title, titleZh }) };
  }

  function requireViewer(ctx) {
    if (!ctx.viewer) throw apiError(401, 'token_required', 'This endpoint requires a personal API token');
    return ctx.viewer;
  }

  function listEntries(query = {}, ctx) {
    const category = optionalEnum(query.category, CATEGORIES, 'category');
    const sourceId = scalar(query.source, 'source');
    const q = scalar(query.q, 'q');
    if (q && (q.length < QUERY_MIN_CHARS || q.length > QUERY_MAX_CHARS)) {
      throw invalid(`q must be ${QUERY_MIN_CHARS}-${QUERY_MAX_CHARS} characters`);
    }
    const limit = parseLimit(query.limit, { max: ENTRY_LIST_MAX, fallback: ENTRY_LIST_DEFAULT });
    if (sourceId) {
      const source = fetcher.getSourceById(sourceId);
      if (!source || !fetcher.isEnabled(source)) throw notFound('source not found');
    }
    // Always read the full page so every limit shares one cached projection.
    const entries = listEntryProjection({
      sourceId: sourceId || undefined,
      category: category || undefined,
      q: q || undefined,
      limit: ENTRY_LIST_MAX,
    });
    const sources = new Map();
    return { entries: entries.slice(0, limit).map(entry => toEntry(entry, ctx, sources)) };
  }

  function getEntry(id, ctx) {
    const cleanId = scalar(id, 'id');
    if (!cleanId || cleanId.length > 200) throw invalid('id is required');
    const entry = fetcher.getEntryById(cleanId) || (cleanId.length >= 6 ? fetcher.getEntryByIdPrefix(cleanId) : null);
    if (!entry || entry.deletedAt) throw notFound('entry not found');
    const result = toEntry(entry, ctx, new Map());
    result.translation = toTranslation(readTranslation(entry), { withSource: Boolean(ctx.viewer) });
    result.onepage = toOnepage(onepages.getLatestOnepage(entry.id, { viewer: null }));
    if (ctx.viewer) {
      const text = htmlToText(entry.content);
      result.content = null;
      result.contentTruncated = false;
      result.contentLimited = false;
      if (text && consumeContentQuota(ctx.viewer.id)) {
        result.content = text.slice(0, CONTENT_MAX_CHARS);
        result.contentTruncated = text.length > CONTENT_MAX_CHARS;
      } else if (text) {
        result.contentLimited = true;
      }
    }
    return { entry: result };
  }

  function listSources(ctx) {
    void ctx;
    const sources = fetcher.getSourcesMeta({ includeDisabled: false })
      .filter(source => source.enabled !== false)
      .map(source => ({
        id: source.id,
        name: source.name,
        category: source.category || null,
        siteUrl: source.siteUrl || null,
        description: source.description || '',
        labels: Array.isArray(source.labels) ? source.labels : [],
        entryCount: Number(source.entryCount) || 0,
        latestAt: iso(source.fetchedAt),
      }));
    return { sources };
  }

  function periodicalCall(fn) {
    if (!store.periodicals.isPublic) throw notFound('periodicals are not available');
    try {
      return fn();
    } catch (error) {
      const status = Number(error && error.statusCode);
      if (status === 400) throw invalid(error.message || 'invalid periodical request');
      if (status === 404) throw notFound('periodical issue not found');
      throw error;
    }
  }

  function issueUrl(issue, ctx) {
    return ctx.urls.site(`/periodicals/${encodeURIComponent(issue.cadence)}/${encodeURIComponent(issue.periodKey)}`);
  }

  function listPeriodicals(cadenceValue, query = {}, ctx) {
    const cadence = requiredEnum(cadenceValue, CADENCES, 'cadence');
    const limit = parseLimit(query.limit, { max: PERIODICAL_LIST_MAX, fallback: PERIODICAL_LIST_DEFAULT });
    const cursor = scalar(query.cursor, 'cursor');
    const result = periodicalCall(() => store.periodicals.listIssues({
      cadence,
      cursor: cursor || undefined,
      limit,
    }));
    return {
      issues: (result.issues || []).map(issue => ({
        cadence: issue.cadence,
        periodKey: issue.periodKey,
        volumeNo: issue.volumeNo ?? null,
        status: issue.status,
        periodStart: iso(issue.periodStartAt),
        periodEnd: iso(issue.periodEndAt),
        eventCount: Number(issue.eventCount) || 0,
        url: issueUrl(issue, ctx),
      })),
      nextCursor: result.nextCursor || null,
    };
  }

  function getPeriodical(cadenceValue, periodKeyValue, ctx) {
    const cadence = requiredEnum(cadenceValue, CADENCES, 'cadence');
    let periodKey = scalar(periodKeyValue, 'periodKey') || 'latest';
    if (periodKey === 'latest') {
      const latest = periodicalCall(() => store.periodicals.listIssues({ cadence, limit: 1 }));
      periodKey = latest.issues && latest.issues[0] ? latest.issues[0].periodKey : '';
      if (!periodKey) throw notFound('periodical issue not found');
    }
    const result = periodicalCall(() => store.periodicals.getIssue({ cadence, periodKey }));
    const { issue } = result;
    const themes = Array.isArray(result.themes) ? result.themes : [];
    const themeById = new Map(themes.map(theme => [theme.id, theme]));
    const evidence = Array.isArray(result.evidence) ? result.evidence : [];
    const events = (Array.isArray(result.events) ? result.events : []).map(event => ({
      id: event.id,
      title: event.title || '',
      summary: event.summary || '',
      theme: themeById.get(event.themeId) ? themeById.get(event.themeId).themeKey : null,
      whySelected: event.whySelected || '',
      importanceScore: Number.isFinite(Number(event.importanceScore)) ? Number(event.importanceScore) : null,
      effectiveAt: iso(event.effectiveAt),
      sources: evidence
        .filter(item => item.eventId === event.id)
        .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0))
        .map(item => ({
          entryId: item.entryId,
          sourceName: item.sourceName || '',
          title: item.entryTitle || '',
          titleZh: item.entryTitleZh || null,
          originalUrl: item.canonicalUrl || item.entryLink || null,
          url: ctx.urls.entry({ id: item.entryId, title: item.entryTitle, titleZh: item.entryTitleZh }),
        })),
    }));
    return {
      issue: {
        cadence: issue.cadence,
        periodKey: issue.periodKey,
        volumeNo: issue.volumeNo ?? null,
        status: issue.status,
        timezone: issue.timezone || null,
        periodStart: iso(issue.periodStartAt),
        periodEnd: iso(issue.periodEndAt),
        overview: issue.overview || '',
        url: issueUrl(issue, ctx),
      },
      themes: themes.map(theme => ({ key: theme.themeKey, title: theme.title || '', trendNote: theme.trendNote || '' })),
      events,
    };
  }

  function getMe(ctx, token) {
    const viewer = requireViewer(ctx);
    return {
      user: { id: viewer.id, displayName: viewer.displayName || '' },
      token: token ? { id: token.id, name: token.name, expiresAt: iso(token.expiresAt) } : null,
    };
  }

  function activityEntries(kind, query, ctx) {
    const viewer = requireViewer(ctx);
    const limit = parseLimit(query.limit, { max: PERSONAL_LIST_MAX, fallback: PERSONAL_LIST_DEFAULT });
    const rows = store.getUserEntryActivity(viewer.id, { kind, limit });
    const ids = rows.map(row => row.entryId);
    const entries = store.getEntriesForCache(ids);
    const assets = store.getEntryAssetSummaries(ids);
    const sources = new Map();
    return {
      entries: rows.map(row => {
        const entry = entries.get(row.entryId);
        if (!entry) return null;
        const projected = toEntry(entry, ctx, sources, assets[row.entryId]);
        if (kind === 'starred') return { ...projected, starredAt: iso(row.starredAt) };
        return { ...projected, readAt: iso(row.readAt), viewedAt: iso(row.viewedAt) };
      }).filter(Boolean),
    };
  }

  function listMyAnnotations(query = {}, ctx) {
    const viewer = requireViewer(ctx);
    const limit = parseLimit(query.limit, { max: PERSONAL_LIST_MAX, fallback: PERSONAL_LIST_DEFAULT });
    return {
      annotations: store.getUserAnnotations(viewer.id, { limit }).map(item => ({
        id: item.id,
        entryId: item.entryId,
        entry: entryLink(item.entryId, item.entry && item.entry.title, item.entry && item.entry.titleZh, ctx),
        surface: item.surface,
        quote: item.quote || '',
        note: item.body || '',
        createdAt: iso(item.createdAt),
        updatedAt: iso(item.updatedAt),
      })),
    };
  }

  function listMyAssets(query = {}, ctx) {
    const viewer = requireViewer(ctx);
    const type = requiredEnum(query.type, ASSET_TYPES, 'type');
    const limit = parseLimit(query.limit, { max: PERSONAL_LIST_MAX, fallback: PERSONAL_LIST_DEFAULT });
    const link = item => entryLink(item.entryId, item.entry && item.entry.title, item.entry && item.entry.titleZh, ctx);
    if (type === 'translation') {
      return {
        type,
        items: store.getUserTranslations(viewer.id, { limit }).map(item => ({
          id: item.id,
          entryId: item.entryId,
          entry: link(item),
          titleZh: item.titleZh || null,
          summaryZh: item.summaryZh || null,
          snippet: clip(normalizeText(item.contentSnippet), SNIPPET_MAX_CHARS),
          model: item.model || null,
          createdAt: iso(item.createdAt),
        })),
      };
    }
    if (type === 'onepage') {
      return {
        type,
        items: store.getUserOnepages(viewer.id, { limit, includePrivate: true }).map(item => ({
          ...toOnepage(item, { includeVisibility: true }),
          entryId: item.entryId,
          entry: link(item),
        })).filter(item => item.id),
      };
    }
    return {
      type,
      items: store.getUserChatMessages(viewer.id, { limit }).map(item => ({
        id: item.id,
        entryId: item.entryId,
        entry: link(item),
        role: item.role,
        content: item.content || '',
        model: item.model || null,
        createdAt: iso(item.createdAt),
      })),
    };
  }

  return {
    listEntries,
    getEntry,
    listSources,
    listPeriodicals,
    getPeriodical,
    getMe,
    listMyStarred: (query = {}, ctx) => activityEntries('starred', query, ctx),
    listMyHistory: (query = {}, ctx) => activityEntries('history', query, ctx),
    listMyAnnotations,
    listMyAssets,
  };
}

module.exports = {
  createPublicApi,
  htmlToText,
  CONTENT_MAX_CHARS,
  ENTRY_LIST_MAX,
  PERSONAL_LIST_MAX,
};
