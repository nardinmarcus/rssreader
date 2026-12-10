const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const appFunctions = require('./helpers/workspace-app');

const projectDir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(projectDir, 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function profile(id, overrides = {}) {
  return {
    id, name: id, provider: 'custom', providerName: id, providerType: 'openai_compatible',
    apiKey: `key-${id}`, baseUrl: `https://${id}.example/v1`, model: `${id}-model`,
    temperature: 0.7, maxTokens: 2000, isDefault: false, ...overrides,
  };
}

function createContext({ siteConfigured = true, stored = {} } = {}) {
  const storage = new Map(Object.entries(stored));
  const selects = {};
  const select = () => ({
    innerHTML: '', value: '', disabled: false,
    classList: { hidden: false, toggle(name, on) { if (name === 'hidden') this.hidden = Boolean(on); } },
  });
  const context = appFunctions({
    SITE_AI_PROFILE_ID: 'site-default',
    DEFAULT_AI_PRESET_ID: 'deepseek',
    state: {
      me: { id: 'u1' },
      siteAi: siteConfigured ? { configured: true, onepageEnabled: true, provider: 'deepseek', providerTitle: 'DeepSeek', model: 'site-model' } : null,
      aiProfiles: [profile('alpha', { isDefault: true }), profile('beta')],
      activeAiProfileId: 'alpha',
      translationAiProfileId: 'site-default',
      rewriteAiProfileId: 'beta',
      agentAiProfileId: 'site-default',
      onepageAiProfileId: '',
    },
    storage: {
      getItem: key => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key),
    },
    aiScope: () => 'u1',
    escapeHtml,
    clampTemperature: value => Number(value),
    clampMaxTokens: value => Number(value),
    normalizeBaseUrl: value => String(value || ''),
    createProfileFromPreset: () => profile('fallback'),
    persistAiProfiles() {},
    scheduleAiProfileSync() {},
    updateAgentControls() {},
    onepageCanGenerate: () => true,
    $: selector => (selects[selector] ||= select()),
  }, [
    'aiPurposeOverrideKey', 'siteAiProfile', 'selectableAiProfiles', 'profileExists', 'profileByIdOrDefault',
    'currentAiProfile', 'aiProfileForPurpose', 'configFromProfile', 'aiConfigForPurpose', 'hasUsableAiConfig',
    'storedOnepageAiProfileId', 'onepageAiConfig', 'aiProfileSelectLabel', 'renderAiProfileSelect',
    'renderAiProfileControls', 'setAiProfileForPurpose',
  ]);
  return { context, storage, selects };
}

test('Onepage follows the draft profile until the reader chooses one, even when site AI is configured', () => {
  const { context } = createContext();
  context.state.onepageAiProfileId = context.storedOnepageAiProfileId();

  assert.equal(context.state.onepageAiProfileId, '');
  assert.equal(context.aiProfileForPurpose('onepage').id, 'beta');
  const config = context.onepageAiConfig();
  assert.equal(config.profileId, 'beta');
  assert.equal(config.temperature, 0.2);
  assert.equal(config.maxTokens, 4500);

  context.state.rewriteAiProfileId = 'alpha';
  assert.equal(context.aiProfileForPurpose('onepage').id, 'alpha');
});

test('an explicit Onepage choice is stored separately and can be reset to follow drafts', () => {
  const { context, storage, selects } = createContext();

  context.setAiProfileForPurpose('onepage', 'alpha');
  assert.equal(storage.get('qm_ai_onepage_profile_override:u1'), 'alpha');
  assert.equal(context.aiProfileForPurpose('onepage').id, 'alpha');
  assert.equal(context.aiProfileForPurpose('rewrite').id, 'beta');
  assert.equal(selects['#onepage-profile-select'].value, 'alpha');

  context.setAiProfileForPurpose('onepage', 'site-default');
  assert.equal(storage.get('qm_ai_onepage_profile_override:u1'), 'site-default');
  assert.equal(context.onepageAiConfig().useSiteAi, true);

  context.setAiProfileForPurpose('onepage', '');
  assert.equal(storage.has('qm_ai_onepage_profile_override:u1'), false);
  assert.equal(context.aiProfileForPurpose('onepage').id, 'beta');
  assert.equal(selects['#onepage-profile-select'].value, '');
});

test('a stored Onepage choice that no longer exists falls back to following drafts', () => {
  const removed = createContext({ stored: { 'qm_ai_onepage_profile_override:u1': 'deleted-profile' } }).context;
  assert.equal(removed.storedOnepageAiProfileId(), '');

  const siteGone = createContext({ siteConfigured: false, stored: { 'qm_ai_onepage_profile_override:u1': 'site-default' } }).context;
  assert.equal(siteGone.storedOnepageAiProfileId(), '');

  const kept = createContext({ stored: { 'qm_ai_onepage_profile_override:u1': 'alpha' } }).context;
  assert.equal(kept.storedOnepageAiProfileId(), 'alpha');
});

test('the Onepage selector offers a follow-drafts option naming the draft profile', () => {
  const { context, selects } = createContext();
  context.renderAiProfileControls();
  const select = selects['#onepage-profile-select'];

  assert.match(select.innerHTML, /^<option value="">跟随创作草稿（beta · beta-model）<\/option>/);
  assert.match(select.innerHTML, /<option value="site-default">站点默认 AI · site-model · 站点<\/option>/);
  assert.match(select.innerHTML, /<option value="alpha">alpha · alpha-model<\/option>/);
  assert.equal(select.value, '');
  assert.equal(select.classList.hidden, false);

  context.onepageCanGenerate = () => false;
  context.renderAiProfileControls();
  assert.equal(select.classList.hidden, true);
});

test('Onepage wiring uses its own purpose end to end', () => {
  assert.match(html, /id="reader-onepage-panel"[\s\S]*?<select id="onepage-profile-select" class="ai-profile-select[^"]*"[^>]*aria-label="选择用于速览的模型"/);
  assert.match(app, /openAiConfigModal\('onepage', 'onepage'\)/);
  assert.doesNotMatch(app, /openAiConfigModal\('rewrite', 'onepage'\)/);
  assert.match(app, /setAiProfileForPurpose\('onepage', e\.target\.value\)/);
  assert.match(app, /state\.onepageAiProfileId = storedOnepageAiProfileId\(\);/);
  assert.match(app, /action\.classList\.toggle\('hidden', !canGenerate\);\n  renderAiProfileSelect\('#onepage-profile-select', 'onepage'\);/);
});
