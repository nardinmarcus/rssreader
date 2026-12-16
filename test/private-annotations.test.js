const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const { resolveDataPaths } = require('../lib/data-paths');
const { createTempDataDir } = require('./helpers/temp-data-dir');
const { startTestServer, stopServer } = require('./helpers/test-server');

const dataDir = createTempDataDir('namoo-reader-private-annotations-');
process.env.NAMOO_READER_DATA_DIR = dataDir;
const store = require('../lib/store');

test.after(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('highlights are private notes visible only to their author', () => {
  const entry = {
    id: 'private-annotation-entry',
    sourceId: 'test',
    title: 'Private highlight entry',
    link: 'https://example.com/private-highlight',
    content: '<p>A sentence worth highlighting privately.</p>',
  };
  store.upsertEntries([entry]);
  const author = store.createUser({ email: 'highlighter@example.com', password: 'password-123', displayName: 'Highlighter' });
  const other = store.createUser({ email: 'other-reader@example.com', password: 'password-123', displayName: 'Other Reader' });

  const annotation = store.addAnnotation(entry.id, {
    userId: author.id,
    author: author.displayName,
    quote: 'A sentence worth highlighting privately.',
    body: 'My own note',
  });
  assert.ok(annotation && annotation.id);
  assert.equal(Object.hasOwn(annotation, 'helpfulCount'), false);
  assert.equal(Object.hasOwn(annotation, 'replies'), false);

  assert.deepEqual(store.getAnnotations(entry.id, author).map(item => item.id), [annotation.id]);
  assert.deepEqual(store.getAnnotations(entry.id, other), []);
  assert.deepEqual(store.getAnnotations(entry.id, null), []);
  assert.equal(store.getAnnotation(entry.id, annotation.id, other), null);
  assert.equal(store.getUserAnnotations(author.id).length, 1);
  assert.equal(store.getUserAnnotations(other.id).length, 0);

  const summary = store.getEntryAssetSummaries([entry.id])[entry.id];
  assert.equal(Object.hasOwn(summary, 'annotations'), false, 'public asset summaries never count private highlights');
  assert.equal(JSON.stringify(summary).includes(annotation.id), false);

  assert.throws(() => store.deleteAnnotation(entry.id, annotation.id, other), error => error.statusCode === 403);
  assert.equal(store.getAnnotations(entry.id, author).length, 1);
});

test('historical public rows stay in SQLite but never enter public responses or another reader profile', async t => {
  const id = 'private-http-entry';
  store.upsertEntries([{ id, sourceId: 'openai', title: 'Public article' }]);
  const [author, other] = ['author', 'other'].map(name => store.createUser({
    email: `${name}@private.example.com`, password: 'fixture-reader', displayName: name,
  }));
  const note = store.addAnnotation(id, {
    userId: author.id, author: 'author', quote: 'private-marker-quote', body: 'private-marker-note',
  });
  const db = new DatabaseSync(resolveDataPaths().databaseFile);
  t.after(() => db.close());
  // Current builds no longer create these retired tables; an upgraded database still has them.
  db.exec(`CREATE TABLE IF NOT EXISTS commentaries (id TEXT PRIMARY KEY, entry_id TEXT NOT NULL, user_id TEXT,
    author TEXT NOT NULL, body TEXT NOT NULL, model TEXT, is_public INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS text_annotation_reactions (annotation_id TEXT NOT NULL, user_id TEXT NOT NULL,
    reaction TEXT NOT NULL DEFAULT 'helpful', created_at INTEGER NOT NULL,
    PRIMARY KEY(annotation_id, user_id, reaction));`);
  db.prepare(`INSERT INTO entry_ai_asset_contributions
    (id, entry_id, asset_type, user_id, author, body, created_at, updated_at)
    VALUES ('old-draft', ?, 'rewrite', ?, 'author', 'private-marker-draft', 1, 1)`).run(id, author.id);
  db.prepare(`INSERT INTO commentaries (id, entry_id, user_id, author, body, created_at, updated_at)
    VALUES ('old-comment', ?, ?, 'author', 'private-marker-comment', 2, 2)`).run(id, author.id);
  db.prepare(`INSERT INTO text_annotation_reactions (annotation_id, user_id, created_at)
    VALUES (?, ?, 3)`).run(note.id, other.id);

  const server = await startTestServer(dataDir, { TRANSLATION_WORKER_DISABLED: '1' });
  t.after(() => stopServer(server));
  const request = (path, options) => fetch(server.baseUrl + path, options);
  async function login(user) {
    const res = await request('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: 'fixture-reader' }),
    });
    assert.equal(res.status, 200);
    return { Cookie: res.headers.get('set-cookie').split(';')[0] };
  }
  const owner = await login(author);
  const reader = await login(other);
  for (const headers of [owner, reader, {}, owner]) {
    for (const path of [`/api/entry/${id}/annotations`, ...(headers.Cookie ? ['/api/me/annotations'] : [])]) {
      const res = await request(path, { headers });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('cache-control'), /private, no-store/);
      const { annotations } = await res.json();
      assert.deepEqual(annotations.map(item => item.id), headers === owner ? [note.id] : []);
    }
  }
  const profile = `/contributors/${author.id}`;
  for (const path of [`/api/entry/${id}`, '/api/entries', `/api${profile}`, profile, `${profile}.xml`,
    '/assets', '/assets.xml', '/sitemap.xml', '/llms.txt']) {
    const res = await request(path);
    assert.equal(res.status, 200, path);
    const body = await res.text();
    assert.doesNotMatch(body, /private-marker-|old-draft|old-comment/, path);
    assert.equal(body.includes(note.id), false, path);
    if (path === `/api${profile}`) {
      assert.deepEqual(JSON.parse(body).counts, { translation: 0, onepage: 0, chat: 0, likes: 0, helpful: 0, helpfulAssets: 0 });
    }
  }
  for (const path of ['rewrite', 'comments', 'annotations']) {
    assert.equal((await request(`/assets/${path}.xml`)).status, 404);
  }
  for (const path of [`/api/entry/${id}/rewrite`, `/api/entry/${id}/comments`, '/api/auto-rewrite']) {
    assert.equal((await request(path, { method: 'POST', headers: owner })).status, 404, path);
  }
  assert.equal(store.getContributors().some(row => row.id === author.id), false);
  assert.equal(store.getContributorSitemapEntries().some(row => row.id === author.id), false);
  assert.equal(store.getAiAssetContribution('old-draft'), null);
  assert.equal(db.prepare("SELECT body FROM entry_ai_asset_contributions WHERE id = 'old-draft'").get().body, 'private-marker-draft');
  assert.equal(db.prepare("SELECT body FROM commentaries WHERE id = 'old-comment'").get().body, 'private-marker-comment');
});
