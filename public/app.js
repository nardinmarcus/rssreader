/* Namoo Reader front-end */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// localStorage throws SecurityError inside sandboxed iframes — fall back to in-memory
const storage = (() => {
  try {
    const t = window.localStorage;
    t.getItem('__probe__');
    return t;
  } catch {
    const m = new Map();
    return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  }
})();

function readJson(key, fallback) {
  try { return JSON.parse(storage.getItem(key) || fallback); } catch { return JSON.parse(fallback); }
}

function readStoredNumber(key) {
  const n = parseInt(storage.getItem(key) || '', 10);
  return Number.isFinite(n) ? n : 0;
}

const CATEGORY_LABELS = { article: '文章', news: '资讯', podcast: '播客' };
const THEME_MODES = ['system', 'light', 'dark'];
const THEME_MODE_LABELS = { system: '跟随系统', light: '浅色', dark: '深色' };
const THEME_MODE_ICONS = { system: 'monitor', light: 'sun', dark: 'moon' };
const THEME_STORAGE_KEY = 'fr_theme_mode';
const themePreferenceMedia = typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;
let themeMode = 'system';
const READER_TABS = ['original', 'translation', 'onepage', 'rewrite'];
const DEFAULT_READER_OPEN_TAB = 'original';
const READER_OPEN_TABS = ['original', 'rewrite'];
const ASSET_FILTER_TYPES = ['translation', 'rewrite', 'onepage', 'annotations', 'comments', 'chat'];
const PROFILE_TAB_TYPES = [...ASSET_FILTER_TYPES, 'likes'];
const DASHBOARD_TABS = ['profile', 'reading', 'contributions', 'security', 'overview', 'users', 'moderation', 'sources', 'site-ai'];
const ADMIN_DASHBOARD_TABS = ['overview', 'moderation', 'sources', 'users', 'site-ai'];
const DEFAULT_ADMIN_TAB = 'overview';
const ADMIN_SECTIONS = {
  overview: { title: '概览', subtitle: '站点运行状态和需要你处理的事。' },
  moderation: { title: '审核', subtitle: '投稿在批准前不会访问目标地址；账号治理在“用户”里。' },
  sources: { title: '订阅源', subtitle: '内置源可调整启用、优先级和排序；自定义源可新增、编辑和归档。' },
  users: { title: '用户', subtitle: '查看注册账号、登录状态和投稿影响，并执行可审计的账号治理。' },
  'site-ai': { title: '站点 AI', subtitle: '由站点付费，对所有读者生效。读者自带的 Key 在各自的“我的 AI”里，不受这里影响。' },
};
const ASSET_FOCUS_LABELS = { translation: '中文翻译', rewrite: '创作草稿', onepage: '速览', annotations: '划线点评', comments: '人工点评', chat: '文章对话' };
const ANNOTATION_SURFACE_LABELS = { original: '原文', rewrite: '创作草稿', translation: '中文翻译' };
const ANNOTATION_SURFACES = Object.keys(ANNOTATION_SURFACE_LABELS);
const ANNOTATION_DRAFT_HIGHLIGHT_NAME = 'annotation-draft';
const ENTRY_PANE_MIN_WIDTH = 260;
const ENTRY_PANE_MAX_WIDTH = 620;
const CONTEXT_PANE_MIN_WIDTH = 260;
const CONTEXT_PANE_MAX_WIDTH = 620;
const READER_PANE_MIN_WIDTH = 700;
const ENTRY_PAGE_SIZE = 100;
const ENTRY_MAX_LIMIT = 400;
const SOURCE_HISTORY_PAGE_SIZE = 50;
const categoryEntryCache = new Map();
let entryListRequestSequence = 0;
const SOURCE_REFRESH_HINT_COOLDOWN_MS = 5 * 60 * 1000;
const COMMENT_TEMPLATES = {
  insight: '观点：',
  question: '疑问：',
  action: '行动：',
  quote: '引用：',
  source: '资料：',
};
const COMMENT_TEMPLATE_LABELS = {
  insight: '观点',
  question: '疑问',
  action: '行动',
  quote: '引用',
  source: '资料',
};
const COMMENT_SORTS = ['helpful', 'latest'];
const DEFAULT_REWRITE_MODEL = 'deepseek-v4-flash';
const SITE_AI_PROFILE_ID = 'site-default';
const READER_PREF_DEFAULTS = {
  fontSize: 16.5,
  lineHeight: 1.88,
  measure: 70,
  font: 'default',
};
const READER_FONTS = {
  default: '默认混排',
  pingfang: '苹方黑体',
  song: '宋体',
  kai: '楷体',
  serif: '衬线',
  mono: '等宽',
  hei: '系统黑体',
};
const AI_READING_TASKS = [
  {
    group: '理解',
    items: [
      ['总结要点', '用 5 条 bullet 总结这篇文章最值得关注的观点。'],
      ['结构拆解', '把这篇文章的论证结构拆成：问题、证据、结论、隐含假设。'],
    ],
  },
  {
    group: '核查',
    items: [
      ['事实清单', '把文章里的关键事实、数据、案例列出来，并逐条说明它们分别证明了什么。'],
      ['待验证点', '这篇文章有哪些值得怀疑或需要验证的地方？按重要性排序。'],
    ],
  },
  {
    group: '反驳',
    items: [
      ['反方观点', '站在反方立场，指出这篇文章最可能被挑战的 5 个点。'],
      ['前提测试', '这篇文章的论证依赖哪些前提？哪些前提一旦不成立，结论就会变弱？'],
    ],
  },
  {
    group: '行动',
    items: [
      ['行动建议', '如果我是 AI 产品创作者，读完这篇文章下一步可以做什么？'],
      ['产品机会', '这篇文章里有哪些可以变成产品、工具或自动化流程的机会？'],
    ],
  },
  {
    group: '写作',
    items: [
      ['分享文案', '帮我写一段适合发到 X / 即刻的中文分享文案，短一点但有观点。'],
      ['选题角度', '如果大月 Namoo 要基于这篇文章创作，最值得深入的切入角度有哪些？给 3 个，并标出需要本人判断的部分。'],
    ],
  },
  {
    group: '延伸',
    items: [
      ['延伸阅读', '基于这篇文章，给我 5 个值得继续追问或延伸阅读的方向。'],
      ['关联概念', '列出这篇文章背后的关键概念、人物、产品或论文，并说明为什么相关。'],
    ],
  },
];
const DEFAULT_AGENT_PROMPTS = AI_READING_TASKS
  .flatMap(group => group.items.map(([label, prompt]) => ({ label, prompt })))
  .slice(0, 8);
const AGENT_PROMPT_LIMIT = 24;
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const LUCIDE_DEFAULT_ATTRS = {
  xmlns: 'http://www.w3.org/2000/svg',
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  focusable: 'false',
  'aria-hidden': 'true',
};
const ICON_FALLBACK_GLYPHS = {
  'view-all': '▦',
  'view-article': '▤',
  'view-news': '▤',
  'view-podcast': '◉',
  'view-starred': '★',
  'view-periodicals': '▥',
  'forward': '↗',
  'panel-left': '◧',
  'panel-right': '◨',
  'panel-left-close': '‹',
  'tool-sidebar-close': '‹',
  'tool-sidebar-open': '›',
  'panel-left-open': '›',
  'panel-right-close': '›',
  'panel-right-open': '‹',
  'arrow-left': '←',
  'arrow-right': '→',
  check: '✓',
  monitor: '▣',
  moon: '◐',
  sun: '☼',
  x: '×',
};
const AI_PROVIDER_BRAND = {
  deepseek: { abbr: 'D', color: '#4d6bfe' },
  openrouter: { abbr: 'OR', color: '#4f46e5' },
  openai: { abbr: 'O', color: '#0d0d0d' },
  anthropic: { abbr: 'C', color: '#d97757' },
  grok: { abbr: 'G', color: '#111827' },
  groq: { abbr: 'G', color: '#f55036' },
  together: { abbr: 'T', color: '#0f6fff' },
  moonshot: { abbr: 'K', color: '#5b5bd6' },
  zhipu: { abbr: '智', color: '#3859ff' },
  qwen: { abbr: '百', color: '#ff6a00' },
  siliconflow: { abbr: '硅', color: '#6e56cf' },
  doubao: { abbr: '火', color: '#f53f3f' },
  aihubmix: { abbr: 'A', color: '#0ea5e9' },
  workers_ai: { abbr: 'CF', color: '#f6821f' },
  custom: { abbr: 'O', color: '#64748b' },
};
const AI_PROVIDER_PRESETS = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    providerType: 'openai_compatible',
    category: '国内大模型',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: DEFAULT_REWRITE_MODEL,
    apiKeyUrl: 'https://platform.deepseek.com/api_keys',
    description: 'DeepSeek 官方接口',
    recommended: true,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    providerType: 'openai_compatible',
    category: '海外聚合',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4',
    apiKeyUrl: 'https://openrouter.ai/settings/keys',
    description: '多模型聚合平台，模型最全',
    recommended: true,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    providerType: 'openai_compatible',
    category: '海外大模型',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    apiKeyUrl: 'https://platform.openai.com/api-keys',
    description: 'OpenAI 官方接口',
  },
  {
    id: 'anthropic',
    name: 'Anthropic / Claude',
    providerType: 'anthropic_compatible',
    category: '海外大模型',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-6',
    apiKeyUrl: 'https://console.anthropic.com/settings/keys',
    description: 'Anthropic 官方 Messages 接口，会自动使用 /v1/messages。',
    recommended: true,
  },
  {
    id: 'grok',
    name: 'xAI Grok',
    providerType: 'openai_compatible',
    category: '海外大模型',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-4-0709',
    apiKeyUrl: 'https://console.x.ai/team/api-keys',
    description: 'xAI 官方 Grok',
  },
  {
    id: 'groq',
    name: 'Groq',
    providerType: 'openai_compatible',
    category: '海外聚合',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    apiKeyUrl: 'https://console.groq.com/keys',
    description: '高吞吐低延迟',
  },
  {
    id: 'together',
    name: 'Together',
    providerType: 'openai_compatible',
    category: '海外聚合',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'deepseek-ai/DeepSeek-R1-0528',
    apiKeyUrl: 'https://api.together.ai/settings/api-keys',
    description: '开源模型聚合',
  },
  {
    id: 'moonshot',
    name: 'Kimi (Moonshot)',
    providerType: 'openai_compatible',
    category: '国内大模型',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    apiKeyUrl: 'https://platform.moonshot.cn/console/api-keys',
    description: '月之暗面 Kimi',
  },
  {
    id: 'zhipu',
    name: '智谱',
    providerType: 'openai_compatible',
    category: '国内大模型',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus',
    apiKeyUrl: 'https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys',
    description: '智谱 GLM 系列',
  },
  {
    id: 'qwen',
    name: '阿里百炼',
    providerType: 'openai_compatible',
    category: '国内大模型',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-max',
    apiKeyUrl: 'https://bailian.console.aliyun.com/?tab=model#/api-key',
    description: '通义千问',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    providerType: 'openai_compatible',
    category: '国内聚合',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    apiKeyUrl: 'https://cloud.siliconflow.cn/account/ak',
    description: '国产聚合平台',
    recommended: true,
  },
  {
    id: 'doubao',
    name: '火山方舟',
    providerType: 'openai_compatible',
    category: '国内大模型',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'ep-20250616135538-zdz4b',
    apiKeyUrl: 'https://www.volcengine.com/experience/ark',
    description: '豆包 / 火山引擎',
  },
  {
    id: 'aihubmix',
    name: 'AiHubMix',
    providerType: 'openai_compatible',
    category: '国内聚合',
    baseUrl: 'https://aihubmix.com/v1',
    defaultModel: 'claude-sonnet-4-20250514',
    apiKeyUrl: 'https://aihubmix.com/token',
    description: '国内聚合平台',
  },
  {
    id: 'workers_ai',
    name: 'Cloudflare Workers AI',
    providerType: 'openai_compatible',
    category: '海外大模型',
    baseUrl: 'https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1',
    defaultModel: '@cf/meta/llama-3.1-8b-instruct',
    apiKeyUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    description: 'Cloudflare 官方 Workers AI，Base URL 里的 <ACCOUNT_ID> 需替换为你的账号 ID。',
  },
];
const AI_PROVIDER_MAP = Object.fromEntries(AI_PROVIDER_PRESETS.map(preset => [preset.id, preset]));
const DEFAULT_AI_PRESET_ID = 'deepseek';

function createId(prefix) {
  const random = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `${prefix}-${Date.now()}-${random}`;
}

function attrHtml(attrs = {}) {
  return Object.entries(attrs)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([name, value]) => ` ${name}="${escapeHtml(value === true ? name : value)}"`)
    .join('');
}

function lucideNodeHtml(node) {
  if (!Array.isArray(node) || !node.length) return '';
  const [tag, attrs = {}, children = []] = node;
  const childHtml = Array.isArray(children) ? children.map(lucideNodeHtml).join('') : '';
  return `<${tag}${attrHtml(attrs)}>${childHtml}</${tag}>`;
}

function lucideIcon(name, { className = 'app-icon', title = '', attrs = {} } = {}) {
  const nodes = window.QM_LUCIDE_ICONS && window.QM_LUCIDE_ICONS[name];
  if (!nodes) return '';
  const svgAttrs = { ...LUCIDE_DEFAULT_ATTRS, class: className, ...attrs };
  const titleHtml = title ? `<title>${escapeHtml(title)}</title>` : '';
  return `<svg${attrHtml(svgAttrs)}>${titleHtml}${nodes.map(lucideNodeHtml).join('')}</svg>`;
}

function fallbackIcon(name, { className = 'app-icon' } = {}) {
  const glyph = ICON_FALLBACK_GLYPHS[name] || '·';
  return `<span class="${escapeHtml(`${className} app-icon-fallback`)}" aria-hidden="true">${escapeHtml(glyph)}</span>`;
}

function iconMarkup(name, options = {}) {
  return lucideIcon(name, options) || fallbackIcon(name, options);
}

function iconButtonLabel(icon, label = '', { className = 'app-icon', labelClass = 'button-label' } = {}) {
  return `${iconMarkup(icon, { className })}${label ? `<span class="${labelClass}">${escapeHtml(label)}</span>` : ''}`;
}

function iconSlotFor(el) {
  if (!el) return null;
  if (el.matches && el.matches('[data-qm-icon]')) return el;
  return el.querySelector ? el.querySelector('[data-qm-icon]') : null;
}

function setElementIcon(el, icon, options = {}) {
  if (!el) return;
  const slot = iconSlotFor(el);
  const html = iconMarkup(icon, options);
  if (slot) {
    slot.dataset.qmIcon = icon;
    if (options.className) slot.dataset.qmIconClass = options.className;
    slot.innerHTML = html;
    return;
  }
  el.innerHTML = html;
}

function setButtonIconLabel(el, icon, label, options = {}) {
  if (!el) return;
  el.innerHTML = iconButtonLabel(icon, label, options);
}

function hydrateLucideIcons(root = document) {
  root.querySelectorAll('[data-qm-icon]').forEach(slot => {
    const icon = slot.dataset.qmIcon;
    const className = slot.dataset.qmIconClass || 'app-icon';
    slot.innerHTML = iconMarkup(icon, { className });
  });
}

function normalizeThemeMode(mode) {
  return THEME_MODES.includes(mode) ? mode : 'system';
}

function storedThemeMode() {
  const savedMode = storage.getItem(THEME_STORAGE_KEY);
  if (THEME_MODES.includes(savedMode)) return savedMode;
  const legacyTheme = storage.getItem('fr_theme');
  return legacyTheme === 'light' || legacyTheme === 'dark' ? legacyTheme : 'system';
}

function resolvedTheme(mode) {
  if (mode !== 'system') return mode;
  return themePreferenceMedia?.matches ? 'dark' : 'light';
}

function updateThemeControl() {
  const toggle = $('#theme-toggle');
  if (toggle) {
    setElementIcon(toggle, THEME_MODE_ICONS[themeMode]);
    toggle.title = `主题：${THEME_MODE_LABELS[themeMode]}`;
    toggle.setAttribute('aria-label', toggle.title);
  }
  $$('.theme-option[data-theme-mode]').forEach(option => {
    const selected = option.dataset.themeMode === themeMode;
    option.setAttribute('aria-checked', selected ? 'true' : 'false');
    option.tabIndex = selected ? 0 : -1;
  });
}

function themeColorForTheme(theme) {
  return theme === 'dark' ? '#0a0a0a' : '#f7f7f6';
}

function syncThemeColor(theme = document.documentElement.dataset.theme) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  meta.content = themeColorForTheme(theme === 'dark' ? 'dark' : 'light');
}

function applyThemeMode(mode, { persist = true } = {}) {
  themeMode = normalizeThemeMode(mode);
  const theme = resolvedTheme(themeMode);
  document.documentElement.dataset.themeMode = themeMode;
  document.documentElement.dataset.theme = theme;
  document.body.dataset.themeMode = themeMode;
  document.body.dataset.theme = theme;
  syncThemeColor(theme);
  if (persist) {
    storage.setItem(THEME_STORAGE_KEY, themeMode);
    storage.removeItem('fr_theme');
  }
  updateThemeControl();
}

/* ---------- PWA shell (ADR-0001) ---------- */
let deferredInstallPrompt = null;
let shellUpdateRegistration = null;

function shouldRegisterServiceWorker() {
  if (!('serviceWorker' in navigator)) return false;
  if (!window.isSecureContext) return false;
  const host = String(location.hostname || '').toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return false;
  if (host.endsWith('.local')) return false;
  return true;
}

function offlineListEmptyHtml() {
  return '<div class="list-empty" role="status">需要连接网络</div>';
}

function listLoadingHtml() {
  const row = '<div class="list-skeleton-row"><span class="list-skeleton-line is-meta"></span><span class="list-skeleton-line is-title"></span><span class="list-skeleton-line is-summary"></span></div>';
  return `<p class="list-loading-label" role="status">正在加载订阅内容…</p><div class="list-skeleton" aria-hidden="true">${row.repeat(5)}</div>`;
}

function listLoadErrorHtml() {
  if (typeof navigator.onLine === 'boolean' && !navigator.onLine) return '需要连接网络';
  return `数据加载失败：${escapeHtml(state.contentLoadError)}<br/><button class="ghost-btn list-reload-btn" type="button" onclick="location.reload()">重新加载</button>`;
}

function markInitialLoadFailed(error) {
  if (state.entriesLoadState === 'loading') state.entriesLoadState = 'error';
  if (state.sourcesLoadState === 'loading') state.sourcesLoadState = 'error';
  state.contentLoadError = error && error.message || '';
  renderSidebar();
}

function setNetworkBannerVisible(offline) {
  const banner = $('#network-banner');
  if (!banner) return;
  banner.classList.toggle('hidden', !offline);
}

function setInstallButtonVisible(visible) {
  const btn = $('#pwa-install-btn');
  if (!btn) return;
  btn.classList.toggle('hidden', !visible);
  if (visible) hydrateLucideIcons(btn.parentElement || btn);
}

function setShellUpdateBannerVisible(visible) {
  const banner = $('#shell-update-banner');
  if (!banner) return;
  banner.classList.toggle('hidden', !visible);
}

function showShellUpdatePrompt(registration) {
  shellUpdateRegistration = registration || shellUpdateRegistration;
  if (!shellUpdateRegistration?.waiting) return;
  setShellUpdateBannerVisible(true);
}

async function applyShellUpdate() {
  const waiting = shellUpdateRegistration?.waiting;
  if (!waiting) {
    setShellUpdateBannerVisible(false);
    return;
  }
  const reloadOnce = () => {
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, { once: true });
  waiting.postMessage('SKIP_WAITING');
}

async function promptPwaInstall() {
  if (!deferredInstallPrompt) {
    setInstallButtonVisible(false);
    return;
  }
  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;
  setInstallButtonVisible(false);
  try {
    await promptEvent.prompt();
    await promptEvent.userChoice;
  } catch {
    // Browser may reject if prompt is no longer valid.
  }
}

function setupPwaInstallAffordance() {
  const btn = $('#pwa-install-btn');
  if (btn) btn.addEventListener('click', () => { promptPwaInstall(); });
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    setInstallButtonVisible(true);
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    setInstallButtonVisible(false);
  });
}

function setupShellUpdatePrompt() {
  $('#shell-update-action')?.addEventListener('click', () => { applyShellUpdate(); });
  $('#shell-update-dismiss')?.addEventListener('click', () => {
    setShellUpdateBannerVisible(false);
  });
}

function setupNetworkStatus() {
  const sync = () => {
    const offline = typeof navigator.onLine === 'boolean' ? !navigator.onLine : false;
    setNetworkBannerVisible(offline);
  };
  window.addEventListener('online', () => {
    setNetworkBannerVisible(false);
    toast('网络已恢复');
  });
  window.addEventListener('offline', () => {
    setNetworkBannerVisible(true);
    toast('需要连接网络', 4000);
  });
  sync();
}

async function registerServiceWorker() {
  if (!shouldRegisterServiceWorker()) return null;
  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    if (registration.waiting && navigator.serviceWorker.controller) {
      showShellUpdatePrompt(registration);
    }
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          showShellUpdatePrompt(registration);
        }
      });
    });
    return registration;
  } catch (error) {
    console.warn('Service worker registration failed:', error);
    return null;
  }
}

function setThemeMenuOpen(open, { focusCurrent = false, restoreFocus = false } = {}) {
  const toggle = $('#theme-toggle');
  const menu = $('#theme-menu');
  if (!toggle || !menu) return;
  const nextOpen = Boolean(open);
  menu.classList.toggle('hidden', !nextOpen);
  toggle.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
  if (nextOpen && focusCurrent) {
    menu.querySelector(`[data-theme-mode="${themeMode}"]`)?.focus();
  } else if (!nextOpen && restoreFocus) {
    toggle.focus();
  }
}

function normalizeBaseUrl(input) {
  return String(input || '').trim().replace(/\/+$/, '');
}

function normalizeReaderTab(tab) {
  return READER_TABS.includes(tab) ? tab : 'original';
}

function normalizeDefaultReaderTab(tab) {
  return READER_OPEN_TABS.includes(tab) ? tab : DEFAULT_READER_OPEN_TAB;
}

function currentDefaultReaderTab() {
  return normalizeDefaultReaderTab((state.me && state.me.defaultReaderTab) || state.defaultReaderTab);
}

function normalizeReaderOpenTab(tab) {
  return tab === undefined || tab === null || tab === ''
    ? currentDefaultReaderTab()
    : normalizeReaderTab(tab);
}

function setCurrentUser(user, { resetProfileDraft = true } = {}) {
  state.me = user || null;
  state.defaultReaderTab = normalizeDefaultReaderTab(state.me && state.me.defaultReaderTab);
  if (resetProfileDraft) state.profileDefaultReaderTabDraft = state.defaultReaderTab;
}

function activeSourceForEntry(entry = state.activeEntry) {
  return entry ? sourceById(entry.sourceId) : null;
}

function isPaperEntry(entry = state.activeEntry) {
  const source = activeSourceForEntry(entry);
  return Boolean(entry && (entry.sourceId === 'huggingface' || source?.contentKind === 'paper'));
}

function rewriteUiCopy(entry = state.activeEntry) {
  if (isPaperEntry(entry)) {
    return {
      tab: '草稿',
      section: '论文创作草稿',
      asset: '论文创作草稿',
      action: '生成草稿',
      generating: '生成中…',
      stale: '更新草稿',
      redo: '重新生成',
      empty: '这篇论文还没有 Namoo 创作草稿。',
      copyTitle: '复制论文创作草稿',
      copied: '论文创作草稿已复制',
      generateTitle: '生成 Namoo 论文创作草稿',
      updateTitle: '更新 Namoo 论文创作草稿',
      redoTitle: '重新生成 Namoo 论文创作草稿',
      saved: '论文创作草稿已保存',
      cached: '已显示缓存草稿',
      fetched: '已获取论文页面并保存创作草稿',
      failedPrefix: '草稿生成失败: ',
    };
  }
  return {
    tab: '草稿',
    section: 'Namoo 创作草稿',
    asset: '创作草稿',
    action: '生成草稿',
    generating: '生成中…',
    stale: '更新草稿',
    redo: '重新生成',
    empty: '这篇文章还没有 Namoo 创作草稿。',
    copyTitle: '复制 Namoo 创作草稿',
    copied: '创作草稿已复制',
    generateTitle: '生成 Namoo 创作草稿',
    updateTitle: '更新 Namoo 创作草稿',
    redoTitle: '重新生成 Namoo 创作草稿',
    saved: '创作草稿已保存',
    cached: '已显示缓存草稿',
    fetched: '已获取原文并保存创作草稿',
    failedPrefix: '草稿生成失败: ',
  };
}

function updateRewriteUiLabels(entry = state.activeEntry) {
  const copy = rewriteUiCopy(entry);
  const tab = $('.reader-tab[data-tab="rewrite"]');
  if (tab) {
    const tabLabel = tab.querySelector ? tab.querySelector('.reader-tab-label') : null;
    if (tabLabel) tabLabel.textContent = copy.tab;
    else tab.textContent = copy.tab;
  }
  const section = $('#rewrite-section-label');
  if (section) section.textContent = copy.section;
  const emptyText = $('#rewrite-empty p');
  if (emptyText) emptyText.textContent = copy.empty;
  const copyBtn = $('#rewrite-copy');
  if (copyBtn) {
    copyBtn.title = copy.copyTitle;
    copyBtn.setAttribute('aria-label', copy.copyTitle);
  }
}

function clampTemperature(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0.7;
  return Math.max(0, Math.min(2, n));
}

function clampMaxTokens(value) {
  const digits = String(value || '').replace(/[^\d]/g, '');
  const n = Number(digits || 2000);
  if (!Number.isFinite(n) || n <= 0) return 2000;
  return Math.max(1, Math.min(32768, Math.floor(n)));
}

function maskApiKey(value) {
  const key = String(value || '').trim();
  if (!key) return '';
  if (key.length <= 10) return `${key.slice(0, 2)}...${key.slice(-2)}`;
  return `${key.slice(0, 6)}...${key.slice(-4)}`;
}

function presetById(id) {
  return AI_PROVIDER_MAP[id] || AI_PROVIDER_MAP[DEFAULT_AI_PRESET_ID];
}

function createProfileFromPreset(presetId = DEFAULT_AI_PRESET_ID, overrides = {}) {
  const preset = presetById(presetId);
  const now = Date.now();
  return {
    id: createId('ai'),
    name: preset.name,
    provider: preset.id,
    providerName: preset.name,
    providerType: preset.providerType,
    providerCategory: preset.category,
    apiKeyUrl: preset.apiKeyUrl || '',
    baseUrl: preset.baseUrl,
    model: preset.defaultModel,
    temperature: 0.7,
    maxTokens: 2000,
    apiKey: '',
    isDefault: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createCustomProfile(overrides = {}) {
  const now = Date.now();
  return {
    id: createId('ai'),
    name: '自定义模型',
    provider: 'custom',
    providerName: '自定义',
    providerType: 'openai_compatible',
    providerCategory: '',
    apiKeyUrl: '',
    baseUrl: '',
    model: '',
    temperature: 0.7,
    maxTokens: 2000,
    apiKey: '',
    isDefault: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function normalizeProfile(raw, index = 0) {
  const provider = String(raw && raw.provider || DEFAULT_AI_PRESET_ID).trim() || DEFAULT_AI_PRESET_ID;
  const preset = AI_PROVIDER_MAP[provider];
  const hasDefaultFlag = raw && (Object.prototype.hasOwnProperty.call(raw, 'isDefault') || Object.prototype.hasOwnProperty.call(raw, 'is_default'));
  return {
    id: String(raw && raw.id || createId('ai')),
    name: String(raw && raw.name || (preset ? preset.name : '自定义模型')).trim(),
    provider,
    providerName: String(raw && (raw.providerName || raw.provider_name) || (preset ? preset.name : provider)).trim(),
    providerType: String(raw && (raw.providerType || raw.provider_type) || (preset ? preset.providerType : 'openai_compatible')).trim(),
    providerCategory: String(raw && (raw.providerCategory || raw.provider_category) || (preset ? preset.category : '')).trim(),
    apiKeyUrl: String(raw && (raw.apiKeyUrl || raw.api_key_url) || (preset ? preset.apiKeyUrl || '' : '')).trim(),
    baseUrl: normalizeBaseUrl(raw && (raw.baseUrl || raw.base_url) || (preset ? preset.baseUrl : '')),
    model: String(raw && raw.model || (preset ? preset.defaultModel : '')).trim(),
    temperature: clampTemperature(raw && raw.temperature),
    maxTokens: clampMaxTokens(raw && (raw.maxTokens || raw.max_tokens)),
    apiKey: String(raw && (raw.apiKey || raw.api_key) || '').trim(),
    isDefault: hasDefaultFlag ? Boolean(raw.isDefault || raw.is_default) : index === 0,
    createdAt: Number(raw && raw.createdAt) || Date.now(),
    updatedAt: Number(raw && raw.updatedAt) || Date.now(),
    ...(raw && (raw.origin === 'seed' || raw.origin === 'user') ? { origin: raw.origin } : {}),
  };
}

function normalizeHistory(raw) {
  const items = Array.isArray(raw) ? raw : [];
  const map = new Map();
  for (const item of items) {
    const entryId = String((item && (item.entryId || item.id)) || item || '').trim();
    if (!entryId) continue;
    const viewedAt = Number(item && (item.viewedAt || item.at)) || Date.now();
    map.set(entryId, viewedAt);
  }
  return new Map([...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 1000));
}

function historyEntriesForStorage(map) {
  return [...(map || new Map()).entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 1000)
    .map(([entryId, viewedAt]) => ({ entryId, viewedAt }));
}

const state = {
  sources: [],
  entries: [],
  sourcesLoadState: 'loading',
  entriesLoadState: 'loading',
  contentLoadError: '',
  contributors: [],
  entryLimit: ENTRY_PAGE_SIZE,
  sourceHistory: {
    sourceId: '',
    nextCursor: null,
    hasMore: false,
    loading: false,
    error: '',
  },
  view: 'all',            // all | starred | history | assets | contributors
  listSort: 'latest',     // latest | hot
  unreadOnly: false,
  unreadScope: null,      // { all|article|news|podcast: entry ids on each tab's first page }
  pendingUnreadScope: null,
  filterSource: null,
  filterCategory: null,
  assetFilter: null,
  assetSort: 'latest',
  contributorSort: 'latest',
  homeTab: storage.getItem('qm_home_tab') === 'assets' ? 'assets' : 'entries',
  q: '',
  refreshing: false,
  scopeReloading: false,
  refreshProgress: { done: 0, total: 0 },
  sourceManageFilters: { query: '', label: '', priority: '', enabled: 'all', status: 'all' },
  sourceRefreshStatusTimer: null,
  autoRewrite: { running: false, last: null },
  activeEntry: null,
  guestRead: new Set(readJson('fr_read', '[]')),
  guestStarred: new Set(readJson('fr_starred', '[]')),
  guestHistory: normalizeHistory(readJson('qm_history', '[]')),
  read: new Set(readJson('fr_read', '[]')),
  starred: new Set(readJson('fr_starred', '[]')),
  history: normalizeHistory(readJson('qm_history', '[]')),
  agentMessages: [],
  comments: [],
  annotations: [],
  annotationDraft: null,
  annotationBusy: false,
  activeAnnotationId: '',
  annotationFilter: storage.getItem('qm_annotation_filter') || 'all',
  annotationOnlyDiscussed: storage.getItem('qm_annotation_only_discussed') === '1',
  pendingAnnotationId: '',
  agentContext: null,
  contextPanel: 'agent',
  myTranslations: [],
  myRewrites: [],
  myOnepages: [],
  myAnnotations: [],
  myComments: [],
  myChatMessages: [],
  notifications: [],
  profileLinksDraft: [],
  profileAvatarDraft: '',
  dashboardTab: normalizeDashboardTab(storage.getItem('qm_dashboard_tab')),
  moderationRequests: [],
  moderationLoaded: false,
  moderationLoading: false,
  siteAiAdmin: null,
  siteAiAdminLoading: false,
  siteAiEditingProviderId: '',
  siteAiDraft: null,
  adminOverview: null,
  adminOverviewLoading: false,
  adminOverviewLoadedAt: 0,
  moderationActionErrors: {},
  userManagement: {
    users: [],
    summary: { total: 0, active: 0, disabled: 0, admins: 0 },
    pagination: { page: 1, limit: 50, filteredTotal: 0, pageCount: 1 },
    q: '',
    status: 'all',
    role: 'all',
    sort: 'created_desc',
    page: 1,
    userId: '',
    detail: null,
    loading: false,
    detailLoading: false,
    loaded: false,
    requestSequence: 0,
    detailRequestSequence: 0,
    searchTimer: null,
    mobileListScrollTop: 0,
    allSubmissions: null,
    allSubmissionsLoading: false,
    submissionsRequestSequence: 0,
    action: null,
    actionBusy: false,
  },
  editingCustomSourceId: '',
  myAssetTab: 'translation',
  myAssetSort: storage.getItem('qm_my_asset_sort') === 'helpful' ? 'helpful' : 'latest',
  contributor: { id: '', profile: null, translations: [], rewrites: [], onepages: [], annotations: [], comments: [], messages: [], tab: 'translation', sort: 'latest', loading: false },
  workspacePage: '',
  commentSort: storage.getItem('qm_comment_sort') === 'latest' ? 'latest' : 'helpful',
  editingCommentId: '',
  translation: null,
  translationLoading: false,
  translationGenerating: false,
  translationCompare: false,
  translationJob: null,
  translationPollTimer: null,
  translationRequestSequence: 0,
  pendingTranslationGenerate: false,
  translationAiProfileId: '',
  rewrite: null,
  rewriteLoading: false,
  rewriteGenerating: false,
  pendingRewriteGenerate: false,
  onepage: null,
  onepageLoading: false,
  onepageGenerating: false,
  onepagePublishing: false,
  readerTab: 'original',
  defaultReaderTab: DEFAULT_READER_OPEN_TAB,
  profileDefaultReaderTabDraft: DEFAULT_READER_OPEN_TAB,
  readerPrefs: normalizeReaderPrefs(readJson('qm_reader_prefs', JSON.stringify(READER_PREF_DEFAULTS))),
  readerPrefsOpen: false,
  readerImmersive: storage.getItem('qm_reader_immersive') === '1',
  readerAssetsExpanded: false,
  readerTocAvailable: false,
  readerFocus: null,
  readerAssetId: '',
  pendingAssetJump: null,
  suppressAnnotationUntil: 0,
  pendingCommentId: '',
  pendingChatMessageId: '',
  fetchingOriginalIds: new Set(),
  originalFetchOperations: new Map(),
  agentBusy: false,
  agentPrompts: loadAgentPrompts(),
  agentPromptEditingId: '',
  agentPromptQuery: '',
  agentPreferenceCollapsed: storage.getItem('qm_agent_collapsed') === '1',
  agentCollapsed: true,
  agentAutoCollapsed: false,
  agentSessionExpanded: false,
  // The manual rail toggle is gone; the rail now comes only from width. Ignore any stored preference.
  sidebarCollapsed: false,
  leftPreferenceCollapsed: storage.getItem('qm_left_collapsed') === '1',
  leftCollapsed: storage.getItem('qm_left_collapsed') === '1',
  leftAutoCollapsed: false,
  readerLayoutBand: '',
  sidebarMoreOpen: storage.getItem('qm_sidebar_more_open') === '1',
  sidebarCategory: 'all',
  entryPaneWidth: readStoredNumber('qm_entry_pane_width'),
  contextPaneWidth: readStoredNumber('qm_context_pane_width'),
  me: null,
  authMode: 'login',
  siteAi: null,
  aiProfiles: [],
  activeAiProfileId: '',
  rewriteAiProfileId: '',
  agentAiProfileId: '',
  onepageAiProfileId: '',
  editingAiProfileId: '',
  aiConfigReason: '',
  aiDraftProfile: null,
  aiDraftOpenedModal: false,
  pendingAiAction: '',
  pendingAgentText: '',
  pendingSubmitLink: null,
  pendingSourceRequest: null,
  articleLinkMenuUrl: '',
  articleLinkSubmitting: false,
  loadedAiScope: '',
};
const sourceRefreshHintAt = new Map();
const sourceRefreshPolls = new Map();
let sidebarDragSourceId = '';
let sidebarReordering = false;

function routeStateFromUrl(url = window.location.href) {
  const location = new URL(url, window.location.href);
  const params = new URLSearchParams(location.search);
  const pathMatch = location.pathname.match(/^\/assets(?:\/([^/.]+))?\/?$/);
  const contributorsPath = /^\/contributors\/?$/.test(location.pathname);
  const contributorMatch = location.pathname.match(/^\/contributors\/([^/?#]+)\/?$/);
  const dashboardPath = /^\/(?:me|dashboard)\/?$/.test(location.pathname);
  const adminPath = /^\/admin\/?$/.test(location.pathname);
  const articleRoute = articleRouteFromPath(location.pathname);
  const pathAssetFilter = pathMatch ? (ASSET_FILTER_TYPES.includes(pathMatch[1]) ? pathMatch[1] : null) : null;
  const isAssetPath = Boolean(pathMatch);
  const queryAssetFilter = ASSET_FILTER_TYPES.includes(params.get('asset')) ? params.get('asset') : null;
  const hash = decodeURIComponent(String(location.hash || '').replace(/^#/, ''));
  const queryCommentId = String(params.get('comment') || '').trim();
  const queryAnnotationId = String(params.get('annotation') || '').trim();
  const queryChatMessageId = String(params.get('chat') || '').trim();
  const queryAssetId = String(params.get('assetId') || '').trim();
  const queryOnepageId = String(params.get('onepageId') || '').trim();
  const pathCommentId = articleRoute && articleRoute.focus === 'comments' ? articleRoute.itemId : '';
  const pathAnnotationId = articleRoute && articleRoute.focus === 'annotations' ? articleRoute.itemId : '';
  const pathChatMessageId = articleRoute && articleRoute.focus === 'chat' ? articleRoute.itemId : '';
  const pathAssetId = articleRoute && ['translation', 'rewrite', 'onepage'].includes(articleRoute.focus) ? articleRoute.itemId : '';
  const commentId = hash.startsWith('comment-') ? hash.slice('comment-'.length).trim() : (pathCommentId || queryCommentId);
  const annotationId = hash.startsWith('annotation-') ? hash.slice('annotation-'.length).trim() : (pathAnnotationId || queryAnnotationId);
  const chatMessageId = hash.startsWith('chat-') ? hash.slice('chat-'.length).trim() : (pathChatMessageId || queryChatMessageId);
  const queryFocus = ASSET_FILTER_TYPES.includes(params.get('focus')) ? params.get('focus') : null;
  const focus = commentId ? 'comments' : annotationId ? 'annotations' : chatMessageId ? 'chat' : (articleRoute && articleRoute.focus ? articleRoute.focus : queryFocus);
  const queryReaderTab = params.has('tab') ? normalizeReaderTab(params.get('tab')) : null;
  const routeReaderTab = articleRoute && articleRoute.focus === 'translation'
    ? 'translation'
    : articleRoute && articleRoute.focus === 'rewrite'
      ? 'rewrite'
      : articleRoute && articleRoute.focus === 'onepage'
        ? 'onepage'
      : queryReaderTab !== null
        ? queryReaderTab
        : focus
          ? 'original'
          : null;
  return {
    entryId: articleRoute && articleRoute.id ? articleRoute.id : String(params.get('entry') || '').trim(),
    dashboard: dashboardPath && !ADMIN_DASHBOARD_TABS.includes(normalizeDashboardTab(params.get('tab'))),
    admin: adminPath || (dashboardPath && ADMIN_DASHBOARD_TABS.includes(normalizeDashboardTab(params.get('tab')))),
    dashboardTab: adminPath ? normalizeAdminTab(params.get('tab')) : (dashboardPath ? normalizeDashboardTab(params.get('tab')) : 'profile'),
    userManagement: userManagementRouteFromParams(params),
    contributorId: contributorMatch ? decodeURIComponent(contributorMatch[1]).trim() : '',
    contributorAssetType: contributorMatch ? normalizeUserAssetTab(params.get('type')) : 'translation',
    contributorAssetSort: contributorMatch && params.get('sort') === 'helpful' ? 'helpful' : 'latest',
    tab: routeReaderTab,
    view: contributorsPath ? 'contributors' : (isAssetPath || params.get('view') === 'assets' ? 'assets' : ''),
    assetFilter: isAssetPath ? pathAssetFilter : queryAssetFilter,
    assetSort: params.get('sort') === 'helpful' ? 'helpful' : 'latest',
    contributorSort: contributorsPath ? normalizeContributorSort(params.get('sort')) : 'latest',
    focus: commentId ? 'comments' : annotationId ? 'annotations' : chatMessageId ? 'chat' : focus,
    assetId: pathAssetId || queryOnepageId || queryAssetId,
    commentId,
    annotationId,
    chatMessageId,
    q: String(params.get('q') || '').trim(),
  };
}

function isPeriodicalWorkspacePath(pathname = window.location.pathname) {
  return /^\/periodicals(?:\/|$)/.test(String(pathname || ''));
}

function articleRouteFromPath(pathname) {
  const match = String(pathname || '').match(/^\/articles\/(.+?)\/?$/);
  if (!match) return null;
  const segments = String(match[1] || '').split('/').filter(Boolean).map(value => {
    try {
      return decodeURIComponent(value).trim();
    } catch {
      return String(value || '').trim();
    }
  });
  const first = segments[0] || '';
  const locator = splitArticleLocator(first);
  if (locator) {
    const focus = ASSET_FILTER_TYPES.includes(segments[1]) ? segments[1] : '';
    return {
      id: locator.shortId,
      slug: locator.slug,
      focus,
      itemId: focus ? (segments[2] || '') : '',
      shortId: locator.shortId,
      legacy: false,
    };
  }
  const id = first;
  if (!id) return null;
  const raw = segments.slice(1);
  let slug = raw[0] || '';
  let focus = '';
  let itemId = '';
  const assetIndex = raw.findIndex(value => ASSET_FILTER_TYPES.includes(value));
  if (assetIndex >= 0) {
    focus = raw[assetIndex];
    slug = raw.slice(0, assetIndex).filter(Boolean).join('-');
    itemId = raw[assetIndex + 1] || '';
  }
  return { id, slug, focus, itemId, shortId: '', legacy: true };
}

function slugifyForUrl(value, fallback = 'article') {
  const slug = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’"“”‘]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || fallback;
}

function entrySlug(entry) {
  return slugifyForUrl(entry && entry.title, 'article');
}

function entryShortId(entryOrId) {
  const id = typeof entryOrId === 'string' ? entryOrId : entryOrId && entryOrId.id;
  return String(id || '').trim().slice(0, 12);
}

function entryArticleLocator(entry) {
  return `${entrySlug(entry)}--${entryShortId(entry)}`;
}

function splitArticleLocator(locator) {
  const value = String(locator || '').trim();
  const marker = value.lastIndexOf('--');
  if (marker <= 0) return null;
  const slug = value.slice(0, marker).replace(/^-+|-+$/g, '');
  const shortId = value.slice(marker + 2).trim();
  if (!slug || shortId.length < 6) return null;
  return { slug, shortId };
}

function listRouteTitle(view = state.view, assetFilter = state.assetFilter, q = state.q) {
  if (view === 'contributors') {
    const sortPrefix = state.contributorSort === 'helpful' ? '有用 · ' : state.contributorSort === 'assets' ? '资产 · ' : '';
    return q ? `${sortPrefix}贡献榜 · “${q}” · Namoo Reader` : `${sortPrefix}贡献榜 · Namoo Reader`;
  }
  if (view === 'assets') {
    const sortPrefix = state.assetSort === 'helpful' ? '有用 · ' : '';
    const prefix = `${sortPrefix}${assetFilter ? `${assetDirectoryLabel(assetFilter)}资产` : '公开资产'}`;
    return q ? `${prefix} · “${q}” · Namoo Reader` : `${prefix} · Namoo Reader`;
  }
  return 'Namoo Reader · RSS 阅读器';
}

function readerRouteTitle(entry = state.activeEntry, focus = state.readerFocus) {
  const title = entry ? (entry.titleZh || entry.title || '文章') : '文章';
  const prefix = focus && ASSET_FOCUS_LABELS[focus] ? `${ASSET_FOCUS_LABELS[focus]} · ` : '';
  return `${prefix}${title} · Namoo Reader`;
}

function readerUrlFor(entry = state.activeEntry, tab = state.readerTab, focus = state.readerFocus, assetId = state.readerAssetId) {
  const url = new URL(window.location.href);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  if (entry && entry.id) {
    const nextTab = normalizeReaderTab(tab);
    const nextFocus = focus && ASSET_FILTER_TYPES.includes(focus)
      ? focus
      : nextTab === 'translation'
      ? 'translation'
      : nextTab === 'rewrite'
      ? 'rewrite'
      : nextTab === 'onepage'
      ? 'onepage'
      : '';
    url.pathname = `/articles/${encodeURIComponent(entryArticleLocator(entry))}`;
    if (nextFocus) {
      url.pathname += `/${nextFocus}`;
      if (assetId) url.pathname += `/${encodeURIComponent(assetId)}`;
    }
  }
  return url;
}

function readerAssetUrl(type, entry = state.activeEntry, assetId = '') {
  if (!entry || !ASSET_FILTER_TYPES.includes(type)) return '';
  const tab = type === 'translation' ? 'translation' : type === 'rewrite' ? 'rewrite' : type === 'onepage' ? 'onepage' : 'original';
  return readerUrlFor(entry, tab, type, assetId).href;
}

function readerAssetShareUrl(type, entry = state.activeEntry, assetId = '') {
  if (!entry || !ASSET_FILTER_TYPES.includes(type)) return '';
  const shortId = entryShortId(entry);
  if (shortId.length < 6) return '';
  const url = new URL(window.location.origin);
  url.pathname = `/articles/article--${encodeURIComponent(shortId)}/${type}`;
  if (assetId) url.pathname += `/${encodeURIComponent(assetId)}`;
  return url.href;
}

function commentUrl(commentId, entry = state.activeEntry) {
  if (!entry || !commentId) return '';
  const url = readerUrlFor(entry, 'original', 'comments', commentId);
  url.hash = `comment-${encodeURIComponent(commentId)}`;
  return url.href;
}

function annotationUrl(annotationId, entry = state.activeEntry) {
  if (!entry || !annotationId) return '';
  const url = readerUrlFor(entry, 'original', 'annotations', annotationId);
  url.hash = `annotation-${encodeURIComponent(annotationId)}`;
  return url.href;
}

function chatMessageUrl(messageId, entry = state.activeEntry) {
  if (!entry || !messageId) return '';
  const url = readerUrlFor(entry, 'original', 'chat', messageId);
  url.hash = `chat-${encodeURIComponent(messageId)}`;
  return url.href;
}

function assetItemUrl(type, entry, itemId = '') {
  if ((type === 'translation' || type === 'rewrite' || type === 'onepage') && itemId) return readerAssetUrl(type, entry, itemId);
  if (type === 'comments' && itemId) return commentUrl(itemId, entry);
  if (type === 'annotations' && itemId) return annotationUrl(itemId, entry);
  if (type === 'chat' && itemId) return chatMessageUrl(itemId, entry);
  return readerAssetUrl(type, entry);
}

function readerShareFocus() {
  if (state.readerFocus && ASSET_FILTER_TYPES.includes(state.readerFocus)) return state.readerFocus;
  if (state.readerTab === 'translation' && state.translation) return 'translation';
  if (state.readerTab === 'rewrite' && state.rewrite) return 'rewrite';
  if (state.readerTab === 'onepage' && state.onepage?.visibility === 'public') return 'onepage';
  return null;
}

function copyReaderLink() {
  const entry = state.activeEntry;
  if (!entry) return;
  const focus = readerShareFocus();
  const tab = focus === 'translation' ? 'translation' : focus === 'rewrite' ? 'rewrite' : focus === 'onepage' ? 'onepage' : state.readerTab;
  const url = readerUrlFor(entry, tab, focus, state.readerAssetId);
  document.title = readerRouteTitle(entry, focus);
  if (url.href !== window.location.href) {
    history.replaceState({ entryId: entry.id, tab, focus }, '', url);
  }
  copyText(url.href, focus && ASSET_FOCUS_LABELS[focus] ? `${ASSET_FOCUS_LABELS[focus]}链接已复制` : '文章链接已复制');
}

function readerVisibleContentRoot() {
  if (state.readerTab === 'rewrite') return $('#rewrite-content');
  if (state.readerTab === 'onepage') return $('#onepage-content');
  if (state.readerTab === 'translation') return $('#translation-list');
  return $('#reader-content');
}

function elementTextForCopy(root) {
  return String(root?.innerText || root?.textContent || '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function activeReaderCopyText(entry = state.activeEntry) {
  if (!entry) return '';
  const src = sourceById(entry.sourceId);
  const mainTitle = entry.titleZh || entry.title || '未命名文章';
  const originalTitle = entry.titleZh && entry.title && entry.title !== entry.titleZh ? entry.title : '';
  const date = entry.published ? new Date(entry.published).toLocaleString('zh-CN') : '';
  const meta = [src?.name, entry.author, date].filter(Boolean).join(' · ');
  let body = elementTextForCopy(readerVisibleContentRoot());
  if (!body && state.readerTab === 'rewrite' && state.rewrite?.body) body = String(state.rewrite.body).trim();
  if (!body && state.readerTab === 'onepage' && state.onepage) body = onepageText(state.onepage);
  if (!body && state.readerTab === 'original') body = plainTextFromHtml(contentCache.get(entry.id) || entry.content || entry.summary || '');
  const versionLabel = state.readerTab === 'rewrite'
    ? rewriteUiCopy(entry).section
    : state.readerTab === 'onepage'
      ? '速览'
    : state.readerTab === 'translation'
      ? '中文翻译'
      : '原文';
  return [
    mainTitle,
    originalTitle,
    meta,
    entry.link || '',
    versionLabel ? `版本：${versionLabel}` : '',
    '',
    body,
  ].filter((line, index) => index === 5 || String(line || '').trim()).join('\n');
}

function copyReaderContent() {
  const text = activeReaderCopyText();
  copyText(text, '文章内容已复制');
}

function listUrlFor(view = state.view, assetFilter = state.assetFilter) {
  const url = new URL(window.location.href);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  if (view === 'assets') {
    url.pathname = assetFilter && ASSET_FILTER_TYPES.includes(assetFilter)
      ? `/assets/${assetFilter}`
      : '/assets';
    if (state.q) url.searchParams.set('q', state.q);
    if (state.assetSort === 'helpful') url.searchParams.set('sort', 'helpful');
  } else if (view === 'contributors') {
    url.pathname = '/contributors';
    if (state.q) url.searchParams.set('q', state.q);
    if (state.contributorSort !== 'latest') url.searchParams.set('sort', state.contributorSort);
  }
  return url;
}

function contributorUrlFor(contributorId, { sort = 'latest', tab = '' } = {}) {
  const url = new URL(window.location.href);
  url.pathname = `/contributors/${encodeURIComponent(contributorId)}`;
  url.search = '';
  url.hash = '';
  const assetTab = normalizeUserAssetTab(tab);
  if (assetTab !== 'translation') url.searchParams.set('type', assetTab);
  if (sort === 'helpful') url.searchParams.set('sort', 'helpful');
  return url;
}

function contributorFeedUrlFor(contributorId) {
  const url = contributorUrlFor(contributorId);
  url.pathname = `/contributors/${encodeURIComponent(contributorId)}.xml`;
  return url;
}

function dashboardUrlFor(tab = state.dashboardTab) {
  const url = new URL(window.location.href);
  const nextTab = normalizeDashboardTab(tab);
  const admin = ADMIN_DASHBOARD_TABS.includes(nextTab);
  url.pathname = admin ? '/admin' : '/me';
  url.search = '';
  url.hash = '';
  if (nextTab !== (admin ? DEFAULT_ADMIN_TAB : 'profile')) url.searchParams.set('tab', nextTab);
  if (nextTab === 'users') {
    const directory = state.userManagement;
    if (directory.q) url.searchParams.set('q', directory.q);
    if (directory.status !== 'all') url.searchParams.set('status', directory.status);
    if (directory.role !== 'all') url.searchParams.set('role', directory.role);
    if (directory.sort !== 'created_desc') url.searchParams.set('sort', directory.sort);
    if (directory.page > 1) url.searchParams.set('page', String(directory.page));
    if (directory.userId) url.searchParams.set('user', directory.userId);
  }
  return url;
}

function adminUrlFor() {
  return dashboardUrlFor(DEFAULT_ADMIN_TAB);
}

function getWorkspaceNavigation() {
  if (!window.namooWorkspaceNavigation) {
    window.namooWorkspaceNavigation = window.NamooWorkspaceNavigation.createWorkspaceNavigation(window, {
      canEnterDashboard: () => Boolean(state.me),
      requestLogin: () => openAuth('login'),
      hasEntry: () => Boolean(state.activeEntry),
      onViewChange: view => { state.workspacePage = ['dashboard', 'contributor'].includes(view) ? view : ''; },
      readRoute: url => {
        const route = routeStateFromUrl(url);
        // `tab` on a dashboard URL names a dashboard panel, not a reader tab.
        return { ...route, listView: route.view, ...(route.dashboard || route.admin ? { tab: route.dashboardTab } : {}) };
      },
      prepareRestore: prepareWorkspaceRestore,
      openReading: (target, owner) => {
        const options = { ...target, navigation: owner };
        if (target.restoring) return loadReaderRoute(options);
        if (target.entry) return loadEntry(target.entry, options);
        if (target.entryId) return loadEntryById(target.entryId, options);
        if (target.reload) return reloadContent(options);
        if (target.resume) return resumeRetainedReader(owner);
        return true;
      },
      openDashboard: (target, owner) => target.admin
        ? loadAdminPage({ ...target, tab: target.tab || target.dashboardTab, navigation: owner })
        : loadMyComments({ ...target, tab: personalDashboardTab(target.tab || target.dashboardTab), navigation: owner }),
      openContributor: (target, owner) => loadContributor(target.contributorId, {
        ...target, sort: target.sort || target.contributorAssetSort,
        tab: target.tab || target.contributorAssetType, navigation: owner,
      }),
    });
  }
  return window.namooWorkspaceNavigation;
}

function prepareWorkspaceRestore(target) {
  if (target.view !== 'dashboard' && target.view !== 'contributor') return;
  if (target.admin || target.dashboardTab === 'users') applyUserManagementRoute(target);
  state.view = 'all';
  state.filterSource = null;
  state.filterCategory = null;
  state.assetFilter = null;
  state.assetSort = 'latest';
  state.contributorSort = 'latest';
  state.q = '';
  updateListTitle();
  renderSidebar();
  state.activeEntry = null;
}

async function resumeRetainedReader(owner) {
  const entry = state.activeEntry;
  if (!entry || !owner.isCurrent()) return false;
  // These flags describe the abandoned UI visit, not the server operation.
  // Read the current assets under the new visit; never repeat generation here.
  resetTranslationRequestState();
  state.translationGenerating = false;
  state.rewriteGenerating = false;
  state.onepageGenerating = false;
  state.onepagePublishing = false;
  state.pendingTranslationGenerate = false;
  state.pendingRewriteGenerate = false;
  state.pendingAssetJump = null;
  $('#reader-bilingual').disabled = false;
  $('#reader-rewrite').disabled = false;
  const originalOperation = state.originalFetchOperations.get(entry.id);
  const original = entry.content || contentCache.get(entry.id)
    ? null : loadOriginalContent(entry, owner);
  await Promise.all([original, loadReaderRelatedData(entry)]);
  observeOriginalFetch(entry, owner, originalOperation);
  return owner.isCurrent();
}

function loadReaderRelatedData(entry) {
  return Promise.all([
    loadTranslation(entry), loadRewrite(entry), loadOnepage(entry),
    loadAnnotations(entry), loadComments(entry), loadAgentMessages(entry),
  ]);
}

function setWorkspacePage(page = '') {
  return getWorkspaceNavigation().go({ view: page || 'reading' });
}

function syncReaderUrl({ replace = false, commentId = '', annotationId = '', chatMessageId = '' } = {}) {
  const entry = state.activeEntry;
  if (!entry || !entry.id) return;
  const focus = commentId ? 'comments' : annotationId ? 'annotations' : chatMessageId ? 'chat' : state.readerFocus;
  const itemId = commentId || annotationId || chatMessageId || state.readerAssetId;
  const url = readerUrlFor(entry, state.readerTab, focus, itemId);
  document.title = readerRouteTitle(entry, focus);
  if (url.href === window.location.href) return;
  const method = replace ? 'replaceState' : 'pushState';
  history[method]({ entryId: entry.id, tab: state.readerTab, commentId, annotationId, chatMessageId }, '', url);
}

function syncListUrl({ replace = false } = {}) {
  const url = listUrlFor();
  document.title = listRouteTitle();
  if (url.href === window.location.href) return;
  const method = replace ? 'replaceState' : 'pushState';
  history[method]({ view: state.view, assetFilter: state.assetFilter }, '', url);
}

function clearReaderUrl({ replace = true } = {}) {
  const url = readerUrlFor(null);
  document.title = 'Namoo Reader · RSS 阅读器';
  if (url.href === window.location.href) return;
  const method = replace ? 'replaceState' : 'pushState';
  history[method]({ entryId: null }, '', url);
}

function persist() {
  if (state.me) return;
  state.guestRead = new Set(state.read);
  state.guestStarred = new Set(state.starred);
  state.guestHistory = new Map(state.history);
  storage.setItem('fr_read', JSON.stringify([...state.guestRead].slice(-5000)));
  storage.setItem('fr_starred', JSON.stringify([...state.guestStarred]));
  storage.setItem('qm_history', JSON.stringify(historyEntriesForStorage(state.guestHistory)));
}

function toast(msg, ms = 2200) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('visible');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('visible'), ms);
}

function delay(ms = 0) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function showConfirmDialog({
  title = '确认操作',
  message = '',
  confirmText = '确定',
  cancelText = '取消',
  danger = false,
} = {}) {
  return new Promise(resolve => {
    const modal = $('#confirm-modal');
    const titleEl = $('#confirm-title');
    const messageEl = $('#confirm-message');
    const iconEl = $('#confirm-icon');
    const okBtn = $('#confirm-ok');
    const cancelBtn = $('#confirm-cancel');
    if (!modal || !titleEl || !messageEl || !okBtn || !cancelBtn) {
      resolve(false);
      return;
    }
    const previousFocus = document.activeElement;
    let settled = false;
    const close = value => {
      if (settled) return;
      settled = true;
      if (modal.open) modal.close(value ? 'confirm' : 'cancel');
      modal.classList.remove('danger');
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      modal.onclick = null;
      modal.removeEventListener('cancel', onCancel);
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
      resolve(value);
    };
    const onCancel = event => {
      event.preventDefault();
      close(false);
    };
    titleEl.textContent = title;
    messageEl.textContent = message;
    setElementIcon(iconEl, danger ? 'circle-alert' : 'circle-help', { className: 'app-icon confirm-symbol' });
    okBtn.textContent = confirmText;
    cancelBtn.textContent = cancelText;
    modal.classList.toggle('danger', Boolean(danger));
    okBtn.onclick = () => close(true);
    cancelBtn.onclick = () => close(false);
    modal.onclick = event => {
      if (event.target === modal) close(false);
    };
    modal.addEventListener('cancel', onCancel);
    modal.showModal();
    setTimeout(() => (danger ? cancelBtn : okBtn).focus(), 0);
  });
}

function domainOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => HTML_ESCAPES[c]);
}

function escapeJsString(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ');
}

function avatarInitial(user) {
  return ((user && (user.displayName || user.email)) || 'N').trim().slice(0, 1).toUpperCase() || 'N';
}

function avatarHtml(user, className = 'account-avatar') {
  const src = user && user.avatarUrl;
  const initial = avatarInitial(user);
  if (src) return `<span class="${className}"><img src="${escapeHtml(src)}" alt="${escapeHtml(initial)}" loading="lazy" /></span>`;
  return `<span class="${className}">${escapeHtml(initial)}</span>`;
}

function normalizeProfileLinks(links = []) {
  const seen = new Set();
  return (Array.isArray(links) ? links : [])
    .map(item => {
      const url = String(item && item.url || '').trim();
      if (!/^https?:\/\//i.test(url) || seen.has(url)) return null;
      seen.add(url);
      const title = String(item && item.title || '').replace(/\s+/g, ' ').trim().slice(0, 48);
      return { title: title || domainOf(url) || '链接', url };
    })
    .filter(Boolean)
    .slice(0, 12);
}

function compactUrlLabel(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return String(url || '').replace(/^https?:\/\//i, '').replace(/\/$/, '');
  }
}

function fileToAvatarDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpe?g|webp|gif)$/i.test(file.type || '')) {
      reject(new Error('请选择 PNG、JPG、WebP 或 GIF 图片'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取头像失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('头像图片无法解析'));
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/webp', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function renderInlineMarkdown(value) {
  return String(value || '')
    .replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (_, alt, src) => `<img src="${src}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer" />`)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, href) => `<a href="${href}" target="_blank" rel="noopener">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function renderMarkdownLite(value) {
  const escaped = escapeHtml(value).replace(/\r\n/g, '\n').replace(/\n\s*-{3,}\s*\n/g, '\n\n');
  const output = [];
  let paragraph = [];
  let quote = [];
  let list = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    output.push(`<p>${renderInlineMarkdown(paragraph.join('<br>'))}</p>`);
    paragraph = [];
  };
  const flushQuote = () => {
    if (!quote.length) return;
    output.push(`<blockquote>${quote.map(renderInlineMarkdown).join('<br>')}</blockquote>`);
    quote = [];
  };
  const flushList = () => {
    if (!list || !list.items.length) return;
    output.push(`<${list.type}>${list.items.map(item => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</${list.type}>`);
    list = null;
  };

  for (const line of escaped.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      flushQuote();
      flushList();
      continue;
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (heading) {
      flushParagraph();
      flushQuote();
      flushList();
      const level = Math.min(heading[1].length, 4);
      output.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    const quoteLine = /^&gt;\s+(.+)$/.exec(trimmed);
    if (quoteLine) {
      flushParagraph();
      flushList();
      quote.push(quoteLine[1]);
      continue;
    }
    flushQuote();

    const unordered = /^(?:[-*+]|•)\s+(.+)$/.exec(trimmed);
    const ordered = /^\d+[.)]\s+(.+)$/.exec(trimmed);
    if (unordered || ordered) {
      flushParagraph();
      const type = ordered ? 'ol' : 'ul';
      if (!list || list.type !== type) flushList();
      if (!list) list = { type, items: [] };
      list.items.push((unordered || ordered)[1]);
      continue;
    }

    flushList();
    paragraph.push(line);
  }

  flushParagraph();
  flushQuote();
  flushList();
  return output.join('');
}

async function copyText(value, success = '已复制') {
  const text = String(value || '');
  if (!text.trim()) {
    toast('没有可复制的内容');
    return false;
  }
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(success);
    return true;
  } catch {
    toast('复制失败，请手动选中复制', 4000);
    return false;
  }
}

function fallbackFavicon(img, letter) {
  const icon = document.createElement('span');
  icon.className = 'letter-icon';
  icon.style.setProperty('--icon-size', img.style.getPropertyValue('--icon-size') || '17px');
  icon.textContent = letter || '?';
  img.replaceWith(icon);
}

function faviconTargetUrl(siteUrl, domain) {
  const raw = String(siteUrl || '').trim();
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.origin;
  } catch (error) {
    // Fall back to the extracted domain below.
  }
  return domain ? `https://${domain}` : '';
}

function faviconHtml(siteUrl, name, size = 17) {
  const d = domainOf(siteUrl);
  const letter = ((name || '?').trim()[0] || '?').toUpperCase();
  const safeSize = Math.max(12, Math.min(Number(size) || 17, 48));
  if (!d) return `<span class="letter-icon" style="--icon-size:${safeSize}px">${escapeHtml(letter)}</span>`;
  const src = `/favicons?domain_url=${encodeURIComponent(faviconTargetUrl(siteUrl, d))}&sz=${Math.max(32, safeSize * 4)}`;
  return `<img class="favicon" style="--icon-size:${safeSize}px" src="${escapeHtml(src)}" loading="lazy" fetchpriority="low" referrerpolicy="no-referrer"
    onerror="fallbackFavicon(this, '${escapeJsString(letter)}')" />`;
}

function isLikelyEnglishTitle(title) {
  const text = String(title || '');
  const letters = text.match(/[A-Za-z]/g) || [];
  const cjk = text.match(/[\u3400-\u9fff]/g) || [];
  return letters.length >= 6 && cjk.length <= 2;
}

function timeAgo(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

function shanghaiParts(ts = Date.now()) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    hour12: false,
  }).formatToParts(new Date(ts));
  const pick = type => parts.find(part => part.type === type)?.value || '';
  return {
    year: Number(pick('year')) || 0,
    month: Number(pick('month')) || 0,
    day: Number(pick('day')) || 0,
    hour: pick('hour') || '00',
    minute: pick('minute') || '00',
  };
}

function shanghaiDayIndex(parts) {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86400000);
}

function friendlyDateTime(ts) {
  const time = Number(ts) || 0;
  if (!time) return '';
  const current = shanghaiParts(Date.now());
  const target = shanghaiParts(time);
  const dayDiff = shanghaiDayIndex(current) - shanghaiDayIndex(target);
  const clock = `${Number(target.hour)}:${target.minute}`;
  if (dayDiff === 0) return `今天 ${clock}`;
  if (dayDiff === 1) return `昨天 ${clock}`;
  if (dayDiff > 1 && dayDiff <= 6) return `${dayDiff}天前 ${clock}`;
  if (target.year === current.year) return `${Number(target.month)}月${Number(target.day)}日 ${clock}`;
  return `${target.year}年${Number(target.month)}月${Number(target.day)}日 ${clock}`;
}

/* ---------- API ---------- */
function aiScope() {
  return state.me ? `user:${state.me.id || state.me.email}` : 'guest';
}

function aiProfilesKey(scope = aiScope()) {
  return `qm_ai_profiles:${scope}`;
}

function aiActiveProfileKey(scope = aiScope()) {
  return `qm_ai_active_profile:${scope}`;
}

function aiPurposeProfileKey(purpose, scope = aiScope()) {
  return `qm_ai_${purpose}_profile:${scope}`;
}

function aiPurposeOverrideKey(purpose, scope = aiScope()) {
  return `qm_ai_${purpose}_profile_override:${scope}`;
}

function setSiteAi(siteAi) {
  state.siteAi = siteAi && typeof siteAi === 'object' ? siteAi : null;
}

function siteAiProfile() {
  const config = state.siteAi;
  if (!config || !config.configured) return null;
  return {
    id: SITE_AI_PROFILE_ID,
    name: '站点默认 AI',
    provider: config.provider || DEFAULT_AI_PRESET_ID,
    providerName: config.providerTitle || config.provider || '站点 AI',
    providerType: config.providerType || 'openai_compatible',
    apiKey: '',
    baseUrl: '',
    model: config.model || '',
    temperature: clampTemperature(config.temperature),
    maxTokens: clampMaxTokens(config.maxTokens),
    useSiteAi: true,
    isDefault: false,
  };
}

function selectableAiProfiles() {
  const site = siteAiProfile();
  return site ? [site, ...state.aiProfiles] : state.aiProfiles;
}

function profileExists(profileId) {
  return selectableAiProfiles().some(profile => profile.id === profileId);
}

function defaultAiProfileId(purpose, fallbackId) {
  const overrideId = storage.getItem(aiPurposeOverrideKey(purpose));
  if (overrideId && profileExists(overrideId)) return overrideId;
  const site = siteAiProfile();
  if (site) return site.id;
  const storedId = storage.getItem(aiPurposeProfileKey(purpose));
  return profileExists(storedId) ? storedId : fallbackId;
}

function migrateLegacyAiProfiles() {
  const profiles = [];
  const legacyConfigs = readJson('qm_ai_configs', '{}');
  const legacyKey = String(storage.getItem('qm_deepseek_key') || '').trim();

  for (const [provider, config] of Object.entries(legacyConfigs || {})) {
    if (!config || typeof config !== 'object') continue;
    const preset = AI_PROVIDER_MAP[provider];
    if (!preset && !config.baseUrl && !config.model && !config.apiKey) continue;
    profiles.push(createProfileFromPreset(preset ? provider : DEFAULT_AI_PRESET_ID, {
      name: preset ? preset.name : String(provider || '自定义模型'),
      provider: preset ? preset.id : String(provider || 'custom'),
      providerName: preset ? preset.name : String(provider || '自定义'),
      providerCategory: preset ? preset.category : '',
      apiKeyUrl: preset ? preset.apiKeyUrl || '' : '',
      baseUrl: normalizeBaseUrl(config.baseUrl || (preset ? preset.baseUrl : '')),
      model: String(config.model || (preset ? preset.defaultModel : '')).trim(),
      apiKey: String(config.apiKey || '').trim(),
      isDefault: String(storage.getItem('qm_ai_provider') || DEFAULT_AI_PRESET_ID) === provider,
    }));
  }

  if (legacyKey && !profiles.some(profile => profile.provider === 'deepseek' && profile.apiKey)) {
    profiles.push(createProfileFromPreset('deepseek', { apiKey: legacyKey, isDefault: profiles.length === 0 }));
  }

  return profiles;
}

function ensureSingleDefault(profiles) {
  if (!profiles.length) return [];
  const defaultIndex = Math.max(0, profiles.findIndex(profile => profile.isDefault));
  return profiles.map((profile, index) => ({ ...profile, isDefault: index === defaultIndex }));
}

function loadAiProfilesForScope() {
  const scope = aiScope();
  const stored = readJson(aiProfilesKey(scope), 'null');
  let profiles = Array.isArray(stored) ? stored.map(normalizeProfile) : migrateLegacyAiProfiles();
  if (!profiles.length) profiles = [createProfileFromPreset(DEFAULT_AI_PRESET_ID, { isDefault: true, origin: 'seed' })];
  profiles = ensureSingleDefault(profiles);
  state.aiProfiles = profiles;
  const activeId = storage.getItem(aiActiveProfileKey(scope));
  state.activeAiProfileId = profiles.some(profile => profile.id === activeId)
    ? activeId
    : (profiles.find(profile => profile.isDefault) || profiles[0]).id;
  state.translationAiProfileId = defaultAiProfileId('translation', state.activeAiProfileId);
  state.rewriteAiProfileId = defaultAiProfileId('rewrite', state.activeAiProfileId);
  state.agentAiProfileId = defaultAiProfileId('agent', state.activeAiProfileId);
  state.onepageAiProfileId = storedOnepageAiProfileId();
  state.editingAiProfileId = state.activeAiProfileId;
  state.loadedAiScope = scope;
  persistAiProfiles();
}

function persistAiProfiles() {
  const scope = aiScope();
  storage.setItem(aiProfilesKey(scope), JSON.stringify(ensureSingleDefault(state.aiProfiles)));
  if (state.activeAiProfileId) storage.setItem(aiActiveProfileKey(scope), state.activeAiProfileId);
  if (state.translationAiProfileId) storage.setItem(aiPurposeProfileKey('translation', scope), state.translationAiProfileId);
  if (state.rewriteAiProfileId) storage.setItem(aiPurposeProfileKey('rewrite', scope), state.rewriteAiProfileId);
  if (state.agentAiProfileId) storage.setItem(aiPurposeProfileKey('agent', scope), state.agentAiProfileId);
  scheduleAiProfileSync();
}

/* ---------- AI profile account sync (Issue #49) ----------
   Profile metadata and per-purpose choices follow the account; API keys never
   leave this browser. The shadow records what the server last confirmed, and
   every sync uploads whatever differs from it. */
const AI_SYNC_SLOTS = ['default', 'translation', 'rewrite', 'agent', 'onepage'];
const AI_SYNC_PROFILE_FIELDS = ['name', 'provider', 'providerName', 'providerType', 'providerCategory', 'apiKeyUrl', 'baseUrl', 'model', 'temperature', 'maxTokens'];
const aiProfileSync = { timer: null, running: false, queued: false, applying: false, prompting: false, status: '', statusScope: '', skipped: 0 };

function aiSyncStateKey(scope = aiScope()) {
  return `qm_ai_sync:${scope}`;
}

function aiGuestImportKey(scope = aiScope()) {
  return `qm_ai_guest_import_decided:${scope}`;
}

function emptyAiSyncShadow() {
  return { revision: 0, profiles: {}, selections: {} };
}

function aiProfileFingerprint(profile) {
  return [
    String(profile && profile.provider || '').trim().toLowerCase(),
    normalizeBaseUrl(profile && profile.baseUrl).toLowerCase(),
    String(profile && profile.model || '').trim().toLowerCase(),
  ].join('|');
}

// A seed is the default profile created automatically on first open. Older
// seeds have no marker, so an untouched preset without a key also counts.
function isSeedAiProfile(profile) {
  if (!profile) return false;
  if (profile.origin === 'seed') return true;
  if (profile.origin === 'user') return false;
  if (String(profile.apiKey || '').trim() || profile.provider !== DEFAULT_AI_PRESET_ID) return false;
  const preset = AI_PROVIDER_MAP[profile.provider];
  return Boolean(preset
    && profile.name === preset.name
    && normalizeBaseUrl(profile.baseUrl) === normalizeBaseUrl(preset.baseUrl)
    && profile.model === preset.defaultModel);
}

// Mirrors the server's limits in lib/ai-profile-store.js.
const AI_SYNC_PROVIDER_TYPES = ['openai_compatible', 'anthropic_compatible'];
const AI_SYNC_MAX_LIVE_PROFILES = 50;
const AI_SYNC_MAX_CHANGES = 120;

function safeHttpUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? raw : '';
  } catch {
    return '';
  }
}

const AI_SYNC_TEXT_LIMITS = { name: 80, provider: 80, providerName: 80, providerCategory: 40, apiKeyUrl: 500, model: 200 };

function isSyncableAiProfile(profile) {
  if (!profile || !/^[A-Za-z0-9_-]{1,96}$/.test(String(profile.id || ''))) return false;
  if (!String(profile.name || '').trim() || !String(profile.provider || '').trim() || !String(profile.model || '').trim()) return false;
  if (!AI_SYNC_PROVIDER_TYPES.includes(String(profile.providerType || 'openai_compatible').trim())) return false;
  try {
    const url = new URL(normalizeBaseUrl(profile.baseUrl));
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      && normalizeBaseUrl(profile.baseUrl).length <= 500;
  } catch {
    return false;
  }
}

function aiProfileSyncPayload(profile) {
  const payload = { id: profile.id };
  for (const field of AI_SYNC_PROFILE_FIELDS) {
    const limit = AI_SYNC_TEXT_LIMITS[field];
    payload[field] = limit ? String(profile[field] ?? '').trim().slice(0, limit) : profile[field];
  }
  payload.baseUrl = normalizeBaseUrl(profile.baseUrl);
  payload.apiKeyUrl = safeHttpUrl(payload.apiKeyUrl).slice(0, 500);
  payload.providerType = String(profile.providerType || 'openai_compatible').trim();
  payload.createdAt = Number(profile.createdAt) || Date.now();
  return payload;
}

function aiProfileSyncSignature(profile) {
  const payload = aiProfileSyncPayload(profile);
  delete payload.createdAt;
  return JSON.stringify(payload);
}

function localAiSlotValues(profiles, overrideFor, syncableIds) {
  const valid = (id, allowSite) => (id && (syncableIds.has(id) || (allowSite && id === SITE_AI_PROFILE_ID)) ? id : null);
  const values = { default: valid((profiles.find(profile => profile.isDefault) || {}).id, false) };
  for (const slot of AI_SYNC_SLOTS.slice(1)) values[slot] = valid(overrideFor(slot), true);
  return values;
}

function diffAiProfileSync({ profiles, slots, shadow, now }) {
  const profileChanges = [];
  const localIds = new Set(profiles.map(profile => profile.id));
  let live = 0;
  for (const [id, known] of Object.entries(shadow.profiles)) {
    if (localIds.has(id)) live += 1;
    else profileChanges.push({ id, deleted: true, updatedAt: now, baseRevision: known.revision });
  }
  let skipped = 0;
  const uploaded = new Set();
  for (const profile of profiles) {
    const known = shadow.profiles[profile.id];
    if (!isSyncableAiProfile(profile) || (!known && isSeedAiProfile(profile))) continue;
    if (known && known.sig === aiProfileSyncSignature(profile)) continue;
    if (!known && live >= AI_SYNC_MAX_LIVE_PROFILES) { skipped += 1; continue; }
    if (!known) { live += 1; uploaded.add(profile.id); }
    const edited = Number(profile.updatedAt) > 0 ? Number(profile.updatedAt) : now;
    profileChanges.push({
      ...aiProfileSyncPayload(profile),
      updatedAt: known && edited <= known.updatedAt ? now : Math.min(edited, now),
      baseRevision: known ? known.revision : 0,
    });
  }
  // A slot pointing at a profile that stays local (over the limit) is left
  // alone: sending it would only come back as "no selection".
  const onServer = id => id === SITE_AI_PROFILE_ID || uploaded.has(id) || (localIds.has(id) && Boolean(shadow.profiles[id]));
  const selectionChanges = [];
  for (const slot of AI_SYNC_SLOTS) {
    const value = slots[slot] || null;
    if (value && !onServer(value)) continue;
    const known = shadow.selections[slot];
    if (known ? known.profileId === value : value === null) continue;
    selectionChanges.push({ slot, profileId: value, updatedAt: now, baseRevision: known ? known.revision : 0 });
  }
  return { profileChanges, selectionChanges, skipped };
}

// Merge server rows into local profiles. Keys stay attached by id; profiles
// edited locally while the request was in flight keep their local copy.
function applyAiProfileSyncRows(localProfiles, rows, shadow, keepLocalIds = new Set()) {
  let profiles = [...localProfiles];
  for (const row of rows.profiles || []) {
    const index = profiles.findIndex(profile => profile.id === row.id);
    if (row.deletedAt) {
      delete shadow.profiles[row.id];
      if (index >= 0 && !keepLocalIds.has(row.id)) profiles.splice(index, 1);
      continue;
    }
    const local = index >= 0 ? profiles[index] : null;
    const merged = normalizeProfile({
      ...row,
      apiKey: local ? local.apiKey : '',
      isDefault: local ? local.isDefault : false,
      origin: 'user',
    });
    shadow.profiles[row.id] = { sig: aiProfileSyncSignature(merged), revision: row.revision, updatedAt: row.updatedAt };
    // Edited or deleted locally while the request was in flight: keep the local
    // state; the next round uploads it against the revision recorded above.
    if (keepLocalIds.has(row.id)) continue;
    if (index >= 0) profiles[index] = merged;
    else profiles.push(merged);
  }
  for (const row of rows.selections || []) {
    shadow.selections[row.slot] = { profileId: row.profileId || null, revision: row.revision };
  }
  shadow.revision = Math.max(Number(shadow.revision) || 0, Number(rows.revision) || 0);
  return profiles;
}

// First sync on a device: drop untouched seeds when the account already has
// profiles, and fold local copies of server profiles (same provider, Base URL
// and model) into the server id so each device's key lands on one profile.
function planFirstAiProfileSync(localProfiles, serverProfiles) {
  const live = serverProfiles.filter(profile => !profile.deletedAt);
  const serverIds = new Set(live.map(profile => profile.id));
  const byFingerprint = new Map();
  for (const profile of live) if (!byFingerprint.has(aiProfileFingerprint(profile))) byFingerprint.set(aiProfileFingerprint(profile), profile);
  const remap = {};
  const kept = [];
  const keptById = new Map();
  // Exact ids claim their server profile first, whatever the local order.
  const exact = new Set(localProfiles.filter(profile => serverIds.has(profile.id)).map(profile => profile.id));
  const fold = (target, profile) => {
    if (!target.apiKey && profile.apiKey) target.apiKey = profile.apiKey;
    if (profile.isDefault) target.isDefault = true;
  };
  for (const profile of localProfiles) {
    if (!exact.has(profile.id)) continue;
    if (keptById.has(profile.id)) { fold(keptById.get(profile.id), profile); continue; }
    const copy = { ...profile };
    keptById.set(copy.id, copy);
    kept.push(copy);
  }
  for (const profile of localProfiles) {
    if (exact.has(profile.id)) continue;
    if (live.length && isSeedAiProfile(profile)) { remap[profile.id] = null; continue; }
    const match = byFingerprint.get(aiProfileFingerprint(profile));
    if (!match) { kept.push(profile); continue; }
    remap[profile.id] = match.id;
    if (keptById.has(match.id)) { fold(keptById.get(match.id), profile); continue; }
    const copy = { ...profile, id: match.id };
    keptById.set(match.id, copy);
    kept.push(copy);
  }
  return { profiles: kept, remap };
}

function guestAiImportCandidates(guestProfiles, accountProfiles) {
  const known = new Set(accountProfiles.map(aiProfileFingerprint));
  return guestProfiles.filter(profile => !isSeedAiProfile(profile) && !known.has(aiProfileFingerprint(profile)));
}

function readAiSyncShadow(scope) {
  const stored = readJson(aiSyncStateKey(scope), 'null');
  if (!stored || typeof stored !== 'object' || !stored.profiles || !stored.selections) return null;
  return stored;
}

function aiOverrideFor(slot, scope) {
  return storage.getItem(aiPurposeOverrideKey(slot, scope));
}

function remapAiOverrides(remap, scope) {
  for (const slot of AI_SYNC_SLOTS.slice(1)) {
    const current = aiOverrideFor(slot, scope);
    if (!current || !Object.prototype.hasOwnProperty.call(remap, current)) continue;
    if (remap[current]) storage.setItem(aiPurposeOverrideKey(slot, scope), remap[current]);
    else storage.removeItem(aiPurposeOverrideKey(slot, scope));
  }
}

function applyServerAiSelections(rows, scope, keepSlots = new Set()) {
  for (const row of rows || []) {
    if (keepSlots.has(row.slot)) continue;
    if (row.slot === 'default') {
      if (row.profileId && state.aiProfiles.some(profile => profile.id === row.profileId)) {
        state.aiProfiles = state.aiProfiles.map(profile => ({ ...profile, isDefault: profile.id === row.profileId }));
      }
      continue;
    }
    if (row.profileId) storage.setItem(aiPurposeOverrideKey(row.slot, scope), row.profileId);
    else storage.removeItem(aiPurposeOverrideKey(row.slot, scope));
  }
}

function currentAiSyncSnapshot(scope, shadow) {
  const syncableIds = new Set(state.aiProfiles
    .filter(profile => shadow.profiles[profile.id] || (isSyncableAiProfile(profile) && !isSeedAiProfile(profile)))
    .map(profile => profile.id));
  return {
    sigs: new Map(state.aiProfiles.map(profile => [profile.id, aiProfileSyncSignature(profile)])),
    slots: localAiSlotValues(state.aiProfiles, slot => aiOverrideFor(slot, scope), syncableIds),
  };
}

function settleAiProfilesAfterSync(scope) {
  aiProfileSync.applying = true;
  try {
    if (!state.aiProfiles.length) {
      state.aiProfiles = [createProfileFromPreset(DEFAULT_AI_PRESET_ID, { isDefault: true, origin: 'seed' })];
    }
    state.aiProfiles = ensureSingleDefault(state.aiProfiles);
    if (!state.aiProfiles.some(profile => profile.id === state.activeAiProfileId)) {
      state.activeAiProfileId = (state.aiProfiles.find(profile => profile.isDefault) || state.aiProfiles[0]).id;
    }
    if (!state.aiProfiles.some(profile => profile.id === state.editingAiProfileId)) state.editingAiProfileId = state.activeAiProfileId;
    state.translationAiProfileId = defaultAiProfileId('translation', state.activeAiProfileId);
    state.rewriteAiProfileId = defaultAiProfileId('rewrite', state.activeAiProfileId);
    state.agentAiProfileId = defaultAiProfileId('agent', state.activeAiProfileId);
    state.onepageAiProfileId = storedOnepageAiProfileId();
    if (aiScope() === scope) persistAiProfiles();
  } finally {
    aiProfileSync.applying = false;
  }
  renderAiProfileControls();
  updateAgentControls();
  refreshVisibleAiProfileList();
}

// The settings panel can be mounted in the modal or in 我的空间; refresh whichever is on screen.
function refreshVisibleAiProfileList() {
  const list = $('#ai-profile-list');
  if (!list || !list.getClientRects().length) return;
  renderAiProfileList();
  const deleteButton = $('#ai-delete-profile');
  if (deleteButton) deleteButton.disabled = state.aiProfiles.length <= 1;
}

function renderAiSyncStatus() {
  const el = $('#ai-sync-status');
  if (!el) return;
  const current = Boolean(state.me) && aiProfileSync.statusScope === aiScope();
  const text = !current ? '' : aiProfileSync.status === 'error'
    ? '未同步，稍后自动重试'
    : aiProfileSync.skipped
      ? `每个账号最多同步 ${AI_SYNC_MAX_LIVE_PROFILES} 个配置，有 ${aiProfileSync.skipped} 个只保存在这台设备`
      : aiProfileSync.status === 'ok' ? '配置已同步到账号，API Key 只留在本机' : '';
  el.textContent = text;
  el.classList.toggle('hidden', !text);
}

function scheduleAiProfileSync(delay = 1000) {
  if (!state.me || aiProfileSync.applying) return;
  clearTimeout(aiProfileSync.timer);
  aiProfileSync.timer = setTimeout(() => { syncAiProfiles().catch(() => {}); }, delay);
}

async function syncAiProfiles() {
  if (!state.me) return;
  if (aiProfileSync.running) { aiProfileSync.queued = true; return; }
  aiProfileSync.running = true;
  const scope = aiScope();
  try {
    let shadow = readAiSyncShadow(scope);
    const firstSync = !shadow;
    if (firstSync) {
      const server = await api('/api/me/ai-profiles');
      if (aiScope() !== scope) return;
      const plan = planFirstAiProfileSync(state.aiProfiles, server.profiles || []);
      state.aiProfiles = plan.profiles;
      remapAiOverrides(plan.remap, scope);
      shadow = emptyAiSyncShadow();
      state.aiProfiles = applyAiProfileSyncRows(state.aiProfiles, server, shadow);
      applyServerAiSelections(server.selections, scope);
      storage.setItem(aiSyncStateKey(scope), JSON.stringify(shadow));
      settleAiProfilesAfterSync(scope);
    }

    const sent = currentAiSyncSnapshot(scope, shadow);
    const diff = diffAiProfileSync({ profiles: state.aiProfiles, slots: sent.slots, shadow, now: Date.now() });
    const selectionChanges = diff.selectionChanges;
    const profileChanges = diff.profileChanges.slice(0, Math.max(0, AI_SYNC_MAX_CHANGES - selectionChanges.length));
    if (profileChanges.length < diff.profileChanges.length) aiProfileSync.queued = true;
    let rows = null;
    if (profileChanges.length || selectionChanges.length) {
      rows = await api('/api/me/ai-profiles/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ since: shadow.revision, profiles: profileChanges, selections: selectionChanges }),
      });
    } else if (!firstSync) {
      rows = await api(`/api/me/ai-profiles?since=${encodeURIComponent(shadow.revision)}`);
    }
    if (aiScope() !== scope) return;

    if (rows) {
      const after = currentAiSyncSnapshot(scope, shadow);
      // Profiles edited or deleted while the request was in flight keep their local state.
      const keepLocalIds = new Set([...sent.sigs.keys(), ...after.sigs.keys()]
        .filter(id => sent.sigs.get(id) !== after.sigs.get(id)));
      const keepSlots = new Set(AI_SYNC_SLOTS.filter(slot => sent.slots[slot] !== after.slots[slot]));
      state.aiProfiles = applyAiProfileSyncRows(state.aiProfiles, rows, shadow, keepLocalIds);
      applyServerAiSelections(rows.selections, scope, keepSlots);
      storage.setItem(aiSyncStateKey(scope), JSON.stringify(shadow));
      settleAiProfilesAfterSync(scope);
      if (keepLocalIds.size || keepSlots.size) aiProfileSync.queued = true;
    }
    aiProfileSync.status = 'ok';
    aiProfileSync.statusScope = scope;
    aiProfileSync.skipped = diff.skipped;
    if (firstSync || !storage.getItem(aiGuestImportKey(scope))) offerGuestAiProfileImport(scope).catch(() => {});
  } catch (error) {
    aiProfileSync.status = 'error';
    aiProfileSync.statusScope = scope;
  } finally {
    aiProfileSync.running = false;
    renderAiSyncStatus();
    if (aiProfileSync.queued) {
      aiProfileSync.queued = false;
      scheduleAiProfileSync(1000);
    }
  }
}

async function offerGuestAiProfileImport(scope) {
  if (aiProfileSync.prompting || storage.getItem(aiGuestImportKey(scope))) return;
  const stored = readJson(aiProfilesKey('guest'), 'null');
  const guestProfiles = Array.isArray(stored) ? stored.map(normalizeProfile) : [];
  const candidates = guestAiImportCandidates(guestProfiles, state.aiProfiles);
  if (!candidates.length) {
    storage.setItem(aiGuestImportKey(scope), 'none');
    return;
  }
  let ok = false;
  aiProfileSync.prompting = true;
  try {
    ok = await showConfirmDialog({
      title: '加入未登录时的 AI 配置',
      message: `这台设备上有 ${candidates.length} 个未登录时保存的 AI 配置，要加到你的账号吗？API Key 仍只保存在这台设备上。`,
      confirmText: '加入账号',
      cancelText: '不用了',
    });
  } finally {
    aiProfileSync.prompting = false;
  }
  if (aiScope() !== scope) return;
  storage.setItem(aiGuestImportKey(scope), ok ? 'imported' : 'declined');
  if (!ok) return;
  const now = Date.now();
  state.aiProfiles = [
    ...state.aiProfiles,
    ...candidates.map(profile => ({ ...profile, id: createId('ai'), isDefault: false, origin: 'user', createdAt: now, updatedAt: now })),
  ];
  persistAiProfiles();
  renderAiProfileControls();
  refreshVisibleAiProfileList();
  toast(`已把 ${candidates.length} 个 AI 配置加入账号`);
}

function profileByIdOrDefault(profileId = '') {
  return selectableAiProfiles().find(profile => profile.id === profileId)
    || state.aiProfiles.find(profile => profile.isDefault)
    || state.aiProfiles[0]
    || createProfileFromPreset(DEFAULT_AI_PRESET_ID, { isDefault: true });
}

function currentAiProfile() {
  return profileByIdOrDefault(state.activeAiProfileId);
}

function storedOnepageAiProfileId() {
  const storedId = storage.getItem(aiPurposeOverrideKey('onepage'));
  return storedId && profileExists(storedId) ? storedId : '';
}

function aiProfileForPurpose(purpose = '') {
  if (purpose === 'onepage') {
    return state.onepageAiProfileId && profileExists(state.onepageAiProfileId)
      ? profileByIdOrDefault(state.onepageAiProfileId)
      : aiProfileForPurpose('rewrite');
  }
  if (purpose === 'translation') return profileByIdOrDefault(state.translationAiProfileId || state.activeAiProfileId);
  if (purpose === 'rewrite') return profileByIdOrDefault(state.rewriteAiProfileId || state.activeAiProfileId);
  if (purpose === 'agent') return profileByIdOrDefault(state.agentAiProfileId || state.activeAiProfileId);
  return currentAiProfile();
}

function configFromProfile(profile) {
  return {
    profileId: profile.id,
    profileName: profile.name,
    provider: profile.provider || DEFAULT_AI_PRESET_ID,
    providerName: profile.providerName || profile.name || profile.provider || 'AI',
    providerType: profile.providerType || 'openai_compatible',
    apiKey: String(profile.apiKey || '').trim(),
    baseUrl: normalizeBaseUrl(profile.baseUrl),
    model: String(profile.model || '').trim(),
    temperature: clampTemperature(profile.temperature),
    maxTokens: clampMaxTokens(profile.maxTokens),
    useSiteAi: Boolean(profile.useSiteAi),
  };
}

function currentAiConfig() {
  return configFromProfile(currentAiProfile());
}

function aiConfigForPurpose(purpose = '') {
  return configFromProfile(aiProfileForPurpose(purpose));
}

function hasUsableAiConfig(config = currentAiConfig()) {
  return Boolean(config.useSiteAi ? state.siteAi?.configured : config.apiKey && config.baseUrl && config.model);
}

function aiHeaderValue(value, fallback = '') {
  const clean = String(value || fallback || '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .trim();
  return clean || String(fallback || '').replace(/[^\x20-\x7e]/g, '').trim();
}

function aiHeadersFromConfig(config) {
  if (config.useSiteAi) return {};
  return {
    'X-AI-Provider': aiHeaderValue(config.provider, 'custom'),
    'X-AI-Provider-Name': aiHeaderValue(config.providerName || config.profileName, config.provider || 'AI'),
    'X-AI-Provider-Type': aiHeaderValue(config.providerType, 'openai_compatible'),
    'X-AI-Key': aiHeaderValue(config.apiKey),
    'X-AI-Base-URL': aiHeaderValue(config.baseUrl),
    'X-AI-Model': aiHeaderValue(config.model),
    'X-AI-Temperature': String(config.temperature ?? ''),
    'X-AI-Max-Tokens': String(config.maxTokens ?? ''),
  };
}

function aiHeaders() {
  return aiHeadersFromConfig(currentAiConfig());
}

function translationAiConfig() {
  const config = aiConfigForPurpose('translation');
  if (hasUsableAiConfig(config)) return config;
  return {
    provider: 'deepseek',
    providerName: 'DeepSeek',
    providerType: 'openai_compatible',
    apiKey: '',
    baseUrl: '',
    model: '',
    temperature: 0.15,
    maxTokens: 4500,
  };
}

function rewriteAiConfig() {
  const config = aiConfigForPurpose('rewrite');
  if (hasUsableAiConfig(config)) {
    return { ...config, temperature: config.temperature || 0.6, maxTokens: Math.max(config.maxTokens || 0, 7000) };
  }
  return {
    provider: 'deepseek',
    providerName: 'DeepSeek',
    providerType: 'openai_compatible',
    apiKey: '',
    baseUrl: '',
    model: '',
    temperature: 0.6,
    maxTokens: 7000,
  };
}

function onepageAiConfig() {
  const config = aiConfigForPurpose('onepage');
  if (hasUsableAiConfig(config)) {
    return { ...config, temperature: Math.min(config.temperature || 0.2, 0.2), maxTokens: Math.max(config.maxTokens || 0, 4500) };
  }
  return {
    provider: 'deepseek',
    providerName: 'DeepSeek',
    providerType: 'openai_compatible',
    apiKey: '',
    baseUrl: '',
    model: '',
    temperature: 0.2,
    maxTokens: 4500,
  };
}

async function api(path, opts) {
  const headers = { ...(opts && opts.headers ? opts.headers : {}) };
  if (opts && opts.aiConfig) Object.assign(headers, aiHeadersFromConfig(opts.aiConfig));
  else if (opts && opts.ai) Object.assign(headers, aiHeaders());
  const rest = { ...(opts || {}) };
  delete rest.ai;
  delete rest.aiConfig;
  const res = await fetch(path, { ...rest, headers });
  if (!res.ok) {
    let message = `${res.status}`;
    let data = null;
    try {
      data = await res.json();
      if (data && data.error) message = data.error;
    } catch { /* keep HTTP status */ }
    const error = new Error(message);
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return res.json();
}
async function loadSources() {
  const data = await api('/api/sources');
  state.sources = Array.isArray(data.sources) ? data.sources : [];
  const recovered = state.sourcesLoadState === 'error';
  state.sourcesLoadState = 'ready';
  if (state.filterSource && !state.sources.some(source => source.id === state.filterSource)) {
    state.filterSource = null;
  }
  state.refreshing = Boolean(data.refreshing);
  state.refreshProgress = data.progress || { done: 0, total: 0 };
  state.autoRewrite = data.autoRewrite || { running: false, last: null };
  if (state.workspacePage === 'dashboard' && state.dashboardTab === 'sources') {
    renderManageStatus('#workspace-source-status');
  }
  renderSourceRefreshButton();
  if (recovered) renderSidebar();
  return data;
}

function hintSourceRefresh(sourceId, reason = 'source-interaction') {
  const id = String(sourceId || '').trim();
  if (!id) return;
  const now = Date.now();
  const last = sourceRefreshHintAt.get(id) || 0;
  if (now - last < SOURCE_REFRESH_HINT_COOLDOWN_MS) return;
  sourceRefreshHintAt.set(id, now);
  fetch(`/api/sources/${encodeURIComponent(id)}/refresh-hint`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
    keepalive: true,
  })
    .then(res => (res.ok ? res.json() : null))
    .then(data => {
      const refresh = data && data.refresh;
      if (refresh && (refresh.started || refresh.running)) pollHintedSourceRefresh(id);
    })
    .catch(() => {});
}

function pollHintedSourceRefresh(sourceId) {
  const id = String(sourceId || '').trim();
  if (!id || sourceRefreshPolls.has(id)) return;
  const task = (async () => {
    for (let i = 0; i < 90; i++) {
      await delay(1500);
      const data = await loadSources().catch(() => null);
      if (!data) continue;
      if (!data.refreshing) {
        await reload({ keepReader: true, clearUrl: false }).catch(() => null);
        return;
      }
    }
  })().finally(() => {
    sourceRefreshPolls.delete(id);
  });
  sourceRefreshPolls.set(id, task);
}

function isSourceHistoryMode() {
  return Boolean(state.filterSource && !state.q);
}

function resetSourceHistoryState(sourceId = '') {
  state.sourceHistory = {
    sourceId: String(sourceId || ''),
    nextCursor: null,
    hasMore: false,
    loading: false,
    error: '',
  };
}

function entryPublishedTimestamp(entry) {
  const publishedTs = Number(entry && entry.publishedTs) || 0;
  if (publishedTs > 0) return publishedTs;
  const parsed = entry && entry.published ? Date.parse(entry.published) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function entryPublishedListLabel(entry) {
  const ts = entryPublishedTimestamp(entry);
  return ts > 0 ? timeAgo(ts) : '未知日期';
}

function entryListParams() {
  const p = new URLSearchParams();
  p.set('limit', String(state.entryLimit));
  if (state.filterSource) p.set('source', state.filterSource);
  if (state.filterCategory) p.set('category', state.filterCategory);
  if (state.q && state.view !== 'assets' && state.view !== 'contributors') p.set('q', state.q);
  return p;
}

async function loadEntries() {
  const owner = getWorkspaceNavigation().current();
  const sourceId = isSourceHistoryMode() ? state.filterSource : '';
  const params = entryListParams();
  const requestKey = sourceId
    ? `source-history:${sourceId}:${SOURCE_HISTORY_PAGE_SIZE}`
    : params.toString();
  const requestSequence = ++entryListRequestSequence;
  const data = sourceId
    ? await api(`/api/sources/${encodeURIComponent(sourceId)}/history?limit=${SOURCE_HISTORY_PAGE_SIZE}`)
    : await api('/api/entries?' + requestKey);
  if (!owner.isCurrent()) return false;
  const entries = Array.isArray(data.entries) ? data.entries : [];
  const categoryCacheKey = !sourceId
    && !params.has('source')
    && !params.has('q')
    && Number(params.get('limit')) === ENTRY_PAGE_SIZE
    ? (params.get('category') || 'all')
    : '';
  if (requestSequence !== entryListRequestSequence) return false;
  if (sourceId) {
    if (!isSourceHistoryMode() || state.filterSource !== sourceId) return false;
    state.sourceHistory = {
      sourceId,
      nextCursor: data.nextCursor || null,
      hasMore: Boolean(data.hasMore && data.nextCursor),
      loading: false,
      error: '',
    };
    state.entries = entries;
    state.entriesLoadState = 'ready';
    return true;
  }
  if (entryListParams().toString() !== requestKey) return false;
  resetSourceHistoryState('');
  if (categoryCacheKey) {
    categoryEntryCache.set(categoryCacheKey, entries);
    const ids = entries.map(entry => entry.id);
    if (state.unreadScope) state.unreadScope[categoryCacheKey] = ids;
    if (state.pendingUnreadScope) state.pendingUnreadScope[categoryCacheKey] = ids;
  }
  state.entries = entries;
  state.entriesLoadState = 'ready';
  return true;
}

async function loadUnreadScope(owner) {
  // Each request owns its overrides. A first page accepted while it is in
  // flight is authoritative for that tab, regardless of response order.
  const pages = {};
  state.pendingUnreadScope = pages;
  try {
    const data = await api('/api/entries/unread-scope');
    if (state.pendingUnreadScope !== pages || (owner && !owner.isCurrent())) return;
    const categories = data && data.categories && typeof data.categories === 'object' ? data.categories : {};
    state.unreadScope = Object.fromEntries(['all', 'article', 'news', 'podcast'].map(category => [
      category,
      pages[category] || (Array.isArray(categories[category]) ? categories[category].map(String) : []),
    ]));
    renderSidebar();
  } catch {
    // Counts are decorative; the sidebar keeps working without them.
  } finally {
    if (state.pendingUnreadScope === pages) state.pendingUnreadScope = null;
  }
}

function unreadScopeCount(category) {
  const ids = state.unreadScope && state.unreadScope[category];
  if (!Array.isArray(ids)) return null;
  return ids.reduce((total, id) => total + (state.read.has(id) ? 0 : 1), 0);
}

function formatUnreadCount(count) {
  if (!count) return '';
  return count > 99 ? '99+' : String(count);
}

async function loadMoreEntries(button) {
  const owner = getWorkspaceNavigation().current();
  if (state.filterSource && !state.q) {
    const sourceId = state.filterSource;
    const historyState = state.sourceHistory || {};
    if (historyState.loading || !historyState.hasMore || !historyState.nextCursor) return false;
    const cursor = historyState.nextCursor;
    const requestSequence = ++entryListRequestSequence;
    state.sourceHistory = { ...historyState, sourceId, loading: true, error: '' };
    if (button) {
      button.disabled = true;
      button.textContent = '加载中…';
    }
    try {
      const query = new URLSearchParams({
        cursor,
        limit: String(SOURCE_HISTORY_PAGE_SIZE),
      });
      const data = await api(`/api/sources/${encodeURIComponent(sourceId)}/history?${query.toString()}`);
      if (!owner.isCurrent() || requestSequence !== entryListRequestSequence) return false;
      if (state.filterSource !== sourceId || state.q) return false;
      const seen = new Set(state.entries.map(item => item && item.id).filter(Boolean));
      const incoming = (Array.isArray(data.entries) ? data.entries : []).filter(item => item && item.id && !seen.has(item.id));
      state.entries = [...state.entries, ...incoming];
      state.sourceHistory = {
        sourceId,
        nextCursor: data.nextCursor || null,
        hasMore: Boolean(data.hasMore && data.nextCursor),
        loading: false,
        error: '',
      };
      updateListTitle();
      renderList({ preserveScroll: true });
      renderSidebar();
      return true;
    } catch (error) {
      if (!owner.isCurrent() || requestSequence !== entryListRequestSequence) return false;
      if (state.filterSource !== sourceId || state.q) return false;
      state.sourceHistory = {
        ...state.sourceHistory,
        sourceId,
        nextCursor: cursor,
        hasMore: true,
        loading: false,
        error: error.message || '加载失败',
      };
      renderList({ preserveScroll: true });
      toast('加载更早内容失败: ' + (error.message || '请求失败'), 4000);
      return false;
    } finally {
      if (requestSequence === entryListRequestSequence && state.sourceHistory?.sourceId === sourceId && state.sourceHistory.loading) {
        state.sourceHistory = { ...state.sourceHistory, loading: false };
      }
    }
  }
  if (state.entryLimit >= ENTRY_MAX_LIMIT) return;
  const previousLabel = button.textContent;
  button.disabled = true;
  button.textContent = '加载中…';
  state.entryLimit = Math.min(ENTRY_MAX_LIMIT, state.entryLimit + ENTRY_PAGE_SIZE);
  try {
    const loaded = await loadEntries();
    if (!owner.isCurrent() || loaded === false) return false;
    renderList();
    renderSidebar();
  } catch (error) {
    if (!owner.isCurrent()) return false;
    state.entryLimit -= ENTRY_PAGE_SIZE;
    button.disabled = false;
    button.textContent = previousLabel;
    toast('加载更多失败: ' + error.message, 4000);
  }
}
async function loadContributors() {
  const owner = getWorkspaceNavigation().current();
  const p = new URLSearchParams({ limit: '200' });
  if (state.contributorSort !== 'latest') p.set('sort', state.contributorSort);
  const data = await api('/api/contributors?' + p.toString());
  if (!owner.isCurrent()) return false;
  state.contributors = data.contributors || [];
}

function applyGuestEntryStates() {
  state.read = new Set(state.guestRead);
  state.starred = new Set(state.guestStarred);
  state.history = new Map(state.guestHistory);
}

async function loadUserEntryStates() {
  if (!state.me) {
    applyGuestEntryStates();
    return;
  }
  const data = await api('/api/me/entry-states');
  state.read = new Set((data.states && data.states.read) || []);
  state.starred = new Set((data.states && data.states.starred) || []);
  state.history = normalizeHistory((data.states && data.states.history) || []);
}

function defaultEntryStats(entryId = '') {
  return {
    entryId,
    viewCount: 0,
    favoriteCount: 0,
    likeCount: 0,
    dislikeCount: 0,
    reactionByMe: '',
    lastViewedAt: null,
    updatedAt: null,
  };
}

function entryStats(entry = state.activeEntry) {
  if (!entry) return defaultEntryStats();
  return { ...defaultEntryStats(entry.id), ...(entry.stats || {}) };
}

function formatCompactCount(value) {
  const n = Number(value) || 0;
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return n ? String(n) : '';
}

function entryStatsLabel(entry) {
  const stats = entryStats(entry);
  return [
    stats.viewCount ? `阅 ${formatCompactCount(stats.viewCount)}` : '',
    stats.favoriteCount ? `藏 ${formatCompactCount(stats.favoriteCount)}` : '',
    stats.likeCount ? `赞 ${formatCompactCount(stats.likeCount)}` : '',
    stats.dislikeCount ? `负反馈 ${formatCompactCount(stats.dislikeCount)}` : '',
  ].filter(Boolean).join(' · ');
}

function entryTitlePenalty(entry) {
  const title = String(entry && (entry.titleZh || entry.title) || '');
  let penalty = 0;
  if (/[!?！？]{3,}/.test(title)) penalty += 1.2;
  if (/(震惊|必看|速看|爆火|封神|赢麻|逆天|标题党)/i.test(title)) penalty += 1.4;
  if (title.length > 88) penalty += 0.8;
  return penalty;
}

function entryQualityBreakdown(entry) {
  const stats = entryStats(entry);
  const assets = entry && entry.assets ? entry.assets : {};
  const ageHours = Math.max(0, (Date.now() - (Number(entry && entry.publishedTs) || Date.now())) / 36e5);
  const decay = Math.max(1, Math.log2(2 + ageHours / 12));
  const signals = {
    likes: (Number(stats.likeCount) || 0) * 4,
    favorites: (Number(stats.favoriteCount) || 0) * 2.5,
    helpful: (Number(assets.helpfulCount) || 0) * 3,
    comments: (Number(assets.comments) || 0) * 2,
    annotations: (Number(assets.annotations) || 0) * 1.6,
    aiAssets: (assetCountForType(entry, 'translation') + assetCountForType(entry, 'rewrite') + assetCountForType(entry, 'onepage')) * 1.4,
    chat: (Number(assets.chatMessages) || 0) * 1.1,
    reads: Math.min(8, (Number(stats.viewCount) || 0) / 8),
  };
  const penalties = {
    dislikes: (Number(stats.dislikeCount) || 0) * 3,
    title: entryTitlePenalty(entry),
  };
  const positive = Object.values(signals).reduce((sum, value) => sum + value, 0);
  const negative = Object.values(penalties).reduce((sum, value) => sum + value, 0);
  const raw = Math.max(0, positive - negative);
  return {
    score: raw / decay,
    raw,
    positive,
    negative,
    decay,
    ageHours,
    signals,
    penalties,
  };
}

function entryQualityScore(entry) {
  return entryQualityBreakdown(entry).score;
}

function qScoreParts(entry) {
  const q = entryQualityBreakdown(entry);
  const parts = [
    q.signals.likes ? `赞 +${q.signals.likes.toFixed(1)}` : '',
    q.signals.favorites ? `收藏 +${q.signals.favorites.toFixed(1)}` : '',
    q.signals.helpful ? `有用 +${q.signals.helpful.toFixed(1)}` : '',
    q.signals.comments ? `点评 +${q.signals.comments.toFixed(1)}` : '',
    q.signals.annotations ? `划线 +${q.signals.annotations.toFixed(1)}` : '',
    q.signals.aiAssets ? `AI 资产 +${q.signals.aiAssets.toFixed(1)}` : '',
    q.signals.chat ? `对话 +${q.signals.chat.toFixed(1)}` : '',
    q.signals.reads ? `阅读 +${q.signals.reads.toFixed(1)}` : '',
    q.penalties.dislikes ? `负反馈 -${q.penalties.dislikes.toFixed(1)}` : '',
    q.penalties.title ? `标题惩罚 -${q.penalties.title.toFixed(1)}` : '',
    `时间衰减 ÷${q.decay.toFixed(2)}`,
  ].filter(Boolean);
  return { ...q, parts };
}

function hotEntryCount(entries = state.entries) {
  return entries.filter(entry => entryQualityScore(entry) > 0.4).length;
}

function mergeEntryStats(entryId, stats = {}, { rerenderList = true } = {}) {
  const id = String(entryId || stats.entryId || '').trim();
  if (!id) return;
  const normalized = { ...defaultEntryStats(id), ...(stats || {}), entryId: id };
  const idx = state.entries.findIndex(entry => entry.id === id);
  if (idx >= 0) state.entries[idx] = { ...state.entries[idx], stats: normalized };
  if (state.activeEntry?.id === id) {
    state.activeEntry = { ...state.activeEntry, stats: normalized };
    renderReaderStatsUi();
  }
  if (rerenderList) renderList();
}

function renderReaderStatsUi() {
  const entry = state.activeEntry;
  const stats = entryStats(entry);
  const starred = Boolean(entry && state.starred.has(entry.id));
  const favoriteText = formatCompactCount(stats.favoriteCount);
  const starBtn = $('#reader-star');
  if (starBtn) {
    starBtn.classList.toggle('starred', starred);
    starBtn.setAttribute('aria-pressed', starred ? 'true' : 'false');
    starBtn.title = starred ? '取消收藏' : '收藏这篇文章';
    starBtn.setAttribute('aria-label', `${starred ? '取消收藏' : '收藏这篇文章'}，当前 ${favoriteText || '0'} 个收藏`);
    starBtn.innerHTML = readerActionPillHtml(starred ? 'tool-star-fill' : 'tool-star', favoriteText || '0', starred ? '已收藏' : '收藏');
  }
  const unreadBtn = $('#reader-unread');
  if (unreadBtn) {
    const unread = Boolean(entry && !state.read.has(entry.id));
    unreadBtn.classList.toggle('active', unread);
    unreadBtn.setAttribute('aria-pressed', unread ? 'true' : 'false');
    unreadBtn.title = unread ? '标为已读 (M)' : '标为未读 (M)';
    unreadBtn.setAttribute('aria-label', unread ? '标为已读' : '标为未读');
  }
  const likeBtn = $('#reader-like');
  if (likeBtn) {
    likeBtn.classList.toggle('active', stats.reactionByMe === 'like');
    likeBtn.setAttribute('aria-pressed', stats.reactionByMe === 'like' ? 'true' : 'false');
    likeBtn.setAttribute('aria-label', `${stats.reactionByMe === 'like' ? '取消点赞' : '点赞这篇文章'}，当前 ${formatCompactCount(stats.likeCount) || '0'} 个赞`);
    likeBtn.innerHTML = readerActionPillHtml(stats.reactionByMe === 'like' ? 'tool-like-fill' : 'tool-like', formatCompactCount(stats.likeCount) || '0', '赞');
    likeBtn.title = state.me ? '认可这篇文章' : '登录后可以点赞';
  }
  const viewCount = $('#reader-view-count');
  if (viewCount) viewCount.textContent = `访问 ${formatCompactCount(stats.viewCount) || 0}`;
  renderArticleInfoPanel();
}

function readerActionPillHtml(icon, count, label) {
  return `
    ${lucideIcon(icon, { className: 'app-icon reader-action-symbol' })}
    <span class="reader-action-label">${escapeHtml(label)}</span>
    <span class="reader-action-count${String(count) === '0' ? ' is-zero' : ''}">${escapeHtml(count)}</span>`;
}

function renderEntryStateUi() {
  renderList();
  renderSidebar();
  if (state.activeEntry) renderReaderStatsUi();
}

async function syncEntryState(entryId, patch) {
  if (!state.me) {
    persist();
    return null;
  }
  try {
    const data = await api('/api/me/entry-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryId, ...patch }),
    });
    if (data.stats) mergeEntryStats(entryId, data.stats);
    return data;
  } catch (err) {
    toast('同步阅读状态失败: ' + err.message, 4000);
    return null;
  }
}

function recordEntryView(entryId) {
  const id = String(entryId || '').trim();
  if (!id) return;
  state.history.delete(id);
  state.history.set(id, Date.now());
  state.history = new Map(historyEntriesForStorage(state.history).map(item => [item.entryId, item.viewedAt]));
  api(`/api/entry/${encodeURIComponent(id)}/view`, { method: 'POST' })
    .then(data => {
      if (data && data.stats) mergeEntryStats(id, data.stats);
    })
    .catch(() => {});
}

async function loadMe() {
  const data = await api('/api/me');
  setCurrentUser(data.user || null);
  setSiteAi(data.siteAi);
  await loadUserEntryStates();
  loadAiProfilesForScope();
  renderAuthState();
  renderEntryStateUi();
  renderComments();
  renderAgent();
  renderAiSettings();
  return state.me;
}

/* ---------- Sidebar ---------- */
function unreadCountFor(pred) {
  return state.entries.filter(e => pred(e) && !state.read.has(e.id)).length;
}

function entryCountForSource(source) {
  const count = Number(source && source.entryCount);
  return Number.isFinite(count) && count >= 0 ? count : 0;
}

function normalizeSidebarCategory(category) {
  return category === 'all' || Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, category) ? category : 'all';
}

function entriesForSidebarCategory(entries, sources, category) {
  const list = Array.isArray(entries) ? entries : [];
  if (category === 'all') return list.slice();
  const sourceCategories = new Map((Array.isArray(sources) ? sources : []).map(source => [source.id, source.category]));
  return list.filter(entry => sourceCategories.get(entry.sourceId) === category);
}

function sidebarCategoryPreview(category) {
  const normalizedCategory = normalizeSidebarCategory(category);
  const exactEntries = categoryEntryCache.get(normalizedCategory);
  if (Array.isArray(exactEntries)) return exactEntries;
  const allEntries = categoryEntryCache.get('all');
  if (!Array.isArray(allEntries)) return null;
  return entriesForSidebarCategory(allEntries, state.sources, normalizedCategory);
}

function renderSidebarCategoryPreview(category) {
  const preview = sidebarCategoryPreview(category);
  if (Array.isArray(preview)) {
    state.entries = preview;
    updateListTitle();
    renderList();
  }
  renderSidebar();
  return Array.isArray(preview);
}

function setSidebarCategory(category) {
  state.sidebarCategory = normalizeSidebarCategory(category);
}

function clearSidebarDragIndicators(wrap = $('#feed-groups')) {
  if (!wrap) return;
  $$('.feed-row.drag-before, .feed-row.drag-after, .feed-row.dragging', wrap).forEach(row => {
    row.classList.remove('drag-before', 'drag-after', 'dragging');
  });
}

function sidebarSourceEmptyText(loadState, activeCategory) {
  if (loadState === 'loading') return '正在加载订阅源…';
  if (loadState === 'error') return '订阅源加载失败，请重新加载';
  return activeCategory === 'all'
    ? '暂无已启用订阅源'
    : `${CATEGORY_LABELS[activeCategory]}分类暂无已启用订阅源`;
}

function renderSidebar() {
  const sourcesReady = state.sourcesLoadState === 'ready';
  const groups = { article: [], news: [], podcast: [] };
  for (const s of state.sources) if (s.enabled) groups[s.category]?.push(s);

  const activeCategory = normalizeSidebarCategory(state.sidebarCategory);
  const reorderScope = activeCategory === 'all' ? 'all' : 'category';
  const allSources = state.sources.filter(source => source.enabled && groups[source.category]);
  const list = activeCategory === 'all' ? allSources : groups[activeCategory];

  const wrap = $('#feed-groups');
  wrap.innerHTML = '';

  const sourceTools = document.createElement('div');
  sourceTools.className = 'sidebar-source-tools';
  const sourceHeading = document.createElement('div');
  sourceHeading.className = 'sidebar-source-heading';
  const sourceHeadingLabel = activeCategory === 'all' ? '订阅源' : `${CATEGORY_LABELS[activeCategory]}订阅`;
  sourceHeading.innerHTML = `<strong>${escapeHtml(sourceHeadingLabel)}</strong><span>${sourcesReady ? list.length : ''}</span>`;
  sourceTools.appendChild(sourceHeading);
  wrap.appendChild(sourceTools);

  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'sidebar-category-empty';
    empty.setAttribute('role', 'status');
    empty.textContent = sidebarSourceEmptyText(state.sourcesLoadState, activeCategory);
    wrap.appendChild(empty);
  }

  for (const s of list) {
    const row = document.createElement('div');
    row.className = 'feed-row';
    row.dataset.sourceId = s.id;
    row.dataset.category = s.category;

    if (isAdmin()) {
      row.draggable = true;
      row.title = `拖动调整 ${s.name} 的顺序`;
      const handle = document.createElement('span');
      handle.className = 'feed-drag-handle';
      handle.setAttribute('aria-hidden', 'true');
      handle.textContent = '⋮⋮';
      row.appendChild(handle);

      row.addEventListener('dragstart', event => {
        if (sidebarReordering) {
          event.preventDefault();
          return;
        }
        sidebarDragSourceId = s.id;
        row.classList.add('dragging');
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', s.id);
        }
      });
      row.addEventListener('dragover', event => {
        const dragged = state.sources.find(source => source.id === sidebarDragSourceId);
        if (!dragged || dragged.id === s.id || (reorderScope === 'category' && dragged.category !== s.category)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        clearSidebarDragIndicators(wrap);
        const rect = row.getBoundingClientRect();
        row.classList.add(event.clientY < rect.top + rect.height / 2 ? 'drag-before' : 'drag-after');
      });
      row.addEventListener('drop', event => {
        event.preventDefault();
        const sourceId = (event.dataTransfer && event.dataTransfer.getData('text/plain')) || sidebarDragSourceId;
        const placement = row.classList.contains('drag-after') ? 'after' : 'before';
        clearSidebarDragIndicators(wrap);
        sidebarDragSourceId = '';
        reorderSidebarSource(sourceId, s.id, placement, reorderScope);
      });
      row.addEventListener('dragend', () => {
        sidebarDragSourceId = '';
        clearSidebarDragIndicators(wrap);
      });
    }

    const btn = document.createElement('button');
    btn.className = 'feed-item' + (state.filterSource === s.id ? ' active' : '');
    const total = entryCountForSource(s);
    btn.setAttribute('aria-label', `${s.name}，${total} 篇文章`);
    btn.innerHTML = `${faviconHtml(s.siteUrl, s.name)}
      <span class="fname" title="${escapeHtml(s.name)}">${escapeHtml(s.name)}</span>
      ${s.status === 'error' ? '<span class="err-dot" title="抓取失败"></span>' : ''}
      <span class="fcount${total ? '' : ' is-zero'}" title="${total} 篇文章" aria-label="${total} 篇文章">${total}</span>`;
    btn.onclick = () => selectSource(s.id);
    row.appendChild(btn);
    wrap.appendChild(row);
  }

  $$('.sidebar-type-btn[data-sidebar-category]').forEach(btn => {
    const category = normalizeSidebarCategory(btn.dataset.sidebarCategory);
    const active = category === activeCategory;
    const unread = unreadScopeCount(category);
    const unreadText = formatUnreadCount(unread);
    const label = category === 'all' ? '全部' : CATEGORY_LABELS[category];
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    btn.setAttribute('aria-label', unread === null ? label : `${label}，${unread ? `${unreadText} 篇未读` : '没有未读'}`);
    btn.removeAttribute('title');
    btn.dataset.tipLabel = label;
    btn.dataset.tipCount = unread === null ? '' : unread ? `${unreadText} 未读` : '无未读';
    const countEl = $(`#count-type-${category}`);
    if (countEl) countEl.textContent = unreadText;
  });
  $('#count-starred').textContent = state.starred.size ? String(state.starred.size) : '';
  const starredView = $('.view-btn[data-view="starred"]');
  if (starredView) {
    starredView.dataset.tipCount = String(state.starred.size);
    starredView.setAttribute('aria-label', `收藏，${state.starred.size} 篇`);
  }
  renderAssetDashboard();
  renderSidebarMore();

  $$('.view-btn[data-view]').forEach(b => {
    const active = b.dataset.view === state.view && !state.filterSource && !state.filterCategory;
    b.classList.toggle('active', active);
    if (active) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
}

async function reorderSidebarSource(sourceId, targetId, placement = 'before', reorderScope = 'category') {
  if (!isAdmin() || sidebarReordering) return;
  const source = state.sources.find(item => item.id === sourceId && item.enabled);
  const target = state.sources.find(item => item.id === targetId && item.enabled);
  if (!source || !target || source.id === target.id || (reorderScope === 'category' && source.category !== target.category)) return;

  const visibleInScope = item => item.enabled && (reorderScope === 'all' || item.category === source.category);
  const initial = state.sources.filter(visibleInScope);
  const sourceIndex = initial.findIndex(item => item.id === source.id);
  const targetIndex = initial.findIndex(item => item.id === target.id);
  let desiredIndex = targetIndex + (placement === 'after' ? 1 : 0);
  if (sourceIndex < desiredIndex) desiredIndex -= 1;
  if (sourceIndex === desiredIndex) return;

  sidebarReordering = true;
  try {
    let moved = false;
    for (let attempt = 0; attempt <= state.sources.length; attempt += 1) {
      const visible = state.sources.filter(visibleInScope);
      const currentIndex = visible.findIndex(item => item.id === source.id);
      if (currentIndex === desiredIndex) break;
      const direction = currentIndex < desiredIndex ? 'down' : 'up';
      const data = await api(`/api/sources/${encodeURIComponent(source.id)}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction, scope: reorderScope }),
      });
      if (Array.isArray(data.sources)) state.sources = data.sources;
      if (!data.moved) throw new Error('已经到达当前分类边界');
      moved = true;
    }

    const final = state.sources.filter(visibleInScope);
    if (final.findIndex(item => item.id === source.id) !== desiredIndex) {
      throw new Error('未能保存目标顺序');
    }
    renderSidebar();
    if (state.workspacePage === 'dashboard' && state.dashboardTab === 'sources') {
      renderManage('#workspace-manage-list', '#workspace-source-status');
    }
    if (moved) toast('信息源顺序已保存');
  } catch (error) {
    toast('调整顺序失败: ' + error.message, 5000);
    renderSidebar();
  } finally {
    sidebarReordering = false;
  }
}

function renderSidebarMore() {
  const menu = $('#nav-more-menu');
  const toggle = $('#nav-more-toggle');
  if (!menu || !toggle) return;
  const secondaryActive = ['starred', 'history', 'assets'].includes(state.view) && !state.filterSource && !state.filterCategory;
  const open = state.sidebarMoreOpen || secondaryActive;
  menu.classList.toggle('hidden', !open);
  toggle.classList.toggle('active', secondaryActive);
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
}

/* ---------- Entry list ---------- */
function hasEntryAssets(entry) {
  return ASSET_FILTER_TYPES.some(type => assetCountForType(entry, type) > 0);
}

function assetCountForType(entry, type) {
  const assets = entry && entry.assets ? entry.assets : {};
  if (type === 'translation' || type === 'rewrite' || type === 'onepage') {
    const count = Number(assets[`${type}Count`]) || 0;
    if (count) return count;
    const items = assets.items && Array.isArray(assets.items[type]) ? assets.items[type] : [];
    if (items.length) return items.length;
    return assets[type] ? 1 : 0;
  }
  if (type === 'comments') return Number(assets.comments) || 0;
  if (type === 'annotations') return Number(assets.annotations) || 0;
  if (type === 'chat') return Number(assets.chatMessages) || 0;
  return 0;
}

function entryHasAssetType(entry, type) {
  if (ASSET_FILTER_TYPES.includes(type)) return assetCountForType(entry, type) > 0;
  return hasEntryAssets(entry);
}

function normalizeSearchText(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function isCompactViewport() {
  return window.matchMedia && window.matchMedia('(max-width: 860px)').matches;
}

function viewportWidth() {
  return window.innerWidth || document.documentElement.clientWidth || 1280;
}

function responsiveLayoutBand(width = viewportWidth()) {
  if (width > 1180) return 'desktop';
  if (width > 980) return 'compact';
  if (width > 860) return 'tablet';
  return 'mobile';
}

function contextPreferenceAppliesAtCurrentViewport() {
  return ['desktop', 'compact'].includes(responsiveLayoutBand());
}

function readerContextTarget({
  band,
  hasEntry,
  immersive = false,
  preserveExpanded = false,
  preferenceCollapsed = false,
  insufficient = false,
} = {}) {
  if (!hasEntry) return { collapsed: true, auto: true };
  if (immersive) return null;
  if (preserveExpanded) return { collapsed: false, auto: false };
  if (band === 'tablet' || band === 'mobile') return { collapsed: true, auto: true };
  if (band === 'desktop' && !preferenceCollapsed && insufficient) return { collapsed: true, auto: true };
  return { collapsed: Boolean(preferenceCollapsed), auto: false };
}

function sourceNameForEntry(entry) {
  return sourceById(entry && entry.sourceId)?.name || (entry && entry.sourceId) || '';
}

function assetSearchText(entry) {
  const assets = entry && entry.assets ? entry.assets : {};
  const previews = assets.previews || {};
  const items = assets.items || {};
  const parts = [];
  for (const type of ASSET_FILTER_TYPES) {
    const preview = previews[type];
    if (!entryHasAssetType(entry, type)) continue;
    if (preview) {
      const display = assetPreviewDisplay(preview);
      parts.push(
        ASSET_TYPE_LABELS[type],
        ASSET_FOCUS_LABELS[type],
        display.label,
        display.text,
        preview.author,
        preview.title,
        preview.model,
        preview.role,
      );
    }
    for (const item of items[type] || []) {
      const display = assetPreviewDisplay(item);
      parts.push(display.label, display.text, item.author, item.title, item.model, item.role);
    }
  }
  return parts.filter(Boolean).join(' ');
}

function entrySearchText(entry, { includeAssets = false } = {}) {
  return [
    entry.title,
    entry.titleZh,
    entry.summary,
    entry.summaryZh,
    sourceNameForEntry(entry),
    includeAssets ? assetSearchText(entry) : '',
  ].filter(Boolean).join(' ');
}

function entryMatchesSearch(entry, { includeAssets = false } = {}) {
  const needle = normalizeSearchText(state.q);
  if (!needle) return true;
  return normalizeSearchText(entrySearchText(entry, { includeAssets })).includes(needle);
}

function contributorSearchText(contributor) {
  return [
    contributor.displayName,
    `${contributor.assetCount || 0} 条`,
    `${contributor.helpfulCount || 0} 有用`,
    `${contributor.helpfulAssets || 0} 受认可`,
    `${contributor.translationCount || 0} 中译`,
    `${contributor.rewriteCount || 0} 草稿`,
    `${contributor.annotationCount || 0} 划线`,
    `${contributor.commentCount || 0} 点评`,
    `${contributor.chatCount || 0} 对话`,
  ].filter(Boolean).join(' ');
}

function visibleContributors() {
  const needle = normalizeSearchText(state.q);
  return (state.contributors || [])
    .filter(contributor => !needle || normalizeSearchText(contributorSearchText(contributor)).includes(needle));
}

function visibleEntries() {
  let list = state.entries;
  if (state.view === 'starred') list = list.filter(e => state.starred.has(e.id));
  if (state.view === 'history') {
    list = list
      .filter(e => state.history.has(e.id))
      .slice()
      .sort((a, b) => (Number(state.history.get(b.id)) || 0) - (Number(state.history.get(a.id)) || 0));
  }
  if (state.view === 'assets') {
    list = list
      .filter(hasEntryAssets)
      .filter(entry => !state.assetFilter || entryHasAssetType(entry, state.assetFilter))
      .filter(entry => entryMatchesSearch(entry, { includeAssets: true }))
      .slice()
      .sort(compareAssetEntries);
  }
  if (state.unreadOnly && state.view !== 'assets') {
    list = list.filter(e => !state.read.has(e.id));
  }
  if (state.listSort === 'hot' && state.view === 'all') {
    list = list
      .slice()
      .sort((a, b) => {
        const scoreDelta = entryQualityScore(b) - entryQualityScore(a);
        return scoreDelta || (Number(b.publishedTs) || 0) - (Number(a.publishedTs) || 0);
      })
      .slice(0, 80);
  }
  return list;
}

function sourceById(id) { return state.sources.find(s => s.id === id); }

function entryAssetItems(entry) {
  const assets = entry && entry.assets ? entry.assets : {};
  const items = [];
  if (assets.translation) items.push({ type: 'translation', label: '中文翻译', count: 0, title: '查看中文翻译' });
  if (assets.rewrite) items.push({ type: 'rewrite', label: '创作草稿', count: 0, title: '查看创作草稿' });
  if (assetCountForType(entry, 'onepage')) items.push({ type: 'onepage', label: '速览', count: 0, title: '查看速览' });
  if (assets.annotations) items.push({ type: 'annotations', label: '划线点评', count: Number(assets.annotations) || 0, title: '查看划线点评' });
  if (assets.comments) items.push({ type: 'comments', label: '人工点评', count: Number(assets.comments) || 0, title: '查看人工点评' });
  if (assets.chatMessages) items.push({ type: 'chat', label: '文章对话', count: Number(assets.chatMessages) || 0, title: '查看文章对话' });
  return items;
}

const ASSET_ICON_NAMES = {
  translation: 'languages',
  rewrite: 'sparkles',
  onepage: 'file-text',
  annotations: 'highlighter',
  comments: 'message-square-text',
  chat: 'bot',
};

function assetOpenOptions(type, itemId = '') {
  const focus = ASSET_FILTER_TYPES.includes(type) ? type : null;
  const id = String(itemId || '').trim();
  return {
    focus,
    aiAssetId: ['translation', 'rewrite', 'onepage'].includes(focus) ? id : '',
    annotationId: focus === 'annotations' ? id : '',
    commentId: focus === 'comments' ? id : '',
    chatMessageId: focus === 'chat' ? id : '',
  };
}

function assetBadgeContent(item) {
  const icon = ASSET_ICON_NAMES[item.type] || 'boxes';
  const count = Number(item.count || 0);
  return `${lucideIcon(icon, { className: 'app-icon asset-badge-icon' })}${count ? `<span class="asset-badge-count">${formatCompactCount(count)}</span>` : ''}`;
}

function assetBadgesHtml(entry, { interactive = false, copyable = false } = {}) {
  return entryAssetItems(entry).map(item => {
    const cls = `asset-badge asset-${item.type}${interactive ? ' asset-jump' : ''}`;
    const accessibleLabel = item.count ? `${item.label} ${formatCompactCount(item.count)}` : item.label;
    const content = assetBadgeContent(item);
    if (!interactive) return `<span class="${cls}" title="${escapeHtml(accessibleLabel)}" aria-label="${escapeHtml(accessibleLabel)}">${content}</span>`;
    const badge = `<button type="button" class="${cls}" data-asset="${item.type}" title="${escapeHtml(item.title)}" aria-label="${escapeHtml(accessibleLabel)}">${content}</button>`;
    if (!copyable) return badge;
    const label = ASSET_FOCUS_LABELS[item.type] || accessibleLabel;
    return `<span class="asset-badge-group">${badge}<button type="button" class="asset-badge-copy" data-asset-copy="${item.type}" title="复制${escapeHtml(label)}链接" aria-label="复制${escapeHtml(label)}链接">${lucideIcon('copy')}</button></span>`;
  }).join('');
}

const ASSET_TYPE_LABELS = {
  translation: '中译',
  rewrite: '草稿',
  onepage: '速览',
  annotations: '划线',
  comments: '点评',
  chat: '对话',
};

const ASSET_DIRECTORY_LABELS = {
  translation: '中文翻译',
  rewrite: '创作草稿',
  onepage: '速览',
  annotations: '划线点评',
  comments: '人工点评',
  chat: '文章对话',
};

function assetDirectoryLabel(type) {
  return ASSET_DIRECTORY_LABELS[type] || ASSET_TYPE_LABELS[type] || '公开';
}

const ASSET_FILTERS = {
  translation: { label: '中译', count: entry => assetCountForType(entry, 'translation'), title: '查看有中文翻译的文章' },
  rewrite: { label: '草稿', count: entry => assetCountForType(entry, 'rewrite'), title: '查看有创作草稿的文章' },
  onepage: { label: '速览', count: entry => assetCountForType(entry, 'onepage'), title: '查看有速览的文章' },
  annotations: { label: '划线', count: entry => assetCountForType(entry, 'annotations'), title: '查看有划线点评的文章' },
  comments: { label: '点评', count: entry => assetCountForType(entry, 'comments'), title: '查看有人工点评的文章' },
  chat: { label: '对话', count: entry => assetCountForType(entry, 'chat'), title: '查看有文章对话的文章' },
};

const ASSET_SORTS = {
  latest: { label: '最新', title: '按最近沉淀时间排序' },
  helpful: { label: '有用', title: '优先显示被读者标记有用的 AI 资产、点评和对话' },
};

const CONTRIBUTOR_SORTS = {
  latest: { label: '最新', title: '按最近沉淀公开资产的时间排序' },
  helpful: { label: '有用', title: '优先显示获得读者有用反馈的贡献主页' },
  assets: { label: '资产', title: '优先显示公开资产数量更多的贡献主页' },
};

function normalizeContributorSort(sort = '') {
  return CONTRIBUTOR_SORTS[sort] ? sort : 'latest';
}

function normalizeAssetSort(sort = '') {
  return sort === 'helpful' ? 'helpful' : 'latest';
}

function normalizeContributorAssetSort(sort = '') {
  return normalizeAssetSort(sort);
}

function normalizeUserAssetSort(sort = '') {
  return normalizeAssetSort(sort);
}

function normalizeDashboardTab(tab = '') {
  const normalized = tab === 'ai' ? 'reading' : tab;
  return DASHBOARD_TABS.includes(normalized) ? normalized : 'profile';
}

function isAdminDashboardTab(tab) {
  return ADMIN_DASHBOARD_TABS.includes(tab);
}

function dashboardTitleFor(tab) {
  return isAdminDashboardTab(tab) ? `${ADMIN_SECTIONS[tab].title} · 管理后台 · Namoo Reader` : '我的空间 · Namoo Reader';
}

function dashboardPathMatches(tab) {
  return window.location.pathname.replace(/\/$/, '') === (isAdminDashboardTab(tab) ? '/admin' : '/me')
    || (!isAdminDashboardTab(tab) && /^\/dashboard\/?$/.test(window.location.pathname));
}

function personalDashboardTab(tab = '') {
  const normalized = normalizeDashboardTab(tab || state.dashboardTab);
  return ADMIN_DASHBOARD_TABS.includes(normalized) ? 'profile' : normalized;
}

function normalizeAdminTab(tab = '') {
  const normalized = normalizeDashboardTab(tab);
  return ADMIN_DASHBOARD_TABS.includes(normalized) ? normalized : DEFAULT_ADMIN_TAB;
}

function userManagementRouteFromParams(params) {
  const status = ['all', 'active', 'disabled'].includes(params.get('status')) ? params.get('status') : 'all';
  const role = ['all', 'user', 'admin'].includes(params.get('role')) ? params.get('role') : 'all';
  const sort = ['created_desc', 'last_login_desc'].includes(params.get('sort')) ? params.get('sort') : 'created_desc';
  const parsedPage = Number.parseInt(params.get('page'), 10);
  return {
    q: String(params.get('q') || '').trim().slice(0, 100),
    status,
    role,
    sort,
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    userId: String(params.get('user') || '').trim(),
  };
}

function applyUserManagementRoute(route) {
  const next = route && route.userManagement ? route.userManagement : userManagementRouteFromParams(new URLSearchParams());
  Object.assign(state.userManagement, next, { detail: null, loaded: false });
  resetUserManagementSubmissions();
}

function resetUserManagementSubmissions(directory = state.userManagement) {
  directory.submissionsRequestSequence += 1;
  directory.allSubmissions = null;
  directory.allSubmissionsLoading = false;
}

function assetTypeCount(entries, type) {
  const def = ASSET_FILTERS[type];
  if (!def) return 0;
  return entries.reduce((sum, entry) => sum + def.count(entry), 0);
}

function assetTotalCount(entries) {
  return Object.keys(ASSET_FILTERS).reduce((sum, type) => sum + assetTypeCount(entries, type), 0);
}

function assetLatestAtForType(entry, type = '') {
  const assets = entry && entry.assets ? entry.assets : {};
  if (!type) return Number(assets.latestAt || 0);
  const itemAt = Number((assets.items && assets.items[type] && assets.items[type][0] && assets.items[type][0].at) || 0);
  const previewAt = Number((assets.previews && assets.previews[type] && assets.previews[type].at) || 0);
  return Math.max(itemAt, previewAt);
}

function assetHelpfulScoreForType(entry, type = '') {
  const assets = entry && entry.assets ? entry.assets : {};
  if (type === 'translation') return Number(assets.translationHelpfulCount) || 0;
  if (type === 'rewrite') return Number(assets.rewriteHelpfulCount) || 0;
  if (type === 'onepage') return Number(assets.onepageHelpfulCount) || 0;
  if (type === 'annotations') return Number(assets.annotationHelpfulCount) || 0;
  if (type === 'comments') return Number(assets.commentHelpfulCount ?? assets.helpfulCount) || 0;
  if (type === 'chat') return Number(assets.chatHelpfulCount) || 0;
  return Number(assets.helpfulCount) || 0;
}

function assetHelpfulItemCount(entry, type = '') {
  const assets = entry && entry.assets ? entry.assets : {};
  if (type === 'translation') return helpfulAiAssetItemCount(assets, 'translation');
  if (type === 'rewrite') return helpfulAiAssetItemCount(assets, 'rewrite');
  if (type === 'onepage') return helpfulAiAssetItemCount(assets, 'onepage');
  if (type === 'annotations') return Number(assets.helpfulAnnotations) || 0;
  if (type === 'comments') return Number(assets.helpfulComments) || 0;
  if (type === 'chat') return Number(assets.helpfulChats) || 0;
  return helpfulAiAssetItemCount(assets, 'translation')
    + helpfulAiAssetItemCount(assets, 'rewrite')
    + helpfulAiAssetItemCount(assets, 'onepage')
    + (Number(assets.helpfulAnnotations) || 0)
    + (Number(assets.helpfulComments) || 0)
    + (Number(assets.helpfulChats) || 0);
}

function compareAssetEntries(a, b) {
  const latestDelta = assetLatestAtForType(b, state.assetFilter) - assetLatestAtForType(a, state.assetFilter);
  if (state.assetSort === 'helpful') {
    const helpfulDelta = assetHelpfulScoreForType(b, state.assetFilter) - assetHelpfulScoreForType(a, state.assetFilter);
    if (helpfulDelta) return helpfulDelta;
    const helpfulCommentDelta = assetHelpfulItemCount(b, state.assetFilter) - assetHelpfulItemCount(a, state.assetFilter);
    if (helpfulCommentDelta) return helpfulCommentDelta;
  }
  return latestDelta || (b.publishedTs || 0) - (a.publishedTs || 0);
}

function assetDashboardStats() {
  const entries = state.entries.filter(hasEntryAssets);
  const latest = entries
    .slice()
    .sort((a, b) => Number(b.assets?.latestAt || 0) - Number(a.assets?.latestAt || 0))[0] || null;
  const counts = Object.fromEntries(Object.keys(ASSET_FILTERS).map(type => [type, assetTypeCount(entries, type)]));
  const helpfulTotal = entries.reduce((sum, entry) => sum + assetHelpfulScoreForType(entry), 0);
  const helpfulEntries = entries.reduce((sum, entry) => sum + (assetHelpfulScoreForType(entry) > 0 ? 1 : 0), 0);
  return {
    entries,
    latest,
    counts,
    helpfulEntries,
    helpfulTotal,
    totalAssets: Object.values(counts).reduce((sum, count) => sum + count, 0),
  };
}

function renderAssetDashboard() {
  const dashboard = $('#asset-dashboard');
  if (!dashboard) return;
  dashboard.classList.add('hidden');
}

function assetActivityLabel(entry) {
  if (state.view !== 'assets') return '';
  const assets = entry && entry.assets ? entry.assets : {};
  if (state.assetSort === 'helpful' && assetHelpfulScoreForType(entry, state.assetFilter) > 0) {
    const helpful = assetHelpfulScoreForType(entry, state.assetFilter);
    const latest = assetLatestAtForType(entry, state.assetFilter);
    return `有用 ${helpful} 次${latest ? ` · 最近沉淀 ${formatAssetTime(latest)}` : ''}`;
  }
  if (state.assetFilter) {
    const filteredAt = assetLatestAtForType(entry, state.assetFilter);
    if (!filteredAt) return '';
    const filteredLabel = ASSET_TYPE_LABELS[state.assetFilter] || '资产';
    return `${filteredLabel} · 最近沉淀 ${formatAssetTime(filteredAt)}`;
  }
  if (!assets.latestAt) return '';
  const types = Array.isArray(assets.latestTypes) ? assets.latestTypes : [];
  const labels = types.map(type => ASSET_TYPE_LABELS[type]).filter(Boolean);
  const prefix = labels.length ? labels.join(' / ') : '资产';
  return `${prefix} · 最近沉淀 ${formatAssetTime(assets.latestAt)}`;
}

function entryHistoryLabel(entry) {
  if (state.view !== 'history' || !entry || !state.history.has(entry.id)) return '';
  return `最近阅读 ${formatAssetTime(state.history.get(entry.id))}`;
}

function hotEntryLabel(entry) {
  if (state.view !== 'all' || state.listSort !== 'hot') return '';
  const q = qScoreParts(entry);
  const stats = entryStats(entry);
  const parts = [
    `QScore ${q.score.toFixed(1)}`,
    stats.likeCount ? `赞 ${formatCompactCount(stats.likeCount)}` : '',
    stats.dislikeCount ? `负反馈 ${formatCompactCount(stats.dislikeCount)}` : '',
    stats.favoriteCount ? `收藏 ${formatCompactCount(stats.favoriteCount)}` : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

function assetPreviewForEntry(entry) {
  if (state.view !== 'assets') return null;
  if (
    state.assetSort === 'helpful'
    && !state.assetFilter
    && entry?.assets?.topHelpfulAsset
  ) {
    return entry.assets.topHelpfulAsset;
  }
  if (
    state.assetSort === 'helpful'
    && state.assetFilter === 'translation'
    && entry?.assets?.topHelpfulTranslation
  ) {
    return entry.assets.topHelpfulTranslation;
  }
  if (
    state.assetSort === 'helpful'
    && state.assetFilter === 'rewrite'
    && entry?.assets?.topHelpfulRewrite
  ) {
    return entry.assets.topHelpfulRewrite;
  }
  if (
    state.assetSort === 'helpful'
    && state.assetFilter === 'onepage'
    && entry?.assets?.topHelpfulOnepage
  ) {
    return entry.assets.topHelpfulOnepage;
  }
  if (
    state.assetSort === 'helpful'
    && state.assetFilter === 'annotations'
    && entry?.assets?.topHelpfulAnnotation
  ) {
    return entry.assets.topHelpfulAnnotation;
  }
  if (
    state.assetSort === 'helpful'
    && state.assetFilter === 'comments'
    && entry?.assets?.topHelpfulComment
  ) {
    return entry.assets.topHelpfulComment;
  }
  if (
    state.assetSort === 'helpful'
    && state.assetFilter === 'chat'
    && entry?.assets?.topHelpfulChat
  ) {
    return entry.assets.topHelpfulChat;
  }
  return assetPreviewForType(entry, state.assetFilter);
}

function assetPreviewForType(entry, type = '') {
  const assets = entry && entry.assets ? entry.assets : {};
  const previews = assets.previews || {};
  const preview = type && previews[type] ? previews[type] : assets.preview;
  if (!preview || !preview.type || !preview.text) return null;
  return preview;
}

function assetPreviewDisplay(preview) {
  const type = ASSET_FILTER_TYPES.includes(preview && preview.type) ? preview.type : 'comments';
  const baseLabel = ASSET_TYPE_LABELS[type] || '资产';
  if (type === 'comments') {
    const display = commentDisplayParts(preview.text);
    return {
      type,
      label: display.label ? `${baseLabel} · ${display.label}` : baseLabel,
      text: display.body || preview.text,
      commentType: display.type,
    };
  }
  if (type === 'chat') {
    const roleLabel = preview.role === 'user' ? '提问' : preview.role === 'assistant' ? '回答' : '';
    return {
      type,
      label: roleLabel ? `${baseLabel} · ${roleLabel}` : baseLabel,
      text: preview.text,
      commentType: '',
    };
  }
  return {
    type,
    label: baseLabel,
    text: preview.text,
    commentType: '',
  };
}

function assetPreviewHtml(preview) {
  const display = assetPreviewDisplay(preview);
  const { type, label } = display;
  const helpfulMeta = Number(preview.helpfulCount || 0) > 0
    ? `有用 ${Number(preview.helpfulCount || 0)}`
    : '';
  const meta = [preview.author, preview.model, helpfulMeta, formatAssetTime(preview.at)].filter(Boolean).join(' · ');
  const itemId = preview.id ? ` data-asset-item-id="${escapeHtml(preview.id)}"` : '';
  const copyItemId = preview.id ? ` data-asset-item-id="${escapeHtml(preview.id)}"` : '';
  return `
    <div class="entry-asset-preview-row">
      <button type="button" class="entry-asset-preview asset-preview-${type}" data-asset="${escapeHtml(type)}"${itemId} title="查看${escapeHtml(label)}资产">
        <span class="entry-asset-preview-type">${escapeHtml(label)}</span>
        <span class="entry-asset-preview-text">${escapeHtml(display.text)}</span>
        ${meta ? `<span class="entry-asset-preview-meta">${escapeHtml(meta)}</span>` : ''}
      </button>
      <button type="button" class="entry-asset-preview-copy" data-asset-preview-copy-content="${escapeHtml(type)}"${copyItemId} title="复制${escapeHtml(label)}内容" aria-label="复制${escapeHtml(label)}内容">${lucideIcon('file-text')}</button>
      <button type="button" class="entry-asset-preview-copy" data-asset-preview-copy="${escapeHtml(type)}"${copyItemId} title="复制${escapeHtml(label)}链接" aria-label="复制${escapeHtml(label)}链接">${lucideIcon('copy')}</button>
    </div>`;
}

function assetItemListHtml(entry) {
  if (state.view !== 'assets' || !ASSET_FILTER_TYPES.includes(state.assetFilter)) return '';
  const assets = entry && entry.assets ? entry.assets : {};
  let items = (assets.items && assets.items[state.assetFilter]) || [];
  if (state.assetSort === 'helpful') {
    const top = state.assetFilter === 'chat'
      ? assets.topHelpfulChat
      : state.assetFilter === 'translation'
        ? assets.topHelpfulTranslation
      : state.assetFilter === 'rewrite'
        ? assets.topHelpfulRewrite
        : state.assetFilter === 'onepage'
          ? assets.topHelpfulOnepage
          : state.assetFilter === 'annotations'
            ? assets.topHelpfulAnnotation
            : assets.topHelpfulComment;
    const byId = new Map();
    for (const item of [top, ...items]) {
      const key = item && item.id ? item.id : `${item && item.at}:${item && item.text}`;
      if (item && key && !byId.has(key)) byId.set(key, item);
    }
    items = [...byId.values()]
      .sort((a, b) => (Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0)) || (Number(b.at || 0) - Number(a.at || 0)))
      .slice(0, 3);
  }
  if (!items.length) return '';
  const total = assetCountForType(entry, state.assetFilter);
  const label = ASSET_TYPE_LABELS[state.assetFilter] || '资产';
  const more = total > items.length && ['annotations', 'comments', 'chat'].includes(state.assetFilter)
    ? `<button type="button" class="entry-asset-more" data-asset="${escapeHtml(state.assetFilter)}">查看全部 ${total} 条${escapeHtml(label)}</button>`
    : total > items.length
      ? `<span class="entry-asset-more">还有 ${total - items.length} 条${escapeHtml(label)}</span>`
    : '';
  return `<div class="entry-asset-items">
    ${items.map(item => assetPreviewHtml(item)).join('')}
    ${more}
  </div>`;
}

function entryPrimaryAssetType(entry) {
  const assets = entry && entry.assets ? entry.assets : {};
  const latestTypes = Array.isArray(assets.latestTypes) ? assets.latestTypes : [];
  const latest = latestTypes.find(type => ASSET_FILTER_TYPES.includes(type) && entryHasAssetType(entry, type));
  if (latest) return latest;
  return ASSET_FILTER_TYPES.find(type => entryHasAssetType(entry, type)) || '';
}

function latestAssetActivity(limit = 4) {
  return state.entries
    .filter(entry => hasEntryAssets(entry) && Number(entry.assets?.latestAt || 0) > 0)
    .slice()
    .sort((a, b) => {
      const assetDelta = Number(b.assets?.latestAt || 0) - Number(a.assets?.latestAt || 0);
      return assetDelta || (b.publishedTs || 0) - (a.publishedTs || 0);
    })
    .slice(0, limit)
    .map(entry => {
      const type = entryPrimaryAssetType(entry);
      const latestTypes = Array.isArray(entry.assets?.latestTypes) ? entry.assets.latestTypes : [];
      const labels = latestTypes.map(item => ASSET_TYPE_LABELS[item]).filter(Boolean);
      const preview = assetPreviewForType(entry, type);
      const previewMeta = preview
        ? [preview.author, preview.model].filter(Boolean).join(' · ')
        : '';
      return {
        entry,
        type,
        labels: labels.length ? labels.join(' / ') : (ASSET_TYPE_LABELS[type] || '资产'),
        preview,
        previewMeta,
      };
    });
}

function isHomeScope() {
  return state.view === 'all'
    && state.listSort === 'latest'
    && !state.unreadOnly
    && !state.filterSource
    && !state.filterCategory
    && !state.q;
}

function homeAssetActivityItems(limit = 24) {
  return latestAssetActivity(limit).filter(item => item.type);
}

function renderEntryPaneTabs() {
  const tabs = $('#entry-pane-tabs');
  if (!tabs) return;
  const show = isHomeScope() && state.entries.length > 0;
  tabs.classList.toggle('hidden', !show);
  if (!show) return;
  const assetCount = homeAssetActivityItems(1000).length;
  const entryCount = state.entries.length;
  $('#home-entry-count').textContent = entryCount;
  $('#home-asset-count').textContent = assetCount;
  $$('#entry-pane-tabs [data-home-tab]').forEach(btn => {
    const active = btn.dataset.homeTab === state.homeTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}

function currentEntryScopeLabel() {
  if (state.filterSource) return sourceById(state.filterSource)?.name || '当前订阅源';
  if (state.filterCategory) return CATEGORY_LABELS[state.filterCategory] || '当前类型';
  if (state.view === 'starred') return '收藏';
  if (state.view === 'history') return '浏览记录';
  if (state.view === 'assets') return state.assetFilter ? `${assetDirectoryLabel(state.assetFilter)}资产` : '公开资产';
  if (state.view === 'contributors') return '贡献榜';
  return '全部';
}

function renderListControls() {
  const homeAssets = isHomeScope() && state.homeTab === 'assets';
  const entryListVisible = state.view !== 'assets' && state.view !== 'contributors' && !homeAssets;
  const sortVisible = state.view === 'all' && !homeAssets;
  const scope = currentEntryScopeLabel();

  const sort = $('.list-sort-toggle');
  if (sort) sort.classList.toggle('hidden', !sortVisible);
  $$('[data-list-sort]').forEach(btn => {
    const active = btn.dataset.listSort === state.listSort;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const unread = $('#unread-only-btn');
  if (unread) {
    unread.classList.toggle('hidden', !entryListVisible);
    unread.classList.toggle('active', state.unreadOnly);
    unread.setAttribute('aria-pressed', state.unreadOnly ? 'true' : 'false');
    unread.title = state.unreadOnly ? `显示${scope}中的全部文章` : `仅显示${scope}中的未读文章`;
    unread.setAttribute('aria-label', unread.title);
  }

  const markRead = $('#mark-read-btn');
  if (markRead) {
    markRead.classList.toggle('hidden', !entryListVisible);
    markRead.title = `将${scope}中的可见文章标为已读`;
    markRead.setAttribute('aria-label', markRead.title);
  }

  syncListCount();
  renderSourceRefreshButton();
}

function selectListSort(sort = 'latest') {
  state.listSort = sort === 'hot' ? 'hot' : 'latest';
  state.entryLimit = ENTRY_PAGE_SIZE;
  state.homeTab = 'entries';
  updateListTitle();
  renderList();
}

function toggleUnreadOnly() {
  state.unreadOnly = !state.unreadOnly;
  state.entryLimit = ENTRY_PAGE_SIZE;
  state.homeTab = 'entries';
  updateListTitle();
  renderList();
}

function assetActivityItemHtml({ entry, type, labels, preview, previewMeta }, { large = false } = {}) {
  const src = sourceById(entry.sourceId);
  const itemId = preview && preview.id ? ` data-asset-item-id="${escapeHtml(preview.id)}"` : '';
  const previewDisplay = preview ? assetPreviewDisplay(preview) : null;
  const previewText = previewDisplay && previewDisplay.text ? previewDisplay.text : '';
  const labelText = previewDisplay && previewDisplay.commentType && labels === ASSET_TYPE_LABELS.comments
    ? previewDisplay.label
    : labels;
  const helpfulMeta = preview && Number(preview.helpfulCount || 0) > 0
    ? `有用 ${Number(preview.helpfulCount || 0)}`
    : '';
  const meta = [src && src.name, previewMeta, helpfulMeta, formatAssetTime(entry.assets.latestAt)].filter(Boolean).join(' · ');
  return `<button type="button" class="asset-activity-item${large ? ' asset-activity-item-large' : ''} asset-activity-${type}" data-asset-entry="${escapeHtml(entry.id)}" data-asset-focus="${escapeHtml(type)}"${itemId}>
    <span class="asset-activity-type">${escapeHtml(labelText)}</span>
    <strong>${escapeHtml(entry.titleZh || entry.title || '无标题')}</strong>
    ${previewText ? `<span class="asset-activity-preview">${escapeHtml(previewText)}</span>` : ''}
    <span class="asset-activity-meta">${escapeHtml(meta)}</span>
  </button>`;
}

function renderHomeAssetActivityList(el) {
  const items = homeAssetActivityItems(30);
  el.classList.add('home-asset-activity-list');
  if (!items.length) {
    el.innerHTML = '<div class="list-empty">还没有公开资产动态<br/>翻译、创作草稿、点评或对话后会出现在这里</div>';
    return;
  }
  const { totalAssets, entries, helpfulTotal } = assetDashboardStats();
  el.innerHTML = `
    <div class="home-asset-hero">
      <div>
        <span>公开资产动态</span>
        <strong>${totalAssets} 条资产 · ${entries.length} 篇文章</strong>
        <em>${helpfulTotal ? `读者标记有用 ${helpfulTotal} 次` : '按最新沉淀排序'}</em>
      </div>
      <button type="button" class="ghost-btn" data-asset-open-all>全部资产</button>
    </div>
    <div class="home-asset-activity-grid">
      ${items.map(item => assetActivityItemHtml(item, { large: true })).join('')}
    </div>`;
}

async function openAssetActivityButton(btn) {
  if (!btn) return;
  const entry = state.entries.find(item => item.id === btn.dataset.assetEntry);
  if (!entry) return;
  const focus = btn.dataset.assetFocus;
  const itemId = btn.dataset.assetItemId || '';
  await openEntry(entry, assetOpenOptions(focus, itemId));
}

function renderAssetActivityStrip() {
  const el = $('#asset-activity-strip');
  if (!el) return;
  el.classList.remove('asset-filter-strip', 'qscore-strip');
  if (state.view === 'assets') {
    const { entries, latest, counts, totalAssets } = assetDashboardStats();
    const total = entries.length;
    const allActiveEntries = state.assetFilter
      ? entries.filter(entry => entryHasAssetType(entry, state.assetFilter))
      : entries;
    const scopedEntries = state.q
      ? allActiveEntries.filter(entry => entryMatchesSearch(entry, { includeAssets: true }))
      : allActiveEntries;
    const activeAssetCount = state.assetFilter ? assetTypeCount(scopedEntries, state.assetFilter) : assetTotalCount(scopedEntries);
    const activeEntryCount = scopedEntries.length;
    const activeLabel = state.assetFilter ? `${assetDirectoryLabel(state.assetFilter)}资产` : '公开资产';
    el.classList.toggle('hidden', !total && !state.assetFilter);
    if (!total && !state.assetFilter) {
      el.innerHTML = '';
      return;
    }
    el.classList.add('asset-filter-strip');
    const activeLatest = scopedEntries
      .slice()
      .sort((a, b) => assetLatestAtForType(b, state.assetFilter) - assetLatestAtForType(a, state.assetFilter))[0] || null;
    const activeLatestAt = activeLatest ? assetLatestAtForType(activeLatest, state.assetFilter) : 0;
    const latestTypes = !state.assetFilter && latest && Array.isArray(latest.assets?.latestTypes)
      ? latest.assets.latestTypes.map(type => ASSET_TYPE_LABELS[type]).filter(Boolean)
      : [];
    const latestLabel = state.assetFilter
      ? (ASSET_TYPE_LABELS[state.assetFilter] || '资产')
      : (latestTypes.length ? latestTypes.join(' / ') : '资产');
    const latestText = activeLatestAt
      ? `${latestLabel} · ${formatAssetTime(activeLatestAt)}`
      : '暂无沉淀';
    const activeHelpfulCount = scopedEntries.reduce((sum, entry) => sum + assetHelpfulScoreForType(entry, state.assetFilter), 0);
    const sortText = state.assetSort === 'helpful'
      ? (activeHelpfulCount ? `有用 ${activeHelpfulCount} 次` : '暂无有用标记')
      : '按最新沉淀';
    const scopeText = `${activeAssetCount} 条 · ${activeEntryCount} 篇文章`;
    const statusText = state.q
      ? `匹配 ${scopeText} · ${sortText} · ${latestText}`
      : `${scopeText} · ${sortText} · ${latestText}`;
    const feedHref = `${state.assetFilter ? `/assets/${state.assetFilter}.xml` : '/assets.xml'}${state.assetSort === 'helpful' ? '?sort=helpful' : ''}`;
    const sortButtons = Object.entries(ASSET_SORTS).map(([sort, def]) => `
      <button type="button" class="asset-sort-btn${state.assetSort === sort ? ' active' : ''}" data-asset-sort="${escapeHtml(sort)}" aria-pressed="${state.assetSort === sort ? 'true' : 'false'}" title="${escapeHtml(def.title)}">${escapeHtml(def.label)}</button>
    `).join('');
    const chips = [
      `<button type="button" class="asset-filter-chip${!state.assetFilter ? ' active' : ''}" data-asset-strip-filter="" title="查看全部公开资产">
        <span>全部</span><strong>${totalAssets}</strong>
      </button>`,
      ...Object.entries(ASSET_FILTERS).map(([type, def]) => {
        const count = counts[type] || 0;
        return `<button type="button" class="asset-filter-chip asset-filter-${type}${state.assetFilter === type ? ' active' : ''}" data-asset-strip-filter="${escapeHtml(type)}" ${count ? '' : 'disabled'} title="${escapeHtml(count ? def.title : '暂无这类资产')}">
          <span>${escapeHtml(def.label)}</span><strong>${count}</strong>
        </button>`;
      }),
    ];
    el.innerHTML = `
      <div class="asset-filter-head">
        <span>${escapeHtml(activeLabel)}</span>
        <strong>${activeAssetCount} 条</strong>
        <em>${escapeHtml(statusText)}</em>
        <button type="button" class="asset-copy-link" data-asset-copy-list title="复制当前资产页链接" aria-label="复制当前资产页链接">${lucideIcon('copy')}</button>
        <a class="asset-feed-link" href="${escapeHtml(feedHref)}" target="_blank" rel="noopener" title="订阅公开资产 RSS">RSS</a>
      </div>
      <div class="asset-sort-row">
        <span>排序</span>
        <div class="asset-sort-toggle" role="group" aria-label="公开资产排序">${sortButtons}</div>
      </div>
      <div class="asset-filter-list" aria-label="资产类型筛选">
        ${chips.join('')}
      </div>`;
    return;
  }
  if (state.view === 'contributors') {
    const total = (state.contributors || []).length;
    const list = visibleContributors();
    const contributorCount = list.length;
    const assetCount = list.reduce((sum, contributor) => sum + (Number(contributor.assetCount) || 0), 0);
    const helpfulCount = list.reduce((sum, contributor) => sum + (Number(contributor.helpfulCount) || 0), 0);
    const helpfulContributors = list.reduce((sum, contributor) => sum + (Number(contributor.helpfulCount) > 0 ? 1 : 0), 0);
    const latestAt = list.reduce((latest, contributor) => Math.max(latest, Number(contributor.latestAt) || 0), 0);
    el.classList.toggle('hidden', !total && !state.q);
    if (!total && !state.q) {
      el.innerHTML = '';
      return;
    }
    el.classList.add('asset-filter-strip');
    const latestText = latestAt ? `最近 ${formatAssetTime(latestAt)}` : '暂无沉淀';
    const sortText = state.contributorSort === 'helpful'
      ? (helpfulCount ? `有用 ${helpfulCount} 次` : '暂无有用标记')
      : state.contributorSort === 'assets'
      ? '按资产数'
      : '按最新沉淀';
    const statusText = state.q
      ? `匹配 ${contributorCount} 人 · ${assetCount} 条资产 · ${sortText} · ${latestText}`
      : `${contributorCount} 人 · ${assetCount} 条资产 · ${helpfulContributors} 人获认可 · ${sortText} · ${latestText}`;
    const sortButtons = Object.entries(CONTRIBUTOR_SORTS).map(([sort, def]) => `
      <button type="button" class="asset-sort-btn${state.contributorSort === sort ? ' active' : ''}" data-contributor-sort="${escapeHtml(sort)}" aria-pressed="${state.contributorSort === sort ? 'true' : 'false'}" title="${escapeHtml(def.title)}">${escapeHtml(def.label)}</button>
    `).join('');
    el.innerHTML = `
      <div class="asset-filter-head">
        <span>贡献榜</span>
        <strong>${contributorCount} 人</strong>
        <em>${escapeHtml(statusText)}</em>
      </div>
      <div class="asset-sort-row">
        <span>排序</span>
        <div class="asset-sort-toggle" role="group" aria-label="贡献榜排序">${sortButtons}</div>
      </div>`;
    return;
  }
  el.classList.add('hidden');
  el.innerHTML = '';
}

function mergeAssets(entry, patch = {}) {
  return {
    translation: false,
    rewrite: false,
    onepage: false,
    comments: 0,
    annotations: 0,
    chatMessages: 0,
    latestAt: 0,
    latestTypes: [],
    preview: null,
    previews: {},
    items: {},
    translationCount: 0,
    rewriteCount: 0,
    helpfulCount: 0,
    commentHelpfulCount: 0,
    annotationHelpfulCount: 0,
    chatHelpfulCount: 0,
    translationHelpfulCount: 0,
    rewriteHelpfulCount: 0,
    helpfulComments: 0,
    helpfulAnnotations: 0,
    helpfulChats: 0,
    helpfulAssets: 0,
    topHelpfulComment: null,
    topHelpfulAnnotation: null,
    topHelpfulChat: null,
    topHelpfulTranslation: null,
    topHelpfulRewrite: null,
    topHelpfulOnepage: null,
    topHelpfulAsset: null,
    ...(entry && entry.assets ? entry.assets : {}),
    ...patch,
  };
}

function renderReaderAssets(entry = state.activeEntry) {
  const el = $('#reader-assets');
  const html = assetBadgesHtml(entry, { interactive: true });
  el.innerHTML = html;
  el.classList.toggle('hidden', true);
}

function setReaderAssetsExpanded(expanded) {
  state.readerAssetsExpanded = Boolean(expanded);
  renderReaderAssetSummary();
}

function updateReaderAssetsToggle(count = 0) {
  const btn = $('#reader-assets-toggle');
  if (!btn) return;
  btn.classList.toggle('hidden', !count);
  btn.disabled = !count;
  btn.setAttribute('aria-expanded', state.readerAssetsExpanded ? 'true' : 'false');
  btn.textContent = state.readerAssetsExpanded ? '收起资产' : `资产导航 ${count}`;
}

function assetMetaLine(parts) {
  return parts.filter(Boolean).join(' · ') || '正在加载详情';
}

function assetSummaryText(value, max = 150) {
  const text = String(value || '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

function readerAssetPreview(entry, type, fallback = '') {
  const direct = assetSummaryText(type === 'comments' ? commentDisplayParts(fallback).body : fallback);
  if (direct) return direct;
  const preview = assetPreviewForType(entry, type);
  return assetSummaryText(preview ? assetPreviewDisplay(preview).text : '');
}

function readerAssetPreviewMeta(entry, type, leading = []) {
  const preview = assetPreviewForType(entry, type);
  if (!preview) return '';
  const helpfulMeta = Number(preview.helpfulCount || 0) > 0
    ? `有用 ${Number(preview.helpfulCount || 0)}`
    : '';
  const meta = [preview.author, preview.model, helpfulMeta, formatAssetTime(preview.at)].filter(Boolean);
  return meta.length ? assetMetaLine([...leading, ...meta]) : '';
}

function assetHelpfulMeta(asset) {
  const count = Number(asset && asset.helpfulCount) || 0;
  return count > 0 ? `有用 ${count}` : '';
}

function readerAssetSummaryLabel(entry, type, fallback) {
  const preview = assetPreviewForType(entry, type);
  const display = preview ? assetPreviewDisplay(preview) : null;
  return display && display.commentType ? display.label : fallback;
}

function latestAssetItem(items, pickLast = false) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!list.length) return null;
  return pickLast ? list[list.length - 1] : list[0];
}

function renderReaderAssetSummary(entry = state.activeEntry) {
  const el = $('#reader-asset-summary');
  if (!entry) {
    el.classList.add('hidden');
    el.innerHTML = '';
    updateReaderAssetsToggle(0);
    return;
  }
  const assets = mergeAssets(entry);
  const rows = [];
  const translation = state.translation && state.translation.entryId === entry.id ? state.translation : null;
  const rewrite = state.rewrite && state.rewrite.entryId === entry.id ? state.rewrite : null;
  const onepage = state.onepage && state.onepage.entryId === entry.id && state.onepage.visibility === 'public' ? state.onepage : null;
  const annotations = (state.annotations || []).filter(annotation => annotation.entryId === entry.id);
  const comments = (state.comments || []).filter(comment => comment.entryId === entry.id);
  const messages = (state.agentMessages || []).filter(message => !message.entryId || message.entryId === entry.id);

  if (assets.translation) {
    const total = assetCountForType(entry, 'translation');
    const firstTranslatedParagraph = translation && Array.isArray(translation.content)
      ? translation.content.map(translationPairText).find(Boolean)
      : '';
    rows.push({
      type: 'translation',
      label: '中文翻译',
      value: translation ? assetMetaLine([total > 1 ? `${total} 条` : '', translation.createdBy, translation.model, assetHelpfulMeta(translation), formatAssetTime(translation.updatedAt)]) : (readerAssetPreviewMeta(entry, 'translation', [total > 1 ? `${total} 条` : '']) || '正在加载详情'),
      preview: readerAssetPreview(entry, 'translation', firstTranslatedParagraph),
    });
  }
  if (assets.rewrite) {
    const total = assetCountForType(entry, 'rewrite');
    const copy = rewriteUiCopy(entry);
    rows.push({
      type: 'rewrite',
      label: copy.asset,
      value: rewrite ? assetMetaLine([total > 1 ? `${total} 条` : '', rewrite.createdBy, rewrite.model, assetHelpfulMeta(rewrite), formatAssetTime(rewrite.updatedAt)]) : (readerAssetPreviewMeta(entry, 'rewrite', [total > 1 ? `${total} 条` : '']) || '正在加载详情'),
      preview: readerAssetPreview(entry, 'rewrite', rewrite && rewrite.body),
    });
  }
  if (assets.onepage) {
    const total = assetCountForType(entry, 'onepage');
    rows.push({
      type: 'onepage',
      label: '速览',
      value: onepage ? assetMetaLine([total > 1 ? `${total} 条` : '', onepage.author, onepage.model, assetHelpfulMeta(onepage), formatAssetTime(onepage.publishedAt || onepage.createdAt)]) : (readerAssetPreviewMeta(entry, 'onepage', [total > 1 ? `${total} 条` : '']) || '正在加载详情'),
      preview: readerAssetPreview(entry, 'onepage', onepage && onepage.previewText),
    });
  }
  if (assets.comments) {
    const latest = [...comments].sort((a, b) =>
      Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0)
    )[0] || null;
    const helpfulMeta = latest && Number(latest.helpfulCount || 0) > 0 ? `有用 ${Number(latest.helpfulCount || 0)}` : '';
    rows.push({
      type: 'comments',
      label: readerAssetSummaryLabel(entry, 'comments', '人工点评'),
      value: latest ? assetMetaLine([`${assets.comments} 条`, latest.author, helpfulMeta, formatAssetTime(latest.updatedAt || latest.createdAt)]) : (readerAssetPreviewMeta(entry, 'comments', [`${assets.comments} 条`]) || `${assets.comments} 条 · 正在加载详情`),
      preview: readerAssetPreview(entry, 'comments', latest && latest.body),
    });
  }
  if (assets.annotations) {
    const latest = [...annotations].sort((a, b) =>
      Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0)
    )[0] || null;
    const helpfulMeta = latest && Number(latest.helpfulCount || 0) > 0 ? `有用 ${Number(latest.helpfulCount || 0)}` : '';
    const replyMeta = latest && Number(latest.replyCount || 0) > 0 ? `回复 ${Number(latest.replyCount || 0)}` : '';
    rows.push({
      type: 'annotations',
      label: readerAssetSummaryLabel(entry, 'annotations', '划线点评'),
      value: latest ? assetMetaLine([`${assets.annotations} 条`, latest.author, ANNOTATION_SURFACE_LABELS[latest.surface], helpfulMeta, replyMeta, formatAssetTime(latest.updatedAt || latest.createdAt)]) : (readerAssetPreviewMeta(entry, 'annotations', [`${assets.annotations} 条`]) || `${assets.annotations} 条 · 正在加载详情`),
      preview: readerAssetPreview(entry, 'annotations', latest && `${latest.quote} ${latest.body}`),
    });
  }
  if (assets.chatMessages) {
    const latest = latestAssetItem(messages, true);
    const helpfulMeta = latest && Number(latest.helpfulCount || 0) > 0 ? `有用 ${Number(latest.helpfulCount || 0)}` : '';
    rows.push({
      type: 'chat',
      label: '文章对话',
      value: latest ? assetMetaLine([`${assets.chatMessages} 条`, latest.author, helpfulMeta, formatAssetTime(latest.createdAt)]) : (readerAssetPreviewMeta(entry, 'chat', [`${assets.chatMessages} 条`]) || `${assets.chatMessages} 条 · 正在加载详情`),
      preview: readerAssetPreview(entry, 'chat', latest && latest.content),
    });
  }

  updateReaderAssetsToggle(rows.length);
  el.innerHTML = rows.map(row => `
    <div class="asset-summary-row asset-summary-${row.type}">
      <button type="button" class="asset-summary-item" data-asset-summary="${row.type}">
        <span>${escapeHtml(row.label)}</span>
        <strong>${escapeHtml(row.value)}</strong>
        ${row.preview ? `<em class="asset-summary-preview">${escapeHtml(row.preview)}</em>` : ''}
      </button>
      <button type="button" class="asset-summary-copy" data-asset-copy="${row.type}" title="复制${escapeHtml(row.label)}链接" aria-label="复制${escapeHtml(row.label)}链接">${lucideIcon('copy')}</button>
    </div>`).join('');
  el.classList.toggle('hidden', !rows.length || !state.readerAssetsExpanded);
  renderArticleInfoPanel();
}

function renderArticleInfoPanel(entry = state.activeEntry) {
  const titleEl = $('#article-info-title');
  const body = $('#article-info-body');
  const workbenchTitle = $('#context-workbench-title');
  if (!entry) {
    if (workbenchTitle) workbenchTitle.textContent = '讨论、伴读和文章信号';
    if (!titleEl || !body) return;
    titleEl.textContent = '未选择文章';
    body.innerHTML = '<div class="article-info-empty">选择一篇文章后，这里会显示来源、链接、资产和反馈信号。</div>';
    return;
  }
  const src = sourceById(entry.sourceId);
  const stats = entryStats(entry);
  const assets = mergeAssets(entry);
  const assetItems = entryAssetItems(entry);
  const qScore = qScoreParts(entry);
  const canonicalUrl = readerUrlFor(entry, state.readerTab, readerShareFocus(), state.readerAssetId).href;
  if (workbenchTitle) workbenchTitle.textContent = plainSnippet(entry.titleZh || entry.title || '当前文章', 28);
  if (!titleEl || !body) return;
  titleEl.textContent = entry.titleZh || entry.title || '无标题';
  const originalState = hasUsableOriginalContent(entry)
    ? '已保存完整原文'
    : entry.originalFetchAttemptedAt
      ? `获取失败 · ${entry.originalFetchError || '可重试'}`
      : '可尝试获取原文';
  const assetRows = assetItems.length
    ? assetItems.map(item => `
      <button type="button" class="article-info-asset asset-${item.type}" data-info-asset="${escapeHtml(item.type)}">
        <span>${escapeHtml(item.type === 'rewrite' ? rewriteUiCopy(entry).asset : (ASSET_FOCUS_LABELS[item.type] || item.label))}</span>
        <strong>${escapeHtml(String(assetCountForType(entry, item.type) || 1))}</strong>
      </button>`).join('')
    : '<span class="article-info-muted">暂无公开资产</span>';
  body.innerHTML = `
    <div class="article-info-group">
      <span class="article-info-label">来源</span>
      <div class="article-info-source">${src ? faviconHtml(src.siteUrl, src.name, 16) : ''}<strong>${escapeHtml(src ? src.name : entry.sourceId || '未知来源')}</strong></div>
      <div class="article-info-meta">${escapeHtml([entry.author, entry.published ? new Date(entry.published).toLocaleString('zh-CN') : '未知日期'].filter(Boolean).join(' · '))}</div>
    </div>
    <div class="article-info-grid">
      <div><span>访问</span><strong>${escapeHtml(formatCompactCount(stats.viewCount) || '0')}</strong></div>
      <div><span>收藏</span><strong>${escapeHtml(formatCompactCount(stats.favoriteCount) || '0')}</strong></div>
      <div><span>赞</span><strong>${escapeHtml(formatCompactCount(stats.likeCount) || '0')}</strong></div>
    </div>
    <div class="article-info-group article-qscore">
      <span class="article-info-label">QScore</span>
      <div class="article-qscore-head">
        <strong>${escapeHtml(qScore.score.toFixed(1))}</strong>
        <span>质量信号 ${escapeHtml(qScore.positive.toFixed(1))} · 降权 ${escapeHtml(qScore.negative.toFixed(1))} · 时间衰减 ÷${escapeHtml(qScore.decay.toFixed(2))}</span>
      </div>
      <div class="article-qscore-parts">${qScore.parts.map(part => `<span>${escapeHtml(part)}</span>`).join('')}</div>
    </div>
    <div class="article-info-group">
      <span class="article-info-label">原文状态</span>
      <strong>${escapeHtml(originalState)}</strong>
      ${assets.latestAt ? `<div class="article-info-meta">最近资产：${escapeHtml(formatAssetTime(assets.latestAt))}</div>` : ''}
    </div>
    <div class="article-info-group">
      <span class="article-info-label">公开资产</span>
      <div class="article-info-assets">${assetRows}</div>
    </div>
    <div class="article-info-actions">
      <a class="ghost-btn" href="${escapeHtml(entry.link || '#')}" target="_blank" rel="noopener">${iconButtonLabel('external-link', '打开原文')}</a>
      <button type="button" class="ghost-btn" data-info-copy="${escapeHtml(canonicalUrl)}">${iconButtonLabel('copy', '复制链接')}</button>
    </div>`;
}

function scrollReaderTarget(selector, { behavior = 'smooth', offset = 12 } = {}) {
  const target = $(selector);
  if (!target) return;
  const pane = $('#reader-pane');
  if (pane && pane.contains(target)) {
    const paneRect = pane.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const top = pane.scrollTop + targetRect.top - paneRect.top - offset;
    pane.scrollTo({ top: Math.max(0, top), behavior });
    return;
  }
  target.scrollIntoView({ behavior, block: 'start' });
}

function performArticleAssetJump(type, { syncUrl = true, replaceUrl = false } = {}) {
  if (!state.activeEntry) return;
  if (type === 'translation') {
    state.readerFocus = 'translation';
    handleReaderTab('translation', { preserveFocus: true, syncUrl, replaceUrl });
    scrollReaderTarget('#reader-translation');
    return;
  }
  if (type === 'rewrite') {
    state.readerFocus = 'rewrite';
    setReaderTab('rewrite', { syncUrl, replaceUrl });
    scrollReaderTarget('#reader-rewrite-panel');
    return;
  }
  if (type === 'onepage') {
    state.readerFocus = 'onepage';
    setReaderTab('onepage', { syncUrl, replaceUrl });
    scrollReaderTarget('#reader-onepage-panel');
    return;
  }
  if (type === 'comments') {
    state.readerFocus = 'comments';
    if (syncUrl) syncReaderUrl({ replace: replaceUrl });
    scrollReaderTarget('#reader-comments');
    return;
  }
  if (type === 'annotations') {
    state.readerFocus = 'annotations';
    if (syncUrl) syncReaderUrl({ replace: replaceUrl });
    const first = visibleAnnotationsForReader()[0];
    if (first) {
      jumpToAnnotation(first.id);
      return;
    }
    scrollReaderTarget('#reader-annotations');
    return;
  }
  if (type === 'chat') {
    state.readerFocus = 'chat';
    if (syncUrl) syncReaderUrl({ replace: replaceUrl });
    setContextPanel('agent', { expand: true });
    if (highlightAgentMessageFromRoute()) return;
    const messages = $('#agent-messages');
    if (messages) messages.scrollTop = messages.scrollHeight;
    scrollReaderTarget('#agent-pane');
  }
}

function settlePendingAssetJump(type, { clear = true } = {}) {
  const owner = getWorkspaceNavigation().current();
  if (state.pendingAssetJump !== type) return;
  const entryId = state.activeEntry && state.activeEntry.id;
  [0, 180, 520].forEach((delay, index, delays) => {
    setTimeout(() => {
      if (!owner.isCurrent()) return;
      if (!state.activeEntry || state.activeEntry.id !== entryId || state.pendingAssetJump !== type) return;
      performArticleAssetJump(type, { syncUrl: false });
      if (clear && index === delays.length - 1) state.pendingAssetJump = null;
    }, delay);
  });
}

function jumpToArticleAsset(type) {
  if (type === 'translation' || type === 'rewrite' || type === 'onepage') state.readerAssetId = '';
  state.pendingAssetJump = type;
  performArticleAssetJump(type);
}

function copyArticleAssetLink(type) {
  const url = readerAssetUrl(type);
  if (!url) {
    toast('没有可复制的资产链接');
    return;
  }
  const label = ASSET_FOCUS_LABELS[type] || '资产';
  copyText(url, `${label}链接已复制`);
}

function updateEntryAssets(entryId, patch = {}, { rerenderList = true } = {}) {
  if (!entryId) return;
  const idx = state.entries.findIndex(entry => entry.id === entryId);
  if (idx >= 0) {
    state.entries[idx] = { ...state.entries[idx], assets: mergeAssets(state.entries[idx], patch) };
  }
  if (state.activeEntry?.id === entryId) {
    state.activeEntry = { ...state.activeEntry, assets: mergeAssets(state.activeEntry, patch) };
    renderReaderAssets(state.activeEntry);
    renderReaderAssetSummary(state.activeEntry);
  }
  if (rerenderList) renderList();
}

function applyServerEntryUpdate(entry) {
  if (!entry || !entry.id) return null;
  const current = state.activeEntry && state.activeEntry.id === entry.id ? state.activeEntry : {};
  const updated = { ...current, ...entry };
  const idx = state.entries.findIndex(item => item.id === entry.id);
  if (idx >= 0) state.entries[idx] = { ...state.entries[idx], ...updated, content: undefined };
  if (updated.content) contentCache.set(updated.id, updated.content);
  if (state.activeEntry?.id === entry.id) {
    state.activeEntry = updated;
    renderTitle(updated);
    renderOriginalContent(updated, updated.content || contentCache.get(updated.id) || '');
    updateFetchOriginalButton(updated);
  }
  renderList();
  return updated;
}

function isAdmin() {
  return state.me && state.me.role === 'admin';
}

function renderAdminEntryControls() {
  const btn = $('#reader-delete');
  if (!btn) return;
  const show = Boolean(isAdmin() && state.activeEntry && state.activeEntry.id);
  btn.classList.toggle('hidden', !show);
  btn.disabled = !show;
  if (show) btn.title = '管理员：从前台隐藏这篇文章';
}

function renderAuthState() {
  const loggedIn = Boolean(state.me);
  $('#auth-open')?.classList.toggle('hidden', loggedIn);
  $('#account-info')?.classList.toggle('hidden', !loggedIn);
  if (!loggedIn) {
    resetChangePasswordForm();
  }
  if (loggedIn) {
    $('#account-info').innerHTML = `
      ${avatarHtml(state.me, 'account-avatar')}
      <span class="account-text">
        <strong>${escapeHtml(state.me.displayName || '读者')}</strong>
        <span>${escapeHtml(isAdmin() ? '管理员 · 我的空间' : '我的空间')}</span>
      </span>
    `;
    $('#account-info').title = '打开我的空间';
    $('#account-info').setAttribute('aria-label', `打开${state.me.displayName || '读者'}的个人空间`);
  }
  renderAdminEntryControls();
  updateAgentControls();
  if (state.activeEntry) renderOnepage(state.onepage);
}

function renderSidebarAiSettings() {
  // AI 配置入口位于“我的空间 → AI 配置”，不再占用侧边栏账户区。
}

function setAuthMode(mode) {
  state.authMode = mode === 'register' ? 'register' : 'login';
  $$('.auth-tab').forEach(btn => btn.classList.toggle('active', btn.dataset.mode === state.authMode));
  $('#auth-title').textContent = state.authMode === 'register' ? '注册账号' : '登录';
  $('#auth-submit').textContent = state.authMode === 'register' ? '注册并登录' : '登录';
  $('#auth-name-field').classList.toggle('hidden', state.authMode !== 'register');
  $('#auth-password').autocomplete = state.authMode === 'register' ? 'new-password' : 'current-password';
}

function openAuth(mode = 'login') {
  setAuthMode(mode);
  $('#auth-modal').classList.remove('hidden');
  setTimeout(() => $('#auth-email').focus(), 30);
}

function closeAuth({ clearPending = true } = {}) {
  $('#auth-modal').classList.add('hidden');
  if (clearPending) state.pendingSourceRequest = null;
  if (discoveryState.open) {
    const focusTarget = $('#source-discovery-search') || $('#source-discovery-close');
    if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus();
  }
}

function resetChangePasswordForm() {
  $('#change-password-form')?.reset();
  const button = $('#change-password-submit');
  if (button) {
    button.disabled = false;
    button.textContent = '保存新密码';
  }
}

function requireAuth(mode = 'login') {
  if (state.me) return true;
  openAuth(mode);
  return false;
}

// Link submission lives at the foot of the discovery dialog: one entry for finding and adding.
function openSubmitLinkModal(prefill = {}) {
  const next = {
    url: String(prefill.url || '').trim(),
    note: String(prefill.note || '').trim(),
  };
  openSourceDiscovery();
  $('#submit-link-url').value = next.url || '';
  $('#submit-link-note').value = next.note || '';
  $('#submit-link-submit').disabled = false;
  $('#submit-link-submit').textContent = '提交审核';
  setTimeout(() => (next.url ? $('#submit-link-note') : $('#submit-link-url')).focus(), 40);
}

function closeSubmitLinkModal() {
  $('#submit-link-url').value = '';
  $('#submit-link-note').value = '';
  closeSourceDiscovery();
}

/* ---------- Source discovery (read-only overlay) ---------- */
const discoveryState = {
  open: false,
  platform: '',
  query: '',
  items: [],
  recommended: [],
  total: 0,
  nextCursor: null,
  catalog: { status: 'ok', updatedAt: null },
  requestSeq: 0,
  error: '',
  activationMessage: '',
  activatingKey: '',
  requestMessage: '',
  requestingKey: '',
  myRequests: [],
  myRequestsLoaded: false,
  opener: null,
};

function isWechatCatalogKey(value) {
  return /^wechat:[A-Za-z0-9_-]{6,80}$/.test(String(value || '').trim());
}

const REQUESTABLE_PODCAST_KEYS = new Set([
  'xiaoyuzhou:626b46ea9cbbf0451cf5a962',
  'xiaoyuzhou:648b0b641c48983391a63f98',
  'podcast:wandianliao',
  'podcast:bannatie',
  'xiaoyuzhou:62382c1103bea1ebfffa1c00',
]);

function resetRoleDiscoveryAndModerationState() {
  discoveryState.myRequests = [];
  discoveryState.myRequestsLoaded = false;
  discoveryState.requestMessage = '';
  discoveryState.activationMessage = '';
  state.moderationRequests = [];
  state.moderationLoaded = false;
  state.moderationActionErrors = {};
  state.siteAiAdmin = null;
}

function isCurrentDiscoveryResponse(seq) {
  return seq === discoveryState.requestSeq;
}

function discoveryEntryHtml(item, kind = 'catalog') {
  const admin = isAdmin();
  const ingestionArchived = Boolean(admin && item.archived);
  const archivedBadge = Boolean(ingestionArchived && !item.online);
  const isCatalogManaged = Boolean(
    item && (item.platform === 'wechat' || /^xiaoyuzhou:[A-Za-z0-9_-]{6,80}$/.test(String(item.key || '').trim())),
  );
  const activateKey = String(item.activateKey || item.key || '').trim();
  const requestKey = String(item.requestKey || item.key || '').trim();
  const isSecondaryAudio = Boolean(item.activateKey);
  const requests = typeof discoveryState === 'object' && discoveryState && Array.isArray(discoveryState.myRequests)
    ? discoveryState.myRequests
    : [];
  const myRequest = !admin ? (requests.find(req => req && req.catalogKey === requestKey) || null) : null;
  const requestStatus = myRequest ? myRequest.status : '';
  const badge = archivedBadge
    ? '<span class="discovery-badge discovery-badge-archived">已归档</span>'
    : item.online
      ? `<span class="discovery-badge discovery-badge-online">${isCatalogManaged ? '已接入' : '已上线'}</span>`
      : requestStatus === 'pending'
        ? '<span class="discovery-badge discovery-badge-pending">已申请</span>'
        : requestStatus === 'rejected'
          ? '<span class="discovery-badge discovery-badge-rejected">未通过</span>'
          : '<span class="discovery-badge discovery-badge-offline">未接入</span>';
  const actions = [];
  if (item.online && item.sourceId) {
    actions.push(`<button class="ghost-btn primary discovery-open-reading" type="button" data-discovery-source="${escapeHtml(item.sourceId)}">进入阅读</button>`);
  }
  if (item.audioSourceId && item.audioSourceId !== item.sourceId) {
    actions.push(`<button class="ghost-btn primary discovery-open-reading" type="button" data-discovery-source="${escapeHtml(item.audioSourceId)}">收听小宇宙版</button>`);
  }
  if (admin && (isCatalogManaged || item.activatable || isSecondaryAudio) && (!item.activated || ingestionArchived)) {
    const restore = ingestionArchived ? 'true' : 'false';
    const label = ingestionArchived
      ? (isSecondaryAudio ? '恢复小宇宙音频' : '恢复来源')
      : isSecondaryAudio
        ? '接入小宇宙音频'
        : (item.online ? '完成接入' : '加入自定义来源');
    const busy = discoveryState.activatingKey === activateKey;
    actions.push(`<button class="ghost-btn primary discovery-activate" type="button" data-discovery-activate="${escapeHtml(activateKey)}" data-discovery-restore="${restore}" aria-label="${label}：${escapeHtml(item.name)}"${busy ? ' disabled' : ''}>${busy ? '处理中…' : label}</button>`);
  }
  const canRequestPodcast = typeof REQUESTABLE_PODCAST_KEYS !== 'undefined'
    ? REQUESTABLE_PODCAST_KEYS.has(requestKey)
    : [
      'xiaoyuzhou:626b46ea9cbbf0451cf5a962',
      'xiaoyuzhou:648b0b641c48983391a63f98',
      'podcast:wandianliao',
      'podcast:bannatie',
      'xiaoyuzhou:62382c1103bea1ebfffa1c00',
    ].includes(requestKey);
  if (!admin && (isCatalogManaged || canRequestPodcast) && (!item.online || Boolean(item.requestKey))) {
    const reqLabel = item.requestKey ? '申请小宇宙音频' : '申请接入';
    if (requestStatus === 'pending') {
      actions.push(`<button class="ghost-btn discovery-requested" type="button" disabled aria-label="已申请接入：${escapeHtml(item.name)}">已申请</button>`);
    } else if (requestStatus !== 'rejected') {
      const busy = Boolean(discoveryState && discoveryState.requestingKey === requestKey);
      actions.push(`<button class="ghost-btn discovery-request" type="button" data-discovery-request="${escapeHtml(requestKey)}" data-discovery-name="${escapeHtml(item.name)}" aria-label="${reqLabel}：${escapeHtml(item.name)}"${busy ? ' disabled' : ''}>${busy ? '提交中…' : reqLabel}</button>`);
    }
  }
  const action = actions.length ? `<div class="discovery-entry-action">${actions.join('')}</div>` : '';
  const meta = [];
  if (kind === 'recommended' && item.description) meta.push(`<span class="discovery-entry-description">${escapeHtml(item.description)}</span>`);
  if (isCatalogManaged && item.online) {
    meta.push('<span class="discovery-history-coverage">早于当前供给窗口的历史覆盖未知</span>');
  }
  if (item.platform === 'podcast' && item.online && item.sourceId && typeof sourceById === 'function') {
    const onlineSource = sourceById(item.sourceId);
    if (onlineSource && onlineSource.coverage && onlineSource.coverage.summaryText) {
      meta.push(`<span class="discovery-history-coverage">${escapeHtml(onlineSource.coverage.summaryText)}</span>`);
    }
  }
  if (!admin && !item.online && requestStatus === 'rejected' && myRequest && myRequest.reviewReason) {
    meta.push(`<span class="discovery-request-reason">原因：${escapeHtml(myRequest.reviewReason)}</span>`);
  }
  if (item.siteUrl) {
    meta.push(`<a class="discovery-entry-site" href="${escapeHtml(item.siteUrl)}" target="_blank" rel="noopener noreferrer">节目主页</a>`);
  }
  const kindLabel = item.platform === 'podcast' ? '播客' : item.platform === 'wechat' ? '公众号' : item.platform;
  const name = String(item.name || '');
  const monogram = Array.from(name.trim())[0] || '·';
  let tone = 0;
  for (const ch of name) tone = (tone * 31 + ch.codePointAt(0)) % 6;
  return `<div class="discovery-entry discovery-entry-${kind}${item.online ? ' discovery-entry-online' : ''}">`
    + `<span class="discovery-avatar" data-tone="${tone}" aria-hidden="true">${escapeHtml(monogram.toUpperCase())}</span>`
    + `<div class="discovery-entry-body">`
    + `<div class="discovery-entry-main">`
    + `<span class="discovery-entry-name">${escapeHtml(item.name)}</span>`
    + badge
    + `</div>`
    + `<div class="discovery-entry-meta"><span class="discovery-entry-platform">${escapeHtml(kindLabel)}</span>${meta.join('')}</div>`
    + `</div>`
    + action
    + `</div>`;
}

function discoveryStatusText(catalog) {
  if (!catalog || !catalog.updatedAt) {
    return catalog && catalog.status === 'unavailable' ? '目录暂时不可用，请稍后再试' : '';
  }
  const time = timeAgo(Date.parse(catalog.updatedAt));
  if (catalog.status === 'stale') return `目录更新失败，展示最近成功快照（${time}更新）`;
  return `目录更新于 ${time}`;
}

function wechatContentScopeLabel(entry) {
  const identity = String(entry && entry.platformIdentity || '');
  if (identity.startsWith('xiaoyuzhou:') || (entry && entry.contentScope === 'show-notes')) {
    return entry && entry.contentScope === 'show-notes'
      ? '节目说明（Show Notes · 非逐字稿）'
      : '无节目说明 · 非逐字稿';
  }
  if (!identity.startsWith('wechat:')) return '';
  if (entry.contentScope === 'feed-body') return '供给正文，完整性未验证';
  if (entry.contentScope === 'summary') return '仅摘要';
  return '内容范围未知';
}

const BACKFILL_STATUS_LABELS = {
  idle: '未开启回填',
  queued: '排队回填',
  running: '回填中',
  retry_wait: '等待重试',
  paused: '已暂停',
  succeeded: '已完成当前快照',
  failed: '回填失败',
};

const BACKFILL_COVERAGE_LABELS = {
  unknown: '覆盖未知',
  available_window: '当前窗口',
  provider_archive_exhausted: '归档已穷尽',
  mismatch: '身份不匹配',
};

const BACKFILL_ACTION_LABELS = {
  pause: '暂停回填',
  resume: '恢复回填',
  retry: '重试回填',
};

function formatBackfillDate(ts) {
  const num = Number(ts) || 0;
  if (num <= 0) return '';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(num)).replace(/\//g, '-');
  } catch {
    return new Date(num).toISOString().slice(0, 10);
  }
}

function formatSourceCoverageRange(coverage) {
  if (!coverage) return '';
  const start = formatBackfillDate(coverage.earliestPublishedAt);
  const end = formatBackfillDate(coverage.latestPublishedAt);
  if (start && end) return start === end ? start : `${start} ~ ${end}`;
  return start || end || '';
}

function sourceCoverageNoticeLabel(source) {
  const coverage = source && source.coverage;
  if (!coverage || (!coverage.entryCount && !coverage.feedItemCount && coverage.status === 'unknown' && !coverage.feedOrigin)) return '';
  const parts = [];
  const hasFeedWindowCount = Number(coverage.feedItemCount) > 0 || Boolean(coverage.platformDeclaration);
  const usePodcastUnit = Boolean(((source && source.category === 'podcast') || coverage.platformPid || coverage.feedOrigin) && !hasFeedWindowCount);
  if (coverage.entryCount > 0) parts.push(usePodcastUnit ? `已收录 ${coverage.entryCount} 期` : `已存 ${coverage.entryCount} 篇`);
  if (Number(coverage.feedItemCount) > 0) parts.push(`当前供给 ${Number(coverage.feedItemCount)} 条`);
  const range = formatSourceCoverageRange(coverage);
  if (range) parts.push(range);
  if (coverage.feedOrigin) parts.push(coverage.feedOrigin);
  if (Number(coverage.verifiedAt) > 0) {
    let verifiedText = '';
    try {
      verifiedText = new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(Number(coverage.verifiedAt))).replace(/\//g, '-');
    } catch {
      verifiedText = new Date(Number(coverage.verifiedAt)).toISOString().slice(0, 16).replace('T', ' ');
    }
    if (verifiedText) parts.push(`核验于 ${verifiedText}`);
  }
  if (coverage.summaryText) parts.push(coverage.summaryText);
  if (coverage.platformDeclaration) parts.push(coverage.platformDeclaration);
  return parts.join(' · ');
}

function renderSourceDiscoveryStatus() {
  const target = $('#source-discovery-status');
  if (target) {
    target.textContent = [
      discoveryStatusText(discoveryState.catalog),
      discoveryState.activationMessage,
      discoveryState.requestMessage,
    ].filter(Boolean).join(' · ');
  }
}

function renderSourceDiscoveryEmpty(message) {
  const empty = $('#source-discovery-empty');
  if (!empty) return;
  empty.textContent = message;
  empty.classList.remove('hidden');
}

function renderSourceDiscovery() {
  const recommendedTarget = $('#source-discovery-recommended');
  const listTarget = $('#source-discovery-list');
  const moreButton = $('#source-discovery-more');
  if (!recommendedTarget || !listTarget) return;

  const recommendedHtml = discoveryState.recommended
    .map(item => discoveryEntryHtml(item, 'recommended'))
    .join('');
  recommendedTarget.innerHTML = recommendedHtml
    ? '<h3>精选播客</h3><div class="discovery-entries">' + recommendedHtml + '</div>'
    : '';
  recommendedTarget.querySelectorAll('[data-discovery-source]').forEach(btn => {
    btn.onclick = () => selectDiscoverySource(btn.dataset.discoverySource);
  });
  recommendedTarget.querySelectorAll('[data-discovery-activate]').forEach(btn => {
    btn.onclick = () => activateDiscoverySource(btn.dataset.discoveryActivate, btn.dataset.discoveryRestore === 'true');
  });
  recommendedTarget.querySelectorAll('[data-discovery-request]').forEach(btn => {
    btn.onclick = () => requestDiscoverySource(btn.dataset.discoveryRequest, btn.dataset.discoveryName);
  });

  const itemsHtml = discoveryState.items
    .map(item => discoveryEntryHtml(item, 'catalog'))
    .join('');
  listTarget.innerHTML = itemsHtml
    ? '<h3>公众号目录</h3><div class="discovery-entries">' + itemsHtml + '</div>'
    : '';
  listTarget.querySelectorAll('[data-discovery-source]').forEach(btn => {
    btn.onclick = () => selectDiscoverySource(btn.dataset.discoverySource);
  });
  listTarget.querySelectorAll('[data-discovery-activate]').forEach(btn => {
    btn.onclick = () => activateDiscoverySource(btn.dataset.discoveryActivate, btn.dataset.discoveryRestore === 'true');
  });
  listTarget.querySelectorAll('[data-discovery-request]').forEach(btn => {
    btn.onclick = () => requestDiscoverySource(btn.dataset.discoveryRequest, btn.dataset.discoveryName);
  });

  renderSourceDiscoveryStatus();
  const empty = $('#source-discovery-empty');
  if (empty) empty.classList.add('hidden');
  const hasAny = Boolean(recommendedHtml || itemsHtml);
  if (!hasAny) {
    renderSourceDiscoveryEmpty(discoveryState.query ? '没有匹配的来源' : '目录暂无内容');
  }
  if (moreButton) moreButton.classList.toggle('hidden', !discoveryState.nextCursor);
}

function renderSourceDiscoveryOffline() {
  const recommendedTarget = $('#source-discovery-recommended');
  const listTarget = $('#source-discovery-list');
  if (recommendedTarget) recommendedTarget.innerHTML = '';
  if (listTarget) listTarget.innerHTML = '';
  renderSourceDiscoveryStatus();
  renderSourceDiscoveryEmpty('需要连接网络才能浏览来源目录');
  const moreButton = $('#source-discovery-more');
  if (moreButton) moreButton.classList.add('hidden');
}

async function loadSourceCatalog(options = {}) {
  const reset = !(options && options.reset === false);
  if (typeof navigator.onLine === 'boolean' && navigator.onLine === false) {
    discoveryState.error = 'offline';
    renderSourceDiscoveryOffline();
    return;
  }
  discoveryState.requestSeq += 1;
  const seq = discoveryState.requestSeq;
  try {
    const params = new URLSearchParams();
    if (discoveryState.platform) params.set('platform', discoveryState.platform);
    if (discoveryState.query) params.set('q', discoveryState.query);
    if (!reset && discoveryState.nextCursor) params.set('cursor', discoveryState.nextCursor);
    const myRequestsPromise = reset && state.me && !isAdmin()
      ? api('/api/me/source-requests').catch(() => null)
      : Promise.resolve(null);
    const data = await api(`/api/source-catalog?${params.toString()}`);
    const myRequestsData = await myRequestsPromise;
    if (!discoveryState.open || !isCurrentDiscoveryResponse(seq)) return;
    if (reset) {
      discoveryState.myRequests = state.me && !isAdmin()
        ? (Array.isArray(myRequestsData && myRequestsData.requests) ? myRequestsData.requests : [])
        : [];
      discoveryState.myRequestsLoaded = Boolean(state.me && !isAdmin() && myRequestsData);
    }
    discoveryState.recommended = Array.isArray(data.recommended) ? data.recommended : [];
    discoveryState.items = reset
      ? (Array.isArray(data.items) ? data.items : [])
      : discoveryState.items.concat(Array.isArray(data.items) ? data.items : []);
    discoveryState.total = Number(data.total) || 0;
    discoveryState.nextCursor = data.nextCursor || null;
    if (data.catalog) discoveryState.catalog = data.catalog;
    discoveryState.error = '';
    renderSourceDiscovery();
  } catch (err) {
    if (!discoveryState.open || !isCurrentDiscoveryResponse(seq)) return;
    discoveryState.error = err.message || '目录加载失败';
    renderSourceDiscoveryStatus();
    renderSourceDiscoveryEmpty(`目录加载失败：${discoveryState.error}`);
  }
}

async function selectDiscoverySource(sourceId) {
  if (!sourceId) return;
  closeSourceDiscovery({ restoreFocus: false });
  if (!state.sources.some(source => source && source.id === sourceId)) {
    await loadSources().catch(() => null);
  }
  await selectSource(sourceId);
}

async function requestDiscoverySource(catalogKey, name = '') {
  const key = String(catalogKey || '').trim();
  const isRequestableKey = isWechatCatalogKey(key)
    || /^(?:xiaoyuzhou:[A-Za-z0-9_-]{6,80}|podcast:[a-z0-9_-]{3,80})$/.test(key)
    || REQUESTABLE_PODCAST_KEYS.has(key);
  if (!isRequestableKey || discoveryState.requestingKey) return;
  if (!state.me) {
    state.pendingSourceRequest = { key, name: String(name || '').trim() };
    openAuth('login');
    toast('请先登录或注册，登录后将继续申请接入该来源');
    return;
  }
  if (isAdmin()) {
    await loadSourceCatalog({ reset: true });
    return;
  }
  discoveryState.requestingKey = key;
  discoveryState.requestMessage = '正在提交来源接入申请…';
  renderSourceDiscovery();
  let alreadyOnlineSourceId = '';
  try {
    const data = await api(`/api/source-catalog/${encodeURIComponent(key)}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const req = data && data.request ? data.request : null;
    if (req) {
      const idx = discoveryState.myRequests.findIndex(item => item && item.catalogKey === key);
      if (idx >= 0) discoveryState.myRequests[idx] = req;
      else discoveryState.myRequests.unshift(req);
      discoveryState.myRequestsLoaded = true;
    }
    if (data && data.existing) {
      if (req && req.status === 'approved') {
        discoveryState.requestMessage = '你此前申请的该来源已通过审核，当前暂未上线，请联系管理员恢复。';
      } else if (req && req.status === 'rejected') {
        discoveryState.requestMessage = req.reviewReason
          ? `该来源申请此前未通过：${req.reviewReason}`
          : '你此前提交的该来源申请未通过审核。';
      } else {
        discoveryState.requestMessage = '已保留你对该来源的申请，请等待管理员审核。';
      }
      toast(req && req.status === 'pending' ? '已申请接入，请等待管理员审核' : discoveryState.requestMessage);
    } else {
      discoveryState.requestMessage = '接入申请已提交，管理员审核通过后将加入共享阅读。';
      toast('接入申请已提交，等待管理员审核');
    }
    if (discoveryState.open) await loadSourceCatalog({ reset: true });
  } catch (error) {
    if (error && error.status === 409) {
      alreadyOnlineSourceId = String(error.data && error.data.sourceId || '');
      discoveryState.requestMessage = error.message || '该来源已上线，可直接阅读';
      toast(discoveryState.requestMessage);
      await loadSources();
      if (discoveryState.open) await loadSourceCatalog({ reset: true });
    } else {
      discoveryState.requestMessage = `申请失败：${error.message || error}`;
      toast(discoveryState.requestMessage, 5000);
    }
  } finally {
    discoveryState.requestingKey = '';
    renderSourceDiscovery();
    if (discoveryState.open) {
      const focusable = Array.from(document.querySelectorAll('[data-discovery-source], [data-discovery-request]'))
        .find(button => (alreadyOnlineSourceId && button.dataset.discoverySource === alreadyOnlineSourceId)
          || button.dataset.discoveryRequest === key);
      if (focusable && !focusable.disabled) focusable.focus();
      else $('#source-discovery-close')?.focus();
    }
  }
}

async function activateDiscoverySource(catalogKey, restore = false) {
  const key = String(catalogKey || '').trim();
  if (!isAdmin() || !/^(?:wechat:[A-Za-z0-9_-]{6,80}|xiaoyuzhou:[A-Za-z0-9_-]{6,80}|podcast:[a-z0-9_-]{3,80})$/.test(key) || discoveryState.activatingKey) return;
  const isPodcast = key.startsWith('podcast:') || key.startsWith('xiaoyuzhou:');
  const kindLabel = isPodcast ? '播客' : '公众号';
  discoveryState.activatingKey = key;
  discoveryState.activationMessage = restore ? `正在恢复并校验${kindLabel}来源…` : `正在校验并加入${kindLabel}来源…`;
  renderSourceDiscovery();
  let activatedSourceId = '';
  try {
    const result = await api(`/api/admin/source-catalog/${encodeURIComponent(key)}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(restore ? { restore: true } : {}),
    });
    const count = Number(result.entryCount) || 0;
    activatedSourceId = String(result.source && result.source.id || '');
    discoveryState.activationMessage = isPodcast
      ? `${restore ? '播客已恢复' : '播客已接入'}：本次收录 ${count} 期；正文为 show notes（非逐字稿）；${result.historyCoverage || '覆盖范围尚待核验'}，其余历史将在后台继续回填。`
      : `${restore ? '来源已恢复' : '来源已接入'}：本次供给 ${count} 条；正文范围保留为供给正文/摘要/未知，不声明完整性；供给窗口之外的历史暂未验证。`;
    await loadSources();
    await loadSourceCatalog({ reset: true });
    toast(restore ? `${kindLabel}来源已恢复` : `${kindLabel}来源已加入自定义来源`);
  } catch (error) {
    discoveryState.activationMessage = `${restore ? '恢复失败' : '接入失败'}：${error.message || error}`;
    toast(discoveryState.activationMessage);
  } finally {
    discoveryState.activatingKey = '';
    renderSourceDiscovery();
    if (discoveryState.open) {
      const focusable = Array.from(document.querySelectorAll('[data-discovery-source], [data-discovery-activate]'))
        .find(button => button.dataset.discoverySource === activatedSourceId
          || button.dataset.discoveryActivate === key);
      if (focusable) focusable.focus();
    }
  }
}

function openSourceDiscovery() {
  if (discoveryState.open) return;
  discoveryState.open = true;
  discoveryState.opener = document.activeElement;
  const modal = $('#source-discovery-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  const search = $('#source-discovery-search');
  if (search && discoveryState.query) search.value = discoveryState.query;
  loadSourceCatalog({ reset: true });
  setTimeout(() => (search || $('#source-discovery-close')).focus(), 30);
}

function closeSourceDiscovery(options = {}) {
  const restoreFocus = !(options && options.restoreFocus === false);
  if (!discoveryState.open) return;
  discoveryState.open = false;
  const modal = $('#source-discovery-modal');
  if (modal) modal.classList.add('hidden');
  // A pasted link belongs to this visit only; reopening starts clean.
  const search = $('#source-discovery-search');
  const submitForm = $('#submit-link-form');
  if (submitForm && submitForm.classList.contains('is-suggested')) {
    if (search) search.value = '';
    $('#submit-link-url').value = '';
    submitForm.classList.remove('is-suggested');
  }
  const opener = discoveryState.opener;
  discoveryState.opener = null;
  if (restoreFocus && opener && typeof opener.focus === 'function') opener.focus();
}

async function submitReaderLink() {
  const url = $('#submit-link-url').value.trim();
  const note = $('#submit-link-note').value.trim();
  if (!url) {
    toast('请填写链接');
    return;
  }
  const btn = $('#submit-link-submit');
  btn.disabled = true;
  btn.textContent = '提交中…';
  try {
    const data = await api('/api/submit-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, note }),
    });
    closeSubmitLinkModal();
    if (data.pending) {
      toast('投稿已进入审核队列，通过后才会抓取并公开');
    } else {
      await Promise.all([loadSources(), loadEntries(), loadContributors()]);
      updateListTitle();
      renderList();
      renderSidebar();
      if (data.entry) await openEntry(data.entry);
      toast('已收录到读者提交');
    }
  } catch (err) {
    toast('提交失败: ' + err.message, 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = '提交审核';
  }
}

async function submitAuth() {
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  const displayName = $('#auth-name').value.trim();
  $('#auth-submit').disabled = true;
  try {
    const data = await api(state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName }),
    });
    const pendingSourceRequest = state.pendingSourceRequest;
    state.pendingSourceRequest = null;
    categoryEntryCache.clear();
    resetRoleDiscoveryAndModerationState();
    setCurrentUser(data.user || null);
    setSiteAi(data.siteAi);
    closeAuth({ clearPending: false });
    await Promise.all([loadUserEntryStates(), loadSources(), loadEntries()]);
    loadAiProfilesForScope();
    renderAuthState();
    renderEntryStateUi();
    renderComments();
    renderAgent();
    renderAiSettings();
    const route = routeStateFromUrl();
    if (route.dashboard || route.admin) await openMyCommentsModal({ push: false, tab: route.dashboardTab, admin: route.admin });
    if (state.pendingSubmitLink && state.pendingSubmitLink.url) {
      const pending = state.pendingSubmitLink;
      state.pendingSubmitLink = null;
      openSubmitLinkModal(pending);
    }
    if (pendingSourceRequest && pendingSourceRequest.key) {
      if (!isAdmin()) {
        await requestDiscoverySource(pendingSourceRequest.key, pendingSourceRequest.name);
        return;
      }
      if (discoveryState.open) await loadSourceCatalog({ reset: true });
      toast('已登录管理员账号，可直接加入自定义来源');
      return;
    }
    if (discoveryState.open) {
      await loadSourceCatalog({ reset: true });
    }
    toast(state.authMode === 'register' ? '注册成功' : '已登录');
  } catch (err) {
    toast(err.message, 5000);
  } finally {
    $('#auth-submit').disabled = false;
  }
}

async function submitChangePassword() {
  if (!requireAuth('login')) return;
  const currentPassword = $('#change-password-current').value;
  const newPassword = $('#change-password-new').value;
  const confirmPassword = $('#change-password-confirm').value;
  if (!currentPassword || !newPassword || !confirmPassword) {
    toast('请填写完整密码信息');
    return;
  }
  if (newPassword !== confirmPassword) {
    toast('两次输入的新密码不一致');
    return;
  }
  const btn = $('#change-password-submit');
  btn.disabled = true;
  btn.textContent = '保存中…';
  try {
    const data = await api('/api/me/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (data.user) setCurrentUser(data.user);
    resetChangePasswordForm();
    renderAuthState();
    toast('密码已修改');
  } catch (err) {
    toast('修改失败: ' + err.message, 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = '保存新密码';
  }
}

async function logout() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => null);
  const wasDashboardOpen = state.workspacePage === 'dashboard';
  categoryEntryCache.clear();
  resetRoleDiscoveryAndModerationState();
  state.pendingSourceRequest = null;
  setCurrentUser(null);
  state.myComments = [];
  state.myChatMessages = [];
  resetChangePasswordForm();
  if (wasDashboardOpen) closeMyCommentsModal();
  applyGuestEntryStates();
  await Promise.all([loadSources(), loadEntries()]);
  loadAiProfilesForScope();
  renderAuthState();
  renderEntryStateUi();
  renderComments();
  renderAgent();
  renderAiSettings();
  if (discoveryState.open) await loadSourceCatalog({ reset: true });
  toast('已退出登录');
}

function renderContributorDirectory() {
  const list = visibleContributors();
  const el = $('#entry-list');
  el.innerHTML = '';
  renderAssetActivityStrip();
  if (!list.length) {
    const text = state.q
      ? `没有匹配“${escapeHtml(state.q)}”的贡献主页<br/>换个关键词试试`
      : '还没有公开贡献榜<br/>先发布点评或文章对话';
    el.innerHTML = `<div class="list-empty">${text}</div>`;
    return;
  }
  const frag = document.createDocumentFragment();
  list.forEach((contributor, index) => {
    const card = document.createElement('div');
    card.className = 'contributor-card';
    card.dataset.contributorId = contributor.id;
    const assetCount = Number(contributor.assetCount || 0);
    const helpfulCount = Number(contributor.helpfulCount || 0);
    const helpfulAssets = Number(contributor.helpfulAssets || 0);
    const followerCount = Number(contributor.followerCount || 0);
    const metaParts = [];
    if (contributor.bio) metaParts.push(contributor.bio);
    metaParts.push(`最近 ${formatAssetTime(contributor.latestAt)}`);
    card.innerHTML = `
      <div class="contributor-rank">#${index + 1}</div>
      ${avatarHtml(contributor, 'contributor-avatar')}
      <div class="contributor-main">
        <div class="contributor-name">${escapeHtml(contributor.displayName || '读者')}</div>
        <div class="contributor-meta">${escapeHtml(metaParts.join(' · '))}</div>
        <div class="contributor-stats">
          <span><strong>${assetCount}</strong> 资产</span>
          <span><strong>${Number(contributor.translationCount || 0)}</strong> 中译</span>
          <span><strong>${Number(contributor.rewriteCount || 0)}</strong> 草稿</span>
          <span><strong>${Number(contributor.commentCount || 0)}</strong> 点评</span>
          <span><strong>${Number(contributor.chatCount || 0)}</strong> 对话</span>
          ${helpfulCount > 0 ? `<span class="contributor-stat-helpful"><strong>${helpfulCount}</strong> 有用</span>` : ''}
          ${followerCount > 0 ? `<span><strong>${followerCount}</strong> 关注者</span>` : ''}
        </div>
      </div>
      <div class="contributor-actions">
        <button type="button" class="contributor-open">查看贡献</button>
        <a class="contributor-rss-button" data-contributor-rss="${escapeHtml(contributor.id)}" href="${escapeHtml(contributorFeedUrlFor(contributor.id).href)}" target="_blank" rel="noopener" title="订阅贡献 RSS" aria-label="订阅贡献 RSS">RSS</a>
      </div>
    `;
    card.onclick = (event) => {
      if (event.target.closest('[data-contributor-rss]')) return;
      openContributor(contributor.id);
    };
    frag.appendChild(card);
  });
  el.appendChild(frag);
}

function renderEntryListFooter(el) {
  if (!el || state.view === 'assets' || state.view === 'contributors') return;
  if (isSourceHistoryMode()) {
    const historyState = state.sourceHistory || {};
    if (historyState.sourceId !== state.filterSource) return;
    if (historyState.hasMore) {
      const wrap = document.createElement('div');
      wrap.className = 'entry-load-more-wrap';
      if (historyState.error) {
        const errEl = document.createElement('div');
        errEl.className = 'entry-load-more-error';
        errEl.setAttribute('role', 'alert');
        errEl.textContent = `加载更早内容失败：${historyState.error}`;
        wrap.appendChild(errEl);
      }
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'entry-load-more';
      more.dataset.sourceHistoryMore = 'true';
      more.disabled = Boolean(historyState.loading);
      more.textContent = historyState.loading
        ? '加载中…'
        : (historyState.error ? '重试加载更早内容' : '加载更早内容');
      more.onclick = event => {
        event.stopPropagation();
        loadMoreEntries(more);
      };
      wrap.appendChild(more);
      el.appendChild(wrap);
      return;
    }
    if (state.entries.length > 0) {
      const end = document.createElement('div');
      end.className = 'entry-history-end';
      end.textContent = `已显示全部已存历史（共 ${state.entries.length} 篇）`;
      el.appendChild(end);
    }
    return;
  }
  if (state.entries.length >= state.entryLimit && state.entryLimit < ENTRY_MAX_LIMIT) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'entry-load-more';
    more.textContent = `再加载 ${ENTRY_PAGE_SIZE} 篇`;
    more.onclick = event => {
      event.stopPropagation();
      loadMoreEntries(more);
    };
    el.appendChild(more);
  }
}

function renderList({ preserveScroll = false } = {}) {
  $('#app').classList.toggle('view-assets', state.view === 'assets');
  $('#app').classList.toggle('view-contributors', state.view === 'contributors');
  $('#app').classList.toggle('home-assets', isHomeScope() && state.homeTab === 'assets');
  renderEntryPaneTabs();
  renderListControls();
  if (state.view === 'contributors') {
    renderContributorDirectory();
    return;
  }
  const list = visibleEntries();
  const el = $('#entry-list');
  const previousScrollTop = preserveScroll && el ? el.scrollTop : 0;
  el.innerHTML = '';
  el.classList.remove('home-asset-activity-list');
  renderAssetActivityStrip();
  if (isHomeScope() && state.homeTab === 'assets') {
    renderHomeAssetActivityList(el);
    return;
  }
  const activeFilterSource = isSourceHistoryMode() ? sourceById(state.filterSource) : null;
  const sourceNoticeText = activeFilterSource
    ? sourceCoverageNoticeLabel(activeFilterSource)
    : '';
  const sourceNoticeMismatch = Boolean(
    activeFilterSource && activeFilterSource.coverage
    && (activeFilterSource.coverage.status === 'mismatch' || activeFilterSource.coverage.scopeStatus === 'mismatch'),
  );
  const appendSourceNotice = () => {
    if (!sourceNoticeText) return;
    const notice = document.createElement('div');
    notice.className = 'source-coverage-banner';
    if (sourceNoticeMismatch && typeof notice.setAttribute === 'function') {
      notice.setAttribute('data-mismatch', '1');
    }
    if (activeFilterSource && activeFilterSource.coverage && activeFilterSource.coverage.status && typeof notice.setAttribute === 'function') {
      notice.setAttribute('data-coverage-status', activeFilterSource.coverage.status);
    }
    notice.textContent = sourceNoticeText;
    el.appendChild(notice);
  };
  if (!list.length) {
    const loadState = state.entriesLoadState;
    const assetScope = state.assetFilter ? `${assetDirectoryLabel(state.assetFilter)}资产` : '公开资产';
    const text = loadState === 'loading'
      ? listLoadingHtml()
      : loadState === 'error'
      ? listLoadErrorHtml()
      : state.view === 'assets' && state.q
      ? `没有匹配“${escapeHtml(state.q)}”的${assetScope}<br/>换个关键词试试`
      : state.view === 'assets' && state.assetFilter
      ? `还没有${assetScope}<br/>换个类型或先沉淀一篇文章`
      : state.view === 'assets'
      ? '还没有沉淀资产<br/>先翻译、生成创作草稿、点评或对话一篇文章'
      : state.view === 'history'
      ? '还没有浏览记录<br/>打开几篇文章后会出现在这里'
      : state.view === 'all' && state.listSort === 'hot'
      ? '还没有足够反馈<br/>提交链接、点赞或收藏后会逐步形成热门列表'
      : '这里空空如也<br/>试试刷新或切换视图';
    appendSourceNotice();
    const emptyEl = document.createElement('div');
    emptyEl.className = loadState === 'loading' ? 'list-loading' : 'list-empty';
    emptyEl.innerHTML = text;
    el.appendChild(emptyEl);
    if (loadState !== 'loading' && loadState !== 'error') renderEntryListFooter(el);
    if (preserveScroll) el.scrollTop = previousScrollTop;
    return;
  }
  appendSourceNotice();
  const frag = document.createDocumentFragment();
  for (const e of list) {
    const src = sourceById(e.sourceId);
    const assetsHtml = assetBadgesHtml(e, { interactive: true });
    const entryActivity = assetActivityLabel(e) || entryHistoryLabel(e) || hotEntryLabel(e);
    const statsLine = entryStatsLabel(e);
    const metaRow = [statsLine ? `<span class="entry-stats">${escapeHtml(statsLine)}</span>` : '', assetsHtml ? `<span class="asset-badges entry-asset-badges">${assetsHtml}</span>` : ''].filter(Boolean).join('');
    const assetPreview = assetPreviewForEntry(e);
    const assetItems = assetItemListHtml(e);
    const publishedLabel = entryPublishedListLabel(e);
    const unknownPublished = publishedLabel === '未知日期';
    const sourceName = src ? src.name : e.sourceId;
    const card = document.createElement('div');
    const entryKind = ['article', 'news', 'podcast'].includes(src?.category) ? src.category : 'article';
    card.className = `entry-card entry-card--${entryKind}` + (state.read.has(e.id) ? ' read' : '') + (state.activeEntry?.id === e.id ? ' active' : '');
    card.dataset.id = e.id;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', e.titleZh || e.title || '打开文章');
    card.innerHTML = `
      <div class="unread-dot"></div>
      <div class="entry-main">
        <div class="entry-kicker">
          <div class="entry-source-line">
          ${src ? faviconHtml(src.siteUrl, src.name, 13) : ''}
            <span class="src">${escapeHtml(sourceName)}</span>
          </div>
          <time class="entry-time${unknownPublished ? ' entry-time-unknown' : ''}" datetime="${escapeHtml(e.published || '')}">${escapeHtml(publishedLabel)}</time>
          ${state.starred.has(e.id) ? `<span class="entry-star">${lucideIcon('star')}</span>` : ''}
        </div>
        <div class="entry-title">${escapeHtml(e.titleZh || e.title)}</div>
        ${e.titleZh ? `<div class="entry-original">${escapeHtml(e.title)}</div>` : ''}
        ${e.summary ? `<div class="entry-summary">${escapeHtml(e.summary)}</div>` : ''}
        ${metaRow ? `<div class="entry-meta-row">${metaRow}</div>` : ''}
        ${assetItems || (assetPreview ? assetPreviewHtml(assetPreview) : '')}
        ${entryActivity ? `<div class="entry-asset-activity">${escapeHtml(entryActivity)}</div>` : ''}
      </div>
      ${e.image ? `<div class="entry-media"><img class="entry-thumb" src="${escapeHtml(e.image)}" loading="lazy" fetchpriority="low" onerror="this.closest('.entry-media')?.remove()" /></div>` : ''}`;
    card.onclick = (event) => {
      const previewCopyContent = event.target.closest('[data-asset-preview-copy-content]');
      if (previewCopyContent) {
        event.preventDefault();
        event.stopPropagation();
        const type = previewCopyContent.dataset.assetPreviewCopyContent;
        const item = entryAssetPreviewForCopy(e, type, previewCopyContent.dataset.assetItemId || '');
        copyAssetContent(type, item);
        return;
      }
      const previewCopy = event.target.closest('[data-asset-preview-copy]');
      if (previewCopy) {
        event.preventDefault();
        event.stopPropagation();
        const url = assetItemUrl(previewCopy.dataset.assetPreviewCopy, e, previewCopy.dataset.assetItemId || '');
        const label = ASSET_FOCUS_LABELS[previewCopy.dataset.assetPreviewCopy] || '资产';
        copyText(url, `${label}链接已复制`);
        return;
      }
      const copy = event.target.closest('[data-asset-copy]');
      if (copy) {
        event.preventDefault();
        event.stopPropagation();
        const url = readerAssetUrl(copy.dataset.assetCopy, e);
        const label = ASSET_FOCUS_LABELS[copy.dataset.assetCopy] || '资产';
        copyText(url, `${label}链接已复制`);
        return;
      }
      const asset = event.target.closest('[data-asset]');
      if (asset) {
        event.preventDefault();
        event.stopPropagation();
        const itemId = asset.dataset.assetItemId || '';
        const focus = asset.dataset.asset;
        openEntry(e, assetOpenOptions(focus, itemId));
        return;
      }
      openEntry(e);
    };
    card.onkeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      openEntry(e);
    };
    frag.appendChild(card);
  }
  el.appendChild(frag);
  renderEntryListFooter(el);
  if (preserveScroll) el.scrollTop = previousScrollTop;
}

function syncListCount() {
  const count = $('#list-count');
  if (!count) return;
  const contributors = state.view === 'contributors';
  if (!contributors && (state.entriesLoadState === 'loading' || state.entriesLoadState === 'error')) {
    count.textContent = '';
    count.setAttribute('aria-label', state.entriesLoadState === 'loading' ? '正在加载' : '加载失败');
    return;
  }
  const amount = contributors ? visibleContributors().length : visibleEntries().length;
  count.textContent = `${amount}`;
  count.setAttribute('aria-label', contributors ? `${amount} 位贡献者` : `${amount} 篇文章`);
}

function updateListTitle() {
  let title = currentEntryScopeLabel();
  if (state.view === 'assets') {
    const prefix = state.assetSort === 'helpful' ? '有用 · ' : '';
    title = `${prefix}${state.assetFilter ? `${assetDirectoryLabel(state.assetFilter)}资产` : '公开资产'}`;
  }
  if (state.q) title += ` · “${state.q}”`;
  $('#list-title').textContent = title;
  syncListCount();
  updateSearchPlaceholder();
  renderSourceRefreshButton();
}

function updateSearchPlaceholder() {
  const search = $('#search');
  if (!search) return;
  search.placeholder = state.view === 'contributors' ? '搜索贡献榜…' : state.view === 'assets' ? '搜索资产…' : '搜索文章…';
  if (search.value !== state.q) search.value = state.q;
}

function renderSourceRefreshButton() {
  const btn = $('#source-refresh-btn');
  if (!btn) return;
  const source = state.filterSource ? sourceById(state.filterSource) : null;
  const homeAssets = isHomeScope() && state.homeTab === 'assets';
  const visible = state.view !== 'assets' && state.view !== 'contributors' && !homeAssets;
  const refreshing = source
    ? Boolean(state.refreshing && (!state.refreshProgress.sourceId || state.refreshProgress.sourceId === source.id))
    : state.scopeReloading;
  btn.classList.toggle('hidden', !visible);
  btn.classList.toggle('refreshing', refreshing);
  btn.disabled = refreshing;
  setElementIcon(btn, refreshing ? 'loader-circle' : 'refresh-cw', {
    className: refreshing ? 'app-icon app-icon-spin' : 'app-icon',
  });
  if (source) {
    btn.title = `${refreshing ? '正在检查' : '检查'} ${source.name} 更新`;
  } else {
    const scope = currentEntryScopeLabel();
    btn.title = `${refreshing ? '正在重新加载' : '重新加载'}${scope}列表`;
  }
  btn.setAttribute('aria-label', btn.title);
}

function setSourceRefreshStatus(message = '', kind = '', { timeout = 0 } = {}) {
  const el = $('#source-refresh-status');
  if (!el) return;
  clearTimeout(state.sourceRefreshStatusTimer);
  state.sourceRefreshStatusTimer = null;
  el.textContent = message;
  el.className = `source-refresh-status${message ? '' : ' hidden'}${kind ? ` ${kind}` : ''}`;
  if (message && timeout) {
    state.sourceRefreshStatusTimer = setTimeout(() => {
      el.textContent = '';
      el.className = 'source-refresh-status hidden';
      state.sourceRefreshStatusTimer = null;
    }, timeout);
  }
}

async function sourceEntriesSnapshot(sourceId) {
  if (!sourceId) return [];
  const params = new URLSearchParams({ source: sourceId });
  const data = await api('/api/entries?' + params.toString());
  return Array.isArray(data.entries) ? data.entries : [];
}

function newEntryCount(beforeEntries = [], afterEntries = []) {
  const beforeIds = new Set(beforeEntries.map(entry => entry && entry.id).filter(Boolean));
  return afterEntries.filter(entry => entry && entry.id && !beforeIds.has(entry.id)).length;
}

/* ---------- Reader ---------- */
function sanitize(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,form,iframe,object,embed,button,input,select,textarea,svg,canvas').forEach(n => n.remove());
  doc.querySelectorAll('.pencraft,.pc-reset,.icon-container,.image-link-expand,.view-image,[class*="image-link"],[class*="view-image"]').forEach(n => {
    if (!n.querySelector('img') && !n.textContent.replace(/\s+/g, '').trim()) n.remove();
  });
  doc.querySelectorAll('a,div,span').forEach(n => {
    if (n.querySelector('img,video,audio,table,hr')) return;
    if (n.textContent.replace(/\s+/g, '').trim()) return;
    n.remove();
  });
  doc.querySelectorAll('*').forEach(n => [...n.attributes].forEach(a => { if (/^on/i.test(a.name)) n.removeAttribute(a.name); }));
  const cleaned = doc.body.innerHTML;
  if (window.DOMPurify) {
    return DOMPurify.sanitize(cleaned, {
      FORBID_TAGS: ['style', 'form', 'input', 'button', 'svg', 'canvas', 'iframe', 'object', 'embed'],
      ADD_ATTR: ['target'],
    });
  }
  return cleaned;
}

function plainTextFromHtml(value) {
  const doc = new DOMParser().parseFromString(String(value || ''), 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

function entryOriginalTextLength(entry = state.activeEntry) {
  if (!entry) return 0;
  const content = contentCache.get(entry.id) || entry.content || '';
  return plainTextFromHtml(content).length;
}

function hasUsableOriginalContent(entry = state.activeEntry) {
  return entryOriginalTextLength(entry) >= 700;
}

function translationPairText(pair) {
  if (!pair) return '';
  return String(pair.target || '').trim() || plainTextFromHtml(pair.targetHtml);
}

function normalizeBlockText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

const TRANSLATION_BLOCK_SELECTOR = 'h1,h2,h3,h4,h5,h6,p,ul,ol,blockquote,pre,table,figure,img,hr,li';

function isNestedTranslationBlock(el) {
  const parent = el.parentElement && el.parentElement.closest(TRANSLATION_BLOCK_SELECTOR);
  return Boolean(parent);
}

function sourceHtmlForBrowserBlock(el) {
  const tag = el.tagName.toLowerCase();
  const parent = el.parentElement;
  if (/^h[1-6]$/.test(tag) && parent && parent.tagName && parent.tagName.toLowerCase() === 'a') {
    const href = parent.getAttribute('href') || '';
    return `<${tag}><a href="${escapeHtml(href)}">${el.innerHTML}</a></${tag}>`;
  }
  return el.outerHTML;
}

function extractTranslationSourceBlocks(entry = state.activeEntry) {
  const html = (entry && (entry.content || contentCache.get(entry.id))) || '';
  if (!html) return [];
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  const nodes = [...doc.body.querySelectorAll(TRANSLATION_BLOCK_SELECTOR)]
    .filter(el => !isNestedTranslationBlock(el));
  return nodes.map(el => {
    const tag = el.tagName.toLowerCase();
    const htmlBlock = sourceHtmlForBrowserBlock(el);
    const source = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const kind = tag === 'img' || tag === 'figure' || tag === 'hr' ? 'media' : 'text';
    return { tag, html: htmlBlock, source, kind };
  }).filter(block => block.kind === 'media' || block.source.length >= 12).slice(0, 40);
}

function sourceLinksFromHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  return [...doc.querySelectorAll('a[href]')]
    .map(a => ({
      href: a.getAttribute('href') || '',
      label: (a.textContent || '').replace(/\s+/g, ' ').trim() || '源链接',
    }))
    .filter(link => /^https?:\/\//i.test(link.href))
    .slice(0, 6);
}

function sourceImagesFromHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  return [...doc.querySelectorAll('img[src]')]
    .map(img => {
      img.setAttribute('loading', 'lazy');
      img.setAttribute('referrerpolicy', 'no-referrer');
      return img.outerHTML;
    })
    .join('');
}

function targetWithSourceLinks(target, sourceHtml, source = '') {
  const text = escapeHtml(target || '');
  const links = sourceLinksFromHtml(sourceHtml);
  if (!links.length) return text;
  const existing = String(target || '');
  const missing = links.filter(link => !existing.includes(link.href));
  if (!missing.length) return text;
  if (missing.length === 1) {
    const link = missing[0];
    const sourceText = normalizeBlockText(source);
    const linkText = normalizeBlockText(link.label);
    const linkCoversBlock = sourceText && linkText && linkText.length >= sourceText.length * 0.65;
    if (linkCoversBlock) {
      return `<a href="${escapeHtml(link.href)}" target="_blank" rel="noopener">${text}</a>`;
    }
  }
  const refs = missing
    .map(link => `<a href="${escapeHtml(link.href)}" target="_blank" rel="noopener">${escapeHtml(link.label)}</a>`)
    .join('、');
  return `${text}<span class="translation-links">链接：${refs}</span>`;
}

function targetHtmlFromSourceBlock(block, target) {
  const tag = block && block.tag || 'p';
  const cleanTarget = String(target || '').trim();
  if (!cleanTarget) return '';
  const linked = targetWithSourceLinks(cleanTarget, block.html, block.source);
  const media = sourceImagesFromHtml(block.html);
  if (tag === 'blockquote') return `<blockquote><p>${linked}</p>${media}</blockquote>`;
  if (/^h[1-6]$/.test(tag)) return `<${tag}>${linked}</${tag}>`;
  if (tag === 'pre') return `<pre><code>${escapeHtml(cleanTarget)}</code></pre>`;
  if (tag === 'li') return `<ul><li>${linked}</li></ul>`;
  if (tag === 'td' || tag === 'th') return `<p>${linked}</p>`;
  return `<p>${linked}</p>${media}`;
}

function enrichedTranslationBlocks(translation) {
  const pairs = translation && Array.isArray(translation.content) ? translation.content : [];
  if (!pairs.length) return [];
  const hasRichBlocks = pairs.some(pair => pair && (pair.targetHtml || pair.sourceHtml || pair.tag || pair.kind === 'media'));
  if (hasRichBlocks) return pairs.map((pair, index) => ({
    ...pair,
    i: Number(pair.i ?? index),
    target: translationPairText(pair),
    targetHtml: pair.targetHtml || targetHtmlFromSourceBlock({
      tag: pair.tag || 'p',
      html: pair.sourceHtml || '',
      source: pair.source || '',
    }, translationPairText(pair)),
  }));

  const sourceBlocks = extractTranslationSourceBlocks();
  if (!sourceBlocks.length) return pairs;
  const out = [];
  let pairIndex = 0;
  for (const block of sourceBlocks) {
    if (block.kind === 'media') {
      out.push({
        kind: 'media',
        tag: block.tag,
        source: block.source,
        sourceHtml: block.html,
        target: '',
        targetHtml: block.html,
      });
      continue;
    }
    let matchIndex = -1;
    const blockText = normalizeBlockText(block.source);
    for (let i = pairIndex; i < Math.min(pairs.length, pairIndex + 4); i++) {
      const pairText = normalizeBlockText(pairs[i] && pairs[i].source);
      if (pairText && (pairText === blockText || pairText.includes(blockText) || blockText.includes(pairText))) {
        matchIndex = i;
        break;
      }
    }
    if (matchIndex < 0) matchIndex = pairIndex;
    const pair = pairs[matchIndex];
    if (!pair) continue;
    pairIndex = Math.max(matchIndex + 1, pairIndex + 1);
    const target = translationPairText(pair);
    out.push({
      ...pair,
      tag: block.tag,
      sourceHtml: block.html,
      target,
      targetHtml: targetHtmlFromSourceBlock(block, target),
    });
  }
  return out.some(block => block.target || block.targetHtml) ? out : pairs;
}

function translationBlockTargetHtml(block) {
  const html = block && block.targetHtml ? block.targetHtml : targetHtmlFromSourceBlock({
    tag: block && block.tag || 'p',
    html: block && block.sourceHtml || '',
    source: block && block.source || '',
  }, translationPairText(block));
  return sanitize(html || `<p>${escapeHtml(translationPairText(block))}</p>`);
}

const contentCache = new Map();

function formatAssetTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeReaderPrefs(raw = {}) {
  const prefs = raw && typeof raw === 'object' ? raw : {};
  const font = READER_FONTS[prefs.font] ? prefs.font : READER_PREF_DEFAULTS.font;
  return {
    fontSize: clampNumber(prefs.fontSize, 15, 20, READER_PREF_DEFAULTS.fontSize),
    lineHeight: clampNumber(prefs.lineHeight, 1.65, 2.05, READER_PREF_DEFAULTS.lineHeight),
    measure: clampNumber(prefs.measure, 56, 84, READER_PREF_DEFAULTS.measure),
    font,
  };
}

function persistReaderPrefs() {
  storage.setItem('qm_reader_prefs', JSON.stringify(state.readerPrefs));
}

function readerLanguageRoot(tab = state.readerTab) {
  if (tab === 'rewrite') return $('#rewrite-content');
  if (tab === 'translation') return $('#translation-list');
  return $('#reader-content');
}

function readerLanguageSample(tab = state.readerTab) {
  const root = readerLanguageRoot(tab);
  const text = elementTextForCopy(root);
  if (text) return text.slice(0, 6000);
  const entry = state.activeEntry;
  return [entry?.titleZh || entry?.title || '', entry?.titleZh ? entry?.title || '' : '', entry?.summary || '']
    .filter(Boolean)
    .join('\n')
    .slice(0, 2000);
}

function readerLanguageProfile(text) {
  const sample = String(text || '');
  const cjk = (sample.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
  const latin = (sample.match(/[A-Za-z]/g) || []).length;
  const total = Math.max(1, cjk + latin);
  const ratio = cjk / total;
  if (cjk >= 80 && ratio >= 0.2) return 'cjk';
  if (cjk >= 24 && ratio >= 0.1) return 'mixed';
  return 'latin';
}

function adaptiveReaderMeasure(profile, prefs = state.readerPrefs) {
  const measure = normalizeReaderPrefs(prefs).measure;
  if (profile === 'cjk') {
    return {
      value: clampNumber(37 + (measure - 56) * (10 / 28), 37, 47, 42),
      unit: 'em',
    };
  }
  if (profile === 'mixed') {
    return {
      value: clampNumber(measure - 2, 58, 74, 68),
      unit: 'ch',
    };
  }
  return {
    value: clampNumber(measure, 60, 76, 70),
    unit: 'ch',
  };
}

function updateReaderLanguageProfile() {
  const reader = $('#reader');
  const prefs = normalizeReaderPrefs(state.readerPrefs);
  const profile = state.activeEntry ? readerLanguageProfile(readerLanguageSample()) : 'latin';
  const adaptive = adaptiveReaderMeasure(profile, prefs);
  const lineHeightBoost = profile === 'cjk' ? 0.05 : profile === 'mixed' ? 0.03 : 0;
  const effectiveLineHeight = clampNumber(prefs.lineHeight + lineHeightBoost, 1.65, 2.1, prefs.lineHeight);
  document.documentElement.style.setProperty('--reader-measure-setting', `${prefs.measure}ch`);
  document.documentElement.style.setProperty('--reader-measure', `${adaptive.value.toFixed(adaptive.unit === 'em' ? 1 : 0)}${adaptive.unit}`);
  document.documentElement.style.setProperty('--reader-line-height-effective', effectiveLineHeight.toFixed(2));
  document.documentElement.style.setProperty('--reader-paragraph-gap', profile === 'cjk' ? '1.18em' : profile === 'mixed' ? '1.12em' : '1.02em');
  if (reader) {
    reader.dataset.readerLanguage = profile;
    reader.dataset.readerMeasureUnit = adaptive.unit;
  }
  const root = readerLanguageRoot();
  if (root && root.id !== 'translation-list') {
    const lang = profile === 'latin' ? 'en' : profile === 'cjk' ? 'zh-CN' : '';
    if (lang) root.lang = lang;
    else root.removeAttribute('lang');
  }
  return profile;
}

function applyReaderPrefs() {
  const prefs = normalizeReaderPrefs(state.readerPrefs);
  state.readerPrefs = prefs;
  const app = $('#app');
  const reader = $('#reader');
  document.documentElement.style.setProperty('--reader-font-size', `${prefs.fontSize}px`);
  document.documentElement.style.setProperty('--reader-line-height', prefs.lineHeight.toFixed(2));
  if (reader) reader.dataset.readerFont = prefs.font;
  if (app) app.classList.toggle('reader-immersive', Boolean(state.readerImmersive && state.activeEntry));
  updateReaderLanguageProfile();
  renderLeftCollapseToggle();
  renderReaderPrefs();
}

function renderReaderPrefs() {
  const prefs = normalizeReaderPrefs(state.readerPrefs);
  const panel = $('#reader-preferences');
  const toggle = $('#reader-prefs-toggle');
  if (panel) panel.classList.toggle('hidden', !state.readerPrefsOpen);
  if (toggle) {
    toggle.classList.toggle('active', Boolean(state.readerPrefsOpen));
    toggle.setAttribute('aria-expanded', state.readerPrefsOpen ? 'true' : 'false');
  }
  const immersive = $('#reader-immersive');
  if (immersive) {
    immersive.classList.toggle('active', Boolean(state.readerImmersive));
    immersive.setAttribute('aria-pressed', state.readerImmersive ? 'true' : 'false');
    setButtonIconLabel(immersive, state.readerImmersive ? 'minimize-2' : 'maximize-2', '沉浸阅读');
    immersive.title = state.readerImmersive ? '退出沉浸阅读' : '沉浸阅读';
  }
  const fontSizeValue = $('#reader-font-size-value');
  if (fontSizeValue) fontSizeValue.textContent = prefs.fontSize.toFixed(prefs.fontSize % 1 ? 1 : 0);
  const lineHeight = $('#reader-line-height');
  if (lineHeight) {
    lineHeight.value = prefs.lineHeight.toFixed(2);
    lineHeight.title = `行高 ${prefs.lineHeight.toFixed(2)}`;
  }
  const measure = $('#reader-measure');
  if (measure) {
    measure.value = String(Math.round(prefs.measure));
    measure.title = `栏宽 ${Math.round(prefs.measure)}ch`;
  }
  const font = $('#reader-font-family');
  if (font) font.value = prefs.font;
}

function setReaderPrefsOpen(open) {
  state.readerPrefsOpen = Boolean(open);
  renderReaderPrefs();
}

function setReaderPref(name, value) {
  state.readerPrefs = normalizeReaderPrefs({ ...state.readerPrefs, [name]: value });
  persistReaderPrefs();
  applyReaderPrefs();
}

function setReaderImmersive(enabled) {
  state.readerImmersive = Boolean(enabled);
  storage.setItem('qm_reader_immersive', state.readerImmersive ? '1' : '0');
  applyReaderPrefs();
}

function createAgentPromptId() {
  return `prompt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeAgentPrompt(item, index = 0) {
  const raw = item && typeof item === 'object' ? item : {};
  const label = String(raw.label || '').trim().slice(0, 24);
  const prompt = String(raw.prompt || '').trim().slice(0, 2400);
  if (!label || !prompt) return null;
  return {
    id: String(raw.id || `default-${index}`).trim() || `default-${index}`,
    label,
    prompt,
  };
}

function defaultAgentPrompts() {
  return DEFAULT_AGENT_PROMPTS
    .map((item, index) => normalizeAgentPrompt({ ...item, id: `default-${index + 1}` }, index))
    .filter(Boolean);
}

function loadAgentPrompts() {
  const stored = readJson('qm_agent_prompts', 'null');
  if (Array.isArray(stored)) return stored.map(normalizeAgentPrompt).filter(Boolean).slice(0, AGENT_PROMPT_LIMIT);
  return defaultAgentPrompts();
}

function persistAgentPrompts() {
  storage.setItem('qm_agent_prompts', JSON.stringify((state.agentPrompts || []).map(item => ({
    id: item.id,
    label: item.label,
    prompt: item.prompt,
  }))));
}

function agentPromptById(id) {
  return (state.agentPrompts || []).find(item => item.id === id) || null;
}

function visibleAgentPrompts() {
  return Array.isArray(state.agentPrompts) ? state.agentPrompts : defaultAgentPrompts();
}

function renderAgentPrompts() {
  const wrap = $('.agent-prompts');
  if (!wrap) return;
  const prompts = visibleAgentPrompts().slice(0, 5);
  wrap.innerHTML = `
    <div class="agent-prompt-row" role="group" aria-label="快捷提示">
      ${prompts.map(item => `
        <button class="agent-prompt agent-prompt-chip" type="button" data-agent-prompt-id="${escapeHtml(item.id)}" data-prompt="${escapeHtml(item.prompt)}" title="${escapeHtml(item.prompt)}">${escapeHtml(item.label)}</button>
      `).join('')}
    </div>
    <button class="agent-prompt-manage" type="button" data-agent-prompt-manage title="管理常用提示词" aria-label="管理常用提示词">${lucideIcon('ellipsis')}</button>
  `;
}

function renderAgentPromptManager() {
  const list = $('#agent-prompt-list');
  const queryInput = $('#agent-prompt-search');
  if (queryInput && queryInput.value !== state.agentPromptQuery) queryInput.value = state.agentPromptQuery || '';
  if (!list) return;
  const query = String(state.agentPromptQuery || '').trim().toLowerCase();
  const prompts = visibleAgentPrompts()
    .filter(item => !query || `${item.label}\n${item.prompt}`.toLowerCase().includes(query));
  list.innerHTML = prompts.length ? prompts.map(item => `
    <div class="agent-prompt-library-item" data-agent-prompt-item="${escapeHtml(item.id)}">
      <div class="agent-prompt-library-copy">
        <strong>${escapeHtml(item.label)}</strong>
        <p>${escapeHtml(item.prompt)}</p>
      </div>
      <div class="agent-prompt-library-actions">
        <button type="button" class="ghost-btn" data-agent-prompt-use="${escapeHtml(item.id)}">使用</button>
        <button type="button" class="ghost-btn" data-agent-prompt-edit="${escapeHtml(item.id)}">编辑</button>
        <button type="button" class="ghost-btn danger" data-agent-prompt-delete="${escapeHtml(item.id)}">删除</button>
      </div>
    </div>
  `).join('') : '<div class="agent-prompt-empty">没有匹配的提示词</div>';
}

function setAgentPromptForm(item = null) {
  state.agentPromptEditingId = item ? item.id : '';
  const id = $('#agent-prompt-id');
  const label = $('#agent-prompt-label');
  const prompt = $('#agent-prompt-content');
  const save = $('#agent-prompt-save');
  if (id) id.value = item ? item.id : '';
  if (label) label.value = item ? item.label : '';
  if (prompt) prompt.value = item ? item.prompt : '';
  if (save) save.textContent = item ? '保存修改' : '添加';
}

function openAgentPromptManager(editId = '') {
  const modal = $('#agent-prompt-modal');
  if (!modal) return;
  const editItem = editId ? agentPromptById(editId) : null;
  setAgentPromptForm(editItem);
  renderAgentPromptManager();
  modal.classList.remove('hidden');
  setTimeout(() => (editItem ? $('#agent-prompt-content') : $('#agent-prompt-label'))?.focus(), 30);
}

function closeAgentPromptManager() {
  $('#agent-prompt-modal')?.classList.add('hidden');
}

function saveAgentPromptFromForm() {
  const label = String($('#agent-prompt-label')?.value || '').trim();
  const prompt = String($('#agent-prompt-content')?.value || '').trim();
  const id = String($('#agent-prompt-id')?.value || '').trim();
  if (!label || !prompt) {
    toast('请填写名称和提示词');
    return;
  }
  const normalized = normalizeAgentPrompt({ id: id || createAgentPromptId(), label, prompt });
  if (!normalized) return;
  const list = Array.isArray(state.agentPrompts) ? [...state.agentPrompts] : [];
  const index = list.findIndex(item => item.id === normalized.id);
  if (index >= 0) list[index] = normalized;
  else {
    if (list.length >= AGENT_PROMPT_LIMIT) {
      toast(`最多保存 ${AGENT_PROMPT_LIMIT} 条常用提示词`);
      return;
    }
    list.unshift(normalized);
  }
  state.agentPrompts = list;
  persistAgentPrompts();
  setAgentPromptForm(index >= 0 ? normalized : null);
  renderAgentPrompts();
  renderAgentPromptManager();
  updateAgentControls();
  toast(index >= 0 ? '提示词已更新' : '提示词已添加');
}

async function deleteAgentPrompt(id) {
  const item = agentPromptById(id);
  if (!item) return;
  const ok = await showConfirmDialog({
    title: '删除提示词',
    message: `确认删除“${item.label}”？`,
    confirmText: '删除',
    danger: true,
  });
  if (!ok) return;
  state.agentPrompts = (state.agentPrompts || []).filter(prompt => prompt.id !== id);
  persistAgentPrompts();
  if (state.agentPromptEditingId === id) setAgentPromptForm(null);
  renderAgentPrompts();
  renderAgentPromptManager();
  updateAgentControls();
  toast('提示词已删除');
}

function agentContextTitle(context = state.agentContext) {
  if (!context) return '';
  if (context.type === 'comment') return '人工点评';
  if (context.type === 'selection') return '选中文本';
  return context.body ? '划线点评' : '划线';
}

function agentContextSurfaceLabel(context = state.agentContext) {
  if (!context) return '';
  if (context.surface) return ANNOTATION_SURFACE_LABELS[normalizeAnnotationSurface(context.surface)] || '';
  return '';
}

function agentContextBodyText(context = state.agentContext) {
  if (!context) return '';
  const lines = [];
  if (context.quote) lines.push(`引用：${context.quote}`);
  if (context.body) lines.push(`${context.type === 'comment' ? '点评' : '说明'}：${context.body}`);
  const replies = Array.isArray(context.replies)
    ? context.replies.map(reply => String(reply && reply.body || '').trim()).filter(Boolean)
    : [];
  if (replies.length) lines.push(`回复：${replies.slice(0, 3).join(' / ')}`);
  return lines.join('\n');
}

function agentContextPromptPrefix(context = state.agentContext) {
  const body = agentContextBodyText(context);
  if (!body) return '';
  const scope = [agentContextTitle(context), agentContextSurfaceLabel(context)].filter(Boolean).join(' · ');
  return [
    '【当前引用上下文】',
    scope ? `类型：${scope}` : '',
    body,
  ].filter(Boolean).join('\n');
}

function withAgentContext(content) {
  const text = String(content || '').trim();
  const prefix = agentContextPromptPrefix();
  if (!text || !prefix || text.includes('【当前引用上下文】')) return text;
  return `${prefix}\n\n【用户问题】\n${text}`;
}

function agentContextCardHtml(context = state.agentContext) {
  if (!context) return '';
  const title = agentContextTitle(context);
  const surface = agentContextSurfaceLabel(context);
  const quote = plainSnippet(context.quote || context.body || '', 160);
  const body = context.quote && context.body ? plainSnippet(context.body, 140) : '';
  const meta = [surface, context.author, context.createdAt ? formatAssetTime(context.createdAt) : ''].filter(Boolean).join(' · ');
  return `
    <div class="agent-inline-context-card">
      <div class="agent-inline-context-top">
        <span>${escapeHtml(title)}</span>
        <button type="button" class="agent-context-clear" data-agent-context-clear title="清除引用上下文" aria-label="清除引用上下文">${lucideIcon('x')}</button>
      </div>
      ${meta ? `<div class="agent-inline-context-meta">${escapeHtml(meta)}</div>` : ''}
      <blockquote>${escapeHtml(quote || '已加入当前上下文')}</blockquote>
      ${body ? `<p>${escapeHtml(body)}</p>` : ''}
    </div>`;
}

function bindAgentContextNode(root) {
  if (!root) return;
  const clear = root.querySelector('[data-agent-context-clear]');
  if (clear) clear.onclick = () => clearAgentContext();
}

function renderAgentInlineContext() {
  const el = $('#agent-inline-context');
  if (!el) return;
  if (!state.agentContext) {
    el.innerHTML = '';
    el.classList.add('hidden');
    return;
  }
  el.innerHTML = agentContextCardHtml();
  el.classList.remove('hidden');
  bindAgentContextNode(el);
}

function clearAgentContext() {
  state.agentContext = null;
  renderAgentInlineContext();
  renderAgentContextStrip();
}

function setAgentContext(context, { focus = true } = {}) {
  if (!context) return;
  state.agentContext = {
    ...context,
    entryId: state.activeEntry?.id || '',
    createdAt: context.createdAt || Date.now(),
  };
  setContextPanel('agent', { expand: true });
  renderAgentInlineContext();
  renderAgentContextStrip();
  updateAgentControls();
  if (focus) focusAgentComposer();
  toast('已加入 AI 上下文');
}

function focusAgentComposer() {
  setTimeout(() => {
    const input = $('#agent-input');
    if (!input || input.disabled) return;
    input.focus({ preventScroll: true });
    if ('selectionStart' in input) input.selectionStart = input.selectionEnd = input.value.length;
  }, 180);
}

function contextFromAnnotation(item) {
  if (!item) return null;
  return {
    type: 'annotation',
    annotationId: item.id,
    surface: item.surface,
    quote: item.quote || '',
    body: item.body || '',
    replies: item.replies || [],
    author: item.author || '',
    createdAt: item.updatedAt || item.createdAt || Date.now(),
  };
}

function contextFromComment(comment) {
  if (!comment) return null;
  const display = commentDisplayParts(comment.body);
  return {
    type: 'comment',
    commentId: comment.id,
    quote: '',
    body: display.body || comment.body || '',
    author: comment.author || '',
    createdAt: comment.updatedAt || comment.createdAt || Date.now(),
  };
}

function sendAnnotationDraftToAgent() {
  const draft = state.annotationDraft;
  if (!draft) return;
  setAgentContext({
    type: 'selection',
    surface: draft.surface,
    quote: draft.quote,
    body: $('#annotation-popover-input')?.value.trim() || '',
    author: state.me?.displayName || '读者',
  });
  hideAnnotationPopover();
  window.getSelection()?.removeAllRanges();
}

function sendAnnotationToAgent(annotationId) {
  const item = (state.annotations || []).find(annotation => annotation.id === annotationId);
  if (!item) return toast('找不到这条划线点评');
  setAgentContext(contextFromAnnotation(item));
}

function sendCommentToAgent(commentId) {
  const comment = (state.comments || []).find(item => item.id === commentId);
  if (!comment) return toast('找不到这条点评');
  setAgentContext(contextFromComment(comment));
}

function renderAgentContextStrip() {
  const el = $('#agent-context-strip');
  if (!el) return;
  const entry = state.activeEntry;
  if (!entry) {
    el.innerHTML = '<span>未选择文章</span>';
    return;
  }
  const assets = mergeAssets(entry);
  const stats = entryStats(entry);
  const parts = [
    ['上下文', '当前文章'],
    state.agentContext ? ['引用', agentContextTitle(state.agentContext)] : null,
    ['划线', formatCompactCount((state.annotations || []).length) || '0'],
    ['点评', formatCompactCount((state.comments || []).length) || '0'],
    ['对话', formatCompactCount((state.agentMessages || []).length) || '0'],
  ].filter(Boolean);
  if (assets.latestAt) parts.push(['资产', formatAssetTime(assets.latestAt)]);
  if (stats.viewCount) parts.push(['访问', formatCompactCount(stats.viewCount)]);
  el.innerHTML = parts.map(([label, value]) => `
    <span class="agent-context-chip"><em>${escapeHtml(label)}</em>${escapeHtml(value)}</span>
  `).join('');
}

function agentEmptyHtml(kind = 'empty') {
  const hasArticle = Boolean(state.activeEntry);
  const title = !hasArticle ? '先选择一篇文章' : kind === 'busy' ? '正在组织回答' : '围绕当前文章开始伴读';
  const note = !hasArticle
    ? '未选择上下文。'
    : '回答会尽量围绕正文；关键事实请回到原文核查。';
  return `
    <div class="agent-empty agent-empty-state">
      <div class="agent-empty-mark">AI</div>
      <strong>${escapeHtml(title)}</strong>
      <p>${escapeHtml(note)}</p>
    </div>`;
}

function setReaderTitleLink(anchor, text, url, ariaPrefix = '打开原文') {
  if (!anchor) return;
  const value = String(text || '').trim() || '未命名文章';
  anchor.textContent = value;
  anchor.title = url ? '打开原文' : '';
  anchor.setAttribute('aria-label', url ? `${ariaPrefix}：${value}` : value);
  anchor.classList.toggle('disabled', !url);
  if (url) {
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener';
  } else {
    anchor.removeAttribute('href');
  }
}

function renderTitle(e) {
  const mainTitle = e.titleZh || e.title;
  const originalTitle = e.titleZh ? e.title : '';
  const mainLink = $('#reader-title-link');
  const originalLink = $('#reader-title-original-link');
  if (mainLink) {
    setReaderTitleLink(mainLink, mainTitle, e.link, '打开原文');
  } else {
    $('#reader-title').textContent = mainTitle;
  }
  const originalWrap = $('#reader-title-zh');
  if (originalWrap) originalWrap.classList.toggle('hidden', !originalTitle);
  if (originalLink) setReaderTitleLink(originalLink, originalTitle, e.link, '打开原文');
}

function updateFetchOriginalButton(entry = state.activeEntry) {
  const btn = $('#reader-fetch-original');
  if (!btn) return;
  const canFetch = Boolean(entry && /^https?:\/\//i.test(entry.link || ''));
  const fetching = Boolean(entry && state.fetchingOriginalIds.has(entry.id));
  const alreadyHandled = Boolean(entry && (entry.originalFetchedAt || hasUsableOriginalContent(entry)));
  btn.classList.toggle('hidden', !canFetch || alreadyHandled);
  btn.disabled = !canFetch || alreadyHandled || fetching;
  const label = fetching ? '获取中…' : entry && entry.originalFetchError ? '重新获取正文' : '获取正文';
  setButtonIconLabel(btn, fetching ? 'loader-circle' : 'book-open-text', label, {
    className: fetching ? 'app-icon app-icon-spin' : 'app-icon',
  });
  btn.title = entry && entry.originalFetchError ? `上次获取失败：${entry.originalFetchError}` : '从原始网页提取正文';
}

function updateReaderTocVisibility(tab = state.readerTab) {
  const toc = $('#reader-toc');
  if (!toc) return;
  toc.classList.toggle('hidden', tab !== 'original' || !state.readerTocAvailable);
}

function renderReaderToc(root = $('#reader-content')) {
  const toc = $('#reader-toc');
  const list = $('#reader-toc-list');
  if (!toc || !list || !root) return;
  const headings = [...root.querySelectorAll('h2,h3,h4')]
    .map((el, index) => {
      const text = el.textContent.replace(/\s+/g, ' ').trim();
      if (!text) return null;
      el.id = `reader-section-${index + 1}`;
      return { id: el.id, text, level: el.tagName.toLowerCase() };
    })
    .filter(Boolean)
    .slice(0, 24);
  state.readerTocAvailable = headings.length >= 2;
  if (!state.readerTocAvailable) {
    toc.open = false;
    list.innerHTML = '';
    updateReaderTocVisibility();
    return;
  }
  toc.open = false;
  list.innerHTML = headings.map(item => `
    <a class="reader-toc-link reader-toc-${item.level}" href="#${escapeHtml(item.id)}">${escapeHtml(item.text)}</a>
  `).join('');
  updateReaderTocVisibility();
}

function renderOriginalEmptyState(entry, options = {}) {
  const empty = $('#reader-original-empty');
  if (!empty) return;
  const hasContent = options.hasContent === undefined
    ? entryOriginalTextLength(entry) > 0
    : options.hasContent;
  const hasSummary = options.hasSummary === undefined
    ? Boolean(String(entry?.summary || '').trim())
    : options.hasSummary;
  const show = Boolean(entry && !hasContent);
  empty.classList.toggle('hidden', !show);
  if (!show) return;
  const error = String(entry.originalFetchError || '').trim();
  $('#reader-original-empty-title').textContent = error
    ? '正文获取失败'
    : hasSummary ? 'RSS 仅提供摘要' : 'RSS 未提供正文';
  $('#reader-original-empty-detail').textContent = error
    ? `上次获取失败：${error.slice(0, 240)}`
    : '可以尝试从原网页获取正文，或直接打开原文阅读。';
  const open = $('#reader-open-original');
  const canOpen = /^https?:\/\//i.test(entry.link || '');
  open.classList.toggle('hidden', !canOpen);
  if (canOpen) open.href = entry.link;
  empty.setAttribute('aria-busy', state.fetchingOriginalIds.has(entry.id) ? 'true' : 'false');
  updateFetchOriginalButton(entry);
}

function hydrateYouTubePodcastPlayers(root) {
  if (!root) return;
  root.querySelectorAll('.youtube-podcast-player[data-youtube-video-id]').forEach(player => {
    if (player.querySelector('iframe')) return;
    const videoId = String(player.dataset.youtubeVideoId || '').trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      player.removeAttribute('data-youtube-video-id');
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${videoId}`;
    iframe.title = 'YouTube 视频播放器';
    iframe.loading = 'lazy';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    player.prepend(iframe);
  });
}

function renderOriginalContent(entry, content) {
  const cleaned = sanitize(content || '');
  const hasContent = Boolean(plainTextFromHtml(cleaned) || /<(?:img|video|audio|table|hr)\b/i.test(cleaned));
  const summary = entry && entry.summary ? sanitize(`<p>${escapeHtml(entry.summary)}</p>`) : '';
  const readerContent = $('#reader-content');
  readerContent.innerHTML = hasContent ? cleaned : summary;
  hydrateYouTubePodcastPlayers(readerContent);
  readerContent.classList.toggle('hidden', !hasContent && !summary);
  $$('#reader-content a').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
  renderOriginalEmptyState(entry, { hasContent, hasSummary: Boolean(summary) });
  renderReaderToc(readerContent);
  updateReaderLanguageProfile();
  applyTextAnnotations();
  if (state.pendingAssetJump) settlePendingAssetJump(state.pendingAssetJump, { clear: false });
}

function elementFromNode(node) {
  return node && node.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement || null;
}

function articleContentLinkUrl(anchor) {
  if (!anchor || !anchor.closest('#reader-content, #rewrite-content, #translation-list')) return '';
  const raw = String(anchor.getAttribute('href') || '').trim();
  if (!raw || raw.startsWith('#')) return '';
  try {
    const url = new URL(raw, window.location.href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function articleContentLinkFromTarget(target) {
  const el = elementFromNode(target);
  const anchor = el && el.closest ? el.closest('a') : null;
  return articleContentLinkUrl(anchor) ? anchor : null;
}

function suppressAnnotationPopoverForLink() {
  state.suppressAnnotationUntil = Date.now() + 500;
  hideAnnotationPopover();
  window.getSelection?.()?.removeAllRanges();
}

function hideArticleLinkMenu() {
  state.articleLinkMenuUrl = '';
  const menu = $('#article-link-menu');
  if (!menu) return;
  menu.classList.add('hidden');
}

function showArticleLinkMenu(anchor, event) {
  const url = articleContentLinkUrl(anchor);
  if (!url) return false;
  state.articleLinkMenuUrl = url;
  const menu = $('#article-link-menu');
  const label = $('#article-link-menu-url');
  if (!menu || !label) return false;
  label.textContent = compactUrlLabel(url);
  menu.classList.remove('hidden');
  const rect = anchor.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const margin = 10;
  const preferredX = Number.isFinite(event.clientX) ? event.clientX : rect.left;
  const maxLeft = Math.max(margin, window.innerWidth - menuRect.width - margin);
  let left = Math.min(Math.max(margin, preferredX), maxLeft);
  let top = rect.bottom + 8;
  if (top + menuRect.height > window.innerHeight - margin) top = rect.top - menuRect.height - 8;
  if (top < margin) top = margin;
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  return true;
}

async function submitArticleLinkToSite() {
  const url = state.articleLinkMenuUrl;
  hideArticleLinkMenu();
  if (!url) return;
  const title = state.activeEntry && (state.activeEntry.titleZh || state.activeEntry.title);
  const note = title ? `来自《${title}》正文链接` : '';
  if (state.articleLinkSubmitting) return;
  state.articleLinkSubmitting = true;
  try {
    const data = await api('/api/submit-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, note }),
    });
    if (data.pending) {
      toast('投稿已进入审核队列，通过后才会抓取并公开');
    } else {
      await Promise.all([loadSources(), loadEntries(), loadContributors()]);
      updateListTitle();
      renderList();
      renderSidebar();
      toast('已收录到本站');
    }
  } catch (err) {
    toast('收录失败: ' + err.message, 5000);
  } finally {
    state.articleLinkSubmitting = false;
  }
}

function openArticleLinkInWindow() {
  const url = state.articleLinkMenuUrl;
  hideArticleLinkMenu();
  if (!url) return;
  window.open(url, '_blank', 'noopener');
}

function alignOnepagePanelToReaderTabs() {
  const pane = $('#reader-pane');
  const tabs = $('.reader-tabs');
  if (!pane || !tabs) return;
  const target = Math.max(0, tabs.offsetTop - 12);
  if (pane.scrollTop > target) pane.scrollTop = target;
}

function setReaderTab(tab, { syncUrl = true, replaceUrl = true } = {}) {
  const next = normalizeReaderTab(tab);
  state.readerTab = next;
  $$('.reader-tab').forEach(btn => {
    const active = btn.dataset.tab === next;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    btn.tabIndex = active ? 0 : -1;
  });
  const panels = {
    original: $('#reader-original-panel'),
    rewrite: $('#reader-rewrite-panel'),
    onepage: $('#reader-onepage-panel'),
    translation: $('#reader-translation'),
  };
  Object.entries(panels).forEach(([panelTab, panel]) => {
    const active = panelTab === next;
    panel?.classList.toggle('hidden', !active);
    panel?.setAttribute('aria-hidden', active ? 'false' : 'true');
  });
  if (next === 'onepage') alignOnepagePanelToReaderTabs();
  updateReaderTocVisibility(next);
  updateReaderLanguageProfile();
  applyTextAnnotations();
  if (syncUrl) syncReaderUrl({ replace: replaceUrl });
}

function handleReaderTab(tab, { preserveFocus = false, syncUrl = true, replaceUrl = true } = {}) {
  if (!preserveFocus) {
    state.readerFocus = null;
    state.readerAssetId = '';
  }
  setReaderTab(tab, { syncUrl, replaceUrl });
}

function handleReaderTabKeydown(event) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = $$('.reader-tab', event.currentTarget).filter(tab => !tab.disabled);
  if (!tabs.length) return;
  const currentIndex = Math.max(0, tabs.indexOf(document.activeElement));
  const nextIndex = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? tabs.length - 1
      : (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  event.preventDefault();
  event.stopPropagation();
  const next = tabs[nextIndex];
  next.focus();
  handleReaderTab(next.dataset.tab);
}

function maybeGenerateRewriteAfterLoad() {
  state.pendingRewriteGenerate = false;
}

function entryAssetHasContent(type, asset) {
  if (type === 'translation') return Boolean(asset && Array.isArray(asset.content) && asset.content.length);
  if (type === 'rewrite') return Boolean(asset && asset.body);
  if (type === 'onepage') return Boolean(asset && asset.html && asset.payload);
  return false;
}

function assetPreviewFromCurrent(type, asset) {
  if (!entryAssetHasContent(type, asset)) return null;
  const text = type === 'translation'
    ? asset.content.map(translationPairText).find(Boolean)
    : type === 'onepage'
      ? asset.previewText || asset.payload?.thesis?.text
      : asset.body;
  const previewText = assetSummaryText(text || '');
  if (!previewText) return null;
  return {
    type,
    id: asset.id || state.readerAssetId || '',
    role: '',
    author: asset.author || asset.createdBy || '',
    title: type === 'translation' ? asset.titleZh || '' : asset.title || '',
    model: asset.model || '',
    text: previewText,
    at: Number(asset.publishedAt || asset.updatedAt || asset.createdAt || 0) || Date.now(),
    helpfulCount: Number(asset.helpfulCount) || 0,
  };
}

function topHelpfulAssetPreview(items) {
  return items
    .filter(item => item && Number(item.helpfulCount || 0) > 0)
    .sort((a, b) => (Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0)) || (Number(b.at || 0) - Number(a.at || 0)))[0] || null;
}

function helpfulAiAssetItemCount(assets, type) {
  const items = assets && assets.items && Array.isArray(assets.items[type]) ? assets.items[type] : [];
  if (items.length) {
    return items.reduce((sum, item) => sum + (Number(item && item.helpfulCount) > 0 ? 1 : 0), 0);
  }
  const count = type === 'translation'
    ? assets && assets.translationHelpfulCount
    : type === 'onepage'
      ? assets && assets.onepageHelpfulCount
      : assets && assets.rewriteHelpfulCount;
  return Number(count) > 0 ? 1 : 0;
}

function entryAssetHelpfulPatch(type, asset, entry = state.activeEntry) {
  const assets = mergeAssets(entry);
  const nextCount = Number(asset && asset.helpfulCount) || 0;
  const commentHelpfulCount = Number(assets.commentHelpfulCount) || 0;
  const chatHelpfulCount = Number(assets.chatHelpfulCount) || 0;
  const previews = { ...(assets.previews || {}) };
  const preview = assetPreviewFromCurrent(type, asset) || previews[type] || null;
  const assetId = String((asset && asset.id) || state.readerAssetId || '').trim();
  const items = { ...(assets.items || {}) };
  let typeItems = Array.isArray(items[type]) ? items[type].map(item => ({ ...item })) : [];
  if (preview && assetId) {
    let found = false;
    typeItems = typeItems.map(item => {
      if (item.id !== assetId) return item;
      found = true;
      return { ...item, ...preview, id: assetId, helpfulCount: nextCount };
    });
    if (!found) typeItems.unshift({ ...preview, id: assetId, helpfulCount: nextCount });
    items[type] = typeItems;
  }
  if (preview) {
    const currentPreview = previews[type];
    const shouldUpdatePreview = !assetId
      || !currentPreview
      || currentPreview.id === assetId
      || Number(preview.at || 0) >= Number(currentPreview.at || 0);
    if (shouldUpdatePreview) previews[type] = { ...preview, helpfulCount: nextCount };
  }
  const typeHelpfulCount = typeItems.length
    ? typeItems.reduce((sum, item) => sum + (Number(item.helpfulCount) || 0), 0)
    : nextCount;
  const translationHelpfulCount = type === 'translation' ? typeHelpfulCount : Number(assets.translationHelpfulCount) || 0;
  const rewriteHelpfulCount = type === 'rewrite' ? typeHelpfulCount : Number(assets.rewriteHelpfulCount) || 0;
  const onepageHelpfulCount = type === 'onepage' ? typeHelpfulCount : Number(assets.onepageHelpfulCount) || 0;

  const topHelpfulTranslation = type === 'translation'
    ? topHelpfulAssetPreview(typeItems.length ? typeItems : [previews.translation])
    : assets.topHelpfulTranslation;
  const topHelpfulRewrite = type === 'rewrite'
    ? topHelpfulAssetPreview(typeItems.length ? typeItems : [previews.rewrite])
    : assets.topHelpfulRewrite;
  const topHelpfulOnepage = type === 'onepage'
    ? topHelpfulAssetPreview(typeItems.length ? typeItems : [previews.onepage])
    : assets.topHelpfulOnepage;
  const topHelpfulAsset = topHelpfulAssetPreview([
    topHelpfulTranslation,
    topHelpfulRewrite,
    topHelpfulOnepage,
    assets.topHelpfulComment,
    assets.topHelpfulChat,
  ]);
  const primaryPreview = preview && (
    !assets.preview
    || assets.preview.type === type
    || Number(preview.at || 0) >= Number(assets.preview.at || 0)
  ) ? previews[type] : assets.preview;

  return {
    [type]: entryAssetHasContent(type, asset) || Boolean(assets[type]),
    items,
    previews,
    preview: primaryPreview || null,
    translationHelpfulCount,
    rewriteHelpfulCount,
    onepageHelpfulCount,
    helpfulAssets: helpfulAiAssetItemCount({ ...assets, items, translationHelpfulCount, rewriteHelpfulCount, onepageHelpfulCount }, 'translation')
      + helpfulAiAssetItemCount({ ...assets, items, translationHelpfulCount, rewriteHelpfulCount, onepageHelpfulCount }, 'rewrite')
      + helpfulAiAssetItemCount({ ...assets, items, translationHelpfulCount, rewriteHelpfulCount, onepageHelpfulCount }, 'onepage'),
    helpfulCount: translationHelpfulCount + rewriteHelpfulCount + onepageHelpfulCount + commentHelpfulCount + chatHelpfulCount,
    topHelpfulTranslation,
    topHelpfulRewrite,
    topHelpfulOnepage,
    topHelpfulAsset,
  };
}

function renderAssetHelpfulButton(type, asset) {
  const btn = $(`#${type}-helpful`);
  if (!btn) return;
  const hasContent = entryAssetHasContent(type, asset);
  btn.classList.toggle('hidden', !hasContent);
  btn.disabled = !hasContent;
  if (!hasContent) {
    btn.classList.remove('active');
    btn.setAttribute('aria-pressed', 'false');
    btn.textContent = '有用';
    return;
  }
  const helpfulCount = Number(asset.helpfulCount) || 0;
  const active = Boolean(asset.helpfulByMe);
  btn.classList.toggle('active', active);
  btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  btn.textContent = helpfulCount ? `有用 ${helpfulCount}` : '有用';
  btn.title = active ? '取消有用标记' : '觉得这个资产有用';
}

function isVersionedTranslationEnvelope(data) {
  return Boolean(data && typeof data === 'object' && (
    Object.prototype.hasOwnProperty.call(data, 'schemaVersion')
    || Object.prototype.hasOwnProperty.call(data, 'documentId')
    || Object.prototype.hasOwnProperty.call(data, 'staleReasons')
    || Object.prototype.hasOwnProperty.call(data, 'job')
    || Object.prototype.hasOwnProperty.call(data, 'renderedHtml')
  ));
}

function sanitizeVersionedTranslationHtml(html) {
  if (!window.DOMPurify) return '';
  return DOMPurify.sanitize(String(html || ''), {
    FORBID_TAGS: ['script', 'style', 'form', 'input', 'button', 'svg', 'canvas', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['style'],
  });
}

function setTranslationJobStatus(message = '', { error = false } = {}) {
  const status = $('#translation-job-status');
  if (!status) return;
  status.textContent = String(message || '');
  status.classList.toggle('hidden', !message);
  status.classList.toggle('error', Boolean(error));
}

function currentTranslationAssetId() {
  return state.readerFocus === 'translation' ? String(state.readerAssetId || '').trim() : '';
}

function isTranslationRequestCurrent({ entryId, assetId, jobId, sequence, navigation }) {
  if (navigation && !navigation.isCurrent()) return false;
  if (state.activeEntry?.id !== entryId) return false;
  if (currentTranslationAssetId() !== assetId) return false;
  if (jobId && state.translationJob?.id !== jobId) return false;
  if (state.translationRequestSequence !== sequence) return false;
  return true;
}

function normalizedTranslationJob(data) {
  const raw = data && data.job && typeof data.job === 'object' ? data.job : data;
  const id = String(raw && (raw.id || data && data.jobId) || '').trim();
  if (!id) return null;
  const completedChunks = Number(raw.completedChunks ?? raw.progress?.completed) || 0;
  const totalChunks = Number(raw.totalChunks ?? raw.progress?.total) || 0;
  return {
    id,
    status: String(raw.status || 'queued'),
    completedChunks,
    totalChunks,
    error: raw.error || null,
  };
}

function isTerminalTranslationJob(job) {
  return ['failed', 'succeeded', 'superseded'].includes(String(job && job.status || ''));
}

function renderTranslationJob(job, { staleSource = false } = {}) {
  const btn = $('#reader-bilingual');
  if (!job) return;
  if (job.status === 'failed') {
    setTranslationJobStatus('翻译失败，请重试。', { error: true });
    btn.disabled = false;
    btn.textContent = '重试中文翻译';
    return;
  }
  if (job.status === 'superseded') {
    setTranslationJobStatus('原文或翻译规则已更新，请重新生成。');
    btn.disabled = false;
    btn.textContent = staleSource ? '更新中文翻译' : '重新生成中文翻译';
    return;
  }
  const progress = job.totalChunks ? ` ${job.completedChunks}/${job.totalChunks}` : '';
  setTranslationJobStatus(staleSource
    ? `原文已更新，正在生成新版…${progress}`
    : `正在生成中文翻译…${progress}`);
  btn.disabled = true;
  btn.textContent = progress ? `翻译中${progress}` : '翻译中…';
}

function renderTranslationEnvelopeState(data, { rendered = true } = {}) {
  const job = normalizedTranslationJob(data);
  if (job) {
    if (job.status === 'succeeded') {
      state.translationJob = null;
      if (rendered) setTranslationJobStatus('');
      return null;
    }
    state.translationJob = job;
    renderTranslationJob(job, { staleSource: data && data.status === 'stale_source' });
    return job;
  }
  if (data && data.status === 'stale_source') {
    setTranslationJobStatus('原文已更新，当前保留旧译文；可重新生成。');
    $('#reader-bilingual').textContent = '更新中文翻译';
  }
  return null;
}

function renderVersionedTranslation(data) {
  if (!isVersionedTranslationEnvelope(data)) {
    setTranslationJobStatus('');
    renderTranslation(data && data.translation);
    return true;
  }
  const compatibleTranslation = data.translation ? {
    ...data.translation,
    stale: data.status === 'stale_source' || Boolean(data.translation.stale),
  } : state.translation;
  if (Number(data.schemaVersion) !== 2) {
    renderTranslation(compatibleTranslation);
    return true;
  }
  const renderedHtml = sanitizeVersionedTranslationHtml(data.renderedHtml);
  if (!renderedHtml) {
    if (state.translation) renderTranslation(state.translation);
    setTranslationJobStatus('新版译文无法安全显示，请刷新页面后重试。', { error: true });
    return false;
  }
  const translation = compatibleTranslation || {};
  const hasContent = Boolean(Array.isArray(translation.content) && translation.content.length);
  state.translation = { ...translation, renderedHtml, schemaVersion: 2 };
  state.translationCompare = false;
  renderReaderStatsUi();
  const list = $('#translation-list');
  const empty = $('#translation-empty');
  const mode = $('#translation-view-toggle');
  const copy = $('#translation-copy');
  list.classList.remove('translation-compare');
  list.classList.add('translation-zh');
  list.innerHTML = renderedHtml;
  empty.classList.add('hidden');
  mode.classList.add('hidden');
  mode.disabled = true;
  mode.classList.remove('active');
  mode.setAttribute('aria-pressed', 'false');
  copy.classList.toggle('hidden', !hasContent);
  copy.disabled = !hasContent;
  renderAssetHelpfulButton('translation', state.translation);
  $('#reader-bilingual').disabled = false;
  $('#reader-bilingual').textContent = '重新生成中文翻译';
  $('#translation-meta').textContent = [translation.createdBy, translation.model, formatAssetTime(translation.updatedAt)].filter(Boolean).join(' · ');
  setTranslationJobStatus('');
  $$('#translation-list a').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
  updateReaderLanguageProfile();
  applyTextAnnotations();
  renderReaderAssetSummary();
  settlePendingAssetJump('translation');
  return true;
}

function scheduleTranslationJobPoll(context, waitMs = 900) {
  clearTimeout(state.translationPollTimer);
  state.translationPollTimer = setTimeout(() => pollTranslationJob(context), waitMs);
}

function resetTranslationRequestState() {
  clearTimeout(state.translationPollTimer);
  state.translationPollTimer = null;
  state.translationJob = null;
  state.translationRequestSequence += 1;
  setTranslationJobStatus('');
}

async function pollTranslationJob(context) {
  if (!isTranslationRequestCurrent(context)) return;
  try {
    const data = await api(`/api/translation-jobs/${encodeURIComponent(context.jobId)}`);
    if (!isTranslationRequestCurrent(context)) return;
    const job = normalizedTranslationJob(data);
    if (!job || job.id !== context.jobId) return;
    state.translationJob = job;
    if (job.status === 'superseded') {
      state.translationJob = null;
      await loadTranslation(state.activeEntry, { expectedAssetId: context.assetId });
      return;
    }
    if (job.status === 'succeeded') {
      state.translationJob = null;
      setTranslationJobStatus('翻译完成，正在刷新…');
      await loadTranslation(state.activeEntry, { expectedAssetId: context.assetId });
      return;
    }
    renderTranslationJob(job, { staleSource: context.staleSource });
    if (isTerminalTranslationJob(job)) return;
    scheduleTranslationJobPoll(context);
  } catch {
    if (!isTranslationRequestCurrent(context)) return;
    setTranslationJobStatus('暂时无法检查翻译进度，正在重试。');
    scheduleTranslationJobPoll(context, 2000);
  }
}

function renderTranslation(translation, { loading = false } = {}) {
  if (translation?.schemaVersion === 2 && translation.renderedHtml) return renderVersionedTranslation({
    schemaVersion: 2,
    translation,
    renderedHtml: translation.renderedHtml,
  });
  const hasContent = Boolean(translation && Array.isArray(translation.content) && translation.content.length);
  state.translation = hasContent ? translation : null;
  renderReaderStatsUi();
  const list = $('#translation-list');
  const empty = $('#translation-empty');
  const emptyText = empty.querySelector('p');
  const action = $('#reader-bilingual');
  const mode = $('#translation-view-toggle');
  const copy = $('#translation-copy');
  list.innerHTML = '';
  list.classList.toggle('translation-compare', state.translationCompare);
  list.classList.toggle('translation-zh', !state.translationCompare);
  mode.classList.toggle('hidden', !hasContent);
  mode.disabled = !hasContent;
  mode.classList.toggle('active', Boolean(state.translationCompare));
  mode.setAttribute('aria-pressed', state.translationCompare ? 'true' : 'false');
  mode.textContent = state.translationCompare ? '纯中文' : '对照';
  mode.title = state.translationCompare ? '切回纯中文译文' : '显示双语对照';
  copy.classList.toggle('hidden', !hasContent);
  copy.disabled = !hasContent;
  renderAssetHelpfulButton('translation', state.translation);
  if (loading) {
    empty.classList.remove('hidden');
    if (emptyText) emptyText.textContent = '正在检查这篇文章的翻译缓存…';
    action.disabled = true;
    action.textContent = '检查中…';
    $('#translation-meta').textContent = '检查中';
    renderAssetHelpfulButton('translation', null);
    return;
  }
  if (!hasContent) {
    empty.classList.remove('hidden');
    if (emptyText) emptyText.textContent = '这篇文章还没有中文翻译。';
    action.disabled = false;
    action.textContent = '生成中文翻译';
    $('#translation-meta').textContent = '暂无';
    renderAssetHelpfulButton('translation', null);
    return;
  }
  empty.classList.add('hidden');
  action.disabled = false;
  action.textContent = translation.stale ? '更新中文翻译' : '重新生成中文翻译';
  $('#translation-meta').textContent = [translation.stale ? '原文已更新' : '', translation.createdBy, translation.model, formatAssetTime(translation.updatedAt)].filter(Boolean).join(' · ');
  renderAssetHelpfulButton('translation', state.translation);
  const blocks = enrichedTranslationBlocks(translation);
  list.innerHTML = blocks.map(pair => state.translationCompare
    ? `<div class="translation-pair">
        <div class="translation-source">${pair.sourceHtml ? sanitize(pair.sourceHtml) : `<p>${escapeHtml(pair.source || '')}</p>`}</div>
        <div class="translation-target reader-content">${translationBlockTargetHtml(pair)}</div>
      </div>`
    : `<div class="translation-block">
        <div class="translation-target reader-content">${translationBlockTargetHtml(pair)}</div>
      </div>`).join('');
  $$('#translation-list a').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
  updateReaderLanguageProfile();
  applyTextAnnotations();
  renderReaderAssetSummary();
  settlePendingAssetJump('translation');
}

function copyTranslationText() {
  const translation = state.translation;
  const lines = translation && Array.isArray(translation.content)
    ? translation.content.map(translationPairText).filter(Boolean)
    : [];
  copyText(lines.join('\n\n'), '译文已复制');
}

async function loadTranslation(entry, { expectedAssetId = currentTranslationAssetId() } = {}) {
  const sequence = ++state.translationRequestSequence;
  const context = { entryId: entry.id, assetId: expectedAssetId, jobId: '', sequence, navigation: getWorkspaceNavigation().current() };
  state.translationLoading = true;
  if (state.translation) setTranslationJobStatus('正在检查翻译更新…');
  else renderTranslation(null, { loading: true });
  try {
    const query = expectedAssetId ? `?assetId=${encodeURIComponent(expectedAssetId)}` : '';
    const data = await api(`/api/entry/${encodeURIComponent(entry.id)}/translation${query}`);
    if (!isTranslationRequestCurrent(context)) return;
    if (isVersionedTranslationEnvelope(data)) {
      const rendered = renderVersionedTranslation(data);
      const job = renderTranslationEnvelopeState(data, { rendered });
      if (job && !isTerminalTranslationJob(job)) {
        scheduleTranslationJobPoll({ ...context, jobId: job.id, staleSource: data.status === 'stale_source' });
      }
    } else {
      setTranslationJobStatus('');
      renderTranslation(data.translation);
    }
    if (data.translation && Array.isArray(data.translation.content) && data.translation.content.length) {
      updateEntryAssets(entry.id, entryAssetHelpfulPatch('translation', data.translation), { rerenderList: false });
      renderList();
    }
  } catch {
    if (!isTranslationRequestCurrent(context)) return;
    if (!state.translation) renderTranslation(null);
    setTranslationJobStatus('翻译加载失败，请重试。', { error: true });
  } finally {
    if (!isTranslationRequestCurrent(context)) return;
    state.translationLoading = false;
    if (state.pendingTranslationGenerate && state.activeEntry?.id === entry.id && state.readerTab === 'translation' && !state.translation) {
      state.pendingTranslationGenerate = false;
      generateTranslation();
    }
  }
}

function rewriteMetaText(rewrite) {
  if (!rewrite || !rewrite.body) return '';
  return [
    rewrite.stale ? '原文/链接已更新' : '',
    rewrite.model || DEFAULT_REWRITE_MODEL,
    formatAssetTime(rewrite.updatedAt),
  ].filter(Boolean).join(' · ');
}

function renderRewrite(rewrite) {
  state.rewrite = rewrite || null;
  const copyTextForEntry = rewriteUiCopy();
  updateRewriteUiLabels();
  renderReaderStatsUi();
  const content = $('#rewrite-content');
  const empty = $('#rewrite-empty');
  const copy = $('#rewrite-copy');
  const action = $('#reader-rewrite');
  const meta = $('#rewrite-meta');
  content.innerHTML = '';
  copy.classList.toggle('hidden', !rewrite || !rewrite.body);
  copy.disabled = !rewrite || !rewrite.body;
  renderAssetHelpfulButton('rewrite', state.rewrite);
  if (!rewrite || !rewrite.body) {
    empty.classList.remove('hidden');
    if (meta) {
      meta.textContent = '';
      meta.classList.add('hidden');
    }
    if (action) {
      action.textContent = copyTextForEntry.action;
      action.title = copyTextForEntry.generateTitle;
    }
    renderAssetHelpfulButton('rewrite', null);
    return;
  }
  empty.classList.add('hidden');
  const metaText = rewriteMetaText(rewrite);
  if (action) {
    action.textContent = rewrite.stale ? copyTextForEntry.stale : copyTextForEntry.redo;
    action.title = [rewrite.stale ? copyTextForEntry.updateTitle : copyTextForEntry.redoTitle, metaText].filter(Boolean).join(' · ');
  }
  if (meta) {
    meta.textContent = metaText;
    meta.classList.add('hidden');
  }
  renderAssetHelpfulButton('rewrite', state.rewrite);
  content.innerHTML = renderMarkdownLite(rewrite.body);
  $$('#rewrite-content a').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
  updateReaderLanguageProfile();
  applyTextAnnotations();
  renderReaderAssetSummary();
  settlePendingAssetJump('rewrite');
}

function copyRewriteText() {
  copyText(state.rewrite && state.rewrite.body, rewriteUiCopy().copied);
}

async function loadRewrite(entry) {
  const owner = getWorkspaceNavigation().current();
  state.rewriteLoading = true;
  renderRewrite(null);
  try {
    const assetId = state.readerFocus === 'rewrite' ? state.readerAssetId : '';
    const query = assetId ? `?assetId=${encodeURIComponent(assetId)}` : '';
    const data = await api(`/api/entry/${entry.id}/rewrite${query}`);
    if (!owner.isCurrent()) return false;
    if (state.activeEntry?.id !== entry.id) return;
    renderRewrite(data.rewrite);
    if (data.rewrite && data.rewrite.body) {
      updateEntryAssets(entry.id, entryAssetHelpfulPatch('rewrite', data.rewrite), { rerenderList: false });
      renderList();
    }
  } catch {
    if (!owner.isCurrent()) return false;
    renderRewrite(null);
  } finally {
    if (!owner.isCurrent()) return false;
    state.rewriteLoading = false;
    if (state.activeEntry?.id === entry.id) maybeGenerateRewriteAfterLoad(entry);
  }
}

function sanitizeOnepageHtml(html) {
  if (!window.DOMPurify) return '';
  return DOMPurify.sanitize(String(html || ''), {
    FORBID_TAGS: ['script', 'style', 'form', 'input', 'button', 'svg', 'canvas', 'iframe', 'object', 'embed', 'img'],
    FORBID_ATTR: ['style', 'src', 'srcset'],
  });
}

function onepageText(onepage = state.onepage) {
  const payload = onepage && onepage.payload;
  if (!payload) return '';
  const lines = [payload.title, payload.thesis?.text];
  if (Array.isArray(payload.keyPoints)) {
    lines.push('', '关键观点', ...payload.keyPoints.map(item => `${item.title}：${item.text}`));
  }
  if (Array.isArray(payload.evidence)) lines.push('', '事实依据', ...payload.evidence.map(item => item.text));
  if (payload.framework && Array.isArray(payload.framework.steps)) {
    lines.push('', payload.framework.title, ...payload.framework.steps.map(item => `${item.label}：${item.text}`));
  }
  if (Array.isArray(payload.implications)) lines.push('', '意味着什么', ...payload.implications.map(item => item.text));
  if (Array.isArray(payload.questions)) lines.push('', '继续思考', ...payload.questions);
  return lines.filter((line, index, all) => line || (index > 0 && all[index - 1])).join('\n');
}

function onepageCanGenerate() {
  return Boolean(state.me && state.siteAi && state.siteAi.onepageEnabled);
}

function onepageMetaText(onepage) {
  if (!onepage) return '';
  return [
    onepage.visibility === 'private' ? '私有预览' : '已发布',
    onepage.stale ? '原文已更新' : '',
    onepage.model,
    formatAssetTime(onepage.publishedAt || onepage.createdAt),
  ].filter(Boolean).join(' · ');
}

function renderOnepage(onepage) {
  state.onepage = onepage || null;
  const content = $('#onepage-content');
  const empty = $('#onepage-empty');
  const meta = $('#onepage-meta');
  const copy = $('#onepage-copy');
  const share = $('#onepage-share');
  const publish = $('#onepage-publish');
  const action = $('#reader-onepage');
  const hasContent = entryAssetHasContent('onepage', state.onepage);
  const canGenerate = onepageCanGenerate();
  content.innerHTML = '';
  copy.classList.toggle('hidden', !hasContent);
  copy.disabled = !hasContent;
  action.classList.toggle('hidden', !canGenerate);
  renderAiProfileSelect('#onepage-profile-select', 'onepage');
  action.disabled = state.onepageGenerating;
  action.textContent = hasContent ? (onepage.stale ? '更新' : '重新生成') : '生成';
  const canPublish = Boolean(hasContent && onepage.visibility === 'private' && canGenerate);
  publish.classList.toggle('hidden', !canPublish);
  publish.disabled = state.onepagePublishing;
  publish.textContent = state.onepagePublishing ? '发布中…' : '发布';
  const canShare = Boolean(hasContent && onepage.visibility === 'public');
  share.classList.toggle('hidden', !canShare);
  share.disabled = !canShare;
  renderAssetHelpfulButton('onepage', hasContent && onepage.visibility === 'public' ? onepage : null);

  if (!hasContent) {
    empty.classList.remove('hidden');
    empty.querySelector('p').textContent = canGenerate
      ? '这篇文章还没有速览。生成后先私有预览，再决定是否发布。'
      : '这篇文章还没有公开速览。';
    meta.textContent = '';
    meta.classList.add('hidden');
    return;
  }

  empty.classList.add('hidden');
  const safeHtml = sanitizeOnepageHtml(onepage.html);
  if (!safeHtml) {
    content.innerHTML = '<div class="onepage-safety-error">安全渲染组件未就绪，暂不显示内容。</div>';
  } else {
    content.innerHTML = safeHtml;
  }
  meta.textContent = onepageMetaText(onepage);
  meta.classList.remove('hidden');
  renderReaderAssetSummary();
  settlePendingAssetJump('onepage');
}

async function loadOnepage(entry) {
  const owner = getWorkspaceNavigation().current();
  state.onepageLoading = true;
  renderOnepage(null);
  try {
    const onepageId = state.readerFocus === 'onepage' ? state.readerAssetId : '';
    const query = onepageId ? `?onepageId=${encodeURIComponent(onepageId)}` : '';
    const data = await api(`/api/entry/${encodeURIComponent(entry.id)}/onepage${query}`);
    if (!owner.isCurrent()) return false;
    if (state.activeEntry?.id !== entry.id) return;
    renderOnepage(data.onepage);
    if (data.onepage && data.onepage.visibility === 'public') {
      updateEntryAssets(entry.id, entryAssetHelpfulPatch('onepage', data.onepage), { rerenderList: false });
      renderList();
    }
  } catch {
    if (!owner.isCurrent()) return false;
    if (state.activeEntry?.id === entry.id) renderOnepage(null);
  } finally {
    if (!owner.isCurrent()) return false;
    state.onepageLoading = false;
  }
}

async function generateOnepage({ force = false } = {}) {
  const owner = getWorkspaceNavigation().current();
  const entry = state.activeEntry;
  if (!entry || state.onepageGenerating) return;
  if (state.onepage && !force) {
    setReaderTab('onepage');
    return;
  }
  if (!requireAuth('login')) return;
  if (!onepageCanGenerate()) {
    toast('速览当前未对该账号开放');
    return;
  }
  const config = onepageAiConfig();
  if (!hasUsableAiConfig(config)) {
    openAiConfigModal('onepage', 'onepage');
    return;
  }
  state.readerAssetId = '';
  setReaderTab('onepage');
  state.onepageGenerating = true;
  renderOnepage(state.onepage);
  const action = $('#reader-onepage');
  action.textContent = '生成中…';
  try {
    const data = await api(`/api/entry/${encodeURIComponent(entry.id)}/onepage`, {
      method: 'POST',
      aiConfig: config,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force }),
    });
    if (!owner.isCurrent()) return;
    if (state.activeEntry?.id !== entry.id) return;
    if (data.entry) applyServerEntryUpdate(data.entry);
    renderOnepage(data.onepage);
    setReaderTab('onepage');
    toast(data.cached ? '已显示现有速览' : '速览已生成，仅自己可见');
  } catch (error) {
    if (!owner.isCurrent()) return;
    if (/API Key|未配置|Authentication|authentication|invalid_request_error|401/i.test(error.message)) {
      openAiConfigModal('onepage', 'onepage');
    }
    toast('速览生成失败: ' + error.message, 5000);
  } finally {
    if (!owner.isCurrent()) return;
    state.onepageGenerating = false;
    if (state.activeEntry?.id === entry.id) renderOnepage(state.onepage);
  }
}

async function publishOnepage() {
  const entry = state.activeEntry;
  const onepage = state.onepage;
  if (!entry || !onepage || onepage.visibility !== 'private' || state.onepagePublishing) return;
  if (!requireAuth('login')) return;
  state.onepagePublishing = true;
  renderOnepage(onepage);
  try {
    const data = await api(`/api/onepages/${encodeURIComponent(onepage.id)}/publish`, { method: 'POST' });
    if (state.activeEntry?.id !== entry.id) return;
    state.readerFocus = 'onepage';
    state.readerAssetId = data.onepage.id;
    renderOnepage(data.onepage);
    updateEntryAssets(entry.id, entryAssetHelpfulPatch('onepage', data.onepage), { rerenderList: false });
    renderList();
    syncReaderUrl({ replace: true });
    toast('速览已发布');
  } catch (error) {
    toast('速览发布失败: ' + error.message, 5000);
  } finally {
    state.onepagePublishing = false;
    if (state.activeEntry?.id === entry.id) renderOnepage(state.onepage);
  }
}

function copyOnepageText() {
  copyText(onepageText(), '速览已复制');
}

async function shareOnepage() {
  const entry = state.activeEntry;
  const onepage = state.onepage;
  if (!entry || !entryAssetHasContent('onepage', onepage) || onepage.visibility !== 'public') return;
  const url = readerAssetShareUrl('onepage', entry, onepage.id);
  const shareData = {
    title: `${onepage.title || entry.titleZh || entry.title || 'Namoo Reader'} · 速览`,
    text: onepage.previewText || '速览',
    url,
  };
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(shareData);
      return;
    } catch (error) {
      if (error && error.name === 'AbortError') return;
    }
  }
  copyText(url, '速览链接已复制');
}

async function toggleEntryAssetHelpful(type) {
  const entry = state.activeEntry;
  const asset = type === 'translation' ? state.translation : type === 'rewrite' ? state.rewrite : type === 'onepage' ? state.onepage : null;
  if (!entry || !entryAssetHasContent(type, asset)) return;
  if (!requireAuth('login')) return;
  const btn = $(`#${type}-helpful`);
  const nextHelpful = !asset.helpfulByMe;
  const assetId = String(asset.id || state.readerAssetId || '').trim();
  if (btn) btn.disabled = true;
  try {
    const data = await api(`/api/entry/${entry.id}/assets/${encodeURIComponent(type)}/helpful`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ helpful: nextHelpful, assetId }),
    });
    if (state.activeEntry?.id !== entry.id) return;
    const nextAsset = state.readerAssetId && (type === 'translation' || type === 'rewrite' || type === 'onepage')
      ? { ...asset, ...(data.reaction || {}) }
      : data[type] || { ...asset, ...(data.reaction || {}) };
    if (type === 'translation') renderTranslation(nextAsset);
    if (type === 'rewrite') renderRewrite(nextAsset);
    if (type === 'onepage') renderOnepage(nextAsset);
    updateEntryAssets(entry.id, entryAssetHelpfulPatch(type, nextAsset, state.activeEntry), { rerenderList: false });
    renderList();
    toast(nextHelpful ? '已标记有用' : '已取消有用标记');
  } catch (err) {
    toast('反馈失败: ' + err.message, 5000);
  } finally {
    renderAssetHelpfulButton(type, type === 'translation' ? state.translation : type === 'rewrite' ? state.rewrite : state.onepage);
  }
}

async function generateTranslation({ force = false } = {}) {
  const entry = state.activeEntry;
  if (!entry) return;
  const btn = $('#reader-bilingual');
  if (state.translation && !force) {
    setReaderTab('translation');
    return;
  }
  if (state.translationLoading) {
    state.pendingTranslationGenerate = true;
    setReaderTab('translation');
    return;
  }
  if (state.translationGenerating) return;
  if (state.translationJob && !isTerminalTranslationJob(state.translationJob)) return;
  if (!requireAuth('login')) return;
  state.readerAssetId = '';
  const sequence = ++state.translationRequestSequence;
  const context = { entryId: entry.id, assetId: '', jobId: '', sequence, navigation: getWorkspaceNavigation().current() };
  setReaderTab('translation');
  state.translationGenerating = true;
  btn.disabled = true;
  btn.textContent = '翻译中…';
  try {
    const data = await api(`/api/entry/${encodeURIComponent(entry.id)}/translation`, {
      method: 'POST',
      aiConfig: translationAiConfig(),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force }),
    });
    if (!isTranslationRequestCurrent(context)) return;
    if (data.entry) applyServerEntryUpdate(data.entry);
    if (isVersionedTranslationEnvelope(data)) {
      const rendered = renderVersionedTranslation(data);
      const job = renderTranslationEnvelopeState(data, { rendered });
      if (job && !isTerminalTranslationJob(job)) {
        scheduleTranslationJobPoll({ ...context, jobId: job.id, staleSource: data.status === 'stale_source' });
      }
    } else {
      setTranslationJobStatus('');
      renderTranslation(data.translation);
    }
    if (data.translation && Array.isArray(data.translation.content) && data.translation.content.length) {
      updateEntryAssets(entry.id, entryAssetHelpfulPatch('translation', data.translation), { rerenderList: false });
      renderList();
    }
    setReaderTab('translation');
    if (!state.translationJob) toast(data.originalFetched ? '已获取原文并保存双语翻译' : data.cached ? '已显示缓存翻译' : '双语翻译已保存');
  } catch (err) {
    if (!isTranslationRequestCurrent(context)) return;
    if (/API Key|未配置|Authentication|authentication|invalid_request_error|401/i.test(err.message)) {
      openAiConfigModal('translation', 'translation');
    }
    setTranslationJobStatus('翻译失败，请重试。', { error: true });
    toast('翻译失败，请重试', 5000);
  } finally {
    if (!isTranslationRequestCurrent(context)) return;
    state.translationGenerating = false;
    const activeJob = state.translationJob && !isTerminalTranslationJob(state.translationJob);
    btn.disabled = Boolean(activeJob);
    if (activeJob) renderTranslationJob(state.translationJob, { staleSource: state.translation?.stale });
    else if (!state.translation) btn.textContent = '生成中文翻译';
    else btn.textContent = state.translation.stale ? '更新中文翻译' : '重新生成中文翻译';
  }
}

async function generateRewrite({ force = false } = {}) {
  const owner = getWorkspaceNavigation().current();
  const entry = state.activeEntry;
  if (!entry) return;
  const btn = $('#reader-rewrite');
  if (state.rewrite && !force) {
    setReaderTab('rewrite');
    return;
  }
  if (state.rewriteGenerating) return;
  if (!requireAuth('login')) return;
  state.readerAssetId = '';
  setReaderTab('rewrite');
  state.rewriteGenerating = true;
  btn.disabled = true;
  btn.textContent = rewriteUiCopy(entry).generating;
  try {
    const data = await api(`/api/entry/${entry.id}/rewrite`, {
      method: 'POST',
      aiConfig: rewriteAiConfig(),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force }),
    });
    if (!owner.isCurrent()) return;
    if (state.activeEntry?.id !== entry.id) return;
    if (data.entry) applyServerEntryUpdate(data.entry);
    renderRewrite(data.rewrite);
    if (data.rewrite && data.rewrite.body) {
      updateEntryAssets(entry.id, entryAssetHelpfulPatch('rewrite', data.rewrite), { rerenderList: false });
      renderList();
    }
    setReaderTab('rewrite');
    const copyTextForEntry = rewriteUiCopy(state.activeEntry || entry);
    toast(data.originalFetched ? copyTextForEntry.fetched : data.cached ? copyTextForEntry.cached : copyTextForEntry.saved);
  } catch (err) {
    if (!owner.isCurrent()) return;
    if (/API Key|未配置|Authentication|authentication|invalid_request_error|401/i.test(err.message)) {
      openAiConfigModal('rewrite', 'rewrite');
    }
    toast(rewriteUiCopy(entry).failedPrefix + err.message, 5000);
  } finally {
    if (!owner.isCurrent()) return;
    state.rewriteGenerating = false;
    btn.disabled = false;
    const copyTextForEntry = rewriteUiCopy(state.activeEntry || entry);
    if (!state.rewrite) btn.textContent = copyTextForEntry.action;
    else btn.textContent = state.rewrite.stale ? copyTextForEntry.stale : copyTextForEntry.redo;
  }
}

async function observeOriginalFetch(entry, owner, operation) {
  if (!operation) return;
  await operation;
  if (!owner.isCurrent() || state.activeEntry?.id !== entry.id) return false;
  // The operation belongs to its original visit; this visit reads the saved result.
  const loaded = await loadOriginalContent(state.activeEntry, owner, '');
  if (loaded && owner.isCurrent() && state.originalFetchOperations.get(entry.id) === operation) {
    state.originalFetchOperations.delete(entry.id);
  }
  return loaded;
}

async function fetchOriginalContent() {
  const owner = getWorkspaceNavigation().current();
  const entry = state.activeEntry;
  if (!entry) return;
  if (!entry.link || !/^https?:\/\//i.test(entry.link)) {
    toast('这篇文章没有可抓取的原文链接');
    return;
  }
  if (state.fetchingOriginalIds.has(entry.id)) return;
  let finishOperation;
  const operation = new Promise(resolve => { finishOperation = resolve; });
  state.originalFetchOperations.set(entry.id, operation);
  state.fetchingOriginalIds.add(entry.id);
  updateFetchOriginalButton(entry);
  renderOriginalEmptyState(entry);
  setReaderTab('original');
  $('#reader-content').innerHTML = '<p style="color:var(--text-2)">正在获取原文内容…</p>';
  try {
    const data = await api(`/api/entry/${entry.id}/content`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!owner.isCurrent() || state.activeEntry?.id !== entry.id) return;
    const updated = { ...entry, ...(data.entry || {}) };
    const idx = state.entries.findIndex(item => item.id === updated.id);
    if (idx >= 0) state.entries[idx] = { ...state.entries[idx], ...updated, content: undefined };
    contentCache.set(updated.id, updated.content || '');
    state.activeEntry = updated;
    renderTitle(updated);
    renderOriginalContent(updated, updated.content);
    renderList();
    state.translation = null;
    state.rewrite = null;
    loadTranslation(updated);
    loadRewrite(updated);
    toast('原文已获取并保存');
  } catch (err) {
    if (!owner.isCurrent() || state.activeEntry?.id !== entry.id) return;
    const failedEntry = {
      ...entry,
      originalFetchAttemptedAt: Date.now(),
      originalFetchError: err.message,
    };
    const idx = state.entries.findIndex(item => item.id === failedEntry.id);
    if (idx >= 0) state.entries[idx] = { ...state.entries[idx], originalFetchAttemptedAt: failedEntry.originalFetchAttemptedAt, originalFetchError: failedEntry.originalFetchError };
    state.activeEntry = failedEntry;
    renderOriginalContent(failedEntry, contentCache.get(entry.id) || entry.content || '');
    toast('获取原文失败: ' + err.message, 5000);
  } finally {
    state.fetchingOriginalIds.delete(entry.id);
    // Keep completion for a later reader when this visit cannot consume the result.
    finishOperation();
    if (owner.isCurrent() && state.activeEntry?.id === entry.id) {
      state.originalFetchOperations.delete(entry.id);
      updateFetchOriginalButton(state.activeEntry);
      renderOriginalEmptyState(state.activeEntry);
    }
  }
}

function normalizeAnnotationSurface(surface = '') {
  return ANNOTATION_SURFACES.includes(surface) ? surface : 'original';
}

function annotationSurfaceRoot(surface = state.readerTab) {
  const clean = normalizeAnnotationSurface(surface);
  if (clean === 'rewrite') return $('#rewrite-content');
  if (clean === 'translation') return $('#translation-list');
  return $('#reader-content');
}

function annotationSurfaceFromNode(node) {
  const el = node && (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
  if (!el) return '';
  if ($('#reader-content')?.contains(el)) return 'original';
  if ($('#rewrite-content')?.contains(el)) return 'rewrite';
  if ($('#translation-list')?.contains(el)) return 'translation';
  return '';
}

function normalizeAnnotationText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function annotationHashText(value) {
  const text = normalizeAnnotationText(value);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return text ? `fnv1a:${(hash >>> 0).toString(16)}` : '';
}

function currentAnnotationVersion(surface = state.readerTab) {
  const clean = normalizeAnnotationSurface(surface);
  if (clean === 'translation') {
    return {
      surface: clean,
      assetId: String(state.translation?.id || '').trim(),
      contentHash: String(state.translation?.contentHash || '').trim() || annotationHashText(annotationSurfaceRoot(clean)?.textContent || ''),
    };
  }
  if (clean === 'rewrite') {
    return {
      surface: clean,
      assetId: String(state.rewrite?.id || '').trim(),
      contentHash: String(state.rewrite?.contentHash || '').trim() || annotationHashText(annotationSurfaceRoot(clean)?.textContent || ''),
    };
  }
  return {
    surface: clean,
    assetId: '',
    contentHash: annotationHashText(annotationSurfaceRoot(clean)?.textContent || ''),
  };
}

function annotationVersionState(annotation) {
  if (!annotation) return 'current';
  const current = currentAnnotationVersion(annotation.surface);
  const annotationAssetId = String(annotation.assetId || '').trim();
  const annotationHash = String(annotation.contentHash || '').trim();
  if (!annotationAssetId && !annotationHash) return 'legacy';
  if (annotationAssetId && current.assetId && annotationAssetId !== current.assetId) return 'stale';
  if (annotationHash && current.contentHash && annotationHash !== current.contentHash) return 'stale';
  return 'current';
}

function annotationVersionBadge(annotation) {
  const version = annotationVersionState(annotation);
  if (version === 'current') return '';
  const label = version === 'legacy' ? '早期划线' : '旧版本';
  return `<span class="annotation-version-badge ${version === 'legacy' ? 'legacy' : ''}">${label}</span>`;
}

function normalizedRangeInText(text, quote) {
  const target = normalizeAnnotationText(quote);
  if (!target) return null;
  const raw = String(text || '');
  const directIndex = raw.indexOf(target);
  if (directIndex >= 0) return { start: directIndex, end: directIndex + target.length };
  let normalized = '';
  const map = [];
  let inSpace = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (/\s/.test(ch)) {
      if (!inSpace && normalized) {
        normalized += ' ';
        map.push(i);
      }
      inSpace = true;
      continue;
    }
    inSpace = false;
    normalized += ch;
    map.push(i);
  }
  normalized = normalized.trim();
  const index = normalized.indexOf(target);
  if (index < 0) return null;
  const start = map[index] ?? 0;
  const last = map[index + target.length - 1] ?? start;
  return { start, end: last + 1 };
}

function clearAnnotationMarks(root) {
  if (!root) return;
  $$('.text-annotation-mark', root).forEach(mark => {
    const text = document.createTextNode(mark.textContent || '');
    mark.replaceWith(text);
    text.parentNode?.normalize();
  });
  $$('.annotation-discussed-block,.annotation-free-block', root).forEach(el => {
    el.classList.remove('annotation-discussed-block', 'annotation-free-block');
  });
  root.classList.remove('annotation-discussion-muted');
}

function annotationTextNodes(root) {
  if (!root) return [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || !node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if (parent.closest('.text-annotation-mark,script,style,textarea,button,select')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

function markAnnotationAnchor(annotation, root) {
  const quote = normalizeAnnotationText(annotation.quote);
  if (!root || !quote) return false;
  const nodes = annotationTextNodes(root);
  let normalized = '';
  let inSpace = false;
  const map = [];
  nodes.forEach((node, nodeIndex) => {
    const raw = node.nodeValue || '';
    for (let offset = 0; offset < raw.length; offset += 1) {
      const ch = raw[offset];
      if (/\s/.test(ch)) {
        if (!inSpace && normalized) {
          normalized += ' ';
          map.push({ nodeIndex, offset });
        }
        inSpace = true;
        continue;
      }
      inSpace = false;
      normalized += ch;
      map.push({ nodeIndex, offset });
    }
  });
  normalized = normalized.trim();
  const startIndex = normalized.indexOf(quote);
  if (startIndex < 0) return false;
  const startMap = map[startIndex];
  const endMap = map[startIndex + quote.length - 1];
  if (!startMap || !endMap) return false;
  const ranges = [];
  for (let nodeIndex = startMap.nodeIndex; nodeIndex <= endMap.nodeIndex; nodeIndex += 1) {
    const node = nodes[nodeIndex];
    if (!node) continue;
    const start = nodeIndex === startMap.nodeIndex ? startMap.offset : 0;
    const end = nodeIndex === endMap.nodeIndex ? endMap.offset + 1 : (node.nodeValue || '').length;
    if (end > start && node.nodeValue.slice(start, end).trim()) ranges.push({ node, start, end });
  }
  if (!ranges.length) return false;
  for (const { node, start, end } of ranges.reverse()) {
    const before = document.createTextNode(node.nodeValue.slice(0, start));
    const selected = document.createElement('mark');
    selected.className = 'text-annotation-mark';
    selected.dataset.annotationId = annotation.id;
    selected.textContent = node.nodeValue.slice(start, end);
    selected.title = annotation.body ? normalizeAnnotationText(annotation.body).slice(0, 120) : '划线点评';
    const after = document.createTextNode(node.nodeValue.slice(end));
    node.replaceWith(before, selected, after);
    const block = selected.closest('p,li,blockquote,h1,h2,h3,h4,.translation-target,.rewrite-content > div,.reader-content > div') || selected.parentElement;
    block?.classList.add('annotation-discussed-block');
  }
  return true;
}

function applyAnnotationDiscussionFilter() {
  for (const surface of ANNOTATION_SURFACES) {
    const root = annotationSurfaceRoot(surface);
    if (!root) continue;
    const surfaceAnnotations = (state.annotations || []).filter(item => item.surface === surface);
    const blocks = $$('p,li,blockquote,h1,h2,h3,h4,.translation-target', root)
      .filter(block => !block.closest('.annotation-popover'));
    blocks.forEach(block => {
      if (block.querySelector('.text-annotation-mark')) block.classList.add('annotation-discussed-block');
      else block.classList.add('annotation-free-block');
    });
    root.classList.toggle('annotation-discussion-muted', Boolean(state.annotationOnlyDiscussed && surfaceAnnotations.length));
  }
}

function applyTextAnnotations() {
  for (const surface of ANNOTATION_SURFACES) {
    const root = annotationSurfaceRoot(surface);
    if (!root) continue;
    clearAnnotationMarks(root);
    const surfaceAnnotations = (state.annotations || []).filter(item => item.surface === surface);
    for (const annotation of surfaceAnnotations) {
      annotation.versionState = annotationVersionState(annotation);
      if (annotation.versionState === 'stale') {
        annotation.anchorMissing = true;
        continue;
      }
      annotation.anchorMissing = !markAnnotationAnchor(annotation, root);
    }
  }
  applyAnnotationDiscussionFilter();
  const owner = getWorkspaceNavigation().current();
  requestAnimationFrame(() => { if (owner.isCurrent()) placeAnnotationMarginCards(); });
}

function selectionAnnotationContext() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !state.activeEntry) return null;
  if (Date.now() < Number(state.suppressAnnotationUntil || 0)) return null;
  const selectedText = String(selection.toString() || '').trim();
  const quote = normalizeAnnotationText(selectedText).slice(0, 800);
  if (quote.length < 2) return null;
  const range = selection.getRangeAt(0);
  const commonEl = elementFromNode(range.commonAncestorContainer);
  const startEl = elementFromNode(range.startContainer);
  const endEl = elementFromNode(range.endContainer);
  if (commonEl?.closest('a') || startEl?.closest('a') || endEl?.closest('a')) return null;
  const surface = annotationSurfaceFromNode(range.commonAncestorContainer);
  if (!surface) return null;
  const root = annotationSurfaceRoot(surface);
  if (!root || !root.contains(range.commonAncestorContainer)) return null;
  const rootText = normalizeAnnotationText(root.textContent || '');
  const idx = rootText.indexOf(quote);
  const prefix = idx >= 0 ? rootText.slice(Math.max(0, idx - 120), idx) : '';
  const suffix = idx >= 0 ? rootText.slice(idx + quote.length, idx + quote.length + 120) : '';
  const version = currentAnnotationVersion(surface);
  const rect = range.getBoundingClientRect();
  if (!rect || (!rect.width && !rect.height)) return null;
  return {
    surface,
    quote,
    selectedText,
    prefix,
    suffix,
    assetId: version.assetId,
    contentHash: version.contentHash,
    rect,
    range: range.cloneRange(),
  };
}

function clearAnnotationDraftHighlight() {
  window.CSS?.highlights?.delete(ANNOTATION_DRAFT_HIGHLIGHT_NAME);
}

function showAnnotationDraftHighlight(range) {
  clearAnnotationDraftHighlight();
  const highlights = window.CSS?.highlights;
  const HighlightCtor = window.Highlight;
  if (!range || !highlights || typeof HighlightCtor !== 'function') return false;
  highlights.set(ANNOTATION_DRAFT_HIGHLIGHT_NAME, new HighlightCtor(range));
  return true;
}

function hideAnnotationPopover() {
  clearAnnotationDraftHighlight();
  state.annotationDraft = null;
  $('#annotation-popover')?.classList.add('hidden');
}

function showAnnotationPopover(context) {
  const popover = $('#annotation-popover');
  if (!popover || !context) return;
  state.annotationDraft = {
    surface: context.surface,
    quote: context.quote,
    selectedText: context.selectedText || context.quote,
    prefix: context.prefix,
    suffix: context.suffix,
    assetId: context.assetId || '',
    contentHash: context.contentHash || '',
  };
  const highlightVisible = showAnnotationDraftHighlight(context.range);
  $('#annotation-popover-quote').textContent = `${ANNOTATION_SURFACE_LABELS[context.surface]}：${context.quote}`;
  const input = $('#annotation-popover-input');
  input.value = '';
  const width = Math.min(360, window.innerWidth - 28);
  const left = Math.min(Math.max(14, context.rect.left), window.innerWidth - width - 14);
  const top = Math.min(Math.max(14, context.rect.bottom + 10), window.innerHeight - 220);
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.classList.remove('hidden');
  if (highlightVisible) setTimeout(() => input.focus(), 0);
}

async function copyAnnotationSelection() {
  const draft = state.annotationDraft;
  const currentSelection = window.getSelection && !window.getSelection()?.isCollapsed
    ? String(window.getSelection().toString() || '').trim()
    : '';
  const text = currentSelection || String(draft?.selectedText || draft?.quote || '').trim();
  if (!text) return toast('没有可复制的选中文本');
  const copied = await copyText(text, '选中文本已复制');
  if (copied) {
    hideAnnotationPopover();
    window.getSelection()?.removeAllRanges();
  }
}

function handleAnnotationDraftCopy(event) {
  const input = event.currentTarget;
  const selection = window.getSelection?.();
  if (
    !state.annotationDraft
    || !event.clipboardData
    || !input
    || input.selectionStart !== input.selectionEnd
    || (selection && !selection.isCollapsed)
  ) return;
  const text = String(state.annotationDraft.selectedText || state.annotationDraft.quote || '').trim();
  if (!text) return;
  event.clipboardData.setData('text/plain', text);
  event.preventDefault();
}

function maybeOpenAnnotationPopover() {
  if ($('#annotation-popover')?.contains(document.activeElement)) return;
  const context = selectionAnnotationContext();
  if (context) showAnnotationPopover(context);
}

function annotationAssetPatch(annotations = state.annotations) {
  const list = Array.isArray(annotations) ? annotations : [];
  const assets = mergeAssets(state.activeEntry);
  const latest = [...list].sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0))[0] || null;
  const topHelpful = [...list]
    .filter(item => Number(item.helpfulCount || 0) > 0)
    .sort((a, b) => (Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0)) || (Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0)))[0] || null;
  const items = list.slice(0, 3).map(item => ({
    type: 'annotations',
    id: item.id,
    role: item.surface,
    author: item.author,
    title: ANNOTATION_SURFACE_LABELS[item.surface] || '',
    text: `${item.quote || ''} ${item.body || ''}`,
    at: Number(item.updatedAt || item.createdAt || 0),
    helpfulCount: Number(item.helpfulCount) || 0,
  }));
  const preview = latest ? items.find(item => item.id === latest.id) || {
    type: 'annotations',
    id: latest.id,
    role: latest.surface,
    author: latest.author,
    title: ANNOTATION_SURFACE_LABELS[latest.surface] || '',
    text: `${latest.quote || ''} ${latest.body || ''}`,
    at: Number(latest.updatedAt || latest.createdAt || 0),
    helpfulCount: Number(latest.helpfulCount) || 0,
  } : null;
  return {
    annotations: list.length,
    annotationHelpfulCount: list.reduce((sum, item) => sum + (Number(item.helpfulCount) || 0), 0),
    helpfulAnnotations: list.filter(item => Number(item.helpfulCount || 0) > 0).length,
    topHelpfulAnnotation: topHelpful ? {
      type: 'annotations',
      id: topHelpful.id,
      role: topHelpful.surface,
      author: topHelpful.author,
      title: ANNOTATION_SURFACE_LABELS[topHelpful.surface] || '',
      text: `${topHelpful.quote || ''} ${topHelpful.body || ''}`,
      at: Number(topHelpful.updatedAt || topHelpful.createdAt || 0),
      helpfulCount: Number(topHelpful.helpfulCount) || 0,
    } : null,
    helpfulCount: (Number(assets.translationHelpfulCount) || 0)
      + (Number(assets.rewriteHelpfulCount) || 0)
      + (Number(assets.commentHelpfulCount) || 0)
      + (Number(assets.chatHelpfulCount) || 0)
      + list.reduce((sum, item) => sum + (Number(item.helpfulCount) || 0), 0),
    previews: { ...(assets.previews || {}), ...(preview ? { annotations: preview } : {}) },
    items: { ...(assets.items || {}), annotations: items },
  };
}

function visibleAnnotationsForReader() {
  const annotations = state.annotations || [];
  const filter = ANNOTATION_SURFACES.includes(state.annotationFilter) ? state.annotationFilter : 'all';
  return annotations
    .map(item => ({ ...item, versionState: annotationVersionState(item) }))
    .filter(item => filter === 'all' || item.surface === filter)
    .sort((a, b) => {
      const helpfulDelta = Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0);
      if (helpfulDelta) return helpfulDelta;
      return Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0);
    });
}

function renderAnnotationItem(item, { side = false, margin = false } = {}) {
  const helpfulActive = Boolean(item.helpfulByMe);
  const helpfulCount = Number(item.helpfulCount || 0);
  const authorHtml = item.contributorId
    ? `<button type="button" class="contributor-inline" data-contributor-id="${escapeHtml(item.contributorId)}">${escapeHtml(item.contributorName || item.author)}</button>`
    : escapeHtml(item.author);
  const replies = (item.replies || []).map(reply => {
    const replyAuthor = reply.contributorId
      ? `<button type="button" class="contributor-inline" data-contributor-id="${escapeHtml(reply.contributorId)}">${escapeHtml(reply.contributorName || reply.author)}</button>`
      : escapeHtml(reply.author);
    return `
      <div class="annotation-reply">
        <div class="annotation-reply-meta">${replyAuthor} · ${formatAssetTime(reply.createdAt)}</div>
        <div class="annotation-reply-body">${renderMarkdownLite(reply.body)}</div>
      </div>`;
  }).join('');
  const versionBadge = annotationVersionBadge(item);
  const staleMessage = item.versionState === 'stale'
    ? '这条划线属于旧版本内容，已保留为历史讨论。'
    : item.anchorMissing
      ? '这段文字暂时没有在当前内容中定位到，可能原文已更新。'
      : '';
  const idPrefix = margin ? 'margin-annotation' : side ? 'side-annotation' : 'annotation';
  const focusLabel = margin ? '回到划线' : side ? '定位' : '定位原文';
  const replyCount = Array.isArray(item.replies) ? item.replies.length : 0;
  const activeClass = state.activeAnnotationId === item.id ? ' annotation-active' : '';
  const className = `annotation-item${margin ? ' annotation-margin-card' : ''}${activeClass}`;
  if (margin) {
    const bodySnippet = plainSnippet(item.body, 110);
    const quoteSnippet = plainSnippet(item.quote, 92);
    const metaText = [formatAssetTime(item.createdAt), replyCount ? `${replyCount} 回复` : ''].filter(Boolean).join(' · ');
    return `
      <article id="${idPrefix}-${escapeHtml(item.id)}" class="${className}" data-annotation-item="${escapeHtml(item.id)}" data-annotation-surface="${escapeHtml(item.surface)}">
        <div class="annotation-margin-top">
          <span class="annotation-surface-badge">${escapeHtml(ANNOTATION_SURFACE_LABELS[item.surface] || '原文')}</span>
          <span class="annotation-margin-author">${authorHtml}</span>
          ${metaText ? `<span class="annotation-margin-time">${escapeHtml(metaText)}</span>` : ''}
        </div>
        <p class="annotation-margin-body">${escapeHtml(bodySnippet || '这条划线还没有补充说明。')}</p>
        <div class="annotation-margin-quote">${escapeHtml(quoteSnippet)}</div>
        ${staleMessage ? `<div class="annotation-anchor-missing">${escapeHtml(staleMessage)}</div>` : ''}
        <div class="annotation-margin-actions">
          <button type="button" class="annotation-action${helpfulActive ? ' active' : ''}" data-annotation-helpful="${escapeHtml(item.id)}" aria-pressed="${helpfulActive ? 'true' : 'false'}">有用${helpfulCount ? ` ${helpfulCount}` : ''}</button>
          <button type="button" class="annotation-action" data-annotation-focus="${escapeHtml(item.id)}">${focusLabel}</button>
          <button type="button" class="annotation-action" data-annotation-send-ai="${escapeHtml(item.id)}">问AI</button>
          <button type="button" class="annotation-action" data-annotation-link="${escapeHtml(item.id)}">链接</button>
        </div>
      </article>`;
  }
  return `
      <article id="${idPrefix}-${escapeHtml(item.id)}" class="${className}" data-annotation-item="${escapeHtml(item.id)}" data-annotation-surface="${escapeHtml(item.surface)}">
        <div class="annotation-meta">
          <span class="annotation-surface-badge">${escapeHtml(ANNOTATION_SURFACE_LABELS[item.surface] || '原文')}</span>
          ${versionBadge}
          <span>${authorHtml} · ${formatAssetTime(item.createdAt)}</span>
          ${Number(item.updatedAt || 0) > Number(item.createdAt || 0) ? `<span>更新 ${formatAssetTime(item.updatedAt)}</span>` : ''}
        </div>
        <div class="annotation-quote">${escapeHtml(item.quote)}</div>
        ${staleMessage ? `<div class="annotation-anchor-missing">${escapeHtml(staleMessage)}</div>` : ''}
        <div class="annotation-body">${renderMarkdownLite(item.body)}</div>
        ${margin && replyCount ? `<div class="annotation-margin-reply-count">${replyCount} 条回复</div>` : ''}
        <div class="annotation-actions">
          <button type="button" class="annotation-action${helpfulActive ? ' active' : ''}" data-annotation-helpful="${escapeHtml(item.id)}" aria-pressed="${helpfulActive ? 'true' : 'false'}">有用${helpfulCount ? ` ${helpfulCount}` : ''}</button>
          <button type="button" class="annotation-action" data-annotation-focus="${escapeHtml(item.id)}">${focusLabel}</button>
          <button type="button" class="annotation-action" data-annotation-send-ai="${escapeHtml(item.id)}">问AI</button>
          <button type="button" class="annotation-action" data-annotation-link="${escapeHtml(item.id)}">复制链接</button>
          <button type="button" class="annotation-action" data-annotation-copy="${escapeHtml(item.id)}">复制内容</button>
          ${item.canDelete ? `<button type="button" class="annotation-action annotation-action-danger" data-annotation-delete="${escapeHtml(item.id)}">撤回</button>` : ''}
        </div>
        ${replies ? `<div class="annotation-replies">${replies}</div>` : ''}
        ${state.me ? `
          <form class="annotation-reply-form" data-annotation-reply-form="${escapeHtml(item.id)}">
            <textarea rows="1" placeholder="回复这条划线点评…"></textarea>
            <button class="ghost-btn" type="submit">回复</button>
          </form>
        ` : `
          <div class="annotation-reply-actions">
            <button type="button" class="annotation-action" data-annotation-login="1">登录后回复</button>
          </div>
        `}
      </article>`;
}

function renderAnnotationActionList(container, visible, { side = false } = {}) {
  if (!container) return;
  if (!visible.length) {
    container.innerHTML = '<div class="comments-empty">选中文章中的文字，就可以发布划线点评。</div>';
    return;
  }
  container.innerHTML = visible.map(item => renderAnnotationItem(item, { side })).join('');
}

function annotationMarginContainer(surface) {
  return $(`#annotation-margin-${normalizeAnnotationSurface(surface)}`);
}

function renderAnnotationSideMeta(visible = visibleAnnotationsForReader()) {
  const count = visible.length;
  const countEl = $('#context-annotation-count');
  if (countEl) countEl.textContent = formatCompactCount(count) || '0';
  const openCountEl = $('#context-open-annotation-count');
  if (openCountEl) openCountEl.textContent = formatCompactCount(count) || '0';
  const title = $('#annotation-side-title');
  if (title) {
    title.textContent = state.activeEntry
      ? (state.activeEntry.titleZh || state.activeEntry.title || '无标题')
      : '未选择文章';
  }
  const focus = $('#annotation-side-focus');
  if (focus) focus.disabled = !state.activeEntry;
}

function renderAnnotationMargins(visible = visibleAnnotationsForReader()) {
  for (const surface of ANNOTATION_SURFACES) {
    const container = annotationMarginContainer(surface);
    if (!container) continue;
    const items = visible.filter(item => normalizeAnnotationSurface(item.surface) === surface);
    container.classList.toggle('hidden', !items.length);
    container.innerHTML = items.map(item => renderAnnotationItem(item, { margin: true })).join('');
  }
  const owner = getWorkspaceNavigation().current();
  requestAnimationFrame(() => { if (owner.isCurrent()) placeAnnotationMarginCards(); });
}

function annotationElementTopWithinPanel(element, panel) {
  if (!element || !panel) return 0;
  const elementRect = element.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  return Math.max(0, elementRect.top - panelRect.top);
}

function placeAnnotationMarginCards() {
  for (const surface of ANNOTATION_SURFACES) {
    const panel = document.querySelector(`[data-annotation-surface="${surface}"]`);
    const container = annotationMarginContainer(surface);
    if (!panel || !container || panel.classList.contains('hidden') || container.classList.contains('hidden')) continue;
    let cursor = 0;
    const cards = [...container.querySelectorAll('.annotation-margin-card')];
    for (const card of cards) {
      const id = card.dataset.annotationItem || '';
      const mark = id
        ? panel.querySelector(`.text-annotation-mark[data-annotation-id="${CSS.escape(id)}"]`)
        : null;
      const desired = mark ? annotationElementTopWithinPanel(mark, panel) - 6 : cursor;
      const gap = Math.max(0, desired - cursor);
      card.style.marginTop = `${Math.round(gap)}px`;
      cursor += gap + card.offsetHeight + 10;
    }
  }
}

function renderAnnotations() {
  const list = $('#annotations-list');
  if (!list) return;
  const annotations = state.annotations || [];
  $('#annotations-count').textContent = annotations.length ? `${annotations.length} 条` : '暂无';
  const filter = ANNOTATION_SURFACES.includes(state.annotationFilter) ? state.annotationFilter : 'all';
  const select = $('#annotation-surface-filter');
  if (select) select.value = filter;
  const toggle = $('#annotation-discussed-toggle');
  if (toggle) {
    toggle.classList.toggle('active', Boolean(state.annotationOnlyDiscussed));
    toggle.setAttribute('aria-pressed', state.annotationOnlyDiscussed ? 'true' : 'false');
  }
  applyTextAnnotations();
  const visible = visibleAnnotationsForReader();
  $('#annotation-nav').innerHTML = visible.map(item => `
    <button type="button" class="annotation-nav-btn" data-annotation-jump="${escapeHtml(item.id)}">
      ${escapeHtml(ANNOTATION_SURFACE_LABELS[item.surface] || '原文')} · ${escapeHtml(plainSnippet(item.quote, 42))}
    </button>
  `).join('');
  renderAnnotationActionList(list, visible);
  renderAnnotationActionList($('#side-annotations-list'), visible, { side: true });
  renderAnnotationSideMeta(visible);
  renderAnnotationMargins(visible);
  renderReaderAssetSummary();
  applyAnnotationDiscussionFilter();
  highlightAnnotationFromRoute();
  settlePendingAssetJump('annotations');
}

function highlightAnnotationFromRoute() {
  const annotationId = state.pendingAnnotationId;
  if (!annotationId) return;
  state.pendingAnnotationId = '';
  const item = (state.annotations || []).find(annotation => annotation.id === annotationId);
  if (item) {
    state.activeAnnotationId = annotationId;
    setContextPanel('annotations', { expand: true });
  }
  if (item && state.readerTab !== item.surface) {
    setReaderTab(item.surface, { syncUrl: false });
    applyTextAnnotations();
  }
  const target = document.getElementById(`annotation-${annotationId}`);
  const marginTarget = document.getElementById(`margin-annotation-${annotationId}`);
  const mark = document.querySelector(`.text-annotation-mark[data-annotation-id="${CSS.escape(annotationId)}"]`);
  if (!target && !marginTarget && !mark) return;
  const destination = mark || target;
  destination?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target?.classList.add('annotation-target');
  marginTarget?.classList.add('annotation-target');
  mark?.classList.add('active');
  setTimeout(() => {
    target?.classList.remove('annotation-target');
    marginTarget?.classList.remove('annotation-target');
    mark?.classList.remove('active');
  }, 2600);
}

function revealSideAnnotation(annotationId) {
  const owner = getWorkspaceNavigation().current();
  if (!annotationId) return;
  requestAnimationFrame(() => {
    if (!owner.isCurrent()) return;
    const target = document.getElementById(`side-annotation-${annotationId}`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('annotation-target');
    setTimeout(() => target.classList.remove('annotation-target'), 2200);
  });
}

function jumpToAnnotation(annotationId) {
  const owner = getWorkspaceNavigation().current();
  const item = (state.annotations || []).find(annotation => annotation.id === annotationId);
  if (!item) return;
  state.activeAnnotationId = annotationId;
  state.readerFocus = 'annotations';
  state.readerAssetId = annotationId;
  if (state.contextPanel !== 'annotations' || state.agentCollapsed) {
    setContextPanel('annotations', { expand: true });
  } else {
    renderAnnotations();
  }
  revealSideAnnotation(annotationId);
  const tab = normalizeAnnotationSurface(item.surface);
  setReaderTab(tab, { syncUrl: true, replaceUrl: true });
  applyTextAnnotations();
  requestAnimationFrame(() => {
    if (!owner.isCurrent()) return;
    const mark = document.querySelector(`.text-annotation-mark[data-annotation-id="${CSS.escape(annotationId)}"]`);
    const marginTarget = document.getElementById(`margin-annotation-${annotationId}`);
    marginTarget?.classList.add('annotation-target');
    setTimeout(() => marginTarget?.classList.remove('annotation-target'), 2200);
    if (mark) {
      mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      mark.classList.add('active');
      setTimeout(() => mark.classList.remove('active'), 2200);
      return;
    }
    if (marginTarget && !isCompactViewport()) {
      marginTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    scrollReaderTarget(`#annotation-${annotationId}`);
  });
}

function copyAnnotation(annotationId) {
  const item = (state.annotations || []).find(annotation => annotation.id === annotationId);
  if (!item) return toast('找不到这条划线点评');
  copyText(`「${item.quote}」\n\n${item.body}`, '划线点评已复制');
}

function copyAnnotationLink(annotationId) {
  const url = annotationUrl(annotationId);
  if (!url) return toast('找不到这条划线点评链接');
  copyText(url, '划线点评链接已复制');
}

async function loadAnnotations(entry) {
  const owner = getWorkspaceNavigation().current();
  state.annotations = [];
  renderAnnotations();
  try {
    const data = await api(`/api/entry/${entry.id}/annotations`);
    if (!owner.isCurrent()) return false;
    if (state.activeEntry?.id !== entry.id) return;
    state.annotations = data.annotations || [];
    updateEntryAssets(entry.id, annotationAssetPatch(state.annotations), { rerenderList: false });
    renderAnnotations();
    renderList();
  } catch {
    if (!owner.isCurrent()) return false;
    renderAnnotations();
  }
}

async function submitAnnotationDraft() {
  const entry = state.activeEntry;
  const draft = state.annotationDraft;
  const body = $('#annotation-popover-input').value.trim();
  if (!entry || !draft) return;
  if (!requireAuth('login')) return;
  const btn = $('#annotation-popover-submit');
  btn.disabled = true;
  state.annotationBusy = true;
  try {
    const data = await api(`/api/entry/${entry.id}/annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        surface: draft.surface,
        quote: draft.quote,
        prefix: draft.prefix,
        suffix: draft.suffix,
        assetId: draft.assetId,
        contentHash: draft.contentHash,
        body,
      }),
    });
    if (state.activeEntry?.id !== entry.id) return;
    state.annotations = data.annotations || [];
    updateEntryAssets(entry.id, annotationAssetPatch(state.annotations));
    hideAnnotationPopover();
    window.getSelection()?.removeAllRanges();
    renderAnnotations();
    if (data.annotation?.id) jumpToAnnotation(data.annotation.id);
    toast(body ? '划线点评已发布' : '已划线');
  } catch (err) {
    toast('划线点评失败: ' + err.message, 5000);
  } finally {
    state.annotationBusy = false;
    btn.disabled = false;
  }
}

async function submitAnnotationReply(annotationId, form) {
  const entry = state.activeEntry;
  const input = form && $('textarea', form);
  const body = input ? input.value.trim() : '';
  if (!entry || !annotationId || !body) return;
  if (!requireAuth('login')) return;
  const btn = $('button', form);
  if (btn) btn.disabled = true;
  try {
    const data = await api(`/api/entry/${entry.id}/annotations/${encodeURIComponent(annotationId)}/replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    if (state.activeEntry?.id !== entry.id) return;
    state.annotations = data.annotations || [];
    updateEntryAssets(entry.id, annotationAssetPatch(state.annotations));
    renderAnnotations();
    toast('回复已发布');
  } catch (err) {
    toast('回复失败: ' + err.message, 5000);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function toggleAnnotationHelpful(annotationId) {
  const entry = state.activeEntry;
  const item = (state.annotations || []).find(annotation => annotation.id === annotationId);
  if (!entry || !item) return;
  if (!state.me) {
    openAuth('login');
    toast('登录后可以标记有用');
    return;
  }
  const nextHelpful = !item.helpfulByMe;
  try {
    const data = await api(`/api/entry/${entry.id}/annotations/${encodeURIComponent(annotationId)}/helpful`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ helpful: nextHelpful }),
    });
    if (state.activeEntry?.id !== entry.id) return;
    state.annotations = data.annotations || [];
    updateEntryAssets(entry.id, annotationAssetPatch(state.annotations));
    renderAnnotations();
    toast(nextHelpful ? '已标记有用' : '已取消有用标记');
  } catch (err) {
    toast('反馈失败: ' + err.message, 5000);
  }
}

async function deleteAnnotation(annotationId) {
  const entry = state.activeEntry;
  if (!entry || !annotationId) return;
  const ok = await showConfirmDialog({
    title: '撤回划线点评',
    message: '撤回后，公开资产页和 RSS 中也会移除这条划线点评。',
    confirmText: '撤回',
    danger: true,
  });
  if (!ok) return;
  try {
    const data = await api(`/api/entry/${entry.id}/annotations/${encodeURIComponent(annotationId)}`, { method: 'DELETE' });
    if (state.activeEntry?.id !== entry.id) return;
    state.annotations = data.annotations || [];
    updateEntryAssets(entry.id, annotationAssetPatch(state.annotations));
    renderAnnotations();
    renderList();
    toast('划线点评已撤回');
  } catch (err) {
    toast('撤回划线点评失败: ' + err.message, 5000);
  }
}

function renderComments() {
  const list = $('#comments-list');
  const comments = state.comments || [];
  const sortedComments = sortComments(comments);
  const canWrite = Boolean(state.me);
  $('#comments-count').textContent = comments.length ? `${comments.length} 条` : '暂无';
  $$('.comment-sort-btn').forEach(btn => {
    const active = btn.dataset.commentSort === state.commentSort;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  $('#comment-form').classList.toggle('hidden', !canWrite);
  $('#comment-gate').classList.toggle('hidden', canWrite);
  if (!comments.length) {
    list.innerHTML = '<div class="comments-empty">还没有人工点评</div>';
    return;
  }
  list.innerHTML = sortedComments.map(comment => {
    const display = commentDisplayParts(comment.body);
    const isEditing = state.editingCommentId === comment.id;
    const editedAt = Number(comment.updatedAt || 0) > Number(comment.createdAt || 0)
      ? ` · 已编辑 ${formatAssetTime(comment.updatedAt)}`
      : '';
    const helpfulCount = Number(comment.helpfulCount || 0);
    const helpfulActive = Boolean(comment.helpfulByMe);
    const authorHtml = comment.contributorId
      ? `<button type="button" class="contributor-inline" data-contributor-id="${escapeHtml(comment.contributorId)}">${escapeHtml(comment.contributorName || comment.author)}</button>`
      : escapeHtml(comment.author);
    return `
      <div id="comment-${escapeHtml(comment.id)}" class="comment-item${display.type ? ` comment-type-${display.type}` : ''}">
        <div class="comment-head">
          <div class="comment-head-left">
            ${display.label ? `<span class="comment-kind">${escapeHtml(display.label)}</span>` : ''}
            <div class="comment-meta">${authorHtml} · ${formatAssetTime(comment.createdAt)}${escapeHtml(editedAt)}</div>
          </div>
          <div class="comment-actions">
            <button type="button" class="comment-action comment-link-copy" data-comment-link="${escapeHtml(comment.id)}" title="复制这条点评链接" aria-label="复制这条点评链接">${lucideIcon('hash')}</button>
            <button type="button" class="comment-action comment-send-ai" data-comment-send-ai="${escapeHtml(comment.id)}" title="发给 AI 伴读" aria-label="发给 AI 伴读">${lucideIcon('bot')}</button>
            <button type="button" class="comment-action comment-copy" data-comment-copy="${escapeHtml(comment.id)}" title="复制这条点评" aria-label="复制这条点评">${lucideIcon('copy')}</button>
            ${comment.canEdit && !isEditing ? `<button type="button" class="comment-action comment-edit" data-comment-edit="${escapeHtml(comment.id)}" title="编辑这条点评" aria-label="编辑这条点评">${lucideIcon('pencil')}</button>` : ''}
            ${comment.canDelete && !isEditing ? `<button type="button" class="comment-action comment-action-danger" data-comment-delete="${escapeHtml(comment.id)}" title="撤回这条点评" aria-label="撤回这条点评">${lucideIcon('trash-2')}</button>` : ''}
          </div>
        </div>
        ${isEditing ? `
          <div class="comment-edit-box">
            <textarea class="comment-edit-input" data-comment-edit-input="${escapeHtml(comment.id)}" rows="4">${escapeHtml(comment.body)}</textarea>
            <div class="comment-edit-actions">
              <button type="button" class="comment-edit-save" data-comment-save="${escapeHtml(comment.id)}">保存</button>
              <button type="button" class="comment-edit-cancel" data-comment-cancel="${escapeHtml(comment.id)}">取消</button>
            </div>
          </div>
        ` : `<div class="comment-body">${renderMarkdownLite(display.body)}</div>`}
        <div class="comment-feedback">
          <button type="button" class="comment-helpful${helpfulActive ? ' active' : ''}" data-comment-helpful="${escapeHtml(comment.id)}" aria-pressed="${helpfulActive ? 'true' : 'false'}" title="${helpfulActive ? '取消有用标记' : '标记这条点评有用'}">有用${helpfulCount ? ` ${helpfulCount}` : ''}</button>
        </div>
      </div>`;
  }).join('');
  renderReaderAssetSummary();
  highlightCommentFromRoute();
  settlePendingAssetJump('comments');
}

function sortComments(comments) {
  const list = [...(comments || [])];
  if (state.commentSort === 'latest') {
    return list.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  }
  return list.sort((a, b) => {
    const helpfulDelta = Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0);
    if (helpfulDelta) return helpfulDelta;
    const activityDelta = Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0);
    if (activityDelta) return activityDelta;
    return Number(b.createdAt || 0) - Number(a.createdAt || 0);
  });
}

function setCommentSort(sort) {
  if (!COMMENT_SORTS.includes(sort) || state.commentSort === sort) return;
  state.commentSort = sort;
  storage.setItem('qm_comment_sort', sort);
  renderComments();
}

function commentDisplayParts(body) {
  const raw = String(body || '');
  const trimmed = raw.trimStart();
  for (const [type, prefix] of Object.entries(COMMENT_TEMPLATES)) {
    if (trimmed.startsWith(prefix)) {
      return {
        type,
        label: COMMENT_TEMPLATE_LABELS[type] || prefix.replace(/：$/, ''),
        body: trimmed.slice(prefix.length).trimStart() || trimmed,
      };
    }
  }
  return { type: '', label: '', body: raw };
}

function plainSnippet(value, max = 220) {
  const text = String(value || '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).trim()}...`;
}

function copyComment(commentId) {
  const comment = (state.comments || []).find(item => item.id === commentId);
  if (!comment) {
    toast('找不到这条点评');
    return;
  }
  copyText(comment.body, '点评已复制');
}

function copyCommentLink(commentId) {
  const url = commentUrl(commentId);
  if (!url) {
    toast('找不到这条点评链接');
    return;
  }
  copyText(url, '点评链接已复制');
}

function myAssetUrl(type, item) {
  if (!item) return '';
  const entry = item.entry || { id: item.entryId };
  if (type === 'likes') return readerUrlFor(entry);
  if (type === 'translation' || type === 'rewrite' || type === 'onepage') return readerAssetUrl(type, entry, item.id);
  if (type === 'annotations') return annotationUrl(item.id, entry);
  if (type === 'chat') return chatMessageUrl(item.id, entry);
  return commentUrl(item.id, entry);
}

function myPublicProfileUrl() {
  if (!state.me || !state.me.id) return '';
  return contributorUrlFor(state.me.id, {
    sort: state.myAssetSort,
    tab: state.myAssetTab,
  }).href;
}

function myPublicRssUrl() {
  if (!state.me || !state.me.id) return '';
  return contributorFeedUrlFor(state.me.id).href;
}

function normalizeUserAssetTab(type) {
  return PROFILE_TAB_TYPES.includes(type) ? type : 'translation';
}

function userAssetLabel(type) {
  if (type === 'likes') return '点赞文章';
  return ASSET_DIRECTORY_LABELS[type] || ASSET_TYPE_LABELS[type] || '资产';
}

function myAssetCounts() {
  return {
    translation: (state.myTranslations || []).length,
    rewrite: (state.myRewrites || []).length,
    onepage: (state.myOnepages || []).length,
    annotations: (state.myAnnotations || []).length,
    comments: (state.myComments || []).length,
    chat: (state.myChatMessages || []).length,
  };
}

function renderMyAssetTabs() {
  const counts = myAssetCounts();
  $('#my-translation-count').textContent = counts.translation;
  $('#my-rewrite-count').textContent = counts.rewrite;
  $('#my-onepage-count').textContent = counts.onepage;
  $('#my-annotations-count').textContent = counts.annotations;
  $('#my-comments-count').textContent = counts.comments;
  $('#my-chat-count').textContent = counts.chat;
  $$('#my-dashboard-page [data-my-asset-tab]').forEach(btn => {
    const active = btn.dataset.myAssetTab === state.myAssetTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $$('#my-dashboard-page [data-my-asset-sort]').forEach(btn => {
    const active = normalizeUserAssetSort(btn.dataset.myAssetSort) === state.myAssetSort;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  renderMyPublicProfileActions();
}

function renderMyPublicProfileActions() {
  const adminConsole = ADMIN_DASHBOARD_TABS.includes(state.dashboardTab);
  const url = adminConsole ? '' : myPublicProfileUrl();
  const rssUrl = adminConsole ? '' : myPublicRssUrl();
  const link = $('#my-public-profile-link');
  const rss = $('#my-public-rss-link');
  if (link) {
    link.classList.toggle('hidden', !url);
    link.href = url || '#';
  }
  if (rss) {
    rss.classList.toggle('hidden', !rssUrl);
    rss.href = rssUrl || '#';
  }
}

function mountAiConfigPanel(target = 'modal') {
  const content = $('.ai-config-content');
  const mount = target === 'dashboard' ? $('#dashboard-ai-mount') : $('#ai-config-modal-mount');
  if (!content || !mount || content.parentElement === mount) return;
  mount.appendChild(content);
}

function moderationTime(value) {
  const timestamp = Number(value) || 0;
  return timestamp ? formatAssetTime(timestamp) : '暂无时间';
}

function moderationRequestItemHtml(request, errorMessage = '') {
  const isSource = request && request.requestKind === 'source';
  const titleHtml = isSource
    ? `<div class="moderation-item-title"><strong>${escapeHtml(request.catalogName || request.catalogKey || '来源接入申请')}</strong><span class="moderation-badge">来源接入申请</span><span class="moderation-badge">${request.catalogPlatform === 'podcast' ? '播客' : '公众号'}</span>${request.sourceArchived ? '<span class="moderation-badge is-warning">已归档待恢复</span>' : ''}</div>`
    : `<a href="${escapeHtml(request.url)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(request.url)}</a>`;
  const userButton = request.userId
    ? `<button class="moderation-user-link" type="button" data-moderation-open-user="${escapeHtml(request.userId)}">${escapeHtml(request.displayName || request.author || '投稿用户')}</button> · `
    : '';
  const metaParts = [request.email, moderationTime(request.createdAt)];
  if (isSource && request.catalogKey) metaParts.push(request.catalogKey);
  const approveLabel = errorMessage ? '重试批准' : '批准';
  const errorPrefix = isSource ? '接入失败（可重试）' : '处理失败（可重试）';
  return `
      <article class="moderation-item" data-request-id="${escapeHtml(request.id)}">
        <div class="moderation-item-main">
          ${titleHtml}
          <p>${userButton}${escapeHtml(metaParts.filter(Boolean).join(' · '))}</p>
          ${request.note ? `<p class="moderation-note">${escapeHtml(request.note)}</p>` : ''}
          ${errorMessage ? `<p class="moderation-error" role="alert">${errorPrefix}：${escapeHtml(errorMessage)}</p>` : ''}
        </div>
        <div class="moderation-actions">
          <button class="ghost-btn primary" type="button" data-moderation-action="approve" data-request-id="${escapeHtml(request.id)}">${approveLabel}</button>
          <button class="ghost-btn moderation-danger" type="button" data-moderation-action="reject" data-request-id="${escapeHtml(request.id)}">拒绝</button>
        </div>
      </article>`;
}

function renderModeration() {
  renderAdminTabBadges();
  const pendingList = $('#moderation-pending-list');
  if (!pendingList) return;
  $('#moderation-pending-count').textContent = String(state.moderationRequests.length);
  if (state.moderationLoading && !state.moderationLoaded) {
    pendingList.innerHTML = '<div class="moderation-empty">正在读取待审队列…</div>';
    return;
  }
  const errors = state.moderationActionErrors || {};
  pendingList.innerHTML = state.moderationRequests.length
    ? state.moderationRequests.map(request => (
      moderationRequestItemHtml(request, errors[request.id] || request.lastError || '')
    )).join('')
    : '<div class="moderation-empty">没有待审投稿</div>';
}

async function loadModeration({ force = false } = {}) {
  const owner = getWorkspaceNavigation().current();
  if (!isAdmin() || (state.moderationLoading && state.moderationNavigation?.isCurrent()) || (state.moderationLoaded && !force)) return;
  state.moderationNavigation = owner;
  state.moderationLoading = true;
  renderModeration();
  try {
    const pendingData = await api('/api/admin/submission-requests?status=pending&limit=200');
    if (!owner.isCurrent()) return false;
    state.moderationRequests = pendingData.requests || [];
    state.moderationLoaded = true;
  } catch (err) {
    if (!owner.isCurrent()) return false;
    state.moderationLoaded = false;
    toast('审核数据读取失败: ' + err.message, 5000);
  } finally {
    if (!owner.isCurrent()) return false;
    state.moderationLoading = false;
    renderModeration();
  }
}

async function handleModerationAction(button) {
  const action = button.dataset.moderationAction;
  const requestId = button.dataset.requestId;
  if (!action || !requestId) return;
  const request = (state.moderationRequests || []).find(item => item && item.id === requestId) || null;
  const isSource = Boolean(request && request.requestKind === 'source');
  const sourceKindLabel = request && request.catalogPlatform === 'podcast' ? '播客' : '公众号';
  const confirmations = isSource
    ? {
        approve: request && request.sourceArchived
          ? `该${sourceKindLabel}此前已归档，批准后将校验并恢复为自定义来源。继续吗？`
          : `批准后将校验该${sourceKindLabel}订阅源并接入为自定义来源（仅接入当前供给窗口条目，历史不自动触发 AI）。继续吗？`,
        reject: '拒绝这条来源接入申请？目标订阅源不会被访问。',
      }
    : {
        approve: '批准后将首次访问目标链接；RSS/Atom 会收录为订阅源，普通网页会公开到读者提交。继续吗？',
        reject: '拒绝这条投稿？目标链接不会被访问。',
      };
  const confirmed = await showConfirmDialog({
    title: action === 'reject' ? '确认拒绝' : '确认批准',
    message: confirmations[action] || '确认执行此操作？',
    confirmText: action === 'reject' ? '拒绝' : '继续',
    danger: action === 'reject',
  });
  if (!confirmed) return;
  button.disabled = true;
  try {
    const sendAction = (restore = false) => api(`/api/admin/submission-requests/${encodeURIComponent(requestId)}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: action === 'reject'
        ? JSON.stringify({ reason: '管理员审核未通过' })
        : JSON.stringify(restore ? { restore: true } : {}),
    });
    try {
      await sendAction(Boolean(request && request.sourceArchived));
    } catch (err) {
      if (action === 'approve' && isSource && err && err.status === 409 && /archived|归档/i.test(err.message)) {
        const restoreConfirmed = await showConfirmDialog({
          title: '恢复已归档来源',
          message: '该公众号此前已归档，确认恢复并重新上线吗？',
          confirmText: '恢复并上线',
          danger: true,
        });
        if (restoreConfirmed) {
          await sendAction(true);
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }
    if (state.moderationActionErrors) delete state.moderationActionErrors[requestId];
    if (action === 'approve') {
      await Promise.all([loadSources(), loadEntries(), loadContributors()]);
      updateListTitle();
      renderList();
      renderSidebar();
      if (discoveryState.open) await loadSourceCatalog({ reset: true });
    }
    await loadModeration({ force: true });
    toast(isSource && action === 'approve' ? '已通过并接入公众号来源' : '审核操作已完成');
  } catch (err) {
    if (!state.moderationActionErrors) state.moderationActionErrors = {};
    state.moderationActionErrors[requestId] = err.message || '审核失败';
    renderModeration();
    toast('审核操作失败: ' + err.message, 5000);
  } finally {
    button.disabled = false;
  }
}

function isUserManagementMobile() {
  return window.matchMedia('(max-width: 760px)').matches;
}

function userManagementStateForHistory() {
  const directory = state.userManagement;
  return {
    q: directory.q,
    status: directory.status,
    role: directory.role,
    sort: directory.sort,
    page: directory.page,
    userId: directory.userId,
  };
}

function syncUserManagementUrl({ replace = false } = {}) {
  const url = dashboardUrlFor('users');
  if (url.href === window.location.href) return;
  if (replace) {
    history.replaceState({ dashboard: true, tab: 'users', userManagement: userManagementStateForHistory() }, '', url);
  } else {
    history.pushState({ dashboard: true, tab: 'users', userManagement: userManagementStateForHistory() }, '', url);
  }
}

function userManagementInitial(user) {
  return String(user && (user.displayName || user.email) || 'U').trim().charAt(0).toUpperCase() || 'U';
}

function userManagementAvatar(user) {
  return user && user.avatarUrl
    ? `<img src="${escapeHtml(user.avatarUrl)}" alt="" />`
    : escapeHtml(userManagementInitial(user));
}

function userManagementActionLabel(action) {
  return {
    'user.disable': '停用账号',
    'user.restore': '恢复账号',
    'user.submissions_hide': '下线投稿',
  }[action] || action || '管理员操作';
}

function renderUserManagementDetail(detail) {
  const user = detail.user;
  const impact = detail.impact || {};
  const allSubmissions = state.userManagement.allSubmissions;
  const expandedSubmissions = allSubmissions && allSubmissions.userId === user.userId ? allSubmissions : null;
  const submissions = expandedSubmissions
    ? (Array.isArray(expandedSubmissions.submissions) ? expandedSubmissions.submissions : [])
    : (Array.isArray(detail.recentSubmissions) ? detail.recentSubmissions : []);
  const submissionPagination = expandedSubmissions && expandedSubmissions.pagination;
  const actions = Array.isArray(detail.recentActions) ? detail.recentActions : [];
  const disabledBy = user.disabledByDisplayName || user.disabledByEmail || user.disabledBy || '未知管理员';
  return `
    <button class="ghost-btn user-management-mobile-back" type="button" data-user-management-back>${lucideIcon('arrow-left')} 返回用户列表</button>
    <div class="user-management-detail-head">
      <span class="user-management-avatar large">${userManagementAvatar(user)}</span>
      <div class="user-management-identity">
        <div class="user-management-title-line">
          <h3>${escapeHtml(user.displayName || '未命名用户')}</h3>
          <span class="moderation-badge">${user.role === 'admin' ? '管理员' : '普通用户'}</span>
          <span class="moderation-badge ${user.disabled ? 'is-danger' : 'is-active'}">${user.disabled ? '已停用' : '正常'}</span>
        </div>
        <p>${escapeHtml(user.email || '')}</p>
        <p>注册于 ${escapeHtml(moderationTime(user.createdAt))} · 最近登录 ${escapeHtml(moderationTime(user.lastLoginAt))}</p>
      </div>
      <div class="user-management-detail-actions">
        ${user.role === 'admin'
          ? '<span class="user-management-protected">受保护的管理员账号</span>'
          : user.disabled
            ? `<button class="ghost-btn" type="button" data-user-management-action="restore" data-user-id="${escapeHtml(user.userId)}">恢复账号</button>`
            : `<button class="ghost-btn moderation-danger" type="button" data-user-management-action="disable" data-user-id="${escapeHtml(user.userId)}">停用账号</button>`}
        ${user.activeSubmissionCount > 0
          ? `<button class="ghost-btn moderation-danger" type="button" data-user-management-action="submissions_hide" data-user-id="${escapeHtml(user.userId)}">下线全部投稿</button>`
          : ''}
      </div>
    </div>
    ${user.disabled ? `<div class="user-management-disabled-reason"><strong>停用原因</strong><p>${escapeHtml(user.disabledReason || '未填写原因')} · ${escapeHtml(moderationTime(user.disabledAt))} · 执行 ${escapeHtml(disabledBy)}</p></div>` : ''}
    <div class="user-management-impact" aria-label="当前影响数量">
      <div><span>有效会话</span><strong>${Number(impact.revokedSessionCount) || 0}</strong></div>
      <div><span>待审投稿</span><strong>${Number(impact.rejectedPendingCount) || 0}</strong></div>
      <div><span>公开投稿</span><strong>${Number(impact.hiddenSubmissionCount) || 0}</strong></div>
      <div><span>累计投稿</span><strong>${Number(user.totalSubmissionCount) || 0}</strong></div>
      <div><span>已下线</span><strong>${Number(user.deletedSubmissionCount) || 0}</strong></div>
    </div>
    <section class="user-management-section">
      <div class="moderation-section-head">
        <h4>${expandedSubmissions ? '全部投稿' : '最近投稿'}</h4>
        ${state.userManagement.allSubmissionsLoading
          ? '<button class="ghost-btn" type="button" disabled>正在读取…</button>'
          : expandedSubmissions
            ? '<button class="ghost-btn" type="button" data-user-management-collapse-submissions>收起</button>'
            : user.totalSubmissionCount > submissions.length
              ? `<button class="ghost-btn" type="button" data-user-management-all-submissions="${escapeHtml(user.userId)}">查看全部</button>`
              : ''}
      </div>
      <div class="moderation-list">
        ${submissions.length ? submissions.map(item => `
          <article class="moderation-item ${item.deletedAt ? 'is-disabled' : ''}">
            <div class="moderation-item-main">
              <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title || item.url || '未命名投稿')}</a>
              <p>${escapeHtml(moderationTime(item.updatedAt))} · ${item.deletedAt ? '已下线' : '公开'}</p>
            </div>
          </article>`).join('') : '<div class="moderation-empty">暂无投稿记录</div>'}
      </div>
      ${submissionPagination && submissionPagination.pageCount > 1 ? `
        <div class="user-management-submission-pagination">
          <button class="ghost-btn" type="button" data-user-management-submissions-page="${submissionPagination.page - 1}" ${submissionPagination.page <= 1 ? 'disabled' : ''}>上一页</button>
          <span>第 ${submissionPagination.page} / ${submissionPagination.pageCount} 页</span>
          <button class="ghost-btn" type="button" data-user-management-submissions-page="${submissionPagination.page + 1}" ${submissionPagination.page >= submissionPagination.pageCount ? 'disabled' : ''}>下一页</button>
        </div>` : ''}
    </section>
    <section class="user-management-section">
      <div class="moderation-section-head"><h4>最近操作</h4></div>
      <div class="moderation-list">
        ${actions.length ? actions.map(item => `
          <article class="moderation-item">
            <div class="moderation-item-main">
              <strong>${escapeHtml(userManagementActionLabel(item.action))}</strong>
              <p>${escapeHtml(item.reason || '')}</p>
              <p>${escapeHtml(item.actorDisplayName || item.actorEmail || item.actorUserId || '未知管理员')} · ${escapeHtml(moderationTime(item.createdAt))} · 会话 ${Number(item.impact?.revokedSessionCount) || 0} · 待审 ${Number(item.impact?.rejectedPendingCount) || 0} · 投稿 ${Number(item.impact?.hiddenSubmissionCount) || 0}</p>
            </div>
          </article>`).join('') : '<div class="moderation-empty">暂无管理员操作</div>'}
      </div>
    </section>`;
}

function renderUserManagement() {
  const directory = state.userManagement;
  const list = $('#user-management-list');
  const detail = $('#user-management-detail');
  const layout = $('.user-management-layout');
  if (!list || !detail || !layout) return;
  $('#user-management-search').value = directory.q;
  $('#user-management-status').value = directory.status;
  $('#user-management-role').value = directory.role;
  $('#user-management-sort').value = directory.sort;
  $('#user-summary-total').textContent = String(directory.summary.total || 0);
  $('#user-summary-active').textContent = String(directory.summary.active || 0);
  $('#user-summary-disabled').textContent = String(directory.summary.disabled || 0);
  $('#user-summary-admins').textContent = String(directory.summary.admins || 0);
  $('#user-management-page').textContent = `第 ${directory.pagination.page || 1} / ${directory.pagination.pageCount || 1} 页`;
  $('#user-management-prev').disabled = directory.loading || directory.pagination.page <= 1;
  $('#user-management-next').disabled = directory.loading || directory.pagination.page >= directory.pagination.pageCount;
  $('#user-management-status-text').textContent = directory.loading
    ? '正在读取用户…'
    : `找到 ${directory.pagination.filteredTotal || 0} 个账号`;
  list.innerHTML = directory.loading && !directory.loaded
    ? '<div class="moderation-empty">正在读取用户列表…</div>'
    : directory.users.length
      ? directory.users.map(user => `
        <button class="user-management-row ${user.userId === directory.userId ? 'active' : ''}" type="button" data-user-management-user="${escapeHtml(user.userId)}">
          <span class="user-management-avatar">${userManagementAvatar(user)}</span>
          <span class="user-management-row-main">
            <span class="user-management-row-title"><strong>${escapeHtml(user.displayName || '未命名用户')}</strong><span class="moderation-badge">${user.role === 'admin' ? '管理员' : '普通用户'}</span></span>
            <span>${escapeHtml(user.email || '')}</span>
            <span>注册 ${escapeHtml(moderationTime(user.createdAt))} · 登录 ${escapeHtml(moderationTime(user.lastLoginAt))}</span>
          </span>
          <span class="user-management-row-meta"><span class="moderation-badge ${user.disabled ? 'is-danger' : 'is-active'}">${user.disabled ? '已停用' : '正常'}</span><span>${Number(user.activeSubmissionCount) || 0} 公开 / ${Number(user.totalSubmissionCount) || 0} 累计</span></span>
        </button>`).join('')
      : '<div class="moderation-empty">没有符合条件的用户</div>';
  const mobileDetail = isUserManagementMobile() && Boolean(directory.userId);
  layout.classList.toggle('is-mobile-detail', mobileDetail);
  if (directory.detailLoading) {
    detail.innerHTML = '<div class="moderation-empty">正在读取用户详情…</div>';
  } else if (directory.detail) {
    detail.innerHTML = renderUserManagementDetail(directory.detail);
  } else {
    detail.innerHTML = '<div class="moderation-empty">选择一位用户查看详情</div>';
  }
}

async function loadUserManagementDetail(userId) {
  const owner = getWorkspaceNavigation().current();
  const directory = state.userManagement;
  const id = String(userId || '').trim();
  if (!id) {
    directory.detail = null;
    directory.detailLoading = false;
    renderUserManagement();
    return null;
  }
  const requestSequence = ++directory.detailRequestSequence;
  directory.detailLoading = true;
  renderUserManagement();
  try {
    const detail = await api(`/api/admin/users/${encodeURIComponent(id)}`);
    if (!owner.isCurrent()) return false;
    if (requestSequence !== directory.detailRequestSequence || id !== directory.userId) return null;
    directory.detail = detail;
    resetUserManagementSubmissions(directory);
    return detail;
  } catch (error) {
    if (!owner.isCurrent()) return false;
    if (requestSequence !== directory.detailRequestSequence) return null;
    directory.detail = null;
    toast('用户详情读取失败: ' + error.message, 5000);
    return null;
  } finally {
    if (!owner.isCurrent()) return false;
    if (requestSequence === directory.detailRequestSequence) {
      directory.detailLoading = false;
      renderUserManagement();
    }
  }
}

async function loadUserManagement({ force = false } = {}) {
  const owner = getWorkspaceNavigation().current();
  if (!isAdmin()) return;
  const directory = state.userManagement;
  if (!force && directory.loaded && !directory.loading) {
    renderUserManagement();
    if (directory.userId && !directory.detail) await loadUserManagementDetail(directory.userId);
    return;
  }
  const requestSequence = ++directory.requestSequence;
  directory.loading = true;
  renderUserManagement();
  const params = new URLSearchParams({
    q: directory.q,
    status: directory.status,
    role: directory.role,
    sort: directory.sort,
    page: String(directory.page),
    limit: '50',
  });
  try {
    const data = await api(`/api/admin/users?${params}`);
    if (!owner.isCurrent()) return false;
    if (requestSequence !== directory.requestSequence) return;
    directory.users = Array.isArray(data.users) ? data.users : [];
    directory.summary = data.summary || { total: 0, active: 0, disabled: 0, admins: 0 };
    directory.pagination = data.pagination || { page: 1, limit: 50, filteredTotal: 0, pageCount: 1 };
    directory.page = directory.pagination.page;
    directory.loaded = true;
    if (!directory.userId && directory.users.length && !isUserManagementMobile()) {
      directory.userId = directory.users[0].userId;
      syncUserManagementUrl({ replace: true });
    } else if (directory.page !== Number(params.get('page'))) {
      syncUserManagementUrl({ replace: true });
    }
    if (directory.userId) await loadUserManagementDetail(directory.userId);
    else directory.detail = null;
  } catch (error) {
    if (!owner.isCurrent()) return false;
    if (requestSequence !== directory.requestSequence) return;
    directory.loaded = false;
    toast('用户列表读取失败: ' + error.message, 5000);
  } finally {
    if (!owner.isCurrent()) return false;
    if (requestSequence === directory.requestSequence) {
      directory.loading = false;
      renderUserManagement();
    }
  }
}

function selectUserManagementUser(userId, { push = true } = {}) {
  const directory = state.userManagement;
  directory.mobileListScrollTop = $('#user-management-list')?.scrollTop || 0;
  directory.userId = String(userId || '').trim();
  directory.detail = null;
  resetUserManagementSubmissions(directory);
  syncUserManagementUrl({ replace: !push });
  renderUserManagement();
  loadUserManagementDetail(directory.userId);
}

function showUserManagementList() {
  const owner = getWorkspaceNavigation().current();
  const directory = state.userManagement;
  directory.userId = '';
  directory.detail = null;
  resetUserManagementSubmissions(directory);
  syncUserManagementUrl({ replace: true });
  renderUserManagement();
  requestAnimationFrame(() => {
    if (!owner.isCurrent()) return;
    const list = $('#user-management-list');
    if (list) list.scrollTop = directory.mobileListScrollTop;
  });
}

function scheduleUserManagementSearch(value) {
  const owner = getWorkspaceNavigation().current();
  const directory = state.userManagement;
  const nextQuery = String(value || '').trim().slice(0, 100);
  directory.q = nextQuery;
  clearTimeout(directory.searchTimer);
  directory.searchTimer = setTimeout(() => {
    if (!owner.isCurrent()) return;
    directory.page = 1;
    directory.userId = '';
    directory.detail = null;
    directory.loaded = false;
    resetUserManagementSubmissions(directory);
    syncUserManagementUrl({ replace: true });
    loadUserManagement({ force: true });
  }, 250);
}

async function loadAllUserSubmissions(userId, page = 1) {
  const owner = getWorkspaceNavigation().current();
  const directory = state.userManagement;
  const id = String(userId || '').trim();
  if (!id || id !== directory.userId || directory.allSubmissionsLoading) return;
  const requestSequence = ++directory.submissionsRequestSequence;
  directory.allSubmissionsLoading = true;
  renderUserManagement();
  try {
    const data = await api(`/api/admin/users/${encodeURIComponent(id)}/submissions?page=${page}&limit=50`);
    if (!owner.isCurrent()) return false;
    if (requestSequence !== directory.submissionsRequestSequence || id !== directory.userId) return;
    directory.allSubmissions = {
      userId: id,
      submissions: Array.isArray(data.submissions) ? data.submissions : [],
      pagination: data.pagination || { page: 1, limit: 50, filteredTotal: 0, pageCount: 1 },
    };
  } catch (error) {
    if (!owner.isCurrent()) return false;
    if (requestSequence === directory.submissionsRequestSequence) {
      toast('投稿记录读取失败: ' + error.message, 5000);
    }
  } finally {
    if (!owner.isCurrent()) return false;
    if (requestSequence === directory.submissionsRequestSequence) {
      directory.allSubmissionsLoading = false;
      renderUserManagement();
    }
  }
}

function collapseAllUserSubmissions() {
  const directory = state.userManagement;
  resetUserManagementSubmissions(directory);
  renderUserManagement();
}

function userManagementImpactSnapshot(value = {}) {
  return {
    revokedSessionCount: Math.max(0, Number.parseInt(value.revokedSessionCount, 10) || 0),
    rejectedPendingCount: Math.max(0, Number.parseInt(value.rejectedPendingCount, 10) || 0),
    hiddenSubmissionCount: Math.max(0, Number.parseInt(value.hiddenSubmissionCount, 10) || 0),
  };
}

function updateUserManagementActionConfirm() {
  const directory = state.userManagement;
  const action = directory.action;
  const reason = $('#user-management-dialog-reason');
  const check = $('#user-management-dialog-check');
  const confirm = $('#user-management-dialog-confirm');
  if (!action || !reason || !check || !confirm) return;
  action.reason = reason.value;
  const requiresExplicitConfirmation = action.kind !== 'restore';
  const ready = !directory.actionBusy
    && (!requiresExplicitConfirmation || (Boolean(action.reason.trim()) && check.checked));
  confirm.disabled = !ready;
  reason.disabled = directory.actionBusy;
  check.disabled = directory.actionBusy;
  $('#user-management-dialog-close').disabled = directory.actionBusy;
  $('#user-management-dialog-cancel').disabled = directory.actionBusy;
}

function renderUserManagementActionDialog() {
  const action = state.userManagement.action;
  if (!action) return;
  const impact = userManagementImpactSnapshot(action.impact);
  const definitions = {
    disable: {
      title: '停用账号',
      copy: '停用后会立即撤销有效会话、拒绝待审投稿并下线当前公开投稿。',
      confirm: '确认停用',
    },
    submissions_hide: {
      title: '下线全部投稿',
      copy: '只下线当前公开投稿，账号仍可正常登录；已下线内容不会自动恢复。',
      confirm: '确认下线',
    },
    restore: {
      title: '恢复账号',
      copy: '恢复后允许用户重新登录，但旧会话、已拒绝的待审投稿和已下线内容不会恢复。',
      confirm: '确认恢复',
    },
  };
  const definition = definitions[action.kind];
  if (!definition) return;
  $('#user-management-dialog-title').textContent = definition.title;
  $('#user-management-dialog-target').textContent = `目标账号：${action.user.displayName || '未命名用户'} · ${action.user.email || ''}`;
  $('#user-management-dialog-copy').textContent = definition.copy;
  const impactElement = $('#user-management-dialog-impact');
  impactElement.innerHTML = action.kind === 'disable'
    ? `<div>有效会话<strong>${impact.revokedSessionCount}</strong></div>
       <div>待审投稿<strong>${impact.rejectedPendingCount}</strong></div>
       <div>公开投稿<strong>${impact.hiddenSubmissionCount}</strong></div>`
    : action.kind === 'submissions_hide'
      ? `<div>将下线的公开投稿<strong>${impact.hiddenSubmissionCount}</strong></div>`
      : '';
  impactElement.classList.toggle('hidden', action.kind === 'restore');
  impactElement.classList.toggle('is-single', action.kind === 'submissions_hide');
  const reason = $('#user-management-dialog-reason');
  reason.value = action.reason || '';
  reason.required = action.kind !== 'restore';
  reason.placeholder = action.kind === 'restore' ? '可选：记录恢复原因' : '请填写治理原因';
  $('.user-management-dialog-reason span').textContent = action.kind === 'restore' ? '原因（可选）' : '原因';
  $('#user-management-dialog-check-wrap').classList.toggle('hidden', action.kind === 'restore');
  const confirm = $('#user-management-dialog-confirm');
  confirm.textContent = state.userManagement.actionBusy ? '处理中…' : definition.confirm;
  confirm.classList.toggle('moderation-danger', action.kind !== 'restore');
  updateUserManagementActionConfirm();
}

function openUserManagementAction(kind, userId = '') {
  const directory = state.userManagement;
  const detail = directory.detail;
  const user = detail && detail.user;
  const allowedKinds = ['disable', 'restore', 'submissions_hide'];
  if (!user || !allowedKinds.includes(kind) || (userId && user.userId !== userId)) return;
  if ((user.role === 'admin' && kind !== 'submissions_hide')
    || (kind === 'disable' && user.disabled)
    || (kind === 'restore' && !user.disabled)) return;
  directory.action = {
    kind,
    user: {
      userId: user.userId,
      displayName: user.displayName || '',
      email: user.email || '',
    },
    impact: userManagementImpactSnapshot(detail.impact),
    reason: '',
  };
  directory.actionBusy = false;
  const check = $('#user-management-dialog-check');
  check.checked = false;
  renderUserManagementActionDialog();
  const dialog = $('#user-management-dialog');
  if (!dialog.open) dialog.showModal();
}

function closeUserManagementAction({ force = false } = {}) {
  const directory = state.userManagement;
  if (directory.actionBusy && !force) return;
  const dialog = $('#user-management-dialog');
  if (dialog.open) dialog.close();
  directory.action = null;
  directory.actionBusy = false;
}

async function submitUserManagementAction() {
  const directory = state.userManagement;
  const action = directory.action;
  if (!action || directory.actionBusy) return;
  const reason = String($('#user-management-dialog-reason').value || '').trim();
  const check = $('#user-management-dialog-check');
  action.reason = reason;
  if (action.kind !== 'restore' && (!reason || !check.checked)) {
    updateUserManagementActionConfirm();
    return;
  }
  directory.actionBusy = true;
  renderUserManagementActionDialog();
  let response;
  try {
    if (action.kind === 'disable') {
      response = await api(`/api/admin/users/${encodeURIComponent(action.user.userId)}/disable`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmUserId: action.user.userId,
          reason,
          expectedImpact: action.impact,
        }),
      });
    } else if (action.kind === 'submissions_hide') {
      response = await api(`/api/admin/users/${encodeURIComponent(action.user.userId)}/submissions`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmUserId: action.user.userId,
          reason,
          expectedVisibleSubmissionCount: action.impact.hiddenSubmissionCount,
        }),
      });
    } else {
      response = await api(`/api/admin/users/${encodeURIComponent(action.user.userId)}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
    }
  } catch (error) {
    directory.actionBusy = false;
    if (error.status === 409 && error.data && error.data.currentImpact) {
      action.impact = error.data.currentImpact;
      renderUserManagementActionDialog();
      const reasonInput = $('#user-management-dialog-reason');
      reasonInput.value = action.reason;
      check.checked = false;
      updateUserManagementActionConfirm();
      toast('影响数量已变化，请重新核对后确认', 5000);
      return;
    }
    renderUserManagementActionDialog();
    await loadUserManagementDetail(action.user.userId);
    toast('操作失败: ' + error.message, 5000);
    return;
  }

  const kind = action.kind;
  const projectionRefreshPending = Boolean(response && response.result && response.result.projectionRefreshPending);
  closeUserManagementAction({ force: true });
  try {
    await loadUserManagement({ force: true });
    if (kind !== 'restore') {
      await Promise.all([loadSources(), loadEntries(), loadContributors()]);
      renderList();
      renderSidebar();
      updateListTitle();
    }
    if (kind === 'disable') await loadModeration({ force: true });
  } catch (error) {
    toast('操作已完成，但页面刷新失败: ' + error.message, 5000);
    return;
  }
  toast(kind === 'restore' ? '账号已恢复，请用户重新登录' : kind === 'disable' ? '账号已停用' : '投稿已下线');
  if (projectionRefreshPending) toast('操作已生效，缓存投影正在后台刷新', 5000);
}

function siteAiAdminProviders() {
  return (state.siteAiAdmin && state.siteAiAdmin.providers) || [];
}

function applySiteAiAdminState(data) {
  state.siteAiAdmin = data;
  if (data && data.siteAi) {
    setSiteAi(data.siteAi);
    loadAiProfilesForScope();
    renderAiSettings();
  }
  renderSiteAiAdmin();
}

const SITE_AI_ROUTE_SEPARATOR = '::';

function siteAiRouteValue(providerId, model) {
  return providerId && model ? `${providerId}${SITE_AI_ROUTE_SEPARATOR}${model}` : '';
}

function parseSiteAiRouteValue(value) {
  const index = String(value || '').indexOf(SITE_AI_ROUTE_SEPARATOR);
  if (index <= 0) return null;
  return { providerId: value.slice(0, index), model: value.slice(index + SITE_AI_ROUTE_SEPARATOR.length) };
}

function siteAiSelectableModels(provider) {
  const available = provider.availableModels || [];
  return available.length ? provider.models.filter(model => available.includes(model)) : provider.models;
}

function siteAiRouteRowHtml(key, label, route, { optional = true } = {}) {
  const providers = siteAiAdminProviders().filter(provider => provider.enabled);
  const current = route ? siteAiRouteValue(route.providerId, route.model) : '';
  let found = !current;
  const groups = providers.map(provider => {
    const options = siteAiSelectableModels(provider).map(model => {
      const value = siteAiRouteValue(provider.id, model);
      if (value === current) found = true;
      return `<option value="${escapeHtml(value)}"${value === current ? ' selected' : ''}>${escapeHtml(model)}</option>`;
    }).join('');
    return options ? `<optgroup label="${escapeHtml(provider.name)}">${options}</optgroup>` : '';
  }).join('');
  const missing = found ? '' : `<option value="${escapeHtml(current)}" selected>已不可用：${escapeHtml(route.model)}</option>`;
  return `
    <div class="site-ai-route${found ? '' : ' is-stale'}" data-site-ai-route="${escapeHtml(key)}">
      <span class="site-ai-route-label">${escapeHtml(label)}</span>
      <select data-site-ai-route-model aria-label="${escapeHtml(label)}使用的模型">
        <option value="">${optional ? '跟随默认' : '未设置（使用服务器环境变量）'}</option>${missing}${groups}
      </select>
      ${found ? '' : '<span class="site-ai-route-warning">这个模型已停用或不在供应商的最新列表里，请更换后保存。</span>'}
    </div>`;
}

function siteAiKeyStateText(provider) {
  if (!provider.hasKey) return '未配置 Key';
  if (!provider.keyUsable) return 'Key 无法解密，请更换 Key';
  const verified = provider.modelsFetchedAt ? ` · ${formatAssetTime(provider.modelsFetchedAt)} 验证通过` : '';
  return `Key 已加密保存 ····${provider.keyHint}${verified}`;
}

function siteAiProviderItemHtml(provider) {
  const keyOk = provider.hasKey && provider.keyUsable;
  const protocol = provider.providerType === 'anthropic_compatible' ? 'Anthropic 兼容' : 'OpenAI 兼容';
  const available = provider.availableModels || [];
  const modelCount = available.length ? `启用 ${provider.models.length} / ${available.length} 个模型` : `${provider.models.length} 个模型 · 尚未拉取模型列表`;
  const stale = (provider.staleModels || []).length
    ? `<p class="moderation-error">${provider.staleModels.length} 个已启用模型不在最新列表里：${escapeHtml(provider.staleModels.slice(0, 3).join('、'))}</p>`
    : '';
  const testModels = siteAiSelectableModels(provider).map(model => `<option value="${escapeHtml(model)}">${escapeHtml(model)}</option>`).join('');
  return `
    <article class="moderation-item site-ai-provider${provider.enabled ? '' : ' is-disabled'}" data-site-ai-provider="${escapeHtml(provider.id)}">
      <div class="moderation-item-main">
        <strong>${escapeHtml(provider.name)}</strong>
        <p>${escapeHtml(provider.id)} · ${protocol} · ${escapeHtml(provider.baseUrl)}</p>
        <p class="${keyOk ? '' : 'moderation-error'}">${escapeHtml(siteAiKeyStateText(provider))} · ${modelCount}${provider.enabled ? '' : ' · 已停用'}</p>
        ${stale}
      </div>
      <div class="moderation-actions">
        ${testModels ? `<select class="site-ai-test-model" data-site-ai-test-model aria-label="测试模型">${testModels}</select>
        <button class="ghost-btn" type="button" data-site-ai-action="test">测试连接</button>` : ''}
        <button class="ghost-btn" type="button" data-site-ai-action="edit">编辑</button>
        <button class="ghost-btn" type="button" data-site-ai-action="toggle">${provider.enabled ? '停用' : '启用'}</button>
        <button class="ghost-btn moderation-danger" type="button" data-site-ai-action="delete">删除</button>
      </div>
    </article>`;
}

function renderSiteAiAdmin() {
  const status = $('#site-ai-status');
  if (!status) return;
  const data = state.siteAiAdmin;
  if (!data) {
    status.textContent = state.siteAiAdminLoading ? '正在读取站点 AI 配置…' : '';
    return;
  }
  const site = data.siteAi || {};
  const lines = [];
  if (!site.configured) lines.push('当前站点 AI 未配置，读者只能使用自带密钥。');
  else if (site.managed) lines.push(`当前生效：${site.providerTitle} · ${site.model}（后台管理）`);
  else lines.push(`当前生效：${site.providerTitle} · ${site.model}（来自服务端环境变量）。设置默认模型后改由后台接管。`);
  if (!data.secretsKeyConfigured) {
    lines.push(`服务端尚未设置 ${data.secretsKeyEnv}，无法保存 API Key。请在 .env 中加入至少 16 位的随机值后重启。`);
  }
  status.innerHTML = lines.map((line, index) => (
    `<p class="${index > 0 || !site.configured ? 'site-ai-warning' : ''}">${escapeHtml(line)}</p>`
  )).join('');

  const routing = data.routing || { default: null, tasks: {} };
  const hasModels = siteAiAdminProviders().some(provider => provider.enabled && siteAiSelectableModels(provider).length);
  $('#site-ai-routing').innerHTML = hasModels || routing.default
    ? [
      siteAiRouteRowHtml('default', '默认模型', routing.default, { optional: false }),
      ...(data.tasks || []).map(task => siteAiRouteRowHtml(task.key, task.label, routing.tasks[task.key])),
    ].join('')
    : '<div class="moderation-empty">先在上面添加供应商并启用模型，才能为任务选择模型。</div>';
  $('#site-ai-providers').innerHTML = siteAiAdminProviders().length
    ? siteAiAdminProviders().map(siteAiProviderItemHtml).join('')
    : '<div class="moderation-empty">还没有供应商。添加并拉取模型后，就能在下面为任务选择模型。</div>';
}

async function loadSiteAiAdmin({ force = false } = {}) {
  if (!isAdmin() || state.siteAiAdminLoading || (state.siteAiAdmin && !force)) return;
  state.siteAiAdminLoading = true;
  renderSiteAiAdmin();
  try {
    applySiteAiAdminState(await api('/api/admin/ai'));
  } catch (err) {
    toast('站点 AI 配置读取失败: ' + err.message, 5000);
  } finally {
    state.siteAiAdminLoading = false;
    renderSiteAiAdmin();
  }
}

function siteAiDraftMeta(draft) {
  if (draft.loading) return '正在连接供应商并拉取模型…';
  if (!draft.available.length) {
    return draft.providerId ? '还没有拉取过模型列表，请先拉取。' : '填好 Base URL 和 API Key 后，点“连接并拉取模型”。';
  }
  const fetched = draft.fetchedAt ? ` · ${formatAssetTime(draft.fetchedAt)}` : '';
  return `已拉取 ${draft.available.length} 个${fetched} · 已启用 ${draft.selected.length} 个，点击切换`;
}

function renderSiteAiDraftModels() {
  const draft = state.siteAiDraft;
  const list = $('#site-ai-provider-models');
  const filter = $('#site-ai-provider-model-filter');
  if (!draft || !list || !filter) return;
  $('#site-ai-provider-models-meta').textContent = siteAiDraftMeta(draft);
  $('#site-ai-provider-fetch-models').disabled = Boolean(draft.loading);
  $('#site-ai-provider-fetch-models').textContent = draft.available.length ? '重新拉取' : '连接并拉取模型';
  filter.classList.toggle('hidden', draft.available.length < 12);
  const keyword = filter.value.trim().toLowerCase();
  const stale = draft.selected.filter(model => !draft.available.includes(model));
  const models = [...stale, ...draft.available].filter(model => !keyword || model.toLowerCase().includes(keyword));
  list.innerHTML = models.length
    ? models.map(model => {
      const on = draft.selected.includes(model);
      const gone = stale.includes(model);
      return `<button type="button" class="site-ai-model-chip${on ? ' on' : ''}${gone ? ' is-stale' : ''}" data-site-ai-model="${escapeHtml(model)}" aria-pressed="${on}"${gone ? ' title="已不在供应商的最新列表里"' : ''}>${escapeHtml(model)}${gone ? '（已下架）' : ''}</button>`;
    }).join('')
    : (draft.available.length ? '<span class="ai-model-empty">没有匹配的模型</span>' : '');
}

function setSiteAiKeyEditing(editing) {
  const draft = state.siteAiDraft;
  const saved = Boolean(draft && draft.keySaved);
  $('#site-ai-provider-key-saved').classList.toggle('hidden', !saved || editing);
  $('#site-ai-provider-key-field').classList.toggle('hidden', saved && !editing);
  const input = $('#site-ai-provider-key');
  input.type = 'password';
  $('#site-ai-provider-key-reveal').textContent = '显示';
  $('#site-ai-provider-key-reveal').setAttribute('aria-pressed', 'false');
  if (!editing) input.value = '';
  else if (saved) input.focus();
}

function openSiteAiProviderForm(provider = null) {
  const form = $('#site-ai-provider-form');
  state.siteAiEditingProviderId = provider ? provider.id : '';
  state.siteAiDraft = {
    providerId: provider ? provider.id : '',
    available: provider ? [...(provider.availableModels || [])] : [],
    selected: provider ? [...provider.models] : [],
    fetchedAt: provider ? provider.modelsFetchedAt : null,
    keySaved: Boolean(provider && provider.hasKey && provider.keyUsable),
    loading: false,
  };
  $('#site-ai-provider-form-title').textContent = provider ? `编辑 ${provider.name}` : '添加供应商';
  $('#site-ai-provider-preset').innerHTML = [
    '<option value="">自定义</option>',
    ...AI_PROVIDER_PRESETS.map(preset => `<option value="${escapeHtml(preset.id)}">${escapeHtml(preset.name)}</option>`),
  ].join('');
  $('#site-ai-provider-preset').closest('label').classList.toggle('hidden', Boolean(provider));
  $('#site-ai-provider-id').value = provider ? provider.id : '';
  $('#site-ai-provider-id').disabled = Boolean(provider);
  $('#site-ai-provider-name').value = provider ? provider.name : '';
  $('#site-ai-provider-type').value = provider ? provider.providerType : 'openai_compatible';
  $('#site-ai-provider-base-url').value = provider ? provider.baseUrl : '';
  $('#site-ai-provider-key-state').textContent = provider ? siteAiKeyStateText(provider) : '';
  $('#site-ai-provider-model-filter').value = '';
  setSiteAiKeyEditing(!state.siteAiDraft.keySaved);
  renderSiteAiDraftModels();
  form.classList.remove('hidden');
  (provider ? $('#site-ai-provider-name') : $('#site-ai-provider-id')).focus();
}

function closeSiteAiProviderForm() {
  state.siteAiEditingProviderId = '';
  state.siteAiDraft = null;
  $('#site-ai-provider-form').classList.add('hidden');
  $('#site-ai-provider-key').value = '';
}

function applySiteAiProviderPreset(presetId) {
  const preset = AI_PROVIDER_MAP[presetId];
  if (!preset) return;
  $('#site-ai-provider-id').value = preset.id;
  $('#site-ai-provider-name').value = preset.name;
  $('#site-ai-provider-type').value = preset.providerType || 'openai_compatible';
  $('#site-ai-provider-base-url').value = preset.baseUrl || '';
  if (state.siteAiDraft) state.siteAiDraft.preferredModel = preset.defaultModel || '';
}

function siteAiProviderConnection() {
  return {
    name: $('#site-ai-provider-name').value.trim(),
    providerType: $('#site-ai-provider-type').value,
    baseUrl: $('#site-ai-provider-base-url').value.trim(),
    apiKey: $('#site-ai-provider-key').value.trim(),
  };
}

function siteAiConnectionChanged(provider, connection) {
  return Boolean(connection.apiKey)
    || connection.baseUrl.replace(/\/$/, '') !== provider.baseUrl
    || connection.providerType !== provider.providerType;
}

async function saveSiteAiProvider() {
  const editingId = state.siteAiEditingProviderId;
  const draft = state.siteAiDraft;
  if (!draft) return;
  if (!draft.available.length) return toast('请先连接并拉取模型');
  if (!draft.selected.length) return toast('请至少启用一个模型');
  const { apiKey, ...connection } = siteAiProviderConnection();
  const body = { ...connection, models: draft.selected };
  if (apiKey) body.apiKey = apiKey;
  if (!editingId) body.id = $('#site-ai-provider-id').value.trim().toLowerCase();
  try {
    const data = await api(editingId ? `/api/admin/ai/providers/${encodeURIComponent(editingId)}` : '/api/admin/ai/providers', {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    closeSiteAiProviderForm();
    applySiteAiAdminState(data);
    toast('供应商已保存');
  } catch (err) {
    toast('保存失败: ' + err.message, 5000);
  }
}

async function fetchSiteAiProviderModels() {
  const draft = state.siteAiDraft;
  if (!draft || draft.loading) return;
  const connection = siteAiProviderConnection();
  const provider = siteAiAdminProviders().find(candidate => candidate.id === draft.providerId);
  if (!connection.baseUrl) return toast('请先填写 Base URL');
  if (!connection.apiKey && !draft.keySaved) return toast('请先填写 API Key');
  draft.loading = true;
  renderSiteAiDraftModels();
  try {
    let models;
    if (provider && !siteAiConnectionChanged(provider, connection)) {
      const data = await api(`/api/admin/ai/providers/${encodeURIComponent(provider.id)}/models`, { method: 'POST' });
      models = data.models || [];
      draft.fetchedAt = data.provider ? data.provider.modelsFetchedAt : Date.now();
      applySiteAiAdminState(data);
    } else {
      const data = await api('/api/admin/ai/providers/models-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...connection, providerId: draft.providerId || undefined }),
      });
      models = data.models || [];
      draft.fetchedAt = Date.now();
    }
    draft.available = models;
    const kept = draft.selected.filter(model => models.includes(model) || (provider && provider.models.includes(model)));
    draft.selected = kept.length || !models.includes(draft.preferredModel) ? kept : [draft.preferredModel];
    toast(`已拉取 ${models.length} 个模型，点击启用要用的模型后保存`);
  } catch (err) {
    toast('拉取模型失败: ' + err.message, 5000);
  } finally {
    draft.loading = false;
    renderSiteAiDraftModels();
  }
}

function toggleSiteAiDraftModel(model) {
  const draft = state.siteAiDraft;
  if (!draft) return;
  draft.selected = draft.selected.includes(model)
    ? draft.selected.filter(item => item !== model)
    : [...draft.selected, model];
  renderSiteAiDraftModels();
}

async function handleSiteAiProviderAction(button) {
  const item = button.closest('[data-site-ai-provider]');
  const provider = siteAiAdminProviders().find(candidate => candidate.id === item.dataset.siteAiProvider);
  if (!provider) return;
  const action = button.dataset.siteAiAction;
  if (action === 'edit') return openSiteAiProviderForm(provider);
  if (action === 'delete' && !window.confirm(`删除供应商“${provider.name}”？其 API Key 会一并删除。`)) return;
  const path = `/api/admin/ai/providers/${encodeURIComponent(provider.id)}`;
  button.disabled = true;
  try {
    if (action === 'test') {
      const model = item.querySelector('[data-site-ai-test-model]').value;
      const result = await api(`${path}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
      });
      toast(`连接成功：${result.model} · ${result.latencyMs} ms`, 4000);
    } else if (action === 'toggle') {
      applySiteAiAdminState(await api(path, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !provider.enabled }),
      }));
    } else if (action === 'delete') {
      applySiteAiAdminState(await api(path, { method: 'DELETE' }));
      toast('供应商已删除');
    }
  } catch (err) {
    toast('操作失败: ' + err.message, 5000);
  } finally {
    button.disabled = false;
  }
}

async function saveSiteAiRouting() {
  const routes = {};
  $$('#site-ai-routing [data-site-ai-route]').forEach(row => {
    routes[row.dataset.siteAiRoute] = parseSiteAiRouteValue(row.querySelector('[data-site-ai-route-model]').value);
  });
  const { default: fallback, ...tasks } = routes;
  try {
    applySiteAiAdminState(await api('/api/admin/ai/routing', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ default: fallback, tasks }),
    }));
    toast('任务模型已保存');
  } catch (err) {
    toast('保存失败: ' + err.message, 5000);
  }
}

function renderDashboardTabs() {
  const requestedTab = normalizeDashboardTab(state.dashboardTab);
  const tab = !isAdmin() && ADMIN_DASHBOARD_TABS.includes(requestedTab)
    ? 'profile'
    : requestedTab;
  state.dashboardTab = tab;
  const adminConsole = ADMIN_DASHBOARD_TABS.includes(tab);
  $('#my-dashboard-page')?.classList.toggle('is-admin-console', adminConsole);
  $('#dashboard-personal-tab-group')?.classList.toggle('hidden', adminConsole);
  $('#dashboard-admin-tab-group')?.classList.toggle('hidden', !adminConsole);
  $('#dashboard-eyebrow')?.classList.toggle('hidden', !adminConsole);
  const title = $('#dashboard-title');
  if (title) title.textContent = adminConsole ? ADMIN_SECTIONS[tab].title : '我的空间';
  const subtitle = $('#dashboard-subtitle');
  if (subtitle) subtitle.textContent = adminConsole ? ADMIN_SECTIONS[tab].subtitle : '管理个人资料、我的 AI、贡献和账户安全。';
  $('#dashboard-admin-link')?.classList.toggle('hidden', adminConsole || !isAdmin());
  $('#dashboard-personal-link')?.classList.toggle('hidden', !adminConsole);
  $('#dashboard-admin-refresh')?.classList.toggle('hidden', !adminConsole);
  $$('#my-dashboard-page [data-dashboard-tab]').forEach(btn => {
    const active = btn.dataset.dashboardTab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $('#dashboard-profile-panel')?.classList.toggle('hidden', tab !== 'profile');
  $('#dashboard-reading-panel')?.classList.toggle('hidden', tab !== 'reading');
  $('#dashboard-contributions-panel')?.classList.toggle('hidden', tab !== 'contributions');
  $('#dashboard-security-panel')?.classList.toggle('hidden', tab !== 'security');
  $('#dashboard-overview-panel')?.classList.toggle('hidden', tab !== 'overview' || !isAdmin());
  $('#dashboard-users-panel')?.classList.toggle('hidden', tab !== 'users' || !isAdmin());
  $('#dashboard-moderation-panel')?.classList.toggle('hidden', tab !== 'moderation' || !isAdmin());
  $('#dashboard-sources-panel')?.classList.toggle('hidden', tab !== 'sources' || !isAdmin());
  $('#dashboard-site-ai-panel')?.classList.toggle('hidden', tab !== 'site-ai' || !isAdmin());
  if (tab === 'reading') {
    mountAiConfigPanel('dashboard');
    renderAiSettings();
  }
  if (tab === 'users' && isAdmin()) loadUserManagement();
  if (tab === 'moderation' && isAdmin()) loadModeration();
  if (adminConsole && isAdmin()) loadAdminOverview({ maxAgeMs: tab === 'overview' ? 10000 : Infinity });
  if (tab === 'site-ai' && isAdmin()) loadSiteAiAdmin();
  if (tab === 'sources' && isAdmin()) {
    renderManage('#workspace-manage-list', '#workspace-source-status');
    loadSources()
      .then(() => {
        if (state.workspacePage === 'dashboard' && state.dashboardTab === 'sources') {
          renderManage('#workspace-manage-list', '#workspace-source-status');
        }
      })
      .catch(() => null);
  }
  renderMyPublicProfileActions();
  renderAdminTabBadges();
}

function renderAdminTabBadges() {
  const overview = state.adminOverview;
  const badges = {
    moderation: state.moderationLoaded ? (state.moderationRequests || []).length : (overview ? overview.moderation.pending : 0),
    sources: isAdmin() && state.sources.length ? manageStatusLine().errors : (overview ? overview.sources.failing : 0),
  };
  $$('#dashboard-admin-tab-group [data-dashboard-badge]').forEach(badge => {
    const count = badges[badge.dataset.dashboardBadge] || 0;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.classList.toggle('hidden', !count);
    badge.setAttribute('aria-label', badge.dataset.dashboardBadge === 'sources' ? `${count} 个订阅源抓取失败` : `${count} 条待审`);
  });
}

function refreshAdminSection(tab = state.dashboardTab) {
  if (tab === 'overview') return loadAdminOverview({ maxAgeMs: 0 });
  if (tab === 'moderation') return loadModeration({ force: true });
  if (tab === 'users') return loadUserManagement({ force: true });
  if (tab === 'site-ai') return loadSiteAiAdmin({ force: true });
  if (tab === 'sources') {
    return loadSources().then(() => {
      renderManage('#workspace-manage-list', '#workspace-source-status');
      renderAdminTabBadges();
    }).catch(err => toast('订阅源读取失败: ' + err.message, 5000));
  }
  return null;
}

async function loadAdminOverview({ maxAgeMs = 10000 } = {}) {
  if (!isAdmin() || state.adminOverviewLoading) return;
  if (state.adminOverview && Date.now() - state.adminOverviewLoadedAt < maxAgeMs) return;
  state.adminOverviewLoading = true;
  renderAdminOverview();
  try {
    state.adminOverview = await api('/api/admin/overview');
    state.adminOverviewLoadedAt = Date.now();
  } catch (err) {
    toast('概览读取失败: ' + err.message, 5000);
  } finally {
    state.adminOverviewLoading = false;
    renderAdminOverview();
    renderAdminTabBadges();
  }
}

function adminOverviewTodoItems(overview) {
  const items = [];
  const { moderation, sources, siteAi, translation } = overview;
  if (moderation.pending) {
    items.push({
      tone: 'warn',
      title: `${moderation.pending} 条投稿等待审核`,
      meta: moderation.oldestCreatedAt ? `最早一条提交于 ${formatAssetTime(moderation.oldestCreatedAt)}` : '',
      action: '审核',
      tab: 'moderation',
    });
  }
  if (sources.failing) {
    items.push({
      tone: 'error',
      title: `${sources.failing} 个订阅源抓取失败`,
      meta: sources.failingNames.join('、') + (sources.failing > sources.failingNames.length ? ` 等 ${sources.failing} 个` : ''),
      action: '查看',
      tab: 'sources',
    });
  }
  if (siteAi.staleModels.length) {
    items.push({
      tone: 'warn',
      title: `${siteAi.staleModels.length} 个已启用模型不在供应商的最新列表里`,
      meta: siteAi.staleModels.map(item => `${item.providerName} · ${item.model}`).join('、'),
      action: '处理',
      tab: 'site-ai',
    });
  }
  if (siteAi.unusableKeys.length) {
    items.push({ tone: 'error', title: '供应商 Key 无法解密', meta: siteAi.unusableKeys.join('、'), action: '更换', tab: 'site-ai' });
  }
  if (!siteAi.secretsKeyConfigured) {
    items.push({ tone: 'warn', title: '服务端未设置 AI_SECRETS_KEY', meta: '设置前无法保存供应商的 API Key。', action: '', tab: '' });
  }
  if (!siteAi.configured) {
    items.push({ tone: 'warn', title: '站点 AI 未配置', meta: '读者只能使用自己的 Key。', action: '配置', tab: 'site-ai' });
  }
  if (translation.failed) {
    items.push({ tone: 'error', title: `${translation.failed} 个翻译任务失败`, meta: '版本化翻译队列', action: '', tab: '' });
  }
  return items;
}

function adminOverviewKpiHtml({ icon, label, value, caption, tone = '' }) {
  return `
    <div class="admin-kpi${tone ? ` is-${tone}` : ''}">
      <div class="admin-kpi-label"><span class="admin-kpi-icon">${lucideIcon(icon)}</span>${escapeHtml(label)}</div>
      <strong>${escapeHtml(value)}</strong>
      <small>${escapeHtml(caption)}</small>
    </div>`;
}

function adminModeLabel(mode, labels) {
  return labels[mode] || mode;
}

function renderAdminOverview() {
  const kpis = $('#admin-overview-kpis');
  const todo = $('#admin-overview-todo');
  const system = $('#admin-overview-system');
  if (!kpis || !todo || !system) return;
  const overview = state.adminOverview;
  if (!overview) {
    const loading = state.adminOverviewLoading ? '正在读取…' : '';
    kpis.innerHTML = '';
    todo.innerHTML = `<div class="moderation-empty">${loading}</div>`;
    system.innerHTML = '';
    return;
  }
  const { moderation, sources, users, siteAi, translation, onepage, periodicals } = overview;
  const siteState = !siteAi.configured ? '未配置' : siteAi.managed ? '后台管理' : '环境变量';
  kpis.innerHTML = [
    adminOverviewKpiHtml({
      icon: 'check-check', label: '待审投稿', value: String(moderation.pending),
      caption: moderation.oldestCreatedAt ? `最早 ${formatAssetTime(moderation.oldestCreatedAt)}` : '没有待审',
      tone: moderation.pending ? 'warn' : '',
    }),
    adminOverviewKpiHtml({
      icon: 'rss', label: '抓取异常', value: String(sources.failing),
      caption: `共 ${sources.enabled} 个启用中`, tone: sources.failing ? 'error' : '',
    }),
    adminOverviewKpiHtml({
      icon: 'sparkles', label: '站点 AI', value: siteState,
      caption: siteAi.configured ? `${siteAi.providerTitle} · ${siteAi.model}` : '读者只能使用自己的 Key',
      tone: siteAi.configured ? 'ok' : 'warn',
    }),
    adminOverviewKpiHtml({
      icon: 'users', label: '注册用户', value: String(users.total),
      caption: `停用 ${users.disabled} · 管理员 ${users.admins}`,
    }),
  ].join('');
  const items = adminOverviewTodoItems(overview);
  todo.innerHTML = items.length
    ? items.map(item => `
      <div class="admin-todo-row is-${item.tone}">
        <span class="admin-todo-dot" aria-hidden="true"></span>
        <div class="admin-todo-main"><strong>${escapeHtml(item.title)}</strong>${item.meta ? `<p>${escapeHtml(item.meta)}</p>` : ''}</div>
        ${item.tab ? `<button class="ghost-btn${item.tab === 'moderation' ? ' primary' : ''}" type="button" data-admin-overview-open="${escapeHtml(item.tab)}">${escapeHtml(item.action)}</button>` : ''}
      </div>`).join('')
    : '<div class="moderation-empty">目前没有需要处理的事。</div>';
  const queue = translation.queued === null ? '' : ` · 队列 ${translation.queued}${translation.running ? ` · 运行 ${translation.running}` : ''}`;
  system.innerHTML = [
    `<span class="admin-pill">版本化翻译 · ${escapeHtml(translation.mode)}${escapeHtml(queue)}</span>`,
    `<span class="admin-pill">速览 · ${escapeHtml(adminModeLabel(onepage.mode, { off: '关闭', admin: '仅管理员', all: '所有读者' }))}</span>`,
    `<span class="admin-pill">期刊 · ${escapeHtml(adminModeLabel(periodicals.mode, { off: '关闭' }))}</span>`,
    `<span class="admin-pill ${siteAi.secretsKeyConfigured ? 'is-ok' : 'is-warn'}">Key 加密主密钥 · ${siteAi.secretsKeyConfigured ? '已设置' : '未设置'}</span>`,
  ].join('');
}

function setDashboardTab(tab = 'profile', { push = false, persist = true } = {}) {
  const requested = normalizeDashboardTab(tab);
  state.dashboardTab = !isAdmin() && ADMIN_DASHBOARD_TABS.includes(requested) ? 'profile' : requested;
  if (persist) storage.setItem('qm_dashboard_tab', state.dashboardTab);
  renderDashboardTabs();
  if (push && state.workspacePage === 'dashboard') {
    history.pushState({ dashboard: true, tab: state.dashboardTab }, '', dashboardUrlFor(state.dashboardTab));
    if (isAdminDashboardTab(state.dashboardTab)) document.title = dashboardTitleFor(state.dashboardTab);
  }
}

function renderProfileAvatarPreview(user = state.me) {
  const target = $('#profile-avatar-preview');
  if (!target) return;
  const src = state.profileAvatarDraft || (user && user.avatarUrl) || '';
  target.innerHTML = src
    ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(avatarInitial(user))}" />`
    : escapeHtml(avatarInitial(user));
}

function renderProfileLinksEditor() {
  const wrap = $('#profile-links-editor');
  if (!wrap) return;
  const links = (Array.isArray(state.profileLinksDraft) ? state.profileLinksDraft : []).slice(0, 12);
  if (!links.length) {
    wrap.innerHTML = '<div class="notification-empty">还没有添加公开链接</div>';
    return;
  }
  wrap.innerHTML = links.map((link, index) => `
    <div class="profile-link-row" data-profile-link-row="${index}">
      <input data-profile-link-title="${index}" type="text" maxlength="48" placeholder="标题" value="${escapeHtml(link.title)}" />
      <input data-profile-link-url="${index}" type="url" placeholder="https://example.com" value="${escapeHtml(link.url)}" />
      <button class="icon-btn profile-link-remove" type="button" data-profile-link-remove="${index}" title="移除链接" aria-label="移除链接">${lucideIcon('x')}</button>
    </div>
  `).join('');
}

function collectProfileLinks({ strict = false } = {}) {
  const rows = $$('#profile-links-editor [data-profile-link-row]');
  const links = rows.map(row => {
    const index = row.dataset.profileLinkRow;
    return {
      title: $(`[data-profile-link-title="${index}"]`, row)?.value || '',
      url: $(`[data-profile-link-url="${index}"]`, row)?.value || '',
    };
  }).slice(0, 12);
  return strict ? normalizeProfileLinks(links) : links;
}

function renderProfileDefaultReaderTab() {
  const selected = normalizeDefaultReaderTab(state.profileDefaultReaderTabDraft);
  $$('[data-profile-reader-tab]').forEach(btn => {
    const active = btn.dataset.profileReaderTab === selected;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });
}

function setProfileDefaultReaderTab(tab) {
  state.profileDefaultReaderTabDraft = normalizeDefaultReaderTab(tab);
  renderProfileDefaultReaderTab();
}

function renderProfileEditor() {
  if (!state.me) return;
  $('#profile-display-name').value = state.me.displayName || '';
  $('#profile-bio').value = state.me.bio || '';
  state.profileAvatarDraft = '';
  state.profileLinksDraft = normalizeProfileLinks(state.me.links || []);
  state.profileDefaultReaderTabDraft = normalizeDefaultReaderTab(state.me.defaultReaderTab || state.defaultReaderTab);
  renderProfileAvatarPreview();
  renderProfileLinksEditor();
  renderProfileDefaultReaderTab();
}

function renderNotifications() {
  const list = $('#notification-list');
  if (!list) return;
  const items = state.notifications || [];
  if (!items.length) {
    list.innerHTML = '<div class="notification-empty">暂无通知</div>';
    return;
  }
  list.innerHTML = items.map(item => `
    <div class="notification-item${item.read ? '' : ' unread'}">
      <div>${escapeHtml(item.message || '新的通知')}</div>
      <div class="notification-meta">${escapeHtml([item.actorName, item.entryTitle, timeAgo(item.createdAt)].filter(Boolean).join(' · '))}</div>
    </div>
  `).join('');
}

async function loadNotifications() {
  const owner = getWorkspaceNavigation().current();
  if (!state.me) return;
  try {
    const data = await api('/api/me/notifications?limit=80');
    if (!owner.isCurrent()) return false;
    state.notifications = data.notifications || [];
    setCurrentUser({ ...state.me, notificationUnreadCount: Number(data.unreadCount) || 0 }, { resetProfileDraft: false });
    renderNotifications();
    renderAuthState();
  } catch (err) {
    if (!owner.isCurrent()) return false;
    state.notifications = [];
    renderNotifications();
    toast('读取通知失败: ' + err.message, 4000);
  }
}

async function markMyNotificationsRead() {
  if (!state.me) return;
  try {
    const data = await api('/api/me/notifications/read', { method: 'POST' });
    if (data.user) setCurrentUser(data.user, { resetProfileDraft: false });
    state.notifications = (state.notifications || []).map(item => ({ ...item, read: true }));
    renderNotifications();
    renderAuthState();
    toast('通知已标记为已读');
  } catch (err) {
    toast('更新通知失败: ' + err.message, 4000);
  }
}

async function saveProfile() {
  if (!state.me) return;
  const btn = $('#profile-save');
  btn.disabled = true;
  btn.textContent = '保存中…';
  try {
    const payload = {
      displayName: $('#profile-display-name').value.trim(),
      bio: $('#profile-bio').value.trim(),
      avatarUrl: state.profileAvatarDraft || state.me.avatarUrl || '',
      links: collectProfileLinks({ strict: true }),
      defaultReaderTab: normalizeDefaultReaderTab(state.profileDefaultReaderTabDraft),
    };
    const data = await api('/api/me/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (data.user) setCurrentUser(data.user);
    renderAuthState();
    renderProfileEditor();
    renderMyPublicProfileActions();
    toast('个人资料已保存');
  } catch (err) {
    toast('保存资料失败: ' + err.message, 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = '保存资料';
  }
}

function renderMyAssets() {
  const list = $('#my-comments-list');
  if (!list) return;
  renderMyAssetTabs();
  const type = normalizeUserAssetTab(state.myAssetTab);
  const items = myAssetItemsForTab(type);
  if (!items.length) {
    list.innerHTML = `<div class="my-comments-empty">还没有沉淀过公开${escapeHtml(userAssetLabel(type))}</div>`;
    return;
  }
  list.innerHTML = items.map(item => {
    const entry = item.entry || {};
    const display = userAssetDisplay(type, item);
    const title = type === 'translation'
      ? (item.titleZh || entry.titleZh || entry.title || '未命名文章')
      : type === 'rewrite'
        ? (item.title || entry.titleZh || entry.title || '未命名文章')
        : type === 'onepage'
          ? (item.title || entry.titleZh || entry.title || '未命名文章')
        : (entry.titleZh || entry.title || '未命名文章');
    const meta = type === 'chat' ? [
      sourceName(entry.sourceId),
      item.author,
      item.model,
      Number(item.helpfulCount || 0) ? `有用 ${Number(item.helpfulCount)}` : '',
      formatAssetTime(item.createdAt),
    ].filter(Boolean).join(' · ') : type === 'annotations' ? [
      sourceName(entry.sourceId),
      ANNOTATION_SURFACE_LABELS[item.surface] || '原文',
      Number(item.replyCount || 0) ? `回复 ${Number(item.replyCount)}` : '',
      Number(item.helpfulCount || 0) ? `有用 ${Number(item.helpfulCount)}` : '',
      Number(item.updatedAt || 0) > Number(item.createdAt || 0)
        ? `更新 ${formatAssetTime(item.updatedAt)}`
        : formatAssetTime(item.createdAt),
    ].filter(Boolean).join(' · ') : type === 'comments' ? [
      sourceName(entry.sourceId),
      Number(item.updatedAt || 0) > Number(item.createdAt || 0)
        ? `编辑 ${formatAssetTime(item.updatedAt)}`
        : formatAssetTime(item.createdAt),
      Number(item.helpfulCount || 0) ? `有用 ${Number(item.helpfulCount)}` : '',
    ].filter(Boolean).join(' · ') : [
      sourceName(entry.sourceId),
      item.author,
      item.model,
      Number(item.helpfulCount || 0) ? `有用 ${Number(item.helpfulCount)}` : '',
      Number(item.updatedAt || 0) > Number(item.createdAt || 0)
        ? formatAssetTime(item.updatedAt)
        : formatAssetTime(item.createdAt),
    ].filter(Boolean).join(' · ');
    return `
      <article class="my-comment-item">
        <div class="my-comment-head">
          <div class="my-comment-title">
            ${display.label ? `<span class="comment-kind">${escapeHtml(display.label)}</span>` : ''}
            <strong>${escapeHtml(title)}</strong>
          </div>
          <span class="my-comment-meta">${escapeHtml(meta)}</span>
        </div>
        <p class="my-comment-body">${escapeHtml(plainSnippet(display.body || item.bodySnippet || item.contentSnippet || item.body || item.content, 260))}</p>
        <div class="my-comment-actions">
          <button type="button" class="ghost-btn" data-my-asset-open="${escapeHtml(item.id)}">${iconButtonLabel('external-link', '打开文章')}</button>
          <button type="button" class="ghost-btn" data-my-asset-copy-content="${escapeHtml(item.id)}">${iconButtonLabel('file-text', '复制内容')}</button>
          <button type="button" class="ghost-btn" data-my-asset-copy="${escapeHtml(item.id)}">${iconButtonLabel('copy', '复制链接')}</button>
        </div>
      </article>`;
  }).join('');
}

function openMyCommentsModal(options = {}) {
  return getWorkspaceNavigation().go({ ...options, view: 'dashboard' });
}

async function loadMyComments({ push = true, tab = state.dashboardTab, navigation = null } = {}) {
  if (!state.me) {
    openAuth('login');
    return false;
  }
  const requestedTab = normalizeDashboardTab(tab);
  const owner = navigation;
  if (!owner || !owner.isCurrent()) return false;
  setDashboardTab(tab, { persist: true, push: false });
  document.title = dashboardTitleFor(state.dashboardTab);
  if (push) owner.push({ dashboard: true, tab: state.dashboardTab }, dashboardUrlFor(state.dashboardTab));
  else if (requestedTab !== state.dashboardTab || !dashboardPathMatches(state.dashboardTab)) {
    owner.replace({ dashboard: true, tab: state.dashboardTab }, dashboardUrlFor(state.dashboardTab));
  }
  if (isAdminDashboardTab(state.dashboardTab)) return true;
  renderProfileEditor();
  loadNotifications();
  renderMyAssetTabs();
  $('#my-comments-list').innerHTML = '<div class="my-comments-empty">正在读取我的资产…</div>';
  try {
    const [translationData, rewriteData, onepageData, annotationData, commentData, chatData] = await Promise.all([
      api('/api/me/translations?limit=100'),
      api('/api/me/rewrites?limit=100'),
      api('/api/me/onepages?limit=100'),
      api('/api/me/annotations?limit=100'),
      api('/api/me/comments?limit=100'),
      api('/api/me/chat-messages?limit=100'),
    ]);
    if (!owner.isCurrent()) return false;
    state.myTranslations = translationData.translations || [];
    state.myRewrites = rewriteData.rewrites || [];
    state.myOnepages = onepageData.onepages || [];
    state.myAnnotations = annotationData.annotations || [];
    state.myComments = commentData.comments || [];
    state.myChatMessages = chatData.messages || [];
    renderMyAssets();
    return true;
  } catch (err) {
    if (!owner.isCurrent()) return false;
    $('#my-comments-list').innerHTML = `<div class="my-comments-empty">读取失败：${escapeHtml(err.message)}</div>`;
    return false;
  }
}

function closeMyCommentsModal({ clearUrl = true } = {}) {
  const resumed = getWorkspaceNavigation().go({ view: 'reading', resume: true });
  if (clearUrl && /^\/(?:me|dashboard|admin)\/?$/.test(window.location.pathname)) {
    const url = state.activeEntry ? readerUrlFor(state.activeEntry, state.readerTab, state.readerFocus) : listUrlFor();
    history.pushState({}, '', url);
    document.title = state.activeEntry ? readerRouteTitle(state.activeEntry, state.readerFocus) : listRouteTitle();
  }
  return resumed;
}

function myAssetItemsForTab(type) {
  const items = type === 'translation'
    ? state.myTranslations || []
    : type === 'rewrite'
    ? state.myRewrites || []
    : type === 'onepage'
    ? state.myOnepages || []
    : type === 'annotations'
    ? state.myAnnotations || []
    : type === 'chat'
    ? state.myChatMessages || []
    : state.myComments || [];
  return sortAssetItems(items, state.myAssetSort);
}

function myAssetItemsForCurrentTab() {
  return myAssetItemsForTab(normalizeUserAssetTab(state.myAssetTab));
}

function userAssetDisplay(type, item) {
  if (type === 'likes') return { label: '点赞文章', body: item.summaryZh || item.summary || item.entry?.summaryZh || item.entry?.summary || '' };
  if (type === 'translation') return { label: '中文翻译', body: item.contentSnippet || item.summaryZh || '' };
  if (type === 'rewrite') return { label: '创作草稿', body: item.bodySnippet || '' };
  if (type === 'onepage') return { label: '速览', body: item.previewText || item.payload?.thesis?.text || '' };
  if (type === 'annotations') return { label: `划线 · ${ANNOTATION_SURFACE_LABELS[item.surface] || '原文'}`, body: `「${item.quoteSnippet || item.quote || ''}」\n${item.bodySnippet || item.body || ''}` };
  if (type === 'chat') return { label: item.role === 'assistant' ? '回答' : '提问', body: item.content || item.contentSnippet || '' };
  return commentDisplayParts(item.body || item.bodySnippet || '');
}

function translationAssetText(translation, item = {}) {
  const content = translation && Array.isArray(translation.content) ? translation.content : [];
  return [
    translation?.titleZh || item.titleZh || '',
    translation?.summaryZh || item.summaryZh || '',
    ...content.map(translationPairText).filter(Boolean),
  ].map(part => String(part || '').trim()).filter(Boolean).join('\n\n');
}

function assetContentText(type, item, fullAsset = null) {
  if (!item) return '';
  const assetType = normalizeUserAssetTab(type);
  if (assetType === 'translation') return translationAssetText(fullAsset || item, item);
  if (assetType === 'rewrite') return String((fullAsset && fullAsset.body) || item.body || item.bodySnippet || '').trim();
  if (assetType === 'onepage') return onepageText(fullAsset || item);
  if (assetType === 'annotations') {
    const quote = String(item.quote || item.quoteSnippet || '').trim();
    const body = String(item.body || item.bodySnippet || item.text || '').trim();
    return [quote ? `「${quote}」` : '', body].filter(Boolean).join('\n\n');
  }
  if (assetType === 'chat') {
    const label = item.role === 'assistant' ? '回答' : '提问';
    const content = String(item.content || item.contentSnippet || item.text || '').trim();
    return content ? `${label}：\n${content}` : '';
  }
  return String(item.body || item.bodySnippet || item.text || '').trim();
}

async function fullAiAssetForCopy(type, item) {
  const assetType = normalizeUserAssetTab(type);
  if (!item || !item.id || !['translation', 'rewrite', 'onepage'].includes(assetType)) return null;
  const entryId = item.entry?.id || item.entryId;
  if (!entryId) return null;
  const endpoint = assetType === 'translation' ? 'translation' : assetType === 'onepage' ? 'onepage' : 'rewrite';
  const queryKey = assetType === 'onepage' ? 'onepageId' : 'assetId';
  const data = await api(`/api/entry/${encodeURIComponent(entryId)}/${endpoint}?${queryKey}=${encodeURIComponent(item.id)}`);
  return data && data[endpoint] ? data[endpoint] : null;
}

async function copyAssetContent(type, item) {
  const assetType = normalizeUserAssetTab(type);
  if (!item) {
    toast('找不到这条资产');
    return;
  }
  try {
    const fullAsset = await fullAiAssetForCopy(assetType, item);
    const text = assetContentText(assetType, item, fullAsset);
    if (!text) {
      toast('这条资产没有可复制的内容');
      return;
    }
    copyText(text, `${userAssetLabel(assetType)}内容已复制`);
  } catch (err) {
    toast('复制内容失败: ' + err.message, 5000);
  }
}

async function openMyAsset(itemId) {
  const item = myAssetItemsForCurrentTab().find(asset => asset.id === itemId);
  const entryId = item && (item.entry?.id || item.entryId);
  if (!entryId) {
    toast('找不到这条资产对应的文章');
    return;
  }
  const type = normalizeUserAssetTab(state.myAssetTab);
  const opening = openEntryById(entryId, {
    ...assetOpenOptions(type, item.id),
    updateUrl: true,
    replaceUrl: false,
  });
  const owner = getWorkspaceNavigation().current();
  const ok = await opening;
  if (owner.isCurrent() && !ok) toast('找不到这篇文章');
}

function copyMyAssetLink(itemId) {
  const item = myAssetItemsForCurrentTab().find(asset => asset.id === itemId);
  const url = myAssetUrl(state.myAssetTab, item);
  if (!url) {
    toast('找不到这条资产链接');
    return;
  }
  copyText(url, `${userAssetLabel(normalizeUserAssetTab(state.myAssetTab))}链接已复制`);
}

function copyMyAssetContent(itemId) {
  const item = myAssetItemsForCurrentTab().find(asset => asset.id === itemId);
  copyAssetContent(state.myAssetTab, item);
}

function copyMyPublicProfileLink() {
  const url = myPublicProfileUrl();
  if (!url) {
    toast('还没有可复制的公开资产页');
    return;
  }
  copyText(url, '我的公开资产页已复制');
}

function copyMyPublicRssLink() {
  const url = myPublicRssUrl();
  if (!url) {
    toast('还没有可复制的公开资产 RSS');
    return;
  }
  copyText(url, '我的公开资产 RSS 已复制');
}

function contributorAssetItemsForCurrentTab() {
  const type = normalizeUserAssetTab(state.contributor.tab);
  const items = type === 'translation'
    ? state.contributor.translations || []
    : type === 'rewrite'
    ? state.contributor.rewrites || []
    : type === 'onepage'
    ? state.contributor.onepages || []
    : type === 'annotations'
    ? state.contributor.annotations || []
    : type === 'chat'
    ? state.contributor.messages || []
    : type === 'likes'
    ? state.contributor.likedEntries || []
    : state.contributor.comments || [];
  return sortContributorAssets(items, state.contributor.sort);
}

function renderContributorTabs() {
  const translationCount = (state.contributor.translations || []).length;
  const rewriteCount = (state.contributor.rewrites || []).length;
  const onepageCount = (state.contributor.onepages || []).length;
  const annotationCount = (state.contributor.annotations || []).length;
  const commentCount = (state.contributor.comments || []).length;
  const chatCount = (state.contributor.messages || []).length;
  const likesCount = (state.contributor.likedEntries || []).length;
  $('#contributor-translation-count').textContent = translationCount;
  $('#contributor-rewrite-count').textContent = rewriteCount;
  $('#contributor-onepage-count').textContent = onepageCount;
  $('#contributor-annotations-count').textContent = annotationCount;
  $('#contributor-comments-count').textContent = commentCount;
  $('#contributor-chat-count').textContent = chatCount;
  $('#contributor-likes-count').textContent = likesCount;
  $$('#contributor-page [data-contributor-tab]').forEach(btn => {
    const active = btn.dataset.contributorTab === state.contributor.tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $$('#contributor-page [data-contributor-asset-sort]').forEach(btn => {
    const active = normalizeContributorAssetSort(btn.dataset.contributorAssetSort) === state.contributor.sort;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function assetItemTime(item) {
  return Math.max(Number(item && item.publishedAt) || 0, Number(item && item.updatedAt) || 0, Number(item && item.createdAt) || 0, Number(item && item.at) || 0);
}

function sortContributorAssets(items, sort = 'latest') {
  return sortAssetItems(items, sort);
}

function sortAssetItems(items, sort = 'latest') {
  const assetSort = normalizeAssetSort(sort);
  return [...(items || [])].sort((a, b) => {
    if (assetSort === 'helpful') {
      const helpfulDelta = Number(b && b.helpfulCount || 0) - Number(a && a.helpfulCount || 0);
      if (helpfulDelta) return helpfulDelta;
    }
    return assetItemTime(b) - assetItemTime(a);
  });
}

function syncContributorUrl({ replace = true } = {}) {
  const id = state.contributor.id || (state.contributor.profile && state.contributor.profile.id);
  if (!id || !window.location.pathname.startsWith('/contributors/')) return;
  const url = contributorUrlFor(id, { sort: state.contributor.sort, tab: state.contributor.tab });
  const method = replace ? 'replaceState' : 'pushState';
  history[method]({ contributorId: id }, '', url);
}

function contributorPageTitle() {
  const profile = state.contributor.profile;
  if (!profile) return '贡献主页 · Namoo Reader';
  const sortPrefix = state.contributor.sort === 'helpful' ? '有用 · ' : '';
  const tab = normalizeUserAssetTab(state.contributor.tab);
  const label = tab === 'translation' ? '公开资产' : userAssetLabel(tab);
  return `${sortPrefix}${profile.displayName} 的${label} · Namoo Reader`;
}

function renderContributorProfile() {
  const profile = state.contributor.profile;
  const box = $('#contributor-profile');
  if (!box) return;
  if (!profile) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const links = normalizeProfileLinks(profile.links || []);
  box.classList.remove('hidden');
  box.innerHTML = `
    ${avatarHtml(profile, 'contributor-profile-avatar')}
      <div class="contributor-profile-body">
        <div class="contributor-profile-stats">
        ${Number(profile.followerCount) || 0} 关注者 · ${Number(profile.followingCount) || 0} 正在关注 · ${Number(profile.helpfulCount) || 0} 有用反馈 · ${(state.contributor.likedEntries || []).length} 篇点赞
      </div>
      ${profile.bio ? `<div class="contributor-profile-bio">${escapeHtml(profile.bio)}</div>` : ''}
      ${links.length ? `<div class="contributor-profile-links">${links.map(link => `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener">${escapeHtml(link.title || compactUrlLabel(link.url))}</a>`).join('')}</div>` : ''}
    </div>
  `;
  const follow = $('#contributor-follow');
  if (follow) {
    const isSelf = Boolean(state.me && state.me.id === profile.id);
    follow.classList.toggle('hidden', !state.me || isSelf);
    follow.textContent = profile.followedByMe ? '已关注' : '关注';
    follow.classList.toggle('active', Boolean(profile.followedByMe));
    follow.setAttribute('aria-pressed', profile.followedByMe ? 'true' : 'false');
  }
}

function renderContributorAssets() {
  const list = $('#contributor-list');
  if (!list) return;
  const profile = state.contributor.profile;
  const rssLink = $('#contributor-rss-link');
  const rssUrl = profile ? contributorFeedUrlFor(profile.id).href : '';
  const helpfulCount = Number(profile && profile.helpfulCount) || 0;
  const helpfulAssets = Number(profile && profile.helpfulAssets) || 0;
  $('#contributor-title').textContent = profile ? `${profile.displayName} 的贡献主页` : '贡献主页';
  $('#contributor-subtitle').textContent = profile
    ? `公开沉淀的翻译、创作草稿、速览、划线点评、点评、文章对话和点赞文章。${helpfulCount ? `获得 ${helpfulCount} 次有用反馈，覆盖 ${helpfulAssets} 条资产。` : ''}`
    : '正在读取公开资产…';
  renderContributorProfile();
  if (rssLink) {
    rssLink.classList.toggle('hidden', !rssUrl);
    rssLink.href = rssUrl || '#';
  }
  renderContributorTabs();
  if (state.contributor.loading) {
    list.innerHTML = '<div class="my-comments-empty">正在读取贡献主页…</div>';
    return;
  }
  const type = normalizeUserAssetTab(state.contributor.tab);
  const items = contributorAssetItemsForCurrentTab();
  if (!items.length) {
    list.innerHTML = `<div class="my-comments-empty">还没有公开${escapeHtml(userAssetLabel(type))}</div>`;
    return;
  }
  list.innerHTML = items.map(item => {
    const entry = item.entry || {};
    const display = userAssetDisplay(type, item);
    const title = type === 'likes'
      ? (item.titleZh || entry.titleZh || item.title || entry.title || '未命名文章')
      : type === 'translation'
      ? (item.titleZh || entry.titleZh || entry.title || '未命名文章')
      : type === 'rewrite'
        ? (item.title || entry.titleZh || entry.title || '未命名文章')
        : type === 'onepage'
          ? (item.title || entry.titleZh || entry.title || '未命名文章')
        : (entry.titleZh || entry.title || '未命名文章');
    const meta = type === 'likes' ? [
      sourceName(entry.sourceId || item.sourceId),
      Number(item.stats?.likeCount || 0) ? `赞 ${Number(item.stats.likeCount)}` : '',
      Number(item.stats?.dislikeCount || 0) ? `负反馈 ${Number(item.stats.dislikeCount)}` : '',
      Number(item.stats?.viewCount || 0) ? `阅 ${Number(item.stats.viewCount)}` : '',
      `点赞 ${formatAssetTime(item.updatedAt || item.createdAt)}`,
    ].filter(Boolean).join(' · ') : type === 'chat' ? [
      sourceName(entry.sourceId),
      item.author,
      item.model,
      Number(item.helpfulCount || 0) ? `有用 ${Number(item.helpfulCount)}` : '',
      formatAssetTime(item.createdAt),
    ].filter(Boolean).join(' · ') : type === 'annotations' ? [
      sourceName(entry.sourceId),
      ANNOTATION_SURFACE_LABELS[item.surface] || '原文',
      Number(item.replyCount || 0) ? `回复 ${Number(item.replyCount)}` : '',
      Number(item.helpfulCount || 0) ? `有用 ${Number(item.helpfulCount)}` : '',
      Number(item.updatedAt || 0) > Number(item.createdAt || 0)
        ? `更新 ${formatAssetTime(item.updatedAt)}`
        : formatAssetTime(item.createdAt),
    ].filter(Boolean).join(' · ') : type === 'comments' ? [
      sourceName(entry.sourceId),
      Number(item.updatedAt || 0) > Number(item.createdAt || 0)
        ? `编辑 ${formatAssetTime(item.updatedAt)}`
        : formatAssetTime(item.createdAt),
      Number(item.helpfulCount || 0) ? `有用 ${Number(item.helpfulCount)}` : '',
    ].filter(Boolean).join(' · ') : [
      sourceName(entry.sourceId),
      item.author,
      item.model,
      Number(item.helpfulCount || 0) ? `有用 ${Number(item.helpfulCount)}` : '',
      Number(item.updatedAt || 0) > Number(item.createdAt || 0)
        ? formatAssetTime(item.updatedAt)
        : formatAssetTime(item.createdAt),
    ].filter(Boolean).join(' · ');
    return `
      <article class="my-comment-item">
        <div class="my-comment-head">
          <div class="my-comment-title">
            ${display.label ? `<span class="comment-kind">${escapeHtml(display.label)}</span>` : ''}
            <strong>${escapeHtml(title)}</strong>
          </div>
          <span class="my-comment-meta">${escapeHtml(meta)}</span>
        </div>
        <p class="my-comment-body">${escapeHtml(plainSnippet(display.body || item.bodySnippet || item.contentSnippet || item.body || item.content, 260))}</p>
        <div class="my-comment-actions">
          <button type="button" class="ghost-btn" data-contributor-asset-open="${escapeHtml(item.id)}">${iconButtonLabel('external-link', '打开文章')}</button>
          ${type === 'likes' ? '' : `<button type="button" class="ghost-btn" data-contributor-asset-copy-content="${escapeHtml(item.id)}">${iconButtonLabel('file-text', '复制内容')}</button>`}
          <button type="button" class="ghost-btn" data-contributor-asset-copy="${escapeHtml(item.id)}">${iconButtonLabel('copy', '复制链接')}</button>
        </div>
      </article>`;
  }).join('');
}

function openContributor(contributorId, options = {}) {
  if (!String(contributorId || '').trim()) return false;
  return getWorkspaceNavigation().go({ ...options, view: 'contributor', contributorId });
}

async function loadContributor(contributorId, { push = true, sort = state.contributor.sort, tab = state.contributor.tab, navigation = null } = {}) {
  const id = String(contributorId || '').trim();
  if (!id) return;
  const owner = navigation;
  if (!owner || !owner.isCurrent()) return false;
  const contributorAssetSort = normalizeContributorAssetSort(sort);
  const contributorAssetTab = normalizeUserAssetTab(tab);
  state.contributor = { id, profile: null, translations: [], rewrites: [], onepages: [], annotations: [], comments: [], messages: [], likedEntries: [], tab: contributorAssetTab, sort: contributorAssetSort, loading: true };
  renderContributorAssets();
  try {
    const data = await api(`/api/contributors/${encodeURIComponent(id)}?limit=100`);
    if (!owner.isCurrent()) return false;
    state.contributor = {
      id,
      profile: data.contributor || null,
      translations: data.translations || [],
      rewrites: data.rewrites || [],
      onepages: data.onepages || [],
      annotations: data.annotations || [],
      comments: data.comments || [],
      messages: data.messages || [],
      likedEntries: data.likedEntries || [],
      tab: contributorAssetTab,
      sort: contributorAssetSort,
      loading: false,
    };
    renderContributorAssets();
    document.title = contributorPageTitle();
    if (push) owner.push({ contributorId: id }, contributorUrlFor(id, { sort: state.contributor.sort, tab: state.contributor.tab }));
  } catch (err) {
    if (!owner.isCurrent()) return false;
    state.contributor.loading = false;
    $('#contributor-list').innerHTML = `<div class="my-comments-empty">读取失败：${escapeHtml(err.message)}</div>`;
    toast('读取贡献主页失败: ' + err.message, 5000);
  }
}

async function toggleContributorFollow() {
  const profile = state.contributor.profile;
  if (!profile || !state.me || state.me.id === profile.id) return;
  const next = !profile.followedByMe;
  const btn = $('#contributor-follow');
  if (btn) btn.disabled = true;
  try {
    const data = await api(`/api/contributors/${encodeURIComponent(profile.id)}/follow`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ follow: next }),
    });
    if (data.contributor) {
      state.contributor.profile = { ...state.contributor.profile, ...data.contributor };
      renderContributorAssets();
    }
    toast(next ? '已关注' : '已取消关注');
  } catch (err) {
    toast('关注失败: ' + err.message, 5000);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function closeContributorModal({ clearUrl = true } = {}) {
  const resumed = getWorkspaceNavigation().go({ view: 'reading', resume: true });
  if (clearUrl && window.location.pathname.startsWith('/contributors/')) {
    const url = state.activeEntry ? readerUrlFor(state.activeEntry, state.readerTab, state.readerFocus) : listUrlFor();
    history.pushState({}, '', url);
    document.title = state.activeEntry ? readerRouteTitle() : listRouteTitle();
  }
  return resumed;
}

async function openContributorAsset(itemId) {
  const item = contributorAssetItemsForCurrentTab().find(asset => asset.id === itemId);
  const entryId = item && (item.entry?.id || item.entryId);
  if (!entryId) {
    toast('找不到这条资产对应的文章');
    return;
  }
  const type = normalizeUserAssetTab(state.contributor.tab);
  const opening = openEntryById(entryId, {
    ...assetOpenOptions(type, item.id),
    updateUrl: true,
    replaceUrl: false,
  });
  const owner = getWorkspaceNavigation().current();
  const ok = await opening;
  if (owner.isCurrent() && !ok) toast('找不到这篇文章');
}

function copyContributorAssetLink(itemId) {
  const item = contributorAssetItemsForCurrentTab().find(asset => asset.id === itemId);
  const url = myAssetUrl(state.contributor.tab, item);
  if (!url) {
    toast('找不到这条资产链接');
    return;
  }
  copyText(url, `${userAssetLabel(normalizeUserAssetTab(state.contributor.tab))}链接已复制`);
}

function copyContributorAssetContent(itemId) {
  const item = contributorAssetItemsForCurrentTab().find(asset => asset.id === itemId);
  copyAssetContent(state.contributor.tab, item);
}

function entryAssetPreviewForCopy(entry, type, itemId = '') {
  const assetType = normalizeUserAssetTab(type);
  const assets = entry && entry.assets ? entry.assets : {};
  const id = String(itemId || '').trim();
  const items = assets.items && Array.isArray(assets.items[assetType]) ? assets.items[assetType] : [];
  const preview = (id && items.find(item => item && item.id === id))
    || (id && assets.previews && assets.previews[assetType] && assets.previews[assetType].id === id ? assets.previews[assetType] : null)
    || (assets.previews && assets.previews[assetType])
    || (assets.preview && assets.preview.type === assetType ? assets.preview : null);
  if (!preview) return null;
  return {
    ...preview,
    id: preview.id || id,
    entryId: entry && entry.id,
    entry,
  };
}

function autosizeCommentEditInput(input) {
  if (!input) return;
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 260)}px`;
}

function editComment(commentId) {
  const owner = getWorkspaceNavigation().current();
  const comment = (state.comments || []).find(item => item.id === commentId);
  if (!comment || !comment.canEdit) {
    toast('没有权限编辑这条点评');
    return;
  }
  state.editingCommentId = commentId;
  renderComments();
  requestAnimationFrame(() => {
    if (!owner.isCurrent()) return;
    const input = document.querySelector(`[data-comment-edit-input="${CSS.escape(commentId)}"]`);
    if (!input) return;
    autosizeCommentEditInput(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
}

function cancelEditComment(commentId) {
  if (state.editingCommentId !== commentId) return;
  state.editingCommentId = '';
  renderComments();
}

async function saveCommentEdit(commentId) {
  const entry = state.activeEntry;
  const input = document.querySelector(`[data-comment-edit-input="${CSS.escape(commentId)}"]`);
  const body = input ? input.value.trim() : '';
  if (!entry || !commentId) return;
  if (!body) {
    toast('点评不能为空');
    return;
  }
  const btn = document.querySelector(`[data-comment-save="${CSS.escape(commentId)}"]`);
  if (btn) btn.disabled = true;
  try {
    const data = await api(`/api/entry/${entry.id}/comments/${encodeURIComponent(commentId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    if (state.activeEntry?.id !== entry.id) return;
    state.comments = data.comments || [];
    state.editingCommentId = '';
    updateEntryAssets(entry.id, { comments: state.comments.length });
    renderComments();
    renderList();
    toast('点评已更新');
  } catch (err) {
    toast('更新点评失败: ' + err.message, 5000);
    if (btn) btn.disabled = false;
  }
}

async function toggleCommentHelpful(commentId) {
  const entry = state.activeEntry;
  const comment = (state.comments || []).find(item => item.id === commentId);
  if (!entry || !commentId || !comment) return;
  if (!state.me) {
    openAuth('login');
    toast('登录后可以标记有用');
    return;
  }
  const nextHelpful = !comment.helpfulByMe;
  try {
    const data = await api(`/api/entry/${entry.id}/comments/${encodeURIComponent(commentId)}/helpful`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ helpful: nextHelpful }),
    });
    if (state.activeEntry?.id !== entry.id) return;
    state.comments = data.comments || [];
    renderComments();
    renderReaderAssetSummary();
    toast(nextHelpful ? '已标记有用' : '已取消有用标记');
  } catch (err) {
    toast('反馈失败: ' + err.message, 5000);
  }
}

async function deleteComment(commentId) {
  const entry = state.activeEntry;
  if (!entry || !commentId) return;
  const ok = await showConfirmDialog({
    title: '撤回点评',
    message: '撤回后，公开资产页和 RSS 中也会移除这条点评。',
    confirmText: '撤回',
    danger: true,
  });
  if (!ok) return;
  try {
    const data = await api(`/api/entry/${entry.id}/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' });
    if (state.activeEntry?.id !== entry.id) return;
    state.comments = data.comments || [];
    updateEntryAssets(entry.id, { comments: state.comments.length });
    renderComments();
    renderList();
    toast('点评已撤回');
  } catch (err) {
    toast('撤回点评失败: ' + err.message, 5000);
  }
}

function highlightCommentFromRoute() {
  const commentId = state.pendingCommentId;
  if (!commentId) return;
  const target = document.getElementById(`comment-${commentId}`);
  if (!target) return;
  state.pendingCommentId = '';
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.add('comment-target');
  setTimeout(() => target.classList.remove('comment-target'), 2400);
}

function autosizeCommentInput() {
  const input = $('#comment-input');
  if (!input) return;
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
}

function insertCommentTemplate(type) {
  const prefix = COMMENT_TEMPLATES[type];
  const input = $('#comment-input');
  if (!prefix || !input) return;
  const value = input.value;
  const start = input.selectionStart ?? value.length;
  const end = input.selectionEnd ?? value.length;
  const selected = value.slice(start, end);
  const before = value.slice(0, start);
  const after = value.slice(end);
  const leading = before && !before.endsWith('\n') ? '\n' : '';
  const insert = `${leading}${prefix}${selected ? selected : ' '}`;
  input.value = `${before}${insert}${after}`;
  const nextCursor = before.length + insert.length;
  input.focus();
  input.setSelectionRange(nextCursor, nextCursor);
  autosizeCommentInput();
}

async function loadComments(entry) {
  const owner = getWorkspaceNavigation().current();
  state.comments = [];
  state.editingCommentId = '';
  renderComments();
  try {
    const data = await api(`/api/entry/${entry.id}/comments`);
    if (!owner.isCurrent()) return false;
    if (state.activeEntry?.id !== entry.id) return;
    state.comments = data.comments || [];
    updateEntryAssets(entry.id, { comments: state.comments.length });
    renderComments();
  } catch {
    if (!owner.isCurrent()) return false;
    renderComments();
  }
}

async function submitComment() {
  const entry = state.activeEntry;
  const body = $('#comment-input').value.trim();
  if (!entry || !body) return;
  if (!requireAuth('login')) return;
  $('#comment-send').disabled = true;
  try {
    const data = await api(`/api/entry/${entry.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    state.comments = data.comments || [];
    $('#comment-input').value = '';
    autosizeCommentInput();
    updateEntryAssets(entry.id, { comments: state.comments.length });
    renderComments();
    toast('点评已发布');
  } catch (err) {
    toast('点评失败: ' + err.message, 5000);
  } finally {
    $('#comment-send').disabled = false;
  }
}

function renderAgentMessages(extraPending = false, { preserveScroll = false } = {}) {
  const el = $('#agent-messages');
  if (!el) return;
  renderAgentContextStrip();
  const thread = state.agentMessages || [];
  const hadPendingChatMessage = Boolean(state.pendingChatMessageId);
  const previousScrollTop = el.scrollTop;
  el.innerHTML = '';
  if (!state.activeEntry) {
    el.innerHTML = agentEmptyHtml('no-entry');
    return;
  }
  if (!thread.length && !extraPending) {
    el.innerHTML = agentEmptyHtml();
    return;
  }

  const frag = document.createDocumentFragment();
  const messages = extraPending ? [...thread, { role: 'assistant', content: '思考中…', pending: true }] : thread;
  for (const message of messages) {
    const row = document.createElement('div');
    row.className = `agent-msg ${message.role}${message.pending ? ' pending' : ''}`;
    if (message.id) row.id = `chat-${message.id}`;
    const head = document.createElement('div');
    head.className = 'agent-msg-head';
    const role = document.createElement('div');
    role.className = 'agent-msg-role';
    const metaText = agentMessageMeta(message);
    if (message.contributorId && message.role === 'user') {
      const author = message.author || message.contributorName || '读者';
      const authorBtn = document.createElement('button');
      authorBtn.type = 'button';
      authorBtn.className = 'contributor-inline agent-contributor-link';
      authorBtn.textContent = message.contributorName || author;
      authorBtn.onclick = () => openContributor(message.contributorId);
      role.appendChild(authorBtn);
      const rest = metaText.startsWith(author) ? metaText.slice(author.length) : '';
      role.appendChild(document.createTextNode(rest));
    } else {
      role.textContent = metaText;
    }
    role.title = metaText;
    head.appendChild(role);
    const footer = document.createElement('div');
    footer.className = 'agent-msg-footer';
    if (!message.pending) {
      const actions = document.createElement('div');
      actions.className = 'agent-msg-actions';
      if (message.id) {
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'agent-msg-action agent-msg-link';
        link.title = '复制这条对话链接';
        link.setAttribute('aria-label', '复制这条对话链接');
        setElementIcon(link, 'hash');
        link.onclick = () => copyAgentMessageLink(message.id);
        actions.appendChild(link);
      }
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'agent-msg-action agent-msg-copy';
      copy.title = '复制这条消息';
      copy.setAttribute('aria-label', '复制这条消息');
      setElementIcon(copy, 'copy');
      copy.onclick = () => copyText(message.content, '消息已复制');
      actions.appendChild(copy);
      const draft = document.createElement('button');
      draft.type = 'button';
      draft.className = 'agent-msg-action agent-msg-draft';
      draft.title = '放入人工点评';
      draft.setAttribute('aria-label', '放入人工点评');
      setElementIcon(draft, 'message-circle-plus');
      draft.onclick = () => draftCommentFromAgentMessage(message);
      actions.appendChild(draft);
      if (message.canDelete && message.id) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'agent-msg-action agent-msg-action-danger';
        del.title = '撤回这条对话';
        del.setAttribute('aria-label', '撤回这条对话');
        setElementIcon(del, 'trash-2');
        del.onclick = () => deleteAgentMessage(message.id);
        actions.appendChild(del);
      }
      if (actions.childElementCount) footer.appendChild(actions);
    }
    const body = document.createElement('div');
    body.className = 'agent-msg-body';
    body.innerHTML = renderMarkdownLite(message.content);
    row.appendChild(head);
    row.appendChild(body);
    if (!message.pending && message.id) {
      const feedback = document.createElement('div');
      feedback.className = 'agent-msg-feedback';
      const helpfulCount = Number(message.helpfulCount || 0);
      const helpful = document.createElement('button');
      helpful.type = 'button';
      helpful.className = `agent-msg-helpful${message.helpfulByMe ? ' active' : ''}`;
      helpful.setAttribute('aria-pressed', message.helpfulByMe ? 'true' : 'false');
      helpful.title = message.helpfulByMe ? '取消有用标记' : '标记这条对话有用';
      helpful.textContent = `有用${helpfulCount ? ` ${helpfulCount}` : ''}`;
      helpful.onclick = () => toggleAgentHelpful(message.id);
      feedback.appendChild(helpful);
      footer.appendChild(feedback);
    }
    if (footer.childElementCount) row.appendChild(footer);
    frag.appendChild(row);
  }
  el.appendChild(frag);
  if (hadPendingChatMessage) {
    if (highlightAgentMessageFromRoute()) state.pendingAssetJump = null;
  } else if (preserveScroll) {
    el.scrollTop = previousScrollTop;
  } else {
    el.scrollTop = el.scrollHeight;
  }
  renderReaderAssetSummary();
  settlePendingAssetJump('chat');
}

function agentMessageMeta(message) {
  const author = message.author || (message.role === 'user' ? '读者' : 'AI');
  const parts = [author];
  if (message.role === 'assistant' && message.model) parts.push(message.model);
  const time = formatAssetTime(message.createdAt);
  if (time) parts.push(time);
  return parts.join(' · ');
}

function copyAgentMessageLink(messageId) {
  const url = chatMessageUrl(messageId);
  if (!url) {
    toast('找不到这条对话链接');
    return;
  }
  copyText(url, '对话链接已复制');
}

function draftCommentFromAgentMessage(message) {
  if (!state.activeEntry || !message || !String(message.content || '').trim()) return;
  if (!state.me) {
    openAuth('login');
    toast('登录后可放入点评草稿');
    return;
  }
  const input = $('#comment-input');
  if (!input) return;
  const content = String(message.content || '').trim();
  const prefix = message.role === 'user' ? '疑问：' : '观点：';
  const draft = `${prefix}${content.length > 1600 ? `${content.slice(0, 1599).trim()}…` : content}`;
  const current = input.value.trim();
  input.value = current ? `${current}\n\n${draft}` : draft;
  if (input.value.length > 5000) input.value = input.value.slice(0, 4999).trimEnd();
  state.readerFocus = 'comments';
  scrollReaderTarget('#comment-input', { behavior: 'auto', offset: 120 });
  setTimeout(() => {
    input.focus({ preventScroll: true });
    input.selectionStart = input.selectionEnd = input.value.length;
    autosizeCommentInput();
    scrollReaderTarget('#comment-input', { behavior: 'auto', offset: 120 });
  }, 180);
  toast('已放入点评草稿，可编辑后发布');
}

function chatHelpfulAssetPatch(messages, entry = state.activeEntry) {
  const assets = mergeAssets(entry);
  const chatHelpfulCount = (messages || []).reduce((sum, message) => sum + (Number(message.helpfulCount) || 0), 0);
  const helpfulChats = (messages || []).filter(message => Number(message.helpfulCount || 0) > 0).length;
  const commentHelpfulCount = Number(assets.commentHelpfulCount ?? (Number(assets.helpfulCount || 0) - Number(assets.chatHelpfulCount || 0))) || 0;
  const annotationHelpfulCount = Number(assets.annotationHelpfulCount) || 0;
  return {
    chatMessages: (messages || []).filter(message => message && message.id).length,
    chatHelpfulCount,
    helpfulChats,
    helpfulCount: Math.max(0, commentHelpfulCount) + annotationHelpfulCount + chatHelpfulCount,
  };
}

async function toggleAgentHelpful(messageId) {
  const entry = state.activeEntry;
  const message = (state.agentMessages || []).find(item => item.id === messageId);
  if (!entry || !message) return;
  if (!requireAuth('login')) return;
  const nextHelpful = !message.helpfulByMe;
  try {
    const data = await api(`/api/entry/${entry.id}/chat/${encodeURIComponent(messageId)}/helpful`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ helpful: nextHelpful }),
    });
    if (state.activeEntry?.id !== entry.id) return;
    state.agentMessages = data.messages || state.agentMessages || [];
    updateEntryAssets(entry.id, chatHelpfulAssetPatch(state.agentMessages, state.activeEntry), { rerenderList: false });
    renderAgentMessages(false, { preserveScroll: true });
    renderList();
    toast(nextHelpful ? '已标记有用' : '已取消有用标记');
  } catch (err) {
    toast('反馈失败: ' + err.message, 5000);
  }
}

async function deleteAgentMessage(messageId) {
  const entry = state.activeEntry;
  if (!entry || !messageId) return;
  const ok = await showConfirmDialog({
    title: '撤回对话',
    message: '撤回后，公开资产页和 RSS 中也会移除这条对话。',
    confirmText: '撤回',
    danger: true,
  });
  if (!ok) return;
  try {
    const data = await api(`/api/entry/${entry.id}/chat/${encodeURIComponent(messageId)}`, { method: 'DELETE' });
    if (state.activeEntry?.id !== entry.id) return;
    state.agentMessages = data.messages || [];
    updateEntryAssets(entry.id, { chatMessages: state.agentMessages.length });
    renderAgentMessages();
    renderList();
    toast('对话已撤回');
  } catch (err) {
    toast('撤回对话失败: ' + err.message, 5000);
  } finally {
    updateAgentControls();
  }
}

function highlightAgentMessageFromRoute() {
  const messageId = state.pendingChatMessageId;
  if (!messageId) return false;
  const target = document.getElementById(`chat-${messageId}`);
  if (!target) return false;
  state.pendingChatMessageId = '';
  state.agentSessionExpanded = true;
  setAgentCollapsed(false, { persist: false });
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.add('agent-msg-target');
  setTimeout(() => target.classList.remove('agent-msg-target'), 2400);
  return true;
}

function copyAgentThread() {
  const messages = (state.agentMessages || []).filter(message => message && message.content);
  if (!messages.length) {
    toast('当前文章还没有对话');
    return;
  }
  const text = messages.map(message => {
    const role = message.role === 'user' ? (message.author || '读者') : (message.author || 'AI');
    return `${role}:\n${message.content}`;
  }).join('\n\n---\n\n');
  copyText(text, '当前对话已复制');
}

function updateAgentControls() {
  const hasEntry = Boolean(state.activeEntry);
  const hasUser = Boolean(state.me);
  const hasKey = hasUsableAiConfig(aiConfigForPurpose('agent'));
  const input = $('#agent-input');
  const send = $('#agent-send');
  const panel = $('#agent-side-panel');
  if (!input || !send) return;
  if (!hasEntry) input.placeholder = '问当前文章…';
  else if (!hasUser) input.placeholder = '登录后围绕当前文章对话';
  else if (!hasKey) input.placeholder = '填写 API Key 后提问';
  else input.placeholder = '问当前文章…';
  input.disabled = !hasEntry || !hasUser || !hasKey || state.agentBusy;
  send.disabled = !hasEntry || !hasUser || !hasKey || state.agentBusy || !input.value.trim();
  setElementIcon(send, state.agentBusy ? 'loader-circle' : 'send', {
    className: state.agentBusy ? 'app-icon app-icon-spin' : 'app-icon',
  });
  send.title = state.agentBusy ? '正在生成' : '发送';
  send.setAttribute('aria-label', state.agentBusy ? '正在生成' : '发送');
  if (panel) panel.classList.toggle('agent-busy', Boolean(state.agentBusy));
  $$('.agent-prompt').forEach(btn => { btn.disabled = !hasEntry || !hasUser || !hasKey || state.agentBusy; });
  const copyThread = $('#agent-copy-thread');
  if (copyThread) copyThread.disabled = !hasEntry || !(state.agentMessages || []).length;
  renderAiStatus();
}

function renderAgent() {
  renderAgentPrompts();
  const title = $('#agent-title');
  if (!state.activeEntry) {
    if (title) title.textContent = '未选择文章';
    $('#agent-input').value = '';
  } else {
    if (title) title.textContent = state.activeEntry.titleZh || state.activeEntry.title || '无标题';
  }
  renderAgentContextStrip();
  renderAgentInlineContext();
  renderAgentMessages();
  updateAgentControls();
}

async function loadAgentMessages(entry) {
  const owner = getWorkspaceNavigation().current();
  state.agentMessages = [];
  renderAgent();
  try {
    const data = await api(`/api/entry/${entry.id}/chat`);
    if (!owner.isCurrent()) return false;
    if (state.activeEntry?.id !== entry.id) return;
    state.agentMessages = data.messages || [];
    updateEntryAssets(entry.id, { chatMessages: state.agentMessages.length });
    renderAgent();
  } catch {
    if (!owner.isCurrent()) return false;
    renderAgent();
  }
}

async function sendAgentMessage(text) {
  const entry = state.activeEntry;
  const content = String(text || '').trim();
  if (!entry || !content || state.agentBusy) return;
  if (!requireAuth('login')) return;
  const agentConfig = aiConfigForPurpose('agent');
  if (!hasUsableAiConfig(agentConfig)) {
    openAiConfigModal('agent', 'agent', content);
    toast('请先保存一个可用的 AI 配置');
    return;
  }

  const outboundContent = withAgentContext(content);
  state.agentMessages.push({ role: 'user', author: state.me.displayName, content: outboundContent, createdAt: Date.now() });
  $('#agent-input').value = '';
  state.agentBusy = true;
  renderAgentMessages(true);
  updateAgentControls();

  try {
    const data = await api(`/api/entry/${entry.id}/chat`, {
      method: 'POST',
      aiConfig: agentConfig,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: outboundContent }] }),
    });
    if (state.activeEntry?.id === entry.id) {
      state.agentMessages = [...state.agentMessages.filter(m => !m.pending), data.assistantMessage || { role: 'assistant', author: 'DeepSeek', content: data.answer }];
      await loadAgentMessages(entry);
    }
  } catch (err) {
    state.agentMessages.push({ role: 'assistant', author: '系统', content: `对话失败：${err.message}` });
    if (state.activeEntry?.id === entry.id) renderAgentMessages();
  } finally {
    state.agentBusy = false;
    updateAgentControls();
  }
}

function safeHttpHref(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function renderReaderAudioHtml(entry, source) {
  if (!entry) return '';
  const episodeUrl = safeHttpHref(entry.link);
  const audioUrl = safeHttpHref(entry.audio && entry.audio.url);
  if (!audioUrl) {
    if (source && source.category === 'podcast' && !/youtube-podcast-player/.test(String(entry.content || ''))) {
      const linkHtml = episodeUrl
        ? `<a href="${escapeHtml(episodeUrl)}" target="_blank" rel="noopener noreferrer nofollow">前往原页面查看</a>`
        : '';
      return `<div class="reader-audio-unavailable" role="status">该单集未提供可用音频地址，无法在站内播放。${linkHtml}</div>`;
    }
    return '';
  }
  const showName = String(source && source.name || '').trim();
  const showUrl = safeHttpHref(source && source.siteUrl);
  const creator = String(entry.author || '').trim();
  let audioHost = '';
  try { audioHost = new URL(audioUrl).hostname.toLowerCase(); } catch { audioHost = ''; }
  const isWavpub = Boolean(
    (source && source.license && /wavpub/i.test(String(source.license.name || '') + String(source.license.url || '')))
    || /(?:^|\.)wavpub\.com$/i.test(audioHost),
  );
  const licenseUrl = safeHttpHref(source && source.license && source.license.url)
    || (isWavpub ? 'https://wav.pub/copyright/podcast-license-v2' : '');
  const licenseName = String(source && source.license && source.license.name || '').trim()
    || (isWavpub ? 'WavPub License v2' : '');

  const metaItems = [];
  if (showName) {
    metaItems.push(showUrl
      ? `<span>节目：<a href="${escapeHtml(showUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(showName)}</a></span>`
      : `<span>节目：${escapeHtml(showName)}</span>`);
  }
  if (creator) {
    metaItems.push(`<span>创作者：${escapeHtml(creator)}</span>`);
  }
  if (episodeUrl) {
    metaItems.push(`<span>来源：<a href="${escapeHtml(episodeUrl)}" target="_blank" rel="noopener noreferrer nofollow">单集原文页</a></span>`);
  }
  if (licenseUrl && licenseName) {
    metaItems.push(`<span>授权：<a href="${escapeHtml(licenseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(licenseName)}</a></span>`);
  }
  const hasYouTubeNote = /youtube-podcast-transcript-note/.test(String(entry.content || ''));
  const errorLinkHtml = episodeUrl
    ? `<a href="${escapeHtml(episodeUrl)}" target="_blank" rel="noopener noreferrer nofollow">前往原页面收听</a>`
    : '';
  return `
    <div class="reader-audio-card">
      <audio controls preload="none" src="${escapeHtml(audioUrl)}"></audio>
      ${metaItems.length ? `<div class="reader-audio-attribution">${metaItems.join('')}</div>` : ''}
      ${!hasYouTubeNote ? '<p class="reader-podcast-notes-label reader-audio-shownotes-note"><strong>节目说明（show notes · 非逐字稿）</strong>：以下为 RSS 提供的节目说明（Show Notes），未包含逐字稿；完整节目请通过上方播放器收听。</p>' : ''}
      <div class="reader-audio-error hidden" role="status">音频暂时无法播放（可能受网络或来源访问限制），不可替代有效收听。${errorLinkHtml}</div>
    </div>`;
}

function openEntry(entry, options = {}) {
  return getWorkspaceNavigation().go({ ...options, view: 'reading', entry });
}

async function loadEntry(e, { tab = null, focus = null, aiAssetId = '', commentId = '', annotationId = '', chatMessageId = '', updateUrl = true, replaceUrl = false, navigation = null } = {}) {
  const owner = navigation;
  if (!owner || !owner.isCurrent()) return false;
  resetTranslationRequestState();
  const previousEntryId = state.activeEntry?.id || '';
  if (previousEntryId && previousEntryId !== e.id) {
    state.agentContext = null;
    state.activeAnnotationId = '';
  }
  state.activeEntry = e;
  const originalOperation = state.originalFetchOperations.get(e.id);
  let content = e.content || contentCache.get(e.id);
  const detailPromise = content ? null : api(`/api/entry/${encodeURIComponent(e.id)}`);
  const requestedFocus = ASSET_FILTER_TYPES.includes(focus) ? focus : null;
  const requestedAssetId = (requestedFocus === 'translation' || requestedFocus === 'rewrite' || requestedFocus === 'onepage')
    ? String(aiAssetId || '').trim()
    : requestedFocus === 'annotations'
      ? String(annotationId || '').trim()
      : '';
  const requestedTab = requestedFocus === 'translation'
    ? 'translation'
    : requestedFocus === 'rewrite'
      ? 'rewrite'
      : requestedFocus === 'onepage'
        ? 'onepage'
      : normalizeReaderOpenTab(tab);
  state.read.add(e.id);
  recordEntryView(e.id);
  syncEntryState(e.id, { read: true, viewed: true });
  persist();

  const src = sourceById(e.sourceId);
  $('#reader-empty').classList.add('hidden');
  $('#reader').classList.remove('hidden');
  renderAdminEntryControls();
  const isAudioPodcastEntry = Boolean(
    String(e.platformIdentity || '').startsWith('podcast:')
    || (src && src.category === 'podcast' && !/youtube\.com|youtu\.be/i.test(String(e.link || ''))),
  );
  const contentScopeLabel = wechatContentScopeLabel(e) || (isAudioPodcastEntry ? 'show notes · 非逐字稿' : '');
  $('#reader-source').innerHTML = `${src ? faviconHtml(src.siteUrl, src.name, 14) : ''}<span>${escapeHtml(src ? src.name : '')}</span>${contentScopeLabel ? `<span class="reader-source-scope">${escapeHtml(contentScopeLabel)}</span>` : ''}`;
  renderTitle(e);
  updateRewriteUiLabels(e);
  document.title = readerRouteTitle(e, requestedFocus);
  const publishedTs = Number(e.publishedTs) || Date.parse(e.published || '') || 0;
  const publishedTime = publishedTs > 0 ? friendlyDateTime(publishedTs) : '';
  $('#reader-meta').textContent = [e.author, publishedTime].filter(Boolean).join(' · ');
  const readerOpen = $('#reader-open');
  if (readerOpen) {
    const hasWebLink = /^https?:\/\//i.test(e.link || '');
    readerOpen.href = hasWebLink ? e.link : '#';
    readerOpen.classList.toggle('hidden', !hasWebLink);
  }
  renderReaderStatsUi();
  $('#comment-input').value = '';
  state.editingCommentId = '';
  state.annotations = [];
  hideAnnotationPopover();
  state.activeAnnotationId = '';
  state.agentContext = null;
  if (!annotationId) state.activeAnnotationId = '';
  state.translation = null;
  state.translationLoading = false;
  state.translationGenerating = false;
  state.translationCompare = false;
  state.pendingTranslationGenerate = false;
  state.rewrite = null;
  state.rewriteLoading = false;
  state.rewriteGenerating = false;
  state.pendingRewriteGenerate = false;
  state.onepage = null;
  state.onepageLoading = false;
  state.onepageGenerating = false;
  state.onepagePublishing = false;
  state.readerFocus = requestedFocus;
  state.readerAssetId = requestedAssetId;
  state.readerAssetsExpanded = false;
  state.readerTocAvailable = false;
  state.pendingAssetJump = requestedFocus === 'annotations' && annotationId ? null : requestedFocus;
  state.pendingCommentId = commentId || '';
  state.pendingAnnotationId = annotationId || '';
  state.pendingChatMessageId = chatMessageId || '';
  state.agentSessionExpanded = requestedFocus === 'chat';
  renderReaderStatsUi();
  if (requestedFocus === 'chat') {
    setContextPanel('agent', { persist: false, expand: false });
  }
  renderReaderAssets(e);
  renderReaderAssetSummary(e);
  updateFetchOriginalButton(e);
  setReaderTab(requestedTab, { syncUrl: false });
  loadReaderRelatedData(e);
  if (updateUrl) syncReaderUrl({ replace: replaceUrl, commentId, annotationId, chatMessageId });

  const isShowNotesEntry = Boolean(
    isAudioPodcastEntry
    || e.contentScope === 'show-notes'
    || String(e.platformIdentity || '').startsWith('xiaoyuzhou:'),
  );
  const originalTab = $('#reader-tab-original');
  if (originalTab) {
    const tabLabel = originalTab.querySelector ? originalTab.querySelector('.reader-tab-label') : null;
    if (tabLabel) tabLabel.textContent = (isShowNotesEntry ? '节目说明' : '原文');
    else originalTab.textContent = (isShowNotesEntry ? '节目说明' : '原文');
  }

  $('#reader-audio').innerHTML = typeof renderReaderAudioHtml === 'function'
    ? renderReaderAudioHtml(e, src)
    : (e.audio ? `<audio controls preload="none" src="${escapeHtml(e.audio.url)}"></audio>` : '');
  const audioNode = $('#reader-audio audio');
  const audioErrNode = $('#reader-audio .reader-audio-error');
  if (audioNode && typeof audioNode.addEventListener === 'function' && audioErrNode && audioErrNode.classList) {
    audioNode.addEventListener('error', () => audioErrNode.classList.remove('hidden'));
  }
  $('#reader-pane').scrollTop = 0;
  document.getElementById('app').classList.add('reading');
  normalizeReaderWorkbenchLayout({ force: true, preserveExpanded: requestedFocus === 'chat' });
  if (state.entryPaneWidth) setEntryPaneWidth(state.entryPaneWidth, { persist: false });
  if (state.contextPaneWidth) setContextPaneWidth(state.contextPaneWidth, { persist: false });
  applyReaderPrefs();
  renderAgent();

  renderEntryStateUi();

  const loaded = await loadOriginalContent(e, owner, content, detailPromise);
  observeOriginalFetch(e, owner, originalOperation);
  return loaded;
}

async function loadOriginalContent(e, owner, content = e.content || contentCache.get(e.id), detailPromise = null) {
  if (!owner.isCurrent()) return false;
  let loaded = true;
  // Reuse the opening request, or read under the returning visit without opening again.
  if (!content) {
    $('#reader-content').innerHTML = '<p style="color:var(--text-2)">加载内容中…</p>';
    try {
      const data = await (detailPromise || api(`/api/entry/${encodeURIComponent(e.id)}`));
      if (!owner.isCurrent()) return false;
      if (data.entry && state.activeEntry?.id === e.id) {
        state.activeEntry = { ...state.activeEntry, ...data.entry };
      }
      content = data.entry && data.entry.content;
      contentCache.set(e.id, content || '');
    } catch { loaded = false; /* fall through to summary */ }
    if (!owner.isCurrent()) return false; // user moved on
  }
  renderOriginalContent(state.activeEntry || e, content);
  const currentEntry = state.activeEntry || e;
  if (typeof renderReaderAudioHtml === 'function') {
    const audioEl = $('#reader-audio');
    if (audioEl) {
      const src = (state.sources || []).find(s => s.id === currentEntry.sourceId) || null;
      audioEl.innerHTML = renderReaderAudioHtml({ ...currentEntry, content: content || currentEntry.content }, src);
      const audioNode = typeof audioEl.querySelector === 'function' ? audioEl.querySelector('audio') : null;
      const errNode = typeof audioEl.querySelector === 'function' ? audioEl.querySelector('.reader-audio-error') : null;
      if (audioNode && typeof audioNode.addEventListener === 'function' && errNode && errNode.classList) {
        audioNode.addEventListener('error', () => errNode.classList.remove('hidden'));
      }
    }
  }
  updateFetchOriginalButton(state.activeEntry || e);
  if (state.translation && state.activeEntry?.id === e.id) renderTranslation(state.translation);
  return loaded;
}

function closeReaderFromRoute({ navigation = null } = {}) {
  if (!navigation) setWorkspacePage('');
  else if (!navigation.isCurrent()) return false;
  resetTranslationRequestState();
  state.activeEntry = null;
  state.agentMessages = [];
  state.comments = [];
  state.annotations = [];
  hideAnnotationPopover();
  state.translation = null;
  state.translationLoading = false;
  state.translationGenerating = false;
  state.translationCompare = false;
  state.pendingTranslationGenerate = false;
  state.rewrite = null;
  state.rewriteLoading = false;
  state.rewriteGenerating = false;
  state.pendingRewriteGenerate = false;
  state.readerFocus = null;
  state.readerAssetId = '';
  state.readerAssetsExpanded = false;
  state.readerTocAvailable = false;
  state.pendingAssetJump = null;
  state.pendingCommentId = '';
  state.pendingAnnotationId = '';
  state.pendingChatMessageId = '';
  state.agentSessionExpanded = false;
  state.readerTab = 'original';
  $('#reader').classList.add('hidden');
  $('#reader-empty').classList.remove('hidden');
  const originalTab = $('#reader-tab-original');
  if (originalTab) {
    const tabLabel = originalTab.querySelector ? originalTab.querySelector('.reader-tab-label') : null;
    if (tabLabel) tabLabel.textContent = '原文';
    else originalTab.textContent = '原文';
  }
  renderAdminEntryControls();
  document.getElementById('app').classList.remove('reading');
  normalizeReaderWorkbenchLayout({ force: true });
  applyReaderPrefs();
  document.title = 'Namoo Reader · RSS 阅读器';
  renderList();
  renderAgent();
}

function backToEntryList() {
  const entryId = state.activeEntry?.id;
  if (!entryId) return;
  closeReaderFromRoute();
  syncListUrl();
  const card = $$('#entry-list .entry-card').find(item => item.dataset.id === entryId);
  if (!card) return;
  card.scrollIntoView({ block: 'center' });
  card.focus({ preventScroll: true });
}

function openEntryById(entryId, options = {}) {
  if (!String(entryId || '').trim()) return false;
  return getWorkspaceNavigation().go({ ...options, view: 'reading', entryId });
}

async function loadEntryById(entryId, { tab = null, focus = null, aiAssetId = '', commentId = '', annotationId = '', chatMessageId = '', updateUrl = false, replaceUrl = true, navigation = null } = {}) {
  const id = String(entryId || '').trim();
  if (!id) return false;
  const owner = navigation;
  if (!owner || !owner.isCurrent()) return false;
  let entry = state.entries.find(item => item.id === id);
  if (!entry) {
    let data;
    try {
      data = await api(`/api/entry/${encodeURIComponent(id)}`);
    } catch (error) {
      if (!owner.isCurrent()) return false;
      throw error;
    }
    if (!owner.isCurrent()) return false;
    entry = data.entry;
  }
  if (!entry) return false;
  await loadEntry(entry, { tab, focus, aiAssetId, commentId, annotationId, chatMessageId, updateUrl, replaceUrl, navigation: owner });
  return owner.isCurrent();
}

function openEntryFromUrl({ entriesLoaded = false } = {}) {
  return getWorkspaceNavigation().restore({ url: window.location.href, state: history.state, entriesLoaded });
}

async function loadReaderRoute({ entriesLoaded = false, navigation: owner, ...route } = {}) {
  route.view = route.listView;
  if (!route.entryId) {
    let returningToLoadedList = false;
    if (route.view === 'contributors') {
      state.view = 'contributors';
      state.filterSource = null;
      state.filterCategory = null;
      state.assetFilter = null;
      state.assetSort = 'latest';
      state.contributorSort = route.contributorSort;
      state.q = route.q;
    } else if (route.view === 'assets') {
      state.view = 'assets';
      state.filterSource = null;
      state.filterCategory = null;
      state.assetFilter = route.assetFilter;
      state.assetSort = route.assetSort;
      state.contributorSort = 'latest';
      state.q = route.q;
    } else {
      returningToLoadedList = !entriesLoaded
        && Boolean(state.filterSource || state.filterCategory)
        && state.entries.length > 0;
      if (returningToLoadedList && state.sourceHistory?.loading) {
        state.sourceHistory = { ...state.sourceHistory, loading: false };
      }
      if (!returningToLoadedList) {
        state.view = 'all';
        state.filterSource = null;
        state.filterCategory = null;
        state.assetFilter = null;
        state.assetSort = 'latest';
        state.contributorSort = 'latest';
        state.q = '';
      }
    }
    if (!entriesLoaded && !returningToLoadedList) {
      const results = await Promise.all([loadEntries(), loadContributors()]);
      if (results[0] === false) return false;
    }
    if (!owner.isCurrent()) return false;
    updateListTitle();
    renderSidebar();
    closeReaderFromRoute({ navigation: owner });
    if (route.view === 'assets' || route.view === 'contributors') document.title = listRouteTitle();
    return false;
  }
  try {
    return await loadEntryById(route.entryId, { navigation: owner, tab: route.tab, focus: route.focus, aiAssetId: route.assetId, commentId: route.commentId, annotationId: route.annotationId, chatMessageId: route.chatMessageId, updateUrl: false });
  } catch (err) {
    if (!owner.isCurrent()) return false;
    toast('找不到这篇文章: ' + err.message, 4000);
    closeReaderFromRoute({ navigation: owner });
    clearReaderUrl({ replace: true });
    return false;
  }
}

/* ---------- Navigation ---------- */
function reload({ keepReader = false, clearUrl = true, syncUrl = false } = {}) {
  if (keepReader) return reloadContent({ keepReader, clearUrl, navigation: getWorkspaceNavigation().current() });
  return getWorkspaceNavigation().go({ view: 'reading', reload: true, clearUrl, syncUrl });
}

async function reloadContent({ keepReader = false, clearUrl = true, syncUrl = false, navigation: owner } = {}) {
  if (syncUrl) syncListUrl();
  const requests = [loadEntries(), loadUnreadScope(owner)];
  if (!state.contributors.length || state.view === 'contributors') requests.push(loadContributors());
  const results = await Promise.all(requests);
  if (!owner.isCurrent() || results[0] === false) return false;
  updateListTitle();
  renderList();
  renderSidebar();
  if (!keepReader) {
    resetTranslationRequestState();
    state.activeEntry = null;
    state.agentMessages = [];
    state.comments = [];
    state.annotations = [];
    hideAnnotationPopover();
    state.translation = null;
    state.translationLoading = false;
    state.translationGenerating = false;
    state.translationCompare = false;
    state.pendingTranslationGenerate = false;
    state.rewrite = null;
    state.rewriteLoading = false;
    state.rewriteGenerating = false;
    state.pendingRewriteGenerate = false;
    state.readerFocus = null;
    state.readerAssetId = '';
    state.readerAssetsExpanded = false;
    state.readerTocAvailable = false;
    state.pendingAssetJump = null;
    state.pendingAnnotationId = '';
    state.agentSessionExpanded = false;
    state.readerTab = 'original';
    $('#reader').classList.add('hidden');
    $('#reader-empty').classList.remove('hidden');
    document.getElementById('app').classList.remove('reading');
    normalizeReaderWorkbenchLayout({ force: true });
    if (clearUrl) clearReaderUrl({ replace: true });
    renderAgent();
  }
}

async function selectSource(id) {
  state.entryLimit = ENTRY_PAGE_SIZE;
  state.view = 'all';
  const nextSource = state.filterSource === id ? null : id;
  state.filterSource = nextSource;
  state.filterCategory = nextSource || state.sidebarCategory === 'all' ? null : state.sidebarCategory;
  state.assetFilter = null;
  state.assetSort = 'latest';
  state.contributorSort = 'latest';
  state.readerFocus = null;
  state.readerAssetId = '';
  await reload();
  if (nextSource) hintSourceRefresh(nextSource, 'source-select');
}
async function selectCategory(cat) {
  state.entryLimit = ENTRY_PAGE_SIZE;
  setSidebarCategory(cat);
  state.view = 'all';
  state.filterCategory = state.sidebarCategory === 'all' ? null : state.sidebarCategory;
  state.filterSource = null;
  state.assetFilter = null;
  state.assetSort = 'latest';
  state.contributorSort = 'latest';
  state.readerFocus = null;
  state.readerAssetId = '';
  renderSidebarCategoryPreview(state.sidebarCategory);
  const loading = reload();
  const owner = getWorkspaceNavigation().current();
  try {
    await loading;
  } catch (error) {
    if (!owner.isCurrent()) return;
    toast('文章列表加载失败: ' + error.message, 5000);
  }
}
function selectView(v) {
  state.entryLimit = ENTRY_PAGE_SIZE;
  state.view = v;
  setSidebarCategory('all');
  state.filterSource = null;
  state.filterCategory = null;
  state.assetFilter = null;
  state.readerFocus = null;
  state.readerAssetId = '';
  if (v !== 'assets') state.assetSort = 'latest';
  if (v !== 'contributors') state.contributorSort = 'latest';
  if (v === 'assets' || v === 'contributors') {
    reload({ clearUrl: false, syncUrl: true });
    return;
  }
  reload();
}

function goHomeAll() {
  state.entryLimit = ENTRY_PAGE_SIZE;
  state.view = 'all';
  state.listSort = 'latest';
  state.unreadOnly = false;
  setSidebarCategory('all');
  state.filterSource = null;
  state.filterCategory = null;
  state.assetFilter = null;
  state.assetSort = 'latest';
  state.contributorSort = 'latest';
  state.homeTab = 'entries';
  state.q = '';
  state.readerFocus = null;
  state.readerAssetId = '';
  const search = $('#search');
  if (search) search.value = '';
  reload();
}

function selectAssetFilter(type = null) {
  state.entryLimit = ENTRY_PAGE_SIZE;
  state.view = 'assets';
  setSidebarCategory('all');
  state.filterSource = null;
  state.filterCategory = null;
  state.assetFilter = type && ASSET_FILTERS[type] ? type : null;
  state.contributorSort = 'latest';
  state.readerFocus = null;
  state.readerAssetId = '';
  reload({ clearUrl: false, syncUrl: true });
}

function selectAssetSort(sort = 'latest') {
  state.view = 'assets';
  setSidebarCategory('all');
  state.assetSort = sort === 'helpful' ? 'helpful' : 'latest';
  state.filterSource = null;
  state.filterCategory = null;
  state.contributorSort = 'latest';
  state.readerFocus = null;
  state.readerAssetId = '';
  reload({ clearUrl: false, syncUrl: true });
}

function selectContributorSort(sort = 'latest') {
  state.view = 'contributors';
  setSidebarCategory('all');
  state.contributorSort = normalizeContributorSort(sort);
  state.assetSort = 'latest';
  state.filterSource = null;
  state.filterCategory = null;
  state.assetFilter = null;
  state.readerFocus = null;
  state.readerAssetId = '';
  reload({ clearUrl: false, syncUrl: true });
}

/* ---------- Refresh ---------- */
async function refreshCurrentScope() {
  const source = state.filterSource ? sourceById(state.filterSource) : null;
  if (source) return refreshCurrentSource();

  const scope = currentEntryScopeLabel();
  state.scopeReloading = true;
  renderSourceRefreshButton();
  setSourceRefreshStatus('正在重新加载', 'loading');
  try {
    await reload({ keepReader: true });
    setSourceRefreshStatus('已是最新', 'success', { timeout: 3200 });
    toast(`${scope}列表已重新加载`);
  } catch (error) {
    setSourceRefreshStatus('加载失败', 'error', { timeout: 5200 });
    toast('重新加载失败: ' + error.message, 5000);
  } finally {
    state.scopeReloading = false;
    renderSourceRefreshButton();
  }
}

async function refreshCurrentSource() {
  const source = state.filterSource ? sourceById(state.filterSource) : null;
  if (!source) return;
  if (!requireAuth('login')) return;

  const btn = $('#source-refresh-btn');
  btn.disabled = true;
  btn.classList.add('refreshing');
  setElementIcon(btn, 'loader-circle', { className: 'app-icon app-icon-spin' });
  setSourceRefreshStatus('正在检查', 'loading');
  toast(`正在检查 ${source.name} 更新…`, 2600);
  try {
    const beforeEntries = await sourceEntriesSnapshot(source.id).catch(() => []);
    const result = await api('/api/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceId: source.id }),
    });
    state.refreshing = Boolean(result.running || result.started);
    state.refreshProgress = result.progress || { done: 0, total: 1, sourceId: source.id };
    renderSourceRefreshButton();
    for (let i = 0; i < 80; i++) {
      await new Promise(r => setTimeout(r, 1200));
      const data = await loadSources();
      if (!data.refreshing) break;
    }
    const latestSource = sourceById(source.id);
    if (latestSource && latestSource.status === 'error') {
      throw new Error(latestSource.error || '信息源刷新失败');
    }
    const afterEntries = await sourceEntriesSnapshot(source.id).catch(() => []);
    const added = newEntryCount(beforeEntries, afterEntries);
    await reload({ keepReader: true });
    const doneMessage = added ? `${source.name} 新增 ${added} 篇` : `${source.name} 暂无更新`;
    setSourceRefreshStatus(added ? `新增 ${added} 篇` : '暂无更新', added ? 'success' : 'muted', { timeout: 5200 });
    toast(doneMessage);
  } catch (e) {
    setSourceRefreshStatus('检查失败', 'error', { timeout: 5200 });
    toast('刷新失败: ' + e.message, 5000);
  } finally {
    renderSourceRefreshButton();
  }
}

/* ---------- Manage modal ---------- */
function sourceName(id) {
  const source = state.sources.find(item => item.id === id);
  return source ? source.name : id;
}

function manageStatusLine() {
  const total = state.sources.length;
  const enabled = state.sources.filter(source => source.enabled).length;
  const ok = state.sources.filter(source => source.enabled && source.status === 'ok').length;
  const errors = state.sources.filter(source => source.enabled && source.status === 'error').length;
  return { total, enabled, ok, errors };
}

function opsStatusText(value) {
  const text = String(value || '').trim();
  if (text === 'AI not configured') return '站点 API Key 未配置';
  if (text === 'already running') return '已有任务运行中';
  if (text === 'no sources configured') return '未配置重点源';
  return text;
}

function autoRewriteStatusParts() {
  const auto = state.autoRewrite || {};
  const last = auto.last || {};
  const running = Boolean(auto.running || last.running);
  const failed = [
    ...(last.error ? [{ title: '自动草稿任务', error: last.error }] : []),
    ...(Array.isArray(last.failed) ? last.failed : []),
  ];
  if (running) {
    return {
      label: '自动生成草稿中',
      value: '后台运行',
      meta: (last.sourceIds || []).map(sourceName).join('、') || '重点源',
      failed,
    };
  }
  if (!last.startedAt) {
    return { label: '自动草稿', value: '待命', meta: '刷新后处理重点源', failed };
  }
  const value = last.error
    ? opsStatusText(last.error)
    : last.skipped
    ? opsStatusText(last.skipped)
    : `${Number(last.rewritten) || 0} 新 · ${Number(last.cached) || 0} 缓存 · ${failed.length} 失败`;
  return {
    label: '自动草稿完成',
    value,
    meta: [formatAssetTime(last.finishedAt || last.startedAt), (last.sourceIds || []).map(sourceName).join('、')].filter(Boolean).join(' · '),
    failed,
  };
}

function renderManageStatus(target = '#workspace-source-status') {
  renderAdminTabBadges();
  const el = $(target);
  if (!el) return;
  const actionId = 'workspace-sources-auto-rewrite';
  const counts = manageStatusLine();
  const progress = state.refreshProgress || { done: 0, total: 0 };
  const refreshValue = state.refreshing
    ? `${progress.done || 0}/${progress.total || counts.enabled}`
    : progress.total ? `完成 ${progress.done || 0}/${progress.total}` : '待刷新';
  const refreshMeta = state.refreshing ? '刷新中' : '最近刷新状态';
  const rewrite = autoRewriteStatusParts();
  const failures = rewrite.failed.slice(0, 3);
  el.innerHTML = `
    <div class="manage-status-grid">
      <div class="manage-status-item">
        <span>订阅源</span>
        <strong>${counts.enabled}/${counts.total}</strong>
        <em>${counts.ok} 正常${counts.errors ? ` · ${counts.errors} 失败` : ''}</em>
      </div>
      <div class="manage-status-item ${state.refreshing ? 'active' : ''}">
        <span>抓取刷新</span>
        <strong>${escapeHtml(refreshValue)}</strong>
        <em>${escapeHtml(refreshMeta)}</em>
      </div>
      <div class="manage-status-item ${state.autoRewrite?.running ? 'active' : failures.length ? 'error' : ''}">
        <span>${escapeHtml(rewrite.label)}</span>
        <div class="manage-status-action-row">
          <strong>${escapeHtml(rewrite.value)}</strong>
          <button id="${actionId}" class="manage-status-action" type="button" ${state.autoRewrite?.running ? 'disabled' : ''}>运行</button>
        </div>
        <em title="${escapeHtml(rewrite.meta)}">${escapeHtml(rewrite.meta || '无运行记录')}</em>
      </div>
    </div>
    ${failures.length ? `<div class="manage-status-failures">${failures.map(item => `
      <div><strong>${escapeHtml(item.title || item.entryId || '未命名文章')}</strong><span>${escapeHtml(opsStatusText(item.error) || '未知错误')}</span></div>
    `).join('')}</div>` : ''}`;
  const runBtn = $(`#${actionId}`);
  if (runBtn) runBtn.onclick = runAutoRewriteFromManage;
}

async function runAutoRewriteFromManage() {
  if (!isAdmin()) {
    toast('需要管理员权限');
    return;
  }
  const btn = $('#workspace-sources-auto-rewrite');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '运行中';
  }
  try {
    await api('/api/auto-rewrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    toast('自动生成创作草稿已启动');
    for (let i = 0; i < 80; i++) {
      await new Promise(r => setTimeout(r, 1500));
      const data = await loadSources();
      renderManageStatus('#workspace-source-status');
      if (!data.autoRewrite?.running) break;
    }
    await reload({ keepReader: true });
    if (state.workspacePage === 'dashboard' && state.dashboardTab === 'sources') {
      renderManage('#workspace-manage-list', '#workspace-source-status');
    }
  } catch (error) {
    toast('启动自动草稿失败: ' + error.message, 5000);
    await loadSources().catch(() => null);
    renderManageStatus('#workspace-source-status');
  }
}

const EDITORIAL_PRIORITY_LABELS = { high: '高优先', normal: '普通', low: '低优先' };
const MANAGED_SOURCE_PRIORITY_RANK = { high: 0, normal: 1, low: 2 };

function sourceManageFilterTarget(listTarget) {
  return listTarget === '#workspace-manage-list' ? '#workspace-source-filters' : '#workspace-source-filters';
}

function renderSourceManageFilters(listTarget, statusTarget) {
  const container = $(sourceManageFilterTarget(listTarget));
  if (!container) return;
  const filters = state.sourceManageFilters;
  const labels = [...new Set(state.sources.flatMap(source => source.labels || []))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  container.innerHTML = `
    <label class="source-manage-search">
      <input type="search" data-source-search value="${escapeHtml(filters.query)}" placeholder="搜索订阅源" aria-label="搜索订阅源" autocomplete="off" />
    </label>
    <select data-source-filter="label" aria-label="按标签筛选">
      <option value="">全部标签</option>
      ${labels.map(label => `<option value="${escapeHtml(label)}" ${filters.label === label ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
    </select>
    <select data-source-filter="priority" aria-label="按编辑优先级筛选">
      <option value="">全部优先级</option>
      ${Object.entries(EDITORIAL_PRIORITY_LABELS).map(([value, label]) => `<option value="${value}" ${filters.priority === value ? 'selected' : ''}>${label}</option>`).join('')}
    </select>
    <select data-source-filter="enabled" aria-label="按启用状态筛选">
      <option value="all" ${filters.enabled === 'all' ? 'selected' : ''}>全部启用状态</option>
      <option value="enabled" ${filters.enabled === 'enabled' ? 'selected' : ''}>已启用</option>
      <option value="disabled" ${filters.enabled === 'disabled' ? 'selected' : ''}>已关闭</option>
    </select>
    <select data-source-filter="status" aria-label="按抓取状态筛选">
      <option value="all" ${filters.status === 'all' ? 'selected' : ''}>全部抓取状态</option>
      <option value="ok" ${filters.status === 'ok' ? 'selected' : ''}>正常</option>
      <option value="error" ${filters.status === 'error' ? 'selected' : ''}>错误</option>
      <option value="other" ${filters.status === 'other' ? 'selected' : ''}>待抓取或缓存</option>
    </select>`;
  container.querySelectorAll('[data-source-filter]').forEach(select => {
    select.onchange = () => {
      state.sourceManageFilters[select.dataset.sourceFilter] = select.value;
      renderManage(listTarget, statusTarget);
    };
  });
  const search = container.querySelector('[data-source-search]');
  search.oninput = () => {
    state.sourceManageFilters.query = search.value;
    renderManagedSourceList(listTarget);
  };
}

function sourceMatchesManageFilters(source) {
  const filters = state.sourceManageFilters;
  const query = String(filters.query || '').trim().toLocaleLowerCase('zh-CN');
  if (query) {
    const searchable = [source.name, source.note, source.description, ...(source.labels || [])]
      .map(value => String(value || '').toLocaleLowerCase('zh-CN'))
      .join('\n');
    if (!searchable.includes(query)) return false;
  }
  if (filters.label && !(source.labels || []).includes(filters.label)) return false;
  if (filters.priority && source.editorialPriority !== filters.priority) return false;
  if (filters.enabled === 'enabled' && !source.enabled) return false;
  if (filters.enabled === 'disabled' && source.enabled) return false;
  if (filters.status === 'ok' && source.status !== 'ok') return false;
  if (filters.status === 'error' && source.status !== 'error') return false;
  if (filters.status === 'other' && (source.status === 'ok' || source.status === 'error')) return false;
  return true;
}

async function updateManagedSource(source, patch, target, statusTarget) {
  try {
    const data = await api(`/api/sources/${encodeURIComponent(source.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (Array.isArray(data.sources)) state.sources = data.sources;
    if (patch.enabled === false && state.filterSource === source.id) state.filterSource = null;
    const updated = data.source || source;
    if (Object.prototype.hasOwnProperty.call(patch, 'enabled')) {
      toast(`${source.name} ${updated.enabled ? '已启用（抓取中…）' : '已关闭'}`);
    } else {
      toast(`${source.name} 已设为${EDITORIAL_PRIORITY_LABELS[updated.editorialPriority] || updated.editorialPriority}`);
    }
    renderSidebar();
    renderManage(target, statusTarget);
    await reload({ keepReader: true });
    if (patch.enabled === true) {
      setTimeout(async () => {
        await loadSources().catch(() => null);
        renderSidebar();
        renderManage(target, statusTarget);
      }, 4000);
    }
  } catch (error) {
    toast('更新信息源失败: ' + error.message, 5000);
    renderManage(target, statusTarget);
  }
}

async function moveManagedSource(source, direction, target, statusTarget) {
  try {
    const data = await api(`/api/sources/${encodeURIComponent(source.id)}/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ direction }),
    });
    if (!data.moved) {
      toast('已经到达当前分类边界');
      return;
    }
    if (Array.isArray(data.sources)) state.sources = data.sources;
    renderSidebar();
    renderManage(target, statusTarget);
    toast('信息源顺序已保存');
  } catch (error) {
    toast('调整顺序失败: ' + error.message, 5000);
  }
}

function splitCustomSourceLabels(value) {
  return [...new Set(String(value || '').split(/[,，]/).map(label => label.trim()).filter(Boolean))].slice(0, 10);
}

function openCustomSourceEditor(source = null) {
  if (!isAdmin()) return;
  state.editingCustomSourceId = source && source.isCustom ? source.id : '';
  const form = $('#custom-source-form');
  if (!form) return;
  $('#custom-source-form-title').textContent = state.editingCustomSourceId ? '编辑自定义订阅源' : '添加自定义订阅源';
  $('#custom-source-save').textContent = state.editingCustomSourceId ? '保存并刷新' : '添加并刷新';
  $('#custom-source-name').value = source?.name || '';
  $('#custom-source-category').value = source?.category || 'article';
  $('#custom-source-feed-url').value = source?.feedUrl || '';
  $('#custom-source-site-url').value = source?.siteUrl || '';
  $('#custom-source-labels').value = (source?.labels || []).join(', ');
  $('#custom-source-description').value = source?.description || '';
  form.classList.remove('hidden');
  setTimeout(() => $('#custom-source-name')?.focus(), 0);
}

function closeCustomSourceEditor() {
  state.editingCustomSourceId = '';
  $('#custom-source-form')?.classList.add('hidden');
  $('#custom-source-form')?.reset();
}

async function saveCustomSource() {
  if (!isAdmin()) return;
  const id = state.editingCustomSourceId;
  const payload = {
    name: $('#custom-source-name').value,
    category: $('#custom-source-category').value,
    feedUrl: $('#custom-source-feed-url').value,
    siteUrl: $('#custom-source-site-url').value,
    labels: splitCustomSourceLabels($('#custom-source-labels').value),
    description: $('#custom-source-description').value,
  };
  const save = $('#custom-source-save');
  save.disabled = true;
  save.textContent = '保存中…';
  try {
    const data = await api(id ? `/api/sources/${encodeURIComponent(id)}` : '/api/sources', {
      method: id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (Array.isArray(data.sources)) state.sources = data.sources;
    closeCustomSourceEditor();
    renderSidebar();
    renderManage('#workspace-manage-list', '#workspace-source-status');
    toast(id ? '自定义订阅源已保存，正在刷新' : '自定义订阅源已添加，正在刷新');
    setTimeout(() => {
      loadSources().then(() => {
        if (state.workspacePage === 'dashboard' && state.dashboardTab === 'sources') {
          renderManagedSourceList('#workspace-manage-list', '#workspace-source-status');
        }
      }).catch(() => null);
    }, 800);
  } catch (error) {
    toast('保存自定义订阅源失败: ' + error.message, 5000);
  } finally {
    save.disabled = false;
    save.textContent = id ? '保存并刷新' : '添加并刷新';
  }
}

async function archiveCustomSource(source) {
  if (!source || !source.isCustom) return;
  if (!window.confirm(`归档「${source.name}」？历史文章会保留，但不会继续抓取。`)) return;
  try {
    const data = await api(`/api/sources/${encodeURIComponent(source.id)}`, { method: 'DELETE' });
    if (Array.isArray(data.sources)) state.sources = data.sources;
    if (state.filterSource === source.id) state.filterSource = null;
    closeCustomSourceEditor();
    renderSidebar();
    renderManage('#workspace-manage-list', '#workspace-source-status');
    toast('订阅源已归档，历史文章已保留');
  } catch (error) {
    toast('归档订阅源失败: ' + error.message, 5000);
  }
}

function compareManagedSources(a, b) {
  const aEnabled = Boolean(a.enabled);
  const bEnabled = Boolean(b.enabled);
  if (aEnabled !== bEnabled) return aEnabled ? -1 : 1;
  if (aEnabled) {
    const priorityDiff = (MANAGED_SOURCE_PRIORITY_RANK[a.editorialPriority] ?? MANAGED_SOURCE_PRIORITY_RANK.normal)
      - (MANAGED_SOURCE_PRIORITY_RANK[b.editorialPriority] ?? MANAGED_SOURCE_PRIORITY_RANK.normal);
    if (priorityDiff) return priorityDiff;
  }
  const aOrder = Number.isFinite(Number(a.displayOrder)) ? Number(a.displayOrder) : Number.MAX_SAFE_INTEGER;
  const bOrder = Number.isFinite(Number(b.displayOrder)) ? Number(b.displayOrder) : Number.MAX_SAFE_INTEGER;
  return (aOrder - bOrder) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
}

let backfillManagePollTimer = null;

function stopBackfillManagePoll() {
  if (backfillManagePollTimer) {
    clearTimeout(backfillManagePollTimer);
    backfillManagePollTimer = null;
  }
}

function hasActiveBackfillInSources() {
  return (state.sources || []).some(source => (
    source && source.backfill && ['queued', 'running', 'retry_wait'].includes(source.backfill.status)
  ));
}

function scheduleBackfillManagePoll(target = '#workspace-manage-list', statusTarget = '#workspace-source-status') {
  stopBackfillManagePoll();
  if (!isAdmin() || state.workspacePage !== 'dashboard' || state.dashboardTab !== 'sources') return;
  if (!hasActiveBackfillInSources()) return;
  backfillManagePollTimer = setTimeout(async () => {
    backfillManagePollTimer = null;
    if (!isAdmin() || state.workspacePage !== 'dashboard' || state.dashboardTab !== 'sources') return;
    await loadSources().catch(() => null);
    renderManagedSourceList(target, statusTarget);
  }, 1200);
}

function sourceBackfillHtml(source) {
  const bf = source && source.backfill;
  if (!bf) return '';
  const status = bf.status || 'idle';
  const coverage = bf.coverage || source.coverage || {};
  const counts = bf.counts || {};
  const hasRun = Boolean(bf.run || status !== 'idle');
  if (!hasRun && !coverage.entryCount && !source.isCustom) return '';

  const statusLabel = BACKFILL_STATUS_LABELS[status] || status;
  const coverageLabel = BACKFILL_COVERAGE_LABELS[coverage.status || 'unknown'] || (coverage.status || 'unknown');
  const scopeMismatchBadge = coverage.scopeStatus === 'mismatch' && coverage.status !== 'mismatch'
    ? '<span class="m-backfill-badge m-backfill-coverage-mismatch">范围未对齐</span>'
    : '';
  const rangeText = formatSourceCoverageRange(coverage);
  const verifiedText = Number(coverage.verifiedAt) > 0 ? formatBackfillDate(coverage.verifiedAt) : '';
  const hasFeedWindowCount = Number(coverage.feedItemCount) > 0 || Boolean(coverage.platformDeclaration);
  const countUnit = source && source.category === 'podcast' && !hasFeedWindowCount ? '期' : '篇';
  const metaParts = [
    rangeText,
    `已存 ${Number(coverage.entryCount) || 0} ${countUnit}`,
    Number(coverage.feedItemCount) > 0 ? `当前供给 ${Number(coverage.feedItemCount)} 条` : '',
    verifiedText ? `核验于 ${verifiedText}` : '',
    coverage.feedOrigin || '',
    coverage.summaryText || '',
    coverage.platformDeclaration || '',
  ].filter(Boolean);

  let progressHtml = '';
  if (hasRun && (Number(counts.totalCount) > 0 || Number(counts.processedCount) > 0)) {
    const total = Number(counts.totalCount) || 0;
    const processed = Number(counts.processedCount) || 0;
    const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
    const inserted = Number(counts.insertedCount) || 0;
    const reused = Number(counts.reusedCount) || 0;
    progressHtml = `
      <div class="m-backfill-progress-row">
        <div class="m-backfill-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
          <div class="m-backfill-progress-fill" style="width:${pct}%"></div>
        </div>
        <span class="m-backfill-counts">进度 ${processed}/${total} · 新增 ${inserted} · 复用 ${reused}</span>
      </div>`;
  }

  const actions = Array.isArray(bf.availableActions) ? bf.availableActions : [];
  const actionButtons = actions.map(action => (
    `<button type="button" class="ghost-btn m-backfill-btn" data-backfill-source="${escapeHtml(source.id)}" data-backfill-action="${escapeHtml(action)}">${escapeHtml(BACKFILL_ACTION_LABELS[action] || action)}</button>`
  )).join('');
  const refreshBtn = `<button type="button" class="ghost-btn m-backfill-btn m-backfill-refresh" data-backfill-refresh="${escapeHtml(source.id)}">查看回填</button>`;
  const errorHtml = bf.error && bf.error.message
    ? `<div class="m-backfill-error" role="alert">${escapeHtml(bf.error.message)}</div>`
    : '';

  return `
    <div class="m-backfill" data-backfill-panel="${escapeHtml(source.id)}">
      <div class="m-backfill-head">
        <span class="m-backfill-badge m-backfill-status-${escapeHtml(status)}">${escapeHtml(statusLabel)}</span>
        <span class="m-backfill-badge m-backfill-coverage-${escapeHtml(coverage.status || 'unknown')}">${escapeHtml(coverageLabel)}</span>
        ${scopeMismatchBadge}
        <span class="m-backfill-meta">${escapeHtml(metaParts.join(' · '))}</span>
      </div>
      ${progressHtml}
      ${errorHtml}
      <div class="m-backfill-actions">${actionButtons}${refreshBtn}</div>
    </div>`;
}

async function refreshAdminSourceBackfill(sourceId, target = '#workspace-manage-list', statusTarget = '#workspace-source-status') {
  if (!isAdmin() || !sourceId) return;
  try {
    const detail = await api(`/api/admin/sources/${encodeURIComponent(sourceId)}/backfill`);
    const item = (state.sources || []).find(s => s.id === sourceId);
    if (item) {
      item.backfill = detail;
      item.coverage = detail.coverage;
      item.entryCount = detail.coverage ? detail.coverage.entryCount : item.entryCount;
    }
    renderManagedSourceList(target, statusTarget);
  } catch (error) {
    toast(`查询回填状态失败: ${error.message || error}`, 5000);
  }
}

async function runAdminBackfillAction(sourceId, action, target = '#workspace-manage-list', statusTarget = '#workspace-source-status') {
  if (!isAdmin() || !sourceId || !action) return;
  try {
    const detail = await api(`/api/admin/sources/${encodeURIComponent(sourceId)}/backfill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const item = (state.sources || []).find(s => s.id === sourceId);
    if (item) {
      item.backfill = detail;
      item.coverage = detail.coverage;
    }
    toast(`${detail.sourceName || sourceId}：${BACKFILL_STATUS_LABELS[detail.status] || detail.status}`);
    await loadSources().catch(() => null);
    renderManagedSourceList(target, statusTarget);
  } catch (error) {
    toast(`回填操作失败: ${error.message || error}`, 5000);
  }
}

function renderManagedSourceList(target, statusTarget = '#workspace-source-status') {
  const el = $(target);
  if (!el) return;
  el.innerHTML = '';
  const sorted = [...state.sources]
    .sort(compareManagedSources)
    .filter(sourceMatchesManageFilters);
  if (!sorted.length) {
    el.innerHTML = '<div class="manage-empty">没有符合当前筛选条件的信息源</div>';
    stopBackfillManagePoll();
    return;
  }
  for (const s of sorted) {
    const row = document.createElement('div');
    row.className = 'manage-row';
    const statusTxt = s.enabled
      ? (s.status === 'ok' ? `${s.entryCount} 篇` : s.status === 'error' ? '抓取失败' : s.status === 'stale' ? '缓存' : '待抓取')
      : '已关闭';
    const labels = (s.labels || []).map(label => `<span class="m-tag">${escapeHtml(label)}</span>`).join('');
    const backfillHtml = isAdmin() ? sourceBackfillHtml(s) : '';
    row.innerHTML = `
      ${faviconHtml(s.siteUrl, s.name)}
      <div class="m-info">
        <div class="m-name">${escapeHtml(s.name)} <span>${escapeHtml(CATEGORY_LABELS[s.category] || s.category)}</span>${s.isCustom ? ' <b class="m-custom">自定义</b>' : ''}</div>
        ${labels ? `<div class="m-tags">${labels}</div>` : ''}
        ${s.note || s.description ? `<div class="m-note">${escapeHtml(s.note || s.description)}</div>` : ''}
        ${backfillHtml}
      </div>
      <select class="m-priority" aria-label="${escapeHtml(s.name)} 编辑优先级">
        ${Object.entries(EDITORIAL_PRIORITY_LABELS).map(([value, label]) => `<option value="${value}" ${s.editorialPriority === value ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
      <span class="m-status ${s.status === 'error' ? 'error' : s.status === 'ok' ? 'ok' : ''}">${statusTxt}</span>
      <div class="m-actions">
        <div class="m-order" aria-label="调整 ${escapeHtml(s.name)} 顺序">
          <button type="button" class="icon-btn" data-managed-order="up" title="上移" aria-label="上移">↑</button>
          <button type="button" class="icon-btn" data-managed-order="down" title="下移" aria-label="下移">↓</button>
        </div>
        ${s.isCustom ? `<button type="button" class="icon-btn" data-source-edit title="编辑 ${escapeHtml(s.name)}" aria-label="编辑 ${escapeHtml(s.name)}">${lucideIcon('pencil')}</button><button type="button" class="icon-btn m-archive" data-source-archive title="归档 ${escapeHtml(s.name)}" aria-label="归档 ${escapeHtml(s.name)}">${lucideIcon('archive')}</button>` : ''}
        <button class="switch ${s.enabled ? 'on' : ''}" type="button" aria-label="${s.enabled ? '关闭' : '启用'} ${escapeHtml(s.name)}" title="${s.enabled ? '点击关闭' : '点击启用'}"></button>
      </div>`;
    const priority = row.querySelector('.m-priority');
    priority.onchange = () => updateManagedSource(s, { editorialPriority: priority.value }, target, statusTarget);
    row.querySelector('.switch').onclick = event => {
      event.stopPropagation();
      updateManagedSource(s, { enabled: !s.enabled }, target, statusTarget);
    };
    row.querySelectorAll('[data-managed-order]').forEach(button => {
      button.onclick = () => moveManagedSource(s, button.dataset.managedOrder, target, statusTarget);
    });
    row.querySelectorAll('[data-backfill-action]').forEach(button => {
      button.onclick = event => {
        event.stopPropagation();
        runAdminBackfillAction(button.dataset.backfillSource, button.dataset.backfillAction, target, statusTarget);
      };
    });
    row.querySelectorAll('[data-backfill-refresh]').forEach(button => {
      button.onclick = event => {
        event.stopPropagation();
        refreshAdminSourceBackfill(button.dataset.backfillRefresh, target, statusTarget);
      };
    });
    row.querySelector('[data-source-edit]')?.addEventListener('click', () => openCustomSourceEditor(s));
    row.querySelector('[data-source-archive]')?.addEventListener('click', () => archiveCustomSource(s));
    el.appendChild(row);
  }
  scheduleBackfillManagePoll(target, statusTarget);
}

function renderManage(target = '#workspace-manage-list', statusTarget = '#workspace-source-status') {
  renderManageStatus(statusTarget);
  renderSourceManageFilters(target, statusTarget);
  renderManagedSourceList(target, statusTarget);
}

function openAdminPage(options = {}) {
  return getWorkspaceNavigation().go({ ...options, view: 'dashboard', admin: true });
}

async function loadAdminPage({ push = true, navigation, tab = DEFAULT_ADMIN_TAB } = {}) {
  if (!isAdmin()) {
    if (!state.me) openAuth('login');
    else {
      toast('需要管理员权限');
      const opened = await loadMyComments({ navigation, push: false, tab: 'profile' });
      if (opened && navigation.isCurrent()) navigation.replace({ dashboard: true, tab: 'profile' }, dashboardUrlFor('profile'));
      return opened;
    }
    return false;
  }
  return loadMyComments({ navigation, push, tab: normalizeAdminTab(tab) });
}

function closeAdminPage() {
  closeMyCommentsModal();
}

function getEditingAiProfile() {
  if (state.aiDraftProfile && state.aiDraftProfile.id === state.editingAiProfileId) return state.aiDraftProfile;
  return state.aiProfiles.find(profile => profile.id === state.editingAiProfileId)
    || currentAiProfile();
}

function renderAiStatus() {
  const el = $('#agent-profile');
  renderSidebarAiSettings();
  renderAiProfileControls();
  if (!el) return;
  if (!state.me) {
    el.textContent = '登录后配置模型';
    return;
  }
  const profile = aiProfileForPurpose('agent');
  const config = aiConfigForPurpose('agent');
  el.textContent = hasUsableAiConfig(config)
    ? `对话 · ${profile.name} · ${config.model}`
    : `${profile.name || 'AI 配置'} · 未填 API Key`;
}

function aiProfileSelectLabel(profile) {
  const model = String(profile && profile.model || '').trim();
  const name = String(profile && profile.name || profile && profile.providerName || 'AI 配置').trim();
  const suffix = profile && profile.useSiteAi ? ' · 站点' : profile && profile.apiKey ? '' : ' · 未配置';
  return `${name}${model ? ` · ${model}` : ''}${suffix}`;
}

function renderAiProfileSelect(selector, purpose) {
  const select = $(selector);
  if (!select) return;
  const profile = aiProfileForPurpose(purpose);
  const profiles = selectableAiProfiles();
  const options = profiles.map(item => (
    `<option value="${escapeHtml(item.id)}">${escapeHtml(aiProfileSelectLabel(item))}</option>`
  ));
  if (purpose === 'onepage') {
    options.unshift(`<option value="">跟随创作草稿（${escapeHtml(aiProfileSelectLabel(aiProfileForPurpose('rewrite')))}）</option>`);
  }
  select.innerHTML = options.join('');
  select.value = purpose === 'onepage' && !(state.onepageAiProfileId && profileExists(state.onepageAiProfileId)) ? '' : profile.id;
  select.disabled = !state.me || profiles.length === 0;
  select.classList.toggle('hidden', purpose === 'onepage' ? !onepageCanGenerate() : !state.me && purpose !== 'agent');
}

function renderAiProfileControls() {
  renderAiProfileSelect('#translation-profile-select', 'translation');
  renderAiProfileSelect('#rewrite-profile-select', 'rewrite');
  renderAiProfileSelect('#agent-profile-select', 'agent');
  renderAiProfileSelect('#onepage-profile-select', 'onepage');
}

function setAiProfileForPurpose(purpose, profileId) {
  if (purpose === 'onepage' && !profileId) {
    storage.removeItem(aiPurposeOverrideKey('onepage'));
    state.onepageAiProfileId = '';
    renderAiProfileControls();
    scheduleAiProfileSync();
    return;
  }
  const profile = selectableAiProfiles().find(item => item.id === profileId);
  if (!profile) return;
  if (profile.useSiteAi && purpose !== 'onepage') storage.removeItem(aiPurposeOverrideKey(purpose));
  else storage.setItem(aiPurposeOverrideKey(purpose), profile.id);
  if (purpose === 'onepage') state.onepageAiProfileId = profile.id;
  if (purpose === 'translation') state.translationAiProfileId = profile.id;
  if (purpose === 'rewrite') state.rewriteAiProfileId = profile.id;
  if (purpose === 'agent') state.agentAiProfileId = profile.id;
  persistAiProfiles();
  renderAiProfileControls();
  updateAgentControls();
}

function aiAlertText() {
  if (state.pendingAiAction === 'onepage') return '生成速览需要先保存一个可用的 AI 配置，保存后会继续当前文章。';
  if (state.aiConfigReason === 'translation') return '生成双语对照翻译需要先保存一个可用的 AI 配置。';
  if (state.aiConfigReason === 'onepage') return '生成速览需要先保存一个可用的 AI 配置。';
  if (state.aiConfigReason === 'rewrite') return '生成 Namoo 创作草稿需要先保存一个可用的 AI 配置，保存后会继续当前文章。';
  if (state.aiConfigReason === 'agent') return '文章对话需要先保存一个可用的 AI 配置，当前问题会保留。';
  return '';
}

function renderAiProfileList() {
  const list = $('#ai-profile-list');
  if (!list) return;
  list.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const profile of state.aiProfiles) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ai-profile-item' + (profile.id === state.editingAiProfileId ? ' active' : '');
    btn.innerHTML = `
      <span class="ai-profile-title"><span class="ai-profile-name">${escapeHtml(profile.name)}</span>${profile.isDefault ? '<span class="ai-profile-badge">默认</span>' : ''}</span>
      <span class="ai-profile-meta">${escapeHtml(profile.providerName || profile.provider)} · ${escapeHtml(profile.model || '未填模型')}</span>
      <span class="ai-profile-key">${profile.apiKey ? escapeHtml(maskApiKey(profile.apiKey)) : '未填 API Key'}</span>`;
    btn.onclick = () => {
      state.editingAiProfileId = profile.id;
      state.activeAiProfileId = profile.id;
      if (state.aiConfigReason) setAiProfileForPurpose(state.aiConfigReason, profile.id);
      persistAiProfiles();
      renderAiSettings();
      updateAgentControls();
    };
    frag.appendChild(btn);
  }
  list.appendChild(frag);
}

function renderTemplateList() {
  const el = $('#ai-template-list');
  if (!el) return;
  const capsule = (id, name, description) => {
    const brand = AI_PROVIDER_BRAND[id] || AI_PROVIDER_BRAND.custom;
    return `<button type="button" class="ai-template" data-preset="${escapeHtml(id)}" title="${escapeHtml(description || '')}">
      <span class="ai-template-logo" style="background:${brand.color}" aria-hidden="true">${escapeHtml(brand.abbr)}</span>
      <span>${escapeHtml(name)}</span>
    </button>`;
  };
  const sorted = [...AI_PROVIDER_PRESETS].sort((a, b) => Number(Boolean(b.recommended)) - Number(Boolean(a.recommended)));
  const parts = sorted.map(preset => capsule(preset.id, preset.name, preset.description));
  parts.push(capsule('custom', 'OpenAI 兼容', '自定义 OpenAI 兼容服务'));
  el.innerHTML = parts.join('');
}

function renderAiModelOptions(selected = $('#ai-model').value) {
  const select = $('#ai-model');
  if (!select) return;
  const fetched = state.aiFetchedModels || [];
  const keyword = ($('#ai-model-filter').value || '').trim().toLowerCase();
  const models = fetched.length ? fetched : [state.aiSavedModel].filter(Boolean);
  const matched = keyword ? models.filter(model => model.toLowerCase().includes(keyword)) : models;
  const visible = selected && models.includes(selected) && !matched.includes(selected) ? [selected, ...matched] : matched;
  select.innerHTML = visible.length
    ? visible.map(model => `<option value="${escapeHtml(model)}">${escapeHtml(model)}</option>`).join('')
    : `<option value="">${models.length ? '没有匹配的模型' : '先点“获取模型”'}</option>`;
  select.value = visible.includes(selected) ? selected : (visible[0] || '');
}

function fillAiProfileForm(profile) {
  $('#ai-profile-name').value = profile.name || '';
  $('#ai-provider-id').value = profile.provider || 'custom';
  $('#ai-provider-name').value = profile.providerName || profile.provider || '';
  $('#ai-provider-category').value = profile.providerCategory || '';
  $('#ai-provider-type').value = profile.providerType || 'openai_compatible';
  $('#ai-api-key-url').value = profile.apiKeyUrl || '';
  $('#ai-api-key').value = profile.apiKey || '';
  $('#ai-base-url').value = profile.baseUrl || '';
  $('#ai-temperature').value = String(clampTemperature(profile.temperature));
  $('#ai-max-tokens').value = String(clampMaxTokens(profile.maxTokens));
  $('#ai-default-profile').checked = Boolean(profile.isDefault);
  const keyLink = $('#ai-key-link');
  const keyUrl = safeHttpUrl(profile.apiKeyUrl);
  keyLink.href = keyUrl || '#';
  keyLink.classList.toggle('hidden', !keyUrl);
  $('#ai-config-note').textContent = profile.apiKey
    ? `当前 API Key：${maskApiKey(profile.apiKey)}`
    : 'API Key 只保存在当前浏览器，不写入服务器数据库。';
  state.aiFetchedModels = [];
  state.aiSavedModel = profile.model || '';
  const modelFilter = $('#ai-model-filter');
  modelFilter.value = '';
  modelFilter.classList.add('hidden');
  renderAiModelOptions(state.aiSavedModel);
}

function renderAiSiteStatus() {
  const el = $('#ai-site-status');
  if (!el) return;
  const site = state.siteAi;
  el.textContent = site && site.configured
    ? `站点 AI：${site.providerTitle} · ${site.model}。登录后默认使用，不需要你自己的 Key；下面的配置只在你想改用自己的 Key 时才需要。`
    : '站点暂未提供 AI。要使用翻译、创作草稿和对话，需要在下面填写你自己的 API Key。';
}

function renderAiSettings() {
  renderAiSyncStatus();
  if (!state.aiProfiles.length) loadAiProfilesForScope();
  if (!state.editingAiProfileId) state.editingAiProfileId = currentAiProfile().id;
  renderAiStatus();
  renderAiSiteStatus();
  renderAiProfileList();
  renderTemplateList();
  const profile = getEditingAiProfile();
  if (profile) fillAiProfileForm(profile);
  const alert = $('#ai-config-alert');
  const text = aiAlertText();
  if (alert) {
    alert.textContent = text;
    alert.classList.toggle('hidden', !text);
  }
  $('#ai-delete-profile').disabled = state.aiProfiles.length <= 1;
  $('#ai-delete-profile').classList.toggle('hidden', Boolean(state.aiDraftProfile));
  updateAgentControls();
}

function readAiProfileForm() {
  const current = getEditingAiProfile() || createCustomProfile();
  return normalizeProfile({
    ...current,
    name: $('#ai-profile-name').value.trim(),
    provider: $('#ai-provider-id').value.trim() || 'custom',
    providerName: $('#ai-provider-name').value.trim() || $('#ai-provider-id').value.trim() || '自定义',
    providerType: $('#ai-provider-type').value.trim() || 'openai_compatible',
    providerCategory: $('#ai-provider-category').value.trim(),
    apiKeyUrl: $('#ai-api-key-url').value.trim(),
    baseUrl: normalizeBaseUrl($('#ai-base-url').value),
    model: $('#ai-model').value.trim(),
    temperature: clampTemperature($('#ai-temperature').value),
    maxTokens: clampMaxTokens($('#ai-max-tokens').value),
    apiKey: $('#ai-api-key').value.trim(),
    isDefault: $('#ai-default-profile').checked,
    updatedAt: Date.now(),
    origin: 'user',
  });
}

function applyAiPreset(presetId) {
  const current = getEditingAiProfile() || createCustomProfile();
  const profile = presetId === 'custom'
    ? createCustomProfile({ id: current.id, apiKey: current.apiKey, isDefault: current.isDefault })
    : createProfileFromPreset(presetId, { id: current.id, apiKey: current.apiKey, isDefault: current.isDefault });
  fillAiProfileForm(profile);
  $('#ai-config-note').textContent = presetId === 'custom'
    ? '自定义服务需要兼容 OpenAI Chat Completions 协议。'
    : (AI_PROVIDER_MAP[presetId]?.description || '');
}

function runPendingAiAction() {
  const action = state.pendingAiAction;
  const text = state.pendingAgentText;
  state.pendingAiAction = '';
  state.pendingAgentText = '';
  if (action === 'translation') setTimeout(() => generateTranslation(), 0);
  if (action === 'rewrite') setTimeout(() => generateRewrite({ force: Boolean(state.rewrite) }), 0);
  if (action === 'onepage') setTimeout(() => generateOnepage({ force: Boolean(state.onepage) }), 0);
  if (action === 'agent' && text) setTimeout(() => sendAgentMessage(text), 0);
}

function saveAiProfileFromForm({ silent = false } = {}) {
  const profile = readAiProfileForm();
  if (!profile.name || !profile.baseUrl || !profile.model) {
    toast('请填写配置名称、Base URL 和模型');
    return null;
  }

  const exists = state.aiProfiles.some(item => item.id === profile.id);
  let nextProfiles = exists
    ? state.aiProfiles.map(item => (item.id === profile.id ? profile : item))
    : [...state.aiProfiles, profile];
  if (profile.isDefault || !nextProfiles.some(item => item.isDefault)) {
    nextProfiles = nextProfiles.map(item => ({ ...item, isDefault: item.id === profile.id }));
  }
  state.aiProfiles = ensureSingleDefault(nextProfiles);
  state.activeAiProfileId = profile.id;
  if (state.aiConfigReason) setAiProfileForPurpose(state.aiConfigReason, profile.id);
  state.editingAiProfileId = profile.id;
  persistAiProfiles();
  const finishedDraft = Boolean(state.aiDraftProfile);
  const draftOpenedModal = state.aiDraftOpenedModal;
  if (finishedDraft) setAiDraftMode(null);
  renderAiSettings();
  if (!silent) toast(finishedDraft ? 'AI 配置已新增' : 'AI 配置已保存');
  if (finishedDraft && draftOpenedModal && !state.pendingAiAction) {
    closeAiConfigModal();
    return profile;
  }
  const reasonConfig = state.aiConfigReason ? aiConfigForPurpose(state.aiConfigReason) : currentAiConfig();
  if (hasUsableAiConfig(reasonConfig) && state.pendingAiAction) {
    closeAiConfigModal();
    runPendingAiAction();
  }
  return profile;
}

function setAiTemplatesExpanded(expanded) {
  const toggle = $('#ai-template-toggle');
  const list = $('#ai-template-list');
  if (!toggle || !list) return;
  toggle.setAttribute('aria-expanded', String(expanded));
  list.hidden = !expanded;
}

const AI_CONFIG_MODAL_COPY = {
  edit: {
    title: 'AI 模型配置',
    desc: '站点默认 AI 由服务器统一管理并供自动草稿复用；个人 API Key 仅作为可选覆盖。',
  },
  add: {
    title: '新增 AI 配置',
    desc: '选择模板或手动填写，保存后才会加入配置列表；API Key 只保存在当前浏览器。',
  },
};

// A draft profile lives only in state until saved, so closing the add dialog discards it.
function setAiDraftMode(draft, { openedModal = false } = {}) {
  state.aiDraftProfile = draft || null;
  state.aiDraftOpenedModal = Boolean(draft) && openedModal;
  if (!draft && !state.aiProfiles.some(item => item.id === state.editingAiProfileId)) {
    state.editingAiProfileId = currentAiProfile().id;
  }
  const copy = draft ? AI_CONFIG_MODAL_COPY.add : AI_CONFIG_MODAL_COPY.edit;
  $('.ai-config-box')?.classList.toggle('is-adding', Boolean(draft));
  $('#ai-config-title').textContent = copy.title;
  $('#ai-config-desc').textContent = copy.desc;
}

function addAiProfile() {
  if (!requireAuth('login')) {
    toast('登录后可以配置自己的 API Key');
    return;
  }
  const draft = createProfileFromPreset(DEFAULT_AI_PRESET_ID, {
    name: `DeepSeek ${state.aiProfiles.length + 1}`,
    isDefault: state.aiProfiles.length === 0,
  });
  const modal = $('#ai-config-modal');
  const openedModal = modal.classList.contains('hidden');
  setAiDraftMode(draft, { openedModal });
  state.editingAiProfileId = draft.id;
  mountAiConfigPanel('modal');
  setAiTemplatesExpanded(true);
  renderAiSettings();
  modal.classList.remove('hidden');
  setTimeout(() => $('#ai-api-key')?.focus(), 30);
}

async function deleteAiProfile() {
  const profile = getEditingAiProfile();
  if (!profile || state.aiProfiles.length <= 1) return;
  const ok = await showConfirmDialog({
    title: '删除 AI 配置',
    message: `确定删除「${profile.name}」吗？使用这个配置的翻译、创作草稿、速览和对话会切回默认配置。`,
    confirmText: '删除',
    danger: true,
  });
  if (!ok) return;
  state.aiProfiles = ensureSingleDefault(state.aiProfiles.filter(item => item.id !== profile.id));
  state.activeAiProfileId = (state.aiProfiles.find(item => item.isDefault) || state.aiProfiles[0]).id;
  if (!state.aiProfiles.some(item => item.id === state.translationAiProfileId)) state.translationAiProfileId = defaultAiProfileId('translation', state.activeAiProfileId);
  if (!state.aiProfiles.some(item => item.id === state.rewriteAiProfileId)) state.rewriteAiProfileId = defaultAiProfileId('rewrite', state.activeAiProfileId);
  if (!state.aiProfiles.some(item => item.id === state.agentAiProfileId)) state.agentAiProfileId = defaultAiProfileId('agent', state.activeAiProfileId);
  state.onepageAiProfileId = storedOnepageAiProfileId();
  state.editingAiProfileId = state.activeAiProfileId;
  persistAiProfiles();
  renderAiSettings();
  toast('AI 配置已删除');
}

function openAiConfigModal(reason = '', pendingAction = '', pendingText = '') {
  if (!requireAuth('login')) {
    toast('登录后可以配置自己的 API Key');
    return false;
  }
  state.aiConfigReason = reason;
  state.pendingAiAction = pendingAction || '';
  state.pendingAgentText = pendingText || '';
  setAiDraftMode(null);
  mountAiConfigPanel('modal');
  renderAiSettings();
  $('#ai-config-modal').classList.remove('hidden');
  const config = currentAiConfig();
  setTimeout(() => {
    const target = hasUsableAiConfig(config) ? $('#ai-model') : $('#ai-api-key');
    if (target) target.focus();
  }, 30);
  return true;
}

function closeAiConfigModal() {
  $('#ai-config-modal').classList.add('hidden');
  state.aiConfigReason = '';
  setAiDraftMode(null);
  if (state.workspacePage === 'dashboard' && state.dashboardTab === 'reading') {
    mountAiConfigPanel('dashboard');
  }
  renderAiSettings();
}

async function fetchAiModels() {
  if (!requireAuth('login')) return;
  const profile = readAiProfileForm();
  const config = configFromProfile(profile);
  if (!config.apiKey || !config.baseUrl) {
    toast('请先填写 API Key 和 Base URL');
    return;
  }
  const btn = $('#ai-fetch-models');
  btn.disabled = true;
  btn.textContent = '获取中…';
  $('#ai-config-note').textContent = '正在读取模型列表…';
  try {
    const data = await api('/api/ai/models', {
      method: 'POST',
      aiConfig: config,
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const models = data.models || [];
    if (!models.length) {
      $('#ai-config-note').textContent = '连接成功，但接口没有返回模型列表。';
      return;
    }
    state.aiFetchedModels = models;
    const modelFilter = $('#ai-model-filter');
    modelFilter.value = '';
    modelFilter.classList.toggle('hidden', models.length < 12);
    renderAiModelOptions();
    $('#ai-config-note').textContent = `已获取 ${models.length} 个模型，从下拉框里选择要用的模型。`;
  } catch (err) {
    $('#ai-config-note').textContent = err.message;
    toast('获取模型失败: ' + err.message, 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = '获取模型';
  }
}

async function testAiConnection() {
  if (!requireAuth('login')) return;
  const profile = readAiProfileForm();
  const config = configFromProfile(profile);
  if (!hasUsableAiConfig(config)) {
    toast('请先填写 API Key、Base URL 和模型');
    return;
  }
  const btn = $('#ai-test');
  btn.disabled = true;
  btn.textContent = '测试中…';
  $('#ai-config-note').textContent = '正在测试模型连接…';
  try {
    const data = await api('/api/ai/test', {
      method: 'POST',
      aiConfig: config,
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    $('#ai-config-note').textContent = `连接成功：${data.model || config.model} · ${data.latencyMs || data.latency_ms || '-'}ms`;
    toast('连接成功');
  } catch (err) {
    $('#ai-config-note').textContent = err.message;
    toast('连接测试失败: ' + err.message, 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = '测试连接';
  }
}

function setContextPanel(panel = 'agent', { persist = true, expand = false } = {}) {
  const next = panel === 'annotations' ? 'annotations' : 'agent';
  state.contextPanel = next;
  if (persist) storage.removeItem('qm_context_panel');
  const isAgent = next === 'agent';
  $('#context-tab-agent')?.classList.toggle('active', isAgent);
  $('#context-tab-agent')?.setAttribute('aria-pressed', isAgent ? 'true' : 'false');
  $('#context-tab-annotations')?.classList.toggle('active', !isAgent);
  $('#context-tab-annotations')?.setAttribute('aria-pressed', isAgent ? 'false' : 'true');
  $('#agent-side-panel')?.classList.toggle('hidden', !isAgent);
  $('#annotation-side-panel')?.classList.toggle('hidden', isAgent);
  $('#app')?.classList.toggle('context-agent-active', isAgent);
  $('#app')?.classList.toggle('context-annotations-active', !isAgent);
  if (expand) {
    state.agentSessionExpanded = true;
    setAgentCollapsed(false, { persist: contextPreferenceAppliesAtCurrentViewport() });
  }
  renderAnnotations();
  renderAgentContextStrip();
}

function setAgentCollapsed(collapsed, { persist: shouldPersist = true, auto = false } = {}) {
  const next = Boolean(collapsed);
  if (!next && state.readerImmersive) setReaderImmersive(false);
  if (shouldPersist) {
    state.agentPreferenceCollapsed = next;
    storage.setItem('qm_agent_collapsed', next ? '1' : '0');
  }
  state.agentCollapsed = next;
  state.agentAutoCollapsed = Boolean(next && auto);
  if (!next && shouldCollapseLeftForContext()) {
    setLeftCollapsed(true, { persist: false, auto: true, normalize: false });
  } else if (next && state.leftAutoCollapsed) {
    setLeftCollapsed(state.leftPreferenceCollapsed, { persist: false, normalize: false });
  }
  $('#app').classList.toggle('agent-collapsed', next);
  if (next) $('#app').style.removeProperty('--agent-width');
  const hasEntry = Boolean(state.activeEntry);
  const opener = $('#agent-open');
  if (opener) {
    opener.classList.toggle('hidden', !next || !hasEntry);
    setElementIcon(opener, 'tool-panel-right');
    opener.title = '展开 AI 侧栏';
    opener.setAttribute('aria-label', '展开 AI 侧栏');
  }
  const closer = $('#context-close');
  if (closer) {
    setElementIcon(closer, 'tool-panel-right');
    closer.title = '收起 AI 侧栏';
    closer.setAttribute('aria-label', '收起 AI 侧栏');
  }
  if (!next && state.contextPaneWidth) setContextPaneWidth(state.contextPaneWidth, { persist: false });
  updateSeparatorMetrics();
}

function setSidebarCollapsed(collapsed) {
  state.sidebarCollapsed = collapsed;
  storage.setItem('qm_sidebar_collapsed', collapsed ? '1' : '0');
  $('#app').classList.toggle('sidebar-collapsed', collapsed);
  normalizeReaderWorkbenchLayout({ force: true });
  updateSeparatorMetrics();
}

function renderLeftCollapseToggle() {
  const toggle = $('#left-collapse-toggle');
  if (!toggle) return;
  const effectivelyCollapsed = Boolean(state.leftCollapsed || (state.readerImmersive && state.activeEntry));
  setElementIcon(toggle, 'tool-panel-left');
  toggle.title = effectivelyCollapsed ? '展开左侧' : '收起左侧';
  toggle.setAttribute('aria-label', toggle.title);
  toggle.setAttribute('aria-pressed', effectivelyCollapsed ? 'true' : 'false');
}

function setLeftCollapsed(collapsed, { persist: shouldPersist = true, auto = false, normalize = true } = {}) {
  if (!collapsed && state.readerImmersive) setReaderImmersive(false);
  state.leftCollapsed = Boolean(collapsed);
  state.leftAutoCollapsed = Boolean(state.leftCollapsed && auto);
  if (shouldPersist) {
    state.leftPreferenceCollapsed = state.leftCollapsed;
    storage.setItem('qm_left_collapsed', state.leftCollapsed ? '1' : '0');
  }
  $('#app').classList.toggle('left-collapsed', state.leftCollapsed);
  renderLeftCollapseToggle();
  if (!state.leftCollapsed) {
    const storedEntryWidth = readStoredNumber('qm_entry_pane_width');
    if (storedEntryWidth) state.entryPaneWidth = storedEntryWidth;
    if (normalize) normalizeReaderWorkbenchLayout({ force: true });
    if (state.entryPaneWidth) setEntryPaneWidth(state.entryPaneWidth, { persist: false });
    if (state.contextPaneWidth) setContextPaneWidth(state.contextPaneWidth, { persist: false });
  }
  updateSeparatorMetrics();
}

function readerWorkbenchWidthBudget({ includeContext = !state.agentCollapsed } = {}) {
  const sidebarWidth = state.leftCollapsed ? 0 : (state.sidebarCollapsed ? 64 : 264);
  const entryWidth = state.leftCollapsed ? 0 : ENTRY_PANE_MIN_WIDTH;
  const listResizerWidth = state.leftCollapsed ? 0 : 4;
  const contextWidth = includeContext ? CONTEXT_PANE_MIN_WIDTH : 0;
  const contextResizerWidth = includeContext ? 4 : 0;
  return sidebarWidth + entryWidth + listResizerWidth + minimumReaderPaneWidth() + contextResizerWidth + contextWidth;
}

function shouldAutoCollapseContext() {
  if (!state.activeEntry || state.readerImmersive || state.leftCollapsed || state.agentPreferenceCollapsed) return false;
  if (responsiveLayoutBand() !== 'desktop') return false;
  return viewportWidth() < readerWorkbenchWidthBudget({ includeContext: true });
}

function shouldCollapseLeftForContext() {
  if (!state.activeEntry || state.readerImmersive || state.leftCollapsed) return false;
  if (responsiveLayoutBand() !== 'desktop') return false;
  return viewportWidth() < readerWorkbenchWidthBudget({ includeContext: true });
}

function normalizeReaderWorkbenchLayout({ force = false, preserveExpanded = false } = {}) {
  const band = responsiveLayoutBand();
  const bandChanged = state.readerLayoutBand !== band;
  state.readerLayoutBand = band;
  if (state.leftAutoCollapsed && band !== 'desktop') {
    setLeftCollapsed(state.leftPreferenceCollapsed, { persist: false, normalize: false });
  }
  const target = readerContextTarget({
    band,
    hasEntry: Boolean(state.activeEntry),
    immersive: state.readerImmersive,
    preserveExpanded: preserveExpanded || state.agentSessionExpanded,
    preferenceCollapsed: state.agentPreferenceCollapsed,
    insufficient: shouldAutoCollapseContext(),
  });
  if (!target) return;
  if (!force && !bandChanged) {
    if (band !== 'desktop') return;
    if (target.collapsed === state.agentCollapsed && target.auto === state.agentAutoCollapsed) return;
  }
  setAgentCollapsed(target.collapsed, { persist: false, auto: target.auto });
}

function entryPaneWidthBounds() {
  if (state.leftCollapsed && $('#app')?.classList.contains('reading')) return { min: 0, max: 0 };
  const viewport = window.innerWidth || document.documentElement.clientWidth || 1280;
  let max = Math.min(ENTRY_PANE_MAX_WIDTH, Math.max(ENTRY_PANE_MIN_WIDTH, Math.floor(viewport * 0.45)));
  if (state.activeEntry && viewport > 980) {
    const sidebarWidth = visibleElementWidth('#sidebar', state.sidebarCollapsed ? 64 : 264);
    const agentWidth = state.agentCollapsed ? 0 : visibleElementWidth('#agent-pane', state.contextPaneWidth || CONTEXT_PANE_MIN_WIDTH);
    const listResizerWidth = visibleElementWidth('#list-resizer', 4);
    const contextResizerWidth = state.agentCollapsed ? 0 : visibleElementWidth('#context-resizer', 4);
    const available = viewport - sidebarWidth - agentWidth - listResizerWidth - contextResizerWidth - minimumReaderPaneWidth();
    max = Math.min(max, Math.max(ENTRY_PANE_MIN_WIDTH, Math.floor(available)));
  }
  const min = Math.min(ENTRY_PANE_MIN_WIDTH, Math.max(0, max));
  return { min, max: Math.max(min, max) };
}

function clampEntryPaneWidth(width) {
  const n = Number(width);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const bounds = entryPaneWidthBounds();
  return Math.min(bounds.max, Math.max(bounds.min, Math.round(n)));
}

function setEntryPaneWidth(width, { persist: shouldPersist = true } = {}) {
  if (state.leftCollapsed && $('#app')?.classList.contains('reading')) return;
  const next = clampEntryPaneWidth(width);
  state.entryPaneWidth = next;
  if (next) {
    $('#app').style.setProperty('--entry-width', `${next}px`);
    if (shouldPersist) storage.setItem('qm_entry_pane_width', String(next));
  } else {
    $('#app').style.removeProperty('--entry-width');
    if (shouldPersist) storage.removeItem('qm_entry_pane_width');
  }
  updateSeparatorMetrics();
}

function visibleElementWidth(selector, fallback = 0) {
  const el = $(selector);
  if (!el) return fallback;
  const style = getComputedStyle(el);
  if (style.display === 'none') return 0;
  const width = el.getBoundingClientRect().width;
  return Number.isFinite(width) && width > 0 ? width : fallback;
}

function minimumReaderPaneWidth() {
  const viewport = viewportWidth();
  if (viewport <= 980) return 0;
  if (viewport <= 1280) return 640;
  if (viewport <= 1500) return 700;
  return READER_PANE_MIN_WIDTH;
}

function contextPaneWidthBounds() {
  const viewport = window.innerWidth || document.documentElement.clientWidth || 1280;
  let max = Math.min(CONTEXT_PANE_MAX_WIDTH, Math.max(CONTEXT_PANE_MIN_WIDTH, Math.floor(viewport * 0.36)));
  if (state.activeEntry && viewport > 980) {
    const sidebarWidth = visibleElementWidth('#sidebar', state.sidebarCollapsed ? 64 : 264);
    const entryWidth = visibleElementWidth('#entry-pane', state.entryPaneWidth || ENTRY_PANE_MIN_WIDTH);
    const listResizerWidth = visibleElementWidth('#list-resizer', 4);
    const contextResizerWidth = visibleElementWidth('#context-resizer', 4);
    const available = viewport - sidebarWidth - entryWidth - listResizerWidth - contextResizerWidth - minimumReaderPaneWidth();
    max = Math.min(max, Math.max(0, Math.floor(available)));
  }
  const min = Math.min(CONTEXT_PANE_MIN_WIDTH, Math.max(0, max));
  return { min, max: Math.max(min, max) };
}

function clampContextPaneWidth(width) {
  const n = Number(width);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const bounds = contextPaneWidthBounds();
  return Math.min(bounds.max, Math.max(bounds.min, Math.round(n)));
}

function setContextPaneWidth(width, { persist: shouldPersist = true } = {}) {
  if (state.agentCollapsed) {
    const n = Number(width);
    if (Number.isFinite(n) && n > 0) state.contextPaneWidth = Math.round(n);
    $('#app').style.removeProperty('--agent-width');
    updateSeparatorMetrics();
    return;
  }
  const next = clampContextPaneWidth(width);
  state.contextPaneWidth = next;
  if (next) {
    $('#app').style.setProperty('--agent-width', `${next}px`);
    if (shouldPersist) storage.setItem('qm_context_pane_width', String(next));
  } else {
    $('#app').style.removeProperty('--agent-width');
    if (shouldPersist) storage.removeItem('qm_context_pane_width');
  }
  updateSeparatorMetrics();
}

function updateSeparatorMetrics() {
  const listResizer = $('#list-resizer');
  if (listResizer) {
    const bounds = entryPaneWidthBounds();
    const current = state.leftCollapsed ? 0 : Math.round(visibleElementWidth('#entry-pane', state.entryPaneWidth || ENTRY_PANE_MIN_WIDTH));
    listResizer.setAttribute('aria-controls', 'entry-pane');
    listResizer.setAttribute('aria-valuemin', String(bounds.min));
    listResizer.setAttribute('aria-valuemax', String(bounds.max));
    listResizer.setAttribute('aria-valuenow', String(current));
  }
  const contextResizer = $('#context-resizer');
  if (contextResizer) {
    const bounds = contextPaneWidthBounds();
    const current = state.agentCollapsed ? 0 : Math.round(visibleElementWidth('#agent-pane', state.contextPaneWidth || CONTEXT_PANE_MIN_WIDTH));
    contextResizer.setAttribute('aria-controls', 'agent-pane');
    contextResizer.setAttribute('aria-valuemin', String(bounds.min));
    contextResizer.setAttribute('aria-valuemax', String(bounds.max));
    contextResizer.setAttribute('aria-valuenow', String(current));
  }
}

function setupListResizer() {
  const resizer = $('#list-resizer');
  if (!resizer) return;
  let dragging = false;
  const resizeTo = (clientX) => {
    const entryRect = $('#entry-pane').getBoundingClientRect();
    setEntryPaneWidth(clientX - entryRect.left);
  };
  resizer.addEventListener('pointerdown', (e) => {
    if ((window.innerWidth || 0) <= 980) return;
    dragging = true;
    $('#app').classList.add('is-resizing');
    resizer.setPointerCapture?.(e.pointerId);
    resizeTo(e.clientX);
    e.preventDefault();
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    resizeTo(e.clientX);
  });
  window.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    $('#app').classList.remove('is-resizing');
  });
  resizer.addEventListener('dblclick', () => setEntryPaneWidth(0));
  resizer.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const bounds = entryPaneWidthBounds();
    const current = state.entryPaneWidth || $('#entry-pane').getBoundingClientRect().width;
    if (e.key === 'Home') setEntryPaneWidth(bounds.min);
    if (e.key === 'End') setEntryPaneWidth(bounds.max);
    if (e.key === 'ArrowLeft') setEntryPaneWidth(current - 24);
    if (e.key === 'ArrowRight') setEntryPaneWidth(current + 24);
  });
}

function setupContextResizer() {
  const resizer = $('#context-resizer');
  if (!resizer) return;
  let dragging = false;
  const resizeTo = (clientX) => {
    const appRect = $('#app').getBoundingClientRect();
    setContextPaneWidth(appRect.right - clientX);
  };
  resizer.addEventListener('pointerdown', (e) => {
    if ((window.innerWidth || 0) <= 980 || state.agentCollapsed) return;
    dragging = true;
    $('#app').classList.add('is-context-resizing');
    resizer.setPointerCapture?.(e.pointerId);
    resizeTo(e.clientX);
    e.preventDefault();
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    resizeTo(e.clientX);
  });
  window.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    $('#app').classList.remove('is-context-resizing');
  });
  resizer.addEventListener('dblclick', () => setContextPaneWidth(0));
  resizer.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const bounds = contextPaneWidthBounds();
    const current = state.contextPaneWidth || $('#agent-pane').getBoundingClientRect().width;
    if (e.key === 'Home') setContextPaneWidth(bounds.min);
    if (e.key === 'End') setContextPaneWidth(bounds.max);
    if (e.key === 'ArrowLeft') setContextPaneWidth(current + 24);
    if (e.key === 'ArrowRight') setContextPaneWidth(current - 24);
  });
}

/* ---------- Events ---------- */
$('#brand-home').onclick = goHomeAll;
$$('.sidebar-type-btn[data-sidebar-category]').forEach(btn => {
  btn.onclick = () => selectCategory(btn.dataset.sidebarCategory);
});
$$('.view-btn[data-view]').forEach(b => b.onclick = () => selectView(b.dataset.view));
const navMoreToggle = $('#nav-more-toggle');
if (navMoreToggle) navMoreToggle.onclick = () => {
  state.sidebarMoreOpen = !state.sidebarMoreOpen;
  storage.setItem('qm_sidebar_more_open', state.sidebarMoreOpen ? '1' : '0');
  renderSidebarMore();
};
const leftCollapseToggle = $('#left-collapse-toggle');
if (leftCollapseToggle) {
  leftCollapseToggle.onclick = () => {
    if (state.readerImmersive) {
      setLeftCollapsed(false);
      return;
    }
    setLeftCollapsed(!state.leftCollapsed);
  };
}
/* Phones and narrow windows show the sidebar as an icon rail. The expand toggle lays the full
   sidebar (source names, labels, counts) over the list as a drawer; picking anything closes it. */
const SIDEBAR_RAIL_QUERY = '(max-width: 980px)';
const SIDEBAR_DRAWER_CLOSERS = '.feed-item, .sidebar-type-btn, .view-btn, #brand-home, #source-discovery-open, #auth-open, #account-info';

function isSidebarRailViewport() {
  return Boolean(window.matchMedia && window.matchMedia(SIDEBAR_RAIL_QUERY).matches);
}

function setSidebarExpanded(expanded, { restoreFocus = false } = {}) {
  const open = Boolean(expanded) && isSidebarRailViewport();
  const app = $('#app');
  if (!app || app.classList.contains('sidebar-expanded') === open) return;
  app.classList.toggle('sidebar-expanded', open);
  const scrim = $('#sidebar-scrim');
  if (scrim) scrim.hidden = !open;
  const toggle = $('#sidebar-expand');
  if (toggle) {
    setElementIcon(toggle, open ? 'tool-sidebar-close' : 'tool-sidebar-open');
    toggle.title = open ? '收起侧栏' : '展开侧栏';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open && restoreFocus) toggle.focus();
  }
}

$('#sidebar-expand')?.addEventListener('click', () => {
  setSidebarExpanded(!$('#app').classList.contains('sidebar-expanded'));
});
$('#sidebar-scrim')?.addEventListener('click', () => setSidebarExpanded(false));
$('#sidebar')?.addEventListener('click', event => {
  if (!$('#app').classList.contains('sidebar-expanded')) return;
  if (event.target.closest?.(SIDEBAR_DRAWER_CLOSERS)) setSidebarExpanded(false);
});
window.matchMedia?.(SIDEBAR_RAIL_QUERY).addEventListener?.('change', event => {
  if (!event.matches) setSidebarExpanded(false);
});

$('#asset-dashboard-open').onclick = () => {
  state.assetSort = 'latest';
  selectAssetFilter(null);
};
$('#asset-dashboard-helpful').onclick = () => {
  state.assetFilter = null;
  selectAssetSort('helpful');
};
$('#asset-dashboard').onclick = (e) => {
  const btn = e.target.closest('[data-asset-filter]');
  if (!btn || btn.disabled) return;
  selectAssetFilter(btn.dataset.assetFilter);
};
$('#asset-activity-strip').onclick = async (e) => {
  const copy = e.target.closest('[data-asset-copy-list]');
  if (copy) {
    copyText(listUrlFor('assets', state.assetFilter).href, '资产页链接已复制');
    return;
  }
  const filter = e.target.closest('[data-asset-strip-filter]');
  if (filter && !filter.disabled) {
    selectAssetFilter(filter.dataset.assetStripFilter || null);
    return;
  }
  const sort = e.target.closest('[data-asset-sort]');
  if (sort) {
    selectAssetSort(sort.dataset.assetSort || 'latest');
    return;
  }
  const contributorSort = e.target.closest('[data-contributor-sort]');
  if (contributorSort) {
    selectContributorSort(contributorSort.dataset.contributorSort || 'latest');
    return;
  }
  const all = e.target.closest('[data-asset-open-all]');
  if (all) {
    selectAssetFilter(null);
    return;
  }
  const btn = e.target.closest('[data-asset-entry]');
  await openAssetActivityButton(btn);
};
$('#entry-pane-tabs').onclick = (e) => {
  const btn = e.target.closest('[data-home-tab]');
  if (!btn) return;
  state.homeTab = btn.dataset.homeTab === 'assets' ? 'assets' : 'entries';
  storage.setItem('qm_home_tab', state.homeTab);
  renderList();
};
$$('[data-list-sort]').forEach(btn => {
  btn.onclick = () => selectListSort(btn.dataset.listSort);
});
$('#unread-only-btn').onclick = toggleUnreadOnly;
$('#entry-list').onclick = async (e) => {
  const all = e.target.closest('[data-asset-open-all]');
  if (all) {
    selectAssetFilter(null);
    return;
  }
  const btn = e.target.closest('.home-asset-activity-list [data-asset-entry]');
  if (!btn) return;
  await openAssetActivityButton(btn);
};
$('#source-refresh-btn').onclick = refreshCurrentScope;
$('#reader-pane').addEventListener('pointerdown', (e) => {
  if (articleContentLinkFromTarget(e.target)) suppressAnnotationPopoverForLink();
}, true);
$('#reader-pane').addEventListener('click', (e) => {
  const anchor = articleContentLinkFromTarget(e.target);
  if (!anchor) return;
  suppressAnnotationPopoverForLink();
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  if (!showArticleLinkMenu(anchor, e)) return;
  e.preventDefault();
  e.stopPropagation();
});
$('#article-link-open').onclick = openArticleLinkInWindow;
$('#article-link-submit').onclick = submitArticleLinkToSite;
$('#mark-read-btn').onclick = async () => {
  const scope = currentEntryScopeLabel();
  const ids = visibleEntries().map(e => e.id);
  ids.forEach(id => state.read.add(id));
  persist();
  updateListTitle();
  renderEntryStateUi();
  if (state.me && ids.length) {
    try {
      await api('/api/me/entry-states/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entryIds: ids }),
      });
    } catch (err) {
      toast('同步已读失败: ' + err.message, 4000);
      return;
    }
  }
  toast(ids.length ? `${scope}中的可见文章已标为已读` : '当前没有需要标记的文章');
};
$('#reader-unread').onclick = () => {
  const e = state.activeEntry;
  if (!e) return;
  const nextRead = !state.read.has(e.id);
  nextRead ? state.read.add(e.id) : state.read.delete(e.id);
  persist();
  renderEntryStateUi();
  syncEntryState(e.id, { read: nextRead });
  toast(nextRead ? '已标为已读' : '已标为未读');
};
$('#reader-star').onclick = () => {
  const e = state.activeEntry;
  if (!e) return;
  const nextStarred = !state.starred.has(e.id);
  nextStarred ? state.starred.add(e.id) : state.starred.delete(e.id);
  persist();
  renderEntryStateUi();
  syncEntryState(e.id, { starred: nextStarred });
};
async function setReaderReaction(reaction) {
  const entry = state.activeEntry;
  if (!entry) return;
  if (!requireAuth('login')) return;
  const stats = entryStats(entry);
  const next = stats.reactionByMe === reaction ? '' : reaction;
  try {
    const data = await api(`/api/entry/${encodeURIComponent(entry.id)}/reaction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reaction: next }),
    });
    if (data.stats) mergeEntryStats(entry.id, data.stats);
    toast(next === 'like' ? '已点赞' : next === 'dislike' ? '已记录负反馈' : '已取消反馈');
  } catch (err) {
    toast('反馈失败: ' + err.message, 5000);
  }
}

async function deleteCurrentEntry() {
  const entry = state.activeEntry;
  if (!entry || !isAdmin()) return;
  const title = entry.titleZh || entry.title || '这篇文章';
  const ok = await showConfirmDialog({
    title: '删除页面',
    message: `确认删除《${title}》？这会从前台列表、文章页、公开资产目录中隐藏该页面；已沉淀的翻译、点评、划线和对话数据不会被清空。`,
    confirmText: '删除页面',
    danger: true,
  });
  if (!ok) return;
  const btn = $('#reader-delete');
  if (btn) {
    btn.disabled = true;
    setButtonIconLabel(btn, 'loader-circle', '删除中…', { className: 'app-icon app-icon-spin' });
  }
  try {
    await api(`/api/entry/${encodeURIComponent(entry.id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'admin front-end delete' }),
    });
    state.entries = state.entries.filter(item => item.id !== entry.id);
    contentCache.delete(entry.id);
    state.read.delete(entry.id);
    state.starred.delete(entry.id);
    state.history.delete(entry.id);
    persist();
    await Promise.all([loadSources(), loadEntries(), loadContributors()]);
    closeReaderFromRoute();
    updateListTitle();
    renderList();
    renderSidebar();
    toast('页面已删除');
  } catch (err) {
    toast('删除失败: ' + err.message, 5000);
  } finally {
    if (btn) {
      btn.disabled = false;
      setButtonIconLabel(btn, 'tool-delete', '删除页面');
    }
    renderAdminEntryControls();
  }
}

$('#reader-like').onclick = () => setReaderReaction('like');
const readerFetchOriginal = $('#reader-fetch-original');
if (readerFetchOriginal) readerFetchOriginal.onclick = fetchOriginalContent;
$('#reader-delete').onclick = deleteCurrentEntry;
$('#reader-copy-link').onclick = () => {
  copyReaderContent();
};
$('#reader-prefs-toggle').onclick = () => setReaderPrefsOpen(!state.readerPrefsOpen);
function setReaderMoreOpen(open, { restoreFocus = false } = {}) {
  const wrap = document.querySelector('#reader-pane .reader-more');
  const toggle = $('#reader-more-toggle');
  if (!wrap || !toggle) return;
  const wasOpen = wrap.classList.contains('open');
  wrap.classList.toggle('open', Boolean(open));
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (!open && wasOpen && restoreFocus) toggle.focus();
}
$('#reader-more-toggle').onclick = () => {
  setReaderMoreOpen(!document.querySelector('#reader-pane .reader-more')?.classList.contains('open'));
};
// Any action picked from the menu closes it; the prefs panel then opens under the topbar on its own.
$('#reader-more-menu').addEventListener('click', (e) => {
  if (e.target.closest('.reader-toolbar-icon')) setReaderMoreOpen(false);
});
$('#reader-prefs-close').onclick = () => setReaderPrefsOpen(false);
const readerAssetsToggle = $('#reader-assets-toggle');
if (readerAssetsToggle) readerAssetsToggle.onclick = () => setReaderAssetsExpanded(!state.readerAssetsExpanded);
$('#reader-toc').onclick = (e) => {
  const link = e.target.closest('a[href^="#reader-section-"]');
  if (!link) return;
  e.preventDefault();
  scrollReaderTarget(link.getAttribute('href'), { offset: 58 });
};
$('#reader-assets').onclick = (e) => {
  const btn = e.target.closest('[data-asset]');
  if (!btn) return;
  jumpToArticleAsset(btn.dataset.asset);
};
$('#reader-asset-summary').onclick = (e) => {
  const copy = e.target.closest('[data-asset-copy]');
  if (copy) {
    copyArticleAssetLink(copy.dataset.assetCopy);
    return;
  }
  const btn = e.target.closest('[data-asset-summary]');
  if (!btn) return;
  jumpToArticleAsset(btn.dataset.assetSummary);
};
$('#reader-bilingual').onclick = () => generateTranslation({ force: Boolean(state.translation) });
$('#reader-rewrite').onclick = () => generateRewrite({ force: Boolean(state.rewrite) });
$('#reader-onepage').onclick = () => generateOnepage({ force: Boolean(state.onepage) });
$('#onepage-publish').onclick = publishOnepage;
$('#onepage-share').onclick = shareOnepage;
$('#translation-helpful').onclick = () => toggleEntryAssetHelpful('translation');
$('#rewrite-helpful').onclick = () => toggleEntryAssetHelpful('rewrite');
$('#onepage-helpful').onclick = () => toggleEntryAssetHelpful('onepage');
$('#translation-view-toggle').onclick = () => {
  state.translationCompare = !state.translationCompare;
  renderTranslation(state.translation);
};
$('#translation-copy').onclick = copyTranslationText;
$('#rewrite-copy').onclick = copyRewriteText;
$('#onepage-copy').onclick = copyOnepageText;
$$('.reader-tab').forEach(btn => {
  btn.onclick = () => handleReaderTab(btn.dataset.tab);
});
$('.reader-tabs').onkeydown = handleReaderTabKeydown;
document.addEventListener('mouseup', (e) => {
  if (e.target.closest('#annotation-popover, #article-link-menu, #agent-pane, #my-dashboard-page, #contributor-page')) return;
  if (articleContentLinkFromTarget(e.target)) {
    suppressAnnotationPopoverForLink();
    return;
  }
  setTimeout(maybeOpenAnnotationPopover, 0);
});
document.addEventListener('selectionchange', () => {
  if (!window.getSelection()?.isCollapsed) return;
  if ($('#annotation-popover')?.contains(document.activeElement)) return;
  hideAnnotationPopover();
});
$('#annotation-popover-copy').onclick = copyAnnotationSelection;
$('#annotation-popover-send-ai').onclick = sendAnnotationDraftToAgent;
$('#annotation-popover-submit').onclick = submitAnnotationDraft;
$('#annotation-popover-input').oncopy = handleAnnotationDraftCopy;
$('#annotation-popover-input').onkeydown = (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    hideAnnotationPopover();
  }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    submitAnnotationDraft();
  }
};
function setAnnotationSurfaceFilter(value) {
  state.annotationFilter = value === 'all' || ANNOTATION_SURFACES.includes(value) ? value : 'all';
  storage.setItem('qm_annotation_filter', state.annotationFilter);
  renderAnnotations();
}

$('#annotation-surface-filter').onchange = (e) => {
  setAnnotationSurfaceFilter(e.target.value);
};
$$('[data-context-panel]').forEach(btn => {
  btn.onclick = () => setContextPanel(btn.dataset.contextPanel, { expand: true });
});
$('#context-close').onclick = (e) => {
  state.agentSessionExpanded = false;
  const hadFocus = document.activeElement === e.currentTarget;
  setAgentCollapsed(true, { persist: contextPreferenceAppliesAtCurrentViewport() });
  // The two pane toggles replace each other in place; keep keyboard focus on the visible one.
  const opener = $('#agent-open');
  if (hadFocus && opener && !opener.classList.contains('hidden')) opener.focus();
};
const articleInfoBody = $('#article-info-body');
if (articleInfoBody) {
  articleInfoBody.onclick = (e) => {
    const copy = e.target.closest('[data-info-copy]');
    if (copy) {
      copyText(copy.dataset.infoCopy || readerUrlFor().href, '文章链接已复制');
      return;
    }
    const fetchBtn = e.target.closest('[data-info-fetch-original]');
    if (fetchBtn && !fetchBtn.disabled) {
      fetchOriginalContent();
      return;
    }
    const asset = e.target.closest('[data-info-asset]');
    if (asset) jumpToArticleAsset(asset.dataset.infoAsset);
  };
}
$('#annotation-discussed-toggle').onclick = () => {
  state.annotationOnlyDiscussed = !state.annotationOnlyDiscussed;
  storage.setItem('qm_annotation_only_discussed', state.annotationOnlyDiscussed ? '1' : '0');
  renderAnnotations();
};
$('#annotation-nav').onclick = (e) => {
  const btn = e.target.closest('[data-annotation-jump]');
  if (btn) jumpToAnnotation(btn.dataset.annotationJump);
};
function handleAnnotationListClick(e) {
  const contributor = e.target.closest('[data-contributor-id]');
  if (contributor) {
    openContributor(contributor.dataset.contributorId);
    return;
  }
  if (e.target.closest('[data-annotation-login]')) {
    openAuth('login');
    return;
  }
  const helpful = e.target.closest('[data-annotation-helpful]');
  if (helpful) {
    toggleAnnotationHelpful(helpful.dataset.annotationHelpful);
    return;
  }
  const focus = e.target.closest('[data-annotation-focus]');
  if (focus) {
    jumpToAnnotation(focus.dataset.annotationFocus);
    return;
  }
  const sendAi = e.target.closest('[data-annotation-send-ai]');
  if (sendAi) {
    sendAnnotationToAgent(sendAi.dataset.annotationSendAi);
    return;
  }
  const link = e.target.closest('[data-annotation-link]');
  if (link) {
    copyAnnotationLink(link.dataset.annotationLink);
    return;
  }
  const copy = e.target.closest('[data-annotation-copy]');
  if (copy) {
    copyAnnotation(copy.dataset.annotationCopy);
    return;
  }
  const del = e.target.closest('[data-annotation-delete]');
  if (del) {
    deleteAnnotation(del.dataset.annotationDelete);
    return;
  }
  const item = e.target.closest('[data-annotation-item]');
  if (item && !e.target.closest('button,textarea,a,input,select')) {
    jumpToAnnotation(item.dataset.annotationItem);
  }
}
$('#annotations-list').onclick = handleAnnotationListClick;
$('#side-annotations-list').onclick = handleAnnotationListClick;
$$('.annotation-margin').forEach(el => {
  el.addEventListener('click', handleAnnotationListClick);
});

function handleAnnotationReplySubmit(e) {
  const form = e.target.closest('[data-annotation-reply-form]');
  if (!form) return;
  e.preventDefault();
  submitAnnotationReply(form.dataset.annotationReplyForm, form);
}
$('#annotations-list').onsubmit = handleAnnotationReplySubmit;
$('#side-annotations-list').onsubmit = handleAnnotationReplySubmit;
$$('.annotation-margin').forEach(el => {
  el.addEventListener('submit', handleAnnotationReplySubmit);
});

function handleAnnotationReplyInput(e) {
  const input = e.target.closest('.annotation-reply-form textarea');
  if (!input) return;
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 130)}px`;
}
$('#annotations-list').oninput = handleAnnotationReplyInput;
$('#side-annotations-list').oninput = handleAnnotationReplyInput;
$$('.annotation-margin').forEach(el => {
  el.addEventListener('input', handleAnnotationReplyInput);
});
$('#annotation-side-focus').onclick = () => {
  if (!state.activeEntry) return;
  if (state.activeAnnotationId) {
    jumpToAnnotation(state.activeAnnotationId);
    return;
  }
  document.getElementById('reader-annotations')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
};
$('#reader').onclick = (e) => {
  const mark = e.target.closest('.text-annotation-mark');
  if (mark) {
    jumpToAnnotation(mark.dataset.annotationId);
    return;
  }
  if (!e.target.closest('#annotation-popover')) hideAnnotationPopover();
};
$('#comment-form').onsubmit = (e) => {
  e.preventDefault();
  submitComment();
};
$('#comment-tools').onclick = (e) => {
  const btn = e.target.closest('[data-comment-template]');
  if (!btn) return;
  insertCommentTemplate(btn.dataset.commentTemplate);
};
$('#comment-input').oninput = autosizeCommentInput;
$('#comment-input').onkeydown = (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    submitComment();
  }
};
$('#comments-list').onclick = (e) => {
  const contributor = e.target.closest('[data-contributor-id]');
  if (contributor) {
    openContributor(contributor.dataset.contributorId);
    return;
  }
  const helpful = e.target.closest('[data-comment-helpful]');
  if (helpful) {
    toggleCommentHelpful(helpful.dataset.commentHelpful);
    return;
  }
  const link = e.target.closest('[data-comment-link]');
  if (link) {
    copyCommentLink(link.dataset.commentLink);
    return;
  }
  const sendAi = e.target.closest('[data-comment-send-ai]');
  if (sendAi) {
    sendCommentToAgent(sendAi.dataset.commentSendAi);
    return;
  }
  const edit = e.target.closest('[data-comment-edit]');
  if (edit) {
    editComment(edit.dataset.commentEdit);
    return;
  }
  const save = e.target.closest('[data-comment-save]');
  if (save) {
    saveCommentEdit(save.dataset.commentSave);
    return;
  }
  const cancel = e.target.closest('[data-comment-cancel]');
  if (cancel) {
    cancelEditComment(cancel.dataset.commentCancel);
    return;
  }
  const del = e.target.closest('[data-comment-delete]');
  if (del) {
    deleteComment(del.dataset.commentDelete);
    return;
  }
  const btn = e.target.closest('[data-comment-copy]');
  if (!btn) return;
  copyComment(btn.dataset.commentCopy);
};
$('#comments-list').oninput = (e) => {
  const input = e.target.closest('[data-comment-edit-input]');
  if (input) autosizeCommentEditInput(input);
};
$('#comments-list').onkeydown = (e) => {
  const input = e.target.closest('[data-comment-edit-input]');
  if (!input) return;
  const commentId = input.dataset.commentEditInput;
  if (e.key === 'Escape') {
    e.preventDefault();
    cancelEditComment(commentId);
  }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    saveCommentEdit(commentId);
  }
};
$$('.comment-sort-btn').forEach(btn => {
  btn.onclick = () => setCommentSort(btn.dataset.commentSort);
});
$('#comment-login').onclick = () => openAuth('login');
$('#agent-form').onsubmit = (e) => {
  e.preventDefault();
  sendAgentMessage($('#agent-input').value);
};
$('#agent-input').oninput = (e) => {
  e.target.style.height = 'auto';
  e.target.style.height = `${Math.min(e.target.scrollHeight, 170)}px`;
  updateAgentControls();
};
$('#agent-input').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendAgentMessage(e.currentTarget.value);
  }
};
const agentClose = $('#agent-close');
if (agentClose) agentClose.onclick = () => {
  state.agentSessionExpanded = false;
  setAgentCollapsed(true, { persist: contextPreferenceAppliesAtCurrentViewport() });
};
$('#agent-open').onclick = (e) => {
  const hadFocus = document.activeElement === e.currentTarget;
  setContextPanel(state.contextPanel, { expand: true });
  const closer = $('#context-close');
  if (hadFocus && closer && closer.getClientRects().length) closer.focus();
};
const agentCopyThread = $('#agent-copy-thread');
if (agentCopyThread) agentCopyThread.onclick = copyAgentThread;
$('#agent-settings').onclick = () => openAiConfigModal('settings');
const agentProfileSelect = $('#agent-profile-select');
if (agentProfileSelect) agentProfileSelect.onchange = (e) => setAiProfileForPurpose('agent', e.target.value);
const translationProfileSelect = $('#translation-profile-select');
if (translationProfileSelect) translationProfileSelect.onchange = (e) => setAiProfileForPurpose('translation', e.target.value);
const rewriteProfileSelect = $('#rewrite-profile-select');
if (rewriteProfileSelect) rewriteProfileSelect.onchange = (e) => setAiProfileForPurpose('rewrite', e.target.value);
const onepageProfileSelect = $('#onepage-profile-select');
if (onepageProfileSelect) onepageProfileSelect.onchange = (e) => setAiProfileForPurpose('onepage', e.target.value);
$('#account-info').onclick = () => openMyCommentsModal({ tab: 'profile' });
$('#my-comments-close').onclick = closeMyCommentsModal;
$('#profile-save').onclick = saveProfile;
$('#notifications-read').onclick = markMyNotificationsRead;
$('#workspace-logout').onclick = logout;
$('#custom-source-add').onclick = () => openCustomSourceEditor();
$('#custom-source-cancel').onclick = closeCustomSourceEditor;
$('#custom-source-form').onsubmit = (e) => {
  e.preventDefault();
  saveCustomSource();
};
$('#profile-link-add').onclick = () => {
  state.profileLinksDraft = [...collectProfileLinks(), { title: '', url: '' }].slice(0, 12);
  renderProfileLinksEditor();
};
$('#profile-links-editor').onclick = (e) => {
  const remove = e.target.closest('[data-profile-link-remove]');
  if (!remove) return;
  const index = Number(remove.dataset.profileLinkRemove);
  const links = collectProfileLinks();
  links.splice(index, 1);
  state.profileLinksDraft = links;
  renderProfileLinksEditor();
};
$('#profile-links-editor').oninput = () => {
  state.profileLinksDraft = collectProfileLinks();
};
$$('[data-profile-reader-tab]').forEach(btn => {
  btn.onclick = () => setProfileDefaultReaderTab(btn.dataset.profileReaderTab);
});
$('#profile-avatar-input').onchange = async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    state.profileAvatarDraft = await fileToAvatarDataUrl(file);
    renderProfileAvatarPreview();
  } catch (err) {
    toast(err.message, 4000);
  } finally {
    e.target.value = '';
  }
};
$$('#my-dashboard-page [data-my-asset-tab]').forEach(btn => {
  btn.onclick = () => {
    state.myAssetTab = normalizeUserAssetTab(btn.dataset.myAssetTab);
    renderMyAssets();
  };
});
$$('#my-dashboard-page [data-my-asset-sort]').forEach(btn => {
  btn.onclick = () => {
    state.myAssetSort = normalizeUserAssetSort(btn.dataset.myAssetSort);
    storage.setItem('qm_my_asset_sort', state.myAssetSort);
    renderMyAssets();
  };
});
$$('#my-dashboard-page [data-dashboard-tab]').forEach(btn => {
  btn.onclick = () => setDashboardTab(btn.dataset.dashboardTab, { push: true });
});
$('#dashboard-admin-refresh').onclick = () => refreshAdminSection();
$('#admin-overview-todo').onclick = (e) => {
  const button = e.target.closest('[data-admin-overview-open]');
  if (button) setDashboardTab(button.dataset.adminOverviewOpen, { push: true });
};
$('#dashboard-admin-link').onclick = () => openAdminPage();
$('#dashboard-personal-link').onclick = () => openMyCommentsModal({ tab: 'profile' });
$('#site-ai-provider-new').onclick = () => openSiteAiProviderForm();
$('#site-ai-provider-cancel').onclick = closeSiteAiProviderForm;
$('#site-ai-provider-fetch-models').onclick = fetchSiteAiProviderModels;
$('#site-ai-provider-preset').onchange = (e) => applySiteAiProviderPreset(e.target.value);
$('#site-ai-provider-form').onsubmit = (e) => {
  e.preventDefault();
  saveSiteAiProvider();
};
$('#site-ai-routing-form').onsubmit = (e) => {
  e.preventDefault();
  saveSiteAiRouting();
};
$('#site-ai-provider-models').onclick = (e) => {
  const chip = e.target.closest('[data-site-ai-model]');
  if (chip) toggleSiteAiDraftModel(chip.dataset.siteAiModel);
};
$('#site-ai-provider-model-filter').oninput = renderSiteAiDraftModels;
$('#site-ai-provider-key-replace').onclick = () => setSiteAiKeyEditing(true);
$('#site-ai-provider-key-reveal').onclick = () => {
  const input = $('#site-ai-provider-key');
  const reveal = input.type === 'password';
  input.type = reveal ? 'text' : 'password';
  $('#site-ai-provider-key-reveal').textContent = reveal ? '隐藏' : '显示';
  $('#site-ai-provider-key-reveal').setAttribute('aria-pressed', String(reveal));
};
$('#site-ai-providers').onclick = (e) => {
  const button = e.target.closest('[data-site-ai-action]');
  if (button) handleSiteAiProviderAction(button);
};
$('#dashboard-moderation-panel').onclick = (e) => {
  const user = e.target.closest('[data-moderation-open-user]');
  if (user) {
    state.userManagement.userId = user.dataset.moderationOpenUser || '';
    state.userManagement.detail = null;
    state.userManagement.loaded = false;
    resetUserManagementSubmissions();
    setDashboardTab('users', { push: false });
    syncUserManagementUrl();
    loadUserManagement({ force: true });
    return;
  }
  const button = e.target.closest('[data-moderation-action]');
  if (button) handleModerationAction(button);
};
$('#user-management-search').oninput = e => scheduleUserManagementSearch(e.target.value);
for (const [selector, field] of [
  ['#user-management-status', 'status'],
  ['#user-management-role', 'role'],
  ['#user-management-sort', 'sort'],
]) {
  $(selector).onchange = e => {
    const directory = state.userManagement;
    directory[field] = e.target.value;
    directory.page = 1;
    directory.userId = '';
    directory.detail = null;
    directory.loaded = false;
    resetUserManagementSubmissions(directory);
    syncUserManagementUrl();
    loadUserManagement({ force: true });
  };
}
$('#user-management-prev').onclick = () => {
  if (state.userManagement.page <= 1) return;
  state.userManagement.page -= 1;
  state.userManagement.userId = '';
  state.userManagement.detail = null;
  state.userManagement.loaded = false;
  resetUserManagementSubmissions();
  syncUserManagementUrl();
  loadUserManagement({ force: true });
};
$('#user-management-next').onclick = () => {
  if (state.userManagement.page >= state.userManagement.pagination.pageCount) return;
  state.userManagement.page += 1;
  state.userManagement.userId = '';
  state.userManagement.detail = null;
  state.userManagement.loaded = false;
  resetUserManagementSubmissions();
  syncUserManagementUrl();
  loadUserManagement({ force: true });
};
$('#user-management-list').onclick = e => {
  const user = e.target.closest('[data-user-management-user]');
  if (user) selectUserManagementUser(user.dataset.userManagementUser);
};
$('#user-management-detail').onclick = e => {
  if (e.target.closest('[data-user-management-back]')) {
    showUserManagementList();
    return;
  }
  const allSubmissions = e.target.closest('[data-user-management-all-submissions]');
  if (allSubmissions) {
    loadAllUserSubmissions(allSubmissions.dataset.userManagementAllSubmissions, 1);
    return;
  }
  if (e.target.closest('[data-user-management-collapse-submissions]')) {
    collapseAllUserSubmissions();
    return;
  }
  const submissionsPage = e.target.closest('[data-user-management-submissions-page]');
  if (submissionsPage && !submissionsPage.disabled) {
    loadAllUserSubmissions(state.userManagement.userId, Number(submissionsPage.dataset.userManagementSubmissionsPage));
    return;
  }
  const action = e.target.closest('[data-user-management-action]');
  if (action) openUserManagementAction(action.dataset.userManagementAction, action.dataset.userId);
};
$('#user-management-dialog-close').onclick = () => closeUserManagementAction();
$('#user-management-dialog-cancel').onclick = () => closeUserManagementAction();
$('#user-management-dialog-confirm').onclick = submitUserManagementAction;
$('#user-management-dialog-reason').oninput = updateUserManagementActionConfirm;
$('#user-management-dialog-check').onchange = updateUserManagementActionConfirm;
$('#user-management-dialog').oncancel = e => {
  e.preventDefault();
  closeUserManagementAction();
};
$('#my-comments-list').onclick = (e) => {
  const open = e.target.closest('[data-my-asset-open]');
  if (open) {
    openMyAsset(open.dataset.myAssetOpen);
    return;
  }
  const contentCopy = e.target.closest('[data-my-asset-copy-content]');
  if (contentCopy) {
    copyMyAssetContent(contentCopy.dataset.myAssetCopyContent);
    return;
  }
  const copy = e.target.closest('[data-my-asset-copy]');
  if (copy) copyMyAssetLink(copy.dataset.myAssetCopy);
};
$('#contributor-close').onclick = () => closeContributorModal();
$('#contributor-follow').onclick = toggleContributorFollow;
$$('#contributor-page [data-contributor-tab]').forEach(btn => {
  btn.onclick = () => {
    state.contributor.tab = normalizeUserAssetTab(btn.dataset.contributorTab);
    renderContributorAssets();
    syncContributorUrl();
    document.title = contributorPageTitle();
  };
});
$$('#contributor-page [data-contributor-asset-sort]').forEach(btn => {
  btn.onclick = () => {
    state.contributor.sort = normalizeContributorAssetSort(btn.dataset.contributorAssetSort);
    renderContributorAssets();
    syncContributorUrl();
    document.title = contributorPageTitle();
  };
});
$('#contributor-list').onclick = (e) => {
  const open = e.target.closest('[data-contributor-asset-open]');
  if (open) {
    openContributorAsset(open.dataset.contributorAssetOpen);
    return;
  }
  const contentCopy = e.target.closest('[data-contributor-asset-copy-content]');
  if (contentCopy) {
    copyContributorAssetContent(contentCopy.dataset.contributorAssetCopyContent);
    return;
  }
  const copy = e.target.closest('[data-contributor-asset-copy]');
  if (copy) copyContributorAssetLink(copy.dataset.contributorAssetCopy);
};
$('#ai-config-close').onclick = closeAiConfigModal;
$('#ai-config-modal').onclick = (e) => { if (e.target.id === 'ai-config-modal') closeAiConfigModal(); };
$('#ai-add-profile').onclick = addAiProfile;
$('#ai-delete-profile').onclick = deleteAiProfile;
$('#ai-profile-form').onsubmit = (e) => {
  e.preventDefault();
  saveAiProfileFromForm();
};
$('#ai-template-toggle').onclick = () => {
  setAiTemplatesExpanded($('#ai-template-toggle').getAttribute('aria-expanded') !== 'true');
};
$('#ai-template-list').onclick = (e) => {
  const btn = e.target.closest('.ai-template');
  if (btn) applyAiPreset(btn.dataset.preset);
};
$('#ai-model-filter').oninput = () => renderAiModelOptions();
$('#ai-max-tokens').oninput = (e) => { e.target.value = e.target.value.replace(/[^\d]/g, ''); };
$('#ai-fetch-models').onclick = fetchAiModels;
$('#ai-test').onclick = testAiConnection;
$('.agent-prompts').onclick = (e) => {
  if (e.target.closest('[data-agent-prompt-manage]')) {
    openAgentPromptManager();
    return;
  }
  const btn = e.target.closest('.agent-prompt');
  if (!btn || btn.disabled) return;
  sendAgentMessage(btn.dataset.prompt || btn.textContent);
};
$('#agent-messages').onclick = (e) => {
  const btn = e.target.closest('.agent-prompt');
  if (!btn) return;
  sendAgentMessage(btn.dataset.prompt || btn.textContent);
};
$('#agent-prompt-close').onclick = closeAgentPromptManager;
$('#agent-prompt-modal').onclick = (e) => { if (e.target.id === 'agent-prompt-modal') closeAgentPromptManager(); };
$('#agent-prompt-form').onsubmit = (e) => {
  e.preventDefault();
  saveAgentPromptFromForm();
};
$('#agent-prompt-new').onclick = () => setAgentPromptForm(null);
$('#agent-prompt-search').oninput = (e) => {
  state.agentPromptQuery = e.target.value;
  renderAgentPromptManager();
};
$('#agent-prompt-list').onclick = async (e) => {
  const use = e.target.closest('[data-agent-prompt-use]');
  if (use) {
    const item = agentPromptById(use.dataset.agentPromptUse);
    if (item) {
      closeAgentPromptManager();
      sendAgentMessage(item.prompt);
    }
    return;
  }
  const edit = e.target.closest('[data-agent-prompt-edit]');
  if (edit) {
    const item = agentPromptById(edit.dataset.agentPromptEdit);
    if (item) setAgentPromptForm(item);
    return;
  }
  const del = e.target.closest('[data-agent-prompt-delete]');
  if (del) await deleteAgentPrompt(del.dataset.agentPromptDelete);
};
const readerShare = $('#reader-share');
if (readerShare) readerShare.onclick = async () => {
  if (!state.activeEntry) return;
  const url = location.href.split('#')[0];
  const title = document.title;
  if (navigator.share) {
    try { await navigator.share({ title, url }); } catch (err) {
      if (err && err.name !== 'AbortError') toast('分享失败: ' + err.message, 4000);
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('文章链接已复制');
  } catch {
    toast('复制失败，请直接复制地址栏链接', 4000);
  }
};

/* Sidebar view tooltips: the name and number behind each icon, shown on hover or keyboard focus. */
(() => {
  const tip = $('#sidebar-tip');
  const sidebar = $('#sidebar');
  if (!tip || !sidebar) return;
  const targets = '.sidebar-type-btn[data-sidebar-category], .sidebar-secondary-nav .view-btn';
  let timer = null;
  let current = null;
  const hide = () => {
    clearTimeout(timer);
    current = null;
    tip.classList.add('hidden');
  };
  const show = (btn) => {
    const count = btn.dataset.tipCount || '';
    tip.querySelector('.sidebar-tip-label').textContent = btn.dataset.tipLabel || btn.getAttribute('aria-label') || '';
    const countEl = tip.querySelector('.sidebar-tip-count');
    countEl.textContent = count;
    countEl.classList.toggle('hidden', !count);
    tip.classList.remove('hidden');
    const r = btn.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const rail = sidebar.getBoundingClientRect().width < 180;
    let left = rail ? r.right + 8 : r.left + (r.width - t.width) / 2;
    const top = rail ? r.top + (r.height - t.height) / 2 : r.bottom + 6;
    left = Math.max(8, Math.min(left, window.innerWidth - t.width - 8));
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  };
  sidebar.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const btn = e.target.closest(targets);
    if (!btn || btn === current) return;
    current = btn;
    clearTimeout(timer);
    timer = setTimeout(() => show(btn), 120);
  });
  sidebar.addEventListener('pointerout', (e) => {
    const btn = e.target.closest(targets);
    if (btn && !btn.contains(e.relatedTarget)) hide();
  });
  sidebar.addEventListener('focusin', (e) => {
    const btn = e.target.closest(targets);
    if (btn && btn.matches(':focus-visible')) {
      current = btn;
      show(btn);
    }
  });
  sidebar.addEventListener('focusout', hide);
  sidebar.addEventListener('click', hide);
  document.addEventListener('scroll', hide, true);
})();
$('#reader-back').onclick = backToEntryList;
$('#reader-font-size-down').onclick = () => setReaderPref('fontSize', state.readerPrefs.fontSize - 1);
$('#reader-font-size-up').onclick = () => setReaderPref('fontSize', state.readerPrefs.fontSize + 1);
$('#reader-line-height').oninput = (e) => setReaderPref('lineHeight', e.target.value);
$('#reader-measure').oninput = (e) => setReaderPref('measure', e.target.value);
$('#reader-font-family').onchange = (e) => setReaderPref('font', e.target.value);
$('#auth-open').onclick = () => openAuth('login');
$('#auth-close').onclick = closeAuth;
$('#auth-modal').onclick = (e) => { if (e.target.id === 'auth-modal') closeAuth(); };
$$('.auth-tab').forEach(btn => { btn.onclick = () => setAuthMode(btn.dataset.mode); });
$('#auth-form').onsubmit = (e) => {
  e.preventDefault();
  submitAuth();
};
$('#change-password-form').onsubmit = (e) => {
  e.preventDefault();
  submitChangePassword();
};
$('#source-discovery-open').onclick = () => openSourceDiscovery();
$('#source-discovery-close').onclick = () => closeSourceDiscovery();
$('#source-discovery-modal').onclick = (e) => { if (e.target.id === 'source-discovery-modal') closeSourceDiscovery(); };
$('#source-discovery-more').onclick = () => loadSourceCatalog({ reset: false });
let discoverySearchTimer = null;
$('#source-discovery-search').oninput = (e) => {
  clearTimeout(discoverySearchTimer);
  const value = e.target.value.trim();
  // A pasted link is not a catalog query: hand it to the submit form below the results.
  const isLink = /^https?:\/\/\S+$/i.test(value);
  $('#submit-link-form').classList.toggle('is-suggested', isLink);
  if (isLink) {
    $('#submit-link-url').value = value;
    return;
  }
  discoverySearchTimer = setTimeout(() => {
    if (!discoveryState.open) return;
    discoveryState.query = value;
    loadSourceCatalog({ reset: true });
  }, 300);
};
$$('.source-discovery-platform [data-catalog-platform]').forEach(btn => {
  btn.onclick = () => {
    discoveryState.platform = btn.dataset.catalogPlatform || '';
    $$('.source-discovery-platform [data-catalog-platform]').forEach(other => {
      const active = other === btn;
      other.classList.toggle('active', active);
      other.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    loadSourceCatalog({ reset: true });
  };
});
$('#submit-link-form').onsubmit = (e) => {
  e.preventDefault();
  submitReaderLink();
};

let searchTimer = null;
$('#search').oninput = (e) => {
  const owner = getWorkspaceNavigation().current();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (!owner.isCurrent()) return;
    state.q = e.target.value.trim();
    state.entryLimit = ENTRY_PAGE_SIZE;
    if (state.view === 'assets' || state.view === 'contributors') {
      syncListUrl({ replace: true });
      reload({ clearUrl: false });
      return;
    }
    reload();
  }, 350);
};

$('#theme-toggle').onclick = (event) => {
  const menu = $('#theme-menu');
  setThemeMenuOpen(menu?.classList.contains('hidden'), { focusCurrent: event.detail === 0 });
};
$$('.theme-option[data-theme-mode]').forEach(option => {
  option.onclick = () => {
    applyThemeMode(option.dataset.themeMode);
    setThemeMenuOpen(false, { restoreFocus: true });
  };
});
$('#theme-menu').onkeydown = (e) => {
  const options = $$('.theme-option[data-theme-mode]', e.currentTarget);
  const currentIndex = Math.max(0, options.indexOf(document.activeElement));
  let nextIndex = -1;
  if (e.key === 'Tab') {
    setThemeMenuOpen(false);
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    setThemeMenuOpen(false, { restoreFocus: true });
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.stopPropagation();
    document.activeElement?.click();
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') nextIndex = (currentIndex + 1) % options.length;
  if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + options.length) % options.length;
  if (e.key === 'Home') nextIndex = 0;
  if (e.key === 'End') nextIndex = options.length - 1;
  if (nextIndex < 0) return;
  e.preventDefault();
  e.stopPropagation();
  options.forEach((option, index) => { option.tabIndex = index === nextIndex ? 0 : -1; });
  options[nextIndex]?.focus();
};

const handleSystemThemeChange = () => {
  if (themeMode === 'system') applyThemeMode('system', { persist: false });
};
if (themePreferenceMedia?.addEventListener) themePreferenceMedia.addEventListener('change', handleSystemThemeChange);
else if (themePreferenceMedia?.addListener) themePreferenceMedia.addListener(handleSystemThemeChange);

window.addEventListener('error', (e) => {
  const list = $('#entry-list');
  if (list && !list.querySelector('.entry-card')) {
    list.innerHTML = `<div class="list-empty">页面脚本出错：${escapeHtml(e.message)}<br/>请刷新重试</div>`;
  }
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('#article-link-menu')) hideArticleLinkMenu();
  if (!e.target.closest('#reader-preferences, #reader-prefs-toggle')) setReaderPrefsOpen(false);
  if (!e.target.closest('#reader-pane .reader-more')) setReaderMoreOpen(false);
  if (!e.target.closest('#theme-control')) setThemeMenuOpen(false);
});

function isShortcutEditableTarget(target) {
  const el = target && target.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;
  if (!el) return false;
  return Boolean(el.closest([
    'input',
    'textarea',
    'select',
    '[contenteditable="true"]',
    'button',
    'a[href]',
    '[role="button"]',
    '[role="tab"]',
    '[role="radio"]',
  ].join(', ')));
}

function moveVisibleEntry(delta, { notifyEdge = false } = {}) {
  const list = visibleEntries();
  if (!list.length) {
    if (notifyEdge) toast('当前列表没有文章');
    return;
  }
  const idx = list.findIndex(item => item.id === state.activeEntry?.id);
  const fallback = delta > 0 ? 0 : list.length - 1;
  if (idx < 0 && state.activeEntry) {
    if (notifyEdge) toast('当前文章不在当前列表');
    return;
  }
  const nextIndex = idx < 0 ? fallback : idx + delta;
  if (nextIndex < 0 || nextIndex >= list.length) {
    if (notifyEdge) toast(delta > 0 ? '已是当前列表最后一篇' : '已是当前列表第一篇');
    return;
  }
  const next = list[nextIndex];
  if (!next || next.id === state.activeEntry?.id) {
    if (notifyEdge) toast(delta > 0 ? '已是当前列表最后一篇' : '已是当前列表第一篇');
    return;
  }
  openEntry(next);
}

document.addEventListener('keydown', (e) => {
  if ($('#confirm-modal')?.open) return;
  if (e.key === 'Tab') {
    trapModalTab(e);
    return;
  }
  const editable = isShortcutEditableTarget(e.target);
  if (e.key === 'Escape') {
    if ($('#user-management-dialog')?.open) {
      e.preventDefault();
      closeUserManagementAction();
      return;
    }
    if (!$('#auth-modal')?.classList.contains('hidden')) {
      e.preventDefault();
      closeAuth();
      return;
    }
    if (discoveryState.open) {
      e.preventDefault();
      closeSourceDiscovery();
      return;
    }
    if (!$('#theme-menu')?.classList.contains('hidden')) {
      e.preventDefault();
      setThemeMenuOpen(false, { restoreFocus: true });
      return;
    }
    if ($('#app')?.classList.contains('sidebar-expanded')) {
      e.preventDefault();
      setSidebarExpanded(false, { restoreFocus: true });
      return;
    }
    if (document.querySelector('#reader-pane .reader-more.open')) {
      e.preventDefault();
      setReaderMoreOpen(false, { restoreFocus: true });
      return;
    }
    if (!$('#ai-config-modal').classList.contains('hidden')) {
      e.preventDefault();
      closeAiConfigModal();
      return;
    }
    if (state.readerImmersive) setReaderImmersive(false);
    setReaderPrefsOpen(false);
    document.getElementById('app').classList.remove('reading');
    $('#agent-prompt-modal').classList.add('hidden');
    hideArticleLinkMenu();
    if (state.workspacePage === 'dashboard') closeMyCommentsModal();
    else if (state.workspacePage === 'contributor') closeContributorModal();
    return;
  }
  if (editable || e.metaKey || e.ctrlKey) return;
  if (e.key === 'j' || (e.key === 'ArrowDown' && e.target.closest('#entry-pane'))) {
    e.preventDefault();
    moveVisibleEntry(1, { notifyEdge: e.key === 'j' });
    return;
  }
  if (e.key === 'k' || (e.key === 'ArrowUp' && e.target.closest('#entry-pane'))) {
    e.preventDefault();
    moveVisibleEntry(-1, { notifyEdge: e.key === 'k' });
    return;
  }
  if (state.activeEntry && e.key === 'ArrowRight') {
    e.preventDefault();
    moveVisibleEntry(1, { notifyEdge: true });
    return;
  }
  if (state.activeEntry && e.key === 'ArrowLeft') {
    e.preventDefault();
    moveVisibleEntry(-1, { notifyEdge: true });
    return;
  }
  if (!state.activeEntry) return;
  const key = e.key.toLowerCase();
  if (key === 's') {
    e.preventDefault();
    $('#reader-star')?.click();
  } else if (key === 'm') {
    e.preventDefault();
    $('#reader-unread')?.click();
  } else if (key === 'l') {
    e.preventDefault();
    setReaderReaction('like');
  } else if (key === 'a') {
    e.preventDefault();
    setContextPanel('agent', { expand: true });
  } else if (key === 'c') {
    e.preventDefault();
    $('#reader-copy-link')?.click();
  } else if (key === 'i') {
    e.preventDefault();
    setReaderImmersive(!state.readerImmersive);
  }
});


window.addEventListener('resize', () => {
  hideArticleLinkMenu();
  normalizeReaderWorkbenchLayout();
  if (state.workspacePage === 'dashboard' && state.dashboardTab === 'users') renderUserManagement();
  if (state.entryPaneWidth) setEntryPaneWidth(state.entryPaneWidth, { persist: false });
  if (state.contextPaneWidth) setContextPaneWidth(state.contextPaneWidth, { persist: false });
});
$('#reader-pane').addEventListener('scroll', hideArticleLinkMenu, { passive: true });

/* ---------- Modal focus ---------- */
const MODAL_FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function modalFocusables(modal) {
  return $$(MODAL_FOCUSABLE, modal).filter(node => node.getClientRects().length > 0);
}

function activeModal() {
  const open = $$('.modal:not(.hidden)');
  return open.find(modal => modal.contains(document.activeElement))
    || open.sort((a, b) => Number(getComputedStyle(b).zIndex) - Number(getComputedStyle(a).zIndex))[0]
    || null;
}

function modalTabTarget(items, active, backwards) {
  if (!items.length) return null;
  const edge = backwards ? items[0] : items[items.length - 1];
  if (items.includes(active) && active !== edge) return null;
  return backwards ? items[items.length - 1] : items[0];
}

function watchModalFocus(modal) {
  let opener = null;
  let wasOpen = !modal.classList.contains('hidden');
  new MutationObserver(() => {
    const open = !modal.classList.contains('hidden');
    if (open === wasOpen) return;
    wasOpen = open;
    if (open) {
      opener = document.activeElement;
      setTimeout(() => {
        if (modal.classList.contains('hidden') || modal.contains(document.activeElement)) return;
        (modalFocusables(modal)[0] || $('.modal-box', modal))?.focus();
      }, 60);
      return;
    }
    const focusLeftBehind = modal.contains(document.activeElement) || document.activeElement === document.body;
    if (focusLeftBehind && opener && opener.isConnected) opener.focus();
    opener = null;
  }).observe(modal, { attributes: true, attributeFilter: ['class'] });
}

function trapModalTab(event) {
  if (document.querySelector('dialog[open]')) return;
  const modal = activeModal();
  if (!modal) return;
  const target = modalTabTarget(modalFocusables(modal), document.activeElement, event.shiftKey);
  if (!target) return;
  event.preventDefault();
  target.focus();
}

$$('.modal').forEach(watchModalFocus);

/* ---------- Init ---------- */
(async function init() {
  const initialOwner = getWorkspaceNavigation().current();
  const initialUrl = window.location.href;
  applyThemeMode(storedThemeMode(), { persist: false });
  hydrateLucideIcons();
  setupPwaInstallAffordance();
  setupShellUpdatePrompt();
  setupNetworkStatus();
  registerServiceWorker();
  loadAiProfilesForScope();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleAiProfileSync(0);
  });
  renderAgentPrompts();
  applyReaderPrefs();
  renderAiSettings();
  renderAuthState();
  setSidebarCollapsed(state.sidebarCollapsed);
  setLeftCollapsed(state.leftCollapsed, { persist: false });
  setEntryPaneWidth(state.entryPaneWidth, { persist: false });
  setupListResizer();
  setContextPaneWidth(state.contextPaneWidth, { persist: false });
  setupContextResizer();
  normalizeReaderWorkbenchLayout({ force: true });
  setContextPanel(state.contextPanel, { persist: false, expand: false });
  if (typeof navigator.onLine === 'boolean' && !navigator.onLine) {
    $('#entry-list').innerHTML = offlineListEmptyHtml();
  } else {
    $('#entry-list').innerHTML = `<div class="list-loading">${listLoadingHtml()}</div>`;
    renderSidebar();
  }
  try {
    if (typeof navigator.onLine === 'boolean' && !navigator.onLine) {
      const offlineError = new Error('需要连接网络');
      markInitialLoadFailed(offlineError);
      throw offlineError;
    }
    loadUnreadScope();
    const [, data, entriesLoaded] = await Promise.all([
      loadMe(),
      loadSources(),
      loadEntries(),
      loadContributors(),
    ]).catch(error => {
      markInitialLoadFailed(error);
      throw error;
    });
    if (!initialOwner.isCurrent()) {
      if (initialUrl === window.location.href && isPeriodicalWorkspacePath()) renderSidebar();
      return;
    }
    if (entriesLoaded === false) return;
    renderAgent();
    if (isPeriodicalWorkspacePath()) {
      renderSidebar();
    } else {
      await openEntryFromUrl({ entriesLoaded: true });
    }
    // 首屏先使用 SQLite 中已有内容；后台刷新期间只轮询轻量状态，完成后再更新列表一次。
    if (data.refreshing) {
      const refreshOwner = getWorkspaceNavigation().current();
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 2000));
        const d = await loadSources();
        if (!refreshOwner.isCurrent()) return;
        if (!d.refreshing) {
          await reload({ keepReader: true, clearUrl: false });
          break;
        }
      }
    }
  } catch (e) {
    if (!initialOwner.isCurrent()) return;
    const offline = typeof navigator.onLine === 'boolean' && !navigator.onLine;
    toast(offline ? '需要连接网络' : ('加载失败: ' + e.message), 5000);
    $('#entry-list').innerHTML = offline
      ? offlineListEmptyHtml()
      : `<div class="list-empty">${listLoadErrorHtml()}</div>`;
  }
})();
