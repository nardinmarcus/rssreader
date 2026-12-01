const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const appFunctions = require('./helpers/workspace-app');

const projectDir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(projectDir, 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');

function constant(name) {
  const match = new RegExp(`^const ${name} = ([\\s\\S]*?);\\n`, 'm').exec(app);
  assert.ok(match, name);
  return Function(`return (${match[1]});`)();
}

function routing(pathname = '/me') {
  return appFunctions({
    window: { location: { href: `https://rss.example${pathname}`, pathname: pathname.split('?')[0] } },
    URL,
    DASHBOARD_TABS: constant('DASHBOARD_TABS'),
    ADMIN_DASHBOARD_TABS: constant('ADMIN_DASHBOARD_TABS'),
    DEFAULT_ADMIN_TAB: constant('DEFAULT_ADMIN_TAB'),
    ADMIN_SECTIONS: constant('ADMIN_SECTIONS'),
    state: {
      dashboardTab: 'profile',
      userManagement: { q: '', status: 'all', role: 'all', sort: 'created_desc', page: 1, userId: '' },
    },
  }, [
    'normalizeDashboardTab', 'normalizeAdminTab', 'isAdminDashboardTab', 'personalDashboardTab',
    'dashboardTitleFor', 'dashboardPathMatches', 'dashboardUrlFor', 'adminUrlFor',
  ]);
}

test('administrator sections live under /admin and personal ones under /me', () => {
  const c = routing();
  assert.equal(c.dashboardUrlFor('overview').pathname + c.dashboardUrlFor('overview').search, '/admin');
  assert.equal(c.dashboardUrlFor('moderation').pathname + c.dashboardUrlFor('moderation').search, '/admin?tab=moderation');
  assert.equal(c.dashboardUrlFor('site-ai').pathname + c.dashboardUrlFor('site-ai').search, '/admin?tab=site-ai');
  assert.equal(c.adminUrlFor().pathname, '/admin');
  assert.equal(c.dashboardUrlFor('reading').pathname + c.dashboardUrlFor('reading').search, '/me?tab=reading');
  assert.equal(c.dashboardUrlFor('profile').pathname + c.dashboardUrlFor('profile').search, '/me');
  assert.equal(c.normalizeAdminTab('profile'), 'overview');
  assert.equal(c.normalizeAdminTab('users'), 'users');
  assert.equal(c.personalDashboardTab('sources'), 'profile');
  assert.equal(c.dashboardTitleFor('site-ai'), '站点 AI · 管理后台 · Namoo Reader');
  assert.equal(c.dashboardTitleFor('profile'), '我的空间 · Namoo Reader');
});

test('legacy /me admin links are recognised so they can be replaced with /admin', () => {
  assert.equal(routing('/me?tab=users').dashboardPathMatches('users'), false);
  assert.equal(routing('/admin').dashboardPathMatches('users'), true);
  assert.equal(routing('/dashboard').dashboardPathMatches('profile'), true);
  assert.match(app, /admin: adminPath \|\| \(dashboardPath && ADMIN_DASHBOARD_TABS\.includes\(normalizeDashboardTab\(params\.get\('tab'\)\)\)\)/);
  assert.match(app, /dashboardTab: adminPath \? normalizeAdminTab\(params\.get\('tab'\)\)/);
});

test('a dashboard URL tab names a panel, not a reader tab, when the route is restored', () => {
  assert.match(app, /route\.dashboard \|\| route\.admin \? \{ tab: route\.dashboardTab \} : \{\}/);
  assert.match(app, /if \(route\.dashboard \|\| route\.admin\) await openMyCommentsModal\(\{ push: false, tab: route\.dashboardTab, admin: route\.admin \}\)/);
});

test('the admin console shows only its own sections and states where the user is', () => {
  const adminGroup = html.slice(html.indexOf('id="dashboard-admin-tab-group"'), html.indexOf('</div>', html.indexOf('id="dashboard-admin-tab-group"')));
  assert.match(adminGroup, /data-dashboard-tab="overview"[\s\S]*data-dashboard-tab="moderation"[\s\S]*data-dashboard-badge="moderation"/);
  assert.match(adminGroup, /data-dashboard-badge="sources"/);
  assert.doesNotMatch(html, /dashboard-tab-label|id="moderation-refresh"|id="user-management-refresh"|id="site-ai-refresh"/);
  assert.match(html, /id="dashboard-eyebrow" class="dashboard-eyebrow hidden">管理后台/);
  assert.match(html, /id="dashboard-admin-link"[^>]*>管理后台/);
  assert.match(html, /id="dashboard-personal-link"[^>]*>我的空间/);
  assert.match(html, /data-dashboard-tab="reading">我的 AI/);
  assert.match(app, /classList\.toggle\('is-admin-console', adminConsole\)/);
  assert.match(app, /\$\('#dashboard-personal-tab-group'\)\?\.classList\.toggle\('hidden', adminConsole\)/);
});

function overviewContext(overview) {
  const elements = {
    '#admin-overview-kpis': { innerHTML: '' },
    '#admin-overview-todo': { innerHTML: '' },
    '#admin-overview-system': { innerHTML: '' },
  };
  const context = appFunctions({
    state: { adminOverview: overview, adminOverviewLoading: false },
    $: selector => elements[selector] || null,
    escapeHtml: value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    lucideIcon: name => `<i data-icon="${name}"></i>`,
    formatAssetTime: ts => `t${ts}`,
  }, ['adminOverviewTodoItems', 'adminOverviewKpiHtml', 'adminModeLabel', 'renderAdminOverview']);
  context.renderAdminOverview();
  return elements;
}

const healthy = {
  moderation: { pending: 0, oldestCreatedAt: null },
  sources: { total: 79, enabled: 56, failing: 0, failingNames: [] },
  users: { total: 1, active: 1, disabled: 0, admins: 1 },
  siteAi: { configured: true, managed: true, providerTitle: 'Gate<way>', model: 'model-a', secretsKeyConfigured: true, staleModels: [], unusableKeys: [] },
  translation: { mode: 'all', queued: 0, running: 0, failed: 0 },
  onepage: { mode: 'admin' },
  periodicals: { mode: 'off' },
};

test('the overview lists only real work, ordered pending first, and links each item to its section', () => {
  const elements = overviewContext({
    ...healthy,
    moderation: { pending: 2, oldestCreatedAt: 1700 },
    sources: { ...healthy.sources, failing: 4, failingNames: ['Every', 'Gwern', 'ChinAI'] },
    siteAi: { ...healthy.siteAi, staleModels: [{ providerName: 'OpenRouter', model: 'old-model' }] },
    translation: { ...healthy.translation, failed: 1 },
  });
  const todo = elements['#admin-overview-todo'].innerHTML;
  assert.ok(todo.indexOf('2 条投稿等待审核') < todo.indexOf('4 个订阅源抓取失败'));
  assert.match(todo, /最早一条提交于 t1700[\s\S]*data-admin-overview-open="moderation"/);
  assert.match(todo, /Every、Gwern、ChinAI 等 4 个[\s\S]*data-admin-overview-open="sources"/);
  assert.match(todo, /OpenRouter · old-model[\s\S]*data-admin-overview-open="site-ai"/);
  assert.match(todo, /1 个翻译任务失败/);
  const kpis = elements['#admin-overview-kpis'].innerHTML;
  assert.match(kpis, /待审投稿<\/div>\s*<strong>2<\/strong>/);
  assert.match(kpis, /Gate&lt;way&gt; · model-a/);
  assert.doesNotMatch(kpis, /Gate<way>/);
});

test('a healthy site says so instead of inventing work', () => {
  const elements = overviewContext(healthy);
  assert.match(elements['#admin-overview-todo'].innerHTML, /目前没有需要处理的事/);
  assert.match(elements['#admin-overview-kpis'].innerHTML, /后台管理/);
  assert.match(elements['#admin-overview-system'].innerHTML, /Onepage · 仅管理员[\s\S]*Key 加密主密钥 · 已设置/);
});

test('My Space lets the AI form grow with the page instead of trapping it in a fixed inner scroll', () => {
  const styles = fs.readFileSync(path.join(projectDir, 'public', 'styles.css'), 'utf8');
  assert.match(styles, /\.dashboard-ai-mount \{[^}]*overflow: clip;/);
  assert.match(styles, /\.dashboard-ai-mount \.ai-config-content \{[^}]*overflow: visible;/);
  assert.match(styles, /\.dashboard-ai-mount \.ai-profile-form \{\s*overflow: visible;/);
});
