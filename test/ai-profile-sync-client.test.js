const test = require('node:test');
const assert = require('node:assert/strict');
const appFunctions = require('./helpers/workspace-app');

// Values built inside the vm context have foreign prototypes; compare as plain JSON.
const eq = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);

const PRESETS = {
  deepseek: { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
  openai: { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-5' },
};

function createContext() {
  return appFunctions({
    SITE_AI_PROFILE_ID: 'site-default',
    DEFAULT_AI_PRESET_ID: 'deepseek',
    AI_SYNC_PROVIDER_TYPES: ['openai_compatible', 'anthropic_compatible'],
    AI_SYNC_MAX_LIVE_PROFILES: 50,
    AI_SYNC_SLOTS: ['default', 'translation', 'rewrite', 'agent', 'onepage'],
    AI_SYNC_PROFILE_FIELDS: ['name', 'provider', 'providerName', 'providerType', 'providerCategory', 'apiKeyUrl', 'baseUrl', 'model', 'temperature', 'maxTokens'],
    AI_SYNC_TEXT_LIMITS: { name: 80, provider: 80, providerName: 80, providerCategory: 40, apiKeyUrl: 500, model: 200 },
    AI_PROVIDER_MAP: PRESETS,
    URL,
    normalizeBaseUrl: value => String(value || '').trim().replace(/\/+$/, ''),
    normalizeProfile: raw => ({
      providerType: 'openai_compatible', providerCategory: '', apiKeyUrl: '', temperature: 0.7, maxTokens: 2000,
      ...raw,
      apiKey: String(raw.apiKey || ''),
      isDefault: Boolean(raw.isDefault),
    }),
  }, [
    'safeHttpUrl', 'aiProfileFingerprint', 'isSeedAiProfile', 'isSyncableAiProfile', 'aiProfileSyncPayload', 'aiProfileSyncSignature',
    'localAiSlotValues', 'diffAiProfileSync', 'applyAiProfileSyncRows', 'planFirstAiProfileSync',
    'guestAiImportCandidates', 'emptyAiSyncShadow',
  ]);
}

function profile(id, overrides = {}) {
  return {
    id,
    name: `Profile ${id}`,
    provider: 'openai',
    providerName: 'OpenAI',
    providerType: 'openai_compatible',
    providerCategory: '',
    apiKeyUrl: '',
    baseUrl: `https://${id}.example/v1`,
    model: `${id}-model`,
    temperature: 0.7,
    maxTokens: 2000,
    apiKey: `sk-local-${id}`,
    isDefault: false,
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function seed(overrides = {}) {
  return profile('ai-seed', {
    name: 'DeepSeek', provider: 'deepseek', providerName: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: '', isDefault: true, ...overrides,
  });
}

test('fingerprints ignore case and trailing slashes; seeds are recognised with or without a marker', () => {
  const app = createContext();
  assert.equal(
    app.aiProfileFingerprint(profile('a', { baseUrl: 'https://X.example/v1/', model: 'GPT-5' })),
    app.aiProfileFingerprint(profile('b', { baseUrl: 'https://x.example/v1', model: 'gpt-5' })),
  );
  assert.equal(app.isSeedAiProfile(seed({ origin: undefined })), true);
  assert.equal(app.isSeedAiProfile(seed({ origin: 'seed', apiKey: 'sk-1' })), true);
  assert.equal(app.isSeedAiProfile(seed({ apiKey: 'sk-1' })), false);
  assert.equal(app.isSeedAiProfile(seed({ model: 'deepseek-reasoner' })), false);
});

test('sync payloads never carry the API key or local-only flags, and long text is cut to server limits', () => {
  const app = createContext();
  const payload = app.aiProfileSyncPayload(profile('a', { name: 'x'.repeat(200), origin: 'seed' }));
  const json = JSON.stringify(payload);
  assert.equal(json.includes('sk-local'), false);
  assert.equal('apiKey' in payload || 'isDefault' in payload || 'origin' in payload, false);
  assert.equal(payload.name.length, 80);
  assert.equal(app.isSyncableAiProfile(profile('a', { baseUrl: 'not a url' })), false);
  assert.equal(app.isSyncableAiProfile(profile('a', { baseUrl: 'ftp://x.example' })), false);
  assert.equal(app.isSyncableAiProfile(profile('bad id!')), false);
  assert.equal(app.isSyncableAiProfile(profile('a')), true);
});

test('diff uploads new and edited profiles, deletions and changed slots, but not seeds or unchanged rows', () => {
  const app = createContext();
  const shadow = app.emptyAiSyncShadow();
  const kept = profile('kept');
  const edited = profile('edited', { model: 'new-model', updatedAt: 5000 });
  shadow.profiles.kept = { sig: app.aiProfileSyncSignature(kept), revision: 3, updatedAt: 2000 };
  shadow.profiles.edited = { sig: app.aiProfileSyncSignature(profile('edited')), revision: 4, updatedAt: 2000 };
  shadow.profiles.gone = { sig: 'x', revision: 5, updatedAt: 2000 };
  shadow.selections.agent = { profileId: 'kept', revision: 6 };

  const { profileChanges, selectionChanges } = app.diffAiProfileSync({
    profiles: [kept, edited, profile('fresh'), seed(), profile('broken', { baseUrl: '' })],
    slots: { default: 'fresh', translation: null, rewrite: null, agent: 'kept', onepage: 'site-default' },
    shadow,
    now: 9000,
  });
  eq(profileChanges.map(change => [change.id, change.baseRevision, change.deleted || false]), [
    ['gone', 5, true], ['edited', 4, false], ['fresh', 0, false],
  ]);
  assert.equal(profileChanges[1].updatedAt, 5000);
  assert.equal(JSON.stringify(profileChanges).includes('sk-local'), false);
  eq(selectionChanges.map(change => [change.slot, change.profileId]), [['default', 'fresh'], ['onepage', 'site-default']]);
});

test('an edit whose timestamp did not move past the server copy is stamped with now', () => {
  const app = createContext();
  const shadow = app.emptyAiSyncShadow();
  shadow.profiles.a = { sig: 'old', revision: 2, updatedAt: 7000 };
  const { profileChanges } = app.diffAiProfileSync({
    profiles: [profile('a', { updatedAt: 3000 })], slots: {}, shadow, now: 9000,
  });
  assert.equal(profileChanges[0].updatedAt, 9000);
});

test('slot values only point at syncable profiles or the site profile', () => {
  const app = createContext();
  const profiles = [seed(), profile('a')];
  const overrides = { translation: 'site-default', rewrite: 'ai-seed', agent: 'a', onepage: 'missing' };
  const values = app.localAiSlotValues(profiles, slot => overrides[slot] || null, new Set(['a']));
  eq({ ...values }, { default: null, translation: 'site-default', rewrite: null, agent: 'a', onepage: null });
});

test('server rows merge into local profiles, keep local keys by id, and remove deleted ones', () => {
  const app = createContext();
  const shadow = app.emptyAiSyncShadow();
  const local = [profile('a', { isDefault: true }), profile('b'), profile('c')];
  const rows = {
    revision: 9,
    profiles: [
      { ...profile('a', { model: 'server-model' }), apiKey: undefined, revision: 7, deletedAt: null },
      { id: 'b', deletedAt: 5000, revision: 8 },
      { ...profile('n'), apiKey: undefined, revision: 9, deletedAt: null },
    ],
    selections: [{ slot: 'agent', profileId: 'a', revision: 9 }],
  };
  const merged = app.applyAiProfileSyncRows(local, rows, shadow);
  eq(merged.map(item => item.id), ['a', 'c', 'n']);
  assert.equal(merged[0].model, 'server-model');
  assert.equal(merged[0].apiKey, 'sk-local-a');
  assert.equal(merged[0].isDefault, true);
  assert.equal(merged[2].apiKey, '');
  assert.equal(shadow.revision, 9);
  assert.equal('b' in shadow.profiles, false);
  assert.equal(shadow.profiles.a.revision, 7);
  eq({ ...shadow.selections.agent }, { profileId: 'a', revision: 9 });
});

test('profiles edited during an in-flight sync keep their local copy', () => {
  const app = createContext();
  const shadow = app.emptyAiSyncShadow();
  const local = [profile('a', { model: 'typed-meanwhile' })];
  const merged = app.applyAiProfileSyncRows(local, {
    revision: 2, profiles: [{ ...profile('a', { model: 'server' }), revision: 2, deletedAt: null }], selections: [],
  }, shadow, new Set(['a']));
  assert.equal(merged[0].model, 'typed-meanwhile');
  assert.equal(shadow.profiles.a.revision, 2);
});

test('first sync folds duplicate local profiles into server ids and drops untouched seeds', () => {
  const app = createContext();
  const server = [
    { ...profile('srv-1', { baseUrl: 'https://same.example/v1', model: 'm' }), apiKey: undefined, deletedAt: null },
    { ...profile('srv-2'), apiKey: undefined, deletedAt: null },
    { ...profile('srv-dead', { baseUrl: 'https://dead.example/v1', model: 'm' }), deletedAt: 10 },
  ];
  const local = [
    seed(),
    profile('loc-dup', { baseUrl: 'https://SAME.example/v1/', model: 'M', apiKey: 'sk-phone', isDefault: true }),
    profile('loc-dup-2', { baseUrl: 'https://same.example/v1', model: 'm', apiKey: 'sk-other' }),
    profile('loc-new'),
    profile('loc-dead-match', { baseUrl: 'https://dead.example/v1', model: 'm' }),
  ];
  const plan = app.planFirstAiProfileSync(local, server);
  eq(plan.profiles.map(item => item.id), ['srv-1', 'loc-new', 'loc-dead-match']);
  assert.equal(plan.profiles[0].apiKey, 'sk-phone');
  assert.equal(plan.profiles[0].isDefault, true);
  eq({ ...plan.remap }, { 'ai-seed': null, 'loc-dup': 'srv-1', 'loc-dup-2': 'srv-1' });
});

test('first sync against an empty account keeps everything, including the seed (which is never uploaded)', () => {
  const app = createContext();
  const plan = app.planFirstAiProfileSync([seed(), profile('a')], []);
  eq(plan.profiles.map(item => item.id), ['ai-seed', 'a']);
  eq({ ...plan.remap }, {});
});

test('guest import offers only non-seed profiles the account does not already have', () => {
  const app = createContext();
  const account = [profile('acct', { baseUrl: 'https://same.example/v1', model: 'm' })];
  const guest = [seed(), profile('g-dup', { baseUrl: 'https://same.example/v1/', model: 'M' }), profile('g-new')];
  eq(app.guestAiImportCandidates(guest, account).map(item => item.id), ['g-new']);
});

test('saved profiles are never treated as seeds; only untouched default-provider presets without a key are', () => {
  const app = createContext();
  assert.equal(app.isSeedAiProfile(seed({ origin: 'user' })), false);
  const openaiTemplate = profile('t', { name: 'OpenAI', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5', apiKey: '' });
  assert.equal(app.isSeedAiProfile(openaiTemplate), false);
});

test('unsafe key links and unknown provider types never reach the payload', () => {
  const app = createContext();
  assert.equal(app.aiProfileSyncPayload(profile('a', { apiKeyUrl: 'javascript:alert(1)' })).apiKeyUrl, '');
  assert.equal(app.aiProfileSyncPayload(profile('a', { apiKeyUrl: 'https://x.example/keys' })).apiKeyUrl, 'https://x.example/keys');
  assert.equal(app.isSyncableAiProfile(profile('a', { providerType: 'gemini_native' })), false);
});

test('new uploads stop at the account limit and report how many stayed local', () => {
  const app = createContext();
  const shadow = app.emptyAiSyncShadow();
  for (let i = 0; i < 49; i++) shadow.profiles[`k${i}`] = { sig: app.aiProfileSyncSignature(profile(`k${i}`)), revision: i + 1, updatedAt: 2000 };
  const profiles = [...Array.from({ length: 49 }, (_, i) => profile(`k${i}`)), profile('n1'), profile('n2'), profile('n3')];
  const { profileChanges, skipped } = app.diffAiProfileSync({ profiles, slots: {}, shadow, now: 9000 });
  eq(profileChanges.map(change => change.id), ['n1']);
  assert.equal(skipped, 2);
});

test('a profile deleted while the request was in flight is not revived by the response', () => {
  const app = createContext();
  const shadow = app.emptyAiSyncShadow();
  const merged = app.applyAiProfileSyncRows([], {
    revision: 3, profiles: [{ ...profile('a'), revision: 3, deletedAt: null }], selections: [],
  }, shadow, new Set(['a']));
  eq(merged, []);
  assert.equal(shadow.profiles.a.revision, 3);
  const { profileChanges } = app.diffAiProfileSync({ profiles: merged, slots: {}, shadow, now: 9000 });
  eq(profileChanges.map(change => [change.id, change.deleted, change.baseRevision]), [['a', true, 3]]);
});

test('first sync lets exact ids claim first and folds keys and default flags from duplicates', () => {
  const app = createContext();
  const server = [{ ...profile('srv-1', { baseUrl: 'https://same.example/v1', model: 'm' }), apiKey: undefined, deletedAt: null }];
  const local = [
    profile('loc-a', { baseUrl: 'https://same.example/v1', model: 'm', apiKey: '', isDefault: true }),
    profile('srv-1', { baseUrl: 'https://same.example/v1', model: 'm', apiKey: '' }),
    profile('loc-b', { baseUrl: 'https://same.example/v1', model: 'm', apiKey: 'sk-from-b' }),
  ];
  const plan = app.planFirstAiProfileSync(local, server);
  eq(plan.profiles.map(item => [item.id, item.apiKey, item.isDefault]), [['srv-1', 'sk-from-b', true]]);
  eq(plan.remap, { 'loc-a': 'srv-1', 'loc-b': 'srv-1' });
});

test('slots pointing at a profile kept local by the limit are not sent', () => {
  const app = createContext();
  const shadow = app.emptyAiSyncShadow();
  for (let i = 0; i < 50; i++) shadow.profiles[`k${i}`] = { sig: app.aiProfileSyncSignature(profile(`k${i}`)), revision: i + 1, updatedAt: 2000 };
  const profiles = [...Array.from({ length: 50 }, (_, i) => profile(`k${i}`)), profile('n1', { isDefault: true })];
  const { selectionChanges, skipped } = app.diffAiProfileSync({
    profiles, slots: { default: 'n1', agent: 'n1', translation: 'k3' }, shadow, now: 9000,
  });
  assert.equal(skipped, 1);
  eq(selectionChanges.map(change => [change.slot, change.profileId]), [['translation', 'k3']]);
});

test('an exact local id keeps its own key even when a duplicate comes first', () => {
  const app = createContext();
  const server = [{ ...profile('srv-1', { baseUrl: 'https://same.example/v1', model: 'm' }), apiKey: undefined, deletedAt: null }];
  const local = [
    profile('loc-a', { baseUrl: 'https://same.example/v1', model: 'm', apiKey: 'sk-from-loc-a' }),
    profile('srv-1', { baseUrl: 'https://same.example/v1', model: 'm', apiKey: 'sk-exact' }),
  ];
  const plan = app.planFirstAiProfileSync(local, server);
  eq(plan.profiles.map(item => [item.id, item.apiKey]), [['srv-1', 'sk-exact']]);
});
