# SR 发行资源与工作区初始化实施任务

配套[完整设计](design.md)。**七个阶段已实施。** 验收范围与环境见文末。产品启动顺序见设计第 3 节。

## 阶段 1　确定契约和验收基线

- [x] 固定发行清单、只读叙事模板、主题包、首装待办及只读草稿接口。模板使用 `version` 表示发行版本，`specVersion` 表示内容格式。
- [x] 记录现有系统预设、恢复默认、引用保护和主题覆盖行为。准备空工作区、保留数据的工作区、两个模板版本、带或不带阅读样式的主题、损坏主题及预装冲突样例。

**验收**　明确系统预设 ID 为 `narrative`，模板 ID 为 `narrative-template`，默认预设保持非空。现有启动链路可运行。测试样例独立于相邻仓库。

## 阶段 2　建立独立构建和资源读取能力

依赖阶段 1 的契约。

- [x] 在隔离的输出目录验证新构建工具和私有资源读取入口。按设计生成索引、三款主题、一个模板和两个预装包。通过测试夹具或临时输入验证新目录，实际发行源迁移和默认命令切换留到阶段 5。
- [x] 构建器从模板原件获取 ID 和版本，检查协议、摘要、路径、默认主题及插件来源。提供按需打开归档的能力。

**验收**　新产物可独立校验，缺少模板、同 ID 冲突、来源不一致均拒绝。迁移时保留旧入口，阶段 5 统一切换并移除。

## 阶段 3　实现工作区创建与中断恢复

依赖阶段 2 能提供可信初始 ID 集合。

- [x] 拆分数据根锁与开库职责，保留原调用方可用的入口。实现暂存、首次清单先行、正式库和初始化文件依次交接。只在临时数据根验证新路径。
- [x] 实现 initialization.json 的读写、待办移除、异常保护和逐项恢复。不增加数据库表，不记录主题、模板或系统预设状态。

**验收**　分别在写待办、建库、发布正式库、交接初始化文件时中断并恢复。两个进程竞争只有一个可写。外来目录拒绝创建。已有工作区丢失记录不会重新预装。

## 阶段 4　实现各业务模块的公开操作

依赖阶段 2 的原件与阶段 3 的工作区能力。此阶段增加能力，现有启动调用方继续可用。

- [x] appearance 直接定位可信 ID，复用主题包的解析、覆盖、回滚流程。支持损坏目录修复、可选阅读样式的同步、统一主题列表和服务端权限控制。
- [x] presets 从应用内部读取模板，提供系统定义与独立新建草稿。保留系统来源、编辑、主动恢复、禁止删除和默认选择限制。增加只读草稿接口。模板不落入用户目录。
- [x] plugins 和 world 提供公开的本地状态查询及单项首装能力。区分已处理、实际失败和业务已提交但状态尚未落盘。通过夹具验证每个模块。

**验收**　损坏目录可以修复，同版完整时无资源写入。带阅读样式的任意主题包行为一致。模板变版不修改系统预设。插件和世界首次安装不会覆盖本地内容。

## 阶段 5　集中切换发行源、构建与服务入口

依赖阶段 2 至 4 的能力全部可用。以下切换在同一个可构建、可启动的变更中完成。

- [x] 迁移 distribution 源目录和构建工具，调整 CLI、服务端构建顺序、Web 版本元数据、嵌入入口、独立启动器、原生打包、发行清单与核验脚本。三端均从服务端产物定位原件。
- [x] 接通独占锁、恢复、主题同步、系统预设与设置初始化、插件注册、预装、服务就绪。移除重复的启动预装调用、对 distributionRoot 的传递和旧资源路径依赖。
- [x] 完成进度接线、旧路径测试夹具替换和必要的宿主调整。现有设置与会话接口保持可用。新增的主题默认映射允许前端在下一阶段接入。

**验收**　独立产物离线首装成功，重启不重复安装或注册。手工选择其他默认预设后升级，选择不变。源码目录及 distribution 均不参与运行。所有新旧调用切换后才移除失去引用的文件。

## 阶段 6　接入前端及宿主体验

依赖阶段 5 的稳定接口和启动进度。

- [x] 新建预设读取模板正文，名称留空。支持加载、取消、失败重试及取消过期响应。保留「恢复默认」和已有编辑行为。
- [x] 主题列表使用服务端内置标记和默认映射，统一处理配套样式权限。补齐宿主启动阶段显示、翻译及重试提示。

**验收**　新草稿与当前模板一致，保存后获得独立 ID。请求不会覆盖其他草稿。发送、保存和导出的预设含 `specVersion`，不含模板 `version`。默认选择、新建会话、删除保护仍正常。

## 阶段 7　集成回归与收尾

依赖阶段 6 的完整用户流程。

- [x] 清理不再被使用的过渡入口与构建残留。更新架构规则、相关 docs 与 AGENTS.md。用临时工作区和两组模拟发行产物执行下表。
- [x] 实施时执行 pnpm lint、pnpm typecheck、pnpm build、pnpm test、pnpm smoke、pnpm test:stage、pnpm test:product、pnpm test:release。另做桌面独立产物回归。Android 设备由用户自行验收。此计划不包括公开发布。

| 场景 | 通过条件 |
| --- | --- |
| 新工作区首装和重启 | 三款主题、两项预装、固定系统预设。模板只在应用内，预设列表不显示模板。二次启动不打开已处理 ZIP |
| 修改系统预设后应用升级 | 修改、引用和默认选择均保留。新建草稿及主动恢复使用新模板，普通预设不变 |
| 插件附带其他预设或试图占用系统 ID | 其他预设可共存，系统 ID 不被替换。没有默认预设为空的阶段对用户开放 |
| 主题损坏或更新 | 损坏 manifest 的目录即使被普通扫描跳过也能修复。任意主题附带阅读样式时整包更新，失败整包恢复 |
| 插件或世界删除、停用后随包变版 | 不恢复、不升级、不重置状态。手动安装能力和用户存档保留 |
| 新增预装 ID 或原清单为空 | 已有工作区不登记新包，新增工作区使用当前清单 |
| 中断和部分失败 | 业务提交后写待办前中断不重复安装。一个包失败不影响其他包。后续手动处理或重试不会复活已删除内容 |
| 保留数据重装或完全清空 | 保留数据时沿用原状态，完全清空后重新首装，两个工作区互不影响 |
| 产物隔离 | 独立环境不读取仓库文件，Host 和 Frame 无法直接下载内部原件 |

## 主要改动

加号为新增，波浪号为修改，减号为迁出或移除。

```text
SillyRealms/
  ~ distribution/{README.md,manifest.json,rights.json}    分组、来源和审核
  + distribution/builtin/themes/                          三款内置主题
  + distribution/builtin/templates/narrative-template.json   由 sources/agents/narrative.json 提取正文
  + distribution/preinstall/{worlds,plugins}/             普通首装包
  - distribution/sources/                                 原件迁出后的旧路径
  - distribution/{build,prepare-preinstalled}.mjs          工具迁出
  + tools/release/{build-resources,prepare-preinstalled}.mjs 生成与刷新
  ~ tools/release/{bundle-runtime,inventory,licensing,verify}.mjs 交付核验
  ~ package.json、apps/server/package.json、tools/cli/index.mjs  构建与启动
  ~ apps/server/src/infra/sqlite/application.ts            分离数据根锁和数据库创建、校验与打开
  + apps/server/src/infra/bootstrap-assets/                私有资源定位、读取
  + apps/server/src/platform/initialization/               初始化文件、状态与恢复
  ~ apps/server/src/platform/appearance/                   统一主题、配套 CSS 与保护
  ~ apps/server/src/platform/presets/                      只读模板、系统预设、主动恢复与草稿
  ~ apps/server/src/platform/settings/                     保持非空默认值，校验引用
  ~ apps/server/src/platform/plugins/                      注册与首次安装分离
  ~ apps/server/src/world/library/                         预装候选查询与冲突判断
  ~ apps/server/src/api/routes/preferences.ts              只读草稿接口，保留主动重置
  ~ apps/server/src/main/{bootstrap,index,compose,web,embedded,launch}.ts  启动接线
  + apps/server/src/main/resources.ts                     资源索引与构建校验入口
  + apps/server/src/main/initialize-resources.ts           启动阶段协调
  - apps/server/src/{main/distribution.ts,infra/distribution/}  旧路径依赖
  ~ apps/web/src/host/{client,controls}/                    草稿读取、内置标记和主题回退
  ~ apps/web/src/host/pages/presets/                       新建草稿填充
  ~ apps/web/src/ui/i18n/locales/                           提示文案
  ~ apps/{desktop,android}/                                宿主装配和进度
  ~ tools/architecture/{modules,check.test}.mjs             模块归属与边界
  + tests/initialization.test.ts                          重启和故障注入
  + tools/release/build-resources.test.mjs                 构建输入校验
  + tests/product/new-preset.spec.ts                      新建预设与保存
  ~ tests/{distribution,preinstall,world-library}.test.ts    首装行为验证
  ~ tests/{fixtures,baseline,product,stage,release,native}/  独立产物与多端验证
  ~ AGENTS.md、apps/server/AGENTS.md、docs/architecture.md   归属与约束
  ~ docs/{product,recovery,release/cutover,release/matrix}.md  运行、恢复与验收
```

## 实施与验收记录

- 私有产物为 `apps/server/dist/bootstrap/`。交接和恢复由 SQLite 入口与 platform/initialization 协作，未另建 workspace.ts 或数据库表。
- 运行了构建、lint、类型检查、主测试、SQLite 冒烟、舞台及产品浏览器测试、发行脚本和桌面端独立产物测试。补测两版模板、内置主题新增及移除阅读样式、整包校验失败回滚、首次交接中断、已删除世界和已处理预装不重装。
- 本机开发服务占用 Web 默认端口。保留该服务，独立启动测试在临时副本将两端口换为 47862 和 47863，发行套件分项执行。发行验证执行本地校验，不执行公开发布。
- 真实小饭馆测试通过 `SR_TEST_WORLDS` 提供外部样本。普通界面和备份测试也可独立使用最小测试数据。专用世界卡样本不加入发行输入。
- 无历史发行数据迁移。未进行 Android 设备测试、公开发布或对外签名交付。
