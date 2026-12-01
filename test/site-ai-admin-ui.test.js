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
    formatAssetTime: ts => `t${ts}`,
    SITE_AI_ROUTE_SEPARATOR: '::',
  }, [
    'siteAiRouteValue', 'siteAiSelectableModels', 'siteAiAdminProviders',
    'siteAiRouteRowHtml', 'siteAiKeyStateText', 'siteAiProviderItemHtml', 'renderSiteAiAdmin',
  ]);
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
        models: ['model-a', 'model-b'], availableModels: ['model-a', 'model-b', 'model-z'], staleModels: [],
        modelsFetchedAt: 1700, enabled: true, hasKey: true, keyUsable: true, keyHint: '4321',
      },
      {
        id: 'off', name: 'Disabled', providerType: 'anthropic_compatible', baseUrl: 'https://off.example',
        models: [], availableModels: [], staleModels: [], modelsFetchedAt: null,
        enabled: false, hasKey: true, keyUsable: false, keyHint: '0000',
      },
    ],
  });

  assert.match(elements['#site-ai-status'].innerHTML, /当前生效：Gate&lt;way&gt; · model-a（后台管理）/);
  assert.doesNotMatch(elements['#site-ai-status'].innerHTML, /site-ai-warning/);

  const routing = elements['#site-ai-routing'].innerHTML;
  assert.equal((routing.match(/data-site-ai-route="/g) || []).length, 3);
  assert.doesNotMatch(routing, /type="text"|datalist|模型 ID/);
  assert.match(routing, /data-site-ai-route="default"[\s\S]*未设置（使用服务器环境变量）[\s\S]*<optgroup label="Gate&lt;way&gt;"><option value="gateway::model-a" selected>model-a/);
  assert.match(routing, /data-site-ai-route="rewrite"[\s\S]*<option value="gateway::model-b" selected>model-b/);
  assert.match(routing, /data-site-ai-route="chat"[\s\S]*跟随默认/);
  assert.doesNotMatch(routing, /value="gateway::model-z"/);
  assert.doesNotMatch(routing, /<optgroup label="Disabled"/);

  const providers = elements['#site-ai-providers'].innerHTML;
  assert.doesNotMatch(providers, /Gate<way>/);
  assert.match(providers, /Key 已加密保存 ····4321 · t1700 验证通过 · 启用 2 \/ 3 个模型/);
  assert.match(providers, /data-site-ai-provider="gateway"[\s\S]*data-site-ai-action="test"/);
  assert.match(providers, /data-site-ai-provider="off"[\s\S]*Key 无法解密，请更换 Key · 0 个模型 · 尚未拉取模型列表 · 已停用/);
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
  assert.match(elements['#site-ai-routing'].innerHTML, /先在上面添加供应商并启用模型/);
});

test('a routed model that vanished upstream stays visible with a warning instead of silently changing', () => {
  const elements = renderContext({
    secretsKeyConfigured: true,
    secretsKeyEnv: 'AI_SECRETS_KEY',
    tasks,
    siteAi: { configured: true, managed: true, providerTitle: 'Gateway', model: 'old-model' },
    routing: { default: { providerId: 'gateway', model: 'old-model' }, tasks: {} },
    providers: [{
      id: 'gateway', name: 'Gateway', providerType: 'openai_compatible', baseUrl: 'https://gateway.example/v1',
      models: ['old-model', 'new-model'], availableModels: ['new-model'], staleModels: ['old-model'],
      modelsFetchedAt: 1700, enabled: true, hasKey: true, keyUsable: true, keyHint: '4321',
    }],
  });

  const routing = elements['#site-ai-routing'].innerHTML;
  assert.match(routing, /site-ai-route is-stale" data-site-ai-route="default"/);
  assert.match(routing, /<option value="gateway::old-model" selected>已不可用：old-model/);
  assert.match(routing, /<option value="gateway::new-model">new-model/);
  assert.match(elements['#site-ai-providers'].innerHTML, /1 个已启用模型不在最新列表里：old-model/);
});

test('provider form fetches models instead of accepting typed model IDs', () => {
  const form = html.slice(html.indexOf('id="site-ai-provider-form"'), html.indexOf('</form>', html.indexOf('id="site-ai-provider-form"')));
  assert.doesNotMatch(form, /<textarea|每行一个/);
  assert.match(form, /id="site-ai-provider-fetch-models"[^>]*>连接并拉取模型/);
  assert.match(form, /id="site-ai-provider-models" class="site-ai-model-chips" role="group"/);
  assert.match(form, /id="site-ai-provider-key-replace"[^>]*>更换 Key/);
  assert.match(app, /'\/api\/admin\/ai\/providers\/models-preview'/);
  assert.ok(html.indexOf('<h3>供应商</h3>') < html.indexOf('<h3>任务模型</h3>'));
});
