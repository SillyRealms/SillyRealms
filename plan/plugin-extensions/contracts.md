# 公开协议与作者契约

[架构](design.md) · [内部 TypeScript 契约与执行](capabilities.md) · [十个配置](examples.md) · [舞台和组件接口](stage.md) · [验收](tasks.md)

<a id="versions"></a>
## 版本唯一表

下表记录本次工作区协议和上一版基线。应用的对外发布另行验收。每种协议一个读取器、一种合法形状，旧版、混用和多余字段拒绝。不同协议可以有各自的版本号。

| 载体 | 基线 → 工作区 | 同步检查 |
| --- | --- | --- |
| SQLite | 8 → 9 | main/migrations.ts 的 baseline=current=9、steps=[]，发行清单 minSchema=maxSchema=9，核对桌面与 Android |
| 插件清单 | 0.1 → 0.2 | contracts/plugin 的 pluginSpec、文件夹、ZIP、GitHub、预装快照、作者工具 |
| 世界卡 | 1.0 → 1.1 | world/content/world-card-version、导入导出、远端目录、内置作品及构建断言 |
| Agent Definition 与模板格式 | 1.0 → 1.1 | 同一文档 schema、模板包装、编辑器、包内文件与用户库 document |
| Frame | 10 → 11 | Host、Frame 双向守卫，旧握手直接失败 |
| Contracts、插件 SDK | 各 0.1.0 → 0.2.0 | 包导出、运行时守卫、工作区依赖、类型断言和消费项目 |
| 舞台 SDK | 0.2.0 → 0.3.0 | 编译器允许的导出、组件、命令和宿主客户端 |
| HTTP、初装待办 | 保留 /api/v1、initialization.json schemaVersion 1 | 请求与响应一次切换，待办 pending.plugins、pending.worlds 仍为 ID 数组 |
| bootstrap/index.json | schemaVersion 1 → 2 | 构建与运行时共用 resourceIndex，严格仅接受 schemaVersion、template、themes、worlds、preinstalledPlugins。旧 plugins 即使为空也拒绝 |

版本只在所有者处定义，构建脚本复用公开常量或经同一校验器验证。不得单独在构建脚本继续接受旧版本。若落地前已有其他布局占用目标编号，必须同时调整目标与所有检查点，不发布同号异构协议。作品 release.version、插件 version 和应用发行号独立。正式预装插件的版本、提交和归档摘要见[发行清单](../../distribution/manifest.json)。

<a id="manifest"></a>
## 1. 插件作者如何声明

插件清单的 `runtime` 指定脚本入口和能力。同一包的清单与 QuickJS 入口如下。

```json
{
  "specVersion": "0.2",
  "id": "alice/notes",
  "name": "随行笔记",
  "version": "1.0.0",
  "agents": [
    { "id": "example", "path": "agents/example.json", "install": true },
    { "id": "summary", "path": "agents/summary.json", "install": false }
  ],
  "runtime": {
    "entry": "quickjs",
    "path": "runtime/main.js",
    "variables": ["title"],
    "dynamicContext": true,
    "tools": [
      {
        "name": "lookup",
        "title": "查阅笔记",
        "description": "按标题读取一条笔记",
        "arguments": { "title": "string" }
      }
    ],
    "hooks": ["run.completed"]
  }
}
```

```js
({
  variables() {
    return { title: '渡口' }
  },
  dynamicContext() {
    return [{ key: 'weather', title: '天气', content: '渡口起雾了。', retention: 'temporary' }]
  },
  tools: {
    lookup({ title }) {
      return { text: title === '渡口' ? '末班船在日落时出发。' : '未找到笔记。' }
    }
  },
  hooks: {
    async 'run.completed'({ runId }, ctx) {
      await ctx.events.emit({ event: 'notes.ready', data: { runId } })
    }
  }
})
```

| 清单声明 | 脚本导出 | 校验与调用 |
| --- | --- | --- |
| `variables` 非空名称数组 | `variables(scope, ctx)` | 返回 JSON 对象，仅含已声明键，未读取的键允许缺失，实际必需值由 Worker 校验 |
| `dynamicContext: true` | `dynamicContext(scope, ctx)` | 返回贡献数组，允许为空，保留 key、title、detail、content、retention 和 dedup |
| `tools` 非空声明数组 | `tools[name](args, scope, ctx)` | 名称逐一对应，沿用参数、结果、引用和调用约束 |
| `hooks` 非空事件数组 | `hooks[event](input, ctx)` | 只订阅已实现的事件，返回值不进入模型输入 |

- 未提供的能力省略。运行时能力的布尔声明只接受 `true`。拒绝空运行时、空能力数组、重复声明、缺失或多余导出、非函数实现、未知字段、旧结构及混用。预检只提取签名，不调用业务方法。安装或升级预检失败不替换有效实例。
- 顶层使用静态 `ui`、`settings` 和 `agents` 声明，技能按目录发现。静态包省略 `runtime`，不启动 QuickJS。每份 Agent 定义独立配置所需能力。
- 保留脚本沙箱、严格宿主参数检查、超时与取消。变量与动态上下文阶段的 PluginData 只读。工具正式任务可写、临时任务只读。Hook 按阶段授予数据和事件端口，受限追加推理只向完成回调开放。同步返回、异步完成、超时和取消后相应端口失效。

<a id="package-agents"></a>
### 包内 Agent 与安装

顶层 `agents?: { id: string, path: string, install?: boolean }[]` 声明插件提供的 Agent。没有定义时省略该字段。示例中启用后两份都能随包调用，仅 `example` 写入用户库。纯 Agent 配置包无需脚本。

| 字段 | 规则 |
| --- | --- |
| `id` | 包内唯一的非空局部 ID，不含 `#`，必须与文件内的 `id` 一致 |
| `path` | 指向 `agents/` 下的 JSON 文件，沿用相对路径及文件边界检查 |
| `install` | 可选布尔值，默认 `false`。仅 `true` 表示额外安装到 `agent_definitions`，不决定调用权限 |

预检校验所有条目的文件和[定义格式](#agent-definition)，包括不安装的条目。拒绝空 agents 数组、重复 ID、文件缺失、越界、ID 不符、非法类型、`visibility` 等未知字段、旧顶层 `agent` 和新旧混用。任一项无效则整包预检失败。定义可以引用其他插件的能力，执行时按当前环境判断是否可用。

**保留一个字符串 `agentId`**

| 使用场景 | 示例 | 唯一读取位置 |
| --- | --- | --- |
| 输入框选择标准叙事或用户自建 Agent | `narrative` 或已有用户 ID | `agent_definitions.id` 对应行 |
| 输入框选择插件安装的叙事 Agent | `plugin:alice/notes#example` | `agent_definitions` 中可编辑的安装副本 |
| 调用某个包内定义 | `alice/notes#summary` 或 `alice/notes#example` | 有效插件 `alice/notes` 中对应局部 ID 的文件定义 |

- 新库沿用现有 ID 命名规则。完整匹配 `<pluginId>#<id>` 的字符串保留给包内引用，用户库不生成该形态。`plugin:<pluginId>#<id>` 明确指向库中记录。先按格式定位，禁止从一个来源查不到再试另一个。包内文件不携带全局前缀，执行记录、事件与观测使用解析后的完整 `agentId`。
- 输入框、会话默认值和用户编辑器只列出库中定义。包内 ID 可在已有支持指定 Agent 的调用入口使用，不改变会话选择，不为脚本开放新的调用权限。定义来源与能力来源分别解析。读包内定义不自动启用该插件的全部能力。
- 选择不存在的 Agent 或已停用插件的包内定义时执行失败。停用、卸载不删除已安装副本。读取副本仍按其自身能力引用和模板依赖执行。

**安装与更新**

1. 安装确认按清单顺序列出所有 `install: true` 的新增和覆盖项，展示名称、目标 ID、引用数及覆盖影响。无待写入项时不显示安装定义提示。
2. 逐项核对来源、修订和引用数，沿用现有数据库事务提交安装记录及待安装定义。预装保留冲突保护。检查或升级失败不保存检查结果，不增加跨文件系统与数据库的恢复机制。
3. 同 ID 再安装会覆盖用户修改。改为 `false`、省略 `install` 或移除声明均不更新、不删除已有副本。重启、启停、重试不补写。删除库中副本不影响按包调用。

### 脚本形状与暴露数据

```ts
type ScriptScope = Readonly<{
  providerType: 'plugin', providerId: string
  executionId: string, mode: 'run' | 'execute', input: string
  target?: { threadId: string, throughEntryId: string | null }
  definition: { id: string, name: string }
  model: { id: string, contextWindow: number, maxTokens: number, reasoning: boolean }
}>
type ScriptResult = { text: string, data?: JsonObject, summary?: string,
  references?: readonly { refId: string }[] }
type PluginEntry = {
  variables?: (scope: ScriptScope, ctx: VariablesCtx) => Maybe<JsonObject>
  dynamicContext?: (scope: ScriptScope, ctx: DynamicContextCtx) => Maybe<readonly Contribution[]>
  tools?: Record<string, (args: JsonObject, scope: ScriptScope, ctx: ToolCtx) => Maybe<ScriptResult>>
  hooks?: LifecycleHooks
}
```

Maybe、Contribution 的字段与[内部数据形状](capabilities.md)一致。作者从插件 SDK 获取类型，无服务端内部导入。删除 PluginProvider、ProviderCtx 及旧导出。复用共享 BaseCtx、PluginHistory、RunDataReader、RunDataAPI、PluginDataAPI、ScriptSignal 和细分事件输入。变量名唯一且符合现有标识符限制，JSON 守卫拒绝危险键。工具声明使用现有 name、title、description、arguments，参数类型 string、number 或 boolean，精确匹配键及类型。插件结果只能声明本插件的 refId，宿主补足 ProviderRef。静态 UI 仍由 ui.components、slots、messageRules 声明，settings 使用已有设置入口，技能不写进 runtime。

<a id="agent-definition"></a>
## 2. 统一的 Agent Definition

```ts
type AgentDefinition = {
  specVersion: '1.1'
  id: string
  name: string
  instructions: { id: string, content: string, name?: string, enabled?: boolean }[]
  context: { maxContextTokens: number, maxOutputTokens: number, summaryPrompt?: string }
  useWorld: boolean
  plugins: string[]
}
```

useWorld 和 plugins 均必填。useWorld 严格为布尔值。plugins 只接受按 `pluginIdPattern` 校验的完整 publisher/name 字符串，按原顺序保存，禁止重复、特殊值 "all"、通配和对象条目。指令 ID 唯一，预算为正整数。拒绝缺字段、类型标记、providerType、providerId、旧 plugins 对象、顶层 dynamicContext、tools、skills、variables、providers、hooks、安装选项或模型配置。不接受新旧并存。清单 runtime 的分项声明仍有效。

useWorld 只决定本次是否提供世界变量、常驻资料、关键词贡献和可用的资料工具。plugins 中全局启用的包按顺序提供全部已开启的推理能力。两类变量按模板依赖求值。安装、启用、调用一个包内定义、在模板里引用变量均不改变依赖列表。标准叙事模板固定初始值 `useWorld:true, plugins:[]`。

变量引用见[模板契约](capabilities.md#templates)。世界变量使用 `world`，插件变量使用 `variables['alice/notes']`。删除旧模板根。两种来源均能为同一指令或材料提供值，不会自动附加正文。声明、选中、被关闭、无候选和失败的精确定义见[执行契约](capabilities.md)。

清单示例中 `agents/example.json` 与 `agents/summary.json` 分别为以下两份完整文件。

```json
{
  "specVersion": "1.1",
  "id": "example",
  "name": "随行笔记",
  "instructions": [
    { "id": "intro", "content": "<%- variables['alice/notes'].title %>" }
  ],
  "context": { "maxContextTokens": 32768, "maxOutputTokens": 4096 },
  "useWorld": false,
  "plugins": ["alice/notes"]
}
```

第二个文件 `agents/summary.json` 定义独立任务。

```json
{
  "specVersion": "1.1",
  "id": "summary",
  "name": "笔记摘要",
  "instructions": [{ "id": "summarize", "content": "概括输入中的时间、地点和待办事项。" }],
  "context": { "maxContextTokens": 8192, "maxOutputTokens": 512 },
  "useWorld": false,
  "plugins": []
}
```

### 编辑器、保存与解析

保留 `/api/v1/agent-definitions` 的列表、详情、创建、复制、更新、恢复、删除、模板、导入导出及引用检查。移除旧 /agent-definitions/extensions。编辑器展示「使用世界能力」开关及有序插件列表，支持手动添加、移除和排序。系统定义同样可以手动编辑插件列表，删除插件来源锁，保留系统预设本身的防删除和主动恢复规则。插件列表从 GET /plugins 的已校验元数据选择，显示停用和缺失项。只读展示包能力及变量提示。世界变量提示复用 World 导出的静态说明，不增加内置能力选择接口。不可按安装、启停、打开、另存或导出自动增删依赖。预设没有单项能力开关。空列表保持为空。

导入和安装可保留当前未安装的依赖，执行时严格按[依赖处理表](capabilities.md#dependencies)检查。作者在启用的指令里直接引用未列入的插件时，定义校验报告具体节点，编辑器允许保留未保存草稿。世界资料可由多份定义共用，导入卡片只验证语法，执行时仅对本次可达的正文检查依赖。

服务端沿用 document 不含 id 的存储方式。模板包装沿用不含 name、带 id 和 version 的结构，正文只含 specVersion、instructions、context、useWorld 和 plugins。加载标准项时添加名称“标准叙事”。系统模板外层 id=narrative-template、独立 version，加载时只生成库中 narrative 的初始正文，不在普通读取时补能力。恢复标准定义需用户明确操作。定义解析返回完整 agentId、来源和修订。包内定义按被租用包的修订，用户定义按库行 revision。输入框独立选择库中 Agent 和模型，叙事预设仅作界面名称。正式调用指定包内 ID 不改变已保存的输入框选择。文件局部 ID 保持原样，写历史和事件使用解析后的完整 ID。

### 调用方式

```js
// 输入框在发送前固定本次选择
const agentId = session.effectiveAgentId
if (!agentId) throw Error('AGENT_REQUIRED')
await agent.run({agentId,threadId:'main',input:'我走进酒馆。'})
// 使用库中可编辑副本
await agent.run({ agentId: 'plugin:alice/notes#example', input: '继续' })
await agent.execute({agentId:'sillyrealms/action-suggestions#suggestions',threadId:'main',input:'生成三个行动建议。'})
// 以下为未来安装对应插件后的协议示例
await agent.execute({agentId:'sillyrealms/state#update',threadId:'main',input:'根据最近剧情更新状态。'})
await agent.run({agentId:'sillyrealms/chat#character-chat',threadId:'chat-alice',input:'你昨天去了哪里？'})
```

- run 与 execute 均要求非空且无首尾空白的 agentId。SDK 类型、Frame、Host、HTTP、Session Runtime 和测试入口共同校验。省略、null 或空串按 INVALID_REQUEST 拒绝，早于取得 Thread 写凭证、通知和模型请求。未知、失效或禁用包内 ID 不回退。runtimeConfig.agentId 仅记录用户选择，effectiveAgentId 可为 null。调用期间切换选择不改变已捕获 ID，不由服务端代填。
- 请求严格拒绝 `useWorld`、`plugins`、`providers`、`variables`、`dynamicContext`、`tools`、`skills`、`hooks`、指令、预算、内联定义及其他配置覆盖，即使为空数组也拒绝。不得通过嵌套参数覆盖定义预算，例如 `run` 和 `execute` 均拒绝 `options.maxOutputTokens`。模型选择仍独立于 Agent 定义。Host、Frame、SDK 和服务端遵循同一契约。
- `complete` 仍直接处理字面消息，不读取 Agent 配置或绑定扩展。正式完成 Hook 仍只能使用原有受限追加推理，不获得任意 Agent 调用权限。

```ts
type InvokeOptions = { thinkingLevel?: ThinkingLevel, temperature?: number }
type Request = {
  input: string, threadId?: string, modelConfigId?: string
  timeoutMs?: number, options?: InvokeOptions
}
type Formal = Request & { agentId: string }
type Temporary = Request & { agentId: string }
```

`POST /api/v1/sessions/:id/threads/:threadId/runs` 的 Thread 由路径固定，SDK 省略时按现有 main；目标冲突拒绝。`POST /api/v1/agent/execute` 和 `/api/v1/agent/complete` 可由宿主带入 sessionId，组件不得自选其他存档。无会话不接受 threadId。SDK 保持 controls 的 signal、timeoutMs、onEvent 和正式 onAccepted。仅允许与定义无关的生成选项。不得将其他字段藏在 options 中。模型凭据仍在每次模型请求时按连接读取。

## 3. 管理与安装

<a id="management"></a>
### 插件主页与开关

现有插件详情增加「插件能力」标签页，顺序为「插件管理」「插件能力」「插件设置」。默认仍显示管理页。只有声明设置组件且可以加载时才显示作者设置页。宽屏、窄屏使用同一分工。

**插件管理**保留插件标识、版本、来源、介绍、实际启停或加载状态、整包启停开关及已有更新、卸载操作。总开关只出现一次。能力标签、工具清单、Hook 范围说明、包内 Agent 信息移到「插件能力」。

**插件能力**第一行使用现有标签样式按类别列出该插件实际提供的能力。变量、动态上下文、工具、技能、生命周期事件、舞台组件、消息规则、Agent 配置、设置页各类最多一个标签。标签只描述声明，关闭某项后仍能看到其标签及开关。下方依次展示实际存在的 Agent 能力，左侧为名称和必要说明，右侧为该项全局开关。没有声明的类别不显示。静态内容只做说明，不额外增加 Agent 开关。多份定义共用一个「Agent 配置」标签，下方列出名称和包内 Agent ID。`install` 由清单指定，页面不提供对应开关。

| 能力 | 开关粒度 | 关闭后的行为 |
| --- | --- | --- |
| 模板变量 | 一个开关，列出该插件声明的所有变量名 | 不调用该插件的变量方法 |
| 动态上下文 | 一个开关 | 不请求新增贡献，不删除历史内容 |
| 工具 | 每个工具一项，使用本地化标题、原名和描述 | 不向模型声明，不调用 |
| 技能 | 每个技能一项，展示名称和摘要 | 从工具目录剔除，助手不能访问该技能的文件或脚本 |
| 生命周期事件 | 每个已订阅事件一项，保留删除事件的全局范围说明 | 不派发对应事件，不影响其他订阅 |

例如同时声明两项工具和一项事件时，首行展示「工具」「生命周期事件」两个标签，下方展示三个开关。变量与动态上下文保留独立开关，均不归入 Hook。静态包和纯技能插件同样从宿主已校验的目录取得明细，不依赖脚本清单是否存在，不执行插件方法。

**全局配置**　安装记录、总开关和定义依赖分别管理。首次安装、离线预装和卸载后重装一律 enabled=false，包括行动建议。`PluginSource = 'local' | 'github'`，ZIP 本地安装为 local，远端及已锁定的 GitHub 预装为 github。预装无第三种来源或管理标志。删除 native 与内置包入口、ID 保留表、覆盖保护、强制启用、锁图标与卸载限制。所有安装均可手动启停、正常覆盖及卸载。保留来源核验、用户确认、安装修订和删除私有数据时的在用检查。管理与舞台中插件沿用 github 先于 local、组内完整 ID 升序，不再有特殊排序权重，执行顺序仍由定义决定。安装时仍校验脚本签名和静态元数据，并按 install 指令提交用户副本。预检沙箱随检查结束释放，未启用不创建可调用实例、不挂 UI 或设置页、不订阅事件、不开放包内 ID。插件详情仍可查看声明及停用原因。

首次分项偏好默认开启，总开关关闭时显示为不可操作。用户明确启用并成功加载后才可获得实例。启用或重试失败显示真实加载状态，不产生半有效回调。停用立即阻止新获取并撤销舞台绑定。重启、直接覆盖安装或升级保留已有总开关和仍存在的同名分项偏好。新增分项默认开启，移除时清理对应键，卸载后重装重置偏好。私有数据遵循原卸载选项。正在执行的任务及其后续回调使用已取快照。删除通知按删除提交点取有效订阅。启停和升级不改写用户定义依赖，用户确认覆盖安装副本时仍写入包内原文。

**管理接口**沿用 `GET /api/v1/plugins` 返回已安装信息，并提供已校验的能力清单与分项开关。整包继续使用原 `/enabled` 接口。分项更新使用 `PATCH /api/v1/plugins/:publisher/:name/capabilities`，每次只改一项。以下示例关闭笔记查询工具。

```json
{ "installationRevision": "2d29af97-ee7b-4ad3-9e7c-cf99840d2deb", "kind": "tools", "name": "lookup", "enabled": false }
```

`kind` 为 `variables` 或 `dynamicContext` 时不带 `name`，为 `tools`、`skills`、`hooks` 时必须精确匹配当前声明。服务端校验目标和并发安装修订，拒绝未知项、失效目标和组件绑定请求。宿主只在「插件管理」修改整包启停，只在「插件能力」修改分项开关。两类接口均不向脚本、Frame 或舞台 SDK 开放。更新成功按服务端结果刷新当前页，失败恢复原值。

### 更新检查与升级

- 删除「检查未完成」及检查结果行、状态标签、上次检查时间和对应三语文案。启动检查失败安静结束，不保留失败标记、错误原因或检查结果。管理页刷新、切换标签和重启都不会重新显示历史结果。
- 已安装版本、来源仓库和提交仍属安装信息。仅在当前进程发现经过核验且可升级的版本时保留升级所需的临时候选，提供原有升级操作。不展示「已是最新」、不兼容、异常或失败等检查状态。不持久化检查结果或时间，启动时不从安装记录恢复旧候选。保留检查并发、限流、取消和来源校验。
- 手动升级失败只在当前操作中反馈，不保存失败结果。预检失败不替换已安装实例、不改开关。成功时写入新的安装事实并清除已消费候选。实际插件加载失败仍按原逻辑显示和重试，与版本检查失败分开处理。

分项请求的 installationRevision 为插件详情提供的当前不透明安装修订，两种来源都必有该字段。单项更新在事务中只修改对应关闭键，键为 `{kind}` 或 `{kind,name}`，按键去重；enabled 和 installationRevision 不入关闭数组。同键并发以最后成功提交为准，过期安装返回冲突并刷新。正在加载的失败包只显示可核验信息，不能凭猜测生成开关。插件管理和能力页面都不展示 World。

移除 `GET /plugins/:publisher/:name/update`，`GET /plugins/updates` 的 SSE 通知只反映当前可操作候选及其清除。刷新列表不重新触发远端检查。预装、手工安装和升级共用包校验与批量定义校验。保留 GitHub 仓库身份、提交、摘要和来源验证。应用自身更新流程不随插件检查调整。

### 管理接口形状

```ts
type CapabilityKey = {kind:'variables'|'dynamicContext'} |
  {kind:'tools'|'skills'|'hooks',name:string}
type CapabilityPatch = CapabilityKey & {installationRevision:string,enabled:boolean}
type Switch = CapabilityKey & {enabled:boolean}
type AgentChange = {agentId:string,name:string,revision:number|null,references:number}
type DefinitionSummary = {id:string,agentId:string,name:string,install:boolean}
type PluginFields = {
  source:'local'|'github', installationRevision:string, enabled:boolean,
  agents:DefinitionSummary[], capabilities:Switch[], variables:string[], dynamicContext:boolean,
  tools:ToolDeclaration[], skills:SkillDescription[], hooks:string[]
}
```

列表及详情从同一已验目录派生，SkillDescription 沿用 name、description、disableModelInvocation、revision。加载失败项保留可核验安装事实和错误，不虚构能力。安装预览用 agentChanges 代替单个 preset 和 hasPreset，安装票据绑定整个批次。定义列表和详情移除 requiredProviders，选择来自定义自身。完整管理、定义、执行和配套请求见[其他接口实例](examples.md#http-more)。

<a id="opening-schema"></a>
## 世界卡 1.1 与开局

```ts
type StateDefinition = {
  id:string, type:'string'|'number'|'boolean'|'json', value:Json,
  description:string, rules?:Record<string,string>, min?:number, max?:number
}
type StateSchema = Partial<Record<'global'|'session'|'run',StateDefinition[]>>
type Opening = {
  id:string, name:string, content:string, userCharacterIds?:string[],
  presentation?:Presentation, state?:{run:Record<string,Json>}
}
```

- data.state 可省略。每域 id 唯一。value 必填且符合类型。沿用 [state-validation](../../apps/server/src/world/state/schema/definition.ts) 的安全键、有限数字、数值闭区间、JSON 深度、非空 description 与规则路径检查。rules 仍是说明文字，校验形状和路径，不解释为可执行规则。沿用现有姓名占位符检查。
- opening 的 id、name、content、角色限制与展示规则保持不变。state 存在时只允许 run 对象。键必须是 data.state.run 的完整根 ID，值直接是新 value。只覆盖该字段整体，JSON 对象和数组不深合并。禁止路径、声明数组、其他域、未知或危险键、类型转换和越界。空覆盖等于没有覆盖，无定义时非空覆盖非法。按自有属性存在性取值，保留 0、false、空字符串和合法 JSON null。
- [openingSchema](../../apps/server/src/world/content/validation.ts) 先检查原始键，再做严格结构与引用校验。World State 提供独立函数，按定义遍历，取覆盖或默认值，复用 validateStateValue 校验并深拷贝。导入、替换、发行预检对每个开局检查，建档复验所选开局，不修改定义，导出保留作者的稀疏覆盖。卡错误指向 `$.data.openings[i].state.run.<id>`，按原 INVALID_WORLD_CARD 规则反馈。客户端不能在建档请求自带覆盖。见[完整卡片](examples.md#opening-example)与[事务](design.md#opening)。

<a id="session-api"></a>
## 会话、舞台和线程 HTTP 契约

以下为完整业务报文。路径显式写出 /api/v1。省略通用连接头，沿用已有认证、管理端限制和会话访问检查。有 JSON 体用 Content-Type application/json，无体 GET 不传请求体。除标明状态外，成功为 200。响应按 [response.ts](../../apps/server/src/api/response.ts) 统一封装。success 表示调用成功，data 为结果，errorCode 成功时 null，errorMessage 成功时空串。失败时 data 为 null，错误码提供程序判断，消息用于定位。示例使用短 ID 和毫秒时间，生产 ID 仍按原入口生成。字段说明按同名字段复用。

### 配置只存一份

```ts
type AgentConfig = Readonly<{
  agentId:string, apiModelConfigId:string|null, thinkingLevel:ThinkingLevel|null
}>
type RuntimeConfig = AgentConfig & Readonly<{
  fontSize:number, observationEnabled:boolean, storyAfterExpanded:boolean,
  storyRunAsideExpanded:boolean, ui:Selection
}>
type SessionInfo = {sessionId:string,title:string|null,runtimeConfig:RuntimeConfig,
  effectiveAgentId:string|null}
type SessionDetail = SessionInfo & {world:WorldDisplay|null}
type NewSave = {
  worldId:string, expectedRevision:number, userCharacterId:string, openingId:string,
  title?:string|null, runtimeConfig?:Partial<AgentConfig> & {fontSize?:number}
}
```

[Selection 和 WorldDisplay](stage.md#identity) 按其唯一形状解析。Sessions.create 显式创建全部默认字段，decode 严格验证新结构，不拆分或补救旧 JSON。内部 Session 行仍有 id、createdAt、updatedAt。Host 收完整 RuntimeConfig。Session Runtime 从同一配置白名单提取 AgentConfig 给执行目标及插件 BaseCtx，agentId 仅表示会话选择，实际调用以必填请求 ID 为准。模型端只取模型相关字段。字体、观测、展开与 ui 不进入 Agent、脚本、模型或历史。观测由 Host 独立控制采集。Frame 和组件只取[舞台投影](stage.md#enter-flow)。

### 无会话介绍页加载

```http
GET /api/v1/worlds/inn-local/ui/component-sources?expectedRevision=42&id=Intro

HTTP/1.1 200 OK
{
  "success":true,
  "data":[{
    "id":"Intro",
    "path":"components/Intro.tsx",
    "files":{"components/Intro.tsx":"export default function Intro(){return <div>渡口客栈</div>}"}
  }],
  "errorCode":null,"errorMessage":""
}
```

仅供 Host。路径传世界安装 ID，expectedRevision 必须是世界详情返回的正整数修订且只传一次。每个 id 指向同包局部组件 ID，可重复参数请求多个入口，至少一个。data 按请求顺序返回，id 标识入口，path 是去掉资源协议前缀的包内路径，files 按包内路径映射到源码，包含入口、所需同包依赖及实际使用的依赖包。缺失修订或格式错误返回 400。读取前后核对目标，修订失效返回 409 WORLD_CONFLICT，Host 重新读取世界详情。无会话绑定令牌，不创建存档。会话组件另走[舞台接口](stage.md#identity)。

### 建档和读取详情

```http
POST /api/v1/world-sessions
Content-Type: application/json

{
  "worldId": "inn-local", "expectedRevision": 42, "userCharacterId": "player", "openingId": "poor",
  "title": "渡口",
  "runtimeConfig": {"agentId":"narrative","apiModelConfigId":null,"thinkingLevel":null,"fontSize":16}
}

HTTP/1.1 201 Created
{"success":true,"data":{"sessionId":"s1"},"errorCode":null,"errorMessage":""}
```

worldId 为安装 ID，expectedRevision 为世界详情 revision 正整数，在事务内复核，过期返回 409 WORLD_CONFLICT。userCharacterId 是可选玩家 ID，openingId 是允许该玩家的开局 ID，非法分别返回 INVALID_USER_CHARACTER、INVALID_OPENING。title 缺省取开局名，显式 null 无标题。可选 runtimeConfig 只接受示例四个键。未传 agentId 取默认库定义，省略模型沿用建档默认策略，显式 null 表示未选。无模型时 thinkingLevel 为 null。返回新 sessionId，实际开局值见[建档演算](examples.md#opening-example)。

```http
GET /api/v1/sessions/s1

HTTP/1.1 200 OK
{
  "success": true,
  "data": {
    "sessionId": "s1", "title": "渡口", "effectiveAgentId": "narrative",
    "runtimeConfig": {
      "agentId": "narrative", "apiModelConfigId": null, "thinkingLevel": null, "fontSize": 16,
      "observationEnabled": false, "storyAfterExpanded": true, "storyRunAsideExpanded": false,
      "ui": {"slots":[],"messageRules":[],"messageRuleOrder":[]}
    },
    "world": {
      "id": "inn-local", "revision": 42, "name": "渡口客栈", "userCharacterId": "player", "openingId": "poor",
      "characters": [{"id":"player","name":"小舟"}], "resources": []
    }
  },
  "errorCode": null, "errorMessage": ""
}
```

| 字段 | 读写含义 |
| --- | --- |
| sessionId、title、effectiveAgentId | 路径目标、可空标题、校验库中选择得到的有效 ID。缺失时有效 ID 为 null，原选择保留 |
| runtimeConfig.agentId、apiModelConfigId、thinkingLevel | 库中选择、可空模型引用、可空思考等级。等级沿用 off/minimal/low/medium/high/xhigh/max，按模型校验 |
| fontSize、observationEnabled | 13–21 整数，默认 16。观测初始偏好默认 false，仅 Host 获取 |
| storyAfterExpanded、storyRunAsideExpanded | 叙事附属区与轮次伴随栏的手动展开偏好，默认 true、false |
| ui.slots、messageRules、messageRuleOrder | 分别为挂载项开关例外、规则开关例外、显式规则顺序。三者默认空，均不存组件源码或完整目录 |
| world | 无绑定为 null。有绑定时 id 对应安装，revision 为读取修订，name 为展示名，可选 cover 为封面，另含两个建档 ID。characters 仅给 id、name、可选 avatar。resources 按现有 WorldView 给 type、items 及各项 id、asset、可选 characterIds 和 metadata。缺数组给 []。不返回资料正文、状态、UI 声明、样式或线程 |

### 目录、组件与事件

[舞台契约](stage.md#identity)逐字段定义 `GET /sessions/:id/ui` 和 `POST /sessions/:id/ui/components` 的完整报文。两个入口均仅供 Host，移除旧 POST prepare、enter 和 providers/components。本方案所有 GET 查询只读，包括订阅，不补模型、不改偏好、不更新活动时间、不修复安装。会话详情与两种 PATCH 回执包含 Host 偏好，路由均执行 management(c) 与访问检查，组件经绑定桥读取受限投影。Session 存在与授权须独立核对，不为订阅创建执行目标或读取 main。

```http
GET /api/v1/sessions/s1/events
Accept: text/event-stream

HTTP/1.1 200 OK
Content-Type: text/event-stream

: connected

event: session.event
data: {"provider":null,"event":"run.created","data":{"sessionId":"s1","threadId":"main","runId":"r2","agentId":"narrative","timestamp":2000,"provider":null,"model":null,"tipEntryId":"e2","messages":[{"id":"e2","role":"user","content":"进门","timestamp":2000,"status":"complete"}]}}

event: plugins.changed
data: {}

event: session.event
data: {"provider":null,"event":"session.configuration.updated","data":{"sessionId":"s1"}}

event: world.changed
data: {"sessionId":"s1"}
```

connected 为连接注释。session.event 按[事件契约](#events)解码。外层 provider 是来源或平台 null，event 是业务事件名，data 是负载。内层 provider、model 为可空模型供应商及模型名，runId 为新轮，agentId 为实际受理定义，timestamp 为发生时间，tipEntryId 为已提交末条 ID。messages 是本轮用户消息，字段见下。配置变化只带目标 sessionId。plugins.changed 是既有全局目录失效提示，world.changed 是新增的当前存档世界展示与目录失效提示，二者和 trace.changed 一样只发给管理连接，不作为插件事件。沿用断开与删除行为，无历史重放承诺。

### Thread 与展示历史

```http
GET /api/v1/sessions/s1/threads?limit=5

HTTP/1.1 200 OK
{
  "success": true, "data": {"items":[{"id":"chat-alice"},{"id":"main"}],"nextCursor":null}, "errorCode": null,
  "errorMessage": ""
}
```

```http
GET /api/v1/sessions/s1/threads/chat-alice

HTTP/1.1 200 OK
{"success":true,"data":{"id":"chat-alice"},"errorCode":null,"errorMessage":""}
```

沿用 ThreadRef，id 为当前会话内的线程 ID。列表按创建时间、ID 倒序，items 为本页引用，详情只验证并返回指定引用，不为其读取历史和活动轮。两个分页 GET 均接受正整数 limit（默认 5）和不透明 cursor，缺省首屏，nextCursor 为下页输入或 null，越目标游标拒绝。主叙事直接读以下页面，跳过列表与详情。

```http
GET /api/v1/sessions/s1/threads/main/runs?limit=5

HTTP/1.1 200 OK
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "r2", "threadId": "main", "agentId": "narrative", "createdAt": 2000, "finishedAt": null,
        "status": "running", "stopReason": null,
        "messages": [
          {"id":"e2","role":"user","content":"进门","timestamp":2000,"status":"complete"},
          {"id":"e3","role":"assistant","content":"请","timestamp":2010,"status":"streaming"}
        ],
        "tools": [],
        "usage": {
          "inputTokens": 0, "outputTokens": 0, "cacheReadTokens": 0, "cacheWriteTokens": 0, "totalTokens": 0,
          "complete": true
        }
      },
      {
        "id": "r1", "threadId": "main", "agentId": "narrative", "createdAt": 1000, "finishedAt": 1000,
        "status": "completed", "stopReason": null,
        "messages": [{"id":"e1","role":"assistant","content":"你身无分文。","timestamp":1000,"status":"complete"}],
        "tools": [],
        "usage": {
          "inputTokens": 0, "outputTokens": 0, "cacheReadTokens": 0, "cacheWriteTokens": 0, "totalTokens": 0,
          "complete": true
        }
      }
    ],
    "nextCursor": null, "hasMore": false, "tipEntryId": "e3", "activeRunId": "r2"
  },
  "errorCode": null, "errorMessage": ""
}
```

| RunPage / RunView 字段 | 语义 |
| --- | --- |
| items、nextCursor、hasMore | 轮按 seq 倒序，hasMore 表示有下页。首屏 items[0]?.id 给出最新轮，旧页不提供新的最新轮 |
| tipEntryId、activeRunId | 当前线程末条记录与正在运行或停止中的轮 ID，均可空。活动状态从对应 RunView.status 取得 |
| id、threadId、agentId、createdAt、finishedAt | 轮 ID、所属线程、受理时定义、创建与结束毫秒时间。未结束的 finishedAt 为 null |
| status、stopReason | running、stopping、completed、stopped。仅 stopped 有停止原因 |
| messages | 按原顺序的展示消息，id 是 Entry ID，role 为 user 或 assistant，content 为正文，timestamp 为毫秒时间，status 为 complete、streaming 或 partial，助手可含 reasoning_content |
| tools、budgetFailure | 原 ToolView 列表和可选预算失败详情。保留 [session-events.ts](../../packages/contracts/src/session-events.ts) 的字段，不把参数、结果正文或 RunData 拼入页面 |
| usage | inputTokens、outputTokens、cacheReadTokens、cacheWriteTokens、totalTokens 分别是输入、输出、读缓存、写缓存和合计，complete 表示用量完整性，与生成终态分开 |

空线程返回 items=[]、nextCursor=null、hasMore=false、tipEntryId=null、activeRunId=null。保留单轮 GET 及按需详情。无须另发 latest、active 或 main 查询。

<a id="patch"></a>
### 修改配置与条件补模型

保留 PATCH 的单操作请求与条件键，响应数据统一用 SessionInfo，避免重新查询世界和线程。标题和配置在最新记录上局部修改，禁止客户端传整份 runtimeConfig。UI 目标与排序校验见[偏好算法](stage.md#sparse)。

```http
PATCH /api/v1/sessions/s1
Content-Type: application/json

{"onlyIfModelUnset":true}

HTTP/1.1 200 OK
{
  "success": true,
  "data": {
    "sessionId": "s1", "title": "渡口", "effectiveAgentId": "narrative",
    "runtimeConfig": {
      "agentId": "narrative", "apiModelConfigId": "model-001", "thinkingLevel": null, "fontSize": 16,
      "observationEnabled": false, "storyAfterExpanded": true, "storyRunAsideExpanded": false,
      "ui": {"slots":[],"messageRules":[],"messageRuleOrder":[]}
    }
  },
  "errorCode": null, "errorMessage": ""
}
```

下表每行均是上述 PATCH 的一个完整替代请求体，返回相同的 SessionInfo 结构。以刚补完模型的响应为独立起点，除写入列外其余值不变。

| 请求 JSON | 字段说明及返回结果 |
| --- | --- |
| `{"agentId":"custom","expectedAgentId":"narrative"}` | 新库选择和预期旧选择。校验存在，agentId 与 effectiveAgentId 均变为 custom |
| `{"apiModelConfigId":"model-002","expectedModelConfigId":"model-001"}` | 新文本模型与预期旧模型（可 null）。换模型时重置 thinkingLevel=null |
| `{"thinkingLevel":"medium","expectedModelConfigId":"model-001"}` | 新等级或 null，预期当前模型非空 |
| `{"fontSize":18}`、`{"title":null}` | 分别是设置字号、清空标题的两次独立请求 |
| `{"observationEnabled":true}`、`{"storyAfterExpanded":false}`、`{"storyRunAsideExpanded":true}` | 分别设置一个布尔偏好，返回在 runtimeConfig 内 |
| `{"ui":{"op":"slot.enabled","target":{"providerType":"world","providerId":"inn-local","id":"map-left"},"enabled":false}}` | op 指定挂载项操作，target 指向挂载项，enabled 为玩家选择，结果见[示例](examples.md#ui-example) |
| `{"ui":{"op":"messageRule.enabled","target":{"providerType":"world","providerId":"inn-local","id":"port"},"enabled":false}}` | 同结构按规则 ID 禁用，写入 ui.messageRules |
| `{"ui":{"op":"messageRules.order","order":[{"providerType":"world","providerId":"inn-local","id":"port"}]}}` | order 为当前目录全部可用规则键的自定义排列，包含已关闭项。空数组恢复声明顺序 |

onlyIfModelUnset 仅接受 true。复用 [selection.patch](../../apps/server/src/platform/session-runtime/selection.ts) 的事务内二次检查和默认模型存在性查询。模型已被其他窗口选定或无可用默认项时返回当前配置，不写入、不清空选项。无变化不发事件。普通选择冲突按本节末尾示例响应。UI 排序与当前声明集合冲突同样返回 CONFIG_CONFLICT。移除旧 component.enabled、rule.enabled、rules.order 名称，拒绝旧结构和多操作混用。实际变化提交后发一次 session.configuration.updated。UI、观测和展开偏好保持原行为，不更新活动时间。保留现有世界存档列表、摘要、重命名与删除入口，世界存档 PATCH 复用同一配置写入和 SessionInfo 回执，禁止写绑定。

```http
PATCH /api/v1/world-sessions/s1
Content-Type: application/json

{"title":"渡口之夜","fontSize":17}

HTTP/1.1 200 OK
{
  "success": true,
  "data": {
    "sessionId": "s1", "title": "渡口之夜", "effectiveAgentId": "narrative",
    "runtimeConfig": {
      "agentId": "narrative", "apiModelConfigId": "model-001", "thinkingLevel": null, "fontSize": 17,
      "observationEnabled": false, "storyAfterExpanded": true, "storyRunAsideExpanded": false,
      "ui": {"slots":[],"messageRules":[],"messageRuleOrder":[]}
    }
  },
  "errorCode": null, "errorMessage": ""
}
```

此入口仅允许标题和字号，至少一个。预期值过期的错误示例如下。

```http
PATCH /api/v1/sessions/s1
Content-Type: application/json

{"agentId":"custom","expectedAgentId":"deleted"}

HTTP/1.1 409 Conflict
{"success":false,"data":null,"errorCode":"CONFIG_CONFLICT","errorMessage":"CONFIG_CONFLICT"}
```

## 4. SDK 调用环境和数据来源

以 [舞台服务](../../packages/sr-sdk/src/services.ts)、[Host 分发](../../apps/web/src/host/client/sdk.ts)、[脚本端口](../../apps/server/src/platform/plugin-runtime/ports.ts) 和 [Hook 类型](../../packages/contracts/src/hooks.ts) 为基线。能力平等指同一环境下不按插件身份区分世界业务访问级别。执行环境、绑定对象、数据所有者、生命周期仍有实际差异。

| 场景 | 提供的数据和方法 | 限制及事实来源 |
| --- | --- | --- |
| 会话里的世界组件与插件组件 | useSRWorld、useSRStateAPI、useSRState、useSRSession、useSRAgent、useSRModels、useSRCapabilities、useSRAssets、UI、命令、语言和局部状态 | 同一 WorldView、绑定、世界 global/session、同一会话的 Threads 与模型。资源与私有数据按[实际来源](stage.md#identity) |
| 世界介绍页 | 对应安装的展示投影、资源、global 的 query/update、模型列表和参数、UI 本地服务 | 无 session、Thread、媒体调用或 Agent，不能使用 session 状态 |
| 插件设置页 | 本插件的数据、支持的文件读取、模型公开信息、UI 本地服务 | 无会话时不能假借设置页读取某个存档 |
| 插件组件含设置页 | useSRPlugin().pluginData 的 get/list/set/delete | 限当前插件。世界组件不能借用。服务端决定命名空间 |
| 变量、动态方法 | ScriptScope、ctx.sessionId、runtimeConfig（仅 AgentConfig）、signal、history、pluginData.get/list、runData | history 为固定 Thread 窗口。正式按阶段草稿读写，临时只有 page 和指定 runId 的 get |
| 插件工具 | 同一目标和历史，pluginData 正式可写、临时只读 | 没有 runData、events、任意 Agent 或媒体端口 |
| 普通通知、完成和删除 | 按下一节的事件类型给端口 | 无 history 或组件 SDK，禁止通过类型断言取得额外端口 |
| 技能脚本 | 既有 run(input,ctx)、signal、resources.readText/readBytes | 仅该技能的已验文件。无插件通用上下文 |

插件组件和世界组件继续共享下例业务 API。脚本没有 React 或任意 HTTP 端口。只恢复原先从 runtimeConfig.provider 可见的三项 ID。由 World 按 sessionId 提供只读投影，在变量、动态和工具共用的 BaseCtx 增加 `world: Readonly<{worldId:string,userCharacterId:string,openingId:string}> | null`。有世界时允许 `ctx.world?.openingId`，无世界返回 null。仅按需读取一次绑定列，与调用快照一致。useWorld=false 仍可读取绑定元数据，禁止借此取得世界正文、状态、文件路径或凭据。普通 Hook、完成、删除、技能脚本沿用各自原有端口，不扩大权限。

脚本的 runtimeConfig 只包含 agentId、apiModelConfigId、thinkingLevel。组件与 Frame 的类型和可见字段见 [ComponentConfig 与 FrameConfig](stage.md#identity)。原 useSRWorld、useSRAssets 和 Frame 消息默认资源解析都应从会话 world 获取安装身份，不从 UI 目录推断，世界无 UI 时也可读取。

**两种会话组件共用的回调示例**　以下 Hook 在组件顶层获取，操作由点击或命令触发。world 增加会话绑定的可选 userCharacterId、openingId，id 对应实际安装，保留 name、cover、characters、resources 显示字段。无展示信息时 optional 模式返回 null。

```ts
const world = useSRWorld({optional:true})
const session = useSRSession()
const state = useSRStateAPI()
const agent = useSRAgent()
const media = useSRCapabilities()
const models = useSRModels()

async function inspect(signal: AbortSignal) {
  const location = await state.query({scope:'session'}, ['location'], {signal})
  const page = await session.runs.query({threadId:'main',limit:20}, {signal})
  const first = page.items[0]
  if (first) await session.runs.get(first.id, {threadId:'main',signal})
  const result = await agent.execute({
    agentId:'narrative', threadId:'main', input:'概括渡口人物关系'
  }, {signal})
  return {world, location, page, result}
}
async function move() {
  return state.update({scope:'session'}, [{path:'location',value:'渡口'}])
}
```

- session.threads 提供 create/list/get/delete，runs 提供 query/get/delete。用 nextCursor 继续翻页至 null 可取完整可见轮次。模型仍按定义、窗口、有效历史和预算读取。session 提供 usage、stop、events、setDraft、offerComposerPrediction。session.runData 按 threadId、runId、key 调 get/set/delete，保留 version 和现有目标校验，宿主将实际来源编码为私有分区。该通用存储无世界语义。
- 两种会话组件均可用 `await agent.run({agentId:'narrative',input:'登船'},{onAccepted,signal})`、execute、complete、`await models.list()`、`await models.describe({modelConfigId,operation:'tts'})`、`await media.generateImages(imageInput,{signal})`、`await media.tts(ttsInput,{signal})`。沿用 contracts/media 的请求与结果，不返回连接密钥。插件组件另可用 `await plugin.pluginData.get({scope:'session',scopeId:session.sessionId,key:'notes'})`，其中 plugin 来自 useSRPlugin()。scopeId 只是插件自定义数据键。
- 保留原 state.query/update 的 global、session 请求和逐路径结果，useSRState 监听平台 state.changed。删除原 state API 的轮次目标、历史查看和专用订阅。保留卡片定义、开局初值和模板读取。无会话越界报 SESSION_REQUIRED，世界缺失报 WORLD_UNAVAILABLE，缺少必要绑定报 BINDING_REQUIRED，世界组件请求插件数据报 PLUGIN_REQUIRED。沿用现有 HTTP 错误信封和流式错误出口。

历史翻页的 type=context 使用可选 provider:ProviderRef 过滤。返回项用 provider 加原 payload，存储 role 只在 Threads 内可见。type=message 仍用 role 过滤。无类型查询保留原混合分页，禁止同时指定两类过滤条件。

**脚本示例**　清单声明变量 title，history.page 可按 cursor 连续查询 full 或 effective，可用 recent(turns) 和 run(id)。full 仍受当前 Thread 和 throughEntryId 约束。完成回调使用独立端口。

```js
({
  async variables(scope, ctx) {
    const openingId = ctx.world?.openingId
    const page = await ctx.history?.page({view:'full',type:'message',limit:10})
    ctx.signal.throwIfAborted()
    return {title: page?.items.length ? '有航行记录' : (openingId ?? '初航')}
  },
  hooks: {
    async 'run.completed'(input, ctx) {
      const reply = await ctx.agent.complete({instruction:'提取本轮地点'})
      await ctx.runData.set({key:'place',value:reply.text})
      await ctx.events.emit({event:'notes.ready',data:{runId:input.runId}})
    }
  }
})
```

<a id="events"></a>
## 5. 订阅、回调和事件

[通知调度](../../apps/server/src/platform/session-runtime/hooks.ts)继续按实际事件派发。实例与订阅取自[调用绑定](capabilities.md)，无 Agent 能力交集要求。按现有登记顺序启动监听，不等待其业务完成，不保证完成次序。保持同步提交点的先后。异常、拒绝、超时按插件和事件独立记录，不阻断其他订阅、不修改主结果、不重试。凭证、草稿及已完成写入见[失败契约](capabilities.md#failures)。

| 事件 | 何时投递 | 可用端口 |
| --- | --- | --- |
| UserPromptSubmit | 正式提交、求值前，尚无 runId | signal、sessionId、events.emit、PluginData、受理前 RunData |
| RunAccepted、MessageCommitted | 受理和消息提交后，保留原状态和提交顺序 | 正式本轮 RunData、PluginData、会话事件与 signal |
| PreCompact/PostCompact、PreModelRequest/PostModelRequest、PreToolUse/PostToolUse | 有会话且真正发生对应步骤。压缩保留覆盖边界和 persisted，模型保留 phase、请求序号、usage，工具保留调用 ID 与实际 UsedTool | 正式同上，execute 的 RunData 只读，独立 PluginData 和会话事件仍按通知端口提供。类型按 mode 收窄并与运行守卫一致 |
| Interrupt、Stop | 主动中断及终态落盘，Stop 保留两类结果、版本、用量、序号及末条 ID | 正式通知端口 |
| run.completed | 仅正式成功，Stop 后独立投递，含原始 userText、assistantText 和原轮标识 | 原轮 RunData、PluginData、events、signal、受限 agent.complete |
| run.deleted | 删除提交后按提交点全局有效订阅独立分派，无需该插件参加被删轮 | 删除回执、sessionId、signal 和自身 PluginData，不能回读被删轮、写 RunData、发自定义事件或推理 |

保留 [完成任务](../../apps/server/src/platform/session-runtime/run-completed.ts) 的固定终点、原调用模型与取消约束。complete 仅接受 instruction，使用原末次成功模型请求的结构化前缀、最终回答、原模型及已有预算，每个订阅回调至多调用一次，不重新选择定义、运行工具、递归触发 Hook 或写主 Thread。保持独立脚本执行及 60 秒期限、[后台任务](../../apps/server/src/platform/session-runtime/background-tasks.ts)容量 16 和拒绝时记录。删除、失效或关服撤销相关端口，终态不能被迟到结果改写。无专用状态完成事件。

**对外事件与内部 Hook 分离**　统一外层为 `{provider:ProviderRef|null,event:string,data:...}`。平台通知为 null。插件自定义事件只提交 event 与 data，宿主按真实实例补齐 ProviderRef、会话、Thread、原有轮次字段、时间及 payload，拒绝保留名或伪造身份。媒体事件用调用组件的 ProviderRef，data 保留 invocationId、componentId、seq 和结果，不重复存来源。平台 run.created 的 data 补充已受理的完整 agentId，RunEvent.data.provider 保持模型供应商含义。管理控制消息独立于 session.event。

```js
const off = session.events.subscribe(
  {provider:{providerType:'plugin',providerId:'alice/notes'},events:['notes.ready']},
  event => show(event.data))
const offPlatform = session.events.subscribe(['run.completed'], event => refresh(event.data))
```

省略过滤器接收全部，数组简写及 provider 为 null 仅平台，对象省略 provider 不限制来源。来源按两字段匹配，再按事件过滤。解绑或组件失效后不再投递。发布、SSE、解析、Frame、SDK 和追踪同时切换。Context 列表项使用 ProviderRef 加 key、title 和原条目标识，名称为 `(ProviderRef & {name:string})[]`，详情按 entryId 获取。缺字段或身份损坏拒绝。工具步骤的 toolRef 采用[执行契约](capabilities.md#identity)中的 UsedTool，技能文件引用保留实际插件。
