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

`pages` 可省略，声明时至少填写一个入口。两个字段各为 components 下单个 TSX 路径，可自建子目录。移除顶层 settings。主页使用主内容区，设置页在管理详情中显示。两者共用前端 SDK 0.6.0、Frame 16 和同一份数据权限。

`pinned` 是可选布尔值，默认为 false。只有声明 `pages.home` 的插件才能设置 `pinned: true` 或由用户固定到导航栏。仅提供 `pages.settings` 时，请省略 `pinned` 或设为 `false`，启用后从插件管理的「插件设置」进入。

首次安装默认启用。启用后按用户固定顺序显示导航，点击固定入口始终打开主页。取消后再次固定排到末尾。停用、加载失败或升级移除主页时保留固定偏好并隐藏导航入口，主页恢复后按原顺序显示。升级与覆盖保留用户选择，卸载清除偏好，重装重新初始化。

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
    "hooks":["agentFinished"]
  }
}
```

`agents` 中 ID 必须唯一、非空且不含 `#`，与文件内 ID 相同。每个文件遵循 [Agent 定义 1.1](models-and-agents.md#agent-定义)。安装时任一文件无效就拒绝整包。启用后可用 `alice/weather#guide` 和 `alice/weather#brief` 调用原文，仅第一份还会写入可编辑的 `plugin:alice/weather#guide`。无须脚本的包省略 runtime，纯配置和纯 UI 包不启动 QuickJS。

## 绑定运行时

### 使用生成入口

以上清单对应的 TypeScript 源入口使用 `@sillyrealms/plugin-sdk` 0.4.0。生成的 `./generated/runtime` 导出 `defineRuntime` 和类型 `Plugin`。作者只在清单中声明名称、参数、事件和元数据，改完清单后重新生成。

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
  plugin.hook('agentFinished', async (param, ctx) => {
    if (ctx.execution.mode !== 'run' || !ctx.events) return
    await ctx.events.emit({event:'weather.finished', data:{status:param.status}})
  })
})
```

在相邻的 `weather.ts` 中显式传入同一个绑定对象。参数 `place` 由清单推导为字符串。

```ts
import type { Plugin } from './generated/runtime'

export function registerWeather(plugin: Plugin) {
  plugin.tool('forecast', async ({place}, _scope, ctx) => {
    if (!ctx.sessionId) return {text:'未绑定存档'}
    const row = await ctx.pluginData.get({scope:'weather', scopeId:ctx.sessionId, key:place})
    return row ? {text:String(row.value), data:{place}} : {text:'暂无记录'}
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
      if (!ctx.sessionId) return {text:'未绑定存档'}
      const row = await ctx.pluginData.get({scope:'weather',scopeId:ctx.sessionId,key:place})
      return row ? {text:String(row.value),data:{place}} : {text:'暂无记录'}
    }
  },
  hooks: {
    async agentFinished(param, ctx) {
      if (ctx.execution.mode !== 'run' || !ctx.events) return
      await ctx.events.emit({event:'weather.finished',data:{status:param.status}})
    }
  }
})
```

未提供的类别应同时省略声明与实现。变量名列表、工具名和事件名不得重复，动态上下文只声明 `true`。工具参数为必填名称到 string、number、boolean 的映射。变量返回 JSON 对象，可只提供声明键的子集，也可以返回空对象。返回额外键会在实际求值时报 `UNDECLARED_VARIABLE`，模板读取缺失值仍按模板规则处理。工具结果只接受必填的字符串 `text` 和可选的 JSON 对象 `data`。两种写法最终都经过同一 QuickJS 沙箱。宿主核对导出与清单一一对应，检查后立即释放。仅通过 TypeScript 检查不能代替宿主校验。每次调用使用独立 Worker 和虚拟机，禁止系统模块、文件和网络。取消会终止执行。跨次数据保存在宿主存储。

安装后在预设的 `plugins` 中显式加入 `alice/weather`。指令或使用中的世界资料可以引用 `<%- variables['alice/weather'].description %>`。执行开始按预设顺序绑定已启用插件的推理能力，跳过未安装、停用或加载失败的插件。未引用变量时不调用变量函数。预设依赖只控制模板变量、动态上下文、工具和技能。已启用实例的 Hook、UI 和组件主动调用独立生效。组件调用 `run` 或 `execute` 使用目标预设的依赖。包内预设若要使用本插件的推理能力，也须在自己的 `plugins` 中显式列出本插件。

工具返回的 `text` 供模型读取。正式调用成功后，可选的 JSON 对象 `data` 原样存入 `ext_data.provider.data`，其内部字段由作者定义。宿主填写同级的 providerType、providerId 和 toolName。平台前端可以通过工具详情和指定工具的有效上下文查询读取这些数据。不要在 data 中保存密钥或私有状态。插件私有业务数据请使用 PluginData 或 RunData。工具名称取自声明。旧插件升级时须删除工具返回值顶层的 `summary` 和 `references`，否则结果校验失败。

### 前端发起推理

插件通过会话组件的 `useSRAgentAPI()` 发起推理。服务端脚本没有 Agent 调用入口。

| 方法 | 输入与上下文 | 持久化 |
| --- | --- | --- |
| `run` | 提供 `agentId` 和 `input`，按预设、历史和本次输入构建上下文 | 创建并结算正式轮次 |
| `execute` | 提供 `agentId` 和 `input`，重新构建预设上下文，必要时在本次窗口压缩 | 不写入线程 |
| `complete` | 提供完整有序的 `messages`，可通过 `plugins` 选择提供工具和技能的插件 | 不读取或写入线程 |

`complete` 的每条消息包含 `role` 和 `content`，角色为 `system`、`user` 或 `assistant`。平台不追加输入、不套用预设、不执行变量或动态上下文。工具声明计入预算，预留输出后仍超限则报 `CONTEXT_WINDOW_EXCEEDED`，不生成摘要。

### 运行时脚本参数

变量和动态上下文接收 `(scope, ctx)`，工具接收 `(args, scope, ctx)`。`scope` 提供 `providerType: 'plugin'`、`providerId`、`executionId`、`mode` 和模型信息。预设调用提供 `definition`，有线程时附 `target`。变量和动态上下文可读本次 `input`。工具仅在 `run` 中收到 `input`，临时工具只收到模型生成的参数和获授权的运行信息。

有会话时，`ctx.runtimeConfig` 只投影会话的 agentId、apiModelConfigId、thinkingLevel。实际执行的预设以 `scope.definition.id` 为准。工具可能没有会话，应先检查 `ctx.sessionId`。`ctx.world` 提供绑定的完整世界定义及绑定信息，无世界时为 null。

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

### 插件私有数据

前端通过 `useSRPlugin().pluginData` 访问，服务端通过 `ctx.pluginData` 访问。变量、动态上下文和临时工具可用 `get/list`，正式工具和所有插件 Hook 还可用 `set/delete`。每条记录由插件 ID、`scope`、`scopeId`、`key` 定位，生命周期独立于存档。已提交操作不会因后续工具失败回滚。

- `set({ ...address, value })` 只创建新行。同一地址并发创建时仅一个请求成功。
- `set({ ...address, value, ifMatch: { id, version } })` 只更新匹配的行。传入上次读取或写入返回的字符串行 ID 和数字版本。成功后使用返回的新版本继续修改。删除后在相同地址重建的行具有新 ID。
- `delete(address)` 按地址删除。仅允许删除自己读到的版本时，传 `delete({ ...address, ifMatch: { id, version } })`。

重复创建、条件写入或删除时记录已消失、ID 或版本不匹配，均保留现有数据。HTTP 返回 409，前端可检查 `error.code === 'VERSION_CONFLICT'`。服务端脚本收到通用的 `OPERATION_REJECTED`，不能仅凭该错误判断冲突。遇到冲突时重新读取记录，确认要保留的内容后再提交。

## Hook 名称和触发资格

清单 `runtime.hooks`、`plugin.hook(name, handler)` 和对象表达式的 `hooks` 键均使用下表的名称，区分大小写。回调统一接收 `(param, ctx)`。`param` 是只读事件数据，`timestamp` 为服务端生成通知的 Unix 毫秒时间。字段类型见 [Hook 契约](../../packages/contracts/src/hooks.ts)。

| Hook | 触发范围 | 时机和主要参数 |
| --- | --- | --- |
| `agentStarted` | 三种调用 | 执行开始，正式受理前。仅 `run` 提供 `userText` |
| `runAccepted` | `run` | 受理事务提交后，提供 `contextIds`、`userEntryId`、`tipEntryId` |
| `messageCommitted` | `run` | 每条用户、助手或工具结果消息提交后，提供 `entryId`、`role`、`status`，不含正文或工具参数 |
| `beforeCompaction` | `run`、`execute` | 开始压缩，提供覆盖范围、触发阶段 `trigger` 和压缩前 `budget` |
| `afterCompaction` | `run`、`execute` | 摘要生效后，提供覆盖范围、`persisted` 和 `entryId`。临时压缩依次为 false 和 null |
| `beforeModelRequest` | 三种调用 | 实际请求前，提供从 1 开始的 `requestIndex`、`phase` 和实际 `modelId` |
| `afterModelRequest` | 三种调用 | 单次请求结束，在同一编号下附加 `status`、可选 `usage`、`errorCode` |
| `agentFinished` | 三种调用 | 每次开始后的唯一终态通知，含 `status` 以及可用的结束原因、用量和结果 |
| `runDeleted` | 独立删除 | 正式尾轮删除提交后，提供 `sessionId`、`threadId`、`deletedRunId`、`latestRunId` 和 `tipEntryId` |

除 `runDeleted` 外，`ctx.execution` 包含 `executionId`、`mode`、`modelConfigId` 和真实发起者 `caller`。平台发起时 `caller.type` 是 `platform`。组件发起时类型为 `plugin` 或 `world`，并提供实际来源 `id` 和 `componentId`。存档、线程和预设存在时分别提供 `sessionId`、`threadId`、`agentId`。仅正式受理成功后的通知携带 `runId`。`tag` 仅对发起插件的同一实例可见。

模型首调、工具续调和摘要请求的 `phase` 分别为 `initial`、`continuation`、`compaction`，在同一次执行内连续编号。未发出请求的预算拒绝不产生模型请求通知。工具提供方直接处理工具入参及结果，宿主不向其他插件广播这些数据。

执行开始时固定已启用、加载成功且订阅对应事件的实例。仅提供 Hook 的插件也能收到通知，无须加入预设或 `complete.plugins`。回调异步执行，不能否决、改写或重试主任务。同一插件实例的 Hook 共用串行脚本队列，最多 16 个待完成任务，每次脚本调用含排队限时 10 秒。删除按提交时的实例单独派发。

组件通过 `agent.started`、`agent.finished` 观察会话内的执行，通过 `run.settled`、`run.deleted` 观察正式轮次结算与删除。插件发布 `weather.finished` 等会话事件不会触发服务端 Hook。

## Hook 发布会话事件

执行类 Hook 在有会话时可使用 `ctx.events`。删除 Hook、变量、动态上下文、工具和组件没有发布入口。在回调结束前等待发送完成。

```ts
import type { LifecycleHooks } from '@sillyrealms/plugin-sdk'

const hooks: LifecycleHooks = {
  async agentFinished(param, ctx) {
    if (ctx.execution.mode !== 'run' || !ctx.events) return
    await ctx.events.emit({
      event: 'quest.checked',
      data: { status: param.status }
    })
  }
}
```

`emit` 只接受这两个字段。名称匹配 `^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*$`，不能含斜杠、换行或空段。管理控制名 `session.event`、`session.deleted`、`trace.changed`、`plugins.changed`、`world.changed` 禁止发布。`run.settled`、`state.changed` 等普通名称可用，按结构化来源区分。`data` 必须是 JSON 对象，完整放进 `data.payload`。宿主填写根字段 `provider` 和 `data` 中的 `sessionId`、毫秒时间戳 `timestamp`、已知的 `threadId` 和正式受理后的 `runId`。同一会话内的所有组件都能读取公开通知，请勿发送凭据、推理上下文或私有存档全文。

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
| `subscribe(['agent.started', 'agent.finished'], fn)` | 当前会话内三种调用的公开执行元数据 |
| `subscribe(['run.settled'], fn)` | 平台正式轮次终态提交，按 `data.status` 区分成功或停止 |
| `subscribe({provider:{providerType:'plugin',providerId:'demo/quest'}, events:['tts.completed']}, fn)` | 该插件的语音完成通知及同名 Hook 事件 |

图片和语音事件使用 `image` 或 `tts` 加 `.created`、`.persisted`、`.completed` 或 `.stopped`。平台事件的 `provider` 为 null。媒体和插件通知的 `provider` 含 `providerType`、`providerId`，分别为 world 与安装 ID，或 plugin 与完整插件 ID。媒体通知用 `data.invocationId`、`componentId`、`seq` 和各阶段业务字段关联结果。同来源 Hook 的业务数据始终位于 `data.payload` 中，无法指定顶层调用 ID。详见[会话事件](session-runtime.md#会话事件)。

## 技能文件和执行权限

平台只发现 `skills/<name>/SKILL.md`。UTF-8 主文以 YAML 头开始，描述和正文均须非空。省略 name 时使用目录名，显式名称须与目录一致。名称长度 1 到 64 个字符，使用小写字母和数字，可用单个连字符分隔各段。`disable-model-invocation` 是可选布尔值，默认 false。支持 BOM 与 CRLF。忽略隐藏项和无主文目录。

索引包含主文、references 和 assets 内的普通文件、scripts 直属的 `[a-z][a-z0-9_-]*.js`。安装预检核对包内路径、编码和摘要，不执行技能脚本。发布时改绑最终目录。更新发布后，进行中的任务保留原文件索引和文件，任务结束后回收。读取只接受当前授权索引中的完整虚拟地址，重新核对文件摘要。主文、引用、模板及 JS 源码均可能被模型阅读，包内请勿放入私密数据。

下文使用内部原名，模型声明遵循[工具命名](../authoring.md#工具名称)。`read_skill` 按请求顺序读取 1 到 16 项，结果为 JSON 文本，二进制资产只返回元数据。`run_skill_script` 通过独立 QuickJS Worker 处理指定脚本和 JSON 对象。无宿主文件、网络、会话写入或插件数据权限。每次读取文本、单份脚本、脚本输入和输出各上限 512 KiB，脚本累计读取本技能资源上限 2 MiB。每个服务最多同时运行两个技能脚本，每个来源实例串行，排队上限分别为 64 和 16，排队时间计入 10 秒期限。超额可返回 busy、too_large。执行错误、调用方取消及加载失效分别处理。

`run` 和 `execute` 按预设的 `plugins` 选择技能来源。`complete` 按调用参数的 `plugins` 选择。仅启用的插件可提供技能。`disable-model-invocation: true` 的技能不向模型开放。存在可用技能时，由 `read_skill` 提供目录，模型按需读取正文。脚本工具仅在存在可执行脚本时提供。平台不预先追加技能主文，调用请求也不能指定技能。示例见[创建扩展](../authoring.md#给插件添加-skill)。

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

正式调用准备阶段仅有 `scope.executionId`，此时尚未创建数据库记录。受理后的 Hook 以 `ctx.execution.runId` 识别已写入的轮次。变量阶段的每次成功操作立即可读，变量函数随后报错或返回无效值仍保留已成功的操作。上下文从变量阶段的最终值开始，可以覆盖或删除。只有返回合法数组并通过接纳判断才采用上下文改动，普通空数组也有效。异常、超时或无效返回仅丢弃上下文改动。每个阶段结束后其端口失效。受理时每个键只写入一次，保留已返回的版本号。受理前取消或受理事务失败不留记录。受理后的模型失败不撤销本轮数据，删除 Run 时级联清除。脚本自行决定提供给模型的内容，存储操作不会自动改变提示词。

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

所有 Hook 都可读写本插件的 `ctx.pluginData`。执行类 Hook 在有会话时可用 `ctx.events.emit`。其余数据权限取决于实际绑定的世界和线程。

| 回调 | `ctx.runData` | `ctx.state` |
| --- | --- | --- |
| `run` 开始及各执行步骤 | 取得轮次访问权后可读写本轮，受理前先暂存 | 已绑定世界时可查询，按阶段更新已存在的数据 |
| `run` 的 `agentFinished` 成功 | 读写已提交的原轮 | 可读写，轮次状态写入仅允许原轮 |
| `run` 的 `agentFinished` 失败或取消 | 仅已受理时可只读查询 | 已绑定时只读 |
| `execute` | 有线程时只读查询 | 已绑定时只读 |
| `complete` | 无 | 已绑定时只读 global 和 session |
| `runDeleted` | 无 | 已绑定时只读 |

只读 RunData 支持 `page({key, limit})` 或显式 `get({key, runId})`。写入权限同时允许省略 runId 读取本轮、`set({key, value, version})` 和 `delete({key, version})`。查询历史不超过执行绑定的上界，写入目标由宿主固定。脚本不能指定命名空间。没有对应目标时不提供端口。

`agentStarted` 与 Provider 准备可能并行。受理前已完成的 RunData 写入与变量阶段共享准备值，随受理提交。动态上下文正在覆盖同一键时，该 Hook 再写入会被拒绝。受理失败时暂存的轮次数据丢弃，独立的 PluginData 写入保留。

受理后，延迟执行的回调仍绑定原轮。下一轮开始不会改变目标，删除原轮会使原轮写入失效。回调内应等待所有操作完成，回调结束后权限关闭。多次写入独立提交，修改同一键前读取版本并处理冲突。

## 删除事件 Hook

在 `runtime.hooks` 声明 `"runDeleted"` 并导出同名函数。插件启用并成功加载后，插件可收到所有会话、所有 Thread（包括私有对话）的正式尾轮删除通知。无需打开页面、选中插件或配置模型。重新生成删除原轮也会通知。删除整个对话或会话不逐轮通知。安装预览和详情展示此范围，预设不提供删除通知开关。

```js
({
  hooks: {
    async runDeleted(param, ctx) {
      const {sessionId, threadId, deletedRunId} = param
      const {pluginData} = ctx
      const key = {scope: 'run-index', scopeId: sessionId, key: deletedRunId}
      const row = await pluginData.get(key)
      if (row && row.value.threadId === threadId) {
        await pluginData.delete({...key, ifMatch: {id: row.id, version: row.version}})
      }
    }
  }
})
```

输入是冻结的 [RunDeleted](session-runtime.md#删除尾轮)。回调可能晚于下一轮开始，按 deletedRunId 清理。上下文含 sessionId、signal、本插件可读写的 pluginData、world 和按绑定提供的只读 state。没有 execution、正文、历史、runData 或 events。原轮 RunData 已级联清除，迟到的写入会失败。插件私有数据独立保留。更新关联行时传 ifMatch，避免旧任务无条件写入重新创建记录。

最外层事务提交后，每个已登记实例最多分派一次。停用期间不补发，替换后不转交新实例。删除通知复用普通通知队列，每实例最多 16 个待完成删除任务，含排队限时 10 秒。超时、饱和或失败不影响删除和后续生成。后台任务占用参与退役、带数据卸载保护、关服取消与升级前的两次忙碌检查。

## 完成事件 Hook

在 `runtime.hooks` 中声明 `"agentFinished"`。三种调用均以 `param.status` 区分 `completed`、`failed` 和 `cancelled`。`finishReason` 描述模型回复的结束方式。截断时为 `length`，状态为 `failed`，通知不含截断正文。模型正常回复后若正式结算失败，仍报告 `failed`。`errorCode` 在有公开错误码时提供。

- `run` 成功时，订阅者可读已提交的 `userText` 和最终公开回复 `text`。只要正式结算已提交，包括已保存的中止结果，就提供线程实际尾条目的 `throughEntryId`、序号 `throughSeq` 和扩展修订信息 `versions`。未受理时没有 `runId`。
- `execute` 和 `complete` 成功时，只有发起插件的同一实例可读 `text`。同 ID 的替换实例及其他订阅者无法获取临时结果。临时调用的输入和完整消息不会随通知发送。
- `param.usage` 汇总本次执行的已知用量，含摘要和工具续调。供应商缺报时 `complete` 为 false。统计整次消耗时无需再累加 `afterModelRequest` 的用量。

下面的插件还在 `runtime` 中声明 `"dynamicContext": true`。预设依赖它时写入本轮数据，完成时记录回复长度并通知界面。若预设没有使用它，订阅仍然生效，示例会跳过没有记录的轮次。

```js
({
  async dynamicContext(scope, ctx) {
    if (ctx.mode === 'run') {
      await ctx.runData.set({key:'reply-size', value:{pending:true}, version:0})
    }
    return []
  },
  hooks: {
    async agentFinished(param, ctx) {
      if (ctx.execution.mode !== 'run' || param.status !== 'completed') return
      const row = await ctx.runData.get({key:'reply-size'})
      if (!row) return
      const saved = await ctx.runData.set({
        key:'reply-size', value:{length:param.text.length}, version:row.version
      })
      await ctx.events.emit({event:'reply.measured', data:{version:saved.version}})
    }
  }
})
```

`agentFinished` 在服务端独立处理，前端收到 `run.settled` 或 `agent.finished` 时插件可能仍在执行。需要展示处理结果时订阅该插件发布的业务事件。执行期间不保留供插件调用的模型请求快照。

## 安装与更新

安装来源由平台写入 `plugins.source`，清单不能指定。任何发布者遵守同一套规则。世界能力由 World 直接提供，无插件安装记录。

| 来源 | 认定与更新 |
| --- | --- |
| `github` | 通过 GitHub 入口安装或从发行索引 `preinstalledPlugins` 预装。绑定公开仓库和已安装的正式发行原件 |
| `local` | 手动导入的 ZIP，包括用户从 GitHub 下载后上传的 ZIP |

预装原件及版本见[发行清单](../../distribution/manifest.json)。插件发行版本与清单协议版本分别校验。

宿主只接受当前清单版本，旧清单报 `PLUGIN_SPEC_UNSUPPORTED`。Hook 声明和导出名须与 [Hook 契约](#hook-名称和触发资格) 一致。

启动加载未删除的安装，再按完整 ID 检查工作区首次登记时待处理的预装项。新增清单项只影响新工作区。只有从未写入安装记录的 ID 才有预装资格。发行输入锁定数字仓库 ID、仓库全名、正式版本、来源标识和 ZIP 摘要。宿主本地核验摘要、包清单及运行时，按普通 GitHub 来源安装。预装不覆盖已有定义。单项失败记录 `PLUGIN_PREINSTALL_FAILED`，下次启动重试。清单 ID 必须唯一。

平台升级不会借预装覆盖已有版本、换源、修复加载失败的包、恢复已卸载插件或重置启停选择。从预装清单中移除一个插件不会卸载它。用户仍可自行更新或换源。

首次安装、预装、卸载后重装默认启用。通过 `PATCH /api/v1/plugins/:publisher/:name/enabled` 提交 `{"enabled":true}` 或 `{"enabled":false}`，一次启停整个插件。启用成功后开放已声明的设置、UI、包内预设和订阅。覆盖和升级保留整包启用状态，失败时保留原安装。

插件管理页从已校验的目录生成只读能力标签。模板变量、动态上下文、工具、技能、Hook、组件、消息规则和预设各显示至多一个标签。组件标签要求存在插槽挂载或使用组件的消息规则。插件设置有单独入口，仅供设置使用的组件不计入能力。查看标签不启动脚本。数据库保留 `plugins.disabled_capabilities` 原有列和约束，安装、管理与执行均不读取或更新其内容。

管理列表和舞台插件先列 GitHub 再列本地，组内按完整 ID 升序。世界卡声明在插件之前。同一来源按声明顺序。玩家可另设消息规则顺序，推理依赖顺序由预设的 `plugins` 数组控制。

停用和替换使旧的会话组件身份失效，已启动的 Agent 任务及回调继续使用原绑定，详见[执行范围](session-runtime.md#调用)。启动只打开已提交版本，异常包可由玩家主动重载。Host 按 pages 中的入口读取各自的组件图。会话只加载清单 ui 声明的组件，插件页面不触发会话 UI。

## 公开仓库与版本

GitHub 入口接受 `https://github.com/owner/repo`，允许末尾斜线或 `.git`。只取最新正式 Release。清单 `id` 必须逐字等于 GitHub 返回的 `full_name` 转为小写的结果，并符合 [`publisher/name` 契约](../../packages/contracts/src/plugin.ts)。例如 `SillyRealms/VN` 对应 `sillyrealms/vn`。本地 ZIP 校验 ID 格式，不验证仓库归属。

作者使用 `sr plugin build` 生成安装包，保留原文件名 `<publisher>--<name>-<version>.zip`。在标签 `v<version>` 的 Release 草稿中上传包，确认附件已上传且带 SHA256 后发布正式版。例如插件 `alice/demo` 的 `v1.2.3` 应上传 `alice--demo-1.2.3.zip`。仅推送标签或仅提供 GitHub 自动生成的 Source code 压缩包无法在线安装。

1. 每次预检并行读取公开仓库和最新正式 Release，复核全名、Release 地址和标签。指定目标升级还要核对安装时记录的数字仓库 ID。仅大小写变化不影响绑定。改名、转移或同名重建均不能自动换源。
2. 精确选择唯一同名附件，核对上传状态、下载地址、大小和 SHA256。仅接受 GitHub HTTPS 附件地址和受信任下载域的跳转。边下载边检查字节数和摘要，不回退到源码归档。
3. 解压后核对包内清单 ID、版本、宿主兼容性和运行文件。大小与摘要说明下载内容与发行记录一致，作者身份仍需用户核实。安装确认期间不重新取包。

`version` 和可选 `minHostVersion` 使用 SemVer 2.0。宿主兼容版本为 `0.1.0`。数字段按数值比较，预发布版低于同主次修订号的正式版，构建元数据不参与优先级。GitHub 排除草稿和预发布，清单也必须声明正式版。本地 ZIP 可用于开发预发布版本。ZIP 根目录直接有清单或仅有一层统一的外包装目录。最多 4,096 个条目、64 MiB 压缩、256 MiB 解压、256 KiB 清单。拒绝加密、符号链接、特殊文件、冲突路径和无效校验值。

## 确认与覆盖

[管理接口](server.md)先静态预检再发布。最多两个并行获取或等待确认的包。服务端保留原文件和一次性凭证 10 分钟，取消、过期、关闭和异常均回收。预检核对声明、技能和随包预设，确认后才做运行时校验。发布不重新下载。同 ID 从 GitHub 切换到本地 ZIP、从 ZIP 切回 GitHub，或同名重建后绑定新的数字仓库 ID，都须通过「安装插件」确认换源。指定目标不能换源。更高版本升级，同级重装，更低版本降级。确认按钮标明本次操作，说明区统一展示免责声明。

相同 ID 共享原私有数据。确认与提交之间若已装插件、启停、随包预设版本或引用范围变化，重新预检。仅刷新版本提示不会使确认失效。插件和随包预设共用短事务。旧实例退出前仍持有其文件。作者应考虑并行的新旧任务可能使用同一私有存储。

## 卸载与历史数据

用户可以直接卸载 GitHub 和本地插件，包括已停用或加载失败的项。管理端以本次安装的标识复核目标，同 ID、同版本覆盖也会产生新标识。卸载不执行插件代码。

| 操作 | 安装包与能力 | 设置与私有数据 |
| --- | --- | --- |
| 停用 | 保留安装，新任务不使用 | 保留 |
| 卸载 | 注销、软删除安装记录并清除内存候选，最后一个使用者退出后释放文件 | 默认保留 |
| 卸载并删除数据 | 同普通卸载。仍有任务或回调占用时整项拒绝 | 在软删除安装记录的同一事务内按完整 ID 清除所有作用域 |

普通卸载不主动停止或重试已开始的任务。删除数据前同步检查同一来源全部尚存的登记实例，包括已停用、被替换或已退出登记的版本，以及已排队的 Hook。运行时只报告占用，插件模块控制卸载。文件移到独立目录后再提交。提交前失败恢复文件，提交后清理失败单独记录。管理订阅更新可升级数，同时通知会话刷新 UI 目录。卸载不写预设、历史会话、消息或 RunData。

卸载在 `plugins` 保留 ID、版本及来源，将 `deleted` 置为 1、`enabled` 置为 0。两种卸载都保留该记录。列表、启停、检查更新和运行时只处理 `deleted = 0` 的记录。已删除记录不参与版本和来源比较，重新安装时只显示待安装版本，成功后覆盖原记录并将 `deleted` 重置为 0。

再次安装同 ID 插件使用普通安装确认，默认启用，已有定义依赖保持原样。插件 ID 不证明作者身份。各渠道的预检结果都包含是否保留私有数据，确认页不单独展示此项。旧任务仍有可能继续写入。新旧插件版本的数据兼容由插件作者负责。即使清除私有数据，原会话中的轮次数据仍遵循已有访问规则。

## 启动检查

服务首次就绪时逐项检查有有效绑定的 GitHub 安装，包括停用和加载失败的项。成功时间以服务端为准，距上次成功超过 24 小时才在启动时重查。手动检查跳过时间缓存，与已有任务合并，最多同时处理两项。无后台轮询，刷新页面、切换窗口和启停插件不会触发检查。

单项只请求一次最新正式 Release。版本较高才返回 `newRelease: {version, checkedAt}`，表示发现新版。仓库数字 ID、包清单和兼容性在安装预检时复核。相同或更低版本也算检查成功，并清除提示。网络故障保留上次结果，取消或失败均不续期。仓库来源不符、正式版不可用或附件无效时撤销对应提示。管理端订阅接收版本提示增减及变更。卸载和替换清理旧结果，迟到响应不能写回新安装。

检查记录存放在工作区的 `.runtime/updates` 下，按插件 ID、已装版本和实际来源匹配。预装离线安装不计为联网检查，在线确认安装后沿用该包预检时间。应用更新与插件管理共享 GitHub REST 限流暂停时间，恢复后由下次检查或安装触发。普通拒绝访问不会停止其他仓库检查。

`plugins.metadata` 只保存安装事实。本地为 `{}`，GitHub 安装记录 `repositoryId`、`repository`、`releaseId`、`assetId` 和 `sha256`。既有提交快照及仍按提交锁定的离线原件保留真实 `commit`。两类 GitHub 来源在下一次在线升级时均校验数字仓库 ID，成功安装后记录本次附件。

## 组件文件访问

[useSRAssetAPI](../authoring.md#访问随包文件与上传文件) 可浏览当前世界与已启用且加载成功的插件包。插件无需挂载 UI 或提供模型上下文。显式来源只访问该包 `assets/` 下的普通文件，排除平台保留产物。该目录可被其他组件发现，请勿放入私有数据。上传和生成文件只通过自身省略来源的 URI 查询或读取，写入也始终归调用方。

## 世界定义与状态

变量、动态上下文、工具和服务端 Hook 可读 `ctx.world`，无绑定时为 null。该对象含[完整世界定义](world-capabilities.md#模板变量)和存档绑定。预设的 `useWorld` 只影响推理使用的世界能力。`ctx.state` 仅在有世界绑定和授权时提供。下例在正式完成时按原轮读写一个已定义的数值字段。

```ts
import type { LifecycleHooks } from '@sillyrealms/plugin-sdk'

const hooks: LifecycleHooks = {
  async agentFinished(param, ctx) {
    const {mode, runId} = ctx.execution
    const state = ctx.state
    if (mode !== 'run' || param.status !== 'completed' || !runId) return
    if (!state || !('update' in state)) return
    const target = {scope: 'run', runId} as const
    const [balance] = await state.query(target, ['gold'])
    if (typeof balance?.value === 'number' && balance.value < 0) {
      const [result] = await state.update(target, [{path:'gold', value:0}])
      if (!result?.success) throw Error(result?.errorCode ?? 'STATE_UPDATE_FAILED')
    }
  }
}
```

平台绑定会话、当前线程和可读上界，省略 threadId 即使用该线程。查询省略 runId 取上界内最近实存值。写入只接受已有轮次。更新使用绝对值，遵循[世界状态约束](world.md#状态读写)。其他插件可以读取这些公开值，各自的私有 RunData 仍按插件隔离。

只读和可写的 `ctx.state` 都提供 `latestRunSnapshot()` 和 `previousRunSnapshot({ runId })`。前者读取可见上界内的最新快照，后者取指定轮次之前最近保存的快照。指定轮次本身必须在可读范围内。无快照返回 `null`。未绑定线程时调用任一方法都会收到 `THREAD_REQUIRED`，显式传入 `threadId` 也不能扩大权限。
