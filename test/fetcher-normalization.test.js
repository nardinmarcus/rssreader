const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const dns = require('node:dns').promises;
const fs = require('fs');
const { createTempDataDir } = require('./helpers/temp-data-dir');

const dataDir = createTempDataDir();
process.env.NAMOO_READER_DATA_DIR = dataDir;
const store = require('../lib/store');
const fetcher = require('../lib/fetcher');
const snapshots = require('../lib/source-snapshots');
const { normalizeFeedAuthor, structuredDatePublished, htmlIndexPosts, parseRssIndexFeed } = fetcher;

function stubPublicDns(hostnames) {
  const originalLookup = dns.lookup;
  const allowed = new Set(hostnames);
  dns.lookup = async (hostname, options) => allowed.has(hostname)
    ? [{ address: '93.184.216.34', family: 4 }]
    : originalLookup(hostname, options);
  return () => { dns.lookup = originalLookup; };
}

test.after(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('feed author objects and arrays become SQLite-safe text', () => {
  assert.equal(normalizeFeedAuthor({
    name: ['Philipp Schmid'],
    title: ['Developer Relations Engineer'],
  }), 'Philipp Schmid');
  assert.equal(normalizeFeedAuthor(['Alice', { name: ['Bob'] }]), 'Alice、Bob');
  assert.equal(normalizeFeedAuthor(null), '');
});

test('YouTube Atom podcast descriptions become structured playable show notes', async () => {
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example']);
  const feedUrl = 'https://feeds.example/youtube-podcast.xml';
  globalThis.fetch = async input => {
    assert.equal(String(input), feedUrl);
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom"
        xmlns:yt="http://www.youtube.com/xml/schemas/2015"
        xmlns:media="http://search.yahoo.com/mrss/">
        <title>Zhang Xiaojun Podcast</title>
        <entry>
          <id>yt:video:abcDEF123_-</id>
          <yt:videoId>abcDEF123_-</yt:videoId>
          <title>145. 口述 SpaceX 开发史</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=abcDEF123_-"/>
          <author><name>Zhang Xiaojun Podcast</name></author>
          <published>2026-06-12T11:59:49+00:00</published>
          <media:group>
            <media:thumbnail url="https://i.ytimg.com/vi/abcDEF123_-/hqdefault.jpg" width="480" height="360"/>
            <media:description>张小珺与嘉宾的深度访谈节目简介。

OUTLINE:
00:01:24 SpaceX 的 IPO
01:03:42 SpaceX 内部的真实情况

LINKS：
小宇宙 (https://www.xiaoyuzhoufm.com/podcast/example)

DISCLAIMER: 本内容不作为投资建议。
CONTACT: xiaojunzhang@example.com</media:description>
          </media:group>
        </entry>
      </feed>`, { status: 200, headers: { 'content-type': 'application/atom+xml; charset=utf-8' } });
  };
  try {
    const result = await fetcher.fetchSource({
      id: 'youtube-podcast-fixture',
      name: 'YouTube Podcast fixture',
      category: 'podcast',
      enabled: true,
      limit: 10,
      feeds: [feedUrl],
    });
    const entry = result.entries[0];

    assert.equal(result.status, 'ok');
    assert.equal(entry.title, '145. 口述 SpaceX 开发史');
    assert.equal(entry.link, 'https://www.youtube.com/watch?v=abcDEF123_-');
    assert.equal(entry.author, 'Zhang Xiaojun Podcast');
    assert.equal(entry.published, '2026-06-12T11:59:49.000Z');
    assert.match(entry.summary, /^张小珺与嘉宾的深度访谈节目简介/);
    assert.doesNotMatch(entry.summary, /文字范围|节目时间轴/);
    assert.match(entry.content, /class="youtube-podcast-player"/);
    assert.match(entry.content, /data-youtube-video-id="abcDEF123_-"/);
    assert.doesNotMatch(entry.content, /<iframe\b/i);
    assert.match(entry.content, /<h2>节目简介<\/h2>/);
    assert.match(entry.content, /<h2>节目时间轴<\/h2>/);
    assert.match(entry.content, /href="https:\/\/www\.youtube\.com\/watch\?v=abcDEF123_-&amp;t=84s"/);
    assert.match(entry.content, /<strong>00:01:24<\/strong>/);
    assert.match(entry.content, /<h2>相关链接<\/h2>/);
    assert.match(entry.content, /href="https:\/\/www\.xiaoyuzhoufm\.com\/podcast\/example"/);
    assert.match(entry.content, /<h2>免责声明<\/h2>/);
    assert.match(entry.content, /<h2>联系信息<\/h2>/);
    assert.match(entry.content, /YouTube RSS 未提供逐字稿/);
    assert.equal(entry.image, 'https://i.ytimg.com/vi/abcDEF123_-/hqdefault.jpg');
  } finally {
    restoreDns();
    globalThis.fetch = originalFetch;
  }
});

test('embedded article publication date wins over CMS update metadata', () => {
  const html = String.raw`self.__next_f.push([1,"{\"_createdAt\":\"2025-02-24T14:37:19Z\",\"_updatedAt\":\"2026-07-03T10:15:42Z\",\"publishedOn\":\"2025-02-24T14:38:00.000Z\"}"])`;

  assert.equal(structuredDatePublished(html), '2025-02-24T14:38:00.000Z');
});

test('SQLite remains the article and source-count truth when cache.json is empty', () => {
  store.upsertEntries([{
    id: 'sqlite-only-entry',
    sourceId: 'openai',
    title: 'SQLite survives an empty runtime cache',
    link: 'https://example.com/sqlite-entry',
    author: 'Namoo',
    published: '2026-07-11T00:00:00.000Z',
    publishedTs: Date.parse('2026-07-11T00:00:00.000Z'),
    summary: 'The persisted article must remain visible without cache.json.',
    content: '<p>Persisted content</p>',
  }]);

  fetcher.loadDisk();
  const entries = fetcher.getEntries({ limit: 5 });
  const openai = fetcher.getSourcesMeta().find(source => source.id === 'openai');
  assert.equal(entries.some(entry => entry.id === 'sqlite-only-entry'), true);
  assert.equal(openai.entryCount, 1);
  assert.equal(openai.status, 'cached');
});

test('legacy reader-submission cache cannot republish an entry missing from SQLite', () => {
  fs.writeFileSync(`${dataDir}/cache.json`, JSON.stringify({
    'user-submitted': {
      fetchedAt: Date.now(),
      status: 'ok',
      entries: [{
        id: 'stale-reader-submission',
        sourceId: 'user-submitted',
        title: 'Must not return from cache',
        link: 'https://example.com/stale-reader-submission',
        author: 'legacy cache',
        published: '2026-07-01T00:00:00.000Z',
        publishedTs: Date.parse('2026-07-01T00:00:00.000Z'),
        summary: 'This row does not exist in SQLite.',
        content: '<p>stale</p>',
      }],
    },
  }));

  fetcher.loadDisk();

  assert.equal(store.getEntry('stale-reader-submission'), null);
  assert.equal(fetcher.getEntries({ sourceId: 'user-submitted', limit: 20 })
    .some(entry => entry.id === 'stale-reader-submission'), false);
});

test('shadow feed refresh captures the normalized entry without changing the legacy read path', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example']);
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  const feedUrl = 'https://feeds.example/pipeline-shadow.xml';
  globalThis.fetch = async input => {
    assert.equal(String(input), feedUrl);
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>Pipeline shadow feed</title>
        <item><title>Shadow feed entry</title><link>https://example.com/shadow-feed-entry</link>
          <guid>shadow-feed-entry</guid><pubDate>Tue, 14 Jul 2026 08:00:00 GMT</pubDate>
          <description><![CDATA[<p>Legacy feed body with enough text for capture.</p>]]></description>
        </item>
      </channel></rss>`, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  };
  try {
    const result = await fetcher.fetchSource({
      id: 'pipeline-shadow-source',
      name: 'Pipeline shadow source',
      enabled: true,
      limit: 10,
      feeds: [feedUrl],
    });
    const entry = result.entries[0];
    const current = store.getCurrentArticleDocument(entry.id);

    assert.equal(current.provenance, 'feed');
    assert.equal(current.snapshotId, null);
    assert.equal(store.getEntry(entry.id).content, entry.content);
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('Paul Graham hydration carries redirected HTTP bytes into a fetched snapshot', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example', 'paulgraham.com']);
  const feedUrl = 'https://feeds.example/paulgraham.xml';
  const articleUrl = 'https://paulgraham.com/start.html';
  const finalUrl = 'https://paulgraham.com/final/essay.html';
  const rawHtml = `<html><head><title>PG evidence essay</title></head><body><table><tr><td width="435">
    <p>${'A durable Paul Graham essay sentence with enough detail. '.repeat(18)}</p>
    <p><a href="notes.html">Evidence notes</a></p>
  </td></tr></table></body></html>`;
  const rawHash = crypto.createHash('sha256').update(rawHtml).digest('hex');
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async input => {
    const url = String(input);
    if (url === feedUrl) {
      return new Response(`<?xml version="1.0"?><rss version="2.0"><channel><title>PG</title>
        <item><title>PG evidence essay</title><link>${articleUrl}</link><guid>pg-evidence</guid>
          <pubDate>Tue, 14 Jul 2026 07:00:00 GMT</pubDate><description>Feed teaser</description></item>
      </channel></rss>`, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    }
    if (url === articleUrl) return new Response(null, { status: 302, headers: { location: finalUrl } });
    assert.equal(url, finalUrl);
    return new Response(rawHtml, { status: 200, headers: {
      'content-type': 'text/html; charset=utf-8',
      etag: 'pg-evidence-etag',
    } });
  };
  try {
    const result = await fetcher.fetchSource({
      id: 'paulgraham',
      name: 'Paul Graham',
      enabled: true,
      limit: 5,
      feeds: [feedUrl],
    });
    const entry = result.entries[0];
    const current = store.getCurrentArticleDocument(entry.id);

    assert.equal(current.provenance, 'fetched');
    assert.notEqual(current.snapshotId, null);
    assert.deepEqual(await snapshots.read(rawHash), Buffer.from(rawHtml));
    assert.equal(current.resources.some(resource => resource.url === 'https://paulgraham.com/final/notes.html'), true);
    assert.doesNotMatch(JSON.stringify(result), /responseMeta|bodyPath|rawHash/);
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('Lilian Weng feed excerpts hydrate from the original page and survive refresh', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example', 'lilianweng.github.io']);
  const feedUrl = 'https://feeds.example/lilian-weng.xml';
  const articleUrl = 'https://lilianweng.github.io/posts/2026-07-04-harness/';
  const excerpt = 'The RSS excerpt explains recursive self-improvement and deployment systems, but it only contains the opening discussion. '.repeat(8);
  const lateMarker = 'Late-page Lilian Weng regression marker 4704.';
  let articleRequests = 0;
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async input => {
    const url = String(input);
    if (url === feedUrl) {
      return new Response(`<?xml version="1.0"?><rss version="2.0"><channel><title>Lil'Log</title>
        <item><title>Harness Engineering for Self-Improvement</title><link>${articleUrl}</link>
          <guid>${articleUrl}</guid><pubDate>Sat, 04 Jul 2026 00:00:00 GMT</pubDate>
          <description><![CDATA[<p>${excerpt}</p><p>${excerpt}</p>]]></description></item>
      </channel></rss>`, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    }
    assert.equal(url, articleUrl);
    articleRequests += 1;
    return new Response(`<html><head><title>Harness Engineering for Self-Improvement</title></head><body><article>
      <div class="post-content"><p>${'Complete article evidence about harness design and optimization. '.repeat(80)}</p>
        <h2>Future Challenges</h2><p>${lateMarker}</p></div>
    </article></body></html>`, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  };

  try {
    const source = {
      id: 'lilian-weng',
      name: 'Lilian Weng',
      category: 'article',
      enabled: true,
      limit: 10,
      feeds: [feedUrl],
    };
    const first = await fetcher.fetchSource(source);
    const entryId = first.entries[0].id;
    const firstPersisted = store.getEntry(entryId);

    assert.equal(articleRequests, 1);
    assert.equal(firstPersisted.originalFetchedAt > 0, true);
    assert.match(first.entries[0].content, /Future Challenges/);
    assert.match(firstPersisted.content, new RegExp(lateMarker));

    const second = await fetcher.fetchSource(source);
    const secondPersisted = store.getEntry(entryId);
    assert.equal(articleRequests, 1);
    assert.match(second.entries[0].content, new RegExp(lateMarker));
    assert.equal(secondPersisted.content, firstPersisted.content);
    assert.equal(secondPersisted.originalFetchedAt, firstPersisted.originalFetchedAt);
    const current = store.getCurrentArticleDocument(entryId);
    assert.equal(current.provenance, 'fetched');
    assert.notEqual(current.snapshotId, null);
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('OpenRouter feed excerpts hydrate every retained article from the original page', async () => {
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example', 'openrouter.ai']);
  const feedUrl = 'https://feeds.example/openrouter.xml';
  const articles = [
    { slug: 'routing-guide', marker: 'Complete routing guide marker 7301.' },
    { slug: 'provider-benchmarks', marker: 'Complete provider benchmark marker 7302.' },
  ];
  const articleRequests = [];
  const excerpt = 'The OpenRouter RSS feed publishes a useful introduction but not the complete article body. '.repeat(2);
  globalThis.fetch = async input => {
    const url = String(input);
    if (url === feedUrl) {
      const items = articles.map((article, index) => `<item><title>${article.slug}</title>
        <link>https://openrouter.ai/blog/insights/${article.slug}/</link>
        <guid>https://openrouter.ai/blog/insights/${article.slug}/</guid>
        <pubDate>${index ? 'Tue, 28 Jul 2026' : 'Wed, 29 Jul 2026'} 00:00:00 GMT</pubDate>
        <description><![CDATA[<p>${excerpt}</p>]]></description></item>`).join('');
      return new Response(`<rss version="2.0"><channel><title>OpenRouter Blog</title>${items}</channel></rss>`, {
        status: 200,
        headers: { 'content-type': 'application/xml; charset=utf-8' },
      });
    }
    const article = articles.find(item => url.endsWith(`/${item.slug}/`));
    assert.ok(article, `unexpected URL: ${url}`);
    articleRequests.push(url);
    return new Response(`<html><head><title>${article.slug}</title></head><body><main><article>
      <h1>${article.slug}</h1><p>${article.marker} ${'Full OpenRouter article content. '.repeat(12)}</p>
      </article></main></body></html>`, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  };

  try {
    const result = await fetcher.fetchSource({
      id: 'openrouter',
      name: 'OpenRouter Blog',
      category: 'article',
      enabled: true,
      limit: 2,
      feeds: [feedUrl],
    });

    assert.equal(articleRequests.length, 2);
    for (const article of articles) {
      const entry = result.entries.find(item => item.link.endsWith(`/${article.slug}/`));
      assert.equal(entry.originalFetchedAt > 0, true);
      assert.match(entry.content, new RegExp(article.marker));
    }
  } finally {
    restoreDns();
    globalThis.fetch = originalFetch;
  }
});

test('sitemap page fetch carries redirected HTTP bytes into a fetched snapshot', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['sitemap.example']);
  const sitemapUrl = 'https://sitemap.example/sitemap.xml';
  const articleUrl = 'https://sitemap.example/p/evidence-post';
  const finalUrl = 'https://sitemap.example/final/evidence-post';
  const rawHtml = `<html><head><title>Sitemap evidence post</title></head><body><article>
    <p>${'A sitemap article body with durable source evidence. '.repeat(6)}</p>
    <img src="image.png" alt="Evidence image">
  </article></body></html>`;
  const rawHash = crypto.createHash('sha256').update(rawHtml).digest('hex');
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async input => {
    const url = String(input);
    if (url === sitemapUrl) {
      return new Response(`<urlset><url><loc>${articleUrl}</loc><lastmod>2026-07-14T06:00:00Z</lastmod></url></urlset>`, {
        status: 200,
        headers: { 'content-type': 'application/xml' },
      });
    }
    if (url === articleUrl) return new Response(null, { status: 302, headers: { location: finalUrl } });
    assert.equal(url, finalUrl);
    return new Response(rawHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  };
  try {
    const result = await fetcher.fetchSource({
      id: 'sitemap-evidence-source',
      name: 'Sitemap evidence source',
      enabled: true,
      limit: 5,
      feeds: [`sitemap:${sitemapUrl}`],
    });
    const entry = result.entries[0];
    const current = store.getCurrentArticleDocument(entry.id);

    assert.equal(current.provenance, 'fetched');
    assert.notEqual(current.snapshotId, null);
    assert.deepEqual(await snapshots.read(rawHash), Buffer.from(rawHtml));
    assert.equal(current.resources.some(resource => resource.url === 'https://sitemap.example/final/image.png'), true);
    assert.doesNotMatch(JSON.stringify(result), /responseMeta|bodyPath|rawHash/);
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('sitemap extraction preserves srcset and lazy data-src images', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['images.example']);
  const sitemapUrl = 'https://images.example/sitemap.xml';
  const articleUrl = 'https://images.example/p/responsive-images';
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async input => {
    const url = String(input);
    if (url === sitemapUrl) {
      return new Response(`<urlset><url><loc>${articleUrl}</loc><lastmod>2026-07-14T06:00:00Z</lastmod></url></urlset>`, {
        status: 200,
        headers: { 'content-type': 'application/xml' },
      });
    }
    assert.equal(url, articleUrl);
    return new Response(`<html><head><title>Responsive image evidence</title></head><body><article>
      <p>${'Article text keeps the readable extraction path active. '.repeat(5)}</p>
      <figure><img srcset="/images/small.jpg 480w, /images/large.jpg 960w" alt="Responsive evidence"></figure>
      <figure><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/images/lazy.jpg" alt="Lazy evidence"></figure>
    </article></body></html>`, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  };

  try {
    const result = await fetcher.fetchSource({
      id: 'sitemap-responsive-images-source',
      name: 'Sitemap responsive images source',
      enabled: true,
      limit: 5,
      feeds: [`sitemap:${sitemapUrl}`],
    });
    const current = store.getCurrentArticleDocument(result.entries[0].id);
    const resourceUrls = current.resources.map(resource => resource.url);

    assert.equal(resourceUrls.includes('https://images.example/images/small.jpg'), true);
    assert.equal(resourceUrls.includes('https://images.example/images/lazy.jpg'), true);
    assert.match(current.normalizedHtml, /Responsive evidence/);
    assert.match(current.normalizedHtml, /Lazy evidence/);
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('shorter sitemap evidence cannot replace the snapshot behind preserved current content', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['provenance.example']);
  const sitemapUrl = 'https://provenance.example/sitemap.xml';
  const articleUrl = 'https://provenance.example/p/durable-post';
  const fullBody = 'First durable article sentence with enough source detail. '.repeat(18);
  const shortBody = 'Replacement response is shorter but still extractable. '.repeat(3);
  const articleHtml = body => `<html><head><title>Durable post</title></head><body><article><p>${body}</p></article></body></html>`;
  const shortRawHtml = articleHtml(shortBody);
  let revision = 'full';
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async input => {
    const url = String(input);
    if (url === sitemapUrl) {
      return new Response(`<urlset><url><loc>${articleUrl}</loc><lastmod>2026-07-14T06:00:00Z</lastmod></url></urlset>`, {
        status: 200,
        headers: { 'content-type': 'application/xml' },
      });
    }
    assert.equal(url, articleUrl);
    const body = revision === 'full' ? fullBody : shortBody;
    return new Response(articleHtml(body), {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  };
  try {
    const source = {
      id: 'sitemap-provenance-source',
      name: 'Sitemap provenance source',
      enabled: true,
      limit: 5,
      feeds: [`sitemap:${sitemapUrl}`],
    };
    const firstResult = await fetcher.fetchSource(source);
    const entryId = firstResult.entries[0].id;
    const firstCurrent = store.getCurrentArticleDocument(entryId);
    const beforeStats = store.getVersionedDocumentStats();

    revision = 'short';
    await fetcher.fetchSource(source);

    const persisted = store.getEntry(entryId);
    const current = store.getCurrentArticleDocument(entryId);
    const afterStats = store.getVersionedDocumentStats();
    assert.match(persisted.content, /First durable article sentence/);
    assert.equal(current.snapshotId, firstCurrent.snapshotId);
    assert.match(current.plainText, /First durable article sentence/);
    assert.doesNotMatch(current.plainText, /Replacement response is shorter/);
    assert.equal(afterStats.sourceSnapshots, beforeStats.sourceSnapshots + 1);
    assert.equal(afterStats.articleDocuments, beforeStats.articleDocuments + 1);
    assert.deepEqual(
      await snapshots.read(crypto.createHash('sha256').update(shortRawHtml).digest('hex')),
      Buffer.from(shortRawHtml),
    );
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('Hacker News hydration hashes submitted text, author replies, and discussion independently', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
  const feedUrl = 'https://feeds.example/hackernews.xml';
  let revision = 1;
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async input => {
    const url = String(input);
    if (url === feedUrl) {
      return new Response(`<?xml version="1.0"?><rss version="2.0"><channel><title>HN</title>
        <item><title>HN component evidence</title><link>https://example.com/hn-article</link>
          <guid>https://news.ycombinator.com/item?id=9001</guid><comments>https://news.ycombinator.com/item?id=9001</comments>
          <pubDate>Tue, 14 Jul 2026 05:00:00 GMT</pubDate>
          <description><![CDATA[<p><a href="https://news.ycombinator.com/item?id=9001">HN discussion</a> Feed submission context</p>]]></description></item>
      </channel></rss>`, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    }
    if (url.endsWith('/v0/item/9001.json')) {
      return Response.json({
        id: 9001,
        type: 'story',
        by: 'alice',
        url: 'https://example.com/hn-article',
        text: `<p>Submitted text revision ${revision}</p>`,
        score: 42,
        descendants: 2,
        kids: [9002],
      });
    }
    if (url.endsWith('/v0/item/9002.json')) {
      return Response.json({ id: 9002, type: 'comment', by: 'bob', text: `<p>Discussion revision ${revision}</p>` });
    }
    if (url.startsWith('https://hn.algolia.com/api/v1/search_by_date?')) {
      return Response.json({ hits: [{ objectID: '9003', author: 'alice', comment_text: `<p>Author reply revision ${revision}</p>` }] });
    }
    throw new Error(`unexpected HN fixture URL: ${url}`);
  };
  try {
    const source = { id: 'hackernews', name: 'Hacker News', enabled: true, limit: 5, feeds: [feedUrl] };
    const firstResult = await fetcher.fetchSource(source);
    const first = store.getCurrentArticleDocument(firstResult.entries[0].id);
    revision = 2;
    const secondResult = await fetcher.fetchSource(source);
    const second = store.getCurrentArticleDocument(secondResult.entries[0].id);
    const firstHashes = Object.fromEntries(first.sourceComponents.map(component => [component.type, component.contentHash]));
    const secondHashes = Object.fromEntries(second.sourceComponents.map(component => [component.type, component.contentHash]));

    assert.deepEqual(Object.keys(firstHashes).sort(), ['author-replies', 'discussion-summary', 'feed', 'submitted-text']);
    assert.notEqual(secondHashes['submitted-text'], firstHashes['submitted-text']);
    assert.notEqual(secondHashes['author-replies'], firstHashes['author-replies']);
    assert.notEqual(secondHashes['discussion-summary'], firstHashes['discussion-summary']);
    assert.notEqual(second.documentHash, first.documentHash);
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('Hacker News original fetch preserves the structured discussion components', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['hn-original.example']);
  const articleUrl = 'https://hn-original.example/articles/evidence';
  const entry = {
    id: 'hn-original-components-entry',
    sourceId: 'hackernews',
    title: 'HN original component evidence',
    link: articleUrl,
    author: 'alice',
    published: '2026-07-14T05:00:00.000Z',
    publishedTs: Date.parse('2026-07-14T05:00:00.000Z'),
    summary: 'Hacker News discussion context.',
    content: '<article class="hackernews-brief"><h2>Hacker News 线索</h2><p>Discussion marker 9101.</p></article>',
  };
  const discussionComponents = [
    { type: 'submitted-text', content: '<p>Submitted marker 9101.</p>' },
    { type: 'author-replies', content: [{ id: '9102', author: 'alice', text: 'Author reply marker 9102.' }] },
    { type: 'discussion-summary', content: { points: 51, commentsCount: 7, comments: [] } },
  ];
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  store.upsertEntries([entry]);
  await require('../lib/document-pipeline').captureFeed({
    entry: store.getEntry(entry.id),
    sourceComponents: discussionComponents,
  });
  const before = store.getCurrentArticleDocument(entry.id);
  const beforeHashes = Object.fromEntries(before.sourceComponents.map(component => [component.type, component.contentHash]));
  globalThis.fetch = async input => {
    assert.equal(String(input), articleUrl);
    return new Response(`<html><head><title>HN original article</title></head><body><article>
      <p>${'Original article sentence backed by fetched bytes. '.repeat(8)}</p>
    </article></body></html>`, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  };

  try {
    await fetcher.fetchEntryOriginal(store.getEntry(entry.id));
    const current = store.getCurrentArticleDocument(entry.id);
    const currentHashes = Object.fromEntries(current.sourceComponents.map(component => [component.type, component.contentHash]));

    assert.equal(current.provenance, 'fetched');
    assert.notEqual(current.snapshotId, null);
    assert.equal(currentHashes['submitted-text'], beforeHashes['submitted-text']);
    assert.equal(currentHashes['author-replies'], beforeHashes['author-replies']);
    assert.equal(currentHashes['discussion-summary'], beforeHashes['discussion-summary']);
    assert.match(current.plainText, /Original article sentence/);
    assert.match(current.plainText, /Discussion marker 9101/);
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('original summaries skip page chrome and fall back to meta description', () => {
  const { cleanOriginalSummary } = fetcher.__test;
  const body = 'Crush is a terminal-based coding agent that works with pretty much any model.';
  assert.equal(cleanOriginalSummary({
    title: 'Crush v1.0',
    content: `<h1>v1.0.0</h1><a href="#">Latest</a><h1>Choose a tag to compare</h1><p>Filter</p><p>${body}</p>`,
  }), body);
  assert.equal(cleanOriginalSummary({
    title: 'Radius',
    content: '<h1>Radius</h1><p>Date:Thu, 10 Dec 2026</p><p>To:You</p><p>Today Earendil is excited to move Radius out of alpha and launch memberships.</p>',
  }), 'Today Earendil is excited to move Radius out of alpha and launch memberships.');
  assert.equal(cleanOriginalSummary({
    title: 'A post',
    description: 'Claude suspected I was removing DRM from my Kindle books and stopped.',
    content: '<h2>Post</h2><a href="#">Log in</a><a href="#">Sign up</a>',
  }), 'Claude suspected I was removing DRM from my Kindle books and stopped.');
  assert.equal(cleanOriginalSummary({
    title: 'Repeated title that is long enough to count as a paragraph',
    content: '<p>Repeated title that is long enough to count as a paragraph</p><p>短</p><p>这是一段足够长的中文正文，用来说明摘要会保留真正的段落内容。</p>',
  }), '这是一段足够长的中文正文，用来说明摘要会保留真正的段落内容。');
  assert.equal(cleanOriginalSummary({
    title: 'Slater',
    content: '<p>Notifications You must be signed in to change notification settings</p><ul><li>Star (374) You must be signed in to star a gist</li></ul><p>Slater is a low-memory graph database designed for embedded devices.</p>',
  }), 'Slater is a low-memory graph database designed for embedded devices.');
});

test('Hacker News feed boilerplate is stripped from summaries', () => {
  const { stripHackerNewsFeedBoilerplate } = fetcher.__test;
  assert.equal(
    stripHackerNewsFeedBoilerplate('Article URL: https://example.com/a.pdf Comments URL: https://news.ycombinator.com/item?id=1 Points: 420 # Comments: 330'),
    '',
  );
  assert.equal(stripHackerNewsFeedBoilerplate('Real text. Points: 3'), 'Real text.');
  assert.equal(stripHackerNewsFeedBoilerplate('Hacker News。Comments'), 'Hacker News');
  assert.equal(stripHackerNewsFeedBoilerplate('Comments'), '');
});

test('Hacker News original fetch stores a chrome-free summary', async () => {
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['hn-summary.example']);
  const articleUrl = 'https://hn-summary.example/post';
  const lead = 'The real first paragraph explains what this post is actually about in detail.';
  const entry = {
    id: 'hn-summary-cleanup-entry',
    sourceId: 'hackernews',
    title: 'HN summary cleanup',
    link: articleUrl,
    published: '2026-12-10T05:00:00.000Z',
    publishedTs: Date.parse('2026-12-10T05:00:00.000Z'),
    summary: 'Hacker News discussion context.',
    content: '<article class="hackernews-brief"><h2>Hacker News 线索</h2></article>',
  };
  store.upsertEntries([entry]);
  globalThis.fetch = async () => new Response(`<html><head><title>x</title></head><body><main>
    <a href="/login">Log in</a> <a href="/signup">Sign up</a>
    <p>${lead}</p><p>${'Second paragraph with more supporting detail. '.repeat(4)}</p>
  </main></body></html>`, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  try {
    const updated = await fetcher.fetchEntryOriginal(store.getEntry(entry.id));
    assert.ok(updated.summary.startsWith(lead), updated.summary);
    assert.ok(store.getEntry(entry.id).summary.startsWith(lead));
  } finally {
    restoreDns();
    globalThis.fetch = originalFetch;
  }
});

test('Hacker News original fetch keeps the fetched description when the page has no usable lead', async t => {
  const restoreDns = stubPublicDns(['hn-summary.example']);
  t.after(restoreDns);
  const meta = 'This book explains how to think about a change without losing sight of the problem.';
  const lead = 'Reading carefully sometimes means following the links back to the original sources.';
  const request = t.mock.method(globalThis, 'fetch');
  for (const banner of ['Log in or sign up', 'Accept all cookies', 'You must be signed in']) {
    for (const hasLead of [false, true]) {
      const id = `hn-meta-${banner.length}-${hasLead}`;
      store.upsertEntries([{
        id, sourceId: 'hackernews', title: 'Book', link: `https://hn-summary.example/${id}`,
        content: '<article class="hackernews-brief">HN</article>',
      }]);
      request.mock.mockImplementation(async () => new Response(`<html><head>
        <meta name="description" content="${meta}"></head><body><main>
        <p>${banner} to see all updates and receive notifications for every post on this website.</p>
        <p>${hasLead ? lead : 'Tuesday 16:30.'}</p></main></body></html>`,
      { headers: { 'content-type': 'text/html; charset=utf-8' } }));
      const fetched = await fetcher.fetchEntryOriginal(store.getEntry(id));
      assert.equal(fetched.summary, hasLead ? lead : meta);
      assert.equal(store.getEntry(id).summary, fetched.summary);
    }
  }
});

test('Product Hunt API enrichment persists a detailed product brief and raw evidence', async () => {
  const previousToken = process.env.PRODUCTHUNT_API_TOKEN;
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['api.producthunt.com']);
  const entry = {
    id: 'producthunt-api-detail-entry',
    sourceId: 'producthunt',
    title: 'HeyZoku',
    link: 'https://www.producthunt.com/products/heyzoku',
    author: 'Priyanshu Dangi',
    published: '2026-07-27T06:25:42.000Z',
    publishedTs: Date.parse('2026-07-27T06:25:42.000Z'),
    summary: 'Orchestrate an army of coding agents with your voice. Discussion | Link',
    content: `<p>Orchestrate an army of coding agents with your voice.</p>
      <p><a href="https://www.producthunt.com/products/heyzoku">Discussion</a> |
      <a href="https://www.producthunt.com/r/p/1207527?app_id=339">Link</a></p>`,
  };
  store.upsertEntries([entry]);
  process.env.PRODUCTHUNT_API_TOKEN = 'producthunt-test-token';
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async (input, init = {}) => {
    assert.equal(String(input), 'https://api.producthunt.com/v2/api/graphql');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer producthunt-test-token');
    assert.equal(Boolean(init.dispatcher), true);
    const payload = JSON.parse(String(init.body));
    assert.match(payload.query, /p0:\s*post\(id:\s*"1207527"\)/);
    return new Response(JSON.stringify({
      data: {
        p0: {
          id: '1207527',
          name: 'HeyZoku',
          tagline: 'Orchestrate an army of coding agents with your voice.',
          description: 'A voice-first Mac development environment that lets developers run, redirect, and interrupt multiple coding agents from one shared workspace.',
          url: 'https://www.producthunt.com/products/heyzoku',
          website: 'https://www.producthunt.com/r/p/1207527',
          votesCount: 14,
          commentsCount: 3,
          makers: [{ id: 'maker-1', name: 'Priyanshu Dangi', username: 'dangibuilds' }],
          productLinks: [{ type: 'Website', url: 'https://heyzoku.com/' }],
          topics: { edges: [
            { node: { name: 'AI Coding Agents', slug: 'ai-coding-agents' } },
            { node: { name: 'Terminals', slug: 'terminals' } },
          ] },
          comments: { edges: [{ node: {
            id: 'comment-1',
            body: 'HeyZoku controls terminal coding agents by voice and keeps speech processing completely on device, without requiring a monthly transcription subscription.',
            createdAt: '2026-07-27T07:00:00.000Z',
            url: 'https://www.producthunt.com/posts/heyzoku#comment-1',
            user: { id: 'maker-1', name: 'Priyanshu Dangi', username: 'dangibuilds' },
          } }] },
          thumbnail: { url: 'https://ph-files.imgix.net/heyzoku.png' },
        },
      },
    }), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
  };

  try {
    const updated = await fetcher.fetchEntryOriginal(store.getEntry(entry.id));
    assert.match(updated.content, /Product Hunt 产品速览/);
    assert.match(updated.content, /voice-first Mac development environment/);
    assert.match(updated.content, /Maker 介绍/);
    assert.match(updated.content, /keeps speech processing completely on device/);
    assert.match(updated.content, /href="https:\/\/heyzoku\.com\/"/);
    assert.match(updated.content, /AI Coding Agents/);
    assert.equal(updated.summary, 'A voice-first Mac development environment that lets developers run, redirect, and interrupt multiple coding agents from one shared workspace.');
    assert.equal(updated.image, 'https://ph-files.imgix.net/heyzoku.png');
    assert.equal(updated.originalFetchedAt > 0, true);

    const current = store.getCurrentArticleDocument(entry.id);
    assert.equal(current.provenance, 'fetched');
    assert.notEqual(current.snapshotId, null);
    assert.match(current.plainText, /keeps speech processing completely on device/);
  } finally {
    restoreDns();
    globalThis.fetch = originalFetch;
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    if (previousToken === undefined) delete process.env.PRODUCTHUNT_API_TOKEN;
    else process.env.PRODUCTHUNT_API_TOKEN = previousToken;
  }
});

test('Product Hunt refresh backfills stored summary-only history in one API batch', async () => {
  const previousToken = process.env.PRODUCTHUNT_API_TOKEN;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example', 'api.producthunt.com']);
  const feedUrl = 'https://feeds.example/producthunt.xml';
  const oldEntry = {
    id: 'producthunt-stored-history-entry',
    sourceId: 'producthunt',
    title: 'Stored Product',
    link: 'https://www.producthunt.com/products/stored-product',
    published: '2026-07-20T08:00:00.000Z',
    publishedTs: Date.parse('2026-07-20T08:00:00.000Z'),
    summary: 'A stored one-line Product Hunt tagline. Discussion | Link',
    content: '<p>A stored one-line Product Hunt tagline.</p><p><a href="https://www.producthunt.com/r/p/1207001?app_id=339">Link</a></p>',
  };
  store.upsertEntries([oldEntry]);
  process.env.PRODUCTHUNT_API_TOKEN = 'producthunt-batch-token';
  const apiBatches = [];
  let markApiStarted;
  let releaseApi;
  const apiStarted = new Promise(resolve => { markApiStarted = resolve; });
  const apiGate = new Promise(resolve => { releaseApi = resolve; });
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === feedUrl) {
      return new Response(`<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <title>Product Hunt test</title>
          <entry>
            <id>tag:www.producthunt.com,2005:Post/1208002</id>
            <published>2026-07-27T08:00:00.000Z</published>
            <link rel="alternate" type="text/html" href="https://www.producthunt.com/products/new-product"/>
            <title>New Product</title>
            <content type="html">&lt;p&gt;A new one-line Product Hunt tagline.&lt;/p&gt;&lt;p&gt;&lt;a href="https://www.producthunt.com/r/p/1208002?app_id=339"&gt;Link&lt;/a&gt;&lt;/p&gt;</content>
            <author><name>New Maker</name></author>
          </entry>
        </feed>`, { status: 200, headers: { 'content-type': 'application/atom+xml; charset=utf-8' } });
    }
    assert.equal(url, 'https://api.producthunt.com/v2/api/graphql');
    const payload = JSON.parse(String(init.body));
    const aliases = [...payload.query.matchAll(/(p\d+):\s*post\(id:\s*"(\d+)"\)/g)];
    apiBatches.push(aliases.map(match => match[2]));
    markApiStarted();
    await apiGate;
    const data = Object.fromEntries(aliases.map(([, alias, id]) => [alias, {
      id,
      name: id === '1207001' ? 'Stored Product' : 'New Product',
      tagline: `Short tagline for ${id}.`,
      description: `Detailed Product Hunt description for ${id}, explaining the product workflow, intended users, and concrete value instead of repeating a one-line tagline.`,
      url: `https://www.producthunt.com/posts/product-${id}`,
      website: `https://www.producthunt.com/r/p/${id}`,
      votesCount: 20,
      commentsCount: 1,
      makers: [{ id: `maker-${id}`, name: `Maker ${id}`, username: `maker${id}` }],
      productLinks: [{ type: 'Website', url: `https://product-${id}.example/` }],
      topics: { edges: [{ node: { name: 'Developer Tools', slug: 'developer-tools' } }] },
      comments: { edges: [] },
      thumbnail: null,
    }]));
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  };

  try {
    let refreshSettled = false;
    const refreshPromise = fetcher.fetchSource({
      id: 'producthunt',
      name: 'Product Hunt test',
      enabled: true,
      limit: 10,
      feeds: [feedUrl],
    }).finally(() => { refreshSettled = true; });
    await apiStarted;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(refreshSettled, false, 'source refresh must wait for Product Hunt history backfill');
    releaseApi();
    const refreshed = await refreshPromise;

    assert.equal(apiBatches.length, 1);
    assert.deepEqual(apiBatches[0].sort(), ['1207001', '1208002']);
    const stored = store.getEntry(oldEntry.id);
    const newest = store.getEntry(refreshed.entries[0].id);
    assert.equal(stored.originalFetchedAt > 0, true);
    assert.equal(newest.originalFetchedAt > 0, true);
    assert.match(stored.content, /Detailed Product Hunt description for 1207001/);
    assert.match(newest.content, /Detailed Product Hunt description for 1208002/);
  } finally {
    releaseApi();
    await fetcher.__test.waitForProductHuntBackfill();
    restoreDns();
    globalThis.fetch = originalFetch;
    if (previousToken === undefined) delete process.env.PRODUCTHUNT_API_TOKEN;
    else process.env.PRODUCTHUNT_API_TOKEN = previousToken;
  }
});

test('TLDR original fetch preserves every newsletter article in page order', async () => {
  const entry = {
    id: 'tldr-metadata-only-entry',
    sourceId: 'tldrai',
    title: 'TLDR metadata-only issue',
    link: 'https://tldr.tech/ai/2026-07-06',
    published: '2026-07-06T00:00:00.000Z',
    publishedTs: Date.parse('2026-07-06T00:00:00.000Z'),
    summary: '',
    content: '',
  };
  store.upsertEntries([entry]);
  const restoreDns = stubPublicDns(['tldr.tech']);

  const html = `<!doctype html><html><body>
    <div class="content-center max-w-xl mt-5">
      <section><h2>Headlines and Launches</h2>
        <article class="mt-3"><h3>Seedance 2.5</h3><p>First editorial section with enough useful detail for readers. It explains the product update, the relevant context, and why the change matters to practitioners.</p></article>
        <article class="mt-3"><h3>Partner update (Sponsor)</h3><p>Sponsored section remains explicitly labelled. It contains a complete partner description, supporting context, and a clear disclosure for the reader.</p></article>
      </section>
      <section><h2>Deep Dives and Guides</h2>
        <article class="mt-3"><h3>Field Guide to Fable</h3><p>Final editorial section must remain after the sponsor. It provides a practical guide, several concrete details, and an ending that proves page order is preserved.</p></article>
      </section>
    </div>
  </body></html>`;
  const originalFetch = globalThis.fetch;
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async input => {
    assert.equal(String(input), entry.link);
    return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } });
  };

  try {
    const updated = await fetcher.fetchEntryOriginal(store.getEntry(entry.id));
    assert.match(updated.content, /Headlines and Launches/);
    assert.match(updated.content, /Deep Dives and Guides/);
    assert.match(updated.content, /Seedance 2\.5/);
    assert.match(updated.content, /Partner update \(Sponsor\)/);
    assert.match(updated.content, /Field Guide to Fable/);
    assert.ok(updated.content.indexOf('Seedance 2.5') < updated.content.indexOf('Partner update (Sponsor)'));
    assert.ok(updated.content.indexOf('Partner update (Sponsor)') < updated.content.indexOf('Field Guide to Fable'));
    assert.match(updated.summary, /Seedance 2\.5/);
    assert.doesNotMatch(updated.summary, /Sponsor/);
    assert.equal(updated.originalFetchedAt > 0, true);
    assert.equal(store.getEntry(entry.id).content, updated.content);
    const current = store.getCurrentArticleDocument(entry.id);
    assert.equal(current.provenance, 'fetched');
    assert.notEqual(current.snapshotId, null);
  } finally {
    restoreDns();
    globalThis.fetch = originalFetch;
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
  }
});

test('shadow submitted-link fetch captures raw evidence through the fetched seam', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['submitted.example']);
  const submittedUrl = 'https://submitted.example/articles/pipeline';
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async input => {
    assert.equal(String(input), submittedUrl);
    return new Response(`<!doctype html><html><head><title>Submitted pipeline article</title></head>
      <body><article><h1>Submitted pipeline article</h1><p>${'Durable submitted article evidence. '.repeat(8)}</p></article></body></html>`, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', etag: 'submitted-etag' },
    });
  };
  try {
    const saved = await fetcher.submitLink(submittedUrl, { displayName: 'Pipeline Reader' });
    const current = store.getCurrentArticleDocument(saved.id);

    assert.equal(current.provenance, 'fetched');
    assert.notEqual(current.snapshotId, null);
    assert.equal(store.getEntry(saved.id).content, saved.content);
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('metadata-only sources auto-hydrate at most one newest article per refresh', async () => {
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>TLDR AI test</title>
      <item><title>Newest metadata-only issue</title><link>https://tldr.tech/ai/2026-07-13</link><guid>auto-hydrate-newest</guid><pubDate>Mon, 13 Jul 2026 08:00:00 GMT</pubDate></item>
      <item><title>Older metadata-only issue</title><link>https://tldr.tech/ai/2026-07-12</link><guid>auto-hydrate-older</guid><pubDate>Sun, 12 Jul 2026 08:00:00 GMT</pubDate></item>
    </channel></rss>`;
  const feedUrl = 'https://feeds.example/tldr.xml';
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example', 'tldr.tech']);
  const articleRequests = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === feedUrl) return new Response(feed, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    articleRequests.push(url);
    return new Response(`<!doctype html><div class="content-center max-w-xl mt-5"><section><h2>Headlines</h2><article><h3>Recovered article</h3><p>This original page contains enough editorial detail to qualify as useful article content and prove that controlled hydration persisted the newest metadata-only entry.</p></article></section></div>`, { status: 200 });
  };

  try {
    const result = await fetcher.fetchSource({
      id: 'tldrai',
      name: 'TLDR AI test',
      enabled: true,
      limit: 10,
      feeds: [feedUrl],
    });
    assert.deepEqual(articleRequests, ['https://tldr.tech/ai/2026-07-13']);
    const newest = result.entries.find(entry => entry.link === articleRequests[0]);
    const older = result.entries.find(entry => entry.link === 'https://tldr.tech/ai/2026-07-12');
    assert.equal(newest.originalFetchedAt > 0, true);
    assert.match(newest.content, /Recovered article/);
    assert.equal(older.content, '');
  } finally {
    restoreDns();
    globalThis.fetch = originalFetch;
  }
});

test('failed automatic hydration observes the retry cooldown', async () => {
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>OpenAI test</title>
      <item><title>Cooldown metadata-only issue</title><link>https://example.com/auto-hydrate-cooldown</link><guid>auto-hydrate-cooldown</guid><pubDate>Mon, 13 Jul 2026 08:00:00 GMT</pubDate></item>
    </channel></rss>`;
  const feedUrl = 'https://feeds.example/openai.xml';
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example', 'example.com']);
  const originalWarn = console.warn;
  let articleRequests = 0;
  globalThis.fetch = async (input, init) => {
    if (String(input) === feedUrl) return new Response(feed, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    articleRequests += 1;
    throw new Error('synthetic upstream failure');
  };
  console.warn = () => {};
  const source = { id: 'openai', name: 'OpenAI test', enabled: true, limit: 10, feeds: [feedUrl] };

  try {
    await fetcher.fetchSource(source);
    const second = await fetcher.fetchSource(source);
    assert.equal(articleRequests, 1);
    assert.match(second.entries[0].originalFetchError, /synthetic upstream failure/);
  } finally {
    restoreDns();
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('refresh keeps the richer body at the 80 and 240 character boundaries without freezing metadata', () => {
  for (const fetched of [false, true]) {
    for (const length of [0, 79, 80, 81]) {
      for (const difference of [239, 240, 241]) {
        const id = `refresh-${fetched}-${length}-${difference}`;
        const old = `<p>${'x'.repeat(length + difference)}</p>`;
        const incoming = `<div>${'y'.repeat(length)}</div><style>ignored</style>`;
        const entry = { id, sourceId: 'fixture', title: 'first', content: old, summary: 'lead', autoAiExcludedAt: 42 };
        store.upsertEntries([entry]);
        if (fetched) store.updateEntryContent(id, { content: old, originalFetched: true });
        const before = store.getEntry(id);
        const update = { id, sourceId: 'fixture', title: 'second', content: incoming, author: 'new' };
        store.upsertEntries([update, update]);
        const after = store.getEntry(id);
        const expected = (fetched && length < 80) || difference > 240 ? old : incoming;
        assert.equal(after.content, expected, id);
        assert.equal(after.contentHash, crypto.createHash('sha256').update(`second\n${expected}`).digest('hex'), id);
        assert.equal(after.summary, 'lead');
        assert.equal(after.author, 'new');
        assert.equal(after.autoAiExcludedAt, 42);
        assert.equal(after.originalFetchedAt, before.originalFetchedAt);
        assert.equal(after.createdAt, before.createdAt);
      }
    }
  }
});

test('cache projection observes deletion and enrichment during asynchronous document capture', async t => {
  const previous = process.env.VERSIONED_TRANSLATION_MODE;
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  t.after(() => {
    if (previous === undefined) delete process.env.VERSIONED_TRANSLATION_MODE;
    else process.env.VERSIONED_TRANSLATION_MODE = previous;
  });
  const source = { id: 'capture-changes', name: 'Capture changes' };
  const entries = ['enrich', 'delete'].map(id => ({ id: `capture-${id}`, sourceId: source.id, title: id }));
  store.upsertEntries(entries);
  t.mock.method(require('../lib/document-pipeline'), 'captureFeed', async ({ entry }) => {
    if (entry.id === entries[1].id) {
      store.updateEntryContent(entries[0].id, { content: 'Recovered during capture', originalFetched: true });
      store.softDeleteEntry(entry.id);
    }
  });
  const result = await fetcher.recordIngestedSource(source, entries);
  assert.deepEqual(result.entries, [store.getEntry(entries[0].id)]);
  assert.equal(result.entries[0].content, 'Recovered during capture');
});

test('repeated feed IDs compare the final persisted body to the pre-refresh snapshot', async t => {
  t.after(stubPublicDns(['feeds.example']));
  const source = { id: 'repeated-guid', name: 'Repeated', feeds: ['https://feeds.example/repeated.xml'] };
  let titles = ['original'];
  t.mock.method(globalThis, 'fetch', async () => new Response(`<rss version="2.0"><channel>
    <title>Repeated</title>${titles.map(title => `<item><title>${title}</title>
      <link>https://feeds.example/repeated</link><guid>same</guid></item>`).join('')}
    </channel></rss>`));
  const first = await fetcher.fetchSource(source);
  assert.equal(first.changedEntries.length, 1);
  titles = ['intermediate', 'original'];
  const replay = await fetcher.fetchSource(source);
  assert.deepEqual(replay.entries.map(entry => entry.title), ['original', 'original']);
  assert.deepEqual(replay.changedEntries, []);
  const id = first.entries[0].id;
  store.softDeleteEntry(id);
  const deleted = await fetcher.fetchSource(source);
  assert.equal(deleted.status, 'ok');
  assert.deepEqual(deleted.entries, []);
  assert.deepEqual(deleted.changedEntries, []);
  assert.equal(store.getEntry(id), null);
});

test('a failed refresh batch rolls back earlier writes including repeated IDs', () => {
  const entry = { id: 'refresh-rollback', sourceId: 'fixture', title: 'original' };
  store.upsertEntries([entry]);
  const before = store.getEntry(entry.id);
  assert.throws(() => store.upsertEntries([
    { ...entry, title: 'first change' },
    { ...entry, title: 'second change' },
    { ...entry, id: 'conflict-a', platformIdentity: 'fixture:collision' },
    { ...entry, id: 'conflict-b', platformIdentity: 'fixture:collision' },
  ]), /UNIQUE constraint/);
  assert.deepEqual(store.getEntry(entry.id), before);
  assert.equal(store.getEntry('conflict-a'), null);
});

test('RSS refresh cannot erase content that was recovered from the original page', () => {
  const entry = {
    id: 'preserve-recovered-content',
    sourceId: 'openai',
    title: 'Preserve recovered content',
    link: 'https://example.com/preserve-recovered-content',
    publishedTs: Date.now(),
    summary: '',
    content: '',
  };
  store.upsertEntries([entry]);
  store.updateEntryContent(entry.id, {
    content: `<p>${'Recovered sentence. '.repeat(7)}</p>`,
    originalFetched: true,
  });

  store.upsertEntries([{ ...entry, content: '' }]);

  const persisted = store.getEntry(entry.id);
  assert.equal(persisted.originalFetchedAt > 0, true);
  assert.match(persisted.content, /Recovered sentence/);
});

test('shadow refresh cannot replace recovered full content with a short feed document', async () => {
  const previousMode = process.env.VERSIONED_TRANSLATION_MODE;
  const originalFetch = globalThis.fetch;
  const restoreDns = stubPublicDns(['feeds.example']);
  const feedUrl = 'https://feeds.example/preserved-document.xml';
  const source = {
    id: 'preserved-document-source',
    name: 'Preserved document source',
    enabled: true,
    limit: 10,
    feeds: [feedUrl],
  };
  process.env.VERSIONED_TRANSLATION_MODE = 'shadow';
  globalThis.fetch = async input => {
    assert.equal(String(input), feedUrl);
    return new Response(`<?xml version="1.0"?><rss version="2.0"><channel><title>Preserved</title>
      <item><title>Preserved document</title><link>https://example.com/preserved-document</link>
        <guid>preserved-document</guid><pubDate>Tue, 14 Jul 2026 08:00:00 GMT</pubDate>
        <description><![CDATA[<p>Short feed teaser.</p>]]></description></item>
    </channel></rss>`, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  };

  try {
    const first = await fetcher.fetchSource(source);
    const entryId = first.entries[0].id;
    const fullBody = `<p>${'Recovered full article sentence. '.repeat(7)}</p>`;
    store.updateEntryContent(entryId, {
      content: fullBody,
      summary: 'Recovered article summary.',
      originalFetched: true,
    });
    const recovered = store.getEntry(entryId);
    await require('../lib/document-pipeline').captureFetched({
      entry: recovered,
      response: {
        requestUrl: recovered.link,
        finalUrl: recovered.link,
        statusCode: 200,
        contentType: 'text/html; charset=utf-8',
        charset: 'utf-8',
        buffer: Buffer.from(`<html><body>${fullBody}</body></html>`),
      },
    });

    await fetcher.fetchSource(source);

    const persisted = store.getEntry(entryId);
    const current = store.getCurrentArticleDocument(entryId);
    assert.match(persisted.content, /Recovered full article sentence/);
    assert.match(current.plainText, /Recovered full article sentence/);
    assert.doesNotMatch(current.plainText, /Short feed teaser/);
    assert.equal(current.provenance, 'fetched');
    assert.notEqual(current.snapshotId, null);
  } finally {
    restoreDns();
    process.env.VERSIONED_TRANSLATION_MODE = previousMode;
    globalThis.fetch = originalFetch;
  }
});

test('an HTML index yields only same-site links that carry their own date', () => {
  const html = `
    <nav><a href="/about/">About</a></nav>
    <ol>
      <li><a href="/news/second/"><h2>Second</h2><time datetime="2026-12-17">Dec 17</time></a></li>
      <li><a href="/news/first/"><h2>First</h2><time datetime="2026-12-18">Dec 18</time></a></li>
      <li><a href="/news/first/"><h2>First again</h2><time datetime="2026-12-18">Dec 18</time></a></li>
      <li><a href="/news/undated/"><h2>No date</h2><time datetime="soon">Soon</time></a></li>
      <li><a href="https://other.example/post"><h2>Elsewhere</h2><time datetime="2026-12-19">Dec 19</time></a></li>
    </ol>`;

  assert.deepEqual(htmlIndexPosts(html, 'https://lab.example/news/'), [
    { loc: 'https://lab.example/news/second/', lastmod: '2026-12-17T00:00:00.000Z' },
    { loc: 'https://lab.example/news/first/', lastmod: '2026-12-18T00:00:00.000Z' },
  ]);
});

test('a title-only RSS feed keeps its own titles and times while pages supply the content', async () => {
  const link = 'https://lab.example/articles/one';
  const feed = await parseRssIndexFeed('https://lab.example/rss.xml', { name: 'Lab' }, {
    parseRss: async () => ({
      title: 'Lab articles',
      items: [
        { title: 'One', link, guid: link, isoDate: '2026-12-21T19:34:45.000Z' },
        { title: 'Undated', link: 'https://lab.example/articles/two' },
      ],
    }),
    readPosts: async posts => {
      assert.deepEqual(posts, [{ loc: link, lastmod: '2026-12-21T19:34:45.000Z' }]);
      return [{ title: 'One | Lab', link, guid: link, pubDate: 'Dec 21, 2026', content: '<p>Body</p>' }];
    },
  });

  assert.deepEqual(feed.items, [{
    title: 'One', link, guid: link, pubDate: '2026-12-21T19:34:45.000Z', content: '<p>Body</p>',
  }]);
});
