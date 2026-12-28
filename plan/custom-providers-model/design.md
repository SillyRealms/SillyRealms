# 自定义模型接入方案

**首期交付四种文本协议**，包括 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 和 Google Gemini。用户创建一条连接即可在现有模型选择器里使用它。协议差异由 Models 内部的适配器承接。后续增加协议无需修改 Agent、会话、预设或插件核心逻辑。

当前为设计稿，产品尚未实施。配套 [实施任务与验收矩阵](tasks.md)。

**本轮评估**　保留一个配置入口，在创建弹窗新增「自定义服务商」标签页。Models 按完整连接解析身份和能力。Agent 只理解能力已知或未知，负责计算可执行的预算，不接收接入方式、协议或站点配置。首次实施需要调整通用能力契约，后续扩展协议只改适配器、登记和管理表单。

## 1. 已确认的版本与架构决策

**Pi AI 和 Pi Agent Core 均固定为 1.12.0。** 实施时在 [服务端依赖清单](../../apps/server/package.json) 将 `@earendil-works/pi-ai` 和 `@earendil-works/pi-agent-core` 同步精确声明为 `"1.12.0"`，提交对应 [pnpm 锁文件](../../pnpm-lock.yaml)。两个包及 Agent Core 实际解析到的 Pi AI 必须同版。禁止版本范围、浮动标签、双版本并装和自动跟随官方更新。后续升级单独评估，明确决定目标版本后才变更。

本方案及后续实施统一采用以下原则。

- 内置文本模型只认固定版本的目录与能力声明。自定义模型只认当前连接契约与协议适配器。不维护历史目录、旧型号别名或替代映射。
- 创建、编辑、绑定、执行统一按当前契约校验。删除已废弃的配置解析、能力补丁和执行分支。遇到不符合契约的输入直接报告错误，不按数据来源或创建时间放宽规则，不降级、不兜底。
- 数据库只通过现有机制完成必要的结构迁移。迁移后的所有记录走同一套业务逻辑。测试以当前契约和迁移完整性为准，不为废弃行为保留兼容测试。

### 1.1 验证证据与限制

2026-12-28 核对 [npm 发行信息](https://registry.npmjs.org/@earendil-works/pi-ai/1.12.0) 与 [Pi 1.12.0 发行记录](https://github.com/earendil-works/pi/releases/tag/v1.12.0)。以下对照仅记录选型依据。

| 评估项 | 评估基线 1.5.0 | 固定版本 1.12.0 | 对 SR 的影响 |
| --- | --- | --- | --- |
| `@earendil-works/pi-ai/api/<api>` | 四个入口均存在 | 四个入口均存在 | 静态导入各自的 `streamSimple` 或 `stream`，自定义连接不经 `/compat` 或全局注册表 |
| 请求级 `fetch` | 两个 OpenAI 入口、Anthropic 可用。Gemini 在发送前拒绝非全局 fetch | 四种均可用，Gemini 将 fetch 交给 Google SDK | [1.6.0 开始支持注入](https://github.com/earendil-works/pi/pull/12103)，四协议可共用 SR 的出站控制 |
| Gemini 兼容选项 | 部分逻辑由型号推断 | 可显式提供 `thinkingConfig`、`requiresToolCallId`、`supportsStrictMode` | 按连接声明，兼容服务商自定义别名，见 [Pi AI 变更记录](https://github.com/earendil-works/pi/blob/v1.12.0/packages/ai/CHANGELOG.md) |
| 认证与回退 | SDK 参与构造请求 | 仍需防止环境头透传、参数推断、内部再次发送 | SR 负责最后一次校验、重建头、单次发送和响应清理，见第 6 节 |

本次在独立临时目录安装 1.12.0，禁用安装脚本。使用 Node 22.23.2、虚构域名、假凭据、连接级 provider 和内存 fetch 模拟 SSE，未访问真实模型。对 1.12.0 禁用探针内的默认网络入口，逐个导入独立适配器。以下是适配器序列化到 fetch 时的结果。

| Pi API | 基础流，输出上限 64 | 声明支持思考，指定 low，输出上限 4096 | 普通 400 / 429，maxRetries 为 0 |
| --- | --- | --- | --- |
| `openai-completions` | stop，OK | `reasoning_effort=low` | 各调用一次 fetch |
| `openai-responses` | stop，OK | `reasoning.effort=low` | 各一次 |
| `anthropic-messages` | stop，OK | adaptive，`output_config.effort=low` | 各一次 |
| `google-generative-ai` | stop，OK | `generationConfig.thinkingConfig.thinkingLevel=LOW` | 各一次 |

- 四路均保留部署路径前缀和上述输出上限。设置冲突的假环境凭据后，本组请求使用显式传入的假 Key，但两个 OpenAI 请求还带上了环境中的组织、项目头。不能以显式传 Key 代替最终头校验。
- 1.5.0 对照组前三路通过，Gemini 使用独立 fetch 时发送次数为零，报 `Custom fetch is not supported by the Google Generative AI adapter`。仅在隔离探针里模拟全局 fetch 时能读到 OK。生产禁止采用该方式。
- 用 TypeScript 在内存中将服务端两个包的类型解析分别指向原版和新版，均为 0 条诊断。尚未替换仓库依赖、构建发行包或运行完整 Agent。升级需单独回归内置模型、工具循环、历史、媒体、代理和三端打包。
- 上轮 1.5.0 Chat 回环探针验证过同型号并发、流式用量、取消、分片工具调用及 narrative 回传。严格 direct 回传曾因 SR 的 `toolResult` 与上游的 `tool` 角色不同而失败。新版短流测试未证明该问题已解决，也未证明真实站点、TLS、代理、发现或数据升级可用。

### 1.2 当前目录与历史逻辑清理

前期离线对比发现，1.5.0 的 327 个文本型号在 1.12.0 中已查不到，另有 191 项的协议、预算、思考等级或输入类型发生变化。这是包内目录差异，不代表受影响的用户连接数量。型号差异不阻止采用 1.12.0，也不产生逐项兼容任务。

| 位置 | 实施时删除的逻辑 | 统一规则 |
| --- | --- | --- |
| [内置目录](../../apps/server/src/platform/models/catalog.ts) | 针对 Pi 1.5.0 的 DeepSeek V4.1 Flash 域名、型号和名称特判 | 已核对 1.12.0 的 `deepseek-flash` 自带 `supportsMidConvoSystemMessages=true`，直接使用目录声明 |
| [连接服务](../../apps/server/src/platform/models/index.ts) | 编辑时因供应商与型号未变就沿用存量标签并跳过解析的分支 | 创建和编辑统一解析完整连接。内置型号查不到时返回通用 `MODEL_NOT_FOUND`，不发送请求，不自动替换或转换为自定义 |
| [管理表单](../../apps/web/src/host/pages/models/catalog.ts) | `keepsSavedSelection` 对目录外型号的保存豁免及关联提示 | 内置选择必须通过当前目录校验。自定义按独立协议契约校验，允许手填 |
| [测试夹具](../../tests/fixtures/model-credentials.ts) | 对已移除 Groq 型号的依赖、只为废弃分支设置的断言 | 按 1.12.0 选择满足测试所需能力的型号。未知型号通过通用无效输入验证，不保存退役型号清单或专用样例 |

数据库迁移不删除连接或改写其型号、凭据和引用。型号可用性只由当前契约决定。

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

在 [api_model_configs](../../apps/server/src/platform/models/store.ts) 末尾依次追加以下两列，保留现有索引。**接入方式唯一依据是 `is_custom`**。任何层都不得根据 `provider_id`、型号、配置是否为空或目录命中结果推测来源。

| SQLite | 管理 API | 约束 |
| --- | --- | --- |
| `is_custom INTEGER NOT NULL DEFAULT 0` | `isCustom: boolean` | CHECK 限定 0 或 1。新建 API 显式声明，编辑不可变 |
| `config_json TEXT` | `config` | 内置为 SQL NULL，写入 API 省略 config。自定义必须是有效 JSON 对象，包含 version、apiProtocol、baseUrl，选填 contextWindow、thinkingLevels、options |

将跨列 CHECK 放在第二列，新建库和迁移库共用以下约束语义。

```sql
CHECK (CASE
  WHEN is_custom = 0 THEN config_json IS NULL
  WHEN config_json IS NULL THEN 0
  WHEN json_valid(config_json) THEN json_type(config_json) = 'object'
  ELSE 0
END)
```

已使用当前表定义在内存 SQLite 上依次增列，旧行得到 0 与 NULL，10 组标志和 JSON 组合符合预期。该验证仅覆盖 SQL 约束，完整启动迁移、失败恢复及重启回读仍待验收。Models 对写入和回读做严格的版本与协议校验。新增协议仅扩展其 schema 和适配器，不增加列。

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

沿用 [preferences.ts](../../apps/server/src/api/routes/preferences.ts) 相对路由。管理操作通过 `management(c)` 和宿主权限校验。列表、详情、选择器、SDK 按用途显式投影，禁止直接展开存储记录。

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

1. Models 用 `resolveConnection(connection)` 统一处理创建、编辑、详情、选项、selection、requireText、bindText 和发送前复核。仅 `isCustom=false` 查询 [内置目录](../../apps/server/src/platform/models/catalog.ts)。自定义始终从完整连接构造模型，不查 Pi 内置型号，不按服务商与型号组合缓存。与内置同名同型号也不能获得图片或语音能力。
2. [绑定](../../apps/server/src/platform/models/index.ts) 内部快照包含连接 ID、接入方式、内置目录标识或自定义协议与根地址、型号、规范化能力和请求选项。自定义服务商名称与连接名称只参与展示。每次请求在 `secrets.serial(id)` 内重读复核。型号、有效能力、协议参数等语义变化返回 `MODEL_CHANGED`，不把旧请求投往新型号。读取本次凭据和代理后释放队列再联网。名称变化不打断执行，在途请求保持目标、凭据和代理快照。
3. BoundModel 的公开 provider 使用内置标识或用户填写的名称。[会话事件](../../apps/server/src/platform/session-runtime/run.ts) 使用本轮绑定时的公开名称，改名从下一次绑定生效。[SDK models.list](../../apps/web/src/host/client/sdk.ts) 保持连接 ID、名称、公开 providerId、型号及标签投影。插件作用域顶层 providerId 仍标识插件来源，不能挪作模型服务商名称。
4. [requestPi](../../apps/server/src/platform/models/providers/pi.ts) 将 Pi 私有 provider 限制在协议适配层，消息回存用稳定连接引用标记来源，回放时由 Models 在副本上还原 Pi 身份。检查增量、最终结果、历史投影、观测与插件读取，均不透出 Pi 私有标识。改名不重写历史。跨连接或型号不透传私有签名、加密推理块、远端响应引用或上下文句柄。同源保留必需签名，保留可见消息与工具配对，禁止重跑历史中的工具。
5. 严格 direct 要求逐协议证明角色、顺序、工具名、调用 ID 和结果等价。无法无损表达时拒绝，禁止静默改用 narrative。正常 Agent 工具往返必须成功。未上报用量显示未知。

### 5.2 能力与预算分离

[Agent ModelInfo](../../apps/server/src/platform/agent/model.ts) 与 [插件 ScriptScope.model](../../packages/sr-plugin-sdk/src/runtime.ts) 的字段显式可空。未知值统一用 JSON null，禁止把未知上限写成 0、无穷大或推荐数字。Models 独立持有协议、连接身份、完整等级和凭据。Agent 只消费与来源无关的能力和 request 方法。

| 契约 | 值及用途 |
| --- | --- |
| `contextWindow: number \| null` | 已知总窗口或未知。服务商只声明输入限制时不折算为总窗口 |
| `maxInputTokens: number \| null` | 仅用于服务商明确声明的独立输入上限，未知时不参与计算 |
| `maxTokens: number \| null` | 模型确实声明的输出上限。不能从预设、请求、短测或历史用量反推 |
| `reasoning: boolean \| null` | 当前可控的思考能力。未声明为 null，仅 off 为 false，含任一非 off 等级为 true。未知不等同于服务商一定不思考 |
| `thinkingLevels: Level[] \| null` | Models 的选择视图和校验输入，见第 5.4 节。Agent 不根据 reasoning 反推等级 |
| `input、output、threshold` | 每次有预设的执行计算出的正整数，供历史选择、工具、压缩和诊断复用。发给模型的 maxOutputTokens 始终是明确的正安全整数 |

[execute.ts](../../apps/server/src/platform/agent/execute.ts) 向 Scope 传递只读真实能力，[插件运行时](../../apps/server/src/platform/plugin-runtime/provider.ts) 和 SDK 同步区分 null、false 与正数，插件使用前须判空。实际预算单独传给执行计划和 `latestContext`，其 maxContextTokens、maxOutputTokens 记录本次有效输入和输出预算，不能再次用模型字段推算。插件 SDK 类型变化是公开契约变更，需同步文档和类型测试。会话、预设与插件不识别协议或接入方式。

### 5.3 预算、历史选择与压缩

[预算模块](../../apps/server/src/platform/agent/inference/budget.ts) 统一计算，以下 min 仅纳入已知项。W 为总窗口，I 为独立输入上限，M 为服务商输出上限，P、Q 为预设输入与输出预算，R 为本次请求输出预算。

| 场景 | 执行规则 |
| --- | --- |
| 正式、临时 Agent 和工具续轮 | 输出 O = min(Q, R, M)。已知 W 时输入 B = min(P, I, W − O)，未知 W 时 B = min(P, I)。预设输入预算本身不再扣一次 O。若 B 或 O 不是正安全整数则报 INVALID_MODEL_BUDGET |
| 历史与工具 | 阈值为 ceil(0.9 × B)。指令、固定上下文、当前输入、工具声明与最近工具批次计入 B。admit、assemble、fits 复用同一预算，固定内容已超限则明确失败，不截断必要信息 |
| 压缩 | 单次摘要输入上限取 min(P, I, W − 1)，未知 W 时省略该项。按完整消息组缩小批次，计入摘要提示、上次摘要和序列化开销。摘要输出取 O、已知 W 减摘要输入估算、可回填空间及保证压缩后净缩短的上限之最小值。没有可压缩组或无正输出空间报 SUMMARY_NO_PROGRESS |
| 无预设直接推理 | [completeMessages](../../apps/server/src/platform/agent/complete.ts) 取 min(R ?? 4096, M)。4096 Token 是本方案建议的默认请求预算，显式 R 可超过它。用实际消息与工具估算输入，若超过 I 或与输出之和超过已知 W，发送前报上下文超限。无历史选择或自动压缩 |
| 主轮完成后的追加推理 | [captureNarrative](../../apps/server/src/platform/session-runtime/analysis.ts) 沿用原轮有效输入限制及已确定的输出预算，追加指令后重新计算输入成本，不套用直接调用默认值 |
| 连接短测 | 适配器按默认实际等级给出协议最小输出、必要思考预留和短答余量。建议以 128 Token 为短答目标，取协议最小值和「必要思考预留 + 短答目标」较大者，再受 M、已知窗口剩余量限制。低于协议或思考所需最低量时提前报错。测试前展示预算与计费提示，不统一限制为 64 |

例如 P=6000、Q=2000、R 未指定，能力全未知时 B=6000、O=2000，达到 5400 触发历史压缩判断。若 W=7000，B=5000、O=2000。再得知 M=800 时，B=6000、O=800。直接推理无 R、M 时用 4096，指定 R=6000 时用 6000。

[现有预算代码](../../apps/server/src/platform/agent/inference/budget.ts) 在可选上下文准入、摘要分批、摘要剩余量和工具结果是否放得下的判断中直接使用 model.contextWindow。这些位置都要使用上表的有限预算。压缩仍要求摘要可落回 B、净缩短且不破坏原始历史。预算不足、服务商实际限制更低或流中报错时返回明确原因，不修改连接、不降低思考、不改参数重发。

### 5.4 思考等级与失效恢复

协议适配器声明当前格式能精确表达的等级。表单从 `off、minimal、low、medium、high、xhigh、max` 中展示该子集，按此顺序规范化。会话输入框负责选择实际等级。模型能力未知与会话尚未选择是两个独立状态。

| 配置 | 输入框 | 无显式选择时的请求行为 |
| --- | --- | --- |
| 省略 | 隐藏等级选择器 | 能力未知，不发送思考控制参数，使用上游自身行为 |
| `["off"]` | 隐藏 | 按协议明确关闭思考 |
| `["off","low","medium","high"]` | 显示全部四档 | 默认 off，可开启 |
| `["low","medium","high"]` | 显示三档，无关闭选项 | 默认 low，必须开启 |
| `["high"]` | 隐藏 | 固定 high |

- 显式请求等级优先，其次是同一连接的会话选择，都未指定才用表中规则。显式值不在支持集合内或能力未知时拒绝指定等级，禁止就近替换。未知时正常的无等级请求必须可用。切换连接沿用会话选择重置规则。
- [ModelControls](../../apps/web/src/host/stage/ModelControls.tsx) 区分加载中、读取失败、能力未知和已知集合。能力更新使会话已有非空等级失效时，显示独立的「思考等级已失效」恢复入口，即使等级面板隐藏也可访问。多档可重新选择，单档可采用固定值，未知可「清除选择，使用服务商默认」。操作经 [selection.ts](../../apps/server/src/platform/session-runtime/selection.ts) 带 expectedModelConfigId 提交合法等级或 null，冲突时刷新。恢复前不按无效值发出请求，不静默清空或重发。
- [参数校验](../../apps/server/src/platform/models/providers/options.ts) 使用已解析的能力，不对未知值调用 Pi 的默认等级推导。未知时省略 reasoning、thinking、effort 及其等效字段，校验最终请求体，仍接收上游主动返回的合法思考内容。明确 off 仅在协议有可靠关闭语义时可选。温度、思考预算与工具组合冲突时明确失败。

### 5.5 Pi 必填类型与实际出站验证

Pi 1.12.0 有两个需要隔离的边界。[Agent 驱动](../../apps/server/src/platform/agent/inference/driver.ts) 用本次计划的输入与输出之和作为内部窗口、以本次输出预算作为内部输出值，构造仅供 Pi Agent Core 工具循环使用的内部描述，保留自有 streamFn。Models 在每次请求预算确定后构造 Pi AI 的临时 Model。已知能力据实传递，未知窗口只在此边界传 0 以跳过 Pi 的窗口裁剪，未知输出上限以本次输出预算填充必填字段，明确传入本次 maxTokens。临时值不得回流到模型能力、SDK、存储或诊断。

自定义优先直接调用四个独立模块的 `stream`，由适配器显式映射请求。避免 `streamSimple` 在简化选项时额外裁剪预算或推导关闭。未知时临时 Pi 模型关闭思考参数映射并省略控制选项。仅 off 时同样需要启用 Pi 的控制映射，再明确传禁用语义。不得直接将公开 reasoning 布尔值复制为发送指令。Responses 不能把小于 16 的预算抬高发送，Messages 的预算式思考必须在 O 内同时容纳思考和正文。检查最终载荷与有效预算、等级的对应关系。

本轮在隔离的 1.12.0 包上以目录外型号、窗口 0、本次输出 2048、模拟 fetch 截取了以下 12 组实际序列化结果。每次在捕获后返回模拟 400，未连接第三方。表中为选定格式下的请求字段，不代表所有上游型号均支持相同等级。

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
7. **诊断最小化。** 自定义分支替换现有原始 request、response 观测写入，只记录允许的阶段、协议、状态、耗时、用量和错误码。上游正文、响应头、异常 cause、URL、原始工具数据和 SDK 调试输出不得进入日志、观测、UI 或插件。区分地址、代理、凭据、认证、配额、能力、超时、取消、流格式和敏感回显。无法安全解析时终止，禁止返回原文。

## 7. 升级、兼容与恢复

| 维度 | 判断 | 范围 |
| --- | --- | --- |
| 数据库 | 涉及 | v8 → v9，原表追加 is_custom 和 config_json |
| 架构 | 涉及 | 完整连接解析、协议适配器、统一出站与支持未知能力的通用 Agent 预算 |
| 接口 | 涉及 | 管理端 isCustom、config 与发现，选择视图可空等级、事件公开身份、插件 ScriptScope.model 可空能力 |
| 依赖 | 涉及 | 两项 Pi 依赖同步精确锁定为 1.12.0，核对锁文件、传递 SDK、授权声明和发行包 |
| 安全 | 涉及 | 最终认证、逐次建连、代理、回显和单次发送 |
| 兼容策略 | 涉及 | 数据库与发行范围按统一机制升级，管理调用方及插件类型同步采用新契约。旧型号、旧配置格式和旧执行逻辑不提供兼容路径 |

- [迁移清单](../../apps/server/src/main/migrations.ts) 当前 baseline 和 current 均为 8。保持 baseline=8、application_id=`0x53525633`，current 改为 9，仅登记同步 8→9 步骤。Models 公开该步骤，先添加 is_custom，再添加带跨列 CHECK 的 config_json。已有记录自然得到 0 和 SQL NULL，保留服务商、连接 ID、凭据定位、默认值与会话引用。服务商名称无唯一性或保留值检查。不查询模型目录、不按型号转换或修补数据、不引入按库版本分流的业务逻辑。禁止迁移时改写凭据、访问外部服务、改版本或自行提交事务。无独立离线脚本。
- [统一执行器](../../apps/server/src/infra/sqlite/migrate.ts) 持锁启动时检查源库，制作并校验 `.migration-backup.sqlite`，在事务中执行步骤、写入版本并核对完整性、外键及新旧布局。新库直接建 v9，v9 重开不迁移。v7、未来版本和身份错误仍写前拒绝。布局比对不能代替对 CHECK 行为的正反例测试。
- 备份失败不执行迁移，步骤或提交前校验失败回滚到 v8 并阻止启动，保留现场与已生成的备份。修复原因后再启动。成功提交后若业务初始化失败，按[恢复说明](../../docs/recovery.md)停服并成对恢复原程序、升级前数据根，保持原绝对路径并单独核对系统凭据。迁移副本只含 SQLite，不能恢复文件和系统凭据，也不能用手改版本号降级。
- [发行清单](../../tools/release/update-manifest.mjs) 的兼容范围随之改为 `minSchema=8、maxSchema=9`，清单自身 schema 与最低应用版本不因本次变更调整。该范围描述可升级的数据库版本。验证生成、签名内容、更新候选筛选和恢复。编写迁移、执行真实环境升级和对外发布分别授权。

## 8. 计划文件树

以下为实施预估，当前仅修改两份计划文档。第 1.2 节的废弃逻辑在所属文件内删除，无需删除整个模块。文件名、表单排版和测试夹具组织可在契约内调整。4096 Token 直接请求默认值、短测的 128 Token 短答目标、500 ms 防抖及发现校验值为本次设计建议。

```text
apps/server/
  package.json                                  修改，两个 Pi 包精确固定为 1.12.0
  src/main/migrations.ts                        修改，登记 8→9
  src/platform/models/
    store.ts、index.ts                           修改，统一解析、删除跳过校验的分支、公开迁移
    migrate-v9.ts                               新增，按顺序追加两列和约束
    credentials.ts                              修改，固定自定义凭据命名空间，隔离展示名
    resolve.ts                                  新增，完整连接解析、能力来源合并、公开与内部身份
    discovery.ts                                新增，校验发现请求与选中型号的能力快照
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
    inference/budget.ts                         修改，准入、历史选择、工具、摘要与压缩的统一预算
    inference/driver.ts                         修改，Pi Agent Core 内部类型与实际能力隔离
    execute.ts、complete.ts                       修改，Scope、诊断及直接请求默认预算
    execute.test.ts、testing/fixture.ts           修改，未知能力、工具续轮与压缩边界
  src/platform/session-runtime/
    run.ts                                      修改，事件仅使用公开服务商名称
    invoke.ts、selection.ts                       修改，可空等级、显式选择与失效恢复
    analysis.ts                                 核对，追加调用复用原轮实际预算
  src/platform/plugin-runtime/provider.ts        修改，按新能力契约投影插件作用域
  src/api/routes/preferences.ts                 修改，宿主管理权限和发现接口
packages/
  sr-plugin-sdk/src/runtime.ts                  修改，ScriptScope.model 的可空类型和语义
  sr-sdk/src/types.ts、contracts/src/session-events.ts  核对，公开名称与实际预算字段
apps/web/src/
  host/client/model-types.ts                    修改，接入方式、配置、能力与候选类型
  host/client/sdk.ts、host/client/sdk.test.ts   核对公开投影并补充同名服务商测试
  host/stage/ModelControls.tsx                  修改，区分未加载、未知与等级失效
  host/stage/ComposerThinkingPopover.tsx        修改，服务商展示、等级选择与恢复入口
  host/pages/models/
    ModelsPage.tsx、catalog.ts、ModelMetadata.tsx 修改，单入口双标签页、名称和可选能力
    CustomModelFields.tsx、discovery.ts          新增，告知、组合输入框、防抖与取消
    ModelConnectionTest.tsx                    修改，短测预算和费用提示
    ModelsPage.module.css                       修改，表单布局
  ui/i18n/locales/management.ts、sessions.ts、errors.ts       修改，文案与错误提示
pnpm-lock.yaml                                  修改，锁定依赖树
tools/release/update-manifest.mjs、update-manifest.test.mjs  修改，兼容范围及签名输入
tests/
  fixtures/schema-v8.sql                        新增，冻结升级前基线
  fixtures/columns.json、model-server.ts         修改，最新列快照、四协议模拟服务
  fixtures/model-credentials.ts、server-flow.test.ts、native/skill-probe.mjs
                                                修改，使用固定版本的有效型号和能力断言
  custom-model-agent.test.ts                    新增，真实执行、跨连接与历史矩阵
  model-lifecycle.test.ts、product/pages.spec.ts 修改，凭据隔离、双标签页、自动发现与编辑
  session-events.test.ts、plugin-runtime.test.ts 修改，公开身份与未知能力
  stage/custom-models.spec.ts                   新增，舞台切换、等级失效与恢复
  database-migrations.test.ts、distribution.test.ts 修改，升级、失败与版本边界
  app-update.test.ts、release/restore.test.ts    修改，候选与恢复
docs/
  runtime/models-and-presets.md、product.md      修改，单入口、发现、能力与凭据
  runtime/server.md、runtime/session-runtime.md、runtime/plugins.md
                                                修改，管理接口、预算、事件和 SDK
  image-models/README.md、image-models/openrouter.md  修改，核实升级后的内置媒体目录
  release/cutover.md、recovery.md                修改，版本范围、迁移与恢复
AGENTS.md、apps/server/AGENTS.md                 核对，长期架构原则变化时同步修改
```
