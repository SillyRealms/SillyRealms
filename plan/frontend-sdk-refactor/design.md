# 前端组件 SDK 重构方案

**评审结论**　采纳按领域组织的 17 个公开 Hook。组件 SDK 从 0.3.0 升至 0.4.0，Frame 从 12 升至 13。本稿为实施目标，尚未修改 SDK。对应 [实施与验收清单](tasks.md)。

## 1. 本轮评审决策

当前 [SessionView](../../packages/sr-sdk/src/types.ts) 同时暴露快照和多个服务。[services](../../packages/sr-sdk/src/services.ts) 会集中创建服务，[useSRState](../../packages/sr-sdk/src/hooks.ts) 只需要状态和事件，却跟随整个会话刷新。命令回调又传入了部分服务。重构后，作者在组件顶层按需获取能力，命令通过闭包使用同一组对象。新增领域能力无需再修改 SessionView 或 CommandCall。

| 关键取舍 | 采用方案与依据 |
| --- | --- |
| RunData 是否独立公开 | 归入 RunAPI。轮次与附属数据共享目标和删除生命周期。内部数据读写、分页、版本和授权仍独立。Settings 仅能拿到两个读取方法 |
| Agent、Capability 和插件命名 | AgentAPI 延续现有三种文本调用。CapabilityAPI 保留图像、语音和结果类型。插件继续通过 useSRPlugin 获取 pluginData |
| 预设选择 | 组件需要可直接执行的预设 ID。投影服务端 effectiveAgentId，预设缺失时组件得到 null。原始选择留在服务端和 Host |
| 命令与输入框 | 命令由组件声明、注册和释放。Composer 管理草稿、预测及命令展示，作者用独立 Hook 注册命令 |
| 跨档权限 | Settings 只读本插件 RunData，复用现有请求头并区分绑定用途。跨档写删留待后续独立评估 |

| 维度 | 判断 | 影响 |
| --- | --- | --- |
| 数据库 | 不涉及 | 复用 runs 与 run_data，不加列、不改版本、不迁移存档。查询成本见第 5 节 |
| 架构 | 涉及 | 分开快照、事件、主动调用与声明式注册，服务按领域独立创建 |
| 接口 | 涉及 | 组件 SDK 导出、会话形状、命令参数、Frame 方法和 RunData 分页 |
| 依赖 | 不涉及 | 复用 React、Contracts、HTTP、绑定和 Threads，不引入第三方库 |
| 安全 | 涉及 | 同一 X-SR-Binding 请求头区分会话与 Settings，每次核验实例和目标访问权 |
| 兼容策略 | 涉及 | 破坏性切换，无旧别名、旧参数适配或双协议。世界卡协议维持 1.0，不增加作者包版本门槛 |

保留服务端 `ctx.*`、EJS、Agent 执行流程和世界状态数据语义。范围不含世界卡或存档枚举、资料、上下文、管理权限、草稿条件写入和插件专用逻辑。[早期 Settings 需求记录](../world-evolution/sdk-review.md) 中的接口与加列候选以本文决策为准。

## 2. 公开契约总表

以下 17 个 Hook 均从 `@sillyrealms/sdk` 根入口导出。每个 Hook 只有一个职责入口。跨宿主的领域服务使用 API 后缀，`useSRPlugin()` 保留插件身份与能力的组合入口。

| 序号 | 目标 Hook | 当前入口 | 目标职责 |
| --- | --- | --- | --- |
| 01 | `useSRSession()` | 同名 | 只读 SessionView，存档、有效运行配置、当前线程 |
| 02 | `useSRWorld()` | 同名 | 完整世界定义与绑定，保留 optional 重载 |
| 03 | `useSRState(path, target)` | 同名 | 字段值、exists、loading、error、refresh，可写目标另有 set |
| 04 | `useSRSessionEvents()` | `session.events` | subscribe，保留来源过滤、事件名与取消函数 |
| 05 | `useSRThreadAPI()` | `session.threads`、`session.usage()` | create、list、get、delete、usage |
| 06 | `useSRRunAPI()` | `session.runs`、`session.stop()`、`session.runData` | query、get、deleteTail、stop、getData、queryData、setData、deleteData。Settings 有参重载仅含 getData、queryData |
| 07 | `useSRStateAPI()` | 同名、`session.state` | query、update，删除 session.state |
| 08 | `useSRAgentAPI()` | `useSRAgent()` | run、execute、complete |
| 09 | `useSRModelConfigAPI()` | `useSRModels()` | list、describe |
| 10 | `useSRCapabilityAPI()` | `useSRCapabilities()` | generateImages、tts |
| 11 | `useSRAssetAPI()` | `useSRAssets()` | get、read、write，保留来源、分页与 URI 重载 |
| 12 | `useSRPlugin()` | 同名 | pluginData.get、list、set、delete，仅插件来源 |
| 13 | `useSRComposer()` | `session.setDraft()`、`session.offerComposerPrediction()` | setDraft、offerPrediction |
| 14 | `useSRCommand(command)` | 同名 | 声明式注册，execute 参数精简，Hook 返回 void |
| 15 | `useSRUI()` | 同名 | reveal，定位本来源已启用面板 |
| 16 | `useSRUIState()` | 同名 | 本来源临时界面状态 |
| 17 | `useSRLocale()` | 同名 | 当前语言 |

保留 SR 组件、具名组件、故事插槽 props、文档渲染和阅读器。根入口同步导出各服务类型、SessionView、CommandCall、ThinkingLevel、Selection、ThreadUsage、ThreadRef、RunPage、RunDataRow、RunDataPage、SetDraftResult 及示例需要的类型。删除被取代的 Hook 和服务类型，不额外公开 RunData、PluginData 或资源 URL Hook。

### Agent、模型、能力与资源

- `agent.run({agentId, input, threadId?}, controls)` 请求正式轮次。保留 onAccepted、事件、超时与取消。正式受理后卸载组件只停止观察，主动停止调用 `runs.stop`。
- `agent.execute({agentId, input, threadId?}, controls)` 临时执行 Agent。`agent.complete({messages}, controls)` 用传入消息直接补全，无需 agentId。两者均不创建正式轮次。保留现有可选 modelConfigId 和 options。前端 complete 不自动获得服务端完成回调中的叙事上下文。
- ModelConfigAPI 保留现有 list、describe 查询和参数形状。list 返回模型连接的公开摘要，describe 查询现有 TTS 参数。没有密钥或管理方法。
- CapabilityAPI 仅改名。图像与语音的输入、控制参数、返回值和错误保持原样。未来的同类能力可在该领域增加，不扩充 AgentAPI。
- AssetAPI 保持 [Asset](../../packages/contracts/src/assets.ts) 的 providerType、providerId、uri、url、mimeType、size。持久化时记录 uri 及必要的来源，展示和播放直接使用 url。URL 不作稳定身份。
- `const {pluginData} = useSRPlugin()` 继续读写本插件的数据。PluginData 的 scope、scopeId、key、版本条件与分页契约不变。无插件身份时抛 PLUGIN_REQUIRED。

## 3. 会话、线程与轮次

### 3.1 只读会话视图

```ts
type SessionView = Readonly<{
  sessionId: string
  title: string | null
  runtimeConfig: Readonly<{
    agentId: string | null
    apiModelConfigId: string | null
    thinkingLevel: ThinkingLevel | null
    fontSize: number
    ui: Selection
  }>
  thread: Readonly<{
    id: string
    status: 'unknown' | 'idle' | 'generating'
    latestRunId: string | null
    activeRunId: string | null
  }>
}>
```

[服务端会话详情](../../apps/server/src/platform/session-runtime/index.ts) 已将缺失预设的 effectiveAgentId 置为 null。[当前契约](../../packages/contracts/src/session.ts) 中持久化的 agentId 为非空字符串。将仅用于组件的 ComponentConfig 改成上面的白名单投影类型，保留 AgentConfig、RuntimeConfig、FrameConfig、StageView 与数据库的原始选择。SDK 只读 `view.effectiveAgentId` 作为 `runtimeConfig.agentId`，严禁回填已失效的选择。原预设恢复后随新视图恢复 ID。

- 顶层只保留上述四个字段。`runtimeConfig.ui` 取玩家的 Selection，不传舞台目录、观测开关、展开偏好、原始预设 ID 或身份凭据。无会话抛 SESSION_REQUIRED。
- [Frame 状态](../../apps/web/src/frame/state.ts) 取 view.threadId 为 thread.id，当前历史页的 activeRunId 对应已受理的活跃轮次。等待受理时可以为 generating 且 activeRunId 为空。断线为 unknown，不能据旧快照判断仍在生成。
- latestRunId 指当前线程最新轮次，可能正在运行或已经停止。其他线程的事件可订阅，不更新当前线程快照。删除尾轮按响应恢复 latestRunId，保留通知去重和迟到消息处理。
- Session 与 World 分别缓存不可变快照。会话只比较上述公开值，Selection 内容相同时复用引用。World 以 worldId、revision、openingId、userCharacterId 和有无绑定判定变化。同一修订按现有世界版本语义复用定义。重新接收等值视图、修改内部偏好或追加正文均不重新通知无关读者。首次加载、解绑和真正变更时才替换对应快照。

### 3.2 线程与轮次服务

```ts
type ThreadTarget = {threadId?: string}
type RunTarget = ThreadTarget & {runId: string}
type DataKey = RunTarget & {key: string}
type RequestOptions = {signal?: AbortSignal}
type RunDataPage = {
  items: readonly (RunDataRow & {runId: string})[]
  nextCursor: string | null
}

interface ThreadAPI {
  create(input: ThreadRef, opts?: RequestOptions): Promise<ThreadRef>
  list(input?: PageQuery, opts?: RequestOptions): Promise<{items: readonly ThreadRef[], nextCursor: string | null}>
  get(id: string, opts?: RequestOptions): Promise<ThreadRef>
  delete(id: string, opts?: RequestOptions): Promise<{deleted: true}>
  usage(target?: ThreadTarget, opts?: RequestOptions): Promise<ThreadUsage>
}

interface RunAPI {
  query(input?: ThreadTarget & PageQuery, opts?: RequestOptions): Promise<RunPage>
  get(target: RunTarget, opts?: RequestOptions): Promise<RunView>
  deleteTail(target: RunTarget, opts?: RequestOptions): Promise<RunDeleted>
  stop(target: RunTarget, opts?: RequestOptions): Promise<void>

  getData(target: DataKey, opts?: RequestOptions): Promise<RunDataRow | null>
  queryData(input: ThreadTarget & PageQuery & {key: string}, opts?: RequestOptions): Promise<RunDataPage>
  setData(input: DataKey & {value: Json, version?: number}, opts?: RequestOptions): Promise<RunDataRow>
  deleteData(input: DataKey & {version?: number}, opts?: RequestOptions): Promise<{deleted: boolean}>
}

declare function useSRRunAPI(): RunAPI
declare function useSRRunAPI(target: {sessionId: string}): Pick<RunAPI, 'getData' | 'queryData'>
```

- ThreadRef 仍为 `{id: string}`。省略 threadId 一律默认 main。操作其他线程显式传入目标，包括组件需要当前非主线程时传 `session.thread.id`。服务不会暗中改用当前活动线程。
- 单轮操作必须提供 runId。组件调用 `deleteTail({runId, threadId?})` 时指定预期尾轮。Frame 在发出请求前将缺省线程归一为 main，服务端核对预期尾轮，若已追加新轮则拒绝删除。Frame 按相同的线程和轮次校验删除回执，再归并通知。不得重试为无条件删尾。服务端原有内部删尾能力不变。query 与 queryData 按线程分页。
- usage 统计线程累计用量、最近一轮、最近上下文和预算失败信息。单轮看 RunView.usage。[用量面板](../../apps/web/src/frame/session-usage.ts) 与 SDK 复用线程接口，保留 `/usage`、`/status`。stop 作用于已受理的具体轮次，可独立停止侧线程。
- RunAPI 内部组合轮次和私有数据模块。删除轮次继续级联清理 RunData。删除单条数据只影响本来源对应的键。会话和 Settings 的授权差异见第 5 节。

### 3.3 世界状态

`useSRState` 直接组合 StateAPI 与 SessionEvents，不读取 SessionView。保留 global、session、run、路径父子匹配、取消、旧响应隔离、删轮恢复和显式 null 与缺失的区别。run 省略 runId 读取最新有效值且无 set，指定 runId 时读取截至该轮的有效值并可写该轮。世界介绍页继续通过 StateAPI 访问 global。

## 4. 输入框与命令

**保留独立的 `useSRCommand(command)`。** Composer 接收草稿和预测。命令的注册、来源去重、可用性及释放由 React 挂载和 [命令注册表](../../apps/web/src/frame/commands.ts) 驱动。若做成 `composer.registerCommand()`，每位作者都要处理 Effect、依赖和注销。若把 Hook 放进返回对象，组件顶层调用规则也更难识别。Composer 继续展示和分派命令。

```ts
interface Composer {
  setDraft(text: string): Promise<SetDraftResult>
  offerPrediction(text: string): () => void
}
type CommandCall = Readonly<{rawArgs: string, signal: AbortSignal}>
```

- setDraft 保留当前修订、长度上限和 session_closed、draft_too_long 结果。预测清理函数只撤销自己的预测，卸载时自动撤销，不能清除后来者。没有输入框时不可调用。
- SessionCommand 的 id、文案、禁用原因和外观保持。execute 仅接收本次参数与注册生命周期的信号。删除回调上的 session、agent、models、capabilities。用组件顶层 Hook 取服务，禁止在 execute 内调用 Hook。
- 仅已提交的渲染可替换回调。函数引用变化不注销命令，元数据变化才替换注册。来源和命令 ID 共同去重。注销取消隶属该注册的调用，单次命令结束不终止其他调用。保留按来源选择、参数原文、系统命令、本地分派后按 revision 清草稿和失败提示。
- 回调取得最近一次已提交渲染的快照。执行起点固定目标 ID，跨 await 不自动追随最新轮次。依赖即时历史时主动 query。将 signal 传入可取消请求，在写入前再次检查任务是否有效。已经提交的写入不能靠取消撤回。

示例使用当前有效预设临时分析输入。缺少有效预设或参数时提示玩家，执行时固定线程，不产生新轮次。

```tsx
import {useState} from 'react'
import {useSRAgentAPI, useSRCommand, useSRSession} from '@sillyrealms/sdk'

export default function Analyze() {
  const session = useSRSession()
  const agent = useSRAgentAPI()
  const [message, show] = useState('')
  useSRCommand({
    id: 'analyze',
    title: '分析',
    async execute({rawArgs, signal}) {
      const agentId = session.runtimeConfig.agentId
      if (!agentId) return show('请先选择可用的预设')
      if (!rawArgs.trim()) return show('请输入分析内容')
      const result = await agent.execute({
        agentId, input: rawArgs, threadId: session.thread.id
      }, {signal})
      signal.throwIfAborted()
      show(result.text)
    }
  })
  return <output>{message}</output>
}
```

## 5. Settings 跨存档读取与 RunData

### 5.1 两种调用方式

```ts
// 会话组件顶层
const runs = useSRRunAPI()
const {thread} = useSRSession()
async function readLatest(signal: AbortSignal) {
  if (!thread.latestRunId) return null
  return runs.getData({threadId: thread.id, runId: thread.latestRunId, key: 'summary'}, {signal})
}
```

```ts
// Settings 中已选择存档的子组件顶层
const targetRuns = useSRRunAPI({sessionId})
async function readPage(signal: AbortSignal, cursor?: string) {
  return targetRuns.queryData({threadId, key: 'summary', limit: 32, ...(cursor ? {cursor} : {})}, {signal})
}
```

插件通过 `useSRPlugin().pluginData` 自行维护 worldId、sessionId、threadId 和展示信息。目录只作导航，不能授予权限或证明目标存在。未选择存档时不挂载目标子组件。切换目标时作者取消旧请求并忽略迟到结果，可按存档和线程标识重建子组件。旧 API 引用不能被改投新存档。

| RunAPI 方法 | 会话组件，无参数 | 插件 Settings，显式 sessionId |
| --- | --- | --- |
| query、get、deleteTail、stop | 当前存档 | 不提供 |
| getData、queryData | 当前存档自身来源 | 指定存档本插件，只读 |
| setData、deleteData | 当前存档自身来源 | 不提供 |

Settings 重载在类型上只返回两个方法，运行时也只构造这两个方法。Settings 无参、会话显式传 sessionId、世界介绍调用任一重载均拒绝。作者不能在每个方法中另传 sessionId、namespace、providerId 或凭据。类型检查不能替代真实入口和服务端校验。

| 其他能力 | 会话世界组件 | 会话插件组件 | 世界介绍 | 插件 Settings |
| --- | --- | --- | --- | --- |
| Session、事件、Thread、Composer、Command | 当前会话 | 当前会话 | 无 | 无 |
| World | 当前绑定 | 有绑定时可读 | 本作品 | 无 |
| StateAPI | 有世界时三种作用域 | 有世界时三种作用域 | 本世界 global | 无 |
| useSRPlugin().pluginData | 无 | 本插件 | 无 | 本插件 |
| AgentAPI、CapabilityAPI | 绑定会话 | 绑定会话 | 无 | 无 |
| ModelConfigAPI | 可用 | 可用 | 可用 | 可用 |
| AssetAPI | 现有来源范围 | 现有来源范围 | 自身 URI 查询 | 自身 URI 查询 |

UIState 和 Locale 维持本地语义。reveal 只定位可用的本来源面板。可选 World 在无世界时返回 null。Settings 的只读限制仅针对 RunData，原有 PluginData 仍可读写。没有新增存档列表、世界状态或历史正文权限。

### 5.2 同一请求头，两种绑定

[当前绑定](../../apps/server/src/api/binding.ts) 必含 sessionId。[access.check](../../apps/server/src/api/access.ts) 遇到 X-SR-Binding 会自动校验会话身份。[插件路由](../../apps/server/src/api/routes/plugins.ts) 也把带头的 PluginData 请求视为会话请求。直接让 Settings 共用现有会话 token 的发送逻辑会误拒绝请求，放宽所有路由则会扩大权限。

1. 将绑定定义为按用途区分的联合类型。会话绑定保留 sessionId、来源、组件及实例校验。Settings 绑定仅用于加载设置页的插件，含插件 ID 与当前启用实例标识，不绑定存档。两者使用同一 `X-SR-Binding` 传输和既有签发校验设施。会话读取函数只接受会话用途，管理入口继续拒绝携带绑定的调用。
2. Host 通过管理入口 `GET /plugins/:publisher/:name/setting` 获取组件与同一插件实例的 Settings 绑定。[PackageView](../../apps/web/src/host/stage/PackageView.tsx) 仅把组件文件与随机 scope 放入 Boot，凭据留在 Host 的 Caller 记录。禁止将带 token 的对象展开到 Frame、作者代码或日志。
3. [Host 分发](../../apps/web/src/host/client/sdk.ts) 先根据真实入口、scope 和方法选择允许的调用。Settings 只对两个 RunData 读取请求附加此绑定，复用现有 HTTP 层的 token 选项。PluginData、模型配置及自身 URI 查询保持原调用路径，不默认携带 Settings token。会话来源继续绑定当前存档。其他方法保留现有入口限制。
4. 会话单条操作复用 `/sessions/:id/threads/:threadId/runs/:runId/data/{get,set,delete}`。增加 `POST /sessions/:id/threads/:threadId/runs/data/query`。Settings 仅增加 `POST /plugins/:publisher/:name/run-data/{get,query}`，请求体明确 sessionId、threadId 及相应定位或分页字段。路径里的插件 ID 由 Host 生成。两个入口复用 Threads 的目标与查询实现。
5. 服务端为 Settings 开设只读校验入口，核验绑定用途、路径插件 ID 和启用实例，复用 access.check 内部的目标存档访问策略及取消检查，异步校验后再次核实实例。保留普通 access.check 的会话限制。既不能要求目标存档正在打开，也不能将 Settings 绑定用于普通会话路由。禁止会话绑定访问 Settings 专属路由。禁用、重装、实例替换使旧绑定失效。关闭页面由 Host 清理调用者并中止在途请求。
6. 验证存档、线程和单条轮次归属后，由真实来源派生 namespace。Settings 只查 `plugin/<id>`，不返回其他插件、世界内部数据或正文。目标不存在报错，合法轮次缺键返回 null，合法线程无匹配项返回空页。会话写删保留版本条件，0 表示预期缺失，正数须匹配现存版本，冲突返回 VERSION_CONFLICT。首版不定义 Settings 写删路由。

### 5.3 跨请求分页与成本

- 每次按一个来源、存档、线程和 key 查询，按 runs.seq 倒序。默认 32，范围 1 到 100。[现有 SQL](../../apps/server/src/platform/threads/store/run-data.ts) 取 limit + 1 条匹配行，截去探测行。每项只含 runId、key、value、version，末页 nextCursor 为 null。禁止逐轮请求或读取正文。
- [脚本历史窗口](../../apps/server/src/platform/threads/history/window.ts) 每次生成随机前缀，其游标只在该窗口有效。HTTP 另用受校验游标，绑定来源、存档、线程、key、首屏上界轮次 ID 与序号、上一页末轮 ID 与序号。每页重新授权并检查边界。下一页从末序号减一开始。篡改、串用、边界轮删除或替换返回 INVALID_CURSOR，调用方从首屏重查。
- 新轮次只在刷新后出现，既有键的值反映该页查询时的内容。跨页不持有数据库事务。保持服务端脚本原有历史上界和游标语义。
- 不添加 session_id、thread_id 冗余列。[当前表结构](../../apps/server/src/platform/threads/store/schema.ts) 已有 runs_page 索引、run_data 主键和删轮级联。复制两列仍需由 runs.seq 决定顺序。对稀疏或不存在的键，限制返回条数无法限制扫描轮数。

本次评审用 Node 22.23.2、SQLite 3.53.4 在内存中复用当前表结构和 dataRows.page SQL。单线程 1 万轮，每条值为 JSON 数字 1，首屏取 32 加 1 条，预热 10 次后取 51 次的中位数。查询计划先走 runs_page，再按 run_data 主键查找。

| 键分布 | SQL 匹配行数 | 首屏查询中位耗时 |
| --- | --- | --- |
| 每轮都有 | 33 | 0.025 ms |
| 每 100 轮一条 | 33 | 0.794 ms |
| 键不存在 | 0 | 2.444 ms |

这组结果只反映本机内存首屏查询，不含磁盘、HTTP、授权、真实大值或组件渲染。实施时需记录真实分页链路及扫描成本，不将这些数字作为性能承诺。

## 6. 组件、Frame 与宿主落点

```mermaid
flowchart TB
    C[组件顶层 Hook] --> V[Session 和 World 快照]
    C --> L[Command 注册与 Composer 交互]
    C --> A[各领域 API]
    V --> F[Frame 本地状态]
    L --> F
    A --> I[按 Runtime 和 Owner 绑定的调用函数]
    I --> H[Host 按 scope 查真实来源与入口]
    H --> S[会话绑定]
    H --> P[Settings 插件绑定]
    H --> W[世界介绍绑定]
    S --> D[Threads]
    P -->|仅读本插件 RunData| D
    S --> E[世界状态和其他已有服务]
    W --> E
```

1. 拆掉集中构造所有服务的 services 工厂。抽取小型内部 useInvoke，只绑定 Runtime、Owner、signal 和进度转发。各 Hook 只构造自己领域的 API。领域模块直接从 contracts 复用入参和结果。避免建立运行时服务注册中心。
2. Frame 升至 13。将 `usage`、`stop`、`runs.delete` 统一为 `threads.usage`、`runs.stop`、`runs.deleteTail`。同步平台自用调用点、默认线程归一化、删除响应归并、发送结果不确定时的错误标记及测试。RunAPI 的四个数据方法依次调用 `runData.get`、`runData.query`、`runData.set`、`runData.delete`。只有前两个 RPC 允许 Settings 传入目标存档。其余既有 RPC 如 agent.*、models.*、plugin.* 仍与后端路由对应，公开 Hook 名不强制决定传输名。握手版本不同即拒绝，禁止回退试调。
3. Host 继续按 MessagePort 和调用 scope 查 Caller。调用选项与业务参数分离。类型、Frame 严格解析、Host 所属入口和服务端授权逐层校验。服务端以真实绑定和目标记录为准。现有平台专属方法仍不导出。
4. 组件编译器保留受限模块清单，清理指向旧 Hook 的诊断。公开值导出与 SDK 根入口一致，缺失导入报明确错误。类型导入不作为运行时取值。避免复制一份易过时的完整导出清单。命名空间属性、动态访问以及旧 Session 属性由类型测试和实际运行覆盖，不承诺静态识别任意脚本。

### 生命周期与性能

| 场景 | 责任与实现 |
| --- | --- |
| 组件来源释放、插件禁用或替换 | SDK 与宿主按 Owner 信号清理事件监听、预测、命令和临时请求。重复清理安全 |
| 普通异步请求 | 作者按业务生命周期传递 AbortSignal，切换选中目标时取消旧请求并忽略旧响应。SDK 合并来源信号，不自动取消无关调用 |
| 声明式字段订阅 | useSRState 按路径、作用域和目标订阅，SDK 清理旧订阅并忽略过期响应 |
| 命令注册 | 只在 React 提交后更新回调引用，注销时自动触发该注册的 signal。作者把 signal 传入请求并检查异步结果 |
| 正式任务受理后 | 卸载只停止观察。停止任务需明确调用 runs.stop，不与草稿或命令清理联动 |
| 切换会话、线程或 Settings 目标 | 已创建的 API 保持其绑定，释放后拒绝调用。显式传入的方法目标按请求固定，不通过全局当前选择重定向 |
| 服务引用与快照 | 同一 Hook 按 Runtime、Owner 和 sessionId 等标量记忆，重复传入同值对象不重建。服务不订阅 Live。Frame 内部可继续使用 Live，组件的 Session 与 World 各自通过独立订阅和稳定快照更新 |

## 7. 交付、影响与恢复

- 这是前端 SDK 断代。当前发行输入中，教妹妹开车使用旧 session.runs、events、推理、模型、媒体和资源入口。行动建议预装包 0.0.6 使用旧 RunData、草稿和预测入口。它们会受影响。当前发行输入要在切换前对齐，历史安装包、外部作品和存档中的作者代码不改写。没有自动降级。独立插件由各自仓库发布，主仓只接受正式发行原件，不要求相邻源码参与构建。没有合适发行包时记录发行阻塞，不能把旧包装成新版。
- 验证走公共 SDK、Frame、Host 和服务端。以命令调用临时 Agent、私有线程推理和停止、跨档分页、世界介绍读取全局状态四条链路为主。测试只验证通用能力，独立插件的产品行为归作者仓库。具体断言见 [任务清单](tasks.md)。
- 以同一次构建交付 Host、Frame、SDK、服务端及匹配的发行输入。失败时整体恢复上一个配套版本并刷新页面。关闭旧端口和在途任务，旧游标失效后重查。不降级或清空数据库，不自动撤销已成功保存的用户内容。验收使用独立临时数据根并演练备份恢复。
- SDK 0.4.0、Frame 13、17 个 Hook、Settings 只读 RunData 与不改表为本版验收边界。实施可自行决定内部文件合并、私有辅助函数、测试夹具组织与文案，不自行扩大授权。删除能力时只需移除对应领域导出、传输方法和授权入口，其他领域无须同步修改 SessionView 或 CommandCall。

### 计划文件树

下表为实施时的主要落点。此次只交付本目录两份文档。

```text
SillyRealms/
├── packages/contracts/src/
│   ├── frame.ts                                  修改，协议、操作名与严格目标解析
│   ├── session.ts                                修改，ComponentConfig 有效预设投影类型
│   └── session-events.ts                         修改，复用 RunData 行并声明分页结果
├── packages/sr-sdk/
│   ├── package.json                              修改，组件 SDK 版本
│   └── src/
│       ├── index.ts、types.ts、runtime.ts         修改，公开导出、领域类型与 Live 投影
│       ├── hooks.ts、services.ts                 删除，拆分后不保留转发层
│       ├── invoke.ts、session.ts、world.ts        新增，调用绑定、快照和事件
│       ├── threads.ts、runs.ts、state.ts          新增，线程、轮次与世界状态
│       ├── run-data.ts、plugin.ts                 新增，内部轮次数据操作与插件入口
│       ├── agent.ts、model-config.ts              新增，Agent 调用与连接查询
│       ├── capability.ts、assets.ts               新增，生成能力与文件操作
│       └── composer.ts、command.ts、ui.ts          新增，本地交互、命令、UI 和语言
├── packages/sr-ui-compiler/src/allowed.ts         修改，清理过时的导入诊断
├── apps/web/src/
│   ├── frame/{state,commands,session-usage}.ts    修改，状态同步、注册、线程用量
│   ├── frame/composer.tsx、frame/submission.ts   修改，停止、尾轮删除与重试
│   ├── frame/*.test.ts                           修改，命令、删除、用量与恢复断言
│   ├── frame/loader.ts                           修改，校验实际 SDK 运行时导出
│   ├── host/stage/{PackageView.tsx,channel.ts}    修改，Settings 来源与释放
│   └── host/client/sdk.ts                        修改，按调用用途选取绑定、校验目标和分发
├── apps/server/src/
│   ├── api/{binding,access}.ts                    修改，区分会话与 Settings 用途
│   ├── api/routes/{plugins,threads}.ts            修改，受限跨档入口及会话分页
│   ├── main/compose.ts                           修改，接线复用插件启用实例验证
│   ├── platform/threads/index.ts                 修改，统一轮次目标及分页入口
│   └── platform/threads/run-data-page.ts          新增，分页边界与跨请求游标
├── distribution/preinstall/worlds/driving/        修改，当前发行组件与作品版本
├── distribution/{manifest,rights}.json            修改，按正式输入核验版本、来源和摘要
├── distribution/preinstall/plugins/              修改，仅在取得适配后的正式原件时更新
├── tests/{fixtures,stage,product,release}/        修改，切换调用方并验证真实运行
├── tests/{sdk-surface,settings-run-data}.test.ts  新增，公开契约与权限负例
├── tests/stage/sdk-lifecycle.spec.ts              新增，订阅、命令、切换和取消
├── docs/{authoring,plugin-development}.md         修改，作者示例和断代说明
├── docs/runtime/{stage,plugins,world}.md          修改，能力矩阵与生命周期
└── AGENTS.md、apps/{web,server}/AGENTS.md         修改，维护长期职责与来源边界
```
