const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const { resolveDataPaths } = require('../lib/data-paths');
const { createTempDataDir } = require('./helpers/temp-data-dir');
const { startTestServer, stopServer } = require('./helpers/test-server');

const dataDir = createTempDataDir('namoo-reader-public-api-');
process.env.NAMOO_READER_DATA_DIR = dataDir;
const store = require('../lib/store');
const { createOnepageModule } = require('../lib/onepage');

const ENTRY_KEYS = [
  'assets', 'author', 'discoveredAt', 'id', 'originalUrl', 'publishedAt', 'source',
  'summary', 'summaryZh', 'title', 'titleZh', 'url',
].sort();

let server;
let fixture;

function seed() {
  const now = Date.now();
  store.upsertEntries([
    {
      id: 'api-entry-translated',
      sourceId: 'openai',
      title: 'Reliable systems',
      link: 'https://example.com/reliable',
      author: 'Example Lab',
      published: new Date(now - 60 * 60 * 1000).toISOString(),
      publishedTs: now - 60 * 60 * 1000,
      summary: '<p>Reliability <b>summary</b>.</p>',
      content: '<h2>Reliable systems</h2><p>Original paragraph one.</p><p>Original paragraph two.</p>',
    },
    {
      id: 'api-entry-searchable',
      sourceId: 'anthropic',
      title: 'Agent orchestration notes',
      link: 'https://example.com/agent',
      published: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
      publishedTs: now - 2 * 60 * 60 * 1000,
      summary: 'Notes about agents.',
      content: '<p>Agent body.</p>',
    },
  ]);
  store.saveTranslation('api-entry-translated', {
    titleZh: '可靠的系统',
    summaryZh: '可靠性摘要',
    content: [
      { source: 'Original paragraph one.', target: '原文第一段的译文。' },
      { source: 'Original paragraph two.', target: '原文第二段的译文。' },
    ],
    model: 'fake-model',
    createdBy: 'system',
  });
  const document = store.insertArticleDocument({
    id: 'api-entry-translated-document',
    entryId: 'api-entry-translated',
    snapshotId: null,
    sourceComponents: [{ type: 'feed', contentHash: 'api-source-content' }],
    provenance: 'feed',
    rawStatus: 'unavailable',
    documentHash: 'api-document-hash',
    sourceHash: 'api-source-hash',
    extractorVersion: 'extractor-v1',
    sanitizerVersion: 'sanitizer-v1',
    segmenterVersion: 'segmenter-v1',
    title: 'Reliable systems',
    summary: 'Reliability summary.',
    normalizedHtml: '<p>Original paragraph one.</p><p>Original paragraph two.</p>',
    plainText: 'Original paragraph one.\nOriginal paragraph two.',
    ast: [
      { type: 'element', tag: 'p', children: [{ type: 'text', id: 's_one', role: 'paragraph', text: 'Original paragraph one.' }] },
      { type: 'element', tag: 'p', children: [{ type: 'text', id: 's_two', role: 'paragraph', text: 'Original paragraph two.' }] },
    ],
    resources: [],
    createdAt: now,
  });
  store.setCurrentArticleDocument('api-entry-translated', document.id);

  const owner = store.createUser({ email: 'api-owner@example.com', password: 'api-password-123', displayName: 'API Owner' });
  const other = store.createUser({ email: 'api-other@example.com', password: 'api-password-123', displayName: 'API Other' });
  const ownerToken = store.apiTokens.create(owner.id, { name: 'owner' }).secret;
  const otherToken = store.apiTokens.create(other.id, { name: 'other' }).secret;

  store.setUserEntryState(owner.id, 'api-entry-translated', { starred: true });
  store.setUserEntryState(owner.id, 'api-entry-searchable', { read: true, viewed: true });
  store.addAnnotation('api-entry-translated', {
    userId: owner.id,
    author: owner.displayName,
    quote: 'Original paragraph one.',
    body: 'owner-private-note',
  });
  return { owner, other, ownerToken, otherToken };
}

async function seedOnepages(owner) {
  const payload = () => ({
    schemaVersion: 1,
    title: '可靠系统速览',
    thesis: { text: '可靠性来自恢复能力。', segmentIds: ['s_one'] },
    keyPoints: [
      { title: '第一点', text: '原文第一段。', segmentIds: ['s_one'] },
      { title: '第二点', text: '原文第二段。', segmentIds: ['s_two'] },
      { title: '第三点', text: '两段合看。', segmentIds: ['s_one', 's_two'] },
    ],
    evidence: [
      { text: '证据一。', segmentIds: ['s_one'] },
      { text: '证据二。', segmentIds: ['s_two'] },
    ],
    framework: null,
    implications: [{ text: '启示。', segmentIds: ['s_two'] }],
    questions: ['问题？'],
  });
  const onepages = createOnepageModule({
    store,
    generatePayload: async () => ({ payload: payload(), provider: 'fake', model: 'fake-onepage' }),
  });
  const entry = store.getEntry('api-entry-translated');
  const published = await onepages.generateOnepage(entry, { viewer: owner });
  onepages.publishOnepage(published.onepage.id, { viewer: owner });
  const privateOne = await onepages.generateOnepage(entry, { viewer: owner, force: true });
  return { publishedId: published.onepage.id, privateId: privateOne.onepage.id };
}

function seedPeriodical() {
  const db = new DatabaseSync(resolveDataPaths().databaseFile);
  try {
    const start = Date.parse('2026-12-14T00:00:00.000+08:00');
    db.prepare(`
      INSERT INTO periodical_issues (
        id, cadence, period_key, volume_no, period_start_at, period_end_at,
        status, overview, selection_version, summary_version, created_at, updated_at
      ) VALUES ('periodical:daily:2026-12-14', 'daily', '2026-12-14', 7, ?, ?, 'open', 'Daily overview', 'importance-v1', 'fallback-v1', 1, 1)
    `).run(start, start + 24 * 60 * 60 * 1000);
  } finally {
    db.close();
  }
}

async function request(pathname, { token, cookie, headers = {}, ...options } = {}) {
  const response = await fetch(`${server.baseUrl}${pathname}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
  });
  const text = await response.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  return { response, text, body };
}

function mcp(message, { token, headers = {} } = {}) {
  return request('/mcp', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: typeof message === 'string' ? message : JSON.stringify(message),
  });
}

async function adminCookie() {
  const { response } = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'api-admin@example.com', password: 'admin-password-123' }),
  });
  assert.equal(response.status, 200);
  return String(response.headers.get('set-cookie') || '').split(';')[0];
}

test.before(async () => {
  fixture = seed();
  Object.assign(fixture, await seedOnepages(fixture.owner));
  seedPeriodical();
  server = await startTestServer(dataDir, {
    PERIODICALS_MODE: 'on',
    TRANSLATION_WORKER_DISABLED: '1',
    SITE_URL: 'https://reader.example',
    ADMIN_EMAIL: 'api-admin@example.com',
    ADMIN_PASSWORD: 'admin-password-123',
    COOKIE_SECURE: '0',
  });
});

test.after(async () => {
  await stopServer(server);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('anonymous entry list has a fixed shape, CORS and public caching, and ignores cookies', async () => {
  const anonymous = await request('/api/v1/entries');
  assert.equal(anonymous.response.status, 200, anonymous.text);
  assert.equal(anonymous.response.headers.get('access-control-allow-origin'), '*');
  assert.equal(anonymous.response.headers.get('cache-control'), 'public, max-age=60');
  assert.match(anonymous.response.headers.get('vary') || '', /Authorization/);
  const ids = anonymous.body.entries.map(entry => entry.id);
  assert.deepEqual(ids, ['api-entry-translated', 'api-entry-searchable']);
  const first = anonymous.body.entries[0];
  assert.deepEqual(Object.keys(first).sort(), ENTRY_KEYS);
  assert.equal(first.summary, 'Reliability summary.');
  assert.equal(first.titleZh, '可靠的系统');
  assert.deepEqual(first.source, { id: 'openai', name: 'OpenAI News', category: 'article' });
  assert.match(first.url, /\/articles\/.+--/);
  assert.deepEqual(first.assets, { translation: true, onepage: true });

  const cookie = await adminCookie();
  for (const path of ['/api/v1/entries', '/api/v1/entries/api-entry-translated', '/api/v1/sources']) {
    const plain = await request(path);
    const withCookie = await request(path, { cookie });
    assert.equal(withCookie.response.status, 200);
    assert.equal(withCookie.text, plain.text, `${path} must not vary with the session cookie`);
    assert.equal(withCookie.response.headers.get('set-cookie'), null);
  }
});

test('entry list validates filters and searches', async () => {
  const search = await request('/api/v1/entries?q=orchestration');
  assert.deepEqual(search.body.entries.map(entry => entry.id), ['api-entry-searchable']);
  const category = await request('/api/v1/entries?category=article&source=anthropic');
  assert.deepEqual(category.body.entries.map(entry => entry.id), ['api-entry-searchable']);
  const limited = await request('/api/v1/entries?limit=1');
  assert.equal(limited.body.entries.length, 1);
  for (const [query, status] of [
    ['q=a', 400], ['category=video', 400], ['limit=0', 400], ['limit=51', 400], ['limit=2.5', 400],
    ['source=missing-source', 404], ['q=one&q=two', 400],
  ]) {
    const result = await request(`/api/v1/entries?${query}`);
    assert.equal(result.response.status, status, query);
    assert.ok(result.body.error.code, query);
  }
  const unknown = await request('/api/v1/nope');
  assert.equal(unknown.response.status, 404);
  assert.equal(unknown.body.error.code, 'not_found');
});

test('anonymous article detail gives Chinese translation only; a token adds original text', async () => {
  const anonymous = await request('/api/v1/entries/api-entry-translated');
  assert.equal(anonymous.response.status, 200, anonymous.text);
  const entry = anonymous.body.entry;
  assert.equal(Object.hasOwn(entry, 'content'), false);
  assert.deepEqual(entry.translation.paragraphs, [{ target: '原文第一段的译文。' }, { target: '原文第二段的译文。' }]);
  assert.equal(anonymous.text.includes('Original paragraph one.'), false, 'anonymous responses never carry original paragraphs');
  assert.equal(entry.onepage.id, fixture.publishedId);
  assert.equal(entry.onepage.thesis, '可靠性来自恢复能力。');
  assert.equal(JSON.stringify(entry.onepage).includes('segmentIds'), false);

  const shortId = await request(`/api/v1/entries/${'api-entry-translated'.slice(0, 12)}`);
  assert.equal(shortId.body.entry.id, 'api-entry-translated');

  const authed = await request('/api/v1/entries/api-entry-translated', { token: fixture.ownerToken });
  assert.equal(authed.response.headers.get('cache-control'), 'private, no-store');
  assert.equal(authed.body.entry.content, 'Reliable systems\n\nOriginal paragraph one.\n\nOriginal paragraph two.');
  assert.equal(authed.body.entry.contentTruncated, false);
  assert.equal(authed.body.entry.contentLimited, false);
  assert.deepEqual(authed.body.entry.translation.paragraphs[0], { source: 'Original paragraph one.', target: '原文第一段的译文。' });
  assert.equal(authed.body.entry.onepage.id, fixture.publishedId, 'detail never exposes private onepages');

  const missing = await request('/api/v1/entries/does-not-exist');
  assert.equal(missing.response.status, 404);
});

test('tokens are required for personal endpoints and only read the owner\'s data', async () => {
  const noToken = await request('/api/v1/me');
  assert.equal(noToken.response.status, 401);
  assert.equal(noToken.body.error.code, 'token_required');
  const badToken = await request('/api/v1/entries', { token: 'nmr_not-a-real-token' });
  assert.equal(badToken.response.status, 401);
  assert.equal(badToken.body.error.code, 'invalid_token');

  const me = await request('/api/v1/me', { token: fixture.ownerToken });
  assert.equal(me.body.user.id, fixture.owner.id);
  assert.equal(me.body.token.name, 'owner');

  const starred = await request('/api/v1/me/starred', { token: fixture.ownerToken });
  assert.deepEqual(starred.body.entries.map(entry => entry.id), ['api-entry-translated']);
  assert.ok(starred.body.entries[0].starredAt);
  const history = await request('/api/v1/me/history', { token: fixture.ownerToken });
  assert.deepEqual(history.body.entries.map(entry => entry.id), ['api-entry-searchable']);
  assert.ok(history.body.entries[0].readAt && history.body.entries[0].viewedAt);
  const annotations = await request('/api/v1/me/annotations', { token: fixture.ownerToken });
  assert.equal(annotations.body.annotations[0].note, 'owner-private-note');
  const onepages = await request('/api/v1/me/assets?type=onepage', { token: fixture.ownerToken });
  assert.deepEqual(onepages.body.items.map(item => [item.id, item.visibility]).sort(), [
    [fixture.privateId, 'private'],
    [fixture.publishedId, 'public'],
  ].sort());
  const missingType = await request('/api/v1/me/assets', { token: fixture.ownerToken });
  assert.equal(missingType.response.status, 400);

  for (const path of ['/api/v1/me/starred', '/api/v1/me/history', '/api/v1/me/annotations', '/api/v1/me/assets?type=onepage']) {
    const result = await request(path, { token: fixture.otherToken });
    assert.equal(result.response.status, 200);
    assert.equal(result.text.includes('owner-private-note'), false);
    assert.equal(result.text.includes(fixture.privateId), false);
    assert.deepEqual(result.body.entries || result.body.annotations || result.body.items, []);
  }

  const cookieRoute = await request('/api/me/api-tokens', { token: fixture.ownerToken });
  assert.equal(cookieRoute.response.status, 401, 'tokens never authenticate cookie routes');
});

test('periodicals are exposed through the v1 projection', async () => {
  const list = await request('/api/v1/periodicals/daily');
  assert.equal(list.response.status, 200, list.text);
  assert.deepEqual(list.body.issues.map(issue => issue.periodKey), ['2026-12-14']);
  assert.match(list.body.issues[0].url, /\/periodicals\/daily\/2026-12-14$/);
  const badCadence = await request('/api/v1/periodicals/hourly');
  assert.equal(badCadence.response.status, 400);
  const badKey = await request('/api/v1/periodicals/daily/2026-13-40');
  assert.equal(badKey.response.status, 400);
  const missing = await request('/api/v1/periodicals/weekly/latest');
  assert.equal(missing.response.status, 404);
  const latest = await request('/api/v1/periodicals/daily/latest');
  assert.equal(latest.response.status, 200, latest.text);
  assert.equal(latest.body.issue.periodKey, '2026-12-14');
  assert.equal(latest.body.issue.overview, 'Daily overview');
  assert.deepEqual(Object.keys(latest.body).sort(), ['events', 'issue', 'themes']);
});

test('an exhausted full-text quota keeps the detail but withholds content', () => {
  const { createPublicApi } = require('../lib/public-api');
  const entry = { id: 'quota-entry', sourceId: 'openai', title: 'Quota', content: '<p>Body</p>', createdAt: 1 };
  const api = createPublicApi({
    fetcher: { getEntryById: () => entry, getEntryByIdPrefix: () => null, getSourceById: () => null },
    store: {},
    onepages: { getLatestOnepage: () => null },
    listEntries: () => [],
    readTranslation: () => null,
    consumeContentQuota: () => false,
  });
  const ctx = { viewer: { id: 'u1' }, urls: { site: p => p, entry: e => `/articles/${e.id}` } };
  const { entry: detail } = api.getEntry('quota-entry', ctx);
  assert.equal(detail.content, null);
  assert.equal(detail.contentLimited, true);
  assert.equal(detail.contentTruncated, false);
});

test('MCP endpoint negotiates, lists tools by token and calls them', async () => {
  const init = await mcp(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { headers: { Origin: 'https://another-site.example', 'Sec-Fetch-Site': 'cross-site' } },
  );
  assert.equal(init.response.status, 200, init.text);
  assert.equal(init.response.headers.get('access-control-allow-origin'), '*');
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.body.result.capabilities, { tools: { listChanged: false } });
  const future = await mcp({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } });
  assert.equal(future.body.result.protocolVersion, '2025-11-25');

  const notification = await mcp({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notification.response.status, 202);
  assert.equal(notification.text, '');

  const anonymousTools = await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
  assert.deepEqual(anonymousTools.body.result.tools.map(tool => tool.name), [
    'namoo_latest', 'namoo_search', 'namoo_get_article', 'namoo_get_periodical', 'namoo_list_sources',
  ]);
  assert.ok(anonymousTools.body.result.tools.every(tool => tool.annotations.readOnlyHint === true));
  const tokenTools = await mcp({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, { token: fixture.ownerToken });
  assert.equal(tokenTools.body.result.tools.length, 9);

  const article = await mcp({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'namoo_get_article', arguments: { id: 'api-entry-translated' } } });
  const articleData = JSON.parse(article.body.result.content[0].text);
  assert.equal(articleData.entry.id, 'api-entry-translated');
  assert.equal(Object.hasOwn(articleData.entry, 'content'), false);

  const search = await mcp({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'namoo_search', arguments: { query: 'orchestration' } } });
  assert.deepEqual(JSON.parse(search.body.result.content[0].text).entries.map(entry => entry.id), ['api-entry-searchable']);

  const starredAnon = await mcp({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'namoo_my_starred', arguments: {} } });
  assert.equal(starredAnon.body.result.isError, true);
  const starred = await mcp({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'namoo_my_starred', arguments: {} } }, { token: fixture.ownerToken });
  assert.deepEqual(JSON.parse(starred.body.result.content[0].text).entries.map(entry => entry.id), ['api-entry-translated']);

  const badArgs = await mcp({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'namoo_search', arguments: { query: 'x' } } });
  assert.equal(badArgs.body.result.isError, true);
  const unknownTool = await mcp({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'nope' } });
  assert.equal(unknownTool.body.error.code, -32602);
  const unknownMethod = await mcp({ jsonrpc: '2.0', id: 11, method: 'resources/list' });
  assert.equal(unknownMethod.body.error.code, -32601);
  const batch = await mcp([{ jsonrpc: '2.0', id: 12, method: 'ping' }]);
  assert.equal(batch.response.status, 400);
  assert.equal(batch.body.error.code, -32600);
  const parse = await mcp('{not json');
  assert.equal(parse.response.status, 400);
  assert.equal(parse.body.error.code, -32700);
  const badVersion = await mcp({ jsonrpc: '2.0', id: 13, method: 'ping' }, { headers: { 'MCP-Protocol-Version': '1999-01-01' } });
  assert.equal(badVersion.response.status, 400);
  const badToken = await mcp({ jsonrpc: '2.0', id: 14, method: 'tools/list' }, { token: 'nmr_invalid' });
  assert.equal(badToken.response.status, 401);
  assert.equal(badToken.body.id, 14);

  const get = await request('/mcp');
  assert.equal(get.response.status, 405);
  const preflight = await request('/mcp', { method: 'OPTIONS', headers: { Origin: 'https://another-site.example', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(preflight.response.status, 204);
  assert.match(preflight.response.headers.get('access-control-allow-headers'), /Authorization/);
});

test('developer pages, skill, OpenAPI and llms.txt are published', async () => {
  for (const [path, lang, alternate] of [['/developers', 'zh-CN', '/en/developers'], ['/en/developers', 'en', '/developers']]) {
    const page = await request(path);
    assert.equal(page.response.status, 200);
    assert.match(page.text, new RegExp(`<html lang="${lang}">`));
    assert.ok(page.text.includes(`href="${alternate}"`));
    assert.ok(page.text.includes('id="terms"'));
    assert.ok(page.text.includes('github.com/nardinmarcus/rssreader/issues'));
  }
  const injected = await request('/developers', { headers: { Host: 'evil"><script>x</script>' } });
  assert.equal(injected.text.includes('<script>x</script>'), false);

  const skill = await request('/skills/namoo-reader/SKILL.md');
  assert.equal(skill.response.status, 200);
  assert.match(skill.text, /^---\nname: namoo-reader\n/);
  assert.equal(skill.response.headers.get('access-control-allow-origin'), '*');
  assert.ok(skill.text.includes('Base URL: `https://reader.example/api/v1`'));
  assert.ok(skill.text.includes('Namoo Reader (reader.example)'));
  assert.equal(skill.text.includes('rss.namooca.com'), false);
  const openapi = await request('/openapi.json');
  assert.equal(openapi.response.status, 200);
  assert.equal(openapi.response.headers.get('access-control-allow-origin'), '*');
  assert.equal(openapi.body.openapi, '3.1.0');
  assert.deepEqual(openapi.body.servers, [{ url: 'https://reader.example/api/v1' }]);
  assert.equal(JSON.stringify(openapi.body).includes('rss.namooca.com'), false);
  for (const path of ['/entries', '/entries/{id}', '/sources', '/periodicals/{cadence}', '/periodicals/{cadence}/{periodKey}', '/me', '/me/starred', '/me/history', '/me/annotations', '/me/assets']) {
    assert.ok(openapi.body.paths[path], path);
  }
  const llms = await request('/llms.txt');
  assert.ok(llms.text.includes('/mcp'));
  assert.ok(llms.text.includes('/developers#terms'));
  const sitemap = await request('/sitemap.xml');
  assert.ok(sitemap.text.includes('/en/developers'));
});

test('AgentReady: shell pages carry the answer in their initial HTML and advertise discovery files', async () => {
  const home = await request('/');
  assert.equal(home.response.status, 200);
  const snapshot = home.text.slice(home.text.indexOf('<main id="agent-snapshot"'), home.text.indexOf('</main>') + 7);
  assert.ok(snapshot.length > 100, 'homepage embeds a server-rendered snapshot');
  assert.ok(home.text.indexOf('<main id="agent-snapshot"') < home.text.indexOf('<div id="app">'));
  assert.match(snapshot, /<h1>Namoo Reader<\/h1>/);
  assert.match(snapshot, /可靠的系统/, 'latest articles are visible text');
  assert.match(snapshot, /href="http:\/\/127\.0\.0\.1:\d+\/articles\/[^"]+--api-entry-tr"/);
  for (const href of ['/developers', '/llms.txt', '/openapi.json', '/.well-known/ai-catalog.json', '/developers#terms']) {
    assert.ok(snapshot.includes(`href="${href}"`), href);
  }
  assert.match(snapshot, /免费/, 'pricing is published as text');
  assert.match(snapshot, /Daily overview/, 'the latest digest is summarized');
  const link = home.response.headers.get('link');
  for (const target of ['</index.md>; rel="alternate"; type="text/markdown"', '</llms.txt>', '</openapi.json>; rel="service-desc"', '</.well-known/ai-catalog.json>; rel="ai-catalog"']) {
    assert.ok(link.includes(target), target);
  }
  assert.match(home.text, /<link rel="alternate" type="text\/markdown" title="Markdown" href="\/index\.md" \/>/);
  assert.match(home.text, /<link rel="ai-catalog" type="application\/ai-catalog\+json"/);
  assert.match(home.response.headers.get('vary') || '', /Accept/);

  const markdown = await request('/', { headers: { Accept: 'text/markdown, text/html;q=0.9' } });
  assert.match(markdown.response.headers.get('content-type'), /^text\/markdown/);
  assert.match(markdown.text, /^# Namoo Reader\n/);
  assert.match(markdown.text, /\[可靠的系统\]\(<http:\/\/127\.0\.0\.1:\d+\/articles\//);
  assert.match(markdown.text, /\[开发者文档\]\(<http:\/\/127\.0\.0\.1:\d+\/developers>\)/);
  const browser = await request('/', { headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } });
  assert.match(browser.response.headers.get('content-type'), /^text\/html/);
  const mirror = await request('/index.md');
  assert.match(mirror.response.headers.get('content-type'), /^text\/markdown/);
  assert.equal(mirror.text, markdown.text);

  const detail = await request('/api/v1/entries/api-entry-translated');
  const articlePath = new URL(detail.body.entry.url).pathname;
  const article = await request(articlePath);
  assert.equal(article.response.status, 200);
  const articleSnapshot = article.text.slice(article.text.indexOf('<main id="agent-snapshot"'), article.text.indexOf('</main>') + 7);
  assert.match(articleSnapshot, /<article>\n<h1>可靠的系统<\/h1>/);
  assert.match(articleSnapshot, /原文第一段的译文。/, 'the public translation is in the initial HTML');
  assert.match(articleSnapshot, /可靠性来自恢复能力。/, 'the published Onepage is in the initial HTML');
  assert.match(articleSnapshot, /href="https:\/\/example\.com\/reliable"/);
  assert.equal(article.text.includes('Original paragraph one.'), false, 'the snapshot keeps the token boundary on original text');
  assert.ok(article.response.headers.get('link').includes(`<${articlePath}.md>; rel="alternate"; type="text/markdown"`));
  const articleMarkdown = await request(`${articlePath}.md`);
  assert.equal(articleMarkdown.response.status, 200);
  assert.match(articleMarkdown.text, /^# 可靠的系统\n/);
  assert.match(articleMarkdown.text, /## 中文翻译\n/);
  assert.equal(articleMarkdown.text.includes('Original paragraph one.'), false);
  const renamed = await request(articlePath.replace(/\/articles\/[^/]+--/, '/articles/old-title--') + '.md', { redirect: 'manual' });
  assert.equal(renamed.response.status, 301);
  assert.equal(new URL(renamed.response.headers.get('location')).pathname, `${articlePath}.md`);
  assert.equal((await request('/articles/missing--000000000000.md')).response.status, 404);

  const issue = await request('/periodicals/daily/2026-12-14');
  assert.equal(issue.response.status, 200);
  assert.match(issue.text, /<h1>Namoo 日报 2026-12-14 · 第 7 期<\/h1>/);
  assert.match(issue.text, /<p>Daily overview<\/p>/);
  const issueMarkdown = await request('/periodicals/daily/2026-12-14.md');
  assert.match(issueMarkdown.text, /^# Namoo 日报 2026-12-14 · 第 7 期\n\nDaily overview\n/);
  const missingIssue = await request('/periodicals/daily/2020-01-01');
  assert.equal(missingIssue.response.status, 404);
  assert.match(missingIssue.text, /id="app"/);

  const directory = await request('/assets');
  assert.match(directory.text, /<main id="agent-snapshot"[^>]*>\n<div>\n<h1>公开资产/);
});

test('AgentReady: AI Catalog, MCP server card, robots.txt, llms.txt and developer docs', async () => {
  const catalog = await request('/.well-known/ai-catalog.json');
  assert.equal(catalog.response.status, 200);
  assert.match(catalog.response.headers.get('content-type'), /^application\/ai-catalog\+json/);
  assert.equal(catalog.response.headers.get('access-control-allow-origin'), '*');
  assert.equal(catalog.body.specVersion, '1.0');
  const cardEntry = catalog.body.entries.find(entry => entry.type === 'application/mcp-server-card+json');
  assert.match(cardEntry.identifier, /^urn:air:127\.0\.0\.1:namoo-reader:mcp$/);
  for (const entry of catalog.body.entries) {
    assert.ok(entry.identifier && entry.type && entry.url, JSON.stringify(entry));
    const target = await request(new URL(entry.url).pathname);
    assert.equal(target.response.status, 200, entry.url);
  }

  const card = await request(new URL(cardEntry.url).pathname);
  assert.match(card.response.headers.get('content-type'), /^application\/mcp-server-card\+json/);
  assert.equal(card.body.$schema, 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json');
  assert.match(card.body.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  assert.ok(card.body.description.length <= 100);
  assert.equal(new URL(card.body.remotes[0].url).pathname, '/mcp');
  assert.deepEqual(card.body.remotes[0].supportedProtocolVersions, ['2025-11-25', '2025-06-18', '2025-03-26']);
  assert.equal(JSON.stringify(card.body).includes('nmr_'), true, 'only the token prefix is described');
  assert.ok(card.response.headers.get('etag'));
  assert.equal(card.response.headers.get('cache-control'), 'public, max-age=3600');

  const robots = await request('/robots.txt');
  assert.match(robots.text, /^User-agent: \*\nAllow: \/\n/);
  assert.equal((robots.text.match(/User-agent:/g) || []).length, 1, 'one wildcard rule for every agent');
  assert.match(robots.text, /Sitemap: http:\/\/127\.0\.0\.1:\d+\/sitemap\.xml/);

  const llms = await request('/llms.txt');
  assert.match(llms.text, /^# Namoo Reader\n\n> /);
  assert.match(llms.text, /^- \[OpenAPI\]\(http:\/\/127\.0\.0\.1:\d+\/openapi\.json\): /m);
  assert.match(llms.text, /^- \[AI Catalog\]\(/m);

  const docs = await request('/developers');
  assert.match(docs.text, /<code class="language-bash">claude mcp add/);
  assert.match(docs.text, /<code class="language-text">/);
  assert.match(docs.text, /费用与限流/);
  assert.match(docs.text, /<link rel="ai-catalog"/);
  assert.ok(docs.response.headers.get('link').includes('</llms.txt>'));
});

// Runs last: it exhausts the anonymous budgets for 127.0.0.1.
test('anonymous search and overall budgets are rate limited; tokens use their own budget', async () => {
  async function untilLimited(makeRequest, attempts) {
    for (let index = 0; index < attempts; index += 1) {
      const result = await makeRequest(index);
      if (result.response.status === 429) return result;
      assert.notEqual(result.response.status, 500, result.text);
    }
    return null;
  }
  const searchLimited = await untilLimited(index => request(`/api/v1/entries?q=agent${index}`), 25);
  assert.ok(searchLimited, 'expected the 20-per-minute search budget to run out');
  assert.equal(searchLimited.body.error.code, 'rate_limited');
  assert.ok(Number(searchLimited.response.headers.get('retry-after')) >= 1);
  const plainAfterSearch = await request('/api/v1/sources');
  assert.equal(plainAfterSearch.response.status, 200, 'non-search requests keep the remaining budget');

  const overallLimited = await untilLimited(() => request('/api/v1/sources'), 70);
  assert.ok(overallLimited, 'expected the 60-per-minute anonymous budget to run out');
  const mcpLimited = await mcp({ jsonrpc: '2.0', id: 99, method: 'ping' });
  assert.equal(mcpLimited.response.status, 429, 'REST and MCP share the anonymous budget');
  assert.equal(mcpLimited.body.id, 99);

  const withToken = await request('/api/v1/entries', { token: fixture.ownerToken });
  assert.equal(withToken.response.status, 200);
});
