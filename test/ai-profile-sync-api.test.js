const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { startTestServer, stopServer } = require('./helpers/test-server');
const { createTempDataDir } = require('./helpers/temp-data-dir');

const preloadPath = path.join(__dirname, 'helpers', 'mock-ai-preload.js');
const BYOK = 'sk-personal-key-must-never-reach-server-7788';

function startServer(dataDir, env = {}) {
  return startTestServer(dataDir, {
    ADMIN_EMAIL: 'admin@example.com',
    ADMIN_PASSWORD: 'test-password-123',
    ADMIN_NAME: '大月 Namoo',
    COOKIE_SECURE: '0',
    AI_PROVIDER: 'deepseek',
    DEEPSEEK_API_KEY: '',
    AI_API_KEY: '',
    AI_SECRETS_KEY: 'admin-api-test-secrets-key-0123456789',
    NODE_OPTIONS: `--require=${preloadPath}`,
    ...env,
  });
}

async function jsonRequest(baseUrl, pathname, { method = 'GET', cookie = '', body, headers = {} } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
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

function profile(overrides = {}) {
  return {
    id: 'ai-1765000000000-abc',
    name: 'DeepSeek',
    provider: 'deepseek',
    providerName: 'DeepSeek',
    providerType: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    temperature: 0.7,
    maxTokens: 2000,
    createdAt: Date.now() - 5000,
    updatedAt: Date.now() - 1000,
    baseRevision: 0,
    ...overrides,
  };
}

test('personal AI profiles sync per account and the API key never reaches the server', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('ai-profile-sync-');
  let server = null;
  try {
    server = await startServer(dataDir);
    const anonymous = await jsonRequest(server.baseUrl, '/api/me/ai-profiles');
    assert.equal(anonymous.response.status, 401);
    const anonymousSync = await jsonRequest(server.baseUrl, '/api/me/ai-profiles/sync', { method: 'POST', body: {} });
    assert.equal(anonymousSync.response.status, 401);

    const cookie = await adminCookie(server.baseUrl);
    const empty = await jsonRequest(server.baseUrl, '/api/me/ai-profiles', { cookie });
    assert.equal(empty.response.status, 200, JSON.stringify(empty.body));
    assert.deepEqual(empty.body, { revision: 0, profiles: [], selections: [] });

    const crossSite = await jsonRequest(server.baseUrl, '/api/me/ai-profiles/sync', {
      method: 'POST', cookie, headers: { Origin: 'https://evil.example' }, body: { profiles: [profile()] },
    });
    assert.equal(crossSite.response.status, 403);

    const withKey = await jsonRequest(server.baseUrl, '/api/me/ai-profiles/sync', {
      method: 'POST', cookie, body: { profiles: [profile({ apiKey: BYOK })] },
    });
    assert.equal(withKey.response.status, 400);
    assert.match(withKey.body.error, /API Key/);

    const malformed = await fetch(`${server.baseUrl}/api/me/ai-profiles/sync`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: `{"apiKey": ${BYOK}}`,
    });
    assert.equal(malformed.status, 400);
    assert.match((await malformed.json()).error, /JSON/);

    const pushed = await jsonRequest(server.baseUrl, '/api/me/ai-profiles/sync', {
      method: 'POST',
      cookie,
      body: { since: 0, profiles: [profile()], selections: [{ slot: 'agent', profileId: profile().id, updatedAt: Date.now() }] },
    });
    assert.equal(pushed.response.status, 200, JSON.stringify(pushed.body));
    assert.equal(pushed.body.revision, 2);
    assert.deepEqual(pushed.body.results.map(item => item.status), ['applied', 'applied']);

    const pulled = await jsonRequest(server.baseUrl, '/api/me/ai-profiles?since=1', { cookie });
    assert.equal(pulled.body.profiles.length, 0);
    assert.equal(pulled.body.selections[0].profileId, profile().id);

    await stopServer(server);
    assert.equal(server.logs.join('').includes(BYOK), false);
    server = null;
    const db = new DatabaseSync(path.join(dataDir, 'qmreader.sqlite'));
    const dump = JSON.stringify(db.prepare('SELECT * FROM user_ai_profiles').all());
    db.close();
    assert.equal(dump.includes('deepseek-chat'), true);
    assert.equal(dump.includes(BYOK), false);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
