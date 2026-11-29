const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { createSiteAiStore } = require('../lib/site-ai-store');

const SECRET = 'unit-test-secrets-key-0123456789';

function createStore(env = { AI_SECRETS_KEY: SECRET }) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  return { db, siteAi: createSiteAiStore(db, { env, now: () => 1_700_000_000_000 }) };
}

function provider(overrides = {}) {
  return {
    id: 'openrouter',
    name: 'OpenRouter',
    providerType: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-site-secret-value-9876',
    models: ['vendor/model-a', 'vendor/model-b'],
    ...overrides,
  };
}

test('provider API keys are encrypted at rest and never returned by list or get', () => {
  const { db, siteAi } = createStore();
  const saved = siteAi.saveProvider(provider(), { actorId: 'admin-1', create: true });

  assert.equal(saved.hasKey, true);
  assert.equal(saved.keyUsable, true);
  assert.equal(saved.keyHint, '9876');
  assert.equal(JSON.stringify(siteAi.listProviders()).includes('sk-site-secret-value'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(siteAi.getProvider('openrouter'), 'apiKey'), false);

  const row = db.prepare('SELECT * FROM site_ai_providers WHERE id = ?').get('openrouter');
  assert.equal(JSON.stringify(row).includes('sk-site-secret-value'), false);
  assert.match(row.api_key_cipher, /^v1:/);
  assert.equal(row.updated_by, 'admin-1');
});

test('saving a key without AI_SECRETS_KEY fails closed', () => {
  const { db, siteAi } = createStore({});

  assert.equal(siteAi.secretsKeyConfigured(), false);
  assert.throws(
    () => siteAi.saveProvider(provider(), { create: true }),
    error => error.statusCode === 409 && /AI_SECRETS_KEY/.test(error.message)
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM site_ai_providers').get().count, 0);
});

test('a key encrypted under another secret or copied to another provider is unusable', () => {
  const { db, siteAi } = createStore();
  siteAi.saveProvider(provider(), { create: true });
  siteAi.saveProvider(provider({ id: 'other', name: 'Other', apiKey: 'sk-other-key-1111' }), { create: true });
  siteAi.setRouting({ default: { providerId: 'other', model: 'vendor/model-a' } });

  const rotated = createSiteAiStore(db, { env: { AI_SECRETS_KEY: 'a-different-secret-0123456789' } });
  assert.equal(rotated.resolve({}).apiKey, '');
  assert.equal(rotated.getProvider('other').keyUsable, false);

  const stolen = db.prepare('SELECT api_key_cipher FROM site_ai_providers WHERE id = ?').get('openrouter').api_key_cipher;
  db.prepare('UPDATE site_ai_providers SET api_key_cipher = ? WHERE id = ?').run(stolen, 'other');
  assert.equal(siteAi.resolve({}).apiKey, '');
});

test('updating without a new key keeps the stored key', () => {
  const { siteAi } = createStore();
  siteAi.saveProvider(provider(), { create: true });
  const updated = siteAi.saveProvider({ id: 'openrouter', name: 'Renamed', models: ['vendor/model-c'] });

  assert.equal(updated.name, 'Renamed');
  assert.deepEqual(updated.models, ['vendor/model-c']);
  assert.equal(updated.keyHint, '9876');
  assert.equal(siteAi.resolve({ providerId: 'openrouter', model: 'vendor/model-c' }).apiKey, 'sk-site-secret-value-9876');
});

test('routing resolves a task override first and the default otherwise', () => {
  const { siteAi } = createStore();
  siteAi.saveProvider(provider(), { create: true });
  siteAi.saveProvider(provider({ id: 'claude', name: 'Claude', providerType: 'anthropic_compatible', baseUrl: 'https://api.anthropic.com', apiKey: 'sk-ant-2222' }), { create: true });

  assert.equal(siteAi.resolve({ task: 'rewrite' }), null);

  const routing = siteAi.setRouting({
    default: { providerId: 'openrouter', model: 'vendor/model-a' },
    tasks: { rewrite: { providerId: 'claude', model: 'claude-test' }, chat: null },
  });
  assert.deepEqual(routing.default, { providerId: 'openrouter', model: 'vendor/model-a' });
  assert.deepEqual(routing.tasks.rewrite, { providerId: 'claude', model: 'claude-test' });
  assert.equal(routing.tasks.chat, null);

  const rewrite = siteAi.resolve({ task: 'rewrite' });
  assert.equal(rewrite.id, 'claude');
  assert.equal(rewrite.model, 'claude-test');
  assert.equal(rewrite.providerType, 'anthropic_compatible');
  assert.equal(rewrite.apiKey, 'sk-ant-2222');

  const chat = siteAi.resolve({ task: 'chat' });
  assert.equal(chat.id, 'openrouter');
  assert.equal(chat.model, 'vendor/model-a');
  assert.equal(siteAi.resolve({}).id, 'openrouter');
});

test('routing rejects unknown tasks, missing providers, and overrides without a default', () => {
  const { siteAi } = createStore();
  siteAi.saveProvider(provider(), { create: true });

  assert.throws(() => siteAi.setRouting({ default: { providerId: 'missing', model: 'm' } }), /供应商不存在/);
  assert.throws(() => siteAi.setRouting({ default: { providerId: 'openrouter', model: '' } }), /同时选择/);
  assert.throws(
    () => siteAi.setRouting({ default: { providerId: 'openrouter', model: 'm' }, tasks: { unknown: { providerId: 'openrouter', model: 'm' } } }),
    /未知的 AI 任务/
  );
  assert.throws(() => siteAi.setRouting({ tasks: { chat: { providerId: 'openrouter', model: 'm' } } }), /先设置默认模型/);
  assert.equal(siteAi.getRouting().default, null);
});

test('a routed provider cannot be deleted or disabled until routing is cleared', () => {
  const { siteAi } = createStore();
  siteAi.saveProvider(provider(), { create: true });
  siteAi.setRouting({ default: { providerId: 'openrouter', model: 'vendor/model-a' } });

  assert.throws(() => siteAi.deleteProvider('openrouter'), error => error.statusCode === 409);
  assert.throws(() => siteAi.saveProvider({ id: 'openrouter', enabled: false }), error => error.statusCode === 409);

  siteAi.setRouting({});
  assert.equal(siteAi.resolve({}), null);
  siteAi.deleteProvider('openrouter');
  assert.deepEqual(siteAi.listProviders(), []);
});

test('provider identity and creation are validated', () => {
  const { siteAi } = createStore();

  assert.throws(() => siteAi.saveProvider(provider({ id: 'Bad ID!' }), { create: true }), /供应商 ID/);
  assert.throws(() => siteAi.saveProvider(provider({ apiKey: '' }), { create: true }), /API Key/);
  assert.throws(() => siteAi.saveProvider(provider({ providerType: 'grpc' }), { create: true }), /暂只支持/);
  assert.throws(() => siteAi.saveProvider(provider({ id: 'missing' })), error => error.statusCode === 404);
  siteAi.saveProvider(provider(), { create: true });
  assert.throws(() => siteAi.saveProvider(provider(), { create: true }), error => error.statusCode === 409);
});
