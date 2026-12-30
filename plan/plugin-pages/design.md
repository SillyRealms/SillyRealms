# 插件页面与导航固定 · 清单协议 0.4

2026-12-30 · 待评审 · 主仓基线 `460cb52e` · [任务与验收](tasks.md)

玩家可以从插件管理打开独立主页，也可以把常用插件固定到全局导航。两个页面角色共用一个 Host 容器、一个外层 Frame 入口和同一套无会话权限。作者为每个角色分别选择 TSX 或独立构建的 HTML。保留整包启停和现有设置标签体验。

**目录决策**　所有新增的 Host 插件页面业务代码归 `apps/web/src/host/plugin-pages/`。现有壳层和管理页只做接入。清单、安装事务、授权、Frame 执行和原生导航继续归各自模块。完整文件树见第九节。

**当前交付**　两份计划文件。未实施、未迁移工作区、未更改发行输入。文中接口、文件名与策略均为拟议设计。第一节列出需要在实施或发行前确定的事项。

**阅读顺序**　产品规则见第三、四、六节。容器、来源和 SDK 见第七节。只看变更目录可直接跳到 [Host 目录](#91-唯一新增的-host-业务目录) 和 [主仓文件树](#92-主仓生产文件与构建)。

## 一、范围与决策

| 维度 | 判断 | 影响 |
|---|---|---|
| 数据库 | 涉及 | 工作区有序固定偏好。建议 V10 → V11，新增一张表 |
| 架构 | 涉及 | 一个 Host 模块，一套页面启动协议，Frame 按格式加载 |
| 接口 | 涉及 | 清单 0.4、页面与导航 API、管理通知、Frame 14、HTML SDK 入口 |
| 依赖 | 涉及 | 调整仓内公开入口与依赖检查。计划不新增第三方运行依赖，不指定作者构建工具 |
| 安全 | 涉及 | 无会话绑定、HTML 文档隔离、静态资源边界、原生导航和旧实例失效 |
| 兼容策略 | 涉及 | 建议严格切换 0.4，保留旧安装记录和业务数据。预装快照与正式发行分开核对 |

### 1.1 已明确的行为

- 移除清单顶层 `settings`。`pages.home` 和 `pages.settings` 各可省略，声明 `pages` 时至少提供一项。两个入口均支持 `.tsx` 和 `.html`。
- `pinned` 默认 `false`，只初始化新安装。用户偏好按完整插件 ID 有序保存。停用、加载失败只隐藏入口，升级和覆盖保留偏好，卸载清除。
- 「插件」始终进列表。子入口优先主页，其次设置。主页占主内容区，设置留在管理详情。名称、图标、语言沿用插件声明。
- 固定、启用、权限、预设依赖各自独立。无页面插件仍然可以贡献舞台、脚本、技能和预设。

### 1.2 评审时需要确定的取舍

| 编号 | 本方案采用的建议 | 影响与确认时机 |
|---|---|---|
| D1 | 只加载清单 0.4。0.3 不做隐式改写、双读或旧接口别名 | 实施协议切换前确认。旧包失去运行能力，依赖它的预设可能无法执行，需提供同 ID 的新版安装路径 |
| D2 | 工作区共享一份有序偏好，增加 `plugin_pins`，允许从 V10 迁移 | 写迁移步骤前确认。新版本首次启动涉及库升级，回退需配套备份。提交迁移代码和在用户数据根执行迁移分别授权 |
| D3 | 外层固定 `/frame.html`。HTML 在外层 Frame 内使用受限子文档，资源由 Stage 来源只读交付 | 先用真实浏览器、Electron 和 Android WebView 证明加载与隔离可行。新增来源、放宽权限或削减格式支持须重新评审 |
| D4 | 遵循工作区的独立发行约定，不从相邻目录同步行动建议。建议在协议切换时将现有 0.3 快照退出后续预装 | [当前发行清单](../../distribution/manifest.json)仍锁定 0.0.7。移除会改变新工作区内容，需在改动发行输入前单独确认。若决定保留预装，需先明确调整工作区约定，再只取独立仓库正式 0.4 Release |

D1 与 D4 直接关联。严格切换后，旧快照无法通过 [构建校验](../../tools/release/build-resources.mjs)。即使有新版预装，已有工作区也不会自动换包。未解决时可做独立模块验证，不得标记整包可发行。

**范围外**　不增加任意数量页面、自定义顶层路由、固定项拖拽排序、页面后台常驻、跨档写删、存档枚举、推理权限、自动启用或自动更新。Agent 执行循环、QuickJS、世界卡、预设、舞台目录、PluginData 和 RunData 存储语义保持原样。业务插件的产品功能由各自仓库维护。

## 二、现状与目标结构

| 当前实现 | 具体约束 | 改造位置 |
|---|---|---|
| [清单 Schema](../../packages/contracts/src/plugin-manifest.ts) 与 [包读取](../../apps/server/src/platform/plugins/files.ts) | 顶层 `settings` 仅接收 `components/*.tsx`，包检查和组件图均写死 `Setting` | Contracts 定义角色，插件模块统一解析入口、目录和依赖 |
| [管理页](../../apps/web/src/host/pages/plugins/PluginsPage.tsx) | 标签由组件状态控制，管理通知随页面卸载消失 | URL 决定标签，Host 公共模块维持一份管理订阅 |
| [PackageView](../../apps/web/src/host/stage/PackageView.tsx) 与 [Frame](../../apps/web/src/frame/root.tsx) | 世界介绍和设置共用加载代码，非会话页面按内容高度展示 | 世界介绍保留原链路。插件页面统一挂载，角色只影响外部布局 |
| [插件管理](../../apps/server/src/platform/plugins/index.ts) 与 [安装记录](../../apps/server/src/platform/plugins/store.ts) | 已有同 ID 串行发布、软删除、实例轮换和管理通知。`metadata` 仅保存安装来源 | 复用发布与撤销事务，新增独立排序记录 |
| [静态服务](../../apps/server/src/main/surfaces.ts) 与 [普通文件响应](../../apps/server/src/infra/files/response.ts) | Stage 只交付固定构建文件，普通素材禁止作为应用文档执行 | 单独的只读页面资源入口，维持其他响应的限制 |

```mermaid
flowchart TD
    Manifest["manifest.json 0.4"] --> Contracts["Contracts 严格校验"]
    Contracts --> Authoring["CLI 收集与校验"]
    Contracts --> Packages["插件包读取"]
    Authoring --> Packages
    Packages --> Install["发布 / 启停 / 卸载"]
    Install --> Pins["有序偏好"]
    Install --> Active["当前实例与已校验页面"]
    Pins --> Nav["导航查询"]
    Active --> Nav
    Active --> Page["按角色打开页面"]
    Nav --> Host["Host · plugin-pages"]
    Shell["侧栏与管理页"] --> Host
    Page --> Host
    Host --> Frame["独立外层 iframe · /frame.html"]
    Frame --> TSX["TSX 组件"]
    Frame --> HTML["受限 HTML 子文档"]
    TSX --> Bridge["同一个受限调用通道"]
    HTML --> Bridge
    Bridge --> Host
    Host --> Data["经宿主授权的插件数据与查询"]
```

**模块边界**　`shell` 和 `pages/plugins` 仅用 `plugin-pages/index.ts` 的公开导出。目录和侧栏可以随壳层加载，主页与页面容器通过动态导入进入。模块内部复用 `client/plugins`、外观、共享 UI 及 `stage/channel` 的具名挂载接口，禁止反向导入业务页面。只有 Frame 运行作者代码。Host 不解析或执行作者 HTML，不引入编译器。更新 `tools/architecture/modules.mjs` 和正反例，精确声明新增依赖和表所有者。壳层静态导入导航时，公开入口不得再静态导入页面容器或会话舞台。

## 三、作者协议与打包

```json
{
  "specVersion": "0.4",
  "id": "example/memory",
  "name": "记忆管理",
  "version": "1.0.0",
  "icon": "assets/icon.svg",
  "pinned": true,
  "pages": {
    "home": "pages/home/index.html",
    "settings": "pages/Settings.tsx"
  }
}
```

`homepage` 继续表示外部项目网址。`pages.home` 是包内应用入口。清单版本、插件发行版本、前端 SDK、QuickJS SDK 和 Frame 握手分别管理。沿用 Zod 单一 Schema 推导 `PluginManifest` 与 `PluginPages`，角色限定为 `home | settings`。不要为同一字段再写第二套运行时校验。

| home | settings | 可用实例的管理详情 | 固定后的点击目标 |
|---|---|---|---|
| 无 | 无 | 管理，无固定开关 | 无 |
| 有 | 无 | 管理、打开主页、固定 | `home` |
| 无 | 有 | 管理、设置标签、固定 | `settings` |
| 有 | 有 | 管理、设置标签、打开主页、固定 | `home` |

每个“有”都可以独立为 TSX 或 HTML。共九种组合。两角色可引用同一文件，角色切换时重新挂载。无页面时仍要求至少一个有效的 runtime、ui、agents 或技能。纯页面包合法，不需要虚构舞台组件。页面不计入能力徽章，不参与预设能力筛选。

### 3.1 静态检查

1. `pages` 必须是非空严格对象。每个键仅接受单一路径字符串。拒绝旧顶层字段、未知键、数组、空值、非布尔 `pinned`、无页面时的 `pinned: true`。省略 `pinned` 时按 false 解释，不在已签收的作者清单中写入默认值。
2. 协议采用包根相对路径。建议 TSX 入口允许 `pages/`、`components/`，HTML 入口允许 `pages/`。保持小写扩展名，拒绝 URL、绝对路径、编码绕行、目录越界、符号链接和缺失入口。旧作者可只将 `settings` 移入 `pages` 并保留 `components/Setting.tsx`。
3. TSX 沿用 `pluginComponents` 的相对导入、JSON 和公开 SDK 检查。页面读取器允许页面源码、`components/` 共享模块及原本可读的根 JSON。舞台组件读取器维持现有范围。按页面单独构图，打包时按路径去重。安装时检查所有声明，打开页面时只交付目标依赖图。
4. HTML 以入口所在目录作为静态应用根。建议每个应用独占如 `pages/home/` 的产物目录。仅收集入口、JS/MJS、CSS、字体、图片、媒体、JSON、WASM 等已列明的浏览器产物。明确排除源码映射、TS/TSX、隐藏文件、开发依赖及保留路径 `__sr/`。同目录双入口可共享静态文件，服务端只把本次选定的 HTML 当文档交付。不得暴露清单、运行时、私有数据或宿主目录。作者指南须提醒该目录的可交付文件均可被页面读取。
5. 校验入口是可读普通文件及有效 UTF-8 文本，检查可静态识别的本地资源引用。动态分块按目录收集，运行时缺失资源显式失败，不能承诺静态验证任意 JS。缺失入口或无效声明使整次安装失败，定位至 `<id>.manifest.json.pages.home` 或 `.settings`。页面脚本运行错误仅影响该次页面。
6. CLI 与安装器复用一份包规则及现有限额。ZIP 最大 64 MiB，解压总量 256 MiB，最多 4096 项，清单 256 KiB。大小、路径去重、目录大小写冲突及实际读取范围均纳入验证。校验 TSX 与 HTML 时不运行作者代码。

### 3.2 开发和发行入口

| 命令或入口 | 应有行为 |
|---|---|
| `pnpm sr plugin types <目录>` | 输出 0.4 JSON Schema。显式表达非空、未知字段及 `pinned` 条件，测试生成的 Schema 与运行时一致 |
| `pnpm sr plugin inspect <目录>` | 显示 pages、pinned、现有声明和技能。保留生成 runtime 之前可检查的能力 |
| `pnpm sr plugin validate <目录>` | 按实包收集并走服务端同一套安装检查，指出角色与路径 |
| `pnpm sr plugin build <目录>` | 作者先自行构建独立应用。SR 收集产物及 TSX 依赖，保留许可文件，生成可独立安装的 ZIP |
| 本地 ZIP、GitHub、预装、启动加载 | 均使用同一包读取器。保留 GitHub 提交与清单一致性、预装摘要、归档限额和发布时重新核验 |

`tools/plugin` 经 `@sillyrealms/server/plugin-authoring` 复用检查。Node 进程不运行作者构建脚本。确认安装后现有 QuickJS 校验按原规则进行。开发 CLI 的构建后验证仍使用其隔离验证入口。

## 四、固定偏好与安装生命周期

### 4.1 记录与事务

建议在 `platform/plugins/store.ts` 定义表，供新库和迁移共用同一份 DDL。对外 `pinnedPlugins` 是按顺序读取的完整 ID 数组，含暂时不可见项。

```sql
CREATE TABLE plugin_pins (
  position INTEGER PRIMARY KEY,
  plugin_id TEXT NOT NULL UNIQUE REFERENCES plugins(id) ON DELETE CASCADE
) STRICT;
```

- 按 `position ASC` 读取。开启时省略 position，由 SQLite 分配末尾行号，`ON CONFLICT(plugin_id) DO NOTHING` 保证重复开启不改变位置。取消按 ID 删除，重新开启排到末尾。空缺无需重排。
- 首装依据 `publish` 串行区内是否存在**未删除的 prior** 判断。保留 `records.exists` 对所有历史安装的检查，只用于判断是否还有首次预装资格。二者不能互换。
- 仅在新安装的 `records.put` 成功后、同一数据库事务内应用默认值。随包预设写入失败时偏好和安装记录一起回滚，文件沿用原有恢复机制。查看清单、预检、取消、启动、重试和启用均不补写。
- 卸载是软删除，必须在 `records.remove` 同一事务显式删 Pin。与 `deleteData` 选项无关。卸载失败恢复文件和原顺序。`metadata`、`disabled_capabilities` 与 PluginData 不承载偏好。
- 单独固定与安装共用同 ID 串行机制，写前检查 `installationRevision`，跨 ID 追加交给短事务排序。重复目标状态不发变更通知。禁止修改现有 Loaded 对象身份、安装修订或实例 ID，避免破坏已预检的安装确认和正在浏览的页面。

| 操作 | 偏好 | 导航与页面 |
|---|---|---|
| 首装、首次预装、卸载后重新安装 | 仅按本次清单初始化 | 一律默认关闭，启用成功后才可见 |
| 主动开启或关闭 | 追加或删除 | 刷新导航，取消固定不关闭正在浏览的页面 |
| 停用、包加载失败 | 保留位置 | 隐藏入口，关闭旧实例页面并回管理 |
| 重新启用、重试成功 | 保留位置 | 原位置恢复，用新实例重新签发 |
| 覆盖、降级、换源、升级 | 保留，包括用户曾关闭的情况 | 根据新声明选目标。升级后无页面则隐藏，再次出现恢复 |
| 卸载 | 清除 | 返回列表。保留私有数据也不恢复旧 Pin |
| 安装、卸载、Pin 提交失败 | 原值不变 | 不发布成功事件，展示可重试错误 |

**建议补充规则**　停用且声明有效时允许提前设置 Pin。有旧偏好但包失败或已无页面时允许取消，拒绝新增固定。默认值只在首装生效，既有 0.3 安装升级到 0.4 后即使首次获得页面也不自动固定。管理界面只从平台偏好读取开关。

### 4.2 数据库与回退

[当前迁移计划](../../apps/server/src/main/migrations.ts) 是 V10，部分旧发行文档仍写 V9。以代码和实际库布局为准。保留 `baseline: 10`，建议 `current: 11`，新增唯一的 `10 → 11` 步骤。SQL 由插件模块公开迁移操作提供，组合根只登记。原 V10 迁移初始偏好为空，不能遍历包应用默认值。

复用 [SQLite 迁移](../../apps/server/src/infra/sqlite/migrate.ts) 的备份、事务、完整性检查、布局比对。新建 V11 与迁移 V11 布局须一致。备份失败终止，失败迁移回滚。旧于 V10、未知应用身份和结构异常继续拒绝。同步应用升级清单的可接受源库范围，拟为 `minSchema: 10`、`maxSchema: 11`，验证 V10 能看到升级且 V11 可继续接收后续升级。

回退前停服并保存当前数据根。使用升级前备份的完整工作区、匹配版本的程序和插件包恢复到独立位置，核对安装、启停、私有数据与会话。单个数据库备份无法还原升级后替换的插件文件。禁止直接降低 user_version 或自动清空工作区。只在临时根演练。

## 五、管理接口与更新通知

本节路径省略 `/api/v1`。沿用现有响应封装与 `management(c)`，管理操作拒绝页面或会话绑定。`:publisher/:name` 组合成经校验的完整插件 ID。Host 根据页面角色请求，不能传包路径、任意 URL、命名空间或其他插件身份。

| 方法与地址 | 变化及返回数据 |
|---|---|
| `GET /plugins` | 保持 `{items}` 给管理列表和预设选择器。每项携带已校验清单、`installationRevision`、可空 `instanceId`、启停与错误，沿用现有结构 |
| `GET /plugins/navigation` | 新增。返回 `{pinnedPlugins, items}`。前者是完整有序偏好，后者只含当前可见入口。管理开关与侧栏消费同一次读取 |
| `PATCH /plugins/:publisher/:name/pinned` | 新增。严格请求 `{pinned: boolean, installationRevision: string}`。返回 `{id, pinned, installationRevision}`，调用方刷新导航。不提供全量列表覆盖操作 |
| `GET /plugins/:publisher/:name/pages/:page` | 替换单数 `/setting`。只接受 `home`、`settings`。核对当前实例与声明，返回下方两种描述之一。未固定仍可访问 |
| `GET /plugins/:publisher/:name/icon?revision=…` | 有图标才请求，revision 对应安装修订。只返回该安装经校验声明的图片，Host 使用管理客户端取 Blob 以图片展示。图标缺失、类型无效或载入失败使用默认图标 |
| `GET /plugins/updates` | 复用管理 SSE。保留 `count` 和可选 `id`，增加 `reason` 区分连接快照、更新候选、安装目录和 Pin |
| 现有 `/data/*`、`/run-data/*`、`/enabled`、`/retry`、`/uninstall` | 路径与业务语义保持。重用数据请求，绑定用途调整见第七节 |

```ts
type PageKind = 'home' | 'settings'
type Navigation = {
  pinnedPlugins: string[]
  items: Array<{
    id: string
    name: string
    translations?: Partial<Record<'zh-CN' | 'en' | 'ja', {name?: string}>>
    icon?: string
    installationRevision: string
    page: PageKind
  }>
}

type PageResult = {
  id: string
  page: PageKind
  name: string
  translations?: Navigation['items'][number]['translations']
  instanceId: string
  binding: {token: string}
} & (
  | {format: 'tsx', entry: string, items: Array<{id: string, component: string}>}
  | {format: 'html', documentPath: string}
)
```

`PageResult.name` 为默认名称，主页按需附带与导航相同的名称翻译，未固定的深链也能独立显示标题。`icon` 取清单的图标路径，仅用来判断是否有图标，Host 由完整 ID 与安装修订构造固定图标端点。图标优先读取安装包原件，不能被上传目录同名文件替换。SVG 仅以图像展示，禁止注入 Host DOM，释放时撤销对象 URL。

**唯一的导航推导**　按有序 Pin 遍历内存安装索引。要求安装有效、启用、无加载错误、有活动实例。优先返回 home，否则 settings，否则跳过。只投影 ID、名称、名称翻译、图标、修订与目标。查询成本随固定项数量增长，不克隆完整插件清单，不扫描文件，不访问会话、Thread、模型或编译器。现有管理列表与舞台的 `displayOrder` 保持不变。

**失败约定**　沿用现有错误封装。非法角色或字段为 `INVALID_REQUEST`，不存在的安装为 `PLUGIN_NOT_FOUND`，未声明的页面为 `PLUGIN_PAGE_MISSING`，失活实例为 `PLUGIN_INACTIVE`。无页面时申请固定返回 `PLUGIN_PAGE_MISSING`，旧安装修订写入返回 `PLUGIN_INSTALL_CONFLICT`。权限与实例失效沿用 `SESSION_FORBIDDEN`、`INVALID_BINDING`、`STALE_BINDING`。Host 仅在确认安装或页面失效后跳转，网络错误保留原页面。

**通知处理**　`PluginPagesProvider` 在 Host 壳内维护一份订阅。先建立监听，初始 `snapshot` 与重连都校准导航和当前页面，即使 `count=0`。SSE 不可用时仍独立读取初始导航，恢复连接时消除读订之间的遗漏。按现有退避重连，合并同轮刷新，取消旧请求并用请求代次丢弃迟到结果。Pin 提交后的直接更新与自身 SSE 合并，不能依赖升级数变化。

| reason | 刷新范围 |
|---|---|
| `snapshot` | 读取轻量导航。仅在管理页挂载时校准管理目录。已打开页面核对实例，未变则保留表单与滚动 |
| `upgrade` | 只使管理目录中的升级信息失效，不重载页面 |
| `catalog` | 安装、卸载、启停、重试、覆盖后更新导航和已挂载管理目录。该 ID 页面重新核对可用性 |
| `pin` | 只刷新固定偏好和入口。不得重挂 iframe、触发 `plugins.changed`、更改升级计数或更新预设 |

普通操作成功后发布通知。前台恢复、重连和页面收到 `STALE_BINDING` 时主动校准。管理页移除自己的第二份 SSE，保留现有对话框与草稿。导航错误仅显示局部重试，未取得偏好前开关显示待加载，不能误判为关闭。未固定的独立主页通过页面接口校准，不因导航目录没有它而退出。实例未变时只校验身份，可用带条件修订的轻量响应避免重传 TSX 源码。

## 六、Host 页面与交互

| 地址 | 用户看到的内容 | 状态归属 |
|---|---|---|
| `#/plugins` | 插件列表。宽屏沿用现有首项详情，窄屏只显示列表 | 保留 `PluginsPage` |
| `#/plugins/:publisher/:name` | 管理标签、整包开关、可用动作及固定开关 | 管理路由 |
| `#/plugins/:publisher/:name/settings` | 同一管理布局内选中设置，保留切回管理入口 | URL 决定选中标签，移除本地 `active` 的第二份状态 |
| `#/plugins/:publisher/:name/home` | 完整主内容区，无插件列表和管理标签。保留打开侧栏与返回管理的宿主控件 | 按需加载 `PluginHomePage` |

1. 「插件」始终链接列表。子入口带完整路径，选中态精确匹配。管理和未固定插件的页面由父入口标识所在栏目。双页面插件的设置路由不把链接到主页的子项误标为当前页。任一时刻最多一个 `aria-current="page"`。
2. 复用 `pluginName` 的语言回退、现有主题令牌、按钮、Switch、通知和 PageHeader。名称支持中英日、重名与截断，完整 ID 供区分。子项过多时导航可滚动，保证会话列表与底部设置可达。窄屏点击收起抽屉，支持键盘、焦点提示、触控、折叠与桌面窗口留白。
3. `PluginPageView` 以 `pluginId + page + instanceId` 决定页面生命期，每次挂载新建 scope、端口和取消控制器。主页填满可用视口，应用内部滚动。设置沿用详情区域和 `content.height`，校验有限非负高度，抑制重复回传。主题与语言变更只更新展示环境，普通目录刷新不能重建实例。
4. 先区分请求失败与确认失效，加载中不跳转。未安装返回列表，停用、插件包失败或页面被移除用 replace 回该插件管理，注明原因。主页被移除后即使存在设置，也只调整**后续导航目标**。单页编译、网络或渲染错误在当前页面展示重试和管理入口。不得自动循环重试。
5. 切换角色、停用、替换、卸载和退出时停止请求、断开通道、释放观察器和 URL。已提交写入不自动重放或回滚，旧响应不能覆盖新页面。实例轮换且角色仍在时重新加载。Pin 关闭不打断页面。浏览器刷新、前进后退与原生恢复均按地址重新判断。
6. 桌面 `launch.ts` 和 Android `MainActivity.kt` 的恢复规则只增加合法的 `/home`、`/settings` 后缀，保留大小与来源限制。HTML 内部 Hash 使用子文档历史，不拼接进 Host 路由。真机验证返回键、前后台和进程重建。

## 七、共用容器、来源与权限

### 7.1 挂载与加载

```mermaid
sequenceDiagram
    participant H as Host / PluginPageView
    participant P as 插件管理 API
    participant F as Stage / frame.html
    participant A as HTML 子文档
    H->>P: 指定 ID 和页面角色
    P-->>H: 当前实例、页面描述、受限绑定
    H->>F: 新建 iframe 并验证来源、窗口、nonce、协议
    F-->>H: 专属 MessagePort
    H->>F: 角色、格式、展示环境、作用域、入口
    alt TSX
        F->>F: 加载当前页面依赖图并挂载组件
    else HTML
        F->>A: 打开该实例的受限入口
        A-->>F: 按需发起 SDK 握手
        F->>F: 检查来源窗口和一次性随机值
    end
    F->>H: 受限具名调用
    H->>P: 宿主核对调用者并附加对应凭据
    P-->>H: 授权结果
    H-->>F: 返回结果或错误
    H->>F: 离开时撤销当前通道
```

- 外层始终使用 `deployment.stageOrigin + /frame.html`，与 Host 分源。原生默认端口为 45860 和 45861，Web 使用实际 deployment。沿用 `sandbox="allow-same-origin allow-scripts"`、精确来源和源窗口核验、随机 nonce、单一 MessagePort、超时与二次导航断开。每次打开单独创建 iframe。
- 建议 Frame 13 升至 14，Host 与 Frame 原子交付。Boot 新增 `kind: 'plugin-page'`、`page`、`format`、scope 和所需载荷，替换旧 `kind: 'settings'`。凭据仅保存在 Host 的 Caller，禁止将管理接口响应整体展开到 Boot。会话、介绍保留原分支。版本不符明确报错。
- TSX 沿用现有 `loader.batch`、组件编译器、OwnerContext 与 SDK。HTML 不初始化 TSX 编译器。首屏只渲染导航时不下载任何页面代码、Frame、编译器或未固定插件图标。
- `PackageView` 保留世界介绍。两种插件页面共用 `PluginPageView`。Host 负责路由、窗口和通信，格式选择放在 Frame。用已有通道增加只读展示环境更新事件，保持主题、语言和外层布局同步。前端 SDK 的 React 根导出和服务端脚本 SDK 无须随清单强制改号。

### 7.2 HTML 独立应用的建议实现

同一 Stage 来源下的普通 iframe 可能共享浏览器存储。**统一的是两种页面角色的外层容器。HTML 另加一个无同源权限的子文档**，将独立应用与平台 Frame 的 DOM、存储、脚本生命周期分开。这一选择需要先验证原生兼容性。

| 层 | 地址及执行身份 | 可用内容 |
|---|---|---|
| Host | 受信任管理来源 | 路由、管理客户端、页面凭据、取消与错误处理 |
| 外层 Frame | 固定 Stage 来源 `/frame.html` | TSX 运行环境，或 HTML 子文档管理及具名 SDK 转发 |
| HTML 子文档 | URL 在 Stage 的 `/plugin-pages/<ref>/index.html`，`sandbox="allow-scripts"`，按不透明来源处理 | 仅当前页面静态目录、明确的 SDK 方法和主题语言。持久化用 PluginData |

**资源交付**

- 插件模块为每个已启用实例和 HTML 角色维护不可猜测的静态资源引用，映射到已验证目录。引用不提供管理或数据权限。`documentPath` 只允许固定相对入口。以虚拟 `index.html` 映射声明文件，即使实际文件名不同也保留同目录相对资源语义。资源引用不含原生密钥、数据绑定或真实磁盘路径。
- Stage 专用路由仅处理 GET/HEAD。插件模块定位普通文件并核对活动实例、角色、目录和可交付列表。异步打开后再次核对，禁止目录枚举、符号链接、越界、重定向、覆盖文件和任意上传目录。停用、重试、替换、卸载、关服后注销引用，同版本覆盖也必须变更。已打开流不能切到新包。缓存至少按实例隔离，文档使用 no-store。
- `main/surfaces` 仅在 Stage 侧接入这个具名读取操作，保留 Host、`/api/v1/assets/*` 及普通素材的既有策略。`main/embedded`、`compose`、浏览器夹具共用生产读取规则。内部 `compose` 结果向嵌入装配提供具名读取能力，公共 `start()` 与管理 API 不暴露任意文件读取。开发和发行环境都需验证，禁止在测试中用全目录文件服务器替代资源边界。
- HTML 响应自身也强制脚本沙箱，明确允许的祖先和当前应用资源前缀，使用准确 MIME、nosniff 和 no-referrer。外层仅开放所需子文档路径。脚本、样式、动态模块、字体、图片、媒体和应用内静态读取按当前目录限制。仅在确需时对该目录的公开静态资源提供无凭据跨源读取，禁止全局放开 API CORS。默认禁止外部联网、任意导航、弹窗、表单提交、Service Worker 及原生接口。支持插件自身素材展示时使用现有受限查询与专用展示范围。
- 首页与设置均用同一 HTML 加载器。作者使用相对资源路径和应用内 Hash 路由。支持离线 ES Module、动态分包、CSS 引用、字体、图片和本地 JSON。单文件内联脚本的具体 CSP、构建工具预加载、WASM 及字体在 D3 原型中核对，不能通过开放任意来源、任意执行权限或关闭沙箱处理失败。 对于运行中脚本或分包错误，接入 SDK 的页面可上报脱敏的加载失败状态。未接入 SDK 的页面只能可靠判断宿主侧请求和文档装载错误，管理返回与重新加载入口始终由 Host 提供。
- Desktop 和 Android 只允许固定外层入口与精确匹配的 Stage 子文档路径。顶层导航仍限管理页，资源地址不能被识别为管理页或直接获得原生接口。若原生端无法可靠判定父窗口，外层握手、响应沙箱和静态路径限制仍须成立。

**HTML SDK**

建议将框架无关入口放在 `packages/sr-sdk/src/page.ts` 并单独构建浏览器 ES 模块，静态应用通过虚拟相对路径 `./__sr/page.js` 引用。该保留文件由平台提供，随 Frame 离线交付，不运行插件构建钩子。包校验拒绝作者占用该路径。下例展示最终产物中的调用。

```js
import { connectSR } from './__sr/page.js'

const sr = await connectSR()
const saves = await sr.pluginData.list({ scope: 'saves', scopeId: '' })
// 示例插件用本插件索引行的 key 记录存档 ID。实际界面由玩家选择目标。
const selectedSaveId = saves.items[0]?.key
if (selectedSaveId) {
  const history = await sr.runData({ sessionId: selectedSaveId }).queryData({ key: 'memory' })
  document.querySelector('#count').textContent = String(history.items.length)
}
```

外层 Frame 在挂载时生成独立的随机值，通过保留的入口查询参数传递，保留应用的 Hash。该值仅匹配此次子文档，不能调用数据接口。子文档 SDK 从平台模块 URL 取得父窗口的明确目标来源，创建独立端口并提交一次性握手值。外层要求匹配当前子窗口、预期的不透明来源、握手值、端口数量、页面代次和协议。仅凭 `origin === "null"` 不能接受请求。绝不转移 Host 的端口。消息信封不接受 caller、身份 scope、HTTP 路径、HTTP 方法或凭据。PluginData 的业务字段 scope 只作为方法参数校验，由外层绑定真实来源并按公开方法转发。导航或超时撤销通道，离开时拒绝未完成调用。无 SDK 的静态页面仍可显示，设置区使用有界可滚动视口，接入 SDK 后可上报内容高度。真实验证 SDK 已连接和纯静态展示两种路径。

### 7.3 同一份授权矩阵

| 能力 | TSX 与 HTML 的共同规则 |
|---|---|
| PluginData | `get/list/set/delete`，绑定当前插件，保留原有行标识与版本冲突语义 |
| RunData | `getData/queryData`，必须显式指定 sessionId。只读本插件命名空间，逐页复核会话访问权和当前实例 |
| 模型 | 现有公开配置列表和描述，不含密钥，不提供调用能力 |
| 文件 | 仅 `assets.get({uri})` 精确查询自身素材用于展示。无枚举、任意读写或其他来源访问 |
| 展示状态 | 语言、主题令牌和页面局部 UI 状态。切换实例释放局部状态 |
| 禁止 | 管理 API、Pin、其他插件数据、会话枚举与正文、跨档写删、World State、Agent、媒体生成、预设修改、原生安装 |

以 [现有分发](../../apps/web/src/host/client/sdk.ts)、[用途守卫](../../apps/server/src/api/binding.ts) 和 [目标校验](../../apps/server/src/api/access.ts) 为基础。将设置绑定泛化为 `kind: 'plugin-page'`，仍绑定 plugin、providerId、instance。不带 session 身份，只有前两行的六项请求携带 `X-SR-Binding`。公开模型和自身资源查询沿用独立受限路径。服务端派生 namespace，按实际注册路由授权，异步权限检查后重验实例。失败不得改用匿名或管理身份重试。

**真实场景**　记忆插件的 HTML 主页通过 PluginData 读取自己维护的存档目录，选择后查询本插件的 RunData，设置页通过 TSX 修改同一份默认偏好。跨档轮次修改不在本次权限内。后续画廊应用只需声明页面、图标和语言文件，使用自己维护的图片索引与素材 URI 即可，无需在平台登记具体插件 ID。

## 八、兼容、发行与失败恢复

### 8.1 作者和存量安装

| 来源 | 0.4 严格切换后的处置 |
|---|---|
| 原有 0.3 安装 | 保留包、来源、启用记录、私有数据和预设引用，显示 `PLUGIN_SPEC_UNSUPPORTED`，不执行脚本、不发页面绑定。保持管理、更新和卸载可达 |
| 同 ID 新版 | 作者提高插件版本，将顶层 `settings` 移至 `pages.settings`，检查现有前端 SDK。本地用户用新版 ZIP 覆盖，GitHub 用户手动确认更新。已有安装不重新应用默认 Pin |
| 原 0.3 首次导入或不兼容 GitHub 最新 Release | 清晰拒绝，不回退标签或降级到旧校验。GitHub 自动检查保留现有静默跳过策略，手动安装明确原因 |
| 纯舞台、Runtime、技能、预设插件 | 同样需要更新协议版本，但无需声明 `pages`。保留现有插件 ID、Hook 名与业务数据键 |
| 0.1 等更老的作者项目 | 还须逐项核对旧 Hook 与 SDK API。不能承诺只更新清单即可运行 |

旧插件不可用时，预设依赖、舞台组件与 Hook 也会受到影响。升级说明应列出迁移顺序和相应版本，提前准备可用的新版包，保留旧版程序、包及数据备份。不得让应用更新隐式执行插件安装或跨版本转换业务数据。

**独立仓库**　`plugins/action-suggestions` 当前为清单 0.3、发行 0.0.7，维护清单、导出、作者测试和正式 Release。`plugins/story-illustrations` 当前为清单 0.1，还引用 `useSRModels`、`useSRAgent` 等旧 API，单独迁移。`skills/skills/sr-plugin-builder` 的版本、页面与交付文档需独立更新。这些项目均不成为主仓构建或测试的路径依赖。本方案不授权向外发布。

### 8.2 发行顺序

1. 先确定 D1、D4 和配套发行窗口。保留 0.3 版本基线，使用新协议校验器在隔离环境验证通用测试包。
2. 优先按工作区约定执行 D4 的独立发行路径。获准退出预装后，移除对应清单条目、旧 ZIP 与关联授权索引，更新发行说明，保留通用预装能力及正反测试。验证清单为空时原生启动进度和新工作区初始化正确。已有安装不删除，软删除不复活，历史待办不重新登记。
3. 只有 D4 明确改为保留预装，才先按 [发行输入规范](../../distribution/README.md) 编译服务端校验器，取得正式 Release 并复核仓库身份、提交、ZIP 哈希、许可与协议，更新锁定的发行输入。禁止手改旧包、复制相邻开发包或跳过校验。
4. 生产 Host、Frame、SDK 浏览器模块、服务端、原生宿主和发行输入一起验收。浏览器测试不得依赖某个预装业务插件提供第二个标签。以两个通用夹具验证同槽位和来源显示，发行测试另查已锁定输入。
5. 实施时更新正式文档、三语错误和适用 AGENTS。完整验证与回退演练见 [任务清单](tasks.md)。发行授权、签名和对外发布各自处理。

## 九、计划文件树

以下给出推荐实现的目标位置。`+` 新增，`~` 修改，`-` 删除，`D4` 表示仅按确认后的发行选择执行。花括号展开为同目录多个文件。未列出的共用代码先复用，实际实施如需修改额外接口应记录依据。

### 9.1 唯一新增的 Host 业务目录

```text
apps/web/src/host/plugin-pages/
├── + index.ts                    公开导航、Provider 与懒加载入口
├── + PluginPagesProvider.tsx     一份管理订阅、导航快照、固定操作与失效通知
├── + PluginNavigation.tsx        子入口、国际化、图标加载与回收
├── + PluginHomePage.tsx          整页布局、侧栏控制和管理入口
├── + PluginPageView.tsx          共用 iframe、身份校准、生命周期和错误处理
├── + catalog.ts                  路由构造、选中与失效处理
└── + PluginPages.module.css      子导航、主页和 iframe 尺寸
```

将上一轮草图中的 `preferences`、`usePluginPages` 收进 Provider，图标先由导航组件持有。格式加载器放在 Frame，避免 Host 引入作者运行代码。只有上面一个新增 Host 业务目录，外围通过公开入口连接。

### 9.2 主仓生产文件与构建

```text
SillyRealms/
├── packages/
│   ├── contracts/src/
│   │   ├── ~ plugin.ts                     清单版本、角色及管理结果类型
│   │   ├── ~ plugin-manifest.ts            严格页面校验与生成 Schema
│   │   ├── ~ frame.ts                      Boot、展示环境更新、Frame 14
│   │   └── ~ native.ts                     固定入口与子文档路径判断分离
│   └── sr-sdk/
│       ├── ~ package.json                  独立 ./page 出口
│       └── + src/page.ts                   无 React 依赖的作者连接入口与类型
├── apps/
│   ├── server/src/
│   │   ├── platform/plugins/
│   │   │   ├── + pages.ts                  角色解析、TSX 依赖、HTML 目录和资源引用
│   │   │   ├── ~ files.ts                  有效贡献检查与包文件读取
│   │   │   ├── ~ authoring.ts              CLI 与宿主共用文件收集
│   │   │   ├── ~ store.ts                  Pin DDL、读写和具名迁移操作
│   │   │   └── ~ index.ts                  生命周期、导航投影、通知和公开方法
│   │   ├── api/
│   │   │   ├── ~ routes/plugins.ts         页面、图标、导航、Pin 路由
│   │   │   └── ~ {binding,access}.ts       页面绑定与目标授权
│   │   └── main/
│   │       ├── ~ migrations.ts             登记 V10 → V11
│   │       ├── ~ testing/index.ts          仅测试入口导出生产 Stage 资源装配能力
│   │       ├── ~ {compose,embedded}.ts     注入只读资源能力与生命周期
│   │       ├── ~ surfaces.ts               Stage 专属路由
│   │       └── + page-resources.ts         HTTP 静态交付、响应头、流释放
│   ├── web/
│   │   ├── ~ frame.html                    允许受限子文档
│   │   ├── ~ vite.config.ts                构建离线 SDK 浏览器模块
│   │   └── src/
│   │       ├── host/
│   │       │   ├── + plugin-pages/         见 9.1
│   │       │   ├── shell/
│   │       │   │   ├── ~ App.tsx           Provider 与路由
│   │       │   │   ├── ~ AppShell.tsx      侧栏入口与选中关系
│   │       │   │   └── ~ AppShell.module.css  导航与会话滚动空间
│   │       │   ├── pages/plugins/
│   │       │   │   ├── ~ PluginsPage.tsx   设置路由、主页入口与开关
│   │       │   │   └── ~ Plugins.module.css 管理页布局
│   │       │   ├── client/
│   │       │   │   ├── ~ plugins.ts        管理请求和 SSE 类型
│   │       │   │   └── ~ sdk.ts            共用受限分发
│   │       │   └── stage/
│   │       │       ├── ~ PackageView.tsx   保留世界介绍，移除旧设置分支
│   │       │       └── ~ channel.ts        公开挂载接口与页面通道释放
│   │       ├── frame/
│   │       │   ├── ~ root.tsx              角色、布局和展示环境更新
│   │       │   ├── ~ state.ts              响应语言变更，保持无会话身份
│   │       │   └── + html-page.ts          子文档、握手、受限转发和释放
│   │       └── ui/
│   │           ├── ~ frame.css             填满与内容高度两种布局
│   │           └── ~ i18n/locales/{common,errors}.ts  三语文案
│   ├── desktop/src/
│   │   ├── ~ launch.ts                     恢复四种路由
│   │   └── ~ {config,main}.ts              传递与执行子文档路径规则
│   └── android/app/src/main/java/com/sillyrealms/android/
│       └── ~ MainActivity.kt               路由恢复和子文档导航限制
├── tools/
│   ├── ~ plugin/index.mjs                  inspect 和构建清单
│   ├── ~ architecture/modules.mjs          新模块、公开依赖和表归属
│   └── release/
│       ├── ~ update-manifest.mjs           允许的源库版本范围
│       └── ~ verify.mjs                    验证离线页面 SDK 构建产物
└── distribution/
    ├── ~ README.md                         新协议与发行策略
    ├── D4 ~ {manifest,rights}.json         发行输入及授权索引
    └── D4 - preinstall/plugins/sillyrealms--action-suggestions.zip
                                             仅退出预装时删除，保留时替换正式快照
```

`platform/plugins/manifest.ts` 已复用 Contracts 协议常量，`sr-ui-compiler` 已有相对依赖解析，`stage/channel.ts` 已有挂载能力。优先复用。`platform/plugins/index.ts` 内的偏好逻辑只做生命周期编排，SQL 归 store，暂不新建单独的 Pin 服务。原有 `/setting` 路由、`bundle.setting()`、`manifest.settings` 读取及旧 Boot 分支随切换删除。插件业务数据中的 `scope: 'settings'` 和系统 `/settings` 保留。

### 9.3 文档、约束与验证文件

```text
SillyRealms/
├── ~ AGENTS.md                             公共页面授权和 Frame 版本的长期约束
├── ~ apps/{server,web}/AGENTS.md           插件归属、数据库与双来源职责
├── docs/
│   ├── ~ {authoring,plugin-development}.md  作者示例、旧包迁移与 CLI
│   ├── ~ {web-ui,native-launch,recovery}.md 路由、原生恢复和回退
│   ├── runtime/
│   │   ├── + plugin-pages.md               页面、HTML 产物、SDK 与权限主文档
│   │   └── ~ {plugins,server,stage}.md      引用页面主文档并更新契约
│   └── ~ release/cutover.md                实际库版本、更新与发行切换
├── ~ tools/architecture/check.test.mjs     允许与禁止依赖的正反例
├── ~ tools/release/update-manifest.test.mjs 源库范围测试
├── apps/server/src/
│   ├── ~ platform/plugins/{manifest,store}.test.ts  清单和原子性
│   ├── + platform/plugins/pages.test.ts    入口与文件边界
│   └── ~ api/binding.test.ts               绑定用途
├── apps/web/src/
│   ├── ~ host/{client/sdk,transport/channel}.test.ts  权限与握手
│   └── + frame/html-page.test.ts           子文档握手和销毁
├── ~ apps/android/app/src/androidTest/java/com/sillyrealms/android/{RuntimeSmokeTest,SkillRuntimeTest}.kt
│                                           原生验证与旧协议夹具
└── tests/
    ├── + fixtures/plugins/pages.ts         九种组合与静态应用样本
    ├── ~ fixtures/{server,browser}.ts               使用真实 Stage 页面交付
    ├── + fixtures/schema-v10.sql           冻结旧库结构，避免依赖新建表生成旧库
    ├── + plugin-{pages,pins}.test.ts       管理 API 与偏好生命周期
    ├── ~ database-migrations.test.ts       升级、旧库、未来版本、失败恢复
    ├── ~ app-update.test.ts               兼容源库范围与插件测试数据
    ├── ~ {plugin-install,plugin-uninstall,preinstall,plugin-development}.test.ts
    │                                       预检、升级、卸载、CLI 和预装
    ├── ~ {settings-run-data,server-flow}.test.ts       权限和现有接口切换
    ├── + product/plugin-pages.spec.ts      路由、管理、导航及 Pin
    ├── ~ product/plugin-{install,uninstall,capabilities}.spec.ts  交互回归
    ├── ~ product/session-components.spec.ts  使用受控多来源样本
    ├── + stage/plugin-html.spec.ts         真实 HTML、权限与资源
    ├── ~ stage/{bridge,sdk-lifecycle}.spec.ts  实例轮换和通信
    ├── ~ native/{desktop,android}.test.mjs 原生集成
    ├── ~ release/standalone.test.mjs       发行包离线页面验证
    └── ~ visual/compare.mjs                以 pages.settings 定位视觉样本
```

下列既有文件主要迁移通用测试数据。保留刻意检查旧协议的负例，不能全仓替换 `0.3` 或 `settings`。

```text
tests/
├── ~ fixtures/plugins/{index,command,github}.ts
├── ~ fixtures/extensions/{index.ts,demo/manifest.json}
├── ~ {agent-definitions,plugin-agents,plugin-extensions}.test.ts
├── ~ {plugin-runtime,run-deleted-hook,server-assets}.test.ts
├── ~ product/{observation,pages}.spec.ts
├── ~ stage/{command-sources,plugins}.spec.ts
└── ~ release/observers.test.ts
```

### 9.4 独立项目交接

```text
SR/
├── plugins/action-suggestions/
│   ├── ~ manifest.json、README.md          协议、发行版本与兼容范围
│   └── ~ tests/{delivery,prediction}.test.mjs  交付声明与作者验证
├── plugins/story-illustrations/
│   ├── ~ manifest.json、README.md          清单及宿主要求
│   ├── ~ tools/build.mjs、tests/package.test.mjs  页面路径与构建
│   └── ~ components/{Setting,DrawCommand}.tsx 等  独立核对旧 SDK 使用
└── skills/
    ├── ~ README.md                         指南适用版本
    └── ~ skills/sr-plugin-builder/references/{contracts,interface,delivery}.md
                                             协议、页面示例和离线交付
```

独立项目清单是后续协作范围，主项目不跨仓提交。保留 `components/Setting.tsx` 时无需强制搬目录。若作者主动移动到 `pages/`，同步核对各自导出脚本、相对依赖及归档排除规则。

## 十、完成标准

在全新和 V10 升级的临时工作区，均能完成作者构建、静态预检、确认安装、手动启用、固定、进入两类页面、读写授权数据、跨窗口刷新、覆盖、停用、恢复和卸载。实例失效后，旧调用、旧资源与旧页面不得访问新实例。未打开页面时导航不运行作者代码。预设、会话、介绍页和已绑定的后台任务通过原有回归。

按 [任务与验收](tasks.md) 逐项附证据。把设计验证、平台测试、独立插件测试、原生实机、发行输入和正式发行分开记录。未完成 D3 或 D4 时应明确受阻范围，不能用单一平台或模拟结果代替跨端验收。
