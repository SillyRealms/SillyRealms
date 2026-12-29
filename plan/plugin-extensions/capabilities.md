# 一次选择与内部能力契约

[主文](design.md) · [公开格式](contracts.md) · [十个场景](examples.md) · [实施与验收](tasks.md)

本页定义调用准备、渲染、动态贡献和工具执行。类型片段描述目标签名，省略现有 import 和诊断参数。只在平台内部使用。插件包只实现清单中声明的平级方法。

<a id="identity"></a>
## 1. 提供函数、业务身份与运行事实

```ts
type ProviderType = 'world' | 'plugin'
type ProviderRef = Readonly<{providerType:ProviderType, providerId:string}>
type Reference = ProviderRef & {refId:string}
type UsedTool = (ProviderRef & {name:string}) | {builtin:true,name:string}
```

[Contracts](../../packages/contracts/src/plugin.ts) 持有唯一的 ProviderRef 类型与严格校验器。世界使用实际安装 ID，插件使用完整的 publisher/name。两者在 JSON 中分别为 `{"providerType":"world","providerId":"world-001"}`、`{"providerType":"plugin","providerId":"alice/weather"}`。工具的两个分支互斥。平台技能助手没有单一内容所有者，使用仅表示平台操作的 builtin 标记。工具读取哪一个插件的文件，就为该文件单独记录 Reference。模型供应商、安装渠道、插件清单 ID、模型名、实例令牌和调用 ID 各有用途，均不另作业务归属。

- 动态消息、历史、UI、资源、执行跟踪与绑定都携带这两个字段。嵌套在记录中时用 provider:ProviderRef。业务层不同时维护 origin、source、sourceId、ownerKind、ownerId。插件依赖为字符串，预设不接触这些内部结构。
- 仅在 Threads 存储边界将 Context 的 entries.role 写成 `providerType + ':' + providerId`。例如 `world:world-001`、`plugin:alice/weather`。读时按第一个冒号拆分，校验类型和完整余串，ID 遵循所属领域的原校验，拒绝未知类型、空值、非规范值及旧格式。Context 的 payload 保留 key、title、detail 和 message.role=user。工具 JSON 原样保存结构化引用。普通消息 role 与压缩记录不走此编解码。
- [窗口](../../apps/server/src/platform/threads/history/window.ts)、详情、历史分页和脚本返回结构化对象，不把数据库 role 传给作者。Context 查询按 ProviderRef 过滤，普通 message 才使用消息角色。游标绑定筛选值、Thread 和边界。内存中用按类型、ID 和局部键分层的 Map 或不可歧义的元组键。不能靠对象引用相等、分隔符拼接或目录显示名比较。
- 四种事实分开记录。声明来自 world/capabilities 与已验插件目录。可用性由世界绑定、安装状态、开关、加载及内容决定。选择只有 useWorld 和 plugins。真正绑定、变量读取、消息采纳、工具声明、模型实际调用、文件成功交付再分别记账。Hook 和 UI 有各自的入口。

```mermaid
flowchart LR
  B[Session Runtime 读取一次定义] -->|开启世界| W[worldProvider]
  B -->|显式插件依赖| P[pluginProvider]
  W -->|世界安装身份| U[有序能力]
  P -->|各插件实际身份| U
  P --> S[过滤后的技能元数据]
  S --> T[按需读文件及执行脚本的内置工具]
  U --> V[有依赖的变量]
  U --> C[世界优先的动态回调]
  U --> M[工具候选]
  T --> M
  V --> A[通用 Agent]
  C --> A
  M --> A
  H[独立订阅] --> E[实际事件分派]
```

## 2. 内部 TypeScript 契约

复用 [Scope、Body、ToolCandidate 和贡献](../../apps/server/src/platform/agent/capabilities.ts) 及 [Binding](../../apps/server/src/platform/session-runtime/extension.ts) 的目标与阶段信号。以下片段使用现有模型、历史、JSON、技能与声明类型，省略 import。脚本实现[公开方法](contracts.md#manifest)，无需感知 Provider。

```ts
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
type Dynamic = (scope: Scope, render?: Render,
  report?: (key: string, decision: string) => void) => Maybe<readonly Contribution[]>
type ToolResult = { text: string, data?: JsonObject, summary?: string,
  references?: readonly Reference[] }
interface ToolCandidate extends Declaration {
  execute(args: JsonObject, signal: AbortSignal, callId: string): Maybe<ToolResult>
  compact?(): ToolResult
  beforeCommit?(result: ToolResult): ToolResult
  validateResult?(result: ToolResult, args: JsonObject): void
  display?(result: ToolResult): { label: string, summary: string }
}

interface CapabilityProvider {
  readonly provider: ProviderRef
  readonly variablePath?: readonly string[]
  readonly bodies?: readonly Body[]
  readonly toolNames?: readonly string[]
  current?(): boolean
  variables?: Variables
  dynamicContext?: Dynamic
  tools?(scope: Scope): Maybe<readonly ToolCandidate[]>
}
```

Scope 由通用 perform 构造，target 含 threadId 和 throughEntryId。准备层选定来源与所需方法，执行层只调用已交付的闭包。变量路径包含根名，动态下标以其最长可知前缀表示。Body 的 key 为来源内键，常驻正文带完整变量路径，动态正文按键读取。脚本拿不到渲染器。候选工具、动态方法和变量入口按实际选择交付，空分项无需空实现。技能助手通过 builtinTools 单独传入。

### World 按安装绑定一次

```ts
const worldProvider = createWorldProvider(store)
const part = await worldProvider({
  binding, sessionId, threadId, history:history.reader,
  runData:history.runData, input, signal, languageName,
  paths:[['world','user','name'],['world','state','run']]
})
```

[实现](../../apps/server/src/world/capabilities/index.ts)在同一安装修订下按路径固定本次只读结果，组合 [materials](../../apps/server/src/world/capabilities/materials.ts)、[variables](../../apps/server/src/world/capabilities/variables.ts)、[mention](../../apps/server/src/world/capabilities/mention.ts) 与 [reader](../../apps/server/src/world/capabilities/read-materials.ts)。fresh 只含提前排除后仍可注入的条目。即使 paths 为空仍可有动态正文和按需目录。无可读目录时不返回 tools 方法。useWorld=false 时跳过整个投影及函数。

### Plugins 按每个有效依赖取本次绑定

```ts
// 在插件实例建立时保存闭包。snapshot 读取该实例当前有效的分项。
const source = pluginProvider(bundle,worker,pluginData,instanceId,snapshot)
// 调用时仅使用从租约拿到的同一实例，不按 ID 重新定位文件。
const result = source.bind?.(target, {
  executionId,threadId,signal,mode:'run',instanceSignal,world,
  need:{includeVariables:true,includeContext:false,
        completion:false,toolNames:['forecast'],skillNames:[]},
  variablesRunData
})
```

[脚本适配器](../../apps/server/src/platform/plugin-runtime/capabilities.ts)将清单映射为插件实例的 Source 端口。端口只服务真实插件。result.provider 使用同一 CapabilityProvider 接口，另行返回技能句柄、完成回调和修订。其工具保持清单顺序，变量和动态方法分别使用 phaseData。调用时才执行 script.call，路径为 `['variables']`、`['dynamicContext']`、`['tools',name]`。工具按调用信号运行。插件只报 refId，由宿主附加 ProviderRef。技能目录取自同一已验插件包，复用租约，交给 Skills 单次汇总。纯技能、纯定义、纯 UI 或仅 Hook 的包无须制造空回调。宿主验证实际来源与输入相符，拒绝错源、重复或未声明的方法。

## 3. 一次选择与生命周期

```mermaid
flowchart TD
  I[严格请求，必填 agentId] --> D[读取一次完整定义和修订]
  D --> H[固定订阅、目标和历史窗口]
  H --> W{useWorld}
  W -->|开启| C[世界匹配并提前过滤]
  W -->|关闭| V[指令依赖]
  C --> V
  V --> B[展开存活正文和常驻正文依赖]
  B --> P[按 plugins 校验和核对开关]
  P -->|依赖错误| X[受理前失败并释放]
  P -->|有效| L[复用本次实例和租约]
  L --> O[世界优先、插件按列表、技能工具在末尾]
  O --> A[一次绑定交付 Agent]
  A --> F[任务结束释放，后台持有独立租约]
```

1. [bind.ts](../../apps/server/src/platform/session-runtime/bind.ts) 是唯一能力选择点。入口检查请求，解析库或包内 ID，读取一份不可变定义与修订。包内读取和租用在同一同步段内完成，不自动获得该包的任何推理能力。Agent 只读 id、name、instructions 和 context，不再 parseDefinition 或 restrict。无会话执行仍先验证定义，只有 useWorld=false 且 plugins 为空的纯指令定义可直接取得空集合。
2. Plugins 按事件索引捕获适用订阅。正式调用取得写凭证与历史后按原时机发 UserPromptSubmit。通知不保证最终受理。原调用的插件目录版本、启用和分项快照贯穿本次执行。世界先按固定窗口取得匹配结果，排除无效材料，再按第 4 节合并依赖。
3. 对照预设 plugins 逐项解析一次，维护有序条目和按 ID 查询的 Map。逐一验证变量的字面插件 ID 是否已在此集合。只对有效实例交付变量、动态方法、工具和技能。没有变量引用时也能使用其动态方法、工具和技能。模板只缩小变量求值范围，不扩大依赖。按定义所属、独立订阅和实际能力取实例并集，每个实例只持一份调用租约。
4. 只用 bindText 取得一次模型句柄，不提前发模型请求。保留 perform 内统一创建 Scope 的位置。按 World、插件列表顺序串行调用已选方法，工具保留包内声明顺序，技能助手最后追加。受理前统一验证模型名、候选和参数声明。
5. 保留 [hooks.ts](../../apps/server/src/platform/session-runtime/hooks.ts) 的调度，由 [plugin-runtime/instances.ts](../../apps/server/src/platform/plugin-runtime/instances.ts) 管理活动实例、订阅索引、任务租约与退役。当前实现附在同一安装项，退役集合只存仍被使用的旧实例。同步取得引用或按已捕获令牌获取，失效时不得按同 ID 换实例。更新或停用禁止新获取，旧调用按原快照结束。回调另持租约，阶段完成、超时、取消后端口即时失效。finally 释放写凭证、任务租约、监听器，文件读者退出才清理旧包，关服取消并等待退出。

```ts
const plan = selectExecution(reg,target,definition,'execute',services,initial)
try {
  const selected = await bind(plan,target,{threadId,executionId,mode:'execute',signal},
    input,history,history?.runData,initial)
  const model = await services.bindText(modelId,signal)
  selected.check()
  return await execute({executionId,definition,model,history,signal,input,
    providers:selected.providers,builtinTools:selected.builtinTools,options,hooks})
} finally {
  plan.release()
}
```

<a id="dependencies"></a>
### 选择、不可用与错误

| 输入与场景 | 结果 |
| --- | --- |
| useWorld=false | 无世界推理读取。必需 world 访问按正常变量缺失失败，受保护访问可取默认值。会话历史、UI、脚本绑定 ID 与 SDK 不变 |
| useWorld=true，无世界绑定 | 按明确依赖缺失在受理前失败，不猜测安装。存在绑定但无匹配或按需资料是合法空结果 |
| 插件未列入 | 无推理参与。可独立持有 UI、订阅或定义租约。模板引用该插件报告未声明依赖，即使已安装启用或用了可选链 |
| 已列入但未安装或已卸载 | 正常依赖错误，标出列表位置和 ID，预设不变。不补装、不删项、不回退 |
| 已列入但整包关闭 | 沿用关闭项跳过规则，无推理能力。其包内定义不可调用。已安装副本独立可读 |
| 已启用但加载失败、未知变量声明 | 依赖不可用或引用无效，受理前失败。安装可用性与开关分开报告 |
| 分项关闭 | 仅跳过对应项。变量已声明且依赖已列出时，关闭后必需读取失败，受保护读取可用默认值 |
| 合法空集 | 无工具、无匹配、无技能或返回 [] 都可执行。目录未被调用不记成功读取 |
| 有会话且 useWorld=false | 可组合启用的插件。无会话显式要求有效会话能力时报告 SESSION_REQUIRED |

<a id="templates"></a>
## 4. 模板与实际读取范围

### 4.1 编译和依赖

[compiler.mjs](../../apps/server/src/infra/templates/compiler.mjs) 继续使用 EJS 分词、Acorn 的 AST 和现有插值包装。编译产物同时返回已插桩代码和只读依赖清单，位置及保护条件编入 __read。编译器进程内缓存以模板文本为键，代码换版时重建，沿用大小上限，不缓存求值结果。定义入口和卡片导入共用校验，旧根只在作为自由变量使用时拒绝，字符串、正文和注释不受影响。

```ts
type Compiled = {
  code: string
  paths: readonly (readonly (string|number)[])[]
}
```

| 表达式 | 可预知依赖、访问及限制 |
| --- | --- |
| `world.openingId` | 该表达式本身只读存档绑定，关键词与工具目录的检查另计 |
| `world.user.name` | 绑定加当前角色投影，按当前选中 ID 取 id/name |
| `world.characters[i++].prompt` | characters 分支，动态下标按原执行顺序只求一次。静态分析不执行 i++ |
| `world.lorebook.entries.map(e => e.prompt)` | 常驻世界书集合，枚举或高阶函数按集合准备，正文由 getter 触发 |
| `world.state.session.find(x => x.id === 'lesson')` | 该作用域的定义和值，不顺带读取 global |
| `world.state.run.find(x => x.id === 'gold')?.value` | 启用世界时按当前目标窗口读取 run 定义与最近值，不能指定轮次或切换 Thread |
| `variables['demo/list'].items[index]` | 需显式依赖 demo/list 并声明 items 字段；插件回调最多一次，内部下标合法 |
| `variables[id]`、直接枚举 variables 或别名绕过首层 ID | 编译拒绝，报告节点和位置。允许先取得明确插件下的对象再做局部操作 |
| `world[key]`、整体传入 yaml、解构或别名无法确定更窄范围 | 保守选择可见世界变量子树，根无法收窄时允许整个公开投影，仍不包含 UI、未公开材料和插件目录 |

依赖分析覆盖可选链、方法调用的接收者、computed key 中嵌套的独立依赖、局部作用域遮蔽和多段 EJS。保留 this、短路、条件、转义、共享指令局部变量及求值顺序。插桩不得把 getter、索引、函数调用执行两次。禁止用正则扫描脚本文本，禁止求值试跑后重放。提示词不能通过 globalThis 的动态别名或运行时拼接扩大已绑定的根。缺值错误带 nodeId、可选 bodyId、完整访问路径、首个缺失位置、行列。

### 4.2 从依赖到投影

1. 读取启用指令的编译依赖和第 5 节过滤后的动态正文键。对 World 的路径请求按列投影，避开 [capture](../../apps/server/src/world/read/index.ts) 总是调用 worlds.content。只读 openingId 时变量部分仅取绑定，user.name 再取选中角色。状态描述含姓名占位时补玩家名。useWorld 开启始终需要检查关键词规则与可读目录，不能承诺只读开局一列。关闭时既不查规则与目录，也不展开任何世界正文。
2. 在同一安装修订下，按 [worlds.ts](../../apps/server/src/world/store/worlds.ts) 的独立 JSON 列用 json_each/json_extract 筛选。按 order 和声明序取常驻集合，尽量按静态下标或字段缩小 prompt 范围。材料动态索引无法缩小时取相应子树。JSON 列仍可能扫描，验收统计查询列、返回行和宿主实际接收字节。
3. 对可能被读到的 always 正文和命中正文收集嵌套模板依赖。按材料键访问一次，静态前缀可缩小时只取对应条目。遇到循环依赖只停止静态展开，实际递归由 Worker 报错。插件变量返回 JSON 数据，不当作模板再编译。onDemand 原文、never、禁用条目、用户输入、历史和摘要均不参与依赖展开。
4. 采用正向合并。以启用指令和仍需注入的材料为根，用队列遍历可达常驻正文。按根、插件 ID 和路径归并，保留诊断的节点及引用点。先丢弃被抑制的根，再求并集，禁止从共享集合减掉一整份被过滤材料的依赖。按世界优先及插件顺序只求值有需求的变量方法，每个最多一次。未声明键、危险键、访问器、循环或非 JSON 值拒绝。普通 JSON 不二次编译。
5. **取值粒度的限制**　EJS 可执行任意条件。静态可达依赖是上界，包含同一启用节点的未走分支或动态数组内若干未取条目。变量方法可能因此提前执行，也可能产生其声明范围内的 RunData 草稿。真实读取只在 Worker 中记账，未读的常驻正文不求值。宿主只按静态依赖向模板 Worker 内的同步 QuickJS 提交数据，不为任意属性访问引入跨线程同步 RPC。测试必须分别报告预取和实际访问，不把静态依赖计作实际使用。
6. 预检只缓存编译产物，未命中或已过滤正文在调用期不提取依赖、不校验它的跨包引用、不调用变量方法、不渲染。所有变量和工具投影固定于本次修订，跨异步边界复验。按需工具可持本次服务端只读正文，目录不含正文。受理后不换卡取值。

**共享变量回归**　指令和命中 B 都使用 weather.description，已提交 A 也用它并独占 memory.note。即使 A 被过滤，weather 仍调用一次，memory 变量零调用。移除 B 后指令仍可读。若仅 A 引用未声明的 memory，已过滤时不报错，摘要覆盖 A 后再次命中才对活跃正文报依赖错误。显式写入 plugins 的缺失包始终独立校验。

<a id="run-read"></a>
### 4.3 最近一次实际保存的 run 值

1. 在上述依赖合并后，只有 useWorld=true 且路径包含 `state.run` 或覆盖它的上级子树时才准备该分支。仅访问 global、session、openingId 或被提前过滤掉的正文不会触发它。先按安装修订读取所需定义。run 未定义或为空直接给 `[]`，不读 RunData。
2. 准备层将当前授权目标的 [ThreadHistory](../../apps/server/src/platform/threads/types.ts) 的只读 `runData(namespace)` 以绑定函数交给 World。World 选择[内部键](design.md#opening)。读取函数只在 World 投影准备阶段可用，不进入通用 Scope、模板、脚本或工具实例。在一次调用内取一次，冻结校验后的结果，供指令、常驻及关键词正文共享。run 使用写凭证的初始历史，execute 使用自己的只读窗口，均不读本次草稿。调用者不能给模板传 runId 或读其他 Thread。
3. [windowAt](../../apps/server/src/platform/threads/history/window.ts) 已把 throughEntryId 解析为该条所属的 **runs.seq** 上界，空窗口为 0。复用 [reader](../../apps/server/src/platform/threads/run-data.ts) 的 `page({key:'state',limit:1}).items[0]`，从 [dataRows.page](../../apps/server/src/platform/threads/store/run-data.ts) 按 session、thread、上界、namespace、key 过滤后按 runs.seq 降序。保留现有 limit+1 探页，至多返回两条存储行给 reader，只解析一个值。不用无上界的 readRunData，不以 entries.seq、更新时间、摘要覆盖范围或当前页首轮替代。空白轮、工具轮和只写其他键的轮自然跳过。
4. 有定义但该线程从未保存时，沿用 [fields](../../apps/server/src/world/capabilities/variables.ts) 的缺值表示，按定义顺序给出字段元数据并省略 value。不要使用另一线程、开局默认值或当前卡片重新生成值。实际有行时沿用 [snapshot](../../apps/server/src/world/state/schema/run.ts) 校验 `{values}` 的完整键集和每个值，损坏直接在受理前报错，不向前寻找另一合法行。所有作用域使用同一个 fields 投影。返回 id、type、description、可选 rules、存在时的 value，描述和规则保留姓名替换。约束参与校验，不额外输出 min/max、runId 或 version。
5. 例见[开局及跨轮读取](examples.md#opening-example)。窗口之外的新增轮不可见，窗口失效按原调用错误处理。读取时已提交的值仅在此次求值固定，窗口不承诺隔离同轮随后更新。压缩不改变 run_data，删尾后由外键和下次查询自然决定结果，无复制、补写或恢复流程。

```ts
// world/capabilities/variables.ts，paths 已经过滤和合并。只需要 reader.page
function projectRun(defs: readonly StateDefinition[], read: (ns:string)=>Pick<RunDataReader,'page'>) {
  if (!defs.length) return []
  const row = read('world').page({key:'state', limit:1}).items[0]
  return fields(defs, row ? snapshot(row.value, defs) : {})
}
```

成本取决于距最近匹配行的轮数。已有 runs_page 与 run_data 主键支持逆序探测，仅开局有值时仍可能扫描整个 Thread 的轮索引。通过执行计划、扫描量、传输字节和耗时验证，禁止遍历消息正文或逐轮发起宿主查询。不为该场景增加状态表、指针或缓存失效机制。

### 4.4 Worker 与正文

```ejs
<%- world.user.name %> 在 <%- world.openingId %> 登场
<%- yaml(world.characters) %>
<%- yaml(world.lorebook.entries) %>
<%- yaml(world.resources) %>
<%- yaml(world.state.global) %>
<%- yaml(world.state.session) %>
<%- yaml(world.state.run) %>
<%- variables['alice/notes'].title %>
```

上例假定启用 World 并显式依赖 alice/notes。标准模板只迁移现有明确引用的玩家、角色和世界书，不增添任何状态表达式。world.system.language、user.id/name、openingId、characters、lorebook.entries、resources、state.global/session/run 共用或沿用 [project](../../apps/server/src/world/capabilities/variables.ts) 的字段及数组形式。资源变量只提供模型所需的类型、提示词和条目 ID 等原有字段，UI 资源元数据不自动暴露。

- [prepare](../../apps/server/src/platform/agent/context/prepare.ts) 按 variablePath 写入空原型根，拒绝重复路径。`renderTemplates({nodes,data:{world,variables},bodies},signal,...)` 只携带已选数据。无世界时 world 为未绑定值，插件根只有显式依赖且需读取的键。指令、角色及世界书正文调用相同 renderer。开局姓名替换仍走原占位符。
- [Worker](../../apps/server/src/infra/templates/worker.mjs) 按根参数遍历 JSON 属性，保留深冻结、yaml、EJS 转义、非模板快路径与队列取消。先安装正文 getter 再冻结，按完整路径定位。首次读 prompt 在独立材料作用域递归渲染，复用当前数据，沿用材料尖括号转义及既有格式包装。同一 render job 内缓存正文，跨 job 共享本次变量值，不承诺跨 VM 共享局部变量。保留循环栈、48 MiB VM、输出 4 MiB、1.5 秒求值期限和宿主 5 秒超时。
- `0`、false、空串、null 不等于缺键。受保护读取如 `variables['alice/notes']?.title ?? '无'` 在已知但被关闭时可走默认分支。未安装插件的显式依赖按无效引用处理。实际必需字段缺失时保留定位并使本次准备失败，取消当前实现吞掉缺值后输出空片段的路径。Worker 返回错误时也带 issues，宿主在抛错前登记诊断。禁止在缺值时自动补另一个插件或执行旧语法。
- 观测分别记录静态依赖、实际 getter/属性访问、渲染节点输出字节、最终贡献与请求消息位置。读了值用于条件不代表值本身送模。任意 EJS 变换无法可靠反推单字段文本，不宣称逐字归因。无观测时不额外拷贝模板数据。

## 5. 动态 Context、去重与历史

```mermaid
flowchart TD
  H[固定 throughEntryId 与有效范围] --> W{useWorld}
  W -->|开启| M[匹配关键词得到材料键]
  M --> D[共用有效 Context 身份查询]
  D --> T[只查剩余键的成功工具引用]
  T --> R[读取存活正文]
  W -->|关闭| V[合并指令与可达正文依赖]
  R --> V
  V --> L[校验显式依赖并求值一次]
  L --> I[渲染指令]
  I --> C[同一阶段按顺序返回 World 与插件贡献]
  C --> A[admit 复用同一去重查询]
  A --> P[临时项只供本次推理]
  A --> S[持久项在正式受理时提交]
  S --> B[原有预算和历史压缩]
  P --> B
  B --> N[下一次调用按新范围判断]
```

关键词匹配与排除阶段只使用近期对话及以下两个查询函数。seen 由 Agent 的通用去重实现创建，successfulReferences 由 Threads 的窗口提供。二者经调用准备层传递，World 不导入历史存储，Agent 不认识任何材料类型。prepare 与 admit 复用同一调用对象，跨轮不缓存。以下为 World 内部的筛选顺序。

```ts
const pending = matchKeywords(rules,input,rules.length ? history.recent(2) : [])
  .filter(row => !seen(provider,row.key))
const delivered = pending.length
  ? successfulReferences(provider,pending.map(row=>row.key))
  : new Set<string>()
const freshKeys = pending.filter(row=>!delivered.has(row.key)).map(row=>row.key)
const fresh = freshKeys.length ? readBodiesInOrder(freshKeys) : []
```

1. 世界书先于角色，各类按 load.order 稳定排序。当前原始输入与 `history.recent(2)` 的可见对话参与区分大小写的 includes。空白词不命中，排除词优先，all 用 every，其他用 some，无关键词不命中。按 `character:<id>` 或 `lorebook:<id>` 保留首项。
2. **有效历史只用一套规则。** 从 [dedup.ts](../../apps/server/src/platform/agent/context/dedup.ts) 提取本次调用共享的 `seen(provider,key)`。首次需要时通过 [window](../../apps/server/src/platform/threads/history/window.ts) 的 contextIdentities 遍历 [effectiveRanges](../../apps/server/src/platform/threads/history/boundary.ts)，按 ProviderRef 和 key 建只读集合，只查身份字段。World 对固定 dedup=true 的命中项先用它排除已注入键。admit 仍对所有 dedup=true 项调用同一函数，复用同一集合。当前批次、未提交数据不加入，临时项不持久化。插件动态方法不预判返回键，仍按原语义执行后去重。
3. **只读成功引用。** 原 [mention](../../apps/server/src/world/capabilities/mention.ts) 用 page 读取整个 toolResult。改由 Threads 在同一冻结窗口提供内部 `successfulReferences(provider,refIds)`，复用相同 ranges，空集直接返回。限定 session、thread、seq 区间、message/toolResult、ext_data.tool.status='success' 且 payload.message.isError=false，按 json_each(payload,'$.references') 的 providerType、providerId 和候选 refId 匹配，只投影去重后的 refId。候选以绑定的 JSON 数组或受限批次传入。只认已提交的成功引用，失败、缺失、过大占位项和目录均不算。不向插件增加 SQL 或查询权限。使用现有范围索引，验证查询计划和零正文传输。压缩保留区间仍有效，摘要覆盖后两种键都可重新命中。
4. 将 [mention](../../apps/server/src/world/capabilities/mention.ts) 的纯匹配、排除和命中诊断留在 World，绑定时执行一次。只给存活键取正文和分析依赖；受理前由原 [prepare](../../apps/server/src/platform/agent/context/prepare.ts) 串行 await 动态回调，先 World，后 plugins 顺序，每个来源保持其返回顺序。World 调 `render(keys,signal)` 取得正文，空白跳过。维持 `<material kind="character" id="c1">`、换行、`【角色 · 名称】`、换行、正文及结束标签的原格式，世界书用 lorebook 和「世界书」。保持原 escapeUTF8 位置、标题回退、detail 为全部配置关键词用「、」连接。世界贡献固定 history、dedup=true。插件决定自己的 retention 和 dedup，缺省 dedup=false。
5. 逐来源校验整批。模型消息的 `message.role` 为 `user`，持久行 `type=context`，`entries.role` 按[身份编码规则](#identity)写入。正式 accept 只保存被接纳的 history 贡献，按序在用户输入前写入。临时 execute 的全部贡献仅在内存。temporary 可参与本次续调，不进入持久历史、摘要或 /context。预算组装顺序沿用 instructions、已有摘要、保留旧组、本轮动态项、输入、本轮之前的工具组和最新批次。压缩不重新执行 Provider，下一次窗口不再覆盖的键可再次命中。关闭世界不删除任何已提交消息或历史工具结果。没有世界命中且没有需去重的插件贡献时，不为去重读取历史。

**/context** 使用 [当前接口](../../apps/server/src/api/routes/threads.ts) 按 Thread 读取当前有效范围、按来源与键分组，按 entryId 懒读正文并再次核对有效性。列表批量解析本地化插件名、世界名，未知已卸载来源显示原 ID，损坏来源或无键记录报错。保留排序、展示及现有翻阅交互。[contextList](../../apps/server/src/platform/threads/history/contexts.ts) 当前按范围读元数据，没有 HTTP 分页参数，勿误写为分页接口。历史 reader 的游标分页与弹窗分开。保留平台专用桥，不开放给组件。

## 6. 工具、加载模式和技能

[加载校验](../../apps/server/src/world/content/validation.ts) 已共用 load schema，要求 onDemand 有 description，角色另要求非空 prompt；导入还拒绝角色与世界书条目 ID 相撞。[候选筛选](../../apps/server/src/world/capabilities/materials.ts) 原先只在 onMention 加入角色，[读取工具](../../apps/server/src/world/capabilities/read-materials.ts) 还会拒绝非 lorebook 项。两处必须一起调整。

| 加载模式 | 角色与已启用世界书的统一行为 | 对现状的影响 |
| --- | --- | --- |
| always 或省略 | 进入对应变量集合，按 load.order 稳定排序，是否展示正文由模板决定 | 保留 |
| onMention | useWorld 开启时由关键词触发，正文经模板求值 | 保留 |
| onDemand | useWorld 开启时进入可读目录，模型依据 description 调用，按 ID 返回作者原文 | 新增角色可读，世界书原文语义保留。目录和模型预算可能增大 |
| never 或已禁用条目 | 无资料正文、自动贡献或目录 | 保留。当前玩家身份和 UI 角色展示独立 |

**onDemand 采用原文契约。** 目录按 load.order 稳定排序，同序先世界书再角色，各自保留声明次序；只列有正文、有有效描述的可读条目，字段为 id、name、description、kind。ID 仍在整个世界唯一，参数无须新增分类。工具描述说明两种资料，目录不得包含 prompt。按需原文保持未执行 EJS 和姓名占位符的现行语义。作者需要变量参与时使用支持模板的常驻或命中正文。本次不在受理后的工具中执行新模板或追加变量绑定。新增角色目录会让原本不可读的资料可被选取，作者必须审核，隐藏内容使用 never。

```mermaid
flowchart TD
  W[已启用世界且有按需资料] --> T[World 工具]
  P[有序有效插件依赖] --> U[开启的清单工具]
  P --> S[可由模型调用的技能]
  S -->|非空| K[读取工具及有脚本时的执行工具]
  T --> A[按序合并候选，校验消歧]
  U --> A
  K --> A
  A --> M[受理后转为调用表，允许空集]
  M --> B[原预算与模型请求]
  B --> Q{请求工具}
  Q -->|是| E[参数校验与原工具循环]
  E --> R[按序提交结果及成功文件引用]
  R -->|续调| B
  R -->|失败或取消| Z[按原语义停止]
  Q -->|否| O[完成或按原因停止]
```

1. 按 World 工具描述顺序、plugins 数组和包内工具声明顺序、平台技能助手顺序拼接。没有可用项时不生成声明。禁用插件工具分项只影响本插件声明的工具，技能文件和脚本按对应技能开关过滤。
2. World 从已绑定的只读目录建立 Map。工具名称 read_materials，参数为严格对象 `{"ids":["boat","captain"]}`，有序非空字符串数组。沿用 reader 的结果复验与展示，按请求顺序逐项返回 ok 或 unavailable。空目录不建立候选，不消耗工具预算。有结果时沿用分类正文格式和原文，不允许借参数读取目录外材料。插件工具从清单生成严格对象参数，调用 `tools[name]`。所有候选保留原 execute、display、validateResult、compact、beforeCommit 中实际存在的方法。以读取 boat、缺失 ID 为例，结果 data.items 为 `[{id:"boat",status:"ok",content:"原文"},{id:"missing",status:"unavailable"}]`，text 以原 format 和空行组合，references 仅含 boat。重复 ID 继续逐项处理。
3. **取消强制注入技能主文，属于协议变更。** 复用 [discovery](../../apps/server/src/platform/skills/discovery.ts)、[catalog](../../apps/server/src/platform/skills/catalog.ts)、[tools](../../apps/server/src/platform/skills/tools.ts) 与 executor。安装检查保留发现与文件摘要。调用时只取依赖内启用包的有效技能，先排除关闭分项和 disableModelInvocation=true，再生成可访问文件 Map 和目录，禁止通过猜路径绕过。按插件顺序、包内技能名稳定排序。没有技能则两项工具都无。存在技能只生成一份 read_skill，包含名称、描述、location。仅有可访问脚本时再生成一份 run_skill_script。删除 explicit 分支、主文预读、固定贡献及接纳钩子，不写任何技能 Context 行。
4. 模型调用 `read_skill({"paths":["/skills/demo/guide/ferry/SKILL.md"]})`，沿用大小写敏感路径、每批 1 至 16 项、受限目录和摘要校验。成功返回主文和文件清单。调用 `run_skill_script({"path":"/skills/demo/guide/ferry/scripts/fare.js","input":{"count":2}})` 仅执行已验脚本，读取源码不会执行。每项按真实插件与修订复验，防止跨包和路径穿越。一次批量读取允许多个选中插件，各项独立归属。目录及工具结果按原预算计费，正文仅在实际读取后作为工具结果进入历史。
5. 沿用 [modelName](../../apps/server/src/platform/agent/tools/model-name.ts) 的可读插件后缀及 64 字符上限。平台工具用原名，其他需要消歧的项按类型、实际 ID 和原名生成既有哈希后缀。最终重名拒绝。受理前的 tools/select.ts 统一验证并转换为 `Map<modelName,{ref,declaration,tool}>`，不读定义或重新绑定。保留 [Pi 循环](../../apps/server/src/platform/agent/inference/driver.ts) 对模型输出、工具名、调用 ID、参数 schema、并行执行、事件和中断的处理。普通结果不能静默截短。可压缩结果在批次内先保留最小结果、再按原顺序决定实际交付，最终结果才写引用。结果结构与显示按 [invokeTool](../../apps/server/src/platform/agent/tools/result.ts) 校验。
6. 历史按 assistantEntryId、toolCallId、order、原模型名和 UsedTool 严格配对。世界成功项附 `{providerType:'world',providerId:'world-001',refId:'character:captain'}`。技能操作记平台工具名，内容附 `{providerType:'plugin',providerId:'demo/guide',refId:...}`，refId 保留类别、技能名、修订、路径。无实际交付及失败项不写引用。重放不依赖插件仍安装，不重复执行。相同世界安装替换内容后切换资料模式，原窗口的同键成功引用仍有效，不同安装互不抑制。
7. 正常续调使用原调用表、历史窗口与已提交结果。新增 World 工具只需补 World 描述、读取、候选和测试，useWorld 开启的定义自动使用符合条件的新工具。

<a id="failures"></a>
## 7. 错误、数据与观测

| 阶段 | 处理 | 验证点 |
| --- | --- | --- |
| 受理前 | 非法请求、无效定义、无效引用、缺少显式能力、错误来源、绑定异常、必需变量缺失、非法动态贡献、取消均失败。合法空集合不失败 | 无 Run、无模型请求、无遗留租约 |
| admit | 保留通用去重，移除仅服务于强制技能主文的 fits 和 acceptContext 分支 | 无技能特殊预算，完整工具声明仍在受理后计入 |
| accept | [记录器](../../apps/server/src/platform/threads/record.ts)核对窗口、凭证、取消，原子提交；失败传播 | 无半轮、无提前发布 |
| 受理后 | 完整模型预算在原 assemble 时计算，压缩失败、超限、异常模型输出、工具失败或中断依现有 stopReason 结算 | 已有 Run、记录与用量保留，无假完成 |
| execute | 同一准备与预算，错误直接返回调用方 | 无持久化 Run、摘要或正式轮用量 |
| Hook 和观测 | 通知异常隔离，已完成的独立提交不回滚，后台失败不改主叙事 | 原实例和目标，超时释放，删除后拒绝写 |

必要调整仅在输入及结果边界。现 [bind/invoke](../../apps/server/src/platform/agent/capabilities.ts) 吞掉方法异常、[绑定层](../../apps/server/src/platform/session-runtime/bind.ts) 遇到失败可继续少一个来源。明确选中的依赖失败需沿同一阶段抛出，防止无提示改写配置。保持 [预算](../../apps/server/src/platform/agent/inference/budget.ts) 的输入与输出限制、0.9 阈值、历史分组、压缩和最新批次保护，不新增预估通道。首次完整预算失败仍可能已有正式轮。通用来源调用保留现有 10 秒阶段上限、调用方取消、实例失效、QuickJS 和模板各自的更紧限制。清理监听器、阶段端口及 Worker；工具执行沿用任务和沙箱自身期限。

**通用插件写入以当前实现为准。** 世界开局不经过这套草稿，普通调用的 worldProvider 没有写端口。 [drafts](../../apps/server/src/platform/threads/run-data.ts) 受理前仍分提交 Hook/变量共享层和动态覆盖层。保留与提交并行、版本冲突和已关闭阶段拒绝的规则。仅正式受理才提交。为避免分区错位，草稿 open 与 record.accept 的动态成功列表按同一 ProviderRef 的值对照，存储层统一生成内部键，命名空间仍按 plugin/完整插件ID 定位。动态层依现有成功来源列表，不能因移除世界逻辑删掉该机制。沿用 prepare 对成功返回的来源记账，空数组、临时或全部被历史去重不等于来源抛错。符合条件的写入各按原契约提交。受理后 Hook 以原轮端口定向访问，删除后失效。PluginData 独立事务，工具或回调后续失败不撤销既有成功写入。没有跨插件补偿。

**观测**　复用 initial、context、tools、budget、compact、hook、implementation 与历史详情。记录 agentId、修订、实际来源、实例、阶段、顺序、耗时、调用次数、命中与过滤原因、最终采用情况及失败码。区分 notSelected、disabled、unavailable、invalid、empty、deduplicated、bound、called、committed。仅为本次相关项生成详细诊断，不为所有未选插件启动脚本或读正文。不开观测时无额外全卡复制；连接密钥、宿主凭证和私有数据不写入诊断。
