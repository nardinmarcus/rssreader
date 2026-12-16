const { spawn } = require('node:child_process');
const { once } = require('node:events');
const net = require('node:net');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

async function freePort() {
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  const closed = once(listener, 'close');
  listener.close();
  await closed;
  return port;
}

async function stopServer(server, graceMs = 2000) {
  const child = server?.child;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  const timer = setTimeout(() => child.kill('SIGKILL'), graceMs);
  try {
    child.kill('SIGTERM');
    await exited;
  } finally {
    clearTimeout(timer);
  }
}

async function startTestServer(dataDir, env, {
  readyPath = '/api/sources', attempts = 400, intervalMs = 50,
} = {}) {
  if (!dataDir || !path.isAbsolute(dataDir)) throw new Error('Expected an isolated test data directory');
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      ...process.env,
      STARTUP_REFRESH_DELAY_MS: '-1',
      FRESHNESS_SWEEP_INTERVAL_MS: '-1',
      UMAMI_SRC: '',
      UMAMI_WEBSITE_ID: '',
      ...env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(port),
      NAMOO_READER_DATA_DIR: dataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  child.stdout.on('data', chunk => logs.push(String(chunk)));
  child.stderr.on('data', chunk => logs.push(String(chunk)));
  const server = { child, baseUrl, logs };
  await once(child, 'spawn');
  for (let i = 0; i < attempts; i++) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`server exited early: ${logs.join('')}`);
    }
    try {
      const response = await fetch(baseUrl + readyPath, { signal: AbortSignal.timeout(2000) });
      await response.body?.cancel();
      if (response.ok) return server;
    } catch { /* wait for the listener */ }
    await delay(intervalMs);
  }
  await stopServer(server);
  throw new Error(`server did not start: ${logs.join('')}`);
}

module.exports = { freePort, startTestServer, stopServer };
