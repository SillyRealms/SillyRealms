# 统一能力提供与插件扩展模型

正式设计 · 对照基线 SillyRealms `b0bbe15d` · 实施与验证记录见[任务清单](tasks.md)

本目录是唯一实施依据。世界原生化已合入同一套契约、任务和验收。历史职责对照以改造前的基线为准，链接指向新实现。验收使用独立数据根。

| 阅读目的 | 唯一规则位置 |
| --- | --- |
| 职责、存档、调用和数据根 | 本文 |
| 内部 Provider、一次选择、模板、Context、工具与失败 | [执行契约](capabilities.md) |
| 版本、清单、配置、管理、脚本、SDK 与事件 | [公开契约](contracts.md) |
| 十个定义、开局与偏好演算、HTTP 配套样例 | [场景样例](examples.md) |
| 进入舞台、组件装载和资源边界 | [舞台链路](stage.md) |
| 现行决策与边界、变化推演和风险 | [评审结论](questions.md) |
| 实现对照、依赖、文件树、删除与联合验收 | [任务清单](tasks.md) |

## 1. 设计结论

每次 run 或 execute 由调用方指定 `agentId`，只解析一份定义。定义中 `useWorld` 控制本次推理的世界能力，`plugins` 是有序的完整插件 ID 列表。标准叙事以 true 和空列表出厂。系统、用户、包内和安装副本遵循同一协议，模型另选。complete 直调和完成 Hook 的受限追加推理不查定义。

**评估结论**　保留同一通用 Agent，选择粒度收敛到 World 整体和插件整体。预设编辑器只提供一个世界开关和插件多选排序。对插件的细分限制由插件管理页统一施加。结果是单份预设无法只取世界变量并关闭世界工具，也无法只取某插件的一个工具。新增可用项会影响已选该包的调用。这个取舍减少了重复配置，具体影响和约束见[评审结论](questions.md)。

原有 createWorldSource（现为 [createWorldProvider](../../apps/server/src/world/capabilities/index.ts)）同时读世界、投影 UI、绑定推理、复制状态和挂完成回调。[组合根](../../apps/server/src/main/compose.ts) 原先把它登记为插件，再还原实际资源所有者。[预设投影](../../apps/server/src/platform/agent-definitions/definition.ts) 从插件目录反推参与者，[绑定](../../apps/server/src/platform/session-runtime/bind.ts)、[定义限制](../../apps/server/src/platform/agent/definition.ts)和[工具选择](../../apps/server/src/platform/agent/tools/select.ts)又各过滤一次。这解释了为何关闭一个来源会同时改变模板、资料、事件和 UI，纯订阅者也可能遗漏。

World 负责作品和存档，Plugins 独立登记扩展。内部提供函数负责交付能力，业务数据以 [ProviderRef](capabilities.md#identity) 标明实际世界安装或插件。无新的安装身份、注册表、配置页、作者声明或生命周期。

### 模块责任及依赖

```mermaid
flowchart TB
  U[用户预设] --> D[统一 Agent Definition]
  N[系统预设] --> D
  F[包内定义] --> D
  H[调用方提供 agentId] --> R[Session Runtime]
  R -->|读取一次| D
  R --> S[Sessions 与 Threads]
  R --> B[调用准备]
  B -->|useWorld 开启| W[World 的 worldProvider]
  B -->|有序插件依赖| P[Plugins 的 pluginProvider]
  W --> V[变量、动态回调、工具]
  P --> V
  P --> K[可用技能目录]
  K -->|平台按需工具| V
  V --> A[通用 Agent Runtime]
  A --> T[同一推理与工具循环]
  T --> X[run 写入正式历史]
  T --> Y[execute 临时结果]
  R -->|独立订阅| L[插件 Hook]
  Z[会话详情和展示] --> Q[Host 合并有效舞台]
  J[World UI 与启用的插件 UI] --> Q
  S -->|目标 Thread 首屏| Q
  Q --> G[Frame 与 SDK]
```

图中平台先收集插件贡献及技能元数据，Skills 独立构造工具候选。实现依赖由 main 注入。Session Runtime 只通过端口获取已选定义、世界能力、插件实例和 UI，禁止它读取世界表或维护第二份插件表。通用 Agent 负责定义执行输入类型，World 和 Plugin Runtime 通过允许的类型入口实现它。Agent 不导入具体提供方。插件安装调用注入的定义校验和批量写入函数，定义库不导入 Plugins。Threads 保留历史事实、窗口、写入凭证和 RunData，不解释资料或组件。新增依赖方向及禁止反例见[任务](tasks.md)。

| 所有者 | 负责的结果 | 明确边界 |
| --- | --- | --- |
| Agent | 一个通用执行循环、上下文构建、预算、模型、工具与记录 | 不解析 agentId，不重选能力，不访问插件表、世界表或舞台 |
| Agent Definitions | 格式、编译校验、库中定义管理与不可变定义读取 | 不根据当前安装情况改写定义，不存模型、插件开关或 Hook 名单 |
| Session Runtime | 固定本次目标、定义及模型，取得窗口、组合能力、发布正式终态与分派任务 | 使用来自插件模块的租约和订阅，不持有插件安装策略 |
| Sessions / Threads | 前者持有标题、选择与偏好，后者持有目标线程、轮次、活动状态、消息与 RunData | 会话查询不选定 Thread，线程查询不加载配置或舞台 |
| World | 安装、替换、删除、作品协议、存档、资料、资源、worldProvider、状态、视图与源码 | useWorld 只控制推理。无插件登记、组件开关依赖或独立 Agent |
| Plugins | 目录、安装记录、开关、技能来源、包内定义、当前与退役实例、租约、更新、私有数据 | 唯一需要登记和管理的扩展主体是插件 |
| Plugin Runtime | 作为插件实现适配层，负责 QuickJS 签名与端口、pluginProvider、Hook 实现 | 不另立插件表，不把适配器当成来源 |
| Skills | 技能发现、工具目录、按需读文件、受限脚本与修订校验 | 仅产出模型工具，技能归实际插件，无专用 Context |

### 最终模块边界

| 入口 | 调用与依赖 |
| --- | --- |
| `world/sessions/` | 从 World Store 取得唯一绑定，调用 Sessions 与 Threads 公开操作，组合开局事务与替换检查。由这里将开局值写入实际开局轮 |
| `world/state/` | 纯定义、覆盖校验、初值与已存值校验，另保留通过 World Store 实现的 global/session 路径读写。纯定义文件不依赖存储、内容解析或执行任务 |
| `world/read/` | 分开读取展示、UI 声明、样式、组件文件和推理所需列，交付前复验安装修订。World Store 持有 SQL，Content 持有卡片结构与文件校验 |
| `world/capabilities/` | worldProvider 组合变量、匹配与动态贡献、条件资料工具。仅使用只读投影、当前窗口的受限读取和 Agent 类型，不执行建档或写状态 |
| `main/compose.ts` | 直接注入 World 的绑定、读取与能力函数。向调用准备层接入插件模块的实际实例、脚本适配器及技能工具。分别给身份验证、资产、展示和观测提供真实来源。删除整个 `world-provider/`，无转发入口 |

**插件交付只剩普通安装。** 当前 [组合根](../../apps/server/src/main/compose.ts) 注入 native，另有 [资源入口](../../apps/server/src/main/initialize-resources.ts) 将索引 plugins 变成 packages。两条路径及各自的发布、启动恢复和重载逻辑全部删除。普通插件模块仍校验已安装包并恢复其中已启用项，停用项只保留管理元数据。预装待办仅在新工作区调用同一安装器，读取已锁定的 GitHub 原件。保留待办完成、冲突检查及删除标记，不借启动或应用升级修复用户卸载。`builtin` 仍可描述平台技能工具、主题、模板等非插件概念。见[安装契约](contracts.md#management)。

## 2. 存档、资源和配置的唯一事实

```mermaid
erDiagram
  WORLDS ||--o{ WORLD_SESSIONS : owns
  SESSIONS ||--o| WORLD_SESSIONS : binds
  SESSIONS ||--|{ THREADS : contains
  THREADS ||--o{ RUNS : orders
  RUNS ||--o{ ENTRIES : records
  RUNS ||--o{ RUN_DATA : scopes
  WORLDS ||--o{ WORLD_FILES : owns
  PLUGINS ||--o{ PLUGIN_FILES : owns
  WORLDS {
    string id PK
    int revision
    json state
  }
  WORLD_SESSIONS {
    string session_id PK
    string world_id FK
    string user_character_id
    string opening_id
    json state
  }
  SESSIONS {
    string id PK
    json runtime_config
  }
  PLUGINS {
    string id PK
    string source
    boolean enabled
    json disabled_capabilities
  }
```

文件实体表示包内目录，不新增文件表。展示、资源、工具和历史共享 providerType 与 providerId。修订、实例与调用句柄单独复验，详见[舞台链路](stage.md)。

- `world_sessions` 保留 session_id 主键、world_id 外键及 state，在新建表语句中一次加入 user_character_id 和 opening_id，均为 TEXT NOT NULL 且检查非空和首尾无空白。绑定建档后不可修改。用户选择的另存副本有独立安装 ID，同版本替换也递增修订。[当前建档](../../apps/server/src/world/sessions/create.ts)写入的 `runtimeConfig.provider` 及从中取数据的 `sessions.providerData` 一起删除。没有真实会话插件配置消费者，不预留 `runtimeConfig.plugins` 空袋。
- `sessions.runtime_config` 是[Host 配置](contracts.md#session-api)唯一记录。完整写入默认值，移除 provider，三个偏好布尔值和三个 UI 数组按新形状严格校验。保留 model_ref 生成列、外键及既有索引。世界三项绑定只读，模型配置和密钥仍由原模块管理。
- `worlds.state_definition_json` 保存三域定义，`openings_json` 保存各开局覆盖声明。global、session 的实际值分属 worlds.state、world_sessions.state。开局 run 只写既有 run_data，唯一键 (run_id,namespace,key)，外键随轮次级联。无状态列副本、最新指针或历史查看接口。
- `agent_definitions` 保留表、主键、source、revision、时间与索引。document 保存新定义除 id 外的字段。移除 JSON 内按插件例外计算的投影。来源为包内时直接读取预检过的文件定义，不建第二张定义表。
- `plugins.source TEXT NOT NULL CHECK(source IN ('local','github'))`，`enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))`，`deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1) AND (deleted=0 OR enabled=0))`。软删除不再过滤来源。新增 `disabled_capabilities TEXT NOT NULL DEFAULT '[]'`，约束合法 JSON 数组，成员按[开关契约](contracts.md#management)。保留 plugin_data 和可信安装信息，清除更新检查缓存。安装渠道与定义出处均不充当 ProviderRef。
- 完整建表输入由 [bootstrap](../../apps/server/src/main/bootstrap.ts) 沿用原模块入口收集。调整 sessions 的 JSON CHECK 和读取 schema，世界关联保留主外键及按 world_id 的索引。现有 Context role 和工具 JSON 记录[新身份](capabilities.md#identity)，沿用范围索引。无新增能力、Provider、授权或状态表。

<a id="opening"></a>
### 三种状态的创建和读取

| 作用域 | 唯一初始化点 | 后续行为 |
| --- | --- | --- |
| global | 安装新世界时由 Library 写 worlds.state | 沿用当前 global 查询、逐路径写和有效变更通知 |
| session | World 建档时写 world_sessions.state | 沿用当前 session 查询、逐路径写和有效变更通知 |
| run | World 建档事务中以 Threads.seed 返回的开局 runId 写通用 RunData | 只按[变量依赖](capabilities.md#run-read)读取当前 Thread 最近实际保存的值。没有逐轮动作 |

[当前创建](../../apps/server/src/world/sessions/create.ts)保留外层事务与开局初值写入。[原轮次服务的留存部分](../../apps/server/src/world/sessions/create.ts)把这一步和继承、路径编辑、专用通知绑在了一起。保留前者，在 `world/state/` 用[世界卡契约](contracts.md#opening-schema)校验定义和覆盖并构造独立值。`world/sessions/` 只在有 run 字段时调用 `threads.runData({sessionId,threadId:'main'},position.runId,'world').set('state',{values},0)`。0 是现有 RunData 的首次写入条件，冲突导致整笔回滚。这个内部命名空间沿用现值，由 World 固定。它与组件私有 `world/<安装ID>` 和插件私有 `plugin/<完整ID>` 不相通，公开请求不得指定 namespace。额外 Thread 的创建不播种。

`world.state.run` 提供最近保存值的按需视图。后续轮未写不会生成新行，平台不保证逐轮一致、不结算、不自动生成 Context 或事件、不提供指定轮查看及写入 SDK。通用 RunData、PluginData、Hook 和追加推理保留，未来插件的状态策略及如何发布新世界值留待独立设计。

## 3. 从首次打开到一次正式运行

### 3.1 工作区、安装与会话

1. 校验发行资源与标准叙事模板。空根在锁内建库、创建初装待办并初始化服务，恢复中断任务。首次预装行动建议只安装，等用户启用。重启按已保存开关恢复实例。main 直接连接 World 的读取和能力端口。零插件、全停用均能建档运行。
2. 导入世界时由 World 校验卡片版本、角色与开局、资料加载、资源 URI、组件引用及三域定义和每个开局覆盖。安装创建 global 初值。展示介绍页只用安装数据。存在新格式存档时，替换须重新校验关联角色、开局及其准入关系，沿用 [replacement](../../apps/server/src/world/sessions/replacement.ts) 对 global 以及有关联时对 session、run 的字段集合、类型一致和数值边界不得收紧检查。默认值及开局覆盖变化仅影响新建初值，替换不重算已有值。
3. `POST /api/v1/world-sessions` 接收 worldId、expectedRevision、userCharacterId、openingId、可选标题和通用运行选择。服务端确认目标和修订，校验角色可选、开局存在且允许该角色。选定库中定义或默认定义，模型可暂未选。开局按现有姓名占位符替换，空正文拒绝。
4. 一个同步事务创建 Sessions、唯一世界绑定和 session 初值、main Thread、开局 Run 与 assistant Entry。开局仍是正式历史的起点，不调用模型、不分派完成 Hook、按[开局规则](#opening)写入非空 run 初值。沿用[同一连接的嵌套 SAVEPOINT](../../apps/server/src/infra/sqlite/transaction.ts)，内部步骤不得自行提交，失败整笔回滚。通过最外层 committed 回调发布 session.created，成功才返回 sessionId。
5. Host 先订阅，再并行读取会话详情、UI 目录和目标 Thread 首屏。仅进入且未选模型时由 Host 提交条件 PATCH。缺定义可读档及改选。主叙事页面选择 main，服务端通用会话详情不取线程。合并有效舞台、恢复历史、排队事件及按需挂载见[舞台流程](stage.md#enter-flow)。读档、补模型、换预设、页面刷新均不重建状态。

### 3.2 正式调用时序

主线输入框捕获有效选择、Thread 与输入。选择无效时禁止发送或执行删尾重试。服务端只接受请求中的 ID。当前 [submission](../../apps/web/src/frame/submission.ts) 省略 ID，[history](../../apps/web/src/frame/history.ts) 使用页面选择补画首条消息。改为传入显式 ID，run.created 携带真实受理 ID，避免切换预设、其他组件发起或重连时显示错误。

```mermaid
sequenceDiagram
  participant H as Host 或 SDK
  participant R as Session Runtime
  participant P as Plugins
  participant T as Threads
  participant B as 调用准备
  participant A as 通用 Agent
  participant M as 模型
  H->>R: run 输入、目标和必填 agentId
  R->>R: 严格校验并解析一次定义与独立模型选择
  R->>P: 取得本次适用的订阅和实例引用
  R->>T: 获取写入凭证与固定历史窗口
  R--)P: UserPromptSubmit
  R->>B: 目标、定义、窗口、输入、取消信号
  opt useWorld 已开启
    B->>T: 同一窗口取得命中材料的已注入键和成功引用
    B->>B: World 排除重复材料并取剩余正文
  end
  B->>B: 合并指令及可达正文的变量依赖
  B->>P: 核对显式依赖和开关，复用已取实例
  opt 开启世界且可达依赖包含 run 状态
    B->>T: 从同一 Thread 的历史上界内只读最近保存值
  end
  B->>B: 固定模型信息，绑定世界、插件和技能工具
  B-->>R: 有序能力和释放句柄
  R->>A: 已绑定能力、记录器和模型端口
  A->>A: prepare，admit 内去重和准入
  A->>R: record.accept
  R->>T: 原子写 Run、获准草稿、持久 Context 和用户输入
  T-->>R: 受理回执
  R--)P: RunAccepted
  R-->>H: run.created 和 accepted
  R--)P: 用户 MessageCommitted
  A->>A: 最终工具声明与预算对象
  loop 初次推理及工具续调
    A->>A: assemble，必要时压缩
    A->>M: 消息与本次工具
    M-->>A: 流式输出与用量
    A->>T: 经记录器保存消息和用量
    A-->>H: 经 Runtime 推送进度
    opt 工具批次
      A->>A: 按调用表执行
      A->>T: 经记录器按原顺序保存工具结果
    end
  end
  A->>R: settle
  R->>T: 终态、用量和会话活动时间
  R->>T: 释放写入凭证
  R--)P: Stop
  R-->>H: 平台完成或停止事件
  opt 正式成功且存在订阅
    R--)P: run.completed 持有原实例后台租约
  end
  R->>P: 释放调用租约
```

发起正式调用时先解析定义、确定模型选择并固定有效订阅。取得写凭证后保留 UserPromptSubmit 的投递点。此后在同一历史窗口中完成材料筛选、依赖核对和能力绑定。包内定义与能力、订阅共用实例租约，finally 覆盖所有失败路径。工具声明只使用已选候选，受理前不执行模型工具。

[perform](../../apps/server/src/platform/agent/execute.ts) 的实序是 prepare → admit → accept → select → budget → drive → settle。沿用这条路径。前置核对的是定义、引用、目录及本次可执行实现。受理后 select 只把已定候选落实为模型调用表。不得把完整预算、模型调用、摘要或用户脚本移入 accept。具体失败、工具预算和历史边界见[执行契约](capabilities.md#failures)。

受理前复验访问权、取消信号、本次实际使用的世界修订和固定窗口。模型、工具和回调不得在事务内执行。受理前断开则取消，受理后观察断开不终止任务。主动停止须匹配 sessionId、threadId 和 runId，第一次成功触发 Interrupt。存储失败继续上抛，终态写入失败不能伪造成功、Stop 或完成通知。恢复仅收束中断记录，不重放模型和 Hook。

### 3.3 其他入口

| 入口 | 目标、读取和副作用 |
| --- | --- |
| 其他 Thread 的 run | 使用本会话绑定和该 Thread 的窗口、写凭证、历史与用量。主线没有另一套能力算法 |
| 有会话 execute | 指定 agentId，固定只读窗口，走同一准备及推理，允许内存压缩、适用步骤事件。无正式 Run、正式记录、持久压缩、Thread 用量写入或完成事件 |
| 无会话 execute | 显式定义和模型，无 Thread 与会话事件。useWorld=false 且 plugins 为空的纯指令定义可运行，包括已启用包内纯定义。要求世界或有效会话能力而无目标时在受理前失败 |
| complete | 字面消息直调，保留模型选择、超时和生成选项，不读定义、历史及扩展 |
| 删尾、重新生成 | 保留 Threads 的空闲、开局及尾轮检查，原子删除和提交后通知。重新生成按点击时有效选择显式发起新 run，重读窗口，使用新轮 ID。删除与生成仍为两次操作，后者失败不自动恢复已删除内容 |
| 替换、删档与退出 | 文件交付复验修订。已受理调用使用已固定资料。删档按关联及现有占用约束清理并关闭会话连接。关服取消执行并等待回调、脚本和租约退出 |

## 4. 开发重建与交付

[版本唯一表](contracts.md#versions)同时约束建表、清单、生成器和校验器。直接切换到完整新版结构，拒绝旧库、异构同版本和旧包。无迁移、双写、旧字段转换、兼容路由、旧 ID 识别或版本降级。

- [application](../../apps/server/src/infra/sqlite/application.ts) 持有 `.sr-v3.pid` 锁，校验 application_id 与 user_version。当前同版只检查完整性和必要表名，无法排除同名旧列布局。复用 [migrate.ts 的 layout](../../apps/server/src/infra/sqlite/migrate.ts) 与同一组 DDL 在内存构建的预期布局比较。现有 layout 比较列、外键、索引、表标志与非表对象，但没有比较表 SQL。补充对同一建表输入产生的 sqlite_schema 表 SQL 的比对，覆盖只改 CHECK 的异构布局，不能仅检查列名。复用同版打开及中断建库验证，失败在服务初始化前退出，不运行升级步骤。
- [prepareWorkspace](../../apps/server/src/platform/initialization/index.ts) 仅在干净目录或合法 `.sr-creating` 中恢复初装。先写待办，再建库和校验，发布 application.sqlite 与 initialization.json。只删 SQLite 而留下记录、themes、worlds、plugins、上传目录或旁文件，会触发 FOREIGN_DATA_ROOT 或产生不完整现场。已有库丢失或损坏记录时 worklist 禁用自动预装，不能靠删记录补装。
- **开发重建步骤**　停止占用该根的所有宿主，确认绝对路径和进程退出，保留完整原根。首选指向全新空目录。若必须使用原路径，将旧根整体移到隔离位置再建空目录。仅在完全可丢弃、没有其他内容的开发根才可单独移除 SQLite 实例。不要手工拼接旧待办、旧包目录、日志或旁文件，不在应用启动中增加自动删除。按 [openWorkspace](../../apps/server/src/main/initialize-resources.ts) 从匹配的本地 bootstrap 初始化，核对新库身份、待办完成与重启不重复安装。
- 恢复时停止新程序，用原程序、原资源及完整旧根副本独立打开。新数据不回写旧根。发行端必须核验独立发布的默认预装件、作品、模板与授权。插件安装不新增异常中断下文件和数据库跨介质原子承诺。

| 影响项 | 判断 | 交付边界 |
| --- | --- | --- |
| 数据库 | 涉及 | 单一新基线，存档、会话 JSON、定义文档、插件偏好和历史身份 |
| 架构 | 涉及 | 通用 Agent、两种内部提供实现、插件唯一登记、视图独立 |
| 接口 | 涉及 | 定义、模板、插件、会话、SDK、组件、事件、诊断与历史 |
| 依赖 | 涉及 | 调整工作区模块边和类型导出，不新增第三方依赖或相邻仓库依赖 |
| 安全 | 涉及 | 原有沙箱、绑定、实例和私有存储隔离，无新增世界访问等级 |
| 兼容策略 | 涉及 | 仅新格式，完整原根恢复，禁止自动清库 |
