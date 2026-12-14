const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { createTempDataDir } = require('./helpers/temp-data-dir');

const dataDir = createTempDataDir('namoo-reader-private-annotations-');
process.env.NAMOO_READER_DATA_DIR = dataDir;
const store = require('../lib/store');

test.after(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('highlights are private notes visible only to their author', () => {
  const entry = {
    id: 'private-annotation-entry',
    sourceId: 'test',
    title: 'Private highlight entry',
    link: 'https://example.com/private-highlight',
    content: '<p>A sentence worth highlighting privately.</p>',
  };
  store.upsertEntries([entry]);
  const author = store.createUser({ email: 'highlighter@example.com', password: 'password-123', displayName: 'Highlighter' });
  const other = store.createUser({ email: 'other-reader@example.com', password: 'password-123', displayName: 'Other Reader' });

  const annotation = store.addAnnotation(entry.id, {
    userId: author.id,
    author: author.displayName,
    quote: 'A sentence worth highlighting privately.',
    body: 'My own note',
  });
  assert.ok(annotation && annotation.id);
  assert.equal(Object.hasOwn(annotation, 'helpfulCount'), false);
  assert.equal(Object.hasOwn(annotation, 'replies'), false);

  assert.deepEqual(store.getAnnotations(entry.id, author).map(item => item.id), [annotation.id]);
  assert.deepEqual(store.getAnnotations(entry.id, other), []);
  assert.deepEqual(store.getAnnotations(entry.id, null), []);
  assert.equal(store.getAnnotation(entry.id, annotation.id, other), null);
  assert.equal(store.getUserAnnotations(author.id).length, 1);
  assert.equal(store.getUserAnnotations(other.id).length, 0);

  const summary = store.getEntryAssetSummaries([entry.id])[entry.id];
  assert.equal(Object.hasOwn(summary, 'annotations'), false, 'public asset summaries never count private highlights');
  assert.equal(JSON.stringify(summary).includes(annotation.id), false);

  assert.throws(() => store.deleteAnnotation(entry.id, annotation.id, other), error => error.statusCode === 403);
  assert.equal(store.getAnnotations(entry.id, author).length, 1);
});
