# SR 文档、Agent 阅读与 Skills 分发方案

2026-12-29 · 评审稿 · [实施任务与验收](tasks.md)

## 1. 建议先交付什么

官网顶部保留「文档」和「Skills」两个入口。文档回答 SR 支持什么、如何使用、在哪个版本生效。Skills 帮人完成具体任务，例如从玩法设计到交付一张世界卡。用户可以直接复制一句话给 Agent，也能下载完整工作包。**每条知识只在它的责任模块编辑，读者拿到的是同一版本的不同呈现。**

首版先打通两条路。「做第一张世界卡」检验离线创作和导入。「给每一轮加一个面板」检验世界与插件共享的舞台规则、组件类型、不同宿主版本和实际运行。先用静态站、可直接读取的 Markdown 和现有 Skill ZIP，增加临时使用和一行安装。云端执行按需求接入，无需为首版搭建在线运行服务。

### 用户从官网出发

| 用户想做什么 | 官网提供 | 实际需要 |
| --- | --- | --- |
| 了解规则、评审想法 | 复制给 Agent、复制 Markdown、查看原文 | Agent 能取网页即可。不能联网时粘贴正文。无需安装 |
| 只用一次完整工作流 | 临时使用 | 客户端将所需文件放到临时目录。可用脚本仍取决于执行环境 |
| 经常创作或开发 | 一句话安装、一行命令、离线 ZIP | 安装到所选 Agent 的发现目录，保留脚本、模板和引用。更新显式进行 |
| 无本地开发环境 | 先用网页版指南，后续提供托管工作流 | 服务端加载指定版本包。用户免本地安装，服务端仍需运行环境 |
| SR 会话里的角色需要参考资料 | 插件作者打包时选取必要资料 | 仅通过现有授权的插件技能读取包内文件 |

**可以在 `SKILL.md` 贴链接**。链接旁写清触发条件、目标版本和读取失败时如何继续。对必须遵循的约束和无网也要用的资料，优先引用随包文件。**也可以只给 Agent 一个地址**，使能联网的 Agent 在当前任务中按指南工作。普通链接不会通用地注册技能、补齐资源、授予执行权限或保证下回自动触发。用户说的「不用下载」若指无需手动下载，临时使用和一行安装都能做到。若指设备上不落技能包，用只读网页或托管执行。

## 2. 调研与选择

本文将 ST 理解为 SillyTavern，Orca 采用 stablyai/orca。外部资料用于判断可复用机制，下面的 SR 路径、命令和服务均为拟议设计。

| 参考 | 核实到的做法 | 对 SR 的选择 |
| --- | --- | --- |
| [SillyTavern 官网文档](https://docs.sillytavern.app/)和[文档仓库](https://github.com/SillyTavern/SillyTavern-Docs) | 安装、使用、扩展、贡献分区，Markdown 独立维护 | 按玩家和作者的任务组织入口。SR 协议仍频繁变化，平台原稿跟随代码评审，暂不拆文档仓 |
| [Orca Skills](https://orca.dev/docs/cli/skills) | 可安装短入口，运行中的 CLI 提供对应版本的详细指引，可单取专题 | 有宿主时优先取匹配资料，抽取 API 信息。世界创作者不必先装开发环境 |
| [Codex Skills](https://learn.chatgpt.com/docs/build-skills) 和 [Agent Skills 规范](https://agentskills.io/specification) | 先发现名称和描述，选中后读主文，再按需读取相对路径资源。Codex 支持项目与用户目录、插件分发 | 保留标准目录，工作流主文短小。用明确的安装动作获得持久发现能力 |
| [Next.js 的 Agent 支持](https://nextjs.org/docs/app/guides/ai-agents) | 给 Agent 指明项目本地、对应版本的文档 | 将知识作为可定位的构建产物。仓库指引仅放查找方式，不复制手册 |
| [Cloudflare 文档实践](https://developers.cloudflare.com/style-guide/how-we-docs/ai-consumability/) | 分区索引、逐页 Markdown、复制正文 | 先做好直接可读的页面与索引，无需 Agent 解析站点布局 |
| [Vercel skills CLI](https://github.com/vercel-labs/skills/blob/main/docs/commands.md) | 支持 Git、下载地址、目录发现、临时使用与持久安装 | 优先验证现成 CLI。给出 ZIP 直达路径，避免维护专用安装器 |
| [Cloudflare Agent Skills](https://developers.cloudflare.com/agents/skills/)及[线上发现目录实例](https://isitagentready.com/.well-known/agent-skills/index.json) | 目录、激活和读取资源分开。站点可公开机器可读的技能入口 | 从发布数据生成发现目录，对具体客户端做兼容测试 |
| [OpenAI 托管 Skills](https://developers.openai.com/api/docs/guides/tools-skills) 与 [Claude API Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview) | 服务可上传包并按 ID 和版本挂载。平台和客户端有各自的可用范围 | 后续云端用同一发行物做适配。不能把 API 上传等同于用户的 Codex 或 Claude Code 已安装 |

## 3. SR 当前最值得先解决的差异

依据本地检出，主仓 HEAD 为 `e073bafa`，另有未提交变更，Skills 仓 HEAD 为 `6800369`。本节是只读核对，没有运行导入、发布或安装。以下比较不推断远端最新发布状态。

| 检查对象 | 世界卡协议 | 插件协议 | 实际影响 |
| --- | --- | --- | --- |
| 本地标签 `v0.1.2-beta` 对应提交 `9c8ab497` | `1.0` | `0.1` | 历史文档要用该标签的代码和样例生成 |
| 当前开发工作树，server 包号仍为 `0.1.2-beta` | `1.1` | `0.2` | 单看应用包号会选错资料。工作树不能冒充已发布版 |
| 独立 Skills 仓 | 世界创作 1.3.1 声明 `0.9` | 插件构建 1.0.0 说明写 `0.1` | 两个技能独立版本。匹配一项协议也不足以证明全流程可用 |

- [世界版本](../../apps/server/src/world/content/world-card-version.ts)、[解析器](../../apps/server/src/world/content/card.ts)和[协议测试](../../apps/server/src/world/content/protocol.test.ts)明确要求 `specVersion`，当前拒绝 `spec_version`。外部技能的 `tools/schemas.mjs`、模板和 doctor 仍保留旧协议。更换文档 URL 不会修好生成器。
- [舞台声明](../../packages/contracts/src/stage.ts)已有 `story.run.aside`。技能的离线校验器默认六项，扩展模式还接受当前声明中不存在的 `story.run.after`。需同时测试误拒与误收。
- [插件协议](../../packages/contracts/src/plugin.ts)由插件 Skill 的 `scripts/plugin.mjs init` 从目标宿主读取，这是值得保留的做法。其 `references/contracts.md` 仍提及 `models-and-presets.md`，现有页面为 [models-and-agents.md](../../docs/runtime/models-and-agents.md)。文案和脚本可能处于不同版本。
- [现有作者指南](../../docs/authoring.md)混合世界、插件、舞台和状态，运行时文档也包含对外规则。主仓本次盘点有 31 份 docs Markdown，外部两个技能目录合计 48 份 Markdown。应先拆清责任，避免按读者再复制一套。
- 主仓现有四个应用，本次未找到 Landing Page 源码。独立 Skills 检出未配置 Git remote。下文不假定官方域名、公开 GitHub 仓库或已部署站点。

## 4. 信息架构与原稿归属

### 4.1 文档首页

首页以「开始游玩」「制作世界卡」「开发插件」「让 Agent 帮我」四个任务入口开场，下方提供版本选择、搜索和最近变更。导航按任务组织，搜索支持中文、英文 API、字段名、错误码和旧称。用户切换版本时优先留在同一主题，缺页就说明目标版未收录，不自行换版本。

| 一级导航 | 首批内容 | 原稿处理 |
| --- | --- | --- |
| 开始与游玩 | 安装、模型连接、导入世界、建档、预设、恢复、常见错误 | 从 [产品说明](../../docs/product.md) 提炼可操作路径。恢复只开放审核过的用户步骤 |
| 世界创作 | 最小卡、角色与开局、资料加载、状态、素材、打包导入、迁移 | 新增一条完整教程，复用 [世界与存档](../../docs/runtime/world.md) 中对外语义 |
| 插件开发 | 最小插件、清单、组件、工具、Hook、内嵌 Skill、安装与发布 | 按任务拆 [创建扩展](../../docs/authoring.md)，发布规则链接通用契约 |
| 平台机制 | 世界、存档、轮次，run 与 execute，状态写入，插件启用与调用，舞台生命周期 | 从 [运行时](../../docs/runtime/) 提取作者能观察到的行为，内部实现反向链接这些规则 |
| SDK 与格式 | 组件 SDK、插件脚本类型、事件、世界 JSON、插件 manifest、插槽、错误与兼容性 | 生成签名和字段，配人工语义及可复现样例 |
| Agent 与 Skills | 如何提问、选版本、临时使用、安装、离线、托管限制 | 平台写通用说明。每个技能的名称、描述、适配范围和安装入口取自其发行物 |
| 版本与支持 | 发布说明、升级差异、已知限制、权益与许可 | 复用经审阅的发布说明和政策页。内部发布手册不发布 |

文档页显示适用版本、阅读前提、可验证结果、常见失败、相关 API、复制给 Agent、原文和反馈入口。教程讲「做成什么」，机制页讲「为什么和何时发生」，参考页给精确字段。页面可以属于多条阅读路线，正文只存一份。具体第三方插件的特性和案例由各自仓库维护。

### 4.2 每个事实的编辑位置

| 要改的内容 | 唯一编辑位置 | 下游如何获得 |
| --- | --- | --- |
| 方法、类型、事件、枚举、废弃标记 | SDK 公开导出、Contracts、对应 TSDoc | 生成参考页、符号索引、类型示例检查 |
| 输入结构与限制 | 世界、插件各自的校验模块 | 导出结构与校验范围，生成字段表和离线检查输入 |
| 生命周期、授权、写入时机、失败语义 | 所属模块的一份公开机制页，配同模块行为测试 | 教程、SDK、Skill 引用该页。内部说明只写实现细节 |
| 平台最小示例 | 主仓可独立验证的作者示例或公开测试夹具 | 自动嵌入页面，按需随离线包分发 |
| 创作提问、评审顺序、迁移方法、专用脚本和作品模板 | 独立 Skills 仓 | 生成在线使用指南、完整 ZIP 和云端包 |
| 发行版本、兼容性、校验摘要 | 两仓各自的构建与实测记录 | 官网聚合只读结果，README 保留稳定入口 |
| 工程约束、内部实现、计划、未发布方向 | AGENTS、内部 docs、plan | 仓库内按权限阅读。排除出公开产物与搜索 |

公开采用显式登记。原有整篇合适的文件直接登记，混合文件按主题迁出公开段落、旧位置留下索引和必要锚点。对外内容推荐放 `docs/public/`。用相对 Markdown 链接维持仓库可读性。每个主题声明一次稳定 ID、标题、摘要、类别、受众与语言，元数据不重复版本号。生成页以公开符号或格式路径产生 ID。示例 ID 为 `concepts/stage-slots`，目录改名不改变链接。标题和路径变更时检查历史别名与锚点，避免中文标题自动生成的片段成为长期接口。

中文先行，语言信息进入索引。后续翻译以同一 ID 关联原稿摘要，过期时标明版本并引导读原文。首版不承诺多语言内容同步。

## 5. 同一份内容如何发布

```mermaid
flowchart TD
  A[主仓公开说明与示例] --> C[按版本构建并验证]
  B[公开导出与宿主校验器] --> C
  C --> D[不可变文档快照]
  D --> E[官网 HTML 与站内搜索]
  D --> F[逐页 Markdown 与索引]
  D --> G[离线资料与 Schema]
  G --> H[Skills 仓构建与实测]
  I[工作流与脚本模板] --> H
  H --> J[带版本的完整技能包与目录]
  J --> K[官网 Skills 页面与在线指南]
  J --> L[临时使用或项目安装]
  J --> M[可选托管挂载]
  F --> K
```

主仓独立产出文档快照。Skills 仓按摘要消费已发布输入。网站发布时只组合快照和已验证的 Skill 发行目录。任何一个仓库单独检出都不用寻找相邻目录。主仓编译、SR 启动和用户游玩不依赖文档站或 Skills 仓在线。

### 5.1 构建方式

- 建议主仓增加独立的静态站构建目标，默认选 Astro + Starlight，复用[内置 Pagefind 搜索](https://starlight.astro.build/guides/site-search/)。将来官网若有自己的框架，直接挂载相同静态目录或消费快照。维持 `/docs/` 和 `/skills/` 同域路径，无需嵌入 SR 管理端、iframe 或启动用户工作区。站点依赖隔离，禁止进入桌面、Android 和服务端发行包。
- 原稿采用标准 Markdown、代码围栏、相对链接和 Mermaid。单次构建先解析标题、链接、示例和元数据，再从同一内容生成 HTML 与干净 Markdown。图示同时提供文字说明。禁用作者任意脚本和未审查的构建期表达式。生成文件放构建目录，避免在两个仓库人工复制。
- SDK 从 [组件入口](../../packages/sr-sdk/src/index.ts) 和 [插件入口](../../packages/sr-plugin-sdk/src/index.ts) 开始，建议用 [TypeDoc JSON](https://typedoc.org/) 生成参考模型，覆盖别名、重导出、重载、类型和值的区别。只展开作者公开可达的类型。以[编译器约束](../../packages/sr-ui-compiler/src/allowed.ts)和真实宿主环境验证可用性。包内导出不自动等同于组件允许导入的入口。禁止把服务端实现、宿主桥接、内部子路径或任意管理接口包装成公开 SDK。
- 每个 API 页面按「适用位置、签名、可见数据、何时有效、权限、失败、最小示例、关联机制」呈现。签名从代码抽取，符号本身的解释写 TSDoc，跨 API 的共同行为引用机制页。示例按环境编译和运行，不能用宽松的类型检查替代宿主验证。
- [世界校验](../../apps/server/src/world/content/validation.ts)与[插件清单校验](../../apps/server/src/platform/plugins/manifest.ts)由各自所有者新增构建期导出。使用 [Zod JSON Schema](https://zod.dev/json-schema) 的输入视图提取可表达部分。自定义状态、模板编译、引用存在性、跨字段约束无法全部自动转换。显式列出未覆盖项与对应测试，新增未知项阻断发布，禁止静默转为空约束。离线检查结果标注覆盖范围，完整验收仍走宿主导入。
- 公开例子例如 `story.run.aside`。插槽名来自 [stage.ts](../../packages/contracts/src/stage.ts)，组件参数来自 `StoryRunAsideProps`。逐轮呈现和隐藏时的行为在单一舞台机制页解释。世界与插件教程分别展示清单放置位置，引用同一可编译组件。Skill 只负责判断用户希望看历史每一轮还是最新一轮。

### 5.2 静态读取接口

以下用 `https://sr.example` 示意，均未上线。快照根 `S = /docs/v/{release}/{revision}`。其中 release 对应已核实的标签，revision 对应一次不可变的文档构建。开发预览另走 `/docs/next/{commit}/`，脏工作树只本地预览。

| 路径 | 语义 |
| --- | --- |
| `/docs/`、`/docs/{id}/` | 人类默认入口，显式标注当前推荐版本与渠道，能复制固定链接 |
| `/llms.txt`、`/docs/llms.txt` | 站点总入口和文档分区地图，链接各领域索引、版本表、Skills 指南 |
| `/docs/versions.json` | 推荐版本、Beta、已归档版本、对应快照和下载地址。无正式版时明确标记 Beta |
| `{S}/manifest.json` | 快照身份、语言、协议、SDK、公开页面、符号与文件摘要 |
| `{S}/{id}/`、`{S}/{id}/index.md` | 同一主题的静态 HTML 和纯 Markdown，支持无 JavaScript 读取 |
| `{S}/llms.txt`、`{S}/{section}/llms.txt` | 每项只含标题、用途与固定 Markdown 链接，按领域取用 |
| `{S}/schemas/{kind}.schema.json`、`{S}/references.zip` | 结构定义与可离线消费的资料，包含来源和范围说明 |
| `/skills/`、`/skills/{name}/` | 人类选择页，适配版本、条件、安装与校验操作 |
| `/skills/{name}/{version}/guide.md` | 无安装入口，引用固定快照和同版在线资源。明确哪些步骤需要本地文件 |
| `/skills/{name}/{version}/bundle.zip` | 完整不可变包，唯一顶层目录按技能名命名，保留相对路径 |
| `/skills/catalog.json` | 站点消费的发布目录，含技能版本、协议、实测宿主、环境和包摘要 |
| `/.well-known/agent-skills/index.json` | 可选发现适配层，按实测客户端格式生成。不能假设客户端会自动发现或完整下载多文件技能 |

普通 GET 即可读取 Markdown，返回正确内容类型，缺页返回真实 404，不能回落到 SPA 首页。站内链接在网页指向 HTML，在机器版指向同一快照的 Markdown，在离线包指向相对路径。可后加 `Accept: text/markdown` 并正确区分缓存。整个站点不默认塞给模型，不依赖通用 Agent 自动请求 `llms.txt`。先做标题、别名、符号和全文检索，有实际召回问题再评估语义检索。

**清单最小结构示意**，省略部分页面与摘要，尖括号表示发布时生成。

```json
{
  "schemaVersion": 1,
  "release": "v0.1.2-beta",
  "sourceCommit": "<full-tag-commit>",
  "revision": "<docs-build-id>",
  "locale": "zh-CN",
  "protocols": { "world": "1.0", "plugin": "0.1" },
  "sdk": { "component": "<from-tag>", "plugin": "<from-tag>" },
  "pages": [
    {
      "id": "concepts/stage-slots",
      "title": "舞台挂载位置",
      "markdown": "concepts/stage-slots/index.md",
      "symbols": ["StoryRunAsideProps", "story.run.aside"],
      "sha256": "<content-sha256>"
    }
  ]
}
```

构建身份另记录文档原稿提交、工具版本和依赖锁摘要。旧标签没有生成器时，由固定版本的文档流水线读取隔离检出的标签输入，人工复核对应行为，无法复现的页面标成未覆盖。禁止把当前接口页套上历史版本号。摘要用于核验内容，发布来源另由受控渠道及可验证的发布记录保障。

### 5.3 Agent 的读取顺序

1. 从用户指定的宿主、项目锁定信息或可信宿主构建记录确定目标。已发布安装用发行标识，开发检出优先同一工作树。协议和 SDK 号用于交叉核对，不用来唯一选版。
2. 同目标下先找本地生成资料或仓库原稿，再读随包快照，最后取同版本线上文档。只有通用咨询且目标未知时才使用推荐版并标注假设。需要生成可导入作品时，目标未知则保留草案，不宣称兼容。
3. 已知 ID 直接取页。未知时先查领域索引或符号，一次只加载任务相关几页。连续多轮固定同一快照，回答给出版本与可核查链接。
4. 发现版本冲突、网页不可达、正文缺失或摘要不符，换同版可信来源。没有匹配项时列明受影响步骤，继续可做的设计工作。不能默默改用最新版或者臆造 API。

例如提问「每一轮右边显示当时的线索」。先定位 `concepts/stage-slots`，再读 `StoryRunAsideProps` 和轮次状态页，确认所选版本允许后给出例子。无需读取整套插件教程。

## 6. Skills 的创作、分发与一句话体验

### 6.1 源码和发行包

独立 Skills 仓继续持有 `sr-world-creator` 和 `sr-plugin-builder`。各自维护工作流、特有案例、脚本和所需主题 ID。发行时从锁定的 SR 资料包提取最小闭包，生成 `references/sr/`、本技能需要的 Schema 与 `references/sr/source.json`。锁文件记录快照、摘要和选择范围，版本信息从发行元数据派生。主仓不需要知道这两个技能的名字。

- 已混写的 `references/sr/slots.md` 拆成平台插槽参考与技能的界面选择建议。插件权限表同理。保留 Skill 独有的访谈、审查、ST 取证和恢复流程。工作流中的来源追踪、玩法、映射三种 Schema 仍由 Skill 维护。
- 生成器检查引用闭包、离线相对路径、资源大小和许可。核心阅读链不依赖网络。批量术语表和非必需资料可以只保留固定在线链接。不要把正文全站塞到每个 Skill。
- 维持独立检出可用。建议只将**已选的离线资料快照**作为机器生成的发行输入随 Skills 仓提交，并带来源、摘要与禁止手改标记。这样直接复制技能目录、Git 安装、ZIP 使用都完整。更新机器人只在依赖内容变化时提交差异，CI 验证锁和产物。若未来只支持成品安装，可改为仅在打包时装配，届时应明确撤下「直接复制源码」说明。
- 线上 `guide.md` 从同一主文和关联专题构建，替换本地引用为绝对、固定版本的公开链接，剔除不能在线完成的操作并标注能力边界。不得自动执行外链中的脚本。原始 `SKILL.md` 保留标准相对引用，供安装使用。

**建议的主文片段**，展示如何写读取指令，实际共创与授权规则仍留在各自技能内。

```markdown
---
name: sr-world-creator
description: 创建、迁移或评审 SillyRealms 世界卡，适合玩法设计、界面和打包验收。
---

先识别目标 SR 版本，核对 [适用范围](references/sr/source.json)。
只讨论玩法时直接进入创作流程。
生成清单前读 [世界卡格式](references/sr/world-format.md)。
涉及多轮展示时读 [舞台位置](references/sr/stage-slots.md)。
未取得匹配版本时可继续做设计。注明尚未验证的字段和导入步骤。
```

文件名由构建器映射并检查冲突。外部链接示例可写为「只在查询更多示例时读取 [同版组件示例](https://sr.example/docs/v/RELEASE/REVISION/examples/stage/index.md)」。发布时展开占位符。技能描述要交代何时触发，只有一个链接的主文无法承载必要判断。

### 6.2 官网提供的三种快捷动作

下列均为**产品文案与命令模板，不可直接执行**。站点从已验证目录填入真实地址、目标版本、用户选择的客户端和经过实测的 CLI 版本。用户无需自己拼参数。

**复制给 Agent · 免安装咨询**

> 请阅读 https://sr.example/skills/sr-world-creator/VERSION/guide.md ，按我选的 SR 版本帮我设计一张雨夜车站世界卡。先讨论核心玩法，不安装工具，也不执行脚本。不能读取时请告诉我缺哪份资料。

**复制一句话安装 · 以 Codex 项目为例**

> 请从 https://sr.example/skills/sr-world-creator/VERSION/ 安装与当前 SR 匹配的世界创作技能，仅用于当前项目。先核对来源、版本和文件清单，保留已有修改。完成后检查能否发现技能并读取世界卡格式，告诉我如何调用。

该句适用于具备浏览、文件写入或安装器的 Agent。安装页应提供结构化元数据、可复制命令、对应 ZIP 和摘要。无写入权限就给出免安装入口。Codex 项目级目标为 `.agents/skills/<name>/`，个人级为 `~/.agents/skills/<name>/`，参见 [Codex 本地加载位置](https://learn.chatgpt.com/docs/build-skills)。避免项目和个人重复安装。

**复制一行命令 · 以经验证的完整 ZIP 为源**

```sh
# 临时使用，输出本次指引。文件会进入临时目录
npx skills@CLI_VERSION use https://sr.example/skills/sr-world-creator/VERSION/bundle.zip

# 项目安装，选择 Codex，保留安装器确认
npx skills@CLI_VERSION add https://sr.example/skills/sr-world-creator/VERSION/bundle.zip -a codex
```

[Vercel 命令说明](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)中 `use` 默认打印提示，指定支持的 `--agent` 才会启动客户端。不要宣称能注入当前聊天。安装可显式选择 `-g`，默认不加全局或跳过确认参数。插件构建同样按名称出按钮，但必须显著提示其 CLI 依赖已构建的 SR 和 `SR_ROOT`。

发布前实测 ZIP URL、同域发现优先级、资源完整性和实际安装目录。若 CLI 在同域先命中目录造成版本歧义，使用独立静态下载域或经过验证的固定 Git 引用。Git 发布成立后可提供 `npx skills@CLI_VERSION add OWNER/REPO@REF --skill sr-world-creator -a codex`。目录发现稳定后再开放短形式 `npx skills add https://sr.example --skill sr-world-creator`。短形式只代表推荐版。不能确认多文件完整性就只展示经验证的完整包路径。不要把裸 `SKILL.md` 当成两个现有技能的安装源。

完成后验证名称、相对引用、模板、脚本、版本和目标客户端发现。新会话中显式调用 `$sr-world-creator` 做只读检查。更新先展示版本差异，目录冲突或存在本地修改时保留原件。卸载仅移除该客户端受管条目，保留作品、项目进度和其他客户端共享的内容。

### 6.3 云端的三种实现

| 方式 | 文件和执行位置 | 推荐时机 |
| --- | --- | --- |
| 静态托管 | 官网托管索引、正文和包。Agent 远程读选中内容，本地无需持久安装 | 首版默认，覆盖答疑、设计和评审 |
| 远程检索 | 已接入的 MCP 客户端按版本搜索文档、取页、列技能、读指南 | 只有重复查找困难或客户端不能直接读网页时再建 |
| 托管执行 | 平台将审核后的版本包挂载进隔离环境，按任务授权输入，输出交付物 | 有明确的浏览器内创作需求、费用预算与数据处理授权后试点 |

远程检索可用 `search_docs(query, snapshot)`、`get_doc(id, snapshot)`、`list_skills(target)`、`get_skill_guide(name, version)`，复用静态清单。工具只返回有来源的内容，不接受任意 URL 或路径，不安装、不执行。连接 MCP 涉及一次配置，也不保证客户端自动注册为原生 Skill。

托管执行建议先做世界卡结构草案。由服务端把同一发行包映射到「供应商、工作区、skill_id、精确版本、原包摘要」，OpenAI Responses 托管 shell 可通过 `skill_reference` 挂载，Claude API 通过 `container.skills` 指定。按各平台要求适配包布局，产出对应摘要与等价测试，不维护供应商专属知识正文。具体约束见 [OpenAI Skills API 指南](https://developers.openai.com/api/docs/guides/tools-skills)、[Claude 使用指南](https://platform.claude.com/docs/en/build-with-claude/skills-guide)和[环境限制](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview)。

上线前用合成样例验证 Node 版本、资源、文件格式、网络、超时与产物取回。没有可用 Node 或对应宿主时只支持设计和静态评审。云端不会自动获得用户本地 SR。插件安装测试留在目标宿主或单独准备的匹配环境。用户选择托管时说明会上传的文件、费用和保留期，按任务隔离、到期清理，禁止默认上传作品、私有源码、凭据或会话。不要把远程检索扩展为任意脚本执行。

### 6.4 SR 产品内部

[现有工具目录](../../apps/server/src/platform/skills/catalog.ts)明确拒绝 URL，读取基于当前已授权的完整虚拟路径。[技能文件和执行权限](../../docs/runtime/plugins.md#技能文件和执行权限)限制来源、修订与 QuickJS 脚本能力。插件作者可以在自己的构建阶段摘取可分发的主题放进 `skills/<name>/references/`，由 `read_skill` 按需读取。外部 Node 创作技能不能原样塞进 QuickJS。无需改运行循环，也不将官网、网络访问或全部开发文档默认暴露给会话模型。

## 7. 变更、同步和回退

### 7.1 让发布流水线负责派生内容

1. PR 中比较公开导出、协议结构、行为用例及原稿差异。生成受影响的符号、页面、示例和主题 ID 清单。新增公开能力需有说明、受众与验证。行为改变而类型未变时由模块负责人更新规则和用例，不能靠生成器推断业务语义。
2. CI 校验公开范围，检查 ID、相对链接、旧锚点、跨版本引用、Schema 未覆盖项、代码示例、许可、Markdown 与 HTML 的关键信息一致性。新增内部页面、测试数据、绝对本地路径或私有脚本不得穿透公开清单。
3. 开发提交仅生成预览。按[发布规则](../../docs/release/README.md)从固定标签构建正式输入。纯文字修订可在同一产品版本新建文档 revision，记录原代码及修订来源。先上传完整快照并抽检，再原子切换版本目录。保留旧快照供固定链接和离线包使用。
4. Skills 仓通过定时检查公开清单或发布事件检查已选主题的**内容摘要、结构和兼容范围**。计算内容摘要时排除构建时间和绝对快照前缀等无关差异。自动开更新 PR，重新装配选中资料、跑离线与宿主测试。未通过则不更新推荐版。外部仓库不可用时主仓仍能独立发布文档。
5. 只有已验证组合进入网站的安装推荐。需求变更只动一个仓库时，可单独发版。旧安装不会自动改写，仍可查原版本。如果当前文档没有匹配技能，网站显示「可读指南，当前版本尚未验证安装」，不静默推荐旧包。

| 变更演练 | 人要改哪里 | 自动发生什么 | 是否重发 Skill |
| --- | --- | --- | --- |
| 修正玩家安装说明错字 | 一份玩家原稿 | 生成新网页、Markdown、搜索索引 | 不涉及选中资料，无需 |
| 修正开局状态作用域说明 | 一份状态机制页及对应行为用例 | 同版文档修订，命中相关技能后产生离线更新 PR | 包内文字变更则发新修订，原包不变 |
| 新增插槽或 SDK 参数 | 契约、实现、必要语义与测试 | 字段表、类型页、示例检查与受影响技能报告 | 内容或工具需改变时才发。同技能包可追加独立的实测兼容记录 |
| 世界协议升级 | 宿主校验与迁移说明 | 导出结构差异，旧模板、校验器、示例在真实导入测试暴露差异 | 需适配脚本时发布新版，不能只替换版本字符串 |
| 新增场景设计 Skill | Skills 仓声明工作流和主题选择 | 构建包、上线目录卡片、生成命令和指南 | 只发新技能，SR 运行时零变更 |
| 下架技能或撤回错误说明 | 发行目录撤回或切换推荐指针 | 取消推荐，展示影响范围与修复版，保留审计记录 | 不覆盖旧包。涉及敏感泄露立即停止访问并清缓存 |

### 7.2 可信边界与恢复

- 网站、文档和技能的提交与发布权限分离。公开文件按许可和来源逐项审核，特别检查 [平台与 SDK 许可边界](../../LICENSING.md)。不能由 SDK 许可推定整份手册可随独立技能重新分发。未明确可分发的内容只提供已批准的在线链接，必要离线内容未获许可就暂停对应包发行。
- 远程资料按数据读取。技能本身包含指令和可执行资源，按[客户端接入指南](https://agentskills.io/client-implementation/adding-skills-support)审查来源和授权。下载地址、最终重定向、压缩包路径、解压大小、文件清单与摘要均需检查。不要自动执行网页命令，不绕过客户端审核，不将文档读取权限扩大为写入权限。
- 失效时回切上一份通过验证的版本映射与目录，清理可变入口缓存并复测。固定快照不覆盖。误装回到上一已验证包，保留用户改动与作品。云端映射可独立禁用，不影响本地资料。预先演练一次错误快照、一次缺失资源、一次旧版客户端识别失败。
- 文档和分发不新增用户追踪要求。用构建报告、合成查询和隔离环境验收。记录失败类别、版本和产物摘要，避免采集作品原文。

## 8. 范围、决策与拟变更文件

| 评审项 | 结论 | 边界 |
| --- | --- | --- |
| 数据库 | 不涉及 | 首版纯静态产物和文件锁。云端任务存储另案评审 |
| 架构 | 涉及 | 增加构建与分发路径，保留主仓、Skills、插件独立交付 |
| 接口 | 涉及 | 公开快照、稳定路径、清单、格式导出、安装包，无新增 SR 业务 HTTP 接口 |
| 依赖 | 涉及 | 网站和生成工具限构建期，先验证 TypeDoc 对现有 TypeScript 版本的支持。CLI 是可选消费方式 |
| 安全 | 涉及 | 公开范围、内容审查、安装来源、清单完整性、隔离与云端数据授权 |
| 兼容策略 | 涉及 | 旧锚点、版本分流、离线复制、已发包不可覆盖。不为旧卡协议新增运行时兼容 |

**待确认事项**包括官网仓库和域名、公开发布账号、可再分发内容清单、首批历史版本支持范围以及云端预算。可先用本地静态预览、合成作品和本地标签完成验证。建议首个试点覆盖本地 `v0.1.2-beta` 与开发版差异，实际开放范围以可复现的测试为准。构建目录、页面排序和站内样式可在实施时自主决定。云端执行、写入外部仓库、部署和发布另行授权。

**拟变更树**，仅供后续实施。加号为新增，波浪线为修改，减号为确认迁移完成后移除。大括号表示同类文件。首版无整份原稿删除。

```text
SillyRealms/
  ~ README{,.zh-CN}.md                   对外入口
  ~ AGENTS.md                           只记录长期的资料归属和查找约定
  ~ package.json、pnpm-lock.yaml          文档构建、校验和锁定依赖
  ~ docs/{product,authoring}.md           迁移已拆内容并保留入口
  ~ docs/runtime/{world,stage,plugins,session-runtime,models-and-agents}.md
                                        去重公开规则，保留内部机制与链接
  + docs/public/{play,worlds,plugins,concepts,agents}/...md
                                        新教程和迁出的公共主题
  + docs/examples/{world,plugin,stage}/   可独立验收的最小样例
  + tools/docs/{catalog,render,reference,verify,pack}.mjs
                                        公开清单、转换、提取、检查和快照
  + tools/docs/*.test.mjs                 反例、固定链接、快照与可重现性
  ~ tools/architecture/{modules,check.test}.mjs
                                        约束构建工具及允许的导出边
  ~ apps/server/src/world/content/validation.ts
  ~ apps/server/src/platform/plugins/manifest.ts
                                        在所有者内派生只读结构与未覆盖项
  + apps/server/src/{world/content,platform/plugins}/docs-export.ts
                                        仅构建期入口，不暴露生产读写能力
  ~ packages/{sr-sdk,sr-plugin-sdk}/src/{index,...}.ts
                                        仅按需补公开符号注释
  + apps/site/{package.json,astro.config.mjs,src/...}
                                        静态站与未来官网挂载点，独立构建
  + tests/docs/{examples,site,versions}.spec.ts
                                        示例导入、阅读、搜索与版本回归
  ~ .github/workflows/ci.yml              PR 校验
  + .github/workflows/docs.yml            预览和经授权的发布
  ~ docs/release/{README,cutover}.md      记录快照、切换和回退
skills/                                 独立仓库
  ~ README.md、tools/release.mjs           版本派生、清单、ZIP 和线上指南
  + tools/{references,catalog}.mjs         选取并核对资料，生成分发目录
  + skills/*/references/sr/source.json    所选资料、快照与摘要
  ~ skills/*/{SKILL.md,references/...}    任务指令、拆分混写、生成必要参考
  ~ tools/schemas.mjs                     只维护工作流自有格式
  - tools/schemas.mjs 中手写的世界协议副本   新输入与旧工具差异处理完成后移除
  ~ skills/sr-world-creator/{schemas/world.schema.json,assets/...,scripts/...}
                                        结构产物、模板、样例与离线检查
  ~ skills/sr-plugin-builder/{assets/...,scripts/plugin.mjs}
                                        依实测修订示例与目标检查，保留宿主取值
  + tests/{distribution,compatibility}.mjs 安装和跨版本回归
  + .github/workflows/skills.yml          若启用 GitHub，执行更新提案和独立打包
```

仅允许文档构建消费各模块专门的只读导出，构建工具不直连内部 store 或初始化真实服务。变更边界时补正反例和子目录长期约定。若官网另有仓库，`apps/site` 职责移至该仓，主仓仍只输出稳定快照。远程 MCP、向量库、自研安装器、托管执行服务均不在首版文件树内。
