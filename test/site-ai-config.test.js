const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { createTempDataDir } = require('./helpers/temp-data-dir');

const dataDir = createTempDataDir('site-ai-config-');
process.env.NAMOO_READER_DATA_DIR = dataDir;
process.env.PERIODICALS_MODE = 'off';
process.env.AI_SECRETS_KEY = 'site-ai-config-secrets-key-0123456789';
process.env.AI_PROVIDER = 'deepseek';
process.env.DEEPSEEK_API_KEY = 'env-deepseek-key';
process.env.DEEPSEEK_MODEL = 'deepseek-v4-flash';
process.env.DEEPSEEK_BASE_URL = 'https://api.deepseek.com/v1';
delete process.env.AI_MAX_TOKENS;
delete process.env.AI_TEMPERATURE;

const store = require('../lib/store');
const deepseek = require('../lib/deepseek');

test.after(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function seed() {
  store.siteAi.setRouting({});
  for (const provider of store.siteAi.listProviders()) store.siteAi.deleteProvider(provider.id);
  store.siteAi.saveProvider({
    id: 'deepseek',
    name: 'DeepSeek 自管',
    providerType: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'managed-deepseek-key',
    models: ['deepseek-v4-pro'],
    availableModels: ['deepseek-v4-pro'],
  }, { create: true });
  store.siteAi.saveProvider({
    id: 'claude',
    name: 'Claude',
    providerType: 'anthropic_compatible',
    baseUrl: 'https://api.anthropic.com',
    apiKey: 'managed-claude-key',
    models: ['claude-test'],
    availableModels: ['claude-test'],
  }, { create: true });
}

test('without managed routing the site AI falls back to the environment', () => {
  store.siteAi.setRouting({});
  const config = deepseek.getConfig({ task: 'rewrite' });

  assert.equal(config.provider, 'deepseek');
  assert.equal(config.model, 'deepseek-v4-flash');
  assert.equal(config.apiKey, 'env-deepseek-key');
  assert.equal(Boolean(config.managed), false);
});

test('managed routing overrides the environment and is not locked to one DeepSeek model', () => {
  seed();
  store.siteAi.setRouting({
    default: { providerId: 'deepseek', model: 'deepseek-v4-pro' },
    tasks: { rewrite: { providerId: 'claude', model: 'claude-test' } },
  });

  const fallback = deepseek.getConfig();
  assert.equal(fallback.managed, true);
  assert.equal(fallback.provider, 'deepseek');
  assert.equal(fallback.providerTitle, 'DeepSeek 自管');
  assert.equal(fallback.model, 'deepseek-v4-pro');
  assert.equal(fallback.apiKey, 'managed-deepseek-key');
  assert.equal(fallback.configured, true);
  assert.equal(deepseek.getConfig({ task: 'chat' }).model, 'deepseek-v4-pro');

  const rewrite = deepseek.getConfig({ task: 'rewrite' });
  assert.equal(rewrite.provider, 'claude');
  assert.equal(rewrite.providerType, 'anthropic_compatible');
  assert.equal(rewrite.baseUrl, 'https://api.anthropic.com');
  assert.equal(rewrite.model, 'claude-test');
  assert.equal(rewrite.apiKey, 'managed-claude-key');
});

test('a queued job resolves its recorded managed provider and model without a key', () => {
  seed();
  store.siteAi.setRouting({ default: { providerId: 'deepseek', model: 'deepseek-v4-pro' } });

  const config = deepseek.getConfig({ provider: 'claude', model: 'claude-job-model', temperature: 0.15, maxTokens: 3000 });
  assert.equal(config.managed, true);
  assert.equal(config.provider, 'claude');
  assert.equal(config.model, 'claude-job-model');
  assert.equal(config.apiKey, 'managed-claude-key');
  assert.equal(config.temperature, 0.15);
  assert.equal(config.maxTokens, 3000);
});

test('a browser-owned key always wins over managed routing', () => {
  seed();
  store.siteAi.setRouting({ default: { providerId: 'claude', model: 'claude-test' } });

  const config = deepseek.getConfig({
    task: 'rewrite',
    apiKey: 'caller-owned-key',
    provider: 'openai-compatible',
    providerType: 'openai_compatible',
    baseUrl: 'https://gateway.example/v1',
    model: 'caller-model',
  });
  assert.equal(Boolean(config.managed), false);
  assert.equal(config.apiKey, 'caller-owned-key');
  assert.equal(config.baseUrl, 'https://gateway.example/v1');
  assert.equal(config.model, 'caller-model');
});

test('managed providers still refuse private network base URLs at use time', () => {
  seed();
  store.siteAi.saveProvider({ id: 'claude', baseUrl: 'https://192.168.1.10/v1' });
  store.siteAi.setRouting({ default: { providerId: 'claude', model: 'claude-test' } });

  assert.throws(() => deepseek.getConfig(), /内网地址/);
});

test('managed site rewrite sends the routed model with the draft token budget', async () => {
  seed();
  store.siteAi.setRouting({ default: { providerId: 'deepseek', model: 'deepseek-v4-pro' } });
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url: String(url), headers: options.headers, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ error: { message: 'stop here' } }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await assert.rejects(deepseek.rewriteEntry({
      id: 'managed-rewrite-entry',
      title: 'A managed route test entry',
      link: 'https://example.com/post',
      content: '<p>Some sufficiently long English body text for the rewrite input.</p>',
    }, { force: true }));
  } finally {
    global.fetch = originalFetch;
  }

  assert.equal(request.url, 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(request.body.model, 'deepseek-v4-pro');
  assert.equal(request.body.max_tokens, 7000);
  assert.equal(JSON.stringify(request.headers).includes('managed-deepseek-key'), true);
});
