# SR 主题定制实施清单

[调研报告](research.md) · [产品与技术方案](design.md)

本清单供评审后执行。所有勾选框表示未来工作。本次未修改运行代码或发行输入。M0 可独立交付，M1 必须先通过透底、存储与可读性验证。M2 和 M3 保留在方案中，暂不建库、不预留公开字段。

## 一、实施顺序

```mermaid
flowchart LR
  A["01 建立基线"] --> B["02 修正声明映射"]
  A --> C["03 验证跨端绘制"]
  B --> D["04 定义分区和对比规则"]
  C --> D
  C --> E["05 本机图片和事务"]
  D --> F["06 宿主画布"]
  E --> F
  D --> G["07 舞台协议与绘制"]
  F --> H["08 编辑预览与恢复"]
  G --> H
  H --> I["09 联调与性能验收"]
  I --> J["10 文档和回退演练"]
```

### M0 · 现有主题声明

- [ ] **01　固定可复现基线。** 使用独立临时数据根和三套内置主题。用测试世界生成包含引号、正文、引用、链接、玩家消息和工具行的会话。增加自带舞台样式、显式对白色、半透明组件背景、配套阅读 CSS 四类夹具。记录 1280 × 840 和 375 × 812 的计算样式与截图。先复现奶油 solid 仍磨砂、默认对白未消费显式值，另测减少透明度已经有效。保留现有导入覆盖、失败恢复和内置保护断言。
- [ ] **02　让材质和对白声明生效。** 依赖 01。按[方案 4.1](design.md#41-m0-先接通现有主题能力)映射编译结果。以计算样式验收奶油输入区、展开按钮、会话信息面板均实色无滤镜，显式合格对白在默认样式下生效，未声明的两套主题维持原默认。覆盖亮色派生值 4.48∶1、配套样式明确覆盖、实色 → 磨砂 → 实色、纯 JSON、减少透明度及不支持滤镜。确认开局详情、首轮和流式结束后颜色一致，属性、样式节点无残留。

### M1 · 本机壁纸与分区材质

- [ ] **03　先做跨端可行性验证。** 依赖 01。用隔离环境的测试图验证 Host 单底图、透明 Frame、桌面系统侧栏、Android 可信选图与持久化。对比原生和 Web，记录首帧、移动键盘、旋转、切后台、透明接缝和实际滤镜采样区域。输出「可用 / 不能透底 / 不支持滤镜 / 无法持久化」矩阵。无真机证据标记未验。不能透底时不把图片交给 Frame，不将平台缺口计为通过。
- [ ] **04　实现可读性和材质求值。** 依赖 02、03。定义三种分区的有效值，复用现有主题色和实色回退。输入优先级、切换来源和重置行为写成表驱动测试。用 [调研 4.2](research.md#42-可读性实验) 的对比值、黑白混合图、中间亮度同色、半透明前景、局部 CSS、强制颜色和缺少系统媒体查询作边界。亮色 80% 的引用必须受到保护，无法证明可读则实底。验证禁用磨砂不会改变文字透明度。
- [ ] **05　实现个人图片生命周期。** 依赖 03。Host 校验、解码、校正方向、缩放重编码，保存一次有效偏好与当前 Blob。覆盖格式伪装、动图、超像素、损坏、撤销、配额耗尽、数据清理、版本过新、并发写入和晚到解码。断言失败保留已应用图片，取消无落盘，重开可恢复，移除不留孤图，不含原文件名、位置元数据和 Blob URL。
- [ ] **06　接入 Host 画布和侧栏。** 依赖 04、05。将背景放到滚动内容之外，管理页保持稳定底色，区分全局和仅会话。处理桌面原生透底、窄屏抽屉、右面板、标题拖动区域及 Frame 上方模型按钮。覆盖路由切换、无壁纸首次打开、快速换图及安全启动。验收单张图片只绘在 Host，页面无新点击遮挡、横向滚动或首屏等待。
- [ ] **07　接入会话显示参数。** 依赖 04。核对分支当前协议号后同步调整 Host、Frame、握手测试和文档。初始展示和后续替换共用严格校验。只对会话发送有限参数。Frame 对作品样式、清晰模式和安全底色拥有最终限制。用无样式、仅字体、背景图加遮罩、组件自绘四种世界验证。测试无效字段、错误会话、旧修订、连接中断、重新进入、无图片或 URL 出现在端口消息。确认只更新绘制状态、无新增初始化或历史读取，介绍和插件设置不受影响。
- [ ] **08　编辑、预览和退出。** 依赖 06、07。设置页增加单一入口和清晰开关，接入固定样例、横竖屏裁切、搭配、分区、恢复单项和整体恢复。复用现有 UploadButton、Range、Switch、Modal 和三语文案。草稿仅本地预览，应用一次提交，取消完整恢复。测试 Esc、Tab 循环、键盘调焦、读屏数值、窄屏操作条、舍弃草稿和多窗口冲突。清晰开关与安全启动均能脱离有问题的外观。
- [ ] **09　完成端到端及成本验收。** 依赖 08。执行下方矩阵和[性能预算](design.md#45-性能和验收预算)。在长对话上分别验证停在历史、跟随生成、输入法组合、打开伴随栏和抽屉的场景。检查 10 秒拖动、20 次换图取消、A → B → A、窗口重新激活、离线重开，统计请求、帧时间、图片对象及内存。核对页面、事件和日志不含私人图片数据。
- [ ] **10　交付说明与回退演练。** 依赖 09。记录 M0 的两处可见变化、设备本地数据边界、作品优先例外、作者参数和支持矩阵。更新长期契约与验收文档，清理过期协议号。演练安全启动、清除个人设置、旧版本忽略新库、Host 与 Frame 成组恢复。交付时列出实际通过、失败、未验证环境与证据位置。部署、打包发布及生产迁移不在本清单授权内。

## 二、计划文件树

以下为实施预估，文件均相对 SillyRealms 根目录。标有「新增」「修改」的文件均留待实施，计划删除文件为零。新模块仅从既有公开入口导出，避免让业务页依赖内部存储实现。

```text
apps/server/src/platform/appearance/
  theme-style.ts                     修改  显式作者声明与受控样式输出
  theme-palette.ts                   修改  阅读配色的最终背景检查，保留旧包安装规则
  index.ts                           修改  同步生成 Host 与 Frame 的有效对白映射
  theme-style.test.ts                新增  声明优先级、限制与原有配色兼容
packages/contracts/src/
  frame.ts                           修改  会话显示值、消息校验与握手版本
apps/web/src/
  host/controls/appearance/
    index.tsx                        修改  对外暴露独立的本机外观订阅和安全启动
    preferences.ts                   新增  草稿、应用、设备偏好与修订管理
    wallpaper.ts                      新增  按需处理图片、持久化与释放
    preferences.test.ts              新增  无图、错误、并发、清除和恢复
  host/pages/settings/
    SettingsPage.tsx                 修改  入口、状态摘要和清晰模式
    BackdropEditor.tsx               新增  样例、焦点、材质与确认操作
    BackdropEditor.module.css        新增  桌面双栏与窄屏布局
  host/shell/
    AppShell.tsx                     修改  单个装饰背景和路由范围
    AppShell.module.css              修改  原生侧栏与应用画布合成
  host/stage/
    StageHost.tsx                    修改  稳定连接、发送显示值和取消订阅
    SessionPanel.module.css          修改  右侧管理栏底色与抽屉
  host/transport/
    channel.test.ts                  修改  协议号与版本不匹配断言
  frame/
    root.tsx                         修改  初始化和展示消息应用，释放旧样式
    layout.tsx                       修改  作品样式优先及阅读衬底范围
    SessionContexts.module.css       修改  清晰模式关闭上下文遮罩滤镜
  ui/
    index.tsx                        修改  复用公开入口导出纯显示计算
    material.ts                      新增  分区有效值、对比求值与原因
    material.test.ts                 新增  合成色、设备约束和恢复行为
    frame.css                        修改  舞台透底、衬底与伴随栏
    markdown/default.css             修改  统一默认对白变量与局部覆盖
    styles/composer-material.css     修改  材质、饱和度和实底保护
    styles/Sessions.module.css       修改  输入区与宿主模型按钮的对比
    styles/components.css            修改  必要输入边界和稳定面板底色
    components/ui/InfoHelp.module.css 修改 清晰模式帮助浮层
    tool-detail.css                  修改  清晰模式工具详情遮罩
    i18n/locales/settings.ts         修改  中英日编辑、恢复及错误文案
    i18n/locales/sessions.ts         修改  作品覆盖提示和会话说明
tests/
  product/theme-import.spec.ts       修改  切换主题、导入及回退的最终样式
  product/appearance.spec.ts         新增  选图、草稿、跨窗口和隐私
  stage/appearance.spec.ts           新增  材质、作品隔离、通道和阅读保持
  stage/composition.spec.ts          修改  检查作品实际背景、遮罩与局部消息样式
docs/
  web-ui.md                          修改  设置行为、性能与浏览器验收
  authoring.md                       修改  作者样式目标与个人背景的作用范围
  runtime/stage.md                   修改  会话展示消息和生命周期
  plugin-development.md              修改  同步实际 Frame 版本
  recovery.md                        修改  本机图片备份边界和安全启动
AGENTS.md                            修改  实施协议调整时同步长期版本原则
apps/web/AGENTS.md                   修改  同步版本与 Host 私图归属
```

无须修改 SDK、平台会话配置、SQLite 结构、世界导入器、发行主题或原生窗体权限。若原生能力验证提出新依赖或需要改变权限，先记录差异、成本与替代路径，再独立评审。

## 三、验收矩阵与执行入口

| 维度 | 最小覆盖 | 通过标准 |
|---|---|---|
| 画面 | 3 个内置主题、1 个旧配色、1 个自定义包，黑、白、明暗交错、人物偏边图片 | 正文、对白、引用、链接、提示、选区与焦点在实际合成色上达标，未把滤镜当作可读性保证 |
| 页面 | 世界库、详情开局、设置、编辑表单、会话、命令菜单、用量和确认弹窗 | 适用范围正确，不透出敏感表单，不隐藏操作，管理页与作品样式互不残留 |
| 设备 | 1280、375、320 CSS px，桌面 Chrome、macOS / Windows 宿主、Android WebView 真机 | 单独记录每个环境，不以窄屏模拟替代真机。首屏无错误色闪烁，安全区、原生按钮、键盘和旋转正常 |
| 可访问性 | 清晰模式、减少透明、提高对比、强制颜色、减少动态、键盘、文字间距和 400% 缩放 | 不丢失文字或操作。系统设置优先，手动恢复无障碍选择后原搭配仍在 |
| 运行连续性 | 长历史、流式、选区、中文输入法、未发送草稿、侧栏拖动、组件实例 | 变更显示值不增加会话 init、历史和目录请求，不改变阅读锚点与输入，离开后不响应旧事件 |
| 资源与异常 | 损坏、无空间、失效引用、禁用存储、未知版本、重复申请、删除与恢复 | 可用实色继续使用，失败不覆盖旧数据，私图不出 Host，不留下失效对象或重复滤镜 |

在仓库根目录使用独立测试数据，先构建，再执行有针对性的检查。以下命令供新增测试落地后运行，本次调研并未执行这些未来用例。

```sh
pnpm build
pnpm exec vitest run apps/server/src/platform/appearance/theme-style.test.ts apps/web/src/ui/material.test.ts apps/web/src/host/controls/appearance/preferences.test.ts apps/web/src/host/transport/channel.test.ts
pnpm exec vitest run --no-file-parallelism tests/product/theme-import.spec.ts tests/product/appearance.spec.ts tests/stage/appearance.spec.ts tests/stage/composition.spec.ts
pnpm exec vitest run --no-file-parallelism tests/stage/reading-scroll.spec.ts tests/stage/streaming-text.spec.ts tests/stage/story-run-aside.spec.ts tests/product/session-panel.spec.ts
pnpm typecheck
pnpm lint
pnpm test
pnpm test:product
pnpm test:stage
pnpm test:native
```

原生用例按当前仓库的构建前置条件准备测试产物，另做真机验收。测试输出、录屏和图片使用独立临时目录。只在获得实施授权后执行这份清单。
