# 世界能力

World 由服务端直接接入。会话绑定、展示、UI 和推理各自按需读取。即使工作区没有安装任何插件，世界卡也能独立运行。

## 能力选择

`run` 和 `execute` 显式指定 `agentId`。调用准备层按预设的 `useWorld` 决定是否调用 `worldProvider`。开启时需要已绑定世界的会话，读取当前安装修订和目标 Thread 的历史窗口。关闭时跳过世界变量、关键词匹配和资料工具。原有历史、世界展示、组件和 SDK 仍然可用。模板读取必需的缺失变量仍会报错。

推理能力的身份为 `{providerType:"world",providerId:世界安装ID}`。同一次调用中，World 与预设 `plugins` 列出的已启用插件使用通用 Agent 的变量、动态上下文和工具机制。World 的动态上下文先执行，插件依预设顺序执行。正式受理前会复核安装是否发生变化。

## 模板变量

组件 `useSRWorld()`、服务端插件 `ctx.world` 和模板 `world` 共享世界卡定义。根字段为 `id`、`publication`、`name`、`presentation`、`tags`、`cover`、`characters`、`openings`、`lorebook`、`state`、`resources`、`ui`、`extensions`。缺省的 tags、lorebook、resources 读为空数组，其他可选字段保留缺省。保留所有角色、未启用条目、原始正文、定义约束和扩展数据。文件引用保持 URI。

`world.id` 是作品 ID。安装信息为 `world.worldId`、`world.revision` 和协议 `world.specVersion`。存档提供 `userCharacterId` 和 `openingId`。模板另可读 `world.user.id`、`world.user.name` 以及 `world.system.language`。

```ejs
玩家 <%- world.user.name %>
开局 <%- world.openingId %>
条目数量 <%- world.lorebook.length %>
默认金额 <%- world.state?.run?.find(x => x.id === 'gold')?.value %>
当前金额 <%- state.run.gold %>
```

直接读取定义保留作者原文，不执行字符串中的模板。内置叙事预设的原始角色和世界书指令筛选常驻条目，按顺序输出经渲染的正文。自定义指令直接访问 prompt 时得到原文。插件变量使用 `variables['作者/插件'].字段`，预设须显式声明对应插件。

## 按需读取状态

`state.global`、`state.session`、`state.run` 是只读的字段 ID 到实际值的映射。`world.state` 始终保留定义，包括默认值、说明和规则。只有模板显式输出的内容才进入模型请求。

run 按当前会话、目标 Thread 和历史窗口上界，向前读取最近一次实际保存的[世界状态](world.md#状态定义与开局)。摘要压缩不影响选择。模板不能指定 runId。没有实存值时返回空对象，不跨线程补值。最近一条快照损坏时准备失败。删除尾轮后下次查询只读取保留的轮次。

## 资料加载

世界书和角色共用 `load.mode`。停用的世界书条目不参与加载。角色 ID 和世界书条目 ID 在同一世界内不能重复。

| 模式 | 进入模型请求的条件 |
| --- | --- |
| `always` 或省略 | 常驻材料通过模板变量引用，由模板决定输出哪些内容 |
| `onMention` | 命中关键词且通过有效历史去重，正文经模板渲染 |
| `onDemand` | 模型从工具目录选择条目，调用后获得作者原文 |
| `never` | 内置预设不自动输出该条正文 |

### 关键词与历史去重

匹配范围包括本次原始输入和最近两轮可见对话。先检查 `excludeKeywords`，再按 `keywordLogic` 判断 `keywords`，默认 `any`，也支持 `all`。每组按 `load.order` 和声明顺序处理，先世界书再角色。

以当前世界安装的 ProviderRef 和 `lorebook:<id>` 或 `character:<id>` 为键，只查目标 Thread 有效范围内的动态注入记录。按需工具的结果不参与关键词判重。已提供、未命中、被排除的正文均不参与此次依赖分析。其他材料或指令仍然可以独立读取共享变量。摘要覆盖旧记录后允许再次命中。

非空正文通过通用动态上下文阶段提交，启用历史保留和去重。标题取世界书标题或角色名，缺少标题时使用材料 ID。说明以“、”连接配置的全部关键词。正文包含材料类别和名称，存入转义后的 `<material>` 块。正式受理时写入历史，临时执行不持久化。

### 按需读取工具

只有存在可读资料时才声明 `read_materials`。目录仅包含有正文、描述且允许按需读取的世界书和角色。按 `load.order` 稳定排序，同序先世界书再角色，各自保留声明次序。工具描述的 `available_materials` 只含 `id`、`name`、`description`、`kind`。

模型可用 `{"ids":["market","alice"]}` 一次读取多条。参数须为非空 ID 数组。结果按请求顺序返回，目录外 ID 标记为 `unavailable`。成功项保留作者原文，不执行 EJS 或姓名替换。参数校验、结果记录和模型续调复用通用工具循环。

每次调用默认查看当前模型可见的最近 5 条 `toolResult`。其他工具的结果也占用名额。工具只从当前世界的 `read_materials` 成功结果中读取 `ext_data.provider.data.items[].id`，跳过近期已返回的 ID，单次请求内相同 ID 只处理一次。更早、已删除或已压缩的结果不阻止再次加载。上一批工具结果参与下一次推理的判重，同一批并行调用共用调用前的历史。

该工具把实际返回的成功项按请求顺序放入 `data.items`。每项只含 `id`、`type`（`lorebook` 或 `character`）和 `title`。`text` 保留整次调用的完整结果，包括标题、分隔符和不可用提示。不可用项和跳过项不加入 `data.items`。全部跳过时返回 `{text:"",data:{items:[]}}`，保留调用配对，不增加面板计数。这个约定由世界工具和[上下文面板](stage.md)共同使用，通用工具执行和历史查询无需识别资料字段。

## 展示与组件

World 从当前安装的 `data.ui` 读取组件、插槽挂载项、消息规则和可选样式。UI 以世界安装 ID 定位来源，以安装修订识别版本。Host 按声明中的局部 ID 请求源码。组件文件和资源由服务端按真实安装定位。世界介绍页可在没有会话时加载。Host 通过 `GET /worlds/:id/ui/component-sources?id=Intro&expectedRevision=1` 提交局部组件 ID 和世界详情中的实际修订号。过期修订返回 409，需刷新世界详情后再加载。没有 UI 声明时仍能使用通用舞台。

[舞台](stage.md)合并世界与已启用插件的目录，在 Frame 中编译并挂载组件。相同局部 ID 通过来源区分，同一组件的不同挂载项可独立启停。业务展示数据通过 `useSRWorld()` 获取，详情见[世界与存档](world.md)和[作者指南](../authoring.md)。
