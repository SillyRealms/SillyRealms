# 世界会话与 World Agent 原生化

独立设计稿 · 基于 SillyRealms `8b30f4ac` · 未实施 · [实施清单与验收](tasks.md)

## 1. 结论与范围

**可以完整删除世界引擎插件。** 作品由 World 安装，玩家通过存档进入世界，主叙事由 World Agent 组织。世界卡不登记到 Plugins。停用全部插件仍能建档、挂载卡片、加载资料、对话、读写状态、删轮与重新生成。AI 自动结算、手动修正命令和通用状态面板可独立安装和移除。

最小验收场景是一个没有任何插件登记的工作区。安装一张有玩家角色、开局、关键词、按需资料、状态和自带账本的卡，能运行完整主线。再安装一个普通结算插件，新增的唯一行为是它获准执行的结算与展示。卸载后保留作品、账本和已写入的状态。没有结算插件时，叙事本身不会自动改变余额。

只依据当前代码和本稿实施。其他方案不构成前置条件。明确切断历史协议和历史数据，使用独立的新数据根。保留现有插件的安装、QuickJS、预设投影、技能、Hook 与租约机制，仅改动本次所需的接口。不借此改造插件全部生命周期、模型提供商、Agent 配置归属或历史压缩算法。

| 项目 | 判断 | 决策 |
| --- | --- | --- |
| 数据库 | 涉及 | 新基线，存档持有完整世界绑定，状态全量版本化，Run 复用 RunData |
| 架构 | 涉及 | 删除 world-provider 及其登记，拆出世界叙事、世界视图和独立结算 |
| 接口 | 涉及 | 会话、预设、资源、事件、状态、模板、SDK、Frame 和 Hook 同步切换 |
| 依赖 | 涉及 | 调整模块依赖和公开子路径，不增加第三方库或跨仓构建依赖 |
| 安全 | 涉及 | 服务端认定来源，权限按会话、目标、实例、修订和生命周期收窄 |
| 兼容 | 涉及 | 不迁移、不双读、不保留旧字段、旧路由、旧 ID 映射或降级分支 |

### 现状与删除依据

| 当前证据 | 问题 | 本稿决策 |
| --- | --- | --- |
| [建档](../../apps/server/src/world/sessions/create.ts)和[存档表](../../apps/server/src/world/store/schema.ts) | worldId 重复，角色和开局寄存在插件配置 | world_sessions 独占三项绑定 |
| [组合根](../../apps/server/src/main/compose.ts) | 引擎登记、组件身份、世界资源版本互相依赖 | 会话直接定位世界，插件表只定位插件 |
| [世界来源](../../apps/server/src/world-provider/index.ts) | 一个 bind 同时控制关键词、状态复制、注入和完成回调 | 正式轮次起点、提示词选择、完成插件分别决定 |
| [状态接口](../../apps/server/src/world/sessions/run-state.ts)和[底层写入](../../apps/server/src/platform/threads/store/run-data.ts) | 平台懂路径补丁，底层 set 每次都递增版本 | World 只校验和存取整份值，等值在写入前短路 |
| [组件桥](../../packages/contracts/src/frame.ts)与[资源契约](../../packages/contracts/src/assets.ts) | 目录身份、所有者和资源选择器三套表达 | 资源只用 source 和 sourceId，凭证另管 |
| [迟到结算用例](../../tests/world-run-state.test.ts#L289) | 后轮可能已经读到旧值 | 明确允许，不增加等待、重放或跨轮传播 |

## 2. 职责与调用方向

```mermaid
flowchart TB
  H[Host] --> S[会话入口]
  S --> C[World 存档]
  C --> DB[Sessions 与 Threads]
  S --> V[会话视图]
  V --> W[World 读取与资源]
  V --> P[Plugins]
  V --> F[Frame 与 SDK]
  S --> R[Session Runtime]
  R -->|本次调用准备| A[World Agent]
  A --> W
  A --> D[World State]
  R -->|获取插件实例| P
  R -->|已绑定变量、上下文和工具| E[Agent Runtime]
  E --> M[模型与工具循环]
  R --> DB
  R -->|完成后异步通知| J[已订阅的插件]
  J -->|受限的整份读写| D
  F -->|经 Host 授权| D
  D --> DB
```

上图是调用关系。源码通过 main 组合根注入，底层包不反向导入 World。

- **World** 拥有安装、卡片校验、内容与资源、玩家绑定、状态定义、存档与状态 CRUD。World State 不监听事件、不推理、不理解更新规则、不挑选继承策略。
- **World Agent** 是世界叙事的业务函数，按本次会话准备变量、上下文、工具、主线起点和所需只读信息。直接复用同一个 Agent 执行循环。没有安装 ID、插件清单、注册表条目、全局实例、插件配置页或独立任务队列。
- **Session Runtime** 负责会话授权、模型与预设选择、Thread 写入凭证、调用准备、受理、结束与通知。它只调用组合根传入的准备函数。World Agent 不获取插件列表，不调度插件。
- **Agent Runtime** 负责模板、预算、有效历史、压缩、模型与工具执行、记录。保留已有通用的能力函数结构。插件继续按自身机制绑定。世界能力直接作为调用输入传入，不通过 `reg.acquire`、`prepareRegistration` 或虚构的插件 ID。
- **World UI** 与插件各自提供声明及文件，平台合并展示顺序，复用一套 Stage、编译器和 Frame。UI 请求不执行推理准备，推理不加载组件。
- **Plugins** 管理真正的扩展。自动结算的提示、模型调用、解析、玩法规则、手动修正和面板留在插件仓库。平台完全不识别它的 ID。

### 组合接口

由 main 将 World 的只读视图、组件解析、资源解析、调用准备、受限状态端口分别传给现有消费者。无需引入通用业务注册框架。

1. 会话视图按 sessionId 直接读取 World 的会话投影和可选 UI。即使 UI 为空或样式失败，世界投影仍可用。
2. 取得历史窗口后，Session Runtime 调用一次 `prepareCall`。输入包括不可变目标、模式、已解析的选择、固定历史上界及取消信号。返回本次模板数据和材料、上下文函数、只读工具候选、可选受理写入数据、复验函数。需要授权的完成回调另获一个按原轮构造端口的闭包，不能把写能力放入模型 Scope。
3. 通用执行层接收已经排好顺序的能力和来源键。模板根、工具名称与材料引用由准备方给出。World Agent 无登录、加载、卸载、Hook 等伪插件接口。受理时只提交宿主准备好的 JSON 数据，事务内不执行扩展代码。

## 3. 绑定、数据与身份

### 唯一的会话绑定

| 数据 | 权威记录 | 约束 |
| --- | --- | --- |
| 世界安装 | worlds.id、revision | sourceId 使用本机安装 ID。另存是新 ID，同版本替换也更新修订 |
| 会话世界 | world_sessions(session_id, world_id, user_character_id, opening_id) | session_id 为主键。建档后绑定不可改，换世界需新建存档 |
| 通用选择 | sessions.runtime_config | agentId、apiModelConfigId、thinkingLevel、fontSize、UI 选择等。删除 provider 字段及 SQL CHECK、providerData 和 Patch 保留逻辑 |
| 全局与本档状态 | worlds.state、world_sessions.state | 各一份完整 JSON，分别加 state_version，独立于作品修订 |
| 轮次状态 | run_data(run_id, namespace, key) | 主线专用 `world / state`，复用 version 与删除级联 |
| 私有数据 | 独立 RunData 命名空间、PluginData | 如 `plugin/<pluginId>`、`world/<安装ID>`，由服务端生成，不能指向共享状态 |

会话 API 返回独立只读投影 `world: {id, revision, userCharacterId, openingId, name, …}`。角色、资源展示字段按需获取，不下发整张卡或隐藏正文。SDK 用 `useSRWorld()` 读取当前作品，介绍页没有存档时不提供玩家、开局或会话写权限。禁止从运行配置、目录第一个条目或当前页面猜测世界。普通会话配置更新不能写世界绑定。

### 资源归属仅用两个字段

```ts
type SourceRef =
  | { source: 'world',  sourceId: string }  // 本机世界安装 ID
  | { source: 'plugin', sourceId: string }  // 完整插件 ID

type ComponentRef = SourceRef & { id: string }
type AssetRef = SourceRef & { uri: string }
```

| 对象 | source | sourceId | 组件 id |
| --- | --- | --- | --- |
| 世界卡账本 | world | inn-local | Ledger |
| 结算插件面板 | plugin | demo/settlement | Ledger |
| 普通插件同名面板 | plugin | demo/notes | Ledger |

- 目录改用带来源的条目数组。组件、插槽、命令、消息规则及用户选择用结构化元组 `[source, sourceId, id]` 定位，局部状态在会话内按同一来源加 key 隔离。避免字符串拼接冲突。目录自身不再保留 providerId、ownerKind、ownerId。Frame 的 scope 仅是活跃调用句柄。
- 资源 SDK 请求省略目标时读绑定包，显式目标必须同时给出两个字段。废除旧 `source: '作者/插件'` 的重载。跨包只读当前世界或已启用插件公开的可读资产，读取权不产生写权。上传和私有存储仅允许调用方自己的命名空间。组件源码与普通资源分开。
- Host 保管凭证。服务端根据 sessionId、已校验声明、组件 ID、来源与当前修订签发及复验。客户端可指定查询目标，不能自报调用身份。世界按安装和修订校验，插件按启用实例和包版本校验。同版本重装也使旧凭证失效。缓存和异步交付另外核对修订、会话和存活实例。
- 资源归属与通知发布者分开。会话事件外层使用 `{source:'platform',event,data}` 或 `{source:'plugin',sourceId,event,data}`。宿主生成的媒体通知为平台事件，`data` 内带发起组件的 SourceRef 和 componentId。插件只能发布自己的通知。只有平台事件能推进运行状态和触发权威刷新。模型连接中的 provider 仍是模型供应商。
- 模板中的世界对象、工具名、Agent ID 均不承担资源授权。世界资料历史记录使用服务端确定的来源和材料键。Context 需要字符串 role 时对来源元组作统一可逆编码，读取、观测、有效历史去重和工具引用同用该编码，避免把世界 ID 当插件 ID 查询名称。

## 4. 完整会话生命周期

### 4.1 启动与建档

启动时打开新库、恢复未结束的正式任务、初始化 World 库和资源，装配 World Agent 及视图函数，启动普通插件。空插件集合合法。无需等待任何插件提供世界引擎。工作区必须有可用的标准叙事预设。

```mermaid
sequenceDiagram
  actor U as 玩家
  participant H as Host
  participant W as World 存档
  participant S as Sessions
  participant T as Threads
  participant D as World State
  U->>H: 选择安装、角色、开局与预设
  H->>W: POST /world-sessions
  rect rgb(235,244,250)
    W->>W: 校验当前卡片、角色、开局及配置
    W->>S: 新建会话
    W->>W: 写入唯一绑定和本档初值
    W->>T: 创建 main 和开局 Run
    T-->>W: runId 与 entryId
    W->>D: 有 run 定义则创建开局全量值
  end
  W-->>H: 提交后通知并返回 sessionId
  H->>H: 用返回的会话 ID 进入舞台
```

1. 安装校验世界协议、资源 URI、组件引用、状态定义。按安装初始化 global，一次创建存档不会重置它。介绍页可独立显示。
2. `POST /world-sessions` 提交 worldId、选卡时的 expectedRevision、userCharacterId、openingId，允许标题和通用运行选择。服务端复核访问权、当前修订、角色可选、开局存在且允许该角色。拒绝陈旧确认和自带状态、provider、来源凭证。
3. 解析指定或默认 Agent，验证定义可用。模型允许未选，指定模型检查记录存在，生成时再查可用性和凭据。默认角色名替换由世界业务完成。空开局正文按无效输入处理。
4. **同一短事务** 创建会话、写入世界绑定和 session 初值、创建 main、写入开局 Run 及 assistant 消息。声明了 run 字段才写开局状态，版本 1。任一步失败全部回滚。不开模型、不执行插件、不派发正式完成 Hook。
5. 提交后发送 session.created，返回 sessionId。通知失败不撤销存档。打开已有存档按 ID 读取，绝不重新初始化。缺绑定明确报错，不从默认世界恢复。

### 4.2 进入、重连与渲染

1. Host 授权后订阅会话事件并缓存准备期间的通知，读取会话描述、主线尾部、活动任务、历史窗口。重连同样读取权威状态，按 Run、Entry、版本去重。流式正文按偏移衔接，发现缺口重新拉取。
2. `POST /sessions/:id/ui/prepare` 读取世界投影和卡片声明，并行读取已启用插件的静态声明。只在明确进入且仍未选模型时允许补入默认模型。预设失效时允许读档和改选，禁止静默换预设。
3. 校验各来源内部引用，按世界在前、插件按现有展示顺序合并初始目录，用户已保存的启停和排序优先。单个来源加载失败保留它的选择并报告错误，确认移除才清理。没有卡片 UI 时使用平台阅读器。
4. Host 按需请求 `POST /sessions/:id/ui/components`，每批一个 SourceRef、revision 和声明 ID 列表。服务端从本来源目录解析路径，读前后复验，绑定凭证只交给 Host。嵌套组件沿用同一包。Frame 编译并挂载，按需通过 SDK 读资源和状态。
5. 切档、替换或卸载使旧句柄失效，取消对应加载、订阅与命令。状态刷新独立于组件目录刷新。关闭页面不会取消已受理的正式任务。

### 4.3 一次正式运行

```mermaid
sequenceDiagram
  participant H as Host 或 SDK
  participant R as Session Runtime
  participant T as Threads
  participant W as World Agent
  participant D as World State
  participant A as Agent Runtime
  participant P as 插件
  H->>R: 提交输入与目标
  R->>T: 获取写入凭证与历史上界
  R->>W: 捕获卡片、选择和本轮起点
  W->>D: 在历史上界内读取主线起点
  W-->>R: 返回本次能力和待写初值
  R->>P: 绑定本次插件并通知提交
  R->>A: 交付世界能力和插件能力
  A->>A: 模板、上下文、工具及预算
  A->>R: 请求正式受理
  R->>T: 原子写入 Run、初值、上下文和输入
  T-->>R: 受理回执
  R-->>H: accepted
  loop 模型与工具
    A->>A: 推理或执行已绑定工具
    A->>T: 经记录器提交消息、结果和用量
    A-->>H: 经 Runtime 推送进度
  end
  R->>T: 提交终态与活动时间并释放凭证
  R-->>H: 完成或停止
  opt 成功且存在订阅者
    R--)P: 原轮 run.completed
    P->>P: 可选分析并构造整份值
    P->>D: 经受限端口 upsert 原轮
    D->>T: 按原轮及版本提交整份值
  end
```

1. **固定目标。** `POST /sessions/:id/threads/:threadId/runs` 校验目标、输入、调用方权限、Agent 和模型选择。绑定 sessionId、threadId、runId、配置及取消信号。Thread 必须存在。同线程竞争由写入凭证拒绝。受理前 runId 只是预分配标识。
2. **固定输入。** 获取凭证及 throughEntryId。World Agent 在同一读窗口捕获绑定、当前作品修订、玩家、开局和所需状态。主线且声明了 run 时，取该历史上界内最新有效全量值作为本次起点。只读一次，后续工具循环和完成回调使用同一份起点。独立于世界变量、关键词、状态提示和插件开关。
3. **绑定能力。** 解析预设原生选择与现有插件选择。按当前实例一次获取插件租约，分派 UserPromptSubmit，准备各自的变量、动态贡献和工具。插件只能暂存自身 RunData。World Agent 直接交付世界数据和函数。模型连接在推理路径绑定。
4. **准备消息。** 见第 5 节。做模板渲染、材料匹配、有效历史去重、预算和压缩准备。世界绑定或必需数据失败要传播，不能经现有可选扩展的异常捕获后继续生成。失效、取消或预算不足在受理前退出，释放凭证与租约。
5. **正式受理。** 复核授权、原卡修订、会话绑定、实例有效性和历史上界。World Agent 把起点作为宿主初始 RunData 交给记录器。扩展现有 [accept 事务](../../apps/server/src/platform/threads/record.ts#L96)，同事务插入 Run、初始行、获准的插件草稿、持久 Context、用户输入。初始行与可选 context 的准入结果无关。检查失败整笔回滚。禁止插件和模型在事务内运行。
6. **运行。** 提交后发 RunAccepted、run.created 和用户消息通知，解除观察连接与任务取消的关联。模型流式输出由记录器保存，再发布进度。模型工具调用按本轮候选验证参数、执行、记录调用与结果、加入续调，预算不足按通用策略压缩。资料读取只用冻结的本轮卡片。主动停止按三元目标生效。
7. **结束。** 终态、检查点、用量和会话活动时间按现有事务提交，释放 Thread 凭证，分派 Stop 并发布平台完成或停止事件。受理后停止保留起点。终态落库失败明确报告，不发布成功。进程恢复只收束未终态任务。
8. **后台。** 仅正式成功轮向实际订阅者投递一次完成回调。回调持有原实例、取消期限、原轮身份和获准端口，结束后释放。下一轮无需等待。平台不补发、不重算、不向后续轮传播。插件失败或事件丢失不改变叙事终态。

### 4.4 其他调用与生命周期

| 操作 | 行为 |
| --- | --- |
| 主线 run | 写正式历史，有 run 定义则创建独立起点，成功可分派完成回调 |
| 其他 Thread 的 run | 独立历史，可使用世界资料和 global、session 变量。没有主线 run 状态读写端口 |
| 带会话 execute | 绑定一次只读历史，按预设使用世界能力，main 可读状态。不写正式 Run、起点或结算，不授予世界状态写权限 |
| 无会话 execute | 不猜测世界，不加载会话插件。选中必需世界能力时返回 WORLD_REQUIRED，纯文本配置可执行 |
| complete | 字面消息和模型调用，不读取世界、历史、插件和预设。会话只可用于模型选择 |
| 删除尾轮 | 空闲时校验真实尾轮，拒绝开局，事务级联删除 Entry 和 RunData，提交后发布一次删除事实，迟到写入失败 |
| 重新生成 | 删除旧尾轮，再以新 runId 运行。从保留历史重新捕获起点，绝不复用旧回调 |
| 替换安装 | 按绑定复核角色、开局可用性和状态 schema。拒绝破坏现有新格式存档的替换。已受理推理可用冻结内容结束，旧修订写入拒绝 |
| 删除存档或安装 | 按现有占用和授权规则检查，事务删除关联记录、会话和历史，提交后断开通知并失效句柄。不得因迟到回调恢复数据 |

## 5. World Agent 的内置能力

预设增加独立的 `world` 配置。标准叙事模板四项全开，辅助预设按需开启。新格式要求显式指定，编辑器提供预填值。调用参数只能进一步收窄。现有插件的 providers 过滤仅作用于插件，不能关闭世界绑定。工具白名单传空数组时关闭所有工具。

```json
{
  "world": {
    "variables": true,
    "keywords": true,
    "readMaterials": true,
    "runStateContext": true
  }
}
```

| 选择 | 作用 | 关闭的结果 |
| --- | --- | --- |
| variables | 模板根 world 下提供 system.language、user、openingId、characters、lorebook、resources、state.global/session | 不导出模板变量，仍可独立准备资料 |
| keywords | onMention 角色和世界书命中后提供历史 Context | 不追加关键词资料 |
| readMaterials | 按实际 onDemand 世界书目录暴露 read_materials，空目录不暴露 | 模型不能调用此工具 |
| runStateContext | 将本轮起点及声明的说明、规则作为临时上下文 | 不向模型注入这条消息。状态存储和插件授权不变 |

- 模板表达式示例为 `<%- world.user.name %>`。插件模板变量依旧在 `providers[pluginId]`。编译器与 Worker 支持传入的根对象，缺失定位、计算属性、懒求值与转义一致。world 不是插件 ID。always 项按卡片顺序及 load.order 提供给模板。渲染哪些正文由模板决定。
- onMention 使用本次原始输入和最近两轮可见对话，先排除词，再执行 any/all。有效历史内查成功工具引用及已保存贡献，按来源、材料类别、材料 ID 去重。上次内容被摘要覆盖后允许再次命中。关键词渲染使用实际可见变量。
- onDemand 仅列已启用且具有描述的世界书条目，参数为有序 IDs。读取只返回该目录原文和成功引用，不求值卡片脚本。世界工具选择用 `{source:'world',name:'read_materials'}`，绑定时服务端补入安装 ID。插件工具仍按插件引用解析。来源和具体工具名在准备层解析成通用引用，模型工具名确定性消歧，拒绝重复和伪造引用。
- 消息逻辑顺序为系统指令、有效历史、本次关键词资料、本轮临时状态、已选插件贡献、玩家输入。技能沿用通用插入位置。起点、规则和状态提示不写入历史或摘要。预算处理后记录状态提示是否实际进入最终叙事请求，供完成插件判断。开启的必要状态提示放不下时明确失败，不能静默删掉或截断状态。插件不得把临时推理当作正式轮。
- 观测分别记录世界能力选择、实际命中、工具与引用、起点来源 runId 和版本、插件实例及失败阶段。默认日志不复制整份状态、原始请求或模型凭据。

## 6. World State 的全量 CRUD

本稿把全量更新统一应用于 global、session、run。每次操作只涉及一个作用域的一份值。若未来增加路径更新，需另行决策。当前删除服务端字段查询、路径写入、数组下标更新、补丁解析、逐字段回执和父子路径冲突逻辑。卡片字段定义、类型、范围、JSON 校验和作者的规则文本保留。规则文本对平台没有可执行的状态更新语义。

### 6.1 目标和公开契约

```ts
type Target =
  | { scope: 'global' }
  | { scope: 'session' }
  | { scope: 'run', runId: string }

type Values = Record<string, Json>
type Snapshot = {
  target: Target
  worldRevision: number
  version: number
  values: Values | null
}

interface WorldState {
  get(target: Target): Promise<Snapshot>
  getLatest(): Promise<Snapshot | null>  // 当前存档 main 的最近有效 run 状态
  upsert(input: {
    target: Target, worldRevision: number, expectedVersion: number, values: Values
  }): Promise<Snapshot>
  delete(input: {
    target: Target, worldRevision: number, expectedVersion: number
  }): Promise<Snapshot>
}
```

- SDK `useSRStateAPI()` 提供绑定操作。会话 HTTP 统一 `POST /sessions/:id/world/state/{get,latest,upsert,delete}`，latest 接收空对象。管理端另有按安装定位的 global 操作。普通请求拒绝 namespace、source、sourceId、任意 threadId、路径和未声明字段。授权从 Host 受信管理入口或有效组件凭证取得。传输与 Frame 采用同一严格 schema。
- get 精确核对 Run 存在且属于已绑定存档的 main，不存在或已删轮返回 RUN_NOT_FOUND。合法目标从未写入时返回 `{version:0,values:null}`，删除后返回删除版本和 null。字段内部的 JSON null 与快照缺失分开。未声明作用域返回 STATE_UNDEFINED。getLatest 在无 run 定义或没有有效值时返回 null。
- getLatest 按已绑定 sessionId、main 和 **runs.seq 降序** 找第一条有效状态。带历史窗口的内部调用增加 seq 上界。只返回实际命中的 runId、值、版本及世界修订。包含已经受理的进行中轮次。不能按更新时间、最大版本或 runId 排序。确定目标后再写，没有 updateLatest。
- upsert 只接收完整根对象。字段集合必须与当前定义完全相等，逐根校验类型、范围、深度和安全 JSON，拒绝非有限数字、危险键、缺失或额外根。删除用显式 delete。平台不推断增量，不读取旧值补齐字段，不解析模型文本。
- 每个明确目标只持有一份当前值。global 与 session 使用现有 JSON 列，允许 SQL NULL 并各增非负版本列。run 在 `world / state` 中保存完整对象，逻辑删除保存 JSON null，保留原行版本直到 Run 删除。版本 0 表示从未存在，实际变化递增。删除标记防止删除再创建后旧版本重新有效。通过 Threads 提供按上界读最近非空 JSON 行的通用查询，过滤仅用于此查询，普通 RunData 读取 null 语义不变。
- 全量值越大，每轮复制、传输及校验成本越高。主线只在声明 run 时保存，在历史分页中不连带返回完整状态。SDK 按会话、作用域、目标共享一次读取，组件在本地选择字段。测试对大对象、长历史及连续删除标记核对查询计划和内存。

### 6.2 幂等与并发

以**最终存储值相同**定义幂等。无单独请求去重表。一次调用只做一笔短事务，先校验授权、会话绑定、原轮存活、世界修订、数据结构及版本合法性，拒绝未来版本，再按以下顺序判断。版本只在同一目标内比较。

| 当前状态与请求 | 结果 |
| --- | --- |
| 未创建，expectedVersion 为 0，upsert 整份值 | 创建版本 1 |
| 当前值与请求结构相等，或重复删除缺失值 | 返回当前快照，版本和时间戳不变，无通知。允许响应丢失后的旧版本重试 |
| 值不同且 expectedVersion 未命中 | VERSION_CONFLICT，调用方重新读取并决定是否重新计算 |
| 值不同且版本匹配 | 整份替换或标记删除，版本加一，提交后通知一次 |
| 已删除后以删除版本 upsert | 在同一合法目标重建并递增，不能用旧的创建请求复活 |
| 修订已变、越权或 Run 已删 | 即使内容相同也拒绝，不修改任何值 |

JSON 对象键顺序无关，数组顺序敏感，类型严格。expectedVersion 必须为非负安全整数，未来版本拒绝。版本检查与实际写入在同一事务内执行，复用 RunData 的条件 set。普通 RunData.set 保持现有通用契约。幂等保证不涵盖费用、模型调用次数、同一操作的永久回执或跨轮传播。并发时相同目标的两个不同值最多成功一个，不自动合并。

示例中本卡 run 仅声明 money、inventory 两个字段。插件在本地计算全部结果后只提交一次。

```json
{
  "target": { "scope": "run", "runId": "r42" },
  "worldRevision": 6,
  "expectedVersion": 1,
  "values": { "money": 400, "inventory": [{ "name": "番茄", "count": 10 }] }
}
```

成功返回版本 2。立即重发相同请求仍返回版本 2。若玩家此后把金额改成 380，版本已达 3，迟到的原请求冲突，不能改回 400。

### 6.3 轮次起点和删除语义

**设计选择**　主线保留每轮一份全量起点。建档服务创建开局，World Agent 决定捕获和复制，World State 只提供数据读写。将起点与 Run 一次提交可使每轮可精确查询、独立覆盖、独立删除，关闭结算插件也能使用卡片状态。代价是没有变化的轮次也保存一份值。状态提示的开关不能改变存储行为。

- 正式受理使用准备阶段捕获的起点，不重新将上一轮后来写入的值混入本次输入。只复核绑定、定义修订和历史边界。跨轮不加锁、不等待、不传播、不自动补算。模型续调用始终使用同一份起点。
- A 起点 500，B 在 A 结算前捕获 500。A 迟到写成 400 后，get(A) 为 400，get(B) 与 getLatest() 都是 500。删除 B 后最新值回到 A 的 400。重新生成 C 读 400。若删的是 A 所属 Run，A 的回调写入失败。
- 显式删除某轮状态保留剧情，getLatest 跳过该标记。删除全部有效状态后不静默恢复开局。声明 run 的主线需要起点时返回 STATE_NOT_FOUND，允许管理端用目标当前版本显式重建。损坏的最新行报错，不能跳过它。删除 global/session 后读到缺失，强依赖该值的调用需先重建。
- 公开受信管理端可按准确 ID 修订已结束的历史轮。普通组件只能写本档空闲尾轮和获准的其他作用域。后台回调只可写原成功轮，可晚于新轮。用户删除、重建和覆盖同样遵守版本条件。宿主受理凭证是唯一可以初始化进行中轮次的入口。
- 实际 upsert/delete 提交后由平台发 state.changed，带 scope、目标、version、worldRevision 和删除标志。global 按安装通知相关会话，session 和 run 只发本档。开局及起点随创建事件刷新。按 latest 订阅的视图遇到可能改变选择的通知重查，不能把迟到事件值直接当最新值。精确订阅只认本轮，删轮、重连、换卡时重读。通知与模型失败都不回滚已提交数据。

## 7. 独立结算插件如何工作

当前 [完成 Hook](../../packages/contracts/src/hooks.ts) 已提供受限的追加推理和私有存储，[完成任务](../../apps/server/src/platform/session-runtime/run-completed.ts) 已绑定原轮。现有插件私有 RunData 无权操作共享状态。仅删内置插件会丢失结算能力，必须把目标受限的 World State 端口贯通到 QuickJS 和组件桥。

| 调用方 | 可见与可写范围 |
| --- | --- |
| 受信管理端 | 按管理授权精确 CRUD，修改历史时提示仅影响目标 |
| 世界卡会话组件 | 本世界 global、本档 session 和 main 读取。可全量写本世界、本档和空闲尾轮。删除仅管理端 |
| 插件会话组件 | 按清单请求和用户授予的作用域读写，run 写仅本档空闲尾轮。无删除权 |
| 正式完成 Hook | 仅获准的 main 原成功轮 get、upsert，以及只读本轮起点、字段定义和提示实际参与标记。无任意历史写、删除或切换目标权限 |
| 普通 Hook、工具、临时推理、介绍页与设置页 | 本次不增加状态写能力。保持各自已有的私有存储边界 |

下例是授权后提供给完成回调的最小端口。Host 闭包持有 sessionId、main、runId、worldRevision 和有效期，脚本无法覆盖。get 返回原轮当前值，start 是本轮准备时冻结的值。回调期间再次 get 不能替换模型分析所依据的 expectedVersion。

```ts
type CompletedWorldState = {
  readonly start: Readonly<Values>
  readonly fields: readonly StateDefinition[]
  readonly includedInNarrative: boolean
  get(): Promise<Snapshot>
  upsert?(input: { expectedVersion: number, values: Values }): Promise<Snapshot>
}
// ctx.worldState 缺席表示本次未绑定读能力，缺少写授权时不暴露 upsert。
```

插件清单可声明 `worldState.read` 和 `worldState.write` 作用域列表。write 须同时声明对应 read。安装或启用时显示请求，由用户显式授权，默认未授予。授权按安装实例管理，升级新增权限需重新授予，卸载清理。调用取声明、实授、入口上限和绑定目标的交集。回调关闭、撤权、删轮、换卡和实例失效后不得再提交。普通插件不因订阅 run.completed 自动获得世界定义或状态。

1. 插件单独交付。启用且获授权后通过常规 run.completed 接收原轮输入和最终正文。没有 run 声明、未获授权、状态提示实际缺席或正文为空时，示例插件跳过。平台只报告事实，不判断何时应结算。
2. 读取冻结的起点和原轮当前值、版本，按需通过已有 `ctx.agent.complete` 追加一次分析。模型结果的判断、合并、修正和完整值构造全部由插件实现。插件不得从 getLatest 推断原轮，不请求宿主解析路径。
3. 使用原轮端口全量 upsert。冲突时停止并报告，不覆盖玩家修改，不将旧结果改投下一轮。后台任务不阻塞新输入，不保证投递或重启恢复。平台发布变更，插件不伪造状态事件。
4. 手动面板可用普通插件组件读取空闲尾轮、编辑完整值并提交。卡片自己的账本继续按自己的来源展示。多个插件同时申请更新时遵守同一版本检查，可能重复付费，默认仅建议启用一个自动结算插件，不引入平台专用的结算选择器。

## 8. 风险、切换与完成判定

| 容易遗漏的问题 | 预防与核验 |
| --- | --- |
| 注册表移除后世界工具被插件筛选器丢掉 | 世界选择独立解析，空插件目录下实际调用工具，验证续调引用与去重 |
| 模板和编译器仍只认 providers | 同步修改编译、运行、诊断、默认预设和内置卡片。空插件库首次建档真实调用 |
| 世界在 UI 失败时也变为不可读 | 分离世界投影和 UI 声明。破坏样式或关闭所有组件后仍能读资源和运行 |
| source 字段原来已表达插件 ID | 严格切换资源、媒体、SDK、事件和缓存，验证同名组件及同路径文件互不串用 |
| 没开关键词导致无状态，或状态被预算丢弃 | 起点随正式受理，预算独立处理，记录模型实际参与事实 |
| 全量替换覆盖并发修改，删除重建后旧值复活 | 同目标比较版本，等值幂等，删除保留版本，禁止冲突自动重试 |
| 跨轮旧值、卸载后没有自动结算 | 明示产品行为，分别演练迟到、删除、重生成与无插件玩法 |
| 脚本越权访问其他轮，旧页面拿到新实例权限 | 校验目标、声明、授权、实例、修订，使用绑定端口，禁止按客户端身份授予权限 |
| 历史程序或发行素材偷偷引入引擎 | 检查构建脚本、模板、内置作品、测试装配、观测、发行产物和文档，清除专用 ID 与保留规则 |

**发行输入核对**　[当前清单](../../distribution/manifest.json)仍含行动建议 0.0.3 的旧预装 ZIP。按工作区独立发行要求，新版发行输入移出该旧包，不同步相邻插件仓库。这个选择会使新工作区不再离线预装该旧版本。内置 driving 卡保留，必须同步适配它的开局读取和整份状态写入。不得把结算插件作为新的强制发行依赖。

**切换**　当前数据库基线 8。本次建议设独立新基线 9，发布落地时核对版本占用。旧库在任何初始化写入前明确拒绝，提示选择新工作区。不得自动清库或导入旧存档。匹配的新协议同步交付 Server、Contracts、Web、SDK、原生内嵌资源和发行输入。卡片、预设、插件清单与 Frame 采用明确新版本，拒绝旧包，外部作者单独适配。历史版本和旧数据目录原样保留。回退使用旧程序、旧资源、旧数据根的完整组合，新存档不承诺回迁。

**本稿采用的默认决策**　正式主线保留独立起点，其他 Thread 不共享主线状态。全量约束覆盖三种作用域。删除单个状态仅管理端可用。幂等按值和版本实现。结算插件可选且独立发布。以上是评审建议，不代表已执行迁移、变更权限或发布插件。

**完成标准**　按[任务清单](tasks.md)逐项提供证据。空插件端到端可玩、普通插件可独立结算、资源来源唯一、没有引擎 ID 或变相登记、没有旧状态路径 API、无跨轮屏障，六项全部成立才能判定移除完成。
