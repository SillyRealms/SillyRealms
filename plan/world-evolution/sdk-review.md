# 状态与记忆 · SDK 现状与待评审项

[产品与技术方案](design.md) · [实施清单](tasks.md)

**评审结论**　当前工作树已具备原生轮次状态读写、完整世界卡读取、后台角色目录、追加一次推理和临时召回。余下的平台需求集中在 Settings 对本插件 RunData 的访问。插件自行登记目标，不要求平台提供世界或存档枚举。本文记录需求和候选方案，未改平台 API、授权或数据库。

## 1. 已有能力

| 能力 | 当前契约 | 对插件的意义 |
|---|---|---|
| 世界卡和角色 | [共享契约](../../packages/contracts/src/world.ts)、[脚本上下文](../../packages/sr-plugin-sdk/src/runtime.ts)、[组件 Hook](../../packages/sr-sdk/src/hooks.ts) | `ctx.world`、`useSRWorld()` 可读取完整定义和 `characters`。安装 ID 为 worldId。无须单独申请角色目录 API |
| 世界状态 | [状态服务](../../apps/server/src/world/state/index.ts)、[轮次实现](../../apps/server/src/world/state/run.ts) | `ctx.state`、`useSRStateAPI()`、`session.state` 支持 global、session、run。插件只更新 run。模板通过 `state.run` 取值，`world.state.run` 为定义 |
| 历史定位 | [线程读写](../../apps/server/src/platform/threads/index.ts)、[前端会话](../../packages/sr-sdk/src/types.ts) | 先定位前轮 P，再查询截至 P 的值。查询 T 可能返回 T 已有结果，不得拿来重算。省略 runId 为窗口内最新有效值 |
| 原生写入 | [脚本端口](../../apps/server/src/platform/plugin-runtime/ports.ts) | 正式完成回调绑定会话和线程，写入必须指定 runId 且对应 entries 存在。每批原子校验，首次显式写入固定快照，同目标同值不增版本。临时执行和删除回调仅允许查询状态 |
| 自动提取 | [完成回调](../../apps/server/src/platform/session-runtime/run-completed.ts)、[追加请求](../../apps/server/src/platform/session-runtime/analysis.ts) | `ctx.agent.complete({instruction})` 复用最后一次叙事模型请求并追加最终回复，无须提前准备多轮正文。压缩后的范围不精确，首版接受 |
| 参与和召回 | [执行绑定](../../apps/server/src/platform/session-runtime/bind.ts)、[动态贡献](../../apps/server/src/platform/agent/context/prepare.ts) | Hook 订阅独立于预设插件列表。正式 dynamicContext 可写轻量参与标记和返回临时贡献。完成回调按标记判断是否计数及自动提取 |
| 私有轮次数据 | [RunData](../../apps/server/src/platform/threads/run-data.ts)、[脚本桥](../../apps/server/src/platform/plugin-runtime/ports.ts) | 服务端绑定来源和历史上界，支持按 key 分页查前轮。会话组件只能在当前存档按轮 get、set、delete，现有前端没有对应跨档分页入口 |
| 手动更新 | [组件服务](../../packages/sr-sdk/src/services.ts) | 组件可查当前会话轮次，选择前轮基准，使用 `agent.complete` 构造独立请求，不产生剧情轮次 |

原生查询返回路径与值，未暴露底层行版本或快照来源 ID。采用已开放的 State API，不要求新增 stamp、空闲尾轮条件写入或跨来源事务。首版允许后续叙事直接使用当时已保存的数据。仍须按原 runId 提交、校验归属、拒绝已删除目标，防止重复写入。

## 2. Settings 的现状和目标

[设置页宿主](../../apps/web/src/host/stage/PackageView.tsx)只绑定插件来源，没有当前世界或会话。[宿主分发](../../apps/web/src/host/client/sdk.ts)和[素材分发](../../apps/web/src/host/client/assets.ts)限定可用能力。

- 当前可以读写本插件 PluginData，读取模型配置列表和现有 TTS 参数，按 URI 获取本插件包资源，使用界面语言和局部 UI 状态。
- 当前不能直接调用会话、世界状态、RunData、剧情历史、Agent 推理，也没有世界卡和存档列表。不能依赖打开其他会话页面为 Settings 隐式绑定目标。
- [PluginData.list](../../apps/server/src/platform/plugins/data.ts)需要明确的 scope 与 scopeId。插件在固定分组登记有数据的 worldId、sessionId、threadId 和可用展示信息。目录以稳定 ID 定位，不以名称、时间或最后一次 runId 代替身份。

**已确认的方向**　向 Settings 开放 RunData。插件用自身目录选择目标，平台按真实调用来源限制 namespace，支持按存档、线程定位本插件数据。插件使用真实轮次记录展示已保存内容。目录仅作导航，不能证明目标仍存在或授予访问权。

```mermaid
flowchart LR
    A[插件 Settings] --> B[本插件 PluginData 目录]
    B --> C[选择安装和存档及线程]
    C --> D[宿主校验调用来源与目标]
    D --> E[仅访问本插件 RunData]
    E --> F[按角色与类别显示记录]
```

## 3. RunData 接口候选

下列名称及能力范围供后续讨论，不能作为现有 SDK 的用法。Settings 需要的基本读能力为按键读取和分页查找。是否开放跨档修改、删除，另行确定。

| 候选操作 | Settings 输入 | 目标行为 |
|---|---|---|
| get | sessionId、threadId、runId、key | 返回指定记录及版本，区分记录不存在和目标无效 |
| query 或 page | sessionId、threadId、key、limit、cursor | 以真实剧情顺序分页，返回 runId、key、value、version 和下一页游标 |
| set，待确认 | 以上单条地址、value、version | 若开放，校验目标及版本，写入本来源指定轮次 |
| delete，待确认 | 单条地址、version | 若开放，只删除本来源的目标记录，不删除轮次 |

- 独立 `useSRRunData()` 或扩展既有插件服务均为候选。现有 `useSRSession().runData` 保持会话绑定，服务端 Hook 保持平台绑定。Settings 显式指定 sessionId，目录选择时携带 threadId。是否允许缺省主线程待定。
- 平台从设置页的插件身份派生命名空间，拒绝调用方传入 namespace。每次请求验证来源、目标及分页游标归属，不得读取 World 内部记录、其他插件数据、剧情正文或凭证。目标删除后失效，不能将失效请求转投另一存档。
- 在接口落地前，设置页可维护配置和显示目录，不能把索引当成实时记忆。插件内编辑及重新计算仍通过目标会话进行。Settings 获得 RunData 不意味着获得 State API。

## 4. 数据表候选调整

[现有表](../../apps/server/src/platform/threads/store/schema.ts)以 `(run_id, namespace, key)` 为主键，`run_id` 外键指向 `runs.id`。[当前查询](../../apps/server/src/platform/threads/store/run-data.ts)关联 runs 核实会话与线程并按 `runs.seq` 排序。现有结构可以验证归属。新增列是独立的存储设计决策，不是开放 Settings 的必要前提。

按建议保留以下候选供评审：

- `run_data` 增加 `session_id TEXT NOT NULL`、`thread_id TEXT NOT NULL`，SDK 对应 sessionId、threadId。值由宿主从已验证目标填入，所有写入路径包括正式受理时提交的暂存数据均须覆盖。
- 保留现有主键。使用 `(session_id, thread_id, run_id)` 联合外键引用 `runs(session_id, thread_id, id) ON DELETE CASCADE`，复用现有唯一约束。世界卡 ID 留在插件目录。
- 候选索引 `(namespace, session_id, thread_id, key)` 支持范围筛选。按剧情先后读取仍依赖 `runs.seq`。不按 runId 字符串、行更新时间或插件 count 排序。
- 比较现有 JOIN 与新增列方案的查询计划、稀疏分页、记录体积、写入开销和删轮级联。新列是否采用、数据库版本及旧库处理另议。本稿不指定迁移或重置旧库。

## 5. 后续评审范围

| 维度 | 判断 | 事项 |
|---|---|---|
| 数据库 | 待确认 | 两列、联合外键、索引与版本策略 |
| 架构 | 涉及 | 插件负责目录，宿主负责来源授权，Threads 负责存储和归属 |
| 接口 | 涉及 | Settings 入口、分页名、线程参数、是否跨档写删 |
| 依赖 | 不涉及 | 当前方向无需新增第三方库 |
| 安全 | 涉及 | 跨档访问范围、来源绑定、游标、失效目标 |
| 兼容策略 | 待确认 | Frame、SDK、数据库及最低宿主版本随最终接口决定 |

以下为接口确定后可能修改的平台文件，均未实施。无计划删除文件。

```text
SillyRealms/
├── packages/contracts/src/{frame,plugin}.ts                 请求、分页和目标契约
├── packages/sr-sdk/src/{hooks,types,services,index}.ts      Settings 对应能力
├── apps/web/src/host/client/sdk.ts                          调用来源及路由分发
├── apps/server/src/api/routes/{plugins,threads}.ts           授权与目标校验
├── apps/server/src/platform/threads/{index,run-data}.ts      数据读取和分页
├── apps/server/src/platform/threads/store/{schema,run-data}.ts  候选表结构及 SQL
├── apps/server/src/main/migrations.ts                        仅表结构调整获批时复核
└── tests/、docs/runtime/                                    补充权限、恢复测试及公共契约
```

后续只讨论尚未确定的接口、权限和存储取舍。无需重开完整世界卡、原生状态、后台角色目录、上下文历史查询或跨轮并发保护议题。
