const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startTestServer, stopServer } = require('./helpers/test-server');
const { createTempDataDir } = require('./helpers/temp-data-dir');

function startServer(dataDir, env = {}) {
  return startTestServer(dataDir, {
    COOKIE_SECURE: '0',
    ...env,
  });
}

test('HTTP responses include the baseline browser security headers', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('namoo-reader-security-');
  let server = null;
  try {
    server = await startServer(dataDir);
    const response = await fetch(`${server.baseUrl}/api/sources`);

    assert.deepEqual({
      contentType: response.headers.get('x-content-type-options'),
      frame: response.headers.get('x-frame-options'),
      referrer: response.headers.get('referrer-policy'),
      permissions: response.headers.get('permissions-policy'),
    }, {
      contentType: 'nosniff',
      frame: 'DENY',
      referrer: 'strict-origin-when-cross-origin',
      permissions: 'camera=(), microphone=(), geolocation=()',
    });
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('cross-site state-changing requests are rejected before route handling', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('namoo-reader-security-');
  let server = null;
  try {
    server = await startServer(dataDir);
    const response = await fetch(`${server.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Origin: 'https://attacker.example', 'Sec-Fetch-Site': 'cross-site' },
    });

    assert.equal(response.status, 403);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('reader submissions require an authenticated account before validation or fetching', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('namoo-reader-security-');
  let server = null;
  try {
    server = await startServer(dataDir);
    const response = await fetch(`${server.baseUrl}/api/submit-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'file:///etc/passwd' }),
    });

    assert.equal(response.status, 401);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('the homepage serves the pinned DOMPurify build through a versioned route', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('namoo-reader-security-');
  let server = null;
  try {
    server = await startServer(dataDir);
    const homepage = await fetch(`${server.baseUrl}/`);
    const html = await homepage.text();
    const asset = await fetch(`${server.baseUrl}/purify.min.js?v=3.4.11`);
    const source = await asset.text();

    assert.deepEqual({
      homepageStatus: homepage.status,
      scriptTag: html.includes('/purify.min.js?v=3.4.11'),
      assetStatus: asset.status,
      license: source.includes('DOMPurify 3.4.11'),
      cacheControl: asset.headers.get('cache-control'),
    }, {
      homepageStatus: 200,
      scriptTag: true,
      assetStatus: 200,
      license: true,
      cacheControl: 'public, max-age=31536000, immutable',
    });
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('server-funded AI ignores caller routing and tuning headers', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('namoo-reader-security-');
  const capturePath = path.join(dataDir, 'site-ai-request.json');
  const preloadPath = path.join(__dirname, 'helpers', 'mock-ai-preload.js');
  let server = null;
  try {
    server = await startServer(dataDir, {
      ADMIN_EMAIL: 'admin@example.com',
      ADMIN_PASSWORD: 'test-password-123',
      ADMIN_NAME: '大月 Namoo',
      AI_PROVIDER: 'openai-compatible',
      AI_PROVIDER_NAME: 'Site AI',
      AI_PROVIDER_TYPE: 'openai_compatible',
      AI_API_KEY: 'server-owned-key',
      AI_BASE_URL: 'https://mock-ai.example/v1',
      AI_MODEL: 'site-model',
      NODE_OPTIONS: `--require=${preloadPath}`,
      MOCK_AI_CAPTURE_PATH: capturePath,
    });
    const login = await fetch(`${server.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.com', password: 'test-password-123' }),
    });
    const cookie = String(login.headers.get('set-cookie') || '').split(';')[0];
    const response = await fetch(`${server.baseUrl}/api/ai/test`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'X-AI-Provider': 'openai-compatible',
        'X-AI-Base-URL': 'https://attacker.example/v1',
        'X-AI-Model': 'attacker-model',
        'X-AI-Temperature': '2',
        'X-AI-Max-Tokens': '32768',
      },
    });
    const body = await response.json();
    const outbound = fs.existsSync(capturePath)
      ? JSON.parse(fs.readFileSync(capturePath, 'utf8'))
      : {};

    assert.deepEqual({
      status: response.status,
      provider: body.provider,
      model: body.model,
      outboundModel: outbound.model,
      outboundTemperature: outbound.temperature,
      outboundMaxTokens: outbound.max_tokens,
    }, {
      status: 200,
      provider: 'openai-compatible',
      model: 'site-model',
      outboundModel: 'site-model',
      outboundTemperature: 0,
      outboundMaxTokens: 2048,
    });
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('registration attempts are rate limited per client network', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('namoo-reader-security-');
  let server = null;
  try {
    server = await startServer(dataDir);
    const statuses = [];
    for (let index = 0; index < 6; index++) {
      const response = await fetch(`${server.baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `rate-limit-${index}@example.com`,
          password: 'test-password-123',
          displayName: `Rate Limit ${index}`,
        }),
      });
      statuses.push(response.status);
    }

    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('login attempts are rate limited per client network', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('namoo-reader-security-');
  let server = null;
  try {
    server = await startServer(dataDir, {
      ADMIN_EMAIL: 'admin@example.com',
      ADMIN_PASSWORD: 'test-password-123',
      ADMIN_NAME: '大月 Namoo',
    });
    const statuses = [];
    for (let index = 0; index < 31; index++) {
      const response = await fetch(`${server.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@example.com', password: 'wrong-password' }),
      });
      statuses.push(response.status);
    }

    assert.deepEqual(statuses, [...Array(30).fill(401), 429]);
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
