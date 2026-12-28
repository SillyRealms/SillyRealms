# Agent 调用与预设的现状与复现

**基线为主仓库 `221e1261`，本文记录代码现状和待执行的复现步骤。** Beta 目标以[设计](design.md)、[接口](api.md)和[验收](tasks.md)为准。

## 当前行为与改造原因

| 现状及依据 | 影响 |
| --- | --- |
| [请求契约](../../packages/contracts/src/agent-ui.ts)与[正式入口](../../apps/server/src/platform/session-runtime/run.ts)允许省略预设和 Thread。[标准模板](../../apps/server/src/platform/presets/template.ts)生成的标准 ID 为 `narrative` | 同一段调用随会话选择改变。主输入框、重生成和扩展必须显式给出目标 |
| [临时入口](../../apps/server/src/platform/session-runtime/invoke.ts)的 `execute` 使用单条输入，默认读主线。`complete` 直接调用[单次推理](../../apps/server/src/platform/agent/complete.ts) | 前者无法按原角色追加多条消息，后者绕过预设、能力和工具循环 |
| [预设投影](../../apps/server/src/platform/presets/definition.ts)提前排除来源，[绑定](../../apps/server/src/platform/session-runtime/bind.ts)再对名单取交集 | 显式工具可能静默丢失。过滤全部来源又会失去模板所需变量 |
| [组装器](../../apps/server/src/platform/agent/context/prepare.ts)先调用已选来源的变量，再渲染指令和贡献。缺值回调记录诊断 | 临时任务难以只停止新增资料，保留必要变量。空缺指令可能继续进入推理 |
| [包读取](../../apps/server/src/platform/plugins/files.ts)只接受单个 `agent`，生成 `plugin:` ID。[安装](../../apps/server/src/platform/plugins/index.ts)调用预设库写入 | 包内配置成为库记录，更新涉及覆盖和引用确认，定义的生命周期与插件启停分离 |
| [插件 SDK](../../packages/sr-plugin-sdk/src/runtime.ts)用 `input: string` 和两种执行模式，[资料匹配](../../apps/server/src/world-provider/mention.ts)使用输入和近期历史 | 新增多条任务消息后，需要保留顺序和角色，并能表达没有 Thread 的执行 |
| [模型适配器](../../apps/server/src/platform/models/providers/pi.ts)按 direct 阶段区分消息保真要求 | 合并执行路径时要继续验证调用方的 system 消息位置，防止静默合并或改写 |

## 手动修正的两个独立问题

1. **给模型什么。** [世界引擎](../../apps/server/src/world-provider/index.ts)把本轮起点作为临时贡献 `state:run` 注入。它不会在有效历史中重现。重算时重新注入会把当前误存值带入任务。Beta 采用查询时上一轮的持久值，接受迟到结算可能已改变该值。自动结算的[回调内追加推理](../../apps/server/src/platform/session-runtime/analysis.ts)仍只在成功正式轮的回调期可用。
2. **谁能写回。** [世界状态所有者](../../apps/server/src/world/sessions/run-state.ts)使用命名空间 `world`、键 `state`，现有显式状态更新会校验尾轮与版本。[组件 RunData 路由](../../apps/server/src/api/routes/threads.ts)使用绑定派生的 `ownerKind/ownerId`，无法直接访问这条记录。[通用存储](../../apps/server/src/platform/threads/store/run-data.ts)只核对目标归属与可选版本，允许创建记录。单靠前端再查一次尾轮无法消除写入竞态。需要[所有者侧接线与条件写入](tasks.md#t7-接通尾轮变量修正)。

## 如何复现和对照

用独立临时数据根和脚本模型，建立含已压缩历史、保留资料和工具往返的主线及独立分支。启用模板变量来源、可注入新资料的来源、仅订阅事件的来源和两个同名工具。以下左列为旧接口实验，不能用作 Beta 调用示例。

| 旧接口实验 | 应记录的差异 | Beta 对照 |
| --- | --- | --- |
| `run({ input })`，更改会话选择后再次提交 | 实际预设与 Thread | 缺 ID 在进入执行前拒绝 |
| `execute` 传 `agentId + input + tools: []` | 仍渲染指令并可能产生动态贡献和 Hook | 改用 `messages`，分别清空能力，核对变量与事件 |
| `execute` 传 `providers: []` 并点名工具 | 工具被交集过滤，模板可能缺值 | `plugins: []` 与显式工具冲突时报错 |
| `complete({ messages })` | 当前只有调用方消息，无工具 | 指定空预设复现纯消息，再用带工具的预设验证续调 |
| 安装带单份预设的包，再停用 | 观察库记录与来源生命周期 | 多份包内预设随包生效，库记录数不变 |

核对模型实际请求、额外摘要次数、来源调用、事件、持久化差异和取消后的租约。本文未执行这些实验。
