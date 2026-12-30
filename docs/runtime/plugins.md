# 插件安装与调用

插件开发工具的安装、生成、检查和打包流程见 [CLI 指南](../plugin-development.md)。本页说明最终包协议、脚本绑定和宿主行为。

## 页面与固定

```json
{
  "specVersion": "0.4",
  "id": "example/memory",
  "version": "1.0.0",
  "name": "记忆管理",
  "pinned": true,
  "pages": {
    "home": "components/pages/Home.tsx",
    "settings": "components/Settings.tsx"
  }
}
```

`pages` 可省略，声明时至少填写一个入口。两个字段各为 components 下单个 TSX 路径，可自建子目录。移除顶层 settings。主页使用主内容区，设置页在管理详情中显示。固定入口优先进入主页，没有主页时进入设置页。两者共用前端 SDK 0.4.0 和同一份数据权限。

`pinned` 是可选布尔值，默认为 false。无页面时不能设为 true。首次安装仍默认停用。启用后按用户固定顺序显示导航，取消后再次固定排到末尾。停用、失败或升级移除页面时保留偏好并隐藏入口。无页面时即使曾经固定也不显示固定开关或打开主页按钮。升级与覆盖保留用户选择，卸载清除偏好，重装重新初始化。

旧清单报告 `PLUGIN_SPEC_UNSUPPORTED`，安装记录、来源和用户数据保留。可通过插件管理升级、覆盖或卸载。

## 声明和启用

插件 ZIP 的根清单 `manifest.json` 使用 `specVersion: "0.4"`，`id` 为 `publisher/name`，`version` 为 SemVer。包至少提供 agents、runtime、pages、ui 之一或含有效技能。路径均相对于包根。页面和组件使用 components 下的 TSX，包内 Agent 使用 agents 下的 JSON，QuickJS 入口使用 runtime 下的 JS。图片等素材可用 sr-asset 地址。

例如一个提供天气和两份 Agent 的包可使用下面的清单。

```json
{
  "specVersion":"0.4","id":"alice/weather","name":"天气","version":"1.0.0",
  "agents":[
    {"id":"guide","path":"agents/guide.json","install":true},
    {"id":"brief","path":"agents/brief.json"}
  ],
  "runtime":{
    "entry":"quickjs","path":"runtime/main.js",
    "variables":["description"],"dynamicContext":true,
    "tools":[{"name":"forecast","title":"预报","description":"读取指定地点的天气","arguments":{"place":"string"}}],
    "hooks":["runSettled"]
  }
}
```

`agents` 中 ID 必须唯一、非空且不含 `#`，与文件内 ID 相同。每个文件遵循 [Agent 定义 1.1](models-and-agents.md#agent-定义)。安装时任一文件无效就拒绝整包。启用后可用 `alice/weather#guide` 和 `alice/weather#brief` 调用原文，仅第一份还会写入可编辑的 `plugin:alice/weather#guide`。无须脚本的包省略 runtime，纯配置和纯 UI 包不启动 QuickJS。

## 绑定运行时

### 使用生成入口

以上清单对应的 TypeScript 源入口使用 `@sillyrealms/plugin-sdk` 0.3.0。生成的 `./generated/runtime` 导出 `defineRuntime` 和类型 `Plugin`。作者只在清单中声明名称、参数、事件和元数据，改完清单后重新生成。

```ts
import { defineRuntime } from './generated/runtime'
import { registerWeather } from './weather'

export default defineRuntime(plugin => {
  plugin.variables(async (_scope, ctx) => {
    const row = await ctx.pluginData.get({scope:'weather', scopeId:ctx.sessionId, key:'today'})
    return {description:row?.value ?? '未记录'}
  })
  plugin.dynamicContext(scope => scope.input.includes('出行')
    ? [{key:'travel', title:'行前提示', content:'提醒玩家留意天气。', retention:'temporary'}]
    : [])
  registerWeather(plugin)
  plugin.hook('runSettled', async (input, ctx) => {
    await ctx.events.emit({event:'weather.finished', data:{status:input.status}})
  })
})
```

在相邻的 `weather.ts` 中显式传入同一个绑定对象。参数 `place` 由清单推导为字符串。

```ts
import type { Plugin } from './generated/runtime'

export function registerWeather(plugin: Plugin) {
  plugin.tool('forecast', async ({place}, _scope, ctx) => {
    const row = await ctx.pluginData.get({scope:'weather', scopeId:ctx.sessionId, key:place})
    return row ? {text:String(row.value), references:[{refId:place}]} : {text:'暂无记录'}
  })
}
```

使用 JavaScript 时仍可导入同一个生成入口。在 `weather.js` 的辅助函数上方写 `/** @param {import('./generated/runtime').Plugin} plugin */`，启用 `allowJs` 和 `checkJs` 即可检查名称和参数。运行时无需导入 `Plugin`。

生成入口只调用 [SDK 的 createDefineRuntime](../../packages/sr-plugin-sdk/src/define-runtime.ts)，传入 `variables`、`dynamicContext`、`tools` 的名称和参数类型、`hooks`。工具标签、描述等展示信息仍由清单提供。构建时将模块和 SDK 实现打包为清单 `runtime.path` 指向的单个 JS 表达式。宿主不安装作者依赖，也不加载 TypeScript 源文件。

每次 `defineRuntime(setup)` 都同步构造独立的 `PluginEntry`。检查包和运行脚本都可能重新求值，不能依赖 setup 只执行一次或使用全局注册表。setup 不返回值，不能异步初始化。它返回或抛错后绑定立即关闭，保留引用也不能延迟追加。业务处理函数可以异步执行。声明变量时绑定一次 `variables`，声明动态上下文时绑定一次 `dynamicContext`。每个工具和每个订阅的 Hook 各绑定一次。遗漏、未声明、重复、非函数绑定均报错，按名称和清单位置定位，如 `tools.forecast` 对应 `runtime.tools[0].name`。构造时不执行处理函数。

例如清单已声明第一个工具 `forecast`，缺少对应绑定会提示 `Missing handler tools.forecast at manifest.json: runtime.tools[0].name`。宿主对可核对的签名错误报告 `PLUGIN_DECLARATION_MISMATCH`，附上 `packageField`、`exportName` 和 `reason`。修正清单或对应绑定后重新检查。

### 直接编写表达式

也可直接交付以下 `runtime/main.js`。外层括号让对象成为独立表达式，求值结果符合 [PluginEntry](../../packages/sr-plugin-sdk/src/runtime.ts)，使用同一份清单。

```js
({
  async variables(scope, ctx) {
    const row = await ctx.pluginData.get({scope:'weather',scopeId:ctx.sessionId,key:'today'})
    return {description: row?.value ?? '未记录'}
  },
  dynamicContext(scope) {
    if (!scope.input.includes('出行')) return []
    return [{key:'travel', title:'行前提示', content:'提醒玩家留意天气。', retention:'temporary'}]
  },
  tools: {
    async forecast({place}, scope, ctx) {
      const row = await ctx.pluginData.get({scope:'weather',scopeId:ctx.sessionId,key:place})
      return row ? {text:String(row.value),references:[{refId:place}]} : {text:'暂无记录'}
    }
  },
  hooks: {
    async runSettled(input, ctx) {
      await ctx.events.emit({event:'weather.finished',data:{status:input.status}})
    }
  }
})
```

未提供的类别应同时省略声明与实现。变量名列表、工具名和事件名不得重复，动态上下文只声明 `true`。工具参数为必填名称到 string、number、boolean 的映射。变量返回 JSON 对象，可只提供声明键的子集，也可以返回空对象。返回额外键会在实际求值时报 `UNDECLARED_VARIABLE`，模板读取缺失值仍按模板规则处理。工具返回 `text`，可附 `data`、`summary` 和仅含 `refId` 的引用，归属由宿主填写。两种写法最终都经过同一 QuickJS 沙箱。宿主核对导出与清单一一对应，检查后立即释放。仅通过 TypeScript 检查不能代替宿主校验。每次调用使用独立 Worker 和虚拟机，禁止系统模块、文件和网络。取消会终止执行。跨次数据保存在宿主存储。

安装后先启用，再在预设的 `plugins` 中显式加入 `alice/weather`。指令或使用中的世界资料可以引用 `<%- variables['alice/weather'].description %>`。执行开始按预设顺序绑定已启用插件的推理能力，未引用变量时不调用变量函数。预设依赖只控制模板变量、动态上下文、工具和技能。已启用实例的 Hook、UI 和组件主动调用独立生效。组件调用 `run` 或 `execute` 使用目标预设的依赖。包内预设若要使用本插件的推理能力，也须在自己的 `plugins` 中显式列出本插件。

变量、动态上下文和工具收到 `scope` 与 `ctx`。前者含 `providerType: 'plugin'`、完整 `providerId`、执行与目标信息、输入、模型及定义的 id 和 name。后者的 `runtimeConfig` 只投影会话的 agentId、apiModelConfigId、thinkingLevel。实际执行的定义以 `scope.definition.id` 为准。`ctx.world` 为绑定的 `{worldId,userCharacterId,openingId}` 或 null，可读取这三个 ID 与是否使用世界推理能力无关。脚本拿不到宿主凭据和未投影的世界原文。

React 组件和插件页面通过 Hook `useSRPlugin().pluginData` 使用 get、list、set、delete。会话组件通过 `useSRRunAPI()` 的 getData、queryData、setData、deleteData 访问本来源数据。单条读写指定 runId 和 key，version 为 0 表示预期不存在，正数须匹配现有版本。删轮级联删除附属数据。

主页和设置页没有当前会话。插件可自行在 PluginData 维护已记录的存档目录，选中目标后挂载读取组件。两种页面仅提供本插件跨档只读查询，无世界或存档枚举、轮次正文及跨档写删能力。平台处理绑定和授权，作者不接触凭据。

```tsx
import {useSRRunAPI} from '@sillyrealms/sdk'
import {useEffect, useState} from 'react'

export default function SceneCount({sessionId}: {sessionId: string}) {
  const runs = useSRRunAPI({sessionId})
  const [label, set] = useState('')
  useEffect(() => {
    const request = new AbortController()
    const {signal} = request
    set('')
    runs.queryData({key:'scene', limit:20}, {signal}).then(page => {
      if (!signal.aborted) set('本页记录 ' + page.items.length)
    }).catch(() => { if (!signal.aborted) set('读取失败') })
    return () => request.abort()
  }, [runs])
  return <span>{label}</span>
}
```

`getData({runId,key})` 在轮次存在但缺键时返回 null。`queryData({threadId,key,limit,cursor})` 按轮次从新到旧返回 items 和 nextCursor，默认 main，每页默认 32 条、最多 100 条。下一页传回非空 nextCursor。新增轮次需从首屏刷新，边界轮删除、目标变化或服务重启导致 INVALID_CURSOR 时也要重查首屏。存档切换后旧读取对象仍指向原存档。

变量、动态上下文和临时工具可用 `ctx.pluginData.get/list`，正式工具另有 set 和 delete。所有插件 Hook 都可读写 pluginData，正式执行中的 Hook 还可读写绑定的 RunData。临时执行的步骤 Hook 只可查询历史轮次的 RunData。PluginData 由插件 ID、scope、scopeId、key 定位，与存档生命周期独立。更新和删除可传 ifMatch 的字符串行 ID 和数字版本。已提交操作不会因后续工具失败回滚。

## Hook 名称和触发资格

清单 `runtime.hooks`、`plugin.hook(name, handler)` 和对象表达式的 `hooks` 键均使用下表的新名称，区分大小写。输入及上下文以 [Hook 契约](../../packages/contracts/src/hooks.ts) 为准。旧名列只供作者迁移源码，不接受别名或混用。升级时同步更新清单版本、订阅数组和实现，再重新生成并构建。不要批量改写前端事件字符串。

| 旧 Hook | 现行 Hook | 触发范围 | 触发时机及关键输入 |
| --- | --- | --- | --- |
| `UserPromptSubmit` | `userPromptSubmitted` | 正式 | 取得 Thread 写入凭证后、受理前，含 `input`，尚无正式 `runId` |
| `RunAccepted` | `runAccepted` | 正式 | 受理事务提交后，含 `contextIds`、`userEntryId` 和 `tipEntryId` |
| `MessageCommitted` | `messageCommitted` | 正式 | 用户、助手或工具结果记录提交后，含 `entryId`、`role`、`status` |
| `PreCompact` | `beforeCompaction` | 步骤 | 实际开始压缩时，含范围、触发阶段与预算 |
| `PostCompact` | `afterCompaction` | 步骤 | 压缩成功后，含范围、`persisted` 和 `entryId`，临时压缩不落库 |
| `PreModelRequest` | `beforeModelRequest` | 步骤 | 每次初始、续调或压缩请求前，含 `requestIndex`、`phase` 和 `modelId` |
| `PostModelRequest` | `afterModelRequest` | 步骤 | 模型请求结束时，报告成功、失败或取消，可含用量和错误码 |
| `PreToolUse` | `beforeToolUse` | 步骤 | 实际执行工具前，含原始 `toolRef`、`toolCallId` 和参数 |
| `PostToolUse` | `afterToolUse` | 步骤 | 工具处理结束时，报告成功、失败或中断，可含摘要和错误码 |
| `Interrupt` | `runInterruptRequested` | 正式 | 匹配当前任务的主动停止请求首次成功标记时 |
| `Stop` | `runSettled` | 正式 | 终态落库并释放凭证后，含 `completed` 或 `stopped`、停止原因和用量 |
| `run.completed` | `runCompleted` | 正式成功 | 原轮正常完成后异步处理，可读取最终正文并追加一次推理 |
| `run.deleted` | `runDeleted` | 删除 | 删除正式尾轮的最外层事务提交后，含被删除轮次 ID，无消息正文 |

- **正式**指 `agent.run`。**步骤**适用于正式执行和有会话的 `agent.execute`，仅在实际发生相应步骤时通知。无会话执行、`agent.complete` 和完成回调的追加推理不触发这些 Hook。
- 执行开始时固定已启用、加载成功且订阅对应事件的实例。仅订阅 Hook 的插件也有资格。普通通知不等待业务结果，不能通过返回值否决、重写或重试主任务。分派顺序不保证回调完成顺序。删除按删除提交时的实例单独派发。
- `runSettled` 和 `runCompleted` 是两次独立通知。主动中断、长度截断、模型失败等只要成功写入停止终态就有前者，没有后者。受理前失败、终态事务失败、开局和启动恢复均不会补发成功通知。
- 组件仍订阅平台会话事件 `run.completed`、`run.stopped`、`run.deleted`。插件通过 `ctx.events.emit` 发布的业务名如 `weather.finished` 也保持不变。发布事件不会调用服务端 Hook。

## Hook 发布会话事件

执行类 Hook 在有会话时可使用 `ctx.events`。删除 Hook、变量、动态上下文、工具和组件没有发布入口。在回调结束前等待发送完成。

```ts
import type { LifecycleHooks } from '@sillyrealms/plugin-sdk'

const hooks: LifecycleHooks = {
  async runSettled(input, ctx) {
    await ctx.events.emit({
      event: 'quest.checked',
      data: { status: input.status }
    })
  }
}
```

`emit` 只接受这两个字段。名称匹配 `^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*$`，不能含斜杠、换行或空段。管理控制名 `session.event`、`session.deleted`、`trace.changed`、`plugins.changed`、`world.changed` 禁止发布。`run.completed`、`state.changed` 等普通名称可用，按结构化来源区分。`data` 必须是 JSON 对象，完整放进 `data.payload`。宿主填写根字段 `provider` 和 `data` 中的 `sessionId`、毫秒时间戳 `timestamp`、已知的 `threadId` 和正式受理后的 `runId`。同一会话内的所有组件都能读取公开通知，请勿发送凭据、推理上下文或私有存档全文。

## 订阅会话事件

`useSRSessionEvents().subscribe` 返回取消函数，组件卸载时也会释放。对象里的两个条件可以独立省略，同时提供时必须都匹配。来源精确匹配，事件名数组非空，重复名称只触发一次。数组简写只订阅平台事件，继续按名称推导业务字段。

```ts
const events = useSRSessionEvents()
useEffect(() => events.subscribe(
  {provider: {providerType:'plugin',providerId:'demo/quest'}, events: ['quest.checked']},
  ({data}) => {
    if (data.threadId === 'main' && data.runId) refresh(data.runId)
  }
), [events, refresh])
```

| 订阅 | 范围 |
| --- | --- |
| `subscribe(fn)` 或 `subscribe({}, fn)` | 当前会话全部公开事件 |
| `subscribe({provider:{providerType:'world',providerId:world.worldId}}, fn)` | 当前世界安装产生的媒体事件 |
| `subscribe({events:['state.changed']}, fn)` | 各来源的同名事件 |
| `subscribe(['run.completed'], fn)` | 仅平台正式完成通知 |
| `subscribe({provider:{providerType:'plugin',providerId:'demo/quest'}, events:['tts.completed']}, fn)` | 该插件的语音完成通知及同名 Hook 事件 |

图片和语音事件使用 `image` 或 `tts` 加 `.created`、`.persisted`、`.completed` 或 `.stopped`。平台事件的 `provider` 为 null。媒体和插件通知的 `provider` 含 `providerType`、`providerId`，分别为 world 与安装 ID，或 plugin 与完整插件 ID。媒体通知用 `data.invocationId`、`componentId`、`seq` 和各阶段业务字段关联结果。同来源 Hook 的业务数据始终位于 `data.payload` 中，无法指定顶层调用 ID。详见[会话事件](session-runtime.md#会话事件)。

## 技能文件和执行权限

平台只发现 `skills/<name>/SKILL.md`。UTF-8 主文以 YAML 头开始，描述和正文均须非空。省略 name 时使用目录名，显式名称须与目录一致。名称长度 1 到 64 个字符，使用小写字母和数字，可用单个连字符分隔各段。`disable-model-invocation` 是可选布尔值，默认 false。支持 BOM 与 CRLF。忽略隐藏项和无主文目录。

索引包含主文、references 和 assets 内的普通文件、scripts 直属的 `[a-z][a-z0-9_-]*.js`。安装预检核对包内路径、编码和摘要，不执行技能脚本。发布时改绑最终目录。更新发布后，进行中的任务保留原文件索引和文件，任务结束后回收。读取只接受当前授权索引中的完整虚拟地址，重新核对文件摘要。主文、引用、模板及 JS 源码均可能被模型阅读，包内请勿放入私密数据。

下文使用内部原名，模型声明遵循[工具命名](../authoring.md#工具名称)。`read_skill` 按请求顺序读取 1 到 16 项，结果为 JSON 文本，二进制资产只返回元数据。`run_skill_script` 通过独立 QuickJS Worker 处理指定脚本和 JSON 对象。无宿主文件、网络、会话写入或插件数据权限。每次读取文本、单份脚本、脚本输入和输出各上限 512 KiB，脚本累计读取本技能资源上限 2 MiB。每个服务最多同时运行两个技能脚本，每个来源实例串行，排队上限分别为 64 和 16，排队时间计入 10 秒期限。超额可返回 busy、too_large。执行错误、调用方取消及加载失效分别处理。

只将预设显式依赖且已启用的插件技能纳入本次调用。`disable-model-invocation: true` 的技能不向模型开放。存在可用技能时，由 `read_skill` 提供目录，模型按需读取正文。脚本工具仅在存在可执行脚本时提供。平台不预先追加技能主文，调用请求也不能指定技能。示例见[创建扩展](../authoring.md#给插件添加-skill)。

## 上下文中的 RunData

`variables(scope, ctx)` 和 `dynamicContext(scope, ctx)` 的 `ctx.runData` 绑定本次会话、Thread 和插件 ID。它与同插件会话组件的 `useSRRunAPI()` 共用数据。脚本不能传入 namespace、sessionId 或 threadId。工具没有这个入口。变量和上下文的 `ctx.pluginData` 仍为只读。无会话的执行没有 RunData。

| 操作 | 正式 `ctx.mode === 'run'` | 临时 `ctx.mode === 'execute'` |
|---|---|---|
| `get({key, runId})` | 指定历史轮或本轮，省略 runId 默认本轮 | 必须指定历史轮 |
| `page({key, limit, cursor})` | 本次历史窗口内有该 key 的轮次，不含本轮暂存值 | 同左 |
| `set({key, value, version})` | 写入本轮，返回 `{key, value, version}` | 无此方法 |
| `delete({key, version})` | 删除本轮的键，返回 `{deleted}` | 无此方法 |

`get` 返回 `{key, value, version}`，键不存在时返回 null。写入值可以是任意 JSON。可选 version 表示期望的当前版本，0 表示键不存在。首次写入版本为 1，覆盖递增，删除后重新写入从 1 开始。版本冲突时调用被拒绝，已暂存的值不变。

`page` 按轮次从新到旧返回 `{items, cursor?}`。每项含 runId、key、value、version。limit 默认 32，范围 1 到 100。续页传回原 cursor，仅限此次调用和同一 key。末页省略 cursor。历史上界固定，已存在的键值仍可能被同来源的其他调用修改。按 key 查到的是最近包含该键的轮次，可能跳过无值的轮次。

```ts
const entry: PluginEntry = {
  async dynamicContext(scope, ctx) {
    const key = 'scene'
    const {items} = await ctx.runData.page({key, limit: 1})
    const value = items.length ? items[0]!.value : {location: '起点'}
    if (ctx.mode === 'run') {
      await ctx.runData.set({key, value, version: 0})
    }
    return [{key, title: '场景状态', retention: 'temporary', content: JSON.stringify(value)}]
  }
}
```

正式调用中 `scope.executionId` 即本轮 runId。此时尚未创建数据库记录。变量阶段的每次成功操作立即可读，变量函数随后报错或返回无效值仍保留已成功的操作。上下文从变量阶段的最终值开始，可以覆盖或删除。只有返回合法数组并通过接纳判断才采用上下文改动，普通空数组也有效。异常、超时或无效返回仅丢弃上下文改动。每个阶段结束后其端口失效。受理时每个键只写入一次，保留已返回的版本号。受理前取消或受理事务失败不留记录。受理后的模型失败不撤销本轮数据，删除 Run 时级联清除。脚本自行决定提供给模型的内容，存储操作不会自动改变提示词。

## 上下文贡献与历史查询

`dynamicContext` 可直接返回候选。开启 `dedup` 后，平台按绑定的 providerType、providerId 和区分大小写的 key，在当前 Thread 受理前的有效历史中判重。默认关闭。同批候选互不排除。临时贡献只参与本次推理，正式接纳的 history 贡献会进入存档。

```ts
return [{
  key: 'town:port', title: '港口', detail: '已到达港口',
  retention: 'history', content: '港口在城北。', dedup: true
}]
```

key 不能留首尾空白。title 和 content 必须包含非空白文字。detail 为可选纯文本，空白时省略。title 和 detail 会展示给玩家，只有 content 作为消息正文送入模型。未知字段（含 ext_data）使该来源本批无效。私有状态可使用 PluginData 或 RunData。

需要自行决策时，先取 `const {providerType, providerId} = scope`，再调用 `await ctx.history?.page({view:'effective', type:'context', provider:{providerType,providerId}, limit:32})`。view 可选 effective 或 full。type 可选 message、context 或 compaction。只有 context 可以按 provider 过滤，只有 message 可以按 role 过滤。过滤在分页前执行，按时间正序读取。续页带回 cursor 和相同的过滤条件，游标限当前窗口。

## Hook 中的数据读写

执行类 Hook 获得两组异步存储方法。删除 Hook 只获得 pluginData。只声明 hooks 的插件也能使用，每次调用传一个对象。宿主按登记的插件 ID 隔离两种存储，禁止指定其他插件或其他轮次作为写入目标。

| 入口 | 方法 | 生效范围 |
| --- | --- | --- |
| `ctx.pluginData` | get、list、set、delete | 插件私有数据。所有 Hook 均可读写，独立提交，按需传 `ifMatch: {id,version}` |
| `ctx.runData` | get、page、set、delete | 绑定本次正式执行的原轮。省略 runId 读取本轮，历史读取不超过受理前的上界。写入可传 version |

`userPromptSubmitted` 的执行与 Provider 准备并行。受理前已完成的 RunData 写入与变量阶段共享准备值，随受理提交。若 dynamicContext 正在覆盖同一个键，为防止覆盖已暂存的版本，提交前该 Hook 再改此键会被拒绝。受理失败不会留下轮次数据，独立的 PluginData 写入仍保留。不要依赖 Hook 在变量或上下文之前完成。

受理后，包含延迟执行的 `userPromptSubmitted` 在内的 Hook 直接读写原轮。执行中、停止后和正常完成后都沿用该目标。下一轮开始不会改变目标。删除原轮后无法再操作它。每次调用应在回调内 await，回调结束或实例失效后权限关闭。不同回调可能并发，修改同一键前请读取版本并处理冲突。

有会话的临时 `execute` 也可触发模型、压缩和工具通知。此时 `input.mode` 为 `execute`，PluginData 可读写。RunData 只允许 `page` 或显式 `get({key,runId})` 查询本次执行历史，隐式读取、set 和 delete 会被拒绝。无会话执行不分派这些插件通知。

```js
// 在 runtime.hooks 中声明 runSettled
async function runSettled(input, ctx) {
  const group = {scope: 'session', scopeId: input.sessionId}
  const settings = await ctx.pluginData.get({...group, key: 'settings'})
  if (settings?.value?.record === false) return
  const saved = await ctx.runData.set({
    key: 'result', value: {status: input.status, reason: input.stopReason}, version: 0
  })
  await ctx.pluginData.set({...group, key: input.runId, value: saved.version})
}
```

两次写入独立提交。示例中的插件记录按轮次 ID 命名，删除轮次不会自动删除这份 PluginData。只需要随轮次清理的数据使用 RunData 即可。

## 删除事件 Hook

在 `runtime.hooks` 声明 `"runDeleted"` 并导出同名函数。插件启用并成功加载后，插件可收到所有会话、所有 Thread（包括私有对话）的正式尾轮删除通知。无需打开页面、选中插件或配置模型。重新生成删除原轮也会通知。删除整个对话或会话不逐轮通知。安装预览和详情展示此范围，预设不提供删除通知开关。

```js
({
  hooks: {
    async runDeleted({sessionId, threadId, deletedRunId}, {pluginData}) {
      const key = {scope: 'run-index', scopeId: sessionId, key: deletedRunId}
      const row = await pluginData.get(key)
      if (row && row.value.threadId === threadId) {
        await pluginData.delete({...key, ifMatch: {id: row.id, version: row.version}})
      }
    }
  }
})
```

输入是冻结的 [RunDeleted](session-runtime.md#删除尾轮)。回调可能晚于下一轮开始，按 deletedRunId 清理。上下文含 sessionId、signal、本插件可读写的 pluginData、world 和只读 state。无法访问正文、历史、runData、events 或 agent。原轮 RunData 已级联清除，迟到的写入会失败。插件私有数据独立保留。更新关联行时传 ifMatch，避免旧任务无条件写入重新创建记录。

最外层事务提交后，每个已登记实例最多分派一次。停用期间不补发，替换后不转交新实例。删除通知复用普通通知队列，每实例最多 16 个待完成删除任务，含排队限时 10 秒。超时、饱和或失败不影响删除和后续生成。完成回调单独计数。后台任务占用参与退役、带数据卸载保护、关服取消与升级前的两次忙碌检查。

## 完成事件 Hook

在 `runtime.hooks` 中声明 `"runCompleted"` 并导出同名函数。下面的示例同时在 `runtime` 中声明 `"dynamicContext": true`。启用且被预设显式依赖时，动态上下文方法才会写入本轮任务数据。完成事件另按订阅分发，未依赖本插件时也可能收到，此时示例会跳过不存在的记录。每个订阅实例在正式执行成功后最多处理一次。每个完成回调有独立的 60 秒总期限，含追加推理与处理，超时记录 `HOOK_TIMEOUT`。取消、并发和回收见[会话与执行](session-runtime.md)。普通 `runSettled` 报告结束原因。平台会话事件 `run.completed` 独立发送，前端无需等待插件处理。

```js
({
  async dynamicContext(scope, ctx) {
    if (ctx.mode !== 'run') return []
    const { items } = await ctx.runData.page({ key: 'quest', limit: 1 })
    await ctx.runData.set({ key: 'quest', value: items[0]?.value ?? { done: false }, version: 0 })
    return []
  },
  hooks: {
    async runCompleted(input, ctx) {
      const row = await ctx.runData.get({ key: 'quest' })
      if (!row || row.value.done || !input.assistantText) return
      const reply = await ctx.agent.complete({ instruction: '任务本轮明确完成时回答 yes，否则回答 no。' })
      if (reply.text.trim() !== 'yes') return
      const saved = await ctx.runData.set({ key: 'quest', value: { done: true }, version: row.version })
      await ctx.events.emit({ event: 'quest.changed', data: { version: saved.version } })
    }
  }
})
```

`input` 包含 sessionId、threadId、runId、executionId、agentId、timestamp、固定的 `mode: 'run'`、玩家正文 userText 和最终可见正文 assistantText。只有服务端实现能取得这份输入。回调中的 `ctx.runData.get({key})` 固定读取原轮，每次写入直接提交。`page` 沿用受理前的历史上界。分析前先读取版本，分析后带该版本提交。每次成功提交独立生效，后续失败或通知失败不会回滚。需要原子更新的字段应放在同一个值中。删除原轮和版本冲突会阻止过期写入。

`ctx.agent.complete` 只接受一条非空 instruction。宿主复用最后一次叙事请求的结构化输入、原工具声明与模型，追加最终助手回复和这条 user 指令。成功时返回 text、固定为 stop 的 finishReason 和独立 usage。临时指令和分析结果不进入历史。每轮每个来源实例只有一次有效调用机会，失败也消耗次数。超预算、连接失效、模型变化、工具调用、截断和请求异常均会失败，不压缩、不执行工具、不重试。多个来源可能分别产生费用。详情见[后台观测](trace.md#完成事件与分析请求)。

## 安装与更新

安装来源由平台写入 `plugins.source`，清单不能指定。任何发布者遵守同一套规则。世界能力由 World 直接提供，无插件安装记录。

| 来源 | 认定与更新 |
| --- | --- |
| `github` | 通过 GitHub 入口安装或从发行索引 `preinstalledPlugins` 预装。绑定公开仓库和正式 Release 的实际提交 |
| `local` | 手动导入的 ZIP，包括用户从 GitHub 下载后上传的 ZIP |

预装原件及版本见[发行清单](../../distribution/manifest.json)。插件发行版本与清单协议版本分别校验。

宿主只接受当前清单版本。已安装旧包保留原安装记录、文件和私有数据，启动不改写包，不登记旧脚本或 UI，提示插件协议不受支持（`PLUGIN_SPEC_UNSUPPORTED`）。用户可确认安装更新后的兼容包或卸载。作者迁移步骤见 [Hook 名称和触发资格](#hook-名称和触发资格)。

启动加载未删除的安装，再按完整 ID 检查工作区首次登记时待处理的预装项。新增清单项只影响新工作区。只有从未写入安装记录的 ID 才有预装资格。发行输入锁定数字仓库 ID、仓库全名、正式版本、提交和 ZIP 摘要。宿主本地核验摘要、包清单及运行时，按普通 GitHub 来源安装。预装不覆盖已有定义。单项失败记录 `PLUGIN_PREINSTALL_FAILED`，下次启动重试。清单 ID 必须唯一。

平台升级不会借预装覆盖已有版本、换源、修复加载失败的包、恢复已卸载插件或重置启停选择。从预装清单中移除一个插件不会卸载它。用户仍可自行更新或换源。

首次安装、预装、卸载后重装一律关闭。通过 `PATCH /api/v1/plugins/:publisher/:name/enabled` 提交 `{"enabled":true}` 或 `{"enabled":false}`，一次启停整个插件。启用成功后开放已声明的设置、UI、包内预设和订阅。覆盖和升级保留整包启用状态，失败时保留原安装。

插件管理页从已校验的目录生成只读能力标签。模板变量、动态上下文、工具、技能、Hook、组件、消息规则和预设各显示至多一个标签。组件标签要求存在插槽挂载或使用组件的消息规则。插件设置有单独入口，仅供设置使用的组件不计入能力。查看标签不启动脚本。V11 保留 `plugins.disabled_capabilities` 原有列和约束，安装、管理与执行均不读取或更新其内容。

管理列表和舞台插件先列 GitHub 再列本地，组内按完整 ID 升序。世界卡声明在插件之前。同一来源按声明顺序。玩家可另设消息规则顺序，推理依赖顺序由预设的 `plugins` 数组控制。

停用和替换使旧的会话组件身份失效，已启动的 Agent 任务及回调继续使用原绑定，详见[执行范围](session-runtime.md#调用)。启动只打开已提交版本，异常包可由玩家主动重载。Host 按 pages 中的入口读取各自的组件图。会话只加载清单 ui 声明的组件，插件页面不触发会话 UI。

## 公开仓库与版本

插件 ID 必须符合 [`publisher/name` 契约](../../packages/contracts/src/plugin.ts)。GitHub 预检和启动检查都读取仓库 API 的 `full_name`，只将该值转为小写，再与根清单的 `id` 逐字比较。例子中 `SillyRealms/VN` 要求 `sillyrealms/vn`。不符合格式或名称不一致的 ID 会在下载整包前被拒绝。本地 ZIP 校验 ID 格式，不验证发布者或仓库归属。

指定目标和检查更新还校验安装时记录的数字仓库 ID。仅大小写变化不影响绑定。改名、转移造成全名不符，或同名重建导致数字 ID 变化，均停止原更新流程。没有仓库别名或自动修改插件 ID 的路径。

仓库根目录交付一个可用插件。GitHub 入口接受 `https://github.com/owner/repo`，允许末尾斜线或 `.git`。只取 GitHub 指定的最新正式 Release。标签必须为 `v` 加完整清单版本，轻量和附注标签均解析到实际提交。仓库信息与最新正式 Release 并行读取。每次预检均复核仓库身份和标签指向。指定插件更新时，若本进程已为该安装核验过同一提交的清单，则复用这份清单，否则按提交读取。通过校验后直接从 `https://codeload.github.com/<owner>/<repo>/legacy.zip/<commit>` 下载该提交的快照，拒绝重定向。解压后再比对包内清单。不下载 Release 附件，不回退到默认分支，不执行安装脚本。单独推送提交或标签不会发行新版本。

`version` 和可选 `minHostVersion` 使用 SemVer 2.0。宿主兼容版本为 `0.1.0`。数字段按数值比较，预发布版低于同主次修订号的正式版，构建元数据不参与优先级。GitHub 排除草稿和预发布，清单也必须声明正式版。本地 ZIP 可用于开发预发布版本。ZIP 根目录直接有清单或仅有一层统一的外包装目录。最多 4,096 个条目、64 MiB 压缩、256 MiB 解压、256 KiB 清单。拒绝加密、符号链接、特殊文件、冲突路径和无效校验值。

## 确认与覆盖

[管理接口](server.md)先静态预检再发布。最多两个并行获取或等待确认的包。服务端保留原文件和一次性凭证 10 分钟，取消、过期、关闭和异常均回收。预检核对声明、技能和随包预设，确认后才做运行时校验。发布不重新下载。同 ID 从 GitHub 切换到本地 ZIP、从 ZIP 切回 GitHub，或同名重建后绑定新的数字仓库 ID，都须通过「安装插件」确认换源。指定目标不能换源。更高版本升级，同级重装，更低版本降级。确认按钮标明本次操作，说明区统一展示免责声明。

相同 ID 共享原私有数据。确认与提交之间若已装插件、启停、随包预设版本或引用范围变化，重新预检。只更新内存候选不会使确认失效。插件和随包预设共用短事务。旧实例退出前仍持有其文件。作者应考虑并行的新旧任务可能使用同一私有存储。

## 卸载与历史数据

用户可以直接卸载 GitHub 和本地插件，包括已停用或加载失败的项。管理端以本次安装的标识复核目标，同 ID、同版本覆盖也会产生新标识。卸载不执行插件代码。

| 操作 | 安装包与能力 | 设置与私有数据 |
| --- | --- | --- |
| 停用 | 保留安装，新任务不使用 | 保留 |
| 卸载 | 注销、软删除安装记录并清除内存候选，最后一个使用者退出后释放文件 | 默认保留 |
| 卸载并删除数据 | 同普通卸载。仍有任务或回调占用时整项拒绝 | 在软删除安装记录的同一事务内按完整 ID 清除所有作用域 |

普通卸载不主动停止或重试已开始的任务。删除数据前同步检查同一来源全部尚存的登记实例，包括已停用、被替换或已退出登记的版本，以及已排队的完成回调。运行时只报告占用，插件模块控制卸载。文件移到独立目录后再提交。提交前失败恢复文件，提交后清理失败单独记录。管理订阅更新可升级数，同时通知会话刷新 UI 目录。卸载不写预设、历史会话、消息或 RunData。

卸载在 `plugins` 保留 ID、版本及来源，将 `deleted` 置为 1、`enabled` 置为 0。两种卸载都保留该记录。列表、启停、检查更新和运行时只处理 `deleted = 0` 的记录。已删除记录不参与版本和来源比较，重新安装时只显示待安装版本，成功后覆盖原记录并将 `deleted` 重置为 0。

再次安装同 ID 插件使用普通安装确认，默认关闭，已有定义依赖保持原样。插件 ID 不证明作者身份。各渠道的预检结果都包含是否保留私有数据，确认页不单独展示此项。旧任务仍有可能继续写入。新旧插件版本的数据兼容由插件作者负责。即使清除私有数据，原会话中的轮次数据仍遵循已有访问规则。

## 启动检查

每次服务就绪后，对来源绑定有效的 GitHub 安装检查一次，包括停用或加载失败的项。每次最多并行两项。只读取发行元数据与根清单，不下载 ZIP。单项异常跳过。限流时停止本批调度并取消在途请求。无定时轮询，刷新管理页、恢复窗口和手动启停不会重新检查。关服取消在途请求。

`plugins.metadata` 只保存安装事实。本地为 `{}`，GitHub 为 `repositoryId`、`repository`、`commit`。只有仓库、标签和插件身份均有效，提交不同，版本更高且兼容，才会在当前进程创建候选。管理接口返回可选 `upgrade: {version, notes?}`，发行说明按纯文本展示。安装替换或卸载后丢弃对应候选，迟到的响应不能写入新安装。失败、限流、无升级、协议不兼容都不保存检查结果。重启不复用任何候选。手动升级仍须独立预检和用户确认。

## 组件文件访问

[useSRAssetAPI](../authoring.md#访问随包文件与上传文件) 可浏览当前世界与已启用且加载成功的插件包。插件无需挂载 UI 或提供模型上下文。显式来源只访问该包 `assets/` 下的普通文件，排除平台保留产物。该目录可被其他组件发现，请勿放入私有数据。上传和生成文件只通过自身省略来源的 URI 查询或读取，写入也始终归调用方。

## 世界定义与状态

变量、动态上下文、工具和服务端 Hook 可读 `ctx.world`，无绑定时为 null。该对象含[完整世界定义](world-capabilities.md#模板变量)和存档绑定。推理是否打开 useWorld 只影响预设的世界能力。临时 execute 和 runDeleted 的 `ctx.state` 只允许 query。正式 run 可用 update。没有世界绑定时状态操作失败。

```ts
const target = { scope: 'run', runId: input.runId } as const
const [balance] = await ctx.state.query(target, ['gold'])
if (balance?.value !== undefined) {
  const [result] = await ctx.state.update(target, [{ path: 'gold', value: 400 }])
  if (!result?.success) throw Error(result?.errorCode ?? 'STATE_UPDATE_FAILED')
}
```

平台绑定会话、当前线程和可读上界，省略 threadId 即使用该线程。查询省略 runId 取上界内最近实存值。写入只接受已有轮次。更新使用绝对值，遵循[世界状态约束](world.md#状态读写)。其他插件可以读取这些公开值，各自的私有 RunData 仍按插件隔离。
