const test = require('node:test');
const assert = require('node:assert/strict');
const {
  renderSnapshotHtml,
  renderSnapshotMarkdown,
  articleModel,
  safeHref,
} = require('../lib/agent-snapshot');

const hostile = {
  id: 'entry-1',
  title: '<script>alert(1)</script> [x](javascript:alert(1))',
  titleZh: null,
  summary: 'Summary with <img src=x onerror=alert(1)>',
  summaryZh: null,
  author: '"quoted" & <b>',
  url: 'https://reader.example/articles/x--entry-1',
  originalUrl: 'javascript:alert(1)',
  source: { id: 's', name: 'Source <i>', category: 'article' },
  publishedAt: '2026-12-14T16:30:00.000Z',
  translation: null,
  onepage: null,
};

test('snapshot HTML escapes every value and links only web URLs or site paths', () => {
  const html = renderSnapshotHtml(articleModel({ entry: hostile, apiUrl: '/api/v1/entries/entry-1', markdownUrl: '/articles/x--entry-1.md' }));
  assert.equal(/<script|<img|<b>|<i>/.test(html), false, html);
  assert.equal(html.includes('href="javascript:'), false);
  assert.match(html, /<h1>&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /<dt>原文链接<\/dt><dd>javascript:alert\(1\)<\/dd>/, 'unsafe URLs stay plain text');
  assert.match(html, /<dt>发布时间<\/dt><dd>2026-12-15<\/dd>/, 'dates use the Asia/Shanghai calendar day');
  assert.match(html, /href="\/articles\/x--entry-1\.md"/);
});

test('snapshot Markdown escapes link text and wraps link targets', () => {
  const markdown = renderSnapshotMarkdown({
    title: 'T',
    sections: [{ title: 'S', items: [{ text: 'a [b] c', url: '/path with space', note: 'n' }, { text: 'bad', url: 'data:text/html,x' }] }],
  }, { siteUrl: 'https://reader.example/' });
  assert.match(markdown, /^- \[a \\\[b\\\] c\]\(<https:\/\/reader\.example\/path%20with%20space>\) — n$/m);
  assert.match(markdown, /^- bad$/m);
});

test('safeHref rejects protocol-relative and non-web URLs', () => {
  assert.equal(safeHref('//evil.example/x'), '');
  assert.equal(safeHref('mailto:a@b.c'), '');
  assert.equal(safeHref('/ok'), '/ok');
  assert.equal(safeHref('https://ok.example/a'), 'https://ok.example/a');
});
