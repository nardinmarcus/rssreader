const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { createAiProfileStore, MAX_LIVE_PROFILES, TOMBSTONE_RETENTION_MS } = require('../lib/ai-profile-store');

const T0 = 1_765_000_000_000;

function createStore() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY)');
  db.exec("INSERT INTO users (id) VALUES ('u1'), ('u2')");
  let clock = T0;
  const store = createAiProfileStore(db, { now: () => clock });
  return { db, store, tick: (ms = 1000) => { clock += ms; return clock; }, now: () => clock };
}

function profile(overrides = {}) {
  return {
    id: 'ai-1',
    name: 'DeepSeek',
    provider: 'deepseek',
    providerName: 'DeepSeek',
    providerType: 'openai_compatible',
    providerCategory: 'global',
    apiKeyUrl: 'https://platform.deepseek.com/api_keys',
    baseUrl: 'https://api.deepseek.com/v1/',
    model: 'deepseek-chat',
    temperature: 0.7,
    maxTokens: 2000,
    createdAt: T0 - 5000,
    updatedAt: T0 - 1000,
    baseRevision: 0,
    ...overrides,
  };
}

test('new profiles and selections are stored without any key column and returned by revision', () => {
  const { db, store } = createStore();
  const result = store.sync('u1', {
    profiles: [profile()],
    selections: [{ slot: 'default', profileId: 'ai-1', updatedAt: T0 - 500 }],
  });
  assert.deepEqual(result.results.map(item => item.status), ['applied', 'applied']);
  assert.equal(result.revision, 2);
  assert.equal(result.profiles[0].baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(result.profiles[0].revision, 1);
  assert.deepEqual(result.selections, [{ slot: 'default', profileId: 'ai-1', updatedAt: T0 - 500, revision: 2 }]);

  const columns = db.prepare('PRAGMA table_info(user_ai_profiles)').all().map(column => column.name);
  assert.equal(columns.some(name => /key/i.test(name) && name !== 'api_key_url'), false);

  assert.equal(store.snapshot('u1', 1).profiles.length, 0);
  assert.equal(store.snapshot('u1', 1).selections.length, 1);
  assert.equal(store.snapshot('u2').revision, 0);
});

test('any key-like field anywhere in the request is rejected before writing', () => {
  const { store } = createStore();
  for (const body of [
    { profiles: [profile({ apiKey: 'sk-should-never-arrive' })] },
    { profiles: [profile({ api_key: 'sk-x' })] },
    { profiles: [profile({ nested: { token: 'x' } })] },
    { selections: [{ slot: 'agent', profileId: 'ai-1', updatedAt: T0, secret: 'x' }] },
    { apiKey: 'sk-top-level' },
    { profiles: [profile({ secretKey: 'x' })] },
    { profiles: [profile({ authToken: 'x' })] },
    { profiles: [profile({ 'x-api-key': 'x' })] },
    { profiles: [profile({ openaiApiKey: 'x' })] },
  ]) {
    assert.throws(() => store.sync('u1', body), error => error.statusCode === 400 && /API Key/.test(error.message));
  }
  assert.equal(store.snapshot('u1').profiles.length, 0);
});

test('over-deep bodies are refused instead of skipping the key scan', () => {
  const { store } = createStore();
  assert.throws(() => store.sync('u1', { a: { b: { c: { d: { e: { f: { g: { apiKey: 'sk-deep' } } } } } } } }), /结构过深/);
});

test('key links that are not http(s) are stored empty', () => {
  const { store } = createStore();
  store.sync('u1', { profiles: [profile({ apiKeyUrl: 'javascript:alert(1)' })] });
  assert.equal(store.snapshot('u1').profiles[0].apiKeyUrl, '');
});

test('validation rejects bad ids, base URLs and slots', () => {
  const { store } = createStore();
  assert.throws(() => store.sync('u1', { profiles: [profile({ id: 'bad id!' })] }), /id 无效/);
  assert.throws(() => store.sync('u1', { profiles: [profile({ baseUrl: 'ftp://x.example' })] }), /http 或 https/);
  assert.throws(() => store.sync('u1', { profiles: [profile({ baseUrl: 'https://user:pw@x.example' })] }), /账号信息/);
  assert.throws(() => store.sync('u1', { profiles: [profile({ model: '' })] }), /model/);
  assert.throws(() => store.sync('u1', { selections: [{ slot: 'periodical', profileId: null, updatedAt: T0 }] }), /slot/);
  assert.throws(() => store.sync('u1', { profiles: [profile({ providerType: 'magic' })] }), /providerType/);
});

test('an edit based on the current revision always applies, even with an older clock', () => {
  const { store } = createStore();
  store.sync('u1', { profiles: [profile({ updatedAt: T0 - 100 })] });
  const result = store.sync('u1', { profiles: [profile({ model: 'deepseek-reasoner', updatedAt: T0 - 9000, baseRevision: 1 })] });
  assert.equal(result.results[0].status, 'applied');
  assert.equal(store.snapshot('u1').profiles[0].model, 'deepseek-reasoner');
});

test('a stale edit wins only when it was made later; ties keep the server copy', () => {
  const { store } = createStore();
  store.sync('u1', { profiles: [profile({ updatedAt: T0 - 1000 })] });
  store.sync('u1', { profiles: [profile({ model: 'from-phone', updatedAt: T0 - 500, baseRevision: 1 })] });

  const older = store.sync('u1', { profiles: [profile({ model: 'from-laptop-older', updatedAt: T0 - 800, baseRevision: 1 })] });
  assert.equal(older.results[0].status, 'stale');
  assert.equal(store.snapshot('u1').profiles[0].model, 'from-phone');

  const tie = store.sync('u1', { profiles: [profile({ model: 'tie', updatedAt: T0 - 500, baseRevision: 1 })] });
  assert.equal(tie.results[0].status, 'stale');

  const newer = store.sync('u1', { profiles: [profile({ model: 'from-laptop-newer', updatedAt: T0 - 100, baseRevision: 1 })] });
  assert.equal(newer.results[0].status, 'applied');
  assert.equal(store.snapshot('u1').profiles[0].model, 'from-laptop-newer');
});

test('client clocks ahead of the server are clamped so they cannot win forever', () => {
  const { store, now } = createStore();
  store.sync('u1', { profiles: [profile({ updatedAt: now() + 10 * 365 * 24 * 3600 * 1000 })] });
  assert.equal(store.snapshot('u1').profiles[0].updatedAt, now());
});

test('deleting a profile leaves a tombstone and clears selections that pointed at it', () => {
  const { store, tick } = createStore();
  store.sync('u1', {
    profiles: [profile(), profile({ id: 'ai-2', name: 'Other' })],
    selections: [
      { slot: 'default', profileId: 'ai-1', updatedAt: T0 - 10 },
      { slot: 'agent', profileId: 'ai-1', updatedAt: T0 - 10 },
      { slot: 'onepage', profileId: 'site-default', updatedAt: T0 - 10 },
    ],
  });
  const at = tick();
  const result = store.sync('u1', { since: 5, profiles: [{ id: 'ai-1', deleted: true, updatedAt: at, baseRevision: 1 }] });
  const deleted = result.profiles.find(item => item.id === 'ai-1');
  assert.equal(deleted.deletedAt, at);
  const slots = Object.fromEntries(result.selections.map(item => [item.slot, item.profileId]));
  assert.deepEqual(slots, { default: null, agent: null });
  assert.equal(store.snapshot('u1').selections.find(item => item.slot === 'onepage').profileId, 'site-default');
});

test('a later edit revives a deleted profile; an older one does not', () => {
  const { store } = createStore();
  store.sync('u1', { profiles: [profile({ updatedAt: T0 - 1000 })] });
  store.sync('u1', { profiles: [{ id: 'ai-1', deleted: true, updatedAt: T0 - 500, baseRevision: 1 }] });
  const older = store.sync('u1', { profiles: [profile({ updatedAt: T0 - 700, baseRevision: 1 })] });
  assert.equal(older.results[0].status, 'stale');
  assert.notEqual(store.snapshot('u1').profiles[0].deletedAt, null);
  const newer = store.sync('u1', { profiles: [profile({ updatedAt: T0 - 100, baseRevision: 1 })] });
  assert.equal(newer.results[0].status, 'applied');
  assert.equal(store.snapshot('u1').profiles[0].deletedAt, null);
});

test('selections pointing at unknown or deleted profiles are stored as no selection', () => {
  const { store } = createStore();
  const result = store.sync('u1', { selections: [{ slot: 'translation', profileId: 'ai-missing', updatedAt: T0 }] });
  assert.equal(result.selections[0].profileId, null);
});

test('tombstones older than the retention window are purged, except the newest row', () => {
  const { store, tick } = createStore();
  store.sync('u1', { profiles: [profile(), profile({ id: 'ai-2' })] });
  store.sync('u1', { profiles: [{ id: 'ai-1', deleted: true, updatedAt: T0, baseRevision: 1 }] });
  tick(TOMBSTONE_RETENTION_MS + 1000);
  store.sync('u1', {});
  assert.equal(store.currentRevision('u1'), 3);
  assert.deepEqual(store.snapshot('u1').profiles.map(item => item.id).sort(), ['ai-1', 'ai-2']);

  store.sync('u1', { profiles: [profile({ id: 'ai-2', model: 'touch', updatedAt: T0 + TOMBSTONE_RETENTION_MS, baseRevision: 2 })] });
  assert.deepEqual(store.snapshot('u1').profiles.map(item => item.id), ['ai-2']);
  assert.equal(store.currentRevision('u1'), 4);
});

test('live profile count is capped and the whole request rolls back', () => {
  const { store } = createStore();
  const many = Array.from({ length: MAX_LIVE_PROFILES }, (_, index) => profile({ id: `ai-${index}` }));
  store.sync('u1', { profiles: many });
  assert.throws(
    () => store.sync('u1', { selections: [{ slot: 'agent', profileId: 'ai-0', updatedAt: T0 }], profiles: [profile({ id: 'ai-extra' })] }),
    /最多同步/,
  );
  assert.equal(store.snapshot('u1').selections.length, 0);
  assert.equal(store.snapshot('u1').profiles.length, MAX_LIVE_PROFILES);
});

test('users are isolated and their rows go away with the account', () => {
  const { db, store } = createStore();
  store.sync('u1', { profiles: [profile()] });
  assert.equal(store.snapshot('u2').profiles.length, 0);
  db.exec("DELETE FROM users WHERE id = 'u1'");
  assert.equal(store.snapshot('u1').profiles.length, 0);
});

test('deleting a profile and moving its slots elsewhere in the same batch keeps the new choice', () => {
  const { store, tick } = createStore();
  store.sync('u1', {
    profiles: [profile(), profile({ id: 'ai-2' })],
    selections: [
      { slot: 'default', profileId: 'ai-1', updatedAt: T0 - 10 },
      { slot: 'agent', profileId: 'ai-1', updatedAt: T0 - 10 },
      { slot: 'rewrite', profileId: 'ai-1', updatedAt: T0 - 10 },
    ],
  });
  const at = tick();
  const result = store.sync('u1', {
    profiles: [{ id: 'ai-1', deleted: true, updatedAt: at, baseRevision: 1 }],
    selections: [
      { slot: 'default', profileId: 'ai-2', updatedAt: at, baseRevision: 3 },
      { slot: 'agent', profileId: 'ai-2', updatedAt: at, baseRevision: 4 },
    ],
  });
  assert.deepEqual(result.results.map(item => item.status), ['applied', 'applied', 'applied']);
  const slots = Object.fromEntries(store.snapshot('u1').selections.map(item => [item.slot, item.profileId]));
  assert.deepEqual(slots, { default: 'ai-2', agent: 'ai-2', rewrite: null });
});

test('a losing change gets the winning row back even when it is older than since', () => {
  const { store } = createStore();
  store.sync('u1', { profiles: [profile({ updatedAt: T0 - 1000 })] });
  store.sync('u1', { profiles: [{ id: 'ai-1', deleted: true, updatedAt: T0 - 100, baseRevision: 1 }] });
  const result = store.sync('u1', { since: 2, profiles: [profile({ updatedAt: T0 - 500, baseRevision: 0 })] });
  assert.equal(result.results[0].status, 'stale');
  assert.equal(result.profiles.length, 1);
  assert.notEqual(result.profiles[0].deletedAt, null);

  store.sync('u1', { selections: [{ slot: 'agent', profileId: null, updatedAt: T0 - 50 }] });
  const slot = store.sync('u1', { since: 99, selections: [{ slot: 'agent', profileId: null, updatedAt: T0 - 900, baseRevision: 0 }] });
  assert.equal(slot.results[0].status, 'stale');
  assert.equal(slot.selections.length, 1);
});

test('a profile deleted and revived in one batch keeps the selections pointing at it', () => {
  const { store, tick } = createStore();
  store.sync('u1', { profiles: [profile()], selections: [{ slot: 'agent', profileId: 'ai-1', updatedAt: T0 - 10 }] });
  const at = tick();
  store.sync('u1', {
    profiles: [
      { id: 'ai-1', deleted: true, updatedAt: at, baseRevision: 1 },
      profile({ updatedAt: at, baseRevision: 3 }),
    ],
  });
  const snap = store.snapshot('u1');
  assert.equal(snap.profiles[0].deletedAt, null);
  assert.equal(snap.selections.find(item => item.slot === 'agent').profileId, 'ai-1');
});
