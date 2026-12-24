// Seeds one disposable data dir through the app's own store, before the server starts.
// Usage: NAMOO_READER_DATA_DIR=<empty dir> node seed.cjs   (verify.mjs launch does this)
const fs = require('node:fs');
const path = require('node:path');

const dataDir = process.env.NAMOO_READER_DATA_DIR;
if (!dataDir || !path.isAbsolute(dataDir)) throw new Error('NAMOO_READER_DATA_DIR must be an absolute scratch path');
if (fs.existsSync(path.join(dataDir, 'qmreader.sqlite'))) throw new Error(`Refusing to seed an existing database: ${dataDir}`);

const repo = path.resolve(__dirname, '../../../..');
const store = require(path.join(repo, 'lib/store'));
const { createOnepageModule } = require(path.join(repo, 'lib/onepage'));

const PASSWORD = 'verify-password-123';
const MINUTE = 60 * 1000;

function entry(id, sourceId, title, minutesAgo, summary, content) {
  const publishedTs = Date.now() - minutesAgo * MINUTE;
  return {
    id, sourceId, title, summary, content, publishedTs,
    published: new Date(publishedTs).toISOString(),
    link: `https://example.com/${id}`,
    author: 'Verify Fixture',
  };
}

async function main() {
  store.upsertEntries([
    entry('verify-reliable', 'openai', 'Reliable systems', 5, 'Reliability summary.',
      '<h2>Reliable systems</h2><p>Original paragraph one.</p><p>Original paragraph two.</p>'),
    entry('verify-agents', 'anthropic', 'Agent orchestration notes', 10, 'Notes about agents.',
      '<p>Agent body for search and highlights.</p>'),
    entry('verify-news', 'hackernews', 'Kernel release news', 15, 'A news item.', '<p>News body text.</p>'),
  ]);

  store.saveTranslation('verify-reliable', {
    titleZh: '可靠的系统',
    summaryZh: '可靠性摘要',
    content: [
      { source: 'Original paragraph one.', target: '原文第一段的译文。' },
      { source: 'Original paragraph two.', target: '原文第二段的译文。' },
    ],
    model: 'verify-fixture',
    createdBy: 'system',
  });

  const reader = store.createUser({ email: 'reader@verify.test', password: PASSWORD, displayName: 'Verify Reader' });

  const paragraph = (id, text) => ({ type: 'element', tag: 'p', children: [{ type: 'text', id, role: 'paragraph', text }] });
  const document = store.insertArticleDocument({
    id: 'verify-reliable-document',
    entryId: 'verify-reliable',
    snapshotId: null,
    sourceComponents: [{ type: 'feed', contentHash: 'verify-source-content' }],
    provenance: 'feed',
    rawStatus: 'unavailable',
    documentHash: 'verify-document-hash',
    sourceHash: 'verify-source-hash',
    extractorVersion: 'extractor-v1',
    sanitizerVersion: 'sanitizer-v1',
    segmenterVersion: 'segmenter-v1',
    title: 'Reliable systems',
    summary: 'Reliability summary.',
    normalizedHtml: '<p>Original paragraph one.</p><p>Original paragraph two.</p>',
    plainText: 'Original paragraph one.\nOriginal paragraph two.',
    ast: [paragraph('s_one', 'Original paragraph one.'), paragraph('s_two', 'Original paragraph two.')],
    resources: [],
    createdAt: Date.now(),
  });
  store.setCurrentArticleDocument('verify-reliable', document.id);

  // The model call is the only faked part; validation and publishing are the app's own.
  const onepages = createOnepageModule({
    store,
    generatePayload: async () => ({
      provider: 'verify', model: 'verify-fixture',
      payload: {
        schemaVersion: 1,
        title: '可靠系统速览',
        thesis: { text: '可靠性来自恢复能力。', segmentIds: ['s_one'] },
        keyPoints: [
          { title: '第一点', text: '原文第一段。', segmentIds: ['s_one'] },
          { title: '第二点', text: '原文第二段。', segmentIds: ['s_two'] },
          { title: '第三点', text: '两段合看。', segmentIds: ['s_one', 's_two'] },
        ],
        evidence: [{ text: '证据一。', segmentIds: ['s_one'] }, { text: '证据二。', segmentIds: ['s_two'] }],
        framework: null,
        implications: [{ text: '启示。', segmentIds: ['s_two'] }],
        questions: ['问题？'],
      },
    }),
  });
  const { onepage } = await onepages.generateOnepage(store.getEntry('verify-reliable'), { viewer: reader });
  onepages.publishOnepage(onepage.id, { viewer: reader });
  console.log('seeded 3 entries, 1 translation, 1 published onepage, 1 reader');
}

main().catch(error => { console.error(error); process.exit(1); });
