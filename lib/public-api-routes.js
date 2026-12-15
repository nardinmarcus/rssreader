// HTTP wiring for the public read API (/api/v1), the remote MCP endpoint (/mcp)
// and the developer pages. Both API surfaces ignore the browser session cookie
// and accept only an explicit personal API token.

const express = require('express');
const { createPublicApi } = require('./public-api');
const { createMcpEndpoint, SUPPORTED_PROTOCOL_VERSIONS } = require('./mcp-endpoint');
const { renderDeveloperPage } = require('./developer-page');

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const ANON_PER_MINUTE = 60;
const ANON_SEARCH_PER_MINUTE = 20;
const TOKEN_PER_MINUTE = 120;
const CONTENT_PER_DAY = 1000;
const MAX_BUCKETS = 4096;

function createWindowCounter({ windowMs, max }) {
  const buckets = new Map();
  return function consume(key) {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.startedAt >= windowMs) {
      if (!bucket && buckets.size >= MAX_BUCKETS) buckets.delete(buckets.keys().next().value);
      bucket = { startedAt: now, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count <= max) return { ok: true };
    return { ok: false, retryAfter: Math.max(1, Math.ceil((bucket.startedAt + windowMs - now) / 1000)) };
  };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
}

function requestRpcId(req) {
  const body = req.body;
  return body && typeof body === 'object' && !Array.isArray(body) && Object.hasOwn(body, 'id') ? body.id : null;
}

function mountPublicApi(app, {
  store,
  fetcher,
  onepages,
  listEntries,
  readTranslation,
  publicUrl,
  entryPublicUrl,
}) {
  const anonCounter = createWindowCounter({ windowMs: MINUTE_MS, max: ANON_PER_MINUTE });
  const searchCounter = createWindowCounter({ windowMs: MINUTE_MS, max: ANON_SEARCH_PER_MINUTE });
  const tokenCounter = createWindowCounter({ windowMs: MINUTE_MS, max: TOKEN_PER_MINUTE });
  const contentCounter = createWindowCounter({ windowMs: DAY_MS, max: CONTENT_PER_DAY });

  const api = createPublicApi({
    fetcher,
    store,
    onepages,
    listEntries,
    readTranslation,
    consumeContentQuota: userId => contentCounter(`user:${userId}`).ok,
  });
  const mcp = createMcpEndpoint({ api });

  function context(req) {
    return {
      viewer: req.apiViewer || null,
      urls: {
        site: target => publicUrl(req, target),
        entry: entry => entryPublicUrl(req, entry),
      },
    };
  }

  function sendRestError(res, status, code, message) {
    return res.status(status).json({ error: { code, message } });
  }

  function cors(req, res, next) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID');
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.vary('Authorization');
    if (req.method === 'OPTIONS') return res.status(204).end();
    return next();
  }

  function authenticate({ rpc }) {
    return (req, res, next) => {
      // These surfaces never act on the browser session.
      req.user = null;
      req.apiViewer = null;
      req.apiToken = null;
      const header = String(req.get('authorization') || '').trim();
      if (!header) return next();
      const match = header.match(/^Bearer\s+(\S+)$/i);
      const principal = match ? store.getApiTokenPrincipal(match[1]) : null;
      if (!principal) {
        res.setHeader('WWW-Authenticate', 'Bearer realm="namoo-reader", error="invalid_token"');
        const message = 'Invalid, expired or revoked API token';
        if (rpc) return res.status(401).json(rpcError(requestRpcId(req), -32001, message));
        return sendRestError(res, 401, 'invalid_token', message);
      }
      req.apiViewer = principal.user;
      req.apiToken = principal.token;
      return next();
    };
  }

  function rateLimit({ rpc, isSearch }) {
    return (req, res, next) => {
      const reject = retryAfter => {
        res.setHeader('Retry-After', String(retryAfter));
        const message = 'Rate limit exceeded; retry after the Retry-After interval';
        if (rpc) return res.status(429).json(rpcError(requestRpcId(req), -32029, message));
        return sendRestError(res, 429, 'rate_limited', message);
      };
      if (req.apiViewer) {
        const result = tokenCounter(`user:${req.apiViewer.id}`);
        return result.ok ? next() : reject(result.retryAfter);
      }
      const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
      const result = anonCounter(`ip:${ip}`);
      if (!result.ok) return reject(result.retryAfter);
      if (isSearch(req)) {
        const search = searchCounter(`ip:${ip}`);
        if (!search.ok) return reject(search.retryAfter);
      }
      return next();
    };
  }

  // REST /api/v1
  const router = express.Router();
  router.use(cors);
  router.use(authenticate({ rpc: false }));
  router.use(rateLimit({
    rpc: false,
    isSearch: req => req.method === 'GET' && req.path === '/entries' && Boolean(String(req.query.q || '').trim()),
  }));

  function handle(run) {
    return (req, res) => {
      try {
        const data = run(req, context(req));
        res.setHeader('Cache-Control', req.apiViewer ? 'private, no-store' : 'public, max-age=60');
        return res.json(data);
      } catch (error) {
        if (error && error.apiCode) return sendRestError(res, error.statusCode, error.apiCode, error.message);
        console.error('public api request failed', error);
        return sendRestError(res, 500, 'internal_error', 'Internal error');
      }
    };
  }

  router.get('/', handle(req => ({
    name: 'Namoo Reader API',
    version: 'v1',
    docs: publicUrl(req, '/developers'),
    openapi: publicUrl(req, '/openapi.json'),
    mcp: publicUrl(req, '/mcp'),
    skill: publicUrl(req, '/skills/namoo-reader/SKILL.md'),
    terms: publicUrl(req, '/developers#terms'),
  })));
  router.get('/entries', handle((req, ctx) => api.listEntries(req.query, ctx)));
  router.get('/entries/:id', handle((req, ctx) => api.getEntry(req.params.id, ctx)));
  router.get('/sources', handle((req, ctx) => api.listSources(ctx)));
  router.get('/periodicals/:cadence', handle((req, ctx) => api.listPeriodicals(req.params.cadence, req.query, ctx)));
  router.get('/periodicals/:cadence/:periodKey', handle((req, ctx) => (
    api.getPeriodical(req.params.cadence, req.params.periodKey, ctx)
  )));
  router.get('/me', handle((req, ctx) => api.getMe(ctx, req.apiToken)));
  router.get('/me/starred', handle((req, ctx) => api.listMyStarred(req.query, ctx)));
  router.get('/me/history', handle((req, ctx) => api.listMyHistory(req.query, ctx)));
  router.get('/me/annotations', handle((req, ctx) => api.listMyAnnotations(req.query, ctx)));
  router.get('/me/assets', handle((req, ctx) => api.listMyAssets(req.query, ctx)));
  router.all('*', (req, res) => sendRestError(res, 404, 'not_found', 'Unknown endpoint; see /openapi.json'));
  app.use('/api/v1', router);

  // Remote MCP
  app.options('/mcp', cors);
  app.post('/mcp',
    cors,
    (req, res, next) => {
      const version = String(req.get('mcp-protocol-version') || '').trim();
      if (version && !SUPPORTED_PROTOCOL_VERSIONS.includes(version)) {
        return res.status(400).json(rpcError(requestRpcId(req), -32600, `Unsupported MCP-Protocol-Version: ${version}`));
      }
      return next();
    },
    authenticate({ rpc: true }),
    rateLimit({ rpc: true, isSearch: req => mcp.isSearchCall(req.body) }),
    (req, res) => {
      let result;
      try {
        result = mcp.handle(req.body, context(req));
      } catch (error) {
        console.error('mcp request failed', error);
        result = { status: 500, body: rpcError(requestRpcId(req), -32603, 'Internal error') };
      }
      res.setHeader('Cache-Control', 'no-store');
      if (result.body === null) return res.status(202).end();
      return res.status(result.status).json(result.body);
    });
  app.all('/mcp', cors, (req, res) => {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json(rpcError(null, -32000, 'Method not allowed; send JSON-RPC messages with POST'));
  });

  // Developer pages
  for (const [routePath, lang] of [['/developers', 'zh'], ['/en/developers', 'en']]) {
    app.get(routePath, (req, res) => {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.type('html').send(renderDeveloperPage({ lang, siteUrl: publicUrl(req, '') }));
    });
  }

  return { api, mcp };
}

module.exports = {
  mountPublicApi,
  ANON_PER_MINUTE,
  ANON_SEARCH_PER_MINUTE,
  TOKEN_PER_MINUTE,
  CONTENT_PER_DAY,
};
