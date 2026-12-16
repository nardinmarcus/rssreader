// Fixed-window counters held in process memory; a restart starts every window over.
// The bucket map is bounded so many distinct keys cannot grow memory without limit.
function createWindowCounter({ windowMs, max, maxBuckets = 4096 }) {
  const buckets = new Map();
  return function consume(key) {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.startedAt >= windowMs) {
      if (!bucket && buckets.size >= maxBuckets) buckets.delete(buckets.keys().next().value);
      bucket = { startedAt: now, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count <= max) return { ok: true };
    return { ok: false, retryAfter: Math.max(1, Math.ceil((bucket.startedAt + windowMs - now) / 1000)) };
  };
}

module.exports = { createWindowCounter };
