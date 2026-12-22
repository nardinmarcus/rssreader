const assert = require('node:assert/strict');
const test = require('node:test');
const cheerio = require('cheerio');

// GHSA-wp8c-jm64-5g84: parse5 before 8.1.1 threw on two consecutive low surrogates, so one feed item could crash a worker.
test('malformed surrogate pairs in feed HTML do not crash the parser', () => {
  for (const html of ['<p>a\uDC00\uDC00b</p>', '<p>a\uD800b\uDC00\uDFFF</p>']) {
    assert.doesNotThrow(() => cheerio.load(html));
    assert.doesNotThrow(() => cheerio.load(html, null, false));
  }
  assert.equal(cheerio.load('<p>a😀b</p>')('p').text(), 'a😀b');
});
