const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const appFunctions = require('./helpers/workspace-app');

const projectDir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(projectDir, 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
const styles = fs.readFileSync(path.join(projectDir, 'public', 'styles.css'), 'utf8');

function returnHarness({ activeEntry, cards = [] }) {
  const calls = [];
  const context = {
    state: { activeEntry },
    closeReaderFromRoute: () => { calls.push('close'); context.state.activeEntry = null; },
    syncListUrl: options => calls.push(['list-url', options]),
    $$: selector => { calls.push(['query', selector]); return cards; },
  };
  appFunctions(context, ['backToEntryList']);
  return { context, calls };
}

test('the reader leads with a labelled return control ahead of the source strip', () => {
  const bar = html.match(/<div id="reader-topbar" class="reader-topbar">([\s\S]*?)<div class="reader-topbar-actions">/);
  assert.ok(bar, 'expected the reader top bar');
  const button = bar[1].match(/<button\b[^>]*\bid="reader-back"[^>]*>[\s\S]*?<\/button>/);
  assert.ok(button, 'expected #reader-back to lead the reader top bar');
  assert.ok(html.indexOf('id="reader-back"') < html.indexOf('id="reader-source"'));
  assert.match(button[0], /type="button"/);
  assert.match(button[0], /aria-label="返回文章列表"/);
  assert.match(button[0], /data-qm-icon="arrow-left"/);
  assert.match(button[0], />返回<\/span>/);
  assert.match(app, /\$\('#reader-back'\)\.onclick = backToEntryList;/);
});

test('returning closes the reader, records the list URL as a new history entry, and lands on the article just read', () => {
  const focused = [];
  const card = id => ({
    dataset: { id },
    scrollIntoView: options => focused.push(['scroll', id, options]),
    focus: options => focused.push(['focus', id, options]),
  });
  const { context, calls } = returnHarness({ activeEntry: { id: 'entry-2' }, cards: [card('entry-1'), card('entry-2')] });
  context.backToEntryList();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), ['close', ['list-url', null], ['query', '#entry-list .entry-card']]);
  assert.deepEqual(JSON.parse(JSON.stringify(focused)), [
    ['scroll', 'entry-2', { block: 'center' }],
    ['focus', 'entry-2', { preventScroll: true }],
  ]);
});

test('returning is a no-op without an open article and tolerates a card that is no longer listed', () => {
  const idle = returnHarness({ activeEntry: null });
  idle.context.backToEntryList();
  assert.deepEqual(idle.calls, []);

  const filtered = returnHarness({ activeEntry: { id: 'gone' }, cards: [] });
  assert.doesNotThrow(() => filtered.context.backToEntryList());
  assert.equal(filtered.calls[0], 'close');
});

test('the return control only appears where reading hides both the sidebar and the entry list', () => {
  assert.match(styles, /\n\.reader-back \{[^}]*display: none;/);
  const block = styles.match(/\/\* Narrow reading: in-app return and a shorter path to the body\. \*\/[\s\S]*$/);
  assert.ok(block, 'expected the narrow reading block');
  assert.match(block[0], /@media \(max-width: 980px\) \{\s*#app\.reading:not\(\.reader-immersive\) \.reader-back \{\s*display: inline-flex;/);
  assert.doesNotMatch(block[0], /min-width: 981px/);
  assert.match(block[0], /\.reader-back \{[^}]*min-height: 44px;/);
});
