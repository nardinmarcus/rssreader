#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// Drives one disposable Namoo Reader instance. Run without arguments for usage.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const ROOT = '/tmp/namoo-reader-verify';
const PASSWORD = 'verify-password-123';
const usage = `verify.mjs launch <run> [--online]   seed a scratch data dir and start the server
verify.mjs doctor <run>              read-only: is this instance ours, current and usable?
verify.mjs browser <run> < script.js run ego-browser JS with run, page, check, text, shot, login, logout, openEntry
verify.mjs feature <run> <name>      run every \`\`\`js block of features/<name>.md in order
verify.mjs db <run> "<select ...>"   read-only SQL against the run's SQLite
verify.mjs cleanup <run>             stop the server, close its browser space, delete scratch`;

const [command, run, ...rest] = process.argv.slice(2);
const fail = message => { console.error(message); process.exit(1); };
if (!command || !run) fail(usage);
if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(run)) fail('<run> must be 1-31 lowercase letters, digits or hyphens');

const runDir = path.join(ROOT, run);
const scratch = path.join(runDir, 'scratch');
const evidence = path.join(runDir, 'evidence');
const dataDir = path.join(scratch, 'data');
const instanceFile = path.join(scratch, 'instance.json');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();

function readInstance() {
  if (!fs.existsSync(instanceFile)) fail(`No instance for run "${run}". Launch it first.`);
  return JSON.parse(fs.readFileSync(instanceFile, 'utf8'));
}

// A recorded pid may have been reused, so match its command line and start time too.
function processIdentity(pid) {
  const result = spawnSync('ps', ['-o', 'lstart=,command=', '-p', String(pid)], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : '';
}
const isOurs = instance => Boolean(instance.identity) && processIdentity(instance.pid) === instance.identity;

function freePort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer().once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address();
      listener.close(() => resolve(port));
    });
  });
}

function serverEnv(port, online) {
  const env = { ...process.env };
  // lib/deepseek.js reads .env itself, but never overrides a variable that is already
  // set. Blank every known key so real credentials and settings cannot leak in.
  for (const name of ['.env.example', '.env', '.env.local']) {
    const file = path.join(repo, name);
    if (!fs.existsSync(file)) continue;
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)) env[match[1]] = '';
  }
  delete env.NODE_ENV;
  return Object.assign(env, {
    HOST: '127.0.0.1',
    PORT: String(port),
    SITE_URL: `http://${run}.localhost:${port}`,
    NAMOO_READER_DATA_DIR: dataDir,
    COOKIE_SECURE: '0',
    ADMIN_EMAIL: 'admin@verify.test',
    ADMIN_PASSWORD: PASSWORD,
    ADMIN_NAME: 'Verify Admin',
    AI_SECRETS_KEY: 'verify-only-secrets-key',
    PERIODICALS_MODE: 'on',
    ONEPAGE_MODE: 'all',
    VERSIONED_TRANSLATION_MODE: 'off',
    STARTUP_REFRESH_DELAY_MS: '-1',
    FRESHNESS_SWEEP_INTERVAL_MS: '-1',
    SOURCE_CATALOG_REFRESH_INTERVAL_MS: '0',
    NODE_OPTIONS: online ? '' : `--require=${JSON.stringify(path.join(here, 'offline.cjs'))}`,
  });
}

async function launch() {
  const online = rest.includes('--online');
  if (fs.existsSync(scratch)) fail(`Run "${run}" already has scratch state. Use another name or clean it up.`);
  if (!fs.existsSync(path.join(repo, 'node_modules'))) fail(`Dependencies missing: run npm ci in ${repo}`);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(evidence, { recursive: true });
  const port = await freePort();
  const env = serverEnv(port, online);
  const seeded = spawnSync(process.execPath, [path.join(here, 'seed.cjs')], { cwd: repo, env, encoding: 'utf8' });
  if (seeded.status !== 0) fail(`Seed failed:\n${seeded.stdout}${seeded.stderr}`);

  const log = path.join(evidence, 'server.log');
  const fd = fs.openSync(log, 'a');
  const child = spawn(process.execPath, ['server.js'], { cwd: repo, env, detached: true, stdio: ['ignore', fd, fd] });
  child.unref();
  await sleep(300);
  const instance = {
    run, pid: child.pid, identity: processIdentity(child.pid), port, online,
    url: `http://${run}.localhost:${port}`, api: `http://127.0.0.1:${port}`,
    repo, commit: git('rev-parse', 'HEAD'), startedAt: new Date().toISOString(), evidence, dataDir,
  };
  fs.writeFileSync(instanceFile, JSON.stringify(instance, null, 2));

  // Usable = seeded entries are served, the admin exists and today's issue is built.
  for (let i = 0; i < 150; i += 1) {
    if (!isOurs(instance)) fail(`Server exited during startup:\n${fs.readFileSync(log, 'utf8')}`);
    if ((await problems(instance)).length === 0) {
      console.log(JSON.stringify(instance, null, 2));
      return;
    }
    await sleep(200);
  }
  fail(`Not usable after 30s: ${(await problems(instance)).join('; ')}\nLog: ${log}\nRun cleanup before retrying.`);
}

function query(sql) {
  const db = new DatabaseSync(path.join(dataDir, 'qmreader.sqlite'), { readOnly: true });
  try { return db.prepare(sql).all(); } finally { db.close(); }
}

async function problems(instance) {
  const found = [];
  if (!isOurs(instance)) return ['server process is not the one this run started'];
  const listener = spawnSync('lsof', ['-nP', '-t', `-iTCP:${instance.port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).stdout.trim();
  if (listener !== String(instance.pid)) return [`port ${instance.port} is held by "${listener || 'nobody'}"`];
  try {
    const get = async route => {
      const response = await fetch(instance.api + route, { signal: AbortSignal.timeout(3000) });
      if (!response.ok) throw new Error(`${route} returned ${response.status}`);
      return response;
    };
    const { entries } = await (await get('/api/entries')).json();
    const ids = new Set(entries.map(item => item.id));
    for (const id of ['verify-reliable', 'verify-agents', 'verify-news']) if (!ids.has(id)) found.push(`missing entry ${id}`);
    const { issues } = await (await get('/api/periodicals?cadence=daily&limit=1')).json();
    if (!issues.length) found.push('no daily periodical built');
    // Shipped bytes, not just a commit: catches a server from another checkout.
    const served = await (await get('/app.js')).text();
    if (served !== fs.readFileSync(path.join(repo, 'public/app.js'), 'utf8')) found.push('served app.js differs from this checkout');
  } catch (error) { found.push(error.message); }
  try {
    if (!query("SELECT 1 FROM users WHERE role = 'admin'").length) found.push('admin not seeded');
    if (query('PRAGMA quick_check')[0].quick_check !== 'ok') found.push('SQLite quick_check failed');
  } catch (error) { found.push(`database: ${error.message}`); }
  return found;
}

async function doctor() {
  const instance = readInstance();
  const found = await problems(instance);
  const head = git('rev-parse', 'HEAD');
  if (instance.commit !== head) found.push(`started from ${instance.commit.slice(0, 7)}, checkout is at ${head.slice(0, 7)}`);
  // Node code is loaded once; edits after launch need a new instance.
  const started = Date.parse(instance.startedAt);
  const edited = ['server.js', 'lib', 'scripts'].flatMap(name => {
    const target = path.join(repo, name);
    return fs.statSync(target).isDirectory() ? fs.readdirSync(target).map(file => path.join(target, file)) : [target];
  }).filter(file => fs.statSync(file).mtimeMs > started);
  if (edited.length) found.push(`edited after launch: ${edited.map(file => path.relative(repo, file)).join(', ')}`);
  console.log(JSON.stringify({ ok: !found.length, problems: found, url: instance.url, api: instance.api, pid: instance.pid, commit: instance.commit, online: instance.online, evidence }, null, 2));
  if (found.length) process.exitCode = 1;
}

function runEgo(script) {
  return spawnSync('ego-browser', ['nodejs'], { input: script, encoding: 'utf8', timeout: 180000 });
}

function browser(body = fs.readFileSync(0, 'utf8')) {
  const instance = readInstance();
  if (!isOurs(instance)) fail('Server is not running; see doctor.');
  const prelude = `
const run = ${JSON.stringify({ ...instance, password: PASSWORD, admin: 'admin@verify.test', reader: 'reader@verify.test' })};
const spaceName = ${JSON.stringify(`namoo-verify-${run}`)};
const task = (await listTaskSpaces()).some(space => space.name === spaceName)
  ? await useTaskSpace(spaceName) : await createTaskSpace(spaceName);
const page = task.page("p1");
const check = (ok, label) => { if (!ok) throw new Error("CHECK FAILED: " + label); console.log("ok - " + label); };
const text = selector => page.evaluate(s => document.querySelector(s)?.innerText?.trim() ?? null, selector);
const shot = async name => {
  const fs = await import("node:fs/promises");
  await fs.writeFile(run.evidence + "/" + name + ".aria.txt", (await page.url()) + "\\n" + String(await page.snapshot()));
  await page.screenshot({ path: run.evidence + "/" + name + ".png" });
  console.log("evidence " + run.evidence + "/" + name + ".{png,aria.txt}");
};
const logout = async () => {
  await page.goto(run.url + "/me");
  await page.click('[data-dashboard-tab="security"]');
  await page.click("#workspace-logout");
  await page.waitForSelector("#auth-open", { state: "visible" });
};
const login = async email => {
  await page.goto(run.url + "/");
  await page.waitForFunction(() => document.querySelector(".entry-card"));
  if (await page.evaluate(() => !document.querySelector("#account-info").classList.contains("hidden"))) await logout();
  await page.click("#auth-open");
  await page.fill("#auth-email", email);
  await page.fill("#auth-password", run.password);
  await page.click("#auth-submit");
  await page.waitForSelector("#account-info", { state: "visible" });
};
const openEntry = async id => {
  await page.click('.entry-card[data-id="' + id + '"]');
  await page.waitForFunction(value => document.querySelector(".entry-card.active")?.dataset.id === value
    && !document.querySelector("#reader").classList.contains("hidden")
    && !document.querySelector("#reader-content").innerText.includes("加载内容中"), id);
};
`;
  const result = runEgo(`${prelude}\n${body}`);
  process.stdout.write(result.stdout || '');
  process.stderr.write(result.stderr || '');
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exitCode = 1;
  return result.status === 0;
}

function feature() {
  const file = path.join(here, '../features', `${path.basename(rest[0] || '')}.md`);
  if (!rest[0] || !fs.existsSync(file)) fail(`No feature file ${file}`);
  // Each step is a "- **Label.** ..." bullet followed by one indented js block.
  const steps = [...fs.readFileSync(file, 'utf8').matchAll(/^- \*\*(.+?)\.\*\*(?:(?!^- \*\*)[\s\S])*?```js\n([\s\S]*?)```/gm)];
  const results = steps.map(([, label, code]) => {
    console.log(`\n## ${label}`);
    return `${browser(code) ? 'PASS' : 'FAIL'} ${label}`;
  });
  const report = `${results.join('\n')}\n`;
  fs.writeFileSync(path.join(evidence, `${rest[0]}.results.txt`), report);
  console.log(`\n${report}`);
}

async function cleanup() {
  if (!fs.existsSync(scratch)) { console.log(`Nothing to clean for "${run}".`); return; }
  if (fs.existsSync(instanceFile)) {
    const instance = readInstance();
    // Drop only this run's origin (session storage, service worker), then close our space.
    const closed = runEgo(`
const name = ${JSON.stringify(`namoo-verify-${run}`)};
if ((await listTaskSpaces()).some(space => space.name === name)) {
  const task = await useTaskSpace(name);
  const page = task.page("p1");
  if ((await page.url()).startsWith(${JSON.stringify(instance.url)})) {
    await page.evaluate(async () => {
      for (const item of await navigator.serviceWorker.getRegistrations()) await item.unregister();
      for (const key of await caches.keys()) await caches.delete(key);
      localStorage.clear(); sessionStorage.clear();
      await fetch("/api/auth/logout", { method: "POST" });
    });
  }
  await task.finish({ keep: [] });
}`);
    if (closed.status !== 0) console.error(`Browser space not closed: ${(closed.stderr || closed.error?.message || '').trim()}`);
    if (isOurs(instance)) {
      process.kill(instance.pid, 'SIGTERM');
      for (let i = 0; i < 25 && isOurs(instance); i += 1) await sleep(200);
      if (isOurs(instance)) process.kill(instance.pid, 'SIGKILL');
    }
  }
  fs.rmSync(scratch, { recursive: true, force: true });
  console.log(`Stopped "${run}". Evidence kept in ${evidence}:\n${fs.readdirSync(evidence).join('\n')}`);
}

const commands = {
  launch, doctor, cleanup, feature,
  browser: () => browser(),
  db: () => console.log(JSON.stringify(query(rest[0] || fail(usage)), null, 2)),
};
if (!commands[command]) fail(usage);
await commands[command]();
