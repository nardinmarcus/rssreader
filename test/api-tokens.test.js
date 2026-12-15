const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const { resolveDataPaths } = require('../lib/data-paths');
const { createTempDataDir } = require('./helpers/temp-data-dir');

const dataDir = createTempDataDir('namoo-reader-api-tokens-');
process.env.NAMOO_READER_DATA_DIR = dataDir;
const store = require('../lib/store');
const { hashApiToken, MAX_ACTIVE_TOKENS } = require('../lib/api-token-store');

test.after(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function user(label) {
  return store.createUser({ email: `${label}@tokens.example.com`, password: 'token-password-123', displayName: label });
}

test('a token is shown once, stored only as a hash, and resolves to a minimal viewer', t => {
  const owner = user('token-owner');
  const created = store.apiTokens.create(owner.id, { name: '  Claude   Code ', expiresInDays: 30 });
  assert.match(created.secret, /^nmr_[A-Za-z0-9_-]{43}$/);
  assert.equal(created.token.name, 'Claude Code');
  assert.equal(created.token.prefix, created.secret.slice(0, 10));
  assert.ok(created.token.expiresAt - created.token.createdAt === 30 * 24 * 60 * 60 * 1000);
  assert.equal(JSON.stringify(created.token).includes(created.secret), false);

  const listed = store.apiTokens.list(owner.id);
  assert.deepEqual(listed.map(token => token.id), [created.token.id]);
  assert.equal(JSON.stringify(listed).includes(created.secret.slice(10)), false);

  const db = new DatabaseSync(resolveDataPaths().databaseFile);
  t.after(() => db.close());
  const row = db.prepare('SELECT * FROM api_tokens WHERE id = ?').get(created.token.id);
  assert.equal(row.token_hash, hashApiToken(created.secret));
  assert.equal(Object.values(row).some(value => String(value).includes(created.secret.slice(10))), false);

  const principal = store.getApiTokenPrincipal(created.secret);
  assert.deepEqual(principal.user, { id: owner.id, displayName: 'token-owner', role: 'user' });
  assert.equal(principal.token.id, created.token.id);
  assert.ok(store.apiTokens.list(owner.id)[0].lastUsedAt, 'first use records lastUsedAt');

  assert.equal(store.getApiTokenPrincipal(`${created.secret}x`), null);
  assert.equal(store.getApiTokenPrincipal('nmr_short'), null);
  assert.equal(store.getApiTokenPrincipal(''), null);
});

test('default expiry is 90 days and 0 means never', () => {
  const owner = user('expiry-owner');
  const defaulted = store.apiTokens.create(owner.id, { name: 'default' });
  assert.equal(defaulted.token.expiresAt - defaulted.token.createdAt, 90 * 24 * 60 * 60 * 1000);
  const never = store.apiTokens.create(owner.id, { name: 'never', expiresInDays: 0 });
  assert.equal(never.token.expiresAt, null);
  assert.ok(store.getApiTokenPrincipal(never.secret));
});

test('revoked, expired and disabled-account tokens stop resolving', t => {
  const owner = user('revoke-owner');
  const other = user('revoke-other');
  const revoked = store.apiTokens.create(owner.id, { name: 'revoked' });
  const expired = store.apiTokens.create(owner.id, { name: 'expired' });
  const kept = store.apiTokens.create(owner.id, { name: 'kept' });

  assert.throws(() => store.apiTokens.revoke(other.id, revoked.token.id), error => error.statusCode === 404);
  assert.ok(store.getApiTokenPrincipal(revoked.secret), 'another user cannot revoke it');
  store.apiTokens.revoke(owner.id, revoked.token.id);
  assert.equal(store.getApiTokenPrincipal(revoked.secret), null);
  assert.throws(() => store.apiTokens.revoke(owner.id, revoked.token.id), error => error.statusCode === 404);

  const db = new DatabaseSync(resolveDataPaths().databaseFile);
  t.after(() => db.close());
  db.prepare('UPDATE api_tokens SET expires_at = ? WHERE id = ?').run(Date.now() - 1, expired.token.id);
  assert.equal(store.getApiTokenPrincipal(expired.secret), null);
  assert.deepEqual(store.apiTokens.list(owner.id).map(token => token.name), ['kept']);

  db.prepare('UPDATE users SET disabled_at = ? WHERE id = ?').run(Date.now(), owner.id);
  assert.equal(store.getApiTokenPrincipal(kept.secret), null);
});

test('names, expiry choices and the active-token cap are validated', () => {
  const owner = user('cap-owner');
  assert.throws(() => store.apiTokens.create(owner.id, { name: '' }), error => error.statusCode === 400);
  assert.throws(() => store.apiTokens.create(owner.id, { name: 'x'.repeat(41) }), error => error.statusCode === 400);
  assert.throws(() => store.apiTokens.create(owner.id, { name: 'odd', expiresInDays: 7 }), error => error.statusCode === 400);
  const tokens = [];
  for (let index = 0; index < MAX_ACTIVE_TOKENS; index += 1) {
    tokens.push(store.apiTokens.create(owner.id, { name: `token ${index}` }));
  }
  assert.throws(() => store.apiTokens.create(owner.id, { name: 'one too many' }), error => error.statusCode === 409);
  store.apiTokens.revoke(owner.id, tokens[0].token.id);
  assert.ok(store.apiTokens.create(owner.id, { name: 'replacement' }).secret);
});
