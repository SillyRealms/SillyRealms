# GitHub 更新检查任务清单

对应[技术方案](design.md)。第 1～8 项交付 24 小时检查和手动刷新。第 9 项交付已确认的 Release ZIP 安装和预装维护流程。

## 实施顺序

1. [x] **建立请求基线和边界用例**。用临时工作区、可控时钟、现有 GitHub 测试响应分别记录 REST、签名附件和 ZIP 请求。固定两插件、单页应用、失败一项和部分过期场景。覆盖仓库替换、正式版附件变更和预检确认。
2. [x] **接入工作区级请求与缓存能力**。工作区持锁后初始化，在组合根注入两个领域。只共享匿名 REST 请求、暂停时间、24 小时判断和受限文件读写。增加跨重启限流、单文件损坏、原子替换、备份排除及架构边界测试。工作区关闭先停止请求再释放资源。
3. [x] **拆开插件发现与安装预检**。提取最新正式版解析，检查只请求 latest。分开一次性 ready 标记和当前检查任务，复用在途请求，并行最多两个目标。完整安装预检独立运行，删除旧检查清单复用分支。在线预检只接受正式附件，旧提交记录保留实际来源。
4. [x] **按安装恢复检查结果**。恢复成功时间和版本提示。成功逐项提交，失败不续期。启停、卸载、换源、覆盖、在线确认、离线预装分别测试。迟到结果不得修改替换后的安装。SSE 处理提示增减和版本替换。
5. [x] **接入应用检查**。按构建身份读写缓存，保留原生安装中断反馈、手动检查合并、签名及升级复核。测试 Web 无外呼、原生跨重启、分页失败、版本或公钥变化、撤回候选和过期提示。
6. [x] **打通管理接口**。新增插件批量检查，拒绝非管理来源、额外参数和自定义请求目标。列表与应用状态返回设计中的本地投影。核对手动与自动重叠、两个窗口并发、单窗口断连、关服与部分限流时的计数。单个观察者断连不得取消其他调用方正在复用的任务。
7. [x] **交付管理端交互**。增加插件检查按钮、忙碌与汇总反馈、上次结果和重试时间。应用设置复用现有入口。同步本地化。桌面与窄屏核对按钮、键盘操作、三行插件列表、安装弹窗及新版本入口。确认检查不会重挂载插件页面或丢失设置输入。
8. [x] **同步规范并验收三端**。更新产品文档与服务端职责说明，执行下表和验证命令。记录平台、缓存前后请求数、失败恢复、实际设备覆盖情况，独立区分模拟服务、浏览器和原生验证证据。
9. [x] **实施 Release ZIP**。核对现有插件附件、第三方发布规范与回退方式。按[方案第八节](design.md#八release-zip-安装)实现两次 REST 预检、精确选包、流式大小及摘要核对和来源展示。补测附件缺失、重名、未上传、错误摘要、跳转越界、版本冲突、旧提交记录升级及预装原件保持不变。与前八项分开验收。

## 第 1～8 项计划文件树

路径相对 SillyRealms 根目录。新增用 `+`，修改用 `~`。无整文件删除。

```text
apps/server/
  ~ AGENTS.md                              更新检查和安装预检的职责边界
  src/
    infra/github/
      + index.ts                           匿名 REST、限流恢复、时间判断、工作区入口
      + cache.ts                           受限读写、原子替换与清理
      + index.test.ts                      时间边界、限流及损坏恢复
    main/
      ~ compose.ts                         共用实例与生命周期接线
      ~ upgrade.ts                         备份排除 .runtime/updates
    platform/plugins/
      ~ github.ts                          独立读取 Release，保留完整来源解析
      ~ update.ts                          到期筛选、批次并发、手动刷新和汇总
      ~ index.ts                           恢复、提示、SSE、替换与卸载
      ~ installation.ts                    预检独立校验和确认时交接检查时间
      ~ update.test.ts                     分项请求与中止行为
    platform/app-update/
      ~ github.ts                          接入共享限流，保留应用选版、验签和复查
      ~ index.ts                           构建身份、检查时间、恢复与手动刷新
    api/routes/
      ~ plugins.ts                         批量检查与本地列表投影
packages/contracts/src/
  ~ app-update.ts                          UpdateView 可选成功时间和重试时间
apps/web/src/
  host/client/
    ~ plugins.ts                           管理端手动检查调用及汇总类型
  host/pages/plugins/
    ~ catalog.ts                           新版提示类型
    ~ PluginsPage.tsx                      入口、反馈与版本提示
    ~ Plugins.module.css                   标题栏宽窄屏布局
    ~ PluginInstall.tsx                    限流时间及预检失败反馈
  host/pages/settings/
    ~ VersionRow.tsx                       应用检查时间与限流反馈
  ui/i18n/locales/
    ~ common.ts                            插件更新文案
    ~ settings.ts                          应用更新文案
    ~ errors.ts                            GitHub 拒绝访问与限流分开
tools/architecture/
  ~ modules.mjs                            限定请求与缓存入口的调用者
  ~ check.test.mjs                         依赖边正例和反例
tests/
  ~ fixtures/plugins/github.ts             请求记录、发行状态与限流响应
  ~ plugin-install.test.ts                 发现和预检分开验证
  ~ plugin-uninstall.test.ts               移除、重装与迟到响应
  ~ app-update.test.ts                     启动命中、签名、备份和原生交接
  + github-update-check.test.ts            跨域共享限流和同工作区重启矩阵
  product/
    ~ plugin-install.spec.ts               按钮、提示、手动刷新与多窗口
    ~ app-update.spec.ts                   应用手动刷新与恢复时间
  ~ scenarios.md                           三端检查验收入口
docs/
  ~ runtime/plugins.md                     发现、预检与来源保证
  ~ runtime/server.md                      管理接口与服务就绪行为
  ~ web-ui.md                              刷新入口与提示语义
  ~ release/README.md                      应用检查周期
  ~ recovery.md                            可重建缓存与备份范围
```

依赖正例为 `main` 创建工作区实例，`plugins` 和 `app-update` 通过 `infra/github/index` 使用技术能力。反例为 API 直接读缓存、业务模块引用对方内部实现、基础设施选择插件版本。删除应用模块独立的限流计时、插件检查对完整预检的调用和 `install.verified` 等失效状态。保留预装工具离线校验与独立维护入口。

第 9 项另涉及以下文件，数据库表结构仍保持不变。

```text
apps/server/src/platform/plugins/
  ~ github.ts, installation.ts             附件预检与下载，分开在线和预装来源
  ~ archive.ts                             与声明大小比对，复用摘要及解压限制
  ~ store.ts, index.ts, update.ts           两类真实来源、缓存指纹和详情投影
  ~ preinstall.ts, snapshot.ts             保留已锁定原件，后续同步使用 Release 附件
  ~ store.test.ts                          已安装来源与新附件来源读写
apps/web/src/host/pages/plugins/
  ~ catalog.ts, PluginsPage.tsx            按来源展示提交或附件摘要
tests/
  ~ fixtures/plugins/github.ts             附件与跳转响应
  ~ plugin-install.test.ts                 请求上限与拒绝条件
  ~ preinstall.test.ts                     原件与来源保持不变
  ~ product/plugin-install.spec.ts         缺少有效附件时的提示
apps/web/src/ui/i18n/locales/
  ~ errors.ts                              附件错误反馈
docs/
  ~ plugin-development.md                  作者发布规范
  ~ runtime/plugins.md, runtime/server.md  附件约束与来源契约
```

## 关键验收

| 条件 | 预期 |
| --- | --- |
| 两个 GitHub 插件，原生应用一页，无缓存 | 插件 2 次 REST，应用 1 次。仅检查不下载插件 ZIP |
| 同一数据根分别在 24 小时减 1 毫秒、正好 24 小时、增加 1 毫秒重启 | 前两次 0 次，第三次重新检查。一次成功即重置该目标时间 |
| 一个目标失败、其余成功 | 重启仅补查没有有效记录的目标，汇总区分失败与已是最新 |
| 新版 v2 变为 v3，随后正式版撤回 | 数量不变时仍更新版本，失效提示不作为安装依据 |
| 自动检查期间手动点击两次 | 同一目标不重复请求，手动范围包含自动跳过的有效缓存目标 |
| 应用先限流或插件先限流，随后重启 | 双方均遵守同一恢复时间。普通 403 不阻断其他目标。已预检成功的插件能继续确认 |
| 本地 ZIP、卸载、换源、同版本覆盖、在途卸载 | 旧检查不能写回新安装或恢复已删除项，本地安装无需联网 |
| 检查后同名重建仓库或替换附件 | 预检重新核对真实来源和版本。拒绝冒用，用户确认的交付内容固定 |
| 应用有更新、无更新、空列表、安装中断 | 缓存只恢复展示，安装重新验证。进程重启不恢复下载任务 |
| Web、桌面、Android 的刷新、切页、窗口恢复 | 无额外 GitHub 请求。Web 自身始终不检查应用升级 |

## 实施后验证命令

在独立临时数据根执行，计时用可控时钟，不等待真实 24 小时。测试使用受控 GitHub 响应，不消耗玩家配额。

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:product
pnpm test:release
pnpm test:native
```

## 验收记录

- 在临时工作区通过真实 GitHub 接口分别重装[行动建议 v0.0.10](https://github.com/SillyRealms/action-suggestions/releases/tag/v0.0.10)和[状态与记忆 v0.0.2](https://github.com/SillyRealms/state-memory/releases/tag/v0.0.2)。每个插件预检 2 次 REST，另下载 1 个附件。确认安装 0 次 REST，随即重启共 0 次，手动检查两个插件共 2 次。
- 行动建议附件由原标签生成，上传后回下载核对字节和摘要。已有离线预装输入未变更。模拟测试覆盖缺件、错误摘要、跨仓库替换、成功时间边界、部分失败、并发、重启及共享限流。
- 桌面与 Android 共用的服务端逻辑以受控响应测试，浏览器验证管理页面和窄屏交互。在 macOS 验证桌面和 Android 服务打包、原生测试与发行输入。未在 Android 真机执行冷启动和系统安装，也未发布平台安装包。
