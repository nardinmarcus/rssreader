// Stateless remote MCP endpoint (Streamable HTTP, JSON responses only).
//
// The server exposes read-only tools over the same projection as /api/v1. It
// keeps no session: every POST carries one JSON-RPC message and its own
// Authorization header. See docs/adr/0003-public-read-api.md for why this is
// hand-written instead of using @modelcontextprotocol/sdk.

const SUPPORTED_PROTOCOL_VERSIONS = Object.freeze(['2025-11-25', '2025-06-18', '2025-03-26']);
const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];
const SERVER_INFO = Object.freeze({ name: 'namoo-reader', title: 'Namoo Reader', version: '1.0.0' });

const INSTRUCTIONS = [
  'Namoo Reader is a curated Chinese reading site for AI news, research, podcasts and GitHub trends.',
  'Use namoo_get_periodical for the daily/weekly/monthly digest, namoo_latest or namoo_search to find articles,',
  'and namoo_get_article for one article with its Chinese translation and one-page brief.',
  'Cite the `url` field and name the original source. Personal tools (namoo_my_*) and original full text need a personal API token.',
  'Namoo Reader 是精选的中文 AI 阅读站。日报/周报/月报用 namoo_get_periodical，找文章用 namoo_latest 或 namoo_search，',
  '单篇详情（含中文翻译和速览）用 namoo_get_article。引用时请附 `url` 并注明原始来源。个人工具和原文全文需要个人 API 令牌。',
].join(' ');

const READ_ONLY = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });

const categorySchema = {
  type: 'string',
  enum: ['article', 'news', 'podcast'],
  description: 'Content type filter. / 内容类型：article 文章、news 资讯、podcast 播客。',
};
const entryLimitSchema = {
  type: 'integer', minimum: 1, maximum: 50, default: 20,
  description: 'Number of entries (1-50). / 返回条数（1-50）。',
};
const personalLimitSchema = {
  type: 'integer', minimum: 1, maximum: 200, default: 50,
  description: 'Number of items, newest first (1-200). / 返回条数，最新在前（1-200）。',
};

function objectSchema(properties = {}, required = []) {
  return { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

function defineTools(api) {
  return [
    {
      name: 'namoo_latest',
      title: 'Latest entries / 最新文章',
      description: 'Latest entries from Namoo Reader\'s curated sources, newest first. / 精选订阅源的最新文章，按时间倒序。',
      inputSchema: objectSchema({
        category: categorySchema,
        source: { type: 'string', description: 'Source id from namoo_list_sources. / 订阅源 id，见 namoo_list_sources。' },
        limit: entryLimitSchema,
      }),
      run: (args, ctx) => api.listEntries({ category: args.category, source: args.source, limit: args.limit }, ctx),
    },
    {
      name: 'namoo_search',
      title: 'Search entries / 搜索文章',
      description: 'Search recent entries by keyword in titles, Chinese titles, summaries and source names. / 按关键词搜索近期文章（标题、中文标题、摘要、来源名）。',
      inputSchema: objectSchema({
        query: { type: 'string', minLength: 2, maxLength: 100, description: 'Keyword, 2-100 characters. / 关键词，2-100 字。' },
        category: categorySchema,
        limit: entryLimitSchema,
      }, ['query']),
      search: true,
      run: (args, ctx) => api.listEntries({ q: args.query, category: args.category, limit: args.limit }, ctx),
    },
    {
      name: 'namoo_get_article',
      title: 'Get article / 文章详情',
      description: 'One article with summary, Chinese translation and published one-page brief. Original full text is included only with a personal API token. / 单篇文章：摘要、中文翻译、已发布速览；原文全文仅在带个人令牌时返回。',
      inputSchema: objectSchema({
        id: { type: 'string', description: 'Entry id or 12-character short id from another tool. / 文章 id 或 12 位短 id。' },
      }, ['id']),
      run: (args, ctx) => api.getEntry(args.id, ctx),
    },
    {
      name: 'namoo_get_periodical',
      title: 'Get digest / 期刊',
      description: 'Curated daily, weekly or monthly digest: themes, selected events and their source articles. / 日报、周报或月报：主题、入选事件和来源文章。',
      inputSchema: objectSchema({
        cadence: { type: 'string', enum: ['daily', 'weekly', 'monthly'], description: 'Digest cadence. / 期刊类型。' },
        period_key: {
          type: 'string',
          description: 'YYYY-MM-DD (daily), YYYY-Www (weekly), YYYY-MM (monthly), or "latest" (default). / 期号，默认 latest。',
        },
      }, ['cadence']),
      run: (args, ctx) => api.getPeriodical(args.cadence, args.period_key || 'latest', ctx),
    },
    {
      name: 'namoo_list_sources',
      title: 'List sources / 订阅源',
      description: 'All enabled curated sources with ids, categories and sites. / 所有启用的精选订阅源。',
      inputSchema: objectSchema(),
      run: (args, ctx) => api.listSources(ctx),
    },
    {
      name: 'namoo_my_starred',
      title: 'My starred / 我的收藏',
      description: 'Entries you starred, newest first. Requires a personal API token. / 我收藏的文章，需要个人令牌。',
      inputSchema: objectSchema({ limit: personalLimitSchema }),
      personal: true,
      run: (args, ctx) => api.listMyStarred({ limit: args.limit }, ctx),
    },
    {
      name: 'namoo_my_history',
      title: 'My reading history / 我的阅读历史',
      description: 'Entries you read or opened, most recent first. Requires a personal API token. / 我读过或打开过的文章，需要个人令牌。',
      inputSchema: objectSchema({ limit: personalLimitSchema }),
      personal: true,
      run: (args, ctx) => api.listMyHistory({ limit: args.limit }, ctx),
    },
    {
      name: 'namoo_my_annotations',
      title: 'My highlights / 我的划线',
      description: 'Your private highlights and notes. Requires a personal API token. / 我的划线和批注（仅本人可见），需要个人令牌。',
      inputSchema: objectSchema({ limit: personalLimitSchema }),
      personal: true,
      run: (args, ctx) => api.listMyAnnotations({ limit: args.limit }, ctx),
    },
    {
      name: 'namoo_my_assets',
      title: 'My AI assets / 我的 AI 资产',
      description: 'Translations, one-page briefs (including unpublished) or article conversations you created. Requires a personal API token. / 我生成的翻译、速览（含未发布）或文章对话，需要个人令牌。',
      inputSchema: objectSchema({
        type: { type: 'string', enum: ['translation', 'onepage', 'chat'], description: 'Asset type. / 资产类型。' },
        limit: personalLimitSchema,
      }, ['type']),
      personal: true,
      run: (args, ctx) => api.listMyAssets({ type: args.type, limit: args.limit }, ctx),
    },
  ];
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
}

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function publicTool(tool) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: { title: tool.title, ...READ_ONLY },
  };
}

function createMcpEndpoint({ api }) {
  if (!api) throw new TypeError('api is required');
  const tools = defineTools(api);
  const toolByName = new Map(tools.map(tool => [tool.name, tool]));

  function isSearchCall(message) {
    if (!message || message.method !== 'tools/call' || !message.params) return false;
    const tool = toolByName.get(message.params.name);
    return Boolean(tool && tool.search);
  }

  function callTool(id, params, ctx) {
    const name = params && typeof params.name === 'string' ? params.name : '';
    const tool = toolByName.get(name);
    if (!tool) return rpcError(id, -32602, `Unknown tool: ${name || '(missing)'}`);
    const args = params.arguments === undefined || params.arguments === null ? {} : params.arguments;
    if (typeof args !== 'object' || Array.isArray(args)) {
      return rpcResult(id, { content: [{ type: 'text', text: 'arguments must be an object' }], isError: true });
    }
    if (tool.personal && !ctx.viewer) {
      return rpcResult(id, {
        content: [{ type: 'text', text: 'This tool requires a personal API token (Authorization: Bearer nmr_…). / 该工具需要个人 API 令牌。' }],
        isError: true,
      });
    }
    try {
      const data = tool.run(args, ctx);
      return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(data) }] });
    } catch (error) {
      if (error && error.apiCode && Number(error.statusCode) < 500) {
        return rpcResult(id, { content: [{ type: 'text', text: `${error.apiCode}: ${error.message}` }], isError: true });
      }
      throw error;
    }
  }

  // Returns { status, body } where body is a JSON-RPC object or null for 202.
  function handle(message, ctx) {
    if (Array.isArray(message)) {
      return { status: 400, body: rpcError(null, -32600, 'Batch requests are not supported') };
    }
    if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0') {
      return { status: 400, body: rpcError(message && message.id, -32600, 'Invalid JSON-RPC request') };
    }
    const hasId = Object.hasOwn(message, 'id') && message.id !== null;
    if (typeof message.method !== 'string') {
      // Client responses (result/error) need no answer.
      if (hasId && (Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error'))) return { status: 202, body: null };
      return { status: 400, body: rpcError(message.id, -32600, 'Invalid JSON-RPC request') };
    }
    if (!hasId) return { status: 202, body: null };
    const { id, method, params } = message;
    switch (method) {
      case 'initialize': {
        const requested = params && typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        return {
          status: 200,
          body: rpcResult(id, {
            protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL_VERSION,
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO,
            instructions: INSTRUCTIONS,
          }),
        };
      }
      case 'ping':
        return { status: 200, body: rpcResult(id, {}) };
      case 'tools/list':
        return {
          status: 200,
          body: rpcResult(id, { tools: tools.filter(tool => !tool.personal || ctx.viewer).map(publicTool) }),
        };
      case 'tools/call':
        return { status: 200, body: callTool(id, params, ctx) };
      default:
        return { status: 200, body: rpcError(id, -32601, `Method not found: ${method}`) };
    }
  }

  return { handle, isSearchCall, toolNames: tools.map(tool => tool.name) };
}

module.exports = {
  createMcpEndpoint,
  LATEST_PROTOCOL_VERSION,
  SERVER_INFO,
  SUPPORTED_PROTOCOL_VERSIONS,
};
