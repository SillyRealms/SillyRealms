# 插件扩展契约与示例

[设计主文](design.md) · [评审结论](questions.md) · [实施清单与验收](tasks.md)

Beta 目标格式，尚未实施。只接受新版声明、请求和数据。字段对照用于定位改动，禁止按旧格式解析后转换。

| 协议或包 | 原稿目标 |
| --- | --- |
| 插件清单 | `0.2` |
| Agent 定义、世界卡 | 各 `1.1` |
| Frame | `11`，版本 10 握手直接失败 |
| Contracts、插件 SDK | 各 `0.2.0` |
| 舞台 SDK | `0.3.0` |

插件作品版本、世界作品发行版本独立管理。导入、发布、预装、编辑器和校验工具使用同一格式版本。数据库与发行版本范围见 [Q1](questions.md#q1)。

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
| `variables` 非空名称数组 | `variables(scope, ctx)` | 返回 JSON 对象，仅含已声明键，实际必需的键不能缺失 |
| `dynamicContext: true` | `dynamicContext(scope, ctx)` | 返回贡献数组，允许为空，保留 key、title、detail、content、retention 和 dedup |
| `tools` 非空声明数组 | `tools[name](args, scope, ctx)` | 名称逐一对应，沿用参数、结果、引用和调用约束 |
| `hooks` 非空事件数组 | `hooks[event](input, ctx)` | 只订阅已实现的事件，返回值不进入模型输入 |

- 未提供的能力省略。运行时能力的布尔声明只接受 `true`。拒绝空运行时、空能力数组、重复声明、缺失或多余导出、非函数实现、未知字段、旧结构及混用。预检只提取签名，不调用业务方法。安装或升级预检失败不替换有效实例。
- 顶层使用静态 `ui`、`settings` 和 `agents` 声明，技能按目录发现。静态包省略 `runtime`，不启动 QuickJS。每份 Agent 定义独立配置所需能力。
- 保留脚本沙箱、严格宿主参数检查、超时与取消。变量与动态上下文阶段的 PluginData 只读。工具正式任务可写、临时任务只读。Hook 按阶段授予数据和事件端口，受限追加推理只向完成回调开放。同步返回、异步完成、超时和取消后相应端口失效。

<a id="package-agents"></a>
### 包内 Agent 与安装

顶层 `agents?: { id: string, path: string, install?: boolean }[]` 声明插件提供的 Agent。没有定义时省略该字段。示例中两份都能随包调用，仅 `example` 写入用户库。纯 Agent 配置包无需脚本。

| 字段 | 规则 |
| --- | --- |
| `id` | 包内唯一的非空局部 ID，不含 `#`，必须与文件内的 `id` 一致 |
| `path` | 指向 `agents/` 下的 JSON 文件，沿用相对路径及文件边界检查 |
| `install` | 可选布尔值，默认 `false`。仅 `true` 表示额外安装到 `agent_definitions`，不决定调用权限 |

预检校验所有条目的文件和[定义格式](#agent-definition)，包括不安装的条目。拒绝空数组、重复 ID、文件缺失、越界、ID 不符、非法类型、`visibility` 等未知字段、旧顶层 `agent` 和新旧混用。任一项无效则整包预检失败。定义可以引用其他插件的能力，执行时按当前环境判断是否可用。

**保留一个字符串 `agentId`**

| 使用场景 | 示例 | 唯一读取位置 |
| --- | --- | --- |
| 输入框选择标准叙事或用户自建 Agent | `narrative` 或已有用户 ID | `agent_definitions.id` 对应行 |
| 输入框选择插件安装的叙事 Agent | `plugin:alice/notes#example` | `agent_definitions` 中可编辑的安装副本 |
| 调用某个包内 Agent | `alice/notes#summary` 或 `alice/notes#example` | 有效插件 `alice/notes` 中对应局部 ID 的文件定义 |

- 保持已有库中 ID 不变。完整匹配 `<pluginId>#<id>` 的字符串保留给包内引用，用户库不生成该形态。`plugin:<pluginId>#<id>` 明确指向库中记录。先按格式定位，禁止从一个来源查不到再试另一个。包内文件不携带全局前缀，执行记录、事件与观测使用解析后的完整 `agentId`。
- 输入框、会话默认值和用户编辑器只列出库中定义。包内 ID 可在已有支持指定 Agent 的调用入口使用，不改变会话选择，不为脚本开放新的调用权限。定义来源与能力来源分别解析。读包内定义不自动启用该插件的全部能力。
- 选择不存在的 Agent 或已停用插件的包内定义时执行失败。停用、卸载不删除已安装副本。读取副本仍按其自身能力引用和模板依赖执行。

**安装与更新**

1. 安装确认按清单顺序列出所有 `install: true` 的新增和覆盖项，展示名称、目标 ID、引用数及覆盖影响。无待写入项时不显示安装定义提示。
2. 逐项核对来源、修订和引用数，沿用现有数据库事务提交安装记录及待安装定义。预装保留冲突保护。检查或升级失败不保存检查结果，不增加跨文件系统与数据库的恢复机制。
3. 同 ID 再安装会覆盖用户修改。改为 `false`、省略 `install` 或移除声明均不更新、不删除已有副本。重启、启停、重试不补写。删除库中副本不影响按包调用。

## 2. 字段对照与界限

| 现有含义 | 目标 | 使用规则 |
| --- | --- | --- |
| 清单顶层 `agent` 单对象 | `agents` 数组 | 沿用 `agents/` 目录，每项独立声明 `install` |
| 清单 `runtime.provider.*`、脚本 `provider.*` | 清单 `runtime.*`、脚本顶层方法 | 动态贡献统一为 `dynamicContext`，覆盖原生实现、目录、绑定和观测 |
| `PluginProvider`、`CapabilityProvider`、`ProviderCtx` | 删除聚合类型，脚本用 `PluginEntry`、`VariablesCtx`、`DynamicContextCtx`、`ToolCtx` | 阶段类型可复用公共端口，无独立身份、注册或生命周期 |
| `scope.providerId`、UI 的 `providerId`、`worldProviderId` | `pluginId`、`worldPluginId` | 插件清单自身仍为 `id`，世界引擎 ID 值不变 |
| `runtimeConfig.provider[id]` | `runtimeConfig.plugins[pluginId]` | 仅保存会话插件业务配置，禁止组件任意改写。全局能力开关归 Plugins 管理 |
| 模板 `providers[id]` | `variables[pluginId]` | 只暴露模板变量，不暴露实例或会话配置 |
| 旧定义的 `plugins` 例外和 `requiredProviders` 投影 | Agent 定义中的 `dynamicContext`、`tools`、`skills` | 直接保存能力引用，无参与插件名单 |
| 请求 `providers`、脚本 `definition.providers` | 删除 | 不引入请求 `plugins` 或脚本 `definition.plugins`。执行配置由 `agentId` 唯一确定 |
| 工具、技能 `{ provider, name }` | `{ pluginId, name }` | 完整插件 ID 和声明原名共同定位，覆盖调用、回放、Hook、观测和资源 |
| 工具结果引用 `{ source, ref_id }` | `{ pluginId, refId }` | 脚本仅引用自身内容，技能助手返回实际技能所有者 |
| 上下文列表与去重 | `pluginId`、`pluginNames`、`{ pluginId, key }` | 仅查已提交有效窗口，按页批量取名，卸载后保留原始 ID |
| UI 选择、组件加载、消息规则 | `{ pluginId, id }` | 插槽、组件、规则 ID 在各自集合内唯一。设置页与资源保留独立所有者绑定 |
| 外层会话事件及订阅过滤的 `provider` | `pluginId` | 平台为 `null`，插件为真实 ID。省略过滤不限来源，事件名数组简写仍只订阅平台 |

插件 ID 沿用 [pluginIdPattern](../../packages/contracts/src/plugin.ts) 的 `publisher/name` 格式。`sr.skills` 仅作下文规定的内置标识。严格校验嵌套对象和引用，不接受混用、额外身份字段或隐式补值。

**保留同名领域。** 模型连接的 `providerId`、事件数据中表示模型供应商的 `RunEvent.provider`、媒体 `providerOptions`、模型 API 路由、React Context 和第三方协议均保持原义。Agent 定义顶层 `context` 表达预算，历史 `type: 'context'` 和 `contextIds` 表达记录，`ctx` 为执行环境。逐项判别语义，禁止全仓机械替换。

<a id="selection"></a>
## 3. Agent 定义与执行

<a id="agent-definition"></a>
### Agent 定义 1.1

```ts
type PluginRef = { pluginId: string, name: string }
type SkillRef = PluginRef
type ToolRef = PluginRef | {
  builtin: 'sr.skills'
  name: 'read_skill' | 'run_skill_script'
}
type AgentDefinition = {
  specVersion: '1.1'
  id: string
  name: string
  instructions: { id: string, content: string, name?: string, enabled?: boolean }[]
  context: { maxContextTokens: number, maxOutputTokens: number, summaryPrompt?: string }
  dynamicContext: string[]
  tools: ToolRef[]
  skills: SkillRef[]
}
type ToolResultRef = { pluginId: string, refId: string }
```

系统、用户和包内定义共用同一格式。`dynamicContext` 按插件 ID 引用，工具和技能按完整来源及原名引用。三项均为有序数组，不使用时写 `[]`，拒绝重复引用。工具两个分支严格互斥。定义不包含 `plugins`、`providers`、`variables`、`hooks`、`install` 或模型连接。

清单中的 `agents/example.json` 如下。

```json
{
  "specVersion": "1.1",
  "id": "example",
  "name": "随行笔记",
  "instructions": [
    { "id": "intro", "content": "<%- variables['alice/notes'].title %>" }
  ],
  "context": { "maxContextTokens": 32768, "maxOutputTokens": 4096 },
  "dynamicContext": ["alice/notes"],
  "tools": [{ "pluginId": "alice/notes", "name": "lookup" }],
  "skills": []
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
  "dynamicContext": [],
  "tools": [],
  "skills": []
}
```

**数据库与编辑器**

保留 `agent_definitions` 表名、主键、`source`、`document`、`revision`、时间字段和分页索引。`id` 仍单独存列，`document` 保存其余定义字段。沿用 `/agent-definitions` 管理接口，保留增删改查、复制、恢复、导入导出及引用检查。移除仅用于旧定义投影的 `/agent-definitions/extensions`，编辑器直接使用插件管理目录。新版 JSON 直接保存能力数组，不保存运行时计算结果，不建第二张配置表。沿用新版库基线，旧文档不转换。

编辑器按已校验的插件目录展示动态上下文、工具和技能供选择，保留变量提示。只编辑当前 Agent 引用的条目，不提供插件参与总名单。全局关闭或暂时缺失的引用可见且保留，打开或另存定义不会按运行环境隐式删改。标准叙事显式配置世界动态上下文和 `sillyrealms/world` 的 `read_materials` 工具。VN 可以在自己的定义中组合不同指令、技能及工具。

### 调用方式

```js
// 输入框正常发送，使用会话已选 Agent 和模型
await agent.run({ input: '推开房门' })
// 使用库中可编辑副本
await agent.run({ agentId: 'plugin:alice/notes#example', input: '继续' })
// 插件的独立任务只选包内 Agent
await agent.execute({ agentId: 'alice/notes#summary', input: '日落时到达渡口，明早取信。' })
```

- `run` 省略 `agentId` 时从 `runtimeConfig.agentId` 取得。`execute` 必须提供 `agentId`。两者均在开始时确定唯一 ID 和对应定义修订。保留输入、Thread、独立模型选择及超时、取消、进度等执行控制。
- 请求严格拒绝 `plugins`、`providers`、`variables`、`dynamicContext`、`tools`、`skills`、`hooks`、指令、预算、内联定义及其他配置覆盖，即使为空数组也拒绝。不得通过嵌套参数覆盖定义预算，例如 `run` 和 `execute` 均拒绝 `options.maxOutputTokens`。模型选择仍独立于 Agent 定义。Host、Frame、SDK 和服务端遵循同一契约。
- `complete` 仍直接处理字面消息，不读取 Agent 配置或绑定扩展。正式完成 Hook 仍只能使用原有受限追加推理，不获得任意 Agent 调用权限。

<a id="management"></a>
### 插件主页与开关

现有插件详情增加「插件能力」标签页，顺序为「插件管理」「插件能力」「插件设置」。默认仍显示管理页。只有声明设置组件且可以加载时才显示作者设置页。宽屏、窄屏使用同一分工。

**插件管理**保留插件标识、版本、来源、介绍、实际启停或加载状态、整包启停开关及已有更新、卸载操作。总开关只出现一次，内置插件保留原有常开限制。能力标签、工具清单、Hook 范围说明、包内 Agent 信息移到「插件能力」。

**插件能力**第一行使用现有标签样式按类别列出该插件实际提供的能力。变量、动态上下文、工具、技能、生命周期事件、舞台组件、消息规则、Agent 配置、设置页各类最多一个标签。标签只描述声明，关闭某项后仍能看到其标签及开关。下方依次展示实际存在的 Agent 能力，左侧为名称和必要说明，右侧为该项全局开关。没有声明的类别不显示。静态内容只做说明，不额外增加 Agent 开关。多份定义共用一个「Agent 配置」标签，下方列出名称和包内 Agent ID。`install` 由清单指定，页面不提供对应开关。

| 能力 | 开关粒度 | 关闭后的行为 |
| --- | --- | --- |
| 模板变量 | 一个开关，列出该插件声明的所有变量名 | 不调用该插件的变量方法 |
| 动态上下文 | 一个开关 | 不请求新增贡献，不删除历史内容 |
| 工具 | 每个工具一项，使用本地化标题、原名和描述 | 不向模型声明，不调用 |
| 技能 | 每个技能一项，展示名称和摘要 | 不加载主文，助手不能访问该技能的文件或脚本 |
| 生命周期事件 | 每个已订阅事件一项，保留删除事件的全局范围说明 | 不派发对应事件，不影响其他订阅 |

例如同时声明两项工具和一项事件时，首行展示「工具」「生命周期事件」两个标签，下方展示三个开关。变量与动态上下文保留独立开关，均不归入 Hook。原生插件与纯技能插件同样从宿主已校验的目录取得明细，不依赖脚本清单是否存在，不执行插件方法。

**全局配置**由服务端 Plugins 按插件 ID 保存各项关闭偏好。变量、动态上下文按能力类型标识，工具、技能和 Hook 再按声明原名标识。首次安装默认全开，总开关关闭时所有能力失效，分项选择保留并显示为不可操作。重新启用、重启和正常升级后保留仍存在的同名项选择。新增能力默认开启，移除能力时清理对应开关。卸载后重装按首次安装处理，私有数据遵循原有卸载规则。修改开关只影响后续运行。本轮所有回调和后台任务均使用绑定时的快照。

**管理接口**沿用 `GET /api/v1/plugins` 返回已安装信息，并提供已校验的能力清单与分项开关。整包继续使用原 `/enabled` 接口。分项更新建议使用 `PATCH /api/v1/plugins/:publisher/:name/capabilities`，每次只改一项。以下示例关闭笔记查询工具。

```json
{ "kind": "tools", "name": "lookup", "enabled": false }
```

`kind` 为 `variables` 或 `dynamicContext` 时不带 `name`，为 `tools`、`skills`、`hooks` 时必须精确匹配当前声明。服务端校验目标和并发安装修订，拒绝未知项、失效目标和组件绑定请求。宿主只在「插件管理」修改整包启停，只在「插件能力」修改分项开关。两类接口均不向脚本、Frame 或舞台 SDK 开放。更新成功按服务端结果刷新当前页，失败恢复原值。

### 更新检查与升级

- 删除「检查未完成」及检查结果行、状态标签、上次检查时间和对应三语文案。启动检查失败安静结束，不保留失败标记、错误原因或检查结果。管理页刷新、切换标签和重启都不会重新显示历史结果。
- 已安装版本、来源仓库和提交仍属安装信息。仅在当前进程发现经过核验且可升级的版本时保留升级所需的临时候选，提供原有升级操作。不展示「已是最新」、不兼容、异常或失败等检查状态。不持久化检查结果或时间，启动时不从安装记录恢复旧候选。保留检查并发、限流、取消和来源校验。
- 手动升级失败只在当前操作中反馈，不保存失败结果。预检失败不替换已安装实例、不改开关。成功时写入新的安装事实并清除已消费候选。实际插件加载失败仍按原逻辑显示和重试，与版本检查失败分开处理。

### Session Runtime 的绑定顺序

1. 校验请求并解析唯一的 `agentId`。固定定义修订、模型、会话目标、插件实例及开关快照。会话业务配置 `runtimeConfig.plugins` 不作为能力名单。
2. 依定义顺序核对动态上下文、工具和技能的引用。未知插件或未声明能力报错。已声明但全局关闭的插件或分项静默跳过。不得因此恢复其他能力。新安装或新开启的能力不会自动加入任何 Agent 定义。
3. 对当前目标有条件提供的能力，只使用实际候选。例如世界卡没有按需资料时，世界引擎可合法返回空工具集合。遇到绑定异常、结果非法或缺失必需值时按阶段失败规则处理，不将异常当作合法空结果。
4. 变量按模板实际依赖读取，过程及完成 Hook 依有效订阅和执行阶段独立绑定。合并同一插件的所有需求，每个实例获取一次、最多绑定一次。`run.deleted` 在删除成功时基于当时的全局登记独立分派。
5. Agent 只接收已固定的定义、回调与工具候选，不重复筛选。无会话的 `execute` 不绑定会话能力，保留原有目标限制。运行中修改配置、开关或替换插件不重算当前任务及其后续 Hook，原实例正常完成、失败或取消。

<a id="variables"></a>
### 变量读取

模板使用 `variables['alice/notes'].title`。首层必须是明确的插件 ID 字符串字面量，`variables[id].title` 在编译时拒绝，插件内部允许 `variables['alice/notes'].items[index]`。执行时引用的插件不存在、不可用或缺失必需变量均报错。旧根 `providers` 作为模板变量引用时拒绝并报告位置，保留字符串、注释和正文。编译器、运行时、Agent 编辑器提示、内置模板与世界素材同步切换。用户消息与历史不执行模板。

## 4. 技能主文与助手

[Skills](../../apps/server/src/platform/skills/tools.ts) 直接返回有序主文与助手候选，由 Session Runtime 交给 Agent。删除合成 Provider，平台不为助手登记插件实例。

- 以下名单均来自 Agent 定义。引用助手仍受技能范围、文件存在性、实例和修订约束。`tools: []` 不影响已选主文，`skills: []` 不生成助手。若因全局关闭而没有可用技能，相关助手也静默排除。其余显式助手请求若无对应技能或脚本，仍按能力不可用处理。未选技能、已过期文件和名单外路径不可读取。
- 主文沿用排序、历史保留和可见性。目录发现只提供元数据。按定义中 `skills` 的顺序加载主文，助手仅在 `tools` 明确引用时提供。动态上下文开关不删除技能主文。技能主文与最终工具声明计入预算。上下文装不下直接失败，不静默移除主文、工具或其他选中内容。
- 平台合成的技能历史记录保留专用来源 `sr.skills`，列表以 `builtin: 'sr.skills'` 表达，键包含真实技能插件、名称、修订和路径。不得写入 `pluginNames` 或参与名单。
- 模型工具名继续由原始来源值与名称生成，校验冲突、长度及回放一致性。工具结果引用使用实际读取的技能插件 ID，重放已提交结果不要求插件仍在安装。

## 5. 事件、轮次与历史

### 事件与订阅

插件仅提交 `event`、业务 `data`，平台依已绑定实例填入来源、绑定目标和时间。插件不得伪造平台来源。世界卡媒体事件使用世界引擎的 `pluginId`，实际资源所有者保留在事件数据内。Host、SSE、Frame、SDK 和命令分派同步切换。管理控制消息与会话事件严格区分。

```js
session.events.subscribe({ pluginId: 'alice/notes', events: ['notes.ready'] }, listener)
session.events.subscribe({ pluginId: null, events: ['run.completed'] }, listener)
```

事件来源不随会话当前选择改变。过程 Hook 只收本次实际发生的已订阅事件。仅成功正式轮触发已开启的 `run.completed`。删除成功后只对总开关及删除订阅都开启的当前登记派发一次 `run.deleted`，与本次 Agent 选择无关。

<a id="writes"></a>
### 数据写入

每个插件按已绑定命名空间访问 RunData。正式受理前按插件暂存已成功的本轮写入，受理时一并保存，不依赖动态贡献准入名单。若回调写入后抛错而本轮仍获受理，已成功的写入照常保存。插件执行中途失败时保留已完成的修改，不对插件操作增加事务或补偿逻辑。变量和动态贡献是否返回成功、结果是否为空、是否被历史去重，均不能作为撤销已完成写入的条件。

保留正式轮的受理边界。未受理时没有正式轮可供保存 RunData，已完成的 PluginData 修改和已发布事件不撤回。临时任务不获得正式轮写权限。原有版本校验继续生效，回调结束、超时或取消后禁止继续使用失效端口。

### 历史窗口

去重只读已提交的固定有效窗口，按插件 ID 与键比对，同批未提交条目不会互相抑制。保留原索引及范围查询，去重与列表分页独立。普通来源卸载后显示原始 ID，内置技能按专用分支显示。删除无键旧贡献兼容投影，缺键、缺标题、非法来源及损坏引用显式失败，禁止猜测作者数据。保留[现有 /context 行为](questions.md#q9)。

<a id="ui"></a>
## 6. Host 加载组件

Host 使用 `pluginId + id` 定位目录条目。保留[现有组件调用方式](../../packages/sr-sdk/src/extensions.tsx)，嵌套组件沿用当前目录，父子实际归属须一致。世界引擎与世界卡通过各自的顶层声明独立加载。

`useSRUIState(key, initial)` 的公开签名不变。Frame 在当前会话运行时内按服务端绑定的 `[ownerKind, ownerId, key]` 存取。相同所有者的不同组件共享同名状态。引擎的 `["plugin", "sillyrealms/world", "selected"]` 和卡片的 `["world", "world-001", "selected"]` 分开保存。沿用现有目录修订失效清理，目录 ID 仅用于关联修订。会话之间各自持有独立的状态表。

会话舞台组件只通过 `/plugins/components` 加载，删除 `/providers/components`，无转发或重定向。Host 调用管理接口，拒绝携带组件绑定头的请求。会话路径是唯一目标。以下为请求头及正文。

```http
POST /api/v1/sessions/s1/plugins/components
Content-Type: application/json
Accept: application/json
```

```json
{
  "pluginId": "alice/notes",
  "version": "rev-7",
  "components": [
    { "id": "Notes", "path": "components/Notes.tsx" }
  ]
}
```

成功响应示例中的凭证为占位值。

```json
{
  "success": true,
  "data": [
    {
      "id": "Notes",
      "path": "components/Notes.tsx",
      "files": {
        "components/Notes.tsx": "export default function Notes(){return null}"
      },
      "version": "rev-7",
      "binding": {
        "ownerKind": "plugin",
        "ownerId": "alice/notes",
        "token": "<host-only>"
      }
    }
  ],
  "errorCode": null,
  "errorMessage": ""
}
```

- 请求不接受 `ownerKind`、`ownerId`、命名空间或额外目标。服务器读取前后核对实例及 UI 修订，逐项校验 ID、路径、声明、实现和归属。重复、缺失、越界、失效或任一不匹配导致整批失败。
- 签发与复验共用同一归属解析。Host 保管凭证、父子实例和取消信号。Frame 只接收组件文件及所需公开归属。父级退出后释放子级，异步回包重新检查当前租约和声明。目录合并规则见[设计主文](design.md#4-世界引擎只提供一个-ui-出口)。
- [命令登记](../../apps/web/src/frame/commands.ts)用服务端归属的 `ownerKind + ownerId + 命令 ID` 消歧。完全相同的键拒绝重复登记。选定、编辑、执行复用同一次登记，注销或切换实例后不将草稿转交同名命令。`pluginId` 仍定位目录，命令登记需独立验证实例有效性。
