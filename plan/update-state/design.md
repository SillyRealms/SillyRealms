# 世界引擎插件的尾轮状态 UI 与 /update-state

> **调用与写回方案已被取代。** Beta 按[手动修正当前轮变量](../sdk-context-selection/design.md#4-手动修正当前轮变量)执行，用相邻两轮的 RunData 和 `agent.execute` 完成核对。下文关于 `agent.continue`、原请求快照、前缀复用和手动写回的设计仅作历史记录。界面与命令部分可独立参考。

[原实施任务](tasks.md) · [新版接口](../sdk-context-selection/api.md) · [新版验收](../sdk-context-selection/tasks.md#t7-接通尾轮变量修正)

## 1. 归属与玩家体验

**世界引擎插件拥有 UI、命令、结算提示词、模型调用、结果解析和执行反馈。** 与行动建议采用相同的扩展方式。组件声明在 `story.after`，通过 `useSRCommand` 注册 `update-state`，通过 `useSRUI().reveal` 展开本插件标签。组件按钮与命令调用同一函数。平台负责通用扩展加载、原轮上下文复用、SDK 调用和已有状态读写契约。

**本次决策**　手动重算采用拟新增的通用 SDK 能力 `agent.continue({threadId, runId, input})`。服务端复用目标尾轮最后一份成功叙事请求及其最终回复。世界引擎只追加一条结算指令，包含待核对的现值和可选个性化说明。原请求中的临时状态已经是玩家行动前的起点。手动重算不会再运行一次状态注入。

系统命令列表不变。无需专用重算路由、平台面板、卡片协议修改或改造 Agent 主循环。需要新增通用 SDK、桥和服务端复用能力。本文中的 `continue` 是提案，当前代码尚未提供。

| 玩家操作 | 世界引擎的行为 |
|---|---|
| 打开「轮次状态」 | 只读最新尾轮已保存值。独立于行动建议，可在叙事附属区切换 |
| `/update-state` | 自动结算失败、漏算时，依据本轮事实复核并补写 |
| `/update-state 只核对钱匣。买十斤番茄只付了一百文，库存已经加过了。` | 把重复扣款的 300 文修正为 400 文，库存保持 10 斤 |
| 面板输入说明，点击“更新状态” | 与命令共用执行、取消和反馈。无说明等价于无参命令 |
| “刷新显示” | 只从存档重读，不调用模型 |
| “仅看变化”“修改说明再算” | 过滤本次差异，或将本次说明放回面板供编辑。再次提交才调用模型 |

点击菜单仅选中插件命令，发送时才执行。手动发起最多一次独立模型请求，可能收费。执行不生成故事、不创建 Run、不改消息、不重放 Hook。按扩展命令原有行为，派发后释放输入框，完成或失败都不清除后续草稿。用户在其他页面或当前页面继续剧情时，手动结果必须经过尾轮及版本校验。

### 尾轮 UI

面板归「插件 · 世界引擎」。与「行动建议」并列，使用标准组件开关、主题和标签选择。示意内容如下。

| 轮次状态　·　行动建议 | 本轮已更新 1 项 |
|---|---|
| 钱匣余额（文） · `money` | ~~300~~ → **400** |
| 番茄库存（斤） · `tomatoes` | 10 |
| 物品 · `bag` | 3 项，展开查看 |
| 本次说明 | 只核对钱匣，库存已经加过了。 |
| 操作 | 仅看变化 · 修改说明再算 · 刷新显示 |

- 声明非空 run 字段时提供标签。只展示 main 当前物理尾轮，不回找上一份快照。开场、生成中、停止和旧档有快照时可以查看。仅已完成的正式玩家轮、最终正文非空、依据有效且模型可用时可以重算。
- 使用 [StoryAfterProps](../../packages/sr-sdk/src/types.ts) 的 runId、status 和 active。面板折叠或切换标签后组件仍挂载，命令仍可用。主动发送命令时只在开始时 reveal 一次。执行结束不抢焦点、不重新展开、不改用户偏好。组件被停用或卸载时释放命令、读取和执行任务，保留原自动结算行为。
- 打开时展示全部根。说明来自本轮字段定义，保留准确 ID。区分 0、false、空字符串和 null。对象、数组按层折叠，长文本分段，按纯文本转义。窄屏操作换行，三语覆盖中英日，状态变化有文字标记，进度可朗读。
- 进行中保留现值并显示“核对中”和“取消”。成功后按回执版本重读并对比本次前后值。空补丁显示“无需更新”。失败保留说明并允许编辑重试。冲突先刷新。写入响应丢失时提示“结果待核对”，只重读，不自动重发。差异和指令只保留在当前尾轮组件内。
- 自动状态由插件自身上报。自动成功和显式更新复用 `state.changed`。无变化与失败通过插件任务记录及可选的 `state.settlement` 来源事件反馈。自动更新只刷新数据，绝不主动切换标签。其他插件未安装时同样可用。

## 2. 为什么需要复用原轮上下文

这里的“最新上下文”特指主线当前尾轮**最后一次产生最终正文的模型请求**。该轮有工具续调时取最后一次 continuation。已有摘要、有效历史、原始预设、资料、临时上下文、玩家输入、工具调用与结果，均按那次请求的实际内容及顺序保留。再接上这次调用的最终助手消息。这个定义与现有自动结算一致。

| 入口 | 上下文如何取得 | 对本需求的影响 |
|---|---|---|
| [自动 Hook 的 ctx.agent.complete](../../apps/server/src/platform/session-runtime/analysis.ts) | 在原请求与最终回复后追加 instruction | 符合预期，但对象及权限只在本次回调内有效 |
| [前端 SDK 的 agent.complete](../../apps/server/src/platform/session-runtime/invoke.ts) | 调用者提供 messages | 只拼最后一轮会丢失前文和工具上下文 |
| [agent.execute](../../apps/server/src/platform/agent/context/prepare.ts) | 按当前预设、有效历史与本次输入重新组装 | 可能再次把最新存档值标为行动前状态，且会重新选择资料和处理预算 |
| [execute 加 providers: []](../../apps/server/src/platform/session-runtime/bind.ts) | 保留有效历史，过滤全部来源 | 可自行补起点和指令，但模板变量及其他临时贡献也会丢失，仍可能触发压缩。无法复现原请求 |
| 拟新增的 agent.continue | 服务端保留目标轮的上下文，在原助手回复后追加 input | 自动和手动共用同一份叙事依据，SDK 不向插件返回原始请求 |

若未来有“只用有效历史并自行注入资料”的独立需求，可以另行讨论选择性关闭某个 Provider 的上下文贡献。此次不增加此开关或多套回退路径。现有 [World Provider](../../apps/server/src/world-provider/index.ts) 的 `state:run` 为 temporary，不在普通历史里，靠历史列表无法恢复。

**实现还需解决引擎自身的 UI 归属。** [注册](../../apps/server/src/main/compose.ts) 中 `sillyrealms/world` 是内置插件，但 [readUI](../../apps/server/src/world-provider/ui.ts) 返回 `kind:'world'` 的卡片目录，绑定也属于世界卡。因此保留卡片现有来源，给引擎自己的插件 UI 独立绑定。

### 2.1 一个插件，两种资源归属

保留世界卡现有 providerId、slot 偏好、资源路径、`useSRWorld` 及事件身份。世界引擎增加随自身注册、释放的独立 UI 来源。它只提供 `readUI / components / resourceVersion`，不再次注册插件目录、工具、上下文或 Hook。

| 项目 | 世界卡 UI（已有） | 世界引擎 UI（新增） |
|---|---|---|
| UI 目录键 | `sillyrealms/world` | 建议内部键 `native-ui:sillyrealms/world`，与合法插件 ID 空间分离 |
| 绑定身份 | `ownerKind:'world'`，ownerId 为安装 ID | `ownerKind:'plugin'`，ownerId 为实际插件 ID `sillyrealms/world` |
| 组件来源 | 原卡声明及卡片文件 | 内置插件自身组件包，随服务端构建交付 |
| 插件命令与设置 | 现有世界卡分组 | 插件分组，显示“世界引擎”，使用已有组件开关 |

UI 目录键只用于组件解析、命令消歧、标签和生命周期。权限、插件资产归属、RunData 绑定、观测身份均取服务器确认的实际所有者。来源事件继续使用 `sillyrealms/world`。不把内部键当成第二个真实插件 ID。插件列表仍只有一个世界引擎。

- 由 `world-provider` 导出引擎 UI 来源，组合根随原登记一次性准备、发布并共同释放两个来源。依据同一登记实例、世界安装身份和 revision 生成版本。由原插件身份做启用及排序检查。无世界绑定或没有 run 定义时不提供新来源的组件。沿用 [组件按需交付](../../apps/server/src/platform/session-runtime/ui.ts) 和 [Host 的来源验证](../../apps/web/src/host/stage/providers.ts)，禁止跨来源引用。校验目录键及版本后才签发插件绑定，换卡或旧实例的绑定失效。
- 插件通过已有 `world/read` 取本次绑定字段和姓名。为避免为每次准备 UI 读取完整世界包，展示投影仅按需查询 run 定义是否存在。字段定义仅在加载插件组件时读取，由插件把 展示所需的 id、type、description 和稳定世界修订投影为组件包中的 JSON，按自动流程替换姓名。默认值、存档值、私有资料、模型配置和凭据不进入文件。资源版本必须区分会话及玩家角色，避免缓存串用。
- UI 用现有扩展编译、挂载、注销与来源校验。Frame 只增加通用方法守卫，系统命令、布局及宿主写入权限保持不变。内置 UI 文件须由本仓库独立构建和交付，不能依赖相邻插件仓库。

插件 UI 声明示意，version 由插件运行时绑定。

```json
{
  "kind":"plugin","name":"世界引擎","version":"example-version",
  "components":[{"id":"RunState","path":"components/RunState.tsx"}],
  "slots":[{"id":"runState","name":"轮次状态","slot":"story.after","component":"RunState"}],
  "messageRules":[]
}
```

### 2.2 三种状态各自的用途

| 数据 | 来源 | 示例 | 用途 |
|---|---|---:|---|
| 本轮实际起点 | 原叙事请求的「本轮叙事状态」，包含当时的规则 | 500 文 | 推导本轮应有终值，保留原位置且只出现一次 |
| 当前存档 | 插件用 `session.state.query` 精确读目标 runId | 300 文，版本 2 | 标成可能有错的待核对值，作为比较与条件写入基准 |
| 应有终值 | 原正文确认只支付 100 文 | 400 文 | 只写相较现值有差异的路径，使用最终值 |

“上一轮状态”在此取**本轮受理时实际继承并注入的值**。例如 B 继承 500，A 的异步结算稍后才改成 460。B 支付 100，仍应为 400。重读 A 会误算成 360，从当前错误余额 300 再扣又会误算成 200。原前缀已包含 500，无需再保存一份 `ui/basis.start` 或在末尾重复注入起点。

插件在正式 main 上下文成功贡献 `state:run` 时，通过同一受理草稿写一个小型只读标记 `ui/basis`，例如 `{"format":1,"worldId":"inn","revision":7}`。只用于 UI 确认本轮确实有状态输入且定义匹配，绝不代替原请求。未受理、开场、无 run 或临时执行均不生成标记。旧轮缺标记或快照只能查看已存值。

[现有 RunData 路由](../../apps/server/src/api/routes/threads.ts) 默认按 `plugin/<ownerId>` 取插件数据，而引擎服务端使用 `world`。保留受信插件的受限映射提案。SDK 仍调用 `session.runData.get/set`。服务端依据真实绑定取得允许的操作，具体键映射只在插件内部声明。

| SDK 逻辑键 | 引擎同轮私有键 | UI 权限 |
|---|---|---|
| `basis` | `ui/basis` | 只读本轮标记 |
| `job` | `ui/job` | 读取和带版本的写入，禁止删除 |
| 其他 | 无映射 | 拒绝，包含原始 state 和服务端模型上下文 |

普通插件与世界卡原有命名空间保持不变。客户端不能指定 namespace、前缀或访问权限。

## 3. 通用 SDK 能力与服务端实现

### 3.1 自动和手动共用请求组装

```mermaid
sequenceDiagram
    participant R as Session Runtime
    participant T as Threads 私有存储
    participant W as 世界引擎插件
    participant M as 模型
    R->>M: 主线叙事请求（含本轮起始状态）
    M-->>R: 最终助手回复
    R->>T: 正式完成时保存上下文与原轮身份
    R->>W: 原有 run.completed
    W->>R: ctx.agent.complete 自动指令
    R->>M: 原请求 + 最终回复 + 自动指令
    M-->>W: 经原回调返回结果
    Note over W: 玩家主动执行 /update-state 或点击按钮
    W->>W: 锁定尾轮，读当前值和版本，构造纠错指令
    W->>R: SDK agent.continue 指定 runId
    R->>T: 校验来源和尾轮，读取原请求与回复
    R->>M: 同一原请求 + 同一最终回复 + 手动指令
    M-->>W: 经 SDK 返回文本与用量
    W->>R: SDK state.update 按原轮和版本提交
    R-->>W: 回执，按需复读展示真实差异
```

在 [analysis.ts](../../apps/server/src/platform/session-runtime/analysis.ts) 抽取共用执行函数，入参为已绑定模型、冻结的请求前缀、追加文本、预算、取消信号和观测对象。两条路径各自管理权限和生命周期。保留原 Hook 一次调用限制。手动调用不重新分派 `run.completed`，不消耗或延长原 Hook 的权限。

```ts
// 服务端共用逻辑示意。prefix.messages 已含最终助手回复。
const messages = [...prefix.messages, {role:'user', content:input, timestamp:Date.now()}]
if (inputCost(messages, prefix.tools) > limit) throw Error('CONTEXT_WINDOW_EXCEEDED')
const reply = await completeMessages({
  executionId, model, messages, tools:prefix.tools, options:prefix.options,
  serialization:'narrative', signal, trace
})
```

保留原工具声明以保持请求前缀与原工具结果配对。只发一次 direct 推理，不执行工具。拒绝工具调用、截断、空正文和异常结束。不重渲染模板、不执行 Provider、不注入当前状态、不再摘要或压缩、不把结算请求或响应追加到前缀。预算不足直接失败。缓存命中由供应商决定。

### 3.2 保存哪些信息

建议使用 [Threads 的 RunData](../../apps/server/src/platform/threads/store/run-data.ts) 存储每个 Thread **最近一份**成功叙事前缀。使用保留的内部命名空间 `runtime` 和键 `continuation`，不与 SDK 所有者键或插件共享。无需新增表。当前 [captureNarrative](../../apps/server/src/platform/session-runtime/analysis.ts) 捕获的对象包含绑定模型函数，不能整对象落库。

1. 从最终成功的 initial 或 continuation 请求提取可序列化的 `messages`、最终助手消息、`tools`、`options`、原输入预算，和原模型配置 ID、供应商、模型 ID、格式版本及有权追加的来源身份。messages 统一采用原有 capture 后已含最终回复的形式，不再追加第二遍。保留实际请求中的工具配对与结构，禁止保存连接凭据、请求头、函数、信号或观测句柄。
2. 在 [run.ts 的正式完成事务](../../apps/server/src/platform/session-runtime/run.ts) 关联已确认的 runId 与 throughEntryId，在自动回调启动前完成保存。资格来自受信来源的显式声明和本轮实际参与情况，不能依赖自动 Hook 是否后续成功。只在有授权来源、原请求可用、非空正文的正式完成轮保存。临时推理、自动回包、手动重算、停止及开场不产生新前缀。观测关闭仍可用。
3. 用 Threads 公开操作按当前 sessionId、threadId 和 Run 顺序定向替换上一个前缀。每次正式成功都清理上一份，即使新轮无资格也不沿用。通过索引定位前一个已完成的 Run，避免扫描逐轮大对象。上次为停止轮时跳过停止轮定位上一成功轮。随删轮、删线程和删档级联删除。写入前执行结构和大小检查，建议单份 8 MiB 上限。超限或不可序列化时不保留该份，原叙事与自动结算照常，诊断记录原因。实际数据库提交错误遵循现有持久化失败规则。
4. 服务重启后可继续使用已保存的合格尾轮。删除已成功的新尾轮后，旧轮的前缀可能已淘汰，允许查看原状态，提示“本轮缺少原始上下文，无法重新结算”。不借另一轮、当前历史或观测数据拼接。重启或重试不自动调用模型。每线程额外存储量受单份限制，备份中可能包含临时资料和工具响应，按会话私有数据对待。

### 3.3 授权、模型和预算

- 提案将 `agent.continue` 作为通用**受限** SDK 方法。首版由受信登记显式准入，运行时按真实来源与本轮接纳记录校验。世界引擎只在本轮实际注入起始状态后申请。自动 Hook 权限与事后追加权限独立。不能只因有 sessionId、命令名、世界卡绑定或订阅了事件就获准。
- 先校验会话访问、当前插件绑定和原轮许可，再加载消息。验证来源稳定 ID、插件版本、资源身份与修订。进程内旧绑定必须失效，重启后重新签发并对照稳定身份。跨会话、任意历史轮、其他来源、未完成、非空闲尾轮、throughEntryId 不匹配，全部在请求模型前拒绝。检查由服务端完成，插件不能读出原前缀。模型回答可能复述上下文，授权必须与该风险匹配。
- 手动与自动默认沿用原模型及生成参数，避免把原上下文隐式转交其他服务商。通过原配置 ID 重新 [bindText](../../apps/server/src/platform/models/index.ts)，并核对当前会话选择、配置所指供应商、模型与原记录一致。配置被删、改指或切换时明确失败，不静默换模型。密钥按现有连接规则实时读取。输入上限取原限制与当前模型可用输入预算的较小值。提交模型请求前及回包后复核绑定、取消和轮次边界。
- 服务端只消费来源权限、轮次事实和 input，不解析状态名、命令名、世界规则或 JSON 补丁。其他已获准来源可用同一接口对最新剧情做分析，互不重放 Hook。UI 获得本次 TextResult，不能下载快照。当前没有开放给任意第三方的授权开关，后续推广需单独设计授权。

## 4. SDK 调用与实际接口

### 4.1 插件组件注册命令

以下为实现示意。`useRunSettlement`、`StatePanel` 和 `submit` 是插件自己的函数及组件。只从公开 SDK 引入宿主能力。

```tsx
import {useSRCommand, useSRUI, useSRSession, useSRAgent} from '@sillyrealms/sdk'
import type {StoryAfterProps} from '@sillyrealms/sdk'

export default function RunState(props: StoryAfterProps) {
  const session = useSRSession()
  const agent = useSRAgent()
  const ui = useSRUI()
  const panel = useRunSettlement(props, session)

  useSRCommand({
    id: 'update-state',
    title: '更新状态',
    description: '复核最近一轮的状态，会调用模型，可能计费',
    placeholder: '输入纠错说明（可选）',
    execute({rawArgs, session, agent, signal}) {
      ui.reveal('runState')
      return panel.submit({session, agent, instruction: rawArgs, signal})
    }
  })

  return <StatePanel panel={panel}
    onSubmit={instruction => panel.submit({session, agent, instruction})} />
}
```

命令和面板按钮共用同一个组件实例。使用 Hook 的原始调用上下文，避免闭包中旧会话误写。将 pending 放在面板与 submit 互斥中，不能因本次任务开始就改变 `useSRCommand` 的声明签名，否则重注册会中断原命令信号。按 `sessionId + runId + 世界资源版本` 切换上下文，组件释放或新轮出现时中止旧请求。

### 4.2 一套重算函数

拟在 SDK 的 SRAgent 上增加以下方法。命令和 Hook 组件取得的 agent 共用该接口，服务端自动 Hook 仍用原有 `ctx.agent.complete({instruction})`。

```ts
continue(req: {threadId: string, runId: string, input: string},
         controls?: {signal?: AbortSignal, timeoutMs?: number}): Promise<TextResult>
```

`threadId`、`runId` 显式锁定目标。input 为非空追加文本，建议上限 256 KiB，模型上下文预算单独计算。客户端无权覆盖 messages、provider、工具、模型配置、模板或来源身份。以下是世界引擎插件的执行示意。

```ts
const runId = session.latestRunId
if (!runId || session.status !== 'idle') throw Error('TURN_NOT_READY')
const target = {threadId:'main' as const, runId}
const [turn, row] = await Promise.all([
  session.runs.get(runId, {threadId:'main', signal}),
  session.runData.get({...target, key:'basis'}, {signal})
])
checkBasis(row, boundWorld)
const last = turn.messages.findLast(m => m.role === 'assistant')
if (turn.status !== 'completed' || !turn.messages.some(m => m.role === 'user') ||
    last?.status !== 'complete' || !last.content.trim()) throw Error('TURN_NOT_ELIGIBLE')

return withJob(session.runData, target, signal, async job => {
  const t = {scope:'run' as const, ...target}
  const rows = await session.state.query(t, undefined, {signal})
  const {current, version} = requireSnapshot(rows, runId, fields)
  const input = buildSettlementInstruction({current, instruction})
  assertCurrent()
  const reply = await agent.continue({...target, input}, {signal, timeoutMs:60000})
  if (reply.finishReason !== 'stop') throw Error('INCOMPLETE_REPLY')
  const updates = parseUpdates(reply.text)
  await job.check()
  assertCurrent()
  if (!updates.length) return verifyUnchanged(t, version)
  const receipt = await session.state.update({...t, expectedVersion:version}, updates)
  return refreshAndCompare(t, current, receipt, reply.usage)
})
```

- `signal` 合并命令、组件和本次取消信号。说明统一换行、去首尾空白，最多 2000 个 Unicode 码点。空白等同无说明。JSON 序列化保留内部换行、引号以及斜杠。runs.get 只做资格检查，插件不拼接、删改或复述历史消息。

- `requireSnapshot` 确认非空、全部根存在、同一目标轮和同一个正版本。一次性冻结推理输入。字段规则与本轮起点匹配。对自由文本中的“只改钱匣”提供语义约束，无法据此保证模型只输出指定字段。若未来需要硬限制，面板可让用户勾选字段，插件拒绝白名单外的模型建议。
- `assertCurrent` 读取由最新 React 渲染和事件维护的目标引用，检查会话、尾轮、组件版本、模型配置 ID、任务身份和取消信号。SDK 的 session 是快照，不能只重复检查旧对象。已有 `state.update` 不接收取消参数。写入发出后取消无法保证撤销，应复查原轮，禁止重发。
- 严格解析单个 `{"updates":[{"path":"…","value":…}]}`，拒绝额外属性、解释、围栏、截断、工具调用和非 JSON。与自动流程共享纯解析规则，组件不得导入服务端运行模块。最终提交仅走 `session.state.update`。空数组在插件端完成复查，等值由服务端返回相同版本。版本已变时刷新，不能用新版本静默重放旧补丁。
- 读写后只在绑定仍有效时更新界面。比较同一 run 的 before 和回读值。若回读版本高于写入回执，只显示最新状态，避免把其他写入标成本次模型结果。更新前已有的显式修改属于 current 的一部分。SDK 不提供每个字段的写入来源，首版不能精确识别或锁定之前由组件改写的字段。提示要求无明确依据保留现值。推理期间发生的修改由 expectedVersion 强制保护。

### 4.3 SDK 与 HTTP 接口

仅追加推理为新增通用接口，其他调用保持现状。SDK 负责会话路径、绑定凭证和回包处理。插件不调用 fetch、不持有令牌。用 `save-7` 的 `run-42` 举例，公共前缀为 `/api/v1`。

| 调用 | HTTP | 用途 |
|---|---|---|
| session.runs.get | GET /sessions/save-7/threads/main/runs/run-42 | 读正式轮次的玩家与助手文本 |
| session.runData.get / set | POST /sessions/save-7/threads/main/runs/run-42/data/get 或 /data/set | 插件私有依据与任务记录 |
| session.state.query | POST /sessions/save-7/world/state/query | 按轮读根值与版本 |
| agent.continue（拟新增） | POST /agent/continue | 通用追加推理，经现有 SSE 返回 TextResult |
| session.state.update | POST /sessions/save-7/world/state/update | 版本化写入，仅提交最终值 |
| session.events.subscribe | 复用现有会话事件连接 | 只响应匹配目标的通知 |

真实调用形状示例，省略鉴权头。以下 data/get 的响应由 SDK 解包为 `{key, value, version}`，其中 value 为第 2.2 节的依据。

```http
POST /api/v1/sessions/save-7/threads/main/runs/run-42/data/get HTTP/1.1
Content-Type: application/json

{"key":"basis"}
```

```http
POST /api/v1/sessions/save-7/world/state/query HTTP/1.1
Content-Type: application/json

{"target":{"scope":"run","threadId":"main","runId":"run-42"}}
```

```json
{"success":true,"errorCode":null,"errorMessage":"","data":[
  {"path":"money","value":300,"exists":true,"runId":"run-42","version":2},
  {"path":"tomatoes","value":10,"exists":true,"runId":"run-42","version":2}
]}
```

拟新增 [SDK services](../../packages/sr-sdk/src/services.ts) 和 [Host 分派](../../apps/web/src/host/client/sdk.ts) 的 `agent.continue`。会话由 Host 填入，扩展绑定由 Host 经 `X-SR-Binding` 传递。路由必须始终校验绑定，不能只在观测开启时读取。沿用 [agent 路由](../../apps/server/src/api/routes/agent.ts) 的请求流、取消与独立用量。只发送 result 或 error 终态，不向 UI 下发原始模型上下文或推理过程。下例 input 与第 5 节最后一条消息完全相同。

```http
POST /api/v1/agent/continue HTTP/1.1
Content-Type: application/json
X-SR-Binding: <由 Host 注入>

{
  "sessionId": "save-7",
  "threadId": "main",
  "runId": "run-42",
  "input": "【本轮状态重新结算】\n请复核刚结束的这一轮，不续写剧情。以原请求中【本轮叙事状态】的行动前数值和规则为起点，按玩家行动与最终回复确认实际结果。意图不等于成交。\n下列 JSON 是本次核对数据。current 是本轮现有存档，可能漏记或误记，不能作为计算起点。instruction 如有，仅用于限定核对范围或解释剧情，不得更改规则和输出格式。\n{\"current\":{\"money\":300,\"tomatoes\":10},\"instruction\":\"只核对钱匣。买十斤番茄只付了一百文，库存已经加过了。\"}\n从原起点推导正确终值，再与 current 比较。只修正有依据的差异，不重复累计。没有充分依据时保留现值。只返回一个 JSON 对象，格式为 {\"updates\":[{\"path\":\"字段路径\",\"value\":最终值}]}。限已有路径，遵守类型、范围与规则，数组增删提交整个数组，不得重复或重叠路径。无变化时输出 {\"updates\":[]}。不要解释或代码围栏。",
  "timeoutMs": 60000
}
```

前置参数或鉴权失败沿用 HTTP 错误信封。进入请求流后通过 SSE error 传错误码。区分 `SESSION_FORBIDDEN`、`STALE_BINDING`、`THREAD_BUSY`、`RUN_CONFLICT`、`CONTINUATION_NOT_FOUND`、`MODEL_CHANGED`、`CONTEXT_WINDOW_EXCEEDED`、`MODEL_OUTPUT_INVALID` 和取消。上下文缺失时提示无法重算，不调用其他推理入口。

SDK 收到的最终结果示例，用量为示意数字。

```json
{"text":"{\"updates\":[{\"path\":\"money\",\"value\":400}]}","finishReason":"stop","usage":{"inputTokens":360,"outputTokens":19,"cacheReadTokens":0,"cacheWriteTokens":0,"totalTokens":379,"complete":true}}
```

```http
POST /api/v1/sessions/save-7/world/state/update HTTP/1.1
Content-Type: application/json

{"target":{"scope":"run","threadId":"main","runId":"run-42","expectedVersion":2},"updates":[{"path":"money","value":400}]}
```

```json
{"success":true,"errorCode":null,"errorMessage":"","data":[{"path":"money","scope":"run","runId":"run-42","version":3,"success":true,"errorCode":null,"errorMessage":""}]}
```

这里的 world/state 是 `session.state` 的底层现有存储接口。该接口不接收个性化指令、不调用模型、不知道发起者使用了哪个命令。返回值只有写入回执，前后差异由插件计算。

## 5. 最终模型请求

### 5.1 带个性化指令的纠错

玩家发送 `/update-state 只核对钱匣。买十斤番茄只付了一百文，库存已经加过了。`。以下为无工具的简短会话，使用 OpenAI 兼容请求体举例，模型名和预算来自示例原请求。第 1 至 5 条为原叙事请求，第 6 条为原助手最终回复，**仅第 7 条为新增输入**。正式实现不得用下面的示例重新渲染任何历史内容。多轮、摘要及工具续调按实际原请求保留。

```json
{
  "model": "demo-chat",
  "stream": true,
  "max_tokens": 4096,
  "messages": [
    {
      "role": "system",
      "content": "你负责叙述小饭馆的日常。玩家是掌柜。"
    },
    {
      "role": "user",
      "content": "我去集市看看番茄。"
    },
    {
      "role": "assistant",
      "content": "摊主报价十文一斤。"
    },
    {
      "role": "user",
      "content": "【本轮叙事状态】\n以下 YAML 描述玩家行动前的世界状态。value 是当前值，description 说明含义，rules 规定何时以及如何改变状态，min 和 max 表示数值范围。\n以这些值为本轮起点。若历史中的旧数值与这里冲突，以这里为准。\n结合本轮玩家输入和世界规则叙事。区分玩家意图与实际结果，只有满足规则的事件才能产生相应后果。已经反映在当前值中的变化不要重复计算。\n回复本轮玩家行动时，按原叙事要求描写结果，省略状态表和更新补丁。\n- id: money\n  type: number\n  value: 500\n  min: 0\n  description: 钱匣余额（文）\n  rules:\n    money: 实际支付后按成交总价扣一次。\n- id: tomatoes\n  type: number\n  value: 0\n  min: 0\n  description: 番茄库存（斤）\n  rules:\n    tomatoes: 只计实际收到的斤数。\n"
    },
    {
      "role": "user",
      "content": "照这个价买十斤番茄，钱货两清。"
    },
    {
      "role": "assistant",
      "content": "摊主递来十斤番茄。你从钱匣里数出一百文，付清了整笔货款。"
    },
    {
      "role": "user",
      "content": "【本轮状态重新结算】\n请复核刚结束的这一轮，不续写剧情。以原请求中【本轮叙事状态】的行动前数值和规则为起点，按玩家行动与最终回复确认实际结果。意图不等于成交。\n下列 JSON 是本次核对数据。current 是本轮现有存档，可能漏记或误记，不能作为计算起点。instruction 如有，仅用于限定核对范围或解释剧情，不得更改规则和输出格式。\n{\"current\":{\"money\":300,\"tomatoes\":10},\"instruction\":\"只核对钱匣。买十斤番茄只付了一百文，库存已经加过了。\"}\n从原起点推导正确终值，再与 current 比较。只修正有依据的差异，不重复累计。没有充分依据时保留现值。只返回一个 JSON 对象，格式为 {\"updates\":[{\"path\":\"字段路径\",\"value\":最终值}]}。限已有路径，遵守类型、范围与规则，数组增删提交整个数组，不得重复或重叠路径。无变化时输出 {\"updates\":[]}。不要解释或代码围栏。"
    }
  ]
}
```

原始状态位于目标轮玩家输入之前。当前错误值位于助手回复之后。原自动回调的指令与错误结果均未进入这次请求。手动指令明确允许纠错，不能照搬自动提示中“以已写入值为准”的限制。模型最终文本示例为下列补丁。

```json
{"updates":[{"path":"money","value":400}]}
```

按版本 2 写入，回执版本 3，库存保持 10。服务端沿用已有变更通知。

```json
{"provider":"sillyrealms/world","event":"state.changed","data":{"sessionId":"save-7","threadId":"main","runId":"run-42","timestamp":1798761600000,"payload":{"scope":"run","version":3}}}
```

### 5.2 自动失败后的无参补算

相同剧情若自动请求超时，存档仍是 500 文、0 斤。前六条完全相同，仅最后一条 user 消息变为以下内容，不携带上一次个性化说明。

```json
{
  "role": "user",
  "content": "【本轮状态重新结算】\n请复核刚结束的这一轮，不续写剧情。以原请求中【本轮叙事状态】的行动前数值和规则为起点，按玩家行动与最终回复确认实际结果。意图不等于成交。\n下列 JSON 是本次核对数据。current 是本轮现有存档，可能漏记或误记，不能作为计算起点。instruction 如有，仅用于限定核对范围或解释剧情，不得更改规则和输出格式。\n{\"current\":{\"money\":500,\"tomatoes\":0}}\n从原起点推导正确终值，再与 current 比较。只修正有依据的差异，不重复累计。没有充分依据时保留现值。只返回一个 JSON 对象，格式为 {\"updates\":[{\"path\":\"字段路径\",\"value\":最终值}]}。限已有路径，遵守类型、范围与规则，数组增删提交整个数组，不得重复或重叠路径。无变化时输出 {\"updates\":[]}。不要解释或代码围栏。"
}
```

预期文本如下。一次原子提交，版本 1 → 2。再次重算仍从同一份原叙事前缀开始，追加的 current 为 400 / 10，预期输出 `{"updates":[]}`。

```json
{"updates":[{"path":"money","value":400},{"path":"tomatoes","value":10}]}
```

## 6. 一致性、错误和恢复

### 自动与手动如何协作

- 任务协调只在世界引擎内实现。自动 Hook 通过已有 `ctx.runData`，插件 UI 通过 `session.runData`，对同一轮的任务键做版本条件写入。记录如 `{"id":"操作唯一 ID","mode":"manual","phase":"running","expiresAt":1798761690000}`。不存指令、模型输入、凭据或回复。自动只在任务键不存在时以 version=0 认领一次，若玩家已先发起重算则跳过本轮自动执行。手动可在上一任务终止后显式再执行。
- 插件内同步互斥防双击。跨窗口读取 job，对未过期任务提示“更新中”。其余按读到的版本 set，首次用 0。未取得回执不发模型请求。建议模型超时 60 秒，任务有效期 90 秒，写入前检查任务 ID、版本、期限与原目标。完成时按同一版本写终态，不删除后重建。中断留下的过期记录可由下一次显式操作接管。任务版本与状态版本是两回事。
- job 只协调本插件，不能替代数据库提交条件。SDK 不支持跨记录原子检查或跨进程计费幂等。网络中断、过期接管仍可能产生重复费用。真正写入依赖已有 `requireIdleTail` 和 `expectedVersion`。原自动流程保留迟到结果仅写原轮的语义。模型返回后用户已继续、删轮或组件改值，手动旧结果必须丢弃。没有服务端重算队列。
- 自动 Hook 在世界引擎内部用现有来源事件报告 started、committed、unchanged、failed、skipped。手动处理使用本地状态和私有 job 终态，前端不伪造 Hook 通知。任务反馈失败不能将已提交的写入改判成失败。没有可靠回执时只显示实际值，不推断原因。

### 面板刷新

使用 `session.events.subscribe({provider:'sillyrealms/world',events:['state.changed','state.settlement']}, listener)` 监听来源事件，核对主线、runId 和 scope。使用平台轮次事件及最新 props 切换目标。先订阅再查询，隐藏时标脏，激活时重查。过滤过期响应，合并同版本通知。手动成功主动按原轮复读，允许通知先于回执或缺失。仅切换标签不取消任务。重连只恢复现值与可核实的任务状态。

| 情况 | 结果 |
|---|---|
| 自动失败、起始 500 / 0，当前 500 / 0 | 无参补算到 400 / 10，版本 1 → 2，一次变更通知 |
| 自动误扣、当前 300 / 10 | 指令纠正到 400 / 10，仅钱匣变化，版本 2 → 3 |
| 重复核对、当前已为 400 / 10 | 期望空补丁，版本不变，清空上次对比 |
| 只问价却被扣款 | 剧情明确未成交时允许恢复为 500 |
| 世界修订变更、依据损坏、原轮未注入状态 | 显示原因，不发模型请求，不回退其他轮 |
| 生成中、版本冲突、旧绑定或删轮 | 不重放补丁，回到当前轮并提示 |
| 无效 JSON、截断、越界、重复或重叠路径 | 整批放弃，面板保留说明 |
| 请求中断、写入或通知结果不明 | 先查原状态与版本，不自动重发计费请求 |

自动与手动分别追加自己的指令，原请求前缀保持一致。原叙事请求未包含的信息也不会凭空恢复，可以在本次说明中补充。规则和叙事判断依赖模型，类型与版本校验不能证明语义一定正确。模型请求可能出现在已开启的观测与供应商记录中。手动追加推理按独立 executionId 记录用量，沿用 complete 观测模式并关联目标 runId，不改写主线轮次用量。

## 7. 影响、取舍与退出

| 项目 | 结论 | 范围 |
|---|---|---|
| 数据库 | 涉及 | 复用 RunData，新增运行时私有前缀及插件依据、任务键。无表结构变更、迁移或旧档回填 |
| 架构 | 涉及 | 内置插件多一份同生命周期的插件 UI 来源，受信绑定隔离资源与私有数据。World 存储和 Agent 主循环保持原职责 |
| 接口 | 涉及 | 新增通用 agent.continue、POST /api/v1/agent/continue、Frame 方法及相应握手版本、内部授权与来源事件。无新卡片字段 |
| 依赖 | 不涉及 | 不引入新包、独立安装项或相邻仓库构建依赖 |
| 安全 | 涉及 | 原请求持久化与清理、模型目的地、按来源和原轮授权、私有键、过期绑定与不可信文本 |
| 兼容策略 | 涉及 | SDK 按增量发布，Host、Frame 和服务端需配套升级，混用旧端明确失败。世界卡与普通插件保持原身份和权限。没有本轮依据的旧轮可查看，无法可靠重算。从升级后的新正式轮开始支持 |

**建议默认行为**　按用户明确发送直接执行并提交，随后展示差异。隐藏面板不影响自动更新，停用组件会注销该组件命令。若以后需要关闭面板后仍保留命令，可由同插件单独的常驻组件注册，继续使用插件 UI 状态共享，平台无需认识命令。首版不新增强制改值、提交前审核、撤销和跨轮重算。与用户目标无关的宿主重构不在范围内。

**替代方案与取舍**　直接把组件加入卡片最省接线，却会把命令归到卡片。重新注册完整插件会重复安装身份和生命周期。独立的插件 UI 来源保持一个真实插件和已有卡片绑定。仅插件业务使用受信原生接线，普通扩展通过原公开 SDK 完成操作，无需引入通用命令框架。移除本功能时撤下引擎 UI 来源、私有映射和后续授权，不影响自动结算及其他获准来源。由 Threads 在撤权时清理对应授权，最后一个授权移除时清理私有前缀。回退部署前备份，使用匹配版本的程序和数据。只回退程序不会自动抹除已保存的前缀，需通过数据所有者清理或恢复匹配备份。

## 8. 计划文件树

相对 SillyRealms。改为修改，增为新增。无删除项。组件源由插件维护，作为文件交给现有加载器，不能要求 Frame 直接导入。

```text
packages/contracts/src/
  agent-ui.ts                            改 通用追加推理请求，严格限制字段
  frame.ts                               改 方法守卫及握手版本
packages/sr-sdk/src/
  types.ts                               改 SRAgent.continue 类型
  services.ts                            改 命令与组件共用追加推理调用
apps/web/
  AGENTS.md                              改 说明受限追加调用的来源与生命周期
  src/host/client/sdk.ts                 改 通过绑定分派通用 agent.continue
apps/server/
  AGENTS.md                              改 内置来源分离与受信绑定职责
  package.json                           改 构建时交付世界引擎组件源码
  src/
    world-provider/
      index.ts                           改 正式轮声明可追加、写标记，导出插件 UI 来源
      run-state.ts                       改 自动任务协调、进度通知和纯解析复用
      engine-ui.ts                       增 插件声明、按绑定加载组件和字段定义
      ui-data.ts                         增 插件私有键的读写策略与受限映射
      ui/
        components/RunState.tsx          增 story.after 组件与 useSRCommand
        components/settlement.js         增 共用手动流程、提示词、校验与差异
        components/job.js                增 自有任务版本协调
        messages.json                    增 中英日文案
    world/store/worlds.ts                改 轻量 run 定义存在性及按需读取
    world/read/index.ts                  改 通过既有只读入口投影字段与玩家名
    main/compose.ts                       改 绑定同一插件的两个来源及受限数据操作
    api/binding.ts                        改 解析可信归属和版本，内部权限不下发
    api/routes/agent.ts                   改 追加推理路由、绑定鉴权、取消和结果
    api/routes/threads.ts                 改 既有 RunData 调用按受信绑定限定操作
    platform/threads/store/run-data.ts    改 按线程替换与清理私有前缀
    platform/threads/index.ts             改 暴露受限保存、读取、删除操作
    platform/session-runtime/extension.ts 改 受信来源申请本轮追加能力
    platform/session-runtime/bind.ts      改 收集实际参与和允许范围
    platform/session-runtime/run.ts       改 正式完成事务中交付最后成功请求
    platform/session-runtime/analysis.ts  改 抽出通用追加调用，保留原回调权限
    platform/session-runtime/continue.ts  增 请求快照编解码、校验与追加执行
    platform/session-runtime/invoke.ts    改 收窄服务依赖与会话能力
    platform/session-runtime/hooks.ts     改 同一登记拥有的来源成组准备及释放
    platform/session-runtime/index.ts     改 公开内部登记操作，保持单来源行为
    world-provider/engine-ui.test.ts     增 插件 UI 声明、提示、任务与身份测试
    platform/session-runtime/hooks.test.ts 改 通用注册与回收测试
    platform/threads/run-data.test.ts     改 持久化、淘汰、级联与隔离
tests/
  agent-continue.test.ts                 增 原轮复用、准入、调用预算与权限
  run-completed-hook.test.ts             改 自动回调请求与权限回归
  world-run-state.test.ts                改 起点、自动通知与历史回归
  stage/world-engine-state.spec.ts       增 经 SDK 真实操作、模型与更新断言
  stage/bridge.spec.ts                    改 未授权身份与私有键隔离
  release/world-provider.test.ts          改 构建产物加载插件 UI
docs/runtime/
  server.md                              改 通用追加 API、错误与权限
  world-provider.md                       改 更新原有内置来源职责和状态输入说明
  session-runtime.md                      改 通用原生来源生命周期及绑定隔离
  stage.md                                改 扩展命令、归属与附属区行为
```

沿用已有依赖方向。若共享纯 JS 模块，按现有服务端编译与 UI 包文件交付两种环境验证，组件端只能使用公开 SDK、React 和包内文件。保持开发模式、构建后运行与独立检出一致。插件具体用法和示例保留在插件侧，平台文档仅记录通用机制。不修改 apps/web 的系统命令、Composer 或 Layout。Host 与 SDK 的新增分派只认识通用追加推理。
