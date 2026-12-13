const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { createTempDataDir } = require('./helpers/temp-data-dir');
const appFunctions = require('./helpers/workspace-app');

const projectDir = path.join(__dirname, '..');

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function startServer(dataDir) {
  const port = await freePort();
  const logs = [];
  const child = spawn(process.execPath, ['server.js'], {
    cwd: projectDir,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(port),
      NAMOO_READER_DATA_DIR: dataDir,
      STARTUP_REFRESH_DELAY_MS: '-1',
      FRESHNESS_SWEEP_INTERVAL_MS: '-1',
      SOURCE_INTERACTION_REFRESH_COOLDOWN_MS: String(Number.MAX_SAFE_INTEGER),
      ADMIN_EMAIL: 'admin@example.com',
      ADMIN_PASSWORD: 'test-password-123',
      COOKIE_SECURE: '0',
      UMAMI_SRC: '',
      UMAMI_WEBSITE_ID: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => logs.push(String(chunk)));
  child.stderr.on('data', chunk => logs.push(String(chunk)));
  const baseUrl = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) throw new Error(`server exited early: ${logs.join('')}`);
    try {
      const response = await fetch(`${baseUrl}/api/sources`);
      if (response.ok) return { child, baseUrl };
    } catch { /* retry */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  child.kill('SIGTERM');
  throw new Error(`server did not start: ${logs.join('')}`);
}

async function stopServer(server) {
  if (!server || server.child.exitCode !== null) return;
  server.child.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => server.child.once('exit', resolve)),
    new Promise(resolve => setTimeout(resolve, 2000)),
  ]);
  if (server.child.exitCode === null) server.child.kill('SIGKILL');
}

function seedSource(dataDir, { sourceId, category, count, baseTime }) {
  const db = new DatabaseSync(path.join(dataDir, 'qmreader.sqlite'));
  try {
    db.exec('BEGIN');
    db.prepare(`INSERT OR IGNORE INTO custom_sources
      (id, name, feed_url, category, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run(sourceId, `Unread ${category}`, `https://example.com/${sourceId}.xml`, category, baseTime, baseTime);
    db.prepare(`INSERT OR IGNORE INTO source_preferences
      (source_id, enabled, editorial_priority, display_order, updated_at)
      VALUES (?, 1, 'normal', 0, ?)`)
      .run(sourceId, new Date(baseTime).toISOString());
    const stmt = db.prepare(`INSERT INTO entries
      (id, source_id, title, link, published, published_ts, summary, content_hash, content_scope, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'feed-body', ?, ?)`);
    for (let i = 0; i < count; i += 1) {
      const id = `u-${sourceId}-${String(i).padStart(4, '0')}`;
      const ts = baseTime + i * 60000;
      stmt.run(id, sourceId, `Entry ${i}`, `https://example.com/${id}`, new Date(ts).toISOString(), ts, `Summary ${i}`, `hash-${id}`, ts, ts);
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

async function getJson(baseUrl, pathname) {
  const response = await fetch(`${baseUrl}${pathname}`);
  assert.equal(response.status, 200, pathname);
  return response.json();
}

test('unread scope lists exactly the entry ids each sidebar tab loads on its first page', { timeout: 60000 }, async () => {
  const dataDir = createTempDataDir('namoo-unread-scope-');
  let server = null;
  try {
    server = await startServer(dataDir);
    const now = Date.now();
    seedSource(dataDir, { sourceId: 'custom-unread-article', category: 'article', count: 130, baseTime: now - 400 * 60000 });
    seedSource(dataDir, { sourceId: 'custom-unread-news', category: 'news', count: 5, baseTime: now - 100 * 60000 });

    const scope = await getJson(server.baseUrl, '/api/entries/unread-scope');
    assert.equal(scope.limit, 100);
    assert.deepEqual(Object.keys(scope.categories).sort(), ['all', 'article', 'news', 'podcast']);
    assert.equal(scope.categories.article.length, 100, 'capped at the list page size');
    assert.equal(scope.categories.news.length, 5);
    assert.deepEqual(scope.categories.podcast, []);

    for (const [category, query] of [['all', 'limit=100'], ['article', 'category=article&limit=100'], ['news', 'category=news&limit=100']]) {
      const list = await getJson(server.baseUrl, `/api/entries?${query}`);
      assert.deepEqual(scope.categories[category], list.entries.map(entry => entry.id), `${category} scope matches its list page`);
    }
    // Newest five news entries are newer than every article, so they lead the "all" page.
    assert.deepEqual(scope.categories.all.slice(0, 5), scope.categories.news);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('mixed pages extend the cached unread scope and drop deleted or hidden entries', { timeout: 60000 }, async () => {
  const dataDir = createTempDataDir('namoo-unread-pages-');
  let server;
  try {
    server = await startServer(dataDir);
    const { baseUrl } = server;
    const sourceId = 'custom-episodes';
    seedSource(dataDir, { sourceId, category: 'podcast', count: 401, baseTime: Date.now() - 500 * 60000 });
    const db = new DatabaseSync(path.join(dataDir, 'qmreader.sqlite'));
    try {
      // The last arrival has no publication date. It must not displace any dated episode.
      db.prepare(`UPDATE entries SET platform_identity = 'xiaoyuzhou:show:episode:last',
        published = NULL, published_ts = 0 WHERE id = ?`).run('u-custom-episodes-0400');
    } finally {
      db.close();
    }

    const readScope = () => getJson(baseUrl, '/api/entries/unread-scope');
    const scope = await readScope();
    const expected = Array.from({ length: 400 }, (_, i) => `u-custom-episodes-${String(399 - i).padStart(4, '0')}`);
    for (const tab of ['all', 'podcast']) {
      assert.deepEqual(scope.categories[tab], expected.slice(0, 100));
      for (const limit of [100, 200, 400]) {
        const url = `/api/entries?limit=${limit}${tab === 'all' ? '' : '&category=podcast'}`;
        const response = await fetch(baseUrl + url);
        assert.equal(response.status, 200);
        if (limit === 100) assert.match(response.headers.get('server-timing'), /desc="hit"/);
        const { entries } = await response.json();
        assert.deepEqual(entries.map(item => item.id), expected.slice(0, limit), url);
      }
    }
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.com', password: 'test-password-123' }),
    });
    assert.equal(login.status, 200);
    const headers = { Cookie: login.headers.get('set-cookie').split(';')[0], 'Content-Type': 'application/json' };
    const deleted = await fetch(`${baseUrl}/api/entry/${expected[0]}`, { method: 'DELETE', headers });
    assert.equal(deleted.status, 200);
    assert.deepEqual((await readScope()).categories.podcast, expected.slice(1, 101));
    const disabled = await fetch(`${baseUrl}/api/sources/${sourceId}`, {
      method: 'PATCH', headers, body: JSON.stringify({ enabled: false }),
    });
    assert.equal(disabled.status, 200);
    const hidden = await readScope();
    assert.deepEqual(hidden.categories.podcast, []);
    assert.deepEqual(hidden.categories.all, []);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('sidebar unread counts subtract the read set and stay blank until the scope loads', () => {
  const context = appFunctions({ state: { unreadScope: null, read: new Set() } }, ['unreadScopeCount', 'formatUnreadCount']);
  assert.equal(context.unreadScopeCount('all'), null);
  assert.equal(context.formatUnreadCount(context.unreadScopeCount('all')), '');

  context.state.unreadScope = {
    all: Array.from({ length: 120 }, (_, i) => `e${i}`),
    article: ['e1', 'e2', 'e3'],
    news: [],
    podcast: [],
  };
  context.state.read = new Set(['e1', 'e2']);
  assert.equal(context.unreadScopeCount('article'), 1);
  assert.equal(context.unreadScopeCount('news'), 0);
  assert.equal(context.formatUnreadCount(0), '', 'zero hides the number');
  assert.equal(context.formatUnreadCount(context.unreadScopeCount('article')), '1');
  assert.equal(context.unreadScopeCount('all'), 118);
  assert.equal(context.formatUnreadCount(118), '99+');
  assert.equal(context.formatUnreadCount(99), '99');
});

test('reader top bar toggles read state with a button and the m shortcut', () => {
  const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(projectDir, 'public', 'index.html'), 'utf8');
  assert.match(html, /<button id="reader-unread" class="[^"]*reader-toolbar-icon[^"]*" type="button" title="标为未读 \(M\)" aria-label="标为未读" aria-pressed="false"><span data-qm-icon="circle-dot"><\/span>/);
  assert.ok(html.indexOf('id="reader-unread"') < html.indexOf('id="reader-star"'), 'unread toggle sits left of star');

  const handler = app.slice(app.indexOf("$('#reader-unread').onclick"), app.indexOf("$('#reader-star').onclick"));
  assert.match(handler, /const nextRead = !state\.read\.has\(e\.id\);/);
  assert.match(handler, /nextRead \? state\.read\.add\(e\.id\) : state\.read\.delete\(e\.id\);/);
  assert.match(handler, /renderEntryStateUi\(\);/);
  assert.match(handler, /syncEntryState\(e\.id, \{ read: nextRead \}\);/);
  assert.match(app, /\} else if \(key === 'm'\) \{\s*e\.preventDefault\(\);\s*\$\('#reader-unread'\)\?\.click\(\);/);
});

test('starred tile hides its number at zero like the type tiles', () => {
  const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
  assert.match(app, /\$\('#count-starred'\)\.textContent = state\.starred\.size \? String\(state\.starred\.size\) : '';/);
});
