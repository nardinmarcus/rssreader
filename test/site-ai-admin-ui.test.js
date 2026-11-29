const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const appFunctions = require('./helpers/workspace-app');

const projectDir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(projectDir, 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function element() {
  return { innerHTML: '', textContent: '' };
}

function renderContext(siteAiAdmin) {
  const elements = {
    '#site-ai-status': element(),
    '#site-ai-routing': element(),
    '#site-ai-providers': element(),
  };
  const context = appFunctions({
    state: { siteAiAdmin, siteAiAdminLoading: false },
    escapeHtml,
    $: selector => elements[selector] || null,
  }, ['siteAiAdminProviders', 'siteAiRouteRowHtml', 'siteAiProviderItemHtml', 'renderSiteAiAdmin']);
  context.renderSiteAiAdmin();
  return elements;
}

const tasks = [{ key: 'rewrite', label: '改写草稿' }, { key: 'chat', label: '文章对话' }];

test('site AI tab is an administrator-only dashboard tab', () => {
  const adminTabs = html.slice(
    html.indexOf('id="dashboard-admin-tab-group"'),
    html.indexOf('</div>', html.indexOf('id="dashboard-admin-tab-group"')),
  );
  assert.match(adminTabs, /data-dashboard-tab="site-ai"/);
  assert.match(html, /id="dashboard-site-ai-panel" class="dashboard-panel hidden"/);
  assert.match(html, /id="site-ai-provider-key" type="password" autocomplete="off"/);
  assert.match(app, /const ADMIN_DASHBOARD_TABS = \[[^\]]*'site-ai'/);
  assert.match(app, /'#dashboard-site-ai-panel'\)\?\.classList\.toggle\('hidden', tab !== 'site-ai' \|\| !isAdmin\(\)\)/);
  assert.match(app, /if \(tab === 'site-ai' && isAdmin\(\)\) loadSiteAiAdmin\(\);/);
  assert.match(app, /state\.moderationActionErrors = \{\};\n  state\.siteAiAdmin = null;/);
});

test('managed routing renders the effective model, routes, and escaped provider details', () => {
  const elements = renderContext({
    secretsKeyConfigured: true,
    secretsKeyEnv: 'AI_SECRETS_KEY',
    tasks,
    siteAi: { configured: true, managed: true, providerTitle: 'Gate<way>', model: 'model-a' },
    routing: {
      default: { providerId: 'gateway', model: 'model-a' },
      tasks: { rewrite: { providerId: 'gateway', model: 'model-b' }, chat: null },
    },
    providers: [
      {
        id: 'gateway', name: 'Gate<way>', providerType: 'openai_compatible', baseUrl: 'https://gateway.example/v1',
        models: ['model-a', 'model-b'], enabled: true, hasKey: true, keyUsable: true, keyHint: '4321',
      },
      {
        id: 'off', name: 'Disabled', providerType: 'anthropic_compatible', baseUrl: 'https://off.example',
        models: [], enabled: false, hasKey: true, keyUsable: false, keyHint: '0000',
      },
    ],
  });

  assert.match(elements['#site-ai-status'].innerHTML, /当前生效：Gate&lt;way&gt; · model-a（后台管理）/);
  assert.doesNotMatch(elements['#site-ai-status'].innerHTML, /site-ai-warning/);

  const routing = elements['#site-ai-routing'].innerHTML;
  assert.equal((routing.match(/data-site-ai-route="/g) || []).length, 3);
  assert.match(routing, /data-site-ai-route="default"[\s\S]*未设置（使用环境变量）[\s\S]*value="model-a"/);
  assert.match(routing, /data-site-ai-route="rewrite"[\s\S]*value="model-b"/);
  assert.match(routing, /data-site-ai-route="chat"[\s\S]*跟随默认/);
  assert.doesNotMatch(routing, /<option value="off"/);
  assert.match(routing, /<datalist id="site-ai-models-gateway"><option value="model-a">/);

  const providers = elements['#site-ai-providers'].innerHTML;
  assert.doesNotMatch(providers, /Gate<way>/);
  assert.match(providers, /Key ····4321 · 2 个模型/);
  assert.match(providers, /data-site-ai-provider="gateway"[\s\S]*data-site-ai-action="test"/);
  assert.match(providers, /data-site-ai-provider="off"[\s\S]*Key 无法解密，请重新填写 · 0 个模型 · 已停用/);
  assert.match(providers, /is-disabled" data-site-ai-provider="off"/);
});

test('environment fallback and a missing secrets key are stated plainly', () => {
  const elements = renderContext({
    secretsKeyConfigured: false,
    secretsKeyEnv: 'AI_SECRETS_KEY',
    tasks,
    siteAi: { configured: true, managed: false, providerTitle: 'DeepSeek', model: 'deepseek-v4-flash' },
    routing: { default: null, tasks: {} },
    providers: [],
  });

  assert.match(elements['#site-ai-status'].innerHTML, /DeepSeek · deepseek-v4-flash（来自服务端环境变量）/);
  assert.match(elements['#site-ai-status'].innerHTML, /site-ai-warning">服务端尚未设置 AI_SECRETS_KEY/);
  assert.match(elements['#site-ai-providers'].innerHTML, /还没有供应商/);
});
