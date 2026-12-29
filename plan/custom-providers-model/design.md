# 自定义模型接入方案

**首期交付四种文本协议**，包括 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 和 Google Gemini。用户创建一条连接即可在现有模型选择器里使用它。协议差异由 Models 内部的适配器承接。后续增加协议无需修改 Agent、会话、预设或插件核心逻辑。

当前为设计稿，产品尚未实施。配套 [实施任务与验收矩阵](tasks.md)。

**2026-12-29 复核 · `1b8f2c32`**　需要更新执行契约和数据库基线。产品继续使用同一创建弹窗中的「内置服务商」和「自定义服务商」两个标签页。四协议、单连接单型号、自动发现和可选高级设置保持不变。

| 当前实现 | 对本方案的约束 |
| --- | --- |
| [Agent Definition 1.1](../../apps/server/src/platform/agent/definition.ts) 与[会话装配](../../apps/server/src/platform/session-runtime/bind.ts) | 定义按 `agentId` 解析，`useWorld` 与有序 `plugins` 决定推理能力。模型连接单独绑定，新增协议无需改定义、World 或插件登记 |
| [调用契约](../../packages/contracts/src/agent-ui.ts) 与[预算实现](../../apps/server/src/platform/agent/inference/budget.ts) | 区分正式、临时、直接及完成回调。保持受理前去重和受理后预算的顺序，补齐未知上限、压缩和诊断语义 |
| [插件能力投影](../../apps/server/src/platform/plugin-runtime/capabilities.ts) 与[事件信封](../../packages/contracts/src/session-events.ts) | 模型服务商、能力来源和 Pi 内部身份各自独立。可空能力沿现有 Scope 传递 |
| [数据库清单](../../apps/server/src/main/migrations.ts) 和[发行边界](../../docs/release/cutover.md#存储与身份) | 当前已为 V9。按 Beta 策略拟直接建立 V10，旧库拒绝打开，更新清单只匹配同版库 |

## 1. 已确认的版本与架构决策

**Pi AI 和 Pi Agent Core 均固定为 1.12.0。** 实施时在 [服务端依赖清单](../../apps/server/package.json) 将 `@earendil-works/pi-ai` 和 `@earendil-works/pi-agent-core` 同步精确声明为 `"1.12.0"`，提交对应 [pnpm 锁文件](../../pnpm-lock.yaml)。两个包及 Agent Core 实际解析到的 Pi AI 必须同版。禁止版本范围、浮动标签、双版本并装和自动跟随官方更新。后续升级单独评估，明确决定目标版本后才变更。

本方案及后续实施统一采用以下原则。

- 内置文本模型只认固定版本的目录与能力声明。自定义模型只认当前连接契约与协议适配器。不维护历史目录、旧型号别名或替代映射。
- 创建、编辑、绑定、执行统一按当前契约校验。删除已废弃的配置解析、能力补丁和执行分支。遇到不符合契约的输入直接报告错误，不按数据来源或创建时间放宽规则，不降级、不兜底。
- Beta 只支持当前完整建表定义。结构变化沿用统一版本检查与初始化机制，不做旧库升级、旧数据转换、历史配置兼容或自动清库。测试仅验证新契约和拒绝边界。

### 1.1 验证证据与限制

2026-12-28 核对 [npm 发行信息](https://registry.npmjs.org/@earendil-works/pi-ai/1.12.0) 与 [Pi 1.12.0 发行记录](https://github.com/earendil-works/pi/releases/tag/v1.12.0)。以下对照仅记录选型依据。

| 评估项 | 评估基线 1.5.0 | 固定版本 1.12.0 | 对 SR 的影响 |
| --- | --- | --- | --- |
| `@earendil-works/pi-ai/api/<api>` | 四个入口均存在 | 四个入口均存在 | 静态导入各自的 `streamSimple` 或 `stream`，自定义连接不经 `/compat` 或全局注册表 |
| 请求级 `fetch` | 两个 OpenAI 入口、Anthropic 可用。Gemini 在发送前拒绝非全局 fetch | 四种均可用，Gemini 将 fetch 交给 Google SDK | [1.6.0 开始支持注入](https://github.com/earendil-works/pi/pull/12103)，四协议可共用 SR 的出站控制 |
| Gemini 兼容选项 | 部分逻辑由型号推断 | 可显式提供 `thinkingConfig`、`requiresToolCallId`、`supportsStrictMode` | 按连接声明，兼容服务商自定义别名，见 [Pi AI 变更记录](https://github.com/earendil-works/pi/blob/v1.12.0/packages/ai/CHANGELOG.md) |
| 认证与回退 | SDK 参与构造请求 | 仍需防止环境头透传、参数推断、内部再次发送 | SR 负责最后一次校验、重建头、单次发送和响应清理，见第 6 节 |

前期在独立临时目录安装 1.12.0，禁用安装脚本。使用 Node 22.23.2、虚构域名、假凭据、连接级 provider 和内存 fetch 模拟 SSE，未访问真实模型。对 1.12.0 禁用探针内的默认网络入口，逐个导入独立适配器。以下是适配器序列化到 fetch 时的结果。

| Pi API | 基础流，输出上限 64 | 声明支持思考，指定 low，输出上限 4096 | 普通 400 / 429，maxRetries 为 0 |
| --- | --- | --- | --- |
| `openai-completions` | stop，OK | `reasoning_effort=low` | 各调用一次 fetch |
| `openai-responses` | stop，OK | `reasoning.effort=low` | 各一次 |
| `anthropic-messages` | stop，OK | adaptive，`output_config.effort=low` | 各一次 |
| `google-generative-ai` | stop，OK | `generationConfig.thinkingConfig.thinkingLevel=LOW` | 各一次 |

- 四路均保留部署路径前缀和上述输出上限。设置冲突的假环境凭据后，本组请求使用显式传入的假 Key，但两个 OpenAI 请求还带上了环境中的组织、项目头。不能以显式传 Key 代替最终头校验。
- 1.5.0 对照组前三路通过，Gemini 使用独立 fetch 时发送次数为零，报 `Custom fetch is not supported by the Google Generative AI adapter`。仅在隔离探针里模拟全局 fetch 时能读到 OK。生产禁止采用该方式。
- 2026-12-29 用 TypeScript 6.0.3 在 `1b8f2c32` 复查。服务端 `tsc --noEmit` 通过。按同一 tsconfig 在内存中仅替换服务端源码对两个 Pi 包的解析，当前 1.5.0 与隔离安装的 1.12.0 均为 0 条诊断。该结果只覆盖现有调用点。尚未替换仓库依赖、构建发行包或运行完整 Agent。升级需单独回归内置模型、工具循环、历史、媒体、代理和三端打包。
- 上轮 1.5.0 Chat 回环探针验证过同型号并发、流式用量、取消、分片工具调用及 narrative 回传。严格 direct 回传曾因 SR 的 `toolResult` 与上游的 `tool` 角色不同而失败。新版短流测试未证明该问题已解决，也未证明真实站点、TLS、代理、发现或新版建库可用。

### 1.2 当前目录与历史逻辑清理

前期离线对比发现，1.5.0 的 327 个文本型号在 1.12.0 中已查不到，另有 191 项的协议、预算、思考等级或输入类型发生变化。这是包内目录差异，不代表受影响的用户连接数量。型号差异不阻止采用 1.12.0，也不产生逐项兼容任务。

| 位置 | 实施时删除的逻辑 | 统一规则 |
| --- | --- | --- |
| [内置目录](../../apps/server/src/platform/models/catalog.ts) | 针对 Pi 1.5.0 的 DeepSeek V4.1 Flash 域名、型号和名称特判 | 已核对 1.12.0 的 `deepseek-flash` 自带 `supportsMidConvoSystemMessages=true`，直接使用目录声明 |
| [连接服务](../../apps/server/src/platform/models/index.ts) | 编辑时因供应商与型号未变就沿用存量标签并跳过解析的分支 | 创建和编辑统一解析完整连接。内置型号查不到时返回通用 `MODEL_NOT_FOUND`，不发送请求，不自动替换或转换为自定义 |
| [管理表单](../../apps/web/src/host/pages/models/catalog.ts) | `keepsSavedSelection` 对目录外型号的保存豁免及关联提示 | 内置选择必须通过当前目录校验。自定义按独立协议契约校验，允许手填 |
| [测试夹具](../../tests/fixtures/model-credentials.ts) | 对已移除 Groq 型号的依赖、只为废弃分支设置的断言 | 按 1.12.0 选择满足测试所需能力的型号。未知型号通过通用无效输入验证，不保存退役型号清单或专用样例 |

同一基线内，内置型号可用性由当前目录决定。自定义连接不依赖目录。对其他版本的数据库按第 7 节拒绝打开。

## 2. 一个配置入口，两种接入方式

### 2.1 创建与编辑

保留「模型管理 → 添加连接」这一个入口。复用 [ModelsPage 的创建弹窗](../../apps/web/src/host/pages/models/ModelsPage.tsx)，默认「内置服务商」标签页沿用目录选择，旁边新增「自定义服务商」标签页。标签页直接决定 `isCustom`，不另加接入方式控件、第二个添加按钮、供应商下拉中的自定义选项或服务商管理页。内置目录不可用时仍可切到自定义页。

一条连接对应一个型号和一份独立凭据。两页复用连接名称、密钥、项目代理和保存操作。切页隔离草稿，取消发现，清除输入的密钥与候选，不把一个目标的凭据带到另一个目标。编辑弹窗只展示原接入方式，不能切页改类型。

| 自定义表单项 | 规则 |
| --- | --- |
| 连接名称、服务商名称 | 分别对应 `name` 和 `providerId`。服务商名称必填，可重名、可与内置同名、保存后可改。连接名称沿用现有命名规则 |
| 接口协议、Base URL | 各自必填，提供对应根地址示例和最终路径预览。保存后固定协议及规范化 Base URL。换站或换协议需新建连接 |
| API Key | 新建必填，密码框不回显。编辑留空保留，输入新值替换，无单独清除操作。改服务商名称或型号均不要求重新输入 |
| 模型 ID | 必填。可搜索、下拉单选、自由输入或粘贴，提供「刷新模型列表」。保存后四协议均可修改合法型号，包括 Gemini |
| 使用项目代理 | 默认关闭。发现、测试和推理使用一致的代理策略 |
| 高级设置 | 默认折叠，全部可选，初始不预填。仅提供「模型上下文窗口」、多选「支持的思考等级」与协议选项。无最大输出输入项、独立思考开关或连接级实际思考等级 |

模型列表、详情、舞台选择器及 SDK 对自定义连接直接显示或返回用户填写的服务商名称，不按同名内置目录换名。舞台选项展示连接名及服务商／型号，仍有重名时用连接 ID 区分。选中和引用始终用连接 ID。首次保存文本连接只填空的默认选择。保存可立即完成，不等待发现、短测或实际推理。

### 2.2 告知与自动发现

进入自定义页即在密钥输入区之前展示第三方数据范围和当前目标站点。告知实际呈现前不得安排首次自动请求。地址变化同步更新站点提示。编辑使用已存凭据时同样先展示目标，不在各推理入口重复确认。

> 填好接口协议、Base URL 和密钥后，SR 会自动将密钥发送到该站点，获取模型列表。推理时，该服务还会收到型号、请求参数和本次所需的对话历史、世界资料、系统指令、摘要、工具定义及结果。测试会发送短消息，也可能计费。请仅连接你信任的服务。

1. 协议、Base URL 和凭据通过本地校验后，建议停止输入 500 ms 自动请求一次。编辑时已配置的凭据可满足条件。无需先填写服务商名称或型号。服务端在出站前独立校验。草稿修改根地址或协议时清空已输入 Key，必须重新输入才会向新目标发送。
2. 触发依据只包括协议、规范化 Base URL、凭据来源与修订、实际代理选择及影响发现的协议参数。凭据修订用表单内计数表示，不把 Key 放入缓存键、日志或 URL。修改连接名、服务商名称、型号、搜索词、窗口、思考等级或纯推理参数均不重新请求。代理修改保留当前密钥并重新校验。
3. 条件失效或变化时清空旧候选，取消定时器与在途请求。每次请求绑定表单实例、参数版本及递增序号，三者都一致才接收结果，包括 A → B → A 的情况。手动刷新取消待执行的防抖，同参数在途时合并，完成后可再主动刷新。失败不自动重试。
4. 返回列表只更新下拉候选，不选首项、不改输入或用户声明。输入本地过滤，允许直接保存列表外型号。空列表、不支持发现、认证失败、限流、超时、超限、格式异常分别提示，始终可手填。关闭、切页、保存或卸载均取消并释放表单资源。正式请求、压缩和工具续轮不依赖发现服务。

## 3. 数据和管理契约

### 3.1 两列与身份边界

在 [api_model_configs](../../apps/server/src/platform/models/store.ts) 的完整 CREATE TABLE 定义中加入以下两列，保留 STRICT 和现有索引。**接入方式唯一依据是 `is_custom`**。任何层都不得根据 `provider_id`、型号、配置是否为空或目录命中结果推测来源。

| SQLite | 管理 API | 约束 |
| --- | --- | --- |
| `is_custom INTEGER NOT NULL CHECK (is_custom IN (0, 1))` | `isCustom: boolean` | CHECK 限定 0 或 1。管理 API 和 INSERT 均须显式声明，编辑不可变 |
| `config_json TEXT` | `config` | 内置为 SQL NULL，写入 API 省略 config。自定义必须是有效 JSON 对象，包含 version、apiProtocol、baseUrl，选填 contextWindow、thinkingLevels、options |

表级 CHECK 同时校验来源与配置形态，缺失来源不能隐式写成内置连接。

```sql
CHECK (CASE
  WHEN is_custom = 0 THEN config_json IS NULL
  WHEN config_json IS NULL THEN 0
  WHEN json_valid(config_json) THEN json_type(config_json) = 'object'
  ELSE 0
END)
```

Models 的 INSERT、UPDATE、列表、详情和选项查询共用同一判别契约。读取和写入都严格校验版本、协议和标签。内置记录必须具有当前目录可解析的有效标签，自定义记录只能拥有文本生成标签。删除 [store.ts](../../apps/server/src/platform/models/store.ts) 和 [index.ts](../../apps/server/src/platform/models/index.ts) 对空标签的补查逻辑，同步移除 [supportsTextBinding](../../apps/web/src/host/client/model-types.ts) 对空标签的放行，禁止按同名内置目录补能力。新增协议只扩展配置校验和适配器，无需增加列。

本轮将上述两列和 CHECK 合入当前建表语句，用内存 SQLite 3.49.1 验证了 12 组来源与 JSON 组合，包括同名多行。SQL 只约束对象形态，空对象仍须由 Models 拒绝。应用首装、重启和发行校验待实施后验证。

| 身份 | 作用与不变量 |
| --- | --- |
| 连接 ID | 服务端生成，默认、会话、插件、删除引用和并发串行化均以此定位。连接名不参与分发 |
| `provider_id` / `providerId` | 内置为目录标识。自定义为用户填写的可编辑名称，去首尾空白，拒绝空值与控制字符，不加唯一约束、不设保留名，不当作认证、地址、协议或 Pi 路由 |
| [凭据引用](../../apps/server/src/platform/models/credentials.ts) | 内置沿用数据根、连接 ID 和内置供应商标识。自定义使用数据根绝对路径摘要、连接 ID 和固定内部命名空间 `custom-model`，读、写、探测和删除共用同一构造函数。命名空间不写入服务商名称 |
| Pi 与历史 | 内部模型身份由连接 ID 稳定派生，配合协议和规范化型号识别同源。服务商改名不改变历史归属。Pi 内部 provider 仅在适配层生成，不作为公开字段或事件值 |

**最简配置**可直接创建并推理。

```json
{
  "name": "日常剧情",
  "isCustom": true,
  "providerId": "梨叙",
  "modelId": "deepseek-v4",
  "apiKey": "<本次输入的密钥>",
  "useProxy": false,
  "config": {
    "version": 1,
    "apiProtocol": "openai-completions",
    "baseUrl": "https://relay.example/v1"
  }
}
```

**包含高级配置**的示例中，窗口与等级均为用户显式声明，数值不作为表单默认值。

```json
{
  "name": "日常剧情",
  "isCustom": true,
  "providerId": "梨叙",
  "modelId": "deepseek-v4",
  "apiKey": "<本次输入的密钥>",
  "useProxy": false,
  "config": {
    "version": 1,
    "apiProtocol": "openai-completions",
    "baseUrl": "https://relay.example/v1",
    "contextWindow": 128000,
    "thinkingLevels": ["off", "low", "medium", "high"],
    "options": {
      "maxTokensField": "max_tokens",
      "supportsStore": false,
      "supportsUsageInStreaming": true
    }
  }
}
```

- 窗口如填写必须为正安全整数。等级如填写必须是适配器支持的非空、无重复集合。用户清空时省略字段。拒绝用户写入模型输出上限、reasoning 开关、任意请求头、任意请求体、路由和认证覆盖。协议字段 `maxTokensField` 只选择出站字段名。
- 两个名称可以独立更新。删除现有 PATCH 中用 `providerId` 变化统一判定换钥和删除旧凭据的做法。仅内置换供应商要求新 Key。自定义改名不触发凭据读写迁移、历史改写或引用变更。显式替换 Key 只写当前引用，不再删除同一引用。
- 凭据不进入数据库、持久化草稿、导出和日志。校验先于凭据写入，按 ID 串行修改。保留凭据与配置分步失败提示、删除引用预览及版本复核、事务清理引用、提交后清理凭据和失败报告。删除是移除凭据的入口。

### 3.2 管理接口与模型发现

沿用 [preferences.ts](../../apps/server/src/api/routes/preferences.ts) 相对路由。当前仅引用预览和删除显式调用 `management(c)`。实施时对发现、创建、编辑、短测和包含站点配置的详情也显式校验宿主管理权限。保留 SDK 的只读分页列表，禁止把整组路由设为管理专用。当前 `list` 与 `details` 共用 `describe` 并展开存储对象，必须拆开两种投影，避免新增的 `config` 随列表下发。列表、详情、选择器、SDK 按用途显式投影，禁止直接展开存储记录。

| 操作 | 契约 |
| --- | --- |
| GET /providers/models | 只提供内置目录。自定义页无需等待该请求 |
| POST /api-model-configs | 以 isCustom 为判别字段，严格校验两类输入。所有调用方显式提交 isCustom。服务端派生标签，自定义仅 text-generation |
| PATCH /api-model-configs/:id | 省略字段保留，传入 config 时替换用户配置并校验合并结果。拒绝改变接入方式、自定义协议或规范化 Base URL。按新型号重新构造目标并校验，不比较新旧最终路径是否相同。拒绝 null、空白 Key |
| GET 列表、详情、/:id/selection、/options/text | 管理详情返回可编辑字段、能力来源和凭据状态。选择视图含公开名称、服务商、型号及 `thinkingLevels`，未知返回 null。列表、SDK 和选择器不含地址、配置、凭据或内部标识 |
| DELETE、POST /api-model-configs/:id/test | 删除沿用引用保护。短测使用第 5 节的独立请求预算、30 秒超时和取消，不写历史 |
| POST /api-model-configs/discover | 自动获取与刷新共用。仅管理端可调用，返回 `{items:[{id, capabilities?, discoveryProof?}],truncated}`，不写库、不创建连接或修改默认值 |

发现输入严格二选一。新建或替换密钥时传 `{apiProtocol,baseUrl,apiKey,useProxy}`，仅用本次输入。使用已存凭据只传 `{configId,useProxy}`，服务端在连接队列内读取该 ID 的 isCustom、固定目标和 Key，拒绝内置 ID、混合输入及目标覆盖。每次触发只取一页，不追随上游 URL。建议 10 秒、解压后流限长 1 MiB、500 个去重候选，保序并提示截断。

### 3.3 能力来源与有效期

- 窗口与限制逐字段取值，**用户明确声明优先，其次是同目标、同型号的可靠服务商声明，最后为未知**。思考控制另按下文的显式采用规则执行。协议只限定可表达的范围。不得由名称、同名内置目录、其他连接、价格或缺失字段推断能力。
- 服务端只接受协议有明确含义且通过类型、范围校验的字段。总窗口、仅输入上限、输出上限分别解释，不能将仅输入限制当作总窗口。只有布尔思考标志时不能推断等级或能否关闭。冲突、歧义或超出协议映射范围的字段不采纳，仍允许选择该型号。
- 候选列表仅驻留当前表单。保存时只保留与最终型号精确匹配的规范化能力快照，放在 `config_json` 的服务端只读部分 `reported`，与用户声明分开。建议由服务端为含能力的候选附带短期校验值，宿主仅随保存提交选中项的可选顶层字段 `discoveryProof`，其中封装规范化能力与绑定信息。服务端核对协议、根地址、型号、凭据绑定和能力内容。校验值不得含原始 Key 或可复用的凭据摘要，不落库，不授予调用权限。拒绝客户端直接写 reported 或输出上限。校验值缺失、过期或不匹配时不采纳该项能力，仍可按手填配置保存，不补发发现请求。
- 表单标注来源，发现响应不改用户字段。服务商返回的等级可供用户采用，未主动声明或采用时不自动启用思考控制。窗口和输出限制可以在保存所选型号时生效。若没有可靠信息，两种示例均可独立保存。重启从连接读取，不缓存完整列表或依赖上游再次在线。
- 同一型号仅改展示名时保留能力，编辑弹窗新返回的能力不得随改名静默写回。切换型号或更换凭据时移除不再匹配的服务商快照，不能套用上一型号的能力。换型号时提示复核用户显式声明，按新协议参数重新校验。单纯刷新失败不清除已保存的同目标有效快照。

## 4. 协议适配器

[Models](../../apps/server/src/platform/models/index.ts) 组装只读的协议到适配器映射，每个适配器拥有自己的参数校验、地址构造、认证规则、能力声明、模型发现、Pi 模型构造、独立流入口和序列化校验。共享层只执行统一出站策略、事件处理和凭据生命周期。内置文本使用 1.12.0 目录，媒体由当前媒体适配器分发。

```mermaid
flowchart TD
    A[连接 ID] --> B[Models 读取完整配置]
    B --> C{isCustom}
    C -->|false| D[ModelCatalog 和内置 Pi 实例]
    C -->|true| E[按协议选择独立适配器]
    D --> F[能力投影与文本绑定]
    E --> F
    F --> N[Agent 根据已知能力和请求计算预算]
    N --> G[Models 每次请求复核配置并读取凭据和代理]
    G --> H[requestPi 调用绑定的流入口]
    H -->|内置| I[内置模型传输]
    H -->|自定义| J[协议校验与 SR 受控传输]
    K[管理端模型发现] --> L[同一协议的发现与认证规则]
    L --> J
    J --> M[响应检查与安全投影]
```

### 4.1 路径和认证

下表所有路径均相对用户填写的 API 根追加，保留部署前缀。推理使用 POST，发现使用 GET。版本段按表单示例填写，不从域名猜测或自动补齐。协议标识直接对应 Pi 的 `/api/<api>` 子路径。

| 协议与标识 | API 根示例 | 推理路径与认证 | 发现及解析 |
| --- | --- | --- | --- |
| OpenAI Chat Completions · `openai-completions` | https://relay.example/v1 | `/chat/completions`，Authorization Bearer | [GET /models](https://developers.openai.com/api/reference/resources/models/methods/list/)，取 data[].id |
| OpenAI Responses · `openai-responses` | https://relay.example/v1 | `/responses`，Authorization Bearer | 独立声明 [GET /models](https://developers.openai.com/api/reference/resources/models/methods/list/)，可复用 data[].id 解析 |
| Anthropic Messages · `anthropic-messages` | https://relay.example | `/v1/messages?beta=true`，x-api-key 和固定 anthropic-version。查询项来自当前 Pi 的 beta SDK 入口 | [GET /v1/models](https://platform.claude.com/docs/en/api/models/list)，同认证与版本头，取 data[].id、has_more |
| Google Gemini · `google-generative-ai` | https://relay.example/v1beta | [`/models/{id}:streamGenerateContent?alt=sse`](https://ai.google.dev/api/generate-content)，x-goog-api-key | [GET /models](https://ai.google.dev/api/models)，取 models[].name，去一次 models/ 前缀，识别 nextPageToken |

Gemini 保存后允许改型号。适配器以固定 Base URL 及当前规范化型号重新生成路径，校验最终 URL 的源、前缀、操作和查询项。仅接收合法单段型号，可先去标准资源前缀，拒绝分隔符、点段、编码绕过及路径注入。其余协议型号放 JSON，允许 `vendor/model:variant`。发现与手填共用归一化。表单预览与出站校验依据同一构造规则，不能让模型 ID、发现结果或 SDK 改写目的地。

### 4.2 请求格式和能力

高级设置全部省略时，适配器按 config v1 的协议默认值生成可用请求，无需回填表单或声明任何模型能力。仅在请求时按版本和选项生成完整、确定的 Pi `model.compat` 和调用参数，再校验 `onPayload` 和实际出站 URL、头与 JSON。不能只填少量覆盖项后依赖 Pi 按 baseUrl 或型号补默认。不同主机、相同声明的请求应具有相同语义。

| 协议 | 可编辑格式与映射 | 必须固定或校验的行为 |
| --- | --- | --- |
| Chat | 默认使用 `max_completion_tokens`、`store:false`、`stream_options.include_usage:true`。输出字段、store、流式用量和 developer 角色相互独立，单改字段名不改变其余选项 | 显式给出上述四项及思考格式、effort 支持、结束原因、工具结果名、工具历史、严格模式、对话中 system 和推理回放规则。默认用 system、OpenAI 思考格式，不加路由或模板参数 |
| Responses | 采用 input 和 `max_output_tokens`，可配置 developer 角色与严格工具支持，思考映射到 reasoning.effort | `store:false`，显式启用输出上限，关闭隐式续接、额外工具与缓存键，核对 function_call 与 function_call_output 配对 |
| Messages | `max_tokens`，有等级时按选项映射 adaptive effort 或显式思考预算，声明温度、工具流和严格工具支持 | 显式设置 forceAdaptiveThinking、supportsTemperature、supportsEagerToolInputStreaming、supportsStrictTools。关闭 message threads、备用模型和会话亲和，固定版本头与允许的 beta 特性 |
| Gemini | `generationConfig.maxOutputTokens`，有等级时可选 level 或 budget，分别映射 thinkingLevel 或 thinkingBudget | 明确设置 thinkingConfig、requiresToolCallId、supportsStrictMode。检查 systemInstruction、contents、functionCall 和 functionResponse，保持同源所需签名 |

各协议默认关闭自动缓存和跨请求会话状态，禁用按地址选择的亲和头和路由。工具、思考、采样、输出上限或指令顺序无法表达时在发出前返回 `MODEL_CAPABILITY_UNSUPPORTED`。禁止自动换协议、改参数、删工具、降级思考或重发。新增协议只需新增适配器、局部登记、管理表单选项和该协议测试。未登记或已停用的协议一律拒绝调用，不加载旧适配器。

## 5. 完整连接解析与执行

### 5.1 绑定身份与公开投影

[正式 run](../../apps/server/src/platform/session-runtime/run.ts) 和[临时 execute](../../apps/server/src/platform/session-runtime/invoke.ts) 只按显式 `agentId` 解析一次系统、用户或包内定义。`selectExecution → bind` 继续负责 World、插件实例、技能与 Hook。`modelChoice` 另按请求 `modelConfigId` 优先、会话 `apiModelConfigId` 次之选连接，无选择报 `MODEL_REQUIRED`。只对同一连接继承会话思考等级。切换模型不改定义或重选能力来源。连接、协议适配器均不注册为 `CapabilityProvider`，不新增插件依赖、会话字段或定义版本。

1. Models 用 `resolveConnection(connection)` 统一处理创建、编辑、详情、选项、selection、requireText、bindText 和发送前复核。仅 `isCustom=false` 查询 [内置目录](../../apps/server/src/platform/models/catalog.ts)。自定义始终从完整连接构造模型，不查 Pi 内置型号，不按服务商与型号组合缓存。与内置同名同型号也不能获得图片或语音能力。
2. [绑定](../../apps/server/src/platform/models/index.ts) 内部快照包含连接 ID、接入方式、内置目录标识或自定义协议与根地址、型号、规范化能力和请求选项。自定义服务商名称与连接名称只参与展示。每次请求在 `secrets.serial(id)` 内重读复核。型号、有效能力、协议参数等语义变化返回 `MODEL_CHANGED`，不把旧请求投往新型号。读取本次凭据和代理后释放队列再联网。名称变化不打断执行，在途请求保持目标、凭据和代理快照。
3. BoundModel 的公开 provider 使用内置标识或用户填写的名称。[平台 Run 事件](../../packages/contracts/src/session-events.ts) 的信封 `provider` 保持 null，`data.provider` 使用本轮绑定时的公开名称，`data.model` 为型号，改名从下一次绑定生效。[SDK models.list](../../apps/web/src/host/client/sdk.ts) 保持连接 ID、名称、公开 providerId、型号及标签投影。插件作用域顶层 providerId 仍标识插件来源。World、插件和媒体事件、上下文判重及工具引用继续使用各自的 ProviderRef，不以模型服务商名称构造来源。
4. [requestPi](../../apps/server/src/platform/models/providers/pi.ts) 将 Pi 私有 provider 限制在协议适配层，消息回存用稳定连接引用标记来源，回放时由 Models 在副本上还原 Pi 身份。检查增量、最终结果、历史投影、观测与插件读取，均不透出 Pi 私有标识。改名不重写历史。跨连接或型号不透传私有签名、加密推理块、远端响应引用或上下文句柄。同源保留必需签名，保留可见消息与工具配对，禁止重跑历史中的工具。
5. [当前压缩逻辑](../../apps/server/src/platform/agent/inference/budget.ts) 会把历史序列化到 user 文本里，发送时已无法按块过滤。摘要估算和实际构造必须共用同一份通用内容投影，只保留必要的角色、可见文本、工具名、配对 ID、参数和结果文本。省略内部来源、签名、思考块、远端引用和工具私有 details。对普通回放由 Models 按来源处理，对[插件历史](../../apps/server/src/platform/threads/history/transcript.ts)维持现有公开投影。Agent 不解析协议私有字段。
6. 公开 `complete` 只接受 system、user、assistant 字面文本。严格 direct 验证角色和顺序，无法表达时拒绝。结构化工具配对在 Agent 的 initial、continuation 和完成回调的 narrative 前缀验证。内部 direct 若传结构化消息需按协议角色映射检查等价，禁止静默改变序列化方式。未上报用量显示未知。

### 5.2 能力与预算分离

[Agent ModelInfo](../../apps/server/src/platform/agent/model.ts) 与 [插件 ScriptScope.model](../../packages/sr-plugin-sdk/src/runtime.ts) 的字段显式可空。未知值统一用 JSON null，禁止把未知上限写成 0、无穷大或推荐数字。Models 独立持有协议、连接身份、完整等级和凭据。Agent 只消费与来源无关的能力和 request 方法。

| 契约 | 值及用途 |
| --- | --- |
| `contextWindow: number \| null` | 已知总窗口或未知。服务商只声明输入限制时不折算为总窗口 |
| `maxInputTokens: number \| null` | 仅用于服务商明确声明的独立输入上限，未知时不参与计算 |
| `maxTokens: number \| null` | 模型确实声明的输出上限。不能从预设、请求、短测或历史用量反推 |
| `reasoning: boolean \| null` | 当前可控的思考能力。未声明为 null，仅 off 为 false，含任一非 off 等级为 true。未知不等同于服务商一定不思考 |
| `thinkingLevels: Level[] \| null` | Models 的选择视图和校验输入，见第 5.4 节。Agent 不根据 reasoning 反推等级 |
| `input、output、threshold` | 每次基于 Agent 定义的执行计算出的正整数，供历史选择、工具、压缩和诊断复用。发给模型的 maxOutputTokens 始终是明确的正安全整数 |

[execute.ts](../../apps/server/src/platform/agent/execute.ts) 从 BoundModel 显式取 `id` 和上表四个可空能力，冻结为 [Scope.model](../../apps/server/src/platform/agent/capabilities.ts)。[插件运行时](../../apps/server/src/platform/plugin-runtime/capabilities.ts) 现已透传 model，复用现有投影，不新增转换层。`variables`、`dynamicContext` 和工具只读这一份能力。同步 [ScriptScope](../../packages/sr-plugin-sdk/src/runtime.ts) 与[类型测试](../../packages/sr-plugin-sdk/src/runtime.types.ts)，插件须区分 null、false 与正数。Scope 不含 request、协议、接入方式、凭据或 Pi 占位值。

实际执行预算由 Agent 持有。`budget()` 将本次 `limits` 交给驱动和进度记录，移除 `execute.ts` 内重复的 `Math.min`。沿用 [requester](../../apps/server/src/platform/agent/inference/request.ts) 的采用条件，`latestContext.maxContextTokens` 记实际输入预算 B，`maxOutputTokens` 记实际输出 O。只由符合条件的初始或续轮回执更新，单次用量缺失记 null。压缩计入 Run 累计用量，不覆盖快照。临时、直接和后台追加调用不回写主轮快照。

### 5.3 预算、历史选择与压缩

[预算模块](../../apps/server/src/platform/agent/inference/budget.ts) 的 `limits` 仍由 [Agent 公共入口](../../apps/server/src/platform/agent/index.ts) 导出为 `modelLimits`。P、Q 分别来自 `definition.context.maxContextTokens` 和 `maxOutputTokens`。W、I、M 分别是总窗口、独立输入上限和模型输出上限，R 是本次请求输出预算。取最小值时跳过未知项，只有 W 已知才计算 W 减输出。B、O 必须是正安全整数，否则报 `INVALID_MODEL_BUDGET`。

| 入口 | 预算与行为 |
| --- | --- |
| `run`、`execute` 与工具续轮 | [公开接口](../../packages/contracts/src/agent-ui.ts) 的 options 只收温度与思考等级。O = min(Q, M)。内部 GenerationOptions 显式给出 R 时再取 min(O, R)。B = min(P, I, W − O)，未知 W 时 B = min(P, I)。不再从 P 扣 O。保持现有公开请求结构 |
| `complete` | [直接推理](../../apps/server/src/platform/agent/complete.ts) 无定义和历史，允许显式 R。O = min(R ?? 4096, M)。4096 是建议的默认请求预算，显式 R 可超过它。按 `inputCost` 检查 I 和 W − O，均未知时不虚构输入上限。不自动压缩 |
| `run.completed` 追加调用 | [captureNarrative](../../apps/server/src/platform/session-runtime/analysis.ts) 仅捕获原轮最后一次正常结束的 initial 或 continuation，复用绑定、消息、工具、实际 options 和同一 `modelLimits` 算出的 B。每个独立订阅的回调至多一次 `agent.complete({instruction})`。追加指令后重算输入，超过 B 则拒绝。不采用 4096 默认值，不重选模型。绑定语义变化报 MODEL_CHANGED，不影响主轮结算 |
| 连接短测 | 以 128 Token 为建议短答目标，取协议最小值和「必要思考预留 + 短答目标」较大者，再受 M、已知窗口剩余量限制，单独校验 I。无法满足协议或思考最低量时提前报错。测试前展示预算与计费提示，不统一限制为 64 |

**上下文与压缩顺序**沿用现有受理边界。

1. [prepare](../../apps/server/src/platform/agent/context/prepare.ts) 先准备指令与动态贡献，`admit` 只对受理前冻结的 Thread 有效历史执行[去重](../../apps/server/src/platform/agent/context/dedup.ts)。不在这里读取模型上限或裁剪贡献。正式 run 由 Threads.accept 一次提交持久贡献、输入和相应 RunData。临时 execute 只读历史。
2. 受理后 `assemble` 按 B 计入指令、去重后的全部固定贡献、输入、工具声明和最新工具批次。超过 B 报 `CONTEXT_WINDOW_EXCEEDED`，已受理的轮次按现有停止流程结算。达到 `ceil(0.9 × B)` 且存在可压缩的[完整消息组](../../apps/server/src/platform/agent/context/history.ts)时触发压缩。上下文与输入、工具调用与结果均不得拆组。不重调 World 或插件。
3. 摘要输入限制 S = min(P, I, W − 1)，未知 W 时 S = min(P, I)。按整组缩批。摘要提示、前一摘要和序列化历史的总成本 C 必须满足 C ≤ S。摘要输出取 O、已知 W − C、可回填空间及确保净缩短的上限之最小值。无法放下一组或无正输出空间报 `SUMMARY_NO_PROGRESS`。校验摘要确实缩短并复查 B，保留原历史。临时压缩不持久化。
4. `fits` 复用 B 和 S，同时检查本轮回填及后续摘要成本。保留[驱动](../../apps/server/src/platform/agent/inference/driver.ts)的并行工具批次预留、`compact`、`beforeCommit` 与按调用顺序提交规则。普通工具结果不得被任意截断。服务商限制更低或流中报错时直接报告，不改参数重发。

例如 P=6000、Q=2000，模型能力全未知时 B=6000、O=2000，压缩阈值 5400。若 W=7000，B=5000、O=2000。再得知 M=800 时，B=6000、O=800。直接推理无 R、M 时用 4096，指定 R=6000 时用 6000。

### 5.4 思考等级与失效恢复

协议适配器声明当前格式能精确表达的等级。表单从 `off、minimal、low、medium、high、xhigh、max` 中展示该子集，按此顺序规范化。会话输入框负责选择实际等级。模型能力未知与会话尚未选择是两个独立状态。

| 配置 | 输入框 | 无显式选择时的请求行为 |
| --- | --- | --- |
| 省略 | 隐藏等级选择器 | 能力未知，不发送思考控制参数，使用上游自身行为 |
| `["off"]` | 隐藏 | 按协议明确关闭思考 |
| `["off","low","medium","high"]` | 显示全部四档 | 默认 off，可开启 |
| `["low","medium","high"]` | 显示三档，无关闭选项 | 默认 low，必须开启 |
| `["high"]` | 隐藏 | 固定 high |

- 显式请求等级优先，其次是同一连接的会话选择，都未指定才用表中规则。显式值不在支持集合内或能力未知时拒绝指定等级，禁止就近替换。未知时正常的无等级请求必须可用。切换连接沿用会话选择重置规则。`invoke.ts` 和 `selection.ts` 的 `requireText` 返回对象中 `thinkingLevels` 为等级集合或 null。清除选择允许传 null，其他值必须在已知集合内，不能对 null 调用 includes。将 `modelChoice` 选出的等级随 `bindText` 交给 Models，在同一份绑定快照上校验。等级失效时正式轮在 accept 前失败，临时和直接调用在发送前失败。实际调用仍复核绑定，避免编辑竞态。
- [ModelControls](../../apps/web/src/host/stage/ModelControls.tsx) 区分加载中、读取失败、能力未知和已知集合。能力更新使会话已有非空等级失效时，显示独立的「思考等级已失效」恢复入口，即使等级面板隐藏也可访问。多档可重新选择，单档可采用固定值，未知可「清除选择，使用服务商默认」。操作经 [selection.ts](../../apps/server/src/platform/session-runtime/selection.ts) 带 expectedModelConfigId 提交合法等级或 null，冲突时刷新。恢复前不按无效值发出请求，不静默清空或重发。
- [参数校验](../../apps/server/src/platform/models/providers/options.ts) 使用已解析的能力，不对未知值调用 Pi 的默认等级推导。未知时省略 reasoning、thinking、effort 及其等效字段，校验最终请求体，仍接收上游主动返回的合法思考内容。明确 off 仅在协议有可靠关闭语义时可选。温度、思考预算与工具组合冲突时明确失败。

### 5.5 Pi 必填类型与实际出站验证

Pi 1.12.0 有两个需要隔离的边界。[Agent 驱动](../../apps/server/src/platform/agent/inference/driver.ts) 用本次计划的输入与输出之和作为内部窗口、以本次输出预算作为内部输出值，构造仅供 Pi Agent Core 工具循环使用的内部描述，保留自有 streamFn。Models 在每次请求预算确定后构造 Pi AI 的临时 Model。已知能力据实传递，未知窗口只在此边界传 0 以跳过 Pi 的窗口裁剪，未知输出上限以本次输出预算填充必填字段，明确传入本次 maxTokens。临时值不得回流到模型能力、SDK、存储或诊断。

自定义优先直接调用四个独立模块的 `stream`，由适配器显式映射请求。避免 `streamSimple` 在简化选项时额外裁剪预算或推导关闭。未知时临时 Pi 模型关闭思考参数映射并省略控制选项。仅 off 时同样需要启用 Pi 的控制映射，再明确传禁用语义。不得直接将公开 reasoning 布尔值复制为发送指令。Responses 不能把小于 16 的预算抬高发送，Messages 的预算式思考必须在 O 内同时容纳思考和正文。检查最终载荷与有效预算、等级的对应关系。

前期在隔离的 1.12.0 包上以目录外型号、窗口 0、本次输出 2048、模拟 fetch 截取了以下 12 组实际序列化结果。每次在捕获后返回模拟 400，未连接第三方。表中为选定格式下的请求字段，不代表所有上游型号均支持相同等级。

| 协议 | 未知 | 明确 off | 固定 high |
| --- | --- | --- | --- |
| Chat | 无思考字段 | reasoning_effort=none | reasoning_effort=high |
| Responses | 无思考字段 | reasoning.effort=none | reasoning.effort=high |
| Messages，adaptive | 无思考字段 | thinking.type=disabled | thinking.type=adaptive、output_config.effort=high |
| Gemini，budget | 无 thinkingConfig | thinkingBudget=0 | 示例映射 thinkingBudget=1024、includeThoughts=true |

12 组均保留 2048 的请求上限。Gemini 数字只用于验证字段映射，实际数值须由选定格式的等级映射确定。完整多轮、工具、压缩和取消见任务矩阵。

## 6. 出站与敏感信息

**自定义连接的发现、短测和所有推理请求共用同一出站实现。** 协议适配器声明允许的操作、目的地址和认证格式，SR 持有请求级凭据并执行下列规则。内置模型按固定版本的目录和绑定契约执行。

1. **目标核对。** 仅公网 HTTPS，去根地址末尾斜杠。拒绝用户信息、查询、片段、操作路径、歧义编码和异常端口。按完整规范化 URL、方法、路径和协议生成的固定查询白名单校验 SDK 最终请求。禁重定向及环境代理接管，拒绝 URL 内的 Key。
2. **每次建连校验。** 保存校验不能替代建连校验。每次新建 socket 或代理隧道时解析全部 A/AAAA，规范化 IP 字面量与映射地址，拒绝任一非公网结果、解析失败和空结果。将选定的已验证 IP 交给实际拨号器，禁止下层再次按名称解析。保留原主机的 Host、SNI 和证书验证，核对直连对端。重新建连重新验证，禁止跨目标复用连接。依据 [OWASP 出站地址与 DNS 绑定建议](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)。
3. **代理。** 只使用宿主配置的项目代理。开启但未配置、无法连接、代理远端按域名解析且无法约束最终目标时明确失败。仅允许能将 CONNECT 固定到已验证公网 IP、保留目标 TLS 身份并隔离代理认证的路径。代理身份只在建立隧道时使用。任何失败均不切直连。现有 [ModelProxy](../../apps/server/src/platform/models/providers/transport.ts) 对无代理地址返回直连且 fetchApis 未列 Gemini，不能直接套用。
4. **最终认证。** 实际 Key 缺失时提前失败。向 SDK 显式提供满足 API Key 模式的非敏感占位值，禁用环境认证、OAuth、联邦身份与额外凭据请求。统一处理 Request 和 init，丢弃原始头，从白名单重建内容协商、固定协议头及唯一认证头，最后注入本连接的真实 Key。不得透传 SDK 或环境中的 Authorization、各类 API Key、组织、项目、Cookie、代理或会话头。禁止修改全局环境变量或 fetch。
5. **一次发送。** 每次发现或每个独立模型调用独享一次发送机会。Pi 和 SDK 重试设为零，首个实际发送前原子占用，再次进入传输直接拒绝并保留原始安全错误分类。Pi 1.12.0 的 Messages 仍含严格工具被拒后重建请求的路径，需禁用可降级模式并用真实发送计数验证。正常工具续轮与压缩分别是新请求，不能把失败重发记作续轮。
6. **响应先检查再分发。** 在 Models 边界统一处理发现、成功响应、流事件、错误和观测。限长解码，检查本次密钥、认证值、常见编码和解析后的字符串。流式文本和思考增量跨包、跨事件保留可能匹配的尾部，检查后才发布安全增量，避免 Pi 的累计 partial 旁路。工具参数完整校验后才能执行。发现项、工具参数、签名或结构化字段命中时丢弃并中止，禁止修改后继续执行。最终消息、历史、用量、SDK 事件均从安全结果生成。
7. **观测覆盖整条调用链。** 除 `requestPi`，还要核对 [requester](../../apps/server/src/platform/agent/inference/request.ts)、[直接请求](../../apps/server/src/platform/agent/complete.ts)、预算与压缩节点写入的 input、result、error。禁止先写原对象再在舞台隐藏。对结构化消息复用通用安全投影，异常只交付安全错误码。验证已有会话切换连接前后的观测详情和导出。
8. **诊断最小化。** 自定义分支替换现有原始 request、response 观测写入，只记录允许的阶段、协议、状态、耗时、用量和错误码。上游正文、响应头、异常 cause、URL、原始工具数据和 SDK 调试输出不得进入日志、观测、UI 或插件。区分地址、代理、凭据、认证、配额、能力、超时、取消、流格式和敏感回显。无法安全解析时终止，禁止返回原文。

## 7. Beta 基线、发行与恢复

| 维度 | 判断 | 范围 |
| --- | --- | --- |
| 数据库 | 涉及 | Models 完整建表定义增加 is_custom 和 config_json，基线与目标同时设为 V10 |
| 架构 | 涉及 | 完整连接解析、协议适配器、统一出站、通用可空能力和执行预算。保留 Agent 定义及能力装配边界 |
| 接口 | 涉及 | 管理端 isCustom、config 与发现，选择视图可空等级、插件 ScriptScope.model 可空能力。保留 Agent 调用、事件信封和 SDK 列表形状 |
| 依赖 | 涉及 | 两项 Pi 依赖同步精确锁定为 1.12.0，核对锁文件、传递 SDK、授权声明和发行包 |
| 安全 | 涉及 | 最终认证、逐次建连、代理、回显、历史隔离和单次发送 |
| 兼容策略 | 涉及 | Beta 仅支持同版同结构数据库。不迁移旧库，不维护旧型号、配置或执行路径。跨模型回放只验证本版新建的会话 |

1. [版本清单](../../apps/server/src/main/migrations.ts) 当前为 `baseline=9`、`current=9`、`steps=[]`。两列会改变同版布局，沿用 9 将使两个不兼容的构建共用更新范围。本方案假设 10 为下一个空闲版本，实施前复核，若已占用则同步顺延数据库、清单和测试。保持 `application_id=0x53525633`，设置 `baseline=10`、`current=10`、`steps=[]`。不添加增量步骤、旧版快照、离线脚本或兼容分支。
2. [统一初始化入口](../../apps/server/src/infra/sqlite/application.ts) 在独立空数据根直接建 V10。同版重开检查身份、完整性、外键及布局。缺表报 `DATABASE_INCOMPLETE`，列、索引或约束漂移报 `DATABASE_SCHEMA_MISMATCH`。V9 及更早版本、未来版本、错误身份均报 `DATABASE_IDENTITY`。保留原文件，不生成迁移备份，不自动擦除、转换或修复旧库。已有通用迁移基础设施保持原状。
3. [发行清单](../../tools/release/update-manifest.mjs) 设 `minSchema=maxSchema=10`，清单格式版本和最低应用版本不随数据库编号变化。[组合根](../../apps/server/src/main/compose.ts) 继续把 `migrations.current` 传给[候选筛选](../../apps/server/src/platform/app-update/github.ts)。V9 客户端不得获得只适配 V10 的更新，V10 客户端同样排除只适配 V9 的包。核对生成内容、签名和筛选结果。
4. 新版须使用独立空目录，原数据根和匹配程序保持原状。初始化中断按[现有流程](../../docs/release/cutover.md#存储与身份)验证。需要回退时停服，按[恢复说明](../../docs/recovery.md)启用匹配的原程序和原绝对路径数据根，独立核对系统凭据。不得手改版本、用旧程序打开新库或覆盖用户目录。实际安装、发布与真实付费调用不在本次方案更新范围。

## 8. 计划文件树

以下为实施预估，当前仅修改两份计划文档。第 1.2 节的废弃逻辑在所属文件内删除，无需删除整个模块。文件名、表单排版和测试夹具组织可在契约内调整。4096 Token 直接请求默认值、短测的 128 Token 短答目标、500 ms 防抖及发现校验值为本次设计建议。

```text
apps/server/
  package.json                                  修改，两个 Pi 包精确固定为 1.12.0
  src/main/migrations.ts                        修改，V10 完整基线，steps 为空
  src/platform/models/
    store.ts、index.ts                           修改，完整建表、显式读写两列、删除空标签补查与编辑豁免
    credentials.ts                              修改，固定自定义凭据命名空间，隔离展示名
    resolve.ts                                  新增，完整连接解析、能力来源合并、公开与内部身份
    discovery.ts                                新增，校验发现请求与选中型号的能力快照
    tags.ts                                     修改，存储标签非空，自定义只允许文本生成
    catalog.ts、errors.ts                        修改，删除旧版能力补丁，统一错误归类
    providers/
      pi.ts、options.ts、transport.ts             修改，临时 Pi 描述、未知与 off、有效参数和受控传输
      operations.ts                             核对，同名连接不能越过媒体任务标签校验
    providers/custom/
      index.ts、contract.ts                      新增，局部登记、配置校验和适配器契约
      chat.ts、responses.ts                      新增，两种 OpenAI 协议及各自发现
      messages.ts、gemini.ts                     新增，Messages 与 Gemini 协议及发现
      outbound.ts、sanitize.ts                   新增，建连、代理、认证、单次发送、回显防护
      protocols.test.ts、outbound.test.ts        新增，协议与传输契约验证
  src/platform/agent/
    model.ts                                    修改，可空能力、消息来源与有效请求预算
    capabilities.ts、context/dedup.ts            核对，Scope 透传 ModelInfo，受理前只去重
    inference/budget.ts                         修改，有限预算、摘要安全投影、工具 fits 与压缩
    inference/request.ts                        修改，观测安全投影及单次回执与累计用量边界
    inference/driver.ts                         修改，Pi Agent Core 内部类型与实际能力隔离
    execute.ts、complete.ts                       修改，Scope、诊断及直接请求默认预算
    execute.test.ts、testing/fixture.ts           修改，未知能力、工具续轮与压缩边界
  src/platform/session-runtime/
    run.ts                                      修改，受理前校验所选等级，事件使用公开名称
    bind.ts                                     核对，能力装配与模型选择相互独立
    invoke.ts、selection.ts                       修改，可空等级、显式选择与失效恢复
    analysis.ts                                 核对，追加调用复用原轮实际预算
  src/platform/plugin-runtime/capabilities.ts    核对，已有投影直接透传 Scope.model
  src/platform/threads/history/transcript.ts     核对，区分模型历史与插件公开历史
  src/api/routes/preferences.ts                 修改，宿主管理权限和发现接口
packages/
  sr-plugin-sdk/src/runtime.ts                  修改，ScriptScope.model 的可空类型和语义
  sr-plugin-sdk/src/runtime.types.ts            修改，类型断言覆盖可空能力与权限
  sr-sdk/src/types.ts、contracts/src/agent-ui.ts 核对，保留三个入口现有参数边界
  contracts/src/session-events.ts               核对，事件来源、公开名称与实际预算
apps/web/src/
  host/client/model-types.ts                    修改，接入方式、配置、能力与候选类型，移除空标签放行
  host/client/sdk.ts、host/client/sdk.test.ts   核对公开投影并补充同名服务商测试
  host/stage/ModelControls.tsx                  修改，区分未加载、未知与等级失效
  host/stage/ComposerThinkingPopover.tsx        修改，服务商展示、等级选择与恢复入口
  host/pages/models/
    ModelsPage.tsx、catalog.ts、ModelMetadata.tsx 修改，单入口双标签页、名称和可选能力
    CustomModelFields.tsx、discovery.ts          新增，告知、组合输入框、防抖与取消
    ModelConnectionTest.tsx                    修改，短测预算和费用提示
    ModelsPage.module.css                       修改，表单布局
  ui/i18n/locales/
    management.ts、sessions.ts、errors.ts        修改，文案与错误提示
pnpm-lock.yaml                                  修改，锁定依赖树
tools/release/
  update-manifest.mjs、update-manifest.test.mjs  修改，兼容范围及签名输入
tests/
  fixtures/columns.json、fixtures/model-server.ts         修改，最新列快照、四协议模拟服务
  fixtures/model-credentials.ts、server-flow.test.ts、native/skill-probe.mjs
                                                修改，使用固定版本的有效型号和能力断言
  agent-threads.test.ts、product/thread-usage.spec.ts 核对，压缩与实际预算快照
  model-agent.test.ts、default-choices.test.ts   修改，真实绑定、内置校验与默认值
  custom-model-agent.test.ts                    新增，真实执行、跨连接与历史矩阵
  model-lifecycle.test.ts、product/pages.spec.ts 修改，凭据隔离、双标签页、自动发现与编辑
  session-events.test.ts、plugin-runtime.test.ts 修改，公开身份与未知能力
  plugin-agents.test.ts、world-capabilities.test.ts 核对，定义依赖、来源与工具装配
  run-completed-hook.test.ts、trace.test.ts      修改，追加调用、预算、跨站摘要与观测
  stage/custom-models.spec.ts                   新增，舞台切换、等级失效与恢复
  database-migrations.test.ts、distribution.test.ts 修改，空根建库、重开、拒绝与版本边界
  app-update.test.ts                           修改，双向排除不匹配的清单
  initialization.test.ts、release/restore.test.ts 核对，首装中断及同版恢复
docs/
  runtime/models-and-agents.md、product.md      修改，单入口、发现、能力与凭据
  runtime/server.md、runtime/session-runtime.md、runtime/plugins.md
                                                修改，管理接口、预算、事件和 SDK
  image-models/README.md、image-models/openrouter.md  修改，核实升级后的内置媒体目录
  runtime/trace.md                             修改，模型观测字段与敏感信息边界
  release/cutover.md、release/web.md、recovery.md 修改，单版本范围、独立数据根与恢复
  release/limitations.md、release/matrix.md      修改，新增 V10 验收，不沿用旧版结论
apps/server/AGENTS.md                            修改，数据库基线和完整连接绑定规则
AGENTS.md                                       核对，仅长期架构原则变化时修改
```
