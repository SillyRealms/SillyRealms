# VN 插件技术方案

2026-12-30 · 待评审 · [演出协议](README.md) · [导演请求](prompt.md) · [产品取舍](questions.md) · [实施任务](tasks.md) · [验收](conformance.md)

**建议保留 XML v2 和播放器规则，重做插件接入。** 玩家在正文中打开演出，已有稿直接读，无稿时明确点击制作。首版用前端 `agent.complete` 把选定轮次的正文编排成一章。主线不必安装导演预设，玩家不开面板时没有额外业务读取或推理。希望关掉页面后仍提前制作时，再单独评审 [runCompleted 候选稿](#7-可选的后台制作)。

基线为 `SillyRealms@d04a5573`，包含 SDK 0.4.0、Frame 13 和 RunData 分页。插件协议 0.3、服务端插件 SDK 0.3.0、预设 1.1、世界卡 1.0 和剧本 v2 各自演进。工作区只有设计和样例，尚无 `plugins/vn/` 实现。以下是实施建议，未据此判定任何已发行宿主可用。

| 旧稿在当前代码上的问题 | 复核结果与设计影响 |
|---|---|
| 清单 0.1，单数 `agent` | [解析器](../../apps/server/src/platform/plugins/manifest.ts)报 `PLUGIN_SPEC_UNSUPPORTED`。只改版本仍报 `INVALID_REQUEST`。纯 UI 省略预设，带预设时用 [agents 数组](../../packages/contracts/src/plugin-manifest.ts) |
| 用请求参数点名 Skill、限制工具 | [临时请求](../../packages/contracts/src/agent-ui.ts)拒绝 `providers/skills/tools`。旧预设报 `PRESET_SPEC_UNSUPPORTED`。`disable-model-invocation: true` 的技能被[能力装配](../../apps/server/src/platform/session-runtime/bind.ts)过滤。首版把必需指令直接传给模型，本地终检 |
| 前端从 session 取得服务，按 source 字符串选图 | [SDK 根导出](../../packages/sr-sdk/src/index.ts)分为 17 个 Hook，旧导入可在组件编译时失败。用只读线程快照、独立轮次和资源服务，按安装身份取图 |
| 将完成通知视作完整正文和接演起点 | [最终请求捕获](../../apps/server/src/platform/session-runtime/analysis.ts)只取正常停止的最后一条助手回复。一次 Run 可以有多条含正文的助手消息。后台也没有读取全部消息和核验媒体的端口 |
| 按资源 version 判断存档是否有效 | [资源服务](../../apps/server/src/platform/assets/index.ts)返回视图修订或实例标识。重启也可能变化。缓存按当前修订隔离，恢复按来源、实际映射与内容核验 |

## 1. 玩家路径

- 在单一 `floating` 贡献中保留轻量入口。进入后可选「本轮演出」「回看」「静态作品」。保留平台阅读器和输入框，底部避让 `--sr-composer-inset`。宽屏的 `story.run.aside` 随轮次可见范围回收，不持有跨页播放器。首版不增加命令或设置页。
- 有稿时提供「继续阅读」「从头播放」「返回正文」。没有稿且来源有效时显示「制作本轮演出」，事先告知使用的模型配置、发送范围和额外费用。断档时改成需明确选择的「从本轮开始」。生成中允许取消，失败后仍能看正文。旧轮只读已有稿。
- 台词区域支持点击补全、再点翻页。记录、声音、自动阅读、减弱动效及退出独立操作。输入法合成、文本选择、按钮和输入框不触发翻页。键盘事件只在阅读区处理，Esc 退出，开合不强制抢焦点。结束时撤掉翻页热区，当前有效的尾轮可以显示供玩家自行选取的建议文字。
- 新轮受理后撤下旧轮建议并退出旧互动，静态阅读不因主线换轮自动翻页。关闭面板卸载内容子树，立即使旧任务失效。容器隐藏、组件卸载、正式主线运行是三件事，见[舞台生命周期](../../docs/runtime/stage.md)。

## 2. 包与调用边界

建议在独立项目 `plugins/vn/` 开发，使用 [SR CLI](../../docs/plugin-development.md) 校验和打包。清单如下，发行版本为占位建议。`minHostVersion` 检查应用版本，不能拿 SDK 版本填写。待可用宿主实测后再定。

```json
{
  "specVersion": "0.3",
  "id": "sillyrealms/vn",
  "version": "0.1.0",
  "name": "VN 演出",
  "ui": {
    "components": [{"id": "Novel", "path": "components/Novel.tsx"}],
    "slots": [{"id": "novel", "slot": "floating", "component": "Novel", "name": "VN 演出"}]
  }
}
```

组件只从 React、`@sillyrealms/sdk` 和允许的包内文件导入。按[编译器](../../packages/sr-ui-compiler/src/allowed.ts)与[包加载器](../../apps/server/src/platform/plugins/files.ts)使用相对默认导入，纯逻辑放在 `components/` 下的 JS 文件，索引使用 JSON 默认导入。不从平台源码、技能目录、任意 npm 包或其他插件导入播放器实现。

| 组件顶层入口 | VN 使用范围 |
|---|---|
| `useSRSession()` | 读 `sessionId、thread、runtimeConfig`。`thread.status` 包含等待受理和断连状态。`runtimeConfig.agentId` 可空，不能据此判断模型可用 |
| `useSRSessionEvents()` | 主动打开互动页后订阅平台事件，先订阅再查询，退出立即取消。没有全局「剧本已写入」通知 |
| `useSRRunAPI()` | 用 `query/get` 核实轮次与正文，`getData/setData` 绑定显式轮次。`queryData` 只按键找有记录的轮次。会话内不传 sessionId |
| `useSRWorld({optional:true})`、`useSRAssetAPI()` | 读取只读声明，按精确来源选文件。无世界时可读随包稿和纯文字演出 |
| `useSRAgentAPI()` | 只由玩家点击触发 `complete`，传取消信号。播放、翻页、恢复和事件处理不发起模型请求 |
| `useSRUIState()` | 本来源在当前 Frame 的静态书签和临时偏好，不承担跨会话存档 |

```mermaid
flowchart TD
  A[打开演出] --> B{选择来源}
  B -->|静态作品| C[核验作品索引和 XML]
  B -->|当前轮或回看| D[查询真实轮次和紧邻前驱]
  D --> E{是否有稿}
  E -->|有| F[核对正文来源和接演链]
  E -->|当前尾轮无稿且玩家确认| G[按指定正文调用 complete]
  E -->|历史缺稿或取消| R[返回正文]
  G --> H[校验完整 XML 并核验素材]
  H --> I[复核来源和首写条件]
  I --> J[按原 runId 创建并读回]
  J --> F
  F --> K[验证可重现的演出输入]
  C --> K
  K --> L[自然播放或静默恢复]
  L --> M[记录游标和核对建议资格]
  H -->|拒绝| R
  I -->|来源失效| R
  F -->|不可恢复| R
```

宿主适配层持有服务，导演只拿到过滤后的输入和请求函数，播放器只拿已校验的文档、起点、媒体引用与用户偏好。播放器发出本地进度和结束通知，没有读写世界、执行命令、提交输入或生成剧情的能力。

## 3. 来源与接演

### 静态作品

首个验证包在 `assets/stories/` 存放 XML，`components/catalog.json` 由插件构建过程固定作品 ID、URI 与内容摘要。读取前限制字节，按同一 Blob 验证内容后严格解码 UTF-8。普通静态章从空舞台开始。《试菜》接《尝汤》只在联调入口显式设置前驱。不按文件扩展名扫描全部资源，不接受剧本指定路径。

静态书签按作品 ID、文档摘要和绑定判定隔离，先用 `useSRUIState` 保存当前 Frame 内的位置。静态阅读不写 RunData。示例与测试输入随独立项目维护，运行时不依赖 `plan/`、技能目录或创作者的本机路径。

### 互动来源

依据[公开 SDK](../../packages/sr-sdk/src/types.ts)、[事件类型](../../packages/contracts/src/session-events.ts)、[分页顺序](../../apps/server/src/platform/threads/store/runs.ts)和[轮次投影](../../apps/server/src/platform/threads/history/presentation.ts)。

1. 仅在 `thread.id === "main"` 时提供本轮制作。用 `events.subscribe(["run.created","run.completed","run.stopped","run.deleted","storage.error"], listener)` 限定平台来源，再核对会话和线程。`runs.query({threadId:"main",limit:2}, {signal})` 从新到旧返回当前轮及前轮。仅 `thread.status === "idle"`、快照和分页的 `activeRunId` 均为 null、快照尾 ID 与首项一致、首项已完成且有可用正文时允许制作。未知状态、结果矛盾或查询失败时暂停，重连、重开、手动刷新均重读。
2. 取同轮 `messages` 中按原序出现的全部非空 `assistant/complete` 的 `content`，保留原文和消息分界。只把这些消息列为待编排正文，排除推理字段、工具详情、流式片段、正则替换结果、用户输入和草稿。含工具调用的说明文字是否全部属于叙事见 Q3。
3. 为异步任务固定 `sessionId、threadId、runId、tipEntryId、messageIds、正文摘要、前轮引用、素材绑定摘要` 和实例代次。摘要按固定字段顺序对 UTF-8 数据计算，消息按有序二元组 `[id,content]` 编码。页顶 `tipEntryId` 是发起时的尾部标记，只用于当前轮竞态检查，历史重读用该轮自己的 ID 和正文摘要。
4. 上一轮取同插件的 `vn.document`。按已保存判定从保存的前轮起点归并到文档末端，包含尾段，与玩家是否读完无关。继承背景、在场对象及排序、镜头、焦点策略、环境与持续声道。清除瞬时事件、阅读位置、默认说话人、等待和实例身份。开始新一轮时给继承对象分配新实例，保留逻辑引用。首条指令即使为 `scene` 仍先核对起点。
5. 真正没有前序的轮次可用空场。前轮存在但未生成、已停止、数据损坏或修订不符时不得搜索更早有稿的一轮。开场白也可能是 `completed` Run，不能仅凭状态识别玩家回合。默认停止依赖该起点的生成，显示原因并允许阅读正文。建议提供明确的新起点操作，待 Q2 确认。
6. 生成前、结果返回后、保存前后和展示建议前都核对目标。监听到主线变化立即使旧操作失效，按需重读。`run.deleted` 取 `deletedRunId`，不能当作 `runId`。观察到配置变更时复核模型和世界绑定，拒绝把旧结果转给新目标。其他线程不影响本次播放。事件丢失由查询弥补，重连不重发模型。
7. 历史列表按 `runs.query` 的 `nextCursor` 续页，跨页保留最后一轮等待下一项确认相邻。按需用 `runs.get({threadId,runId})` 复核详情。`runs.queryData({threadId,key:"vn.document",limit:2})` 返回整行 XML，跳过缺稿轮。举例来说，A 有稿、B 缺稿、C 有稿，轮次查询返回 C、B，剧本分页却返回 C、A。C 不能继承 A。首版从真实轮次选中后按键读稿。

**正文范围。** [前端直接补全](../../apps/server/src/platform/session-runtime/invoke.ts)只接收明确构造的消息，详见[请求](prompt.md)。即使有多条助手消息，也只发本轮筛选出的内容。快照中没有可用模型时禁用制作，已存稿、回看、静态阅读不受影响。模型可能改写措辞，旁边保留查看原文入口。

## 4. 保存与并发

同一插件以 `runs.getData({threadId,runId,key})` 和 `runs.setData({threadId,runId,key,value,version})` 访问[单行版本存储](../../apps/server/src/platform/threads/store/run-data.ts)。每轮仅发布一份有效稿，首版格式 `schemaVersion: 1`。无独立会话索引、跨档管理、世界 State 写入或全局“最近末态”。

| 键 | 数据与写入时机 | 读取与失效 |
|---|---|---|
| `vn.document` | `schemaVersion、documentId、source、origin、bindings、decisions、xml`。完整校验、素材判定和来源复核之后，一次 `version:0` 创建。拒绝稿、提交前已取消的任务和流式片段不写入 | XML 只保存一次，原叙事仍从 Run 读取。校验格式和来源后方可播放。未知新格式只报错，不覆盖 |
| `vn.cursor` | `schemaVersion、documentId、decisionId` 加 [游标](README.md#游标)。在进入页或段、结束和主动退出时合并最新位置，按已读版本更新 | 不含 XML、人物图或音轨。缺游标可从有效起点打开，失配游标提示失效并保留原值。多窗口冲突停止写旧位置 |
| `vn.invalid`（Q4 提案） | 本轮确认影响 S 的持久媒体失败时，以 `version:0` 写入 `documentId、decisionId、首个失败节点、原因`。只标记旧判定失效，不覆写剧本 | 打开与接演时校验，已有同一标记视为失效。保存未知先读回，无法核实停止依赖操作。此标记不能代替重建新判定 |
| 实例内缓存 | 编译产物、验证过的前轮末态、稀疏快照、有限数量的媒体引用 | 按文档、绑定、判定、起点和引擎规则修订隔离。退出可丢弃，失配时撤销派生结果 |

- `documentId` 由创建方为本次候选稿生成，丢失响应时以同一 ID 核对。`source` 确定目标轮、消息 ID 与正文摘要。`origin.kind` 区分真实首轮 `first`、主动断档起步 `explicitEmpty` 和接演 `previous`。接演保存紧邻前轮的 `runId、documentId、decisionId、终态摘要` 和规范化起点 S。对象顺序可重建，不含旧实例引用。`bindings` 记录归属、逻辑 ID 与内容摘要。`decisions` 保存影响 S 的失败项及其源节点、原因和判定 ID。正文、解码后的整棵树、永久 URL 均不复制。
- **冷读**从目标逐轮向明确起点核对真实 Run 次序、正文摘要、文档身份、前驱末态和已用绑定。检查 `vn.invalid`，遇到缺件、循环、跨档或错轮即停。逐页取证，按来源和摘要去重媒体，释放已验过的旧稿。前驱只需从保存的自身起点静默归并，禁止重放历史动画。直接前驱快照方便本轮独立编译，不能证明祖先仍有效。严格冷读成本随链长线性增长，普通翻页不再读历史。长链费用在 I12 单列。
- **分页边界**如需批量核对，前端 `queryData` 按键倒序，默认 32、上限 100，使用 `nextCursor`。首批可固定轮次上界，旧键的值仍可变。删边界轮或服务重启可能使游标失效，应从新的首屏重新核对。稀疏键可能扫描很多轮，单轮判定优先 `getData`。后台脚本的 `ctx.runData.page` 使用独立历史窗口和 `cursor`，不能混用。[分页实现](../../apps/server/src/platform/threads/run-data-page.ts)
- 两个标签页可能各自发出模型请求。首次写只接受一个成功结果。冲突时读回已存稿，不能用新版本盲目重试。响应丢失时先核对同一键的文档 ID、来源和摘要，无法确认则显示「保存结果待核对」。游标另行串行提交，一次只发一笔，退出不保证最后一笔已落盘。未收到回执时按最后可验证进度恢复。
- 单行版本条件无法原子验证整个 Thread 的尾位置或前轮行。提交前后发生新一轮时，写入可能已落在原 Run。只允许它留在旧轮，不能改写新轮或使旧建议再次生效。模型请求的撤销同样不能保证免计费。若要求全局只调用一次或旧轮绝对零迟到写，需先处理 Q4。
- **删除与退出**按[外键](../../apps/server/src/platform/threads/store/schema.ts)随原轮级联清理。重新生成使用新 ID，同文也不沿用旧稿。普通停用、卸载及“卸载并删除数据”都不能当作清空历史 RunData。清空 PluginData 与删除历史是不同操作。Settings 的 `useSRRunAPI({sessionId})` 只读本插件的 `getData/queryData`，不能代替会话来源核验或执行清理。

## 5. 素材、校验和播放

### 5.1 从声明到逻辑 ID

以[世界定义](../../packages/contracts/src/world.ts)、[资源契约](../../packages/contracts/src/assets.ts)、[宿主解析](../../apps/web/src/host/client/assets.ts)和[文件选择](../../apps/server/src/platform/assets/index.ts)为准。只索引当前需要的来源。

| 输入 | VN 的处理 |
|---|---|
| `world.characters`、`world.resources` | 声明包含 `prompt`，只选角色名、资源组、归属、姿态、逻辑 ID 和文件引用。世界 `id` 是作品 ID，`worldId` 是安装 ID，二者不能互换 |
| `await assets.get()` | 返回 `{providerType,providerId,version}[]`。世界按 `world.worldId` 匹配，当前版本对应 `String(world.revision)`。插件按完整 ID 匹配，版本是实例修订 |
| `await assets.get({providerType,providerId,uri})` | 查询精确来源，返回 Asset 或 null。只传身份二元组和 URI，不把 sources 中的 version 透传给严格请求。跨来源只查包文件 |
| `await assets.read(asset)` | 读取选中的文件。`read(uri,ref)` 会重新定位，无法替代先选后读 |
| `await assets.get({providerType,providerId,cursor})` | 枚举包文件，按 `nextCursor` 续页。只用来查包内容与诊断，不扫描世界全包找立绘 |

**同源同名特例。** 当前 `locate` 以 `sameProvider(source,caller)` 决定是否优先找上传。即使显式传自身 ID，精确查询也可能得到自身上传的同名文件。包列表取得的 Asset 用 `read(asset)` 能保留包文件选择。首版不上传，随包索引为每份自带文件固定 SHA-256，字节不符拒用，防止旧上传遮蔽。世界资源对 VN 属跨来源，不受自身上传影响。

**建议的作者约定**　VN 只解释下表，世界引擎、世界卡 schema 与平台保持原样。内置映射可由插件内的显式作品表扩充。没有世界时仍可用随包角色表、素材和纯文本。世界来源必须能与当前 WorldView 对上，不能借用另一世界的同名资源。

| 声明或配置 | 逻辑键 | 示例或约束 |
|---|---|---|
| `characters[]` | `character(id)` | 姓名只展示，不反查同名角色。头像不自动替代立绘 |
| 组 `人物立绘` 或 `sprite` | `sprite(characterId, metadata.pose)` | 对 `characterIds` 去重后逐个匹配当前角色。`metadata.label` 可作简短说明。无有效角色或姿态时跳过并报告 |
| 组 `场景背景` 或 `background` | `background(item.id)` | 直接使用 `kitchen-prep` 等原 ID |
| 组 `image`、`sound`、`music` | 对应类别加 `item.id` | 按剧本类型分开查找。其他资源即使关联角色也不自动转成立绘 |
| 明确的作品表 | 逻辑键 → 来源与完整 URI，或世界声明的组与原条目 ID | 支持其他作者命名。自带道具、声音和已启用素材插件只读表中列出的包内文件。表由插件打包时登记，导演无权创建或更改 |

小饭馆条目经裁剪后用于绑定的字段如下。

```json
{
  "id": "li-yuer:counting",
  "characterIds": ["li-yuer"],
  "metadata": {"pose": "counting", "label": "算账"},
  "asset": "sr-asset://assets/sprites/li-yuer/counting.webp"
}
```

它在 `人物立绘` 组中产生 `sprite(li-yuer,counting)`。即使原 ID 和文件名都改成无意义编号，绑定算法仍成立。原 ID 整体保留用于诊断。多人关联表示同一素材可用于多个明确列出的角色，不会自动显示任何人。**在场由起点 S 与 show、hide、scene 等指令归并得到**。资源目录、对话提及与说话人都不能补登场。

首期显式配置放在 `components/catalog.json`，与 XML 分开，示例摘要取本目录中的原始文件。下面是本地联调索引的示意片段，`stories` 从本包读取，`bindings` 只补充作者未用上述组名表达的明确关系。两稿联调的默认映射无需逐张列出图片。

```json
{
  "stories": [
    {"id": "taste", "uri": "sr-asset://assets/stories/next-turn.xml", "sha256": "a82c23d0477ff35016c1704d4083ebc4064b6e5ce9cf8dd01a1507e5aa6962ec"},
    {"id": "taste-soup", "uri": "sr-asset://assets/stories/continuation.xml", "sha256": "46c538bc048ff2254612913b35ee1b2d1dfb573502de2d28d3d9b8f1d380b648"}
  ],
  "bindings": []
}
```

可选映射条目用 `{storyId,kind,id,characterId?,providerType,providerId,uri,sha256?}` 指定本插件或已启用插件的包内文件，或用 `{storyId,kind,id,characterId?,group,itemId}` 精确引用世界声明。两种形式互斥，立绘须指定角色并核对归属。世界条目的显式映射仍要满足角色关联，不能跨角色借图。按作品表显式指定的键只使用该绑定，失败不回落。其他键用上表的组约定。类别、角色和逻辑 ID 分字段精确匹配，重复的同一绑定合并，不同来源或文件争用一个键时报歧义并停用该键，禁止依赖遍历顺序。只收合法的 `sr-asset://assets/…` 包内 URI。忽略未识别的组与扩展字段，模型返回的路径、URL 或新来源没有授权效力。

### 5.2 定位、读取与恢复

```ts
import {useSRWorld, useSRAssetAPI, type ProviderRef} from '@sillyrealms/sdk'

export default function useBoundAssets() {
  const world = useSRWorld({optional:true})
  const assets = useSRAssetAPI()
  const worldRef = world && {providerType:'world' as const, providerId:world.worldId}

  async function readBound(provider: ProviderRef, uri: string, byteLimit: number) {
    const {providerType, providerId} = provider
    const asset = await assets.get({providerType, providerId, uri})
    if (!asset) throw Error('ASSET_NOT_FOUND')
    if (asset.providerType !== providerType || asset.providerId !== providerId ||
        asset.uri !== uri) throw Error('BINDING_STALE')
    if (asset.size > byteLimit) throw Error('ASSET_TOO_LARGE')
    const blob = await assets.read(asset)
    if (blob.size !== asset.size) throw Error('BINDING_STALE')
    return blob
  }
  return {worldRef, readBound}
}
```

1. **目录阶段**只读需要的声明与来源，导演只看到逻辑候选。候选不保证文件存在。按 XML 实际引用和继承的目标去重、限并发准备，避免为一次阅读加载全部素材。静态 XML 限 256 KiB。整文件读取受[宿主上限](../../apps/server/src/api/routes/assets.ts)约束，VN 另设字节、解码后像素、音频时长和缓存预算。文件类型与能否解码由实际消费者判断。
2. **可直接显示**的预览等使用 `asset.url`。它随调用实例和目标文件变化，不能写入剧本、模型请求或存档。对决定持续状态 S 的媒体，要从同一个 Blob 计算 SHA-256 并解码，用临时对象 URL 展示或直接解码音频。避免拿 URL 另发一次读取。浏览器和 WebView 需验证摘要能力，无法校验时不宣称可恢复。瞬时 P 缺失只跳过该效果。
3. **分开保存来源和运行时修订。** 持久绑定只记录用到的角色和素材、逻辑键、ProviderRef、声明中有语义的字段、URI、大小、媒体类型和字节摘要。规范化后计算绑定摘要，失败判定单独存。世界安装 ID 不变才有资格重验。`world.publication.release.version` 用于展示。当前[世界修订](../../apps/server/src/main/compose.ts)和[插件实例](../../apps/server/src/platform/plugins/index.ts)用于作废本次缓存，重启、重新启用或同版本覆盖后必须重新定位。不要以版本字符串单独作出恢复或永久作废决定。
4. **重验**仅在同一身份、映射、已用字节和规则等价时恢复。签名 URL 过期或 `ASSET_REVISION_CONFLICT` 时，丢弃旧引用，刷新来源后至多重新核验一次。同版换图或改归属时阻止依赖操作。无关文件变化不改变演出。来源被停用、网络中断、设备拒播、解码条件不确定时允许稍后重验，不能据此永久否定已存稿。首次判定跳过的项不因后来有图自动加入。多文件没有原子快照。
5. **关闭与替换**时撤销实例代次、停止发新读取。SDK 资源操作跟随组件生命周期，没有单次调用的公开 signal。收起但未卸载时也要丢弃迟到结果，释放解码对象、对象 URL 和音轨。世界或插件替换、恢复面板和提交前复核相关来源。遇到未授权或来源停用不回落到其他包。

### 5.3 从校验到播放

1. 用一个纯 JS 核心承载有界 XML 解析、源位置、文法、16 个短名和按起点的模拟。限制在解析时生效。禁用主动内容与外部引用，不能先构造无界 DOM。字素分割、渲染、音频解码与时钟只属于播放器。首版不维护第二份 QuickJS 校验器。
2. 完整文档通过后，仅预检实际引用且影响目标的素材。失败按[容错规则](README.md#6-容错与限额)重算依赖并固定判定。运行中确认影响 S 的持久失败时取消受影响的动作、冻结旧接演资格，当前实例按新判定重算，旧快照作废。未解决持久判定变更前不得用旧结果恢复或接演，见 Q4、Q5。
3. 以逻辑目标 S 驱动表现层。事件 P 和计时器只属于当前访问。自然播放、补全和恢复共享同一状态归并器。后台冻结，返回无追赶。释放顺序为作废代次、取消请求与时钟、结算句柄、停止并释放音轨、撤销监听与缓存引用。演出错误合并到本轮详情，显示诊断位置与可操作的退出路径。

## 6. 输入、观测与退出

- 显示建议前重新检查当前尾轮与 `ended`。拒绝可能解析为命令的斜线前缀，文本仅供选取。`useSRComposer().setDraft` 直接替换草稿，`offerPrediction` 会占用共享预测位，两者都没有来源轮条件。首版不调用它们，不走 `agent.run`。跨轮受理保障另见 [Q1](questions.md)。
- 只记阶段、错误码、耗时、请求次数、用量、读取字节和未释放句柄数。受控环境可用[平台观测](../../docs/runtime/trace.md)检查载荷。插件日志和公开事件不含全文、推理内容、凭证或可用 URL。
- 停用贡献或关闭面板，先使代次失效，再释放订阅、请求、时钟、动画和音轨。服务端已提交的结果需按原目标读回。回退只需关掉插件，保留正文和原始档案。未知存档版本只读提示，不自动重写。

## 7. 可选的后台制作

**仅在需要关页预生成并接受额外费用后考虑。** 前端 `run.completed` 在[正式结算](../../apps/server/src/platform/session-runtime/run.ts)后发布，不能证明后台已完成。13 个[服务端 Hook](../../packages/contracts/src/hooks.ts)与前端事件独立，按[已登记实例](../../apps/server/src/platform/plugin-runtime/instances.ts)订阅，不靠是否将插件加入主线预设授权自动付费。

| 入口 | 真实时机和限制 | VN 选择 |
|---|---|---|
| `userPromptSubmitted`、`runAccepted`、`messageCommitted`、六个步骤 Hook、`runInterruptRequested` | 可能尚未受理、尚在执行或有多条消息。带会话的 `execute` 只触发步骤类 Hook，直接 `complete` 不触发 | 不收集消息碎片，不把临时执行当作新轮 |
| `runSettled` | 包含 completed 和 stopped，提供终态、用量与边界，没有追加模型入口 | 不用于生成，也不依赖它先写一行供其他回调读取 |
| `runCompleted` | 正式成功轮才可能触发，开局、停止、恢复无补发。每个实例每轮一次追加机会，整个回调 60 秒，同一登记实例最多 16 个在途完成任务，满额可丢弃 | 仅适合可缺失的候选稿。不能保证必达、紧邻前驱或定时完成 |
| `runDeleted` | 可用 PluginData 和只读 State，无 RunData、发事件或推理端口。删整个对话不会逐轮通知 | 本设计数据随轮级联，无需额外订阅 |

### 两种触发方式

**只声明完成 Hook，制作独立候选。** 清单加入 `runtime: {entry:"quickjs",path:"runtime/main.js",hooks:["runCompleted"]}`。`ctx.world` 可读完整绑定，`ctx.runData.get({key})` 读取原轮，`page` 的上界是受理前历史。完成回调没有 `history`、媒体读取和上一轮 ID。只有明确接受独立空场制作时才值得调用。不能默认给每轮生成一份无法接演的稿。

**主线预设明确参与，提前记录前驱。** 若目标是自动连续演出，优先验证下面这条现有 API 路径。清单另声明 `runtime.dynamicContext: true`，主线预设的 `plugins` 加入本插件。增加对主线预设的依赖和受理前读取成本，故不作为手动制作的前置条件。

1. 在正式 main 的 `dynamicContext` 中先核对会话授权，跳过 `execute`。调用 `ctx.history.recent(1)` 取受理前最后一轮可见消息的 runId，再用 `ctx.history.run(id)` 核对状态。无可见消息时，只有 `scope.target.throughEntryId === null` 才能认定没有前序。其他无法判定的情况不做付费请求。[历史接口](../../packages/sr-plugin-sdk/src/runtime.ts) · [实际窗口](../../apps/server/src/platform/threads/history/window.ts)
2. 只按该 ID 读取 `ctx.runData.get({runId:id,key:"vn.document"})`。前轮缺稿、尚在生成、已停止或已标记失效时不跨过它取更早一轮。满足条件时用 `ctx.runData.set({key:"vn.origin",version:0,value})` 暂存前驱身份、文档及判定 ID、授权行 ID 和版本，明确区分首轮。返回合法空数组，不向模型追加内容。只有贡献被接纳且主线成功受理才有这条记录。[上下文接纳](../../apps/server/src/platform/agent/context/prepare.ts) · [受理事务](../../apps/server/src/platform/threads/record.ts)
3. `runCompleted` 独立订阅，不能假定该预设选中了 VN。此模式下没有同轮 `vn.origin` 就退出，不回退到空场。按原轮标记复核前驱，用与播放器同源的纯逻辑从已存文档、起点和判定求前驱末态，失败即停。不能读取文件核验字节，也无法确认本轮是否有早期助手正文。没有前端确认的稿不能作为后续权威起点。此方案能提前准备下一轮候选，不能保证连续多轮无人值守发布。

### 共用的费用与交付规则

1. 默认关。通过会话组件把授权写到 `pluginData`，按 sessionId 和 main 隔离，区分独立制作和按预设接演。隐藏 UI 不等于撤销授权，停用或替换后旧任务也可能继续。追加前确认授权行身份与版本、正文非空、原轮无已发布稿或候选，关闭授权后不再启动新调用。
2. `ctx.agent.complete({instruction})` 复用原模型、最后一次叙事输入、工具声明和最终回复，多加一个 user 指令。不能任选模型或剥离历史，不能执行工具，失败也占用机会。返回后复核取消信号、授权版本、原轮与前驱，以 `ctx.runData.set({key:"vn.candidate",version:0,value})` 只写候选。候选保留格式版本、原轮 ID、最终助手文本的内容摘要、起点引用、授权版本和有界 XML，禁止后台写 `vn.document`、`vn.cursor` 或世界 State。[调用限制](../../apps/server/src/platform/session-runtime/analysis.ts) · [调度](../../apps/server/src/platform/session-runtime/run-completed.ts) · [脚本端口](../../apps/server/src/platform/plugin-runtime/ports.ts)
3. 写后允许 `ctx.events.emit({event:"vn.candidate.ready",data:{version}})`。前端按本插件 ProviderRef 精确订阅，校验宿主附带的目标后读回。未收到通知时重开仍查 RunData，不能由通知重发模型。公开事件不携带正文或 XML。
4. 仅当本轮只有一条非空完整助手正文且摘要匹配、起点与授权仍有效、玩家确认时，才进入前端全篇校验、媒体重验和原轮首写。多段、失效、迟到或冲突一律不得自动发布。手动稿优先，已有稿忽略候选。并发仍可能付费两次。若要求跨键原子提交、全局单次收费或无需前端的连续发布，应带上上述具体缺口另评宿主契约。
