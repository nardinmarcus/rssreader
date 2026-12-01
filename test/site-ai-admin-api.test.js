const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { createTempDataDir } = require('./helpers/temp-data-dir');

const projectDir = path.join(__dirname, '..');
const preloadPath = path.join(__dirname, 'helpers', 'mock-ai-preload.js');
const SITE_KEY = 'sk-managed-site-key-must-not-leak-4321';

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

async function startServer(dataDir, env = {}) {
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
      ADMIN_EMAIL: 'admin@example.com',
      ADMIN_PASSWORD: 'test-password-123',
      ADMIN_NAME: '大月 Namoo',
      COOKIE_SECURE: '0',
      UMAMI_SRC: '',
      UMAMI_WEBSITE_ID: '',
      AI_PROVIDER: 'deepseek',
      DEEPSEEK_API_KEY: '',
      AI_API_KEY: '',
      AI_SECRETS_KEY: 'admin-api-test-secrets-key-0123456789',
      NODE_OPTIONS: `--require=${preloadPath}`,
      ...env,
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
      if (response.ok) return { child, baseUrl, logs };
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

async function jsonRequest(baseUrl, pathname, { method = 'GET', cookie = '', body } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let parsed = null;
  try { parsed = await response.json(); } catch { parsed = null; }
  return { response, body: parsed };
}

async function adminCookie(baseUrl) {
  const { response, body } = await jsonRequest(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@example.com', password: 'test-password-123' },
  });
  assert.equal(response.status, 200, JSON.stringify(body));
  return String(response.headers.get('set-cookie') || '').split(';')[0];
}

test('administrators manage site AI providers and routing without the key ever leaving the server', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('site-ai-admin-');
  let server = null;
  try {
    server = await startServer(dataDir);
    const anonymous = await jsonRequest(server.baseUrl, '/api/admin/ai');
    assert.equal(anonymous.response.status, 401);
    const anonymousWrite = await jsonRequest(server.baseUrl, '/api/admin/ai/routing', { method: 'PUT', body: {} });
    assert.equal(anonymousWrite.response.status, 401);

    const cookie = await adminCookie(server.baseUrl);
    const initial = await jsonRequest(server.baseUrl, '/api/admin/ai', { cookie });
    assert.equal(initial.response.status, 200, JSON.stringify(initial.body));
    assert.equal(initial.body.secretsKeyConfigured, true);
    assert.deepEqual(initial.body.providers, []);
    assert.equal(initial.body.routing.default, null);
    assert.equal(initial.body.siteAi.configured, false);
    assert.deepEqual(initial.body.tasks.map(task => task.key), ['title', 'translation', 'rewrite', 'onepage', 'chat', 'periodical']);

    const privateUrl = await jsonRequest(server.baseUrl, '/api/admin/ai/providers', {
      method: 'POST',
      cookie,
      body: { id: 'intranet', name: 'Intranet', baseUrl: 'https://10.0.0.8/v1', apiKey: SITE_KEY },
    });
    assert.equal(privateUrl.response.status, 400);
    assert.match(privateUrl.body.error, /内网地址/);

    const created = await jsonRequest(server.baseUrl, '/api/admin/ai/providers', {
      method: 'POST',
      cookie,
      body: {
        id: 'mock',
        name: 'Mock 供应商',
        providerType: 'openai_compatible',
        baseUrl: 'https://mock-ai.example/v1',
        apiKey: SITE_KEY,
        models: ['mock-model-a', 'mock-model-b'],
      },
    });
    assert.equal(created.response.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.provider.keyHint, '4321');
    assert.equal(JSON.stringify(created.body).includes(SITE_KEY), false);

    const tested = await jsonRequest(server.baseUrl, '/api/admin/ai/providers/mock/test', {
      method: 'POST',
      cookie,
      body: { model: 'mock-model-a' },
    });
    assert.equal(tested.response.status, 200, JSON.stringify(tested.body));
    assert.equal(tested.body.success, true);
    assert.equal(tested.body.model, 'mock-model-a');

    const routed = await jsonRequest(server.baseUrl, '/api/admin/ai/routing', {
      method: 'PUT',
      cookie,
      body: {
        default: { providerId: 'mock', model: 'mock-model-a' },
        tasks: { rewrite: { providerId: 'mock', model: 'mock-model-b' } },
      },
    });
    assert.equal(routed.response.status, 200, JSON.stringify(routed.body));
    assert.deepEqual(routed.body.routing.tasks.rewrite, { providerId: 'mock', model: 'mock-model-b' });

    const me = await jsonRequest(server.baseUrl, '/api/me', { cookie });
    assert.equal(me.body.siteAi.configured, true);
    assert.equal(me.body.siteAi.managed, true);
    assert.equal(me.body.siteAi.provider, 'mock');
    assert.equal(me.body.siteAi.providerTitle, 'Mock 供应商');
    assert.equal(me.body.siteAi.model, 'mock-model-a');
    assert.equal(JSON.stringify(me.body).includes(SITE_KEY), false);

    const blockedDelete = await jsonRequest(server.baseUrl, '/api/admin/ai/providers/mock', { method: 'DELETE', cookie });
    assert.equal(blockedDelete.response.status, 409);

    const cleared = await jsonRequest(server.baseUrl, '/api/admin/ai/routing', { method: 'PUT', cookie, body: {} });
    assert.equal(cleared.body.siteAi.managed, false);
    const removed = await jsonRequest(server.baseUrl, '/api/admin/ai/providers/mock', { method: 'DELETE', cookie });
    assert.equal(removed.response.status, 200, JSON.stringify(removed.body));
    assert.deepEqual(removed.body.providers, []);

    assert.equal(server.logs.join('').includes(SITE_KEY), false);
    await stopServer(server);
    server = null;
    for (const file of fs.readdirSync(dataDir)) {
      const full = path.join(dataDir, file);
      if (fs.statSync(full).isFile()) assert.equal(fs.readFileSync(full).includes(SITE_KEY), false, file);
    }
    const database = new DatabaseSync(path.join(dataDir, 'qmreader.sqlite'));
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM site_ai_providers').get().count, 0);
    database.close();
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('providers cannot be saved when the secrets key is absent', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('site-ai-admin-nokey-');
  let server = null;
  try {
    server = await startServer(dataDir, { AI_SECRETS_KEY: '' });
    const cookie = await adminCookie(server.baseUrl);
    const state = await jsonRequest(server.baseUrl, '/api/admin/ai', { cookie });
    assert.equal(state.body.secretsKeyConfigured, false);
    const created = await jsonRequest(server.baseUrl, '/api/admin/ai/providers', {
      method: 'POST',
      cookie,
      body: { id: 'mock', name: 'Mock', baseUrl: 'https://mock-ai.example/v1', apiKey: SITE_KEY },
    });
    assert.equal(created.response.status, 409);
    assert.match(created.body.error, /AI_SECRETS_KEY/);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('provider models are fetched by the server and only fetched models can be enabled or routed', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('site-ai-admin-models-');
  let server = null;
  try {
    server = await startServer(dataDir);
    const cookie = await adminCookie(server.baseUrl);
    const draft = { name: 'Mock 供应商', providerType: 'openai_compatible', baseUrl: 'https://mock-ai.example/v1', apiKey: SITE_KEY };

    const preview = await jsonRequest(server.baseUrl, '/api/admin/ai/providers/models-preview', { method: 'POST', cookie, body: draft });
    assert.equal(preview.response.status, 200, JSON.stringify(preview.body));
    assert.deepEqual(preview.body.models, ['mock-model-a', 'mock-model-b', 'mock-model-c']);
    const afterPreview = await jsonRequest(server.baseUrl, '/api/admin/ai', { cookie });
    assert.deepEqual(afterPreview.body.providers, []);

    const redirected = await jsonRequest(server.baseUrl, '/api/admin/ai/providers/models-preview', {
      method: 'POST', cookie, body: { ...draft, baseUrl: 'https://mock-redirect.example/v1' },
    });
    assert.equal(redirected.response.status, 422, JSON.stringify(redirected.body));
    assert.match(redirected.body.error, /重定向/);

    const typo = await jsonRequest(server.baseUrl, '/api/admin/ai/providers', {
      method: 'POST', cookie, body: { ...draft, id: 'mock', models: ['mock-modle-a'] },
    });
    assert.equal(typo.response.status, 400, JSON.stringify(typo.body));
    assert.match(typo.body.error, /不在供应商返回的列表里/);

    const created = await jsonRequest(server.baseUrl, '/api/admin/ai/providers', {
      method: 'POST', cookie, body: { ...draft, id: 'mock', models: ['mock-model-a'] },
    });
    assert.equal(created.response.status, 201, JSON.stringify(created.body));
    assert.deepEqual(created.body.provider.availableModels, ['mock-model-a', 'mock-model-b', 'mock-model-c']);
    assert.equal(typeof created.body.provider.modelsFetchedAt, 'number');

    const storedKeyPreview = await jsonRequest(server.baseUrl, '/api/admin/ai/providers/models-preview', {
      method: 'POST', cookie, body: { providerId: 'mock' },
    });
    assert.equal(storedKeyPreview.response.status, 200, JSON.stringify(storedKeyPreview.body));

    const unrouted = await jsonRequest(server.baseUrl, '/api/admin/ai/routing', {
      method: 'PUT', cookie, body: { default: { providerId: 'mock', model: 'mock-model-b' } },
    });
    assert.equal(unrouted.response.status, 400, JSON.stringify(unrouted.body));
    assert.match(unrouted.body.error, /没有在该供应商里启用/);

    const enabled = await jsonRequest(server.baseUrl, '/api/admin/ai/providers/mock', {
      method: 'PUT', cookie, body: { models: ['mock-model-a', 'mock-model-b'] },
    });
    assert.equal(enabled.response.status, 200, JSON.stringify(enabled.body));
    const routed = await jsonRequest(server.baseUrl, '/api/admin/ai/routing', {
      method: 'PUT', cookie, body: { default: { providerId: 'mock', model: 'mock-model-b' } },
    });
    assert.equal(routed.response.status, 200, JSON.stringify(routed.body));

    const refreshed = await jsonRequest(server.baseUrl, '/api/admin/ai/providers/mock/models', { method: 'POST', cookie });
    assert.equal(refreshed.response.status, 200, JSON.stringify(refreshed.body));
    assert.deepEqual(refreshed.body.models, ['mock-model-a', 'mock-model-b', 'mock-model-c']);
    assert.equal(refreshed.body.providers[0].id, 'mock');

    const dropped = await jsonRequest(server.baseUrl, '/api/admin/ai/providers/mock', {
      method: 'PUT', cookie, body: { models: ['mock-model-a'] },
    });
    assert.equal(dropped.response.status, 409, JSON.stringify(dropped.body));

    assert.equal(JSON.stringify([preview.body, created.body, refreshed.body]).includes(SITE_KEY), false);
    assert.equal(server.logs.join('').includes(SITE_KEY), false);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('the admin overview aggregates counts without exposing keys and is administrator-only', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('site-ai-admin-overview-');
  let server = null;
  try {
    server = await startServer(dataDir, { VERSIONED_TRANSLATION_MODE: 'all', ONEPAGE_MODE: 'admin' });
    const anonymous = await jsonRequest(server.baseUrl, '/api/admin/overview');
    assert.equal(anonymous.response.status, 401);
    const cookie = await adminCookie(server.baseUrl);
    await jsonRequest(server.baseUrl, '/api/admin/ai/providers', {
      method: 'POST', cookie,
      body: { id: 'mock', name: 'Mock', baseUrl: 'https://mock-ai.example/v1', apiKey: SITE_KEY, models: ['mock-model-a'] },
    });
    const overview = await jsonRequest(server.baseUrl, '/api/admin/overview', { cookie });
    assert.equal(overview.response.status, 200, JSON.stringify(overview.body));
    assert.equal(overview.body.moderation.pending, 0);
    assert.equal(typeof overview.body.sources.enabled, 'number');
    assert.ok(Array.isArray(overview.body.sources.failingNames));
    assert.deepEqual(overview.body.users, { total: 1, active: 1, disabled: 0, admins: 1 });
    assert.equal(overview.body.siteAi.secretsKeyConfigured, true);
    assert.deepEqual(overview.body.siteAi.staleModels, []);
    assert.equal(overview.body.translation.mode, 'all');
    assert.equal(overview.body.onepage.mode, 'admin');
    assert.equal(JSON.stringify(overview.body).includes(SITE_KEY), false);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
