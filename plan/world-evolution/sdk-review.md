# 状态与记忆 · 分阶段 SDK 接入评审

[MVP 世界状态更新](design.md) · [MVP 任务](tasks.md) · [后续增强状态与记忆](enhanced/design.md) · [后续任务](enhanced/tasks.md)

方案一按当前平台工作树核对。插件清单 0.4、前端 SDK 0.6.0、插件 SDK 0.4.0、Frame 16、世界卡 1.0。第 2～4 节保留后续功能的独立评审，跨存档管理不影响 MVP。

**平台不再自动创建世界轮次状态。** 开局声明与运行时实际值分开。[首版插件](https://github.com/SillyRealms/state-memory/releases/tag/v0.0.1)使用两个只读快照接口和现有 `state.update`。[开局与快照缺失](design.md#43-开局与快照缺失)由插件处理。

## 1. MVP · 世界卡原生轮次状态

### 动态上下文的参与和权限

| 需要的能力 | 当前 SDK 支持与边界 |
|---|---|
| 声明与注册 | [清单](../../packages/contracts/src/plugin-manifest.ts)声明 `runtime.dynamicContext: true`，[QuickJS 入口](https://github.com/SillyRealms/state-memory/blob/v0.0.1/runtime/main.js)提供 `dynamicContext(scope, ctx)`。服务端脚本不能发起 Agent 调用 |
| 参与条件 | [来源选择](../../apps/server/src/platform/session-runtime/bind.ts)只为预设 `plugins` 列表中已启用的来源绑定上下文能力。已停用时跳过，缺失或加载失败可能阻断预设执行。预设的 `useWorld` 单独控制 World Provider。[调用绑定](../../apps/server/src/platform/session-runtime/invoke.ts)仍可将存档绑定世界及 State API 提供给被选中的插件 |
| 正式主线 | [脚本类型](../../packages/sr-plugin-sdk/src/runtime.ts)有 `scope.mode`、`scope.target?.threadId`、`ctx.world` 和 `ctx.state`。检查正式 `run` 和 `main`。`execute` 同样允许动态上下文，但本插件对所有临时执行返回空数组。脚本参数没有执行调用方的 `tag`。`complete` 无该阶段 |
| 字段和值 | [世界契约](../../packages/contracts/src/world.ts)中的 `world.state.run` 提供定义。选定开局的声明由 `world.openings` 提供。在正式受理前调用 `ctx.state.latestRunSnapshot()`，读取绑定线程可见上界内最近保存的快照。临时消息只用 `snapshot.values`，规则和示例留给更新指令 |
| 位置与生命周期 | [上下文组装](../../apps/server/src/platform/agent/context/prepare.ts)将 `content` 作为 user 消息，[预算组装](../../apps/server/src/platform/agent/inference/budget.ts)将动态贡献排在有效历史后、玩家输入前。[正式受理](../../apps/server/src/platform/agent/execute.ts)只保存 `retention:'history'` 的贡献。临时状态每次重读，不依赖跨轮去重或缓存 |
| 预算和异常 | 临时贡献计入固定输入预算。历史可被压缩，固定部分本身超限时会失败。插件拿不到整次组装后的精确剩余空间。[Provider 调用](../../apps/server/src/platform/agent/capabilities.ts)会传播未处理的异常。注入失败与模型更新失败处于不同阶段 |
| 重复注入 | [世界模板](../../docs/runtime/world-capabilities.md)仍可显式引用 `state.run`。插件不能改写系统指令，也无法知晓其他来源渲染的等价文本。由作者避免重复配置 |

### 自动更新与命令

- [舞台插槽](../../docs/authoring.md)支持在 `floating` 挂载单个逻辑组件。组件用 `useSRCommand` 注册唯一命令，在任务开始时通过 `useSRUI().reveal` 唤醒同来源的 `story.after` 面板。v0.0.2 两个入口用 `useSRUIState` 共享进度和激活状态，隐藏时保留[结果通知](design.md#51-执行结果通知)。[现有 UI 服务](../../packages/sr-sdk/src/ui.ts)未提供通用通知方法。无需声明输入框按钮或扩展平台 SDK。
- [平台事件](../../packages/contracts/src/session-events.ts)中的 `agent.finished` 由[执行生命周期](../../apps/server/src/platform/session-runtime/execution.ts)发布。使用 `events.subscribe(['agent.finished'], listener)` 限定平台来源。仅处理当前存档、`mode === 'run'`、`status === 'completed'`、`threadId === 'main'` 的通知。此时数据包含 `executionId`、`runId` 和 `agentId`，不含叙事正文。此前已经发布 `run.settled`，无需重复订阅。临时更新自身也有执行终态，由模式过滤。
- [前端 SDK](../../packages/sr-sdk/src/types.ts)通过事件定位自动更新目标 T。手动入口通过 `useSRCommand` 获取 `rawArgs` 和 `signal`，用 `runs.query({threadId:'main',limit:1},{signal})` 读取当前尾轮。无世界时用 `useSRWorld({optional:true})` 安全跳过。两条路径都只处理已成功完成的主线叙事尾轮。
- 调用 `state.previousRunSnapshot({threadId:'main',runId:T.id})` 取得 P，直接用 `previous.values` 生成[合并字段定义与实际值的指令](design.md#31-更新指令与内嵌示例)。[线程查询](../../apps/server/src/platform/threads/index.ts)先验证目标轮可见，再严格排除 T。快照读取与 `state.update` 不接收 `signal`，插件在异步读取完成后、写入前检查取消。
- [手动重算](design.md#5-手动重算)跳过自动执行标记。命令参数仅用于构建模型指令。插件在 P 的副本上执行有效操作，将全部根字段一次提交到 T，无需读取 T 的原值参与合并。
- `runs.setData` 以 [RunData 单行版本](../../apps/server/src/platform/threads/store/run-data.ts) 0 创建自动执行标记。只有创建成功的页面发起自动调用。该记录与 World 快照不能原子提交，也不能作为成功结算的证明。
- [请求契约](../../packages/contracts/src/agent-ui.ts)的 `execute` 接收 `agentId`、`threadId`、`input` 和可选 `tag` 等参数，不能指定历史轮次。[执行入口](../../apps/server/src/platform/session-runtime/invoke.ts)读取调用开始时的最新历史，重新绑定预设和工具。[模型选择](../../apps/server/src/platform/session-runtime/plan.ts)在未提供模型 ID 时使用当前存档配置。T 只记录原预设 ID，不能保证模板、模型或上下文逐字复现。
- `execute` 不写正式线程，断开会终止临时调用。正式叙事受理后可独立完成。插件不监听 `agentFinished`，服务端无结算或快照任务。重进后可手动重算最新成功轮。

### 轮次状态的实际存储

- [建档](../../apps/server/src/world/sessions/create.ts)只保存会话状态和开局消息。[正式受理](../../apps/server/src/platform/threads/record.ts)不向新轮次复制世界状态，也不要求有前轮快照。
- [State API](../../docs/runtime/world.md#状态读写)在前端 `useSRStateAPI()` 和服务端 `ctx.state` 都提供 `latestRunSnapshot` 和 `previousRunSnapshot`。每次读取在一个事务内返回 `{threadId,runId,version,values}` 或 `null`。两者都跳过空轮，返回实际保存数据的轮次和版本。检查最新轮是否已有快照需要比对 `runId`。普通 `query` 只返回字段，指定轮次时包含该轮。见[接口回归测试](../../tests/world-run-snapshots.test.ts)。
- [显式写入](../../apps/server/src/world/state/run.ts)必须指定已有轮次。没有可用快照时，首次写入须提供全部根字段。删除目标轮时[外键级联](../../apps/server/src/platform/threads/store/schema.ts)清理该轮附属数据。相关验证见[开局测试](../../tests/world-opening-state.test.ts)。

**失败隔离**　模型的 OP 在插件内逐项校验。平台 `state.update` 以一批为事务，返回每项结果不代表各项独立提交。可用 `statePath` 定位被拒绝的根字段。结果未知时只核对原轮。接口没有调用方版本条件，写前复核无法完全避免并发覆盖。详细处理见[方案一](design.md#4-完整快照与失败处理)。

## 2. 后续 · 增强状态与记忆

这一阶段才引入增强配置、在场识别、动态召回和插件私有状态。沿用第 1 节的原生更新能力，同轮到期内容合并为一次前端临时执行，实际模型请求数还受摘要和工具续调影响。

| 产品目标 | 现有能力与限制 |
|---|---|
| 参与判断与统一周期 | [执行绑定](../../apps/server/src/platform/session-runtime/bind.ts)按预设选择启用 `dynamicContext`。正式调用可暂存参与标记，[正式受理后中断](../../docs/runtime/plugins.md)也可能留下标记。增强计数需同时检查参与及叙事成功。名单可单独到期 |
| 在场角色与整字段加载 | [脚本上下文](../../packages/sr-plugin-sdk/src/runtime.ts)和完成回调提供绑定世界的角色目录。插件负责识别实际在场的卡内人物。首次有个人变化时才建立记录。离场后仍保存已有数据，叙事前仅加载在场角色字段和全局字段 |
| 临时上下文 | [贡献处理](../../apps/server/src/platform/agent/context/prepare.ts)将 content 作为 user 消息，temporary 不写入历史。可用 YAML 发送完整字段。插件不裁剪数量或内容，宿主和模型仍有上下文容量限制，超限需报告 |
| 前轮标识 | 动态上下文有历史访问能力时，[recent(1)](../../apps/server/src/platform/threads/history/window.ts)可以从前一轮可见消息取得 runId，供参与标记携带。未参与预设或前轮缺少可见消息时无法依靠此方法。MVP 不依赖该能力 |

### 增强状态完整快照

- 完整增强值放入本插件私有 RunData。正式回调及当前会话组件可写入本来源数据。[版本检查](../../apps/server/src/platform/threads/store/run-data.ts)仅覆盖单行，0 表示该键尚不存在。原生快照和增强快照无法跨来源原子提交，分别判断写入结果。增强状态的理由、移除条目后的值和执行记录见[后续方案第 6.3 节](enhanced/design.md#63-轮次存储待讨论问题)。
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
