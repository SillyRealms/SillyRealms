# SR 创作者内容协议与 camelCase 迁移方案

**首批已在主仓库实施。** [任务清单与验收](tasks.md)记录本地验证、发行阻塞项及第二批兼容评审范围。

## 1. 目标与决策

SR 自有 JSON 协议的字段及普通多词枚举统一采用小驼峰。世界卡整体升级到 1.0，预设使用同一协议标识。插件清单维持 0.1，主题继续只声明发布版本。优先交付创作者文件及其端到端读写链路。其他已有公开 SDK 和事件协议按自己的兼容边界分批切换。

迁移前同一概念有两种写法。例如世界卡 [UI 定义](../../apps/server/src/world/content/stage-ui.ts)接收 `message_rules`，[World Provider](../../apps/server/src/world-provider/ui.ts) 再映射到 [共享契约](../../packages/contracts/src/stage.ts)的 `messageRules`。新卡片、插件和共享类型直接使用同一字段。旧拼写只在识别旧输入及迁移时出现。

| 对象 | 迁移前 | 当前输出 | 决策 |
|---|---|---|---|
| 世界卡 JSON、作者目录和 ZIP 内 world.json | `spec_version: "0.9"` | `specVersion: "1.0"` | 字段、枚举、校验路径和输出整体切换 |
| Agent 预设，包括系统、用户和插件附带预设 | `version: 1` | `specVersion: "1.0"` | 删除原整数协议字段，暂不添加发布版本 |
| 插件 manifest.json | `specVersion: "0.1"` | 保持 0.1 | 保留 `version` 和 `minHostVersion`，附带的预设独立解析 |
| 世界卡远程目录 | 根 `schema_version: 1`，条目 `spec_version` | 根 `schemaVersion: 2`，条目 `specVersion` | 整数 2 标识目录结构的破坏性变更。条目值声明对应原包的世界卡协议 |
| ZIP 主题 | `version: "x.y.z"` | 保持原清单 | 不引入协议字段。渲染器内部整数不对外暴露 |
| 旧配色 JSON、独立 CSS、Skill | 无独立协议声明 | 保持现状 | 沿用已有解析规则 |

- `specVersion` 是内容格式的两段十进制字符串。每段为零或无前导零的正整数。严格按类型及支持清单分派，禁止转浮点、补段、去空格或用大小推断兼容。各类内容独立演进。
- `version` 表示作品发布版本，世界卡继续放在 `data.publication.release.version`。插件保留现有 SemVer 规则。一次格式转换不自动替作者升级作品版本，重新对外发行变更过的包时必须另定发布版本。
- 编辑并发仍使用 `revision`、`expectedRevision` 等现有凭证。RunData、插件数据里的数字 `version`、安装标识、文件摘要、缓存版本均不参与内容格式转换。

## 2. 完整字段映射

下表的路径相对 world.json 根。只处理列明位置。字段可选性、默认值、列表顺序、引用及其业务校验保持原义。

| 位置 | 原字段或枚举 | 目标 |
|---|---|---|
| 根 | `spec_version: "0.9"` | `specVersion: "1.0"` |
| `data.publication` | `creator_notes`、`update_url` | `creatorNotes`、`updateUrl` |
| `data.publication.release` | `published_at` | `publishedAt` |
| `data.characters[]` | `user_selectable` | `userSelectable` |
| `data.openings[]` | `user_character_ids` | `userCharacterIds` |
| `data.characters[].load` 和 `data.lorebook.entries[].load` | `keyword_logic`、`exclude_keywords` | `keywordLogic`、`excludeKeywords` |
| 上述两处 `load.mode` 的值 | `on_mention`、`on_demand` | `onMention`、`onDemand`，保留 `always` 和 `never` |
| `data.ui` | `message_rules` | `messageRules` |
| `data.extensions` 中 SR 专有的封面配置 | `cover_mosaic_enabled` | `coverMosaicEnabled` |
| 远程目录根 | `schema_version: 1` | `schemaVersion: 2` |
| 远程目录 `versions[]` | `spec_version`、`published_at`、`artifact.size_bytes` | `specVersion`、`publishedAt`、`artifact.sizeBytes` |
| 世界管理 API 的 `updateStatus` 值 | `no_source`、`not_checked` | `noSource`、`notChecked` |
| 预设文档根 | `version: 1` | `specVersion: "1.0"` |

**保护作者数据。** 禁止对整个 JSON 或仓库做递归转名。世界、角色、开局和资源 ID，状态变量及值、规则路径、插件 ID 索引、私有配置、扩展命名空间、模板、脚本、CSS 和资源路径原样保留。例如 `data.state.global[].value.user_selectable` 与 `data.extensions.custom.cover_mosaic_enabled` 都是作者数据。模板或脚本若直接读取改名的公共字段，升级说明列出人工检查项，不自动重写源码。

**冲突不猜测。** 同时出现新旧声明、混用两套保留字段、旧枚举套用新声明、版本值类型错误时拒绝输入，禁止按优先级取值或解析失败后重试另一种格式。旧版开放扩展对象若已占用新保留名 `coverMosaicEnabled`，即使旧名不存在也不能推断用途。报告文档 ID 与受控路径，保留原件，要求作者明确处理冲突。新格式保留该键并严格校验布尔值，禁止旧键。

**其他边界。** SQL 表名和列名、HTTP 路径、文件名、错误码、事件名、Hook 名、外部模型和 GitHub 的原始字段保持各自契约。例如 GitHub Release 的 `published_at` 在外部接口边界读取，禁止跟随 SR 目录字段批量替换。

## 3. 读取、转换与输出

```mermaid
flowchart TD
  A[受限读取文件或目录] --> B{检查唯一协议标识}
  B -->|目标格式| D[按目标协议完整校验]
  B -->|允许的旧输入| C[按已知路径转换副本]
  C --> D
  B -->|混用或未知| X[返回路径并保留原数据]
  D -->|失败| X
  D -->|成功| E[按原业务规则安装或保存]
  E -->|提交成功| F[业务定义只使用目标格式]
  E -->|提交失败| X
  F --> G[导出新格式]
  F --> H[世界卡原件按原字节保留]
```

### 3.1 支持范围

首批按以下范围保留旧输入读取。安装原件、持久化数据和作者新发行包各自有独立的处理规则。

| 输入 | 决策 | 负责模块和退出条件 |
|---|---|---|
| 世界卡 1.0 | 本地导入、作者校验、远程应用和新发行输入均接受 | World Content 持有当前定义 |
| 世界卡 0.9 | 过渡期允许本地与远程读取，转换后在内存中校验为 1.0。新发行构建只接受 1.0 | World Content 在导入边界隔离。提供可用的导出转换路径、完成旧包回归并公告停止支持后，方可另行移除读取入口 |
| 仅存量的 0.8 世界 | 只在数据库迁移时处理已知字段，不开放 0.8 新导入。不补造 run 定义、记录或快照 | World Store 以真实历史结构的脱敏夹具验证。无法无损映射则停止迁移并给出定位，禁止只改版本号 |
| 预设整数 1 | 旧文件导入、已安装插件重载和旧插件新装均可读。标准叙事和新发行预设必须为 1.0 | Presets 隔离旧文件读取。仍支持携带整数预设的插件 0.1 时保留该入口，退出需单独评审和迁移途径 |
| 远程目录整数 1 | 读取旧目录并投影到新目录模型，保留条目真实协议及摘要 | World Library 在旧更新源完成迁移且旧卡读取退出后再移除。新发布目录统一写 2 |
| 未知协议 | 手动导入不落库。合法目录中的未知卡版本仍显示为不可应用 | 原有兼容判断入口负责，不能将未知版本当作最新版本 |

转换只生成副本。先核对输入边界、必要字段、原协议、类型及冲突，再做路径映射和目标协议完整校验。保留 ZIP 上限、路径、资源类型、状态、EJS 和 UI 引用检查。原有限制不可借旧格式绕过。错误优先指向作者输入里的原路径。缺失、类型错误及混用沿用无效输入错误，未知协议使用 `WORLD_SPEC_UNSUPPORTED`、`WORLD_INDEX_SCHEMA_UNSUPPORTED`、`PRESET_SPEC_UNSUPPORTED`。沿用现有插件不兼容错误和 HTTP 响应结构，三语提示只展示受控字段路径。

### 3.2 世界卡与远程目录

1. [World Content](../../apps/server/src/world/content/index.ts) 统一处理 JSON、ZIP 和作者目录。对原始文件，准备结果保留 `sourceSpecVersion`、原始字节的大小和摘要，以及独立的目标卡对象。作者目录先在临时区生成 1.0 ZIP，以生成的 ZIP 为安装原件，禁止回写作者目录。业务层只消费目标对象。保留[安装确认](../../apps/server/src/world/library/install.ts)对原始摘要、候选修订及存档的检查。预装不覆盖已有安装。
2. [远程目录](../../apps/server/src/world/library/versions.ts) 用独立解析器处理两种目录结构。可选性和实际应用复用 World Content 的支持判断。下载后比较条目 `specVersion` 与包的**原始声明**，再核对来源 ID、更新地址、发布版本、大小、摘要、本地修订和存档兼容性。即使 0.9 和 1.0 都可读，声明与原包不符也必须拒绝。失败清理暂存，目录刷新失败保留上次成功缓存。
3. 服务器与 Web 同步改为新字段。列表和详情、开局角色过滤、换卡检查、关键词命中与排除、按需读取、消息规则、封面遮罩和更新状态共用新名称。保持已有历史资料去重和组件引用语义。
4. `/original` 按原字节返回，`/export` 从数据库当前定义重建 1.0 世界卡并沿用另存副本移除更新地址的规则。旧安装目录中的 world.json 作为原包内容保留，不再作为运行时定义重新覆盖数据库。作者可用导入再导出获得新包，迁移后需验证导出、再导入和运行。
5. 旧客户端无法解析目录 2。优先用独立的新目录地址服务新版包，保留旧地址与旧目录供旧安装使用。已有安装会校验来源 URL，不能静默跨地址更新。跨目录通过用户显式导入新版卡并确认覆盖完成。若需沿用同一 URL，先验证旧目录 1 可发布声明 1.0 的新条目，旧端仅显示该条目不兼容，待旧端退出再切目录 2。

### 3.3 预设、插件和主题

- [Presets](../../apps/server/src/platform/presets/definition.ts) 负责版本识别与定义校验。创建、复制、编辑、恢复、系统原件、插件随包导入共用目标结构。数据库文档仍不含 ID，读取时按原规则装配。前端草稿直接导出 JSON，须同步改默认值、类型和导出测试。保存仍复核修订与引用数。
- [插件文件装配](../../apps/server/src/platform/plugins/files.ts) 通过 Presets 公开入口读取旧包和新包。插件预设仍按原归属生成 ID，与插件一起提交。仅加载已安装插件不回写预设，不改原包、来源、提交或摘要。新插件如携带 1.0 预设，发布前用实际支持它的宿主版本约束 `minHostVersion` 并核验宿主比较基准，不能只凭清单协议 0.1 判断旧 SR 可读。
- 插件仍保留来源、权限、私有数据与预设影响确认。主题不改清单和校验器，同 ID 非内置主题手动导入继续直接覆盖，保留配套阅读样式更新、失败恢复和内置保护。禁止在主题包新增 `specVersion`。

## 4. 已安装数据迁移

**使用现有 SQLite 增量迁移机制，从 V7 升至 V8。** 本次变化涉及持久化 JSON，即使没有 DDL 变更，旧程序也无法安全解释新字段。提升 `user_version` 可以阻止旧程序误开。版本基线保留 7，数据库标识、表名和列名不变。

1. 使用[已有迁移执行器](../../apps/server/src/infra/sqlite/migrate.ts)的独占、完整性检查、备份、事务和新库结构比对。World Store 和 Presets 各自提供同步步骤，主入口仅登记并依次调用。迁移步骤固化 V7 输入和 V8 输出映射，不引用随将来版本漂移的当前解析器。旧格式转换函数可复用已冻结的纯字段映射，读取器退役后仍保留历史迁移依赖。
2. [World Store](../../apps/server/src/world/store/worlds.ts) 按主键分批读取，处理 `worlds.spec_version` 的值及 `publication_json`、`characters_json`、`openings_json`、`lorebook_json`、`ui_json`、`extensions_json` 的指定路径。保留 SQL NULL 与缺失字段。不要把开放 JSON 整体做有损序列化。特别验证作者扩展中的大整数。同步调整摘要查询、更新、替换和导出的 JSON 路径，避免遮罩设置丢失。
3. [预设存储](../../apps/server/src/platform/presets/store.ts) 只替换 `agent_definitions.document` 根的整数协议标识。保留原 ID、来源、引用、修订、时间戳、插件例外和正文。世界的名称、标签、安装 ID、更新源 ID、修订、时间戳、状态定义、global/session/run 数据和会话记录保持不变。迁移不触发预装、重装、插件执行或网络访问。
4. 对未知持久化格式、字段冲突、迁移后断言失败和写入错误整步回滚。错误定位到模块、记录 ID 和字段，不记录正文。复用恢复流程，保留旧库和备份。迁移期间不操作包目录，所有 SQL 属于各自模块。新建库直接写目标格式，第二次启动零重复转换。
5. 发行前核对 [更新清单生成器](../../tools/release/update-manifest.mjs)的支持范围。V8 目标程序通过 V7 升级和 V8 重开测试后，才可声明 `minSchema: 7`、`maxSchema: 8`。保留 V7 历史夹具和旧发行清单。退回旧程序需要恢复对应的升级前数据库及同一时间点的文件副本，禁止手调 `user_version`。仅回滚程序不能恢复升级后的新增数据。

## 5. API、SDK 与交付边界

**第一批交付世界卡和预设的完整链路。** 现有世界管理与预设 API 的 JSON 字段随主程序切换，路径保持不变，属于响应和写入契约的破坏性变化。假设宿主和 Web 作为同一发行单元交付。发布前核对独立客户端及旧页面缓存，旧页面应刷新重新加载，不能依赖兼容输入来保证旧页面能读新响应。若存在承诺独立兼容的调用方，先设计版本化入口并评审再切换。应用更新、数据库、Frame、内容协议版本彼此独立。

**第二批处理其余平台自有协议。** 当前 [会话事件](../../packages/contracts/src/session-events.ts) 中有 `reasoning_content` 和 `stop_reason`，[插件运行时](../../packages/sr-plugin-sdk/src/runtime.ts) 有 `ext_data` 和 `ref_id`，[媒体契约](../../packages/contracts/src/media.ts) 和 [草稿返回值](../../packages/sr-sdk/src/types.ts) 也有多词枚举。目标分别为 `reasoningContent`、`stopReason`、`extData`、`refId`、`providerError`、`draftTooLong` 等。逐项确定生产者、消费者和持久化位置，先验证历史回放、新旧客户端、旧插件脚本和 SDK 类型，再按对应契约单独发布。首批不在插件 0.1 或既有事件协议下静默改名。若需要新的插件协议、Frame 握手、API 版本或历史迁移，第二批单独提交版本与兼容方案。外部 Provider 的字段仅在适配器边界转换。

| 评审项 | 状态 | 处理 |
|---|---|---|
| 数据库 | 涉及 | V7 → V8 数据迁移，不改物理列名 |
| 架构 | 涉及 | 各模块负责自身协议和迁移。World Store 仅依赖经批准的冻结字段转换入口，核对架构白名单及正反例 |
| 接口 | 涉及 | 世界卡、目录、预设、管理 API、导出和错误码。其他公开 SDK 分批交付 |
| 依赖 | 不涉及 | 使用现有 Zod、SQLite、测试和发布设施，不引入新包 |
| 安全 | 涉及 | 保留文件、摘要、来源、脚本、权限和事务边界。迁移禁止执行作者代码 |
| 兼容 | 涉及 | 保留旧输入读取和备份恢复。旧目录退出与独立客户端支持需在发布前复核 |

**验证可演进性。** 下一次世界卡新增协议时，原包判断、目标解析和远程可选性由 World Content 的同一支持定义驱动，无需在运行时增加旧字段分支。预设协议单独升级时，插件只依赖 Presets 的公开解析结果，无需修改插件清单版本。新增资源按相同规范独立建模，不要求引入全局注册中心。

**交付范围。** 主程序与 Web 同步切换。仓库内的独立调用路径和样例随本次改动更新。未修改用户目录、外部作者工程或线上目录，未对外发行。现有安装需要继续读取原件，因此旧输入兼容没有按日期自动失效的逻辑。

## 6. T11 公开契约清点与 T12 切换条件

以下各组仍沿用当前接口。候选名供单独评审使用。下表的文件路径相对于对应模块源码根。

| 公开入口 | 旧名 → 候选名 | 生产、传递、消费与兼容要求 |
|---|---|---|
| Contracts `session-events.ts` | `reasoning_content` → `reasoningContent`，`stop_reason` → `stopReason` | Server `api/routes/agent.ts` 和 `platform/session-runtime/run.ts` 生成流片段、快照和停止事件。Threads 的 `history/presentation.ts`、`transcript.ts` 与 `store/runs.ts` 负责回放。Web `frame/history.ts` 合并增量，SDK `story-activity.tsx` 展示历史。按订阅契约选择整条流的编码，快照与增量必须一致，旧订阅不变。 |
| Plugin SDK `runtime.ts` | `ext_data` → `extData`，`references[].ref_id` → `refId` | 插件与内置 Provider 经 Agent 的 `provider.ts`、`context/prepare.ts`、`tools/result.ts`、`history.ts` 进入 Threads 的 `record.ts`、`types.ts`、`store/entries.ts`。世界引擎 `mention.ts`、`read-materials.ts` 和 Skills 工具读写引用。旧历史先按原契约读取，保留 SQL 列和插件自有数据。仅转换 SR 定义的引用路径，验证历史资料去重。旧 0.1 脚本继续使用原契约。 |
| SDK `types.ts`、`services.ts` | `session_closed` → `sessionClosed`，`draft_too_long` → `draftTooLong` | 草稿写入在 Frame 内返回即时结果，不入库。预装的行动建议组件 `ActionSuggestions.tsx` 直接比较 `draft_too_long`。需以组件实际绑定的 SDK 能力选择输出，先验证超长输入与会话关闭的不同提示。 |
| Contracts `media.ts` | `server_shutdown` → `serverShutdown`，`provider_error` → `providerError`，`invalid_output` → `invalidOutput`，`binding_invalid` → `bindingInvalid`，`storage_error` → `storageError`，`internal_error` → `internalError` | Server `platform/media/index.ts` 生成图像与语音停止原因，SDK 订阅端接收。按订阅版本投影，保留 `cancelled` 和 `timeout`。测试取消、关服、错误投递与重连。 |

不改模型厂商原始响应、SQL 列、工具说明中的 `available_materials`、插件私有 JSON 或事件名。T12 的前置决定包括事件与订阅版本选择、插件协议和 Frame 能力协商。顺序为先支持旧历史读取和新类型，再按显式选择切换生产者与 SDK，最后验证旧包、新包、回放和跨版本订阅。退出旧契约前需核对实际安装方并单独发布迁移说明。
