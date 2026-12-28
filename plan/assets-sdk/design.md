# 世界卡资源声明与舞台文件访问 · useSRAssets()

世界卡 `data.resources` 校验与 `useSRAssets()` 统一改造。[实施与验收清单](tasks.md)

SDK 0.2、Frame 协议 9 和服务端同步切换。不提供旧 Hook、字符串写入返回值或旧安装布局的兼容处理。

## 1. 作者只需拿到一个 Asset

世界卡和插件共用 `useSRAssets()`。**get 找到文件，write 保存文件，两者都返回带可访问 URL 的 Asset。展示直接用 asset.url，需要字节时调用 read(asset)。** 保留 `sr-asset://assets/…` 相对 URI。来源随对象传递，世界卡无需写死安装 ID，插件无需拼接宿主地址。

| 操作 | 拟议调用 | 结果 |
| --- | --- | --- |
| 查看可用来源 | `assets.get()` | 当前世界及已启用插件的概要 |
| 浏览随包文件 | `assets.get({ source: 'world' })` | 分页结果，每项自带 URL |
| 查世界声明对应的文件 | `assets.get({ source: 'world', uri: item.asset })` | 单个 Asset 或 null |
| 查插件文件 | `assets.get({ source: 'example/art', uri: 'assets/map.png' })` | 单个 Asset 或 null |
| 找回自己上传或生成的文件 | `assets.get({ uri })` | 单个 Asset 或 null |
| 读取内容 | `assets.read(asset)` | Blob |
| 保存内容 | `assets.write('assets/user/result.png', file)` | 已发布的 Asset，可立即展示 |

保留[现有世界资源声明](../../docs/runtime/world.md#资源与角色关联)的字段结构和 `useSRWorld().resources`。世界卡定义 Schema，作者和插件约定各字段的业务含义，文件服务在实际访问时核对目标。多条声明可指向同一文件，目录里该文件只出现一次。

本期不新增 Hook、类型专用 API、复制、删除、监听、共享库、跨世界检索或后端脚本 API。插件沿用现有清单。文件读写不改变角色关联、资源声明或世界导出内容。

## 2. 世界卡只校验声明结构

### 保留的 Schema

`data.resources` 仍为可选数组。以下类型描述世界卡清单，世界引擎的变量视图和前端 SDK 的公开字段各自沿用原有契约。

```ts
interface ResourceGroup {
  type: string
  prompt?: string
  items: ResourceItem[]
}

interface ResourceItem {
  id: string
  asset: string
  prompt: string
  characterIds?: string[]
  metadata?: Record<string, Json>
}
```

沿用严格对象、必填字段、非空字符串和整卡 JSON 深度限制。分组 `prompt` 对所有类型统一可选，条目 `prompt` 仍必填。`characterIds` 可省略，给出时仍为非空字符串组成的非空数组。`metadata` 只约束根为 JSON 对象，内部字段由作者或插件自行定义。`asset` 保留合法 HTTP(S) 或 `sr-asset://assets/…` 的格式与路径安全校验。

### 删除的规则

| 位置 | 清理项 | 清理后的行为 |
| --- | --- | --- |
| 服务端分类和 [Web 声明](../../apps/web/src/host/pages/worlds/world-resources.ts) | 删除服务端分类文件和前端分类函数、媒体分类类型，保留 Web 声明类型 | `sprite`、`background`、`music`、`sound` 与作者自定义值采用相同规则 |
| [分组与条目校验](../../apps/server/src/world/content/validation.ts#L59) | 删除按 type 要求分组 prompt、按文件扩展名或 MIME 判断分组匹配、限制自定义分组只能放图片或音频的分支 | 任意分组可声明 JSON、字体、视频、模型或未知格式的文件 |
| [分组与条目唯一性](../../apps/server/src/world/content/validation.ts#L79) | 删除分组 type 和条目 id 的去重约束 | 同名分组、组内或跨组同名条目均可存在。存储、展示和导出保留数组顺序与重复项 |
| [资源角色引用](../../apps/server/src/world/content/validation.ts#L210) | 移除资源条目对角色表的查询与重复 ID 检查 | 允许未定义或重复的角色 ID，不自动过滤、补齐或推断角色在场 |
| [导入文件检查](../../apps/server/src/world/content/assets.ts#L29) | 从资源引用收集中移除 `data.resources` 遍历，清理仅供该分支使用的 literal 标记 | 纯 JSON、ZIP 和作者目录都允许声明暂时不存在的包内文件。导入时不检查这些引用是否有对应文件 |

**声明与实际文件分开处理。** 导入时保留声明中的原始条目，不按 type 或 id 建唯一索引、合并或覆盖。精确 get 找不到文件时返回 null，直接 read 未命中返回 ASSET_NOT_FOUND。文件列表只展示实际存在的可访问文件，不为缺失声明生成 URL。消费者负责选取条目、处理多项匹配和缺失文件。

**清理边界。** 仅放宽 `data.resources`。保留开场白 `userCharacterIds`、角色和世界书 ID、封面、头像、正文、组件及 CSS 原有检查。同一路径若同时被封面引用，仍按封面规则验证。保留归档解包、路径边界、访问授权和运行时上传的内容检查。随包文件能被声明不代表它能通过现有 write 上传，也不保证浏览器能直接展示。

[世界引擎变量投影](../../apps/server/src/world-provider/variables.ts#L12)保持原样，按声明顺序提供每组 type、可选 prompt 和各条目的 id、prompt。保留重复项，不把 asset、characterIds 或 metadata 加入模型变量。创作工具及其推荐分类、文件类型建议不纳入此次改动。

## 3. 公开契约

```ts
type PluginId = `${string}/${string}`
type AssetSource = 'world' | PluginId
type Asset = Readonly<{
  source: AssetSource
  uri: string
  url: string
  mimeType: string
  size: number
}>
type AssetSources = {
  world: { id: string, version: string } | null
  plugins: readonly { id: PluginId, version: string }[]
}
type AssetPage = { items: readonly Asset[], nextCursor: string | null }

interface SRAssets {
  get(): Promise<AssetSources>
  get(query: { source?: AssetSource, uri: string, cursor?: never }): Promise<Asset | null>
  get(query: { source: AssetSource, cursor?: string, uri?: never }): Promise<AssetPage>
  read(asset: Asset): Promise<Blob>
  read(uri: string, source?: AssetSource): Promise<Blob>
  write(path: string, file: Blob): Promise<Asset>
}
```

- 输入路径接受 `assets/…` 和 `sr-asset://assets/…`，返回的 `uri` 统一使用后者。查询参数只用 `uri`，不再并列提供 `path`。文件不存在时精确查询返回 null。浏览返回稳定排序的文件页，每页最多 100 项，末页游标为 null。禁止同时提交 uri 和 cursor。
- `source` 表示归属，`uri` 表示相对位置。URL 由宿主按选定文件生成，可直接赋给 img、audio、video 等元素。文件页一次返回全部条目的 URL，渲染列表不逐项再查。get 只获取文件信息，不预载内容。
- `read(asset)` 读取与该 URL 相同的文件版本。仅需字节且已知位置时，`read(item.asset, 'world')` 可以跳过 get。文本用 `blob.text()`，二进制用 `blob.arrayBuffer()`，JSON 由消费者解析。读写都不按文件类型增加方法。
- `write` 只接收本来源路径和 Blob。成功时直接返回新文件信息，大小和 MIME 以服务端实际结果为准，不需要写后再发 get。保留原有上传限制和内容检查。生成图片、TTS 的既有 URI 返回值不变。

### 从世界声明选择立绘

```tsx
import { useEffect, useState } from 'react'
import { useSRAssets, useSRWorld } from '@sillyrealms/sdk'

export default function Portrait({ characterId }: { characterId: string }) {
  const world = useSRWorld({ optional: true })
  const assets = useSRAssets()
  const sprites = world?.resources
    .filter(group => group.type === 'sprite')
    .flatMap(group => group.items)
  const item = sprites?.find(entry =>
    entry.characterIds?.includes(characterId) &&
    entry.metadata?.emotion === 'happy'
  )
  const uri = item?.asset
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setUrl(null)
    if (!uri) return
    if (/^https?:\/\//i.test(uri)) {
      setUrl(uri)
      return
    }
    assets.get({ source: 'world', uri }).then(
      asset => { if (active) setUrl(asset?.url ?? null) },
      () => { if (active) setUrl(null) }
    )
    return () => { active = false }
  }, [assets, world?.id, uri])

  return url ? <img src={url} alt={characterId} /> : null
}
```

示例由组件约定 `sprite` 和 `emotion` 的含义，遍历所有匹配分组后按声明顺序取第一条符合条件的记录。该选择策略只适用于示例组件。未命中或文件缺失时不显示图片。已有 HTTP(S) 声明按原展示规则直接使用，文件服务不代理外部地址。SDK 仅在来源绑定或世界修订变化时刷新文件服务实例，普通会话刷新不会触发重复查询。

### 直接使用写入结果

```ts
const assets = useSRAssets()

async function save(file: Blob) {
  const asset = await assets.write('assets/user/result.png', file)
  return { preview: asset.url, savedUri: asset.uri }
}
```

URL 只供当前宿主运行时使用。长期保存本来源生成结果时保存 `asset.uri`，恢复时用 `get({ uri })`。保存随包文件选择时保留来源和 URI，世界文件同时记录世界身份。要恢复某条业务声明时，由消费方按自己的约定重新匹配，不能假定条目 ID 或 type 与 ID 的组合唯一。不要把 URL、整个 Asset 或游标存入世界卡、存档、模型参数或日志。

## 4. 文件选择和一致性

| 查询方式 | 定位规则 |
| --- | --- |
| 明确指定 world | 只读当前世界安装包。数据库最后成功安装的版本生效，包括降级和同版本覆盖 |
| 明确指定插件 ID | 只读该活动插件安装包，指定自身插件时也一样 |
| 省略 source 并给出 URI | 按组件归属，先查自身 uploads，再查自身安装包。沿用已有相对地址的解析顺序 |
| 传完整 Asset | 沿用取得对象时选定的包文件或上传文件，失效时拒绝，不重新选择同名候选 |
| 写入 | 只发布到自身 uploads，沿用按来源跨会话、跨版本共享的现有布局 |

例如世界安装包和上传目录都有 `assets/map.png`。世界组件用 `get({ uri })` 选中上传图，用 `get({ source: 'world', uri })` 选中包图。两份结果可以有相同的 source 和 uri。**宿主在 URL 中固定实际选中的文件和修订，read(asset) 复用该定位。** 不从 source 和 uri 重新推断存储位置。插件显式查询世界时无法读到世界的上传图。

可用插件沿用[活动实例](../../apps/server/src/platform/plugins/index.ts)和[目标可用性](../../apps/server/src/platform/plugin-runtime/provider.ts)。包括已启用、加载成功、没有挂载 UI 的插件。关闭面板和切换 Agent 预设不影响素材。没有独立的逐世界插件启用表。原生世界引擎只计为 world，无世界的合法会话返回 `world: null`。

目录只遍历选定包的 `assets/` 普通文件，含嵌套目录与未声明的 JSON 等素材。排除平台保留的 `worldNpmAsset`、其他包根、技能、组件、私有数据和上传。列表、精确查询及直接读取共用路径校验，拒绝越界、编码绕过、符号链接和歧义路径。目录功能会让原先需知道路径的素材变得可发现，作者应把该目录视为可共享内容。旧 URL 的可访问范围保持原状。

## 5. 舞台 URL 与服务实现

```mermaid
flowchart LR
  W["useSRWorld().resources"] -->|取条目 asset| G["assets.get"]
  P["assets.write"] -->|发布后| R["宿主确定文件和修订"]
  G --> R
  R --> A["Asset · source / uri / url / mimeType / size"]
  A -->|asset.url| D["浏览器 GET / HEAD / Range"]
  A -->|assets.read| B["绑定读取请求"]
  D --> V["复核同一目标和修订"]
  B --> V
  V -->|展示| M["媒体流"]
  V -->|整读| F["Blob"]
```

1. **请求绑定。** [SDK](../../packages/sr-sdk/src/services.ts) 增加 get、read，write 返回新对象。[Host](../../apps/web/src/host/client/assets.ts) 对会话内的三个方法统一检查组件身份和绑定，处理取消。新增 `POST /api/v1/sessions/:id/assets/get` 和 `…/read`，写入复用[资源路由](../../apps/server/src/api/routes/assets.ts)，保留 HTTP 结果中的 uri、created，补齐发布后的文件描述。Host 根据当前 API 基址将宿主返回的受限相对地址组装为绝对 URL。
2. **定位一次。** 路由核对会话权限和[调用绑定](../../apps/server/src/api/binding.ts)，组合根注入世界库及插件管理公开入口。世界请求核对当前会话世界 ID、[视图版本](../../apps/server/src/world-provider/index.ts)和数据库安装修订，插件核对活动实例。文件服务分开提供包文件定位和原上传优先定位。仅浏览时遍历单包，游标绑定来源和修订。精确 get 与直接 read 不扫描目录。写入在发布时捕获新文件身份，并发覆盖不能让第一次写返回第二次写的内容。
3. **可直接访问。** 资源前缀下提供 `GET/HEAD /api/v1/assets/resolved/<ticket>`，优先于旧通配路由匹配。浏览器媒体元素无法附加组件绑定头。服务端签发仅限单个文件读取的凭证，限定会话、调用实例、目标来源、文件位置、相对路径和修订。凭证随会话失效、调用或目标实例失效、文件替换、服务重启而失效。沿用绑定模块的签名校验方式，分离用途，不在 URL 暴露组件令牌、本机路径或管理凭据。持有链接即可在有效期内读取该文件，避免外传。
4. **同一份内容。** GET、HEAD、Range 和 read(asset) 共用目标复核逻辑。读取对象时仅接受本宿主受限路由，校验来源、URI 和凭证，禁止把任意 URL 交给服务端抓取。read 同时核对当前组件绑定。世界和插件复核安装身份及修订，上传复核发布时的文件身份，打开句柄后再核对。旧地址在覆盖、卸载、停用后应失败，不能回落到另一份文件。已交付的内容无法撤回。
5. **按需交付。** 展示复用[现有流式响应](../../apps/server/src/infra/files/response.ts)的 MIME、HEAD、Range、ETag、安全响应头和取消。缓存重验前检查访问权与修订。整读上限 100,000,000 字节，与当前上传总上限一致，按实际字节限量。Host 按 HTTP 状态区分错误信封与 JSON 文件，成功经 Blob 和 MessagePort 交付。大媒体优先用 url，不经整读。
6. **非会话入口。** 世界介绍页和插件设置页没有会话绑定。其迁移只允许 `get({ uri })` 访问自身原本可展示的本地文件，由 Host 从已登记的入口身份确定来源，复用现有展示路由的 HEAD 取得信息。保持原展示地址的当前内容语义，不承诺修订锁定。禁止跨来源、枚举、read 和 write。外链由组件按已有规则直接展示。不伪造会话或发放会话凭证。

### 与有效上下文共用舞台通信

[Frame 契约](../../packages/contracts/src/frame.ts) 版本 9 增加 `assets.get`、`assets.read` 并调整写入结果。Host 与 Frame 共用协议常量，保留版本不匹配时的拒绝与刷新提示。

| 请求 | Host 和服务端边界 |
| --- | --- |
| 有效上下文列表、详情 | 保留 [Host 平台身份与作用域双重检查](../../apps/web/src/host/client/sdk.ts#L34)。[管理路由](../../apps/server/src/api/routes/threads.ts)继续拒绝组件绑定，组件 SDK 不导出这两项查询 |
| 会话内 `assets.get/read/write` | 仅由世界卡或插件组件发起。Host 按已登记的调用者取令牌，服务端复核绑定和会话权限。缺少绑定时拒绝，不借用 platform 身份 |
| 无会话的自身文件展示 | 仅放行上节第 6 项规定的精确 get。在 Host 通用的 `SESSION_REQUIRED` 检查前匹配这一种输入，不能将整个 `assets.*` 分支放行 |

资源可见性取自当前会话绑定和活动插件，不能从有效上下文的 `providerId`、`key` 或当前 Thread 推断。上下文判重只处理已提交的上下文记录，不参与资源分组和条目处理。读取素材不发起上下文查询，不创建上下文条目。保留[世界引擎](../../apps/server/src/world-provider/index.ts)已有的变量、关键词和轮次上下文逻辑。

## 6. 迁移与恢复

SDK 只保留 `useSRAssets()` 作为文件入口。组件在事件或 effect 中查询，处理空值、失败和过期结果。展示使用 `result.url`，保存或传给媒体接口时取 `result.uri`。正文、CSS 和平台内部地址解析保持独立。

- 预装驾驶世界 1.2.1 已迁移五个组件，复用包内 [useFileUrl](../../distribution/preinstall/worlds/driving/components/useFileUrl.tsx.txt)。已有安装不会被自动替换。独立世界与插件由各自仓库更新。
- 只读取数据库指定的版本目录。启动恢复仅处理未完成的安装和删除，不转换旧 package/source 目录。升级前备份，旧组件更新后再导入。
- 空目录返回空页，精确查询缺失返回 null。不可见来源、过期修订、路径非法、整读超限分别返回 ASSET_SOURCE_NOT_FOUND、ASSET_REVISION_CONFLICT、INVALID_ASSET_PATH、ASSET_TOO_LARGE。展示 URL 失效后重新 get，已删除文件不尝试同名回退。发布前失败清理暂存并保留旧文件。已提交但响应丢失时先按自身 URI 核对，禁止盲目重放。
- 声明结构不变，沿用世界卡 1.0 和现有 `resources_json`，不改写存量数据。新校验接受的重复项、未关联角色或非媒体文件等声明可能被旧宿主拒绝。回退前检查受影响的作品，必要时使用升级前的作品和数据副本，不静默删除条目或修补关联。
- 回退使用上一套匹配的 SDK、Host、Frame、Server 和组件版本。保留世界安装、插件、uploads 及已有相对 URI，无数据库迁移。旧的已解析 URL 在重启后重新获取。

## 7. 影响与评审

| 评审项 | 判断 | 影响 |
| --- | --- | --- |
| 数据库 | 不涉及 | 不创建资源表，不迁移现有声明和上传 |
| 架构 | 涉及 | 会话来源选择、文件定位、舞台 URL 与流式响应协作 |
| 接口 | 涉及 | 放宽世界卡资源声明校验，调整 get、read、write 对象返回值、SDK 导出与绑定路由 |
| 依赖 | 涉及 | 登记内部模块依赖，复用已有文件、校验和签名能力，无新第三方包 |
| 安全 | 涉及 | 可发现范围、只读 URL、来源复核、上传隔离和旧地址边界 |
| 兼容策略 | 涉及 | 核对新声明在旧宿主上的导入限制。SDK 调用方随版本迁移，无会话只支持自身文件展示 |

评审重点为旧内容迁移、随包目录可见范围和可转发 URL 的有效边界。文件命名、内部模块拆分、分页缓存容量可在既有工程约束内调整。验收和回退检查见[任务清单](tasks.md)。
