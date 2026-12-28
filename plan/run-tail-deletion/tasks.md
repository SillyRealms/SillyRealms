# 尾轮删除与 run.deleted Hook 实施任务

对应[技术方案](design.md)。以下全部待实施。本次交付仅包含两个计划文件。执行时保留工作区已有修改，特别是 SDK 类型、服务端协作说明和作者文档。每项的勾选依据为可复现的行为验证。

## 1. 公开契约和类型

- [ ] 扩展 `runs.delete` 严格输入与 `SessionView.runs.delete`，增加可选 `expectedTailRunId`。只传 `threadId` 的调用继续可用。沿用 `RunDeletion` 和 `RunDeleted`，不新增删除事件。
- [ ] 在清单枚举、Hook 输入映射、公开生命周期类型和插件 SDK 两个入口增加 `run.deleted`。把删除和完成各自的上下文与通用执行 Hook 区分，保持旧 Hook 的权限和类型。
- [ ] 编译期验证删除上下文只有 `sessionId`、`signal`、`pluginData`，不能访问 `agent`、`events`、`runData` 和历史。运行时验证仅声明删除、与完成混合、缺少导出、错误名称、重复声明、旧清单。

## 2. 条件删尾与提交边界

- [ ] Host 只编码已验证的条件，保留来源绑定。HTTP 接受无参数或唯一合法条件，拒绝空、重复、未知键、`runId`、数量、范围和非空请求体。用真实请求验证授权和绑定失败。
- [ ] Session Runtime 透传，Threads 在原事务和写入互斥保护内取尾、比较、检查正式轮和结束状态、删除并计算回执。组合会话活动时间更新。条件不匹配返回 `409 RUN_CONFLICT`，旧调用保留原错误码。
- [ ] 两个请求同时以 C 为条件只有一个成功。C 消失、变成 D、退到开场白或空对话时不能误删。验证活动任务、预受理占用、停止中、跨会话及跨 Thread 隔离。
- [ ] 通知移到最外层提交回调。用真实事务验证会话写失败、外层回滚时历史、时间、用量、RunData 都不变，且无 SSE 或 Hook。提交后即使发布端抛错仍返回成功。

## 3. 服务端订阅、分派和资源释放

- [ ] 将删除回调建模为独立登记能力，挂接现有登记、替换、注销和占用管理。提交时冻结一次 `RunDeleted` 并固定订阅实例，按实例异步分派。SSE 和 Hook 互不依赖。无登记者不做额外历史读取。
- [ ] 仅在插件全局启用且已登记时订阅。验证无页面、缺少模型或预设、当前预设禁用该插件、原轮未选择该插件、私有 Thread。对比全局停用、注销、仅普通执行 Hook、同名插件事件和整个 Thread/Session 删除均无分派。
- [ ] 采用现有普通通知的队列和超时。验证抛错、超时、队列饱和、同一插件替换、停用、带数据卸载、关服取消。已捕获的任务不转交新实例，结束或失败均释放占用，排队期间不能清空私有数据。
- [ ] 核对响应无需等待 Hook，其他插件不受单个失败者影响，下一轮仍能立即发送。两条通知路径的六字段和时间戳匹配，每实例每次提交至多分派一次，日志不含私有值。删除不创建 Agent 执行记录。

## 4. QuickJS 接入与插件数据边界

- [ ] 单独区分删除订阅、普通推理通知和 `run.completed`，只订阅删除的脚本可独立登记。复用普通通知脚本与私有数据端口，保持 `strictPortArgs`。仅在提供给预设的目录移除删除项，混合插件保留其他能力，安装预览和管理页仍可看到完整声明及全局通知范围。
- [ ] 使用测试用 ZIP 插件走安装、启用、删除、读取 PluginData 全流程。验证收到正确标识、重复清理安全、未关联记录保留、不能访问其他插件数据或新增模型调用。清单与运行时两侧均测。
- [ ] 构造慢完成回调与删尾交错。证明 RunData 迟到写入失败，既有插件索引行被删除后带 `ifMatch` 的更新不能重建。保留无条件私有写入可能晚到的边界，不能把通知成功等同于所有关联清理完毕。
- [ ] 关闭插件后删尾，验证即使没有 Hook，RunData 仍然清理，PluginData 不被平台推断删除，重新启用后无补发。用其他插件或 Thread 的同名数据验证隔离。

## 5. Frame 独立删除与重新生成

- [ ] 复用会话级 `exclusive` 和现有平台调用。提取按已显示轮次发起条件删尾的公共步骤。独立删除只发一次 DELETE，不修改草稿、备份、恢复列表、命令和生成状态。重新生成继续先备份，再删尾，成功后重发。
- [ ] 处理过期目标、重复确认、错误分类、网络中断和不确定结果。已收到匹配平台事件时不误报未删除。不得无条件降级、自动重试或删除上一轮。保留原重新生成恢复行为。
- [ ] 复用 `removed` 去重、工具详情失效和分页过滤。验证 SSE 先到、回执先到、重复通知、新轮先到、旧详情迟到、删空已加载页后向前补页。新请求不得复活旧记录，旧回执不得覆盖新尾轮。

## 6. StoryView 操作与确认弹窗

- [ ] 使用现有 `renderActions` 和 `Actions` 判定。正式已结束尾轮才显示「删除本轮」，排在复制、重新生成以及可选的两个开关之后。纳入现有忙碌与连接状态禁用规则。
- [ ] 新增线性垃圾桶按钮和 `TurnPanel` 删除变体，复用 `TurnDialog`。按方案固定弹窗目标和危险确认文案。补齐三语、标题、说明、焦点可见性和窄屏布局。取消、关闭、Esc、遮罩、失去资格均不删除。
- [ ] 普通、工具、截断、取消、无正文尾轮始终二次确认。确保开场白、历史轮和正在生成的轮次无删除入口。确认后旧轮卸载不打断操作。上一轮符合条件时自动显示尾轮操作。

## 7. 跨端验收与故障验证

- [ ] 双来源浏览器覆盖桌面和窄屏、浅深主题、中文/英文/日文、两个开关的显隐组合、仅键盘操作、保留草稿及阅读位置。检查实际按钮顺序、触控范围、复制状态和弹窗。记录代表性截图。
- [ ] 双窗口分别模拟确认前目标改变和已发请求被延迟。断言原条件正确送达，不能误删新轮。拦截丢失回执和 SSE、重新进入会话，核对权威历史。更新既有重新生成测试的 URL 匹配并保留对请求次数、目标和失败恢复的断言。
- [ ] 通过组件和命令验证条件及旧调用。带压缩摘要、工具详情、RunData 和世界状态的场景中，对比删前删后回执、状态、累计用量和下一次实际模型输入。独立删除模型请求增量为零。重新生成原轮删除一次，重发失败也不重复分派。
- [ ] 覆盖只声明删除的全局插件在安装预览与详情页的范围说明，验证预设目录不会为它生成推理开关。检查无订阅和多订阅场景的访问路径，不读取历史正文或遍历安装目录。

## 8. 文档与交付

- [ ] 更新玩家操作、恢复、HTTP、舞台、会话事务、插件权限和作者示例。说明无条件旧调用的风险、全局订阅范围、清理与迟到写入边界和插件回退顺序。更新相应模块 AGENTS.md 的长期职责。仓库根架构原则不变。
- [ ] 在独立临时数据根按下方顺序验证。记录结果、未覆盖环境、错误与修正。检查各仓库实际修改，独立插件实现及其发行不属于平台任务。

## 计划文件树

相对 SillyRealms 根目录。`~` 表示修改，`+` 表示新增，花括号中的每个名称代表一个文件。无计划删除或数据库迁移。

```text
packages/
  contracts/src/
    ~ frame.ts                         删除条件运行时守卫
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
        ~ index.ts                     同事务比较尾轮身份
        ~ record.test.ts               空、忙碌、冲突及历史一致性
      session-runtime/
        ~ index.ts                     最外层提交、双路通知和关服
        ~ extension.ts                 删除通知的宿主回调类型
        ~ hooks.ts                     登记表、订阅占用、释放和失败隔离
        ~ hooks.test.ts                分派、替换、异常和取消
      plugin-runtime/
        ~ index.ts                     分类、适配删除回调和最小端口
      plugins/
        ~ index.ts                     给预设的目录剔除删除订阅
        ~ manifest.test.ts             声明与组合校验
apps/web/
  ~ AGENTS.md                          破坏性轮次操作的目标和互斥边界
  src/
    host/
      ~ client/sdk.ts                  条件编码，保留绑定与无条件调用
      ~ pages/plugins/PluginCapabilities.tsx  安装预览和详情的订阅范围说明
    frame/
      ~ root.tsx                       资格、弹窗目标和过期关闭
      ~ turn-actions.tsx               末位按钮及删除面板类型
      ~ copy-dialog.tsx                复用模态和确认布局
      ~ submission.ts                  独立删除、共享条件和互斥
      ~ state.ts                       匹配已到达的删除事实及迟到结果
      ~ {submission,history}.test.ts   互斥、恢复、事件与回执乱序
    ui/
      ~ frame.css                      操作栏窄屏及危险态
      ~ i18n/locales/stage.ts          三语操作、确认和错误
      ~ i18n/locales/common.ts         三语插件全局通知说明
tests/
  ~ run-deletion.test.ts               授权、并发、事务、用量及事件
  + run-deleted-hook.test.ts           插件真实登记、私有数据和异常边界
  ~ preset-plugins.test.ts             删除订阅与推理能力隔离
  ~ world-run-state.test.ts            删除前后的状态继承
  stage/
    + run-deletion.spec.ts             双来源 StoryView 独立删除与并发
    ~ regeneration.spec.ts             条件请求及恢复回归
    ~ plugins.spec.ts                  组件与命令 SDK 新旧调用
  ~ product/plugin-capabilities.spec.ts  安装和详情中的可见范围
docs/
  ~ {product,recovery,authoring}.md    玩家操作、失败恢复和 SDK 示例
  runtime/
    ~ {server,session-runtime}.md      HTTP 条件、事务和通知
    ~ {stage,plugins}.md               交互、权限、投递与数据所有权
```

沿用 `packages/sr-sdk/src/services.ts` 对目标对象的透传、`packages/contracts/src/session-events.ts` 的类型、`apps/server/src/platform/plugin-runtime/ports.ts` 的独立 PluginData 端口、`infra/sqlite/transaction.ts` 的提交回调和 `apps/web/src/frame/history.ts` 的按 ID 移除。无需调整通用阅读器、执行循环或 SQL 建表。

## 验证命令与证据

从 SillyRealms 根目录执行。定向检查使用同一工作区的构建产物，全量回归另行运行。下列为实施后命令，本方案阶段未执行。

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm exec vitest run tests/run-deletion.test.ts tests/run-deleted-hook.test.ts tests/run-completed-hook.test.ts tests/preset-plugins.test.ts tests/world-run-state.test.ts
pnpm exec vitest run --no-file-parallelism tests/stage/run-deletion.spec.ts tests/stage/regeneration.spec.ts tests/stage/plugins.spec.ts tests/product/plugin-capabilities.spec.ts
pnpm test
pnpm test:stage
pnpm test:product
git diff --check
```

交付时附实际运行命令与结果、并发冲突与外层回滚证据、Hook 端口和投递次数、迟到写入实验、桌面和窄屏截图。区分脚本模型、真实浏览器与未覆盖的原生环境。无需发布、部署、写入用户存档或修改相邻插件仓库。
