# 工具结果与有效上下文

配套[实施清单](tasks.md)。本版按 `ext_data.tool` 和 `ext_data.provider` 两个同级字段实现。

## 工具作者

插件工具调用参数保持不变。返回值只接受必填的字符串 `text` 和可选的 JSON 对象 `data`。名称取自工具声明，列表显示名称和状态。

```ts
return {text: '已保存笔记', data: {noteId: 'n1', tags: ['线索']}}
```

`data` 可供平台前端查询。插件私有数据继续使用 PluginData 或 RunData。不要把密钥和私有状态放在工具返回值里。

## 正式写入与读取

工具照常执行、校验和提交。Agent 用实际交付的 `text` 构造工具消息，把可选的 `data` 单独传给记录器。Threads 校验助手调用、顺序、名称和来源后在同一条结果记录中写入正文及附加信息。下面是一次插件调用对应的 `ext_data` 示例。

```json
{
  "tool": {
    "assistantEntryId": "a1",
    "order": 0,
    "status": "success",
    "display": {"label": "保存笔记"}
  },
  "provider": {
    "providerType": "plugin",
    "providerId": "demo/notes",
    "toolName": "save",
    "data": {"noteId": "n1", "tags": ["线索"]}
  }
}
```

- `providerType`、`providerId` 和工具原名 `toolName` 取自绑定的调用。自定义数据中的同名字段只保留在 `data` 内部。内置工具使用 `builtin` 和 `providerId: null`。
- 缺少数据、失败或中断时使用 `data: null`。临时执行不写正式历史。无需新增表或修改列。
- `payload` 只含 `message`，正文保存在 `message.content`。自定义数据不进入模型消息或摘要。旧插件和旧记录不做兼容或迁移。
- 平台前端的 `runs.toolDetail` 在原参数和正文之外返回完整 `provider`。会话列表、进度事件和插件脚本历史不附带这份数据。接口权限见[服务端协议](../../docs/runtime/server.md)。

## 按需工具去重

宿主工具按需声明回看条数。每次推理在已组装的有效历史和本轮已完成的工具批次中取最近的工具结果，按所有工具计数，再按绑定身份选择当前工具的成功数据。同批并行调用读取同一快照。无需额外查询，也不扩大插件历史权限。

`read_materials` 取最近 5 条结果中自身的 `data.items[].id`，跳过已加载的 ID，本次请求内相同的 ID 也只处理一次。全部跳过时返回空文本和空 items。关键词动态注入仅查询已经接纳的动态注入，独立判重。

## 有效资料面板

1. 打开 `/context` 时，Frame 请求 `contexts.list`，附带 `tool: {providerType: 'world', toolName: 'read_materials'}`。不传筛选条件时，列表仍只含动态注入。
2. Threads 在所选 Thread 的有效历史范围内，按提交顺序返回动态注入以及匹配的成功工具结果。工具项含记录身份、时间戳和 `provider`。列表不读取工具正文。平台通用查询不解析 `data` 内的业务字段。
3. [世界工具](../../docs/runtime/world-capabilities.md#按需读取工具)把成功项写为 `data.items[]`，每项只含 `id`、`type` 和 `title`。完整正文只保存在工具消息里。缺失项仍按原格式报告给模型。
4. Frame 按来源与 `type:id` 或动态注入 key 去重。同一次调用里的重复 ID 只计一次。多次有效加载显示 `×N`，不展示时间列表。标题和正文采用最新有效记录。
5. 点击条目时 `contexts.detail` 复查有效范围。Frame 直接展示该条目最近一次有效调用的完整 `text`。一次调用加载多条资料时，点击其中任一条均可查看这次返回的全部内容。关闭、切换 Thread 时取消旧请求。成功调用、压缩、结算和删除尾轮触发刷新。未返回条目的调用不增加加载次数。
