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
  assert.equal(c.dashboardUrlFor('moderation').pathname + c.dashboardUrlFor('moderation').search, '/admin');
  assert.equal(c.dashboardUrlFor('site-ai').pathname + c.dashboardUrlFor('site-ai').search, '/admin?tab=site-ai');
  assert.equal(c.adminUrlFor().pathname, '/admin');
  assert.equal(c.dashboardUrlFor('reading').pathname + c.dashboardUrlFor('reading').search, '/me?tab=reading');
  assert.equal(c.dashboardUrlFor('profile').pathname + c.dashboardUrlFor('profile').search, '/me');
  assert.equal(c.normalizeAdminTab('profile'), 'moderation');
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
  assert.match(adminGroup, /data-dashboard-tab="moderation"[\s\S]*data-dashboard-badge="moderation"/);
  assert.match(adminGroup, /data-dashboard-badge="sources"/);
  assert.doesNotMatch(html, /dashboard-tab-label|id="moderation-refresh"|id="user-management-refresh"|id="site-ai-refresh"/);
  assert.match(html, /id="dashboard-eyebrow" class="dashboard-eyebrow hidden">管理后台/);
  assert.match(html, /id="dashboard-admin-link"[^>]*>管理后台/);
  assert.match(html, /id="dashboard-personal-link"[^>]*>我的空间/);
  assert.match(html, /data-dashboard-tab="reading">我的 AI/);
  assert.match(app, /classList\.toggle\('is-admin-console', adminConsole\)/);
  assert.match(app, /\$\('#dashboard-personal-tab-group'\)\?\.classList\.toggle\('hidden', adminConsole\)/);
});
