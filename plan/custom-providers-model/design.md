# 自定义模型接入方案

**首期交付四种文本协议**，包括 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 和 Google Gemini。用户创建一条连接即可在现有模型选择器里使用它。协议差异由 Models 内部的适配器承接。后续增加协议无需修改 Agent、会话、预设或插件核心逻辑。

状态为设计更新，产品尚未实施。配套 [实施任务与验收矩阵](tasks.md)。下文区分已验证的依赖行为、拟实施的 SR 契约和待验收项。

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

删除的是失效的业务逻辑。数据库迁移不删除连接或改写其型号、凭据和引用。型号可用性只由当前契约决定。

## 2. 创建和编辑连接

沿用「模型管理 → 添加连接」。供应商新增固定选项「自定义」，与内置 OpenRouter 等并列。另设「接口协议」单选。内置目录加载失败也能进入自定义表单。每条连接仅含一个模型、一份独立凭据和一套模型参数。同站点第二个模型重新填写地址和 Key，轮换或删除只影响选中连接。首期不建供应商管理页、共享密钥、远端目录缓存或独立配置文件。

| 表单项 | 创建与编辑规则 |
| --- | --- |
| 连接名称 | 沿用 name，建议写明站点和用途。管理详情显示协议、型号、主机和最终请求地址 |
| 接口协议、API 根地址 | 按第 4 节给例子并预览最终 URL。保存后固定来源、协议、规范化根地址及最终请求地址。换站或换协议新建连接，手动切换引用 |
| 模型 ID | 可手填或获取列表后单选。保留大小写与协议允许的后缀。若只改变请求体可编辑。Gemini 型号是路径的一部分，改型号会改变请求地址，需新建连接 |
| API Key | 新建必填，密码框不回显。编辑留空省略字段并保留原值，新值仅替换当前连接。无单独清除操作，移除凭据沿用删除连接流程 |
| 上下文窗口、最大输出 | 建议初始填入 128000、8192 Token，均可直接修改。注明为起始建议，实际限制以站点为准。切换候选不覆盖手改值 |
| 思考能力、支持等级 | 未声明能力时仅提供 off。启用后按所选协议和格式勾选可表达的等级，支持不能关闭思考的模型。展示默认等级和预算冲突。实际等级继续由会话或本次请求选择 |
| 高级设置 | 可随时编辑同一协议内的请求格式和兼容参数。格式预设一次填入选项，微调后显示实际值。切换格式不改地址、密钥或预算 |
| 使用项目代理 | 沿用 useProxy，默认关闭。开启时发现、测试、正式推理执行同一代理策略。代理不可用时提示原因 |

创建页在获取列表与保存按钮之前展示目标站点及一次性告知，随地址变化更新。建议文案如下。

> 获取模型列表会将密钥发送到该站点。使用此连接时，第三方服务会收到密钥、模型和请求参数，以及本次请求所需的对话历史、世界资料、系统指令、摘要、工具定义和工具结果。测试连接只发送短测试内容，也可能计费。请仅连接你信任的服务。

保存即完成告知。舞台、临时推理、插件、工具续轮和压缩不再弹窗。新建草稿换来源、协议或根地址时清空输入的密钥和候选，取消旧发现。关闭时销毁草稿中的凭据。首次保存文本连接沿用空默认值填充规则，无自动改选。保存后可主动测试，成功仅代表短文本链路可用。

## 3. 数据和管理契约

### 3.1 一条记录对应一个连接

[连接表](../../apps/server/src/platform/models/store.ts) 保留现有列和索引，末尾追加一个可空的 `custom_json TEXT`。内置行必须为 SQL NULL，自定义行使用保留来源 `provider_id='sr-custom'` 且必须是有效 JSON 对象。SQLite CHECK 对两类显式判空并校验 JSON 类型。模型模块在写入和读取时按配置版本和协议严格解析。新增协议通常仅增加适配器与其配置校验，无需变表。

管理 API 通过 `custom` 传递该对象。以下是创建示例，`version` 是配置格式版本，与 SQLite 的 user_version 独立。

```json
{
  "name": "梨叙 · 日常剧情",
  "providerId": "sr-custom",
  "modelId": "vendor/model-name",
  "apiKey": "<本次输入的密钥>",
  "useProxy": false,
  "custom": {
    "version": 1,
    "apiProtocol": "openai-completions",
    "baseUrl": "https://relay.example/v1",
    "contextWindow": 128000,
    "maxTokens": 8192,
    "thinkingLevels": ["off", "low", "medium", "high"],
    "options": {
      "maxTokensField": "max_completion_tokens",
      "supportsStore": true,
      "supportsUsageInStreaming": true,
      "supportsDeveloperRole": false,
      "thinkingFormat": "openai"
    }
  }
}
```

- 连接 ID 由服务端生成。型号去首尾空白、拒绝空值和控制字符，再按协议校验。窗口、输出均为正安全整数且输出小于窗口。自定义标签仅由服务端派生为 `text-generation`。首期支持文本、流式响应和工具，不扩展图像、语音、免密本机或任意请求头。
- `apiProtocol` 标识协议。`options` 按协议使用严格白名单，版本定义固定默认值，保存时规范化。表单以 `max_completion_tokens` 和 `max_tokens` 标识两种可选请求格式，由选项组合推导。两者均为当前协议选项，只能由用户显式选择，禁止根据旧配置或上游错误切换。拒绝未知字段、跨协议字段、任意请求体、认证信息、路由和代理覆盖。能力开关由等级集合派生，避免重复存储。
- [凭据](../../apps/server/src/platform/models/credentials.ts) 继续按数据根绝对路径、连接 ID、providerId 定位。数据库、导出、持久化草稿都不写 Key。写入前完成校验，按 ID 串行修改。沿用先写凭据再保存配置的分步语义，失败后提示重读状态，可能留有未引用或已替换的凭据。删除复用引用预览、修订校验、事务清理默认与会话引用、提交后清理系统凭据及失败报告。

### 3.2 管理接口与发现

沿用 [preferences.ts](../../apps/server/src/api/routes/preferences.ts) 相对路由。管理操作用 `management(c)` 限制绑定端，保留既有 SDK 需要的安全列表和选择视图。不能直接展开新增字段后的 Config。

| 操作 | 契约 |
| --- | --- |
| GET /providers/models | 仅内置目录。自定义协议选择独立可用 |
| POST /api-model-configs | 按来源严格校验。自定义必有 custom 和 Key，内置拒绝 custom。客户端不能传标签 |
| PATCH /api-model-configs/:id | 缺省字段保留，传入 custom 时完整替换该对象并校验合并后的连接。服务端比较来源、协议、根和最终地址，全部校验通过后才写凭据。拒绝 null、空白 Key。内置之间换供应商仍需新 Key |
| GET 列表、详情、/:id/selection、/options/text | 仅管理详情提供完整可编辑配置及凭据状态。其余按现有用途投影，不暴露地址、兼容配置、内部 provider 或凭据。创建和编辑响应也用安全投影 |
| DELETE、POST /api-model-configs/:id/test | 保留引用保护和 30 秒可取消短测。复用正式解析与传输，输出至多 64 Token，不写历史 |
| POST /api-model-configs/discover | 仅管理端，返回 `{items:[{id}],truncated}`。不创建连接，不修改默认、凭据或历史 |

发现输入严格二选一。新建或刚输入替换 Key 时传 `{apiProtocol, baseUrl, apiKey, useProxy}`，仅用本次输入。编辑时使用已有凭据只传 `{configId, useProxy}`，服务端串行读取该自定义连接的固定目标和 Key，拒绝内置 ID、混合输入或覆盖目标。用户点击一次仅取一页，不追随上游提供的 URL。建议 10 秒、解压后流限长 1 MiB、最多 500 个去重候选。存在下一页或超项时提示截断，超字节限制终止解析。

表单允许搜索、单选和始终手填。候选只填型号，不推断能力。协议未提供发现、404、空列表、认证失败、限流、超时、格式错误分别提示，保留手填值。地址、协议、凭据、代理变化或关闭时取消并按草稿版本丢弃迟到结果。获取成功不能替代推理测试。

## 4. 协议适配器

[Models](../../apps/server/src/platform/models/index.ts) 组装只读的协议到适配器映射，每个适配器拥有自己的参数校验、地址构造、认证规则、能力声明、模型发现、Pi 模型构造、独立流入口和序列化校验。共享层只执行统一出站策略、事件处理和凭据生命周期。内置文本使用 1.12.0 目录，媒体由当前媒体适配器分发。

```mermaid
flowchart TD
    A[连接 ID] --> B[Models 读取完整配置]
    B --> C{来源}
    C -->|内置| D[ModelCatalog 和内置 Pi 实例]
    C -->|自定义| E[按协议选择独立适配器]
    D --> F[能力投影与文本绑定]
    E --> F
    F --> G[每次请求复核配置并读取凭据和代理]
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

Gemini 仅接收合法单段型号，可先去标准资源前缀，拒绝分隔符、点段、编码绕过及路径注入。其余协议型号放 JSON，允许 `vendor/model:variant`。发现与手填共用归一化。表单预览与出站校验依据同一构造规则，不能让模型 ID、发现结果或 SDK 改写目的地。

### 4.2 请求格式和能力

适配器先按版本和选项生成完整、确定的 Pi `model.compat` 和调用参数，再校验 `onPayload` 和实际出站 URL、头与 JSON。不能只填少量覆盖项后依赖 Pi 按 baseUrl 或型号补默认。不同主机、相同声明的请求应具有相同语义。

| 协议 | 可编辑格式与映射 | 必须固定或校验的行为 |
| --- | --- | --- |
| Chat | 默认使用 `max_completion_tokens`、`store:false`、`stream_options.include_usage:true`。选择 `max_tokens` 格式时省略后两项。允许分别调整输出字段、store 支持、流式用量和 developer 角色 | 显式给出上述四项及思考格式、effort 支持、结束原因、工具结果名、工具历史、严格模式、对话中 system 和推理回放规则。默认用 system、OpenAI 思考格式，不加路由或模板参数 |
| Responses | 采用 input 和 `max_output_tokens`，可配置 developer 角色与严格工具支持，思考映射到 reasoning.effort | `store:false`，显式启用输出上限，关闭隐式续接、额外工具与缓存键，核对 function_call 与 function_call_output 配对 |
| Messages | `max_tokens`，可选 adaptive effort 或显式思考预算，声明温度、工具流和严格工具支持 | 显式设置 forceAdaptiveThinking、supportsTemperature、supportsEagerToolInputStreaming、supportsStrictTools。关闭 message threads、备用模型和会话亲和，固定版本头与允许的 beta 特性 |
| Gemini | `generationConfig.maxOutputTokens`，可选 level 或 budget，分别映射 thinkingLevel 或 thinkingBudget | 明确设置 thinkingConfig、requiresToolCallId、supportsStrictMode。检查 systemInstruction、contents、functionCall 和 functionResponse，保持同源所需签名 |

各协议默认关闭自动缓存和跨请求会话状态，禁用按地址选择的亲和头和路由。工具、思考、采样、输出上限或指令顺序无法表达时在发出前返回 `MODEL_CAPABILITY_UNSUPPORTED`。禁止自动换协议、改参数、删工具、降级思考或重发。新增协议只需新增适配器、局部登记、管理表单选项和该协议测试。未登记或已停用的协议一律拒绝调用，不加载旧适配器。

## 5. 完整连接解析与执行

1. 将 [现有目录查询](../../apps/server/src/platform/models/catalog.ts) 收敛在内置分支。由 `resolveConnection(config)` 统一为创建、编辑、详情、选项、selection、requireText、bindText 与请求复核提供标签、模型、能力和调用入口。自定义严禁按 providerId + modelId 反查或共享缓存。Pi 的 model.id 保留规范化上游型号，内部 provider 用稳定的 `sr-custom-<连接 ID>` 区分同名历史，外部仍使用连接 ID 与 sr-custom。
2. 按 `off、minimal、low、medium、high、xhigh、max` 顺序保存非空去重子集。适配器按格式限制可选等级，至少一个非 off 等级才启用 reasoning。未选等级在 Pi thinkingLevelMap 明确置 null，已选等级显式映射并复核 Pi 返回的支持集合。请求显式等级优先，其次为同连接会话选择，再取首个可用等级。原地修改后旧选择失效要提示重新选择，不能由 Pi 自动就近替换。切换连接沿用[会话选择规则](../../apps/server/src/platform/session-runtime/selection.ts)重置等级并刷新能力。
3. 沿用 [Agent 预算](../../apps/server/src/platform/agent/inference/budget.ts)。输出取模型 maxTokens、预设 maxOutputTokens、本次显式上限的最小值，未指定的请求项不参与。输入取窗口减有效输出与预设 maxContextTokens 的较小值。预设 8192、模型 2048、请求 4096 时应发送至多 2048。压缩继续受剩余空间限制。[直接调用](../../apps/server/src/platform/agent/complete.ts) 无预设，取模型与请求较小值。底层只检查已计算的有效预算。Responses 的 Pi 下限为 16，低于此值不得向上超发。Messages 的预算式思考须在有效输出内预留正文，可用独立 `stream` 显式控制，拒绝超限或无法满足的等级。
4. 绑定只公开 BoundModel。内部保存语义快照，覆盖连接 ID、来源、型号、协议、目标、预算、等级与规范化配置。每次调用含续轮、压缩都在 `secrets.serial(id)` 中重读复核，语义变化报 `MODEL_CHANGED`。读取本次 Key 和项目代理后释放队列再联网。改名不影响执行，轮换与代理变化只影响之后的请求，在途操作不改目标。取消信号贯穿排队、解析、建连、流读取与清理。
5. [requestPi](../../apps/server/src/platform/models/providers/pi.ts) 复用流、取消、用量和错误归类。模型模块把协议载荷校验交给已选适配器，通用执行循环不分协议。保留严格 direct 对消息顺序和角色的约束，逐协议证明可逆的角色映射、工具名、调用 ID、结果和顺序等价后才接受。无法无损表达则明确拒绝，禁止切到 narrative。正常 Agent 工具往返必须成功。未上报用量显示未知，不把未知价格视为免费。
6. 在发送用的消息副本上处理跨模型历史。保留原始历史、可见文本及工具配对，同源保留必需的思考签名。跨来源不透传私有签名、加密推理块、远端响应引用或上下文句柄。无法保留必要语义时报告能力冲突。验证实际序列化结果与历史重读，不能重跑已执行的工具。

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
| 数据库 | 涉及 | v8 → v9，原表追加 custom_json |
| 架构 | 涉及 | 按连接解析、协议适配器与统一受控出站 |
| 接口 | 涉及 | 管理端 custom、模型发现及安全投影。沿用 SDK 选择与推理契约 |
| 依赖 | 涉及 | 两项 Pi 依赖同步精确锁定为 1.12.0，核对锁文件、传递 SDK、授权声明和发行包 |
| 安全 | 涉及 | 最终认证、逐次建连、代理、回显和单次发送 |
| 兼容策略 | 涉及 | 仅涉及数据库升级和发行清单支持范围。旧型号、旧配置格式和旧执行逻辑不提供兼容路径 |

- [迁移清单](../../apps/server/src/main/migrations.ts) 当前 baseline 和 current 均为 8。保持 baseline=8、application_id=`0x53525633`，current 改为 9，仅登记同步 8→9 步骤。Models 公开该步骤，只追加与新建库一致的列和约束，已有记录的 custom_json 为 SQL NULL。由统一约束拒绝保留标识冲突。不查询模型目录、不按型号转换或修补数据、不引入按库版本分流的业务逻辑。禁止迁移时改写凭据、访问外部服务、改版本或自行提交事务。无独立离线脚本。
- [统一执行器](../../apps/server/src/infra/sqlite/migrate.ts) 持锁启动时检查源库，制作并校验 `.migration-backup.sqlite`，在事务中执行步骤、写入版本并核对完整性、外键及新旧布局。新库直接建 v9，v9 重开不迁移。v7、未来版本和身份错误仍写前拒绝。布局比对不能代替对 CHECK 行为的正反例测试。
- 备份失败不执行迁移，步骤或提交前校验失败回滚到 v8 并阻止启动，保留现场与已生成的备份。修复原因后再启动。成功提交后若业务初始化失败，按[恢复说明](../../docs/recovery.md)停服并成对恢复原程序、升级前数据根，保持原绝对路径并单独核对系统凭据。迁移副本只含 SQLite，不能恢复文件和系统凭据，也不能用手改版本号降级。
- [发行清单](../../tools/release/update-manifest.mjs) 的兼容范围随之改为 `minSchema=8、maxSchema=9`，清单自身 schema 与最低应用版本不因本次变更调整。该范围描述可升级的数据库版本。验证生成、签名内容、更新候选筛选和恢复。编写迁移、执行真实环境升级和对外发布分别授权。

## 8. 计划文件树

以下为实施预估，当前仅修改两份计划文档。第 1.2 节的废弃逻辑在所属文件内删除，无需删除整个模块。文件名、表单排版和测试夹具组织可在契约内调整。推荐预算和初始高级选项为设计建议。

```text
apps/server/
  package.json                                  修改，两个 Pi 包精确固定为 1.12.0
  src/main/migrations.ts                        修改，登记 8→9
  src/platform/models/
    store.ts、index.ts                           修改，统一解析、删除跳过校验的分支、公开迁移
    migrate-v9.ts                               新增，统一迁移步骤，仅同步增列和约束
    resolve.ts                                  新增，统一完整连接解析
    catalog.ts、errors.ts                        修改，删除旧版能力补丁，统一错误归类
    providers/pi.ts、options.ts、transport.ts     修改，独立流入口、有效参数和传输接线
    providers/custom/
      index.ts、contract.ts                      新增，局部登记、配置校验和适配器契约
      chat.ts、responses.ts                      新增，两种 OpenAI 协议及各自发现
      messages.ts、gemini.ts                     新增，Messages 与 Gemini 协议及发现
      outbound.ts、sanitize.ts                   新增，建连、代理、认证、单次发送、回显防护
      protocols.test.ts、outbound.test.ts        新增，协议与传输契约验证
  src/api/routes/preferences.ts                 修改，宿主管理权限和发现接口
apps/web/src/
  host/client/model-types.ts                    修改，连接、草稿与候选类型
  host/pages/models/
    ModelsPage.tsx、catalog.ts、ModelMetadata.tsx 修改，删除保存豁免，统一校验和能力展示
    CustomModelFields.tsx、discovery.ts          新增，告知、协议表单和发现交互
    ModelsPage.module.css                       修改，表单布局
  ui/i18n/locales/management.ts、errors.ts       修改，文案与错误提示
pnpm-lock.yaml                                  修改，锁定依赖树
tools/release/update-manifest.mjs、update-manifest.test.mjs  修改，兼容范围及签名输入
tests/
  fixtures/schema-v8.sql                        新增，冻结升级前基线
  fixtures/columns.json、model-server.ts         修改，最新列快照、四协议模拟服务
  fixtures/model-credentials.ts、server-flow.test.ts、native/skill-probe.mjs
                                                修改，使用固定版本的有效型号和能力断言
  custom-model-agent.test.ts                    新增，真实执行、跨连接与历史矩阵
  model-lifecycle.test.ts、product/pages.spec.ts 修改，管理、凭据及浏览器
  database-migrations.test.ts、distribution.test.ts 修改，升级、失败与版本边界
  app-update.test.ts、release/restore.test.ts    修改，候选与恢复
docs/
  runtime/models-and-presets.md、product.md      修改，产品流程、能力与凭据
  image-models/README.md、image-models/openrouter.md  修改，核实升级后的内置媒体目录
  release/cutover.md、recovery.md                修改，版本范围、迁移与恢复
AGENTS.md、apps/server/AGENTS.md                 核对，长期架构原则变化时同步修改
```
