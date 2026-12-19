// Server-rendered page snapshots for agents and no-JavaScript readers
// (AgentReady AR-READ-01/03/09). Every public shell route embeds one snapshot
// in its initial HTML; home, article and periodical issue pages also serve it
// as a Markdown mirror. Builders take only the anonymous /api/v1 projection
// or public directory data, so a snapshot never exposes more than the public
// read API: no original full text, no private Onepages, no session state.

const SECTION_ITEM_LIMIT = 30;

const DISCOVERY_LINKS = Object.freeze([
  { href: '/llms.txt', rel: 'alternate', type: 'text/plain', title: 'llms.txt' },
  { href: '/openapi.json', rel: 'service-desc', type: 'application/vnd.oai.openapi+json', title: 'OpenAPI' },
  { href: '/.well-known/ai-catalog.json', rel: 'ai-catalog', type: 'application/ai-catalog+json', title: 'AI Catalog' },
]);

const CADENCE_LABELS = Object.freeze({ daily: '日报', weekly: '周报', monthly: '月报' });

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Only web URLs and same-origin paths become links; anything else stays text.
function safeHref(value) {
  const href = String(value || '').trim();
  if (/^\/(?!\/)/.test(href)) return href;
  try {
    const url = new URL(href);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function clip(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

function shanghaiDate(iso) {
  const time = Date.parse(iso || '');
  if (!Number.isFinite(time)) return '';
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date(time));
}

function joinNote(...parts) {
  return parts.map(part => String(part || '').trim()).filter(Boolean).join(' · ');
}

// --- Rendering -----------------------------------------------------------

function itemHtml(item) {
  const href = safeHref(item.url);
  const label = href ? `<a href="${escapeHtml(href)}">${escapeHtml(item.text)}</a>` : escapeHtml(item.text);
  return `<li>${label}${item.note ? ` — ${escapeHtml(item.note)}` : ''}</li>`;
}

function renderSnapshotHtml(model) {
  const meta = (model.meta || []).filter(row => row.text);
  const parts = [
    `<main id="agent-snapshot" class="agent-snapshot"${model.lang ? ` lang="${escapeHtml(model.lang)}"` : ''}>`,
    `<${model.article ? 'article' : 'div'}>`,
    `<h1>${escapeHtml(model.title)}</h1>`,
  ];
  if (model.lead) parts.push(`<p>${escapeHtml(model.lead)}</p>`);
  if (meta.length) {
    parts.push('<dl>');
    for (const row of meta) {
      const href = safeHref(row.url);
      const value = href ? `<a href="${escapeHtml(href)}">${escapeHtml(row.text)}</a>` : escapeHtml(row.text);
      parts.push(`<dt>${escapeHtml(row.label)}</dt><dd>${value}</dd>`);
    }
    parts.push('</dl>');
  }
  for (const section of model.sections || []) {
    const paragraphs = (section.paragraphs || []).filter(Boolean);
    const items = (section.items || []).filter(item => item && item.text);
    if (!paragraphs.length && !items.length) continue;
    parts.push('<section>', `<h2>${escapeHtml(section.title)}</h2>`);
    for (const paragraph of paragraphs) parts.push(`<p>${escapeHtml(paragraph)}</p>`);
    if (items.length) parts.push(`<${section.ordered ? 'ol' : 'ul'}>${items.map(itemHtml).join('')}</${section.ordered ? 'ol' : 'ul'}>`);
    parts.push('</section>');
  }
  parts.push(`</${model.article ? 'article' : 'div'}>`);
  if (model.nav && model.nav.length) {
    parts.push(`<nav aria-label="站点导航"><ul>${model.nav.map(itemHtml).join('')}</ul></nav>`);
  }
  parts.push('</main>');
  return parts.join('\n');
}

function markdownText(value) {
  return String(value || '').replace(/\s*\n\s*/g, ' ').trim();
}

function markdownLinkText(value) {
  return markdownText(value).replace(/([\\[\]])/g, '\\$1');
}

function markdownLink(text, url) {
  const href = safeHref(url);
  return href ? `[${markdownLinkText(text)}](<${href}>)` : markdownText(text);
}

function renderSnapshotMarkdown(model, { siteUrl = '' } = {}) {
  const absolute = url => {
    const href = safeHref(url);
    return href.startsWith('/') && siteUrl ? `${siteUrl.replace(/\/$/, '')}${href}` : href;
  };
  const item = (entry, marker) => {
    const label = markdownLink(entry.text, absolute(entry.url));
    return `${marker} ${label}${entry.note ? ` — ${markdownText(entry.note)}` : ''}`;
  };
  const lines = [`# ${markdownText(model.title)}`, ''];
  if (model.lead) lines.push(markdownText(model.lead), '');
  const meta = (model.meta || []).filter(row => row.text);
  if (meta.length) {
    for (const row of meta) lines.push(`- **${markdownText(row.label)}**：${markdownLink(row.text, absolute(row.url))}`);
    lines.push('');
  }
  for (const section of model.sections || []) {
    const paragraphs = (section.paragraphs || []).filter(Boolean);
    const items = (section.items || []).filter(entry => entry && entry.text);
    if (!paragraphs.length && !items.length) continue;
    lines.push(`## ${markdownText(section.title)}`, '');
    for (const paragraph of paragraphs) lines.push(String(paragraph).trim(), '');
    if (items.length) {
      items.forEach((entry, index) => lines.push(item(entry, section.ordered ? `${index + 1}.` : '-')));
      lines.push('');
    }
  }
  if (model.nav && model.nav.length) {
    lines.push('## 站点导航', '', ...model.nav.map(entry => item(entry, '-')), '');
  }
  return lines.join('\n');
}

// --- Discovery -----------------------------------------------------------

function discoveryLinks(markdownUrl = '') {
  return markdownUrl
    ? [{ href: markdownUrl, rel: 'alternate', type: 'text/markdown', title: 'Markdown' }, ...DISCOVERY_LINKS]
    : [...DISCOVERY_LINKS];
}

function discoveryLinkTags(markdownUrl = '') {
  return discoveryLinks(markdownUrl)
    .map(link => `<link rel="${link.rel}" type="${link.type}" title="${escapeHtml(link.title)}" href="${escapeHtml(link.href)}" />`)
    .join('\n  ');
}

function discoveryLinkHeader(markdownUrl = '') {
  return discoveryLinks(markdownUrl)
    .map(link => `<${encodeURI(link.href)}>; rel="${link.rel}"; type="${link.type}"`)
    .join(', ');
}

// --- Page models ---------------------------------------------------------

function siteNav({ periodicals = false } = {}) {
  return [
    { text: 'Namoo Reader 首页', url: '/' },
    ...(periodicals ? [{ text: '精选期刊：日报、周报、月报', url: '/periodicals' }] : []),
    { text: '公开资产：中文翻译、速览、文章对话', url: '/assets' },
    { text: '贡献榜', url: '/contributors' },
    { text: '开发者与 Agent 接入（API、MCP、Skill）', url: '/developers' },
    { text: 'Developer and agent access (English)', url: '/en/developers' },
    { text: 'llms.txt', url: '/llms.txt' },
    { text: 'OpenAPI', url: '/openapi.json' },
    { text: '公开资产 RSS', url: '/assets.xml' },
  ];
}

function entryItem(entry) {
  return {
    text: entry.titleZh || entry.title || entry.id,
    url: entry.url,
    note: joinNote(
      entry.source && entry.source.name,
      shanghaiDate(entry.publishedAt),
      clip(entry.summaryZh || entry.summary, 140),
    ),
  };
}

function issueTitle(issue) {
  const label = CADENCE_LABELS[issue.cadence] || issue.cadence;
  return `Namoo ${label} ${issue.periodKey}${issue.volumeNo ? ` · 第 ${issue.volumeNo} 期` : ''}`;
}

function homeModel({ entries = [], latestIssue = null, assetStats = null, periodicals = false, limits }) {
  const sections = [{
    title: '最新文章',
    items: entries.slice(0, SECTION_ITEM_LIMIT).map(entryItem),
  }];
  if (latestIssue) {
    sections.push({
      title: '最新期刊',
      items: [{ text: issueTitle(latestIssue), url: latestIssue.url, note: clip(latestIssue.overview, 240) }],
    });
  }
  if (assetStats && assetStats.assetCount) {
    sections.push({
      title: '公开资产',
      paragraphs: [`已公开 ${assetStats.assetCount} 条读者沉淀的中文翻译、速览和文章对话，覆盖 ${assetStats.entryCount} 篇文章。`],
      items: [
        { text: '全部公开资产', url: '/assets' },
        { text: '中文翻译', url: '/assets/translation' },
        { text: '速览', url: '/assets/onepage' },
        { text: '文章对话', url: '/assets/chat' },
      ],
    });
  }
  sections.push({
    title: 'Agent 与开发者接入',
    paragraphs: ['所有接口只读。公开内容匿名可读；个人 API 令牌可额外读取原文全文和自己的收藏、阅读历史、划线与 AI 资产。'],
    items: [
      { text: '开发者文档', url: '/developers', note: 'REST API、远程 MCP、Agent Skill 的安装与示例' },
      { text: 'REST API', url: '/api/v1', note: 'JSON，允许跨域' },
      { text: 'OpenAPI 3.1', url: '/openapi.json' },
      { text: '远程 MCP（Streamable HTTP）', url: '/developers#mcp', note: 'POST /mcp' },
      { text: 'Agent Skill', url: '/skills/namoo-reader/SKILL.md' },
      { text: 'llms.txt', url: '/llms.txt' },
      { text: 'AI Catalog', url: '/.well-known/ai-catalog.json' },
    ],
  });
  sections.push({
    title: '费用与限流',
    paragraphs: [
      '免费：网站阅读、公开 API、MCP 和个人 API 令牌都不收费，无需付费套餐。',
      `匿名访问每个 IP 每分钟 ${limits.anonPerMinute} 次（其中搜索 ${limits.anonSearchPerMinute} 次）；带个人令牌每个账号每分钟 ${limits.tokenPerMinute} 次；原文全文每个账号每天 ${limits.contentPerDay} 次。超限返回 429 和 Retry-After。`,
      '个人、非商业和组织内部使用免费，请注明来源「Namoo Reader」并附文章链接；商业使用需事先授权。',
    ],
    items: [{ text: '使用条款', url: '/developers#terms' }],
  });
  return {
    title: 'Namoo Reader',
    lang: 'zh-CN',
    lead: 'Namoo Reader 是公开的中文 AI 阅读站：聚合 AI 资讯、研究、播客和 GitHub 趋势的 RSS 源，并沉淀中文翻译、速览（一页读懂）、文章对话和日报/周报/月报。公开内容免费阅读，无需注册。',
    sections,
    nav: siteNav({ periodicals }),
  };
}

function onepageSections(onepage) {
  if (!onepage) return [];
  const claim = item => [item.title || item.label, item.text].filter(Boolean).join('：');
  const byline = joinNote(onepage.author && `作者 ${onepage.author}`, onepage.model && `模型 ${onepage.model}`, shanghaiDate(onepage.publishedAt));
  const sections = [{
    title: `速览${onepage.title ? `：${onepage.title}` : ''}`,
    paragraphs: [onepage.thesis, byline, onepage.stale ? '原文已更新，这份速览基于旧版本。' : ''],
  }];
  if (onepage.keyPoints && onepage.keyPoints.length) {
    sections.push({ title: '要点', ordered: true, items: onepage.keyPoints.map(item => ({ text: claim(item) })) });
  }
  if (onepage.evidence && onepage.evidence.length) {
    sections.push({ title: '证据', items: onepage.evidence.map(item => ({ text: claim(item) })) });
  }
  if (onepage.framework && onepage.framework.steps && onepage.framework.steps.length) {
    sections.push({
      title: onepage.framework.title || '框架',
      ordered: true,
      items: onepage.framework.steps.map(item => ({ text: claim(item) })),
    });
  }
  if (onepage.implications && onepage.implications.length) {
    sections.push({ title: '启示', items: onepage.implications.map(item => ({ text: claim(item) })) });
  }
  if (onepage.questions && onepage.questions.length) {
    sections.push({ title: '值得追问', items: onepage.questions.map(text => ({ text })) });
  }
  return sections;
}

function articleModel({ entry, apiUrl, markdownUrl, focusText = '', periodicals = false }) {
  const translation = entry.translation;
  const assets = [
    translation ? '中文翻译' : '',
    entry.onepage ? '速览' : '',
  ].filter(Boolean).join('、');
  const sections = [];
  if (focusText) sections.push({ title: '当前分享的内容', paragraphs: [focusText] });
  sections.push(...onepageSections(entry.onepage));
  if (translation) {
    sections.push({
      title: '中文翻译',
      paragraphs: [
        joinNote(translation.contributor && `译者 ${translation.contributor}`, translation.model && `模型 ${translation.model}`, shanghaiDate(translation.createdAt)),
        translation.stale ? '原文已更新，这份翻译基于旧版本。' : '',
        ...translation.paragraphs.map(paragraph => paragraph.target),
      ],
    });
  }
  sections.push({
    title: '原文与机器可读版本',
    paragraphs: ['Namoo Reader 不在页面中转载原文全文，请通过原文链接阅读。带个人 API 令牌可通过 REST API 或 MCP 读取原文纯文本。'],
    items: [
      { text: '阅读原文', url: entry.originalUrl },
      { text: '本页 Markdown', url: markdownUrl },
      { text: 'JSON（/api/v1）', url: apiUrl },
    ],
  });
  return {
    title: entry.titleZh || entry.title || entry.id,
    lang: entry.titleZh || translation ? 'zh-CN' : '',
    article: true,
    lead: entry.summaryZh || entry.summary || '',
    meta: [
      { label: '原标题', text: entry.titleZh && entry.title !== entry.titleZh ? entry.title : '' },
      { label: '来源', text: entry.source && entry.source.name },
      { label: '作者', text: entry.author },
      { label: '发布时间', text: shanghaiDate(entry.publishedAt) },
      { label: '原文链接', text: entry.originalUrl || '', url: entry.originalUrl },
      { label: '公开资产', text: assets },
    ],
    sections,
    nav: siteNav({ periodicals }),
  };
}

function periodicalIssueModel({ issue, themes = [], events = [] }) {
  const themeTitle = new Map(themes.map(theme => [theme.key, theme.title]));
  return {
    title: issueTitle(issue),
    lang: 'zh-CN',
    article: true,
    lead: issue.overview || '',
    meta: [
      { label: '时间范围', text: [shanghaiDate(issue.periodStart), shanghaiDate(issue.periodEnd)].filter(Boolean).join(' 至 ') },
      { label: '状态', text: issue.status === 'frozen' ? '已定稿' : issue.status ? '更新中' : '' },
    ],
    sections: [
      {
        title: '主题',
        items: themes.map(theme => ({ text: theme.title || theme.key, note: theme.trendNote })),
      },
      {
        title: '要闻',
        ordered: true,
        items: events.map(event => {
          const sources = event.sources || [];
          return {
            text: event.title,
            url: sources[0] && sources[0].url,
            note: joinNote(
              themeTitle.get(event.theme),
              clip(event.summary, 280),
              sources.length ? `来源：${sources.map(source => source.sourceName || source.titleZh || source.title).filter(Boolean).join('、')}` : '',
            ),
          };
        }),
      },
    ],
    nav: siteNav({ periodicals: true }),
  };
}

function periodicalListModel({ cadence = '', issuesByCadence = {} }) {
  const label = cadence ? CADENCE_LABELS[cadence] : '精选期刊';
  return {
    title: `Namoo ${label}`,
    lang: 'zh-CN',
    lead: 'Namoo Reader 每天、每周、每月从精选来源中挑出重要事件，给出概述、主题与可追溯的原始来源。',
    sections: Object.entries(issuesByCadence).map(([key, issues]) => ({
      title: CADENCE_LABELS[key] || key,
      items: issues.map(issue => ({
        text: issueTitle(issue),
        url: issue.url,
        note: joinNote(issue.eventCount ? `${issue.eventCount} 条要闻` : '', shanghaiDate(issue.periodStart)),
      })),
    })),
    nav: siteNav({ periodicals: true }),
  };
}

function listPageModel({ title, lead, listTitle, items = [], periodicals = false, ordered = false }) {
  return {
    title,
    lang: 'zh-CN',
    lead,
    sections: [{ title: listTitle || '列表', ordered, items: items.slice(0, SECTION_ITEM_LIMIT) }],
    nav: siteNav({ periodicals }),
  };
}

module.exports = {
  renderSnapshotHtml,
  renderSnapshotMarkdown,
  discoveryLinkTags,
  discoveryLinkHeader,
  homeModel,
  articleModel,
  periodicalIssueModel,
  periodicalListModel,
  listPageModel,
  safeHref,
};
