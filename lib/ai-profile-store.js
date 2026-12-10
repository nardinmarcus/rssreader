// Per-account sync of personal AI profile metadata (Issue #49).
// API keys never reach this module: the schema has no key column and the
// request validator rejects any key-like field before anything is written.

const SELECTION_SLOTS = Object.freeze(['default', 'translation', 'rewrite', 'agent', 'onepage']);
const SLOT_SET = new Set(SELECTION_SLOTS);
const PROVIDER_TYPES = new Set(['openai_compatible', 'anthropic_compatible']);
const PROFILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,96}$/;
const MAX_LIVE_PROFILES = 50;
const MAX_CHANGES_PER_REQUEST = 120;
const TOMBSTONE_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;
// Any field name that looks like a credential is refused, at any depth. The two
// whitelisted names are ordinary profile fields that merely contain the words.
const FORBIDDEN_KEY_PATTERN = /(api[_-]?key|secret|token|passw|credential|authoriz|key$)/i;
const ALLOWED_KEY_LIKE_FIELDS = new Set(['apiKeyUrl', 'maxTokens']);
const MAX_BODY_DEPTH = 6;

function httpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function ensureAiProfileSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_ai_profiles (
      user_id TEXT NOT NULL,
      profile_id TEXT NOT NULL,
      name TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_name TEXT NOT NULL,
      provider_type TEXT NOT NULL,
      provider_category TEXT NOT NULL DEFAULT '',
      api_key_url TEXT NOT NULL DEFAULT '',
      base_url TEXT NOT NULL,
      model TEXT NOT NULL,
      temperature REAL NOT NULL,
      max_tokens INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      revision INTEGER NOT NULL,
      PRIMARY KEY(user_id, profile_id),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_user_ai_profiles_revision
      ON user_ai_profiles(user_id, revision);

    CREATE TABLE IF NOT EXISTS user_ai_selections (
      user_id TEXT NOT NULL,
      slot TEXT NOT NULL CHECK(slot IN ('default', 'translation', 'rewrite', 'agent', 'onepage')),
      profile_id TEXT,
      updated_at INTEGER NOT NULL,
      revision INTEGER NOT NULL,
      PRIMARY KEY(user_id, slot),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
}

function assertNoKeyFields(value, depth = 0) {
  if (!value || typeof value !== 'object') return;
  if (depth > MAX_BODY_DEPTH) throw httpError('AI 配置同步请求结构过深');
  for (const [field, child] of Object.entries(value)) {
    if (!ALLOWED_KEY_LIKE_FIELDS.has(field) && FORBIDDEN_KEY_PATTERN.test(field)) {
      throw httpError('AI 配置同步不接受 API Key 字段');
    }
    assertNoKeyFields(child, depth + 1);
  }
}

// The key link is rendered as an href on other devices, so only http(s) survives.
function safeLinkUrl(value) {
  const raw = String(value === undefined || value === null ? '' : value).trim();
  if (!raw || raw.length > 500) return '';
  try {
    const parsed = new URL(raw);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) return '';
    return raw;
  } catch {
    return '';
  }
}

function text(value, field, { max, required = false } = {}) {
  const result = String(value === undefined || value === null ? '' : value).trim();
  if (required && !result) throw httpError(`AI 配置缺少 ${field}`);
  if (result.length > max) throw httpError(`AI 配置的 ${field} 过长`);
  return result;
}

function timestamp(value, field) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw httpError(`AI 配置的 ${field} 无效`);
  return Math.floor(n);
}

function baseRevisionOf(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

function profileId(value) {
  const id = String(value || '');
  if (!PROFILE_ID_PATTERN.test(id)) throw httpError('AI 配置 id 无效');
  return id;
}

function normalizeBaseUrl(value) {
  const raw = text(value, 'baseUrl', { max: 500, required: true }).replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw httpError('AI 配置的 Base URL 无效');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw httpError('AI 配置的 Base URL 只支持 http 或 https');
  if (parsed.username || parsed.password) throw httpError('AI 配置的 Base URL 不能包含账号信息');
  return raw;
}

function normalizeProfileChange(raw, now) {
  if (!raw || typeof raw !== 'object') throw httpError('AI 配置改动格式无效');
  const id = profileId(raw.id);
  const updatedAt = Math.min(timestamp(raw.updatedAt, 'updatedAt'), now);
  const baseRevision = baseRevisionOf(raw.baseRevision);
  if (raw.deleted === true) return { id, deleted: true, updatedAt, baseRevision };
  const providerType = text(raw.providerType || 'openai_compatible', 'providerType', { max: 40 });
  if (!PROVIDER_TYPES.has(providerType)) throw httpError('AI 配置的 providerType 无效');
  const temperature = Number(raw.temperature);
  const maxTokens = Number(raw.maxTokens);
  return {
    id,
    deleted: false,
    updatedAt,
    baseRevision,
    createdAt: Math.min(Number(raw.createdAt) > 0 ? Math.floor(Number(raw.createdAt)) : updatedAt, now),
    name: text(raw.name, 'name', { max: 80, required: true }),
    provider: text(raw.provider, 'provider', { max: 80, required: true }),
    providerName: text(raw.providerName || raw.provider, 'providerName', { max: 80 }),
    providerType,
    providerCategory: text(raw.providerCategory, 'providerCategory', { max: 40 }),
    apiKeyUrl: safeLinkUrl(raw.apiKeyUrl),
    baseUrl: normalizeBaseUrl(raw.baseUrl),
    model: text(raw.model, 'model', { max: 200, required: true }),
    temperature: Number.isFinite(temperature) ? Math.max(0, Math.min(2, temperature)) : 0.7,
    maxTokens: Number.isFinite(maxTokens) && maxTokens > 0 ? Math.max(1, Math.min(32768, Math.floor(maxTokens))) : 2000,
  };
}

function normalizeSelectionChange(raw, now) {
  if (!raw || typeof raw !== 'object') throw httpError('AI 用途选择格式无效');
  const slot = String(raw.slot || '');
  if (!SLOT_SET.has(slot)) throw httpError('AI 用途选择的 slot 无效');
  const target = raw.profileId === null || raw.profileId === undefined || raw.profileId === '' ? null : profileId(raw.profileId);
  return {
    slot,
    profileId: target,
    updatedAt: Math.min(timestamp(raw.updatedAt, 'updatedAt'), now),
    baseRevision: baseRevisionOf(raw.baseRevision),
  };
}

function publicProfile(row) {
  return {
    id: row.profile_id,
    name: row.name,
    provider: row.provider,
    providerName: row.provider_name,
    providerType: row.provider_type,
    providerCategory: row.provider_category,
    apiKeyUrl: row.api_key_url,
    baseUrl: row.base_url,
    model: row.model,
    temperature: row.temperature,
    maxTokens: row.max_tokens,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
    revision: row.revision,
  };
}

function publicSelection(row) {
  return {
    slot: row.slot,
    profileId: row.profile_id ?? null,
    updatedAt: row.updated_at,
    revision: row.revision,
  };
}

// Last-writer-wins only when the client edited a stale copy; a client that
// saw the current revision always wins. Ties keep the server copy.
function clientWins(existing, change) {
  if (!existing) return true;
  if (change.baseRevision >= existing.revision) return true;
  return change.updatedAt > existing.updated_at;
}

function createAiProfileStore(db, { now = () => Date.now() } = {}) {
  ensureAiProfileSchema(db);

  const selectMaxRevision = db.prepare(`
    SELECT MAX(revision) AS revision FROM (
      SELECT revision FROM user_ai_profiles WHERE user_id = ?
      UNION ALL
      SELECT revision FROM user_ai_selections WHERE user_id = ?
    )
  `);
  const selectProfile = db.prepare('SELECT * FROM user_ai_profiles WHERE user_id = ? AND profile_id = ?');
  const selectProfilesSince = db.prepare('SELECT * FROM user_ai_profiles WHERE user_id = ? AND revision > ? ORDER BY revision, profile_id');
  const countLiveProfiles = db.prepare('SELECT COUNT(*) AS count FROM user_ai_profiles WHERE user_id = ? AND deleted_at IS NULL');
  const upsertProfile = db.prepare(`
    INSERT INTO user_ai_profiles (
      user_id, profile_id, name, provider, provider_name, provider_type, provider_category,
      api_key_url, base_url, model, temperature, max_tokens, created_at, updated_at, deleted_at, revision
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
    ON CONFLICT(user_id, profile_id) DO UPDATE SET
      name = excluded.name, provider = excluded.provider, provider_name = excluded.provider_name,
      provider_type = excluded.provider_type, provider_category = excluded.provider_category,
      api_key_url = excluded.api_key_url, base_url = excluded.base_url, model = excluded.model,
      temperature = excluded.temperature, max_tokens = excluded.max_tokens,
      updated_at = excluded.updated_at, deleted_at = NULL, revision = excluded.revision
  `);
  const markProfileDeleted = db.prepare(`
    UPDATE user_ai_profiles SET deleted_at = ?, updated_at = ?, revision = ?
    WHERE user_id = ? AND profile_id = ?
  `);
  // Never purge the newest row, so the per-user revision never moves backwards.
  const purgeTombstones = db.prepare('DELETE FROM user_ai_profiles WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at < ? AND revision < ?');
  const selectSelection = db.prepare('SELECT * FROM user_ai_selections WHERE user_id = ? AND slot = ?');
  const selectSelectionsSince = db.prepare('SELECT * FROM user_ai_selections WHERE user_id = ? AND revision > ? ORDER BY revision, slot');
  const selectSelectionsForProfile = db.prepare('SELECT * FROM user_ai_selections WHERE user_id = ? AND profile_id = ?');
  const upsertSelection = db.prepare(`
    INSERT INTO user_ai_selections (user_id, slot, profile_id, updated_at, revision)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, slot) DO UPDATE SET
      profile_id = excluded.profile_id, updated_at = excluded.updated_at, revision = excluded.revision
  `);

  function currentRevision(userId) {
    return Number(selectMaxRevision.get(userId, userId).revision) || 0;
  }

  function snapshot(userId, since = 0) {
    const after = baseRevisionOf(since);
    return {
      revision: currentRevision(userId),
      profiles: selectProfilesSince.all(userId, after).map(publicProfile),
      selections: selectSelectionsSince.all(userId, after).map(publicSelection),
    };
  }

  function sync(userId, body = {}) {
    if (!userId) throw httpError('请先登录', 401);
    assertNoKeyFields(body);
    const rawProfiles = Array.isArray(body.profiles) ? body.profiles : [];
    const rawSelections = Array.isArray(body.selections) ? body.selections : [];
    if (rawProfiles.length + rawSelections.length > MAX_CHANGES_PER_REQUEST) throw httpError('一次同步的改动过多');
    const at = now();
    const profileChanges = rawProfiles.map(change => normalizeProfileChange(change, at));
    const selectionChanges = rawSelections.map(change => normalizeSelectionChange(change, at));
    const results = [];
    const deleted = [];

    db.exec('BEGIN IMMEDIATE');
    try {
      let revision = currentRevision(userId);
      for (const change of profileChanges) {
        const existing = selectProfile.get(userId, change.id);
        if (!clientWins(existing, change)) {
          results.push({ kind: 'profile', id: change.id, status: 'stale' });
          continue;
        }
        if (change.deleted) {
          if (!existing || existing.deleted_at !== null) {
            results.push({ kind: 'profile', id: change.id, status: 'applied' });
            continue;
          }
          revision += 1;
          markProfileDeleted.run(change.updatedAt, change.updatedAt, revision, userId, change.id);
          deleted.push(change);
          results.push({ kind: 'profile', id: change.id, status: 'applied' });
          continue;
        }
        const revives = !existing || existing.deleted_at !== null;
        if (revives && Number(countLiveProfiles.get(userId).count) >= MAX_LIVE_PROFILES) {
          throw httpError(`每个账号最多同步 ${MAX_LIVE_PROFILES} 个 AI 配置`);
        }
        revision += 1;
        upsertProfile.run(
          userId, change.id, change.name, change.provider, change.providerName, change.providerType,
          change.providerCategory, change.apiKeyUrl, change.baseUrl, change.model, change.temperature,
          change.maxTokens, existing ? existing.created_at : change.createdAt, change.updatedAt, revision,
        );
        results.push({ kind: 'profile', id: change.id, status: 'applied' });
      }
      for (const change of selectionChanges) {
        const existing = selectSelection.get(userId, change.slot);
        if (!clientWins(existing, change)) {
          results.push({ kind: 'selection', slot: change.slot, status: 'stale' });
          continue;
        }
        let target = change.profileId;
        if (target && target !== 'site-default') {
          const profile = selectProfile.get(userId, target);
          if (!profile || profile.deleted_at !== null) target = null;
        }
        revision += 1;
        upsertSelection.run(userId, change.slot, target, change.updatedAt, revision);
        results.push({ kind: 'selection', slot: change.slot, status: 'applied' });
      }
      // Clear selections still pointing at profiles deleted in this batch only
      // after the batch's own selection changes, so a slot the client moved
      // elsewhere in the same request is compared against its real baseline.
      for (const change of deleted) {
        const current = selectProfile.get(userId, change.id);
        if (!current || current.deleted_at === null) continue; // revived later in the same batch
        for (const selection of selectSelectionsForProfile.all(userId, change.id)) {
          revision += 1;
          upsertSelection.run(userId, selection.slot, null, Math.max(selection.updated_at, change.updatedAt), revision);
        }
      }
      purgeTombstones.run(userId, at - TOMBSTONE_RETENTION_MS, revision);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    // A losing change must see the winning row even if it predates `since`,
    // otherwise the client keeps re-sending it.
    const response = snapshot(userId, body.since);
    for (const result of results) {
      if (result.status !== 'stale') continue;
      if (result.kind === 'profile' && !response.profiles.some(item => item.id === result.id)) {
        const row = selectProfile.get(userId, result.id);
        if (row) response.profiles.push(publicProfile(row));
      }
      if (result.kind === 'selection' && !response.selections.some(item => item.slot === result.slot)) {
        const row = selectSelection.get(userId, result.slot);
        if (row) response.selections.push(publicSelection(row));
      }
    }
    return { ...response, results };
  }

  return { snapshot, sync, currentRevision };
}

module.exports = {
  createAiProfileStore,
  ensureAiProfileSchema,
  SELECTION_SLOTS,
  MAX_LIVE_PROFILES,
  TOMBSTONE_RETENTION_MS,
};
