# 模型连接、Agent 定义与设置

Settings 持有全局选择。标准预设 ID 为 narrative。首次具备文本能力的连接在保存事务中填入空默认值。应用重启不会重置这些选择。

首次初始化应用设置时，服务端将模型代理地址 `http://127.0.0.1:7897` 写入数据目录下 `application.sqlite` 的 `app_settings.proxy_url`。可在「设置 → 网络」修改或清空，已有设置（包括空值）在重启后保留。新建模型连接默认直连，只有开启「使用项目代理」（`api_model_configs.use_proxy`）且已保存代理地址的连接才通过该代理发起请求。

Models 按连接 ID 和供应商型号查能力。bindText 绑定公开模型信息和请求方法。每次真正请求读取该 ID 下的配置、密钥和代理。模型测试使用独立短消息，不写历史。凭据存取依赖宿主提供的系统接口，以独立数据根、配置 ID 和供应商区分。外部凭据与 SQLite 分步操作，中途失败直接报告，不自动补偿或重发请求。

模型管理页和 SDK 的 models.list 按页列出连接。组件按每条记录的 taskTags 自行选择适用连接，例如练车舞台只使用带 text-to-speech 的连接。调用方应移除旧的 task 筛选参数，服务端仍会在实际调用时校验能力。舞台主输入框继续使用专门的文本选项接口。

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
- 执行先处理 World，再按 `plugins` 的顺序使用启用的插件推理能力。安装或启用新插件不会改写定义。已停用的插件整包跳过，必需变量缺失仍会失败。缺少已列出的插件、启用后加载失败或引用未声明变量均在受理前报告。请在声明的插件内使用可选链处理可缺省值，未声明的插件无法通过可选链引入。
- 插件 UI、事件订阅与定义依赖独立。插件只按整包启停。推理使用已选插件的声明，变量按需读取，禁止模型自主调用的技能不进入工具目录。见[插件安装与调用](plugins.md)。

## 用户库与包内调用

| 调用时的 `agentId` | 读取位置 |
| --- | --- |
| `narrative`、用户 ID | `agent_definitions` 的系统预设或个人预设 |
| `plugin:alice/weather#guide` | 安装时写入用户库、可独立编辑的副本 |
| `alice/weather#guide` | 当前有效安装中声明的原定义，停用或缺失即不可调用 |

输入框和默认选择只列用户库。包内定义不能通过省略依赖获得本包能力，执行也不会改动会话选择。每个 `agents` 条目均校验，只有显式 `install: true` 才在确认安装或升级时写入副本。同一 ID 的副本会被覆盖。插件卸载、停用、重启、移除声明或改为不安装均不改动既有副本。预览后副本来源、修订或引用数改变会使确认失败。

`agent_definitions` 每个预设一行。来源由服务端维护，系统初始化写入 system，用户新建、导入和复制为 user，随包安装记录插件 ID。导出仅含定义。保存检查修订号 `revision`，共享修改核对引用数。标准叙事、默认项和仍有引用的定义受删除保护。

[叙事模板](../../distribution/builtin/templates/narrative-template.json)只随应用发布，独立的 `version` 不写进定义。首次初始化写入 `narrative`，以后仅用户主动恢复才会用新模板重置。新建时 `GET /api/v1/agent-definitions/template` 返回 specVersion、instructions、context、useWorld 和 plugins，用户填写名称后保存，服务端分配 ID。

本地验证使用 Pi 的 OpenAI Chat Completions 适配器、模拟 SSE、CONNECT 和 WebSocket。其他供应商使用目录和适配规则测试，未向公网模型发送验证请求。
