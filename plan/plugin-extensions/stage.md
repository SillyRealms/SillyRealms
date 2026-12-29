# 世界与插件的舞台链路

[主文](design.md) · [业务 SDK](contracts.md) · [实施](tasks.md)

<a id="identity"></a>
## 1. 身份、目录和公开接口

[公开会话报文](contracts.md#session-api)定义详情、配置和事件。以下复用同一信封、访问检查及 [stage.ts](../../packages/contracts/src/stage.ts) 的局部引用校验。管理请求只从 Host 发起。

```ts
type Key = ProviderRef & {id:string}
type Choice = Key & {enabled:false}
type Selection = {
  slots:Choice[], messageRules:Choice[], messageRuleOrder:Key[]
}
type DirectoryItem = ProviderRef & {
  name:string, version:string, components:ComponentDeclaration[],
  slots:SlotDeclaration[], messageRules:MessageRule[], style?:string
}
type Directory = readonly DirectoryItem[]
type EffectiveUI = {
  slots:(Key & {enabled:boolean})[]
  messageRules:(Key & {enabled:boolean})[]
}
// 带版本的声明仍由目录唯一持有，下面的投影只给出可见键与生效顺序
declare function resolveUI(directory:Directory, selection:Selection):EffectiveUI
type DirectoryReply = {
  ui:Directory, uiErrors:(ProviderRef & (
    {kind:'source',code:'UI_SOURCE_FAILED'}|{kind:'style',code:'STAGE_STYLE_FAILED'}
  ))[]
}
type ComponentRequest = ProviderRef & {
  version:string, components:{id:string,path:string}[]
}
type ComponentReply = ComponentSource & {
  version:string, binding:ProviderRef & {token:string}
}
type WorldDisplay = WorldView & {
  revision:number, userCharacterId:string, openingId:string
}
type ComponentConfig = Pick<RuntimeConfig,'agentId'|'apiModelConfigId'|'thinkingLevel'|'fontSize'|'ui'>
type FrameConfig = Omit<RuntimeConfig,'observationEnabled'>
type StageView = Omit<SessionDetail,'runtimeConfig'> & {
  threadId:string, runtimeConfig:FrameConfig, ui:Directory, effectiveUI:EffectiveUI
}
```

```http
GET /api/v1/sessions/s1/ui

HTTP/1.1 200 OK
{
  "success": true,
  "data": {
    "ui": [
      {
        "providerType": "world", "providerId": "inn-local", "name": "渡口客栈", "version": "42",
        "components": [{"id":"Map","path":"components/Map.tsx"}],
        "slots": [
          {"id":"map-left","name":"左侧地图","slot":"sidebar.left","component":"Map"},
          {"id":"map-after","name":"剧情地图","slot":"story.after","component":"Map"}
        ],
        "messageRules": [
          {
            "id": "port", "name": "码头", "description": "显示地图", "roles": ["assistant"], "pattern": "码头",
            "flags": "g", "replacement": {"type":"component","component":"Map"}
          }
        ],
        "style": "[data-sr-stage] [data-sr-story] { color:#334455 }"
      },
      {
        "providerType": "plugin", "providerId": "alice/weather", "name": "天气", "version": "p17",
        "components": [{"id":"Map","path":"components/Weather.tsx"}],
        "slots": [{"id":"map-left","name":"天气图","slot":"sidebar.left","component":"Map"}], "messageRules": []
      }
    ],
    "uiErrors": []
  },
  "errorCode": null, "errorMessage": ""
}
```

| 字段 | 注释和校验 |
| --- | --- |
| ui、providerType、providerId | 有序声明数组。服务端从唯一世界绑定及已启用插件实例填写[身份](capabilities.md#identity)。无来源时 []，无重复来源，不接收作者伪造的身份 |
| name、version | 本地化展示名和非空不透明版本。世界使用安装 revision 的十进制字符串，插件使用随实例或内容变化的版本。均独立于作品发布号。同版本重装也使旧凭据失效 |
| components[].id、path | 本来源组件声明 ID 和规范相对路径。世界包内的 sr-asset URI 由 World 转换。源码延迟读取 |
| slots[].id、name、slot、component | 挂载项 ID、标签、StageSlot 位置、同来源的组件 ID。map-left 与 map-after 各自开关，复用一个 Map 声明。位置名只标明布局位置 |
| messageRules[].id、name、description、roles、pattern、flags、replacement | 规则 ID、标签、描述、角色范围、正则、可选标志与替换。type=component 时 component 为局部引用，html/markdown 时 text 为替换文本。保留本地化标签、标志、Worker 及条数限制 |
| style | 可选的已校验舞台 CSS 文本。当前世界支持，现有插件无样式声明时省略，不借此开放任意 CSS 或改变作者包格式 |
| uiErrors | 按来源顺序的局部错误。例 `{"providerType":"world","providerId":"inn-local","kind":"style","code":"STAGE_STYLE_FAILED"}`，kind 区分目录与样式，code 为错误码。目录失败省略该来源，样式失败只省略 style。均不删除偏好 |

仅取绑定和版本、World 的 ui_json 与必要元数据、已启用实例的静态声明及样式。世界先列，其后按[插件展示顺序](contracts.md#management)，来源内按声明顺序。不读取 Thread、模型、状态、正文或玩家偏好，不返回 runtimeConfig、viewData、会话详情、角色或世界业务资源。没有世界声明时无需伪造 UI 条目，详情仍提供 world。所有异步结果复验来源，不能把旧修订冒充新版本。

```http
POST /api/v1/sessions/s1/ui/components
Content-Type: application/json

{
  "providerType": "world", "providerId": "inn-local", "version": "42",
  "components": [{"id":"Map","path":"components/Map.tsx"}]
}

HTTP/1.1 200 OK
{
  "success": true,
  "data": [
    {
      "id": "Map", "path": "components/Map.tsx",
      "files": {"components/Map.tsx":"export default function Map(){ return null }"}, "version": "42",
      "binding": {"providerType":"world","providerId":"inn-local","token":"opaque"}
    }
  ],
  "errorCode": null, "errorMessage": ""
}
```

路径 s1 为存档。providerType、providerId 和 version 取当前同一来源，components 为非空无重复声明数组。id 必须存在，path 只用于核对。data 按请求顺序返回 id、path、入口及相对依赖源码映射 files、复验过的 version 和绑定 binding。绑定包含实际来源和 Host 专用的不透明 token。失效拒绝 STALE_COMPONENT，整批失败不挂载。来源版本与调用实例不写入玩家偏好。

<a id="sparse"></a>
## 2. 稀疏偏好与一次合并

当前 [mergeUI](../../apps/server/src/platform/session-runtime/ui-selection.ts) 会追加全部声明，[prepare](../../apps/server/src/platform/session-runtime/index.ts) 在打开时调用 updateUI。删除这条读后写路径。`packages/contracts/src/stage.ts` 提供唯一纯函数 `resolveUI(directory, selection)` 和结构化键比较，类型通过纯类型引用避免与 session.ts 形成运行时循环。Host 对每份输入组合求一次有效列表。面板、组件加载守卫、Frame、消息匹配和定位消费同一结果。服务端仅在显式修改需要核验键时复用同一声明索引和排序函数，不读取样式或编译组件。存储层不认识目录。

1. **键域**　Key 为 providerType、providerId、id，按类别分表，用 JSON 元组作 Map 键。组件 ID 定位声明和源码，偏好 ID 复用挂载项 ID 或规则 ID，无额外 UUID。每类内去重，拒绝悬空组件引用。slot、规则、组件三类可同名。实例另按挂载位置、轮次及版本隔离。
2. **渲染**　按目录展开当前 slots 和规则。缺省 enabled=true，命中本类关闭键才是 false。EffectiveUI.slots 按声明排列，messageRules 按下述顺序排列，两者只保留键及有效开关，不重复声明。保留关闭项供面板显示。messageRuleOrder 非空时先按其中当前存在的键排列规则，再按声明顺序追加未列入的键。未调整时完全按声明顺序。不可用来源只从有效视图忽略。开关不影响排序。无可用规则时结果为空。时间和空间均为声明数加偏好数的线性量级。
3. **开关写入**　[单操作 PATCH](contracts.md#patch) 使用 slot.enabled、messageRule.enabled，target 必须属于当前可用目录对应类别。false 插入或保留例外，true 删除例外。既不触碰其他挂载，也不把其余有效项写回。挂载请求和消息替换只查 EffectiveUI 的有效键，再按该键定位来源声明。不存在的目标按配置冲突处理，重复键或错误类别的请求形状按非法请求处理。无变化不写库。
4. **显式拖排**　messageRules.order 的非空 order 必须是当前可用规则键的全排列，包含已关闭规则。拒绝重复、遗漏和外来键。服务端用当前存储顺序保留不可见键的位置，按新排列依次替换可见位置，余下排列项保持提交的相对顺序接在末尾。如无旧顺序，直接持久化首次自定义排列。未排序的新键只在视图追加，直到下次主动排序才写入。order=[] 是玩家明确清除整个自定义顺序，包括隐藏键。重置不清空关闭项。见[隐藏键实例](examples.md#ui-example)。
5. **并发**　用同步的当前声明索引检查目标、在写事务内读最新偏好后只改一个分支。异步取得的索引在提交前复核实例或修订。集合变动导致目标无效或排序不完整时返回 409，刷新目录与最新配置后让玩家重新操作，不自动套用旧排列。不同键互不覆盖，同键最后提交生效。停用、卸载、重装、声明消失均不扫描存档。旧键即使残留也不构成可用来源或凭证。相同身份与局部键再次出现时按普通匹配处理，无迁移或专门恢复。

<a id="enter-flow"></a>
## 3. 进入、挂载、局部刷新与离开

```mermaid
sequenceDiagram
  participant H as Host
  participant S as Sessions 与 Runtime
  participant D as World 与插件目录
  participant T as Threads
  participant F as Frame
  H->>S: GET events，建立连接并开始缓冲
  par 会话
    H->>S: GET sessions/s1
    S-->>H: 配置、有效选择、世界展示
  and 目录
    H->>D: GET sessions/s1/ui
    D-->>H: 静态声明、版本、样式与错误
  and 目标 Thread
    H->>T: GET threads/main/runs
    T-->>H: RunPage
  end
  opt 进入且模型为空
    H->>S: PATCH onlyIfModelUnset
    S-->>H: 提交后实际配置
  end
  H->>H: 校验修订并合并有效目录
  H->>F: 舞台投影、目标、历史与草稿
  H->>F: 顺序处理积压通知
  F->>H: 请求有效挂载项或嵌套组件
  H->>D: POST ui/components，单来源并核验版本
  D-->>H: 文件和绑定
  H-->>F: 去除凭据的文件和作用域
  F->>F: 编译并挂载
```

1. **订阅**　[StageHost](../../apps/web/src/host/stage/StageHost.tsx) 固定 sessionId、页面代次与主叙事目标 main。先打开 SSE 并立即消费，数据未就绪时排队，控制消息按类别标记失效。失败或切换时关闭整组旧请求。禁止从通用会话详情推断主线。
2. **并行读取**　订阅建立后并行读三路。会话读在同一 client、同一存档上先等上一挂载的偏好写队列收束，另两路不等待。无绑定时 world=null，关联损坏则报错。UI 和详情都不得请求推理能力。各自校验响应代次，若世界目录与详情的安装或修订不符，丢弃不一致的世界部分并重取两路，不挂旧组件。持续冲突显示重试，不循环请求。
3. **补模型**　仅新打开存档、读取到模型为 null 时由 Host 显式发一次条件 PATCH，使用回执和已有 world。并发选择优先，失败可提示并继续只读浏览。刷新、翻页、组件重试、配置通知和同页重连不再调用。首次创建仍按建档契约。
4. **舞台投影**　Host 保存 SessionDetail、DirectoryReply 和目标 RunPage 各自结果。Host 的观测开关只在进入时从配置初始化，其他窗口的偏好变化不切换本窗口实时采集。Frame Boot 使用 sessionId、title、effectiveAgentId、world、目标 threadId、历史、草稿和恢复信息。传展示配置（AgentConfig、fontSize、两项展开偏好、稀疏 ui）和带版本的声明及合并出的有效挂载与规则顺序。StageView.ui 表示声明，runtimeConfig.ui 表示偏好，effectiveUI 表示运行结果。无第二份顶层展开字段，不传 observationEnabled 或凭据。组件 runtimeConfig 只给 ComponentConfig，useSRWorld 从展示读取，useSRSession().status、latestRunId 从当前页与实时事件派生。命令共用同一视图。
5. **积压与恢复**　初始化历史后按到达顺序归并。先校验平台来源和目标，仅当前线程影响页面状态，其他线程事件照常按 SDK 订阅分发。沿用 [history.ts](../../apps/web/src/frame/history.ts) 以 runId、消息 ID、工具位置、正文及思考偏移合并，已完成快照不回退，删尾按 deletedRunId 去重。缺片只补目标单轮，快照与删除、终态交错无法判断时重读目标首屏，不重放已受理请求。连接断开沿用断线提示、禁用提交、重新订阅和快照校准，不能假定 SSE 自动补发。积压失效按类别合并后再开放挂载。首屏 activeRunId 和对应状态用于恢复生成与停止。旧页只合并去重轮和游标，不能覆盖实时尾部、输入、滚动锚点和 activeRunId。
6. **Host 请求**　[资源池](../../apps/web/src/host/stage/components.ts)核对根挂载点、来源、选择、版本及目标 id/path。按 session、来源、id、path、version 复用在途读取，各挂载实例独立持有调用作用域。组件声明本身不触发加载。规则仅在命中并使用组件替换时请求，HTML 与 Markdown 走原路径。
7. **定位源码**　服务端再次解析当前会话的合法目录。世界走 World 文件读取，插件走实际插件实例的组件读取，取文件期间持有实例。复用路径、依赖文件、大小、边界与包校验。读取结束复验修订，再由 [binding.ts](../../apps/server/src/api/binding.ts) 签发关联 sessionId、providerType、providerId、组件、实例或世界修订的凭据。整批返回前校验数量、顺序、文件和来源，失效失败，不借用其他来源。
8. **嵌套**　SR.Component 的局部 id 只在已绑定父组件的同来源同版本目录解析，Host 核对父实例仍有效、子实例未占用。独立请求并持有子项绑定。源码中的相对 import 由编译器按同包依赖解析，不等于注册另一个挂载实例。跨来源伪造、循环挂载及未知组件在原边界拒绝。
9. **Frame**　Host 校验响应并剥离 token，只传公开 ProviderRef、作用域、文件及目录版本。[loader](../../apps/web/src/frame/loader.ts) 按来源和修订隔离缓存，复用 UI Compiler、React、SDK 白名单与已验依赖包。按原沙箱策略挂载到 Slot 或规则位置。世界样式走现有样式处理和清理，仅作用于当前舞台。保留消息规则 Worker 和错误边界。
10. **SDK 调用**　Frame 把当前 scope 和受限方法交给 Host，Host 从活跃实例表取得真实调用者与 token，拒绝组件提供的其他目标或管理方法。Host 附 X-SR-Binding，服务端复核会话、当前来源与实例后再执行。useSRWorld 从公共 world 投影取值，调用者身份只影响实际归属校验，详见 [SDK](contracts.md)。连接凭据、管理令牌不进 Frame、日志、组件存储或模型。
11. **重名隔离**　两份同名 Map 组件分别按来源定位，map-left 挂载也按来源隔离。命令使用 ProviderRef 加原命令 id，同源重复拒绝，不同来源在菜单并列标明来源，按选中令牌派发，禁止遇歧义取第一个。系统命令保留 system 分组。reveal 限本来源。useSRUIState 在同一 Frame 内按 [providerType,providerId,key] 共享，同名跨来源隔离。实例替换清理该来源旧值。资源定位见下节。
12. **无会话**　世界介绍页由 Host 固定目标世界和修订，读取世界详情与介绍声明，经 `GET /api/v1/worlds/:id/ui/component-sources?expectedRevision=42&id=…` 获取同包组件。沿用 PackageView、编译和受限桥，切换时丢弃迟到结果。插件设置由 Host 从对应安装的设置入口读取。均无会话凭据，资源仅允许本包具体 URI 的 get。不得伪造会话执行。
13. **失效与释放**　切换存档关闭旧订阅、取消请求、递归释放子实例和命令、清空凭据和本地状态、卸载样式与 Frame。世界替换、插件停用、升级、卸载或重装按下表通知相关 Host 局部刷新，失效来源先撤销再挂载，未变来源保留。版本变化淘汰旧缓存，最后一个使用者释放即取消读取。拒绝迟到的旧响应，服务端不能靠客户端已刷新保证安全。UI 释放不终止已受理的正式任务。
14. **失败隔离**　无世界 UI 时保留平台舞台与插件。单份样式失败清除该样式并诊断。组件读取、编译、运行失败释放关联实例并显示原错误边界，消息位置保留可读原文，其余组件和输入框可用。目录过期重新读取当前视图，不自动重放有副作用的 SDK 调用。诊断记录来源、组件、版本、阶段和错误码。

### 刷新和写入次序

| 触发点 | 获取和应用范围 |
| --- | --- |
| plugins.changed | 只重取 UI 目录，重新合并已缓存偏好。不查详情、历史或补模型。对版本变化的实例撤销授权并清理缓存，其他实例保持 |
| session.configuration.updated | 只 GET 会话详情，更新配置、标题及有效选择，复用原目录和历史。删除当前 refresh 强行保留旧 ui 的逻辑。无需重新初始化 Frame 或重置草稿 |
| World 修订变化 | 由 world/sessions 在替换、应用版本或修改展示修订成功后对关联会话通知 [world.changed](contracts.md#session-api)。只取详情与目录，不取历史。凭据和旧文件读取立即失效，不依赖通知必达 |
| 目标变化、翻页 | 按 threadId 分隔页、游标、在途请求及事件。仅重取目标 RunPage 或下一页。通用查询和测试支持其他线程，本期不增加切换 UI 或私聊功能 |
| 状态变更、trace 变化 | 只按原订阅通知相应业务和 Host 观测，不触发目录或整页加载 |

保留标签选择的本机存储、响应式隐藏和 reveal 临时展开，三者都不写入会话偏好。复用 [expansionWrites](../../apps/web/src/host/client/session.ts) 的跨挂载顺序保障，按 client 和 sessionId 串行发偏好补丁，手动展开保留 keepalive。Host 各读取通道独立取消、按代次接纳。发起写时作废更早的配置读取，写中收到通知只设待刷新标记，队列结束后按需补最新一次。响应只更新所属数据，不把过期读取或旧窗口回执覆盖新意图。收到确定失败撤销本次乐观变更，网络结果未知时重读详情校准。普通目录读取失败保留平台输入、历史与重试，无法确认的来源不执行。切换存档后旧写只对旧目标生效。

## 4. 资源和私有存储

```ts
type Asset = ProviderRef & {uri:string,url:string,mimeType:string,size:number}
type AssetSources = readonly (ProviderRef & {version:string})[]
type AssetPage = {items:readonly Asset[],nextCursor:string|null}
type Lookup = {uri:string,providerType?:never,providerId?:never} | (ProviderRef & {uri:string})
type List = ProviderRef & {cursor?:string}
type AssetTarget = ProviderRef & {expectedVersion:string}
type AssetGetRequest = Record<string,never> | (AssetTarget & {cursor?:string}) |
  (AssetTarget & {uri:string})
type AssetReadRequest = AssetTarget & {uri:string,url?:string}
```

替换 [AssetSource](../../packages/contracts/src/assets.ts) 的 world 字符串和插件 ID 联合。Asset、目录项、分页游标的来源均对应 ProviderRef。`assets.get()` 返回可见来源列表，`assets.get({providerType:'world',providerId:world.id,uri:'sr-asset://assets/map.png'})` 查询世界文件，省略整对来源默认调用者。按来源列举带可选 cursor，read(asset) 或 read(uri,ref) 仍按目标复验，write(path,blob) 只写自身允许目录。Lookup、List 是 SDK 入参。AssetGetRequest、AssetReadRequest 是[实际 HTTP 请求](examples.md#assets)。去掉单独的 expectedWorld，Host 从当前展示与可见资源目录获取目标修订，随具体目标请求提交预期版本并在服务端复验。目标和调用者分离，指定读取目标不改变写入身份。

沿用 [Host 分发](../../apps/web/src/host/client/assets.ts) 与会话 assets/get、read、实际来源路径写入、解析 URL 和媒体持久化。分页、URL 与缓存必须绑定会话、目标来源及修订，禁用或替换后旧地址不得指向新实例。拒绝跨世界、越出可见范围、路径穿越、伪造来源、私有依赖包和旧凭据。公开可读资源不授予写权限。PluginData 限当前插件，RunData 的分区由服务端从实际来源生成，插件组件与本插件脚本使用同一分区，世界组件只对应自身安装。验证同名路径、局部键、命令和数据键隔离，插件仍可读当前世界公开信息。
