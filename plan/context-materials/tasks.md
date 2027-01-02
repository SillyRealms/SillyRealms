# 工具结果与有效条目实施清单

配套[技术方案](design.md)。改动均在 SillyRealms 主仓库内。插件工具调用参数、现有插件仓库、世界卡和数据库表结构保持不变。

## 实施任务

| 状态 | 模块 | 工作与验收 |
| --- | --- | --- |
| 已完成 | `packages/contracts/src` 与 `packages/sr-plugin-sdk/src` | 工具返回值只接受 `text` 与可选 `data`，从调用事件及历史列表移除工具摘要。定义工具来源对象、详情和可选查询条件。Frame 与 Host 共享参数校验 |
| 已完成 | `apps/server/src/platform/agent` | 正文交付模型，自定义数据独立交给历史记录器。按当前模型可见的工具结果生成限长快照，校验数据隔离、并行调用和模型续调 |
| 已完成 | `apps/server/src/platform/threads` | 将绑定身份和数据写入同级 provider，按调用配对读取。验证 payload 只含 message，缺失、失败和中断结果不提供自定义数据 |
| 已完成 | `apps/server/src/api/routes/threads.ts` 与 `apps/web/src/host/client/sdk.ts` | 按需查询工具详情与有效范围内的来源数据。拒绝组件绑定和不完整的筛选参数 |
| 已完成 | `apps/server/src/world/capabilities/read-materials.ts` | 按最近 5 条工具结果过滤已加载 ID，只为实际返回的条目生成标识、类型和标题。校验同批多项、重复 ID、不可用项与 Unicode 正文 |
| 已完成 | `apps/web/src/frame` 与 `apps/web/src/ui/i18n` | 按来源和 key 合并，显示次数与去重计数。按需展示最新有效调用的完整正文，保留移动端导航、语言和主题支持 |
| 已完成 | `docs/runtime` 与应用级 `AGENTS.md` | 记录写入、权限、升级要求、世界资料条目与界面行为 |

## 验证

- `pnpm lint` 与 `pnpm typecheck` 检查模块依赖、契约与类型。
- `pnpm test` 构建主项目并运行工作区及集成测试。重点覆盖 `tool-detail.test.ts`、`provider.test.ts`、`tests/server-flow.test.ts`、`tests/world-capabilities.test.ts`、`tests/thread-context.test.ts`。
- `pnpm exec vitest run --no-file-parallelism tests/stage/thread-context.spec.ts tests/stage/story-activity.spec.ts` 通过浏览器检查工具详情、重复加载、按需读取、删除回退、切换 Thread、深浅主题与窄屏展示。
