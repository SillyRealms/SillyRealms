# 会话与执行

Sessions 持有标题和 runtimeConfig。世界绑定由 world_sessions 持有，Thread 持有自己的历史、执行状态和用量。没有模型时仍可阅读。

## 打开与保存

Host 先建立会话事件订阅，再并行读取详情、舞台目录和目标 Thread 的 RunPage。主叙事选择 main。详情返回 sessionId、title、runtimeConfig、effectiveAgentId 和 world，预设不可用时 effectiveAgentId 为 null。目录只有 ui 与 uiErrors，按世界、插件展示顺序返回。组件按挂载需要和目录版本另取。读取期间积压的事件由 Host 在首屏就绪后处理，重连通过权威查询恢复，详见[舞台](stage.md)。

runtimeConfig 包含 agentId、apiModelConfigId、thinkingLevel、fontSize、observationEnabled、storyAfterExpanded、storyRunAsideExpanded 和 ui。后三个布尔偏好初始分别为 false、true、false。建档时 slots、messageRules、messageRuleOrder 均为空数组。UI 声明不写回会话。contracts/stage 的 resolveUI 以 providerType、providerId 和挂载项或规则 id 合并，未设置均开启。停用只存 enabled=false，恢复开启移除该项。排序只保存玩家的选择，保留不可用位置，新增项按声明序追加，清空顺序恢复默认。偏好变更不重排存档。

所有 GET 只读。仅打开时模型为空由 Host 单独 PATCH onlyIfModelUnset，服务端再次检查并按当前默认值补全。普通目录刷新不补全。配置实际变化才通知 session.configuration.updated，分别按配置、插件、世界及 Thread 的失效范围重读。[接口](server.md)与[舞台](stage.md)共用该边界。

## 调用

Session Runtime 校验访问、组件 Binding、目标和参数，生成唯一 executionId。正式受理后 runId 等于 executionId。来源由宿主凭据决定，调用参数不能自报来源、执行方式或授权。每次执行独立确定目标、模型和当前实例，切换页面、存档或插件实例不会改变已有目标。[观测](trace.md)只读取执行事实。

| 调用 | 模型输入 | 能力和历史 | 剧情写入 |
| --- | --- | --- | --- |
| `run` | agentId、input | 固定目标线程窗口，按预设准备一次 | 受理、消息、摘要、用量和结算 |
| `execute` | agentId、input | 按同一规则重新准备，历史只读，压缩只在内存生效 | 无 |
| `complete` | 完整有序 messages | 仅显式 plugins 的工具与技能，无预设、线程、贡献或摘要 | 无 |

有会话时使用绑定的存档。预设调用可指定 threadId，默认 main。无会话的临时调用必须显式给出模型配置，预设和能力需能脱离存档执行。模型连接按[每次请求](models-and-agents.md)解析。显式模型参数与预设、模型上限共同决定请求预算。

预设从用户库或当前可用的插件包取得。包内预设的所属插件、发起调用的来源和 Hook 订阅者都需要独立核对资格，只有预设显式选择的能力才进入模型。useWorld 开启后由组合根接入世界，按有效的动态注入记录过滤关键词材料，再合并启用指令和可达正文的变量依赖。依次按 World、预设 plugins 顺序处理贡献，按需计算变量。run 和 execute 跳过预设中未安装、停用或加载失败的插件，保留诊断和预设引用。complete 显式选择的插件必须可用。

### 受理与提交

通过入场校验的执行都派发一次 `agentStarted`。正式路径为开始回调准备线程凭证，以便受理前按来源暂存[本轮 RunData](plugins.md#上下文中的-rundata)。无法取得凭证时仍报告本次失败，不授予原轮数据。变量和动态上下文分阶段暂存。Agent 完成准备后校验取消、来源、授权及贡献，Threads 在一次受理事务中创建 Run，合并已成功的 Hook、变量写入和已接纳的上下文改动，依次保存持久贡献与玩家输入。提交后派发 `runAccepted` 和用户 `messageCommitted`。后续每条正式助手消息与工具结果在各自提交后通知，流式片段仅产生进度。

每次实际模型调用分别经过 `beforeModelRequest`、`afterModelRequest`，包括摘要和工具续调。开始压缩时派发 `beforeCompaction`，采纳摘要后派发 `afterCompaction`。工具提供者在自己的实现中处理参数及返回值。工具过程通过已有进度与 Trace 观察。

正式受理前断开取消准备，提交后断开只停止观察。主动停止必须匹配存档、线程和 runId。临时推理随请求断开、取消或超时中止，停止后续调度。`timeoutMs` 为 1 至 2147483647 的整数，避免宿主定时器溢出导致立即取消。正式终态、用量与会话时间在同一事务中提交。启动恢复只处理未结束记录，避免重复推理或通知。

### 模型用量

正式 Run 在 `context_checkpoint_json.diagnostics.latestContext` 保存最近一次初始请求或工具续调的输入、输出、缓存读取、缓存写入、总 Token 数及上下文和输出上限。续调覆盖上一份快照，压缩请求不覆盖。模型返回正文但未报告用量时，各 Token 数为 `null`。

`runs.usage` 累加本轮模型调用，包含压缩请求。`threads.usage` 在轮次结束时累加，查询累计用量时另加进行中轮次已记录的用量。三个维度都用各自的缓存读取量除以输入量计算命中率，输入量已包含缓存读取和写入。单次请求缺少读取量或输入量、输入量为零时，命中率未知。各项用量独立于舞台观测。

### 结束通知与权限

每次已开始的执行只派发一次 `agentFinished`。正式执行等待结算结果并释放线程凭证。提交成功、保存中止结果、受理失败和结算失败分别投影真实的身份、用量与结算信息。只有成功提交的正式终态允许写入原轮，回调内按原线程、轮次、来源、版本和删除边界校验。临时调用只提供所绑定目标内的读取权限，完整临时正文和 tag 仅投影给发起调用的插件原实例。具体规则见[插件权限](plugins.md#hook-中的数据读写)。

订阅者独立于推理能力。异步回调持有自身的实例和取消信号，执行结果无需等待回调。回调返回、失败、超时或关服后释放权限。服务端脚本无 Agent 调用端口。PluginData 独立提交。前端收到执行或轮次终态时，插件回调可能仍未完成。

## 上下文接纳

Provider 读取受理前固定的 Thread 窗口。Agent 排除撤销的来源后，在预算分配前统一过滤开启 dedup 且身份已存在的贡献。身份只取该窗口有效范围内持久 Context 的外层 role 和 payload.key。摘要、工具结果、临时贡献、其他 Thread、本批候选均不加入集合。本轮随后发生压缩不会重新调用 Provider，下一次执行按新范围判定。删尾同样会改变下一次判断的范围。

业务层传递结构化 ProviderRef，持久化时 role 编码为 world:安装ID 或 plugin:完整ID，payload 包含 key、title、可选 detail 和 message。回放、压缩和预算仅消费 message。World 另以同一有效窗口检查成功读取的资料引用。

## 会话事件

`GET /sessions/:id/events` 用 SSE 类型 `session.event` 投递公开事件，数据为必填的 `{provider,event,data}`。Host 与 Frame 使用同一契约验证来源、名称、业务字段和目标。Frame 协议 16 的 `notification` 保留这三个字段。服务端 Hook 使用小驼峰名称，平台及自定义事件仍按原名订阅和发布，二者没有名称转换。服务端、Host 与 Frame 配套升级或回退，缺失来源的旧格式直接拒绝。

- 平台通知的 `provider` 为 null。Run 数据中的 `data.provider` 表示模型服务商。单次 Agent 请求的进度由执行观察器独立发送给调用方，见[请求流](server.md)。
- [Hook 和媒体通知](plugins.md#订阅会话事件)使用真实 ProviderRef。分派 Hook 时捕获实例、会话、Thread 和已受理的 Run。`agentStarted` 和临时执行没有正式 runId。普通 Hook 可以晚于主任务结算，目标始终不变。回调结束、抛错或取消后，旧引用失效。
- 会话删除控制仅关闭连接，内部 `trace.changed`、`world.changed` 和 `plugins.changed` 只送给 Host。插件不得发布控制消息保留名。

同一回调按调用顺序发布，跨来源不保证顺序。无页面时可以成功，完成只表示服务端已接受。事件不落库、不重放，切换会话、重进或重新挂载时应重读权威数据。发布失败不会回滚已提交内容或自动重试推理。

### 平台事件

| 事件 | 会话内可观察的事实 |
| --- | --- |
| `session.configuration.updated` | 存档配置已变更。新建存档后直接读取首屏与开场轮次 |
| `thread.created`、`thread.deleted` | 线程创建或删除已提交 |
| `agent.started`、`agent.finished` | 绑定到当前会话的一次执行开始或结束，按 `executionId` 配对 |
| `run.created` | 正式受理提交，含实际 `agentId`、`runId` 和用户消息 |
| `run.delta`、`run.tool`、`run.usage` | 正式轮次的消息增量、工具记录和累计用量 |
| `run.compacting`、`run.compacted` | 正式轮次上下文压缩开始、完成。后者带已提交的 `entryId` |
| `run.settled` | 轮次终态提交完成。成功时 `status: 'completed'` 且 `stopReason: null`，停止时 `status: 'stopped'` 且 `stopReason` 为具体原因 |
| `run.settlement_failed` | 受理后未能提交终态，携带目标与 `errorCode`。重新查询该轮，不能推断已停止或已完成 |
| `run.deleted` | 尾轮删除已提交，含删除后的最新位置 |
| `state.changed` | 世界状态字段变化。即使带有历史轮次 ID，也只更新相应状态订阅 |

执行事件只携带 `sessionId`、`executionId`、`mode`、公开的 `caller`、`agentId` 和毫秒时间戳 `timestamp`。会话中的 `run` 和 `execute` 另带 `threadId`。`complete` 的 `agentId` 为 null，省略线程。只有已受理的正式执行在结束时带 `runId`。结束通知的 `status` 为 `completed`、`failed` 或 `cancelled`，与 `agentFinished` 一致。执行通知不携带输入、回复、私有 tag、凭据或实例标识。无会话目标时不广播。

服务端先发布 `agent.started`。正式受理后发布 `run.created`，结束时先发布 `run.settled` 或 `run.settlement_failed`，再发布 `agent.finished`。正式受理前的执行失败和临时调用都没有轮次事件。身份校验未通过时没有执行事件。一个已提交的 `stopped` 轮次可对应主动取消的 `cancelled` 或推理失败、截断的 `failed`。临时结果的 `finishReason: 'length'` 也对应 `failed`。调用方应独立处理 Promise 返回值和异常，跨连接不保证到达顺序。

## 删除尾轮

会话授权和来源校验通过后，Session Runtime 在同一个事务中调用 Threads.deleteTail 并更新会话活动时间。Threads 检查目标存在、没有写入凭证和活动任务，通过 Thread 顺序索引读取最后一个 Run。空对话、开场白、未结束的执行均拒绝删除。传入 runId 时必须与已结束的实际尾轮一致。只删除正式尾轮，不向前寻找其他轮次。

Run 的删除级联清除本轮全部 Entry 和 RunData，同时移除其检查点。更新 Thread 活动时间，保留累计用量。上下文用量、有效摘要和历史窗口从剩余记录读取。全局及会话状态、插件私有数据和观测记录独立保留。

Session Runtime 在事务中生成完整的 `RunDeleted`，含 sessionId、threadId、deletedRunId、timestamp、latestRunId 和 tipEntryId。对话删空时末两项为 null。最外层提交后，HTTP 回执、平台 `run.deleted` 和[删除 Hook `runDeleted`](plugins.md#删除事件-hook)使用相同的字段和服务端时间戳。回滚时不发布也不登记后台任务。删除本身不调用模型，不产生 Agent 观测。后续正式执行按当前配置分配新的 executionId。

## 技能选择与预算

Skills 只收录本次调用显式选择且已启用的插件中允许模型自主调用的技能。按实际可用内容组合 read_skill 和 run_skill_script，目录进入工具说明。没有独立技能来源或强制插入的正文。脚本执行继续检查目录、授权、修订与取消。

正式工具结果按助手调用顺序配对。`payload` 只含 `message`，模型读取 `text` 对应的正文。工具的可选 JSON 对象保存在 `ext_data.provider.data`。技能工具在其中保存路径、状态和可用的修订信息。临时调用不追加正式历史。回放使用当时的结果，不授予新读取权限。

宿主工具可通过 `recentResults` 指定回看条数。执行时从当前模型可见的工具结果中先取最近的指定条数，再按来源类型、来源 ID 和工具原名选出自身成功返回的 `data`。其他工具、失败和空结果均占用条数。有效历史与本轮已提交给模型的批次共用此范围。同批并行工具读取同一快照。已压缩的记录不再参与。自定义数据不进入模型消息、摘要或插件脚本历史。

每次推理都重算预算。`complete` 固定全部消息和已产生的工具批次，超限直接报错。若模型默认输出上限占满窗口，需显式设置较小的 `options.maxOutputTokens`。以下规则适用于预设调用。当前输入、工具声明、上下文和最新工具批次固定，更早的完整组可压缩。受理前检查可选贡献和来源有效性。工具批次先保留普通结果和最短响应，再按调用顺序核算续调与摘要包装成本。受限工具超出空间就提交 too_large，只保留超限提示与状态。普通结果不被截断。估算依赖序列化字节，固定开销过大仍可能触发通用预算错误。
