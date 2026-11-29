const crypto = require('crypto');

const SITE_AI_TASKS = Object.freeze([
  Object.freeze({ key: 'title', label: '标题翻译' }),
  Object.freeze({ key: 'translation', label: '全文翻译' }),
  Object.freeze({ key: 'rewrite', label: '改写草稿' }),
  Object.freeze({ key: 'onepage', label: 'Onepage' }),
  Object.freeze({ key: 'chat', label: '文章对话' }),
  Object.freeze({ key: 'periodical', label: '期刊摘要' }),
]);
const TASK_KEYS = new Set(SITE_AI_TASKS.map(task => task.key));
const DEFAULT_ROUTE = 'default';
const PROVIDER_TYPES = new Set(['openai_compatible', 'anthropic_compatible']);
const PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
const SECRET_ENV = 'AI_SECRETS_KEY';
const SECRET_MIN_LENGTH = 16;
const CIPHER_VERSION = 'v1';
const MAX_MODELS = 200;

function httpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function ensureSiteAiSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS site_ai_providers (
      id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 48),
      name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 48),
      provider_type TEXT NOT NULL CHECK(provider_type IN ('openai_compatible', 'anthropic_compatible')),
      base_url TEXT NOT NULL,
      api_key_cipher TEXT NOT NULL DEFAULT '',
      api_key_hint TEXT NOT NULL DEFAULT '',
      models_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(models_json)),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by TEXT
    );

    CREATE TABLE IF NOT EXISTS site_ai_routes (
      task TEXT PRIMARY KEY CHECK(task IN ('default', 'title', 'translation', 'rewrite', 'onepage', 'chat', 'periodical')),
      provider_id TEXT NOT NULL REFERENCES site_ai_providers(id) ON DELETE RESTRICT,
      model TEXT NOT NULL CHECK(length(model) BETWEEN 1 AND 160),
      updated_at INTEGER NOT NULL,
      updated_by TEXT
    );
  `);
}

function secretsKey(env = process.env) {
  const secret = String(env[SECRET_ENV] || '').trim();
  if (secret.length < SECRET_MIN_LENGTH) return null;
  return Buffer.from(crypto.hkdfSync('sha256', secret, 'namoo-reader', 'site-ai-api-key-v1', 32));
}

function encryptApiKey(apiKey, providerId, env = process.env) {
  const key = secretsKey(env);
  if (!key) throw httpError(`服务端未配置 ${SECRET_ENV}（至少 ${SECRET_MIN_LENGTH} 个字符），无法保存 API Key`, 409);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(providerId, 'utf8'));
  const body = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);
  return [CIPHER_VERSION, iv, cipher.getAuthTag(), body]
    .map(part => (Buffer.isBuffer(part) ? part.toString('base64') : part))
    .join(':');
}

function decryptApiKey(payload, providerId, env = process.env) {
  const [version, iv, tag, body] = String(payload || '').split(':');
  const key = secretsKey(env);
  if (!key || version !== CIPHER_VERSION || !iv || !tag || !body) return '';
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAAD(Buffer.from(providerId, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function cleanModel(value) {
  return String(value || '').trim().slice(0, 160);
}

function cleanModels(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(/[\n,]/);
  return [...new Set(list.map(cleanModel).filter(Boolean))].slice(0, MAX_MODELS);
}

function parseModels(json) {
  try {
    return cleanModels(JSON.parse(json));
  } catch {
    return [];
  }
}

function createSiteAiStore(db, { env = process.env, now = () => Date.now() } = {}) {
  ensureSiteAiSchema(db);

  const selectProvider = db.prepare('SELECT * FROM site_ai_providers WHERE id = ?');
  const selectProviders = db.prepare('SELECT * FROM site_ai_providers ORDER BY created_at, id');
  const selectRoutes = db.prepare('SELECT task, provider_id, model FROM site_ai_routes');
  const selectRoute = db.prepare('SELECT task, provider_id, model FROM site_ai_routes WHERE task = ?');
  const countProviderRoutes = db.prepare('SELECT COUNT(*) AS count FROM site_ai_routes WHERE provider_id = ?');

  function publicProvider(row) {
    return {
      id: row.id,
      name: row.name,
      providerType: row.provider_type,
      baseUrl: row.base_url,
      models: parseModels(row.models_json),
      enabled: Boolean(row.enabled),
      hasKey: Boolean(row.api_key_cipher),
      keyHint: row.api_key_hint,
      keyUsable: Boolean(decryptApiKey(row.api_key_cipher, row.id, env)),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function listProviders() {
    return selectProviders.all().map(publicProvider);
  }

  function getProvider(id) {
    const row = selectProvider.get(String(id || ''));
    return row ? publicProvider(row) : null;
  }

  function saveProvider(input = {}, { actorId = null, create = false } = {}) {
    const id = String(input.id || '').trim().toLowerCase();
    if (!PROVIDER_ID_PATTERN.test(id)) throw httpError('供应商 ID 只能使用小写字母、数字和连字符，最长 48 位');
    const existing = selectProvider.get(id);
    if (create && existing) throw httpError('供应商 ID 已存在', 409);
    if (!create && !existing) throw httpError('供应商不存在', 404);

    const name = String(input.name ?? (existing && existing.name) ?? '').trim().slice(0, 48);
    if (!name) throw httpError('请填写供应商名称');
    const providerType = String(input.providerType ?? (existing && existing.provider_type) ?? 'openai_compatible').trim();
    if (!PROVIDER_TYPES.has(providerType)) throw httpError('暂只支持 OpenAI-compatible 或 Anthropic-compatible 模型接口');
    const baseUrl = String(input.baseUrl ?? (existing && existing.base_url) ?? '').trim();
    if (!baseUrl) throw httpError('请填写 Base URL');
    const models = input.models === undefined && existing ? parseModels(existing.models_json) : cleanModels(input.models);
    const enabled = input.enabled === undefined ? (existing ? Boolean(existing.enabled) : true) : Boolean(input.enabled);
    if (existing && !enabled && countProviderRoutes.get(id).count) {
      throw httpError('该供应商正在被模型路由使用，请先调整路由', 409);
    }

    const apiKey = String(input.apiKey || '').trim();
    if (!apiKey && !existing) throw httpError('请填写 API Key');
    const cipher = apiKey ? encryptApiKey(apiKey, id, env) : existing.api_key_cipher;
    const hint = apiKey ? apiKey.slice(-4) : existing.api_key_hint;
    const timestamp = now();
    db.prepare(`
      INSERT INTO site_ai_providers (
        id, name, provider_type, base_url, api_key_cipher, api_key_hint,
        models_json, enabled, created_at, updated_at, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        provider_type = excluded.provider_type,
        base_url = excluded.base_url,
        api_key_cipher = excluded.api_key_cipher,
        api_key_hint = excluded.api_key_hint,
        models_json = excluded.models_json,
        enabled = excluded.enabled,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
    `).run(id, name, providerType, baseUrl, cipher, hint, JSON.stringify(models), enabled ? 1 : 0, timestamp, timestamp, actorId);
    return getProvider(id);
  }

  function deleteProvider(id) {
    const key = String(id || '');
    if (!selectProvider.get(key)) throw httpError('供应商不存在', 404);
    if (countProviderRoutes.get(key).count) throw httpError('该供应商正在被模型路由使用，请先调整路由', 409);
    db.prepare('DELETE FROM site_ai_providers WHERE id = ?').run(key);
  }

  function getRouting() {
    const routes = Object.fromEntries(selectRoutes.all().map(row => [
      row.task,
      { providerId: row.provider_id, model: row.model },
    ]));
    return {
      default: routes[DEFAULT_ROUTE] || null,
      tasks: Object.fromEntries(SITE_AI_TASKS.map(task => [task.key, routes[task.key] || null])),
    };
  }

  function normalizeRoute(value, label) {
    if (!value) return null;
    const providerId = String(value.providerId || '').trim();
    const model = cleanModel(value.model);
    if (!providerId && !model) return null;
    if (!providerId || !model) throw httpError(`${label}需要同时选择供应商和模型`);
    const provider = selectProvider.get(providerId);
    if (!provider) throw httpError(`${label}的供应商不存在`);
    if (!provider.enabled) throw httpError(`${label}的供应商已停用`);
    return { providerId, model };
  }

  function setRouting(input = {}, { actorId = null } = {}) {
    const routes = [];
    const fallback = normalizeRoute(input.default, '默认模型');
    if (fallback) routes.push([DEFAULT_ROUTE, fallback]);
    for (const [task, value] of Object.entries(input.tasks || {})) {
      if (!TASK_KEYS.has(task)) throw httpError(`未知的 AI 任务：${task}`);
      const route = normalizeRoute(value, SITE_AI_TASKS.find(item => item.key === task).label);
      if (route) routes.push([task, route]);
    }
    if (!fallback && routes.length) throw httpError('请先设置默认模型，再为单个任务指定模型');
    const timestamp = now();
    const insert = db.prepare(`
      INSERT INTO site_ai_routes (task, provider_id, model, updated_at, updated_by)
      VALUES (?, ?, ?, ?, ?)
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('DELETE FROM site_ai_routes');
      for (const [task, route] of routes) insert.run(task, route.providerId, route.model, timestamp, actorId);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return getRouting();
  }

  function resolved(row, model) {
    return {
      id: row.id,
      name: row.name,
      providerType: row.provider_type,
      baseUrl: row.base_url,
      apiKey: decryptApiKey(row.api_key_cipher, row.id, env),
      model,
    };
  }

  function resolve({ task = '', providerId = '', model = '' } = {}) {
    const explicitId = String(providerId || '').trim();
    if (explicitId) {
      const row = selectProvider.get(explicitId);
      if (!row || !row.enabled) return null;
      const fallback = selectRoutes.all().find(route => route.provider_id === row.id);
      const chosen = cleanModel(model) || (fallback && fallback.model) || parseModels(row.models_json)[0] || '';
      return resolved(row, chosen);
    }
    const route = (TASK_KEYS.has(task) && selectRoute.get(task)) || selectRoute.get(DEFAULT_ROUTE);
    if (!route) return null;
    const row = selectProvider.get(route.provider_id);
    return row && row.enabled ? resolved(row, route.model) : null;
  }

  return {
    deleteProvider,
    getProvider,
    getRouting,
    listProviders,
    resolve,
    saveProvider,
    secretsKeyConfigured: () => Boolean(secretsKey(env)),
    setRouting,
  };
}

module.exports = {
  SECRET_ENV,
  SITE_AI_TASKS,
  createSiteAiStore,
  ensureSiteAiSchema,
};
