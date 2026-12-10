const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const appFunctions = require('./helpers/workspace-app');

const projectDir = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
const styles = fs.readFileSync(path.join(projectDir, 'public', 'styles.css'), 'utf8');

function renderListWith(stateOverrides) {
  const appended = [];
  const el = {
    innerHTML: '',
    scrollTop: 0,
    classList: { toggle() {}, add() {}, remove() {} },
    appendChild(node) { appended.push(node); },
  };
  const context = {
    state: {
      view: 'all',
      filterSource: null,
      filterCategory: null,
      assetFilter: null,
      listSort: 'latest',
      homeTab: 'entries',
      q: '',
      read: new Set(),
      starred: new Set(),
      ...stateOverrides,
    },
    navigator: { onLine: true },
    $: selector => (selector === '#entry-list' ? el : { classList: { toggle() {} }, innerHTML: '' }),
    document: { createElement: tag => ({ tag, className: '', textContent: '', innerHTML: '' }) },
    isHomeScope: () => true,
    isSourceHistoryMode: () => false,
    sourceById: () => null,
    renderEntryPaneTabs: () => {},
    renderListControls: () => {},
    renderAssetActivityStrip: () => {},
    visibleEntries: () => [],
    renderEntryListFooter: () => {},
    escapeHtml: value => String(value || '').replace(/</g, '&lt;'),
    assetDirectoryLabel: value => value,
    Intl,
  };
  appFunctions(context, ['offlineListEmptyHtml', 'listLoadingHtml', 'listLoadErrorHtml', 'sourceCoverageNoticeLabel', 'renderList']);
  context.renderList();
  return appended;
}

test('the entry list reports loading instead of an empty feed until the first entries arrive', () => {
  const appended = renderListWith({ entriesLoadState: 'loading' });
  assert.equal(appended.length, 1);
  assert.equal(appended[0].className, 'list-loading');
  assert.match(appended[0].innerHTML, /role="status"[^>]*>正在加载订阅内容…/);
  assert.doesNotMatch(appended[0].innerHTML, /空空如也/);
});

test('a failed first load keeps its recovery action when the list re-renders', () => {
  const appended = renderListWith({ entriesLoadState: 'error', contentLoadError: '502 <bad gateway>' });
  assert.equal(appended.length, 1);
  assert.equal(appended[0].className, 'list-empty');
  assert.match(appended[0].innerHTML, /数据加载失败：502 &lt;bad gateway>/);
  assert.match(appended[0].innerHTML, /重新加载/);
  assert.doesNotMatch(appended[0].innerHTML, /空空如也/);
});

test('a loaded but empty list still shows the ordinary empty state', () => {
  const appended = renderListWith({ entriesLoadState: 'ready' });
  assert.equal(appended.length, 1);
  assert.equal(appended[0].className, 'list-empty');
  assert.match(appended[0].innerHTML, /这里空空如也/);
});

test('sources and entries start as loading and only a successful response marks them ready', async () => {
  assert.match(app, /\n  sourcesLoadState: 'loading',\n/);
  assert.match(app, /\n  entriesLoadState: 'loading',\n/);
  const context = {
    state: { sources: [], filterSource: null, sourcesLoadState: 'loading', workspacePage: '', dashboardTab: '' },
    api: async () => ({ sources: [{ id: 'a', enabled: true, category: 'article' }], refreshing: false }),
    renderManageStatus: () => {},
    renderSourceRefreshButton: () => {},
    renderSidebar: () => {},
  };
  appFunctions(context, ['loadSources']);
  await context.loadSources();
  assert.equal(context.state.sourcesLoadState, 'ready');

  context.api = async () => { throw new Error('offline'); };
  context.state.sourcesLoadState = 'loading';
  await assert.rejects(() => context.loadSources());
  assert.equal(context.state.sourcesLoadState, 'loading');

  const loadEntries = app.slice(app.indexOf('async function loadEntries('), app.indexOf('\n}', app.indexOf('async function loadEntries(')));
  assert.equal((loadEntries.match(/state\.entries = entries;\n\s+state\.entriesLoadState = 'ready';/g) || []).length, 2);
});

test('the sidebar names the pending or failed source load instead of claiming there are no sources', () => {
  const context = { CATEGORY_LABELS: { article: '文章', news: '资讯', podcast: '播客' } };
  appFunctions(context, ['sidebarSourceEmptyText']);
  assert.equal(context.sidebarSourceEmptyText('loading', 'all'), '正在加载订阅源…');
  assert.equal(context.sidebarSourceEmptyText('error', 'news'), '订阅源加载失败，请重新加载');
  assert.equal(context.sidebarSourceEmptyText('ready', 'all'), '暂无已启用订阅源');
  assert.equal(context.sidebarSourceEmptyText('ready', 'news'), '资讯分类暂无已启用订阅源');
  assert.equal(context.sidebarSourceEmptyText(undefined, 'all'), '暂无已启用订阅源');
  assert.match(app, /sidebarSourceEmptyText\(state\.sourcesLoadState, activeCategory\)/);
});

test('counts stay blank rather than reading zero while their data is still loading', () => {
  const syncListCount = app.slice(app.indexOf('function syncListCount('), app.indexOf('\n}', app.indexOf('function syncListCount(')));
  assert.match(syncListCount, /state\.entriesLoadState === 'loading'/);
  assert.equal((app.match(/\n  syncListCount\(\);/g) || []).length, 2);
  // Sidebar tiles show unread counts: blank until the unread scope loads, and blank at zero.
  assert.match(app, /if \(!Array\.isArray\(ids\)\) return null;/);
  assert.match(app, /function formatUnreadCount\(count\) \{\s*if \(!count\) return '';/);
  assert.match(app, /countEl\.textContent = unreadText;/);
});

test('the first paint and a failed first load both route through the shared list states', () => {
  const init = app.match(/\/\* ---------- Init ---------- \*\/[\s\S]+?\n\}\)\(\);/)[0];
  assert.doesNotMatch(init, /<div class="list-empty">正在加载订阅内容…<\/div>/);
  assert.match(init, /<div class="list-loading">\$\{listLoadingHtml\(\)\}<\/div>/);
  assert.match(init, /\]\)\.catch\(error => \{\s*markInitialLoadFailed\(error\);\s*throw error;\s*\}\);/);
  assert.match(init, /<div class="list-empty">\$\{listLoadErrorHtml\(\)\}<\/div>/);
  const markFailed = app.slice(app.indexOf('function markInitialLoadFailed('), app.indexOf('\n}', app.indexOf('function markInitialLoadFailed(')));
  assert.match(markFailed, /if \(state\.entriesLoadState === 'loading'\) state\.entriesLoadState = 'error';/);
  assert.match(markFailed, /if \(state\.sourcesLoadState === 'loading'\) state\.sourcesLoadState = 'error';/);
  assert.match(styles, /\n\.list-loading \{/);
  assert.match(styles, /\n\.list-skeleton-row \{/);
});
