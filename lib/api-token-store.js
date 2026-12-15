// Personal API tokens for the read-only public API (/api/v1) and remote MCP
// endpoint (/mcp). Only the SHA-256 hash is stored; the plaintext is returned
// once at creation. Tokens never authenticate the cookie-based /api/* routes.

const crypto = require('crypto');

const TOKEN_PREFIX = 'nmr_';
const TOKEN_PATTERN = /^nmr_[A-Za-z0-9_-]{43}$/;
const MAX_ACTIVE_TOKENS = 10;
const NAME_MAX_CHARS = 40;
const EXPIRY_DAYS = Object.freeze([30, 90, 365, 0]);
const DEFAULT_EXPIRY_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 60 * 1000;

function httpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function hashApiToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function ensureApiTokenSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      token_prefix TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER,
      last_used_at INTEGER,
      revoked_at INTEGER,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_api_tokens_user
      ON api_tokens(user_id, created_at DESC);
  `);
}

function publicToken(row) {
  return {
    id: row.id,
    name: row.name,
    prefix: row.token_prefix,
    createdAt: row.created_at,
    expiresAt: row.expires_at || null,
    lastUsedAt: row.last_used_at || null,
  };
}

function normalizeName(value) {
  const name = String(value || '').replace(/\s+/g, ' ').trim();
  if (!name) throw httpError('请填写令牌名称');
  if (name.length > NAME_MAX_CHARS) throw httpError(`令牌名称最多 ${NAME_MAX_CHARS} 个字`);
  return name;
}

function normalizeExpiryDays(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_EXPIRY_DAYS;
  const days = Number(value);
  if (!EXPIRY_DAYS.includes(days)) throw httpError('有效期只能是 30、90、365 天或永不过期');
  return days;
}

function createApiTokenStore(db, { now = () => Date.now() } = {}) {
  ensureApiTokenSchema(db);

  const activeWhere = 'revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)';
  const selectActive = db.prepare(`
    SELECT * FROM api_tokens
    WHERE user_id = ? AND ${activeWhere}
    ORDER BY created_at DESC, id
  `);
  const countActive = db.prepare(`SELECT COUNT(*) AS count FROM api_tokens WHERE user_id = ? AND ${activeWhere}`);
  const insertToken = db.prepare(`
    INSERT INTO api_tokens (id, user_id, name, token_hash, token_prefix, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const revokeToken = db.prepare(`
    UPDATE api_tokens SET revoked_at = ?
    WHERE id = ? AND user_id = ? AND revoked_at IS NULL
  `);
  // Prepared on first use: users.disabled_at is added by a later startup migration.
  let selectByHash = null;
  const selectByHashSql = `
    SELECT t.id AS token_id, t.name AS token_name, t.expires_at AS token_expires_at,
           t.last_used_at AS token_last_used_at, u.*
    FROM api_tokens t
    JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ?
      AND t.revoked_at IS NULL
      AND (t.expires_at IS NULL OR t.expires_at > ?)
      AND COALESCE(u.disabled_at, 0) = 0
  `;
  const touchToken = db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?');

  function list(userId) {
    return selectActive.all(String(userId || ''), now()).map(publicToken);
  }

  function create(userId, { name, expiresInDays } = {}) {
    const id = String(userId || '').trim();
    if (!id) throw httpError('请先登录', 401);
    const cleanName = normalizeName(name);
    const days = normalizeExpiryDays(expiresInDays);
    const t = now();
    if (countActive.get(id, t).count >= MAX_ACTIVE_TOKENS) {
      throw httpError(`每个账号最多保留 ${MAX_ACTIVE_TOKENS} 个有效令牌，请先吊销不用的令牌`, 409);
    }
    const secret = `${TOKEN_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
    const tokenId = crypto.randomUUID();
    const expiresAt = days ? t + days * DAY_MS : null;
    insertToken.run(tokenId, id, cleanName, hashApiToken(secret), secret.slice(0, TOKEN_PREFIX.length + 6), t, expiresAt);
    const row = db.prepare('SELECT * FROM api_tokens WHERE id = ?').get(tokenId);
    return { token: publicToken(row), secret };
  }

  function revoke(userId, tokenId) {
    const result = revokeToken.run(now(), String(tokenId || ''), String(userId || ''));
    if (!result.changes) throw httpError('令牌不存在', 404);
    return { ok: true };
  }

  // Returns the joined user row plus token metadata, or null when the token is
  // malformed, unknown, revoked, expired, or belongs to a disabled account.
  function resolve(secret) {
    const value = String(secret || '');
    if (!TOKEN_PATTERN.test(value)) return null;
    const t = now();
    if (!selectByHash) selectByHash = db.prepare(selectByHashSql);
    const row = selectByHash.get(hashApiToken(value), t);
    if (!row) return null;
    if (!row.token_last_used_at || t - row.token_last_used_at >= TOUCH_INTERVAL_MS) {
      touchToken.run(t, row.token_id);
    }
    return row;
  }

  return { list, create, revoke, resolve };
}

module.exports = {
  createApiTokenStore,
  ensureApiTokenSchema,
  hashApiToken,
  DEFAULT_EXPIRY_DAYS,
  EXPIRY_DAYS,
  MAX_ACTIVE_TOKENS,
};
