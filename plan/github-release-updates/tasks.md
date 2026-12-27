# SR 启动检查与一键升级实施清单

配套[修订方案](design.md)。T1 至 T8 的代码和文档已落地，下方复合验收项在全部覆盖后再勾选。交付要求包括 Android、Windows 和 macOS 的应用内升级。Web 的范围止于查新和查看详情。

## 本地验收结果

- T1 至 T5 已完成版本注入、启动与手查、红点和对话框、签名清单、下载取消、校验、备份与安装交接。已验证范围见[发行矩阵](../../docs/release/matrix.md#应用更新)。长时间运行、全部辅助功能和全部异常组合仍需独立验证。
- T6 已构建同一测试证书签名的两个直发包。使用真实 APK、模拟 GitHub 响应和模拟安装交接验证了从 0.1.0 到 0.1.1 的服务流程，尚缺 Android 真机系统安装验收。
- T7 已接入 Windows NSIS 与 macOS ZIP 更新，已构建 macOS arm64 内部包。三种桌面目标仍需正式签名及操作系统替换验收。
- T8 已补充文档与自动化用例。正式发布前按[交付说明](../../docs/release/cutover.md)完成授权复核及签名验收。0.1.1 只用于隔离演练。

## 任务与验收

- [ ] **T1 核对版本来源和原生发行包**。清点仓库匿名可见性、产品线、渠道、历史版本、签名身份和最低基线。注入可信构建信息。沿用桌面 v、安卓 android-v，Web 暂用 web-v 发布说明。补齐 Mac 双架构 ZIP、Windows NSIS 更新元数据、APK 签名身份和原生签名清单。在草稿夹具验证缺包、重名、附件被换、说明摘要不符、错误证书、架构和 versionCode 未递增。真实发布需单独授权。
- [ ] **T2 实现每次启动一次的检查与手动检查**，依赖 T1 的契约。注册 ready 阶段任务、进程内状态、手查和快照接口，设置检查总超时，处理关机取消。模拟混合标签、0.10.0 与 0.9.9、跨页、预发布、限流、撤回、网络中断。验证连续两次重启各查一次，运行超过一天、恢复前台、刷新、窗口重建或进入设置均不产生额外查新。手动检查可随时触发，在途请求合并。
- [ ] **T3 接入启动展示、设置红点和版本行**，依赖 T2。启动进度增加「检查更新」，无网时首屏仍正常打开。设置入口显示唯一全局红点。设置行含「当前版本」、实装版本号和「检查更新」，仅有新版时显示红色「新版本」。手查结果行内显示。验证启动完成前后两种返回顺序、慢网、失效结果、多标签和打开设置不清除标记。检查没有通知、自动弹窗、额外菜单红点或定时任务。
- [ ] **T4 完成详情弹窗与交互**，依赖 T3。红色标签触发，展示新版本号、发布信息、真实变更及安装影响。验证当前版本仅在设置行显示，弹窗中不出现。仅「稍后」「立即升级」，没有右上角第三个按钮。验证「稍后」、Esc、遮罩和返回键保留红点。Web 升级按钮禁用且有说明，安装路由不存在。覆盖三语言、深浅色、窄屏、安全区、键盘、读屏、长版本、超长及缺失说明。检查其他 Modal 仍保留原关闭按钮。
- [ ] **T5 打通原生升级任务**，依赖 T1、T2、T4。受限接口接收候选 ID，复核后执行下载、校验、安装交接与进度同步。实现「稍后」取消下载、任务幂等、停写、快照和新版本首次启动确认。验证重复点击、取消竞态、下载中断、安装中断、错误签名、磁盘不足、目标撤回、活动会话、草稿保护和迁移失败。禁止从 Frame、插件或 Web 发起安装。
- [ ] **T6 完成 Android 直发版一键升级**，依赖 T5。实现变体权限、系统授权、包名与签名校验、安装会话和结果恢复。用两份连续同签名 APK 在 arm64 真机上验证一次点击即可进入系统安装流程，无需浏览器或手选文件。覆盖首次授权、拒绝、取消、系统杀进程、重开版本核对和原存档读取。
- [ ] **T7 完成 Windows 和 macOS 一键升级**，依赖 T5。接入受控 updater 和退出协调。在 Windows x64、Mac arm64、Mac x64 分别验证签名包下载、架构选择、自动退出安装和重启。不能跳转 Release、额外点击安装或在普通退出时误装。验证停服失败时恢复，重启后版本和原数据正确。
- [ ] **T8 回归与交付**，依赖 T6、T7。更新长期边界、产品使用、构建、恢复与测试文档。在临时数据根验证三端启动检查和手查，确认原生升级后无旧标记、Web 无文件替换能力。记录脚本、浏览器、模拟器、实机及外部 GitHub 各自的证据。没有正式签名或设备验证的目标不得标为通过。

## 实施文件树

加号为新增，波浪号为修改，无计划删除文件。KT 表示 apps/android/app/src/main/java/com/sillyrealms/android。

```text
SillyRealms/
  ~ .github/workflows/{desktop,android}.yml       签名附件、架构和草稿校验
  + tools/release/update-manifest.mjs 构建身份和原生发行清单
  ~ tools/cli/index.mjs                            启动进度中的检查更新
  ~ tools/architecture/modules.mjs                 登记模块与依赖边界
  ~ packages/contracts/{package.json,src/native.ts} 契约导出和宿主消息
  + packages/contracts/src/app-update.ts           构建、候选和任务状态
  ~ apps/server/src/main/{index,compose,embedded,web}.ts 注入身份和启动步骤
  + apps/server/src/platform/app-update/{index,github}.ts 选版、内存状态和验证
  + apps/server/src/api/routes/app-update.ts       查新、快照与原生专属升级操作
  + apps/server/src/main/upgrade.ts                停写、数据保护与启动核对
  + apps/web/src/host/controls/management/app-update.ts         状态读取、手查与原生任务调用
  ~ apps/web/src/host/controls/management/ManagementData.tsx 启动态与共享状态
  ~ apps/web/src/host/shell/{AppShell.tsx,AppShell.module.css} 仅设置入口红点
  ~ apps/web/src/host/pages/settings/SettingsPage.tsx 版本行
  + apps/web/src/host/pages/settings/VersionRow.tsx 和 VersionRow.module.css 标签、详情和进度
  ~ apps/web/src/ui/components/ui/Modal.tsx        可选隐藏关闭按钮，默认行为不变
  ~ apps/web/src/ui/i18n/locales/settings.ts 三语文案
  ~ apps/desktop/{package.json,scripts/package.mjs,src/main.ts,src/service.ts} 打包和进程消息
  ~ pnpm-lock.yaml                                 锁定桌面更新依赖
  + apps/desktop/src/update.ts                     验证、退出安装、重启
  ~ apps/android/{app/build.gradle.kts,runtime/service.ts} 直发变体与任务转发
  + apps/android/app/src/direct/AndroidManifest.xml 限定直发权限
  ~ KT/{MainActivity,RuntimeService,RuntimeConnection}.kt             授权、安装交接与恢复
  + KT/AppUpdate.kt                                APK 验证及安装会话
  + tests/app-update.test.ts 选版、时机与异常
  + tools/release/update-manifest.test.mjs          签名与附件校验
  + tests/product/app-update.spec.ts               浏览器交互
  ~ tests/native/desktop.test.mjs                   宿主版本及权限验证
  ~ AGENTS.md、apps/{server,web}/AGENTS.md          核心职责和权限边界
  ~ docs/{product,web-ui,architecture,recovery}.md 操作、界面、架构和恢复
  ~ docs/release/{cutover,matrix,limitations}.md、tests/scenarios.md 验收证据与限制
```

实施后按仓库顺序运行 pnpm lint、pnpm typecheck、pnpm build、pnpm test、pnpm smoke、pnpm test:stage、pnpm test:product、pnpm test:release。按[交付说明](../../docs/release/cutover.md)串行构建原生产物和执行原生测试。升级演练限定在专用测试安装与临时数据根。
