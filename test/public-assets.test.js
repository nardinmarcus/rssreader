const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createTempDataDir } = require('./helpers/temp-data-dir');
const { startTestServer, stopServer } = require('./helpers/test-server');
const { resolveDataPaths } = require('../lib/data-paths');

const dataDir = createTempDataDir('public-assets-');
process.env.NAMOO_READER_DATA_DIR = dataDir;
const store = require('../lib/store');

test('directory, RSS and sitemap keep their own limits and refresh together on withdrawal', async t => {
  const id = 'public-entry-001';
  const query = 'needle '.repeat(10).trim();
  store.upsertEntries([{ id, title: 'News & Updates', sourceId: 'openai', summary: query }]);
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
