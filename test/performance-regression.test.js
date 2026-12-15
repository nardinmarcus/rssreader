const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const crypto = require('crypto');
const { EventEmitter } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const vm = require('node:vm');
const { startTestServer, stopServer } = require('./helpers/test-server');
const { createTempDataDir } = require('./helpers/temp-data-dir');

const dataDir = createTempDataDir('namoo-reader-performance-');
process.env.NAMOO_READER_DATA_DIR = dataDir;
const store = require('../lib/store');
const fetcher = require('../lib/fetcher');
const projectDir = path.join(__dirname, '..');

test('versioned frontend asset URLs match the shipped content hashes', () => {
  const html = fs.readFileSync(path.join(projectDir, 'public', 'index.html'), 'utf8');
  const assets = [
    ['app.js', /<script src="\/app\.js\?v=([^"]+)"/],
    ['lucide-icons.js', /<script src="\/lucide-icons\.js\?v=([^"]+)"/],
    ['styles.css', /<link rel="stylesheet" href="\/styles\.css\?v=([^"]+)"/],
  ];

  for (const [filename, pattern] of assets) {
    const content = fs.readFileSync(path.join(projectDir, 'public', filename));
    const version = html.match(pattern);
    assert.ok(version, `index.html must load a versioned ${filename}`);
    assert.equal(version[1], crypto.createHash('sha256').update(content).digest('hex').slice(0, 12));
  }
});

test('application shell does not download the unavailable Persona widget', () => {
  const html = fs.readFileSync(path.join(projectDir, 'public', 'index.html'), 'utf8');

  assert.doesNotMatch(html, /\/vendor\/persona\/widget\.css/);
  assert.doesNotMatch(html, /\/vendor\/persona\/index\.global\.js/);
});

test('startup renders cached entries while refresh polling stays status-only', () => {
  const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
  const init = app.match(/\/\* ---------- Init ---------- \*\/[\s\S]+?\n\}\)\(\);/)[0];
  const refreshLoop = init.match(/if \(data\.refreshing[^]*?\n\s*\}/)[0];
  const postInitialRender = init.slice(init.indexOf('await openEntryFromUrl({ entriesLoaded: true });'));

  assert.match(
    init,
    /renderAgent\(\);\s*if \(isPeriodicalWorkspacePath\(\)\) \{\s*renderSidebar\(\);\s*\} else \{\s*await openEntryFromUrl\(\{ entriesLoaded: true \}\);\s*\}/,
  );
  assert.match(refreshLoop, /const d = await loadSources\(\);/);
  assert.match(refreshLoop, /if \(!d\.refreshing\) \{\s*await reload\(\{ keepReader: true, clearUrl: false \}\);\s*break;\s*\}/);
  assert.doesNotMatch(postInitialRender, /loadEntries\(\)|renderList\(\)|renderSidebar\(\)|updateListTitle\(\)/);
  assert.doesNotMatch(init, /state\.entries\.length === 0/);
});

test('sidebar category changes paint a local preview before exact API revalidation', () => {
  const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
  const helperStart = app.indexOf('function entriesForSidebarCategory(');
  const helperEnd = app.indexOf('\nfunction ', helperStart + 1);
  assert.notEqual(helperStart, -1, 'expected entriesForSidebarCategory()');
  assert.notEqual(helperEnd, -1, 'expected the next helper after entriesForSidebarCategory()');

  const context = {
    result: null,
    entries: [
      { id: 'article-1', sourceId: 'source-article' },
      { id: 'news-1', sourceId: 'source-news' },
      { id: 'article-2', sourceId: 'source-article' },
      { id: 'unknown-1', sourceId: 'missing-source' },
    ],
    sources: [
      { id: 'source-article', category: 'article' },
      { id: 'source-news', category: 'news' },
    ],
  };
  vm.runInNewContext(`${app.slice(helperStart, helperEnd)}\nresult = {
    all: entriesForSidebarCategory(entries, sources, 'all'),
    article: entriesForSidebarCategory(entries, sources, 'article'),
    news: entriesForSidebarCategory(entries, sources, 'news'),
  };`, context);
  const result = JSON.parse(JSON.stringify(context.result));
  assert.deepEqual(result.all.map(entry => entry.id), ['article-1', 'news-1', 'article-2', 'unknown-1']);
  assert.deepEqual(result.article.map(entry => entry.id), ['article-1', 'article-2']);
  assert.deepEqual(result.news.map(entry => entry.id), ['news-1']);

  const loadEntries = app.slice(
    app.indexOf('async function loadEntries('),
    app.indexOf('async function loadMoreEntries('),
  );
  assert.match(app, /const categoryEntryCache = new Map\(\);/);
  assert.match(loadEntries, /const requestSequence = \+\+entryListRequestSequence;/);
  assert.match(loadEntries, /requestSequence !== entryListRequestSequence/);
  assert.ok(
    loadEntries.indexOf('requestSequence !== entryListRequestSequence')
      < loadEntries.indexOf('categoryEntryCache.set(categoryCacheKey, entries)'),
    'a superseded response must be rejected before it can update the preview cache',
  );

  const selectCategory = app.slice(
    app.indexOf('async function selectCategory('),
    app.indexOf('function selectView('),
  );
  const previewIndex = selectCategory.indexOf('renderSidebarCategoryPreview(');
  const reloadIndex = selectCategory.indexOf('const loading = reload()');
  assert.ok(previewIndex >= 0, 'category selection must render its cached or derived preview');
  assert.ok(reloadIndex > previewIndex, 'exact API revalidation must happen after the preview is painted');
});

test('YouTube podcast players are hydrated from validated ids without weakening sanitization', () => {
  const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
  const styles = fs.readFileSync(path.join(projectDir, 'public', 'styles.css'), 'utf8');

  assert.match(app, /function hydrateYouTubePodcastPlayers\(root\)/);
  assert.match(app, /\^\[A-Za-z0-9_-\]\{11\}\$/);
  assert.match(app, /https:\/\/www\.youtube-nocookie\.com\/embed\/\$\{videoId\}/);
  assert.match(app, /hydrateYouTubePodcastPlayers\(readerContent\)/);
  assert.match(app, /FORBID_TAGS: \[[^\]]*'iframe'/);
  assert.match(styles, /\.youtube-podcast-player iframe\s*\{[\s\S]*?aspect-ratio:\s*16\s*\/\s*9/);
});

function startServer() {
  return startTestServer(dataDir, {
    SOURCE_INTERACTION_REFRESH_COOLDOWN_MS: String(Number.MAX_SAFE_INTEGER),
  });
}

test('entry lists use a slim database projection while detail keeps bounded content', { timeout: 30000 }, async () => {
  const content = `<p>${'x'.repeat(600000)}</p>`;
  store.upsertEntries([{
    id: 'performance-entry',
    sourceId: 'openai',
    title: 'Performance entry',
    link: 'https://example.com/performance-entry',
    published: '2026-07-13T00:00:00.000Z',
    publishedTs: Date.parse('2026-07-13T00:00:00.000Z'),
    summary: 'Small list summary',
    content,
  }]);

  const slim = store.getEntriesBySourceIds(['openai'], { limit: 10, includeContent: false });
  const full = store.getEntriesBySourceIds(['openai'], { limit: 10 });
  assert.equal(slim[0].content, '');
  assert.equal(full[0].content, content);

  const leanProjection = fetcher.getEntries({
    sourceId: 'openai',
    limit: 10,
    includeContent: false,
    includeAssetSummaries: false,
    includeStats: false,
  }).find(entry => entry.id === 'performance-entry');
  const defaultProjection = fetcher.getEntries({ sourceId: 'openai', limit: 10 })
    .find(entry => entry.id === 'performance-entry');
  assert.equal(leanProjection.content, '');
  assert.equal(Object.prototype.hasOwnProperty.call(leanProjection, 'assets'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(leanProjection, 'stats'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(defaultProjection, 'assets'), true);
  assert.equal(Object.prototype.hasOwnProperty.call(defaultProjection, 'stats'), true);

  let server = null;
  try {
    server = await startServer();
    const listUrl = `${server.baseUrl}/api/entries?source=openai`;
    const invalidLimitResponse = await fetch(`${listUrl}&limit=not-a-number`);
    const invalidLimitList = await invalidLimitResponse.json();
    assert.equal(invalidLimitResponse.status, 200);
    assert.ok(invalidLimitList.entries.some(entry => entry.id === 'performance-entry'));
    assert.match(invalidLimitResponse.headers.get('server-timing') || '', /entries;dur=\d+(?:\.\d+)?;desc="miss"/);

    const listResponse = await fetch(listUrl);
    const list = await listResponse.json();
    const listed = list.entries.find(entry => entry.id === 'performance-entry');
    assert.equal(listResponse.status, 200);
    assert.match(listResponse.headers.get('server-timing') || '', /entries;dur=\d+(?:\.\d+)?;desc="hit"/);
    assert.deepEqual(list, invalidLimitList);
    assert.equal(Object.prototype.hasOwnProperty.call(listed, 'content'), false);

    const cachedListResponse = await fetch(listUrl);
    const cachedList = await cachedListResponse.json();
    assert.match(cachedListResponse.headers.get('server-timing') || '', /entries;dur=\d+(?:\.\d+)?;desc="hit"/);
    assert.deepEqual(cachedList, list);

    const viewResponse = await fetch(`${server.baseUrl}/api/entry/performance-entry/view`, { method: 'POST' });
    assert.equal(viewResponse.status, 200);
    const postViewListResponse = await fetch(listUrl);
    assert.match(postViewListResponse.headers.get('server-timing') || '', /entries;dur=\d+(?:\.\d+)?;desc="hit"/);

    const registerResponse = await fetch(`${server.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'performance-cache-user@example.com',
        password: 'performance-cache-password',
        displayName: 'Performance Cache User',
      }),
    });
    assert.equal(registerResponse.status, 200);
    const sessionCookie = String(registerResponse.headers.get('set-cookie') || '').split(';', 1)[0];
    assert.ok(sessionCookie);
    const publicWarmResponse = await fetch(listUrl);
    assert.match(publicWarmResponse.headers.get('server-timing') || '', /entries;dur=\d+(?:\.\d+)?;desc="hit"/);
    const viewerListResponse = await fetch(listUrl, { headers: { Cookie: sessionCookie } });
    assert.match(viewerListResponse.headers.get('server-timing') || '', /entries;dur=\d+(?:\.\d+)?;desc="hit-overlay"/);

    const reactionResponse = await fetch(`${server.baseUrl}/api/entry/performance-entry/reaction`, {
      method: 'POST',
      headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reaction: 'like' }),
    });
    assert.equal(reactionResponse.status, 200);
    const reactedListResponse = await fetch(listUrl, { headers: { Cookie: sessionCookie } });
    const reactedList = await reactedListResponse.json();
    assert.match(reactedListResponse.headers.get('server-timing') || '', /entries;dur=\d+(?:\.\d+)?;desc="miss-overlay"/);
    assert.equal(reactedList.entries.find(entry => entry.id === 'performance-entry').stats.reactionByMe, 'like');
    const viewerView = await fetch(`${server.baseUrl}/api/entry/performance-entry/view`, {
      method: 'POST', headers: { Cookie: sessionCookie },
    });
    const { stats } = await viewerView.json();
    assert.equal(stats.viewCount, 2);
    assert.equal(stats.reactionByMe, 'like');

    const detailResponse = await fetch(`${server.baseUrl}/api/entry/performance-entry`);
    const detail = await detailResponse.json();
    assert.equal(detailResponse.status, 200);
    assert.equal(detail.entry.content.length, 500000);
    assert.equal(detail.entry.contentTruncated, true);
    assert.equal(detail.entry.contentOriginalLength, content.length);

    const versionedAsset = await fetch(`${server.baseUrl}/app.js?v=performance-test`);
    assert.equal(versionedAsset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  } finally {
    await stopServer(server);
  }
});

test('browser startup and entry opening keep critical requests off the old slow path', () => {
  const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
  const fetcher = fs.readFileSync(path.join(projectDir, 'lib', 'fetcher.js'), 'utf8');
  const server = fs.readFileSync(path.join(projectDir, 'server.js'), 'utf8');
  const storeSource = fs.readFileSync(path.join(projectDir, 'lib', 'store.js'), 'utf8');

  assert.match(app, /const detailPromise = content \? null : api\(`\/api\/entry\/\$\{encodeURIComponent\(e\.id\)\}`\)/);
  assert.match(app, /const \[, data, entriesLoaded\] = await Promise\.all\(\[\s*loadMe\(\),\s*loadSources\(\),\s*loadEntries\(\),\s*loadContributors\(\)/s);
  assert.match(app, /if \(!state\.contributors\.length \|\| state\.view === 'contributors'\) requests\.push\(loadContributors\(\)\)/);
  assert.match(app, /await openEntryFromUrl\(\{ entriesLoaded: true \}\)/);
  assert.doesNotMatch(fetcher, /for \(const c of Object\.values\(cache\)\)[\s\S]{0,300}function getEntryByIdPrefix/);
  assert.match(app, /async function selectSource\(id\)[\s\S]{0,700}await reload\(\);\s+if \(nextSource\) hintSourceRefresh/);
  assert.match(app, /const ENTRY_PAGE_SIZE = 100;/);
  assert.match(app, /p\.set\('limit', String\(state\.entryLimit\)\)/);
  assert.match(app, /more\.className = 'entry-load-more'/);
  assert.match(app, /class="favicon"[\s\S]{0,160}loading="lazy" fetchpriority="low"/);
  assert.match(app, /class="entry-thumb"[\s\S]{0,160}loading="lazy" fetchpriority="low"/);
  const assetFeedPreviews = server.match(/function assetFeedPreviews[\s\S]+?\n}\n\nfunction entryShareDescription/)[0];
  const jobs = fs.readFileSync(path.join(projectDir, 'lib', 'background-jobs.js'), 'utf8');
  const titleTranslationScan = jobs.match(/async function translateMissingTitles[\s\S]+?\n}/)[0];
  assert.doesNotMatch(assetFeedPreviews, /store\./);
  assert.match(server, /publicAssetEntries\(\{ assetItemLimit: 500 \}\)/);
  assert.match(server, /PUBLIC_PROJECTION_TTL_MS = 5 \* MINUTE_MS/);
  assert.match(server, /function publicAssetEntries\(\{ assetItemLimit = 3 \} = \{\}\)/);
  assert.match(storeSource, /safeItemLimit = Math\.max\(1, Math\.min\(500,/);
  assert.match(titleTranslationScan, /includeContent: false,[\s\S]*includeAssetSummaries: false,[\s\S]*includeStats: false/);
});

test('bulk read caps distinct visible entries in request order and preserves other reader state', async () => {
  const ids = Array.from({ length: 1002 }, (_, i) => `bulk-read-${1002 - i}`);
  store.upsertEntries(ids.map(id => ({ id, sourceId: 'openai', title: id })));
  store.softDeleteEntry(ids[0]);
  const reader = store.createUser({ email: 'bulk@example.com', displayName: 'Bulk', password: 'fixture-reader' });
  const previous = store.setUserEntryState(reader.id, ids[1], { read: true, starred: true, viewed: true });
  const server = await startServer();
  try {
    const login = await fetch(`${server.baseUrl}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: reader.email, password: 'fixture-reader' }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${server.baseUrl}/api/me/entry-states/read`, {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryIds: [null, '', 'unknown', ` ${ids[1]} `, ...ids, ids[2]] }),
    });
    assert.equal(response.status, 200);
    const { states } = await response.json();
    assert.deepEqual(new Set(states.read), new Set(ids.slice(1, 1001)));
    assert.deepEqual(store.getUserEntryState(reader.id, ids[1]), previous);
    assert.deepEqual(states.starred, [ids[1]]);
    assert.deepEqual(states.history, [{ entryId: ids[1], viewedAt: previous.viewedAt }]);
  } finally {
    await stopServer(server);
  }
});

test('discussion counts, previews and helpful rankings survive item limits, tied times and hidden rows', t => {
  const id = 'discussion-entry';
  store.upsertEntries([{ id, sourceId: 'openai', title: id }]);
  const reader = store.createUser({ email: 'discussion@example.com', displayName: 'Reader', password: 'fixture-reader' });
  const author = { userId: reader.id, author: 'Reader' };
  let timestamp = 100;
  t.mock.method(Date, 'now', () => timestamp);
  const old = store.addChatMessage(id, { ...author, content: 'older helpful' });
  store.setChatMessageHelpful(id, old.id, reader.id, true);
  timestamp++;
  store.addChatMessage(id, { ...author, content: 'first' });
  const chat = store.addChatMessage(id, { ...author, content: 'second' });
  timestamp++;
  store.addAnnotation(id, { ...author, quote: 'private', body: 'body' });
  const hidden = store.addChatMessage(id, { ...author, content: 'withdrawn' });
  store.setChatMessageHelpful(id, hidden.id, reader.id, true);
  store.deleteChatMessage(id, hidden.id, reader);

  for (const ids of [[id], ['missing', id, id]]) {
    for (const itemLimit of [1, 2, 500]) {
      const result = store.getEntryAssetSummaries(ids, { itemLimit })[id];
      assert.equal(result.chatMessages, 3);
      assert.deepEqual(result.latestTypes, ['chat']);
      assert.equal(result.latestAt, 101);
      assert.equal(result.preview.id, chat.id);
      assert.equal(result.previews.chat.text, 'second');
      assert.equal(result.items.chat.length, Math.min(itemLimit, 3));
      assert.equal(result.helpfulCount, 1);
      assert.equal(result.topHelpfulChat.id, old.id);
      assert.equal(result.topHelpfulAsset.id, old.id);
      assert.doesNotMatch(JSON.stringify(result), /withdrawn|private|annotations|comments/i);
    }
  }
});

test('public asset discovery looks up articles by ID and skips title-only translations', t => {
  const id = 'asset-query-plan';
  store.upsertEntries([{ id, sourceId: 'openai', title: 'Article', content: 'Not needed in feeds' }]);
  store.addChatMessage(id, { author: 'Reader', content: 'Public message' });
  const { prepare } = DatabaseSync.prototype;
  const plans = [];
  t.mock.method(DatabaseSync.prototype, 'prepare', function (sql) {
    const plan = prepare.call(this, `EXPLAIN QUERY PLAN ${sql}`);
    plans.push(...plan.all(...Array(sql.split('?').length - 1).fill('[]')).map(row => row.detail));
    return prepare.call(this, sql);
  });
  const entries = store.getPublicAssetEntries(['openai']);
  assert.equal(entries.find(entry => entry.id === id).assets.chatMessages, 1);
  assert.ok(entries.every(entry => !('content' in entry) && !('stats' in entry)));
  assert.ok(plans.some(line => line.startsWith('SEARCH e ') && line.includes('(id=?)')), plans.join('\n'));
  assert.ok(plans.some(line => line.includes('idx_entry_translations_with_content')), plans.join('\n'));
  assert.equal(plans.some(line => /user_entry_states|entry_views|entry_reactions/.test(line)), false);
});

test('entry stats and contributor reads do not scan unrelated history', t => {
  const scans = new Set();
  const { prepare } = DatabaseSync.prototype;
  t.mock.method(DatabaseSync.prototype, 'prepare', function (sql) {
    const plan = prepare.call(this, `EXPLAIN QUERY PLAN ${sql}`);
    for (const { detail } of plan.all(...Array(sql.split('?').length - 1).fill('target'))) {
      // Iterating a caller-supplied JSON array of entry IDs is bounded by the request.
      if (/^SCAN /.test(detail) && !detail.includes('VIRTUAL TABLE')) scans.add(detail);
    }
    return prepare.call(this, sql);
  });
  store.getAnnotations('target', { id: 'reader' });
  store.getAnnotation('target', 'note', { id: 'reader' });
  store.getChatMessages('target');
  store.getChatMessage('target', 'message');
  store.getUserAnnotations('reader');
  store.getUserChatMessages('reader');
  store.getUserTranslations('reader');
  store.getUserOnepages('reader');
  store.getUserOnepages('reader', { includePrivate: true });
  store.getUserEntryActivity('reader', { kind: 'starred' });
  store.getUserEntryActivity('reader', { kind: 'history' });
  store.getUserEntryReactions('reader');
  store.getEntryStats(['target', 'another'], { id: 'reader' });
  assert.deepEqual([...scans], []);
});

test('contributor rankings agree with public profiles without per-author queries', t => {
  const id = 'directory-entry';
  store.upsertEntries([{ id, sourceId: 'openai', title: id }]);
  const [a, b, reader] = ['first', 'second', 'voter'].map(name =>
    store.createUser({ email: `${name}-directory@example.com`, displayName: name, password: 'fixture-reader' }));
  let time = 100;
  t.mock.method(Date, 'now', () => time++);
  const first = store.addChatMessage(id, { userId: a.id, author: 'a', content: 'first' });
  const second = store.addChatMessage(id, { userId: a.id, author: 'a', content: 'second' });
  const chat = store.addChatMessage(id, { userId: b.id, author: 'b', content: 'latest' });
  store.addAnnotation(id, { userId: a.id, author: 'a', quote: 'private' });
  store.addAnnotation(id, { userId: reader.id, author: 'reader', quote: 'private' });
  const hidden = store.addChatMessage(id, { userId: b.id, author: 'b', content: 'hidden' });
  store.setChatMessageHelpful(id, hidden.id, a.id);
  store.deleteChatMessage(id, hidden.id, b);
  store.setChatMessageHelpful(id, first.id, reader.id);
  store.setChatMessageHelpful(id, second.id, reader.id);
  store.setChatMessageHelpful(id, chat.id, a.id);
  store.setChatMessageHelpful(id, chat.id, reader.id);
  store.setUserFollow(a.id, b.id, true);
  const profiles = [a, b].map(user => store.getContributor(user.id));
  assert.equal(store.getContributor(b.id, a).followedByMe, true);
  const { prepare } = DatabaseSync.prototype;
  const queries = t.mock.method(DatabaseSync.prototype, 'prepare', prepare);
  for (const [sort, order] of [['latest', [b, a]], ['assets', [a, b]], ['helpful', [a, b]]]) {
    const board = store.getContributors({ sort, limit: 200 });
    const rows = board.filter(row => [a.id, b.id].includes(row.id));
    assert.deepEqual(rows.map(row => row.id), order.map(user => user.id));
    assert.equal(board.some(row => row.id === reader.id), false);
    for (const profile of profiles) {
      const row = rows.find(item => item.id === profile.id);
      for (const key of Object.keys(profile)) assert.deepEqual(row[key], profile[key], key);
      assert.equal(row.assetCount, row.id === a.id ? 2 : 1);
      assert.equal(row.helpfulCount, 2);
      assert.equal(row.helpfulAssets, row.assetCount);
      assert.equal(row.latestAt, row.id === a.id ? second.createdAt : chat.createdAt);
    }
  }
  assert.equal(queries.mock.callCount(), 3, 'one aggregate query per ranking');
  const expected = store.getContributors({ limit: 100 }).map(({ id, latestAt }) => ({ id, latestAt }));
  assert.deepEqual(store.getContributorSitemapEntries(), expected);
});

test('batched stats keep zero rows, independent counts and each viewer reaction', () => {
  const ids = ['stats-views', 'stats-votes', 'stats-stars', 'stats-empty'];
  store.upsertEntries(ids.map(id => ({ id, sourceId: 'openai', title: id })));
  const [a, b] = ['a', 'b'].map(name =>
    store.createUser({ email: `stats-${name}@example.com`, displayName: name, password: 'fixture-reader' }));
  store.recordEntryView(ids[0], a);
  store.recordEntryView(ids[0], b);
  store.setUserEntryState(a.id, ids[1], { read: true, viewed: true });
  store.setUserEntryState(b.id, ids[1], { starred: true });
  store.setUserEntryState(a.id, ids[2], { starred: true });
  store.setUserEntryState(b.id, ids[2], { starred: true });
  for (const left of ['', 'like', 'dislike']) {
    for (const right of ['dislike', 'like', '']) {
      store.setEntryReaction(ids[1], a.id, left);
      store.setEntryReaction(ids[1], b.id, right);
      for (const [viewer, mine] of [[null, ''], [a, left], [b, right]]) {
        const batch = store.getEntryStats([...ids, ` ${ids[1]} `, null, 'missing'], viewer);
        assert.deepEqual(Object.keys(batch), [...ids, 'missing']);
        assert.deepEqual(Object.values(batch).map(row => row.favoriteCount), [0, 1, 2, 0, 0]);
        assert.deepEqual(Object.values(batch).map(row => row.viewCount), [2, 0, 0, 0, 0]);
        assert.deepEqual(Object.values(batch).map(row => row.reactionByMe), ['', mine, '', '', '']);
        assert.equal(batch[ids[1]].likeCount, [left, right].filter(v => v === 'like').length);
        assert.equal(batch[ids[1]].dislikeCount, [left, right].filter(v => v === 'dislike').length);
        for (const [id, row] of Object.entries(batch)) assert.deepEqual(store.getEntryStats([id], viewer)[id], row);
      }
    }
  }
});

test('helpful toggles are idempotent, viewer-specific and limited to public items of this entry', t => {
  const id = 'feedback-entry';
  const other = 'other-feedback-entry';
  store.upsertEntries([id, other].map(id => ({ id, sourceId: 'openai', title: id })));
  const [author, reader] = ['author', 'reader'].map(name =>
    store.createUser({ email: `${name}-feedback@example.com`, displayName: name, password: 'fixture-reader' }));
  const data = { userId: author.id, author: 'author', body: 'hello', quote: 'excerpt', content: 'chat' };
  let time = 100;
  t.mock.method(Date, 'now', () => time++);
  const first = store.addChatMessage(id, data);
  const last = store.addChatMessage(id, data);
  assert.deepEqual(store.getChatMessages(id), [first, last]);
  assert.deepEqual(store.getUserChatMessages(author.id, { limit: 1 }).map(row => row.id), [last.id]);
  assert.equal(store.setChatMessageHelpful(other, first.id, reader.id), false);
  const votes = new Set();
  for (const [voter, on] of [[reader, true], [reader, true], [author, true], [reader, false], [reader, false], [author, false]]) {
    if (on) votes.add(voter.id);
    else votes.delete(voter.id);
    const result = store.setChatMessageHelpful(id, first.id, voter.id, on);
    assert.equal(result.helpful_count, votes.size);
    assert.equal(result.helpful_by_me, votes.size ? Number(on) : null);
    for (const viewer of [null, author, reader]) {
      const rows = store.getChatMessages(id, viewer);
      for (const row of rows) {
        assert.equal(row.helpfulCount, row.id === first.id ? votes.size : 0);
        assert.equal(row.helpfulByMe, row.id === first.id && votes.has(viewer?.id));
        assert.equal(row.canDelete, viewer === author);
      }
    }
    assert.deepEqual(store.getUserChatMessages(author.id).map(row => row.helpfulCount), [0, votes.size]);
  }
  store.setChatMessageHelpful(id, first.id, reader.id);
  assert.equal(store.deleteChatMessage(id, first.id, author), true);
  assert.equal(store.setChatMessageHelpful(id, first.id, reader.id, false), false);
  assert.deepEqual(store.getChatMessages(id), [last]);
  assert.deepEqual(store.getUserChatMessages(author.id).map(row => row.id), [last.id]);
  const snapshot = store.getChatMessages(id, reader);
  store.setChatMessageHelpful(other, store.addChatMessage(other, { ...data, userId: reader.id }).id, reader.id);
  assert.deepEqual(store.getChatMessages(id, reader), snapshot);
  const note = store.addAnnotation(id, data);
  assert.deepEqual(store.getAnnotation(id, note.id, author), store.getAnnotations(id, author)[0]);
  assert.equal(store.getAnnotation(other, note.id, author), null);
  assert.equal(store.getAnnotation(id, note.id, reader), null);
  store.softDeleteEntry(id);
  for (const profile of [store.getUserAnnotations, store.getUserChatMessages]) {
    assert.deepEqual(profile(author.id), []);
  }
});

test('refresh and AI workers release their own slots and reload only at exit', () => {
  const server = fs.readFileSync(path.join(projectDir, 'server.js'), 'utf8');
  const state = server.slice(server.indexOf('let refreshing ='), server.indexOf('const sourceInteractionRefreshAt'));
  const jobs = server.slice(server.indexOf('function normalizeBackgroundJob'), server.indexOf('function doRefreshAll'));
  for (const first of ['fetch', 'ai']) {
    const children = [];
    let reloads = 0;
    const ctx = {
      __dirname, process, REFRESH_WORKER_PATH: 'fixture', console,
      fetcher: { loadDisk() { reloads++; } },
      clearPublicProjectionCaches() {}, wakeTranslationWorkerIfNeeded() {},
      wakePeriodicalWorkerIfNeeded() {}, wakeBackfillWorkerIfNeeded() {},
      fork() {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        child.send = ({ job }) => { child.job = job; };
        children.push(child);
        return child;
      },
    };
    vm.runInNewContext(`${state}\n${jobs}`, ctx);
    ctx.startFetchJob({ sourceId: 'one' });
    const [fetch] = children;
    fetch.emit('message', { type: 'fetchDone', refresh: { sourceId: 'one', changedEntryCount: 1 } });
    const ai = children[1];
    assert.equal(ai.job.kind, 'title-translation');
    assert.equal(ai.job.sourceIds[0], 'one');
    for (const child of children) child.emit('message', { type: 'done', result: { kind: child.job.kind } });
    assert.equal(ctx.startFetchJob({ sourceId: 'two' }).started, false);
    assert.equal(reloads, 0);
    const second = first === 'fetch' ? 'ai' : 'fetch';
    const workers = { fetch, ai };
    workers[first].emit('exit', 0);
    assert.equal(reloads, 1);
    assert.equal(ctx.backgroundJobState()[first].running, false);
    assert.equal(ctx.backgroundJobState()[second].running, true);
    workers[second].emit('exit', 0);
    assert.equal(reloads, 2);
    assert.equal(ctx.backgroundJobState().running, false);
  }
});

test('refresh scheduling reads preferences once and keeps the source list order and timestamps', t => {
  const enabled = fetcher.getSourcesMeta().filter(source => source.enabled);
  const expected = enabled.filter(source => !fetcher.getSourceById(source.id).manual);
  const reads = t.mock.method(store, 'getSourcePreferences');
  assert.deepEqual(fetcher.getRefreshCandidates().map(({ source, fetchedAt }) => [source.id, fetchedAt ?? null]),
    expected.map(source => [source.id, source.fetchedAt ?? null]));
  assert.equal(reads.mock.callCount(), 1);
  assert.deepEqual(fetcher.getEnabledSourceIds({ includeManual: false }), expected.map(source => source.id));
  assert.deepEqual(fetcher.getEnabledSourceIds(), enabled.map(source => source.id));
  assert.equal(reads.mock.callCount(), 3);
});

test('versioned translation jobs poll with progress and reject late entry, asset, job, or request responses', () => {
  const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');

  assert.match(app, /translationRequestSequence:\s*0/);
  assert.match(app, /function isTranslationRequestCurrent\(\{ entryId, assetId, jobId, sequence, navigation \}\)/);
  assert.match(app, /state\.activeEntry\?\.id !== entryId/);
  assert.match(app, /currentTranslationAssetId\(\) !== assetId/);
  assert.match(app, /state\.translationJob\?\.id !== jobId/);
  assert.match(app, /state\.translationRequestSequence !== sequence/);
  assert.match(app, /api\(`\/api\/translation-jobs\/\$\{encodeURIComponent\(context\.jobId\)\}`\)/);
  assert.match(app, /completedChunks[\s\S]{0,240}totalChunks/);
  assert.match(app, /renderTranslationJob\(job, \{ staleSource: context\.staleSource \}\)/);
  assert.match(app, /scheduleTranslationJobPoll\(\{ \.\.\.context, jobId: job\.id, staleSource: data\.status === 'stale_source' \}\)/);
  assert.match(app, /job\.status === 'succeeded'[\s\S]{0,400}loadTranslation\(/);
  assert.match(app, /function renderTranslationEnvelopeState\(data[^)]*\)[\s\S]{0,500}job\.status === 'succeeded'[\s\S]{0,220}state\.translationJob = null/);
  assert.match(app, /原文已更新，正在生成新版/);
  assert.match(app, /status === 'stale_source'[\s\S]{0,300}原文已更新/);
  assert.match(app, /job\.status === 'failed'[\s\S]{0,300}翻译失败，请重试/);
  assert.doesNotMatch(app, /job\.error[^\n]*textContent|textContent[^\n]*job\.error/);
  assert.match(app, /async function generateTranslation\([\s\S]*?finally \{[\s\S]{0,360}if \(activeJob\) renderTranslationJob\(state\.translationJob/);
});

test('reader navigation cancels translation polling before changing article identity', () => {
  const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');

  assert.match(app, /function resetTranslationRequestState\(\)[\s\S]*?clearTimeout\(state\.translationPollTimer\)[\s\S]*?state\.translationRequestSequence \+= 1/);
  assert.match(app, /async function loadEntry\([\s\S]{0,640}resetTranslationRequestState\(\);[\s\S]{0,220}state\.activeEntry = e/);
  assert.match(app, /function closeReaderFromRoute\([\s\S]{0,240}resetTranslationRequestState\(\)/);
  assert.match(app, /async function reloadContent\([\s\S]*?if \(!keepReader\) \{\s*resetTranslationRequestState\(\)/);
});

test.after(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});
