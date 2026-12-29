# 前端组件 SDK 重构方案

**状态**　评审稿，尚未实施。对应 [实施与验收清单](tasks.md)。基线是当前工作树的 `@sillyrealms/sdk 0.3.0` 和 Frame 12。目标为组件 SDK 0.4.0 和 Frame 13。允许破坏性变更，删除旧入口，不维护两套调用方式。

## 1. 作者应该如何选择入口

读取当前存档信息用 `useSRSession()`，读写世界状态用 `useSRStateAPI()`，保存本来源的轮次数据用 `useSRRunDataAPI()`。命令通过 `useSRCommand()` 独立注册，输入框操作交给 `useSRComposer()`。组件与命令使用相同的 Hook 和调用身份。

当前 [SessionView](../../packages/sr-sdk/src/types.ts) 把快照和九类能力放在一起。[services](../../packages/sr-sdk/src/services.ts) 在每次读取会话时将它们展开，[useSRState](../../packages/sr-sdk/src/hooks.ts) 为了发请求和订阅事件也要订阅整个会话。CommandCall 又注入了其中部分能力。增加一个数据接口需要在多个入口决定是否再暴露一次。目标是让各领域独立发布类型和实现，增加一项能力只改它自己的契约、绑定及相应传输。

| 维度 | 判断 | 决策 |
| --- | --- | --- |
| 数据库 | 不涉及 | 本版复用 runs 与 run_data，新增跨请求分页查询。新增列的取舍见第 5 节 |
| 架构 | 涉及 | 区分响应式快照、按领域调用的服务、声明式注册和组件树本地交互 |
| 接口 | 涉及 | 组件 SDK 公开导出、命令参数、Frame 方法、Settings 和会话的 RunData 查询 |
| 依赖 | 不涉及 | 复用 React、Contracts、现有 HTTP、绑定和 Threads 实现，不引入第三方库 |
| 安全 | 涉及 | Settings 有独立来源约束，仅访问自身数据，每次核验目标存档权限 |
| 兼容策略 | 涉及 | 一次切换，无别名、代理、旧参数适配或双协议。世界卡数据协议维持 1.0 |

本方案只定义平台组件 SDK。保留服务端 `ctx.*`、EJS、Agent 执行链路和世界状态数据语义。没有新增世界卡或存档枚举、资料、上下文、管理权限和插件专用能力。之前的 [Settings 需求记录](../world-evolution/sdk-review.md) 描述重构前状态和备选项，本稿独立给出平台建议。

## 2. 公开契约总表

命名按调用方式区分。读取视图或注册 React 生命周期用 `useSRXxx`。通过 Host 访问领域服务用单数 `useSRXxxAPI`。Frame 内的交互对象和事件订阅不带 API 后缀。类型从 `@sillyrealms/sdk` 根导出，作者无需导入内部路径。

| 当前入口 | 目标入口 | 返回类型或主要成员 |
| --- | --- | --- |
| `useSRSession()` | `useSRSession()` | 只读 SessionView，字段见下节 |
| `session.events` | `useSRSessionEvents()` | SessionEvents，保留 subscribe 的事件名、来源过滤与取消函数 |
| `session.threads`、`session.usage()` | `useSRThreadAPI()` | ThreadAPI，create、list、get、delete、usage |
| `session.runs`、`session.stop()` | `useSRRunAPI()` | RunAPI，query、get、deleteTail、stop |
| `session.runData` | `useSRRunDataAPI()` | RunDataAPI，get、query、set、delete。Settings 需指定目标 |
| `session.state`、`useSRStateAPI()` | 只保留 `useSRStateAPI()` | StateAPI，query、update |
| `useSRState(path, target)` | 原名 | 字段值、exists、loading、error、refresh，可写目标另有 set |
| `useSRWorld()` | 原名 | WorldView，完整定义与绑定信息。保留 optional 重载 |
| `useSRPlugin().pluginData` | `useSRPluginDataAPI()` | PluginDataAPI，get、list、set、delete。删除空壳 useSRPlugin |
| `useSRAgent()` | `useSRInferenceAPI()` | InferenceAPI，run、execute、complete |
| `useSRModels()` | `useSRModelConfigAPI()` | ModelConfigAPI，list、describe |
| `useSRCapabilities()` | `useSRMediaAPI()` | MediaAPI，generateImages、tts |
| `useSRAssets()` | `useSRAssetAPI()` | AssetAPI，get、read、write。保留 get 的来源、分页和 URI 重载 |
| `session.setDraft()`、`session.offerComposerPrediction()` | `useSRComposer()` | Composer，setDraft、offerPrediction |
| `useSRCommand(command)` | 原名，简化 execute 入参 | 声明式注册，返回 void |
| `useSRUI()`、`useSRUIState()`、`useSRLocale()` | 原名 | 本来源面板定位、临时界面状态、语言 |

保留现有 SR 组件、具名组件、故事插槽 props、文档渲染和阅读器行为。删除被取代的导出类型，补齐 ThreadUsage、ThreadRef、RunPage、RunDataRow、RunDataPage、SetDraftResult 及各服务类型。服务名变更只影响组件侧。底层接口复用原有请求和结果，所列签名变更除外。

### 推理、模型配置与媒体

- `inference.run({agentId, input, threadId?}, controls)` 请求正式轮次。保留 onAccepted、事件、超时和取消。正式受理后卸载组件只取消观察，主动停止必须明确调用 RunAPI。
- `inference.execute({agentId, input, threadId?}, controls)` 临时执行 Agent。`inference.complete({messages}, controls)` 直接用传入消息补全，无需 agentId。两者均不创建正式轮次。保留现有可选 modelConfigId 和 options。前端 complete 不自动获得服务端完成回调中的叙事上下文。
- 三种文本请求统一称 Inference。Agent 容易被理解为预设查询或管理，且无法准确描述直接补全。ModelConfig 表示玩家已配置的模型连接，`list({limit?, cursor?}, opts?)` 返回公开摘要，`describe({modelConfigId, operation:'tts'}, opts?)` 读取当前支持的参数。不得返回密钥或扩展到任意模型管理。
- 媒体服务承接图像和语音生成。资源服务管理已有文件。两者使用不同授权与结果类型。已有控制参数保持原意，`signal` 留在本地调用选项内，不进入 RPC 数据体。

## 3. 会话、线程与轮次

```ts
type SessionView = Readonly<{
  sessionId: string
  title: string | null
  threadId: string
  runtimeConfig: ComponentConfig
  effectiveAgentId: string | null
  status: 'unknown' | 'idle' | 'generating'
  latestRunId: string | null
  activeRunId: string | null
}>

type ThreadTarget = { threadId?: string }
type RunTarget = ThreadTarget & { runId: string }
type RequestOptions = { signal?: AbortSignal }  // 取代 ReadOptions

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
  stop(target: RunTarget, opts?: RequestOptions): Promise<void>
  deleteTail(target: {threadId: string, runId?: string}, opts?: RequestOptions): Promise<RunDeleted>
}
```

- [Frame 状态](../../apps/web/src/frame/state.ts) 已持有 view、page 和等待受理标记。title、threadId 来自 StageView，activeRunId 来自当前线程 page。仅复制 ComponentConfig 白名单字段，保留显式空模型和空预设结果，隐藏观测、展开偏好、内部目录和绑定令牌。无会话时抛 SESSION_REQUIRED。
- latestRunId 指当前线程最新轮，可能正在运行或已经停止。activeRunId 只指已受理且活跃的轮次。等待受理允许 generating 且 activeRunId 为空。断线显示 unknown，禁止用最后的快照推断仍在生成。其他线程事件可订阅，不改变当前快照。删除尾轮按响应恢复 latestRunId，保留事件去重及迟到消息丢弃。
- ThreadRef 为 `{id: string}`。会话服务只操作当前存档。可省略的 threadId 延续默认 main，需要其他线程时显式传入。deleteTail 明确要求线程，提供 runId 时校验仍是尾轮，省略时删除请求执行时的尾轮。对确认过的目标应传 runId。保留服务端现有删除条件及级联。
- usage 统计指定线程的累计用量、最近一轮、最近上下文和预算失败信息。单轮用量直接看 RunView.usage。现有 [用量面板](../../apps/web/src/frame/session-usage.ts) 与 SDK 共用线程接口，保留 `/usage`、`/status`。stop 操作已受理的具体轮次，私有线程没有输入框也能停止。
- 快照从稳定的外部存储读取，只有公开字段变化才通知相应读者。事件和服务不订阅 Live。useSRWorld 只订阅世界视图，不能因每个文本增量重新构造世界对象。服务引用在同一 Hook、Runtime、Owner、目标不变时稳定，调用前检查来源是否存活，旧服务绝不重新绑定。
- `useSRState` 内部依赖 StateAPI 和 SessionEvents。保持 global、session、run 的查询与写入，run 省略 runId 读取最新有效值且无 set，指定 runId 则读截至该轮的值，可写该轮。保持路径父子匹配、删轮恢复、请求取消与旧响应隔离。世界介绍页仍通过 StateAPI 操作 global。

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

示例展示命令如何将尾轮记录的版本显示在组件中，不创建剧情轮次。

```tsx
import {useState} from 'react'
import {useSRCommand, useSRRunAPI, useSRRunDataAPI, useSRSession} from '@sillyrealms/sdk'

export default function InspectLatest() {
  const [result, show] = useState('')
  const {threadId} = useSRSession()
  const runs = useSRRunAPI()
  const data = useSRRunDataAPI()
  useSRCommand({
    id: 'inspect-latest',
    title: '查看最新记录',
    async execute({rawArgs, signal}) {
      const [tail] = (await runs.query({threadId, limit: 1}, {signal})).items
      signal.throwIfAborted()
      if (!tail) return show('还没有轮次')
      const key = rawArgs.trim() || 'summary'
      const row = await data.get({threadId, runId: tail.id, key}, {signal})
      signal.throwIfAborted()
      show(row ? `轮次 ${tail.id} · 记录版本 ${row.version}` : '本轮没有这条记录')
    }
  })
  return <output>{result}</output>
}
```

## 5. RunData 的目标与权限

同一服务按挂载入口绑定。会话中用 `useSRRunDataAPI()`，Settings 中由插件用 PluginData 登记的元数据选择存档，再在子组件顶层调用 `useSRRunDataAPI({sessionId})`。未选择时不挂载子组件。切换选择时按 sessionId、threadId 重建子组件并取消旧请求。任何旧引用只能指向原目标，禁止改投新存档。

| 能力 | 会话世界组件 | 会话插件组件 | 世界介绍 | 插件 Settings |
| --- | --- | --- | --- | --- |
| Session、事件、Thread、Run、Composer、Command | 当前会话 | 当前会话 | 无 | 无 |
| World | 当前绑定 | 有绑定时可读 | 本作品 | 无 |
| StateAPI | 有世界时三种作用域 | 有世界时三种作用域 | 本世界 global | 无 |
| RunDataAPI | 自身来源，当前存档 | 自身来源，当前存档 | 无 | 本插件，显式存档 |
| PluginDataAPI | 无 | 本插件 | 无 | 本插件 |
| InferenceAPI、MediaAPI | 绑定会话 | 绑定会话 | 无 | 无 |
| ModelConfigAPI | 可用 | 可用 | 可用 | 可用 |
| AssetAPI | 现有来源范围 | 现有来源范围 | 自身 URI 查询 | 自身 URI 查询 |

UIState 与 Locale 维持本地语义，reveal 只定位可用的本来源面板。可选 World 在无世界时返回 null。无会话不能借 Settings 的 RunData 目标获得会话对象、事件、世界状态、历史正文或推理权限。

```ts
type DataKey = RunTarget & {key: string}
type RunDataPage = {
  items: readonly (RunDataRow & {runId: string})[]
  nextCursor: string | null
}
interface RunDataAPI {
  get(target: DataKey, opts?: RequestOptions): Promise<RunDataRow | null>
  query(input: ThreadTarget & PageQuery & {key: string}, opts?: RequestOptions): Promise<RunDataPage>
  set(input: DataKey & {value: Json, version?: number}, opts?: RequestOptions): Promise<RunDataRow>
  delete(input: DataKey & {version?: number}, opts?: RequestOptions): Promise<{deleted: boolean}>
}
```

**待确认的权限选择**　建议 Settings 首次开放 get、query。跨档写删单独确认，未确认前仅实施读。读写获批后，Settings 重载返回的类型将写删的 version 设为必填，Host 和服务端同时验证。会话内保留可选版本。以下跨档写删说明为获批后的具体方案。

```ts
declare function useSRRunDataAPI(): RunDataAPI
declare function useSRRunDataAPI(target: {sessionId: string}): Pick<RunDataAPI, 'get' | 'query'>
```

两个页面共用同一 SDK 模块。TypeScript 能限制带目标的返回类型，无法从组件源码推断其真实挂载入口。Settings 调用无参重载、会话调用有参重载均在运行时拒绝。

- 单条按确切 runId 寻址。合法轮次缺键返回 null，非法目标报错。version 为 0 表示预期缺失，正数须匹配现存版本，冲突报告 VERSION_CONFLICT 并重新读取，禁止无条件重试。Settings 删除只接受正数。沿用 [RunData 存储](../../apps/server/src/platform/threads/store/run-data.ts) 的版本语义，删键后重建可能重用版本，不能宣称能识别跨删除重建的全部冲突。
- 会话请求禁止显式 sessionId。Settings 请求必须有 sessionId，threadId 缺省 main。由 Hook 在每次调用时固定附带目标。请求拒收 namespace、providerId、来源令牌等作者可伪造的字段。PluginData 目录只是导航，worldId 不参与授权。不自动跨档继承或补建数据。
- 舞台沿用 X-SR-Binding 和已有单条路由，增加 `POST /sessions/:id/threads/:threadId/runs/data/query`。Settings 使用独立的 `POST /plugins/:publisher/:name/run-data/{get,query,set,delete}`，由 Host 组装路径。只安装已确认的路由，严格校验输入。两条路径均调用 Threads 的同一组读写方法。
- Settings 加载 `/plugins/:publisher/:name/setting` 时，由服务端为当前启用实例出具仅限 Settings 的凭据。凭据只存在 Host 的调用者记录，经专用请求头发送，绝不进入 Boot、组件、日志或通用会话 token。复用服务端绑定的签发校验设施，区分用途，Settings 凭据不可作为会话绑定。签发限定管理入口。校验插件 ID、当前实例、有效来源，再执行 `access.check(c, sessionId)`，异步检查完成后复核实例。禁用、重装、替换、关闭及请求取消均阻断后续调用。Settings 的身份依赖插件启用和存档可访问性，无须该存档当前挂载舞台。
- 服务端按绑定派生来源，插件限定 `plugin/<id>`，世界沿用世界组件私有来源。Settings 禁止世界来源。核实线程和轮次的归属，不开放 World 内部命名空间。外层 Host 分发先处理受限的 Settings RunData 子集，然后保留其他能力的 SESSION_REQUIRED 校验。不得通过简单删除会话校验放权。

### 分页与数据库取舍

- 按一个固定 key、一个来源和一条线程查有记录的轮次，按 runs.seq 倒序。默认 32，范围 1 到 100。复用已有 dataRows.page 读取 limit + 1 行，服务端截去探测行，结果只含 runId、key、value、version。禁止逐轮做 get 或读取正文。空线程返回空页，目标不存在报错。
- [现有历史窗口](../../apps/server/src/platform/threads/history/window.ts) 每次创建随机前缀，脚本的 page 游标不能跨 HTTP 请求。新增面向请求的受校验游标，绑定来源、存档、线程、key、首屏上界轮次 ID 和序号、上一页末轮 ID 和序号。复查边界仍在原线程，下一页从末序号减一开始。串用、篡改、边界轮删除或替换返回 INVALID_CURSOR，清空旧页重查。每页重做授权。首屏后新增轮次只在刷新时出现，既有键的内容按请求时读取，不承诺跨页事务快照。服务端 Hook 的窗口与游标保持原状。
- **建议本次暂不加 session_id、thread_id 列。** 当前 runs.id 唯一，已有联合范围查询和 run_id 外键级联。复制两列无法替代按 runs.seq 排序。稀疏 key 可能扫描较多轮次，实施时记录 1 万轮密集及每百轮一条的查询计划、扫描量与耗时，再判断收益。若需改变存储，单独评审联合外键、索引、受理暂存批量写入、数据库版本、迁移与回退。前端破坏性重构不授权清空存档。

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
    P -->|仅本插件 RunData| D
    S --> E[世界状态和其他已有服务]
    W --> E
```

1. 拆掉集中构造所有服务的 services 工厂。抽取小型内部 useInvoke，只绑定 Runtime、Owner、signal 和进度转发。各 Hook 只构造自己领域的 API，卸载中止临时请求并释放监听。领域模块直接从 contracts 复用入参和结果。避免建立运行时服务注册中心。
2. Frame 升至 13。将 `usage`、`stop`、`runs.delete` 统一为 `threads.usage`、`runs.stop`、`runs.deleteTail`。同步平台自用的调用点、删除响应归并和测试。新增 `runData.query` 和受限 Settings 目标。其余既有 RPC 如 agent.*、models.*、plugin.* 仍与后端路由对应，公开 Hook 名不强制决定传输名。握手版本不同即拒绝，禁止回退试调。
3. Host 继续按 MessagePort 和调用 scope 查 Caller。调用选项与业务参数分离。类型、Frame 严格解析、Host 所属入口和服务端授权逐层校验。服务端以真实绑定和目标记录为准。现有平台专属方法仍不导出。
4. 组件编译器保留受限模块清单，清理指向旧 Hook 的诊断。公开值导出与 SDK 根入口一致，缺失导入报明确错误。类型导入不作为运行时取值。避免复制一份易过时的完整导出清单。命名空间属性、动态访问以及旧 Session 属性由类型测试和实际运行覆盖，不承诺静态识别任意脚本。

## 7. 交付、影响与恢复

- 这是前端 SDK 断代。当前发行输入中，教妹妹开车使用旧 session.runs、events、推理、模型、媒体和资源入口。行动建议预装包 0.0.6 使用旧 RunData、草稿和预测入口。它们会受影响。当前发行输入要在切换前对齐，历史安装包、外部作品和存档中的作者代码不改写。没有自动降级。独立插件由各自仓库发布，主仓只接受正式发行原件，不要求相邻源码参与构建。没有合适发行包时记录发行阻塞，不能把旧包装成新版。
- 验证走公共 SDK、Frame、Host 和服务端。以同一命令读取最新记录、私有线程推理和停止、跨档分页、世界介绍读取全局状态四条链路为主。测试只验证通用能力，独立插件的产品行为归作者仓库。具体断言见 [任务清单](tasks.md)。
- 以同一次构建交付 Host、Frame、SDK、服务端及匹配的发行输入。失败时整体恢复上一个配套版本并刷新页面。关闭旧端口和在途任务，旧游标失效后重查。不降级或清空数据库，不自动撤销已成功保存的用户内容。若启用跨档修改，验收使用独立临时数据根并演练导出备份恢复。
- 本稿建议的 SDK 版本、接口名、Settings 权限与不改表选择均为方案内容。实施可自行决定内部文件合并、私有辅助函数、测试夹具组织与文案，不自行扩大授权。删除能力时只需移除对应领域导出、传输方法和授权入口，其他领域无须同步修改 SessionView 或 CommandCall。

### 计划文件树

下表为实施时的主要落点。此次只交付本目录两份文档。

```text
SillyRealms/
├── packages/contracts/src/
│   ├── frame.ts                                  修改，协议、操作名与严格目标解析
│   └── session-events.ts                         修改，复用 RunData 行并声明分页结果
├── packages/sr-sdk/
│   ├── package.json                              修改，组件 SDK 版本
│   └── src/
│       ├── index.ts、types.ts、runtime.ts         修改，公开导出、领域类型与 Live 投影
│       ├── hooks.ts、services.ts                 删除，拆分后不保留转发层
│       ├── invoke.ts、session.ts、world.ts        新增，调用绑定、快照和事件
│       ├── threads.ts、runs.ts、state.ts          新增，线程、轮次与世界状态
│       ├── run-data.ts、plugin-data.ts            新增，私有存储与目标绑定
│       ├── inference.ts、model-config.ts          新增，文本推理与连接查询
│       ├── media.ts、assets.ts                    新增，媒体生成与文件操作
│       └── composer.ts、command.ts、ui.ts          新增，本地交互、命令、UI 和语言
├── packages/sr-ui-compiler/src/allowed.ts         修改，清理过时的导入诊断
├── apps/web/src/
│   ├── frame/{state,commands,session-usage}.ts    修改，状态同步、注册、线程用量
│   ├── frame/composer.tsx、frame/submission.ts   修改，停止、尾轮删除与重试
│   ├── frame/*.test.ts                           修改，命令、删除、用量与恢复断言
│   ├── frame/loader.ts                           修改，校验实际 SDK 运行时导出
│   ├── host/stage/{PackageView.tsx,channel.ts}    修改，Settings 来源与释放
│   ├── host/client/sdk.ts                        修改，目标验证与分发
│   └── host/transport/http.ts                    修改，受限凭据传递
├── apps/server/src/
│   ├── api/{binding,access}.ts                    修改，区分会话与 Settings 用途
│   ├── api/routes/{plugins,threads}.ts            修改，受限跨档入口及会话分页
│   ├── main/compose.ts、platform/plugins/index.ts 修改，接线与启用实例验证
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
