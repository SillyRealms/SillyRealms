# 世界与存档

作者目录、ZIP 和 JSON 共用世界卡校验器。本地与远程均只接受 `specVersion: "1.0"`。普通导入按 ID 或同名列出候选，确认基于实际文件摘要与候选版本。另存分配独立 ID，覆盖保留本地名称、标签、遮罩、状态和存档。版本目录按需读取，应用前验证来源、长度、摘要和目标修订。当前进程内保留上次成功的版本目录，重启后按需刷新。

`data.lorebook` 可省略或直接填写条目数组。旧包装对象和 1.1 世界卡都会被拒绝。安装保留独立的作品 ID，即使副本没有更新地址。完整定义的 `id` 为作品 ID，`worldId` 为本地安装 ID。管理接口仍以安装 ID 定位，详情的 `sourceId` 为作品 ID。

## 安装目录与当前版本

每个安装 ID 在数据库中只有一份当前定义。最后一次成功安装的 `data.publication.release.version` 决定读取目录 `worlds/<安装ID>/<作品版本>/`。目录包含 `world.json` 和可选的 `assets/`、`components/`。纯 JSON 卡也会落成 `world.json`。安装完成后不保存本次导入的原始 ZIP 或额外 JSON 副本。

版本不同则保留旧目录，目标版本已存在则整目录替换，移除本次包中已不存在的文件。降级与升级共用存档检查。重新安装同一版本也递增修订。安装 2.0.0 后再安装 1.2.0，读取、游玩和导出均使用 1.2.0。当前版本缺失时不会自动切换到其他目录。远程目录仍展示可下载版本，磁盘保留的版本不进入目录列表。

发布前在同卷验证完整输入。切换时只暂存即将被替换的目录，数据库提交失败则还原。确认删除世界卡会移除该安装的全部本地版本，另存的副本独立保留。异常中断恢复见[恢复说明](../recovery.md#世界卡目录恢复)。

## 创建与打开存档

`POST /world-sessions` 提交 `worldId`、`expectedRevision`、`userCharacterId` 和 `openingId`。修订取自当前世界详情，防止选择角色后作品被替换。玩家角色必须允许选择，开局若限制了角色也必须匹配。客户端可以传入标题、预设、模型、思考等级和字号，不能传入开局状态。

一次事务创建会话，在 `world_sessions` 记录世界安装 ID、玩家角色 ID、开局 ID 和会话状态，创建 `main`，将开场白中的 `{{user.name}}` 替换为角色名并保存为作者给定的助手消息。任一步失败都回滚。返回 `{sessionId}`，绑定仅由 World 持有。存档列表按最新可见时间和世界 ID 倒序分页，组内展示所有可见存档。

重开时，Host 先订阅会话事件，再并行读取会话详情、UI 声明目录和目标 Thread 的首屏历史。主叙事页选取 `main`。会话详情中的 `world` 提供当前安装 ID、修订、绑定角色、开局和展示信息。UI 目录由[舞台](stage.md)同玩家主动保存的偏好合并。读取这些数据不会写入偏好或重新初始化状态。需要补全默认模型时，由 Host 在打开存档时单独执行条件更新。

## 资源与角色关联

世界卡 1.0 的 `data.resources` 保持按 `type` 分组。每个 `items[]` 条目保留必填的 `id`、`asset`、`prompt`，另有两个可选字段。

| 字段 | 规则 |
| --- | --- |
| `characterIds` | 非空字符串组成的非空数组。可按约定关联玩家或 NPC，允许重复或未定义的 ID。省略表示未声明关联 |
| `metadata` | JSON 对象，内部可嵌套对象、数组和 JSON 基本值。作者与插件自行约定键名、值类型及含义。平台不解析其中的业务规则 |

同一资源可关联多人。关联本身不表示角色在场，也不影响开场白的 `userCharacterIds` 或玩家可选身份。两字段可独立使用。

分组提示词对所有类型均可选，条目提示词必填。分组类型、条目 ID 可重复，保留声明顺序。`asset` 必须是合法 HTTP(S) 地址或安全的 `sr-asset://assets/…` 路径。导入时不按分类匹配文件格式，也不检查该声明对应的文件是否存在。封面、头像、正文、样式和组件依赖仍各自校验。实际文件通过 [useSRAssetAPI](../authoring.md#访问随包文件与上传文件) 查询。

资源声明随世界卡安装和导出。世界组件及插件组件可通过 [`useSRWorld().resources`](../authoring.md#按角色选择世界资源) 读取关联和元数据。模板和服务端插件可读取同一份完整资源声明。

## 升级与换卡

平台字段和多词枚举统一使用 camelCase，例如 `userSelectable`、`userCharacterIds` 和 `onMention`。导入时不转换旧字段。角色 ID、状态数据、扩展命名空间、资源路径和脚本保持原样。

`/worlds/:id/export` 将当前版本目录直接打成 ZIP，根目录包含安装时的清单。下载文件名采用本地显示名称。安装后修改的本地名称、标签和遮罩不会改写导出内容。另存或跨 ID 覆盖时，安装清单使用本地安装 ID 并移除原更新地址。导出排除其他版本、上传、玩家状态与存档。重打包后由作者分配新的作品发布版本并重算大小和摘要。

远程目录只接受 `schemaVersion: 2`。`versions[]` 使用 `specVersion`、`publishedAt` 和 `artifact.sizeBytes`。条目填原包实际协议。目录出错时保留进程内上次成功的结果。未知卡协议可展示，无法应用。

替换前校验所有已绑定的角色和开局，不能使其不可选。全局字段始终检查兼容性，已有存档时还检查 session 和 run。受检查的域不能增删根字段、改变类型或收紧数值范围。说明、规则和兼容的范围调整在后续读取时生效。修改默认值或开局覆盖不会改写已保存的状态。若作品需要不兼容的改动，可另存为独立安装并创建新存档。

## 状态定义与开局

三种作用域共用字段定义。每个字段提供唯一的 `id`、`type`、`value`、非空 `description` 和可选 `rules`。支持 `string`、`number`、`boolean` 和 `json`，数值字段可以声明 `min` 和 `max`。

| `data.state` 下的域 | 首次赋值 | 存储位置 |
| --- | --- | --- |
| `global` | 安装世界卡 | `worlds.state`，同一安装共享 |
| `session` | 建档 | `world_sessions.state`，同一会话共享 |
| `run` | 通过 State API 显式写入已有轮次 | 目标轮次的 RunData，命名空间 `world`，键 `state` |

例如在作品 `data` 中定义两个字段，并在一个开局中只覆盖金币数。

```json
{
  "state": {
    "run": [
      {"id":"gold","type":"number","value":100,"min":0,"description":"金币"},
      {"id":"energy","type":"number","value":10,"description":"体力"}
    ]
  },
  "openings": [
    {"id":"poor","name":"贫穷开局","content":"你身无分文。","state":{"run":{"gold":0}}}
  ]
}
```

此开局的预览值为 `{"gold":0,"energy":10}`。`openings[].state.run` 以根字段 ID 为键，整项覆盖字段默认值，保留定义、规则与约束。JSON 对象和数组不做深合并。导入时检查每个开局，拒绝未知字段、嵌套路径、越界和类型错误。

轮次字段默认值和开局覆盖都保留在世界卡定义中。建档和正式叙事不会自动创建或复制世界状态快照。首次显式写入前，[世界模板变量](world-capabilities.md#按需读取状态)中的 `state.run` 为空对象。

## 状态读写

`POST /sessions/:id/world/state/query` 和 `POST /sessions/:id/world/state/update` 按存档定位当前世界，支持 global、session、run。无会话时，`/worlds/:id/state/query` 和 `/worlds/:id/state/update` 仅支持 global。查询按请求顺序返回，缺值与 JSON null 分开。global 与 session 逐项替换已有路径，每项单独提交。写入不改变会话排序，不等待生成结束。

成功且实际变化后发送 `state.changed`。global 通知绑定到该安装的所有会话，session 只通知当前会话。组件可通过 SDK 订阅。

`run` 的 target 可省略 `threadId`，HTTP 默认 `main`。查询省略 `runId` 时取当前线程最近保存的值，提供 `runId` 时取截至该轮的最近有效值。查询不会创建快照。范围内没有快照时，全量查询返回 `[]`，按路径查询只返回 `path`，不补入世界卡默认值或开局覆盖。

需要整份世界状态及其来源时，组件通过 `useSRStateAPI()`、服务端插件通过 `ctx.state` 调用下列方法。每次调用在一个事务中校验范围、读取和校验快照。

| 方法 | 读取范围 |
| --- | --- |
| `latestRunSnapshot()` 或 `latestRunSnapshot({ threadId })` | 可见范围内最后一份已保存的快照 |
| `previousRunSnapshot({ runId })` 或 `previousRunSnapshot({ runId, threadId })` | 严格早于指定轮次的最后一份已保存快照，排除该轮 |

两者都跳过没有快照的轮次。返回的 `RunSnapshot` 包含 `threadId`、实际保存快照的 `runId`、该记录的 `version` 和按根字段 ID 组织的完整 `values`。范围内没有快照时返回 `null`。指定轮次不存在、归属不符、超出读取窗口或选中的快照校验失败时返回错误。读取不写入数据，不发送状态变更通知。

例如第 8、10 轮保存了状态，第 9 轮未保存。第 10 轮结束后，`latestRunSnapshot()` 返回第 10 轮，`previousRunSnapshot({ runId: run10 })` 返回第 8 轮。即使重算时第 10 轮已被多次更新，后一调用仍排除第 10 轮。

写入必须指定 `runId`，并校验对应会话、线程和轮次下存在 entries。截至目标轮没有快照时，首次写入必须一次提供所有根字段。已有有效快照时，可更新其中的路径。每批在同一事务内校验并保存完整快照。目标轮尚无快照时，显式提交非空更新即使与前轮值相同也会保存一份。对已有快照重复提交相同值不会增加版本。变更按根字段通知当前会话，事件包含 `threadId` 和 `runId`。删除轮次时快照随之删除，旧轮次 ID 不能再写入。
