const { computePeriodicalContentHash } = require('../../lib/periodical-summary');

const DAY_MS = 24 * 60 * 60 * 1000;

function shanghaiDayStart(periodKey) {
  return Date.parse(`${periodKey}T00:00:00.000+08:00`);
}

function naturalMonthKeys(periodKey) {
  const [year, month] = periodKey.split('-').map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: days }, (_, index) => (
    `${year}-${String(month).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`
  ));
}

function seedFrozenDaily(db, {
  periodKey,
  volumeNo,
  events = [],
  frozen = true,
  storedPeriodKey = periodKey,
  contentHashOverride,
  coverageStartedAt,
  sourceInputHash = `source-input:${periodKey}`,
  inputHash = `input:${periodKey}`,
}) {
  const issueId = `periodical:daily:${periodKey}`;
  const periodStartAt = shanghaiDayStart(periodKey);
  const periodEndAt = periodStartAt + DAY_MS;
  const themes = [];
  const themeByKey = new Map();
  const dailyEvents = [];
  const evidence = [];

  events.forEach((fixture, displayOrder) => {
    const themeKey = fixture.themeKey || 'products_tools';
    if (!themeByKey.has(themeKey)) {
      const theme = {
        id: `${issueId}:theme:${themeKey}`,
        themeKey,
        title: fixture.themeTitle || '产品与工具',
        trendNote: '本日主题趋势来自冻结快照。',
        displayOrder: themes.length,
      };
      themes.push(theme);
      themeByKey.set(themeKey, theme);
    }
    const eventId = `${issueId}:event:${fixture.key}`;
    const fixtureEvidence = fixture.evidence || [{
      entryId: `${periodKey}:${fixture.key}:entry`,
      sourceId: fixture.sourceId || `source-${volumeNo}`,
      sourceName: fixture.sourceName || `Source ${volumeNo}`,
      title: fixture.title,
      titleZh: null,
      link: fixture.link || `https://source-${volumeNo}.example/${fixture.key}`,
      summary: fixture.summary || '冻结日报摘要。',
      contentHash: `${periodKey}-${fixture.key}-content`,
      publishedAt: fixture.publishedAt || periodStartAt + (12 * 60 * 60 * 1000),
    }];
    const dailyEvidence = fixtureEvidence.map((item, evidenceOrder) => {
      db.prepare(`
        INSERT OR IGNORE INTO entries (
          id, source_id, title, link, published_ts, summary, content,
          content_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        item.entryId,
        item.sourceId,
        item.title,
        item.link,
        item.publishedAt,
        item.summary,
        item.summary,
        `current-${item.contentHash}`,
        item.publishedAt,
        item.publishedAt,
      );
      return {
        eventId,
        entryId: item.entryId,
        sourceId: item.sourceId,
        sourceName: item.sourceName,
        sourceLabels: ['产品'],
        editorialPriority: 'high',
        entryTitle: item.title,
        entryTitleZh: item.titleZh,
        entryLink: item.link,
        canonicalUrl: item.link,
        summaryExcerpt: item.summary,
        contentHash: item.contentHash,
        effectivePublishedAt: item.publishedAt,
        timestampFallback: Boolean(item.timestampFallback),
        isPrimary: evidenceOrder === 0,
        displayOrder: evidenceOrder,
      };
    });
    evidence.push(...dailyEvidence);
    dailyEvents.push({
      id: eventId,
      themeId: themeByKey.get(themeKey).id,
      eventKey: `${periodKey}:${fixture.key}`,
      topicKey: fixture.topicKey || `topic:${fixture.key}`,
      title: fixture.title,
      summary: fixture.summary || '冻结日报摘要。',
      summaryEvidenceIds: [dailyEvidence[0].entryId],
      whySelected: `日报重要性 ${fixture.score} 分。`,
      effectiveAt: Math.max(...dailyEvidence.map(item => item.effectivePublishedAt)),
      firstSeenAt: Math.min(...dailyEvidence.map(item => item.effectivePublishedAt)),
      lastSeenAt: Math.max(...dailyEvidence.map(item => item.effectivePublishedAt)),
      importanceScore: fixture.score,
      score: {
        version: 'importance-v1',
        confirmation: { independentSourceCount: dailyEvidence.length },
      },
      cluster: {
        version: 'event-cluster-v1',
        entryIds: dailyEvidence.map(item => item.entryId),
      },
      displayOrder,
    });
  });

  const issue = {
    id: issueId,
    cadence: 'daily',
    periodKey,
    volumeNo,
    timezone: 'Asia/Shanghai',
    periodStartAt,
    periodEndAt,
    coverageStartedAt: coverageStartedAt === undefined ? periodStartAt : coverageStartedAt,
    status: 'frozen',
    revision: 1,
    overview: events.length ? '本日冻结日报包含可复核事件。第二句。' : '本日为空日报。第二句。',
    selectionVersion: 'importance-v1',
    summaryVersion: 'constrained-summary-v1',
    sourceInputHash,
    selectionContext: { fixture: true },
    inputHash,
    contentHash: '',
    summaryStatus: 'fallback',
    provider: null,
    model: null,
    lastBuiltAt: periodEndAt,
    frozenAt: periodEndAt + 1,
  };
  issue.contentHash = computePeriodicalContentHash({
    issue,
    themes,
    events: dailyEvents,
    evidence,
  });
  const storedContentHash = contentHashOverride === undefined
    ? issue.contentHash
    : contentHashOverride;
  db.prepare(`
    INSERT INTO periodical_issues (
      id, cadence, period_key, volume_no, timezone,
      period_start_at, period_end_at, coverage_started_at,
      status, revision, overview, selection_version, summary_version,
      source_input_hash, selection_context_json, input_hash, content_hash,
      summary_status, provider, model, last_built_at, frozen_at,
      created_at, updated_at
    ) VALUES (
      ?, 'daily', ?, ?, 'Asia/Shanghai',
      ?, ?, ?,
      'finalizing', 1, ?, ?, ?,
      ?, ?, ?, ?,
      'fallback', NULL, NULL, ?, ?,
      ?, ?
    )
  `).run(
    issue.id,
    storedPeriodKey,
    issue.volumeNo,
    issue.periodStartAt,
    issue.periodEndAt,
    issue.coverageStartedAt,
    issue.overview,
    issue.selectionVersion,
    issue.summaryVersion,
    issue.sourceInputHash,
    JSON.stringify(issue.selectionContext),
    issue.inputHash,
    storedContentHash,
    issue.lastBuiltAt,
    issue.frozenAt,
    issue.periodStartAt,
    issue.frozenAt,
  );
  const insertTheme = db.prepare(`
    INSERT INTO periodical_themes (
      id, issue_id, theme_key, title, trend_note, display_order
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);
  themes.forEach(theme => insertTheme.run(
    theme.id,
    issueId,
    theme.themeKey,
    theme.title,
    theme.trendNote,
    theme.displayOrder,
  ));
  const insertEvent = db.prepare(`
    INSERT INTO periodical_events (
      id, issue_id, theme_id, event_key, topic_key, title, summary,
      summary_evidence_json, why_selected, effective_at,
      first_seen_at, last_seen_at, importance_score,
      score_json, cluster_json, display_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  dailyEvents.forEach(event => insertEvent.run(
    event.id,
    issueId,
    event.themeId,
    event.eventKey,
    event.topicKey,
    event.title,
    event.summary,
    JSON.stringify(event.summaryEvidenceIds),
    event.whySelected,
    event.effectiveAt,
    event.firstSeenAt,
    event.lastSeenAt,
    event.importanceScore,
    JSON.stringify(event.score),
    JSON.stringify(event.cluster),
    event.displayOrder,
  ));
  const insertEvidence = db.prepare(`
    INSERT INTO periodical_event_evidence (
      event_id, entry_id, source_id, source_name, source_labels_json,
      editorial_priority, entry_title, entry_title_zh, entry_link,
      canonical_url, summary_excerpt, content_hash,
      effective_published_at, timestamp_fallback, is_primary, display_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  evidence.forEach(item => insertEvidence.run(
    item.eventId,
    item.entryId,
    item.sourceId,
    item.sourceName,
    JSON.stringify(item.sourceLabels),
    item.editorialPriority,
    item.entryTitle,
    item.entryTitleZh,
    item.entryLink,
    item.canonicalUrl,
    item.summaryExcerpt,
    item.contentHash,
    item.effectivePublishedAt,
    item.timestampFallback ? 1 : 0,
    item.isPrimary ? 1 : 0,
    item.displayOrder,
  ));
  if (frozen) {
    db.prepare(`
      UPDATE periodical_issues
      SET status = 'frozen'
      WHERE id = ? AND status = 'finalizing'
    `).run(issue.id);
  }
  return { issue, themes, events: dailyEvents, evidence };
}

module.exports = { shanghaiDayStart, naturalMonthKeys, seedFrozenDaily };
