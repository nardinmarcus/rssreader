# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- 主要用户：站长 Namoo 本人——中文 AI 内容创作者，每天在桌面浏览器（偶尔手机 / PWA）里扫读 AI 产品新闻、研究论文、播客和 GitHub Trending，挑出值得写的素材。
- 次要用户：注册访客，阅读公开内容、收藏、投稿链接。
- 管理员（当前 1 人）通过独立的 `/admin` 处理审核、订阅源、用户和站点 AI。

## Product Purpose

把分散的 AI 信息源聚合到一个阅读器里，并把「扫读 → 理解 → 留存」放在同一个工作区：原文阅读、中文翻译、速览（Onepage）、文章对话、私有划线与批注、精选期刊。它是聚合与阅读平台，不是创作平台：写作在独立的创作工具里完成，这里不提供草稿、公开点评等创作或社交功能。成功标准是每天能快速扫完新内容，并在几次点击内读懂一篇值得关注的文章、留下要点。

## Positioning

大多数 RSS 阅读器停在信息流；Namoo Reader 的独特之处在于帮读者读懂和筛选：每篇文章都能派生出翻译、速览等「资产」，日报、周报和月报再从中选出重点；所有派生内容都保留事实和来源。内容源由站长策展（内置源 + 自定义源），不是用户自行订阅的海量流。

## Operating Context

- 三栏工作区：订阅源 / 文章列表 / 正文；按内容类型切换（全部、文章、资讯、播客），另有收藏、历史、贡献榜、期刊、个人空间、贡献者主页等工作区视图。
- 正文区有资产标签：原文、翻译、速览（Onepage），以及目录、收藏、点赞、阅读设置、全屏。
- 浅色 / 深色 / 跟随系统三种主题；可安装为 PWA。
- 参考产品：Folo（app.folo.is）——用户点名为借鉴对象，作为工艺水准参照。

## Capabilities and Constraints

- 技术栈固定：Express + 原生浏览器 JavaScript（`public/index.html`、`public/app.js`、`public/styles.css`），无前端框架、无构建步骤。
- 前端资源 query 版本必须与文件哈希一致，并同步更新回归测试断言。
- 无 AI Key 时 RSS 与原文阅读照常可用；AI 功能依赖已配置模型或用户自带 Key（BYOK）。
- 本次重设计范围：阅读器主界面（桌面与手机）；`/admin` 和 `/me` 保持现状。

## Brand Commitments

- 名称：Namoo Reader；标志为圆形「N」字标。
- 界面语言：中文为主，技术名词保留英文。

## Evidence on Hand

- 真实内容：本地 SQLite 中的订阅源与文章（GitHub Trending、OpenAI News、Anthropic、Hugging Face 等），可直接用于设计验证。
- 截图：`docs/assets/namoo-reader-home.png`、`docs/assets/namoo-reader-article-list.png`。
- 不存在：用户评价、使用数据、营销素材，不得虚构。

## Product Principles

1. 扫读效率优先：一屏能判断哪些值得点开。
2. 正文是主角：长文阅读舒展，工具界面紧凑。
3. 从扫读到读懂、留存的路径要短且可见。
4. 不同内容类型（文章、资讯、播客）按其性质呈现，而非一刀切。

## Accessibility & Inclusion

键盘可达、可见焦点、尊重减少动态效果设置；浅色与深色主题均需满足 WCAG AA 对比度。
