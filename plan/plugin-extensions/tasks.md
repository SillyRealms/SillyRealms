# 统一能力提供与插件扩展模型 · 实施与联合验收

[主文](design.md) · [公开契约](contracts.md) · [执行契约](capabilities.md) · [舞台](stage.md) · [评审](questions.md)

本文件是唯一实施清单。全部待实施。先用独立夹具建立目标断言，再分模块切换，一次交付。中间提交无需兼容旧版，不独立发布半套协议。

## 1. 依赖与完成条件

| 任务 | 前置 | 工作与交付物 | 必过 |
| --- | --- | --- | --- |
| T0 基线 | 无 | 盘点版本占用、现有执行时序、历史与消息样本、世界作品和正式预装来源，记录无关插件与模板读取计数。提前协调 T11 正式原件 | A19、A21、A22 的对照样本 |
| T1 协议 | T0 | 更新[版本唯一表](contracts.md#versions)对应的 schema、类型、严格守卫、包导出、架构检查与负例。锁定源、调用参数、事件、脚本签名、目录和定义 | A04、A13、A20、A32、A46 |
| T2 数据与建档 | T1 | 直接建新基线。修改三张业务表及 JSON 校验，按绑定查存档、替换、建档、删除和介绍。移除世界轮次链路，保留通用路径读写。比较同版布局和干净根初始化 | A21、A36、A37、A43 |
| T3 定义与模板 | T1 | 系统、用户和包内文件共用解析器，useWorld 与有序 plugins 严格校验。双根编译、节点位置、缺值回传、禁止模板自动扩充依赖 | A02、A04、A05、A29、A32、A38、A47 |
| T4 插件安装与实例 | T2、T3 | 扁平预检、多定义、原生和静态包、安装确认、开关持久化、更新候选、有效订阅索引，迁移租约所有权。实现 pluginProvider 与按阶段关闭端口 | A03、A06、A11、A23–A31、A34 |
| T5 世界能力与展示 | T2、T3 | 拆分世界读取投影、worldProvider、纯匹配、目录和正文读取、展示目录与源码。移除引擎登记及专用生命周期。独立验证零插件 | A05、A35–A41 |
| T6 单次调用 | T4、T5 | 统一显式 ID，提取通用已注入身份查询，先过滤后分析依赖，固定租约。构造 World、按序插件和技能工具候选，移除技能强制注入 | A01、A05–A10、A19、A24、A32–A35、A38–A42、A47–A52 |
| T7 记录与事件 | T6 | 切换工具记录、Context 历史、回放、事件发布与解析、普通及后台 Hook、诊断、用量、取消与恢复，接通 /context | A07、A08、A11–A13、A17、A18、A34、A39、A41、A42 |
| T8 舞台和 SDK | T4、T5、T7 | 按[十四步](stage.md)切换目录、版本和选择，贯通 Host、Frame、编译器、命令、媒体、资产、绑定与失效。重跑世界和插件组件相同操作 | A13–A18、A36、A43–A45 |
| T9 管理与编辑 | T3、T4、T8 | 编辑器只显示世界开关、插件多选排序及提示。管理页覆盖首次关闭、手动启用、分项、升级与安装确认。输入框与重新生成显式传 ID，验证宽窄屏与三语 | A02、A23–A34、A44、A49、A52 |
| T10 第一方适配 | T6–T9 | 同步模板、作品、作者样例、夹具、架构边界、公开入口和文档。此阶段仅使用不依赖发行资源的检查。执行新版服务端局部构建，供 T11 验证快照 | A20、A32、A46、A52 的静态及局部用例 |
| T11 正式原件集成 | T1 后并行协调，T10 的服务端产物就绪后锁定 | 核对独立插件正式 Release、包内定义和调用点，更新受控发行快照及授权记录。必须先于首次完整构建 | A53 原件与顺序 |
| T12 一次验收 | T10、T11 均完成 | 在干净检出使用已锁定原件完成首次完整构建、全套测试、真实预装和独立卸载，归档证据 | A01–A55 |

任务行的验收号说明最终覆盖关系。T0 至 T10 可先做单元和协议检查，所有需要打包资源的验证集中到 T12。详细顺序见第 6 节。

## 2. 真实实现对照

相对 apps/server/src，其他根目录完整标出。行为栏针对用户、作者或持久化可见差异。每行最后一列对应第 4 节可复验结果。

| 当前实现 | 当前职责 | 目标归属和动作 | 行为变化及原因 | 验收 |
| --- | --- | --- | --- | --- |
| main/compose.ts、world-provider/index.ts | 构造并登记引擎 Source | 删除登记、保留 main 注入 World 和插件函数 | 是，卸光插件仍能运行 | A36 |
| platform/agent/provider.ts 的 CapabilityProvider | 把 id、回调、素材、工具放在同一对象 | 调整为 Agent 内部契约，保留 Scope、Body、贡献、工具形状，采用 ProviderRef 与 BoundPart | 内部变化，避免提供函数冒充业务身份 | A01、A46 |
| platform/session-runtime/extension.ts 的 Source | available、bind、readUI、components、技能与完成回调同入口 | 删除综合 Source，插件目录管插件，World 管卡，UI 走会话视图 | 是，插件页无世界条目 | A03、A23、A36 |
| 同文件 Binding、Need | 按来源给阶段信号和两种草稿 | 调整为调用只读窗口和分项需求，插件阶段端口留在实例适配器 | 内部变化，World 不拿写端口 | A06–A08 |
| platform/session-runtime/hooks.ts | 登记、退役、计数、派发 | 实例管理移 Plugins，保留通知调度 | 是，纯订阅不依赖选中集合 | A11、A12 |
| platform/plugins/{manifest,files,installation}.ts | 清单、单份定义与包校验 | 调整为平级声明、全包预检与批量提交 | 是，多定义可独立安装 | A28–A31 |
| platform/plugins/{store,update,index}.ts | 安装状态、启停、缓存更新 | 保留安装事实，新增分项，删除检查结果缓存 | 是，首装默认关闭，仅显示有效升级 | A23–A27 |
| platform/plugin-runtime/{index,provider,ports}.ts、infra/script/worker.mjs | QuickJS、嵌套导出与端口 | 保留沙箱，调整签名及 pluginProvider | 是，作者直接实现方法 | A01、A06、A20 |
| platform/presets、platform/agent/definition.ts | 库、解析、按插件形成运行名单 | 调整为 Agent Definitions 单一文档，核心只读投影 | 是，按 useWorld 和插件顺序选择 | A02、A29、A32 |
| platform/sessions/{config,index,store}.ts | 保存并查找 provider JSON | 删除 providerData 与配置绑定，保留通用偏好 | 是，消除重复事实 | A37 |
| world/store/{schema,saves}.ts、world/sessions/{create,replacement}.ts | 关联安装、读取会话 JSON、开局建档 | 调整为存档三字段，替换校验绑定及开局 | 是，新增建档修订和替换限制 | A37 |
| world-provider/run-state.ts、world/sessions/run-state.ts、world/state/run.ts | 起点、状态注入与结算 | 删除世界轮次代码及暴露面 | 是，零自动状态 | A43 |
| world/state/{index,initial,paths}.ts | global/session 初始化与路径读写 | 保留原 World CRUD | 否，作用域和结果不变 | A43 |
| world/read/index.ts、world/store/worlds.ts | capture 全量快照和展示 | 调整为 World 分列投影与独立视图 | 内容不变，减少读取 | A19、A38 |
| world-provider/variables.ts、materials.ts | 玩家、开局、语言、材料、资源、状态 | 迁入 world/capabilities，保留字段与顺序 | 是，作者改根和显式引用 | A05、A38 |
| infra/templates/{compiler,worker}.mjs | 单根插桩与正文 getter | 调整为同一编译目标的双根、依赖及访问轨迹 | 是，严格缺值定位 | A04、A05、A38 |
| world-provider/mention.ts | 关键词与有效成功引用 | 迁入 World，拆出纯匹配与动态返回 | 否，消息字节与去重保留 | A39 |
| world-provider/read-materials.ts | 仅世界书目录与读取 | 迁入 World，按两种材料产生候选 | 是，角色可按需读 | A35、A40 |
| platform/session-runtime/{bind,run,invoke}.ts | 取得目标、实例和模型 | 调整为唯一选择点，保留正式与临时路径 | 是，显式依赖不再静默丢弃 | A06、A32、A42 |
| platform/agent/context/{prepare,dedup}.ts | 变量、动态消息和有效历史 | 保留原管线，调整有序输入及来源键 | 消息语义不变 | A05、A39 |
| platform/skills/{discovery,catalog,tools,executor}.ts | 显式主文、模型目录与助手 | 只保留按需目录、文件和脚本，删除合成 Provider 及主文准入 | 是，主文仅经模型工具读取，禁止自主调用标志始终生效 | A09、A10、A51 |
| platform/agent/tools/{select,result,model-name}.ts | 根据名单筛工具和处理结果 | 删除二次筛选，保留校验与名称生成，记录实际来源 | 是，支持多类同名工具与回放 | A01、A41 |
| platform/agent/execute.ts、inference/{budget,driver}.ts | 受理、预算、压缩、模型续调 | 保留，输入改为已绑定候选 | 无新预算或受理规则 | A10、A42 |
| platform/threads/{record,run-data}.ts | 正式提交、草稿及版本 | 保留，来源键与成功记录同步 | 否，不引入世界逻辑 | A07、A08 |
| platform/threads/history/{window,contexts}.ts | 有效窗口、详情与引用 | 保留查询窗口，调整解码并删除旧投影 | /context 不变，拒绝损坏记录 | A17、A18 |
| platform/session-runtime/{run-completed,analysis,run-deleted}.ts | 追加推理、删除通知 | 保留独立后台与删除调度，去除引擎关联 | 通用语义不变 | A12、A34 |
| world-provider/ui.ts、platform/session-runtime/{ui,ui-selection}.ts | 引擎投影、目录和启停排序 | World 直接提供，保留合并与偏好算法 | 是，无引擎外壳 | A14–A17 |
| api/{binding,asset-ticket}.ts、platform/{assets,media}/index.ts | 凭据与资源读写 | 调整为来源、实例与实际目标 | 协议变更，隔离不变 | A15、A16、A45 |
| apps/web/src/{host/stage,frame}、packages/sr-sdk/src | 组件装载、命令、局部键及桥 | 调整来源与失效，保留编译、挂载和受限代理 | 是，去除重名串用 | A14、A44、A45 |
| packages/contracts/src/session-events.ts、platform/session-runtime/provider-events.ts | 事件来源与发布 | 调整外层和过滤器，保留模型标识 | 是，平台、媒体和插件可区分 | A13 |
| main/migrations.ts、infra/sqlite、platform/initialization | 基线、数据根与初装 | 调整建库及同版校验，保留根保护 | 是，拒绝旧库 | A21、A43 |
| distribution、tools/release | 发行输入、构建与预装 | 新协议正式 Release 先集成，再打包 | 是，离线预装后默认停用 | A22、A46、A53 |
| apps/web/src/frame/{submission,state,history}.ts | 省略调用 ID 并由当前选择补画 | 捕获有效 ID，按受理事件的实际 agentId 展示 | 是，消除切换冲突 | A32、A52 |
| platform/threads/store/{contexts,entries}.ts | 身份及整行工具结果 | 持久化边界编解码，新增按窗口投影成功引用 | 消息等价，避免被排除正文的求值和副作用 | A47、A48、A50 |
| platform/plugin-runtime/provider.ts、packages/sr-plugin-sdk/src/runtime.ts | 脚本经会话配置读绑定 | BaseCtx 提供只读三项 ID，按会话取一次 | 是，读取路径改变，无新增内容接口 | A45、A55 |

## 3. 公开入口、依赖和删除清单

**边界检查**　同步 tools/architecture/modules.mjs 中目录规则、表归属、页面及 client 公开文件列表，check.test.mjs 同时构造允许和越界导入。新增模块只导出下列必要端口，导入方不直接访问实现文件。

| 对外入口或检查点 | 正向用例 | 必须被拒绝的反例 |
| --- | --- | --- |
| platform/agent/index.ts 和 type:capabilities、type:history | 核心导出 perform、Scope 构造和消费类型。World 与 Plugin Runtime 只取所需类型 | Agent 导入 World、Plugins、Skills 实现、会话目录或定义存储 |
| world/capabilities/index.ts、world/read/index.ts、world/sessions/index.ts | main 注入 World 描述、按需求读取、worldProvider、视图与存档服务。World Read 通过 world/store 的现有入口按需投影 | 外部读 world_sessions SQL，World 引入插件登记或 Session Runtime 的实例对象 |
| platform/plugins/index.ts、plugin-runtime/index.ts | main 组装登记、租约、快照、脚本预检、pluginProvider。供给端仅依赖已选择的插件端口 | session-runtime 直接导入插件 store 或 QuickJS，Plugins 引入具体世界业务 |
| platform/agent-definitions/index.ts | API、main、安装协作者通过解析、读取和批量写端口使用，更新 agent_definitions 表归属 | Agent 或路由自行按插件遍历定义、定义库反查运行目录 |
| platform/session-runtime/index.ts、extension.ts | main 注入类型端口，api 仅经 runtime 公开服务。skills/index 提供目录和按需工具 | 直接使用其他模块私有 bind、持有第二套实例表、在 Threads 解释资料 |
| contracts 既有子路径、两个 SDK 的 index、Host client 及页面 index | 声明文件和运行时守卫使用同一联合类型；Frame 使用 SDK runtime，Host 持有客户端 | 作者引入服务端实现、Frame 导入管理客户端、SDK 引入核心内部实现 |
| tools/release 及 tests 公开入口 | 使用 snapshot、main/resources、main/testing 的必要导出 | 指向相邻插件工作树、测试穿过私有模块、通过通配导出绕过检查 |

**实现核对**　T4 修改 [plugins/index.ts](../../apps/server/src/platform/plugins/index.ts) 的 publish 首装回退、native 启动写入、enabled 的内置停用限制及原生重载路径，和 [store.ts](../../apps/server/src/platform/plugins/store.ts) 的默认值、约束同步。不得因预检成功自动创建活跃实例。T7 同步 [history.ts](../../apps/server/src/platform/agent/history.ts) 的 ContextEntry、PageOptions 和工具引用、Threads 的记录及读取、[脚本参数守卫](../../apps/server/src/platform/plugin-runtime/ports.ts)。T9 核对 [submission.ts](../../apps/web/src/frame/submission.ts) 的发送与重新生成共用调用点及 [run.ts](../../apps/server/src/platform/session-runtime/run.ts) 的解析和 trace 两处默认值。跨模块统一导入 Contracts 的 ProviderRef 类型，架构规则只开放需要的类型和守卫入口。

**删除验收**　对生产、测试正例、发行原件解包结果、脚本、锁文件和公开文档逐一核对，计划历史与明确的拒绝用例单列。不要全局替换模型供应商的 provider。

- [ ] 删除 world-provider 旧根、createWorldSource、worldBase、worldOwner、worldProviderId、引擎保留 ID、管理条目、专用配置、登记、租约及发行保留字。无 world-plugin 替身、引擎 UI 合并或 srEngine_ 前缀。
- [ ] 删除 runtimeConfig.provider、providerData 和其 SQL、Patch、客户端读写，禁止新增 runtimeConfig.plugins 保存绑定。删除 data.state.run、seedState、自动注入、结算、专用事件、轮次 SDK 与类型。不可删除通用 RunData、PluginData、Stop、完成通知、追加推理或存储路径更新。
- [ ] 删除旧 Source 聚合、重复参与表、作者 runtime.provider、脚本 provider 包装、context 旧方法、单项 agent、定义 plugins 映射、providers 模板根、请求覆盖、二次解析和二次筛选。保留内部 Provider 函数。
- [ ] 删除重复业务身份字段、事件外层字符串、无键贡献兼容、旧组件批量路由、定义扩展路由、更新检查结果缓存及文案。仅 Threads 对 Context role 做冒号编解码。安装渠道、模型供应商和无关的 UI 错误类别不得误删。
- [ ] 删除上一稿的预设级分项数组、内置能力选择接口、技能 fixed 贡献、sr.skills Context、主文强制读取和仅为它存在的 fits/acceptContext。不得删除通用预算、工具 compact 或续调。
- [ ] 清除 formal 的可选 ID、运行时及追踪中从会话补 ID 的表达式、Frame 省略 ID 请求、首条消息按当前预设推断和旧的默认启用逻辑。保留建档默认选择及模型默认值。
- [ ] 不建世界权限表、审批页、Provider 配置、状态管理插件、兼容迁移、双写或启动删库。核验仓库内示例、默认值、拒绝夹具和正式插件运行代码。

## 4. 联合验收矩阵

独立临时数据根、脚本模型和通用测试插件。平台测试验证通用协议与隔离，世界业务由世界模块验证，独立插件业务由所属项目验证。除结果外记录实际读取、调用次数、窗口边界、版本及副作用。

| 编号 | 场景 | 预期证据 |
| --- | --- | --- |
| A01 | A 和 B 有同名工具，H 只订阅 Hook | 依赖 B、A，模板只读 A。两包动态均运行且 B 在先，变量仅 A。两同名工具路由、回放正确。有效 H 无须被点名 |
| A02 | 选择标准叙事和另一预设 | 独立切换模型不改定义。新建、导入、复制、恢复、编辑、导出完整保留 useWorld 和 plugins 顺序及空列表。无分项选择器 |
| A03 | 纯 UI、纯设置、纯 Agent 配置、纯技能、仅删除订阅 | 按实际声明验证调用次数。静态展示不启动脚本，删除通知独立于单次调用 |
| A04 | 模板插件 ID、插件缺失及内部动态索引 | 动态插件 ID 在编译时拒绝。引用不存在的插件时，受理和模型请求前失败。插件内动态索引可用。保留注释、字符串和正文，准确报告旧根位置 |
| A05 | 世界素材递归引用、关键词命中、未命中分支与循环 | 同一 Agent 快照及绑定，依赖方法不重复执行，缺失位置可定位，用户消息、历史和供应商配置未改写 |
| A06 | 普通 Hook 延迟或抛错，能力返回非法、超时或取消 | 通知错误隔离。等待实际选中的能力，过滤后仍有显式要求无法满足时不受理。同步返回、排队微任务、异步退出后端口不可继续使用 |
| A07 | 动态阶段未调用、成功为空、全部去重、临时保留、中止 | 对比实际调用、贡献、历史及版本，区分不同结果，已完成的写入不因内容未进入消息而撤销 |
| A08 | Hook、变量或动态阶段写入后抛错、返回非法结果 | 本轮最终受理时保存已成功的暂存写入，未受理时不产生本轮数据。验证同键版本冲突、回调结束后端口失效、未受理不创建正式轮，区分 RunData、PluginData 和事件 |
| A09 | 仅技能、无脚本、有脚本、禁止自主调用 | 按可用范围生成零、一或两个助手，不创建技能 Context，不请求则零正文读取。关闭动态不影响技能，禁用技能不能通过路径访问 |
| A10 | 动态贡献、技能目录、工具结果使预算超限 | 不静默删减声明。确认完整预算仍在受理后检查，后续压缩、可压缩工具占位和停止行为与基准一致。无主文专属准入 |
| A11 | 预检失败、执行中更新、同版本重装、停用、卸载、重装和取消 | 以实例标识、获取和绑定次数、后台任务数、活跃租约证明旧执行不改投新实例，释放后无泄漏，预检失败不替换 |
| A12 | 完成、停止、临时、删除及后台回调 | 仅成功正式轮收到完成通知。无引擎结算或自动状态读写。验证原模型末次成功输入、每订阅一次追加调用、超时、满载和迟到写入。删除成功只向当前全局开启删除订阅的实例通知一次。回调任务独立持有租约 |
| A13 | 平台、插件、媒体事件和模型供应商同名字段并存 | 按来源分别订阅，省略与数组简写按契约工作。外层结构化 `provider` 不覆盖内层模型 `provider`。断线重连后控制消息不混入事件 |
| A14 | 插件和卡片并列目录、同名命令、同名局部状态及相似路径 | 两种归属按各自声明挂载。相同所有者的组件共享同名状态，不同所有者互不覆盖。命令注销不转交。声明冲突和归属不符的嵌套被拒绝，Frame 无凭证 |
| A15 | 同名地图、插件私有数据、卡片资源与通用 RunData | 指定目标可读公开资源，各写自身范围。拒绝伪造来源、越界目录与私有数据。无卡片 UI 仍可挂载插件组件 |
| A16 | 切换会话、换包、旧凭证与在途批量加载 | 会话运行时独立，旧回包不能写入新舞台。更新实例后旧绑定和旧资源地址失效。伪造归属、路径、重复 ID 或部分缺项均使整批失败 |
| A17 | 修改 UI 偏好、翻页、重启、更新插件与卸载来源 | 顺序和启停状态保留，保留现有 /context 分组及详情，批量解析名称，卸载后显示原始 ID。无技能 Context，不重写全部历史 |
| A18 | 有效上下文变化及历史损坏 | 现有 /context 按 Thread 和来源分组、查看详情的行为不变。损坏记录明确报错，去重不读完整历史正文 |
| A19 | 固定 Agent 定义，比较 0 与 50 个无关插件（无相关 Hook）及长历史 | 比较实例获取、绑定、变量调用、脚本启动、素材正文读取和历史读取页数。允许目录查询，无关插件不触发脚本、正文读取或扩大窗口 |
| A20 | 清单、脚本、Agent 定义、请求、组件、模板、Frame 与历史的新旧混用 | 类型与运行时校验均覆盖。非法包不发布。旧路由不转发，旧端握手失败。模型供应商与媒体业务参数保持，事件使用新身份 |
| A21 | 空库、同版重开、低版、未来版、身份错误、同版本不同布局 | 比较拒绝前后文件、启动阶段与写入记录，按[Q1](questions.md#q1) 验证拒绝和恢复。已有数据根不被覆盖 |
| A22 | 独立工作区全流程与正式输入 | 按[Q2](questions.md#q2) 验证首装、重启、安装、更新、执行、卸载及再次启动。记录来源、授权、哈希和签名验证范围 |
| A23 | 管理页、能力页和设置页 | 总开关只在管理页。能力页首行标签按声明去重，下方按变量组、动态上下文、每个工具、每项技能和每个 Hook 展示开关。静态包、原生和纯技能插件均能正确显示。开关关闭后标签保留。已启用且可加载的作者设置页按声明出现 |
| A24 | 两份定义依赖同一插件 | 全局关闭其中一个工具，两份定义后续均跳过它，其他分项继续。必需变量缺失时失败，不依赖的新包不参与。缺失依赖报告具体 ID |
| A25 | 开关持久化、事件和实例 | 关闭单项不影响其他能力。关闭删除订阅后不再接收删除事件。总开关停用再启用、重启、升级后保留同名项选择。旧绑定不改投，下一次使用最新设置。拒绝无效目标或来自组件的管理请求 |
| A26 | 启动检查离线、超时、限流、无更新、发现可升级版本 | 不显示检查结果或检查时间，不保存结果到安装记录。管理页刷新与重启不回显旧结果。有效候选仅用于当次升级操作，插件启停及真实加载异常仍可见 |
| A27 | 升级失败与恢复 | 当前升级操作可反馈失败，退出后没有失败标记。校验失败时安装记录、实例、版本和各能力开关保持原状。修正后的正式原件可再次校验并安装，不沿用旧结果 |
| A28 | 单包多 Agent，混合 `true`、`false` 和省略 `install` | 启用后全部可按包调用，能力页一个标签列出全部定义。仅 `true` 项按声明顺序预览并写入用户库。全部省略时不提示、不写库。纯 Agent 配置包无脚本启动 |
| A29 | 包内定义与用户副本独立 | 两个插件使用相同局部 ID 时互不覆盖。修改、复制、删除用户副本后，按包调用仍使用对应包内原文。包内缺失不回退到用户库。两条路径执行相同的模板、预算和能力选择规则 |
| A30 | 预装、重装、升级、启停、重启与卸载 | 验证新增、同 ID 覆盖、`install` 双向变化和移除声明。只有本次 `true` 项可写入。预装不覆盖冲突记录。启停和重启不补写，卸载保留用户副本，旧调用不改投新版 |
| A31 | 非法声明与批量安装冲突 | 拒绝旧 `agent`、混用、空 agents 数组、重复 ID、越界、缺失、文件 ID 不符、非法 `install` 和 `visibility`。即使错误项不安装也拒绝整包。预览后修改其中一项修订或引用数，确认失败，未通过确认时不发布候选 |
| A32 | 严格显式 agentId | run 和 execute 即使有会话选择也拒绝省略、null、空白及未知 ID。拒绝请求 useWorld、plugins、providers、variables、dynamicContext、tools、skills、hooks、指令、预算和内联覆盖，含空值与嵌套绕行。无受理或模型调用。complete 与追加推理不收 ID |
| A33 | VN 包内分析与叙事副本 | `alice/vn#scene-analysis` 不进输入框，`plugin:alice/vn#vn` 可在输入框选择。修改库中副本后 `alice/vn#vn` 仍用包内原文。验证会话、记录、Hook 和追踪中的完整 ID，不按同名回退 |
| A34 | 配置快照与后续调用 | 执行中编辑定义、切换 Agent、关闭完成 Hook 或更新插件，本轮继续使用原配置和原回调。后续任务使用新配置。删除事件按删除时开关派发。分项移除再新增恢复默认偏好，卸载重装总开关关闭 |
| A35 | 标准叙事工具、空任务和直接消息 | 有按需资料时提供 `read_materials`，没有时允许零候选。独立摘要关闭 World 且插件列表为空，不自动追加工具、动态贡献或技能。无会话执行遵守原有目标限制。直接消息不解析 Agent 定义 |
| A36 | 空插件目录、世界存档、纯 Agent | 十个[完整配置](examples.md)逐个执行，逐项比对投影、实际脚本、动态消息、声明、调用、续调和事件。无插件仍能建档、挂载、匹配与读资料，无世界的独立调用不碰 World |
| A37 | 建档事务、替换、并发和删除 | 核对三项绑定只在关联表。模拟每一步失败、过期修订、不可选角色、失效开局、限制变化、不兼容状态字段，检查无半存档、无错误发布。重进不重建，删除受关联约束 |
| A38 | 玩家名、开局、常驻、资源、全局与会话变量交叉引用 | 记录 SQL 列、正文触发、变量预取和实际读取。可选链、别名、动态下标副作用、局部遮蔽、循环、转义、短路和超时均有断言。角色和世界书中插件变量一次求值，禁用节点零调用 |
| A39 | 原关键词消息黄金样本 | 覆盖 any/all、排除、最近两轮、同词、同序、空正文、角色与世界书、持久与临时交错、历史去重、同批、成功引用、失败引用和摘要覆盖后重命中。比较完整消息字节与顺序。关闭 World 后零匹配，启用的依赖插件仍按分项执行 |
| A40 | always、onMention、onDemand、never、禁用和空目录 | 角色与世界书相同条件可读。目录不含正文，原文不执行 EJS。查空、混合 ID、重复、无效类型及越界断言实际结果。关闭 World 后零世界目录，变量只查对应分支 |
| A41 | 世界、技能、两个插件同名工具、交错声明和异步批次 | 顺序与名称稳定，错误参数不进入实现，结果按原位置记录，只有已交付成功材料有真实 refId。续调重用映射。卸载后可回放，伪造来源与损坏历史失败 |
| A42 | 预算和故障注入对照 | 相同消息、声明与预算下比较原窗口、压缩边界、工具续调和用量。受理前取消、受理后断开、主动停止、存储失败、模型异常、压缩失败、重启恢复分别核对 Run、Stop、回调及释放次数 |
| A43 | 全新根、仅剩初始化记录、仅剩文件、缺待办、中断初装、旧根 | 干净初装与重启不重装，孤立文件拒绝，缺记录不补装。新版卡拒绝轮次字段。global/session 路径读写和显式模板结果不变，零自动状态消息和结算调用 |
| A44 | 介绍页、设置页、会话组件、替换和故障 | 无会话入口不能伪造会话。无 UI、损坏样式、单组件失败互不阻断。父子加载、重名、偏好排列、重装刷新与切换取消可验证。关闭能力不撤销 UI |
| A45 | 同一业务操作由两种组件发起，脚本按阶段取值 | 核对世界展示、状态、历史翻页、指定定义与模型、媒体、资源、插件脚本 full/effective、临时只读与关闭后的端口。无凭据泄露，越权管理和伪造目标失败 |
| A46 | 公开导出、依赖检查与协议唯一性 | 正反例覆盖第 3 节全部边界。所有正式输入通过同一版校验；引擎 ID 不再保留，旧入口不能调用。仅脚本模型的证据单列 |
| A47 | 共享变量与提前排除 | A 已注入，B 命中，指令、A、B 共用天气，A 独用记忆。天气一次，记忆零次，A 零正文求值。分别移除 B 和指令复验，保留任一仍可读。仅被过滤项的未声明引用不报错 |
| A48 | 成功引用与实际查询 | 同一材料分别为成功、失败、中断、过大占位、其他安装、不同 Thread。只过滤有效成功键。比较 SQL 投影、材料解析和 Worker 次数，空候选零工具查询，提前过滤和 admit 共用一次身份读取 |
| A49 | 安装到运行的状态变化 | 本地、GitHub、内置和离线预装均首次关闭。预检退出后零活跃实例。启用后未添加依赖仅 UI 和实际订阅可用。手动加入才装配，停用后下次跳过，重启保持，卸载后依赖报错且预设不变 |
| A50 | 摘要覆盖与保留区间 | 构造摘要前后、retainedInputEntryId、不同 throughEntryId 和同批重复。保留区间仍抑制，摘要仅覆盖的成功引用及 Context 可重命中。已提交历史不因关闭世界而消失，压缩和续调不重跑动态脚本 |
| A51 | 跨插件批量 read_skill 与脚本执行 | 同名技能按完整路径区分，批量结果逐文件写真实 ProviderRef。验证含禁用路径、脚本未授权、读取源码不执行、正常脚本续调、修订变化、取消、compact 无伪引用。无技能专用历史 |
| A52 | 主线、重新生成、命令、SDK、驾驶与行动建议 | 显式 ID 逐层一致。无有效选择时重试不删尾。受理前后切换预设，事件、历史、恢复、Hook、追踪使用原真实 ID。行动建议生成走包内 ID，点击发送走当前有效叙事 ID |
| A53 | 发行输入依赖顺序 | 旧快照被新校验器拒绝，禁止跳过。新版正式原件通过局部构建的校验器，固定后在独立检出离线完成资源构建。预装关闭、手动启用后生成和发送、重启及卸载不恢复 |
| A54 | 预设严格校验与自依赖 | 拒绝缺字段、字符串布尔值、all、重复 ID、对象条目、旧三数组、类型标志、Provider 字段。包内自身未列入时不隐式参与，未声明变量依赖在指令或存活正文定位失败，启用不改预设 |
| A55 | 身份边界与 useWorld | 两种 ID 编解码、同键隔离、非法前缀、缺 ID、流和 /context 回放。关闭世界后零世界推理内容查询、匹配和工具。脚本仍见绑定三项，组件世界数据和 UI 正常，必需变量失败，受保护读取走默认值 |

## 5. 计划文件树

相对 SillyRealms 仓库根目录。花括号为同目录文件组，目录行只改相关消费者。改名包含删除旧入口和更新引用，禁止保留转发文件。配置模块、页面、文案、文档及回归用例改名行列出目标路径。原有 Agent 执行核心与定义存储模块保持独立。具体内部拆分可调整。

```text
packages/
  contracts/src/
    {plugin,agent-ui,hooks}.ts                       修改  清单、能力引用及执行契约
    {session,session-events,stage,frame}.ts          修改  会话、事件、分页与组件身份
    {trace,observation,stream,media,assets}.ts       修改  来源、模型供应商与资源归属
  sr-plugin-sdk/src/{index,runtime,runtime.types}.ts 修改  脚本导出、阶段类型及断言
  sr-sdk/src/{index,types,services,hooks,runtime}.ts 修改  订阅、组件身份、局部状态与导出
  sr-sdk/src/{run-state,run-state.types}.ts          删除  世界轮次状态封装和断言
  sr-ui-compiler/src/{allowed,compiler}.ts           核对  两类来源编译与模块白名单
  sr-sdk/src/extensions.tsx                          修改  组件寻址及命令
  {contracts,sr-sdk,sr-plugin-sdk}/package.json      修改  同步发布版本
apps/server/
  AGENTS.md                                          修改  服务端长期职责与术语
  src/
    main/{compose,migrations,bootstrap,resources}.ts  修改  原生接线、新版建库基线
    main/initialize-resources.ts                      核对  初装待办和发行输入
    main/testing/index.ts                            修改  移除旧测试入口
    api/
      routes/session-providers.ts                    改名  session-ui.ts，组件加载和事件
      routes/{assets,plugins,threads,preferences}.ts  修改  绑定、目录、分页和历史
      routes/{agent,media,world-state,worlds}.ts     修改  目标、事件来源与实际所有者
      {app,binding,subscriptions,stream}.ts              修改  凭证签发、复验与发布
      asset-ticket.ts                                修改  资源凭证及失效
    infra/sqlite/{application,migrate}.ts            修改  Q1 同版异构布局拒绝
    infra/script/{worker.mjs,index.test.ts}          修改  签名提取与脚本调用
    infra/templates/{compiler.mjs,worker.mjs,runtime.test.ts}
                                                     修改  模板根、依赖与缺值诊断
    infra/templates/compiler.d.mts                  修改  依赖与位置声明
    platform/
      initialization/index.ts                        核对  数据根保护、待办和恢复
      plugins/instances.ts                           新增  迁入当前实例、退役、订阅与租约
      plugins/{snapshot,preinstall,archive,github}.ts 修改  预装和远端输入一致预检
      plugins/{manifest,files,index,installation}.ts 修改  多 Agent 校验、批量安装、登记、原生资源与替换
      plugins/{store,update}.ts                      修改  能力开关持久化，移除更新检查结果缓存
      plugins/{manifest.test,store.test,update.test}.ts 修改  声明、开关和检查行为正反例
      assets/index.ts                                修改  原生资源目录和修订
      plugin-runtime/provider.ts                     改名  capabilities.ts，绑定脚本回调
      plugin-runtime/{index,ports}.ts                修改  预检、调用与端口
      session-runtime/{extension,hooks,bind,index}.ts 修改  移出登记，按需选择并释放租约
      session-runtime/provider-events.ts             改名  plugin-events.ts，事件归属
      session-runtime/{ui,ui-selection,run,invoke,execution,run-completed}.ts
                                                     修改  目标、Agent 来源解析、UI、观测与回调
      session-runtime/{run-deleted,background-tasks,analysis}.ts
                                                     核对  删除、后台释放与受限追加推理
      agent/provider.ts                              改名  capabilities.ts，分项调用契约
      agent/{index,definition,execute,history,hooks,observe,model}.ts
                                                     修改  移除名单和二次筛选，更新诊断
      agent/context/{prepare,dedup,dedup.test}.ts    修改  变量、贡献及去重
      agent/inference/{budget,driver}.ts             修改  适配输入、保持预算与回放
      agent/tools/{select,result,model-name}.ts      修改  身份、结果、模型名
      skills/{index,discovery,catalog,tools,executor}.ts 修改  可见目录、脚本范围、按需读取与实际引用
      agent-definitions/{definition,index,template,store}.ts
                                                     改名  从 platform/presets/ 移入，保留表结构与 ID，统一定义解析
      agent-definitions/store.test.ts                改名  能力引用与数据库读写
      settings/index.ts                              修改  默认 Agent ID
      session-runtime/{hooks.test,ui-selection.test}.ts 修改  订阅租约、目标与偏好
      agent/{execute.test,tools/model-name.test}.ts   修改  时序、空工具与消歧
      session-runtime/selection.ts                   核对  输入框选择和模型互相独立
      sessions/{config,index,store}.ts               修改  JSON、查询和表约束
      threads/{index,types,record,run-data}.ts       修改  正式记录和写入边界
      threads/history/{boundary,contexts,window}.ts  修改  引用校验、分页和窗口
      threads/store/{schema,contexts,entries}.ts     修改  按有效范围投影，删除旧格式兼容
      threads/history/contexts.test.ts               修改  新版身份、损坏记录拒绝
      threads/{record.test,run-data.test}.ts         修改  正式记录和并发写入
      media/index.ts                                 修改  事件来源和模型信息
    world-provider/
      {index,run-state}.ts                           删除  引擎身份、注册及自动结算
      {variables,materials,mention,read-materials,provider.test}.ts
                                                     移至  world/capabilities/，调整按需读取和测试
      ui.ts                                          移至  world/read/ui.ts，世界声明与展示投影
    world/
      capabilities/index.ts                          新增  worldProvider 和静态描述、投影需求
      content/{stage-ui,stage-style,validation,world-card-version,prompt-template,state-validation,protocol.test}.ts
                                                     修改  卡片协议、正文编译、移除轮次定义
      store/{schema,index,saves,worlds}.ts           修改  存档三个字段、按列查询和关联校验
      read/index.ts                                  修改  替换全量 capture，保留样式与文件修订校验
      library/                                       核对  安装、替换、删除、远端卡片输入
      sessions/{index,create,list,replacement}.ts    修改  单处绑定、查询与替换
      sessions/run-state.ts、state/run.ts             删除  开局轮次状态初始化与读写
      state/{types,index,initial,paths}.ts            修改  清除轮次引用，保留两种现有存储
apps/web/
  AGENTS.md                                          修改  前端长期职责
  src/
    frame/{submission,submission.test,history,history.test}.ts
                                                     修改  发送和重试必填 ID，回放实际受理 ID
    frame/{channel,commands,loader,state,rule,commands.test,loader.test}.ts                 修改  命令身份、状态、加载与事件
    frame/{extensions,boundaries,layout,messages,locator,composer,SessionContexts}.tsx
                                                     修改  寻址、归属、分页与资料展示
    host/client/{index,session,sdk,world-sessions,session.test,sdk.test}.ts                     修改  删除调用覆盖
    host/client/{agent-definitions,agent-editor}.ts  改名  从 presets.ts、preset-editor.ts 移入
    host/shell/{App,AppShell,main}.tsx               修改  导航、路由和详情链接
    host/stage/AgentSelect.tsx                       改名  从 PresetSelect.tsx 移入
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
    host/pages/agent-definitions/                   改名  从 pages/presets/ 移入，编辑世界开关与插件排序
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
  release/prepare-preinstalled.mjs                    修改  正式原件校验，去除世界保留 ID
tests/
  plugin-extensions.test.ts                          新增  扁平能力、生命周期和选择
  agent-definitions.test.ts                          改名  从 preset-plugins.test.ts 移入
  {plugin-runtime,plugin-install,plugin-uninstall,skills}.test.ts
                                                     修改  多 Agent 交付与调用、插件、技能和工具回归
  provider-run-data.test.ts                          改名  plugin-run-data.test.ts，写入和归属
  {session-events,session-runtime,session-ui,thread-context}.test.ts
                                                     修改  事件、UI、历史和写入
  world-provider.test.ts                             改名  world-capabilities.test.ts，三类能力回归
  world-run-state.test.ts                            删除  通用写入断言迁入对应测试
  {world-saves,world-state,world-library,server-assets,server-media}.test.ts
                                                     修改  存档、保持状态 CRUD 和资源归属
  {server-flow,default-choices,preinstall}.test.ts    修改  空插件调用和默认选择
  baseline/worlds.test.ts、visual/compare.mjs          修改  作品样本与视觉入口
  {database-migrations,distribution,app-update}.test.ts 修改  新基线和发行输入
  fixtures/world-provider/                           改名  world-capabilities/，删除伪插件
  fixtures/{session-sources,world,content,server}.ts  修改  按实际来源生成夹具
  fixtures/{extensions,plugins}/、fixtures/columns.json 修改  新脚本入口、订阅、版本和新布局
  stage/{bridge,command-sources,plugins,world,skills,assets,thread-context,live-state,world-state-notice}.spec.ts
                                                     修改  双来源浏览器验收
  product/agent-definitions.spec.ts                  改名  从 preset-plugins.spec.ts 移入
  product/{new-preset,plugin-capabilities,plugin-install,plugin-uninstall,observation,skills,session-components,pages,world-state}.spec.ts
                                                     修改  批量安装确认、用户库、管理界面与追踪
  release/standalone.test.mjs                        修改  独立发行验证
  release/{extensions,restore,content}.test.ts                         修改  发行集成
  release/world-provider.test.ts                     改名  release/world-capabilities.test.ts
docs/
  {architecture,authoring}.md                        修改  插件模型与作者示例
  runtime/models-and-agents.md                       改名  模型与 Agent 定义
  runtime/{plugins,session-runtime,stage,server,trace}.md
                                                     修改  公开契约及行为
  runtime/world-provider.md                          删除  有效业务说明归入 world.md
  runtime/world.md                                   修改  世界能力、存档和 UI
  release/{README,cutover}.md                        修改  发行矩阵和干净根
AGENTS.md、README.md、README.zh-CN.md                                  修改  实施后长期边界、公开示例与术语
pnpm-lock.yaml                                       核对  仅随工作区引用变更
```

## 6. 实施后验证与恢复

### T10 至 T12 的构建依赖

[根构建](../../tools/cli/index.mjs) 先执行工作区 build，再由 [build-resources](../../tools/release/build-resources.mjs) 逐件调用 verifySnapshot。根 pnpm test 也会先跑完整构建。另一方面 [prepare-preinstalled](../../tools/release/prepare-preinstalled.mjs) 导入的 [server/preinstall](../../apps/server/package.json) 在 Node 下指向 dist/platform/plugins/snapshot.js。因此先局部编译新版校验器，再固定新版原件，最后完整构建。以下均为未来实施命令。

1. **T10 局部检查**　从干净检出安装锁定依赖。递归过滤 server 及其依赖构建，只产出工作区包。核对 [snapshot](../../apps/server/src/platform/plugins/snapshot.ts) 的编译版本。可运行不依赖发行输入的单元测试、架构和类型检查。不得复用旧 dist。

```sh
pnpm install --frozen-lockfile
pnpm --filter '@sillyrealms/server...' build
pnpm lint
pnpm typecheck
```

2. **T11 受控更新**　现有正式快照 0.0.3 采用旧清单。独立作者需要在已发布原件中提供包内 suggestions 定义，useWorld=false、plugins=[]、install=false，将输出预算放在定义中。components/generation.js 删除 tools 和 options.maxOutputTokens 覆盖，ActionSuggestions.tsx 生成时显式使用包内 ID，实际发送时显式传有效叙事 ID。核验安装预览、手动建议、缓存失效、点击发送及协议版本。以下联网命令仅用于更新发行输入，不属于普通构建。

```sh
node tools/release/prepare-preinstalled.mjs SillyRealms/action-suggestions
```

核验正式 Release、发布者、仓库 ID、提交、清单、内容、SDK、授权与 SHA-256。脚本会选择最新发布，检查实际取得的版本与预期一致。仅纳入审核通过的原件、manifest 锁和相应 rights 记录。缺少原件或不匹配时 T11 受阻，继续不依赖发行资源的测试，禁止使用邻库开发包、手改 ZIP 或跳过校验。

3. **T12 干净检出**　从包含已锁定快照的完整变更重新检出，安装依赖后普通构建无需在线获取插件。使用隔离数据根执行以下联合验证，文件名为改名后目标。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm exec vitest run tests/plugin-extensions.test.ts tests/world-capabilities.test.ts tests/world-saves.test.ts tests/world-state.test.ts tests/plugin-install.test.ts tests/agent-definitions.test.ts tests/plugin-runtime.test.ts tests/session-events.test.ts tests/session-ui.test.ts tests/plugin-run-data.test.ts tests/skills.test.ts tests/thread-context.test.ts
pnpm test
pnpm test:stage
pnpm test:product
```

### 数据库和恢复

[应用库](../../apps/server/src/main/migrations.ts)参数以[唯一版本表](contracts.md#versions)为准，恢复方式见 [Q1](questions.md#q1)。采用单一新版基线，完整建表，空升级步骤。同步[会话表约束](../../apps/server/src/platform/sessions/store.ts)、[会话查询并删除按插件读取绑定的 SQL](../../apps/server/src/platform/sessions/index.ts)、[全局开关与安装元数据](../../apps/server/src/platform/plugins/store.ts)、`agent_definitions.document` 与历史引用、发行清单范围。不得生成旧库迁移步骤。删除仅为无键旧贡献设计的兼容投影。

分别构造 A21 的独立数据根，记录启动结果、文件摘要和必要的只读校验。失败时保留现场，停止错误版本，使用匹配应用和完整数据根的副本在隔离环境中恢复，核验后再决定后续操作。不删除、覆盖或自动重建原库。验证预检失败不发布，正常升级失败按已有机制处理。异常中断不要求跨文件和数据库一致性恢复。

### T12 协议与发行复核

- 标准模板保持外层模板 ID、三个节点和预算，改变量根及 useWorld=true、plugins=[]，见[例 8](examples.md)。更新模板发布版本与摘要。扫描全部预装卡。驾驶作品的 state.session.find 改用 world 根，DrivingStage 改读 useSRWorld().openingId 并显式传有效 agentId，保留 query/update。
- 同步桌面、Android 和独立服务消费的资源索引、数据库版本区间与协议。干净根离线首装后验证停用、卸载、重启、升级应用均不强制恢复，重装走全包预检。未来状态插件不在本次发行清单内。

按[目标版本](contracts.md#versions)核对清单、世界卡、Agent 定义、Frame、两套 SDK 和 Contracts。当前 [Frame](../../packages/contracts/src/frame.ts) 为 10。旧端直接拒绝。检查 [build-resources.mjs](../../tools/release/build-resources.mjs) 现有世界卡 1.0 硬编码，确保新版导入、预装与发布一致。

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
