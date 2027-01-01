# Agent Runtime 重构方案

[实施与验收清单](tasks.md) · 独立技术方案 · 审查基线 `25beca58` · [平台实施结果与验收](tasks.md#平台实施记录)

## 1. 重构目标

**删除跨调用的叙事请求捕获。三种调用各自从请求开始，共用一次执行的推理、工具、Skills、用量、取消和结果处理。** 第一阶段把 `run` 整理成可独立验证的标准执行路径。第二阶段接入无剧情写入的 `execute`。第三阶段接入由调用方提供完整消息上下文的 `complete`。每阶段同步更新平台入口和测试，不保留两套行为供运行时切换。

**插件只通过前端 SDK 发起 Agent 调用。** 平台服务端承担推理执行。服务端插件脚本只获得对应扩展点的数据与授权操作，不能调用 Agent。删除旧脚本补全、叙事快照和专用追加推理。不引入 `RunContext`、`contextRunId`、`reuseContext` 或历史请求重放。

[现状审查](#2-现状审查) · [调用契约](#3-调用契约) · [执行身份](#4-执行入口与-runtime-metadata) · [工具与技能](#6-tool-与-skills-统一) · [预算](#7-上下文预算与模型协议) · [实施影响](#11-影响验证与回退) · [连接与执行](#81-执行与连接) · [Hook](#82-hook-与执行上下文) · [Hook 输入定义](#83-hook-输入定义)

### 1.1 执行契约

| 范围 | 规则 |
|---|---|
| 入口 | `run` 创建正式轮次并持久化。`run / execute` 接收 `input`，按预设重新构建上下文。`complete` 直接使用调用方的 `messages`。`execute / complete` 不写线程记录。服务端插件没有 Agent 调用入口 |
| 能力 | `run` 和 `execute` 按预设选择。`complete` 通过 `plugins` 列出插件 ID，加载这些插件全部获准供模型使用的工具和 Skills |
| 预算 | 每次发模型前走通用检查。`complete` 超出可用输入预算直接报错，不裁剪输入、不自动压缩、不因输入过长缩小输出预留 |
| 生命周期 | 正式 `run` 受理后独立于页面。前端临时调用随连接取消。主动停止传到执行端 |
| Hook | 公开 9 个 Hook。每次执行以 `agentStarted` 开始，以唯一的 `agentFinished` 结束。另有 3 个轮次、2 个模型请求和 2 个压缩 Hook。执行链上的 Hook 共用只读 `ctx.execution` |
| 发布 | 升级 SDK 和 Frame。只实现新协议，不兼容旧逻辑和旧格式数据，无兼容分支或新旧双读 |

### 1.2 无状态的边界

- **跨调用**。新建执行身份、取消域、预算、工具实例集合和历史窗口。允许查询已经提交的历史、摘要、世界状态和配置。不得从上一任务取得内存提示词、模型句柄、工具闭包、旧观察者或上次的临时贡献。
- **一次调用内**。允许保留本次已解析的模型、模板结果、历史上界、待执行工具和续调消息。一次执行可能包含多次模型请求。续调不重跑准备阶段。终态后释放资源。
- **持久化**。正式调用提交必要的对话事实和成功接纳的持久上下文。临时调用不创建 Run、Entry、摘要、正式用量记录或正式轮次事件。插件获准写入的业务数据、Trace 临时观测及供应商缓存各自有独立生命周期。
- **缓存**。相同输入、声明顺序与序列化方式有助于供应商复用前缀。新调用可能读到新状态和摘要，无法承诺逐字相同或缓存命中。禁止为了命中率读取 Trace、强制重放旧消息或持久化临时贡献。

本方案覆盖平台 Runtime、Contracts、SDK、Frame、脚本宿主、授权与平台测试。插件和世界作为通用调用来源或能力提供者参与。作品适配在平台契约确定后独立完成，见[发行输入与回归结果](tasks.md#测试结果)。平台执行链不包含针对具体作品的分支。

## 2. 现状审查

本节描述改造前的 `25beca58`。历史文件及行号按该修订核对。当前链路见[执行入口](../../apps/server/src/platform/session-runtime/invoke.ts)、[执行身份](../../apps/server/src/platform/session-runtime/plan.ts)和[执行核心](../../apps/server/src/platform/agent/execute.ts)。

判断依据依次为调用方可观察语义、授权边界、执行事实的唯一来源、资源生命周期和增量维护成本。下面区分现有事实与扩展后可能造成的风险。

| 编号 | 代码事实 | 影响与处理 |
|---|---|---|
| A01 | [run.ts](../../apps/server/src/platform/session-runtime/run.ts#L70) 按完成订阅者决定是否包装模型。`session-runtime/analysis.ts`（基线第 16 行） 克隆最后请求、工具与回复，允许每个完成回调通过旧端口追加一次推理 | 订阅本身不应复制整份上下文。删除包装器、缓存、旧一次调用配额与追加链路。订阅回调不产生额外推理 |
| A02 | [执行核心](../../apps/server/src/platform/agent/execute.ts#L33) 已共享 `run/execute`，但根据 `record` 是否存在推断执行方式。`agent/complete.ts`（基线第 21 行） 另行直调模型 | 写入对象的存在性决定了执行身份。新模式会被错当成 execute。保留一次工具循环，所有模式显式给出 metadata 和写入策略，删除直补专用推理循环 |
| A03 | [HTTP 入口](../../apps/server/src/api/routes/agent.ts#L17) 已校验绑定，但只在开 Trace 时生成来源描述。[execution.ts](../../apps/server/src/platform/session-runtime/execution.ts#L13) 在观测分支解析来源。[会话入口](../../apps/server/src/platform/session-runtime/index.ts#L29) 还存在进程内调用 | 当前鉴权仍然执行，但调用者缺少独立于 Trace 的统一表示。真实来源必须先于观测产生。HTTP 与进程内调用都要经过同一个入口，Trace 失败不能吞掉授权错误 |
| A04 | [bind.ts](../../apps/server/src/platform/session-runtime/bind.ts#L62) 同时解析预设、选择实例、绑定世界、准备通知和构建工具。[instances.ts](../../apps/server/src/platform/plugin-runtime/instances.ts#L60) 根据是否 execute 选择订阅者 | 持有实例、允许通知、可贡献工具是三种不同事实。现有二分判断加第三种调用时可能误选正式通知。把来源选择、权限投影、实例持有分开 |
| A05 | [插件绑定](../../apps/server/src/platform/plugin-runtime/capabilities.ts#L38) 向脚本投影目标、世界和历史，并以 `mode === 'execute'` 控制只读。[脚本 Hook](../../apps/server/src/platform/plugin-runtime/index.ts#L34) 也有类似判断 | 只扩展 mode 类型可能让新调用获得写口。改成正向授予端口。类型、QuickJS 实际注入和宿主校验同时收紧 |
| A06 | [预算](../../apps/server/src/platform/agent/inference/budget.ts#L41) 固定追加用户输入，[驱动器](../../apps/server/src/platform/agent/inference/driver.ts#L192) 通过 `agent.prompt(scope.input)` 启动。`agent/complete.ts`（基线第 8 行） 接受完整消息数组 | 两个节点都假定存在一条新的用户输入，直接套用会向完整上下文重复追加消息。由准备阶段确定消息来源，预算检查与发送使用同一份有序消息 |
| A07 | [模型适配](../../apps/server/src/platform/models/providers/pi.ts#L10) 根据 direct 阶段和 narrative 特例决定是否可合并系统消息。[模型连接测试](../../apps/server/src/platform/models/index.ts#L163) 也使用 direct | 调用方式、请求阶段和消息语义相互耦合。删除后台特例，保留调用方消息的角色、顺序和内容。工具续调单独按协议序列化。连接测试仍归模型模块 |
| A08 | [临时调用路由](../../apps/server/src/api/routes/agent.ts#L51) 为 complete 和 execute 分别维护流式偏移。正式结果又在结算后 [读回 showRun](../../apps/server/src/api/routes/agent.ts#L41) 寻找最后一条助手消息 | 多个工具批次的消息身份、偏移和最终正文容易不一致。结算后回读会引入删轮窗口。由同一执行产出结果，传输层负责协议投影 |
| A09 | [会话生命周期](../../apps/server/src/platform/session-runtime/index.ts#L70) 的 busy 和 close 主要跟踪正式执行和后台通知，临时 HTTP 请求还由 [stream.ts](../../apps/server/src/api/stream.ts) 管理 | [临时执行](../../apps/server/src/platform/session-runtime/invoke.ts#L70) 沿用连接信号，适用于前端临时调用。正式受理后由轮次管理执行信号 |
| A10 | [能力选择](../../apps/server/src/platform/agent/tools/select.ts) 已使用真实来源与工具名绑定，[Skills](../../apps/server/src/platform/skills/tools.ts#L40) 已能编成工具，[工具批处理](../../apps/server/src/platform/agent/inference/driver.ts#L124) 已处理并发结果 | 这些能力有独立价值。保留冲突检测、隔离和稳定顺序，解开它们对预设、历史和写入对象的隐含依赖，三种调用共用 |
| A11 | [World 提供者](../../apps/server/src/world/capabilities/index.ts#L19) 同时处理资料命中、历史读取、变量和按需工具 | 把该工厂接进 complete 会引入隐式历史。`complete` 不执行 World 的模板和上下文准备，选定插件的工具按授权访问数据 |
| A12 | `session-runtime/run-completed.ts`（基线第 23 行） 混合了原轮数据访问和二次推理 | 移除专用执行入口及所有关联资源。普通 `agentFinished` 按提交事实提供正文和原轮权限，继续校验实例与原轮有效性 |

### 2.1 统一执行路径

三种入口只解析请求和授权，运行时按调用方式准备预设上下文或直接使用调用方的消息列表。所有 Agent 推理共用一个模型请求器、一个预算检查器和一个工具循环。删除原叙事请求捕获、依赖快照的追加推理和直补专用循环。普通通知只消费已有执行事实。平台不得因插件订阅、通知结果或业务数据写入自动启动推理。

## 3. 调用契约

| 行为 | `agent.run` | `agent.execute` | `agent.complete` |
|---|---|---|---|
| 输入 | `agentId + input` | `agentId + input` | `messages` |
| 会话 | 必须有授权存档和线程 | 有会话时读取目标线程，无会话时须能独立解析预设和模型 | 无需会话。绑定会话用于授权、模型缺省值、工具与 Hook 的受限访问及观测，不自动注入历史 |
| 预设与世界、变量、动态上下文 | 每次重新准备 | 每次重新准备 | 不加载、不渲染 EJS |
| 对话历史 | 受理前固定有效窗口 | 调用开始时固定有效窗口 | 调用方自行提供历史和当前指令，运行时仅追加本次工具交互 |
| 普通工具、Skills | 按预设授权 | 同一选择规则，临时权限 | 默认空，按 `plugins` 加载所选插件的全部可用能力 |
| 自动历史摘要 | 可生成并提交 | 可临时生成，不落库 | 禁止裁剪或自动摘要 |
| 正式写入和事件 | 创建轮次，持久化，正式生命周期 | 无 | 无 |
| 返回 | `RunResult` | `TextResult` | `TextResult` |

### 3.1 作者调用

前端组件和命令通过 `useSRAgentAPI()` 调用三个入口。平台应用层和 HTTP 处理这些请求。服务端插件的 Hook、变量、动态上下文、工具和技能脚本均无 Agent API。

```ts
const agent = useSRAgentAPI()

const result = await agent.run({
  agentId: 'narrative', threadId: 'main', input: '买一面木盾。'
})

const analysis = await agent.execute({
  agentId: 'narrative', threadId: 'main', input: '根据刚完成的剧情，列出实际发生的收支。'
})

const translation = await agent.complete({
  messages: [
    { role: 'system', content: '翻译地名，只返回英文，保持术语一致。' },
    { role: 'user', content: '南渡口' },
    { role: 'assistant', content: 'South Ferry Landing' },
    { role: 'user', content: '北渡口' }
  ],
  options: { maxOutputTokens: 128 }
})
```

- `run / execute` 接收 `input: string`，至少包含一个非空白字符。运行时按预设构建上下文，并将本次输入作为新用户消息追加一次。二者均不接受 `messages`。
- `complete` 接收非空 `messages` 数组，调用方按顺序组织系统指令、历史对话和当前任务。每条消息含 `role: 'system' | 'user' | 'assistant'` 与 `content: string`。不接受 `input`，也不允许两个字段混传。
- `run/execute` 继续显式传预设 ID。会话缺省线程为 `main`。无会话的 `execute` 不接受线程目标，依赖世界、会话插件或包实例的预设仍需合法会话。`complete` 不接受 `agentId`、`threadId` 或历史定位参数。
- 三种请求均可附带可选的用途标记 `tag?: string`。三者保留可选 `modelConfigId`。优先显式值，其次绑定会话配置，均缺失时报告 `MODEL_REQUIRED`。推理强度优先本次指定，只有使用会话同一模型时才能继承会话强度。密钥和代理配置归模型模块。
- [现行请求](../../packages/contracts/src/agent-ui.ts) 支持 `temperature`、`thinkingLevel`，`complete` 还支持 `maxOutputTokens`。保留该公开范围，内部统一转成生成参数。`signal`、`timeoutMs`、`onEvent` 和正式受理回调属于调用控制，不写入模型提示词。会话绑定从 Host 取，插件不提交任意存档身份。
- [结果契约](../../packages/contracts/src/stream.ts) 保持正式 `completed/stopped` 与临时 `stop/length` 的区别。输出截断不等于完整成功。结构化消费方只接受 `finishReason === 'stop'`，再校验业务结构。
- 公开路由保留 `POST /sessions/:id/threads/:threadId/runs`、`POST /agent/execute`、`POST /agent/complete`。HTTP、Frame 及进程内调用使用相同严格请求校验。不得通过额外字段伪造调用者、模式、写入能力或模型阶段。

## 4. 执行入口与 Runtime Metadata

### 4.1 一次执行的身份

运行时在可信入口生成 `executionId`，完成鉴权、严格解析和目标解析后生成只读 metadata。Trace 开关只控制观察者。参数解析失败时沿用初始化失败诊断，不能为了记录失败而构造伪造的完整目标。以下为内部执行身份类型。SDK 请求不接收 metadata 参数。

```ts
type Caller =
  | Readonly<{ kind: 'platform' }>
  | Readonly<{ kind: 'plugin' | 'world'
      providerId: string
      instance: string
      componentId: string }>

type ThreadTarget = Readonly<{ sessionId: string, threadId: string }>
type Invocation =
  | Readonly<{ mode: 'run', agentId: string, target: ThreadTarget }>
  | Readonly<{ mode: 'execute', agentId: string, target: ThreadTarget | null }>
  | Readonly<{ mode: 'complete', target: Readonly<{ sessionId: string }> | null }>

type RuntimeMetadata = Readonly<{
  executionId: string
  caller: Caller
  tag?: string
  modelConfigId: string
}> & Invocation
```

| 信息 | 权威来源与使用方式 |
|---|---|
| `executionId` | 平台分配，每次独立。正式轮沿用同一个值作为 runId，只有受理成功才能作为已存在的 Run 对外发布。临时调用绝无隐式 runId |
| `caller` | [Binding](../../apps/server/src/api/binding.ts#L8) 或受控的内部调用入口。组件必须校验来源、实例、组件和所属会话。仅可在受信应用层创建平台身份，缺失或失效的必需凭据不降级 |
| `tag` | 可选的用途标记，仅对发起方可见。不同调用可以同名，不能据此匹配权限或识别唯一执行 |
| `mode` | 由调用入口固定，不能从正文、插件声明、是否有 recorder 或是否有会话推断。模式决定执行策略，不能单凭 caller 的类别判定读写权限 |
| `target` | 从已验证会话和请求目标生成。历史上界在执行准备时通过线程窗口一次固定，窗口句柄由执行作用域管理。切换存档、线程或预设不重定向已启动调用 |
| `agentId / modelConfigId` | 请求中的预设和实际选择的模型配置。预设归属、执行调用者、工具来源、Hook 观察者分别识别。模型供应商与实际模型 ID 由已绑定模型提供 |
| 模型请求阶段 | 一次执行内单独记录 `requestIndex`、`initial / continuation / compaction`。调用模式与模型请求阶段正交。旧 `direct` 可作为观测显示或连接检测使用，不能决定授权和序列化 |

消息、明文输入、模型密钥、Binding token、完整世界、工具函数、历史 reader、可变预算、AbortController 和 Trace 句柄均留在相应资源边界内，不放入 metadata。进程内调用、测试宿主和流式 HTTP 通过同一初始化函数生成执行身份。

`ctx.execution` 由该身份按第 8.2 节投影。`ctx.execution.caller` 标识谁发起了调用。工具的 `scope.providerId` 标识谁提供工具。Hook 的接收插件以自己的实例和命名空间访问数据。三者可以各不相同。

### 4.2 在哪些节点使用 metadata

| 决策点 | 读取信息 | 输出 |
|---|---|---|
| 请求校验与选择目标 | mode、真实绑定、授权存档 | 三种严格请求之一、可信来源、有效目标、模型选择 |
| 组装执行计划 | 请求类型、目标、已授权能力来源 | 消息准备方式、历史范围、预算规则、可用工具和 Skills、可用 Hook、写入端口、取消策略 |
| 能力调用边界 | 来源、提供者、目标、模式、实例有效性 | 最小脚本上下文和授权端口。拒绝过期、未授权或跨目标操作 |
| 受理及结算 | 正式或临时生命周期、目标有效性 | 持久化及正式事件，或本次请求的临时结果 |
| 观察与投影 | 执行 ID、模式、来源及目标 | Trace、调用内进度、正式会话事件及结果 DTO |

裁决规则集中在一个穷尽式分支中，先由请求生成只读执行策略，得到许可、选择和预算规则。固定正式租约或临时历史上界后再获取相应资源。无会话和无授权有不同处理。后续节点消费已选策略与端口，避免在模型适配器、模板、工具实现、数据库、SSE 等位置分别重写 `if (mode ...)`。传给脚本的 metadata 只能描述事实，不能自行授予权限。

### 4.3 运行流程

```mermaid
flowchart TD
    A[前端或进程内入口] --> B[校验身份和请求，生成执行元数据]
    B --> C[agentStarted]
    C --> D{是否使用预设}
    D -->|run 或 execute| E[按预设重新构建上下文]
    D -->|complete| F[使用调用方提供的完整 messages]
    E --> G[选择并绑定工具和 Skills]
    F --> G
    G --> H{正式 run}
    H -->|是| I[受理事务提交并通知 runAccepted]
    I --> K[通用预算检查]
    H -->|否| K
    K --> L[模型请求及步骤 Hook]
    L --> M{模型结果}
    M -->|工具调用| N[执行工具并追加结果]
    N --> K
    M -->|最终结果| O{已受理的正式轮次}
    O -->|是| P[尝试提交结算，记录实际提交结果]
    O -->|否| Q[汇总执行状态与可见结果]
    P --> Q
    Q --> R[按提交事实绑定数据权限，派发一次 agentFinished]
    R --> S[交付结果并释放执行资源]
```

通过校验并开始执行后，失败、截断和取消都汇入同一终态处理。只有正式受理成功才执行轮次结算。通知不阻塞主结果交付。不同请求不共享模型绑定、工具映射或写入对象。

## 5. 从正式执行抽取共享主链

### 5.1 第一步，先删去旧链路，稳定 run

1. 删除 `session-runtime/analysis.ts` 和 `run-completed.ts`。清除 `captureNarrative`、`hasCandidates`、专用模型包装、旧补全次数配额、二次推理任务与 `serialization: 'narrative'`。保留独立删轮通知所需的通用任务管理。
2. 从 Contracts、插件 SDK、安装预览、实例选择、脚本宿主和 QuickJS 端口删除服务端推理能力。清理旧 `completion` 标记、专用 `callIndependent`、相关错误与测试。保留前端 `agent.complete` 和平台内部处理请求的通用入口。
3. 正式执行从最终无工具调用的助手消息提取一次公开 `text`，排除隐藏推理和工具参数。成功提交后供正式返回值和 `agentFinished` 的正式成功输入共用。失败或截断只返回实际提交的可见内容。移除路由的 `showRun` 二次查找。
4. 正式提交和其他执行结果统一走普通 `agentFinished` 通知机制。按真实目标绑定原轮数据权限，保留通知去重、权限检查、实例释放与关服清理。禁止为了终态通知保存完整请求或模型引用。
5. 正式链顺序为校验身份和目标 → `agentStarted` → 取得线程写入资格、固定窗口、准备预设 → 受理事务 → `runAccepted` → `messageCommitted` 通知用户消息 → 推理与逐条消息提交 → 结算并释放写入资格 → `agentFinished`。正式会话事件仍依据已提交事实发送。模型请求不跨数据库事务。

对照零个、一个或多个仅观察的订阅者，主推理的消息、工具、参数和请求次数保持一致。回调不持有原始请求、已绑定模型或完整窗口。

### 5.2 第二步，接入 execute

每次解析本次请求指定的预设，固定当前有效模型、世界修订、插件实例和线程上界，重新调用模板、变量与动态上下文。有会话时，历史来自当前线程已存的有效消息和摘要。调用输入为新的 user 消息。上次正式调用中的临时消息只有本次 Provider 再次贡献才可见。

`execute` 使用同一套预设准备、去重、工具、压缩、模型请求和续调逻辑。临时执行不拿正式写入资格，不调用 accept，不提交历史或更新存档用量，不向会话广播正式事件。临时摘要和工具消息只供本次执行后续步骤使用。无会话且预设需要世界或插件时明确拒绝。

### 5.3 第三步，接入 complete

`complete` 的上下文由调用方通过 `messages` 一次性提供。平台保留消息的数量、角色、顺序与原文，包含换行、空字符串和 EJS 片段。允许只有系统消息或以助手消息结尾。每次调用独立，跨调用要保留的内容由调用方在下一次显式传入。

- 不创建空预设、虚拟角色、空 user、假 thread 或假 history。无预设时不加载世界、摘要、变量、历史引用、插件动态上下文或用户配置中的默认 Agent。模型配置缺省选择与上下文分开。
- 将[当前 Prepared](../../apps/server/src/platform/agent/context/prepare.ts#L16) 对单个 `input` 的依赖限定在预设准备流程。`run / execute` 准备指令、历史、贡献和本次用户输入。`complete` 直接交付已校验的消息列表。工具声明单独传递。
- 通用驱动从准备好的消息开始推理。`complete` 不再经过强制追加一条用户消息的 `agent.prompt(scope.input)` 路径，不补空消息、不拼接成单段文本。首调和工具续调均复用同一消息组装、预算检查和发送逻辑。每次续调保留调用方完整消息，按顺序追加本次助手的工具调用与配对结果。
- 保留 `complete` 作为公开方法。删除当前 `agent/complete.ts` 中独立 `model.request`、单独 usage、错误处理和 delta 循环。无工具时使用共用循环的自然单次结束路径。有工具时连续调用也走同一个驱动器。

### 5.4 执行计划与已绑定资源

分清策略与资源。准备前的 `ExecutionPlan` 只表达本次输入、调用身份、能力范围、预算和生命周期。它不持有模型实例、已组装的模型请求和工具实例、可写存储或 Trace。下方类型只示意关键约束。

```ts
type Meta<M extends RuntimeMetadata['mode']> =
  Extract<RuntimeMetadata, { mode: M }>

type CompleteMessage = Readonly<{
  role: 'system' | 'user' | 'assistant'
  content: string
}>

type PresetSource<M extends 'run' | 'execute'> = Readonly<{
  meta: Meta<M>
  input: string
  messages?: never
}>

type CompleteSource = Readonly<{
  meta: Meta<'complete'>
  messages: readonly CompleteMessage[]
  input?: never
}>

type ExecutionPlan = Readonly<{ policy: ResolvedPolicy }> & (
  | PresetSource<'run'>
  | PresetSource<'execute'>
  | CompleteSource
)

type PreparedExecution = SharedResources & (
  | (PresetSource<'run'> & { prompt: PresetPrompt, recorder: RunRecorder, accepted: OnAccepted })
  | (PresetSource<'execute'> & { prompt: PresetPrompt, recorder?: never })
  | (CompleteSource & { prompt?: never, recorder?: never })
)
```

`PresetSource` 保存本次 `input`，预设 ID 来自 `meta.agentId`。`CompleteSource` 引用完整 `messages`，非空约束由入口校验。`ResolvedPolicy` 列出获准来源、可发通知、预算等执行规则。`execute` 只在有会话时读取历史。`SharedResources` 由准备阶段组装，包括本次已绑定的模型、工具集合、预算执行器、信号和事件端口。两个阶段引用同一份 `meta`，不另存 `mode` 或让调用方传入策略。正式 recorder 来自该线程的写入租约。临时模式不创建空 recorder。阶段间只传递必要引用，不克隆完整上下文。

构造器负责穷尽检查。执行入口负责解析、验证和释放。通用执行核心只认准备结果、工具、预算、模型、事件和生命周期端口。工具映射在准备阶段只构建一次，模型发送和工具调度各只有一个生产实现。

玩家用世界组件选择插件 A 的随包预设，实际调用插件 B 的工具，插件 C 只订阅 `agentFinished`。`meta.caller` 是世界组件，`agentId` 对应 A 的定义，工具执行与资源检查归 B，C 只获得通知范围内的数据。关闭 Trace 不影响以上关系。将调用切换为 `execute` 时仍按同一预设解析 B 的工具，C 仍收到临时终态，不能读取该次临时回复或获得原轮写入权限。

## 6. Tool 与 Skills 统一

**共同能力指共用选择、绑定和执行逻辑。** 能使用某项能力取决于声明、当前授权和本次请求。调用者身份、订阅某个 Hook、拥有预设，均不能自动获得执行该来源所有工具的资格。

### 6.1 能力来源

| 入口 | 来源与范围 |
|---|---|
| `run / execute` | 按预设的 `useWorld` 和有序 `plugins` 解析世界与插件能力。调用请求不覆盖预设依赖 |
| `complete` | 只按调用方列出的插件 ID 选择模型能力。每个插件提供全部已授权、可供模型使用的工具和 Skills。不给模型自动装配世界工具、预设依赖、变量或动态上下文 |
| Hook 订阅者 | 按已启用实例和实际经过的节点派发。与上述能力列表分开，订阅不授予模型调用该插件工具的权限 |

### 6.2 complete 按插件选择工具与 Skills

`complete` 新增 `plugins?: readonly string[]`。省略或传空数组时不声明任何工具和 Skills。下例中模型可以调用两个插件提供的全部可用能力。

```ts
const forecast = await agent.complete({
  messages: [{ role: 'user', content: '查明天的天气，结合出行笔记列出要带的物品。' }],
  plugins: ['demo/weather', 'demo/notes']
})
```

1. 严格校验插件 ID、重复来源、实际可用实例和调用权限。对缺失、禁用、无权访问的显式来源，在首次模型请求前报告具体错误。按请求顺序、插件声明顺序生成稳定目录。
2. 复用现有工具声明和 Skills 可见性。`disableModelInvocation` 的条目不进入模型目录。请求不接受单项工具名、技能名、通配符、客户端工具定义或授权标记。不扩展插件清单。
3. 由运行时按真实目标绑定端口。提供插件 ID 不能授予存档或线程权限。无会话时不构造会话，缺少能力依赖的授权时拒绝访问。工具按授权显式取数与自动拼装模型上下文分开。
4. 工具结果只供本次推理续调。`complete` 不创建或改写线程、Run、Entry、线程摘要、RunData、轮次状态或正式用量。

### 6.3 通用绑定与调用流程

1. 按预设或 `plugins` 解析有序的真实提供者，运行时从声明生成可见工具和技能目录。实例租约按来源去重，明确区分能力来源与仅通知的订阅者。先固定实例和修订，再取得候选。替换或停用影响后续请求。已获授权任务遵守实例租约，不跟随同名新安装，硬撤销、资源失效或信号取消后终止访问。
2. 各提供者只交付已允许的 `ToolCandidate`。以真实来源加名称生成唯一的模型名，保留 `UsedTool` 的反向映射。验证名称冲突、声明、参数架构和返回引用归属。模型返回的名称和参数不能指定额外来源。
3. 复用 `composeSkills`，由 Skills 模块把可见目录编成 `read_skill`，有脚本时再提供 `run_skill_script`。不把整个技能正文写到提示词。检查目录、修订、可读路径、脚本隔离、并发上限、时间与返回大小。普通工具与 Skills 工具共用名称防冲突、调度和错误语义。
4. 每次收到工具调用后，先验证调用 ID、名称、参数和仍然有效的授权。允许并发执行的批次按模型声明的次序交付，工具结果与原 `toolCallId` 一一匹配。调用 ID 在同一助手消息的批次内唯一。跨批使用 `(executionId, assistantMessageId, toolCallId)` 区分，允许不同批次复用同名 ID，禁止重复调度同一批次。已经产生的业务副作用不因续调失败自动撤销，不自动重放工具。
5. 保留结果的结构、展示与真实来源校验。只为显式支持紧凑结果的工具使用 `compact`，先为每个结果保留最小可交付量，再按调用顺序分配剩余空间。紧凑结果选择与下一次请求使用同一个预算函数。`complete` 的预算包括完整 `messages`、工具声明、此前全部批次及本次输出预留，不能只看最后一批。禁止为省 Token 破坏调用和返回的配对。工具失败、中断或无预算时按错误契约终止，不生成虚假成功结果。
6. 工具结果作为当前执行的后缀追加，重新检查预算后续调。共用请求计数、超时、取消、用量和异常边界。续调失败不重放已执行的工具，不用隐式截断继续发请求。

#### 工具提供方与平台的分工

- 平台按绑定的工具声明校验参数和来源。参数不符合声明时拒绝调用，不进入工具实现。通过校验后，工具提供方在自己的函数内完成参数规范化、业务校验、执行与结果整理。多个工具可以在提供方内部共用处理函数。
- 平台校验返回结果、引用归属及预算，按同一 `toolCallId` 交付模型。工具实现对局部参数的处理不改写模型原始调用记录。
- 普通工具和 Skills 都不派发工具执行前后的公开 Hook。平台不通过其他 Hook 转发工具参数、结果正文或摘要。保留内部 Trace 工具节点、已有 `run.tool` 进度事件和正式消息提交记录，各自遵循原有访问范围。

### 6.4 权限与副作用矩阵

| 端口或操作 | run | execute | complete |
|---|---|---|---|
| Agent 线程写入、摘要提交、正式用量 | 正式受理和结算控制 | 无 | 无 |
| 变量与动态上下文 | 按预设，使用受理前固定窗口 | 按预设，只读历史窗口 | 不运行 |
| 工具的世界和状态访问 | 按实际授权 | 有会话时按权限只读 | 复用临时调用的只读权限，仅在有真实授权目标时提供 |
| 工具的历史读取 | 按目标线程窗口 | 按目标线程窗口 | 无线程目标，不创建历史窗口 |
| 工具的 PluginData | 本来源按现有权限读写 | 本来源只读 | 本来源只读 |
| Hook 的 State 与 RunData | 终态仅正式成功可写原轮，其他节点按已有阶段与目标授权 | 真实目标内只读 | 仅提供有对应目标的读取端口，不伪造当前轮或线程 |
| Hook 自身的 PluginData | 本插件可写 | 本插件可写 | 本插件可写 |
| Skill 脚本 | 当前技能已授权的包内资源和执行信号 | 同左 | 同左 |

- 变量与动态上下文只接受预设执行作用域。`complete` 的工具无需预设或历史。宿主不将 `execute` 的 `input` 或 `complete` 的 `messages` 直接传给工具或 Hook。模型生成的工具参数可能含有输入原文，真实工具提供者按执行需要取得参数。
- `Binding`、`ScriptScope`、QuickJS 实际注入和宿主端校验使用相同的正向授权清单。未授权的方法同时从类型和实际端口移除。工具、通知和变量分开投影，权限按真实来源和当前阶段确定。
- Settings、Home 的受限绑定继续遵循 [API 用途校验](../../apps/server/src/api/binding.ts#L16)，不开放推理。临时执行不持久化剧情。观察插件写入本插件的 PluginData 和已执行工具产生的外部副作用仍各自生效。

## 7. 上下文、预算与模型协议

### 7.1 唯一的消息组装点

| 来源 | 固定部分 | 可压缩部分 | 本次调用的后缀 |
|---|---|---|---|
| 预设 | 渲染后的系统指令、接纳的贡献和当前用户输入 | 当前窗口已有摘要和允许汇总的消息组 | 当前执行的工具批次。保护最新未闭合的调用与返回 |
| `complete` | 调用方提供的完整 `messages`，包括自行组织的历史 | 无 | 本次全部工具调用及配对结果，按批次累积 |

工具声明单独进入请求，按 Token 计入输入。预设顺序保留“系统指令 → 摘要 → 早期有效历史 → 贡献 → 玩家输入 → 当轮工具交互”。临时贡献只参与当前调用。历史去重按已提交窗口处理，`complete` 不查去重目录。实际发送前只组装一次消息序列，`complete` 不从末条消息再提取或追加一次输入。

### 7.2 通用预算检查

三种调用共用 [预算计算与输入估算](../../apps/server/src/platform/agent/inference/budget.ts#L11)。每次首次请求与工具续调都使用实际待发送的完整输入重新检查。

1. 输出预留取模型 `maxTokens`、适用的预设 `maxOutputTokens`、显式 `options.maxOutputTokens` 的最小值。缺失的限制不参与计算。
2. 可用输入预算取 `model.contextWindow - 输出预留` 和适用的预设 `maxContextTokens` 的较小值。无预设不引入预设上限。无效模型预算返回 `INVALID_MODEL_BUDGET`。
3. 按通用 `inputCost` 估算消息和工具声明。包括 Skills 生成的工具声明、此前的工具调用和结果。输入超过可用预算且无可压缩部分时，直接返回 `CONTEXT_WINDOW_EXCEEDED`，不发送该次模型请求。
4. `run / execute` 保留现有历史压缩逻辑。固定部分超限立即失败。估算达到输入预算的 90% 且有可压缩历史时，按完整消息组生成摘要，校验是否减少占用。只有正式执行提交压缩边界。
5. `complete` 没有可压缩历史。恰好达到可用预算允许发送，多一个 Token 直接报错。禁止自动摘要、裁剪、丢弃批次、缩减输出预留或重试。首调超限时模型调用次数为零。续调超限时保留已发生请求的用量，不重放工具。
6. 本地估算与供应商用量分开。供应商实际超限保留 `PROVIDER_CONTEXT_WINDOW_EXCEEDED`，模型生成到上限保留 `finishReason: 'length'`。

例如模型窗口为 32768，输出上限为 8192。`complete` 未指定输出上限时，可用输入为 24576。若完整消息列表和工具声明共 30000，直接报错。调用方显式指定 `maxOutputTokens: 2048` 时，可用输入为 30720，相同请求可发送。工具批次令累计输入增至 30721 时，拒绝续调。

### 7.3 模型调用与串流

- [请求器](../../apps/server/src/platform/agent/inference/request.ts) 统一负责请求索引、取消、模型事件、错误分类和每次用量计入一次。正式和临时推理使用同一条 provider 请求链。模型连通性测试和非 Agent 媒体能力不在本次范围。
- 适配器只接收消息、模型参数与工具声明，不访问插件身份或业务模式。预设沿用已支持的系统指令合并规则。调用方提供的消息禁止合并、重排或改写。若供应商协议无法表达其角色或顺序，在发送前明确报错。三种调用都按供应商协议序列化工具交互，例如将 `toolResult` 映射到服务商的 `tool` 并关联调用 ID。
- 调用内观察者从同一助手快照生成增量。每条助手消息有独立 ID，文本与可见推理的 UTF-16 偏移分别累计，下一条消息重新从零开始。隐藏 redacted 内容。流式断片、最终完整快照和工具批次不得重复追加或串行错位。
- 前端临时调用只给当前请求流发送 `run.delta`、`run.tool` 等既有进度事件，名字不意味着正式 Run。正式进度由受理后的会话转发，不能再走一次临时发送。`complete` 采用与 execute 一致的临时进度形状，工具和用量事件纳入 SDK 验收。临时结果不作为会话事件广播。
- 每个模型请求只累计一次 usage，包含摘要与工具续调。未提供完整数据时保留 `complete: false`。临时用量返回并可观测，不计为存档正式累计。相同输入不得因为登录方式或 Trace 开关不同而改变 payload。

## 8. 生命周期、失败与 Trace

### 8.1 执行与连接

**谁发起任务、任务是否已经受理，决定哪个信号可以停止它。** 执行核心只消费宿主提供的执行信号，不判断浏览器或页面状态。三个入口使用相同的模型、压缩、工具、脚本中断和清理路径。

| 执行方与阶段 | 退出会话、卸载或断网 | 主动取消与超时 |
|---|---|---|
| 前端 `run` 尚未受理 | 连接中断取消准备，释放暂存内容和线程写入资格 | 请求信号取消准备。受理前失败不创建轮次 |
| 前端 `run` 已受理 | 只停止原连接观察。服务端继续执行、结算并向在线订阅者推送 | 显式调用 `runs.stop({threadId, runId})`。已有任务时限继续生效 |
| 前端 `execute / complete` | 随请求取消，停止推理和工具续调 | `AbortSignal` 或超时沿请求链传到服务端，无需独立的临时停止接口 |

1. **受理分界**取 [正式受理事务](../../apps/server/src/platform/session-runtime/run.ts#L119) 成功提交的时间。`onAccepted` 只是前端收到回执的时间。若断网时回执丢失，重新查询该线程状态，不能自动重复提交或猜测最新轮次并停止它。
2. **显式停止**使用真实会话、线程和轮次校验。SDK [调用信号](../../packages/sr-sdk/src/invoke.ts#L8) 混合了组件寿命和作者传入的信号，命令注销也会触发中断。正式受理以后，连接断开或 `AbortController.abort()` 只结束前端观察。要停止正式轮次，调用 `runs.stop`。显式停止与结算并发时按服务端已提交的事实判定，不重复结算。
3. **前端临时取消**从 SDK 经 Frame、[Host 请求](../../apps/web/src/host/stage/channel.ts#L46)、[HTTP 或 SSE 连接](../../apps/server/src/api/stream.ts#L34) 传到 [临时执行](../../apps/server/src/platform/session-runtime/invoke.ts#L70)。连接释放、SSE 背压断流或主动取消都终止本次任务。调用方不必上报离页状态。
4. **资源回收**覆盖失败、超时、撤销、关服和并发工具。发送取消信号后停止下一步调度，中断可取消的在途请求，等待本地清理并释放监听、Worker、模型、历史窗口和租约。外部工具已产生的副作用和已消耗的模型用量无法撤回。进程终止后不自动重跑。

### 8.2 Hook 与执行上下文

平台公开 **9 个服务端 Hook**。Contracts 维护唯一名称集合，清单校验、SDK 类型、脚本注册、运行时派发和 Trace 的公开 Hook 列表使用同一集合。前端 `run.completed`、`run.stopped` 等会话事件继续描述持久化结果，独立于服务端 Hook 的数量和名称。

| 序号 | Hook | 适用范围 | 实际触发时机 |
|---|---|---|---|
| 1 | `agentStarted` | 三种调用 | 请求与身份校验通过、生成执行身份后，准备上下文和工具前。正式调用在此提供本次用户输入 |
| 2 | `agentFinished` | 三种调用 | 已开始的执行结束时派发一次。已受理的正式轮次等待结算结果，未受理和临时执行无需结算 |
| 3 | `runAccepted` | run | 受理事务提交成功，用户消息已持久化，正式 runId 生效 |
| 4 | `messageCommitted` | run | 每条实际提交的用户、助手或工具结果消息各一次，包含已提交的部分回复。流式增量不触发 |
| 5 | `runDeleted` | 独立删轮 | 删除事务成功后按真实删除事实派发。不创建 Agent 执行或虚构执行身份 |
| 6 | `beforeModelRequest` | 三种调用 | 首调、工具续调、生成摘要等每次模型请求开始前。预算拒绝发送时不触发 |
| 7 | `afterModelRequest` | 三种调用 | 单次模型请求结束，报告成功、失败或取消及该次用量 |
| 8 | `beforeCompaction` | run、execute | 确定需要压缩的历史范围后、发起摘要模型请求前 |
| 9 | `afterCompaction` | run、execute | 摘要校验并成功应用后。正式轮次报告持久化边界，临时调用只更新本次窗口 |

#### 终态与权限

`agentFinished` 的 `param.status` 只有 `completed`、`failed`、`cancelled`。结束原因、可得用量和公开错误码来自同一次执行。`ctx.execution.mode` 描述调用方式。两者与实际提交结果共同决定原轮数据的读写权限。

| 事实 | status | 终态数据和授权 |
|---|---|---|
| 正式轮次成功提交 | `completed` | 提供 `userText`、最终公开 `text` 和真实结算信息。按原轮授权写 State 和本来源 RunData |
| 正式执行未受理即失败或取消 | `failed` 或 `cancelled` | 无已提交的 runId、结算信息、原轮写入 |
| 正式轮次已保存中止结果 | 按实际原因标记 `failed` 或 `cancelled` | 提供真实 runId 和结算信息。无原轮写入和 Agent 端口 |
| 已受理但结算事务失败 | `failed` | 保留已受理身份和错误，不伪造成功结算，不提供写入 |
| 临时执行完整成功 | `completed` | 向调用者返回 `TextResult`，完整正文遵循来源隔离。无原轮写入和 Agent 端口 |
| 临时失败、取消或截断 | `failed` 或 `cancelled` | 不提供原轮写入。截断归入失败，保留 `finishReason: 'length'` 的直接调用结果 |

- 请求格式或身份校验失败且执行尚未开始时，不派发成对的开始和结束通知。开始后，准备失败、预算超限、模型异常和截断均归入 `failed`。主动停止、所属任务取消和超时导致的中断归入 `cancelled`。单步工具失败后若仍正常完成，以整体执行结果为准。
- 正式结算已提交时，携带 `throughEntryId`、`throughSeq`、`versions` 等真实结算信息。停止请求只触发内部中断流程，结算前不得提前派发结束通知。已经完成的执行不会因迟到的停止请求再次派发。
- 统一入口对每个执行生成一次终态，每个有效订阅实例接收一次通知。正式调用无需等待订阅者完成。回调失败不能回滚已提交的轮次或改变已发布的状态。
- 使用普通 Hook 的通知寿命，避免已取消的执行信号阻止终态送达。数据权限由宿主根据执行方式、真实目标和事务结果投影。访问原轮时重新校验轮次存在性，删轮后不能把旧目标改绑到最新轮次。
- 从[现有 Hook 契约](../../packages/contracts/src/hooks.ts#L6)删除 `userPromptSubmitted`、`runInterruptRequested`、`runSettled`、`runCompleted`、`beforeToolUse`、`afterToolUse`。输入归开始通知，停止请求留在执行控制层，结算和成功后的业务处理归结束通知。成功、失败和取消不另设三个 Hook，不提供旧名称别名。
- [实例订阅](../../apps/server/src/platform/plugin-runtime/instances.ts#L60)、[Hook 分派](../../apps/server/src/platform/session-runtime/hooks.ts#L53) 与[临时执行](../../apps/server/src/platform/session-runtime/invoke.ts#L74) 将观察订阅与模型提供者选择分开。无会话、`plugins: []` 或关闭 Trace 均不屏蔽实际经过的 Hook。步骤 Hook 只按真实节点触发，不能因存在订阅者而额外压缩、执行工具或请求模型。

#### 执行上下文与数据可见性

每个 Agent 执行链路上的 Hook 都获得由同一份 Runtime Metadata 投影的只读 `ctx.execution`。`runDeleted` 独立处理。

```ts
type AgentCaller =
  | Readonly<{ type: 'platform' }> // 平台内部发起
  | Readonly<{
      type: 'plugin' | 'world'    // 发起请求的组件来源
      id: string                  // 插件 ID 或世界安装 ID
      componentId: string         // 真实绑定的组件 ID
    }>

type AgentExecution = Readonly<{
  executionId: string                    // 平台生成的本次调用 ID，贯穿所有步骤
  mode: 'run' | 'execute' | 'complete'  // 调用方式
  caller: AgentCaller                    // 真实发起方，与工具提供方和订阅者分开识别
  sessionId?: string                     // 已授权的目标存档，无会话时省略
  threadId?: string                      // 有线程目标时提供，complete 始终省略
  runId?: string                         // 仅正式轮次受理成功后提供
  agentId?: string                       // run 和 execute 选择的预设 ID
  modelConfigId: string                  // 实际使用的公开模型配置 ID
  tag?: string                           // 调用方标记，仅对匹配的发起来源可见
}>
```

| 字段 | 投影规则 |
|---|---|
| `executionId`、`mode` | 同一次调用的所有步骤和通知一致。每次独立请求分配新的执行 ID |
| `caller` | 内部 `kind / providerId` 映射到 `type / id`。组件带 `componentId`。不向脚本提供内部实例标识、凭据或权限对象 |
| `sessionId`、`threadId` | 从内部 `target` 展开。无会话时省略两者。仅绑定会话的 `complete` 只含 `sessionId` |
| `agentId`、`modelConfigId` | 预设调用才有 `agentId`。`modelConfigId` 对应实际选择的公开模型配置 ID |
| `runId` | 正式轮次受理成功后提供。临时调用无此字段 |
| `tag` | 发起方设置的可选用途标记，仅向匹配的发起来源投影 |

- Agent 终态输入提供相应的结束原因、用量或公开错误码。临时成功的最终 `text` 仅交付直接调用方及发起插件自己的订阅处理器。宿主先按可信来源和实例匹配再构造输入。平台或世界发起的临时请求不向插件订阅者广播正文。跨插件、同名新实例和仅提供工具的来源无法凭 ID 或 `tag` 取得回复。
- 正式调用的开始与结束通知按第 8.2 节提供公开输入和结果，模型请求通知提供序号、阶段、状态和用量，压缩通知提供历史范围、预算或摘要提交信息。任何 Hook 都不能直接取得完整模型请求、模型对象、内部凭据或其他插件的写权限。
- 无会话的执行不提供会话事件、State 或 RunData。观察插件按本来源权限访问 PluginData。

### 8.3 Hook 输入定义

9 个 Hook 统一使用 `(param, ctx)`。`param` 是本次通知的只读数据，`ctx` 提供当前阶段可用的执行信息和授权能力。执行身份从 `ctx.execution` 读取。独立删轮没有 `ctx.execution`，删除目标从 `param` 读取。正式请求的 `input` 在开始和成功结束时映射为 `param.userText`。临时请求的 `input` 或 `messages` 不向订阅者分发。

#### 公共字段与 Agent 事件

```ts
type HookEvent = Readonly<{
  timestamp: number  // 服务端产生本次通知的时间，Unix 毫秒
}>

type RunUsage = Readonly<{
  inputTokens: number       // 已知输入 Token，已包含缓存读写
  outputTokens: number      // 已知输出 Token，已包含推理消耗
  cacheReadTokens: number   // 从缓存读取的输入 Token
  cacheWriteTokens: number  // 写入缓存的输入 Token
  totalTokens: number       // inputTokens + outputTokens，缓存不再累加
  complete: boolean         // 用量数据是否完整，缺报时为 false，已知值仍保留
}>

type AgentStartedInput = HookEvent & Readonly<{
  userText?: string  // 仅 run 提供本次提交的用户原文，此时尚未受理
}>

type AgentFinishedInput = HookEvent & Readonly<{
  status: 'completed' | 'failed' | 'cancelled'  // 整次执行结果，含正式结算是否成功
  finishReason?: 'stop' | 'length'  // 最终模型回复正常结束或达到输出上限，无最终回复时省略
  errorCode?: string                // 可公开的错误码，如 CONTEXT_WINDOW_EXCEEDED
  usage?: RunUsage                  // 本次执行累计用量，含摘要和工具续调，无统计时省略
  userText?: string                 // 仅正式成功时提供已提交的用户原文
  text?: string                     // 正式成功的公开回复，或仅发起插件实例可见的临时成功回复
  throughEntryId?: string           // 正式结算提交后的线程尾条目 ID，可指向工具结果
  throughSeq?: number               // 同一尾条目在线程内的序号，与轮次计数无关
  // 本次绑定且提供修订号的扩展，按扩展 ID 查修订号
  versions?: Readonly<Record<string, string | number>>
}>
```

`throughEntryId`、`throughSeq` 和 `versions` 仅在正式结算实际提交后一起出现，包括成功保存中止结果的情况。`finishReason` 只描述最终模型回复。即使模型正常结束，正式结算失败时 `status` 仍为 `failed`。输出截断时为 `failed` 和 `length`，结束通知不携带截断正文。

#### 受理、消息提交与删除

```ts
type RunAcceptedInput = HookEvent & Readonly<{
  contextIds: readonly string[]  // 受理时实际写入的上下文条目 ID，按写入顺序，可为空
  userEntryId: string            // 已提交的本轮用户消息条目 ID，未计入 contextIds
  tipEntryId: string             // 受理提交时的线程尾条目 ID，此时为 userEntryId
}>

type MessageCommittedInput = HookEvent & Readonly<{
  entryId: string  // 本次实际写入的消息条目 ID，不含正文或工具参数
}> & (
  // role 表示消息角色，status 只描述该条已提交消息的结果
  | Readonly<{ role: 'user', status: 'complete' }>  // 用户消息已完整写入
  | Readonly<{ role: 'assistant', status: 'complete' | 'partial' }>  // 完整或部分回复
  | Readonly<{ role: 'toolResult', status: 'success' | 'failed' | 'interrupted' }>  // 工具结果
)

type RunDeletedInput = HookEvent & Readonly<{
  sessionId: string           // 删除发生在哪个存档
  threadId: string            // 被删除轮次所属的线程
  deletedRunId: string        // 已实际删除的尾轮 ID
  latestRunId: string | null  // 删除后最新的轮次 ID，可能是开场轮，无剩余轮次时为 null
  tipEntryId: string | null   // 删除后线程尾条目 ID，线程为空时为 null
}>
```

#### 模型请求与压缩

```ts
type BeforeModelRequestInput = HookEvent & Readonly<{
  requestIndex: number  // 在本次执行内从 1 递增，摘要请求也计数
  phase: 'initial' | 'continuation' | 'compaction'  // 主请求首调、工具续调、生成摘要
  modelId: string       // 此次请求实际使用的模型 ID，配置 ID 见 ctx.execution.modelConfigId
}>

type AfterModelRequestInput = BeforeModelRequestInput & Readonly<{
  status: 'success' | 'failed' | 'cancelled'  // 仅描述本次模型请求
  usage?: RunUsage    // 供应商上报的本次请求用量，未上报时省略
  errorCode?: string  // 本次请求可公开的错误码，成功时省略
}>

type CompactionRange = HookEvent & Readonly<{
  coveredThroughEntryId: string | null  // 摘要覆盖的最后一个历史条目，包含该条，无对应条目时为 null
  firstKeptEntryId: string | null       // 覆盖范围之后保留的首条历史记录，没有时为 null
  retainedInputEntryId?: string         // 压缩涉及本轮工具链时，例外保留的用户输入条目 ID
}>

type BeforeCompactionInput = CompactionRange & Readonly<{
  trigger: 'initial' | 'continuation'  // 首调或工具续调触发了本次压缩
  budget: Readonly<{                  // 触发压缩的主请求预算，单位为 Token
    estimatedInput: number  // 压缩前主请求的输入估算，含工具声明
    inputLimit: number      // 扣除预留输出并应用预设限制后的输入上限
    fixedTokens: number     // 指令、固定上下文、输入、工具声明等不可压缩部分
  }>
}>

type AfterCompactionInput = CompactionRange & (
  // persisted 表示摘要是否写入线程，entryId 是已提交的摘要条目 ID
  | Readonly<{ persisted: true, entryId: string }>  // run 已保存摘要
  | Readonly<{ persisted: false, entryId: null }>   // execute 仅在本次窗口使用摘要
)
```

同一次模型请求的前后通知通过 `ctx.execution.executionId` 和 `param.requestIndex` 对应，各自的 `timestamp` 分别记录开始和结束时间。压缩通知只报告范围与应用结果，摘要请求用量由对应的 `afterModelRequest` 报告。统计整次执行时使用 `agentFinished` 的 `param.usage`，避免重复累加。

#### 公开名称与输入映射

```ts
type HookInputs = Readonly<{
  agentStarted: AgentStartedInput
  agentFinished: AgentFinishedInput
  runAccepted: RunAcceptedInput
  messageCommitted: MessageCommittedInput
  runDeleted: RunDeletedInput
  beforeModelRequest: BeforeModelRequestInput
  afterModelRequest: AfterModelRequestInput
  beforeCompaction: BeforeCompactionInput
  afterCompaction: AfterCompactionInput
}>

type HookName = keyof HookInputs

// 各 Hook 的 ctx 由宿主按阶段授权，参数顺序固定。
type HookCallbacks<Contexts extends Record<HookName, unknown>> = {
  [K in HookName]?: (param: HookInputs[K], ctx: Contexts[K]) => unknown
}
```

例如插件要处理一次正式叙事的最终结果，只需订阅 `agentFinished`。下面只列出回调用到的上下文字段，实际数据端口按第 6.4 节授权。

```ts
function agentFinished(
  param: HookInputs['agentFinished'],
  ctx: Readonly<{ execution: AgentExecution }>
) {
  const { mode, runId } = ctx.execution
  if (mode !== 'run' || param.status !== 'completed' || runId === undefined) return
  if (param.userText === undefined || param.text === undefined) return
  // runId 指向已提交的原轮。param.userText 与 param.text 分别是用户原文和最终公开回复。
}
```

### 8.4 Trace

保留现有开关、访问范围、脱敏、时间线、用量、缓存展示和单次执行内部的步骤树。移除原叙事补全专用的跨执行引用、计数及界面入口。每次调用独立观测与计量，Trace 不参与身份、授权、消息构建和执行裁决。

## 9. 平台行为验证

### 9.1 实际派发序列

| 场景 | 必须观察到的行为 |
|---|---|
| 正式成功，无工具和压缩 | `agentStarted` → `runAccepted` → 用户 `messageCommitted` → 模型前后通知 → 助手 `messageCommitted` → 结算 → `agentFinished(completed)` |
| 一次压缩 | `beforeCompaction` → 摘要模型请求前后通知 → 摘要应用 → `afterCompaction`。压缩失败时无成功应用通知 |
| 一次工具续调 | 第一次模型请求前后通知 → 平台执行工具并校验结果 → 第二次模型请求前后通知。工具执行本身不派发 Hook。正式轮次在实际提交点派发 `messageCommitted`，仅含消息标识、角色和状态等提交信息 |
| 临时执行成功 | `agentStarted` → 实际经过的步骤 → `agentFinished(completed)`，无正式轮次 Hook |
| 首次发送前预算超限 | `agentStarted` → `agentFinished(failed)`，模型请求次数为零 |
| 已受理轮次在模型请求中被停止 | 请求结束报告取消，实际落库的部分消息照常通知，成功保存中止结果后派发 `agentFinished(cancelled)`，无原轮写权限 |
| 删除轮次 | 删除事务提交后只有 `runDeleted`，无 Agent 开始或结束通知 |

### 9.2 扩展性验证

| 真实变化 | 预期改动范围 | 应当失败的设计 |
|---|---|---|
| 新插件增加单位换算工具 | 注册工具、参数与允许的使用方式。三种调用经同一调度和预算 | 还要在各 API、模型适配器或 UI 手写三套分派 |
| 插件增加含脚本的 Skill | Skills 模块完成索引、权限和沙箱。选择后编入现有工具目录 | Runtime 判断技能名或复制正文到全局系统指令 |
| 辅助推理使用不同预设 | 调用方选择 `agentId`，当次重新准备，不改变正式线程 | 根据来源 ID 硬编码提示词，或复用上一次正式调用的定义 |
| 同一存档由世界组件和插件分别调用 | metadata 来源各自准确。同一授权下、相同输入和数据生成相同模型请求 | 关闭 Trace 后来源消失或工具权限发生变化 |
| 禁用、替换、删除提供者 | 新任务重新选择，旧任务按已固定实例结束或报告撤销。核心流程不变 | 在续调时按同名插件重新绑定，重放已执行工具 |
| 新增一种纯文本模型协议 | 适配层处理消息、工具映射、用量和能力检查 | 模型协议层读取世界、用户插件 ID 或决定存储模式 |

## 10. 文件与模块计划

以下为计划文件树。`+` 新增，`~` 修改，`-` 删除。平台源码、作者契约与通用测试同步更新。

```text
SillyRealms/
├── packages/
│   ├── contracts/src/
│   │   ├── ~ agent-ui.ts、stream.ts、frame.ts     请求、进度和 Frame 校验
│   │   ├── ~ hooks.ts、plugin.ts、plugin-manifest.ts  9 个 Hook 及终态权限类型
│   │   └── ~ observation.ts、trace.ts             移除旧追加推理的跨执行关联
│   ├── sr-sdk/
│   │   ├── ~ package.json                        前端 SDK 升级
│   │   └── ~ src/{types,agent,invoke}.ts         plugins、tag、临时进度和取消行为
│   └── sr-plugin-sdk/
│       ├── ~ package.json                        插件 SDK 升级
│       ├── ~ src/{runtime,runtime.types,define-runtime.types}.ts  脚本作用域、类型断言
│       └── ~ src/define-runtime.test.mjs         校验公开名称与注册行为
├── apps/server/src/
│   ├── ~ infra/script/index.ts                   清除专用独立脚本执行入口及跟踪集合
│   ├── ~ main/testing/index.ts                   调整测试门面，保留真实核心覆盖
│   ├── api/
│   │   ├── ~ routes/agent.ts、binding.ts          鉴权来源与请求投影，移除额外读回
│   │   └── ~ stream.ts                           前端临时请求的断流取消与正式受理分界
│   └── platform/
│       ├── session-runtime/
│       │   ├── - analysis.ts                     删除叙事捕获和旧补全链路
│       │   ├── ~ index.ts、execution.ts、invoke.ts 统一入口、执行身份和生命周期
│       │   ├── + plan.ts                         规范化请求、来源授权与执行计划构造
│       │   ├── ~ run.ts                          受理、结算和正式事件
│       │   ├── - run-completed.ts                移除旧完成通知入口
│       │   └── ~ bind.ts、extension.ts、hooks.ts  实例持有、最小能力、通知策略
│       ├── agent/
│       │   ├── - complete.ts                     移除独立模型调用链
│       │   ├── ~ index.ts、execute.ts、model.ts   共用执行入口、结果及模型请求类型
│       │   ├── + runtime.ts                       模式判别联合、两类输入来源和执行端口类型
│       │   ├── ~ capabilities.ts、context/prepare.ts 作用域与可选的预设准备
│       │   ├── ~ inference/{budget,driver,request,usage}.ts 统一预算、工具续调、计量
│       │   ├── ~ hooks.ts                         步骤通知只保留模型请求和压缩事件
│       │   └── ~ tools/{select,result}.ts         移除工具 Hook 派发，保留校验、Trace 与交付
│       ├── ~ plugins/installation.ts             清理旧完成订阅特判
│       ├── plugin-runtime/
│       │   └── ~ index.ts、instances.ts、capabilities.ts、ports.ts  正向授予端口
│       ├── skills/                               复用目录、执行器、工具及可见性校验
│       ├── models/
│       │   └── ~ providers/pi.ts、index.ts        消息序列化，保持连接测试独立
│       └── ~ trace/recorder.ts                   清理旧补全关联，保留执行内步骤树
├── apps/web/src/host/
│   ├── ~ stage/trace/TimelineView.tsx            移除旧补全的原轮链接
│   └── ~ client/{agent,sdk}.ts、stage/channel.ts 适配临时串流，区分断流和正式停止
├── tools/architecture/
│   └── ~ modules.mjs、check.test.mjs             核验模块白名单与边界测试
├── tests/
│   ├── + agent-finished.test.ts                  正式与临时终态派发、原轮权限与来源隔离
│   ├── + agent-runtime.test.ts                   三种模式、metadata、存储与事件对照
│   ├── + complete-tools.test.ts                  显式能力、多角色上下文与多批工具续调
│   └── ~ 现有集成、Stage 和产品测试              旧路径替换清单见 T01、T03、T08
├── apps/server/src/platform/
│   ├── ~ agent/execute.test.ts、agent/testing 夹具       预算、重复工具 ID 与单一调用内准备
│   └── ~ session-runtime/hooks.test.ts 等          通用通知、取消、原轮保护与脚本授权
└── docs/、AGENTS.md、apps/server/AGENTS.md       实施时更新通用契约与工程规则
```

`platform/agent` 定义执行所需的内部类型并从其公开入口导出，不能反向导入 `session-runtime`、World、插件安装、HTTP 或 Trace 存储。`session-runtime` 负责实例解析、鉴权装配和正式数据接入。`models` 只接收模型请求。`threads` 继续管理历史与事务。仅在公开类型边界确实变化时更新架构检查，不扩大目录通配授权。

## 11. 影响、验证与回退

| 维度 | 标记 | 评估 |
|---|---|---|
| 数据库 | 涉及 | 影响受理、历史、用量、摘要和结算写入路径。沿用现有应用表和版本，不新增快照表、列或存档迁移。Trace 保持现有临时观测职责 |
| 架构 | 涉及 | 平台统一执行三种 Agent 请求，插件调用入口仅在前端 SDK 开放。删除服务端插件追加推理链路 |
| 接口 | 涉及 | `run / execute` 使用 `input`，`complete` 使用 `messages`，支持 `tag` 和 `complete.plugins`。9 个 Hook 统一使用 `(param, ctx)`，执行通知共用 `ctx.execution` |
| 依赖 | 涉及 | 复用既有 Pi、QuickJS、Skills、SDK 与发布工具。不引入新第三方依赖。验证既有 Pi 版本的多角色消息输入、工具续调与执行信号 |
| 安全 | 涉及 | 真实来源独立于观测，目标与脚本端口最小授权，禁用实例、跨来源结果和临时输入泄露测试 |
| 兼容策略 | 涉及 | 升级前端 SDK、插件 SDK 和 Frame。公开请求、Hook 上下文、帧消息和相关数据仅支持新格式。没有旧参数别名、双读双写、旧数据转换或旧实现回退。`runtime.hooks` 严格校验 9 个新契约名称 |

- **基线验证**。在本次审查工作树上运行任务清单中的八个现有测试文件，98 项通过。覆盖正式受理、SQLite 历史、工具、压缩、技能、观测、世界状态和完成回调。使用本机模拟模型服务。其中包含已删除的旧行为。新链路的验证结果见[平台实施记录](tasks.md#平台实施记录)。
- **性能与存储**。固定输入做短历史、超长历史、多个工具批次、大结果、零/多订阅者及开关 Trace 对照。采集历史读取页数、准备次数、调用次数、请求字节、执行峰值内存、首 Token 时间、完成到释放时长、数据库增量。验收硬条件为无跨调用快照、订阅不引发额外模型请求、无临时剧情行、无全量读回、无额外工具重放。用模型请求记录核实两次独立调用各自准备一次。
- **回退**。分阶段保持可单独验证的变更集。发生正式写入错误、工具越权、消息丢失等问题时停止发布。先停止接收新调用并排空在途任务，成套回退平台宿主、Contracts、SDK、Frame。保留已有历史和存储数据。对照实际落库事实恢复未结算任务，不重放外部工具或自动重试推理。本次不需要回滚应用库版本。

### 11.1 交付边界

- [前端 SDK](../../packages/sr-sdk/package.json) 和 [插件 SDK](../../packages/sr-plugin-sdk/package.json) 同步升级。更新 Contracts、[Frame](../../packages/contracts/src/frame.ts#L18)、宿主和作者类型测试。发布产物只包含当前版本的实现。
- 旧版本帧、旧字段和未定义的 Hook 名直接拒绝。平台只实现一种契约，不检查特定插件 ID 或世界卡内容来选择历史行为。
- 验收使用独立的平台测试夹具，覆盖普通组件、服务端订阅者、工具提供者与世界来源。无需修改外部作品、重新打包或发布。

具体任务依赖、验证命令及平台验收条件见[实施清单](tasks.md)。
