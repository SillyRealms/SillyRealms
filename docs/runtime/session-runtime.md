# 会话与执行

Sessions 持有标题和 runtimeConfig。世界绑定由 world_sessions 持有，Thread 持有自己的历史、执行状态和用量。没有模型时仍可阅读。

## 打开与保存

Host 先建立会话事件订阅，再并行读取详情、舞台目录和目标 Thread 的 RunPage。主叙事选择 main。详情返回 sessionId、title、runtimeConfig、effectiveAgentId 和 world，预设不可用时 effectiveAgentId 为 null。目录只有 ui 与 uiErrors，按世界、插件展示顺序返回。组件按挂载需要和目录版本另取。读取期间积压的事件由 Host 在首屏就绪后处理，重连通过权威查询恢复，详见[舞台](stage.md)。

runtimeConfig 包含 agentId、apiModelConfigId、thinkingLevel、fontSize、observationEnabled、storyAfterExpanded、storyRunAsideExpanded 和 ui。后三个布尔偏好初始分别为 false、true、false。建档时 slots、messageRules、messageRuleOrder 均为空数组。UI 声明不写回会话。contracts/stage 的 resolveUI 以 providerType、providerId 和挂载项或规则 id 合并，未设置均开启。停用只存 enabled=false，恢复开启移除该项。排序只保存玩家的选择，保留不可用位置，新增项按声明序追加，清空顺序恢复默认。偏好变更不重排存档。

所有 GET 只读。仅打开时模型为空由 Host 单独 PATCH onlyIfModelUnset，服务端再次检查并按当前默认值补全。普通目录刷新不补全。配置实际变化才通知 session.configuration.updated，分别按配置、插件、世界及 Thread 的失效范围重读。[接口](server.md)与[舞台](stage.md)共用该边界。

## 调用

入口分配 executionId。正式 run 以它作为 runId。每次 run 和 execute 必须显式传 agentId，调用参数不能覆盖能力列表。按 ID 查用户库或活动插件包内的 Agent Definition，固定定义、会话目标、历史窗口及插件实例快照。包内 ID 需要所属插件当前可用，单独持有定义来源的租约不会自动选择该插件的变量、上下文、工具或技能。可编辑的用户库副本按自己的配置调用。执行目标中的 runtimeConfig 只含会话的 agentId、apiModelConfigId 和 thinkingLevel，实际定义来自请求。模型凭据按[每次请求](models-and-agents.md)读取。

useWorld 启用时，组合根直接接入 world/capabilities。先按有效历史和成功工具引用排除已提供的材料，再合并启用指令与仍可达正文的变量依赖。插件变量引用只在显式 plugins 内有效。按 World、定义中插件顺序准备变量、动态贡献和工具。只使用已启用且加载成功的依赖包，不再逐项筛选声明。变量按需求值，技能仍排除禁止模型自主调用的条目。启用插件不改写预设。Hook 依订阅固定，UI 取自已启用实例，两者均独立于预设的插件选择。完成任务、包内定义和推理能力共享同一插件实例的租约，退役后等待已开始的调用和回调释放。

`execute` 只读当前历史窗口，不创建正式轮。有会话时只分派六个步骤 Hook，无会话时定义需能脱离会话运行，也不派发插件通知。`complete` 直接使用字面消息和模型，不解析预设或读取历史，不触发 Hook。调用方组件属于哪个插件不改变目标预设的能力组合。调用可选[观测](trace.md)，不改变提交语义。

正式任务取得 Thread 写入凭证后发 `userPromptSubmitted`。变量和上下文准备期间，写入凭证按来源分阶段暂存[本轮 RunData](plugins.md#上下文中的-rundata)。Agent 校验上下文返回值，向受理操作传递成功的来源 ID，数据内容留在凭证内。通过取消、授权和来源检查后，Threads 在 accept 事务中创建 Run、合并已成功的 `userPromptSubmitted`、变量操作与已接纳的上下文改动、依次写入持久贡献和玩家输入。提交后发 `runAccepted` 和用户 `messageCommitted`。之后断开观察不停止执行。实际压缩前发 `beforeCompaction`，成功采纳后发 `afterCompaction`。初始、续调及压缩中的每次模型请求分别经过 `beforeModelRequest`、`afterModelRequest`。实际工具执行走 `beforeToolUse`、`afterToolUse`，正式结果写入后另发 `messageCommitted`。只接受匹配会话、Thread、Run 的主动停止，第一次成功标记后发 `runInterruptRequested`。

普通 Hook 根据[订阅与触发资格](plugins.md#hook-名称和触发资格)从启用实例中独立选取。分派时绑定历史上界和原轮，数据权限随回调释放。受理前的轮次写入随受理提交，受理后直接按原轮读写。PluginData 独立提交。临时执行没有当前轮，详见[插件 Hook 数据权限](plugins.md#hook-中的数据读写)。

终态、用量和会话时间同事务写入，释放凭证后发 `runSettled`。结算失败没有 `runSettled`，启动恢复只处理未结束记录，不重发通知或推理。Hook 不改变执行流程，调用方不能依赖通知必达。

### 模型用量

正式 Run 在 `context_checkpoint_json.diagnostics.latestContext` 保存最近一次初始请求或工具续调的输入、输出、缓存读取、缓存写入、总 Token 数及上下文和输出上限。续调覆盖上一份快照，压缩请求不覆盖。模型返回正文但未报告用量时，各 Token 数为 `null`。

`runs.usage` 累加本轮模型调用，包含压缩请求。`threads.usage` 在轮次结束时累加，查询累计用量时另加进行中轮次已记录的用量。三个维度都用各自的缓存读取量除以输入量计算命中率，输入量已包含缓存读取和写入。单次请求缺少读取量或输入量、输入量为零时，命中率未知。各项用量独立于舞台观测。

### 正式完成后的后台处理

终态提交并释放写入凭证后先分派 `runSettled`。成功轮次随后发送一次平台 `run.completed`，并用同一完成结果登记[后台 Hook `runCompleted`](plugins.md#完成事件-hook)。公开通知投递失败、页面断开或无订阅者均不影响分派。开局、停止、长度截断、受理或结算失败、临时执行、直接推理、恢复和历史查询均不触发。插件发布名为 `run.completed` 的自定义事件只会通知匹配来源的组件订阅者，不产生 `runCompleted` 回调。

完成事件按调用开始时已启用实例的声明订阅派发。未参与推理能力组合的插件仍可接收订阅。绑定保留来源实例、命名空间、撤销信号和受理前的 throughEntryId。首次查询历史时按该锚点建立只读窗口，空历史以 null 为锚点，同一回调内复用窗口和游标。后台回调按原轮访问 Threads，不能取得主请求的凭证。主请求返回、输入恢复、下一轮和删尾均无需等待。删轮后读写和通知会失败。

每个回调独立执行。全局停用和替换仅从后续任务移除旧实例，当前任务的实例和文件保留到相关回调结束。关服会取消未完成任务。每个来源实例同时最多处理 16 个完成回调，已满时拒绝并记录失败。普通 Hook 限时 10 秒。完成回调各自计时 60 秒，包括关联模型请求、等待与结果处理。超时记录 `HOOK_TIMEOUT`，取消请求、终止独立 QuickJS Worker，关闭数据写入和通知并释放名额。已提交操作保留，不重试，不影响其他回调或主任务。QuickJS 单段 CPU 上限仍为 1 秒，内存和模型连接限制继续生效。关服时先停止接收、取消并等待任务清理，随后释放插件、观测与存储资源。异常退出不恢复后台任务。

## 上下文接纳

Provider 读取受理前固定的 Thread 窗口。Agent 排除撤销的来源后，在预算分配前统一过滤开启 dedup 且身份已存在的贡献。身份只取该窗口有效范围内持久 Context 的外层 role 和 payload.key。摘要、工具结果、临时贡献、其他 Thread、本批候选均不加入集合。本轮随后发生压缩不会重新调用 Provider，下一次执行按新范围判定。删尾同样会改变下一次判断的范围。

业务层传递结构化 ProviderRef，持久化时 role 编码为 world:安装ID 或 plugin:完整ID，payload 包含 key、title、可选 detail 和 message。回放、压缩和预算仅消费 message。World 另以同一有效窗口检查成功读取的资料引用。

## 会话事件

`GET /sessions/:id/events` 用 SSE 类型 `session.event` 投递公开事件，数据为必填的 `{provider,event,data}`。Host 与 Frame 使用同一契约验证来源、名称、业务字段和目标。Frame 协议 12 的 `notification` 保留这三个字段。服务端 Hook 使用小驼峰名称，平台及自定义事件仍按原名订阅和发布，二者没有名称转换。服务端、Host 与 Frame 配套升级或回退，缺失来源的旧格式直接拒绝。

- 原生会话、Thread、Run 和已有状态通知标记为 null，run.created 带实际 agentId。Run 数据中的 `data.provider` 仍表示模型服务商。只有来自平台的通知能改变生成状态、读取历史、删除轮次或刷新配置。单次 Agent 请求的 SSE 格式保持独立，只从会话中心转发该 Run 的平台进度。
- [Hook 和媒体通知](plugins.md#订阅会话事件)使用真实 ProviderRef。分派 Hook 时捕获实例、会话、Thread 和已受理的 Run。`userPromptSubmitted` 和临时执行没有正式 runId。普通 Hook 可以晚于主任务结算，目标始终不变。回调结束、抛错或取消后，旧引用失效。
- 会话删除控制仅关闭连接，内部 `trace.changed`、`world.changed` 和 `plugins.changed` 只送给 Host。插件不得发布控制消息保留名。

同一回调按调用顺序发布，跨来源不保证顺序。无页面时可以成功，完成只表示服务端已接受。事件不落库、不重放，切换会话、重进或重新挂载时应重读权威数据。发布失败不会回滚已提交内容或自动重试推理。

## 删除尾轮

会话授权和来源校验通过后，Session Runtime 在同一个事务中调用 Threads.deleteTail 并更新会话活动时间。Threads 检查目标存在、没有写入凭证和活动任务，通过 Thread 顺序索引读取最后一个 Run。空对话、开场白、未结束的执行均拒绝删除。传入 runId 时必须与已结束的实际尾轮一致。只删除正式尾轮，不向前寻找其他轮次。

Run 的删除级联清除本轮全部 Entry 和 RunData，同时移除其检查点。更新 Thread 活动时间，保留累计用量。上下文用量、有效摘要和历史窗口从剩余记录读取。全局及会话状态、插件私有数据和观测记录独立保留。

Session Runtime 在事务中生成完整的 `RunDeleted`，含 sessionId、threadId、deletedRunId、timestamp、latestRunId 和 tipEntryId。对话删空时末两项为 null。最外层提交后，HTTP 回执、平台 `run.deleted` 和[删除 Hook `runDeleted`](plugins.md#删除事件-hook)使用相同的字段和服务端时间戳。回滚时不发布也不登记后台任务。删除本身不调用模型，不产生 Agent 观测。后续正式执行按当前配置分配新的 executionId。

## 技能选择与预算

Skills 只收录预设所选且已启用的插件中允许模型自主调用的技能。按实际可用内容组合 read_skill 和 run_skill_script，目录进入工具说明。没有独立技能来源或强制插入的正文。脚本执行继续检查目录、授权、修订与取消。

正式工具结果按助手调用顺序配对，成功项附带来源、技能名、内容修订和相对路径的引用。临时调用不追加正式历史。回放使用当时的结果，旧引用不授予新读取权限。

每次推理都重算预算。当前输入、工具声明、上下文和最新工具批次固定，更早的完整组可压缩。受理前检查可选贡献和来源有效性。工具批次先保留普通结果和最短响应，再按调用顺序核算续调与摘要包装成本。受限工具超出空间就提交 too_large，去掉正文和成功引用。普通结果不被截断。估算依赖序列化字节，固定开销过大仍可能触发通用预算错误。
