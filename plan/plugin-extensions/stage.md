# 世界与插件的舞台链路

[主文](design.md) · [业务 SDK](contracts.md) · [实施](tasks.md)

<a id="identity"></a>
## 1. 身份、目录和公开接口

沿用 [stage.ts](../../packages/contracts/src/stage.ts) 的组件、插槽、规则及引用校验。来源由服务端赋值。作品内的 id 始终局部，安装 ID 不写回作者文件。

```ts
// ProviderRef 从 Contracts 的公共类型入口导入
type Key = ProviderRef & {id:string}
type Choice = Key & {enabled:boolean}
type DirectoryItem = ProviderRef & {
  name:string, version:string, components:ComponentDeclaration[],
  slots:SlotDeclaration[], messageRules:MessageRule[]
}
type Directory = readonly DirectoryItem[]
type Selection = {components:Choice[],messageRules:Choice[]}
type ComponentRequest = ProviderRef & {
  version:string,components:{id:string,path:string}[]
}
type ComponentReply = ComponentSource & {
  version:string,binding:ProviderRef & {token:string}
}
type WorldDisplay = WorldView & {
  userCharacterId?:string, openingId?:string, style?:string
}
```

- 以[统一身份](capabilities.md#identity)表示 World 安装和插件，服务端填入类型和实际 ID。平台面板保留 platform 作用域。作者局部 id 只在本包内解析。
- 目录 version 为现有 UI 版本字段，值必须反映世界安装修订或插件实例及内容修订。同作品版本重装也改变。版本不进入用户选择。跨项 Map 键用 JSON.stringify([providerType,providerId,类别,id])，类别已分表时可省略。组件键、插槽键和消息规则键分域。
- `GET /api/v1/sessions/:id` 返回原会话描述和可空的 world 展示投影，`POST /api/v1/sessions/:id/ui/prepare` 保留可选 enter 及原准备行为，返回视图含 world、ui 目录和 runtimeConfig.ui。投影包含建档 ID，世界介绍无玩家和开局。展示数据和世界样式均由 World 提供，与是否有可挂载插槽无关。目录以 providerType 判别类型，删除旧 kind、ownerKind 和 ownerId。准备结果 uiErrors 改为 `(ProviderRef & {kind:'source'|'style',code:string})[]`。这里的 kind 只区分目录与样式错误，保留原 UI_SOURCE_FAILED 和 STAGE_STYLE_FAILED。
- `PATCH /api/v1/sessions/:id` 的 component.enabled 与 rule.enabled 目标使用 Key，rules.order 是完整 Key 排列。会话读写、事件通知仍经管理接口及访问检查。挂载声明只引用本来源的 component id，命令由作者组件挂载时调用 useSRCommand 注册，保留当前行为，不新增清单命令表。

`POST /api/v1/sessions/:id/ui/components` 仅 Host 管理端可用，单来源、非空、不重复、严格校验。替换旧的 providers/components。路径只是预期值，服务端使用目录事实。以下为一次读取及响应，示例 token 仅表示不透明值。

```json
{"providerType":"world","providerId":"inn-local","version":"w42","components":[{"id":"map","path":"components/Map.tsx"}]}
```

```json
{"success":true,"data":[{"id":"map","path":"components/Map.tsx","files":{"components/Map.tsx":"export default function Map(){ return null }"},"version":"w42","binding":{"providerType":"world","providerId":"inn-local","token":"opaque"}}],"errorCode":null,"errorMessage":""}
```

## 2. 一次进入、挂载和离开

```mermaid
sequenceDiagram
  participant H as Host
  participant S as 会话视图
  participant W as World
  participant P as Plugins
  participant F as Frame
  H->>S: describe 和 ui/prepare
  S->>W: 按会话读绑定、展示与声明
  S->>P: 已启用实例的 UI 声明
  S->>S: 合并目录并套用玩家选择
  S-->>H: world、ui、选择和修订
  H->>F: 受限视图和样式
  F->>H: 插槽、消息或嵌套组件实际请求
  H->>H: 校验实例和挂载点，合并在途读取
  H->>S: 单来源组件请求
  alt 世界安装
    S->>W: 校验当前存档和修订，按声明取文件
  else 实际插件
    S->>P: 校验当前实例，按声明取文件
  end
  S-->>H: 源码及服务端绑定
  H-->>F: 文件和公开实例信息
  F->>F: 编译、挂载、绑定 SDK
  F->>H: 方法、参数和调用作用域
  H->>S: 宿主附凭据并校验目标
  H->>F: 失效时取消、释放、刷新
```

1. **存档入口**　Host 以 sessionId 创建页面、读取会话并订阅事件。服务端检查访问权，按 sessionId 查 world_sessions 的唯一绑定。无关联的普通会话返回 world=null。已有绑定却丢失安装需报明确数据错误，不能当作无世界或取其他卡。进入流程不调用 Agent、模板、技能发现或能力选择。
2. **世界目录**　World 按安装修订读取本地化展示、角色头像、资源元数据、作品 UI 的 components、slots、messageRules 与 style，复用现有投影，校验相对路径和本地引用。只取声明和展示，不批量读 TSX。不存在 UI 时仍可使用展示和资源。
3. **插件目录**　Plugins 只枚举已手动启用且加载成功的插件，从已校验的 UI 读取，设置入口独立。首次安装和预装保持关闭。改变 useWorld、plugins、变量、动态、技能或工具开关均不改变舞台。停用整包时卸载其舞台组件，重启用按既有偏好恢复。
4. **合并**　视图先列世界，再按现有插件登记顺序，来源内用作者顺序。拒绝重复来源、同来源同类别重复 id、未知本地引用。多个来源贡献到同一个 StageSlot 都可挂载，局部 id 可重名。禁止互相改写组件引用。
5. **启停与排序**　复用 [mergeUI/applyUI](../../apps/server/src/platform/session-runtime/ui-selection.ts)。components 保存插槽项 id，messageRules 保存规则 id。保留原顺序和开关，新增项追加并默认开启，已确认卸载或完整目录中确认消失的项才清理，停用、临时不可用的偏好保留但不执行。规则拖排提交含隐藏保留项的完整排列，重复、缺项、外来键拒绝。匹配仍按启用顺序、角色、正则和原上限。
6. **Host 请求**　[资源池](../../apps/web/src/host/stage/providers.ts)核对根挂载点、来源、选择、版本及目标 id/path。按 session、来源、id、path、version 复用在途读取，各挂载实例独立持有调用作用域。组件声明本身不触发加载。规则仅在命中并使用组件替换时请求，HTML 与 Markdown 走原路径。
7. **定位源码**　服务端再次解析当前会话的合法目录。世界走 World 文件读取，插件走实际插件实例的组件读取，取文件期间持有实例。复用路径、依赖文件、大小、边界与包校验。读取结束复验修订，再由 [binding.ts](../../apps/server/src/api/binding.ts) 签发关联 sessionId、providerType、providerId、组件、实例或世界修订的凭据。整批返回前校验数量、顺序、文件和来源，失效失败，不借用其他来源。
8. **嵌套**　SR.Component 的局部 id 只在已绑定父组件的同来源同版本目录解析，Host 核对父实例仍有效、子实例未占用。独立请求并持有子项绑定。源码中的相对 import 由编译器按同包依赖解析，不等于注册另一个挂载实例。跨来源伪造、循环挂载及未知组件在原边界拒绝。
9. **Frame**　Host 校验响应并剥离 token，只传公开 ProviderRef、作用域、文件及目录版本。[loader](../../apps/web/src/frame/loader.ts) 按来源和修订隔离缓存，复用 UI Compiler、React、SDK 白名单与已验依赖包。按原沙箱策略挂载到 Slot 或规则位置。世界样式走现有样式处理和清理，仅作用于当前舞台。保留消息规则 Worker 和错误边界。
10. **SDK 调用**　Frame 把当前 scope 和受限方法交给 Host，Host 从活跃实例表取得真实调用者与 token，拒绝组件提供的其他目标或管理方法。Host 附 X-SR-Binding，服务端复核会话、当前来源与实例后再执行。useSRWorld 从公共 world 投影取值，调用者身份只影响实际归属校验，详见 [SDK](contracts.md)。连接凭据、管理令牌不进 Frame、日志、组件存储或模型。
11. **重名隔离**　同名 map 组件和 map 插槽按各自 Key 定位。命令使用 ProviderRef 加原命令 id，同源重复拒绝，不同来源在菜单并列标明来源，按选中令牌派发，禁止遇歧义取第一个。系统命令保留 system 分组。reveal 限本来源。useSRUIState 在同一 Frame 内按 [providerType,providerId,key] 共享，同名跨来源隔离。实例替换清理该来源旧值。资源定位见下节。
12. **无会话**　世界介绍页由 Host 固定目标世界和修订，读取世界详情与介绍声明，经 `GET /api/v1/worlds/:id/ui/component-sources?id=…` 获取同包组件。沿用 PackageView、编译和受限桥，切换时丢弃迟到结果。插件设置由 Host 从对应安装的设置入口读取。均无会话凭据，资源仅允许本包具体 URI 的 get。不得伪造会话执行。
13. **失效与释放**　切换存档关闭旧订阅、取消请求、递归释放子实例和命令、清空凭据和本地状态、卸载样式与 Frame。世界替换、插件停用、升级、卸载或重装通知相关 Host 重新 prepare，失效来源先撤销再挂载，未变来源保留。版本变化淘汰旧缓存，最后一个使用者释放即取消读取。拒绝迟到的旧响应，服务端不能靠客户端已刷新保证安全。UI 释放不终止已受理的正式任务。
14. **失败隔离**　无世界 UI 时保留平台舞台与插件。单份样式失败清除该样式并诊断。组件读取、编译、运行失败释放关联实例并显示原错误边界，消息位置保留可读原文，其余组件和输入框可用。目录过期重新读取当前视图，不自动重放有副作用的 SDK 调用。诊断记录来源、组件、版本、阶段和错误码。

## 3. 资源和私有存储

```ts
type Asset = ProviderRef & {uri:string,url:string,mimeType:string,size:number}
type AssetSources = readonly (ProviderRef & {version:string})[]
type AssetPage = {items:readonly Asset[],nextCursor:string|null}
type Lookup = {uri:string,providerType?:never,providerId?:never} | (ProviderRef & {uri:string})
type List = ProviderRef & {cursor?:string}
```

替换 [AssetSource](../../packages/contracts/src/assets.ts) 的 world 字符串和插件 ID 联合。Asset、目录项、分页游标的来源均对应 ProviderRef。`assets.get()` 返回可见来源列表，`assets.get({providerType:'world',providerId:world.id,uri:'sr-asset://assets/map.png'})` 查询世界文件，省略整对来源默认调用者。按来源列举带可选 cursor，read(asset) 或 read(uri,ref) 仍按目标复验，write(path,blob) 只写自身允许目录。去掉单独的 expectedWorld，Host 从当前展示与可见资源目录获取目标修订，随具体目标请求提交预期版本并在服务端复验。目标和调用者分离，指定读取目标不改变写入身份。

沿用 [Host 分发](../../apps/web/src/host/client/assets.ts) 与会话 assets/get、read、实际来源路径写入、解析 URL 和媒体持久化。分页、URL 与缓存必须绑定会话、目标来源及修订，禁用或替换后旧地址不得指向新实例。拒绝跨世界、越出可见范围、路径穿越、伪造来源、私有依赖包和旧凭据。公开可读资源不授予写权限。PluginData 限当前插件，RunData 的分区由服务端从实际来源生成，插件组件与本插件脚本使用同一分区，世界组件只对应自身安装。验证同名路径、局部键、命令和数据键隔离，插件仍可读当前世界公开信息。
