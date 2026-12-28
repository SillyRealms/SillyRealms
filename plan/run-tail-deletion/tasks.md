# 尾轮删除与 run.deleted Hook 实施任务

对应[技术方案](design.md)。实施基线为 SillyRealms 提交 `6907b20a`。勾选表示该项实现已落地，验证范围和复跑结果见末尾记录。

## 1. 公开契约和类型

- [x] 将 Frame 协议从 9 升至 10。Host 与 Frame 使用共享协议常量。验证正确来源、窗口、nonce、端口和版本，9 与 10 混用时拒绝握手，禁止降级。
- [x] 扩展 `runs.delete` 严格输入和 `SessionView.runs.delete` 为 `{threadId: string, runId?: string}`。保留旧调用、`options`、回执的原有字段和平台事件类型，返回完整 `RunDeleted`。显式空值或非法 ID 不得当作省略。
- [x] 在清单枚举、Hook 输入映射、公开生命周期类型和插件 SDK 两个入口增加 `run.deleted`。把删除和完成各自的上下文与通用执行 Hook 区分，保持旧 Hook 的权限和类型。
- [x] 编译期验证删除上下文只有 `sessionId`、`signal`、`pluginData`，不能访问 `agent`、`events`、`runData` 和历史。运行时验证仅声明删除、与完成混合、缺少导出、错误名称、重复声明、旧清单。

## 2. 服务端统一校验与同步删除

- [x] Host 编码可选 `runId`，保留调用来源。HTTP 接受原无参数路径或唯一 `?runId=<id>`，拒绝重复键、空值、首尾空格、未知键、数量、范围和非空请求体。验证授权及来源绑定失败。
- [x] Session Runtime 透传目标。Threads 在原事务内核对 Thread、写入凭证、活动任务、实际尾轮、结束状态、传入 ID 和用户消息。只删除取到的正式尾轮，不增加预检请求。同步返回完整 `RunDeleted`。
- [x] 直接调用服务端，分别验证未指定、指定合法尾轮、历史轮、其他会话或 Thread 的 ID、不存在的 ID、重复指定已删轮、开场白、空对话、预受理占用、生成和停止中、停止后无正文。错误码与[校验顺序](design.md#31-请求与服务端校验)一致，错误时当前尾轮保留。
- [x] 用最外层提交回调登记后台任务并发布平台事件。会话活动时间写失败、外层事务回滚时历史、活动时间、用量、RunData 均不变，无 SSE、Hook 或后台占用。发布失败或分派异常不能改变提交结果。

## 3. 服务端订阅、分派和资源释放

- [x] 将删除回调建模为独立登记能力，挂接现有登记、替换、注销和占用管理。提交时冻结一次 `RunDeleted` 并固定订阅实例，按实例异步分派。SSE 和 Hook 互不依赖。无登记者不做额外历史读取。
- [x] 仅在插件全局启用且已登记时订阅。验证无页面、缺少模型或预设、当前预设禁用该插件、原轮未选择该插件、私有 Thread。对比全局停用、注销、仅普通执行 Hook、同名插件事件和整个 Thread/Session 删除均无分派。
- [x] 采用现有普通通知的队列和超时。验证抛错、超时、队列饱和、同一插件替换、停用、带数据卸载、关服取消。已捕获的任务不转交新实例，结束或失败均释放占用，排队期间不能清空私有数据。
- [x] 核对响应无需等待 Hook，其他插件不受单个失败者影响，下一轮仍能立即发送。服务端 SSE 和 Hook 的六字段和时间戳匹配，每实例每次提交至多分派一次，日志不含私有值。删除不创建 Agent 执行记录。

### 3.1 后台任务与升级互斥

- [x] 提取 `completionTasks` 的后台登记与释放逻辑，完成、删除分开计数。完成回调保持原限额和 60 秒期限。删除通知复用普通脚本队列，含排队 10 秒，单实例待完成删除任务上限 16。验证队列满、脚本超时、异常和关服的释放。
- [x] 提交后、请求返回前登记占用。单独挂起删除 Hook，确认活跃推理及完成回调均为零时 `runtime.busy()`、`extensionInUse` 仍为真。按实例验证 `drain`、退役等待、切换版本、带数据卸载与 `close`，最后一个任务结束后恢复空闲。
- [x] 用临时数据根和测试升级宿主验证两个检查点。删除 HTTP 请求已完成但回调仍在排队或执行时，发起升级返回 `failed/busy`。下载期间启动删除并保持回调未完成，进入备份前再次检测为忙。两种情况都不得备份或安装。
- [x] 释放回调后允许新的升级请求。处于 `preparing` 或 `installing` 时删尾返回 `409 UPDATE_BUSY`，历史和通知次数不变。验证原组合根 `writes > 0 || runtime.busy()` 生效，不增加升级锁，不执行真实安装。

## 4. QuickJS 接入与插件数据边界

- [x] 单独区分删除订阅、普通推理通知和 `run.completed`，只订阅删除的脚本可独立登记。复用普通通知脚本与私有数据端口，保持 `strictPortArgs`。仅在提供给预设的目录移除删除项，混合插件保留其他能力，安装预览和管理页仍可看到完整声明及全局通知范围。
- [x] 使用测试用 ZIP 插件走安装、启用、删除、读取 PluginData 全流程。验证收到正确标识、重复清理安全、未关联记录保留、不能访问其他插件数据或新增模型调用。清单与运行时两侧均测。
- [x] 构造慢完成回调与删尾交错。证明 RunData 迟到写入失败，既有插件索引行被删除后带 `ifMatch` 的更新不能重建。保留无条件私有写入可能晚到的边界，不能把通知成功等同于所有关联清理完毕。
- [x] 关闭插件后删尾，验证即使没有 Hook，RunData 仍然清理，PluginData 不被平台推断删除，重新启用后无补发。用其他插件或 Thread 的同名数据验证隔离。

## 5. Frame 独立删除与重新生成

- [x] 复用会话级 `exclusive` 和现有平台调用。独立删除与重新生成都传 `{threadId: turn.threadId, runId: turn.id}`。独立删除只发一次 DELETE，不修改草稿、备份、恢复列表、命令和生成状态。重新生成继续先备份，再删尾，成功后重发。
- [x] 处理过期目标、重复确认、错误分类、网络中断和不确定结果。已收到匹配平台事件时不误报未删除。不得丢弃目标 ID、自动重试或删除上一轮。保留原重新生成恢复行为。
- [x] 把成功回执和平台 SSE 接入同一入口。使用当前 Frame 已有 `deleted` 集合，在历史处理和组件分发之前去重。使用服务端完整回执和原始时间戳，通过既有平台事件校验。禁止从脚本同名事件触发删除处理。
- [x] 在 `await runs.delete(...)` 返回时直接断言历史、实时状态、工具详情已更新且订阅已触发。SSE 先到、回执先到、重复 SSE、只有回执、只有 SSE 均只处理一次。覆盖其他 Thread、旧详情迟到、当前页删空、旧分页与重生成新轮，不能覆盖新轮或复活旧轮。

### 5.1 组件依赖与刷新

- [x] 用单一页面验证 A 有快照、B 无快照、C 有快照。屏蔽本次删除 SSE，删除 C 后 `latestRunId` 为 B，`useSRState(path, {scope:'run'})` 立即按原目标重读 A。检查查询参数省略 `runId`，不能传入 B 或按字段向前搜索。删除没有快照的尾轮也要按事件刷新。
- [x] 固定 C 的 Hook 清空且不回退，固定 A 的 Hook 保留，指定 B 仍缺失。验证迟到查询、批量字段、显式 null、缺字段、无快照、旧快照不可写和全局及会话状态不额外刷新。保留版本和尾轮写入校验。
- [x] 按组件依赖检查主线操作栏、逐轮组件、已打开的有效上下文面板和自定义订阅。关闭用量面板时不请求，打开时删除主线只触发原有刷新一次，其他 Thread 删除不触发。保留既有用量实现及合并刷新策略。

## 6. StoryView 操作与确认弹窗

- [x] 使用现有 `renderActions` 和 `Actions` 判定。正式已结束尾轮才显示「删除本轮」，排在复制、重新生成以及可选的两个开关之后。纳入现有忙碌与连接状态禁用规则。
- [x] 新增线性垃圾桶按钮和 `TurnPanel` 删除变体，复用 `TurnDialog`。按方案固定弹窗目标和危险确认文案。补齐三语、标题、说明、焦点可见性和窄屏布局。取消、关闭、Esc、遮罩、失去资格均不删除。
- [x] 普通、工具、截断、取消、无正文尾轮始终二次确认。确保开场白、历史轮和正在生成的轮次无删除入口。确认后旧轮卸载不打断操作。上一轮符合条件时自动显示尾轮操作。

## 7. 单客户端交互与故障验收

- [x] 双来源浏览器覆盖桌面和窄屏、浅深主题、中文/英文/日文、两个开关的显隐组合、仅键盘操作、保留草稿及阅读位置。检查实际按钮顺序、触控范围、复制状态和弹窗。记录代表性截图。
- [x] 在同一页面只拦截目标 `run.deleted` 通知，保留会话连接。验证成功回执独立更新。分别模拟丢失回执、两者均缺失、重进会话。确保不自动重删或重发，保留既有恢复断言。浏览器继续验证 Host 与 Frame 双来源隔离。
- [x] 更新重新生成的 URL 拦截，分别校验 HTTP 方法、路径、唯一 `runId` 和请求次数。更新 `tests/stage/plugins.spec.ts` 旧的「传入合法 runId 必须失败」用例，改测合法目标成功和非尾目标被拒，保留无参目标对象缺少 `threadId` 被拒及旧调用成功。分别通过组件和命令验证。
- [x] 用含压缩摘要、工具、RunData 和世界状态的历史核对删前删后回执、状态、累计用量和下一次模型输入。独立删除模型请求增量为零。重新生成原轮删除一次，重发失败也不重复分派。
- [x] 覆盖只声明删除的全局插件在安装预览与详情页的范围说明，验证预设目录不会为它生成推理开关。检查无订阅和多订阅场景的访问路径，不读取历史正文或遍历安装目录。

## 8. 文档与交付

- [x] 更新玩家操作、恢复、HTTP、舞台、会话事务、插件权限和作者示例。记录 Frame 10 握手和配套升级、SDK 新旧调用、回执与刷新规则、全局订阅范围、清理与迟到写入边界、后台任务占用和回退顺序。更新相应模块 AGENTS.md 的长期职责。仓库根架构原则不变。
- [x] 在独立临时数据根按下方范围验证。记录结果、未覆盖环境、错误与修正。检查各仓库实际修改，独立插件实现及其发行不属于平台任务。

## 计划文件树与实际落点

相对 SillyRealms 根目录。`~` 表示修改，`+` 表示新增，花括号中的每个名称代表一个文件。无计划删除或数据库迁移。

```text
packages/
  contracts/src/
    ~ frame.ts                         协议 10 及可选 runId 守卫
    ~ plugin.ts                        Hook 清单枚举
    ~ hooks.ts                         删除输入、权限和回调类型
  sr-sdk/src/
    ~ types.ts                         会话删除输入
  sr-plugin-sdk/src/
    ~ {index,runtime}.ts               公开删除 Hook 类型
    ~ runtime.types.ts                 编译期权限断言
apps/server/
  ~ AGENTS.md                          删除提交与插件回调的长期边界
  src/
    ~ api/routes/threads.ts            严格查询、鉴权与透传
    platform/
      threads/
        ~ index.ts                     同事务校验可选目标和正式尾轮
        ~ record.test.ts               空、忙碌、冲突及历史一致性
      session-runtime/
        ~ index.ts                     提交后分派、busy、实例占用与关服
        ~ extension.ts                 删除通知的宿主回调类型
        ~ hooks.ts                     登记表、订阅占用、释放和失败隔离
        + background-tasks.ts          提取按实例追踪、等待和取消的共同逻辑
        ~ run-completed.ts             完成回调复用追踪，保留原执行语义
        + run-deleted.ts               删除任务登记、分派和失败释放
      plugin-runtime/
        ~ index.ts                     分类、适配删除回调和最小端口
      plugins/
        ~ index.ts                     给预设的目录剔除删除订阅
        ~ manifest.test.ts             声明与组合校验
apps/web/
  ~ AGENTS.md                          破坏性轮次操作的目标和互斥边界
  src/
    host/
      ~ client/sdk.ts                  可选 runId 编码与来源绑定
      ~ transport/channel.test.ts      协议 10 握手与不匹配拒绝
      ~ pages/plugins/PluginCapabilities.tsx  安装预览和详情的订阅范围说明
    frame/
      ~ root.tsx                       资格、弹窗目标和过期关闭
      ~ turn-actions.tsx               末位按钮及删除面板类型
      ~ copy-dialog.tsx                复用模态和确认布局
      ~ submission.ts                  独立删除、共享目标传递和互斥
      ~ state.ts                       同步应用回执、一次事件分发和去重
      ~ {submission,history}.test.ts   互斥、恢复、事件与回执乱序
    ui/
      ~ frame.css                      操作栏窄屏及危险态
      ~ i18n/locales/stage.ts          三语操作、确认和错误
      ~ i18n/locales/common.ts         三语插件全局通知说明
tests/
  ~ run-deletion.test.ts               合法性、授权、事务、用量及事件
  + run-deleted-hook.test.ts           插件真实登记、私有数据和异常边界
  ~ app-update.test.ts                 升级两次忙碌检查及反向写入限制
  ~ release/observers.test.ts           执行回调类型限定
  stage/
    + run-deletion.spec.ts             单页删尾、弹窗和回执独立生效
    ~ regeneration.spec.ts             目标 runId 传递及恢复回归
    ~ plugins.spec.ts                  组件与命令 SDK 新旧调用
    ~ world.spec.ts                    最近有效状态、指定目标和迟到结果
  ~ product/thread-usage.spec.ts        用量面板沿用打开时刷新逻辑
  ~ product/plugin-capabilities.spec.ts  安装和详情中的可见范围
docs/
  ~ release/cutover.md                 Frame 9 升级至 10 的交付边界
  ~ {product,recovery,authoring}.md    玩家操作、失败恢复和 SDK 示例
  runtime/
    ~ {server,session-runtime}.md      HTTP 条件、事务和通知
    ~ {stage,plugins}.md               协议、刷新、后台任务与数据所有权
```

沿用 `packages/sr-sdk/src/services.ts` 对目标对象的透传、`packages/contracts/src/session-events.ts` 的类型、`apps/server/src/platform/plugin-runtime/ports.ts` 的独立 PluginData 端口、`infra/sqlite/transaction.ts` 的提交回调和 `apps/web/src/frame/history.ts` 的按 ID 移除。复用 `packages/sr-sdk/src/hooks.ts`、`run-state.ts` 的查询与订阅，保留 `session-usage.ts` 和 `SessionContexts.tsx` 的刷新逻辑。现有 `main/compose.ts` 与 `platform/app-update/index.ts` 提供升级互斥，只需让 Runtime 如实报告占用。无需调整通用阅读器、执行循环或 SQL 建表。

## 验证命令与证据

从 SillyRealms 根目录执行。定向检查使用同一工作区的构建产物，全量回归另行运行。实际验证结果见下方记录。

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm exec vitest run tests/run-deletion.test.ts tests/run-deleted-hook.test.ts tests/run-completed-hook.test.ts tests/preset-plugins.test.ts tests/world-run-state.test.ts tests/app-update.test.ts
pnpm exec vitest run --no-file-parallelism tests/stage/run-deletion.spec.ts tests/stage/regeneration.spec.ts tests/stage/plugins.spec.ts tests/stage/world.spec.ts tests/stage/thread-context.spec.ts tests/stage/bridge.spec.ts tests/product/thread-usage.spec.ts tests/product/plugin-capabilities.spec.ts
pnpm test
pnpm test:stage
pnpm test:product
git diff --check
```

## 实施验证记录

- `pnpm lint`、`pnpm typecheck`、`pnpm build`、`git diff --check` 通过。类型检查发现发行测试假定所有 Hook 都有 agentId，已将该断言限定到执行类 Hook。
- `pnpm test` 通过，包括 33 项工具与冒烟测试、184 项服务端单测、4 项桌面单测、40 项 Web 单测和 317 项集成测试。补充详情取消及跨 Thread 断言后，Web 单测和删除、升级、预设、世界状态共 67 项集成测试复跑通过。
- `pnpm test:stage` 通过 87 项，外部世界卡用例单独以 `SR_TEST_WORLDS=../worlds` 运行通过。补充命令、开关组合、弹窗失效、停止和工具轮次后，删除与重新生成两个文件复跑 12 项通过。桌面与窄屏截图通过 `SR_DELETE_SHOTS` 输出，覆盖中文浅色 1180px、英文深色 390px、日文深色 340px。
- `pnpm test:product` 首次有一项伴随栏定位断言未通过，第二次该用例通过，另有一次 Chrome 启动时未能加载系统框架。将两个文件与删除、用量及插件能力文件一起复跑，34 项全部通过。两个全量批次没有同时全绿，全部产品用例均有通过记录。
- 服务端覆盖目标冲突、授权、绑定、空对话、忙碌和外层事务回滚。HTTP 与 SSE 比较全部六字段，QuickJS 插件收到与提交回执相同的数据。删除前后模型上下文与累计用量保持预期。已验证独立删除不发送模型请求。
- Frame 覆盖回执先到、SSE 先到、重复、缺失以及伪造同名事件。浏览器仅屏蔽平台删除通知，删除 C 后 B 仍为尾轮，未指定 runId 的状态查询刷新一次并回到 A，固定 C 清空。删除没有快照的 B 后仍刷新一次。保留用量及有效上下文面板的现有实现。
- QuickJS 测试验证订阅与预设隔离、每实例一次投递、仅有 signal、sessionId、pluginData、迟到的 RunData 与带 ifMatch 的 PluginData 更新失败。实例替换、饱和、超时、关服、两个升级忙碌检查点及 preparing 和 installing 写入拒绝均有测试。升级使用本地签名样本和测试安装入口。
- 使用独立临时数据根、脚本模型和双来源 Chrome。未进行真实模型调用、原生设备验收、实际安装升级或发布。没有修改相邻插件和世界卡仓库。
