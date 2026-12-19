const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startTestServer, stopServer } = require('./helpers/test-server');
const { createTempDataDir } = require('./helpers/temp-data-dir');
const { seedCacheFixture } = require('./helpers/seed-entries');

const projectDir = path.join(__dirname, '..');
const articleLocator = 'document-borne-ai-worms-can-self-propagate-through-copilot-for-word--8ce46c6026d6';
const assetTypes = ['translation', 'onepage', 'chat'];
const removedArticleFocuses = ['rewrite', 'comments', 'annotations'];

function startServer(dataDir) {
  return startTestServer(dataDir, {
    FRESHNESS_SWEEP_INTERVAL_MS: process.env.FRESHNESS_SWEEP_INTERVAL_MS,
    FRESHNESS_STARTUP_DELAY_MS: '-1',
    TRANSLATION_WORKER_DISABLED: '1',
  }, { attempts: 100 });
}

function seedArticle(dataDir) {
  seedCacheFixture(dataDir, {
    probe: {
      fetchedAt: Date.now(),
      feedTitle: 'Metadata Probe',
      status: 'ok',
      error: null,
      entries: [{
        id: '8ce46c6026d60dd0a0156762f7b29d0d',
        sourceId: 'probe',
        title: 'Document-borne AI worms can self-propagate through Copilot for Word',
        titleZh: '文档传播的AI蠕虫可通过Word的Copilot自我复制',
        link: 'https://example.com/document-borne-ai-worms',
        published: '2026-07-29T00:00:00.000Z',
        publishedTs: Date.parse('2026-07-29T00:00:00.000Z'),
        summary: 'Metadata probe entry.',
        content: '<p>Metadata probe entry.</p>',
      }],
    },
  });
}

function metadataUrls(html) {
  return {
    canonical: [...html.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"\s*\/>/g)].map(match => match[1]),
    ogUrl: [...html.matchAll(/<meta\s+property="og:url"\s+content="([^"]+)"\s*\/>/g)].map(match => match[1]),
  };
}

test('the static index keeps one homepage metadata fallback', () => {
  const html = fs.readFileSync(path.join(projectDir, 'public', 'index.html'), 'utf8');
  assert.deepEqual(metadataUrls(html), {
    canonical: ['https://rss.namooca.com/'],
    ogUrl: ['https://rss.namooca.com/'],
  });
});

test('every renderIndex page emits one canonical and og:url for its public semantics', { timeout: 30000 }, async () => {
  const dataDir = createTempDataDir('public-metadata-');
  seedArticle(dataDir);
  let server = null;
  try {
    server = await startServer(dataDir);
    const registration = await fetch(`${server.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'probe-author@example.com', password: 'probe-password-123', displayName: 'Probe Author' }),
    });
    assert.equal(registration.status, 200);
    const contributorId = (await registration.json()).user.id;
    const routes = [
      ['/', '/'],
      [`/articles/${articleLocator}`, `/articles/${articleLocator}`],
      ...assetTypes.map(type => [
        `/articles/${articleLocator}/${type}`,
        `/articles/${articleLocator}/${type}`,
      ]),
      ...assetTypes.map(type => [
        `/articles/${articleLocator}/${type}/item-${type}`,
        `/articles/${articleLocator}/${type}/item-${type}`,
      ]),
      ['/?view=assets&asset=translation&sort=helpful', '/assets/translation?sort=helpful'],
      ['/assets', '/assets'],
      ...assetTypes.map(type => [`/assets/${type}?sort=helpful`, `/assets/${type}?sort=helpful`]),
      ['/assets/onepage?sort=helpful&q=agents', '/assets/onepage?sort=helpful'],
      ['/contributors', '/contributors'],
      ['/contributors?sort=helpful', '/contributors?sort=helpful'],
      ['/contributors?sort=assets', '/contributors?sort=assets'],
      [`/contributors/${contributorId}?type=onepage&sort=helpful`, `/contributors/${contributorId}`],
      ['/me', '/'],
      ['/dashboard', '/'],
      ['/admin', '/'],
    ];

    for (const [route, canonicalPath] of routes) {
      const response = await fetch(`${server.baseUrl}${route}`, { redirect: 'manual' });
      const html = await response.text();
      const expected = `${server.baseUrl}${canonicalPath}`;

      assert.equal(response.status, 200, route);
      assert.deepEqual(metadataUrls(html), {
        canonical: [expected],
        ogUrl: [expected],
      }, route);
    }

    const unknownContributor = await fetch(`${server.baseUrl}/contributors/probe-author`);
    assert.equal(unknownContributor.status, 404, 'an unknown contributor is a real 404');
    assert.match(await unknownContributor.text(), /id="app"/);

    for (const focus of removedArticleFocuses) {
      for (const route of [`/articles/${articleLocator}/${focus}`, `/articles/${articleLocator}/${focus}/item-${focus}`]) {
        const response = await fetch(`${server.baseUrl}${route}`, { redirect: 'manual' });
        assert.equal(response.status, 301, route);
        assert.equal(new URL(response.headers.get('location'), server.baseUrl).pathname, `/articles/${articleLocator}`, route);
      }
    }
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
