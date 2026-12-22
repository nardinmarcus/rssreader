function sourceRefreshPriority(source) {
  if (source && Number.isFinite(source.refreshPriority) && source.refreshPriority > 0) return source.refreshPriority;
  if (source && source.category === 'news') return 2;
  if (source && source.category === 'podcast') return 0.8;
  return 1.2;
}

function sourceRefreshCost(source) {
  if (source && Number.isFinite(source.refreshCost) && source.refreshCost > 0) return source.refreshCost;
  if (source && source.id === 'hackernews') return 3;
  return 1;
}

// A failing source keeps its last successful fetchedAt, so ranking it by that age puts a dead feed
// ahead of every healthy one for good. It waits out its backoff, then queues by its last attempt.
function rankStaleSources(candidates, { now = Date.now(), intervalFor }) {
  return candidates
    .filter(item => !(item.failureCount > 0 && Number(item.nextRetryAt) > now))
    .map(({ source, fetchedAt, lastAttemptAt, failureCount }) => {
      const interval = intervalFor(source);
      const checkedAt = failureCount > 0
        ? Math.max(Number(fetchedAt) || 0, Number(lastAttemptAt) || 0)
        : Number(fetchedAt) || 0;
      const age = checkedAt ? now - checkedAt : Infinity;
      const overdueRatio = interval ? age / interval : 0;
      const cost = sourceRefreshCost(source);
      const starvationBoost = overdueRatio >= 2 ? Math.min(4, overdueRatio - 1) : 0;
      const score = (overdueRatio * sourceRefreshPriority(source)) + starvationBoost - (cost * 0.15);
      return { source, interval, age, overdueRatio, cost, score };
    })
    .filter(item => item.interval && item.age >= item.interval)
    .sort((a, b) => (
      b.score - a.score
      || b.overdueRatio - a.overdueRatio
      || b.age - a.age
    ));
}

module.exports = { rankStaleSources };
