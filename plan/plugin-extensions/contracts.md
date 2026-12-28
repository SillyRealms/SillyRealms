# 插件扩展契约与示例

[设计主文](design.md) · [待确认问题](questions.md) · [实施清单与验收](tasks.md)

Beta 目标格式，尚未实施。只接受新版声明、请求和数据。字段对照用于定位改动，禁止按旧格式解析后转换。标明待确认的示例只用于评审，定版时只保留一种可接受格式。

| 协议或包 | 原稿目标 |
| --- | --- |
| 插件清单 | `0.2` |
| 预设、世界卡 | 各 `1.1` |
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

- 未提供的能力省略。布尔声明只接受 `true`。拒绝空运行时、空能力数组、重复声明、缺失或多余导出、非函数实现、未知字段、旧结构及混用。预检只提取签名，不调用业务方法。安装或更新失败不替换有效实例。
- 顶层保留静态 `ui`、`settings` 和包内预设声明，技能按目录发现。静态包省略 `runtime`，不启动 QuickJS。预设文件中模板和能力引用遵循新版契约。多预设提案的边界见 [Q3](questions.md#q3)。
- 保留脚本沙箱、严格宿主参数检查、超时与取消。变量与动态上下文阶段的 PluginData 只读。工具正式任务可写、临时任务只读。Hook 按阶段授予数据和事件端口，受限追加推理只向完成回调开放。同步返回、异步完成、超时和取消后相应端口失效。

## 2. 字段对照与界限

| 现有含义 | 目标 | 使用规则 |
| --- | --- | --- |
| 清单 `runtime.provider.*`、脚本 `provider.*` | 清单 `runtime.*`、脚本顶层方法 | 动态贡献统一为 `dynamicContext`，覆盖原生实现、目录、绑定和观测 |
| `PluginProvider`、`CapabilityProvider`、`ProviderCtx` | 删除聚合类型，脚本用 `PluginEntry`、`VariablesCtx`、`DynamicContextCtx`、`ToolCtx` | 阶段类型可复用公共端口，无独立身份、注册或生命周期 |
| `scope.providerId`、UI 的 `providerId`、`worldProviderId` | `pluginId`、`worldPluginId` | 插件清单自身仍为 `id`，世界引擎 ID 值不变 |
| `runtimeConfig.provider[id]` | `runtimeConfig.plugins[pluginId]` | 会话插件业务配置与预设参与策略独立，禁止组件任意改写 |
| 模板 `providers[id]` | `variables[pluginId]` | 只暴露模板变量，不暴露实例或会话配置 |
| 请求 `providers`、脚本 `definition.providers` | 请求 `plugins`、脚本 `definition.plugins` | 请求限定本次范围，脚本只读本次参与 ID |
| 工具、技能 `{ provider, name }` | `{ pluginId, name }` | 完整插件 ID 和声明原名共同定位，覆盖调用、回放、Hook、观测和资源 |
| 工具结果引用 `{ source, ref_id }` | `{ pluginId, refId }` | 脚本仅引用自身内容，技能助手返回实际技能所有者 |
| 上下文列表与去重 | `pluginId`、`pluginNames`、`{ pluginId, key }` | 仅查已提交有效窗口，按页批量取名，卸载后保留原始 ID |
| UI 选择、组件加载、消息规则 | `{ pluginId, id }` | 插槽、组件、规则 ID 在各自集合内唯一。设置页与资源保留独立所有者绑定 |
| 外层会话事件及订阅过滤的 `provider` | `pluginId` | 平台为 `null`，插件为真实 ID。省略过滤不限来源，事件名数组简写仍只订阅平台 |

插件 ID 沿用 [pluginIdPattern](../../packages/contracts/src/plugin.ts) 的 `publisher/name` 格式。`sr.skills` 仅作下文规定的内置标识。严格校验嵌套对象和引用，不接受混用、额外身份字段或隐式补值。

**保留同名领域。** 模型连接的 `providerId`、事件数据中表示模型供应商的 `RunEvent.provider`、媒体 `providerOptions`、模型 API 路由、React Context 和第三方协议均保持原义。预设顶层 `context` 表达预算，历史 `type: 'context'` 和 `contextIds` 表达记录，`ctx` 为执行环境。逐项判别语义，禁止全仓机械替换。

<a id="selection"></a>
## 3. 参与范围与能力名单

以下类型只展示接受扩展选择的方法所用字段，不改变各方法已有的其他参数或读写语义。

```ts
type PluginRef = { pluginId: string, name: string }
type SkillRef = PluginRef
type ToolRef = PluginRef | {
  builtin: 'sr.skills'
  name: 'read_skill' | 'run_skill_script'
}
type ExtensionSelection = {
  plugins?: string[]
  dynamicContext?: string[]
  tools?: ToolRef[]
  skills?: SkillRef[]
}
type ToolResultRef = { pluginId: string, refId: string }
```

`ToolRef` 的两个分支在运行时严格互斥。内置助手只允许上列两项，不能用于技能引用、插件名单或插件名称表。

1. 根据安装、全局启停、当前实例和会话绑定确定可用范围。预设和请求都不能突破可用范围。预设未限制时默认选取可用的参与插件及其动态上下文、工具，技能按发现规则加载。纯过程 Hook 插件可参与。
2. 先确定 `plugins`，再在其中独立解析 `dynamicContext`、`tools`、`skills`。省略沿用预设，显式名单整项替换，`[]` 清空本项。插件范围收窄时过滤继承自预设的范围外能力。调用方点名范围外、不可用或重复的成员均报错。
3. 动态上下文按插件 ID，工具和技能按完整引用选择。变量依赖只从参与插件解析，必需值缺失时报错。过程 Hook 跟随实际参与和订阅。关闭动态贡献不影响变量、技能主文和 Hook。覆盖只对本次有效。
4. 预设 1.1 的落盘结构、子策略的优先级及无会话任务见 [Q3](questions.md#q3) 和 [Q4](questions.md#q4)。模板只用 `variables`，例如 `<%- variables['sillyrealms/world'].user.name %>`。编译器、运行时、提示、内置模板、世界素材和测试同步切换。旧根 `providers` 作为模板变量引用时拒绝并报告位置，字符串、注释和正文不改写。用户消息和历史不执行模板。依赖分析见 [Q5](questions.md#q5)。

只使用笔记变量，并保留参与插件在当前任务中适用的订阅，可提交以下选择片段。预设指令必须实际读取该变量，且不依赖其他必需来源。

```json
{
  "plugins": ["alice/notes"],
  "dynamicContext": [],
  "tools": [],
  "skills": []
}
```

## 4. 技能主文与助手

[Skills](../../apps/server/src/platform/skills/tools.ts) 直接返回有序主文、预算准入回调与助手候选，由 Session Runtime 交给 Agent。删除合成 Provider，平台不为助手登记插件实例。

- 显式引用助手仍受技能范围、文件存在性、实例和修订约束。`tools: []` 不影响已选主文，`skills: []` 不生成助手。手动点名助手却无可用技能时按能力不可用处理。未选技能、已过期文件和名单外路径不可读取。
- 主文沿用预算、排序、历史保留和可见性。区分自动发现元数据与显式按序加载主文。动态上下文开关不删除技能主文。准入后助手候选和工具预算的最终确定方式见 [Q6](questions.md#q6)。
- 平台合成的技能历史记录保留专用来源 `sr.skills`，列表以 `builtin: 'sr.skills'` 表达，键包含真实技能插件、名称、修订和路径。不得写入 `pluginNames` 或参与名单。
- 模型工具名继续由原始来源值与名称生成，校验冲突、长度及回放一致性。工具结果引用使用实际读取的技能插件 ID，重放已提交结果不要求插件仍在安装。

## 5. 事件、轮次与历史

### 事件与订阅

插件仅提交 `event`、业务 `data`，平台依已绑定实例填入来源、绑定目标和时间。插件不得伪造平台来源。世界卡媒体事件使用世界引擎的 `pluginId`，实际资源所有者保留在事件数据内。Host、SSE、Frame、SDK 和命令分派同步切换。管理控制消息与会话事件严格区分。

```js
session.events.subscribe({ pluginId: 'alice/notes', events: ['notes.ready'] }, listener)
session.events.subscribe({ pluginId: null, events: ['run.completed'] }, listener)
```

事件来源不随会话当前选择改变。过程 Hook 只收本次实际发生的已订阅事件。仅成功正式轮触发 `run.completed`。删除成功后按当前全局登记派发一次 `run.deleted`，与本次 Agent 选择无关。

### 正式轮草稿

每个插件按已绑定命名空间访问 RunData。变量阶段和动态阶段草稿分离，正式受理只提交有效的受理前写入。失败、取消或过期阶段的写入与删除不得泄漏。未执行动态方法时不创建其草稿。

| 动态阶段结果 | 提交处理 |
| --- | --- |
| 成功返回空数组 | 保持该阶段提交资格 |
| 成功但全部命中历史去重 | 保持该阶段提交资格 |
| 临时保留的贡献获准 | 不写历史正文，保留成功阶段写入资格 |
| 可选贡献被预算拒绝 | 按准入结果判断，不以最终消息数代替阶段状态 |
| 非法返回、失败、过期、取消 | 舍弃相应阶段草稿，不污染其他有效写入 |

[现有准入测试](../../apps/server/src/platform/agent/context/dedup.test.ts)覆盖部分边界。混合准入、同键冲突、受理前 Hook 及正式提交时序见 [Q7](questions.md#q7)。临时任务不获得正式轮写权限。通知 Hook、正式结算和删除回调分别按其范围授予并释放端口。

### 历史窗口

去重只读已提交的固定有效窗口，按插件 ID 与键比对，同批未提交条目不会互相抑制。保留原索引及范围查询，去重与列表分页独立。普通来源卸载后显示原始 ID，内置技能按专用分支显示。删除无键旧贡献兼容投影，缺键、缺标题、非法来源及损坏引用显式失败，禁止猜测作者数据。分页接口见 [Q9](questions.md#q9)。

<a id="ui"></a>
## 6. Host 加载组件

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
