# 状态与记忆 · 分阶段 SDK 接入评审

[MVP 世界状态更新](design.md) · [MVP 任务](tasks.md) · [后续增强状态与记忆](enhanced/design.md) · [后续任务](enhanced/tasks.md)

核对基线为 SillyRealms `25beca58`，插件清单 0.4、前端 SDK 0.4.0、Frame 14、世界卡 1.0。两个阶段均以现有接口为评审起点，本次不改动平台。

**MVP 可通过公开接口实现常规的自动更新、会话内手动重算和逐轮完整快照。** 自动回调取得前一轮基准有条件限制，见第 1 节。第 2～4 节仅适用于后续方案。世界卡搜索、跨存档编辑和图片访问缺口不阻塞 MVP。

## 1. MVP · 世界卡原生轮次状态

### 自动更新与命令

| 需要的能力 | 当前 SDK 支持与边界 |
|---|---|
| 每个正式主线成功轮触发 | [完成回调](../../docs/runtime/plugins.md#完成事件-hook)按已启用实例的订阅分发。插件检查 `input.threadId === 'main'` 和 `ctx.world?.state?.run`。无需预设声明本插件、参与标记或插件页面。开局、中断、截断和失败轮不触发 |
| 获取字段定义和实际值 | [世界契约](../../packages/contracts/src/world.ts)中的 `ctx.world.state.run` 和 `useSRWorld().state.run` 提供字段定义。实际值通过 State API 的 `query({scope: 'run', threadId, runId})` 读取。开局值由 [World](../../apps/server/src/world/sessions/create.ts) 应用开局覆盖后保存。叙事中的原生值由模板显式引用 [state.run](../../docs/runtime/world-capabilities.md)，MVP 无需额外贡献上下文 |
| 自动提取 | [runCompleted 输入](../../packages/contracts/src/hooks.ts)有本轮 userText 和 assistantText。[ctx.agent.complete](../../apps/server/src/platform/session-runtime/analysis.ts)只接受 instruction，复用叙事请求、模型及工具声明，追加最终回复和指令。模型仍可能看到旧对话。每个来源每个成功轮最多一次有效追加请求，失败也消耗机会，整个回调共用 [60 秒](../../apps/server/src/platform/session-runtime/run-completed.ts) |
| `/update-world-state` | [会话组件](../../packages/sr-sdk/src/types.ts)通过 `useSRCommand` 注册，执行回调接收 rawArgs 和 signal。用 RunAPI.query 取最新两轮并核对正文。StateAPI.query 可分别指定前轮 P 和目标轮 T，AgentAPI.complete 自行构造[消息](../../packages/contracts/src/agent-ui.ts)。检查 finishReason、取消信号和写入目标，不新增叙事轮。自然语言参数无法直接给出字段白名单 |

### 前轮基准与写入目标

设成功叙事轮为 T，线程中紧邻的上一轮为 P。[State 绑定](../../apps/server/src/platform/session-runtime/bind.ts)在正式受理后将查询上界移至 T。[按轮读取](../../apps/server/src/platform/threads/index.ts)会向前寻找最近一份已保存的原生快照，省略 runId 时默认以该上界为准。[查询结果](../../apps/server/src/world/state/index.ts)只返回 path 和值，不返回实际快照所属的轮次。

- T 尚无原生写入时，查询 T 继承截至 P 的有效值。此时可以取得常规自动更新需要的基准。
- 若 T 已经被其他来源写入，查询 T 返回已写入的值。`runCompleted` 未提供 P 的 ID，也没有[历史消息接口](../../apps/server/src/platform/plugin-runtime/ports.ts)。单次查询无法判断值来自 T 还是 P。多来源写入时的处理见 [MVP 方案](design.md)第 6 节。
- 手动重算能明确查询 P，按 P 计算后写回 T。不能从 T 的已结算结果再次扣款或追加。

### 每轮完整快照

插件在本地解释模型的 JSON 操作，仅向 `state.update({scope: 'run', threadId, runId: T}, updates)` 提交已有路径的 `{path, value}` 终值。由 [World 写入逻辑](../../apps/server/src/world/state/run.ts)在事务中校验并保存[完整根值](../../apps/server/src/world/state/schema/run.ts)，底层为 `run_data` 的 `world / state`。MVP 无需维护第二份原生值。每项结果都要检查 success，接口没有调用方可指定的快照版本条件，复核与写入之间仍可能有外部变更。

| 输入与目标情况 | 实际结果 |
|---|---|
| `updates = []` | 未建立新快照。模型确认无变化时也应提交非空的完整根值批次 |
| T 尚无快照，提交与 P 相同的完整根值 | T 建立独立快照。值没有变化，不触发 `state.changed` |
| T 已有相同快照，再次提交相同值 | 跳过重复写入，版本保持不变 |
| T 有值变化且整批校验通过 | T 保存完整快照，只通知实际变化的根字段 |
| 删除尾轮 T | [外键级联](../../apps/server/src/platform/threads/store/schema.ts)清理 T 的数据，后续读取恢复至存续轮有效值 |

用内存 SQLite 和当前 `runState`、`createThreads` 核对了以上行为。普通查询读到相同值无法单独证明本轮已有独立快照，验收应核对实际保存的目标轮。回调超时、失效或写入失败仍可能导致目标轮缺少快照，不能把继承值当作写入成功的证据。此验证只覆盖数据层。

## 2. 后续 · 增强状态与记忆

这一阶段才引入增强配置、在场识别、动态召回和插件私有状态。沿用第 1 节的原生更新能力，同轮到期内容共用一次自动提取请求。

| 产品目标 | 现有能力与限制 |
|---|---|
| 参与判断与统一周期 | [执行绑定](../../apps/server/src/platform/session-runtime/bind.ts)按预设选择启用 `dynamicContext`。正式调用可暂存参与标记，[正式受理后中断](../../docs/runtime/plugins.md)也可能留下标记。增强计数需同时检查参与及叙事成功。名单可单独到期 |
| 在场角色与整字段加载 | [脚本上下文](../../packages/sr-plugin-sdk/src/runtime.ts)和完成回调提供绑定世界的角色目录。插件负责识别实际在场的卡内人物。首次有个人变化时才建立记录。离场后仍保存已有数据，叙事前仅加载在场角色字段和全局字段 |
| 临时上下文 | [贡献处理](../../apps/server/src/platform/agent/context/prepare.ts)将 content 作为 user 消息，temporary 不写入历史。可用 YAML 发送完整字段。插件不裁剪数量或内容，宿主和模型仍有上下文容量限制，超限需报告 |
| 前轮标识 | 动态上下文有历史访问能力时，[recent(1)](../../apps/server/src/platform/threads/history/window.ts)可以从前一轮可见消息取得 runId，供参与标记携带。未参与预设或前轮缺少可见消息时无法依靠此方法。MVP 不依赖该能力 |

### 增强状态完整快照

- 完整增强值放入本插件私有 RunData。正式回调及当前会话组件可写入本来源数据。[版本检查](../../apps/server/src/platform/threads/store/run-data.ts)仅覆盖单行，0 表示该键尚不存在。原生快照和增强快照无法跨来源原子提交，分别判断写入结果。更新理由、移除条目后的值和执行记录见[后续方案第 6.3 节](enhanced/design.md#63-轮次存储待讨论问题)。
- `ctx.runData.get({key, runId})` 与 `runs.getData({threadId, runId, key})` 均精确读取指定轮，无该键返回空。回调中 `get({key})` 默认读取 T。[服务端 page](../../apps/server/src/platform/threads/run-data.ts)以受理前为上界，前端 [queryData](../../apps/server/src/platform/threads/run-data-page.ts)首次查询从线程尾开始。两者均按键倒序分页，跳过缺键轮。查看历史优先按实际 runId 读取，手动重算要排除 T。不能将某键的最近一行当作紧邻前轮。

## 3. 配置存储的现有能力

- [表结构](../../apps/server/src/platform/plugins/store.ts)以 `(plugin_id, scope, scope_id, key)` 唯一定位一行。宿主决定插件 ID，SDK 传 `scope`、`scopeId`、`key`。安装标识是 `world.worldId`，作品 ID 是 `world.id`。动态上下文可读 PluginData，完成回调、会话插件组件及插件页面可读写。
- [数据接口](../../apps/server/src/platform/plugins/data.ts)的 `get` 读单条，`list` 限定相同的 scope 和 scopeId，按 sort、行 ID 升序，默认每页 50 条，用 nextCursor 继续。将安装 ID 放在同一关联分组的 key 上即可按卡直查或分页列出已有关联。按名称搜索全部已安装世界仍缺少来源。
- `set`、`delete` 可带 `ifMatch: {id, version}`，其中 id 是返回的行 ID。无条件 set 会插入或覆盖，不能用 RunData 的 version 0 表示仅新建。接口没有跨行事务或批量按键读取。共享条目编辑、引用及初始化方案见[第 6.1 节](enhanced/design.md#61-配置存储)。

## 4. 后续 · Home 与 Settings

[插件清单](../../packages/contracts/src/plugin-manifest.ts)允许声明独立的 `pages.home` 与 `pages.settings`。两者都是无会话页面，打开某个存档的详情不会建立会话绑定。[宿主分发](../../apps/web/src/host/client/sdk.ts)与[前端 RunAPI](../../packages/sr-sdk/src/runs.ts)限制页面可调用的操作。

| 产品目标 | 当前 SDK 能力 | 差距与待评审项 |
|---|---|---|
| Home 首页搜索世界卡，按最近触发时间倒序分页，展开查看会话 | [PluginData](../../packages/contracts/src/plugin.ts) 支持按已知分组读写、排序和游标分页。插件可自行登记触发过的世界卡和会话，用最近触发时间维护排序 | [列表查询](../../apps/server/src/platform/plugins/data.ts)没有搜索参数或平台世界、会话枚举能力。插件可在自己的目录中搜索，搜索范围须覆盖所有登记项。目录不能保证收录未登记目标或同步重命名、删除 |
| Home 二级详情分区展示最新原生状态和增强状态，仅编辑已有值。理由通过 info 查看，不提供新增、删除、手动触发或历史变化列表 | 指定存档后，`useSRRunAPI({sessionId})` 只能用 getData、queryData 读取本插件 RunData。可显示已记录的增强值及理由 | 页面无法对目标存档使用 State API，也不能写私有 RunData。原生回执不能证明当前原生值。需要评审最新有效值的读取、编辑授权和保存确认，不能将编辑暂存在 PluginData 后宣称已生效 |
| Settings 管理条目、配置和世界卡关联，关联时可搜索世界卡并查看封面 | `useSRPlugin().pluginData` 可以管理本插件配置和关联。会话内 [useSRWorld](../../packages/sr-sdk/src/world.ts) 可读当前绑定世界的名称、安装 ID 和封面引用 | 页面没有已安装世界卡的完整列表和搜索入口。已登记目录无法覆盖首次使用前的全部可选世界卡 |
| 页面展示会话名、角色身份、名称与头像 | 会话内 [SessionView](../../packages/sr-sdk/src/types.ts) 有可空 title。[BoundWorld](../../packages/contracts/src/world.ts) 有 userCharacterId、角色 ID、名称和可选 avatar。可按 ID 关联玩家身份与卡内角色 | 后台完成回调没有会话标题。页面无当前会话与世界定义，已登记的名称和身份可能过期。需评审跨档显示信息的来源与刷新方式 |
| 显示世界封面和角色头像 | 会话中可按授权解析世界素材。无会话时 [Asset 分发](../../apps/web/src/host/client/assets.ts) 仅允许按 URI 获取插件自身包内资源 | 仅有世界素材 URI 不足以在主页或设置页解析世界包图片。跨来源图片的授权读取、刷新与失效处理待评审 |
