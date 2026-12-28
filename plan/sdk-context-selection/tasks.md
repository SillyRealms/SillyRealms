# Agent 调用与预设改造及验收

**Beta，全部待实施。** [设计](design.md) · [接口样例](api.md) · [基线差异](problem.md)

下列任务按依赖拆分，最终一次切换，不发布中间兼容接口。使用独立临时数据根、合成剧情、脚本模型和通用测试来源。平台测试验证公开契约与隔离，业务提示词、补丁解析和命令体验在所属实现侧验证。

## 实施顺序

### T1 统一公开契约

- [ ] 在 Contracts 建立共用字段、严格嵌套对象和三种互斥请求。区分 SDK 控制参数、Frame 传输参数、HTTP 路径和正文。先检查路径冲突，再拼装目标，避免合并对象时掩盖错误。
- [ ] 同步 SDK、Frame、Host、HTTP、插件 SDK、Hook 和观测模式。按 `mode` 区分 `run` 的 `input` 和两种临时任务的 `messages`。Provider 和过程 Hook 中，`execute` 有固定 Thread 和只读轮次端口，`complete` 没有 Thread、历史或轮次端口。去掉请求旧字段和旧类型入口，保留服务端完成回调自己的受限契约。
- **验收**　[接口样例](api.md)在相应层通过。覆盖空白 ID、空输入、空消息数组、工具角色、嵌套未知字段、重复引用、`threadId: null`、伪造会话、错误控制参数和旧请求。请求校验失败时没有实例绑定、受理和模型调用。

### T2 切换预设库和数据库基线

- [ ] 依赖 T1。实现[新版定义](design.md#2-预设与组合规则)校验与完整读写，保留显式 `false` 和空名单。校验固定名单与逐来源禁用项互斥。库内禁用保留前缀，系统标准 ID 改为 `main`。统一模板、默认设置、创建会话、复制、恢复和导入导出。
- [ ] 当前 [数据库计划](../../apps/server/src/main/migrations.ts)基线和当前版本均为 8。将两者同步设为同一新版本，发布新版完整建表定义，不登记从 8 升级的步骤。使用现有身份检查先拒绝旧库，再执行初始化或资源登记。保留已发布夹具及通用迁移基础设施。
- **验收**　空数据根初始化一次，同版重开不重置用户配置。旧版、未知版本、残缺库和非空外来目录均拒绝，核对旧库文件内容和目录无损。验证预设修订冲突、引用保护、标准恢复以及固定名单存取后的顺序和空值。不得把旧工作区清空再试。

### T3 将包内预设与用户库分离

- [ ] 依赖 T1、T2。清单支持可省略的 `agents[]`。逐份校验 ID、声明与正文一致性、包内路径及重复项。仅含有效预设的包可登记。移除单数 `agent`、安装写库、预设覆盖确认与引用影响路径。
- [ ] Plugins 持有随包发布的已验证定义，Presets 负责格式解析和完整 ID 查找。组合根注入只读查询，库的默认选择与运行时解析分开。更新校验完整后一次替换，失败仍使用旧登记。包内定义与参与插件分别取用。
- [ ] 将 Provider 能力声明、目录、脚本导出与实际调用、原生实现、绑定需求、草稿阶段、事件诊断、管理 UI 和测试统一为 `dynamicContext`。保留预设预算 `context`、历史记录类型 `context` 和模板命名空间 `providers` 的原有含义。
- **验收**　覆盖零份、多份、跨包同短 ID、非法路径、定义缺失、单份损坏、停用、热更新、重启、卸载和并发调用。验证其他组件按完整 ID 调用、所属插件零回调、默认与输入框无包内项、库无额外记录，历史轮仍能展示原 ID。

### T4 解析一次选择并绑定参与者

- [ ] 依赖 T1–T3。Session Runtime 固定会话、模型、预设修订和目标。保留完整子配置到请求解析时，按可用目录 → 本次参与插件 → 动态上下文与技能 → 助手候选及工具名单的顺序解析。记录选择来自预设还是请求。按来源合并绑定并订阅 Hook，支持纯事件实例。
- [ ] 语法错误、范围冲突和显式不可用分别诊断。默认发现可跳过可选项。执行前能确定的错误在受理前返回，已受理后的运行期失败按正式停止处理。移除旧的二次交集。所有退出路径释放绑定和读写租约，后台完成回调独立持有原实例到结束。
- **验收**　逐行执行[组合矩阵](#组合矩阵)。检查每个来源至多绑定一次，未参与来源无调用、无端口。覆盖换会话、换模型、改预设和热更新，已开始的请求不切换目标。

### T5 按模板依赖读取变量

- [ ] 依赖 T4。复用 EJS 和现有 Acorn 解析结果，收集启用节点与可达素材的来源、静态路径和动态访问标记。沿素材引用递归去重，防止循环。缓存有界并关联内容修订，分析阶段不执行模板。动态访问只在参与范围内保守加载。
- [ ] 按固定修订读取素材与变量，渲染实际必需值缺失时失败。变量阶段与动态贡献阶段分别控制数据端口。保留正式轮变量草稿和动态贡献采纳规则。禁用节点、用户消息、历史和技能正文不产生模板依赖。
- **验收**　覆盖注释、字符串、可选链、解构、跨节点别名、动态下标、条件未命中、跨来源引用、循环、缺值和超时。记录长素材与大量无关插件下的扫描数、变量回调次数和缓存命中。关闭新增资料后仍能渲染所需变量。

### T6 共用消息组装、预算和推理循环

- [ ] 依赖 T4、T5。正式轮获取指定 Thread 写租约，`execute` 只取得固定上界的读取窗口，`complete` 不打开历史。先验证目标存在。将本次输入规范化为有序消息，向 Provider 提供有角色的任务消息，按本次消息匹配素材，不拼成一条伪造的用户输入。
- [ ] 统一准备、去重、技能注入、预算、压缩、推理、工具续调、用量和进度。将整组本次消息计入固定输入，沿用模型、预设与请求的输出上限约束。只有正式轮取得记录器。移除舞台 `complete` 仅直发模型的分支，保留服务端完成回调的单次受限请求。模型适配器校验调用方消息顺序和工具声明。
- [ ] 统一临时任务的流式处理。区分已受理正式任务与断连取消的临时任务。只有成功正式轮派发 `run.completed`，不把过程事件、删除事件或受限回调混作三种公开方法。
- **验收**　按[消息顺序](design.md#3-模型收到什么)逐条比较模型输入和工具续调。跨分支、并发追加、窗口被删除、超预算、压缩失败、模型截断、取消、超时和断连均有断言。临时任务前后正式记录、摘要、用量、检查点、轮次状态不变。`complete` 的历史、去重查询和 RunData 访问次数均为零。

### T7 接通尾轮变量修正

- [ ] 依赖 T6。解决[来源差异](problem.md#手动修正的两个独立问题)。建议由组合根为世界引擎自身的可信组件绑定接入状态所有者的读写操作，仍使用 `session.runData.get/set`。从服务端绑定识别所有者，固定授权键与唯一存储记录。世界卡组件、同名插件和普通插件不得取得该身份。禁止客户端提交命名空间、跨来源直读、删除绕过或再存一份状态。
- [ ] 业务前端固定会话和相邻两轮，读取两份记录，只把上一轮查询值、定义、规则和偏好放入任务。等待 `execute` 终态，校验并合并。提交前检查取消和原目标。服务端所有者在同一事务内校验归属、已完成且空闲的物理尾轮、字段定义、记录存在与版本，成功后再通知。复用 Threads 尾轮检查和版本写入。普通插件的其他 RunData 键保留各自语义。
- **验收**　复现 [500 → 400 文](design.md#4-手动修正当前轮变量)，断言任务指令没有误存的 300 文，库存不变。另测上一轮迟到结算、缺上一轮、缺任一记录、非法字段或数值、空补丁、截断、取消、生成中、删除重生成和自动结算抢先写入。失败无写入，响应丢失只重读。不得依赖观测、原请求快照或额外 Agent 接口。

### T8 切换调用方与作者工具

- [ ] 依赖 T1–T6。主输入框和重新生成在提交前固定有效预设和 Thread，缺少预设时禁止提交，重新生成应在删除前检查。命令与组件走同一受限桥。预设编辑器支持默认开关、逐插件配置、固定名单与排除项互斥，变量仅显示依赖提示。安装页显示包内预设，不再提示覆盖用户库。
- [ ] 核对发行模板和预装包。独立插件在所属仓库更新并测试，使用正式交付的新版包核对发行清单与授权。平台不导入相邻仓库源码，不直接修改归档或为旧调用加适配。
- **验收**　双来源浏览器覆盖组件、命令、输入框、重新生成、切换会话及取消，确认绑定令牌不进入 Frame。检查桌面与窄屏、明暗主题和列表缺项。新工作区从发行输入启动，验证实际调用符合新契约。

### T9 联合验收与恢复演练

- [ ] 依赖 T7、T8。按实际契约更新运行时文档、作者示例、数据库交付说明和发生职责变化的模块规范。核对架构检查，避免 Agent 依赖具体插件、状态字段或业务命令。
- [ ] 在主仓库根目录运行 `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:stage`、`pnpm test:product` 和 `pnpm test:release`。在隔离数据根验证新版拒绝旧库、同版重开、旧版使用原库恢复。记录脚本模型、真实浏览器和实际外部服务各自覆盖范围。
- **验收**　每组附请求、预设与来源修订、实际模型消息和工具、回调与摘要次数、读写范围、执行前后数据差异和资源释放情况。诊断仅用测试数据，不记录凭据。未覆盖环境单列，不能将模拟证据当作真实供应商验证。

## 组合矩阵

设 A 和 B 各有同名工具 `lookup`，H 只订阅事件。A 提供模板变量及技能 S。除特别注明外，预设默认启用全部来源，指令不依赖任何插件。表中简写对应实际 ID 和复合引用。

| 场景 | 必须观察到的结果 |
| --- | --- |
| 所有名单省略，默认开启，B 显式关闭 | A 和 H 参与，B 零回调，新可用插件随目录进入 |
| 默认关闭，仅 A 显式开启 | 只选 A，新安装插件不进入 |
| 请求仅选 B，预设对 B 禁用动态贡献和一个工具 | B 进入，未覆盖的子配置继续生效。显式重选 B 的这两项可覆盖预设 |
| 请求仅选 H，其余三项为空 | H 收到实际过程事件，无工具、技能或动态注入 |
| `plugins: []` | 插件回调数为零。若启用指令要求 A 的变量则失败 |
| 三项能力为空，保留参与者，指令引用 A | 变量可用，过程 Hook 保留，历史资料保留，无新增贡献 |
| 仅选 A，预设固定名单含 B | 过滤预设中 B 的项。请求显式指定 B 的工具则为 `INVALID_AGENT_SELECTION` |
| 显式选择停用插件、缺失技能或无会话时指定会话能力 | `CAPABILITY_UNAVAILABLE`，不尝试其他来源 |
| 固定或显式技能 S，`tools: []` | 仍有技能主文，无助手或普通工具 |
| `skills: []`，工具默认发现 | 没有技能主文或助手，其他允许的工具可用 |
| 选 S，工具只列 A 的 `lookup` | 只有该工具，无 B 的同名工具和技能助手 |
| 选两份技能，名单与发现顺序相反 | 主文按名单排列，助手只访问入选且修订有效的技能 |
| 成功、停止、拒绝的正式轮及两种临时任务 | 仅成功正式轮向已参与且订阅的实例各派发一次 `run.completed` |

## 计划文件树

相对主仓库。花括号列出同目录文件。标记表示后续计划，本次未修改实现。删除项为文件内旧逻辑，保留仍有调用方的受限能力。

```text
packages/
  contracts/src/
    {agent-ui,frame,stream}.ts                     修改  严格方法、桥和进度类型
    {plugin,hooks,observation,trace}.ts            修改  清单、事件身份和观测
  sr-sdk/src/{types,services}.ts                   修改  三种请求、控制参数和结果
  sr-plugin-sdk/src/{runtime,runtime.types}.ts     修改  Provider 和只读端口类型断言
apps/server/src/
  main/{compose,migrations}.ts                     修改  接线和新版数据库基线
  api/
    routes/{agent,preferences,plugins,threads}.ts  修改  目标、目录与来源绑定
    {response,stream}.ts                           修改  选择诊断与流式错误
  infra/templates/{compiler.mjs,compiler.d.mts}     修改  模板依赖元数据
  platform/
    presets/{definition,index,store,template}.ts    修改  新格式、完整读写和标准 ID
    presets/{index,store}.ts                       删除  安装覆盖、冲突预检和旧投影
    plugins/{manifest,files,installation,index}.ts 修改  多份定义、生命周期和包校验
    plugin-runtime/{index,ports,provider}.ts       修改  脚本方法、作用域与端口
    session-runtime/selection-plan.ts              新增  四项覆盖解析及显式诊断
    session-runtime/{run,invoke,bind,extension}.ts 修改  目标、实例和能力绑定
    session-runtime/{hooks,execution}.ts           修改  订阅和执行身份
    agent/{definition,provider,execute,hooks}.ts   修改  共用有序消息与生命周期
    agent/{complete,index}.ts                      删除  旧直发入口，保留 completeMessages
    agent/context/{prepare,dedup,history}.ts       修改  组装与历史边界
    agent/inference/{budget,driver,request}.ts     修改  固定输入预算、模型与续调
    agent/tools/select.ts                          修改  工具引用和不可用诊断
    skills/tools.ts                                修改  技能顺序、主文和助手工具
    models/providers/pi.ts                         修改  校验临时消息序列
    threads/{index,run-data,store/run-data}.ts     修改  草稿阶段与条件写入
    trace/{lifecycle,recorder}.ts                  修改  调用、阶段和选择观测
  world/sessions/run-state.ts                      修改  受信来源的既有状态读写与校验
  world-provider/{index,materials,mention,ui}.ts    修改  资料依赖、消息匹配和组件归属
  world-provider/ui/UpdateState.tsx                新增  业务侧手动修正调用与反馈
apps/web/src/
  frame/{submission,submission.test}.ts            修改  显式目标和重生成检查
  host/client/{sdk,agent,presets,preset-editor,plugins}.ts
                                                   修改  路径、传输和管理契约
  host/pages/presets/{PresetLibraryPage,PresetPlugins,InstructionList}.tsx
                                                   修改  预设编辑和依赖提示
  host/pages/plugins/{PluginInstall,PluginCapabilities}.tsx
                                                   修改  包内定义和能力展示
distribution/
  builtin/templates/narrative-template.json        修改  新标准模板
  {manifest,rights}.json                           核对  新版交付输入与授权
tests/
  agent-selection.test.ts                          新增  组合矩阵和副作用
  {agent-threads,model-agent,provider-run-data,thread-context,skills}.test.ts
                                                   修改  目标、历史、工具和轮次边界
  {preset-plugins,plugin-install,plugin-runtime,plugin-uninstall}.test.ts
                                                   修改  预设与包的独立生命周期
  {default-choices,initialization,database-migrations,distribution}.test.ts
                                                   修改  空库、拒绝旧库和发行输入
  {run-completed-hook,trace,session-events,world-run-state}.test.ts
                                                   修改  事件、观测和所有者事务
  stage/{bridge,composer,extension-command,regeneration}.spec.ts
                                                   修改  双来源真实提交与取消
docs/
  authoring.md                                     修改  新作者示例
  runtime/{models-and-presets,plugins,session-runtime,server,stage,trace,world-provider}.md
                                                   修改  运行时行为与公开契约
  release/cutover.md                               修改  Beta 基线和恢复
apps/{server,web}/AGENTS.md                        修改  更新变化的长期职责边界
```
