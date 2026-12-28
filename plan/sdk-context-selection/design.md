# Agent 调用与预设

**Beta 方案，未实施。** [接口与示例](api.md) · [改造与验收](tasks.md) · [现状与复现](problem.md)

**方法决定读写边界，预设定义默认行为，调用参数只覆盖本次选择。** 三个方法共用消息组装、预算、推理和工具循环。

## 1. 选择方法

| 目的 | 方法与必填参数 | 读取指定 Thread 的有效上下文 | 写入正式轮 |
| --- | --- | --- | --- |
| 推进叙事 | `run({ agentId, threadId, input })` | 是 | 是 |
| 基于剧情执行临时任务 | `execute({ agentId, threadId, messages })` | 是 | 否 |
| 自行组织消息 | `complete({ agentId, messages })` | 否，禁传 `threadId` | 否 |

- **预设**一律显式指定。标准预设 ID 为 `main`。SDK 不补默认值。主输入框、重新生成和希望沿用会话选择的调用方先检查 `session.effectiveAgentId`，有值才显式传入。轻量推理可用空指令、无扩展的预设。
- **目标**在调用开始时固定。`run`、`execute` 可指向舞台绑定会话内任一已有 Thread。找不到时失败，不创建或切换分支。预设 ID 和 Thread ID 彼此独立，主线调用要分别填写两个 `main`。
- **模型**优先使用 `modelConfigId`，省略时用会话文本模型。预设不存本机模型连接 ID。只有独立 HTTP `complete` 可以省略会话，此时模型必填，依赖会话的能力不可用。

## 2. 预设与组合规则

预设是一份独立且完整的 Agent 配置，含有序系统指令 `instructions`、预算 `context` 和插件能力配置。预设之间不继承。

| 来源 | 解析与生命周期 |
| --- | --- |
| 系统、用户预设 | 进入用户预设库，可在输入框选择或设为默认。保留标准预设恢复、修订检查和引用保护 |
| 插件包内预设 | 清单 `agents[]` 可声明零到多份 `{ id, path }`。舞台内任意调用方可按完整 ID 调用。不写入用户库，不出现在输入框，也不能设为会话或全局默认 |

建议完整 ID 采用 `bundle:<插件 ID>#<包内 ID>`，库内禁用 `bundle:` 前缀。包内 ID 不含 `#`，在本包唯一，须与定义文件一致。安装时校验包内相对路径、文件和完整定义。定义随包启停、更新和卸载生效。解析包内预设只取得定义，不会自动把所属插件加入参与者，也不授予其权限。找不到完整 ID 时不尝试短 ID。

例如 `alice/notes` 的清单片段和 `agents/summary.json` 正文如下。版本号为建议值，定版时同步切换校验器与发行输入。

```json
{
  "agents": [
    { "id": "summary", "path": "agents/summary.json" },
    { "id": "translate", "path": "agents/translate.json" }
  ]
}
```

```json
{
  "specVersion": "1.1",
  "id": "summary",
  "name": "剧情摘录",
  "instructions": [],
  "context": { "maxContextTokens": 65536, "maxOutputTokens": 2048 },
  "plugins": { "defaultEnabled": false, "items": {} }
}
```

用此预设调用 `execute` 可只在有效上下文后追加任务，调用 `complete` 则完全自组消息。两者都受预算约束。

### 先选插件，再在范围内选能力

四项独立解析。**省略沿用预设，传名单整项替换，传 `[]` 清空该项。** 覆盖仅对本次有效，不修改预设、目录或会话。

| 请求字段 | 省略时 | 指定时 |
| --- | --- | --- |
| `plugins` | 按预设 `plugins.defaultEnabled` 选取可用插件，`items[id].enabled` 优先 | 仅列出的插件参与，包括只订阅事件的插件 |
| `dynamicContext` | 参与者中提供该能力且未设为关闭的来源 | 仅调用列出来源的动态上下文方法 |
| `tools` | 预设顶层固定名单，未配置时使用可用工具并扣除禁用项 | 仅开放列出的工具 |
| `skills` | 预设顶层固定名单，未配置时按发现规则加载并扣除禁用项 | 按名单顺序加载技能主文 |

预设中 `plugins.defaultEnabled: true` 跟随可用目录，`false` 只选显式开启项。`plugins.items[id].dynamicContext` 缺省开启。例如下面的配置只默认启用词典，保留另一个插件的子配置，指定一份技能且无需自动发现其他技能。

```json
{
  "plugins": {
    "defaultEnabled": false,
    "items": {
      "alice/dictionary": { "enabled": true, "dynamicContext": false },
      "alice/notes": { "disabledTools": ["archive"] }
    }
  },
  "skills": [{ "provider": "alice/dictionary", "name": "terms" }]
}
```

1. **范围约束。** 先按安装、全局启停、实例和绑定确定可用范围。请求可覆盖预设的开启与禁用选择，不能突破可用范围。新纳入的插件沿用其子配置。默认发现跳过不可用的可选项，收窄范围时过滤预设名单。请求显式点名范围外或不可用的插件、能力则[报错](api.md#5-传输和失败)，不静默取交集，也不自动补入来源。
2. **工具和技能。** 引用以 `{ provider, name }` 为身份，使用声明原名。预设顶层 `tools` 与任一来源的 `disabledTools` 互斥，`skills` 与 `disabledSkills` 同理，分别按字段是否出现判断。预设固定技能名单和请求名单都按序附主文。平台按入选技能生成助手，沿用 `sr.skills` 的 `read_skill`、`run_skill_script` 身份，受工具名单约束，无需另选插件。`tools: []` 关闭所有工具和助手，仍可附技能主文。`skills: []` 同时关闭助手。
3. **变量。** 根据启用指令和可达素材自动推导模板依赖，只从参与插件取值。复用模板编译器分析静态路径、递归引用和动态访问，无法静态确定时仅在参与范围内保守加载。渲染实际需要的变量缺失时，在模型调用前报错。关闭动态上下文仍可获取模板变量。模板内的 `providers` 是数据命名空间。
4. **Hook。** 仅参与插件接收本次实际发生且已订阅的事件。只想触发某插件的 Hook 就只选该插件，按需清空其余三项，并使用无额外变量依赖的指令。`plugins: []` 排除所有插件，另三项清空均不关闭过程 Hook。仅成功的正式轮触发 `run.completed`。删除轮次的 `run.deleted` 仍归删除操作。

请求不接受 `instructions`、`context`、`variables`、`hooks`、`providers` 或 `use`。模板变量没有手动开关。清空插件后若指令仍需要插件变量，调用失败。

## 3. 模型收到什么

`history` 指完整历史记录。`context` 指有效上下文，包括摘要和摘要后保留的消息、资料及完整工具往返。预设顶层 `context` 配置这部分的预算和摘要策略。`dynamicContext` 指本次 Provider 新增的内容。关闭新增内容不会删除已保留的资料。

**消息顺序**为预设系统指令 → 有效上下文（仅 `run`、`execute`）→ 动态上下文 → 技能主文 → 本次输入 → 本次工具往返。

- `run` 将 `input` 转为一条 user 消息。两种临时任务将 `messages` 原样按序追加。调用方的 system 消息不替换预设指令。历史、调用消息和技能主文不执行模板。模型不支持所需消息顺序时明确失败。
- `execute` 固定读取上界，Provider 只读该窗口的轮次数据。模型取有效上下文，历史查询与去重沿用同一上界。窗口失效时不能改读新尾轮。
- `complete` 无 Thread、历史、历史去重和 RunData 端口。有会话时可用会话变量和按本次消息匹配的资料。禁止用空串、主线或最近一轮模拟目标。
- 临时任务不新增正式轮，不写历史、持久摘要、Thread 用量或轮次状态。预算需要时可在内存中压缩有效上下文，不能拆开工具往返或裁掉调用方消息。工具和 Hook 仍可能产生自身的副作用。服务端完成回调中的受限追加推理保持独立生命周期。

## 4. 手动修正当前轮变量

以主线为例。前端固定会话、Thread 和已完成的尾轮，通过 `session.runs.query({ threadId, limit: 2 })` 定位相邻两轮，核实尾轮身份和状态，再用各自的 `runId` 调用 `session.runData.get`。不得跳过缺记录的上一轮去查更早的值。

**模型使用上一轮在查询时保存的值。** 这与原轮实际发给模型的临时起点可能不同。当前轮的值只用于合并，读取版本只用于防止覆盖。假设上一轮存有 500 文，本轮只支付 100 文，当前误存 300 文。核对指令使用 500 文，预期补丁将余额改为 400 文，未涉及的库存保持当前值。

```ts
const result = await agent.execute({
  agentId: 'main',
  threadId: 'main',
  dynamicContext: [],
  tools: [],
  skills: [],
  messages: [{
    role: 'user',
    content: buildUpdateInstruction({ previousState, variableDefinitions, userPreferences })
  }]
}, { signal })
```

保留 `main` 的系统指令、模板变量、过程 Hook 和含本轮剧情的有效上下文。所有 Provider 均不注入动态内容，世界引擎不会自动带入最新轮次状态。任务指令由业务侧构造，包含变量定义、更新规则和用户偏好。

前端等待完整结果。仅当 `finishReason === 'stop'` 且结构、字段、类型和取值通过校验时，才把变更项合并到读取的当前值。用原 `threadId`、`runId`、`key`、`version` 和合并后的 `value` 调用 `session.runData.set`。数据所有者在同一短事务复核原目标仍为已完成、空闲的尾轮，记录存在且版本一致，再校验并写入。推理期间不持有事务。

缺少上一轮或必要记录、取消、目标变化、版本冲突、截断、结果无效或没有变化时不提交。不自动重试。写入回执丢失时只重读确认。无需持久化原请求快照或增加专用 Agent 接口。

**实施前提。** 当前世界状态与组件 RunData 的来源绑定不同，通用 `set` 也没有尾轮约束。详见[现状与复现](problem.md)。[任务 T7](tasks.md#t7-接通尾轮变量修正) 要在数据所有者一侧接通，不能向调用者开放命名空间。

## 5. Beta 边界

| 项目 | 判断 | 原则 |
| --- | --- | --- |
| 数据库 | 涉及 | 仅用新版完整结构初始化空工作区。同版正常重开。旧库拒绝打开，不清空或重建 |
| 架构 | 涉及 | Presets 解析定义，Plugins 管理包，Session Runtime 绑定能力，Agent 统一执行，Threads 控制读写窗口 |
| 接口 | 涉及 | SDK、Frame、HTTP、预设、插件、事件和观测同步切换。Provider 注册能力全链路改名为 `dynamicContext` |
| 依赖 | 不涉及 | 复用现有校验、模板编译、沙箱及测试工具，无新增第三方依赖 |
| 安全 | 涉及 | 保留会话绑定、来源隔离、沙箱和凭据边界，不增加预设调用权限 |
| 兼容策略 | 涉及 | 不迁移存量数据库，不兼容旧数据和旧逻辑，不提供别名、双读或转换 |

```mermaid
flowchart TD
  C[SDK 与 Frame 或 HTTP] --> V[Contracts 严格校验]
  V --> S[Session Runtime 固定目标和模型]
  L[用户预设库] --> P[Presets 解析完整定义]
  B[Plugins 已启用包] --> P
  P --> S
  B --> D[可用插件目录]
  D --> S
  S --> A[选择参与者和能力并绑定实例]
  A --> E[Agent 组装消息与执行工具循环]
  T[Threads 有界读取] -->|run 和 execute| E
  E -->|仅 run| W[受理与正式结算]
  E -->|三种方法| R[进度与结果]
```

同一次调用固定定义修订、目标和实例，不因插件更新、预设编辑或页面切换而重定向。运行时按来源合并绑定需求，完成、失败和取消均释放租约。新调用只读取当前登记的版本。新增总结、翻译等任务只需提供预设和消息，无需改动执行循环。

**实施与恢复。** 新契约一次切换。旧库保留给原版本，新版验证使用独立空数据根。失败时停止新版本，使用匹配的旧版本和原数据根恢复。不得用旧程序打开新版库，或删除原库重试。具体版本号、内部文件拆分及测试夹具名称由实施时确定。
