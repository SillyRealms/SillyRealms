# 模型连接、Agent 定义与设置

Settings 持有全局选择。标准预设 ID 为 narrative。首次具备文本能力的连接在保存事务中填入空默认值。应用重启不会重置这些选择。

首次初始化应用设置时，服务端将模型代理地址 `http://127.0.0.1:7897` 写入数据目录下 `application.sqlite` 的 `app_settings.proxy_url`。可在「设置 → 网络」修改或清空，已有设置（包括空值）在重启后保留。新建模型连接默认直连，只有开启「使用项目代理」（`api_model_configs.use_proxy`）且已保存代理地址的连接才通过该代理发起请求。

Models 按连接 ID 和供应商型号查能力。bindText 绑定公开模型信息和请求方法。每次真正请求读取该 ID 下的配置、密钥和代理。模型测试使用独立短消息，不写历史。凭据存取依赖宿主提供的系统接口，以独立数据根、配置 ID 和供应商区分。外部凭据与 SQLite 分步操作，中途失败直接报告，不自动补偿或重发请求。

模型管理页和 SDK 的 `models.list` 按页列出连接。SDK 只返回 `id`、`name`、`providerId`、`modelId`、`taskTags` 和只读数组 `thinkingLevels`。组件按 `taskTags` 筛选用途，文本生成连接可从 `thinkingLevels` 读取该模型支持的思考深度。空数组表示没有可列出的档位。`off` 是显式关闭思考，省略参数时按[模型与预算](#模型与预算)选择。调用方应移除旧的 `task` 筛选参数，服务端仍会在实际调用时校验能力。舞台主输入框继续使用专门的文本选项接口。

编辑连接时，同一服务商留空 API Key 会保留已有密钥，填写新密钥会替换原密钥。切换服务商需要填写新密钥。如需移除已保存的密钥，请删除对应的模型连接。

## 会话模型与删除

建档时采用指定的模型配置，未指定时取应用默认模型。只检查连接记录是否存在，缺失时将模型及思考级别留空。打开存档时，Host 发现模型为空才发 `PATCH /sessions/:id` 并指定 `onlyIfModelUnset: true`。服务端重新检查后填入有效的应用默认值。只读查询、重连和刷新目录均不补全模型。目录变化或密钥缺失不会替换已有选择。模型选择器读取名称和可选思考级别，实际请求仍校验模型、密钥和代理。

删除预览按配置 ID 查询默认设置和会话模型引用，按会话 ID 批量读取世界名称。配置、应用默认选择和按 ID 排序的会话摘要共同确定确认版本。列表只展示平台管理的引用，不扫描历史消息或世界卡、插件的私有数据。

确认删除时重新核对引用。Settings 清空匹配的默认值，Sessions 通过 `model_ref` 索引清空匹配会话的模型和思考级别，Models 删除配置。这些写入在同一事务内完成，失败时一并回滚。保留历史、用量和会话活动时间。提交后向受影响会话发送 `session.configuration.updated`，随后清理系统凭据。凭据清理失败返回 `CREDENTIAL_DELETE_FAILED`，配置和引用已删除。不会自动选取其他连接作为新默认值。

## Agent 定义

面向玩家统一称为「预设」。协议中的 Agent Definition、`agentId` 和接口路径保持不变。编辑器的「更多配置」包含映射到 `useWorld` 的「世界资料」开关和有序的 `plugins` 列表。勾选添加和排序操作见[修改预设](../product.md#修改预设)。

系统、用户和随包定义都通过[同一解析器](../../apps/server/src/platform/agent/definition.ts)校验。新建、导入、编辑、安装均要求 `specVersion: "1.1"`。完整定义示例为

```json
{
  "specVersion": "1.1",
  "id": "guide",
  "name": "旅途向导",
  "useWorld": true,
  "plugins": ["alice/weather", "alice/notes"],
  "instructions": [
    {"id":"start","content":"为 <%- world.user.name %> 提供出行建议。"},
    {"id":"weather","content":"天气：<%- variables['alice/weather'].description %>","enabled":true}
  ],
  "context": {"maxContextTokens":65536,"maxOutputTokens":8192,"summaryPrompt":"保留地点、人物与未完成的事情。"}
}
```

`useWorld` 和 `plugins` 必填。插件 ID 不可重复，空数组表示不使用插件推理能力。`instructions` 按声明顺序渲染，节点 ID 不重复，`enabled` 省略时启用。`context` 规定正整数上下文、输出预算和可选摘要指令。模型与思考级别另存于会话配置。正式 `run` 和临时 `execute` 都必须指定 `agentId`，请求不能覆盖定义中的能力。

- `useWorld: true` 需要会话已绑定世界。按模板实际读取变量，有匹配资料时参与动态上下文，有可读资料时提供资料工具。关闭不影响舞台、世界绑定、SDK 和历史。
- 执行先处理 World，再按 `plugins` 的顺序使用启用的插件推理能力。安装或启用新插件不会改写定义。初始化和主动恢复「标准叙事」从发行模板关联「状态与记忆」。自建预设默认无插件，复制保留原列表。预设中未安装、已停用或加载失败的插件整包跳过，保留 ID 和顺序。模板引用这些插件的变量时跳过对应插值并记录诊断。未声明插件、可用插件的非法变量和缺失的必需字段仍会报错。请在声明的插件内使用可选链处理可缺省值，未声明的插件无法通过可选链引入。
- 插件 UI、事件订阅与定义依赖独立。插件只按整包启停。推理使用已选插件的声明，变量按需读取，禁止模型自主调用的技能不进入工具目录。见[插件安装与调用](plugins.md)。

## 三种推理调用

组件和命令通过 `useSRAgentAPI()` 取得三个方法。每次调用都独立选择模型、绑定来源并创建执行 ID。插件服务端脚本可以接收通知或实现工具，无法在回调中发起 Agent 请求。

| 方法 | 输入与上下文 | 返回与写入 |
|---|---|---|
| `run` | 明确指定 `agentId` 与本轮 `input`，读取指定存档、线程的有效历史，按预设渲染指令与动态上下文 | 返回 `RunResult`，正式受理后创建轮次，保存消息、工具结果、摘要和用量 |
| `execute` | 同样指定 `agentId` 与 `input`，每次按预设重新准备上下文。可在有存档时读取所选线程的有效历史 | 返回 `TextResult`，摘要与工具交互只在本次调用内使用 |
| `complete` | 调用方以 `messages` 提供有序消息，按需传 `plugins` 选择工具与技能。没有预设、线程、历史注入或模板渲染 | 返回 `TextResult`，不写入线程或生成历史摘要 |

`run` 和 `execute` 的输入必须含有非空白字符，运行时只追加一次新的用户消息。绑定存档时省略线程 ID 使用 `main`。无存档时 `execute` 不能指定线程，只能采用无需世界绑定、插件依赖或包内来源的预设。临时推理不产生正式轮次或会话用量。已经执行的工具如果产生外部副作用，取消或报错不会自动撤销。

`complete` 要求非空消息列表，每条含 `role` 与字符串 `content`，角色可取 `system`、`user` 或 `assistant`。调用方可以传入多轮对话，末条角色不限。系统指令、回复示例与用户内容按原顺序交给模型适配器，EJS 原样保留。不接受 `input`、`agentId` 或 `threadId`。供应商适配器发现消息结构无法表达时返回 `MODEL_CAPABILITY_UNSUPPORTED`。工具续调保留原始消息，随后追加当前执行的工具调用与配对结果。

`complete.plugins` 省略或传空数组时，模型没有可选工具或技能。显式指定时按插件 ID 顺序加载全部已授权且可供模型使用的工具和技能，不启用变量或动态上下文。重复、缺失、停用或不可用的来源会使本次调用失败。订阅 Hook 本身不会让插件能力出现在模型请求中。

```ts
const agent = useSRAgentAPI()
const summary = await agent.execute({
  agentId: 'narrative',
  input: '根据已经发生的剧情，列出当前尚未履行的约定。'
})

const translation = await agent.complete({
  messages: [
    { role: 'system', content: '将地名译为英文，保持术语一致。' },
    { role: 'user', content: '南渡口' },
    { role: 'assistant', content: 'South Ferry Landing' },
    { role: 'user', content: '北渡口' }
  ],
  options: { maxOutputTokens: 128 }
})
```

### 模型与预算

三种调用均可显式指定 `modelConfigId`，省略时使用绑定存档的模型配置，两者都没有时返回 `MODEL_REQUIRED`。`options.temperature` 和 `options.thinkingLevel` 只对本次生效。仅在使用存档当前模型时继承未显式指定的思考级别。`tag` 用于区分发起方的调用用途，不进入消息或授权判断。

1. 输出预留取模型 `maxTokens`、预设 `context.maxOutputTokens`、`complete` 的 `options.maxOutputTokens` 中适用值的最小值。
2. 输入上限等于模型窗口减去输出预留。使用预设时再受 `context.maxContextTokens` 限制。输入和输出上限都必须是正整数。当模型的最大输出等于整个窗口时，`complete` 需要显式指定更小的 `options.maxOutputTokens`，否则返回 `INVALID_MODEL_BUDGET`。
3. 模型首次推理和每次工具续调前，按实际待发消息与工具声明估算输入。`run` 和 `execute` 可以对允许压缩的历史生成摘要，保留指令、接纳的贡献、当前用户输入和最新工具批次。`complete` 计入完整的 `messages` 与本次所有工具批次，超限直接返回 `CONTEXT_WINDOW_EXCEEDED`，不会裁剪输入、生成摘要或缩减预留。
4. Pi 适配器关闭自身的二次长度估算。发送前按供应商协议核对实际输出上限。协议不支持所需上限、适配器改变了上限或丢弃了 `complete` 的空白消息时，返回 `MODEL_CAPABILITY_UNSUPPORTED`。供应商明确报告上下文超限时，返回 `PROVIDER_CONTEXT_WINDOW_EXCEEDED`。

例如模型窗口为 32768、最大输出为 8192，`complete` 默认最多容纳估算值为 24576 的输入。显式设置 `maxOutputTokens: 2048` 时，上限提高到 30720。若后续工具调用与结果使估算总量达到 30721，服务端拒绝发送本次续调，之前的实际消耗仍计入执行用量。

供应商用量与本地预算分开计算。输入包含缓存读写，输出包含推理消耗。只上报输入或输出时，已知计数照常累计，`usage.complete` 为 `false`。明确上报的零与缺报分开处理。

## 用户库与包内调用

| 调用时的 `agentId` | 读取位置 |
| --- | --- |
| `narrative`、用户 ID | `agent_definitions` 的系统预设或个人预设 |
| `plugin:alice/weather#guide` | 安装时写入用户库、可独立编辑的副本 |
| `alice/weather#guide` | 当前有效安装中声明的原定义，停用或缺失即不可调用 |

输入框和默认选择只列用户库。包内定义不能通过省略依赖获得本包能力，执行也不会改动会话选择。每个 `agents` 条目均校验，只有显式 `install: true` 才在确认安装或升级时写入副本。同一 ID 的副本会被覆盖。插件卸载、停用、重启、移除声明或改为不安装均不改动既有副本。预览后副本来源、修订或引用数改变会使确认失败。

`agent_definitions` 每个预设一行。来源由服务端维护，系统初始化写入 system，用户新建、导入和复制为 user，随包安装记录插件 ID。导出仅含定义。保存检查修订号 `revision`，共享修改核对引用数。标准叙事、默认项和仍有引用的定义受删除保护。

[叙事模板](../../distribution/builtin/templates/narrative-template.json)只随应用发布，独立的 `version` 不写进定义。首次初始化写入 `narrative`，以后仅用户主动恢复才会用新模板重置。新建时 `GET /api/v1/agent-definitions/template` 返回 specVersion、instructions、context、useWorld 和 plugins，用户填写名称后保存，服务端分配 ID。

本地验证使用 Pi 的 OpenAI Chat Completions 适配器、模拟 SSE、CONNECT 和 WebSocket。OpenAI Responses、Anthropic、Google 和 Mistral 的消息序列化测试在发送前拦截请求，未向公网模型发送验证请求。
