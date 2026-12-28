# Agent 接口契约与请求样例

**Beta 目标契约，未实施。** [组合规则](design.md#2-预设与组合规则) · [改造与验收](tasks.md)

## 1. 舞台 SDK

组件用 `useSRAgent()`，命令用 `call.agent`。三个入口共用 [Contracts](../../packages/contracts/src/agent-ui.ts) 校验。下列类型展示目标形态，结果与进度沿用[流式契约](../../packages/contracts/src/stream.ts)。

```ts
type Ref = { provider: string, name: string }
type Message = { role: 'system' | 'user' | 'assistant', content: string }
type Common = {
  agentId: string
  modelConfigId?: string
  plugins?: string[]
  dynamicContext?: string[]
  tools?: Ref[]
  skills?: Ref[]
  options?: {
    maxOutputTokens?: number
    temperature?: number
    thinkingLevel?: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  }
}
type RunRequest = Common & { threadId: string, input: string, messages?: never }
type ExecuteRequest = Common & { threadId: string, messages: Message[], input?: never }
type CompleteRequest = Common & { threadId?: never, messages: Message[], input?: never }

interface SRAgent {
  run(request: RunRequest, controls?: RunControls): Promise<RunResult>
  execute(request: ExecuteRequest, controls?: AgentControls<null>): Promise<TextResult>
  complete(request: CompleteRequest, controls?: AgentControls<null>): Promise<TextResult>
}
```

- ID 和引用名非空且无首尾空白。`input` 不得全为空白。`messages` 至少一条，保留顺序和原文。消息只能有 `role`、`content`。拒绝伪造的工具消息、未知字段、同一名单中的重复 ID 或重复复合引用。`maxOutputTokens` 为正整数。
- [SDK](../../packages/sr-sdk/src/types.ts) 请求不接收 `sessionId`、绑定头或 `timeoutMs`。第二参数支持 `signal`、正整数 `timeoutMs` 和 `onEvent`，仅 `run` 支持 `onAccepted(runId)`。Host 从绑定取得会话，将超时放入 HTTP 正文。SDK 成功时直接返回响应的 `data`。
- 要使用当前选择，由调用方检查并传入 `session.effectiveAgentId`。预设名称、插件短 ID 和 Thread ID 都不能代替该值。

```ts
const agentId = session.effectiveAgentId
if (!agentId) throw new Error('PRESET_MISSING')
const turn = await agent.run({ agentId, threadId: 'main', input }, { signal, onAccepted })
```

以下 HTTP 示例均展示一次独立调用，省略通用服务鉴权。示例中的绑定令牌始终由 Host 持有。

## 2. run · 推进指定叙事

Host 将会话和 Thread 放入路径，正文不重复传。路径中的 `main` 是 Thread ID，正文中的 `main` 是预设 ID。示例指定文本模型，并限制本次输出。

```http
POST /api/v1/sessions/s1/threads/main/runs
Content-Type: application/json
Accept: application/json
X-SR-Binding: <host-bound-token>

{
  "agentId": "main",
  "modelConfigId": "text-1",
  "input": "我推开客栈的大门。",
  "options": { "maxOutputTokens": 2048 },
  "timeoutMs": 90000
}
```

```json
{
  "success": true,
  "data": {
    "runId": "r17",
    "threadId": "main",
    "status": "completed",
    "stopReason": null,
    "text": "掌柜抬头看了你一眼。",
    "usage": {
      "inputTokens": 362,
      "outputTokens": 12,
      "cacheReadTokens": 0,
      "cacheWriteTokens": 0,
      "totalTokens": 374,
      "complete": true
    }
  },
  "errorCode": null,
  "errorMessage": ""
}
```

`runId` 和 `threadId` 标明实际写入目标。`text` 是最终可见文本。三种结果的 `usage` 均累计本次各步用量，分别报告输入、输出、缓存读取、缓存写入和总 token 数，`complete` 表示用量是否齐全。

## 3. execute · 基于指定 Thread 的临时任务

本例使用[无插件的总结预设](design.md#2-预设与组合规则)和会话模型。指定分支须已存在。要保留主预设变量并关闭新增资料，见[手动修正](design.md#4-手动修正当前轮变量)。

```http
POST /api/v1/agent/execute
Content-Type: application/json
Accept: application/json
X-SR-Binding: <host-bound-token>

{
  "sessionId": "s1",
  "agentId": "bundle:alice/notes#summary",
  "threadId": "npc-li",
  "messages": [
    { "role": "user", "content": "他最后答应了什么？" }
  ],
  "timeoutMs": 60000
}
```

```json
{
  "success": true,
  "data": {
    "finishReason": "stop",
    "text": "他答应明早带你去渡口。",
    "usage": {
      "inputTokens": 476,
      "outputTokens": 13,
      "cacheReadTokens": 0,
      "cacheWriteTokens": 0,
      "totalTokens": 489,
      "complete": true
    }
  },
  "errorCode": null,
  "errorMessage": ""
}
```

## 4. complete · 无 Thread 的临时任务

本例仅启用词典插件及其查询工具。调用方的 system 消息按序追加。禁止传 `threadId`，包括 `null` 和空串。

```http
POST /api/v1/agent/complete
Content-Type: application/json
Accept: application/json
X-SR-Binding: <host-bound-token>

{
  "sessionId": "s1",
  "agentId": "bundle:alice/notes#translate",
  "modelConfigId": "text-1",
  "plugins": ["alice/dictionary"],
  "dynamicContext": [],
  "skills": [],
  "tools": [{ "provider": "alice/dictionary", "name": "lookup" }],
  "messages": [
    { "role": "system", "content": "请译为英文，保留专有名词。" },
    { "role": "user", "content": "他答应明早带你去渡口。" }
  ]
}
```

```json
{
  "success": true,
  "data": {
    "finishReason": "stop",
    "text": "He promised to take you to the ferry crossing tomorrow morning.",
    "usage": {
      "inputTokens": 132,
      "outputTokens": 14,
      "cacheReadTokens": 0,
      "cacheWriteTokens": 0,
      "totalTokens": 146,
      "complete": true
    }
  },
  "errorCode": null,
  "errorMessage": ""
}
```

独立 HTTP 调用可省略 `sessionId` 和绑定头，必须提供模型。以下例子假设总结预设所在包已启用，预设没有指令和会话依赖。

```http
POST /api/v1/agent/complete
Content-Type: application/json
Accept: application/json

{
  "agentId": "bundle:alice/notes#summary",
  "modelConfigId": "text-1",
  "messages": [{ "role": "user", "content": "用一句话概括：商队明早出发，午后抵达渡口。" }]
}
```

## 5. 传输和失败

- 流式请求使用 `Accept: text/event-stream`。仅正式轮有 `accepted`。按实际阶段发送 `run.delta`、`run.tool`、`run.summarizing`、`run.summarized`、`run.usage`。临时摘要的 `entryId` 为 `null`。正常连接以 `result` 或 `error` 结束。
- 正式轮受理前失败不写记录，受理后断连不撤销轮次。正常完成为 `completed` 且 `stopReason: null`，停止为 `stopped` 并附原因。需要停止已受理的轮次时使用原目标和 `runId`。
- 临时任务断连取消。`finishReason: "stop"` 为正常结束，`"length"` 表示截断。取消或超时不自动重试。
- 普通失败返回 `success: false`、`data: null`、`errorCode` 和 `errorMessage`。流已建立时用终止事件传递错误。下表的 HTTP 状态适用于尚可返回普通错误的阶段。

| 条件 | 建议错误与结果 |
| --- | --- |
| 必填字段缺失、未知字段、重复引用或消息格式错误 | `INVALID_REQUEST`，400，不启动模型 |
| `execute` 缺会话，或独立 `complete` 缺模型 | 分别为 `SESSION_REQUIRED`、`MODEL_REQUIRED`，400 |
| 正式路径与正文 Thread 冲突 | `INVALID_THREAD`，400。重复提交相同目标也不属于合法正文，按未知字段处理 |
| 已指定的 Thread 不存在 | 沿用 Threads 的 `RECORD_NOT_FOUND`，404，不创建或回退 |
| 预设不存在、包未启用或定义已移除 | `PRESET_MISSING`，404，不按短 ID 回退 |
| 请求显式点名参与范围外的能力 | `INVALID_AGENT_SELECTION`，400，只回显调用方提交的类别与引用 |
| 显式插件或能力不可用、当前作用域无法提供 | `CAPABILITY_UNAVAILABLE`，400，不扩大名单 |
| `run` 目标 Thread 已有正式写入者 | `THREAD_BUSY`，409 |
| 固定输入超预算 | `CONTEXT_WINDOW_EXCEEDED`，受理前或临时返回失败，正式受理后按停止语义处理 |

例如请求清空 `plugins` 却显式选择词典工具时，可返回以下诊断。避免在错误中暴露其他可用来源、模板正文或连接配置。

```json
{
  "success": false,
  "data": null,
  "errorCode": "INVALID_AGENT_SELECTION",
  "errorMessage": "tools[0] (alice/dictionary, lookup)"
}
```
