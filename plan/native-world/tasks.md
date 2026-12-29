# 世界原生化实施清单与验收

[独立设计](design.md) · 此文件为待执行任务。以本稿为独立变更集，主项目、插件项目分别验证。中间提交可以在独立开发分支分步完成，完整切换前不发布。不依赖其他方案，也不建立双协议过渡层。

## 1. 执行顺序

```mermaid
flowchart LR
  A[T1 契约] --> B[T2 存档]
  B --> C[T3 状态]
  B --> D[T4 世界叙事]
  C --> D
  B --> E[T5 视图和资源]
  C --> F[T6 共享状态端口]
  D --> F
  E --> F
  D --> G[T7 移除引擎]
  E --> G
  F --> G
  F --> H[T8 独立结算插件]
  G --> I[T9 发行与文档]
  I --> J[T10 综合验证]
  H -.独立组合验收.-> J
```

### T1　固定破坏性契约和验收样例

- [ ] 新增 SourceRef、状态目标、全量快照、严格请求守卫、世界会话投影、原生选择和通知结构。世界卡、预设建议 2.0，插件清单 0.2，Frame 11。核对版本占用后一次锁定到共享常量和所有入口。
- [ ] 建立最小新协议验收卡。包含可选角色、受限开局、三种资料、三种状态、同名组件与资源。建立通用测试插件和无插件运行环境。禁止依靠真实结算插件实现平台断言。
- [ ] 负例覆盖旧协议、owner 字段、provider 绑定、路径提交、伪造来源、缺版本、未声明权限。保留模型供应商 provider 和独立的插件推理契约。
- [ ] 验收标准为 Contracts、Host、Frame、SDK 和服务端读写同一组样例，错误在产生副作用前被拒绝。

### T2　世界存档持有唯一绑定

- [ ] 调整新库基线，world_sessions 添加非空角色和开局引用。去掉运行配置 provider 的持久化、查询及校验。按新数据根初始化，不改写历史迁移步骤和历史夹具。
- [ ] 改造建档、进档、另存、替换检查与删除。建档原子提交会话、绑定、主线、开局和初值。此步保留现有初值写入，T3 在同一事务替换存储格式。WorldRead 仅凭服务端授权的 sessionId 读取绑定。更新 UI 的选卡修订和开局选择。
- [ ] 验收覆盖非法角色、错误开局、修订变化、同卡两档、不同安装、模型未选、预设失效、逐步故障回滚、旧库拒绝打开且无写入。

### T3　实现状态整份 CRUD

- [ ] 统一 global、session、run 的版本、全量校验、等值比较、删除标记及提交后通知。移除读写路径的 API、返回类型与补丁算法。保留作者规则声明校验。
- [ ] Threads 增加固定历史上界内定位最近非空 JSON 行的只读操作，以及宿主在 accept 原子插入初始行的能力。普通 RunData 查询、版本与插件草稿语义保持独立。宿主初始键和扩展草稿键不允许碰撞。
- [ ] 验收覆盖版本 0 创建、覆盖、同值重放、对象键换序、数组顺序、晚到旧请求、删除后重建、未来版本、回滚无通知、读空与字段 null、失效修订、跨档越权。确认最新查询不按写入时间排序。

### T4　接通 World Agent 与一次运行

- [ ] 移动变量投影、关键词、资料目录、读取工具与临时状态消息到世界业务。模板支持 world 根，标准预设启用独立选择。预设编辑器展示四项选项，保留插件自己的选择。
- [ ] 组合根向 Session Runtime 注入调用准备函数。固定历史、状态和实例，按顺序组装，复验后受理，捕获完成回调所需输入。世界必需输入失败直接传播。用同一通用循环运行模型、工具及续调。
- [ ] 验收覆盖无插件运行、四项开关独立、资料未命中与空目录、摘要后再次命中、同名工具、临时状态不写历史、预算不足、预受理失败与受理后停止。验证 execute、complete、非主线不产生主线起点。

### T5　独立世界视图与资源

- [ ] 世界投影、卡片 UI、插件 UI 分别获取。统一目录、组件请求、消息规则、命令、UI 状态、资源查询、上传、媒体、事件和观测的来源表达。取消 World 经插件查询、凭证签发和实例拼接。更新上下文引用和历史名称解析。
- [ ] Host 保存能力凭证，Frame 只持来源与活跃句柄。复验跨异步读取、嵌套组件、同版本重装、切档和注销。移除资源选择器的旧 source 重载。
- [ ] 验收覆盖同名组件和文件、无 UI 卡、样式失败、插件关闭、插件读世界资源但不能写、介绍页隔离、旧票据拒绝、伪造事件无法驱动主线。

### T6　开放受限的状态能力

- [ ] 会话 API、管理 API、Frame 桥和 SDK 通用状态入口接入 T3。删除原有按字段 set。整份快照共享读取和本地字段选择分开。匹配通知后重读，按明确目标处理乱序、切换、重连和删除。
- [ ] 接通插件清单权限、安装与启用授权界面、权限存储和撤销。通过 Plugin Runtime、脚本沙箱和 SDK 将读取原轮输入、get 与 upsert 绑定到完成回调。隔离 PluginData、插件 RunData 和 World State。
- [ ] 验收覆盖未授权、撤销、超时、旧实例、原轮删掉、并发人工更改、换卡、错误 Thread、普通 Hook 和临时执行越权。合法完成回调只可提交原轮，无任意寻址入口。

### T7　彻底删除世界引擎

- [ ] 移除 world-provider 目录、createWorldSource、worldOwner、worldBase、worldProviderId、includeWorld、内置目录记录、世界专用原生插件注入和保留 ID 规则。无其他调用方的专用接线一并删除。真实插件的共享注册机制继续使用。
- [ ] 清理旧终态结算提示和解析、旧测试注入、观测标签、预设选项、SDK 硬编码、构建保护和目录加载分支。调整架构依赖检查并新增正反例，禁止 Agent、Threads、Plugins 反向导入 World。
- [ ] 验收时在空注册表中完整运行世界。生产代码和发行输入无引擎 ID 字面量、无世界伪插件、无旧身份映射。检查编译产物。否定测试和已发布历史夹具单独核查。

### T8　独立交付结算插件

- [ ] 在独立插件项目中按新公开 SDK 实现清单授权、完成回调、提示、模型结果解析、任意内部合并和全量 upsert。没有专用宿主 ID、私有入口和数据库访问。插件自身不依赖主项目源码。
- [ ] 插件项目自行测试叙事有变化、无变化、状态提示未参与、空正文、截断、模型输出非法、冲突、原轮删除和通知失败。验证不自动转写最新轮。手动命令和自带面板可作为后续插件功能，移除引擎不依赖它们。
- [ ] 平台交付不等待该插件，不向发行清单写入插件。独立验收使用安装包在临时工作区手动装卸，记录实际结果。完整替代自动结算能力需要本项通过。

### T9　发行输入、文档和工程边界

- [ ] 更新标准模板、内置示例卡、组件和测试夹具。重点替换 DrivingStage 的开局读取、lesson 与 xiaohePersonality 写入及 global 查询。组件必须读取整份状态后在本地构造完整值，冲突后重读。
- [ ] 当前 distribution/manifest.json 仍含行动建议旧预装快照。新协议不接收旧包。按工作区独立发行要求，将旧条目与过期 ZIP 从新版发行输入移出，调整相应初始化断言与授权记录，不从相邻仓库同步插件。核对所有仍在发行的素材和授权依据。
- [ ] 更新职责文档、API、作者示例、服务端与 Web 的 AGENTS 和架构边界。旧引擎文档内容归入 World 和运行时文档。只记录公开扩展机制，具体结算策略写在独立插件项目。
- [ ] 核对 Web、桌面和 Android 使用同一新资源集。每个仓库可单独检出、构建和验证。实施范围不含打标签、发布、生产写入和历史库迁移。

### T10　验证与切换演练

- [ ] 在独立临时数据根执行下方矩阵。整理真实回执、SQL 访问计划、事件次序、截图和失败原因。区分脚本模型、真实浏览器、原生宿主及外部模型验证范围。
- [ ] 演练新版本拒绝旧库、全新启动、已有新库重启、应用异常退出恢复、旧程序配旧数据根回退。禁止自动删除或覆盖旧数据。核对新库没有兼容字段和旧运行入口。
- [ ] 交付时分别给出平台移除结果与可选插件验收结果。列明未验证环境与已知行为，特别说明跨轮旧值和大状态成本。

## 2. 计划文件树

标记为 `+` 新增、`~` 修改、`-` 删除、`→` 迁移。花括号与通配符表示同一职责下的文件组。以下路径相对于 SillyRealms。实施时依据实际引用补全同组消费者。

```text
packages/
  contracts/
    ~ package.json                                    导出新契约
    + src/{source,world-state}.ts                     来源、目标、快照、请求守卫
    ~ src/{session,stage,frame,assets,media}.ts         绑定投影、目录、桥、资源与媒体
    ~ src/{plugin,hooks,agent-ui,session-events,observation}.ts  权限、工具选择、通知、观测
  sr-sdk/src/
    ~ {types,runtime,services,hooks,index}.ts          世界视图、整份读写、共享订阅
    ~ {document,extensions}.tsx                        来源与嵌套组件
    - {run-state,run-state.types}.ts                   旧字段状态接口及断言
    + world-state.ts                                   共享快照与刷新
  sr-plugin-sdk/src/
    ~ {index,runtime,runtime.types}.ts                 受限完成端口和类型断言
apps/server/
  ~ AGENTS.md                                         世界、运行时、存储长期边界
  src/
    ~ main/{compose,migrations,testing/index}.ts       组合、新基线、测试入口
    ~ infra/{templates/{compiler.mjs,worker.mjs},script/{index.ts,worker.mjs},files/assets.ts}
                                                       模板根、脚本端口、资源读写
    ~ world/content/{world-card-version,state-validation,validation}.ts  版本和全量校验
    ~ world/store/{schema,saves,worlds}.ts              绑定、按作用域版本和整份写
    ~ world/sessions/{create,index,replacement,run-state}.ts  建档、换卡、RunData 组合
    ~ world/state/{index,types,run,initial}.ts         全量服务、事件和初始化
    - world/state/paths.ts                             移除增量写入逻辑，保留必要定义校验
    ~ world/read/index.ts                              按会话读世界
    + world/agent/{index,narrative}.ts                 世界调用准备与临时状态表达
    → world-provider/{variables,materials,mention,read-materials}.ts → world/agent/
    → world-provider/ui.ts → world/read/ui.ts          独立卡片展示
    - world-provider/{index,run-state}.ts              登记、结算、身份中转
    → world-provider/provider.test.ts → world/agent/index.test.ts
    ~ platform/sessions/{config,index,store}.ts        移除重复 provider 绑定
    ~ platform/threads/{record,index,run-data,store/run-data}.ts  原子起点和最近行
    ~ platform/threads/{history/contexts,store/contexts}.ts      历史来源投影
    ~ platform/presets/{definition,index,template}.ts    世界能力配置
    ~ platform/agent/{definition,provider,history,context/prepare,tools/select,tools/model-name}.ts
                                                       通用已绑定能力、模板、工具和历史身份
    ~ platform/session-runtime/{index,invoke,run,bind,extension,run-completed}.ts
                                                       准备、受理和完成端口生命周期
    ~ platform/session-runtime/{ui,ui-selection,provider-events}.ts  展示与通知
    ~ platform/plugins/{index,manifest,installation,store}.ts      登记清理及授权存储
    ~ platform/plugin-runtime/{index,provider,ports}.ts  脚本能力绑定
    ~ platform/{assets,media}/index.ts                 资源和调用来源
    ~ api/{binding,asset-ticket,subscriptions}.ts      凭证、票据和事件
    ~ api/routes/{worlds,world-state,session-providers,assets,media,plugins,threads,agent}.ts
                                                       新协议、目标校验和调用投影
apps/web/
  ~ AGENTS.md                                         组件来源和 Host/Frame 边界
  src/
    ~ host/client/{session,world,world-sessions,sdk,assets,plugins,presets,preset-editor}.ts
                                                       客户端契约与权限
    ~ host/pages/{worlds,world-saves,presets,plugins}/   建档、选择与授权界面
    ~ host/stage/{providers.ts,channel.ts,PackageView.tsx,StageHost.tsx,ComponentPanel.tsx,trace/}
                                                       目录、会话桥、详情与观测
    ~ frame/{root,layout,messages,boundaries,composer,story-after,story-run-aside}.tsx
    ~ frame/{loader,commands,state}.ts                 实例隔离、命令和状态
distribution/
  ~ builtin/templates/narrative-template.json          新模板与世界选择
  ~ preinstall/worlds/driving/{world.json,components/*.txt}  新卡片和 SDK
  ~ {manifest.json,rights.json,README.md}              发行输入与授权
  - preinstall/plugins/sillyrealms--action-suggestions.zip  旧协议快照
tools/
  ~ architecture/{modules,check.test}.mjs             依赖方向正反例
  ~ release/{build-resources,prepare-preinstalled}.mjs 去掉专用 ID 保护
tests/
  → fixtures/world-provider/ → fixtures/world-agent/   无插件夹具
  → world-provider.test.ts → world-agent.test.ts       世界能力验证
  + native-world.test.ts                              空注册表全流程与失败路径
  ~ {world-saves,world-state,world-run-state,session-ui,session-events,session-runtime,plugin-runtime}.test.ts
  ~ {stage,product,release,baseline,native}/            真实流程、升级拒绝与发行验收
  ~ scenarios.md                                      新行为与验证记录
docs/
  ~ {architecture,authoring,product,recovery}.md       产品、作者与恢复说明
  ~ runtime/{world,server,session-runtime,plugins,stage,models-and-presets}.md
  - runtime/world-provider.md                          清理旧文档及引用
  ~ release/matrix.md                                 发行验收
```

独立项目建议放在工作区 `plugins/state-settlement/`。该项目需要新增清单、构建配置、`runtime/`、`tests/` 和 README。平台仓库不引用其源码、包或测试。当前只编写方案，不创建插件仓库。

## 3. 综合验收矩阵

| 条件 | 通过标准 |
| --- | --- |
| 空插件工作区，从安装到重进 | 建档成功，世界资料、原生工具和账本可用，无插件登记和自动模型追加 |
| 关闭动态关键词，开启状态提示，反向组合再试 | 两者互不影响，主线每个受理轮均能精确读到起点 |
| 运行前取消、受理后断线或停止、异常恢复 | 分别无正式轮、继续任务、保留起点、恢复时不补发结算 |
| A 与 B 均从 500 起步，A 结算晚到 400 | A 为 400，B 和 latest 为 500，删 B 后 latest 为 400 |
| 两个不同值按同一版本写，随后重发和删后重建 | 一次实际修改，冲突不覆盖，等值无二次通知，旧请求无法复活 |
| 身份同名、换世界、换包、重装、解绑再发 | 正确文件与数据域，旧缓存和凭证失效，无权限提升 |
| 同卡两档、两张另存卡、非主线 | 同安装只共享 global，session、run 和其他安装隔离 |
| 授权插件完成任务，随后撤权、删轮、替换或超时 | 只有有效原轮可提交。插件失败不改变叙事终态 |
| 大状态、连续删除、长历史、输出预算不足 | 定位最新值只解码命中行，检查 seq 索引及访问量，记录延迟和空间。无法容纳时无半写入 |
| 新版安装与旧库回退 | 新库独立工作，旧库未修改，旧程序与旧资源可重新打开旧库 |

实施后在主项目根目录运行 `pnpm test`、`pnpm test:stage`、`pnpm test:product`、`pnpm test:native`、`pnpm test:release`。分别验证 Web 双来源、桌面与 Android 构建输入。插件仓库独立运行作者测试。下列静态搜索只用于定位残留，不能代替行为验收。

```sh
rg -n 'worldProviderId|sillyrealms/world|createWorldSource|worldOwner|includeWorld|world-provider' apps packages distribution tools
rg -n 'ownerKind|ownerId|runtimeConfig\.provider|prepareStatePatch|patchRun' apps packages distribution
```
