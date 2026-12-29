# 插件扩展重构实施与验收

[设计主文](design.md) · [契约与示例](contracts.md) · [评审结论](questions.md)

Beta 计划，尚未实施。本次只更新方案。保留 `agentId` 和 `agent_definitions`，以 Agent 定义为唯一配置入口。

## 1. 实施顺序

按五个阶段验收。每阶段使用独立临时数据根与通用夹具，最终交付一套生产实现。发行原件尽早协调，缺件时继续独立验证，不跳过最终发行检查。

| 阶段 | 任务 | 通过条件 |
| --- | --- | --- |
| 一　契约与声明 | T0–T2 | 清单、Agent JSON 和请求正反例通过，SDK 与运行时拒绝旧声明和调用覆盖。A03、A20、A31 的格式用例及 A32 |
| 二　登记与配置 | T3、T3a、T3b | 同 ID 实例替换、能力开关、多 Agent 安装、数据库副本与包内定义分别验证。A11、A25–A31 的服务端用例 |
| 三　执行与数据 | T4a、T4b、T5 | 输入框与插件调用共用定义解析和一次绑定，工具、技能、历史与正式受理通过。A01–A10、A17–A19、A21、A24、A29、A33–A35 |
| 四　事件与界面 | T6、T7、T8a | Host、Frame、插件主页、Agent 编辑器与双归属 UI 联调通过。A12–A17、A23–A30、A32–A35 的浏览器和事件用例 |
| 五　交付 | T8、T9 | 全仓清理、独立构建、重启、卸载和发行验证。复跑 A01–A35，记录正式输入与未覆盖环境 |

在插件扩展范围内允许破坏性重构。直接替换旧实现和数据结构，使用同一套新契约完成构建、验证和交付。先补目标契约测试，再改实现。无需维持旧版可运行或可升级。

- [ ] **T0　协调数据库与发行输入**。先处理 [Q1](questions.md#q1)、[Q2](questions.md#q2)，核对相邻计划的协议版本、新版建库基线与发行范围，准备默认预装的行动建议正式快照。
- [ ] **T1　冻结身份与契约**。依据[字段对照](contracts.md#2-字段对照与界限)区分插件、模型供应商、资源所有者及平台内置能力。按评审结论同步公开类型、失败时机和持久化边界。冻结 `agentId` 两种来源、定义 JSON、调用白名单及同名 ID 隔离。同步 Contracts、两套 SDK、Frame、脚本类型及各层校验器，建立正反例。完成时身份无歧义，旧结构、混用和未知字段明确失败，模型及媒体协议不变。
- [ ] **T2　扁平化声明与导出**。依赖 T1。同步清单、静态目录、QuickJS 签名提取、适配器预检和实际调用路径，双向核对声明与导出，删除 `provider` 包装。按[多 Agent 契约](contracts.md#package-agents)将顶层 `agent` 替换为 `agents`，逐项校验包内 ID、路径、Agent 定义和可选布尔值 `install`。分别验证纯变量、动态贡献、工具、Hook、UI、技能、设置和静态 Agent 配置。非法包不发布，静态包不启动脚本，管理列表不执行用户代码。
- [ ] **T3　统一运行时登记**。依赖 T2。复用 Plugins 和 Session Runtime 实例表与租约。原生和脚本适配到同一登记，合并 `source`、`participant` 与登记参数的重复身份。Plugins 管理已校验的插件能力目录。Agent Definitions 负责完整定义解析和持久化，不计算运行时名单。验证同 ID 只有一个当前实例，预检失败不影响既有实例，旧任务和后台租约退出后才释放。纯事件插件无推理前置要求。
- [ ] **T3a　全局开关与检查结果清理**。依赖 T1、T3。插件表单独保存关闭项，与总开关、插件业务数据和安装来源分开。补充管理接口及宿主权限校验。移除 [update.ts](../../apps/server/src/platform/plugins/update.ts) 的失败结果保存、[安装记录](../../apps/server/src/platform/plugins/store.ts)中的检查缓存及成功时间复用。只保留当前运行可操作的升级候选。删除仅返回检查结果的 `GET /plugins/:publisher/:name/update`。插件目录和更新通知只提供当前可操作的升级候选。升级预检仍核验来源，保留限流及取消。
- [ ] **T3b　多 Agent 交付与调用**。依赖 T2、T3。按[评审结论](questions.md#q3)改造预览、确认、预装及发布。只将 `install: true` 的条目写入 `agent_definitions`，沿用原有安装副本 ID、修订检查和数据库事务。区分包内 `<pluginId>#<id>` 和库中 `plugin:<pluginId>#<id>`，不互相回退。保留 `/agent-definitions` 管理接口。
- [ ] **T4a　按 agentId 统一绑定**。依赖 T3、T3a、T3b。按[执行契约](contracts.md#selection)固定唯一的 Agent 定义、模型、目标、开关和实例快照。移除请求覆盖、插件参与名单和 Agent 内二次筛选。按定义中的动态上下文、工具和技能引用计算候选，变量按模板依赖取值，Hook 依事件独立订阅。已关闭项静默排除，不回退。
- [ ] **T4b　按能力绑定、准备与执行**。依赖 T4a。分发变量回调、动态贡献回调、工具候选、技能和订阅。Skills 直接提供主文及助手。核算全部选中内容与最终工具声明的预算，超限直接失败，在受理前校验过滤后仍有效的要求并复用候选。每个参与实例获取一次、最多绑定一次。非法定义或无效引用不创建正式轮且模型请求为零。区分失败、空贡献、去重和预算拒绝，声明与可执行工具一致。
- [ ] **T5　同步数据、模板与历史**。依赖 T1、T4b。保留 `agent_definitions` 原表、主键、来源、修订与索引。更新 `document` 序列化、模板、导入导出、复制与恢复，按定义保留有序能力引用。同步会话 JSON、世界会话、上下文和工具历史。按插件暂存受理前的有效写入，移除贡献准入名单对写入的控制。验证分页、历史去重、旧库拒绝和同版重开。
- [ ] **T6　切换事件和观测**。依赖 T3、T4b。同步事件生成、SSE、控制消息、媒体来源、SDK 订阅、Frame 校验、诊断和追踪展示。平台、插件同名事件可分别订阅，插件不得伪造来源。按事件分项开关验证过程、正式完成和全局删除的不同范围，保留模型字段。观测区分登记、可用、参与、调用、采纳及跳过原因。
- [ ] **T7　接通单一 UI 出口**。依赖 T1、T3、T5。世界引擎合并声明和索引，统一版本，提供实际的原生组件、资源与约定的数据端口。服务端核验逐项声明，签发和复验共用归属解析。Host 管理凭证、父子租约和回包。Frame 按目录加载，命令及局部状态按归属隔离。保持组件调用方式，验证同一目录内两种归属、同名状态、会话隔离、实例更新、冲突、嵌套、异步过期和无卡片 UI。无需新增平台插槽或第二个 UI 来源。
- [ ] **T8a　插件主页与 Agent 编辑器**。依赖 T3a、T4a、T5。按[管理契约](contracts.md#management)新增「插件能力」标签页，首行展示实际能力标签，下方显示 Agent 能力开关。总开关留在「插件管理」，移走重复明细，删除「检查未完成」和所有检查结果状态。作者设置保持独立。能力页列出所有包内 Agent，安装确认只展示将写入库中的定义及覆盖影响。编辑器按定义保存动态上下文、工具和技能引用，删除参与插件名单和例外配置。输入框只列库中 Agent，模型独立选择。验证三语、宽窄屏、键盘操作、保存失败与刷新。
- [ ] **T8　改造消费者与交付输入**。依赖 T4b–T7、T8a。更新编辑器、设置、预装作品、独立发行的插件预装快照、作者示例、三语文案及模块边界。同步构建脚本中世界卡版本断言。完成下方清理检查。保持原依赖方向和治理规则强度，正反例同时通过。
- [ ] **T9　独立交付验收**。依赖 T8。干净检出后使用锁定依赖和新版发行输入，按下文验证初始化、重启、安装、更新、执行、卸载、旧格式拒绝与恢复演练。记录未覆盖环境和发行阻碍。依赖的正式原件缺失时不能判定发行就绪。

## 2. 旧实现删除检查

- [ ] 删除扩展 Provider 的类型、导出、嵌套对象、注册接口、重复名单、旧方法路径、组件路由和测试专用入口。原文件删除或直接改名，无转发模块、弃用导出、同义包装或第二套登记机制。
- [ ] 删除清单顶层单项 `agent` 和单项安装预览。保留 `agents/` 目录，使用 `agents` 数组。插件包、SDK、服务端、Host、Frame、编辑器、导航、三语文案键、测试、发行输入和文档统一为 Agent 命名。删除旧配置模块、标识符、目录名和路由，不保留别名。模型供应商等无关领域的同名概念保持原义。
- [ ] 删除定义的 `plugins` 例外、`requiredProviders` 和旧目录投影。删除请求中的插件及能力名单、脚本参与者名单与所有配置覆盖。保留 `runtimeConfig.plugins` 会话业务配置、`runtimeConfig.agentId`、`agent_definitions` 和 `/agent-definitions`。编辑器从插件目录读取已校验的声明。
- [ ] 删除 `pluginCheckFailed` 三语文案和插件检查结果展示，移除 `github.issue`、检查状态、`checkedAt` 及安装元数据中保存的检查结果。区分插件自身加载失败和远端更新检查失败。应用自身的版本更新机制不在改造范围内。
- [ ] 删除旧模板根、旧事件来源、旧工具引用、旧会话 JSON 键、旧格式 Agent 定义和无键贡献兼容读取。不得增加双读双写、自动补值、重试旧接口、旧格式导入器、数据搬运或运行时版本分流。
- [ ] 检索生产源码、SDK 导出、构建产物、发行输入、文档和正向示例，逐项核实 `PluginProvider`、`CapabilityProvider`、`ProviderCtx`、`worldProviderId`、`providerId`、`providers`、`provider`、`ref_id`、旧组件路径与旧协议常量。检查归档实际内容。保留模型供应商、媒体、第三方协议等无关语义。旧格式仅可出现在拒绝测试、已发布历史夹具、变更记录或历史评审材料中。
- [ ] 验证旧请求、旧清单、旧脚本导出、旧桥协议、旧模板、旧包与混用均失败。旧格式拒绝路径无业务写入、错误替换或旧库原地重建。执行中途失败后的已完成写入按 Q7 验证。

## 3. 必须覆盖的场景

独立临时数据根、脚本模型和通用测试插件。平台测试验证通用协议与隔离，世界业务由世界模块验证，独立插件业务由所属项目验证。除结果外记录实际读取、调用次数、窗口边界、版本及副作用。

| 编号 | 场景 | 预期证据 |
| --- | --- | --- |
| A01 | A 提供变量、工具和动态上下文，B 有同名工具，H 只订阅 Hook | 定义仅引用 A 的变量时，动态调用为零。H 无需被点名即可收到适用事件。另一个 Agent 配置两项同名工具时路由、回放正确，模型名无冲突 |
| A02 | 标准叙事和 VN | 输入框切换 Agent 后指令、预算、动态上下文、技能和工具随定义变化。独立切换模型不修改定义。新建、导入、复制、恢复、编辑、导出完整保留能力引用及顺序 |
| A03 | 纯 UI、纯设置、纯 Agent 配置、纯技能、仅删除订阅 | 按实际声明验证调用次数。静态展示不启动脚本，删除通知独立于单次调用 |
| A04 | 模板插件 ID、插件缺失及内部动态索引 | 动态插件 ID 在编译时拒绝。引用不存在的插件时，受理和模型请求前失败。插件内动态索引可用。保留注释、字符串和正文，准确报告旧根位置 |
| A05 | 世界素材递归引用、关键词命中、未命中分支与循环 | 同一 Agent 快照及绑定，依赖方法不重复执行，缺失位置可定位，用户消息、历史和供应商配置未改写 |
| A06 | 普通 Hook 延迟或抛错，能力返回非法、超时或取消 | 通知错误隔离。等待实际选中的能力，过滤后仍有显式要求无法满足时不受理。同步返回、排队微任务、异步退出后端口不可继续使用 |
| A07 | 动态阶段未调用、成功为空、全部去重、临时保留、中止 | 对比实际调用、贡献、历史及版本，区分不同结果，已完成的写入不因内容未进入消息而撤销 |
| A08 | Hook、变量或动态阶段写入后抛错、返回非法结果 | 本轮最终受理时保存已成功的暂存写入，未受理时不产生本轮数据。验证同键版本冲突、回调结束后端口失效、未受理不创建正式轮，区分 RunData、PluginData 和事件 |
| A09 | 技能主文、工具、动态贡献分别关闭 | 关闭工具仍保留已选主文，关闭技能不生成助手，关闭动态贡献不误删技能。助手无法读取名单外路径、过期修订或越界脚本 |
| A10 | 技能主文、动态贡献或工具声明使上下文超限 | 直接失败，不删减选中内容。受理前可知的超限不创建正式轮，受理后按停止语义处理。候选复用，不重复执行脚本 |
| A11 | 预检失败、执行中更新、同版本重装、停用、卸载、重装和取消 | 以实例标识、获取和绑定次数、后台任务数、活跃租约证明旧执行不改投新实例，释放后无泄漏，预检失败不替换 |
| A12 | 完成、停止、临时、删除及后台回调 | 仅成功正式轮收到完成通知。世界引擎没有状态输入时不误结算。删除成功只向当前全局开启删除订阅的实例通知一次。回调任务独立持有租约 |
| A13 | 平台、插件、媒体事件和模型供应商同名字段并存 | 按来源分别订阅，省略与数组简写按契约工作。外层 `pluginId` 不覆盖内层模型 `provider`。断线重连后控制消息不混入事件 |
| A14 | 引擎和卡片同目录、同名命令、同名局部状态及相似路径 | 两种归属按各自声明挂载。相同所有者的组件共享同名状态，不同所有者互不覆盖。命令注销不转交。声明冲突和归属不符的嵌套被拒绝，Frame 无凭证 |
| A15 | 引擎自有资源、插件数据、卡片资源和普通插件同名键 | 引擎实际读取自身组件与资源，卡片不能获得插件私有端口。同名键不映射到世界私有状态。无卡片 UI 仍可挂载引擎组件 |
| A16 | 切换会话、换包、旧凭证与在途批量加载 | 会话运行时独立，旧回包不能写入新舞台。更新实例后旧绑定和旧资源地址失效。伪造归属、路径、重复 ID 或部分缺项均使整批失败 |
| A17 | 修改 UI 偏好、翻页、重启、更新插件与卸载来源 | 顺序和启停状态保留，保留现有 /context 分组及详情，按页解析名称，卸载后显示原始 ID。内置技能不进入名称表，不重写全部历史 |
| A18 | 有效上下文变化及历史损坏 | 现有 /context 按 Thread 和来源分组、查看详情的行为不变。损坏记录明确报错，去重不读完整历史正文 |
| A19 | 固定 Agent 定义，比较 0 与 50 个无关插件（无相关 Hook）及长历史 | 比较实例获取、绑定、变量调用、脚本启动、素材正文读取和历史读取页数。允许目录查询，无关插件不触发脚本、正文读取或扩大窗口 |
| A20 | 清单、脚本、Agent 定义、请求、组件、模板、Frame 与历史的新旧混用 | 类型与运行时校验均覆盖。非法包不发布。旧路由不转发，旧端握手失败。模型与媒体原协议继续通过 |
| A21 | 空库、同版重开、低版、未来版、身份错误、同版本不同布局 | 比较拒绝前后文件、启动阶段与写入记录，按 Q1 验证拒绝和恢复。已有数据根不被覆盖 |
| A22 | 独立工作区全流程与正式输入 | 按 Q2 验证首装、重启、安装、更新、执行、卸载及再次启动。记录来源、授权、哈希和签名验证范围 |
| A23 | 管理页、能力页和设置页 | 总开关只在管理页。能力页首行标签按声明去重，下方按变量组、动态上下文、每个工具、每项技能和每个 Hook 展示开关。静态包、原生和纯技能插件均能正确显示。开关关闭后标签保留。作者设置页仍按声明出现 |
| A24 | 全局开关与 Agent 能力引用 | 两份定义引用同一工具，全局关闭后下次调用都跳过。全部过滤后保持空集合，开启无关插件不扩大名单。必需变量实际缺失时求值失败。未知引用明确报错 |
| A25 | 开关持久化、事件和实例 | 关闭单项不影响其他能力。关闭删除订阅后不再接收删除事件。总开关停用再启用、重启、升级后保留同名项选择。旧绑定不改投，下一次使用最新设置。拒绝无效目标或来自组件的管理请求 |
| A26 | 启动检查离线、超时、限流、无更新、发现可升级版本 | 不显示检查结果或检查时间，不保存结果到安装记录。管理页刷新与重启不回显旧结果。有效候选仅用于当次升级操作，插件启停及真实加载异常仍可见 |
| A27 | 升级失败与恢复 | 当前升级操作可反馈失败，退出后没有失败标记。校验失败时安装记录、实例、版本和各能力开关保持原状。修正后的正式原件可再次校验并安装，不沿用旧结果 |
| A28 | 单包多 Agent，混合 `true`、`false` 和省略 `install` | 全部可按包调用，能力页一个标签列出全部定义。仅 `true` 项按声明顺序预览并写入用户库。全部省略时不提示、不写库。纯 Agent 配置包无脚本启动 |
| A29 | 包内定义与用户副本独立 | 两个插件使用相同局部 ID 时互不覆盖。修改、复制、删除用户副本后，按包调用仍使用对应包内原文。包内缺失不回退到用户库。两条路径执行相同的模板、预算和能力选择规则 |
| A30 | 预装、重装、升级、启停、重启与卸载 | 验证新增、同 ID 覆盖、`install` 双向变化和移除声明。只有本次 `true` 项可写入。预装不覆盖冲突记录。启停和重启不补写，卸载保留用户副本，旧调用不改投新版 |
| A31 | 非法声明与批量安装冲突 | 拒绝旧 `agent`、混用、空数组、重复 ID、越界、缺失、文件 ID 不符、非法 `install` 和 `visibility`。即使错误项不安装也拒绝整包。预览后修改其中一项修订或引用数，确认失败，未通过确认时不发布候选 |
| A32 | 调用严格按 `agentId` | `run` 省略 ID 读取会话，`execute` 缺 ID 失败。逐一拒绝 `plugins`、`providers`、`variables`、`dynamicContext`、`tools`、`skills`、`hooks`、指令、预算及内联定义覆盖，含空数组和嵌套绕行。失败时无正式轮和模型请求 |
| A33 | VN 包内分析与叙事副本 | `alice/vn#scene-analysis` 不进输入框，`plugin:alice/vn#vn` 可在输入框选择。修改库中副本后 `alice/vn#vn` 仍用包内原文。验证会话、记录、Hook 和追踪中的完整 ID，不按同名回退 |
| A34 | 配置快照与后续调用 | 执行中编辑定义、切换 Agent、关闭完成 Hook 或更新插件，本轮继续使用原配置和原回调。后续任务使用新配置。删除事件按删除时开关派发。分项移除再新增或卸载重装默认开启 |
| A35 | 标准叙事工具、空任务和直接消息 | 有按需资料时提供 `read_materials`，没有时允许零候选。独立摘要定义三项皆空，不自动追加工具、动态贡献或技能。无会话执行遵守原有目标限制。直接消息不解析 Agent 定义 |

## 4. 计划文件树

相对 SillyRealms 仓库根目录。花括号为同目录文件组，目录行只改相关消费者。改名包含删除旧入口和更新引用，禁止保留转发文件。配置模块、页面、文案、文档及回归用例改名行列出目标路径。原有 Agent 执行核心与定义存储模块保持独立。具体内部拆分可调整。

```text
packages/
  contracts/src/
    {plugin,agent-ui,hooks}.ts                       修改  清单、能力引用及执行契约
    {session,session-events,stage,frame}.ts          修改  会话、事件、分页与组件身份
    {trace,observation,stream,media,assets}.ts       核对  来源、模型供应商与资源归属
  sr-plugin-sdk/src/{index,runtime,runtime.types}.ts 修改  脚本导出、阶段类型及断言
  sr-sdk/src/{index,types,services,hooks,runtime}.ts 修改  订阅、组件身份、局部状态与导出
  sr-sdk/src/extensions.tsx                          修改  组件寻址及命令
  {contracts,sr-sdk,sr-plugin-sdk}/package.json      修改  同步发布版本
apps/server/
  AGENTS.md                                          修改  服务端长期职责与术语
  src/
    main/{compose,migrations,bootstrap,resources}.ts                     修改  原生接线、新版建库基线
    main/testing/index.ts                            修改  移除旧测试入口
    api/
      routes/session-providers.ts                    改名  session-plugins.ts，组件加载和事件
      routes/{assets,plugins,threads,preferences}.ts  修改  绑定、目录、分页和历史
      routes/{agent,media,world-state}.ts            核对  目标、事件来源与实际所有者
      {binding,subscriptions,stream}.ts              修改  凭证签发、复验与发布
      asset-ticket.ts                                核对  资源凭证及失效
    infra/sqlite/{application,migrate}.ts            修改  Q1 同版异构布局拒绝
    infra/script/{worker.mjs,index.test.ts}          修改  签名提取与脚本调用
    infra/templates/{compiler.mjs,worker.mjs,runtime.test.ts}
                                                     修改  模板根、依赖与缺值诊断
    platform/
      plugins/{manifest,files,index,installation}.ts 修改  多 Agent 校验、批量安装、登记、原生资源与替换
      plugins/{store,update}.ts                      修改  能力开关持久化，移除更新检查结果缓存
      plugins/{manifest.test,store.test,update.test}.ts 修改  声明、开关和检查行为正反例
      assets/index.ts                                核对  原生资源目录和修订
      plugin-runtime/provider.ts                     改名  capabilities.ts，绑定脚本回调
      plugin-runtime/{index,ports}.ts                修改  预检、调用与端口
      session-runtime/{extension,hooks,bind,index}.ts 修改 插件登记、租约、选择与绑定
      session-runtime/provider-events.ts             改名  plugin-events.ts，事件归属
      session-runtime/{ui,ui-selection,run,invoke,execution,run-completed}.ts
                                                     修改  目标、Agent 来源解析、UI、观测与回调
      session-runtime/{run-deleted,background-tasks,analysis}.ts
                                                     核对  删除、后台释放与受限追加推理
      agent/provider.ts                              改名  capabilities.ts，分项调用契约
      agent/{index,definition,execute,history,hooks,observe,model}.ts
                                                     修改  移除名单和二次筛选，更新诊断
      agent/context/{prepare,dedup,dedup.test}.ts    修改  变量、贡献及去重
      agent/inference/{budget,driver}.ts             修改  准入、预算与工具回放
      agent/tools/{select,result,model-name}.ts      修改  身份、结果、模型名
      skills/{discovery,tools}.ts                    修改  技能元数据、主文及助手
      agent-definitions/{definition,index,template,store}.ts
                                                     改名  原定义模块，保留表结构与 ID，统一定义解析
      agent-definitions/store.test.ts                改名  能力引用与数据库读写
      settings/index.ts                              修改  默认 Agent ID
      session-runtime/selection.ts                   核对  输入框选择和模型互相独立
      sessions/{config,index,store}.ts               修改  JSON、查询和表约束
      threads/{index,types,record,run-data}.ts       修改  正式记录和写入边界
      threads/history/{boundary,contexts,window}.ts  修改  引用校验、分页和窗口
      threads/store/contexts.ts                      修改  按页投影，删除旧格式兼容
      threads/history/contexts.test.ts               修改  新版身份、损坏记录拒绝
      threads/{record.test,run-data.test}.ts         修改  正式记录和并发写入
      media/index.ts                                 核对  事件来源和模型信息
    world-provider/                                  改名  world-plugin/，原生扩展和单一 UI
      provider.test.ts                               改名  plugin.test.ts，原生实现回归
    world/content/{stage-ui,validation,world-card-version}.ts
                                                     修改  世界卡版本、声明与模板校验
    world/sessions/{create,replacement,run-state}.ts  修改  会话绑定与世界业务通知
apps/web/
  AGENTS.md                                          修改  前端长期职责
  src/
    frame/{commands,loader,state}.ts                 修改  命令身份、状态、加载与事件
    frame/{extensions,boundaries,layout,messages,locator,composer,SessionContexts}.tsx
                                                     修改  寻址、归属、分页与资料展示
    host/client/{session,sdk}.ts                     修改  删除调用覆盖
    host/client/{agent-definitions,agent-editor}.ts  改名  定义管理与能力引用
    host/shell/{App,AppShell,main}.tsx               修改  导航、路由和详情链接
    host/stage/AgentSelect.tsx                       改名  输入框展示库中 Agent
    host/stage/ModelControls.tsx                     修改  独立选择 Agent 与模型
    host/client/{agent,trace,assets}.ts              核对  调用、观测和资源
    host/stage/providers.ts                          改名  components.ts，加载与释放
    host/stage/channel.ts                            修改  只接受新版 Frame
    host/stage/{StageHost,ComponentPanel,PackageView}.tsx
                                                     修改  UI 选择与资源绑定
    host/stage/trace/                                修改  追踪来源和采纳情况
    host/client/plugins.ts                           修改  能力开关读写与更新通知
    host/pages/plugins/{PluginsPage,PluginCapabilities}.tsx
                                                     修改  管理页、能力标签页与全局分项开关
    host/pages/plugins/{catalog.ts,Plugins.module.css,PluginInstall.tsx}
                                                     修改  多 Agent 安装预览、声明展示、检查状态清理与升级反馈
    host/pages/agent-definitions/                   改名  定义列表和编辑器，按能力引用替换旧插件选择
    ui/i18n/{instance,errors}.ts                     修改  统一 Agent 术语
    ui/i18n/locales/agent-definitions.ts             改名  定义管理页文案
    host/pages/worlds/                               核对  变量提示
    ui/i18n/locales/                                 修改  三语文案
distribution/
  builtin/templates/narrative-template.json          修改  标准叙事 Agent 指令、预算、世界上下文和工具
  preinstall/worlds/driving/world.json               修改  作品模板与内容协议版本
  preinstall/worlds/driving/components/DrivingStage.tsx.txt
                                                     修改  新版会话配置读取
  preinstall/plugins/sillyrealms--action-suggestions.zip
                                                     替换  核验正式 Release 原件后更新预装快照
  {manifest,rights}.json                             修改  发行输入与授权记录
  README.md                                          修改  协议版本和预装口径
tools/
  architecture/{modules,check.test}.mjs              修改  路径及正反例，不放宽边界
  release/build-resources.mjs                        修改  世界卡 1.1 断言及发行输入校验
  release/{update-manifest,update-manifest.test}.mjs 修改  仅声明新版库支持范围
  release/prepare-preinstalled.mjs                    核对  Q2 正式原件准备流程
tests/
  plugin-extensions.test.ts                          新增  扁平能力、生命周期和选择
  agent-definitions.test.ts                          改名  插件配置交付与 ID 解析
  {plugin-runtime,plugin-install,plugin-uninstall,skills}.test.ts
                                                     修改  多 Agent 交付与调用、插件、技能和工具回归
  provider-run-data.test.ts                          改名  plugin-run-data.test.ts，写入和归属
  {session-events,session-runtime,session-ui,thread-context}.test.ts
                                                     修改  事件、UI、历史和写入
  world-provider.test.ts                             改名  world-plugin.test.ts，原生插件回归
  {world-run-state,world-saves,server-assets}.test.ts 修改  世界数据和资源归属
  {database-migrations,distribution,app-update}.test.ts 修改 新基线和发行输入
  fixtures/                                          修改  按所有者更新通用夹具
  stage/{bridge,command-sources,plugins,world,skills,assets,thread-context}.spec.ts
                                                     修改  双来源浏览器验收
  product/agent-definitions.spec.ts                  改名  选择与编辑 Agent
  product/{plugin-capabilities,plugin-install,observation}.spec.ts
                                                     修改  批量安装确认、用户库、管理界面与追踪
  release/extensions.test.ts                         修改  发行集成
  release/world-provider.test.ts                     改名  release/world-plugin.test.ts
docs/
  {architecture,authoring}.md                        修改  插件模型与作者示例
  runtime/models-and-agents.md                       改名  模型与 Agent 定义
  runtime/{plugins,session-runtime,stage,server,trace}.md
                                                     修改  公开契约及行为
  runtime/world-provider.md                          改名  world-plugin.md，模块职责
pnpm-lock.yaml                                       核对  仅随工作区引用变更
```

## 5. 实施后验证与恢复

### 构建与测试

从主项目根目录执行。先用独立临时数据根跑目标契约正反例，再执行全套。干净检出时先按锁文件安装依赖。测试命令中的文件名为改名后的路径。

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm build
pnpm exec vitest run tests/plugin-extensions.test.ts tests/plugin-install.test.ts tests/agent-definitions.test.ts tests/plugin-runtime.test.ts tests/session-events.test.ts tests/session-ui.test.ts tests/plugin-run-data.test.ts tests/skills.test.ts tests/thread-context.test.ts
pnpm test
pnpm test:stage
pnpm test:product
```

### 数据库和恢复

[应用库](../../apps/server/src/main/migrations.ts)当前为 V8。V9 参数与版本核对见 [Q1](questions.md#q1)。采用单一新版基线，完整建表，空升级步骤。同步[会话表约束](../../apps/server/src/platform/sessions/store.ts)、[按插件读取的 SQL](../../apps/server/src/platform/sessions/index.ts)、[全局开关与安装元数据](../../apps/server/src/platform/plugins/store.ts)、`agent_definitions.document` 与历史引用、发行清单范围。不得生成旧库迁移步骤。删除仅为无键旧贡献设计的兼容投影。

分别构造 A21 的独立数据根，记录启动结果、文件摘要和必要的只读校验。失败时保留现场，停止错误版本，使用匹配应用和完整数据根的副本在隔离环境中恢复，核验后再决定后续操作。不删除、覆盖或自动重建原库。验证预检失败不发布，正常升级失败按已有机制处理。异常中断不要求跨文件和数据库一致性恢复。

### 协议与发行

按[目标版本](contracts.md)核对清单、世界卡、Agent 定义、Frame、两套 SDK 和 Contracts。当前 [Frame](../../packages/contracts/src/frame.ts) 为 10。旧端直接拒绝。检查 [build-resources.mjs](../../tools/release/build-resources.mjs) 现有世界卡 1.0 硬编码，确保新版导入、预装与发布一致。

按[发布规范](../../docs/release/README.md)及[构建与交付](../../docs/release/cutover.md)核对独立交付、原件来源、签名范围、授权与 SHA-256。核对适用环境后运行下列检查。独立插件使用所属项目的作者测试和正式 Release，主项目不依赖外部工作树。禁止直接修改 ZIP、跳过校验或用开发包替代正式原件。

```sh
pnpm license:check
pnpm test:release
pnpm test:native
```

### 交付证据模板

仅使用合成数据，不记录凭据。保存提交和改动范围、版本矩阵、诊断、失败恢复与未验证环境。各行按实际结果填写通过、失败、受阻或未执行，不能由脚本模型结果推断真实外部服务或原生设备已通过。

| 范围 | 记录内容 | 当前状态 |
| --- | --- | --- |
| 静态检查、构建、独立检出 | 环境、锁文件、命令、输出、旧符号复核 | 未执行 |
| 脚本模型与服务端 | 场景编号、断言、调用及租约计数、历史读取窗口 | 未执行 |
| 浏览器与双来源舞台 | Host、Frame、命令、资源、过期响应、分页 | 未执行 |
| 数据库与恢复 | 数据根类型、前后摘要、拒绝阶段、恢复结果 | 未执行 |
| 发行与授权 | 原件、版本、提交、哈希、核验与未满足条件 | 未执行 |
| 原生宿主与设备 | 系统、设备、构建与安装范围、未覆盖环境 | 未执行 |
| 真实模型和媒体服务 | 服务类型、实测范围、诊断与未覆盖项 | 未执行 |
