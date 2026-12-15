const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createTempDataDir } = require('./helpers/temp-data-dir');
const { startTestServer, stopServer } = require('./helpers/test-server');
const { resolveDataPaths } = require('../lib/data-paths');

const dataDir = createTempDataDir('public-assets-');
process.env.NAMOO_READER_DATA_DIR = dataDir;
const store = require('../lib/store');

store.upsertEntries(Array.from({ length: 1000 }, (_, i) => ({
  id: `recent-${i}`, sourceId: 'openai', title: 'Recent article', publishedTs: 1000 + i,
})));

test('directory, RSS and sitemap keep their own limits and refresh together on withdrawal', async t => {
  const id = 'public-entry-001';
  const query = 'needle '.repeat(10).trim();
  store.upsertEntries([{ id, title: 'News & Updates', sourceId: 'openai', summary: query, publishedTs: 100 }]);
  const user = store.createUser({ email: 'feed@example.com', password: 'fixture-reader', displayName: 'Reader' });
  const db = new DatabaseSync(resolveDataPaths().databaseFile);
  try {
    const insert = db.prepare(`
      INSERT INTO chat_messages (id, entry_id, user_id, role, author, content, is_public, created_at)
      VALUES (?, ?, ?, 'user', 'Reader', ?, ?, ?)
    `);
    db.exec('BEGIN');
    for (let i = 0; i <= 501; i++) {
      insert.run(`msg-${i}`, id, user.id, `Message ${i}`, Number(i !== 501), 1700000000000 + Math.floor(i / 3));
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
  for (const n of [0, 1, 90, 501]) store.setChatMessageHelpful(id, `msg-${n}`, user.id);
  const server = await startTestServer(dataDir, { TRANSLATION_WORKER_DISABLED: '1' });
  t.after(() => stopServer(server));
  async function read(path, headers) {
    const res = await fetch(server.baseUrl + path, { headers });
    assert.equal(res.status, 200, path);
    return res.text();
  }
  const directory = async q => {
    const html = await read(`/assets/chat?q=${encodeURIComponent(q)}`);
    return JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/s)[1]).mainEntity;
  };
  const feed = async sort => [...(await read(`/assets/chat.xml?sort=${sort}`))
    .matchAll(/<guid[^>]*>namoo-reader:public-entry-001:chat:msg-(\d+)<\/guid>/g)].map(match => Number(match[1]));
  const sitemap = async () => [...(await read('/sitemap.xml'))
    .matchAll(/\/articles\/news-and-updates--public-entry\/chat\/msg-(\d+)<\/loc>/g)].map(match => Number(match[1]));
  const all = store.getEntryAssetSummaries([id], { itemLimit: 500 })[id].items.chat.map(item => Number(item.id.slice(4)));
  assert.equal(all.length, 500);
  assert.ok((await read('/assets.xml')).includes(`/chat/msg-${all[0]}#chat-msg-${all[0]}`));
  assert.match(await read('/llms.txt'), /news-and-updates--public-entry/);
  assert.deepEqual(await feed('latest'), all.slice(0, 80));
  const helpful = all.filter(n => [0, 1, 90].includes(n));
  assert.deepEqual(await feed('helpful'), [...helpful, ...all.filter(n => !helpful.includes(n))].slice(0, 80));
  assert.deepEqual(await sitemap(), all);
  const list = await directory(query);
  assert.equal(list.numberOfItems, 501);
  assert.equal(list.itemListElement.length, 3);
  assert.equal((await directory('Message 90')).numberOfItems, 0);
  const secure = await read('/assets.xml', { 'X-Forwarded-Proto': 'https' });
  assert.ok(secure.includes(`https://127.0.0.1:`));
  assert.ok(secure.includes(`/chat/msg-${all[0]}#chat-msg-${all[0]}`));

  const login = await fetch(`${server.baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: 'fixture-reader' }),
  });
  assert.equal(login.status, 200);
  const removed = await fetch(`${server.baseUrl}/api/entry/${id}/chat/msg-${all[0]}`, {
    method: 'DELETE', headers: { Cookie: login.headers.get('set-cookie').split(';')[0] },
  });
  assert.equal(removed.status, 200);
  await removed.json();
  assert.deepEqual(await feed('latest'), all.slice(1, 81));
  assert.equal((await directory(query)).numberOfItems, 500);
  assert.deepEqual(await sitemap(), [...all.slice(1), 0]);
});

test('translation feeds rank assets across article ages and exclude ineligible rows', async t => {
  const user = store.createUser({ email: 'translator@example.com', password: 'fixture-reader' });
  const ids = ['archived-old', 'legacy-only', 'disabled', 'deleted', 'title-only'];
  store.upsertEntries(ids.map((id, i) => ({
    id, sourceId: id === 'disabled' ? 'claude-blog' : 'openai', title: id, publishedTs: i + 1,
  })));
  store.saveSourcePreference({ sourceId: 'claude-blog', enabled: false, editorialPriority: 'high', displayOrder: 1 });
  const content = [{ target: 'Public translation' }];
  const saved = store.saveTranslation(ids[0], { userId: user.id, titleZh: 'Old article', content });
  for (const id of ids.slice(1, 4)) store.saveTranslation(id, { content });
  store.softDeleteEntry('deleted');
  store.saveTitleTranslations([{ entryId: 'title-only', titleZh: 'Title without body' }]);
  store.setEntryAssetHelpful(ids[0], 'translation', user.id, true, saved.id);

  // Even a window of 1000 *asset-bearing* articles would miss the helpful winner.
  const db = new DatabaseSync(resolveDataPaths().databaseFile);
  try {
    db.exec(`
      INSERT INTO entry_translations (entry_id, content_json, created_at, updated_at)
      SELECT id, '[{"target":"Recent translation"}]', published_ts, published_ts
      FROM entries WHERE id LIKE 'recent-%'
    `);
  } finally {
    db.close();
  }
  const server = await startTestServer(dataDir, { TRANSLATION_WORKER_DISABLED: '1' });
  t.after(() => stopServer(server));
  const feed = async sort => {
    const response = await fetch(`${server.baseUrl}/assets/translation.xml?sort=${sort}`);
    assert.equal(response.status, 200);
    return [...(await response.text()).matchAll(/<guid[^>]*>namoo-reader:([^:]+):translation:([^<]+)<\/guid>/g)];
  };
  const latest = await feed('latest');
  assert.equal(latest.length, 80);
  assert.deepEqual(new Set(latest.slice(0, 2).map(match => match[1])), new Set(ids.slice(0, 2)));
  assert.equal(latest[2][1], 'recent-999');
  const helpful = await feed('helpful');
  assert.deepEqual(helpful[0].slice(1), [ids[0], saved.id]);
  const sitemap = await (await fetch(`${server.baseUrl}/sitemap.xml`)).text();
  assert.ok(sitemap.includes(`/translation/${saved.id}</loc>`));
  assert.doesNotMatch(sitemap, /\/articles\/(?:disabled|deleted|title-only)--/);
  const locations = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.equal(locations.filter(loc => loc.endsWith('/translation')).length, 1003);
  assert.equal(new Set(locations).size, locations.length);
});

test('shared article locators do not duplicate pages or suppress distinct item links', async t => {
  const ids = ['shared-prefix-a', 'shared-prefix-b'];
  store.upsertEntries(ids.map(id => ({ id, sourceId: 'openai', title: 'Same headline' })));
  const messages = ids.map(id => store.addChatMessage(id, { author: 'Reader', content: id }));
  const server = await startTestServer(dataDir, { TRANSLATION_WORKER_DISABLED: '1' });
  t.after(() => stopServer(server));
  const xml = await (await fetch(`${server.baseUrl}/sitemap.xml`)).text();
  const path = `${server.baseUrl}/articles/same-headline--shared-prefi`;
  const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(locations.filter(loc => loc.startsWith(path)).sort(),
    [path, `${path}/chat`, ...messages.map(message => `${path}/chat/${message.id}`)].sort());
});
