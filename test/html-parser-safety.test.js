const assert = require('node:assert/strict');
const test = require('node:test');
const cheerio = require('cheerio');
const domutils = require('domutils');

// GHSA-wp8c-jm64-5g84: parse5 before 8.1.1 threw on two consecutive low surrogates, so one feed item could crash a worker.
test('malformed surrogate pairs in feed HTML do not crash the parser', () => {
  for (const html of ['<p>a\uDC00\uDC00b</p>', '<p>a\uD800b\uDC00\uDFFF</p>']) {
    assert.doesNotThrow(() => cheerio.load(html));
    assert.doesNotThrow(() => cheerio.load(html, null, false));
  }
  assert.equal(cheerio.load('<p>a😀b</p>')('p').text(), 'a😀b');
});

// The 2026-12-22 domutils advisories: deeply nested feed HTML overflowed the stack or took quadratic time.
test('deeply nested feed HTML neither crashes nor stalls text extraction and selection', () => {
  const depth = 20000;
  const $ = cheerio.load('<main></main>', null, false);
  let parent = $('main')[0];
  const nodes = [];
  for (let index = 0; index < depth; index += 1) {
    const [node] = $('<div></div>').get();
    node.parent = parent;
    parent.children = [node];
    nodes.push(node);
    parent = node;
  }
  const [text] = $.parseHTML('deep');
  text.parent = parent;
  parent.children = [text];

  const startedAt = Date.now();
  assert.equal(domutils.textContent($('main')[0]), 'deep');
  assert.equal(domutils.innerText($('main')[0]), 'deep');
  assert.equal(domutils.findOne(node => node === parent, [$('main')[0]]), parent);
  assert.deepEqual(domutils.removeSubsets([...nodes]), [nodes[0]]);
  assert.ok(Date.now() - startedAt < 5000);
});

test('the domutils wrapper serves the patched release and keeps the selectors cheerio needs', () => {
  assert.equal(require('domutils-upstream').removeSubsets, domutils.removeSubsets);
  const $ = cheerio.load('<ul><li>a</li><li class="x">b <i>c</i></li></ul><p>d</p>');
  assert.equal($('li:first').text(), 'a');
  assert.equal($('li').filter('.x').find('i').text(), 'c');
  assert.equal($('p').prevAll('ul').children(':not(.x)').text(), 'a');
  assert.equal($('li:has(i)').is('.x'), true);
});
