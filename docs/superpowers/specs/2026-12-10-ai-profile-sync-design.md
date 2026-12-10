# 个人 AI 配置跨设备同步设计（Issue #49）

**日期：** 2026-12-10

**状态：** 已批准（2026-12-10，删除标记保留 180 天、常用提示词不同步均按默认）；已实施

## 1. 背景

个人 AI 配置只存在浏览器 localStorage（`qm_ai_profiles:user:<id>` 等键）。服务器只在每次请求时通过 `X-AI-*` 请求头拿到配置，用完即弃。所以同一个账号在电脑、手机浏览器、iOS 主屏幕 PWA 上要各配一遍。

2026-12-10 已定的产品决定（见 Issue #49 评论）：

- 采用方案 B：配置名、服务商、Base URL、模型、温度、maxTokens 和各用途选用的配置跟账号存进 SQLite；**API Key 只留在各设备本地**。
- 冲突规则：按配置 id 逐条合并，同一条配置以最后修改的为准，删除也同步；各用途的选择同样以最后修改的为准；两台设备各自新增的配置都保留。
- 未登录时本机的配置：登录后询问一次是否加入账号，不自动合并。

读代码时确认的两个事实，影响下面的设计：

1. **未登录用户打不开 AI 设置**（`openAiConfigModal` 先 `requireAuth('login')`）。guest 作用域里的配置只来自两处：首次打开自动生成的默认配置（不带 Key），以及从更早的 `qm_ai_configs` / `qm_deepseek_key` 迁移来的旧数据。所以「游客配置加入账号」的提示实际很少出现。
2. **上线当天真正常见的场景**是：同一个账号已经在几台设备上各自有一套本地配置，id 互不相同、内容可能一样。逐条按 id 合并会把它们全部并成重复项。这需要首次同步时的去重（第 6 节）。

## 2. 目标与非目标

**目标**

- 登录后，任一设备新增、修改、删除配置，或改各用途的选择，其他设备在下次打开或切回页面时自动看到。
- 新设备登录后只需为同步来的配置补填 Key。
- 两台设备离线各改各的，联网后按第 5 节规则合并，不丢新增的配置。

**非目标**

- 不同步 API Key，不以任何形式（明文、密文、哈希）把 Key 送到服务器。BYOK 现行规则不变，因此不需要新 ADR。
- 不做实时推送；切回页面时拉取即可。
- 不同步常用提示词（`qm_agent_prompts`）和其他本地偏好。需要的话以后单独开 issue。
- 不改站点 AI（ADR 0002）。

## 3. 数据模型

在 `lib/store.js` 新增两张表，随现有 `CREATE TABLE IF NOT EXISTS` 启动建表。

```sql
CREATE TABLE IF NOT EXISTS user_ai_profiles (
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,          -- 客户端生成的 ai-… id
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  provider_type TEXT NOT NULL,
  provider_category TEXT NOT NULL DEFAULT '',
  api_key_url TEXT NOT NULL DEFAULT '',
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  temperature REAL NOT NULL,
  max_tokens INTEGER NOT NULL,
  created_at INTEGER NOT NULL,       -- 客户端时间
  updated_at INTEGER NOT NULL,       -- 客户端时间，夹到不晚于服务器当前时间
  deleted_at INTEGER,                -- 非空即删除标记
  revision INTEGER NOT NULL,         -- 服务器分配，见下
  PRIMARY KEY(user_id, profile_id),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_ai_selections (
  user_id TEXT NOT NULL,
  slot TEXT NOT NULL CHECK(slot IN ('default', 'translation', 'rewrite', 'agent', 'onepage')),
  profile_id TEXT,                   -- NULL = 不指定（跟随站点 AI 或默认配置）
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY(user_id, slot),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
```

要点：

- **没有任何 Key 字段。** 表结构本身就不能存 Key。
- **「默认配置」改成一个选择槽 `default`**，不再是每条配置上的 `isDefault` 标记。原因：按条合并时，两台设备各把不同配置设为默认，会合并出两个默认。放进槽里就只有一个值，按最后修改为准。客户端仍在内存里派生 `isDefault`，界面不变。
- **`revision`** 是每个用户一条单调递增的序号：每次写入取该用户两张表中最大 `revision` + 1。客户端用它增量拉取，也用它判断冲突（第 5 节）。
- **删除标记保留 180 天**，之后在写入时顺手清除。超过 180 天没联网的设备再上线，被删的配置会作为新增重新出现；这种情况很少见，代价可以接受。
- 上限：每个用户最多 50 条未删除配置；字符串字段长度与现有 `normalizeProfile` 的取值范围一致，`base_url` 须是 `http:` / `https:` URL。服务器存配置时**不访问** Base URL；实际调用时照旧走公网校验。

各用途选择的语义沿用现有本地逻辑：

| 槽 | 对应本地键 | `profile_id = NULL` 的含义 |
| --- | --- | --- |
| `default` | 各配置的 `isDefault` | 取第一条未删除配置 |
| `translation` / `rewrite` / `agent` | `qm_ai_<purpose>_profile_override` | 有站点 AI 用站点 AI，否则用默认配置 |
| `onepage` | `qm_ai_onepage_profile_override` | 跟随 `rewrite` |

不同步的本地状态：`qm_ai_active_profile`（设置面板里当前选中的条目）和不带 `_override` 的 `qm_ai_<purpose>_profile`（由上表推导出的缓存）。

## 4. 接口

两条路由，都要求登录，都受现有同源检查保护。

### `GET /api/me/ai-profiles?since=<revision>`

返回 `revision > since` 的配置（含删除标记）和选择，以及当前最大 `revision`。`since` 省略时返回全部。

```json
{
  "revision": 42,
  "profiles": [{ "id": "ai-…", "name": "DeepSeek", "provider": "deepseek", "…": "…",
                 "updatedAt": 1765380000000, "deletedAt": null, "revision": 41 }],
  "selections": [{ "slot": "translation", "profileId": "ai-…", "updatedAt": 1765380000000, "revision": 42 }]
}
```

### `POST /api/me/ai-profiles/sync`

先应用客户端的改动，再返回 `since` 之后的全部变化，客户端一个往返就能完成推和拉。

```json
{
  "since": 40,
  "profiles": [{ "id": "ai-…", "baseRevision": 38, "updatedAt": 1765380000000,
                 "deleted": false, "name": "…", "provider": "…", "baseUrl": "…", "model": "…",
                 "temperature": 0.7, "maxTokens": 2000, "createdAt": 1765300000000 }],
  "selections": [{ "slot": "agent", "profileId": "ai-…", "baseRevision": 39, "updatedAt": 1765380000000 }]
}
```

响应与 `GET` 相同，另加每条改动的结果：`applied`，或 `stale`（服务器上的版本更新，客户端应采用返回的版本）。

**Key 防线：** 请求体里只要出现 `apiKey`、`api_key`、`key`、`secret`、`token` 等字段（任何层级），整个请求以 400 拒绝，不写入任何东西。对这条路由不记录请求体。字段白名单之外的其他字段一律丢弃。

限流：每个用户每分钟 60 次，复用 `createRateLimiter`。

## 5. 合并规则

服务器对每一条改动（配置或选择）：

1. 服务器上没有这条 → 直接写入。
2. `baseRevision` 等于服务器当前 `revision` → 客户端是基于最新版本改的，直接写入。
3. `baseRevision` 小于服务器当前 `revision` → 两边都改过，属于真冲突：比较 `updatedAt`，晚的赢；相同则服务器版本赢。客户端的 `updatedAt` 先夹到不晚于服务器当前时间，防止某台设备时钟超前后永远赢。
4. 删除也是一次修改：带 `deleted: true` 和自己的 `updatedAt` 参与同样的比较。删除后在另一台设备上修改（修改时间更晚）会让这条配置复活，这是「以最后修改为准」的直接结果。
5. 删除一条配置时，在同一事务里把指向它的选择清为 `NULL`。

客户端收到结果后：

- 用服务器返回的配置覆盖本地对应条目的元数据，**Key 按 id 保留本地的**。
- 服务器上已删除的配置从本地移除，连同本地保存的 Key。
- 本地缓存里出现服务器没有的选择 id 时，沿用现有的 `profileExists` 回退逻辑。

## 6. 首次同步与去重

每台设备对每个账号第一次同步时（本地没有 `qm_ai_sync:user:<id>` 记录），先拉取服务器全量，再按下面的顺序处理本地配置：

1. **跳过未动过的种子配置。** 首次打开自动生成的默认配置在创建时加 `origin: 'seed'` 标记，用户保存过一次就去掉。已经存在、没有标记的老配置，用「没有 Key、名称和 Base URL / 模型都等于预设默认值」来识别。只要服务器上已经有任何配置，种子配置就不上传，并从本地删除。
2. **按内容指纹去重。** 指纹 = `provider` + 规范化后的 `baseUrl` + `model`（不区分大小写）。本地配置的指纹和服务器上某条未删除配置相同时，不上传，改用服务器的 id：本地 Key 挂到服务器那条配置上，本地各用途选择里的旧 id 也改成服务器 id。
3. 其余本地配置作为新增上传。
4. **选择槽**：服务器已有值的以服务器为准；服务器没有的，上传本地的值（已按第 2 步换成服务器 id）。

这样上线当天，第一台同步的设备把自己的配置传上去；第二台设备上内容相同的配置自动并到同一条上，各自的 Key 留在各自设备，不会出现重复。

## 7. 未登录配置的处理

登录成功、首次同步完成后，若 guest 作用域里有符合下面条件的配置，弹一次确认：

- 不是种子配置；
- 指纹和账号里任何一条未删除配置都不同。

文案：「这台设备上有 N 个未登录时保存的 AI 配置，要加到你的账号吗？API Key 仍只保存在这台设备上。」按钮：「加入账号」/「不用了」。

- 加入：复制成账号作用域里的新配置（新 id，带本机 Key），标记为待上传。guest 作用域的原配置保持不动。
- 两种选择都记录到 `qm_ai_guest_import_decided:user:<id>`，同一台设备、同一个账号只问一次。

如第 1 节所说，这个提示主要会出现在保留了旧版本地数据的设备上。

## 8. 客户端同步时机

本地新增一个键 `qm_ai_sync:user:<id>`：

```json
{ "revision": 42, "rows": { "ai-…": 41, "slot:agent": 42 }, "dirty": ["ai-…", "slot:agent"] }
```

- `rows` 记录每条配置和选择最后一次从服务器看到的 `revision`，作为下次上传的 `baseRevision`。
- `dirty` 记录本地改过、还没上传成功的条目。

触发同步：

- 登录成功、页面启动拿到 `/api/me` 之后；
- 保存配置、删除配置、修改用途选择之后（防抖 1 秒）；
- 页面从后台切回前台（`visibilitychange`）。

失败（离线、5xx、旧服务器 404）时保留 `dirty`，等下一次触发，不弹错误；设置面板底部显示一行小字「未同步」。退出登录时保留账号作用域的本地缓存（与现在一致），停止同步。

新设备上同步来的配置没有 Key：配置列表已有的「未填 API Key」显示和「需要先保存一个可用的 AI 配置」提示照常生效，不新增界面。

## 9. 测试

- `lib/store.js`：合并四种情况（新增、无冲突修改、冲突修改两方向）、删除与复活、删除时清选择、180 天清理、50 条上限、`revision` 单调。
- 路由：未登录 401；跨站 403；请求体含 Key 字段 400 且不写入；非 http(s) Base URL 400；增量 `since`。
- `public/app.js`（抽取函数单测）：指纹规范化、种子识别、首次同步去重与 id 替换、Key 按 id 保留、收到删除标记时一并删除本地 Key、上传载荷里永远没有 `apiKey`。
- 回归：同步路由不出现在任何日志输出里。

## 10. 上线

- 不加功能开关。旧前端不会调用新接口；新前端遇到 404 就静默不同步。
- 前端资源版本号和 `sw.js` 照常更新。
- README 的 AI 配置一节加一句「配置跟账号同步，API Key 只保存在各设备」。
- 部署流程同前；上线后先在你自己的两台设备上各开一次，确认第 6 节的去重结果，再关 Issue #49。

## 11. 估算

服务器约 250 行（store + 路由），前端约 300 行，测试约 300 行。预计一个 PR，评审照例交给 Neon。
