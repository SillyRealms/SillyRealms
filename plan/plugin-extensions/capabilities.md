# 一次选择与内部能力契约

[主文](design.md) · [公开格式](contracts.md) · [十个场景](examples.md) · [实施与验收](tasks.md)

本页定义调用准备、渲染、动态贡献和工具执行。类型片段描述目标签名，省略现有 import 和诊断参数。只在平台内部使用。插件包只实现清单中声明的平级方法。

<a id="identity"></a>
## 1. 从引用到事实

| 名称 | 例子 | 作用域 |
| --- | --- | --- |
| 配置引用 | `{builtin:'world',name:'read_materials'}` | 与安装无关，定义可跨世界复用 |
| 内部提供函数 | worldProvider、pluginProvider | 组合根传入的两个函数，没有 ID。实现可以一次返回多个不同来源 |
| 实际来源 | `{source:'world',sourceId:'inn-local'}`、`{source:'plugin',sourceId:'alice/notes'}` | 当前作品安装或真实插件。平台技能主文和助手标识为 `{builtin:'sr.skills'}`，技能内容仍归实际插件 |
| 实现有效性 | 安装修订或插件实例信号与租约 | 只用于本次执行和失效检查，同名实例不可替换 |
| 实际调用 | executionId、阶段、来源、名称、toolCallId | 观测、回执和历史，不能作为权限凭证 |

SourceRef 的字段见[资源身份](stage.md#source)。类型定义放在 Contracts 共享子路径，执行核心仅使用数据类型，不依赖舞台实现。内部、历史和 SDK 使用相同的业务身份。配置中的 `builtin:'world'` 只表示使用当前世界的内置能力，绝不进入插件目录。来源名称由输出方本地化。Context 的 `entries.role` 沿用 TEXT，统一以 JSON.stringify([source,sourceId]) 或 JSON.stringify(['builtin','sr.skills']) 编码，插件 ID 可包含斜杠。严格解码并核对规范形式，禁止用前缀猜测。该编码仅用于 Context 及内部 Map 键。消息角色、模型供应商不变。工具历史直接用结构化实际引用。工具的模型名来自稳定配置引用，与本地安装名解耦。

### 四层信息

1. **已提供**　World 静态导出内置变量根、动态项和工具描述，Plugins 维护安装时已校验声明及技能元数据，Skills 持有助手描述。供编辑器读取，不执行脚本、不读取当前卡片、不给 Provider 建表。
2. **场景可用**　会话是否存在及绑定、Thread 窗口、插件启停及实例、技能文件和卡片实际资料分别判断。仅对被请求的项做内容查询。页面展示“已声明”不承诺有运行时数据。
3. **定义选择**　启用指令及可达材料的模板引用、按顺序保存的 dynamicContext / tools / skills 是唯一输入。没有参与者总名单。Hook 从事件和有效订阅独立得出。
4. **绑定与使用**　记录取得的变量函数、动态回调、技能主文、候选工具、独立订阅，以及真正执行的方法、读取路径、去重或采纳结果、送模声明、模型调用和提交。目录项、租约、已执行、已进入请求是不同事实。

```mermaid
flowchart LR
  D[定义引用与模板依赖] --> B[Session Runtime bind]
  W[当前会话的 World Read] --> WP[worldProvider]
  P[已获取的真实插件实例] --> PP[pluginProvider]
  B -->|本次需要的世界能力| WP
  B -->|按插件归并的需求| PP
  WP -->|世界安装来源| U[按定义位置归并]
  PP -->|每个实际插件独立来源| U
  P --> K[Skills 主文和助手]
  K --> U
  U --> V[模板变量与正文]
  U --> C[动态贡献有序数组]
  U --> T[有序工具候选]
  V --> A[同一次 perform]
  C --> A
  T --> A
  P --> H[独立事件订阅]
  H -.实际事件.-> A
```

## 2. TypeScript 契约

复用 [Scope、ToolCandidate 和贡献结构](../../apps/server/src/platform/agent/provider.ts)以及 [Binding 阶段信息](../../apps/server/src/platform/session-runtime/extension.ts)。SourceRef 和 ToolRef 是数据，Provider 是函数，BoundPart 是一次调用的返回值。以下 `JsonObject`、`HistoryReader`、`Declaration`、`ModelInfo`、`Body` 沿用现有类型，各自从所有者的公开入口导出。

```ts
type Origin = SourceRef | { builtin: 'sr.skills' }
type UsedTool = Origin & { name: string }
type Reference = SourceRef & { refId: string }
type Maybe<T> = T | Promise<T>

type Scope = Readonly<{
  executionId: string
  mode: 'run' | 'execute'
  input: string
  definition: { id: string, name: string }
  model: ModelInfo
  target?: { threadId: string, throughEntryId: string | null }
  history?: HistoryReader
  signal: AbortSignal
}>
type Variables = (scope: Scope) => Maybe<JsonObject>
type Contribution = Readonly<{
  key: string, title: string, detail?: string, content: string
  retention: 'history' | 'temporary', dedup?: boolean
}>
type Render = (keys: readonly string[], signal: AbortSignal) => Promise<readonly string[]>
type Dynamic = (scope: Scope, render: Render,
  report: (key: string, decision: string) => void) => Maybe<readonly Contribution[]>
type ToolResult = { text: string, data?: JsonObject, summary?: string,
  references?: readonly Reference[] }
interface ToolCandidate extends Declaration {
  execute(args: JsonObject, signal: AbortSignal, callId: string): Maybe<ToolResult>
  compact?(): ToolResult
  beforeCommit?(result: ToolResult): ToolResult
  validateResult?(result: ToolResult, args: JsonObject): void
  display?(result: ToolResult): { label: string, summary: string }
}

type Need = Readonly<{
  variablePaths: readonly (readonly (string | number)[])[]
  dynamic: boolean
  tools: readonly string[]
}>
type Binding = Readonly<{
  scope: Scope
  sessionId: string
  threadId: string
  throughEntryId: string | null
}>
type RequestFor<R> = { origin: SourceRef, need: Need, input: R }
type BoundPart = Readonly<{
  origin: SourceRef
  variables?: { path: readonly string[], read: Variables }
  bodies?: readonly Body[]
  dynamicContext?: Dynamic
  tools: readonly ToolCandidate[]
}>
type Provider<R> = (call: Binding, requests: readonly RequestFor<R>[]) =>
  Maybe<readonly BoundPart[]>

type BoundCapabilities = Readonly<{
  variables: readonly { origin: SourceRef, path: readonly string[], read: Variables }[]
  bodies: readonly { origin: SourceRef, body: Body }[]
  dynamicContext: readonly { origin: SourceRef, invoke: Dynamic }[]
  fixed: readonly { origin: Origin, entry: Contribution, admit: (fits: boolean) => void }[]
  tools: readonly { ref: UsedTool, modelName: string, candidate: ToolCandidate }[]
}>
```

- `Scope` 冻结且只含投影和只读窗口。将 [perform](../../apps/server/src/platform/agent/execute.ts) 中构造同一 Scope 的纯函数提到 Agent 公开内部入口，在准备时拿已有模型元数据和 history.reader 创建一次。模型请求句柄、数据库、插件对象、RunData 写入口不进入 Scope。脚本只拿到进一步投影。
- `R` 是提供方已经取得的局部上下文，不进入 Agent。世界使用本次投影，插件使用本实例方法和由宿主绑定的阶段端口。空需求不调用对应函数。每个请求必须返回一个同来源结果，条件工具无目录时也保留该行及 tools 空数组。缺项、重复、错源、越权多返回能力均为绑定错误。空工具数组只有已声明条件工具确实无内容时合法。构造 Provider 输出时复用端口，不注册新对象。
- `Need.variablePaths` 是相对所选变量根的路径，空列表表示未选择，含空路径表示选择整个公开投影。动态路径投影由提供方取已知前缀下的子树。`Body` 的 key 为来源内材料键，prompt 为作者正文，path 可选，指向模板数据中常驻正文的完整槽位。无 path 的正文由该来源的 render 按键读取。渲染器给 key 加来源限制，不能越域取正文。动态插件脚本只获得原有 scope 和 ctx，不能把任意字符串送进模板执行。
- Hook、包内定义、UI、资源索引、释放句柄和租约不在 BoundCapabilities 内。Session Runtime 用 try/finally 管理调用资源，派发器持有独立回调引用。技能主文作为已确定的 fixed 贡献放在动态贡献之后，仍走一次 admit。保留原技能键 JSON.stringify([pluginId,name,revision,path])、history 与原去重标志。fixed 的 admit 回调由 Skills 提供，使用原有 fits 参数，超限或失效抛错。替代旧 provider.acceptContext(index,fits)，Agent 不检查技能名称。旧 current() 的职责改由受理前的修订复验、实例租约和失效信号承担，toolNames 直接来自已验证候选。

### worldProvider 的实现示例

```ts
const worldProvider: Provider<WorldProjection> = (call, rows) =>
  rows.map(({ origin, need, input: view }) => {
    // view 只持有本次需要的数据，已固定安装、修订和玩家
    const vars = need.variablePaths.length > 0
    const matched = need.dynamic ? view.mentionMaterials : []
    return {
      origin,
      ...(vars && { variables: {
        path: ['world'], read: () => view.project(need.variablePaths)
      }}),
      bodies: view.bodiesFor(need.variablePaths, matched),
      ...(need.dynamic && {
        dynamicContext: mention(matched, origin)
      }),
      tools: need.tools.flatMap(name => view.createTools(name, origin))
    }
  })

// 示例只选择世界工具，session 绑定提供安装 ID。无 onDemand 数据时返回 []
const [part] = await worldProvider(call, [{
  origin: { source: 'world', sourceId: binding.worldId },
  need: { variablePaths: [], dynamic: false, tools: ['read_materials'] },
  input: projection
}])
```

`WorldProjection` 指 world/read 的本次读取结果和世界业务函数，示例方法表示从现有 [materials](../../apps/server/src/world-provider/materials.ts)、[variables](../../apps/server/src/world-provider/variables.ts)、[mention](../../apps/server/src/world-provider/mention.ts) 和 [reader](../../apps/server/src/world-provider/read-materials.ts) 提取的函数，无长期实例。`mentionMaterials` 为第 4 节匹配一次得到的正文键与诊断。动态阶段消费该结果，不重复扫描。`createTools` 按 World 自己的静态描述选择实现，缺少目录返回空。未要求材料时 bodiesFor 为空且不读正文。

### pluginProvider 的实现示例

```ts
const pluginProvider: Provider<PluginCall> = (call, rows) =>
  rows.map(({ origin, need, input: port }) => ({
    origin,
    ...(need.variablePaths.length > 0 && { variables: {
      path: ['variables', port.pluginId],
      read: (s: Scope) => port.variables(s)
    }}),
    ...(need.dynamic && {
      dynamicContext: (s: Scope) => port.dynamicContext(s)
    }),
    tools: need.tools.map(name => port.candidate(name, call.scope))
  }))

const parts = await pluginProvider(call, [{
  origin: { source: 'plugin', sourceId: 'alice/notes' },
  need: { variablePaths: [['title']], dynamic: true, tools: ['lookup'] },
  input: leasedNotes
}])
```

`PluginCall` 在 [plugin-runtime/provider.ts](../../apps/server/src/platform/plugin-runtime/provider.ts) 由已选插件实例构造。变量和动态方法分别使用 phaseData 的独立端口。适配器仅在阶段调用时执行 `script.call`，路径分别为 `['variables']`、`['dynamicContext']`、`['tools',name]`，参数按[脚本契约](contracts.md#manifest)。candidate 从已校验声明构造 parameters 与执行闭包，调用时用工具本次 signal。脚本返回引用只给 refId，宿主补实际来源。只订阅事件、只供技能、只供定义的插件不生成空能力对象。两个有同名方法的插件各产生一行，绝不以 pluginProvider 作来源。

## 3. 调用准备与生命周期

```mermaid
flowchart TD
  A[严格请求与会话选择] --> D[按 agentId 只解析一次]
  D --> E[固定指令、预算、定义修订与模型选择]
  E --> R[读取有序引用与模板依赖]
  R --> C{声明有效}
  C -->|否| X[受理前报错并释放]
  C -->|是| Q{全局开关和当前目标}
  Q -->|关闭| S[记跳过，保持空集]
  Q -->|不可用| X
  Q -->|可用| N[按实际来源归并需求]
  S --> N
  A --> H[按事件预取独立订阅]
  H --> L[插件实例集合取并集]
  N --> L
  L --> P[获取租约并绑定方法]
  P --> K[按定义位置还原能力和技能]
  K --> V[校验候选、位置及模型名]
  V --> G[交付一次执行]
  G --> F[释放本次租约，后台回调独立持有]
```

唯一选择点是 `platform/session-runtime/bind.ts`。执行顺序如下。

1. 路由用严格 schema 校验。Session Runtime 依据 ID 语法从库或当前已启用的包内定位。包内定义读取先取得所属实例，复用调用级 Map。返回已通过同一解析函数校验的不可变文档和修订，Agent 仅拿 id、name、instructions、context 投影，不再 parseDefinition。静态预检和运行读取可复用按 ID 及修订缓存的编译结果，不共享调用数据。
2. 在本次插件目录视图上先取得适用订阅。正式路径取得写凭证后立即分派 UserPromptSubmit，再进行可能失败的材料读取、能力绑定及模型连接绑定。与现有 run.ts 一样，通知已投递不保证正式受理。execute 无提交事件。随后从定义有序数组按位置枚举引用，查各自声明而不遍历调用所有插件。先判引用有效，再看已安装但关闭的总开关和分项。查 World 仅当模板依赖或选择内置项。划定历史窗口后按第 4 节求可达模板依赖。材料中引用插件变量可将原本未在数组中的插件加入需求。相同插件多次出现合并为一个 Need，保留各项原始位置。
3. 上述订阅来自插件模块按事件维护的有效订阅索引，按 mode 和事件范围确定可参与集合。合并定义所属、变量、动态、工具、技能和订阅插件。保持一次固定目录视图，按 ID 复用已取得的实例。解析、目录读取和取得引用在同步快照段完成。若必须跨 await，按先前捕获的实例令牌取用，已退役且未持有则在受理前报失效，禁止按 ID 换新实例。
4. 用现有 bindText 在受理前取得一次 BoundModel，构造 Scope 需要其中的 ModelInfo，因而从原来 bind 返回后移到创建候选闭包前。只移动连接绑定，不提前请求模型。失败仍走原清理和未受理路径。只对非空的两组需求调用上面的函数。Skills 按显式技能引用取得同一实例下的受限目录。校验每个方法、声明和引用，通过 `[来源,名称]` 索引按原数组位置回填，不按 Provider 返回顺序拼接。例，定义的工具为 A.lookup、世界读取、B.lookup、技能读取，即使回调先返回世界项，送模顺序也保持这四项。过滤后只收紧，不追加默认值。
5. 定义引用的技能主文按 skills 顺序读取。信号、任务超时、入口关闭与数据端口绑定。完成、失败、取消均释放调用租约和写入凭证。回调开始时单独占用实例，普通同步回调返回即关闭端口，异步回调在 settle、超时或取消时关闭，排队的微任务不能复用过期端口。
6. 将 [hooks.ts 的 entries/live/users/retire](../../apps/server/src/platform/session-runtime/hooks.ts) 随插件实例所有权移入 Plugins，现有 items 持安装和目录事实，当前实现引用由同一项持有，live 仅追踪仍在使用的退役对象。Session Runtime 保留任务调度与观测，通过插件返回的租约释放，不复制当前实例表。停用和更新先阻止新获取，已绑定调用沿用旧开关及实现。等待各类回调和文件使用者退出再关闭 Worker，关服先取消再等清理。预检失败不切换，插件卸载不能清除仍被占用的数据。

### 一次调用的具体归并

以[例 1](examples.md)为例。指令直接引用玩家、常驻角色、世界书和笔记。若渡口的命中正文还引用 `<%- variables['alice/notes'].title %>` 与 `<%- world.state.session[0].value %>`，只扩充 World 的 session 路径，笔记变量仍只调用一次。先确认动态与工具引用的声明和开关，再让 World 收集这一批材料的静态依赖，最后补齐插件变量需求。这里传递的只有路径、已选需求和局部投影，调用准备层不解释关键词或条目。

```ts
// 省略空批次。worldRows 与 pluginRows 已经归并过，同一来源仅一行。
const worldParts = worldRows.length ? await worldProvider(call, worldRows) : []
const pluginParts = pluginRows.length ? await pluginProvider(call, pluginRows) : []
const parts = [...worldParts, ...pluginParts]
// 下列索引只校验实际输出并恢复位置，不查询登记表。
const byOrigin = indexUnique(parts, p => originKey(p.origin))
const variables = variableOrder.map(o => requireVariable(byOrigin, o))
const bodies = parts.flatMap(p => (p.bodies ?? []).map(body => ({origin:p.origin,body})))
const dynamicContext = dynamicOrder.map(o => ({
  origin:o, invoke: requireDynamic(byOrigin, o)
}))
const tools = orderCandidates(toolOrder, parts, skillCandidates)
const bound: BoundCapabilities = {variables,bodies,dynamicContext,tools,fixed}
```

示意中的 variableOrder 为首次引用顺序，requireVariable 返回附来源的 path/read。dynamicOrder 为有效动态引用对应的实际来源。toolOrder 每项保留定义位置、原始 ToolRef 和 UsedTool。orderCandidates 以实际来源与原名核对候选，只有提供方说明的合法空项可略过，生成模型名并查重。固定主文 fixed 与 skillCandidates 来自同一次 composeSkills。无会话纯指令调用直接交空数组，不构造假的 Binding。变量方法按首次引用顺序逐个 await，动态回调按定义顺序逐个 await，工具只在模型请求时执行。

### 结果分类

| 情形 | 本次结果 | 例子 |
| --- | --- | --- |
| 未选择 | 不查内容、不绑定、不调用 | tools 为空，未引用变量 |
| 引用无效 | 严格拒绝，明确路径，受理和模型请求为零 | 未安装插件、拼错工具、重复引用、未知内置项 |
| 已声明但关闭 | 记录 disabled，静默跳过，定义保持原样 | 整包关闭、工具开关关闭。关闭的必需变量在实际读取时失败 |
| 场景不可用 | 显式依赖失败，不回退 | 无会话选世界资料、失效包内定义、加载失败、技能脚本不存在 |
| 合法空结果 | 成功，零贡献或零候选 | 未命中、返回 []、世界无可按需读取资料 |
| 已绑定未调用 | 不伪造执行 | 模型未调用 lookup，或条件分支未读变量 |
| 已调用未采纳 | 记录具体原因，保留原通用数据语义 | 已提交有效历史有同键，输出未进入请求 |

无会话的纯定义无需检查 World。有效会话关联记录损坏不能解释为“空世界”。定义编辑时允许保留暂缺的合法外部引用，执行时对选中项做上述核对。不存在的插件与已安装但关闭的插件由安装声明目录区分。纯 Hook、工具未被模型调用和技能无助手均不影响其他有效能力。

<a id="templates"></a>
## 4. 模板与实际读取范围

### 4.1 编译和依赖

[compiler.mjs](../../apps/server/src/infra/templates/compiler.mjs) 继续使用 EJS 分词、Acorn 的 AST 和现有插值包装。当前实现把 `providers` 写死在 instrument 和 Worker 的 __read 中，且只在执行期报告缺值。改为同一编译产物返回已插桩代码、源码位置和只读依赖清单。缓存键包含模板文本与编译版本，沿用大小上限，不缓存求值结果。定义入口和卡片导入共用校验，旧根只在作为自由变量使用时拒绝，字符串、正文和注释不受影响。

```ts
type Use = {
  root: 'world' | 'variables'
  pluginId?: string
  prefix: readonly (string | number)[]
  subtree: boolean
  guarded: boolean
  line: number
  column: number
}
type Compiled = { code: string, uses: readonly Use[] }
```

| 表达式 | 可预知依赖、访问及限制 |
| --- | --- |
| `world.openingId` | 只读存档绑定，不查角色、资料、资源或状态 |
| `world.user.name` | 绑定加当前角色投影，按当前选中 ID 取 id/name |
| `world.characters[i++].prompt` | characters 分支，动态下标按原执行顺序只求一次。静态分析不执行 i++ |
| `world.lorebook.entries.map(e => e.prompt)` | 常驻世界书集合，枚举或高阶函数按集合准备，正文由 getter 触发 |
| `world.state.session.find(x => x.id === 'lesson')` | 该作用域的定义和值，不顺带读取 global |
| `variables['alice/notes'].items[index]` | 明确 ID、items 子树；插件回调最多一次，内部下标合法 |
| `variables[id]`、直接枚举 variables 或别名绕过首层 ID | 编译拒绝，报告节点和位置。允许先取得明确插件下的对象再做局部操作 |
| `world[key]`、整体传入 yaml、解构或别名无法确定更窄范围 | 保守选择可见世界变量子树，根无法收窄时允许整个公开投影，仍不包含 UI、未公开材料和插件目录 |

依赖分析覆盖可选链、方法调用的接收者、computed key 中嵌套的独立依赖、局部作用域遮蔽和多段 EJS。保留 this、短路、条件、转义、共享指令局部变量及求值顺序。插桩不得把 getter、索引、函数调用执行两次。禁止用正则扫描脚本文本，禁止求值试跑后重放。提示词不能通过 globalThis 的动态别名或运行时拼接扩大已绑定的根。缺值错误带 nodeId、可选 bodyId、完整访问路径、首个缺失位置、行列。

### 4.2 从依赖到投影

1. 以启用的指令节点为根，跳过禁用节点、普通文本和未选择的动态来源。World 仅在有需求时按 [世界存储](../../apps/server/src/world/store/worlds.ts) 的独立 JSON 列做投影。避免现有 [capture](../../apps/server/src/world/read/index.ts) 每次调用 worlds.content 加完整存档。按安装、角色、开局、修订校验一次。对选中的列按需使用 json_each/json_extract 投影，数组筛选仍有扫描成本，不能声称常数时间。
2. World 先在同一同步读取段中确定可达常驻条目。为选中的 onMention 仅取关键词规则、顺序和材料键，复用 mention 的纯匹配与成功引用过滤确定本次需要的正文键。**只算一次**，结果连同排除、未命中、成功引用记录保存在本次投影中。此步为绑定材料模板的依赖所需，不渲染、不产出 Context、不写历史。动态回调仍由唯一的 prepare 循环按顺序消费这些键。未选动态项时此查询及匹配次数为零。
3. 对可能被读到的 always 正文和命中正文收集嵌套模板依赖。按材料键访问一次，静态前缀可缩小时只取对应条目。遇到循环依赖只停止静态展开，实际递归由 Worker 报错。插件变量返回 JSON 数据，不当作模板再编译。onDemand 原文、never、禁用条目、用户输入、历史和摘要均不参与依赖展开。
4. 归并 World 路径和插件字面 ID，按指令出现顺序、材料顺序首次出现去重。对每个有变量需求的已绑定来源调用一次，等待并校验结果。一次调用内与后续材料渲染共享数据。声明以外的插件键、危险键、访问器、循环对象、非有限数或非 JSON 结果拒绝。未引用的插件变量方法调用数为零。
5. **取值粒度的限制**　EJS 可执行任意条件。静态可达依赖是上界，包含同一启用节点的未走分支或动态数组内若干未取条目。变量方法可能因此提前执行，也可能产生其声明范围内的 RunData 草稿。真实读取只在 Worker 中记账，未读的常驻正文不求值。宿主只按静态依赖向模板 Worker 内的同步 QuickJS 提交数据，不为任意属性访问引入跨线程同步 RPC。测试必须分别报告预取和实际访问，不把静态依赖计作实际使用。
6. 一次调用共享匹配结果、变量投影、材料索引及选中工具所需内容。只需世界工具时仅取 onDemand 的可读投影，不读 always、命中规则或用户状态。只需关键词时不读按需目录。若同一 JSON 列还有其他模式，按谓词过滤后才交付。实际 onDemand 正文可随本次目录在服务端冻结，不能随目录序列化给模型。跨异步边界复验世界修订，受理后工具使用原投影，禁止临时读取另一张卡。

一次具体的投影可以验证这一点。指令只读 `world.openingId`、动态为空、工具为空时，仅从 world_sessions 取本会话绑定，与 worlds 按主键核对修订。角色和开局的合法性由建档与替换保证，读取 ID 不再反查两列正文。改成 `world.user.name` 时增加按 user_character_id 筛选的 characters_json 子查询。只有读取 session 状态才带回该作用域的定义与值，描述内若含姓名占位符则同时投影玩家名。关闭动态、工具并去掉全部世界引用时，调用准备不进入 World 内容读取。会话访问检查与舞台展示各自独立计数。

### 4.3 Worker 与正文

```ejs
<%- world.user.name %> 在 <%- world.openingId %> 登场
<%- yaml(world.characters) %>
<%- yaml(world.lorebook.entries) %>
<%- yaml(world.resources) %>
<%- yaml(world.state.global) %>
<%- yaml(world.state.session) %>
<%- variables['alice/notes'].title %>
```

上例展示可用表达式。标准模板只迁移现有明确引用的玩家、角色和世界书，不增添任何状态表达式。world.system.language、user.id/name、openingId、characters、lorebook.entries、resources、state.global/session 保留 [project](../../apps/server/src/world-provider/variables.ts) 的字段及数组形式。资源变量只提供模型所需的类型、提示词和条目 ID 等原有字段，UI 资源元数据不自动暴露。

- [prepare](../../apps/server/src/platform/agent/context/prepare.ts) 按 BoundPart.variables.path 写入空原型根，拒绝重复路径。`renderTemplates({nodes,data:{world,variables},bodies},signal,...)` 只携带已选数据。无世界时 world 为未绑定值，插件根只有按 ID 选择的键。指令、角色及世界书正文调用相同 renderer。开局姓名替换仍走原占位符。
- [Worker](../../apps/server/src/infra/templates/worker.mjs) 按根参数遍历 JSON 属性，保留深冻结、yaml、EJS 转义、非模板快路径与队列取消。先安装正文 getter 再冻结，按完整路径定位。首次读 prompt 在独立材料作用域递归渲染，复用当前数据，沿用材料尖括号转义及既有格式包装。同一 render job 内缓存正文，跨 job 共享本次变量值，不承诺跨 VM 共享局部变量。保留循环栈、48 MiB VM、输出 4 MiB、1.5 秒求值期限和宿主 5 秒超时。
- `0`、false、空串、null 不等于缺键。受保护读取如 `variables['alice/notes']?.title ?? '无'` 在已知但被关闭时可走默认分支。未安装插件的显式依赖按无效引用处理。实际必需字段缺失时保留定位并使本次准备失败，取消当前实现吞掉缺值后输出空片段的路径。Worker 返回错误时也带 issues，宿主在抛错前登记诊断。禁止在缺值时自动补另一个插件或执行旧语法。
- 观测分别记录静态依赖、实际 getter/属性访问、渲染节点输出字节、最终贡献与请求消息位置。读了值用于条件不代表值本身送模。任意 EJS 变换无法可靠反推单字段文本，不宣称逐字归因。无观测时不额外拷贝模板数据。

## 5. 动态 Context、去重与历史

```mermaid
flowchart TD
  I[已选动态项与固定历史] --> W[World 匹配候选和工具引用过滤]
  I --> P[实际插件的回调]
  W --> D[按定义位置遍历同一动态数组]
  P --> D
  D --> R[需要材料时按键渲染]
  R --> C[逐来源校验贡献和顺序]
  C --> S[附加已选技能主文]
  S --> E[admit 使用固定有效历史去重]
  E --> T[temporary 留在本次请求]
  E --> H[history 在正式受理时写入]
  E --> X[重复或失效记录原因]
  H --> B[通用预算及历史压缩]
  T --> B
  B --> N[下一次按新有效范围读取]
```

**匹配和应用分开以避免两遍执行模板。** 把原 [mention.ts](../../apps/server/src/world-provider/mention.ts) 中匹配到 fresh 的纯读取部分提取为 World 内部函数，结果作为闭包输入。第 2 节的 mention 消费已匹配的材料和诊断，在动态阶段按顺序 render、包装和返回。将匹配提前到同一调用的材料依赖分析，使插件变量能在动态脚本之前绑定和求值。匹配不调用插件、不建立第二条消息链。不允许准备阶段和动态阶段各查一次历史。用同一个窗口、相同正文、匹配次数和消息快照比对。

1. 世界书先于角色，各类按 load.order 稳定排序。当前原始输入与 `history.recent(2)` 的可见对话参与区分大小写的 includes。空白词不命中，排除词优先，all 用 every，其他用 some，无关键词不命中。按 `character:<id>` 或 `lorebook:<id>` 保留首项。
2. 在该 throughEntryId 的 effective 视图按 `history.page({view:"effective",type:"message",role:"toolResult",cursor})` 仅分页查 toolResult，有候选才读，候选耗尽即停。仅同实际来源的成功、无错误、确有引用的 refId 抑制同键。失败、未读、不可用、压缩占位结果不抑制。未发生引用的纯目录无效果。
3. [动态回调](../../apps/server/src/platform/agent/context/prepare.ts) 依定义数组串行 await，保留各来源内部返回顺序。World 调 `render(keys,signal)` 取得正文，空白跳过。维持 `<material kind="character" id="c1">`、换行、`【角色 · 名称】`、换行、正文及结束标签的原格式，世界书用 lorebook 和「世界书」。保持原 escapeUTF8 位置、标题回退、detail 为全部配置关键词用「、」连接。世界贡献固定 history、dedup=true。插件决定自己的 retention 和 dedup，缺省 dedup=false。
4. 逐来源严格校验整批，空数组合法。转换为 role=user 的消息，持久行 type=context，外层来源按第 1 节编码。复用 [deduplicate](../../apps/server/src/platform/agent/context/dedup.ts) 查有效范围内已提交的来源与 key，仅过滤 dedup=true 的项。当前批次不互相抑制，临时项无持久身份。工具引用过滤归 World，通用历史去重归 Agent。
5. 正式 accept 只保存被接纳的 history 贡献，按序在用户输入前写入。临时 execute 的全部贡献仅在内存。temporary 可参与本次续调，不进入持久历史、摘要或 /context。预算组装顺序沿用 instructions、已有摘要、保留旧组、本轮动态项、已选技能主文、输入、本轮之前的工具组和最新批次。压缩不重新执行 Provider，下一次窗口不再覆盖的键可再次命中。
6. 关闭动态项时不创建其匹配、历史过滤、正文渲染、动态端口或脚本调用。既有有效历史仍正常回放。工具、变量、技能主文和订阅独立。

**/context** 使用 [当前接口](../../apps/server/src/api/routes/threads.ts) 按 Thread 读取当前有效范围、按来源与键分组，按 entryId 懒读正文并再次核对有效性。列表批量解析本地化插件名、世界名与技能来源，未知已卸载来源显示原 ID，损坏来源或无键记录报错。保留排序、展示及现有翻阅交互。[contextList](../../apps/server/src/platform/threads/history/contexts.ts) 当前按范围读元数据，没有 HTTP 分页参数，勿误写为分页接口。历史 reader 的游标分页与弹窗分开。保留平台专用桥，不开放给组件。

## 6. 工具、加载模式和技能

[加载校验](../../apps/server/src/world/content/validation.ts) 已共用 load schema，要求 onDemand 有 description，角色另要求非空 prompt；导入还拒绝角色与世界书条目 ID 相撞。[候选筛选](../../apps/server/src/world-provider/materials.ts) 目前只在 onMention 加入角色，[读取工具](../../apps/server/src/world-provider/read-materials.ts) 还会拒绝非 lorebook 项。两处必须一起调整。

| 加载模式 | 角色与已启用世界书的统一行为 | 对现状的影响 |
| --- | --- | --- |
| always 或省略 | 进入对应变量集合，按 load.order 稳定排序，是否展示正文由模板决定 | 保留 |
| onMention | 只在已选动态项由关键词触发，正文经模板求值 | 保留 |
| onDemand | 仅在已选工具时进入可读目录，模型依据 description 调用，按 ID 返回作者原文 | 新增角色可读，世界书原文语义保留。目录和模型预算可能增大 |
| never 或已禁用条目 | 无资料正文、自动贡献或目录 | 保留。当前玩家身份和 UI 角色展示独立 |

**onDemand 采用原文契约。** 目录按 load.order 稳定排序，同序先世界书再角色，各自保留声明次序；只列有正文、有有效描述的可读条目，字段为 id、name、description、kind。ID 仍在整个世界唯一，参数无须新增分类。工具描述说明两种资料，目录不得包含 prompt。按需原文保持未执行 EJS 和姓名占位符的现行语义。作者需要变量参与时使用支持模板的常驻或命中正文。本次不在受理后的工具中执行新模板或追加变量绑定。新增角色目录会让原本不可读的资料可被选取，作者必须审核，隐藏内容使用 never。

```mermaid
flowchart TD
  A[有序 tools 引用] --> B{有选择吗}
  B -->|否| Z[空工具表，不读目录]
  B -->|是| C[按已核对来源请求候选]
  C --> W[World 按需目录]
  C --> P[插件清单和实例方法]
  C --> S[已选技能和助手]
  W -->|非空| M[按原顺序校验并消歧]
  W -->|空则仅略过此项| M
  P --> M
  S --> M
  M --> D[受理后生成实际声明与调用表]
  Z --> R[通用预算与推理]
  D --> R
  R --> Q{模型请求工具}
  Q -->|是| E[Pi 参数校验和并行执行]
  E --> F[校验结果与引用，按原调用序提交]
  F -->|成功续调| R
  F -->|失败或取消| X[既有停止路径]
  Q -->|否| Y[正常完成或按原因停止]
```

1. 引用格式见[定义](contracts.md#agent-definition)。只有 tools 中的名字可以构造候选。空数组时不构造工具专用目录、参数、模型名或技能助手。变量和关键词如需同一存储列，仍仅请求各自模式。动态关闭时也能只绑定工具。
2. World 从已绑定的只读目录建立 Map。工具名称 read_materials，参数为严格对象 `{"ids":["boat","captain"]}`，有序非空字符串数组。沿用 reader 的结果复验与展示，按请求顺序逐项返回 ok 或 unavailable。空目录不建立候选，不消耗工具预算。有结果时沿用分类正文格式和原文，不允许借参数读取目录外材料。插件工具从清单生成严格对象参数，调用 `tools[name]`。所有候选保留原 execute、display、validateResult、compact、beforeCommit 中实际存在的方法。以读取 boat、缺失 ID 为例，结果 data.items 为 `[{id:"boat",status:"ok",content:"原文"},{id:"missing",status:"unavailable"}]`，text 以原 format 和空行组合，references 仅含 boat。重复 ID 继续逐项处理。
3. Skills 仍由 [discovery](../../apps/server/src/platform/skills/discovery.ts) 发现元数据。定义的 skills 是显式主文有序列表，沿用显式请求可选 disableModelInvocation 技能的规则。保留 discovery 的名称、描述、路径、修订、禁用自动调用标志和目录展示。执行沿用原 explicit=true 的目录行为，主文已提供，不额外将未选技能目录送模。安装新技能不自动扩展定义。复用 [composeSkills](../../apps/server/src/platform/skills/tools.ts) 读取选中主文、构造文件范围、脚本调度与修订校验。直接返回主文和已选助手候选，取消合成 Provider。`tools:[]` 可保留显式主文；`skills:[]` 不加载任何文件，显式引用无目标助手是无效组合。全部技能被全局过滤时助手随之跳过。可用技能无脚本却显式选 run_skill_script 时报告不可用。关闭助手时主文不能提示模型可使用该助手。禁止路径穿越及未选文件、旧实例和修订。
4. 调用准备按配置顺序做唯一校验与模型名消歧。沿用 [modelName](../../apps/server/src/platform/agent/tools/model-name.ts) 可读后缀及长度上限 64，歧义与内置项用带类别、原命名空间和原名的规范元组计算原有哈希后缀。拒绝最终重名，不因顺序改名。世界使用稳定 builtin 标识生成名称，记录原安装。`tools/select.ts` 在原受理后位置将有序候选转换为 `Map<modelName,{ref,declaration,tool}>`。声明和实现来自同一候选，不查目录、不调用第二遍提供方。
5. 保留 [Pi 循环](../../apps/server/src/platform/agent/inference/driver.ts) 对模型输出、工具名、调用 ID、参数 schema、并行执行、事件和中断的处理。普通结果不能静默截短。可压缩结果在批次内先保留最小结果、再按原顺序决定实际交付，最终结果才写引用。结果结构与显示按 [invokeTool](../../apps/server/src/platform/agent/tools/result.ts) 校验。
6. 历史按 assistantEntryId、toolCallId、order、原模型名和 UsedTool 严格配对。世界成功项附 `{source:'world',sourceId:'inn-local',refId:'character:captain'}`，未读及失败项无引用。技能助手的调用来源为 sr.skills，内容引用归真实插件，refId 沿用含类别、技能名、修订和路径的键。插件不能自报别人的引用。有效历史只读取已提交成功引用，不重新执行工具或要求插件仍然安装。当前模式互斥，正常同一材料不会同时以两种模式加载，同一安装替换内容后切换加载模式时，既有窗口的同键成功引用仍应抑制重复。不同安装不互相抑制，摘要覆盖后可再次命中。
7. 正常续调使用原调用表、同一历史窗口和已提交结果。失败保留已写事实，按已有工具错误与停止规则处理。新增 World 工具仅在 World 的描述表、实现、按需读取和对应测试增加一项。内置引用 name 按目录校验，不把具体工具枚举写进 Agent。

<a id="failures"></a>
## 7. 错误、数据与观测

| 阶段 | 处理 | 验证点 |
| --- | --- | --- |
| 受理前 | 非法请求、无效定义、无效引用、缺少显式能力、错误来源、绑定异常、必需变量缺失、非法动态贡献、取消均失败。合法空集合不失败 | 无 Run、无模型请求、无遗留租约 |
| admit | 保留现有去重与 fits 计算。显式技能超限在现有接纳回调报告失败，不能以删选中主文来达成预算 | 仅调整显式选择被静默丢弃的结果；不另算世界预算 |
| accept | [记录器](../../apps/server/src/platform/threads/record.ts)核对窗口、凭证、取消，原子提交；失败传播 | 无半轮、无提前发布 |
| 受理后 | 完整模型预算在原 assemble 时计算，压缩失败、超限、异常模型输出、工具失败或中断依现有 stopReason 结算 | 已有 Run、记录与用量保留，无假完成 |
| execute | 同一准备与预算，错误直接返回调用方 | 无持久化 Run、摘要或正式轮用量 |
| Hook 和观测 | 通知异常隔离，已完成的独立提交不回滚，后台失败不改主叙事 | 原实例和目标，超时释放，删除后拒绝写 |

必要调整仅在输入及结果边界。现 [bind/invoke](../../apps/server/src/platform/agent/provider.ts) 吞掉方法异常、[绑定层](../../apps/server/src/platform/session-runtime/bind.ts) 遇到失败可继续少一个来源、[技能接纳](../../apps/server/src/platform/skills/tools.ts) 可丢掉选中的主文。明确选中的依赖失败需沿同一阶段抛出，防止无提示改写配置。保持 [预算](../../apps/server/src/platform/agent/inference/budget.ts) 的输入与输出限制、0.9 阈值、历史分组、压缩和最新批次保护，不新增预估通道。首次完整预算失败仍可能已有正式轮。通用来源调用保留现有 10 秒阶段上限、调用方取消、实例失效、QuickJS 和模板各自的更紧限制。清理监听器、阶段端口及 Worker；工具执行沿用任务和沙箱自身期限。

**通用写入以当前实现为准。** [drafts](../../apps/server/src/platform/threads/run-data.ts) 受理前仍分提交 Hook/变量共享层和动态覆盖层。保留与提交并行、版本冲突和已关闭阶段拒绝的规则。仅正式受理才提交。为避免分区错位，草稿 open 与 record.accept 的动态成功列表都用同一实际来源编码，命名空间仍按 plugin/完整插件ID 定位。动态层依现有成功来源列表，不能因移除世界逻辑删掉该机制。沿用 prepare 对成功返回的来源记账，空数组、临时或全部被历史去重不等于来源抛错。符合条件的写入各按原契约提交。受理后 Hook 以原轮端口定向访问，删除后失效。PluginData 独立事务，工具或回调后续失败不撤销既有成功写入。没有跨插件补偿。

**观测**　复用 initial、context、tools、budget、compact、hook、implementation 与历史详情。记录 agentId、修订、实际来源、实例、阶段、顺序、耗时、调用次数、命中与过滤原因、最终采用情况及失败码。区分 notSelected、disabled、unavailable、invalid、empty、deduplicated、bound、called、committed。仅为本次相关项生成详细诊断，不为所有未选插件启动脚本或读正文。不开观测时无额外全卡复制；连接密钥、宿主凭证和私有数据不写入诊断。
