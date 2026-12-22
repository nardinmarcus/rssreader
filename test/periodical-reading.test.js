const test = require('node:test');
const assert = require('node:assert/strict');
const appFunctions = require('./helpers/workspace-app');

const periodical = {
  cadence: 'daily',
  periodKey: '2026-12-22',
  entries: [{ id: 'a1', title: '第一条' }, { id: 'a2', title: '第二条' }, { id: 'a3', title: '第三条' }],
  restore: { cadence: 'daily', periodKey: '2026-12-22', documentScroll: 240 },
};

function fixture(entryId, context = periodical) {
  const calls = [];
  const c = {
    state: { activeEntry: { id: entryId }, readerPeriodical: context, readerTab: 'original', readerFocus: null, readerAssetId: '' },
    calls,
    toast: message => calls.push(['toast', message]),
    openEntryById: async (id, options) => calls.push(['open', id, options]),
    getWorkspaceNavigation: () => ({ go: target => calls.push(['go', target]) }),
    visibleEntries: () => { calls.push(['list']); return []; },
    history: { pushState: state => calls.push(['push', state]) },
    window: { location: { href: 'https://reader.invalid/' } },
    document: {},
    annotationUrl: () => '',
    readerUrlFor: () => new URL('https://reader.invalid/articles/x--123456'),
    readerRouteTitle: () => 'title',
  };
  return appFunctions(c, [
    'readerPeriodicalFor', 'readerPeriodicalNeighbor', 'movePeriodicalEntry', 'moveVisibleEntry',
    'backToPeriodical', 'backToEntryList', 'syncReaderUrl',
  ]);
}

test('next and previous follow the Issue order and stop at its edges', async () => {
  const c = fixture('a2');
  c.moveVisibleEntry(1);
  c.moveVisibleEntry(-1);
  assert.deepEqual(c.calls.map(call => call.slice(0, 2)), [['open', 'a3'], ['open', 'a1']]);
  assert.equal(c.calls[0][2].periodical, periodical);

  const last = fixture('a3');
  await last.movePeriodicalEntry(1);
  assert.deepEqual(last.calls, [['toast', '已是本期最后一篇']]);
});

test('ordinary reading keeps the list order', () => {
  const c = fixture('a2', null);
  c.moveVisibleEntry(1);
  assert.deepEqual(c.calls, [['list']]);
});

test('an article outside the Issue never inherits its context', () => {
  const c = fixture('a1');
  assert.equal(c.readerPeriodicalFor(periodical, 'elsewhere'), null);
  assert.equal(c.readerPeriodicalFor(undefined, 'a1'), null);
  assert.equal(c.readerPeriodicalFor(periodical, 'a1'), periodical);
});

test('the Issue context survives in history state and Return restores the Issue position', () => {
  const c = fixture('a1');
  c.syncReaderUrl();
  assert.equal(c.calls[0][1].periodical, periodical);
  c.backToEntryList();
  const target = c.calls[1][1];
  assert.equal(target.view, 'periodicals');
  assert.equal(target.pathname, '/periodicals/daily/2026-12-22');
  assert.equal(target.push, true);
  assert.equal(target.restore, periodical.restore);
});

test('an article opened from the periodicals page loads the article list exactly once', async () => {
  const reloads = [];
  const c = appFunctions({
    state: { entriesLoadState: 'loading' },
    reloadContent: async options => { reloads.push(options); },
    renderList: () => reloads.push('error list'),
  }, ['hydrateEntryList']);
  const owner = { isCurrent: () => true };
  await c.hydrateEntryList(owner);
  assert.equal(reloads.length, 1);
  assert.equal(reloads[0].keepReader, true);
  assert.equal(reloads[0].navigation, owner);

  c.state.entriesLoadState = 'ready';
  await c.hydrateEntryList(owner);
  assert.equal(reloads.length, 1);

  c.state.entriesLoadState = 'loading';
  c.reloadContent = async () => { throw new Error('offline'); };
  await c.hydrateEntryList(owner);
  assert.equal(c.state.entriesLoadState, 'error');
  assert.equal(reloads.at(-1), 'error list');
});
