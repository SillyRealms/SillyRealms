# 统一 useSRAssets() 的获取、读取与写入

待评审，尚未实施。基于当前工作区的世界卡版本目录实现。[任务与计划文件树](tasks.md)

## 1. 本期决定

会话中的世界卡组件和插件组件共用 `useSRAssets()`。**先选来源，再取文件，需要内容时才读。写入始终归调用方。** 例如世界卡组件可以发现已启用插件提供的调色表，插件可以读取当前世界的地图，两个插件也可以复用同一份随包素材。文件的解释和业务逻辑留给作者。

公开方法只有 `get`、`read`、`write`。不增加 Hook、文件类型专用方法、复制、删除、管理界面、共享库、跨世界搜索、目录监听或后端脚本 API。资源声明沿用世界卡的 `data.resources`，文件访问以本方案为准。

| 评审项 | 判断 | 影响 |
| --- | --- | --- |
| 数据库 | 不涉及 | 读取现有安装、修订号和启停状态。无新表、列、资源索引持久化或历史数据回填 |
| 架构 | 涉及 | 增加会话资源访问规则，复用世界库、插件和文件模块。组合根只接线 |
| 接口 | 涉及 | SDK 增加两个方法，沿用原写入，扩展 Frame 协议和 Host 绑定请求 |
| 依赖 | 涉及 | 登记内部契约和模块依赖，不引入第三方依赖 |
| 安全 | 涉及 | 限制来源和路径，包文件与上传分开，读前读后核对实例，控制响应大小 |
| 兼容策略 | 涉及 | 保留写入签名、相对 URI、现有 URL、世界声明、安装格式和媒体行为。Host 和 Frame 同步升级 |

## 2. 作者怎么用

以下为拟议公开类型。`get()` 查看当前有哪些来源，`get({source})` 获取一个来源的随包资源。两种调用用参数区分，避免每次打开会话就遍历所有插件文件。

```ts
type PluginId = `${string}/${string}`
type Source = 'world' | PluginId
type AssetSources = {
  world: { id: string, version: string } | null
  plugins: readonly { id: PluginId, version: string }[]
}

type AssetRef = Readonly<{
  source: Source
  ownerId: string
  revision: string
  path: string
  mimeType: string
  size: number
}>

type AssetPage = {
  items: readonly AssetRef[]
  nextCursor: string | null
}

interface SRAssets {
  get(): Promise<AssetSources>
  get(query: { source: Source, path?: string, cursor?: string }): Promise<AssetPage>
  read(resource: AssetRef | string): Promise<Blob>
  write(path: string, file: Blob): Promise<string>
}
```

`source` 使用固定字符串 `world` 或完整插件 ID，二者语法不重叠。API 不接受任意世界安装 ID。`ownerId` 在世界引用中记录实际安装 ID，避免切换世界时误读同名文件。插件引用中它必须等于插件 ID。`revision` 是宿主生成的不透明标识，版本号只用于展示。引用无需作者自行构造。

```ts
// 组件顶层，后续异步函数可由按钮或 effect 调用
const assets = useSRAssets()

async function loadPalette() {
  const { plugins } = await assets.get()
  const provider = plugins.find(p => p.id === 'example/palette')
  if (!provider) return null
  const { items } = await assets.get({
    source: provider.id, path: 'assets/palette.json'
  })
  if (!items[0]) return null
  const file = await assets.read(items[0])
  return JSON.parse(await file.text())  // 使用前按双方约定校验结构
}

async function loadWorldMap() {
  const { items } = await assets.get({ source: 'world', path: 'assets/map.png' })
  return items[0] ? assets.read(items[0]) : null
}

async function saveSelection(id: string) {
  const file = new Blob([JSON.stringify({ id })], { type: 'application/json' })
  const uri = await assets.write('assets/user/selection.json', file)
  return JSON.parse(await (await assets.read(uri)).text())
}
```

- 已知来源可直接按路径查询，无需先取来源清单。省略路径得到该来源的文件页，按规范化包路径确定性排序，每页最多 100 项，继续时传同一来源和 `nextCursor`。精确查询返回 0 或 1 项，禁止同时给路径和游标。没有素材的活动插件仍出现在来源清单。
- `path` 接受 `assets/…` 或 `sr-asset://assets/…`，返回统一的包相对路径。世界卡作者已在 `data.resources` 中标注的资源，可以从 `useSRWorld().resources` 按业务 ID 或分组选择，把本地条目的 `asset` 直接作为查询路径。已有远程地址继续走原展示逻辑，服务端不下载 URL。
- `read(ref)` 获取指定包内的原始文件。`read(string)` 仅按调用方解析本地路径或 URI，可直接读取自己写入的文件、自己的生成图片和语音结果。跨来源必须传整个引用，传 `ref.path` 会按调用方读取。
- 所有内容返回原生 Blob。文本用 `file.text()`，JSON 由作者解析，二进制用 `file.arrayBuffer()`。跨来源展示可对 Blob 使用 `URL.createObjectURL`，按组件生命周期在替换、卸载时撤销，忽略已取消请求。现有 `useSRAssetUrl(uri, 'world')` 和本来源 URL 继续用于原来的直接展示和媒体分段加载。无需为每种格式加方法。
- `write` 继续返回 `sr-asset://assets/…`，同路径按既有规则替换。只接收路径与 Blob，没有目标插件、世界或版本参数。写完用返回值读回，无需再次查询随包目录。

## 3. 来源和文件边界

| 对象 | get 可见 | read | write |
| --- | --- | --- | --- |
| 当前会话绑定的世界卡 | 当前安装及其随包素材 | 引用读取包文件 | 仅世界组件可写自己的 uploads |
| 启用并成功加载的插件 | 按现有展示顺序列出，可指定单个插件查素材 | 引用读取包文件 | 仅该插件可写自己的 uploads |
| 调用方已有上传、生成结果 | 不枚举 | 按自己的字符串路径读取 | 沿用现有格式与覆盖规则 |
| 其他来源的上传、其他世界、历史版本、停用或加载失败的插件 | 不可见 | 新接口拒绝 | 拒绝 |

**启用判定。** [插件管理](../../apps/server/src/platform/plugins/index.ts)按安装状态建立活动实例，[普通插件来源](../../apps/server/src/platform/plugin-runtime/provider.ts)当前对会话可用。现有实现没有单独的逐世界插件启用表。本期按全局已启用、已成功激活且目标会话可用判定，包括只有设置或运行时、没有挂载 UI 的插件。预设选用哪个工具、玩家关闭哪个插槽、组件是否可见均不影响素材。原生世界引擎按当前绑定投影为 world 一次，排除重复插件项。无世界的合法会话返回 `world: null`，仍可查询插件。插件设置页、独立世界介绍页无会话绑定，沿用限制。

**随包目录。** 建议把两种包的 `assets/` 作为可发现的素材目录。只收录普通文件，含嵌套目录，排除平台保留的 `worldNpmAsset` 构建产物。目录外图标、manifest、world.json、components、runtime、agents、skills、私有数据及上传目录一律不进入。资源永远按字节交付，不执行、导入或注入 HTML。禁止越界、符号链接、歧义路径。统一复用现有包路径及对应包的规范化规则。

**资源声明与描述（已确定）。** 沿用[世界卡现有声明和校验](../../apps/server/src/world/content/validation.ts)。`data.resources` 按 `type` 分组，分组包含 `items`。内置分组的 `prompt` 可选，自定义分组必填。每个条目保留 `id`、`asset` 和必填的 `prompt`。分组类型、条目 ID 的唯一性及媒体类型限制保持不变。示例为 `data.resources` 的值。

```json
[
  {
    "type": "portraits",
    "prompt": "角色在不同情绪下的立绘",
    "items": [
      {
        "id": "aliceHappy",
        "asset": "sr-asset://assets/alice/happy.png",
        "prompt": "爱丽丝微笑时使用"
      }
    ]
  }
]
```

`useSRWorld().resources` 继续提供已有分组视图。组件可根据条目的 `asset` 查询文件，`AssetRef` 只描述文件的定位和读取信息。未声明的随包 JSON、文本等文件仍可按路径读取，查询和写入均不会自动创建或改写资源声明。[插件清单](../../apps/server/src/platform/plugins/manifest.ts)保持原状，不新增另一套资源描述格式。

**可见性变化。** 旧 [GET/HEAD](../../apps/server/src/api/routes/media.ts) 允许按已知地址取文件，新增目录会让同会话扩展能发现以前不知道文件名的素材。发布前应明确告知作者此目录适合放可共享内容。新接口限制的是 SDK 目录与读取，不承诺封闭旧 URL 或撤回已经交付的字节。若要求只有作者显式声明的文件才可发现，需先改定公开范围，旧插件将无法直接提供目录。本方案推荐沿用现有素材目录。

**上传与包文件。** [当前文件服务](../../apps/server/src/infra/files/assets.ts)按来源类型和 ID 将写入保存在 `uploads/<kind>/<base64url(ownerId)>/assets/…`，同来源跨会话、跨版本沿用。字符串读与原 URL 保持上传优先、包文件其次。引用读只打开安装包，避免其他来源把同名玩家上传误当随包素材。写入不改安装目录、数据库声明或世界导出结果。需要逐存档隔离的作者自行安排子路径，不能把路径当作访问控制。

## 4. 实现路径

```mermaid
flowchart LR
  C[世界或插件会话组件] --> S[useSRAssets]
  S --> H[Frame 与 Host]
  H --> B[会话访问和组件绑定检查]
  B -->|get 或 read 引用| A[会话资源服务]
  A --> W[世界库当前安装]
  A --> P[插件活动实例]
  B -->|read 字符串或 write| F[现有来源文件服务]
  F --> U[本来源 uploads]
  F -->|读取未命中| I[本来源包文件]
```

1. **契约和桥。** 复用 [SDK 服务](../../packages/sr-sdk/src/services.ts) 和 [Host 分派](../../apps/web/src/host/client/sdk.ts)。Frame 只新增 `assets.get`、`assets.read`，保留 `assets.write`。协议从当前 7 协调递增，沿用不匹配拒绝和重载。所有 `assets.*` 必须有会话与组件绑定。Frame 不接收绑定令牌或本机路径。
2. **内部路由。** 新增 `POST /api/v1/sessions/:id/assets/get` 和 `POST /api/v1/sessions/:id/assets/read`。get 请求体为 `{}` 或严格查询对象，返回标准 JSON 信封。read 请求体为 `{resource}`，成功返回二进制、实际 Content-Type、Content-Length 和 no-store，失败返回既有错误信封。Host 用现有 `client.request`，先检查 HTTP 状态，再用 `response.blob()` 通过 MessagePort 结构化克隆给 Frame。JSON 文件也按 Blob 传递。写入继续用原有 POST 路由。
3. **绑定与职责。** 路由通过 `bindings.read(c, sid)`、`access.check` 取得调用者，服务端严格校验参数。组合根注入当前目标、世界库和活动插件的窄接口。平台资源服务处理来源选择、分页和失效。世界库负责按数据库指向定位版本，插件模块负责活动判定和包定位。文件层只处理路径、文件和字节，Agent、模型及世界提示词不接入资源目录。
4. **按需获取。** 来源清单仅提取安装 ID、版本和活动插件概要。精确查询走目标包的安全定位和 stat，不扫全包。目录查询才遍历该包的 assets，按安装标识缓存有上限的只读元数据，按需淘汰和重建。禁止扫描其他版本、遍历数据根、读取文件正文或加载完整会话历史。游标绑定来源、修订和排序位置，输入严格校验，不能用来指定文件系统路径。目标变化后重新从首屏查询。
5. **一致性。** 世界取数据库当前安装的 ID、创建标识、版本和 revision，不比较版本大小。插件取活动实例标识，停用再启用也会变化。服务端对每次查询和引用读都校验当前世界或插件，引用只用于定位和校验新旧，不能授权。读取前及异步读取完成后重新检查调用绑定和目标，检测到变化就丢弃结果。世界覆盖、降级、插件同版重装均不得静默读到另一个版本。组件释放时沿用现有 AbortSignal。不要按每个资源建立订阅。
6. **读写开销。** 整文件读建议上限 100,000,000 字节，与现有上传总上限一致。以真实打开文件的大小为准，读取过程中也限量，超限不返部分内容。复用有界的字节读取逻辑，不提高现有模型输入限制。写入复用临时文件、内容校验和发布前绑定复查，保留现有 UTF-8、JSON 和媒体校验及各自大小限制。统一调用方式不代表开放任意格式写入。禁止 Base64 装入会话快照或 JSON。

## 5. 兼容、错误与恢复

- 不改世界卡或插件清单，不新增包根目录、原件服务和版本选择。世界卡只读 `worlds/<安装ID>/<数据库当前version>/assets/`，版本目录保留策略见[版本目录方案](../world-version-directories/design.md)。同一版本覆盖后旧引用失效，低版本最后安装时只发现低版本。插件安装布局保持原状。
- `useSRWorld().resources` 保留业务分组，`useSRAssetUrl` 保留字符串展示语义，`useSRCapabilities()` 的图片和 TTS 返回值保持不变。例如 `await assets.read(ttsResult.result.audio)` 可以直接消费自身结果。模型参考输入仍按调用者现有 URI 规则解析。本期不自动把跨包资源发给模型，不扩展模型提供商协议。
- 现有 SDK 的 `write` 行为长期保留。新组件依赖新版宿主。旧 Host、Frame 混用时沿用协议不匹配处理，禁止退回未绑定的文件请求。回退时部署上一套匹配的 Host、Frame 和 Server，撤回依赖新方法的组件版本，保留安装目录与 uploads，无数据库回滚。
- 来源清单和文件页都是请求时快照。重新打开选择器或收到下列失效错误时由调用方重查。业务如果要长期记住选项，保存来源身份和路径，重新确认当前世界和目标后再查询。不要持久化游标、Blob URL 或把旧引用自动指向新文件。

| 情形 | 结果和恢复 |
| --- | --- |
| 空目录、精确查询未命中 | 正常返回空页，末页 nextCursor 为 null |
| 缺少会话或绑定、绑定已失效 | 沿用 SESSION_REQUIRED、BINDING_REQUIRED、INVALID_BINDING、STALE_BINDING 等，重新取得有效组件上下文 |
| 请求非活动或不可见来源 | 统一 ASSET_SOURCE_NOT_FOUND，不透露是否安装。重新获取来源 |
| 来源仍在但引用或游标已过期 | ASSET_REVISION_CONFLICT，丢弃旧页及迟到结果，重新查询 |
| 文件已丢失、路径非法、整读超限 | 分别返回 ASSET_NOT_FOUND、INVALID_ASSET_PATH、ASSET_TOO_LARGE。拒绝越界和伪造引用，不尝试其他来源 |
| 取消、无效写入或磁盘错误 | 发布前取消则清理临时文件，旧值不变。已提交后丢失响应时按原路径核对，不自动重放。错误不包含绝对路径 |

## 6. 评审与验收

世界卡资源声明保持现状。文件访问方案仍待评审，重点是允许枚举已有包的素材目录，以及继续按调用来源共享 uploads。若需要只暴露显式声明、不同世界分别启用插件、跨来源共享运行时成果或以存档为写入边界，应单独评审对旧数据、权限和作者协议的影响。内部文件命名、缓存容量和测试夹具可按现有工程约束决定，无需改变公开契约。

验收以两个世界安装、两个插件和真实会话组件为最小场景。覆盖文件同名、按需读、降级与同版重装、停用撤销、写入原子性和旧组件回归。新增一种作者自定义数据格式时，只要是可读取的包文件，消费者即可在 Blob 上自行解析，平台方法数量保持三个。具体用例和检查命令见[任务清单](tasks.md)。
