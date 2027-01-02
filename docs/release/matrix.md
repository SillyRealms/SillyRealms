# 本地验收记录

本页保留各阶段的验收证据和复验入口。发布新版本时按[发布规范](README.md)核对本次提交、目标平台和实际验收范围。不要把历史结果填作本版结论。

## V12 复验入口

使用独立临时目录，从[发行清单](../../distribution/manifest.json)完整构建。下表给出本版应核对的行为，历史结果按原版本保留。完整场景和命令见[产品行为对照](../../tests/scenarios.md)。

| 范围 | 本版验证内容 | 入口 |
| --- | --- | --- |
| 数据库与重开 | 空根直建 V12，备份并升级 V10 和 V11，核对插件固定顺序及失败回滚，拒绝更早旧库、未来版本和同版结构漂移，单独遗留初始化记录时保留原件 | `tests/database-migrations.test.ts`、`tests/initialization.test.ts` |
| 世界与存档 | 建档与正式叙事不自动写入世界轮次状态，读取目标 Thread 最近一次实际保存值，关闭 World 推理时仍可加载组件 | `tests/world-opening-state.test.ts`、`tests/stage/world.spec.ts` |
| 推理与资料 | 显式 Agent ID、手动插件依赖、关键词提前去重、角色和世界书原文工具、技能按需读取 | `tests/session-runtime.test.ts`、`tests/world-capabilities.test.ts`、`tests/release/world-capabilities.test.ts`、`tests/skills.test.ts` |
| 插件页面 | 四种组合、独立页面依赖、绑定、Pin 顺序、错误恢复、跨窗口变化与未保存输入保护 | `tests/plugin-pages.test.ts`、`tests/product/plugin-pages.spec.ts` |
| 预装与插件 | 按[插件来源](../../distribution/README.md#插件来源)核对提交快照和正式 Release 附件。离线首次启动仅安装行动建议、状态与记忆，均默认启用。检查标准叙事已关联状态与记忆。分别停用，卸载一项后重启，确认另一项保留停用状态且不恢复已卸载项。已有工作区升级不补装新插件，保留曾经预装的插件及其启停状态。区分包内定义和用户副本 | `tools/release/build-resources.test.mjs`、`tests/initialization.test.ts`、`tests/distribution.test.ts`、`tests/preinstall.test.ts`、`tests/plugin-agents.test.ts` |
| 会话与舞台 | 订阅先于三个独立查询，GET 零写入，用户偏好稀疏存储，变更后局部刷新，按来源和 Thread 隔离 | `tests/session-ui.test.ts`、`tests/stage/session-opening.spec.ts`、`tests/stage/thread-context.spec.ts` |

<a id="v9-checks"></a>
### V9 工作区验收记录（历史）

2026-12-29，macOS arm64，Node 22.23.2，pnpm 10.12.1。主项目基线 `b0bbe15d` 加本次改动。将工作区的受控文件和新增源码、测试、发行原件复制到独立空目录，排除旧构建产物和依赖，执行 `pnpm install --frozen-lockfile`。独立构建不依赖相邻项目。临时 Web 和舞台端口为 47692、47693。

| 命令 | 实测结果 |
| --- | --- |
| `pnpm typecheck`、`pnpm lint` | 通过，包含架构边界检查 |
| 独立目录 `pnpm test` | 全量构建通过。CLI、架构与冒烟 34，服务端 191，桌面 4，前端 41，集成 309，共 579 项通过 |
| 独立目录 `pnpm test:release` | 15 项 Node 测试和 17 项 Vitest 测试通过，核对 370 个发行文件、631 个锁定依赖条目。100、10,000 和 100,000 条历史样本均读取 22 行，无变量调用 |
| `pnpm test:stage`、`pnpm test:product` | 92 和 91 项通过。浏览器回收先关闭上下文，清理钩子允许 30 秒，交互断言超时不变 |
| 桌面和 Android 分别 bundle 后执行 `pnpm test:native` | 4 项通过，覆盖 Electron、Android 内嵌服务包和离线技能重启。桌面在标题栏动画结束后复核按钮位置 |
| `pnpm exec vitest run tests/baseline/worlds.test.ts` | 驾驶世界通过。未设置 SR_TEST_WORLDS，跳过 1 项外部客栈样本 |
| `pnpm license:check` | 本地通过。[授权记录](../../distribution/rights.json)中标准叙事模板、驾驶世界及行动建议新版摘要待确认，暂不满足公开发行条件 |

本轮未使用真实模型和媒体服务，未进行 Android 真机验证、签名安装或主应用发布。现行协议见[插件](../runtime/plugins.md)、[预设](../runtime/models-and-agents.md)和[世界能力](../runtime/world-capabilities.md)。

### 世界状态稀疏读取

本地 arm64，Node 22.23.2，Node SQLite 3.53.4。用 `SR_SQL_STEPS=1 pnpm exec vitest run --reporter=verbose tests/world-sparse-state.test.ts` 采样。当前 Thread 先有一轮开局，再追加 4,096 轮。两处模板依赖共用一次 `page({key:'state',limit:1})`。查询计划按 `runs_page` 索引倒序读取轮次，再按 RunData 主键探测。底层多取一行判断是否还有数据，World 至多收到一条已解析值。

| 已保存状态的位置 | SQL 返回行数 | 结果 JSON 字节 | 单次 SQL 毫秒 | SQLite VM 指令 |
| --- | ---: | ---: | ---: | ---: |
| 仅开局，尚无后续轮 | 1 | 207 | 0.031 | 413 |
| 仅开局，已有 4,096 个后续轮 | 1 | 207 | 0.880 | 41,373 |
| 全部缺值 | 0 | 2 | 1.052 | 41,367 |
| 开局后的前两轮 | 2 | 345 | 0.764 | 41,368 |
| 最近两轮 | 2 | 357 | 0.041 | 428 |

耗时只统计 Node 执行这一条查询。指令数来自 Python SQLite 3.49.1 在同一隔离测试库中只读重放，包含连接首次执行的开销。返回行数有上界，索引探测成本会随无值轮次的间隔增大。单次抽样仅用于说明查询形态，不代表长期性能。

## 仓库根目录切换验收（历史记录）

在 macOS arm64 使用 Node 22.23.2 和 pnpm 10.12.1，从锁文件重新安装。测试使用临时数据目录，未迁移旧存档。

| 范围 | 结果 |
|---|---|
| 工作区 | lint、类型检查、构建和启动探测通过。基础测试 196 项、舞台 11 项、产品 11 项、发行验证 22 项通过 |
| 世界卡样本 | 另用历史版本的《小饭馆》和《教妹妹开车》运行 4 项测试，含导入、升级和资料加载 |
| 原生宿主 | 2 项通过，覆盖打包后的 Apple Silicon 应用和 Android 包内的 Node 服务。核对 265 个构建产物和 614 项锁定依赖 |
| 应用身份 | 桌面与 Android 展示名称均为 SillyRealms，应用 ID 保持不变。macOS 本地签名校验通过。Android Debug、Internal 和测试 APK 构建通过，Internal 签名与 16 KB 对齐检查通过 |

本轮未执行设备端仪器测试、Windows 和 Intel Mac 实机验证、生产签名、公证或远端 CI。下文是早期验证记录，环境、统计和证据仅对应各自的构建。

## 0.1.0 初次独立构建（历史记录）

本轮在 macOS 26.6.2 arm64，Node 22.23.2，pnpm 10.12.1 上执行。基线 8ba9a16c，当时使用未提交的工作区。锁文件 SHA-256 为 9b52a6d96a85323648a6dd235d7cee142458a4e7fbfcd5a3e8f1abd7d91a84a8，发行清单 SHA-256 为 c80c9b425ddfca036f199385a84c914fbf4b87bb72455cd625e7f31d7038acf2。版本号只标识本次本地候选。

### 当时的结果

| 路径 | 观测与结果 | 复核入口 |
|---|---|---|
| 独立工作区 | 冻结安装、lint、类型、构建、smoke 通过。独立副本未复制父工程或旧数据。246 个构建文件逐项相同，锁文件 584 项 | [本地检查](../../CONTRIBUTING.md#本地检查)，dist/release/inventory.json |
| 结构与服务 | Node 18 项、Server 78 项、Web 5 项、Desktop 4 项、集成 82 项通过 | pnpm test |
| 开局与资料 | 《小饭馆》开局无推理。武学资料先于输入提交。连续读取角色和往事共 3 次请求，各准备方法一次。再提及无重复资料，临时建议不增加历史 | tests/release/world-provider.test.ts，tests/world-saves.test.ts |
| 驾驶与状态 | 两种开局 UI、状态与本轮和下轮读取，移除推理来源后仍有世界 UI，零推理捕获 | tests/stage/world.spec.ts，tests/release/world-provider.test.ts |
| 预设与应用 | 5 项 Chrome 产品流程通过。首次模型、三来源五工具、标准预设编辑和恢复、停用、冲突、重进 | pnpm test:product |
| 舞台与前端扩展 | 10 项 Chrome 流程通过。50 次切换，51 次视图读取、一次订阅、25 次源码请求。插件离场后监听归零。原舞台和预设恢复时草稿保留 | pnpm test:stage |
| 扩展组合 | 测试插件按公开包安装。骰子只有工具，记忆按有效历史去重，手机在两个存档分别使用同名 Thread。状态组件发起一次临时分析、一次世界状态写入并写回 Run，切走未再触发 | tests/release/extensions.test.ts，tests/stage/release.spec.ts |
| 移除与恢复 | 单独编译 Agent、通用会话、世界业务、无世界插件四组入口。Web 端口冲突后可启动，强退重开无重复开局。关闭后异地恢复。磁盘满、工具中断、同 ID 凭证以及 UI 调用计数 | pnpm test:release，5 项 Node 与 17 项 Vitest，含上述部分用例 |
| 原生服务 | 2 项通过。临时目录启动 Android Node 和打包版 Electron 45.5.0。验证授权、双端口、舞台无原生桥、开局和关闭 | pnpm test:native，设置 SR_TEST_DESKTOP 指向打包后的可执行程序 |
| Android 设备 | 专用 API 35 arm64 模拟器上 5 项 instrumentation 通过。覆盖旋转、系统返回、输入法布局模拟、权限拒绝、文件挑选取消、凭据与服务及渲染进程丢失 | apps/android/app/src/androidTest |
| 生产内容 | 比对 Android、桌面内容目录、打包 .app。另核对 APK 内 sr.zip 摘要和全部 13,630 个文件，使用指定 NDK 去掉未使用符号后比对 libnode.so | tools/release/verify.mjs，dist/release/logs/apk-contents.log |

## 历史查询抽样（历史记录）

以固定最近两轮、四条有效 Entry 和两条分页 Run，在预置 SQLite 上每种规模重复 20 次。每组两次脚本推理，第二次额外注册 100 个未选来源。两次分别绑定 3 个来源，各调用 2 次变量方法。首响应列记录两次本地模拟请求返回时刻，单位毫秒。

| 历史条数 | 应用行数 | 序列化字节 | 查询 p50 / p95 毫秒 | 首响应毫秒 | 进程峰值 RSS KiB |
|---:|---:|---:|---:|---:|---:|
| 100 | 22 | 5889 | 0.293 / 0.485 | 5.83 / 1.76 | 129440 |
| 10000 | 22 | 6001 | 0.228 / 0.271 | 2.50 / 1.95 | 137584 |
| 100000 | 22 | 6057 | 0.219 / 0.846 | 2.45 / 1.72 | 143360 |

运行 `SR_SQL_STEPS=1 pnpm exec vitest run --reporter verbose tests/release/load.test.ts`。EXPLAIN QUERY PLAN 未发现 entries 或 runs 全表扫描。Python SQLite 3.49.1 在只读副本上重放同组 SQL，逐指令计数均为 1,265。该指标衡量虚拟机执行量，不能换算成物理读盘次数。峰值包含整个进程。采样未覆盖长时间运行或公网模型。

构建日志和清单保存在本地 dist/release，运行新一轮校验会更新清单。更完整的用例归属见[场景索引](../../tests/scenarios.md)。[未覆盖项](limitations.md)独立记录。

## 应用更新

| 检查 | 复验入口 | 已覆盖 |
|---|---|---|
| 服务与安装交接 | `pnpm exec vitest run tests/app-update.test.ts` | 启动与手查合并、限流、Beta 与正式版比较、签名校验、双架构 Mac 和 Windows 选包、二次确认打开、撤回、取消、备份失败、系统拒绝、Web 不联网检查 |
| 交互 | `pnpm exec vitest run tests/product/app-update.spec.ts --no-file-parallelism` | 模拟接口，检查设置红点、版本行、窄屏与桌面弹窗、下载按钮和取消操作 |
| 发行清单 | `node --test tools/release/update-manifest.test.mjs` | Beta 和正式版统一清单、资产摘要、构建回执与签名密钥匹配 |
| 原生宿主 | `SR_TEST_DESKTOP` 指向 macOS arm64 内部包可执行文件，运行 `pnpm test:native` | 桌面版本和架构、未认证访问与舞台隔离、两端打包服务离线重开 |
| 隔离演练 | 临时数据根、模拟 GitHub 和系统交接 | 同包名同测试证书直发 APK，0.1.0 到 0.1.1，versionCode 从 4 到 5。用实际目标包验证签名清单、下载、快照、重启版本和存档 |

系统安装和公开发布仍需[独立验收](limitations.md#应用更新)。

## 扩展验证的边界（历史记录）

- 变更只涉及 tests/fixtures/extensions、tests/release 和 tests/stage 的测试输入与断言。安装包通过已公开的清单、QuickJS 和组件 SDK 实现。测试装配可观测调用次数与数据库结果，包内代码没有测试入口。用例中的舞台、联系人与骰子是最小实现。
- 掷骰子只选一个工具，不提供变量或上下文。手机调用绑定显式 Thread、预设、工具和自己的 inbox。记忆只读有效历史与自己的 notes。不同存档的同名私聊有独立结果。单个 Provider 的两个工具只选一个，先后用两种预设执行，未选工具即使抛错也没有被调用。
- 状态分析监听正式完成后调用临时推理，再分别写世界状态与 RunData。关闭贡献后原组件不再产生额外请求。另一个 390 像素宽的测试将两个同名 Edit 组件挂在同一位置，主线响应暂停时从世界组件与插件组件依次写入 6 和 7。保存时间保持原值，正式任务仍在运行。两个来源分别只加载一次。
- 仅 Hook 的插件在 Stop 中抛出错误，另一个监听器与正式任务继续完成。停用后没有后续调用。另一次试验使 PreModelRequest 的 Worker 队列饱和，20 次临时调用与停用后一次正式执行均成功。日志里的 HOOK_FAILED 为该故障注入预期。单独的 Worker 用例覆盖超时和清理。
- 50 次切换前后，页面内已创建 MessageChannel 数均为 2，当前测试订阅数均为 0，存活 Blob URL 从 0 变为 1。此观测覆盖一个文档的切换过程。两个宿主端口的回收由进程用例独立断言。
- 预设没有业务来源时仍可打开舞台。覆盖测试用同一存档从 Original 换成 Latest，重新进入读取新组件、新名字和语言，原历史正文和引用保持，已生效关键词不重复注入。移除推理来源后状态和组件仍可访问。

## 工作区初始化回归

`tests/initialization.test.ts`、`tests/preinstall.test.ts` 和 `tests/distribution.test.ts` 验证交接中断、内置主题修复、模板变版、预装重试和卸载后不重装。`tests/product/new-preset.spec.ts` 验证空名称和独立保存。桌面端运行 `node --test tests/native/desktop.test.mjs`。安卓设备验收单独记录。
