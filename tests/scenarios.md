# 产品行为对照

以下场景使用隔离数据验证。基础检查与端到端测试命令见[本地检查](../CONTRIBUTING.md#本地检查)。

| 准备 | 操作 | 应观察到 | 禁止副作用 | 验证 |
|---|---|---|---|---|
| 浏览器冷启动及路由分包缺失 | 世界库进入详情与模型页、模拟模型模块 404 后点击重试 | 按路由加载、重试保留目标、连接测试只在点击后发送一次 | 不预载会话与详情、不自动刷新 | [页面加载](product/page-loading.spec.ts)、[资源交付](release/standalone.test.mjs) |
| 无组件的会话和并发挂载的两个组件 | 打开会话、编辑草稿，再带组件进入 | 无组件时跳过编译器和 Wasm，有组件时每个文档仅加载一份 | 不阻塞基础输入，不因一个调用取消而中止其他调用 | [编译器加载](stage/compiler-loading.spec.ts)、[并发取消](../apps/web/src/frame/loader.test.ts) |
| 应用升级 | 启动、手查、查看版本、取消、验证失败与安装拒绝 | 分端选版，设置红点，双按钮对话框，按任务取消并保护用户库 | 无弹窗打扰、无跨端误装、Web 无安装路由 | [接口](app-update.test.ts)、[浏览器](product/app-update.spec.ts)、[签名](../tools/release/update-manifest.test.mjs) |
| GitHub 预装与软删除 | 离线首次启动、分别停用和启用、更新、停用、卸载、重启及手动换源 | 新工作区按[清单](../distribution/manifest.json)安装全部原件且默认启用，分别保留提交或 Release 附件来源。卸载一项不影响其余插件，卸载后预检仅显示候选版本 | 损坏的包独立重试。已有工作区不补装新增项、不覆盖原安装、不恢复已卸载项 | [初始化](initialization.test.ts)、[预装](preinstall.test.ts)、[发行包](release/standalone.test.mjs)、[卸载界面](product/plugin-uninstall.spec.ts) |
| 插件来源与完整 ID | 模拟仓库改名、转移、同名重建、大小写变化及同 ID 跨渠道覆盖 | 仅规范全名小写与清单 ID 一致才可在线安装，来源限于 github 和 local | 仓库身份错配时拒绝下载，包内 ID 错配时拒绝安装，定向更新不换源 | [安装](plugin-install.test.ts)、[启动与存储](../apps/server/src/platform/plugins/store.test.ts)、[管理页面](product/plugin-install.spec.ts) |
| 应用与插件共用 GitHub 配额 | 启动、多窗口手查、重启、限流恢复 | 同工作区按目标保存结果，手查不重置其他目标，成功时间超过 24 小时才在启动时重查 | 限流期间预检与检查不出网，已有应用候选安装前再次验签 | [跨模块测试](github-update-check.test.ts)、[应用更新](app-update.test.ts) |
| 通用 GitHub Release 与本地 ZIP | 安装、重启、检查缓存、更新及换源 | 每项独立缓存 24 小时，单次请求发现新版。预检复核来源、附件与清单，显示下载进度，确认使用同一包 | 无直接上传发布、无自动升级、无陈旧结果回写 | [安装接口](plugin-install.test.ts)、[管理页面](product/plugin-install.spec.ts) |
| 已启用、停用、损坏的第三方插件和同 ID 新旧实例 | 普通卸载、勾选删除数据、重启、跨渠道安装 | 有占用时拒绝删数据，普通卸载保留原任务，不可用声明不再挂载，玩家偏好及顺序保留 | 不改历史和预设，旧确认不卸载新安装，检查响应不回写 | [卸载接口](plugin-uninstall.test.ts)、[卸载界面](product/plugin-uninstall.spec.ts)、[旧任务文件](skills.test.ts)、[后台回调](agent-finished.test.ts)、[舞台](stage/plugins.spec.ts) |
| 可记录请求的模型和一个有历史的 Thread | 分别 complete 和 execute | 前者只带指定消息，后者可读绑定历史 | 不生成正式记录 | P02–05 |
| 已命中关键词和两轮工具结果，缩小窗口 | 正式执行，续调中断后再读 | 准备一次、保留已提交内容、工具配对，摘要覆盖后可重命中 | 不删除原始历史、不重试 | P02、03、07 |
| 两个预设和两个纯事件插件 | 安装后执行，调整预设依赖与整包开关 | Hook 按订阅触发，推理能力按显式依赖装配 | 不回写预设，不读取 UI | [执行范围](agent-definitions.test.ts) |
| 本地 ZIP 与 GitHub 发行包 | 升级、跨渠道覆盖、停用与重启 | 来源与展示顺序稳定，设置保留 | 更新失败不改变实例和来源 | [发行](distribution.test.ts)、[来源](plugin-runtime.test.ts) |
| 同一会话内调用 run、execute、complete | 同时观察请求与会话事件 | 按 executionId 配对执行通知，正式轮次按 runId 结算 | 临时进度和私有输入输出不广播，未受理的调用不产生轮次事件 | [请求流](server-flow.test.ts)、[执行身份](agent-runtime.test.ts)、[组件订阅](stage/plugins.spec.ts) |
| 正式轮次停止或结算失败 | 取消、截断或模拟写入回滚 | 区分已保存停止结果和未能保存终态，执行结果与 Hook 一致 | 不虚报成功，不把旧轮状态变化当作新的叙事 | [执行生命周期](session-lifecycle.test.ts)、[故障恢复](server-faults.test.ts)、[历史](../apps/web/src/frame/history.test.ts) |
| 多个插件异步处理执行终态 | 继续下一轮、删除尾轮或关闭服务 | 订阅者独立运行，原目标与已提交内容保持明确 | 目标删除后拒绝迟到的读写和发布 | [完成回调](agent-finished.test.ts) |
| 两个同名工具，首轮等待模型时替换插件 | 原轮继续，下一轮停用一个来源 | 工具调用与原始来源、模型名逐项对应，后台任务继续使用原实例 | 不按裸名调度，不重放历史 | [工具与快照](agent-definitions.test.ts)、[恢复](release/faults.test.ts) |
| 桌面与窄屏，系统预设和副本 | 修改上下文上限，取消或应用摘要弹窗，切换世界资料，勾选多个插件并确认，移除后撤销，插件变化后重开 | 摘要预览两行，应用后更新草稿。「更多配置」常显，插件按勾选顺序追加，无上下移动，撤销恢复原位置，同名按 ID 区分，实时显示启停、卸载及加载失败状态 | 不覆盖草稿或重置会话界面 | [预设配置](product/agent-definitions.spec.ts)、[舞台](stage/plugins.spec.ts) |
| 主页、设置页和固定 | 修改固定、语言和主题，跨窗口升级、停用或卸载 | 保留同一实例输入，切换实例后重新加载。移除主页后隐藏固定开关和导航入口，仍可访问已声明的设置页。恢复主页后固定入口只打开主页 | 旧链接回管理，卸载回列表，单页失败可重试 | [插件页面](product/plugin-pages.spec.ts) |
| 只提供一种能力的插件和完整插件 | 查看插件管理中的能力标签和整包开关 | 按真实声明展示，启停独立于依赖选择 | 不将设置页列为能力，不提供分项开关 | [插件能力](product/plugin-capabilities.spec.ts) |
| 世界有开局和金币 | 选择零金币开局，执行主线和其他 Thread，再显式写入状态 | 首次写入前没有轮次值，之后按窗口读取最近保存值 | 建档和后续叙事均不自动创建或复制世界轮次状态 | [开局](world-opening-state.test.ts)、[建档](world-saves.test.ts)、[状态读写](world-state-access.test.ts) |
| 延迟模型 | 受理后断线，重进，再删档 | 断线后任务继续，删除后写入失败 | 不重建目标 | P03、05、09 |
| 两个同键来源和无世界绑定的会话 | 打开会话，挂载舞台 | 来源由 ProviderRef 与局部 ID 区分，无世界时允许通用调用 | UI 查询不携带会话配置、展示资料或 Thread 历史 | [目录](session-ui.test.ts)、[会话](release/session.test.ts) |
| 同时启用世界组件和外部命令的会话 | 组件与命令触发临时任务，输入草稿，关闭贡献 | 同一来源，保留草稿，仅卸载目标实例 | 临时请求不修改主线历史 | P08、10–12 |

P02 已用脚本模型、内存记录器与编译后的模板 Worker 验证直接请求、临时推理、两批工具续调、动态资料保留、摘要与 Hook、超限及写入失败。真实重启、协议适配、连接断开和业务来源由后续阶段验证。

P03 已用真实 SQLite 验证受理、固定窗口、工具配对、压缩范围、删档、重开、RunData、失败恢复与同一轮用量只累计一次。跨包用例在 agent-threads.test.ts。

P04 验证模型、预设和默认值。空配置时能读开场，新增媒体连接不选中，首次文本配置成为默认。临时代理或密钥故障不重发。改选默认不改已有会话。缺失插件引用可往返，标准定义原 ID 可编辑和恢复。通过回环服务及假凭据检查请求和泄漏，不连接付费供应商。

P04 已验证标准定义编辑和恢复、缺失依赖保留、默认选择、真实 Pi 回环请求、代理与凭据在续调时重新读取、断流和取消。付费协议联通、原生系统密钥与发行包的完整验证留给相应宿主和产品验收。

## P05

session-runtime 覆盖真实会话表、引用索引、局部更新、显式 agentId 与依赖校验、插件顺序及只读配置。session-lifecycle 验证受理回执、断开观察、临时请求取消、跨会话及跨对话、摘要和工具续调、Hook 次序、异常与恢复。真实世界、插件宿主、网络和页面分别在 P06 至 P11 联测。

## P06

world-saves、world-library、world-state 使用隔离数据库，分别测建档各步失败、跨批可见分页、同名替换、编辑与导出、下载替身、状态路径及观察者异常。[开局测试](world-opening-state.test.ts)核对三域定义、开局声明校验、导出重导、建档与受理不写轮次状态、摘要压缩、迟写旧轮与删尾。[稀疏查询](world-sparse-state.test.ts)使用 4,096 轮空隙，核对查询计划和实际读取量。外部样本见 P12。

## P07

[世界能力](world-capabilities.test.ts)通过正式存储与调用入口验证跨版本、跨 Thread、跨摘要的同类引用去重、材料提前过滤和共享变量。模块单测覆盖关键词、成功引用查询、结果伪造和空值投影。[发行包](release/world-capabilities.test.ts)使用预装驾驶世界及独立商店夹具，验证正文、工具目录、原文、消息与来源。

## P08

plugin-runtime 用真 ZIP、独立 Worker、QuickJS 和 SQLite 验证发布、UI 声明、绑定、写入与撤销。[多份 Agent Definition](plugin-agents.test.ts)验证按包内 ID 调用、按声明安装用户副本和升级原子性。data.test 覆盖大行号、分组分页、游标隔离和删后重建。script 测试验证断开与队列清理。

## P09

distribution 通过公开入口验证数据根、退回和再启动。server-flow / faults / media 经回环监听与 Pi、插件、存储和双路 SSE 交互。session-events 按字段构造正反例。api/stream 和 infra/files/staging 验证慢观察者与批量暂存。媒体使用真实协议适配器和本地受控响应。

## P10

[进入存档](stage/session-opening.spec.ts)先订阅事件，再独立查询详情、目录和目标历史，验证积压事件按时消费，插件变化只刷新目录，偏好变化只刷新配置。[会话 UI](session-ui.test.ts)核对只读查询、独立挂载项和稀疏偏好。[上下文](stage/thread-context.spec.ts)核对来源名称、跨 Thread 隔离和旧请求取消。

运行 pnpm test:stage。bridge 观察 50 次开关、导航和实例失败重试。composer 验证无 World 来源、输入法、模拟语音、拒绝、预算、停止和重进。plugins 走 SDK、命令、媒体、状态、私聊及两类压缩。world 使用发行源验证两个开局的 WebGL 教学、组件卸载及关闭推理能力后的状态读写。[命令来源](stage/command-sources.spec.ts)覆盖跨插件同 ID、重名来源标签、长描述在三种宽度与两种主题下的单行布局、参数保留与注销保护。[外部命令与完成通知](stage/extension-command.spec.ts)使用单独安装的测试包验证组件卸载、取消请求和重开会话。composition 验证 CSS、跨包素材、自定义位置、惰性挂载、双侧栏与规则，stage-layout 覆盖两种视口和主题。Frame 的 history 与 Host 的 channel 单测补充校验。详见 [页面](../docs/runtime/stage.md)。

[逐轮伴随栏](stage/story-run-aside.spec.ts)覆盖双栏居中与自适应宽度、正文吸附范围、相邻轮同时激活、短轮滚动、延迟挂载与回收、两个容器的默认开合与会话记忆、输入框对齐和双来源组件。[叙事附属区](stage/story-after.spec.ts)验证最新轮上下文与独立标签、生成期间隐藏以及完成或停止后恢复原选中项和内部状态。[命令展开组件](stage/story-reveal.spec.ts)验证同来源限制、停用和窄屏处理、展开并选中标签以及手动偏好恢复。组件定位与宽度提示见[组件管理](product/session-components.spec.ts)。

[阅读滚动](stage/reading-scroll.spec.ts)在真实浏览器中逐帧检查流式跟随、滚轮、触摸惯性、分页、视口变化和会话恢复。构建后运行 `SR_SCROLL_TRACE=/tmp/sr-scroll pnpm exec vitest run tests/stage/reading-scroll.spec.ts` 可追加长文场景并导出 `scroll.json`。每帧包含时间、位置、底部、程序写入次数、内容高度读取次数和自由阅读状态。[流式正文](stage/streaming-text.spec.ts)同时核对选区、后置链接引用、正文清理与重载后排版。

## P11

pnpm test:product 使用正式 Host 和 Frame 构建，验证开局未配置模型、管理端设置、实际表单和依赖、冲突保留、工具声明、局部选择、凭据和停用。pnpm test:native 使用 Android Node 入口与 Electron，按临时数据根检查授权、两个端口与退出。[技能探针](native/skill-probe.mjs)在隔离副本中验证插件首次安装自动启用、正文按需读取、脚本执行和重启。Android 的 RuntimeSmokeTest、RuntimeRecoveryTest、WindowContentTest 覆盖系统凭据、拒绝录音、取消文件选择、进程单独终止、返回、横竖屏和 IME 布局。测试设备应为专用的全新安装，初始未授予麦克风权限。

## P12 独立交付验收

| 复现文件 | 实际核对 |
|---|---|
| product/licensing.spec.ts、../tools/release/licensing.test.mjs | 三语言和宽窄屏按需呈现许可全文，覆盖发行项缺失、受限与版本变更 |
| release/standalone.test.mjs | 端口占用、双来源、流订阅、强制退出与重开，原存档一次开局 |
| release/removal.test.mjs | 按四组入口实际发射 TypeScript 产物，检查禁用模块与测试装配缺席 |
| release/session.test.ts、release/observers.test.ts | 从创建到选择更改和重进，按来源记录 readUI 调用，验证 run、execute、complete 均无 UI，显式复用旧 ID 时检查占用 |
| release/world-capabilities.test.ts、release/content.test.ts | 驾驶世界与隔离夹具的装配、工具顺序、原文、重放和独立状态 |
| release/extensions.test.ts、stage/release.spec.ts、stage/live-state.spec.ts | 公开包的工具、记忆、联系人、独立分析、插件预设与舞台重进 |
| release/restore.test.ts、fixtures/columns.json | 关闭后复制并在新根重开，核对所有表列、生成列、上下文、来源、配置、凭据与无重发 |
| release/faults.test.ts | 外部效果已有但结果未写、SQLite 受理阶段磁盘满，恢复后新任务独立执行 |
| release/load.test.ts | 三组固定有效窗口，带索引计划和可选 SQLite 虚拟机重放 |

练车使用服务端 bootstrap 的预装归档。普通界面及恢复测试使用独立的最小商店夹具。小饭馆专项测试使用世界卡协议 1.0 和前端 SDK 0.6.0，请将 `SR_TEST_WORLDS` 指向含 `小饭馆-SR-1.5.1.zip` 的外部目录。运行 `pnpm exec vitest run --no-file-parallelism tests/baseline/worlds.test.ts tests/release/restore.test.ts tests/stage/world-state-access.spec.ts`，验证开局、立绘、账本更新和删轮恢复。常规构建和测试不要求这个目录。见[验证矩阵](../docs/release/matrix.md)和[未测项](../docs/release/limitations.md)。
