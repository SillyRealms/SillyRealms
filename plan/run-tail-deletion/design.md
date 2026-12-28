# StoryView 删除尾轮与服务端 run.deleted Hook

本方案待实施，对应[任务清单](tasks.md)。以 SillyRealms 提交 `4d03ba91` 为核对基线。玩家在 StoryView 确认后，服务端同步删除一轮，当前页面根据成功回执直接更新。插件在事务提交后异步处理自己的关联数据。

## 1. 范围和现状

| 事项 | 结论 | 边界 |
| --- | --- | --- |
| 数据库 | 涉及 | 复用现有事务、索引及级联关系。无表结构、数据库版本、迁移或数据转换 |
| 架构 | 涉及 | Frame 更新本地历史，组件按依赖刷新，Threads 统一判定可删除性，Session Runtime 管理后台 Hook |
| 接口 | 涉及 | 删尾增加可选 `runId`，Frame 协议 9 升至 10，新增服务端 `run.deleted` Hook。保留删除回执及平台事件字段 |
| 依赖 | 不涉及 | 不引入包、后台服务、持久化队列或额外同步机制 |
| 安全 | 涉及 | 保留会话授权和来源绑定，保留工具与插件数据的权限边界。后台删除回调纳入升级互斥 |
| 兼容策略 | 涉及 | 保留旧 SDK 的 `{threadId}` 调用。Host 和 Frame 配套升级，插件按需声明新 Hook |

仅支持删除已结束的正式尾轮。StoryView 主线的最后一个操作为「删除本轮」，每次都二次确认。独立删除和重新生成都传目标 `runId`。其他 Thread 通过同一个 SDK 或 HTTP 接口操作。范围外包括开场白、中间轮、批量或范围删除、回收站、重放重算、撤销工具副作用、整条 Thread 或存档删除的新 Hook，以及多客户端并发与同步。保留本页面的操作互斥和服务端既有写入限制。

已核对以下现状，实施时复用现有入口。

- [StoryView](../../packages/sr-sdk/src/story.tsx) 为已结束轮次调用 `renderActions`。[Frame](../../apps/web/src/frame/root.tsx) 判断是否展示重新生成，[submission](../../apps/web/src/frame/submission.ts) 在会话内串行提交。
- [删除路由](../../apps/server/src/api/routes/threads.ts) 当前拒绝全部查询参数。[Threads](../../apps/server/src/platform/threads/index.ts) 已验证正式尾轮并级联删除，[Session Runtime](../../apps/server/src/platform/session-runtime/index.ts) 已更新会话活动时间并发布平台事件。
- [Frame 状态](../../apps/web/src/frame/state.ts) 的成功回执只调用 `removed`，仅 SSE 路径会执行 `events.emit`。现有去重只覆盖主线历史移除，组件仍可能等待通知或重复刷新。第 4 节将两条路径合到现有删除处理入口。
- 当前 `runtime.busy()` 只统计正式执行和完成回调。[升级入口](../../apps/server/src/main/compose.ts) 已查询该值。第 5 节将删除回调纳入同一生命周期。

## 2. 玩家交互

### 2.1 操作栏

按 DOM 顺序排列，视觉顺序与键盘顺序一致。收起或隐藏可选项时删除仍为最后一个按钮。「已复制」为状态文本，保留在按钮组后。

```mermaid
flowchart LR
  A[复制] --> B[重新生成] --> C[叙事附属区开关 · 可选] --> D[逐轮伴随栏开关 · 可选] --> E[删除本轮]
```

| 场景 | 删除入口 |
| --- | --- |
| 最新正式轮已完成或已停止，含截断、取消、异常停止、没有助手正文 | 显示，空闲时可用 |
| 历史轮、空历史、仅含助手开场白、尚未结束的轮次 | 隐藏 |
| 当前尾轮已结束，但正在提交、等待重生成受理、删除中或连接未就绪 | 禁用，遵守已有舞台断开卸载行为 |

复用 `Actions` 的最新轮判断与用户消息判断，不能因尾轮无正文就取上一轮。按钮使用现有线性图标风格的垃圾桶，尺寸、点击范围、间距、提示与重新生成一致。`aria-label` 和 `title` 均为「删除本轮」。平时使用操作栏的次要文字色，悬停或键盘聚焦时用 `--_story-danger`，保留焦点轮廓。窄屏优先让复制状态换行，按钮不得被截断或遮挡。

### 2.2 二次确认

扩展 `TurnPanel` 的删除变体，复用 [TurnDialog](../../apps/web/src/frame/copy-dialog.tsx) 的原生模态、动画、标题、关闭、底部按钮和安全区。桌面居中，窄屏沿用底部弹窗。无论有无工具调用，点击删除只打开弹窗。

> **删除本轮？**
>
> 将永久删除本轮输入、回复和轮次状态。此操作无法撤销，已执行的工具操作仍然有效。
>
> 取消　　删除本轮

确认按钮排在取消之后，使用危险操作样式。说明文字关联 `aria-describedby`。取消、关闭、Esc 和点遮罩均只关闭。保持 Tab 在弹窗内，禁止默认回车直接删除，不主动聚焦操作按钮或恢复触发器焦点。中、英、日三语覆盖按钮、标题、说明、冲突、失败和结果未确认。重新生成仍只在原有条件下确认。

打开弹窗时固定当前会话、Thread 和 `run.id`。轮次卸载、切换会话或进入不可操作状态时关闭失效弹窗。确认后关闭弹窗并使用 Frame 已有 `exclusive`，防止连点或重复按键。请求由 Frame 持有，旧轮组件卸载不取消已发出的删除。前端只负责展示资格、当前交互状态与目标传递，删除是否合法以服务端判定为准。

### 2.3 删除后的体验

- 独立删除只调用一次 `runs.delete`。不触发 `agent.run`、命令解析、模型调用、输入恢复、备份创建或清理。保留当前草稿、修订号和已有恢复备份。删除期间只设置忙碌状态，不显示「生成中」。
- 成功回执直接更新当前页面，移除本轮完整内容和工具详情，上一条符合条件的正式轮重新获得操作入口。只余开场白时仍可阅读，不能继续删除。沿用阅读器跟随与阅读锚点、逐轮组件卸载和历史补页逻辑。
- 重新生成共用指定目标的删尾步骤，仍先备份原文，收到成功回执后才以原始输入重新发送。备份失败、明确拒绝、结果未知、重发失败分别沿用既有恢复规则。即使重发失败，已完成的删除依然有效。

## 3. 平台删除契约

### 3.1 请求与服务端校验

```ts
// 旧调用继续删除当前 Thread 的尾轮
await session.runs.delete({ threadId: 'main' })

// StoryView 独立删除和重新生成共用此调用形式
await session.runs.delete({ threadId: turn.threadId, runId: turn.id })
```

`SessionView.runs.delete(target: {threadId: string, runId?: string}, options?)` 仍返回 `Promise<RunDeletion>`。组件和命令均可选择传入 `runId`。指定 ID 的唯一合法目标是该 Thread 当前已结束的正式尾轮。省略时服务端取当前尾轮。非法或不匹配的显式目标不能退回省略形式。

| 层次 | 职责 |
| --- | --- |
| StoryView 与重新生成 | 传递用户操作的 `turn.id` 和 `turn.threadId`。无需先请求尾轮或自行判断存储记录的合法性 |
| Frame 10 与 Host | `runs.delete` 使用严格对象 `{threadId: id, runId: id.optional()}`，沿用 SDK 透传、调用者身份及绑定。Host 用现有 `query` 编码可选参数 |
| HTTP | 保留 `DELETE /sessions/:id/threads/:threadId/runs/tail`，可追加 `?runId=<id>`，请求体为空。校验会话访问和已有 `X-SR-Binding`。检查原始查询，拒绝重复键、空值、首尾空格、未知键、数量、范围和非空请求体 |
| Session Runtime | `deleteTail(sessionId, threadId, runId?)` 透传目标，组合 Threads 写入和 `sessions.touch`，在最外层提交后安排通知 |
| Threads | `deleteTail(t, runId?)` 为唯一的删除业务校验入口。按会话和 Thread 定位，不依赖前端展示、模型配置或插件选择 |

在同一事务内按下列顺序处理，旧调用保持原有错误语义。

1. 核对 Thread 存在。复用 `requireFree` 拒绝已有写入凭证、运行中和停止中的任务。
2. 通过现有索引取尾轮一次。无尾轮返回 `THREAD_EMPTY`。尾轮未结束返回 `THREAD_BUSY`。
3. 已指定 `runId` 时与实际尾轮 ID 比较，历史轮、其他会话或 Thread 的 ID、不存在的 ID 统一返回 `RUN_CONFLICT`。不跨目标查询，也不向前寻找其他可删轮次。
4. 用 `isFormal` 校验实际尾轮包含玩家输入，拒绝开场白。已停止但没有助手正文的正式轮允许删除。
5. 按实际尾轮 ID 调用 `store.deleteRun`，读取剩余末条并返回 `RunDeletion`。Thread 和会话活动时间与删除同事务提交，失败全部回滚。保留记录的父链和摘要边界无需重写。

### 3.2 数据与错误

| 数据 | 提交后 |
| --- | --- |
| 目标 Run、玩家输入、回复、工具记录、持久 Context、该轮压缩和检查点 | 随轮删除 |
| 每个来源的 RunData，含世界引擎的本轮快照 | 同事务级联删除，下一轮从保留历史读取最近有效快照 |
| 历史摘要、最近请求和最近轮用量 | 从剩余记录读取。实际累计消耗不扣减 |
| global、session 状态、PluginData、独立媒体文件、观测记录和外部副作用 | 平台不自动清理或回滚。插件可自行清理其 PluginData |

| 结果 | 客户端处理 |
| --- | --- |
| 200，原 `RunDeletion` | 按实际删除 ID 更新。空 Thread 的 `latestRunId` 和 `tipEntryId` 都为 null |
| 409 `RUN_CONFLICT` | 提示「只能删除最后一轮，请核对所选内容」。保留历史，不自动改删其他轮次 |
| 409 `THREAD_BUSY` | 提示当前对话正在执行任务，稍后再试 |
| 409 `UPDATE_BUSY` | 应用正在准备升级或安装，保留原轮，不自动重试 |
| 400 `THREAD_EMPTY`、`OPENING_REQUIRED`、`INVALID_REQUEST`，403 授权或来源失败，404 目标丢失，明确事务失败 | 不执行本地删除。按错误类型本地化，独立删除不使用「未重新生成」文案 |
| 请求中断、回执丢失且无明确服务端结果 | 若已收到匹配的删除事件，保留已确认结果。否则提示「删除结果未确认，请重新打开会话核对」。禁止自动重删或重发 |

明确失败不执行本地删除或派发成功事件。结果不明时不猜测上一轮 ID，不清空草稿。若收到匹配的真实平台事件，可据此更新历史，但重新生成不得据此自动重发。重进会话沿用 Host 已有历史加载与事件衔接。

## 4. 同步删除、通知去重与组件刷新

### 4.1 一次提交，一次前端处理

同步删除指请求返回成功时数据库已提交，Frame 在 `runs.delete` 的 Promise 成功返回给调用方前完成本地历史和会话状态更新，并触发相关订阅。网络 API 保持异步。组件查询、React 绘制、补页、SSE 和服务端 Hook 均不属于成功返回的等待条件。没有提前移除、轮询、等待事件确认、额外读尾请求或新同步通道。

```mermaid
sequenceDiagram
    actor P as 玩家
    participant F as StoryView 与 Frame
    participant H as Host 与 HTTP
    participant S as Session Runtime
    participant T as Threads 与 Sessions
    participant C as 组件订阅者
    participant R as 后台 Hook
    P->>F: 点击删除本轮
    F-->>P: 二次确认
    alt 取消
        F-->>P: 关闭弹窗
    else 确认
        F->>H: runs.delete 带 threadId 和 runId
        H->>S: 已授权的删尾请求
        S->>T: 校验并删除，更新活动时间
        alt 拒绝或写入失败
            T-->>S: 无变更或回滚
            S-->>H: 返回错误
            H-->>F: 保留原轮并提示
        else 外层提交成功
            T-->>S: RunDeletion
            S->>R: 同步登记占用，异步执行
            S-->>H: 返回 RunDeletion
            H-->>F: 成功回执直接更新本地历史与当前轮
            F-->>C: 首次处理时立即触发相关订阅
            opt 同一删除的 SSE 到达
                S-->>F: 平台 run.deleted
                F->>F: 已处理则跳过
            end
            R-->>R: 任务结束后释放占用
        end
    end
```

图示为回执先到。若 SSE 先到，同一入口立即处理，回执正常返回，无需等待另一条路径。用 [Frame 现有删除记录](../../apps/web/src/frame/state.ts) 统一管理以下步骤。

1. 成功回执来自当前会话已受理的 `runs.delete` 调用，核对回执 Thread 和显式指定的 Run。SSE 经 `readSessionEvent` 校验会话与来源，只有 `provider === 'platform'` 可以进入删除处理。插件发布同名事件不改变平台状态。
2. 两条路径进入同一处理函数。复用当前 Frame 实例的 `deleted` 集合，按全局唯一 `deletedRunId` 在任何副作用之前去重，覆盖主线与其他 Thread。重复到达时不再清缓存、移除历史、补页、分发组件事件或刷新。重复回执仍将本次调用的原结果返回给调用者。
3. 主线先调用 `details.clear` 和 [removeRun](../../apps/web/src/frame/history.ts)，同步 `latestRunId`、`tipEntryId` 和活动状态。仅当目标仍是本地尾轮时才回退末尾，避免重新生成的新轮被迟到结果覆盖。即使被删轮未在已加载页内，最新 ID 改变也须通知实时状态订阅者。页空且有更多历史时沿用 `earlier()`。已删除 ID 继续过滤迟到详情、进度和旧分页。其他 Thread 仅触发相应订阅，不改主线历史。
4. 在本地更新之后，通过既有 `events.emit` 对组件分发一次 `run.deleted`。只有首次处理才分发，不能只在 `removed` 内去重而在外层无条件 `emit`。保留四字段 HTTP 和 SDK 回执。回执先到时，Frame 使用本次绑定的 `sessionId` 和回执接收时间补齐本地事件，沿用 `readPlatformEvent` 校验并冻结。SSE 先到时直接使用服务端事件。时间戳不参与去重或版本判断。服务端 SSE 与插件 Hook 使用同一服务端时间戳，本地回执触发的时间表示接收时间。
5. 回执先到时无需等 SSE，SSE 先到时后续成功回执直接返回。只有 SSE 时仍可按原事件路径更新。组件刷新失败不改变已提交的删除。Host 现有会话列表与连接提示继续按会话流更新，不能作为 Frame 完成删除的条件。

### 4.2 查询目标与刷新条件分开

组件决定依赖哪份数据，删除处理只更新历史并交付一次已有事件。禁止为强制刷新给所有查询附加 `latestRunId`、重挂整个舞台或广播虚构的 `state.changed`。

| 数据依赖 | 查询含义 | 收到删除结果时 |
| --- | --- | --- |
| StoryView、尾轮操作及依赖当前轮的组件 | 读取本地历史和 `latestRunId` | 由历史或实时状态变更驱动。卸载被删轮实例，按新尾轮显示操作 |
| `useSRState(path, {scope:'run'})` | 不带 `runId`，由服务端取主线最近一份有效快照 | 主线删除立即中止旧读并按原目标重新查询，保留批量合并。无需等待另一次通知，也不以 `latestRunId` 改变作为刷新条件 |
| `useSRState(path, {scope:'run', runId})` | 只读指定轮次 | 删除命中时中止旧读、清空目标值，返回不存在。不得自动改查上一轮。删除其他轮次不触发该查询 |
| `global`、`session` 字段 | 各自作用域内的状态 | 保持原有相关路径的 `state.changed` 规则，不因删尾全量重读 |
| 用量面板 | [useSessionUsage](../../apps/web/src/frame/session-usage.ts) 原有用量查询 | 保持原逻辑。仅打开时按主线完成、停止和删除事件刷新，关闭时不请求，重开再取 |
| 有效上下文面板 | [ThreadContents](../../apps/web/src/frame/SessionContexts.tsx) 所选 Thread 的有效注入 | 沿用对应会话及 Thread 的事件过滤和现有合并刷新，保留有效选中项，已删除详情失效 |
| 自定义组件或命令 | 由作者确定是当前轮、指定轮、最近快照或自有索引 | 自行选择观察当前轮、按 `threadId/deletedRunId` 清除缓存或重新查询。不要求所有组件使用同一种触发条件 |

现有 [useSRState](../../packages/sr-sdk/src/hooks.ts) 已区分未指定与指定目标。沿用 [readRunField](../../packages/sr-sdk/src/run-state.ts) 的请求合并、取消和 [服务端状态读取](../../apps/server/src/world/sessions/run-state.ts) 的选择语义。未指定目标的读取和刷新均不依赖 `latestRunId`。写入单独沿用 `set` 对空闲尾轮的保护和服务端 `requireIdleTail`、`expectedVersion` 校验，读到旧快照不授予旧轮写权限。

例如主线按顺序为 A、B、C，只有 A 和 C 保存了世界状态。删除 C 后，`latestRunId` 是 B，未指定轮次的状态应返回 A 的值、`runId` 和版本。显式读取 B 返回缺失，固定读取 C 的组件立即清空。若最新快照缺少指定字段，返回缺失，不再向前寻找旧字段。显式 null 与缺失保持可区分。测试还应覆盖删除本身没有快照的尾轮，最近快照可保持同一 ID。

## 5. 服务端插件契约

### 5.1 输入和权限

保持插件清单 `specVersion: "0.1"`。在 `runtime.hooks` 显式列出 `"run.deleted"`，入口须导出同名函数。允许只声明这一项，也允许与其他 Hook、Provider 或 UI 共存。沿用清单精确枚举、去重和导出签名一致性检查。

```ts
import type { RunDeleted } from '@sillyrealms/contracts/session-events'

type RunDeletedInput = Readonly<RunDeleted>
type RunDeletedContext = Readonly<{
  sessionId: string
  signal: ScriptSignal
  pluginData: PluginDataAPI
}>
```

复用 [RunDeleted](../../packages/contracts/src/session-events.ts) 的六个字段。`sessionId`、`threadId` 确定归属，`deletedRunId` 是唯一清理目标。`latestRunId`、`tipEntryId` 是提交时剩余末尾的快照，均可为 null，回调执行时可能又有新轮。`timestamp` 与本次平台事件相同。无正文、提示词、工具详情、凭据、原轮数据、预设或模型信息。删除没有新推理，不构造 `executionId`、`agentId` 或虚假的 `runId`。

`HookInputs` 与 `LifecycleHooks` 对外包含删除项。把它与 `run.completed` 一起排除在通用 `NotificationHooks<C>` 的映射之外，分别声明专用上下文。`sr-plugin-sdk` 两个公开入口导出新类型。既有执行 Hook 的 `runData` 保持原类型，不全局改成可选。服务端登记结构提供独立的删除回调字段，由宿主传入只读输入、会话 ID 和撤销信号。QuickJS 适配层按实例注入 `pluginData.get/list/set/delete`。不提供 `runData`、`agent`、`history`、`events.emit` 或管理端口。该回调没有阻止、发起或重试删除的权限。

### 5.2 提交后分派与订阅范围

用现有 [transaction(work, committed)](../../apps/server/src/infra/sqlite/transaction.ts) 在最外层提交成功后，将 `sessionId`、四字段回执和服务端时间戳组合成一份不可变的 `RunDeleted`。先登记后台任务，再调用原有 `publish`。两者分别捕获失败，不能将已提交的删除报告为失败。SSE 与服务端 Hook 使用同一份数据。回滚不通知，脚本只在事务外执行。只有服务端提交能触发插件回调，前端处理回执和 SSE 不会再次触发。

- 这是删除事务产生的存储生命周期通知。取提交时仍在登记表、全局已启用、声明并导出该 Hook 的实例。适用主线和其他 Thread，包含独立删除、SDK、HTTP、重新生成删掉原轮、已停止和无正文尾轮。即使后续重发失败，原轮删除仍成立。
- 不按当前推理预设、模型、当前页面挂载、调用者来源或旧轮参与名单筛选。这样插件更换预设后仍可清理先前数据，也意味着已订阅插件能看到未参与轮次的删除标识。作者须先匹配自己的记录，未命中直接返回。在现有插件安装预览与能力说明中标出「启用后可接收所有会话的轮次删除通知，仅包含标识和时间」。全局停用、未安装、未登记、未订阅时不分派。
- 在 `plugin-runtime/index.ts` 按公开契约拆分普通执行通知、完成回调、删除回调。删除处理复用每实例通知脚本的 `call` 和私有数据端口，不经过 `selectExecution`、`source.bind` 或 `agent.run`，不依赖模型或创建 Agent 观测记录。仅订阅删除的插件也要完成登记。插件安装信息保留完整 Hook 名单，提供给预设的能力目录剔除删除项，避免只有该项的插件被列为推理依赖。混合插件的其余能力保持既有选择规则。
- 在现有 `registry` 维护登记时的订阅实例集合，替换和注销按实例身份移除，避免旧实例注销误删新订阅。只遍历该集合，立即固定回调并增加实例占用，再异步执行。无订阅者时不装载脚本。复用 `users/release/retire/inUse` 的占用及清理语义。替换或停用后已安排的回调仍属于旧实例，禁止转给新实例。清除私有数据前必须能看到占用。回调结束、异常、排队失败和关服均释放占用，关服取消并等待已登记任务收尾后关闭脚本。无新常驻工作线程。
- 沿用 [QuickJS 普通通知](../../apps/server/src/infra/script/index.ts) 的实例队列，上限 16 个排队及执行中的调用，默认 10 秒含排队。删除分派不得再建立无界等待队列。逐实例隔离失败，记录插件 ID、Hook 名与受限错误码，不记录脚本异常正文和私有值。不得影响其他实现、删除结果或后续发言。
- 每次成功提交对每个订阅实例最多安排一次。删除失败、事务回滚、取消确认、停用期间删除、直接删除 Thread 或 Session、服务重启、历史读取、插件同名事件、前端重放均不触发补发。没有可靠投递或跨插件顺序保证。平台 `run.deleted` 的 SSE 来源仍须为 `platform`。

### 5.3 后台任务和应用升级互斥

当前 [completionTasks](../../apps/server/src/platform/session-runtime/run-completed.ts) 用实例信号追踪完成回调，`registry.inUse` 负责插件占用，[Session Runtime](../../apps/server/src/platform/session-runtime/index.ts) 汇总执行和后台任务。仅增加实例的 `users` 计数无法让应用升级看到删除任务。

1. 从完成回调中提取可复用的后台任务登记、按实例等待、占用查询和关服取消逻辑。完成与删除各用独立的任务集合，保留完成回调的配额、60 秒期限及绑定。删除回调使用原普通通知脚本的排队与超时规则，登记阶段同样限制每实例最多 16 个待完成删除任务，避免延迟执行前积压。两类任务分开限额，不创建第二套调度队列。
2. 提交回调中在首次异步让出执行权之前固定订阅实例并登记 Promise 占用，之后才执行脚本。从已登记、排队、运行至端口关闭及释放都须可见。`busy()` 汇总正式执行、完成和删除任务，`extensionInUse(id)` 与 `drain(signal)` 覆盖两类后台任务和已退出登记的实例。已有任务按登记时的实例完成，结果不会写到替换后的实例端口。
3. 每个任务在 `finally` 释放端口、占用和登记。失败、超时、排队被拒和关服取消同样收尾。`close()` 停止新分派，取消并等待后台任务收尾，之后关闭登记表和脚本，避免数据库关闭后仍写私有数据。普通停用或替换继续按原来的实例退出规则处理。未订阅或提交回滚时不占用后台任务。
4. [组合根](../../apps/server/src/main/compose.ts) 已用 `writes > 0 || runtime.busy()` 提供升级忙碌判断。删除请求从写请求计数退出前，未结束的回调已计入 `runtime.busy()`，中间不能出现无人计数的空档。沿用 [应用升级](../../apps/server/src/platform/app-update/index.ts) 的两次检查。发起升级时或下载完成准备备份前若仍忙，返回 `phase: 'failed', error: 'busy'`，不开始备份或安装。任务结束且无其他占用后可重新发起。
5. 已进入 `preparing` 或 `installing` 时，沿用现有写入限制拒绝删除并返回 `409 UPDATE_BUSY`，不改历史、不分派。下载阶段遵循原规则，允许正常删除，进入备份前再次判断。无需给应用升级模块增加 Hook 类型判断、全局锁或新的同步协议。此互斥不阻塞正常发送和删除回执。

### 5.4 插件关联数据与迟到写入

**需要随轮删除的数据放入 RunData。** 即使插件已停用、页面未打开或回调失败，数据库也清理该轮的所有命名空间。被删轮的后续 RunData 访问按现有检查拒绝。全局偏好、独立持久记录、跨轮索引由插件自行定义。平台不会扫描 PluginData 中的任意 JSON 猜测哪些内容引用了 Run。

示例清单片段和 QuickJS 入口如下。示例约定索引使用会话作 `scopeId`，每轮一个独立键。全局唯一的 Run ID 不复用，重复清理已不存在的键视为成功。

```json
{
  "runtime": {
    "entry": "quickjs",
    "path": "runtime/main.js",
    "hooks": ["run.deleted"]
  }
}
```

```js
({
  hooks: {
    async 'run.deleted'({ sessionId, deletedRunId }, ctx) {
      await ctx.pluginData.delete({
        scope: 'memoryByRun',
        scopeId: sessionId,
        key: deletedRunId
      })
    }
  }
})
```

若共享键指向「最新记忆」，先核对记录中的 Thread 和 Run，再携带 `ifMatch: {id, version}` 条件删除。冲突时重新检查归属，不能无条件覆盖下一轮。

`run.completed` 使用独立脚本，可能晚于清理完成。当前 [PluginData 端口](../../apps/server/src/platform/plugin-runtime/ports.ts) 不按 Run 校验。单靠通知无法阻止旧任务无条件 `set` 重新建行。插件可按数据用途选择写入方式。

1. 轮次结果直接存 RunData，跨轮按需使用 `runData.page` 读取。删轮后迟到写入由宿主拒绝。
2. 需要异步更新既有私有索引时，先读取已存在的目标行，缺失即退出。写入时带原行 `id` 和 `version`。该行已删除或被替换时更新失败，禁止改成无条件创建。初始行也可能在删轮后才创建的场景，优先选用 RunData。
3. 独立索引仅作可重建缓存。插件停用、队列满或异常退出后，在下次可读取权威历史时校验关联。不可把 Hook 当作删除外部文件或合规清除的唯一保障。

本期不改变其他 Hook 写入 PluginData 的既有权限，不取消插件无关后台任务，不承诺持久化清理必达。若未来需要强制同步删除，应另行建模明确归属的数据，不能在删除事务中运行第三方脚本。

## 6. 兼容、恢复与扩展性

- [Frame 协议](../../packages/contracts/src/frame.ts) 从 **9 升至 10**。Host 与 Frame 共用协议常量并按现有来源、窗口、nonce、端口、版本握手。9 与 10 混用时拒绝连接并提示刷新。同步更新舞台文档、运行时文档中过时的协议描述和升级说明。配套升级或回退 Host、Frame 与服务端。
- SDK 保留 `session.runs.delete({threadId}, options?)` 与四字段 `RunDeletion`。可选 `runId` 仅扩展输入。旧服务端会拒绝带查询的删除，不得丢弃 `runId` 后重试。平台 `RunDeleted` 和 SSE 结构保持不变。无需迁移存档，也不引入事件重放或额外确认请求。
- 未声明新 Hook 的插件无须改包。旧宿主的枚举会拒绝含新 Hook 的插件。先升级宿主再安装新包，回退时先恢复兼容插件版本。现有宿主版本校验使用固定版本基线，不能靠虚构 `minHostVersion` 解决兼容。SDK 使用穷举 Hook 名称的作者需补上分支。
- 部署回退无需数据库降级。撤回界面或 Hook 不会复原已删除的数据以及插件已经执行的清理。独立删除没有撤销功能，需要恢复时按[既有恢复说明](../../docs/recovery.md)使用删除前完整备份。验证只用独立临时数据根。
- 纯 UI 插件继续订阅 `session.events.subscribe(['run.deleted'], ...)` 取消界面任务。服务端索引插件仅增加清单和函数，无需前端组件。普通逐轮插件只写 RunData，完全不订阅。将来若增加其他删除通知，可复用提交回调和实例管理，每种事件独立定义目标和权限。
- 新增成本限于一次尾轮 ID 比较、目标轮原有级联成本和已订阅实例的调度。无需扫描历史、重建摘要、加载正文或遍历所有安装包。界面组件的局部拆分、测试夹具名称和图标具体路径可按现有规范决定。若需扩大数据可见范围、增加可靠投递或自动清理 PluginData，须另行确定范围。

## 7. 验收标准

| 场景 | 必须验证的结果 |
| --- | --- |
| 不同屏宽、主题、语言及两个可选开关的全部组合 | 删除总是尾轮最后一个操作。复制状态不遮挡按钮。模态可键盘取消，取消零写请求 |
| 主线连续删尾、侧线删空、停止及空回复 | 每次只少一轮，开场白及其他 Thread 保留。删除后下一次生成使用剩余历史与快照 |
| 服务端合法性 | 省略 ID 删除当前尾轮，指定尾轮成功。中间轮、错误目标、已删除 ID、空对话、开场白、忙碌、非法参数和无权限均被拒。拒绝不改活动时间、不发事件或 Hook |
| 只有成功回执，阻断该条 SSE 且插件未完成 | 删除调用返回时历史、当前轮和工具详情已更新，组件刷新已触发。无需等待插件、SSE 或第二次确认请求 |
| 最近有效状态与指定状态 | 删除 C 后保留无快照的 B，未指定查询读取 A，指定 C 清空，指定 A 保留。旧请求不回写，字段缺失和显式 null 可区分 |
| 组件刷新与用量 | 每次删除只分发一次。按 Thread 和依赖刷新，主线删除只在用量面板已打开时触发原有查询，其他 Thread 不影响主线。上下文面板保留原有过滤 |
| 压缩、工具、状态、用量、草稿与页面重载 | 清理目标记录及详情，保留有效摘要与累计消耗，独立删除无模型请求和恢复备份 |
| 回执和 SSE 先后到达、重复、缺失，分页和延迟详情 | 首次有效结果立即处理一次。迟到结果不恢复已删轮或覆盖重生成的新轮。两者均缺失时不自动重试，重进展示权威历史 |
| 正常删尾、重新生成成功或重发失败，无页面、无当前模型、其他预设 | 已提交删除的标识与时间一致，订阅实例各安排一次。平台事件投递故障不影响服务端 Hook |
| 失败回滚、未订阅、已停用、伪造同名事件、整条对话或会话删除 | 不额外分派。外层事务最终回滚同样无通知 |
| 后台回写、回调失败、超时、饱和、替换、关服 | 旧 RunData 写入被拒，条件更新不能复活已删私有行。其他插件和后续生成不等待失败者，实例占用最终归零 |
| 应用升级与关服 | 只有删除 Hook 待完成时仍为忙碌。发起升级及备份前检查都生效。准备或安装时拒绝删除。任务完成后恢复，关服取消并等待释放 |
| 协议和兼容 | 10 对 10 成功，9 与 10 混用拒绝。组件及命令新旧 SDK 形式均通过，明确传入的 ID 永不被忽略 |

文件树、执行顺序、验证命令与交付证据见[实施任务](tasks.md)。
