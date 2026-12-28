# 插件扩展重构实施与验收

[设计主文](design.md) · [契约与示例](contracts.md) · [待确认问题](questions.md)

Beta 计划，尚未实施。以下复用原稿任务编号，评审建议增加 T0，并拆分 T4。复选框表示未来实施状态。本次交付仅包含方案文件。

## 1. 实施顺序

在插件扩展范围内允许破坏性重构。直接替换旧实现和数据结构，使用同一套新契约完成构建、验证和交付。先补目标契约测试，再改实现。无需维持旧版可运行或可升级。受待确认问题影响的行为按最终结论回填测试和契约。

- [ ] **T0　协调数据库与发行输入**。先处理 [Q1](questions.md#q1)、[Q2](questions.md#q2)，核对相邻计划的协议版本和已有正式原件。确定唯一建库基线、发行范围、行动建议是否随包预装、首个完整构建需要的输入。未确认的建议不作为实施授权。
- [ ] **T1　冻结身份与契约**。依据[字段对照](contracts.md#2-字段对照与界限)区分插件、模型供应商、资源所有者及平台内置能力。确认 Q3–Q9 中涉及公开类型、失败时机和持久化的决定。同步 Contracts、两套 SDK、Frame、脚本类型及各层校验器，建立正反例。完成时身份无歧义，旧结构、混用和未知字段明确失败，模型及媒体协议不变。
- [ ] **T2　扁平化声明与导出**。依赖 T1。同步清单、静态目录、QuickJS 签名提取、适配器预检和实际调用路径，双向核对声明与导出，删除 `provider` 包装。分别验证纯变量、动态贡献、工具、Hook、UI、技能、设置和静态预设。非法包不发布，静态包不启动脚本，管理列表不执行用户代码。
- [ ] **T3　统一运行时登记**。依赖 T2。复用 Plugins 和 Session Runtime 实例表与租约。原生和脚本适配到同一登记，合并 `source`、`participant` 与登记参数的重复身份。Presets 只输出完整配置。验证同 ID 只有一个当前实例，替换失败不影响既有实例，旧任务和后台租约退出后才释放。纯事件插件无推理前置要求。
- [ ] **T4a　统一选择计算**。依赖 T3。Session Runtime 固定目标、模型、预设修订和插件实例，按插件合并各能力需求，输出单次选择结果及原因。用独立组合测试覆盖省略、空数组、整项替换、默认发现、不可用、重复、范围外和纯事件选择。删除 Agent 的来源二次过滤，预览不作为执行名单。
- [ ] **T4b　按能力绑定、准备与执行**。依赖 T4a。分发变量回调、动态贡献回调、工具候选、技能和订阅。Skills 直接提供主文、准入回调及助手。按 Q6 确定准入和最终声明，在受理前校验显式要求并复用候选。每个参与实例获取一次、最多绑定一次。显式冲突无正式轮且模型请求为零。区分失败、空贡献、去重和预算拒绝，声明与可执行工具一致。
- [ ] **T5　同步数据、模板与历史**。依赖 T1、T4b。更新会话 JSON、表约束及查询、预设目录与编辑、模板根与诊断、世界会话引用、上下文和工具历史。按 Q7 隔离草稿，按 Q9 实现分页、详情和窗口去重。保留原有索引、范围查询和有效写入时序。验证同名键隔离、关闭动态贡献仍可取变量、旧库拒绝且原文件不变。
- [ ] **T6　切换事件和观测**。依赖 T3、T4b。同步事件生成、SSE、控制消息、媒体来源、SDK 订阅、Frame 校验、诊断和追踪展示。平台、插件同名事件可分别订阅，插件不得伪造来源。验证过程、正式完成和全局删除的不同范围，保留模型字段。观测区分登记、可用、参与、调用、采纳及跳过原因。
- [ ] **T7　接通单一 UI 出口**。依赖 T1、T3、T5。世界引擎合并声明和索引，统一版本，提供实际的原生组件、资源与约定的数据端口。服务端核验逐项声明，签发和复验共用归属解析。Host 管理凭证、父子租约和回包。Frame 按目录加载，命令及局部状态按归属隔离。验证两种归属、换卡、更新、冲突、嵌套、异步过期和无卡片 UI。无需新增平台插槽或第二个 UI 来源。
- [ ] **T8　改造消费者与交付输入**。依赖 T4b–T7。更新编辑器、设置、预装作品、正式插件输入或独立发行边界、作者示例、三语文案及模块边界。同步构建脚本中世界卡版本断言。完成下方清理检查。保持原依赖方向和治理规则强度，正反例同时通过。
- [ ] **T9　独立交付验收**。依赖 T8。干净检出后使用锁定依赖和新版发行输入，按下文验证初始化、重启、安装、更新、执行、卸载、旧格式拒绝与恢复演练。记录未覆盖环境和发行阻碍。依赖的正式原件缺失时不能判定发行就绪。

## 2. 旧实现删除检查

- [ ] 删除扩展 Provider 的类型、导出、嵌套对象、注册接口、重复名单、旧方法路径、组件路由和测试专用入口。原文件删除或直接改名，无转发模块、弃用导出、同义包装或第二套登记机制。
- [ ] 删除旧模板根、旧事件来源、旧工具引用、旧会话 JSON 键、旧格式预设和无键贡献兼容读取。不得增加双读双写、自动补值、重试旧接口、旧格式导入器、数据搬运或运行时版本分流。
- [ ] 检索生产源码、SDK 导出、构建产物、发行输入、文档和正向示例，逐项核实 `PluginProvider`、`CapabilityProvider`、`ProviderCtx`、`worldProviderId`、`providerId`、`providers`、`provider`、`ref_id`、旧组件路径与旧协议常量。检查归档实际内容。保留模型供应商、媒体、第三方协议等无关语义。旧格式仅可出现在拒绝测试、已发布历史夹具、变更记录或历史评审材料中。
- [ ] 验证旧请求、旧清单、旧脚本导出、旧桥协议、旧模板、旧包与混用均失败。拒绝路径无错误替换、业务写入、旧库原地重建。受理前合法 Hook 的独立副作用按 Q7 单列核对。

## 3. 必须覆盖的场景

独立临时数据根、脚本模型和通用测试插件。平台测试验证通用协议与隔离，世界业务由世界模块验证，独立插件业务由所属项目验证。除结果外记录实际读取、调用次数、窗口边界、版本及副作用。

| 编号 | 场景 | 预期证据 |
| --- | --- | --- |
| A01 | A 有变量、同名工具和动态贡献，B 有同名工具，H 仅订阅 Hook | 单选 H 时仅 H 收过程事件。A 仅需变量时动态调用为零。工具按完整插件 ID 路由，模型名无冲突，回放一致 |
| A02 | 预设禁用、请求重新选择、范围内外、空数组与省略 | 按 Q3 逐项验证继承、覆盖、顺序、重复和不可用。拒绝不自动扩范围。预设修订和会话选择不被本次覆盖改写 |
| A03 | 纯 UI、纯设置、纯预设、纯技能、仅删除订阅和无会话临时调用 | 参与名单、租约与调用次数符合 Q4。静态展示不执行脚本。无会话缺少目标时不产生越界读取 |
| A04 | A 模板必需引用 B，B 未参与 | 受理和模型请求前失败，不自动启用 B。可选链、动态索引、默认值、禁用节点、局部同名、注释、字符串、正文和旧根位置符合 Q5 |
| A05 | 世界素材递归引用、关键词命中、未命中分支与循环 | 同一参与范围及绑定，依赖方法不重复执行，缺失位置可定位，用户消息、历史和供应商配置未改写 |
| A06 | 普通 Hook 延迟或抛错，能力返回非法、超时或取消 | 通知错误隔离。等待所选能力，显式要求失败不受理。同步返回、排队微任务、异步退出后端口不可继续使用 |
| A07 | 动态阶段未调用、成功为空、全部去重、临时保留、部分准入、全超预算、中止 | 对比受理前后草稿、历史、去重键和版本。成功空贡献和全去重保留合法写入。失败不影响其他插件，未执行不创建草稿 |
| A08 | Hook、变量和动态阶段并发写或删同一键，变量写后抛错或返回未声明键 | 按 Q7 检查可见值、版本、冲突、回滚和跨受理边界的行为。失败变量写入不泄漏。分别核验 RunData、PluginData 和事件 |
| A09 | 技能主文、工具、动态贡献分别关闭 | 关闭工具仍保留已选主文，关闭技能不生成助手，关闭动态贡献不误删技能。助手无法读取名单外路径、过期修订或越界脚本 |
| A10 | 显式技能超预算、唯一技能被拒、显式助手无文件、固定工具声明超预算 | 按 Q6 验证受理时间、拒绝原因、最终成本、模型声明和可执行集合，候选复用，不重复启动脚本 |
| A11 | 替换失败、执行中更新、同版本重装、停用、卸载、重装和取消 | 以实例标识、获取和绑定次数、后台任务数、活跃租约证明旧执行不改投新实例，释放后无泄漏，失败不替换 |
| A12 | 完成、停止、临时、删除及后台回调 | 仅成功正式轮收到完成通知。世界引擎没有状态输入时不误结算。删除成功只向当前全局登记通知一次。回调任务独立持有租约 |
| A13 | 平台、插件、媒体事件和模型供应商同名字段并存 | 按来源分别订阅，省略与数组简写按契约工作。外层 `pluginId` 不覆盖内层模型 `provider`。断线重连后控制消息不混入事件 |
| A14 | 同一目录内引擎与卡片同名命令、同名状态键、相似路径、冲突组件、插槽和规则 | 冲突拒绝，跨归属隐式嵌套拒绝。命令按实际所有者和登记实例分派，注销不转交。状态按 Q8 隔离，Frame 无凭证 |
| A15 | 引擎自有资源、插件数据、卡片资源和普通插件同名键 | 引擎实际读取自身组件与资源，卡片不能获得插件私有端口。同名键不映射到世界私有状态。无卡片 UI 仍可挂载引擎组件 |
| A16 | 世界 A → B → A、换包、旧凭证与在途批量加载 | 旧资源地址、旧绑定和过期异步回包失效。拒绝伪造所有者、路径、重复 ID、缺项及混合有效和无效批次。任一失败不交付部分结果 |
| A17 | 修改 UI 偏好、翻页、重启、更新插件与卸载来源 | 顺序和启停状态保留，按页加载与解析名称，卸载后显示原始 ID。内置技能不进入名称表，不重写全部历史 |
| A18 | 列表翻页期间新增、删除或压缩，历史键或工具对损坏 | 按 Q9 保持固定窗口或显式失效，无重复、漏项、错页。损坏数据明确报错，去重不读完整历史正文 |
| A19 | 固定选择，比较 0 与 50 个无关插件及长历史 | 比较实例获取、绑定、变量调用、脚本启动、素材正文读取和历史读取页数。允许目录查询，无关插件不触发脚本、正文读取或扩大窗口 |
| A20 | 清单、脚本、预设、请求、组件、模板、Frame 与历史的新旧混用 | 类型与运行时校验均覆盖。非法包不发布。旧路由不转发，旧端握手失败。模型与媒体原协议继续通过 |
| A21 | 空库、同版重开、低版、未来版、身份错误、同版本不同布局 | 比较拒绝前后文件、启动阶段与写入记录，按 Q1 验证拒绝和恢复。已有数据根不被覆盖 |
| A22 | 独立工作区全流程与正式输入 | 按 Q2 验证首装、重启、安装、更新、执行、卸载及再次启动。记录来源、授权、哈希和签名验证范围 |

## 4. 计划文件树

相对 SillyRealms 仓库根目录。花括号为同目录文件组，目录行只改相关消费者。改名包含删除旧入口和更新引用，禁止保留转发文件。条件项按 Q1–Q9 确认结果执行。具体内部拆分可调整。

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
    main/{compose,migrations}.ts                     修改  原生接线、新版建库基线
    main/testing/index.ts                            修改  移除旧测试入口
    api/
      routes/session-providers.ts                    改名  session-plugins.ts，组件加载和事件
      routes/{assets,plugins,threads,preferences}.ts  修改  绑定、目录、分页和历史
      routes/{agent,media,world-state}.ts            核对  目标、事件来源与实际所有者
      {binding,subscriptions,stream}.ts              修改  凭证签发、复验与发布
      asset-ticket.ts                                核对  资源凭证及失效
    infra/sqlite/application.ts                      核对  Q1 同版异构布局拒绝
    infra/script/{worker.mjs,index.test.ts}          修改  签名提取与脚本调用
    infra/templates/{compiler.mjs,worker.mjs,runtime.test.ts}
                                                     修改  模板根、依赖与缺值诊断
    platform/
      plugins/{manifest,files,index,installation}.ts 修改  静态校验、登记、原生资源与替换
      plugins/{manifest.test,store.test}.ts          修改  声明及存储正反例
      assets/index.ts                                核对  原生资源目录和修订
      plugin-runtime/provider.ts                     改名  capabilities.ts，绑定脚本回调
      plugin-runtime/{index,ports}.ts                修改  预检、调用与端口
      session-runtime/{extension,hooks,bind,index}.ts 修改 插件登记、租约、选择与绑定
      session-runtime/provider-events.ts             改名  plugin-events.ts，事件归属
      session-runtime/{ui,ui-selection,run,invoke,execution,run-completed}.ts
                                                     修改  目标、UI、观测与回调
      session-runtime/{run-deleted,background-tasks,analysis}.ts
                                                     核对  删除、后台释放与受限追加推理
      agent/provider.ts                              改名  capabilities.ts，分项调用契约
      agent/{index,definition,execute,history,hooks,observe,model}.ts
                                                     修改  移除名单和二次筛选，更新诊断
      agent/context/{prepare,dedup,dedup.test}.ts    修改  变量、贡献及去重
      agent/inference/{budget,driver}.ts             修改  准入、预算与工具回放
      agent/tools/{select,result,model-name}.ts      修改  身份、结果、模型名
      skills/{discovery,tools}.ts                    修改  技能元数据、主文及助手
      presets/{definition,index,template,store}.ts   修改  完整定义、目录与模板
      sessions/{config,index,store}.ts               修改  JSON、查询和表约束
      threads/{index,types,record,run-data}.ts       修改  正式记录和分阶段草稿
      threads/history/{boundary,contexts,window}.ts  修改  引用校验、分页和窗口
      threads/store/contexts.ts                      修改  按页投影，删除旧格式兼容
      threads/history/contexts.test.ts               修改  新版身份、损坏记录拒绝
      threads/{record.test,run-data.test}.ts         修改  正式记录和并发草稿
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
    host/client/{session,sdk,presets,preset-editor}.ts 修改 请求和字段读写
    host/client/{agent,trace,assets}.ts              核对  调用、观测和资源
    host/stage/providers.ts                          改名  components.ts，加载与释放
    host/stage/channel.ts                            修改  只接受新版 Frame
    host/stage/{StageHost,ComponentPanel,PackageView}.tsx
                                                     修改  UI 选择与资源绑定
    host/stage/trace/                                修改  追踪来源和采纳情况
    host/pages/{plugins,presets,worlds}/             修改  管理页面和变量提示
    ui/i18n/locales/                                 修改  三语文案
distribution/
  builtin/templates/narrative-template.json          修改  模板根名与版本
  preinstall/worlds/driving/world.json               修改  作品模板与内容协议版本
  preinstall/worlds/driving/components/DrivingStage.tsx.txt
                                                     修改  新版会话配置读取
  preinstall/plugins/sillyrealms--action-suggestions.zip
                                                     条件  Q2 确认后替换正式原件或移出预装
  {manifest,rights}.json                             修改  发行输入与授权记录
  README.md                                          修改  协议版本和预装口径
tools/
  architecture/{modules,check.test}.mjs              修改  路径及正反例，不放宽边界
  release/build-resources.mjs                        修改  世界卡 1.1 断言及发行输入校验
  release/{update-manifest,update-manifest.test}.mjs 修改  仅声明新版库支持范围
  release/prepare-preinstalled.mjs                    核对  Q2 正式原件准备流程
tests/
  plugin-extensions.test.ts                          新增  扁平能力、生命周期和选择
  {plugin-runtime,plugin-install,plugin-uninstall,preset-plugins,skills}.test.ts
                                                     修改  插件、技能和工具回归
  provider-run-data.test.ts                          改名  plugin-run-data.test.ts，草稿和归属
  {session-events,session-runtime,session-ui,thread-context}.test.ts
                                                     修改  事件、UI、历史和草稿
  world-provider.test.ts                             改名  world-plugin.test.ts，原生插件回归
  {world-run-state,world-saves,server-assets}.test.ts 修改  世界数据和资源归属
  {database-migrations,distribution,app-update}.test.ts 修改 新基线和发行输入
  fixtures/                                          修改  按所有者更新通用夹具
  stage/{bridge,command-sources,plugins,world,skills,assets,thread-context}.spec.ts
                                                     修改  双来源浏览器验收
  product/{plugin-capabilities,preset-plugins,observation}.spec.ts
                                                     修改  管理界面与追踪
  release/extensions.test.ts                         修改  发行集成
  release/world-provider.test.ts                     改名  release/world-plugin.test.ts
docs/
  {architecture,authoring}.md                        修改  插件模型与作者示例
  runtime/{plugins,session-runtime,stage,models-and-presets,server,trace}.md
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
pnpm exec vitest run tests/plugin-extensions.test.ts tests/plugin-runtime.test.ts tests/session-events.test.ts tests/session-ui.test.ts tests/plugin-run-data.test.ts tests/skills.test.ts tests/thread-context.test.ts
pnpm test
pnpm test:stage
pnpm test:product
```

### 数据库和恢复

[应用库](../../apps/server/src/main/migrations.ts)当前为 V8。原稿 V9 参数及跨方案冲突见 [Q1](questions.md#q1)。采用最终确认的单一新版基线，完整建表，空升级步骤。同步[会话表约束](../../apps/server/src/platform/sessions/store.ts)、[按插件读取的 SQL](../../apps/server/src/platform/sessions/index.ts)、预设与历史引用、发行清单范围。不得生成旧库迁移步骤。删除仅为无键旧贡献设计的兼容投影。

分别构造 A21 的独立数据根，记录启动结果、文件摘要和必要的只读校验。失败时保留现场，停止错误版本，使用匹配应用和完整数据根的副本在隔离环境中恢复，核验后再决定后续操作。不删除、覆盖或自动重建原库。失败的插件更新须保留原可用实例，验证修正后的包能够再次安装。

### 协议与发行

按[目标版本](contracts.md)核对清单、世界卡、预设、Frame、两套 SDK 和 Contracts。当前 [Frame](../../packages/contracts/src/frame.ts) 为 10。旧端直接拒绝。检查 [build-resources.mjs](../../tools/release/build-resources.mjs) 现有世界卡 1.0 硬编码，确保新版导入、预装与发布一致。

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
