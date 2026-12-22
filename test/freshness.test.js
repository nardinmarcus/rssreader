const assert = require('node:assert/strict');
const test = require('node:test');
const { rankStaleSources } = require('../lib/freshness');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const NOW = Date.UTC(2026, 11, 22, 19);
const intervalFor = source => (source.category === 'news' ? 30 * MINUTE : 2 * HOUR);
const rank = candidates => rankStaleSources(candidates, { now: NOW, intervalFor }).map(item => item.source.id);
const dead = (id, overrides = {}) => ({
  source: { id, category: 'article' },
  fetchedAt: NOW - 3000 * HOUR,
  lastAttemptAt: NOW - 20 * MINUTE,
  nextRetryAt: NOW - 4 * MINUTE,
  failureCount: 42000,
  ...overrides,
});
const healthy = (id, ageMs, category = 'article') => ({
  source: { id, category }, fetchedAt: NOW - ageMs, lastAttemptAt: NOW - ageMs, nextRetryAt: 0, failureCount: 0,
});

test('long-dead feeds never take the sweep slots from healthy stale sources', () => {
  assert.deepEqual(rank([
    dead('dead-a'), dead('dead-b'), dead('dead-c'),
    healthy('news', 45 * MINUTE, 'news'), healthy('article', 3 * HOUR), healthy('fresh', HOUR),
  ]), ['news', 'article']);
});

test('a failing source is retried once per interval after its backoff', () => {
  assert.deepEqual(rank([dead('due', { lastAttemptAt: NOW - 2 * HOUR })]), ['due']);
  assert.deepEqual(rank([dead('waiting', { lastAttemptAt: NOW - 2 * HOUR, nextRetryAt: NOW + 1 })]), []);
});

test('a source that was never fetched is first, and a never-working one still backs off', () => {
  assert.deepEqual(rank([
    healthy('article', 3 * HOUR), { source: { id: 'new', category: 'article' }, fetchedAt: undefined },
  ]), ['new', 'article']);
  assert.deepEqual(rank([dead('never-worked', { fetchedAt: 0 })]), []);
});
