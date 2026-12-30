# 状态与记忆 · 公共能力与 SDK 评审

[产品与技术方案](design.md) · [实施清单](tasks.md) · [调研报告](memory-plugin-research.md)

核对基线为 SillyRealms `b2765116`，插件清单 0.4、前端 SDK 0.4.0、Frame 14、世界卡 1.0。本文列出已有能力和拟议扩展，尚未修改平台实现。

**结论**　现有平台可以独立触发原生状态更新、读取卡内角色、提供插件主页和设置页、按指定存档只读本插件 RunData。主要缺口是 JSON 增删操作及其跨端公共实现。平台只处理数据操作和已有授权，插件决定何时提取、角色范围、字段权限与召回。

## 1. 现有公开链路

| 能力 | 代码依据 | 使用边界 |
|---|---|---|
| 世界定义 | [World 契约](../../packages/contracts/src/world.ts)、[世界绑定](../../apps/server/src/platform/session-runtime/bind.ts)、[前端 World](../../packages/sr-sdk/src/world.ts) | `ctx.world` 和会话中的 `useSRWorld()` 提供绑定世界及角色目录。`worldId` 是安装 ID，`id` 是作品 ID。无绑定时不可凭页面参数取得世界定义 |
| 成功事件 | [执行绑定](../../apps/server/src/platform/session-runtime/bind.ts)、[脚本能力](../../apps/server/src/platform/plugin-runtime/capabilities.ts)、[Hook 契约](../../packages/contracts/src/hooks.ts) | 已启用订阅实例可以不在当前预设的插件列表中。完成回调仍有绑定的 world、state、pluginData、runData 和 agent。原生处理不能依赖 dynamicContext 写标记 |
| 参与和临时召回 | [插件运行时](../../docs/runtime/plugins.md)、[动态贡献](../../apps/server/src/platform/agent/context/prepare.ts) | 预设依赖控制实际动态上下文。正式调用可暂存参与标记，受理成功才保留。准备阶段的 PluginData 只读，目录登记放在会话组件或正式完成回调 |
| 自动提取 | [完成回调](../../apps/server/src/platform/session-runtime/run-completed.ts)、[分析请求](../../apps/server/src/platform/session-runtime/analysis.ts) | 每个来源实例本轮最多一次有效 `ctx.agent.complete({instruction})`，共享 60 秒回调时限。复用叙事请求及最终回复，不能要求总能取回完整 N 轮原文 |
| 原生值 | [状态服务](../../apps/server/src/world/state/index.ts)、[run 写入](../../apps/server/src/world/state/run.ts) | `ctx.state` 与 `useSRStateAPI()` 支持 global、session、run。插件只更新 run。读取可指定历史上界，省略 runId 取有效窗口内最新值。写入必须明确 runId、验证线程及 entries。`useSRState` 保持单字段订阅与已有 set 行为 |
| 私有数据 | [脚本端口](../../apps/server/src/platform/plugin-runtime/ports.ts)、[RunData](../../apps/server/src/platform/threads/run-data.ts) | 完成回调 get 默认读本轮，page 查受理前窗口，写入带预期版本。私有命名空间由真实来源确定，不能借此读 World 或其他插件数据 |
| 手动入口 | [RunAPI](../../packages/sr-sdk/src/runs.ts)、[AgentAPI](../../packages/sr-sdk/src/agent.ts)、[StateAPI](../../packages/sr-sdk/src/state.ts) | 当前会话查询轮次和正文，按实际顺序确定 P、T，调用 complete 不产生剧情。命令从组件顶层 Hook 获取服务 |
| 页面入口 | [清单契约](../../packages/contracts/src/plugin-manifest.ts)、[插件开发指南](../../docs/plugin-development.md) | 两个入口均为 components 下的 TSX，清单使用 `pages.home` 和 `pages.settings`。四个业务页面由插件内部导航，不注册额外宿主路由，不使用旧顶层 settings |

[运行时文档](../../docs/runtime/plugins.md)中有一处仍把 `ctx.world` 描述为三个 ID。实际 [脚本类型](../../packages/sr-plugin-sdk/src/runtime.ts)、[完成通知类型](../../packages/contracts/src/hooks.ts)与运行时绑定使用完整 BoundWorld。实施时校正公共文档，并分别验证预设未引用、关闭世界推理能力时的完成回调。

## 2. 主页、设置页与会话权限

| 能力 | 主页与设置页 | 当前会话 |
|---|---|---|
| 页面初始位置 | 主页进入最新记忆，设置页进入配置设置，可在四页之间切换 | 叙事伴随栏、附属区、人物详情、命令 |
| PluginData | 读写本插件条目、配置、关联和目录 | 读写本插件数据，修订与锁定保留在会话内 |
| RunData | `useSRRunAPI({sessionId})` 仅 getData、queryData | `useSRRunAPI()` 有当前存档轮次管理和本来源数据读写 |
| 原生状态、剧情及推理 | 无会话，不提供 State API、剧情历史、跨档推理或重算 | 通过会话 Hook 获取，遵循正常权限 |
| 世界与存档选择 | 从插件目录筛选，不具备平台全量枚举能力 | 用实际绑定的世界和存档登记，避免依赖玩家手输 ID |

- `pages.home` 可固定到导航。插件管理详情进入 `pages.settings`。两个页面只复用同一套视图、校验和数据访问代码，不共享隐含会话。页面导航、预览、保存设置与打开主页都不应触发推理。
- 页面用 `useSRPlugin().pluginData` 读取固定分组目录。选中存档后才挂载指定 sessionId 的查询子组件，以 threadId 和固定发布键分页读取。按[前端读取实现](../../packages/sr-sdk/src/run-data.ts)传入目标，不能在方法参数重复指定 sessionId。切换目标取消旧请求、丢弃旧游标与返回值。
- 「最新记忆」读取最近已发布的有效版本和最近一次回执，两者轮次可能不同。解析引用时逐项验证目标，失效后重新从存续窗口定位。原生更新可显示插件自己的历史回执，不把回执当作当前 World 值。目录不作为数据真相。
- 宿主和服务端继续负责绑定、来源、目标与版本校验，不增加跨档写删或正文访问。不改 run_data 结构、数据库版本或历史窗口。未登记世界的关联入口和全量枚举限制见[设计](design.md)。

## 3. 公共 JSON 操作能力（拟新增）

现有 [World State 路径实现](../../apps/server/src/world/state/paths.ts)用于替换已存在的路径，[字段校验](../../apps/server/src/world/state/schema/definition.ts)包含安全键、深度及数值边界。当前 [Frame 请求](../../packages/contracts/src/frame.ts) 和服务端严格校验 `{path,value}`。仅修改模型提示词无法让新操作通过公开接口。

### 3.1 单一实现，跨端复用

在 Contracts 增加不依赖 Node、React、数据库或 World 业务的纯 TypeScript 模块，通过公共 SDK 入口导出，避免插件引用平台私有源码。以下为建议签名，命名可在实现时统一。

```ts
type JsonOp =
  | { op?: 'set'; path: string; value: Json }
  | { op: 'add'; path: string; value: Json }
  | { op: 'remove'; path: string }

type PathPart = string | number
type OpIssue = { index: number; path: string; code: string; conflictIndex?: number }
type OpResult = { ok: true; value: Json; changed: boolean }
  | { ok: false; issues: readonly OpIssue[] }

declare function parseJsonPath(path: string): readonly PathPart[] | null
declare function applyJsonOps(snapshot: Json, ops: readonly JsonOp[]): OpResult
```

- Contracts 持有操作联合、语法、解析、危险键和冲突检测。解析遵循现有路径，最多 32 段，数组只接受无多余前导零的非负安全整数。拒绝 `__proto__`、`prototype`、`constructor` 及非自有或非法 JSON 成员。拒绝缺失 value、remove 带 value、未知操作及多余属性。
- 纯计算只接收普通 JSON，基于原快照定位，按[设计的操作语义](design.md)构造新值，不原地修改。保留输入索引与冲突对，失败无候选结果。使用可在 QuickJS、浏览器和服务端运行的算法，不依赖 Node 专用深比较或宿主全局对象。
- World 与插件先按字段根解析授权，再让公共模块以受保护字段为单位计算。字段定义决定根是否可写、允许的类型和范围。公共模块不得硬编码 `characters`、名单、预设、模型理由或锁定业务。只有 JSON 数组字段根允许用 add 追加，禁止通过新增属性创建字段根。
- 自动提取和手动计算复用该实现。State 服务始终重新验证请求、目标和终值，不能信任客户端预检。增强记忆只在插件内计算和发布，不转交 State API。`reason` 只进插件回执。
- 运行时脚本从 `@sillyrealms/plugin-sdk`、组件从 `@sillyrealms/sdk` 取得相同的纯函数。按[编译器导入规则](../../packages/sr-ui-compiler/src/allowed.ts)和 CLI 入口实测构建。验证编译后的实际导出，不能只增加类型声明。

### 3.2 State API 的兼容扩展

```ts
await state.update({scope:'run', threadId, runId}, [
  {path:'gold', value:70},
  {op:'add', path:'inventory.shield', value:{name:'木盾', count:1}},
  {op:'remove', path:'inventory.potion'}
])
```

保持 query、update、写入目标和 WriteResult 返回结构。现有 `{path,value}` 继续表示 set，单字段 `useSRState(...).set(value)` 继续可用。以输入顺序返回结果，无需为 add/remove 新开远程方法。

| 场景 | 建议处理 |
|---|---|
| 现有纯 `path + value` 调用 | 保留已有调用与作用域提交语义。模型返回省略 op 的 set 在插件进入 OP 校验时归一化，仍需完成同一快照冲突检查 |
| run 的 OP 批次 | 事务内读取指定目标有效快照，整批预检、计算、校验，成功后一次写入。失败整组回滚，按原顺序报告失败及相关路径。原线程无基准时仍仅允许一次性 set 全部已声明根 |
| global、session | 现有写入逐项提交。建议新增显式 OP 批次按根分组，同根在同一快照一次提交，失败不牵连其他根。纯旧调用保留逐项结果。此为通用 API 的待确认范围，插件自身不向这两个域写入 |
| 状态通知 | 仅对实际变化的根发送最终值，不能把被删除成员的缺失误报为 null。保留线程、轮次定位与订阅重读 |
| 重试 | set 同值保持原语义。追加、删除不具备重放幂等性。用本轮执行登记、提交终值对照和版本发布控制重试，不能在超时后直接重复同一批 OP |

### 3.3 路径与身份边界

[世界卡角色 ID 校验](../../apps/server/src/world/content/validation.ts)接受非空字符串，[状态路径](../../apps/server/src/world/state/schema/definition.ts)对单段有更多限制。例如 `npc.1` 无法原样拼进 `characters.npc.1.status`。

建议只在生成或解析模型路径的角色 ID 位置做可逆转义。一般安全 ID 直接使用，特殊 ID 和保留转义前缀用无歧义的安全段，提供真实 ID 与允许路径对照。按本轮候选表还原，仅允许对应卡内角色，拒绝伪造段和碰撞。关系对象中作为键的目标 ID 同样处理。名单、身份和持久化逻辑值仍为真实 ID。对角色键使用安全字典并逐段检查自有属性，禁止先拼原始路径再解析。此为路径适配，不生成新身份，不放宽公共路径语法。任意自定义 JSON 属性仍遵循普通安全键规则。

### 3.4 并发和恢复边界

当前状态读取返回字段值，无公开快照来源版本或跨来源条件提交。RunData 可用版本控制插件自身发布，无法保证 World 与插件数据同时提交。按原 runId 再验、提交前比对有效值、冲突不覆盖、回执未明先读回。并发外部写入仍可能发生在复核与 State 写入之间。若需要严格跨来源条件写入，应另行评审，首版不增加全局锁或等待后续叙事。

## 4. 影响分析和拟改文件

| 维度 | 判断 | 范围 |
|---|---|---|
| 数据库 | 不涉及 | 复用现有状态、RunData 和 PluginData，无迁移 |
| 架构 | 涉及 | 共享无副作用的操作逻辑，World 保持约束和事务，插件持有业务规则 |
| 接口 | 涉及 | 公共 OP 类型、纯函数、Frame 及服务端请求校验，两端 SDK 导出 |
| 依赖 | 不涉及 | 复用已有工作区依赖和导入入口，不增加第三方库 |
| 安全 | 涉及 | 路径及 JSON 安全、角色 ID 转义、来源和字段权限、历史窗口和受保护范围 |
| 兼容策略 | 涉及 | 保留已有 set 调用与世界卡 1.0。当前 Frame 14 严格校验，扩展需要 Host、Frame、SDK 协同发布，实际版本号另定 |

```text
SillyRealms/
├── packages/contracts/
│   ├── src/json-ops.ts、src/json-ops.test.mjs                 新增，公共纯算法和跨端用例
│   └── package.json、src/world.ts、src/frame.ts               修改，导出、操作类型和请求校验
├── packages/{sr-sdk,sr-plugin-sdk}/src/index.ts                修改，作者可见的函数和类型
├── apps/server/src/world/state/
│   ├── schema/definition.ts、paths.ts、types.ts               修改，复用解析与值校验、错误映射
│   ├── index.ts、run.ts                                      修改，OP 请求、分组和事务发布
│   └── operations.test.ts                                    新增，原生状态兼容与异常测试
├── apps/web/src/frame/sdk-surface.test.ts                      修改，实际导出与页面权限
├── tests/                                                     新增，双端 SDK、脚本与真实 Frame 集成验证
└── docs/{authoring,plugin-development,runtime/world,runtime/plugins}.md、AGENTS.md
                                                               修改，公共接口、版本与长期架构边界
```

没有计划删除文件。页面已是现有清单能力，无须增加清单键、存档目录 API、角色接口或修改核心执行循环。回退时先停用使用新 OP 的插件，再协调回退平台组件。数据仍是合法终值与插件私有记录，无需还原数据库。
