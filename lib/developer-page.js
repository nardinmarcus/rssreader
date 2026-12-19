// Server-rendered developer page for the public API, MCP endpoint and Agent
// Skill. Self-contained (inline CSS and a tiny copy script) so it adds no
// versioned shell assets. Colors follow DESIGN.md shell tokens.

const { discoveryLinkTags } = require('./agent-snapshot');

const TERMS_ISSUES_URL = 'https://github.com/nardinmarcus/rssreader/issues';
const REPO_URL = 'https://github.com/nardinmarcus/rssreader';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const COPY = {
  zh: {
    htmlLang: 'zh-CN',
    title: 'Namoo Reader 开发者接入：API、MCP 与 Agent Skill',
    description: '通过 REST API、远程 MCP 或 Agent Skill 读取 Namoo Reader 的精选文章、日报周报月报、中文翻译与速览。',
    heading: '开发者与 Agent 接入',
    lead: 'Namoo Reader 精选 AI 资讯、研究、播客和 GitHub 趋势，并沉淀中文翻译、速览和日报/周报/月报。公开内容无需注册即可读取；带个人令牌还能读取原文全文和你自己的收藏、阅读历史、划线与 AI 资产。所有接口只读。',
    switchLabel: 'English',
    back: '返回阅读器',
    copy: '复制',
    copied: '已复制',
    quickStart: '快速开始',
    skillTitle: 'Agent Skill',
    skillBody: '适合 Claude Code、Codex 等能执行命令的 agent。装好后新开会话，直接问「Namoo 今天的日报讲了什么」。',
    skillClaude: 'Claude Code',
    skillAgents: 'Codex 及其他读取 ~/.agents/skills 的 agent',
    skillPrompt: '不想安装？直接对 agent 说：',
    skillPromptText: siteUrl => `请阅读 ${siteUrl}/skills/namoo-reader/SKILL.md，然后按说明查询 Namoo Reader。`,
    mcpTitle: '远程 MCP',
    mcpBody: '适合 Claude Code、Cursor 以及支持远程 MCP 的客户端。Claude.ai、ChatGPT 等网页连接器可用公开工具（不支持令牌）。',
    mcpPublic: '公开工具',
    mcpPersonal: '带个人令牌（多出 4 个个人工具，并返回原文全文）',
    restTitle: 'REST API',
    restBody: '任何能发 HTTP 请求的程序都能用。返回 JSON，允许跨域。',
    endpoints: '接口',
    endpointCols: ['路径', '说明', '令牌'],
    endpointRows: [
      ['GET /api/v1/entries', '最新文章与搜索：category、source、q（2–100 字）、limit（1–50）', '否'],
      ['GET /api/v1/entries/:id', '单篇文章：摘要、中文翻译、已发布速览；带令牌时含原文全文和翻译对照原文', '可选'],
      ['GET /api/v1/sources', '启用的订阅源', '否'],
      ['GET /api/v1/periodicals/:cadence', '期刊列表：daily、weekly、monthly', '否'],
      ['GET /api/v1/periodicals/:cadence/:periodKey', '单期期刊，periodKey 可用 latest', '否'],
      ['GET /api/v1/me', '当前令牌对应的账号', '是'],
      ['GET /api/v1/me/starred', '我的收藏', '是'],
      ['GET /api/v1/me/history', '我的已读与阅读历史', '是'],
      ['GET /api/v1/me/annotations', '我的划线与批注', '是'],
      ['GET /api/v1/me/assets?type=', '我生成的翻译、速览（含未发布）或对话', '是'],
    ],
    mcpTools: 'MCP 工具',
    mcpToolsBody: '公开：namoo_latest、namoo_search、namoo_get_article、namoo_get_periodical、namoo_list_sources。带令牌额外提供：namoo_my_starred、namoo_my_history、namoo_my_annotations、namoo_my_assets。',
    tokens: '个人令牌',
    tokensBody: '登录后在「我的空间 → 账户安全 → API 令牌」创建。令牌只显示一次，只读，可随时吊销；账号停用后立即失效。令牌不能用于网站本身的登录接口，也没有任何管理权限。',
    tokensLink: '去创建令牌',
    tokensUsage: '请求时加上请求头；Skill 会自动读取环境变量 NAMOO_READER_TOKEN：',
    limits: '费用与限流',
    limitRows: [
      '免费：网站阅读、公开 API、远程 MCP 和个人令牌都不收费，没有付费套餐。',
      '匿名：每个 IP 每分钟 60 次（REST 与 MCP 合计），其中搜索每分钟 20 次。',
      '带令牌：每个账号每分钟 120 次（同一账号的多个令牌共享额度）。',
      '原文全文：每个账号每天 1000 次；用完后文章详情照常返回，content 为 null 且 contentLimited 为 true。',
      '超限返回 429 和 Retry-After 头。',
    ],
    terms: '使用条款',
    termsRows: [
      '个人使用、非商业使用和组织内部使用免费，请注明来源「Namoo Reader」并附文章链接。',
      '商业产品、付费服务、为客户交付、代理转售、公开镜像、批量再分发、训练或接入对外模型产品，需事先获得授权。仅注明来源不构成授权。',
      '原文版权归原作者和原发布方所有；翻译、速览等 AI 内容按页面署名引用。',
      '我们可能调整限流或接口，并会尽量保持 /api/v1 字段稳定。滥用将被封禁。',
    ],
    termsContact: '申请授权或反馈问题：',
    termsContactLink: '在 GitHub Issues 联系我们',
    resources: '资源',
  },
  en: {
    htmlLang: 'en',
    title: 'Namoo Reader for Developers: API, MCP and Agent Skill',
    description: 'Read Namoo Reader\'s curated articles, daily/weekly/monthly digests, Chinese translations and one-page briefs through a REST API, a remote MCP server or an Agent Skill.',
    heading: 'Developer and agent access',
    lead: 'Namoo Reader curates AI news, research, podcasts and GitHub trends, and adds Chinese translations, one-page briefs and daily/weekly/monthly digests. Public content needs no account. With a personal token you can also read original full text and your own stars, reading history, highlights and AI assets. Everything is read-only.',
    switchLabel: '中文',
    back: 'Back to reader',
    copy: 'Copy',
    copied: 'Copied',
    quickStart: 'Quick start',
    skillTitle: 'Agent Skill',
    skillBody: 'For agents that can run commands, such as Claude Code and Codex. After installing, open a new session and ask "What is in today\'s Namoo daily digest?"',
    skillClaude: 'Claude Code',
    skillAgents: 'Codex and other agents that read ~/.agents/skills',
    skillPrompt: 'No install? Tell your agent:',
    skillPromptText: siteUrl => `Read ${siteUrl}/skills/namoo-reader/SKILL.md and follow it to query Namoo Reader.`,
    mcpTitle: 'Remote MCP',
    mcpBody: 'For Claude Code, Cursor and other clients that support remote MCP. Web connectors such as Claude.ai and ChatGPT can use the public tools (tokens are not supported there).',
    mcpPublic: 'Public tools',
    mcpPersonal: 'With a personal token (adds 4 personal tools and original full text)',
    restTitle: 'REST API',
    restBody: 'Works from anything that speaks HTTP. JSON responses, CORS enabled.',
    endpoints: 'Endpoints',
    endpointCols: ['Path', 'Description', 'Token'],
    endpointRows: [
      ['GET /api/v1/entries', 'Latest entries and search: category, source, q (2-100 chars), limit (1-50)', 'No'],
      ['GET /api/v1/entries/:id', 'One article: summary, Chinese translation, published brief; with a token also original full text and source paragraphs', 'Optional'],
      ['GET /api/v1/sources', 'Enabled sources', 'No'],
      ['GET /api/v1/periodicals/:cadence', 'Digest index: daily, weekly, monthly', 'No'],
      ['GET /api/v1/periodicals/:cadence/:periodKey', 'One digest issue; periodKey may be latest', 'No'],
      ['GET /api/v1/me', 'Account behind the token', 'Yes'],
      ['GET /api/v1/me/starred', 'My starred entries', 'Yes'],
      ['GET /api/v1/me/history', 'My read and viewed entries', 'Yes'],
      ['GET /api/v1/me/annotations', 'My highlights and notes', 'Yes'],
      ['GET /api/v1/me/assets?type=', 'My translations, briefs (including unpublished) or conversations', 'Yes'],
    ],
    mcpTools: 'MCP tools',
    mcpToolsBody: 'Public: namoo_latest, namoo_search, namoo_get_article, namoo_get_periodical, namoo_list_sources. With a token: namoo_my_starred, namoo_my_history, namoo_my_annotations, namoo_my_assets.',
    tokens: 'Personal tokens',
    tokensBody: 'Sign in, then create one under My space → Account security → API tokens. A token is shown once, is read-only, can be revoked at any time and stops working if the account is disabled. Tokens never work on the site\'s own session endpoints and carry no admin rights.',
    tokensLink: 'Create a token',
    tokensUsage: 'Send it as a header. The Skill reads the NAMOO_READER_TOKEN environment variable automatically:',
    limits: 'Pricing and rate limits',
    limitRows: [
      'Free: reading, the public API, the remote MCP server and personal tokens cost nothing. There are no paid plans.',
      'Anonymous: 60 requests per minute per IP across REST and MCP, of which 20 may be searches.',
      'With a token: 120 requests per minute per account (all of an account\'s tokens share it).',
      'Original full text: 1000 per account per day. After that, article details still return with content null and contentLimited true.',
      'Exceeding a limit returns 429 with a Retry-After header.',
    ],
    terms: 'Terms of use',
    termsRows: [
      'Personal, non-commercial and internal organizational use is free. Credit "Namoo Reader" and link to the article.',
      'Commercial products, paid services, client deliverables, proxies or resale, public mirrors, bulk redistribution, and training or powering external model products require prior authorization. Attribution alone is not authorization.',
      'Original articles belong to their authors and publishers. Cite translations, briefs and other AI content as attributed on the page.',
      'Limits and endpoints may change; we aim to keep /api/v1 fields stable. Abuse will be blocked.',
    ],
    termsContact: 'Request authorization or report a problem:',
    termsContactLink: 'contact us on GitHub Issues',
    resources: 'Resources',
  },
};

function codeBlock(id, text, label, language = 'bash') {
  return `<div class="code"><pre id="${id}"><code class="language-${language}">${escapeHtml(text)}</code></pre><button type="button" class="copy" data-copy="${id}">${escapeHtml(label)}</button></div>`;
}

function renderDeveloperPage({ lang = 'zh', siteUrl }) {
  const t = COPY[lang] || COPY.zh;
  const base = String(siteUrl || '').replace(/\/$/, '');
  const selfPath = lang === 'en' ? '/en/developers' : '/developers';
  const otherPath = lang === 'en' ? '/developers' : '/en/developers';
  const skillUrl = `${base}/skills/namoo-reader/SKILL.md`;
  const installClaude = `mkdir -p ~/.claude/skills/namoo-reader && curl -fsSL ${skillUrl} -o ~/.claude/skills/namoo-reader/SKILL.md`;
  const installAgents = `mkdir -p ~/.agents/skills/namoo-reader && curl -fsSL ${skillUrl} -o ~/.agents/skills/namoo-reader/SKILL.md`;
  const mcpPublic = `claude mcp add --transport http namoo ${base}/mcp`;
  const mcpPersonal = `claude mcp add --transport http namoo ${base}/mcp --header "Authorization: Bearer nmr_…"`;
  const restExample = `curl "${base}/api/v1/periodicals/daily/latest"\ncurl "${base}/api/v1/entries?q=agent&limit=5"`;
  const tokenUsage = `curl -H "Authorization: Bearer $NAMOO_READER_TOKEN" "${base}/api/v1/me/starred"`;
  const rows = t.endpointRows.map(row => `<tr><td><code>${escapeHtml(row[0])}</code></td><td>${escapeHtml(row[1])}</td><td>${escapeHtml(row[2])}</td></tr>`).join('');
  const list = items => `<ul>${items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
  return `<!doctype html>
<html lang="${t.htmlLang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(t.title)}</title>
<meta name="description" content="${escapeHtml(t.description)}" />
<link rel="canonical" href="${escapeHtml(base + selfPath)}" />
<link rel="alternate" hreflang="zh-CN" href="${escapeHtml(base)}/developers" />
<link rel="alternate" hreflang="en" href="${escapeHtml(base)}/en/developers" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
${discoveryLinkTags()}
<meta name="color-scheme" content="light dark" />
<style>
:root{--bg:#f7f7f6;--surface:#fff;--muted:#f2f2f1;--text:#171717;--text2:#4f4f4a;--text3:#696963;--line:#e5e5e3;--accent:#214a37;--on-accent:#fff;--focus:#2f5f9f}
@media (prefers-color-scheme:dark){:root{--bg:#0a0a0a;--surface:#141414;--muted:#181818;--text:#f4f4f5;--text2:#c7c7c7;--text3:#858585;--line:#2a2a2a;--accent:#6fbf95;--on-accent:#0a0a0a}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.7 -apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif}
a{color:var(--accent)}
a:focus-visible,button:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.wrap{max-width:920px;margin:0 auto;padding:24px 20px 64px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:28px}
.brand{display:flex;align-items:center;gap:10px;font-weight:720;color:var(--text);text-decoration:none}
.mark{width:28px;height:28px;border-radius:999px;background:var(--accent);color:var(--on-accent);display:grid;place-items:center;font-weight:800;font-size:15px}
.nav{display:flex;gap:16px;font-size:13px}
h1{font-size:clamp(26px,3vw,34px);line-height:1.22;margin:0 0 12px;font-weight:760}
h2{font-size:20px;margin:40px 0 12px;font-weight:760}
h3{font-size:15px;margin:0 0 6px;font-weight:720}
.lead{color:var(--text2);max-width:760px}
.grid{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px}
.card p{margin:0 0 10px;color:var(--text2);font-size:13.5px}
.label{font-size:12px;color:var(--text3);margin:10px 0 4px}
.code{position:relative;margin:0 0 8px}
pre{margin:0;background:var(--muted);border:1px solid var(--line);border-radius:8px;padding:10px 64px 10px 12px;overflow-x:auto;font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.copy{position:absolute;top:6px;right:6px;min-height:28px;padding:3px 10px;border-radius:6px;border:1px solid var(--line);background:var(--surface);color:var(--text);font:600 12px/1 inherit;cursor:pointer}
.copy.done{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}
table{width:100%;border-collapse:collapse;background:var(--surface);border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:13.5px}
th,td{text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--text3);font-weight:600;font-size:12px}
td:last-child,th:last-child{white-space:nowrap}
tr:last-child td{border-bottom:0}
td code,p code{font:12.5px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
ul{padding-left:20px;color:var(--text2)}
.table-wrap{overflow-x:auto}
@media (prefers-reduced-motion:no-preference){.copy{transition:background .15s,color .15s}}
</style>
</head>
<body>
<div class="wrap">
<header class="top">
<a class="brand" href="/"><span class="mark" aria-hidden="true">N</span><span>Namoo Reader</span></a>
<nav class="nav"><a href="${otherPath}" hreflang="${lang === 'en' ? 'zh-CN' : 'en'}">${escapeHtml(t.switchLabel)}</a><a href="/">${escapeHtml(t.back)}</a></nav>
</header>
<main>
<h1>${escapeHtml(t.heading)}</h1>
<p class="lead">${escapeHtml(t.lead)}</p>

<h2 id="quick-start">${escapeHtml(t.quickStart)}</h2>
<div class="grid">
<section class="card" id="skill">
<h3>${escapeHtml(t.skillTitle)}</h3>
<p>${escapeHtml(t.skillBody)}</p>
<div class="label">${escapeHtml(t.skillClaude)}</div>
${codeBlock('skill-claude', installClaude, t.copy)}
<div class="label">${escapeHtml(t.skillAgents)}</div>
${codeBlock('skill-agents', installAgents, t.copy)}
<div class="label">${escapeHtml(t.skillPrompt)}</div>
${codeBlock('skill-prompt', t.skillPromptText(base), t.copy, 'text')}
</section>
<section class="card" id="mcp">
<h3>${escapeHtml(t.mcpTitle)}</h3>
<p>${escapeHtml(t.mcpBody)}</p>
<div class="label">URL</div>
${codeBlock('mcp-url', `${base}/mcp`, t.copy, 'text')}
<div class="label">${escapeHtml(t.mcpPublic)}</div>
${codeBlock('mcp-public', mcpPublic, t.copy)}
<div class="label">${escapeHtml(t.mcpPersonal)}</div>
${codeBlock('mcp-personal', mcpPersonal, t.copy)}
</section>
<section class="card" id="rest">
<h3>${escapeHtml(t.restTitle)}</h3>
<p>${escapeHtml(t.restBody)}</p>
${codeBlock('rest-example', restExample, t.copy)}
<p><a href="/openapi.json">OpenAPI 3.1</a></p>
</section>
</div>

<h2 id="endpoints">${escapeHtml(t.endpoints)}</h2>
<div class="table-wrap"><table>
<thead><tr>${t.endpointCols.map(col => `<th>${escapeHtml(col)}</th>`).join('')}</tr></thead>
<tbody>${rows}</tbody>
</table></div>

<h2 id="mcp-tools">${escapeHtml(t.mcpTools)}</h2>
<p>${escapeHtml(t.mcpToolsBody)}</p>

<h2 id="tokens">${escapeHtml(t.tokens)}</h2>
<p>${escapeHtml(t.tokensBody)} <a href="/me?tab=security">${escapeHtml(t.tokensLink)}</a></p>
<p>${escapeHtml(t.tokensUsage)}</p>
${codeBlock('token-usage', tokenUsage, t.copy)}

<h2 id="limits">${escapeHtml(t.limits)}</h2>
${list(t.limitRows)}

<h2 id="terms">${escapeHtml(t.terms)}</h2>
${list(t.termsRows)}
<p>${escapeHtml(t.termsContact)} <a href="${TERMS_ISSUES_URL}" rel="noopener">${escapeHtml(t.termsContactLink)}</a></p>

<h2 id="resources">${escapeHtml(t.resources)}</h2>
<ul>
<li><a href="/openapi.json">/openapi.json</a></li>
<li><a href="/skills/namoo-reader/SKILL.md">/skills/namoo-reader/SKILL.md</a></li>
<li><a href="/llms.txt">/llms.txt</a></li>
<li><a href="/.well-known/ai-catalog.json">/.well-known/ai-catalog.json</a></li>
<li><a href="/mcp/server-card">/mcp/server-card</a></li>
<li><a href="${REPO_URL}" rel="noopener">GitHub</a></li>
</ul>
</main>
</div>
<script>
document.addEventListener('click', function (event) {
  var button = event.target.closest('button[data-copy]');
  if (!button) return;
  var source = document.getElementById(button.getAttribute('data-copy'));
  if (!source || !navigator.clipboard) return;
  navigator.clipboard.writeText(source.textContent).then(function () {
    var label = button.getAttribute('data-label') || button.textContent;
    button.setAttribute('data-label', label);
    button.textContent = ${JSON.stringify(t.copied)};
    button.classList.add('done');
    setTimeout(function () { button.textContent = label; button.classList.remove('done'); }, 1600);
  });
});
</script>
</body>
</html>`;
}

module.exports = { renderDeveloperPage, TERMS_ISSUES_URL };
