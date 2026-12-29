# 统一能力提供与插件扩展模型

正式设计 · 基于 SillyRealms `a51208ca` · 待实施

本目录是唯一实施依据。世界原生化已合入同一套契约、任务和验收。此次仅交付方案。任何代码变更、数据库重建、发行操作均未执行。

| 阅读目的 | 唯一规则位置 |
| --- | --- |
| 职责、存档、调用和数据根 | 本文 |
| 内部 Provider、一次选择、模板、Context、工具与失败 | [执行契约](capabilities.md) |
| 版本、清单、配置、管理、脚本、SDK 与事件 | [公开契约](contracts.md) |
| 十个完整定义及预期执行结果 | [场景样例](examples.md) |
| 进入舞台、组件装载和资源边界 | [舞台链路](stage.md) |
| 两份原稿的冲突裁决、变化推演和风险 | [评审结论](questions.md) |
| 实现对照、依赖、文件树、删除与联合验收 | [任务清单](tasks.md) |

## 1. 设计结论

每次 run 或 execute 由调用方指定 `agentId`，只解析一份定义。定义中 `useWorld` 控制本次推理的世界能力，`plugins` 是有序的完整插件 ID 列表。标准叙事以 true 和空列表出厂。系统、用户、包内和安装副本遵循同一协议，模型另选。complete 直调和完成 Hook 的受限追加推理不查定义。

**评估结论**　保留同一通用 Agent，选择粒度收敛到 World 整体和插件整体。预设编辑器只提供一个世界开关和插件多选排序。对插件的细分限制由插件管理页统一施加。结果是单份预设无法只取世界变量并关闭世界工具，也无法只取某插件的一个工具。新增可用项会影响已选该包的调用。这个取舍减少了重复配置，具体影响和约束见[评审结论](questions.md)。

当前 [createWorldSource](../../apps/server/src/world-provider/index.ts) 同时读世界、投影 UI、绑定推理、复制状态和挂完成回调。[组合根](../../apps/server/src/main/compose.ts) 先把它登记为插件，再还原实际资源所有者。[预设投影](../../apps/server/src/platform/presets/definition.ts) 从插件目录反推参与者，[绑定](../../apps/server/src/platform/session-runtime/bind.ts)、[定义限制](../../apps/server/src/platform/agent/definition.ts)和[工具选择](../../apps/server/src/platform/agent/tools/select.ts)又各过滤一次。这解释了为何关闭一个来源会同时改变模板、资料、事件和 UI，纯订阅者也可能遗漏。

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
  Z[会话视图] --> J[World UI 与启用的插件 UI]
  J --> Q[Host、Frame 与 SDK]
```

图中平台先收集插件贡献及技能元数据，Skills 独立构造工具候选。实现依赖由 main 注入。Session Runtime 只通过端口获取已选定义、世界能力、插件实例和 UI，禁止它读取世界表或维护第二份插件表。通用 Agent 负责定义执行输入类型，World 和 Plugin Runtime 通过允许的类型入口实现它。Agent 不导入具体提供方。插件安装调用注入的定义校验和批量写入函数，定义库不导入 Plugins。Threads 保留历史事实、窗口、写入凭证和 RunData，不解释资料或组件。新增依赖方向及禁止反例见[任务](tasks.md)。

| 所有者 | 负责的结果 | 明确边界 |
| --- | --- | --- |
| Agent | 一个通用执行循环、上下文构建、预算、模型、工具与记录 | 不解析 agentId，不重选能力，不访问插件表、世界表或舞台 |
| Agent Definitions | 格式、编译校验、库中定义管理与不可变定义读取 | 不根据当前安装情况改写定义，不存模型、插件开关或 Hook 名单 |
| Session Runtime | 固定本次目标、定义及模型，取得窗口、组合能力、发布正式终态与分派任务 | 使用来自插件模块的租约和订阅，不持有插件安装策略 |
| World | 安装、替换、删除、作品协议、存档、资料、资源、worldProvider、视图与源码 | useWorld 只控制推理。无插件登记、组件开关依赖或独立 Agent |
| Plugins | 目录、安装记录、开关、技能来源、包内定义、当前与退役实例、租约、更新、私有数据 | 唯一需要登记和管理的扩展主体是插件 |
| Plugin Runtime | 作为插件实现适配层，负责 QuickJS 签名与端口、pluginProvider、Hook 实现 | 不另立插件表，不把适配器当成来源 |
| Skills | 技能发现、工具目录、按需读文件、受限脚本与修订校验 | 仅产出模型工具，技能归实际插件，无专用 Context |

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
    boolean enabled
    json disabled_capabilities
  }
```

文件实体表示包内目录，不新增文件表。展示、资源、工具和历史共享 providerType 与 providerId。修订、实例与调用句柄单独复验，详见[舞台链路](stage.md)。

- `world_sessions` 保留 session_id 主键、world_id 外键及 state，在新建表语句中一次加入 user_character_id 和 opening_id，均为 TEXT NOT NULL 且检查非空和首尾无空白。绑定建档后不可修改。用户选择的另存副本有独立安装 ID，同版本替换也递增修订。[当前建档](../../apps/server/src/world/sessions/create.ts)写入的 `runtimeConfig.provider` 及从中取数据的 `sessions.providerData` 一起删除。没有真实会话插件配置消费者，不预留 `runtimeConfig.plugins` 空袋。
- `sessions.runtime_config` 保存 agentId、模型引用、思考选项、字体、视图选择和已有偏好。会话投影把 World 绑定只读返回，禁止经配置 Patch 修改。模型配置和密钥仍由原模块管理。
- [现有世界状态](../../apps/server/src/world/state/index.ts)的 global 归 worlds.state，session 归 world_sessions.state。保留定义约束、初始化、查询、路径更新、逐项结果和提交后通知。两者只在作者模板引用时参与求值。不得自动产生状态消息。新卡不接受 `data.state.run`。移除旧世界轮次分支，不创建状态插件任务。通用 RunData、PluginData、Hook、追加推理和媒体调用照常工作。
- `agent_definitions` 保留表、主键、source、revision、时间与索引。document 保存新定义除 id 外的字段。移除 JSON 内按插件例外计算的投影。来源为包内时直接读取预检过的文件定义，不建第二张定义表。
- `plugins.enabled` 新基线默认 0，去掉强制 builtin 常开的 CHECK，保留删除标记及内置卸载保护。安装写入与数据库默认一致。新增 `disabled_capabilities TEXT NOT NULL DEFAULT '[]'`，约束合法 JSON 数组，成员按[开关契约](contracts.md#management)。保留 plugin_data 与安装来源，清除更新检查缓存。plugins.source、agent_definitions.source 仅表达安装渠道或定义出处，与 ProviderRef 无关。
- 完整建表输入由 [bootstrap](../../apps/server/src/main/bootstrap.ts) 沿用原模块入口收集。调整 sessions 的 JSON CHECK 和读取 schema，世界关联保留主外键及按 world_id 的索引。现有 Context role 和工具 JSON 记录[新身份](capabilities.md#identity)，沿用范围索引。无新增能力、Provider、授权或状态表。

## 3. 从首次打开到一次正式运行

### 3.1 工作区、安装与会话

1. 校验发行资源与标准叙事模板。空根在锁内建库、创建初装待办并初始化服务，恢复中断任务。首次预装行动建议只安装，等用户启用。重启按已保存开关恢复实例。main 直接连接 World 的读取和能力端口。零插件、全停用均能建档运行。
2. 导入世界时由 World 校验卡片版本、角色与开局、资料加载、资源 URI、组件引用及既有两种状态定义。安装创建 global 初值。展示介绍页只用安装数据。存在新格式存档时，替换须重新校验关联角色、开局及其准入关系，沿用 global/session 结构兼容检查。拒绝破坏有效存档的替换。
3. `POST /api/v1/world-sessions` 接收 worldId、expectedRevision、userCharacterId、openingId、可选标题和通用运行选择。服务端确认目标和修订，校验角色可选、开局存在且允许该角色。选定库中定义或默认定义，模型可暂未选。开局按现有姓名占位符替换，空正文拒绝。
4. 一个同步事务创建 Sessions、唯一世界绑定和 session 初值、main Thread、开局 Run 与 assistant Entry。开局仍是正式历史的起点，不调用模型、不分派完成 Hook、不写世界专用 RunData。失败整笔回滚。提交后才发布 session.created 和返回 sessionId。
5. 进入已有存档时以 sessionId 解析绑定，读取标题、主线末端、活动任务和有效定义。缺定义可读档及改选，不私换配置。明确 enter 时才允许在仍未选模型的条件下补入默认值。重进不重复建档。舞台走[独立视图流程](stage.md)，无 UI 的服务端调用也能工作。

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
