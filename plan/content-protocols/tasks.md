# SR 内容协议与 camelCase 迁移任务清单

依据 [技术方案](design.md)。首批为 T01 至 T10。已完成 T11 清点，T12 仍待独立兼容评审。勾选表示已完成本地实施和相应验证，未勾选的剩余条件见第七节。

## 一、依赖和交付顺序

```mermaid
flowchart LR
  A[T01 基线与决策] --> B[T02 世界卡解析]
  A --> C[T03 预设与插件]
  B --> D[T04 数据迁移]
  C --> D
  B --> E[T05 世界运行链路]
  B --> F[T06 目录与下载]
  C --> G[T07 管理界面]
  E --> G
  F --> G
  D --> H[T08 发行输入与更新]
  G --> H
  H --> I[T09 端到端与恢复]
  I --> J[T10 文档与交付]
  A --> K[T11 其他公开契约清点]
  J --> L[T12 分批切换 SDK 与事件]
  K --> L
```

T02 至 T08 可以分模块开发。世界卡、预设、数据库读写、宿主页面和对应发行输入需在同一候选版本内完成验收，禁止交付只能读半套格式的中间构建。

## 二、首批任务

- [ ] **T01 固定输入与评审边界。** 按设计第 2 节生成路径、类型、枚举、生产者和消费者清单，保存现有 0.9 世界卡 JSON 和 ZIP、目录 1、整数预设、插件 0.1 附带旧预设与主题包样例。准备独立测试根，复现 0.8 存量安装、V7 存档和原件读取。核对现有 API 独立调用方、V8 是否可用、目录 2 策略、旧格式支持期限及恢复方案。输出获准范围和迁移前对照。历史样例缺失时列为发布阻塞项，禁止用改版本号伪造历史数据。
- [x] **T02 实现世界卡 1.0 及受限旧输入转换。** World Content 严格区分唯一版本标识。更新当前类型、字段校验、两处 load 枚举、扩展保留键、UI 规则、资源扫描及诊断路径。旧格式转换使用冻结的逐路径映射，保留原声明和原始摘要。作者目录、JSON、ZIP 分别验证。检查新旧字段混用、空值、错型、额外字段和作者扩展键冲突。断言 1.0 的业务对象中无平台旧键。
- [x] **T03 切换预设 1.0 与插件附带预设。** 新建与标准原件采用 `specVersion: "1.0"`。Presets 严格识别原整数 1，仅在旧输入边界转换。验证创建、更新、复制、恢复、导出再导入、系统初始化、首次安装与已安装插件重载。断言插件清单仍是 0.1，旧包原字节不变，重载不覆盖用户编辑，嵌套预设无效时整包不提交。
- [x] **T04 编写 V7 → V8 同步数据迁移。** World Store 与 Presets 按模块各自提供冻结的迁移步骤，经公开入口在同一个版本步骤登记。按主键分批，仅更新已批准的 JSON 路径及协议值。明确 SQL NULL、缺失、false、扩展键冲突和历史 0.8 分支。检查新建库、升级库、二次启动、未知值、备份失败、预设步骤失败后世界修改一同回滚。不得修改历史 SQL 夹具、直接调用运行期安装流程、在迁移中编译执行脚本或触碰资源文件。
- [x] **T05 贯通世界运行与导出。** 同步列表摘要、详情、写入、保留遮罩的替换逻辑及 SQL JSON 路径。核对角色可选性、开局角色约束、换卡、global/session/run 校验、资料加载、历史去重、消息规则和 UI 资源引用。验证 `/original` 与原件逐字节一致，`/export` 可重新导入为 1.0，副本导出移除更新地址。历史会话可继续，未新增 run 数据。
- [x] **T06 迁移远程版本目录与管理查询。** 区分旧目录 1 与新目录 2，条目投影保持实际卡协议。复用 World Content 的支持判断。列表和详情更新为 `noSource`、`notChecked`。下载后以原卡协议核对目录，继续核对来源、URL、版本、大小、摘要和修订。测试不支持目录保留缓存、未知卡条目禁用、同版异包、跨地址拒绝与旧地址过渡。
- [x] **T07 同步 Web、接口与诊断。** 更新世界管理类型、展示、角色选择、资料规则、发布信息、版本选择和预设草稿默认值。现有页面直接导出草稿，须验证未保存草稿同样输出 1.0。检查 HTTP、流式失败和三语文案。桌面与窄屏各覆盖深浅主题、有效和无效导入。旧页面刷新后应从新响应恢复，记录独立客户端适配结论。主题不加字段、升级弹窗或额外请求。
- [ ] **T08 更新发行输入与升级范围。** 以主仓库 `distribution/manifest.json` 选中的输入为准，更新内置世界卡、标准叙事及校验用例。构建须拒绝旧版新发行输入，禁止用运行时兼容掩盖构建错误。重打改变过的作品需由维护者确定新发布版本并同步文件名、清单、授权记录和摘要。核对插件宿主兼容基准，清点预装 ZIP 内的预设但不改包。以 V7、V8 实测结果确定更新清单兼容范围，保留旧程序拒开新库的保护。
- [x] **T09 完成端到端、故障与恢复演练。** 在隔离根中执行下方矩阵。记录迁移前后行数、版本、修订、时间戳、原包摘要、存档状态、备份可读性、耗时和峰值内存。模拟更新中断、事务失败、低磁盘空间和重启。分别验证迁移未提交时旧库完整、已提交后能用升级前副本和匹配文件恢复。检查新旧宿主与安装包组合，区分脚本、浏览器和真机证据。
- [x] **T10 同步文档并审查发行候选。** 更新作者示例、字段映射、兼容窗口、原件与导出差异、管理 API、远程目录发布顺序、数据库备份恢复和 AGENTS.md 中的长期规则。审计现行协议的下划线字段与枚举，仅允许已登记的旧输入、迁移、历史夹具、数据库、外部契约及作者键。核实独立世界和插件项目不被主仓库构建引用。列明未覆盖设备、兼容承诺和未获准发布项。

## 三、其余公开协议

- [x] **T11 清点 SDK、事件与媒体契约。** 从 Contracts、两个 SDK、API 路由、Host/Frame 和插件运行时逐个定位平台字段与枚举。对 `reasoning_content`、`stop_reason`、`ext_data`、`ref_id`、`session_closed`、`draft_too_long` 和媒体停止原因列出新名、读写端、序列化位置、历史回放、第三方字段边界及受影响插件。补齐第一批未涉及的公开协议清单，按实际调用方决定兼容方式。
- [ ] **T12 按独立契约切换其余字段。** 在 T11 清单及版本策略获准后，先交付读端与新类型，再同步生产者、消费端、历史读取和 SDK 示例。旧插件 0.1 和旧事件消费者必须有明确版本边界。分别验证旧脚本、历史会话回放、流式响应、取消与媒体错误、Frame 握手及新端全流程，执行各自退出检查后移除临时兼容。若需发布新 SDK 或插件协议，另行确认版本和外部发布时间。完成前不宣称全平台已统一。

## 四、计划文件树

路径相对主仓库。花括号表示同一目录中的多个文件。标记“核对”的文件在回归通过时无需修改。本期没有删除项。

```text
AGENTS.md、apps/server/AGENTS.md                   修改  自有协议命名、旧输入和迁移职责
apps/web/AGENTS.md                                修改  共享消费端和作者键边界
apps/server/src/
  world/content/
    world-card-version.ts、card.ts、validation.ts   修改  1.0 声明、输入分派和字段校验
    legacy-world.ts                                新增  冻结的旧字段映射与冲突检测
    stage-ui.ts、assets.ts                          修改  消息规则及资源诊断
    archive.ts、index.ts                            修改  原协议、公开支持判断、打包和导出
    protocol.test.ts                               新增  路径与枚举正反例
  world/store/
    worlds.ts、index.ts                             修改  读写、JSON 路径与迁移公开入口
    migrate-v8.ts                                   新增  世界数据同步迁移
    schema.ts                                       核对  保留原有 SQL 名称和物理结构
  world/library/
    versions.ts、index.ts                           修改  目录解析、应用前复核与副本导出
    install.ts                                      核对  继续使用原始摘要及存档检查
  world/sessions/{create,replacement}.ts            修改  开局与替换约束
  world/read/index.ts                               修改  角色绑定与 UI 读取
  world-provider/{index,materials,mention}.ts        修改  资料候选、命中和排除
  world-provider/{read-materials,ui}.ts              修改  按需读取与消息规则
  platform/presets/
    definition.ts、index.ts、store.ts                 修改  1.0 定义、导入和文档序列化
    legacy-preset.ts、migrate-v8.ts                  新增  旧定义映射、同步迁移
    store.test.ts                                   修改  往返和修订回归
  platform/plugins/{files,manifest}.ts               核对  嵌套预设入口、最低宿主版本
  main/{migrations,distribution}.ts                  修改  迁移登记、系统原件验证
  infra/sqlite/{application,migrate}.ts              核对  原有事务、备份和版本保护
  api/routes/{worlds,preferences}.ts                 核对  响应、写入及文件下载
  api/{response,stream}.ts                          核对  错误投影
apps/web/src/
  host/pages/worlds/api/worlds.ts                    修改  公开字段和状态类型
  host/pages/worlds/{WorldCard,WorldPublication}.tsx 修改  角色与发布信息
  host/pages/worlds/{LoreList,LoreEntryPanel}.tsx    修改  资料规则
  host/pages/worlds/creation.ts                      修改  开局选择
  host/pages/presets/PresetLibraryPage.tsx           修改  新建、草稿导出和导入
  host/client/presets.ts                             修改  预设类型
  ui/i18n/locales/errors.ts                          修改  三语协议错误
packages/contracts/src/{stage,plugin}.ts             核对  共用 messageRules、保留插件 0.1
tools/architecture/{modules,check.test}.mjs          修改  仅允许所需的冻结映射入口，补正反例
tools/release/{update-manifest,update-manifest.test}.mjs  修改  数据库兼容范围及测试
distribution/
  build.mjs、manifest.json、README.md                 修改  新输入约束与发行记录
  sources/driving/world.json、sources/agents/narrative.json  修改  当前发行内容
  rights.json                                       核对  授权与摘要变化，按实际核验结果更新
docs/
  authoring.md、web-ui.md                            修改  创作规范、导入导出与验收
  runtime/{world,models-and-presets,plugins,server}.md 修改  公开格式与历史行为
  release/cutover.md、recovery.md                    修改  升级边界与恢复
```

测试文件及第二批核查入口如下。第二批实际变更树由 T11 依据协议使用方补齐。

```text
apps/server/src/world-provider/provider.test.ts       修改  命中、去重和工具读取
tests/
  fixtures/{world,model-credentials}.ts               修改  当前世界与预设输入
  fixtures/world-provider/narrative.ts                修改  标准叙事类型
  fixtures/legacy-content.ts                          新增  旧格式和冲突输入
  fixtures/schema-v7.sql                             核对  历史快照保持不变
  database-migrations.test.ts                        修改  真实 V7 数据、重开与回滚
  {world-library,world-run-state,world-state,world-provider}.test.ts 修改  世界链路
  {preset-plugins,plugin-install,preinstall}.test.ts   修改  嵌套预设和插件安装
  {distribution,app-update}.test.ts                   修改  启动与应用兼容
  release/content.test.ts、stage/composition.spec.ts  修改  正式输入及舞台回归
  product/content-protocols.spec.ts                   新增  导入、导出、开局与资料 UI
  product/{preset-plugins,theme-import}.spec.ts       核对  预设编辑与主题覆盖
packages/contracts/src/{session-events,media}.ts      核对  第二批事件及媒体契约
packages/sr-sdk/src/{services,types}.ts               核对  第二批草稿接口
packages/sr-plugin-sdk/src/runtime.ts                 核对  第二批插件脚本边界
apps/server/src/api/routes/agent.ts                   核对  第二批流式事件生产端
tests/{session-events,server-media}.test.ts           核对  第二批事件与媒体回归
```

## 五、验收矩阵

| 用例 | 通过条件 |
|---|---|
| 0.9 JSON、0.9 ZIP、1.0 ZIP、作者目录 | 等价输入得到一致的 1.0 表现。原始安装包保持原字节，导出并再次导入不再发生字段变化 |
| `specVersion: 1`、`"1"`、`"1.1"`、双版本字段、声明 1.0 却含旧键 | 区分错型、格式错误和不支持。无新增记录、无原有数据覆盖，错误路径可定位 |
| 作者自定义 `hp_max`、`data.state.global[].value.user_selectable`、带下划线的角色 ID 和扩展对象 | 键、值、顺序敏感数组、脚本和引用不变。开放扩展已占用新保留名时停止转换 |
| 角色与资料库分别使用两种加载模式、排除词、隐藏角色和限定开局 | 匹配、排除、去重、按需读取及可选角色集合与原行为一致 |
| 消息替换、UI 组件、遮罩开关、另存与换卡 | 资源校验仍有效。列表、详情、重启及导出一致。副本不泄漏原更新地址 |
| 目录 1 和 2、混合卡协议、条目声明与包不一致、同发布版异摘要 | 两种目录投影一致。合法未知条目不可应用，错误目录保留缓存，声明或摘要不符拒绝安装 |
| 预设整数 1、字符串 "1"、1.0 新定义、旧插件附带整数预设 | 只接受精确旧整数和有效的新定义。导出只含新声明。旧插件可重载，非法预设不改变安装或私有数据 |
| 历史库升级、重复启动、旧版程序回开 | V7 升级与全新 V8 结构一致。修订、时间戳与存档未被格式迁移改写。V8 重启不重复迁移，旧程序拒开 V8 |
| 备份失败、世界与预设迁移之间失败、迁移完成后回退 | 未提交时版本和内容均回滚。已提交后通过升级前完整副本恢复，禁止丢失原包和配套资源 |
| 同 ID 主题高、同、低版本与错误阅读样式 | 合法包直接覆盖并生效，无协议要求或升级弹窗。失败保留原主题与阅读样式 |

## 六、验证命令与交付记录

从主仓库根目录执行。数据演练使用独立临时根。涉及外部样例的测试按[发行输入说明](../../distribution/README.md)设置 `SR_TEST_WORLDS`。

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter @sillyrealms/server test
pnpm exec vitest run tests/database-migrations.test.ts tests/distribution.test.ts tests/app-update.test.ts
pnpm exec vitest run tests/world-library.test.ts tests/world-saves.test.ts tests/world-run-state.test.ts tests/world-state.test.ts tests/world-provider.test.ts
pnpm exec vitest run tests/preset-plugins.test.ts tests/plugin-install.test.ts tests/preinstall.test.ts tests/server-media.test.ts
pnpm exec vitest run --no-file-parallelism tests/product/content-protocols.spec.ts tests/product/preset-plugins.spec.ts tests/product/plugin-install.spec.ts tests/product/theme-import.spec.ts
pnpm test:stage
pnpm test:release
pnpm test:native
```

## 七、本次实施与验收结果

### 本地变更

| 任务 | 实际落点与结果 |
|---|---|
| T01、T02、T05 | `world/content`、`store`、`sessions`、`read`、`world-provider` 和 `tests/fixtures/legacy-content.ts`。读取 0.9 原声明，业务定义和导出使用 1.0。保留作者键、原始摘要与旧字段错误路径。 |
| T03、T04 | `platform/presets` 与 `world/store` 各提供冻结步骤，`main/migrations.ts` 登记 V7 → V8。33 条数据跨批次验证空列、字段冲突、未知协议与整步回滚。预设失败时世界修改一并回滚。 |
| T06、T07 | `world/library/versions.ts`、Web 世界管理页、预设编辑与三语错误文案。两代目录和协议不符、缓存保留、原件及导出回归通过。390 和 1280 两种宽度分别覆盖两套界面主题。 |
| T08 | `distribution/build.mjs`、内置 driving、标准 narrative、`main/distribution.ts` 和更新清单生成器。更新范围 7 至 8。预装行动建议清单协议 0.1，未携带预设，未修改其 ZIP。宿主兼容比较基准仍为 0.1.0。 |
| T09 | `tests/database-migrations.test.ts`、`infra/sqlite/migrate.test.ts`、世界和浏览器回归。使用 SQLite 页数上限触发真实写入空间不足。修复切换详情时资源请求取消后仍创建文件流的问题，`infra/files/staging.test.ts` 验证只清理一次。 |
| T10、T11 | 作者说明、运行时、页面、升级与恢复文档及对应 AGENTS 已更新。SDK、事件和媒体的读写路径与兼容约束见[方案第六节](design.md#6-t11-公开契约清点与-t12-切换条件)。 |

### 双卡与恢复演练

以两份真实 0.9 ZIP 在隔离的 V7 服务建档，使用 V8 启动两次，再用迁移备份配合升级前的文件副本恢复到另一独立根。完整性与外键检查通过。恢复的 V7 库与原始 V7 库逐行核对后重新升级。该次服务启动含迁移约 296 ms，启动完成时进程峰值 RSS 174640 KiB。样本仅含两张卡，不用于估算大库耗时。

| 原件 | 原件 SHA-256 | 验证 |
|---|---|---|
| 小饭馆-SR-1.2.0.zip | `da3b58386daa32620033d23d7ccef19f6fc63bc17f7a3a0e1c895a3457b62da7` | 小馆开门，账本 6 项，起始金额 500。浏览器验证结算、库存及删尾恢复。 |
| 教妹妹开车-1.2.0.zip | `6902d543737a220643291b271cf382e1877e10b6bb88cd4faace9429ca804972` | 潮汐停车场和白墙 S 弯练习场分别建档。浏览器加载两个场景并刷新恢复。 |

升级前后均为 2 个世界、1 个预设、3 份存档、3 条轮次、1 条 RunData。会话、存档关联、轮次和 RunData 逐行相同，两个原件逐字节相同。另将两个 1.0 导出包放入独立样例目录，重新运行 `tests/baseline/worlds.test.ts` 和 `tests/release/world-provider.test.ts`，4 项均通过。

### 测试记录

- `pnpm lint`、`pnpm typecheck`、`pnpm test`（含构建）通过。工作区根测试 279 项，服务端 168 项，Web 31 项，桌面 4 项，CLI、架构与冒烟合计 33 项。
- `pnpm test:stage` 79 项通过。内容、预设、插件、主题和世界状态浏览器组 18 项通过。修复资源取消后，重跑页面、会话、观测、内容协议、世界舞台和扩展命令 7 个文件共 50 项通过。不同组有重叠。
- `pnpm test:release` 默认端口 45862 已占用。保留原进程，在临时副本仅将两个端口改为 49762 和 49763。分组运行 11 项 Node 测试、17 项发行回归和发行校验，均通过。发行授权仍待审查。
- `pnpm test:native` 使用本机 Electron 与 Android 服务包，4 项通过。没有在 Android 真机上执行。模型、目录和 GitHub 测试使用受控输入，没有发起线上发布。

### 仍需确认

- **T01** 缺少可核验的 0.8 安装库。已限制 0.8 仅参与存量映射，未用篡改版本号的样例替代。取得历史脱敏库并验证存档前阻止正式发布。
- **T08** 本地内置样例保留作者发布版本 1.2.0。变更后的包禁止以相同版本对外发布。由维护者确定新的发布版本，复核清单、文件名、授权与摘要。外部更新源、独立客户端和旧版二进制仍需发行前联测。降级拒绝已用迁移执行器覆盖。
- **T12** 行动建议仍直接判断 `draft_too_long`。保留现行插件、SDK 与事件接口，等独立版本策略获准后切换。未写入相邻仓库、用户数据根或线上服务。
