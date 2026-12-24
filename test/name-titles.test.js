const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.NAMOO_READER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'namoo-name-titles-'));
Object.assign(process.env, {
  AI_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: 'fixture-only', DEEPSEEK_BASE_URL: 'https://api.deepseek.com',
});
const { isNameTitle } = require('../lib/name-titles');
const deepseek = require('../lib/deepseek');
const store = require('../lib/store');

test('product and repository names are names; headlines are not', () => {
  assert.equal(isNameTitle({ sourceId: 'producthunt', title: 'Railway Express' }), true);
  assert.equal(isNameTitle({ sourceId: 'github_trending', title: 'leejet/stable-diffusion.cpp' }), true);
  assert.equal(isNameTitle({ sourceId: 'simonwillison', title: 'nascheme/quixote' }), true);
  for (const title of ['A sonnet for another machine', 'TCP/IP explained', 'Neon vs. Opus', '']) {
    assert.equal(isNameTitle({ sourceId: 'hackernews', title }), false, title);
  }
  assert.equal(isNameTitle(undefined), false);
});

test('the title translator never sends or stores a name', async () => {
  const saved = [];
  const sent = [];
  const originalFetch = global.fetch;
  const originalSave = store.saveTitleTranslations;
  store.saveTitleTranslations = items => saved.push(...items);
  global.fetch = async (url, init) => {
    sent.push(JSON.parse(init.body).messages.at(-1).content);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ translations: [
      { id: 'headline', titleZh: '一台新机器' }, { id: 'product', titleZh: '天窗' }, { id: 'repo', titleZh: '后见之明' },
    ] }) } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    await deepseek.translateTitleBatch([
      { id: 'headline', sourceId: 'hackernews', title: 'A brand new machine' },
      { id: 'product', sourceId: 'producthunt', title: 'Skylight' },
      { id: 'repo', sourceId: 'github_trending', title: 'vectorize-io/hindsight' },
    ]);
    await deepseek.translateTitleBatch([{ id: 'product', sourceId: 'producthunt', title: 'Skylight' }]);
  } finally {
    global.fetch = originalFetch;
    store.saveTitleTranslations = originalSave;
  }
  assert.equal(sent.length, 1);
  assert.equal(/Skylight|hindsight/.test(sent[0]), false);
  assert.equal(sent[0], 'id=headline\nsource=Hacker News\ntitle=A brand new machine');
  assert.deepEqual(saved.map(item => item.entryId), ['headline']);
});

test('a title the model keeps is recorded once, not sent on every run, and is sent again after it changes', async () => {
  const jobs = require('../lib/background-jobs');
  const fetcher = require('../lib/fetcher');
  store.upsertEntries([
    { id: 'bench', sourceId: 'openai', title: 'HappyWorld-Bench', link: 'https://example.com/bench', publishedTs: 1 },
    { id: 'news', sourceId: 'openai', title: 'A brand new machine', link: 'https://example.com/news', publishedTs: 2 },
  ]);
  let benchTitle = 'HappyWorld-Bench';
  const sent = [];
  const original = { fetch: global.fetch, getEntries: fetcher.getEntries };
  fetcher.getEntries = () => [
    { id: 'bench', sourceId: 'openai', title: benchTitle, titleZh: store.getEntry('bench').titleZh },
    { id: 'news', sourceId: 'openai', title: 'A brand new machine', titleZh: store.getEntry('news').titleZh },
  ];
  global.fetch = async (url, init) => {
    const content = JSON.parse(init.body).messages.at(-1).content;
    sent.push([...content.matchAll(/^id=(.+)$/gm)].map(match => match[1]));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ translations: [
      { id: 'bench', titleZh: benchTitle }, { id: 'news', titleZh: '一台新机器' },
    ] }) } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    assert.equal(await jobs.translateMissingTitles(10), 1);
    assert.equal(store.getEntry('bench').titleZh, null);
    assert.equal(store.getEntry('news').titleZh, '一台新机器');
    assert.equal(await jobs.translateMissingTitles(10), 0);
    benchTitle = 'HappyWorld-Bench 2';
    await jobs.translateMissingTitles(10);
  } finally {
    global.fetch = original.fetch;
    fetcher.getEntries = original.getEntries;
  }
  assert.deepEqual(sent, [['bench', 'news'], ['bench']]);
});
