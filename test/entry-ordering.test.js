const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createTempDataDir } = require('./helpers/temp-data-dir');

const dataDir = createTempDataDir('entry-ordering-');
process.env.NAMOO_READER_DATA_DIR = dataDir;

const store = require('../lib/store');
const fetcher = require('../lib/fetcher');

test.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

function entry(overrides = {}) {
  return {
    id: 'entry-ordering-default',
    sourceId: 'openai',
    title: 'Entry ordering fixture',
    link: 'https://example.com/entry-ordering-default',
    author: '',
    published: null,
    publishedTs: 0,
    summary: '',
    content: '<p>Fixture content</p>',
    image: null,
    audio: null,
    ...overrides,
  };
}

function mixedEntries(limit = 100) {
  return fetcher.getEntries({
    limit,
    includeContent: false,
    includeAssetSummaries: false,
    includeStats: false,
  });
}

test('mixed entries use first ingestion time when upstream publication time is missing', () => {
  store.upsertEntries([
    entry({
      id: 'dated-older-entry',
      published: '2000-01-01T00:00:00.000Z',
      publishedTs: Date.parse('2000-01-01T00:00:00.000Z'),
    }),
    entry({
      id: 'date-less-new-entry',
      sourceId: 'github_trending',
      title: 'example/trending-repository',
      link: 'https://github.com/example/trending-repository',
    }),
  ]);

  const [first] = mixedEntries(1);

  assert.equal(first.id, 'date-less-new-entry');
  assert.equal(first.publishedTs, 0);
  assert.ok(first.createdAt > Date.parse('2000-01-01T00:00:00.000Z'));
});

test('repeat upserts preserve first ingestion ordering for date-less entries', () => {
  const originalNow = Date.now;
  const firstIngestedAt = 2_000_000_000_000;
  try {
    Date.now = () => firstIngestedAt;
    store.upsertEntries([entry({
      id: 'date-less-stable-entry',
      sourceId: 'github_trending',
      title: 'example/stable-repository',
      link: 'https://github.com/example/stable-repository',
    })]);

    Date.now = () => firstIngestedAt + 1000;
    store.upsertEntries([entry({
      id: 'date-less-later-entry',
      sourceId: 'github_trending',
      title: 'example/later-repository',
      link: 'https://github.com/example/later-repository',
    })]);

    Date.now = () => firstIngestedAt + 2000;
    store.upsertEntries([entry({
      id: 'date-less-stable-entry',
      sourceId: 'github_trending',
      title: 'example/stable-repository updated',
      link: 'https://github.com/example/stable-repository',
    })]);
  } finally {
    Date.now = originalNow;
  }

  const ordered = mixedEntries()
    .filter(item => item.id === 'date-less-stable-entry' || item.id === 'date-less-later-entry');

  assert.deepEqual(ordered.map(item => item.id), [
    'date-less-later-entry',
    'date-less-stable-entry',
  ]);
  assert.equal(ordered[1].createdAt, firstIngestedAt);
  assert.equal(ordered[1].publishedTs, 0);
});

test('dated entries remain ordered by upstream publication time', () => {
  const originalNow = Date.now;
  try {
    Date.now = () => 2_100_000_000_000;
    store.upsertEntries([entry({
      id: 'published-newer-entry',
      published: '2026-01-02T00:00:00.000Z',
      publishedTs: Date.parse('2026-01-02T00:00:00.000Z'),
    })]);

    Date.now = () => 2_100_000_001_000;
    store.upsertEntries([entry({
      id: 'published-older-entry',
      published: '2026-01-01T00:00:00.000Z',
      publishedTs: Date.parse('2026-01-01T00:00:00.000Z'),
    })]);
  } finally {
    Date.now = originalNow;
  }

  const ordered = mixedEntries()
    .filter(item => item.id === 'published-newer-entry' || item.id === 'published-older-entry');

  assert.deepEqual(ordered.map(item => item.id), [
    'published-newer-entry',
    'published-older-entry',
  ]);
});

test('every mixed list limit keeps the same prefix across date policies and ties', () => {
  const feeds = ['rss', 'wechat', 'xiaoyuzhou'];
  for (const id of feeds) {
    store.createCustomSource({ id, name: id, feedUrl: `https://example.com/${id}`, category: 'podcast' });
  }
  // Insertion order is deliberately different from both publication and import order.
  const db = new DatabaseSync(path.join(dataDir, 'qmreader.sqlite'));
  try {
    const insert = db.prepare(`INSERT INTO entries
      (id, source_id, title, platform_identity, published_ts, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const [id, source, published, created, updated] of [
      ['wx-old', 'wechat', 0, 500, 999],
      ['episode', 'xiaoyuzhou', 0, 700, 700],
      ['wx-null', 'wechat', null, 600, 600],
      ['tie-a', 'rss', 200, 300, 320],
      ['tie-z', 'xiaoyuzhou', 200, 280, 320],
      ['revised', 'wechat', 200, 270, 390],
      ['ordinary', 'rss', null, 250, 250],
      ['historic', 'rss', -100, 800, 800],
    ]) {
      insert.run(id, source, id, source === 'rss' ? null : `${source}:${id}`, published, created, updated);
    }
  } finally {
    db.close();
  }

  const expected = ['ordinary', 'revised', 'tie-z', 'tie-a', 'episode', 'wx-null', 'wx-old', 'historic'];
  for (let limit = 1; limit <= expected.length; limit++) {
    const page = fetcher.getEntries({ category: 'podcast', limit });
    assert.deepEqual(page.map(item => item.id), expected.slice(0, limit), `limit ${limit}`);
  }
  const history = fetcher.getSourceHistory({ sourceId: 'rss' });
  assert.deepEqual(history.entries.map(item => item.id), ['tie-a', 'historic', 'ordinary']);
});

test('only the unfiltered Hacker News source ranks by discussion value', () => {
  const sourceId = 'hackernews';
  store.upsertEntries([
    entry({ id: 'popular', sourceId, publishedTs: 100, summary: 'Points: 500' }),
    entry({ id: 'recent', sourceId, publishedTs: 200, summary: 'Points: 2' }),
  ]);
  const ids = options => fetcher.getEntries(options).filter(item => item.sourceId === sourceId).map(item => item.id);
  assert.deepEqual(ids({ sourceId }), ['popular', 'recent']);
  assert.deepEqual(ids({ category: 'news' }), ['recent', 'popular']);
  assert.deepEqual(ids({ sourceId, q: 'fixture' }), ['recent', 'popular']);
});

test('paper briefs remain searchable and are rendered once for both list and detail', () => {
  store.upsertEntries([entry({
    id: 'paper', sourceId: 'huggingface', link: 'https://arxiv.org/abs/2501.12345',
  })]);
  const [paper] = fetcher.getEntries({ sourceId: 'huggingface', q: 'arxiv' });
  assert.equal(paper.id, 'paper');
  assert.equal(paper.content.match(/class="paper-brief"/g)?.length, 1);
  assert.equal(fetcher.getEntryById('paper').content, paper.content);
});
