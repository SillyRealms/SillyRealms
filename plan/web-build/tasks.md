# 前端构建优化执行清单

配套[技术方案](design.md)。以下记录区分候选构建、浏览器、桌面与 Android 本地服务。测试使用独立数据根。

## 实测记录

使用 Node 22.23.2、pnpm 10.12.1 和本机 Chrome 无头浏览器，以相同内置“小饭馆”和独立本地服务交错测量 10 轮。每次新建浏览器上下文，桌面宽度 1180 px。观察对应 DOM 元素首次出现且具有布局高度的时间，按钮另检查可用状态，输入框检查可编辑属性。下表为中位数，括号内为最大值，单位为毫秒。结果仅代表本机回环服务。

| 场景 | 原始构建 | 最终构建 |
| --- | ---: | ---: |
| 世界列表卡片可点击 | 95（125） | 77（80） |
| 点击到详情开局按钮出现 | 10（10） | 20（21） |
| 点击到介绍组件显示 | 226（230） | 223（225） |
| 返回列表后再次打开详情 | 8（9） | 8（9） |
| 直达会话输入框可编辑 | 169（180） | 141（142） |
| 直达会话首个页头组件显示 | 405（431） | 373（403） |

首版 React.lazy 与局部 Suspense 的独立对照实验中，直达会话输入框中位耗时由 175 ms 增至 460 ms。替换为数据路由 lazy 后消除了回退。保留编译器按需加载。首次详情多约 10 ms，复访持平。

正式构建 Host 静态 JS 合计 968.82 → 669.18 kB，CSS 141.73 → 54.26 kB。Frame 静态 JS 合计 1401.59 → 1018.58 kB，加载编译器后 1395.82 kB。Host 与 Frame 最大 JS 分别为 389.01 和 417.41 kB。两种模式分别验证 8 个应过滤的警告样例、21 个应保留的样例。

已验证 Electron 本地应用、Android 打包资源与本地服务。使用同一次 workspace 构建产物，分别执行两个平台的 bundle 脚本并校验清单。未连接 Android 设备，未测 Android WebView 真机耗时。插件设置通过浏览器功能回归，未单独计时。

实际运行 `pnpm dev` 后服务正常就绪，四类构建警告均未出现。Node 的 SQLite 实验性功能信息仍会显示。使用临时数据目录，验证结束后已停止服务。

架构与 lint、类型检查、`pnpm test`、产品套件（85 项）、舞台套件（79 项）、原生套件（4 项）和发行测试均通过。后续补充了模型失败重试及切换取消测试，单独重跑页面及编译器加载用例共 5 项通过。桌面及 Android 产物与清单一致。发行检查另有项目既有的公开分发授权提示，本次未执行发布。

舞台回归中曾有两个超时。伴随栏刷新前增加对打开、关闭、重新打开三次成功保存的顺序断言，避免读取第一次打开留下的相同值。扩展命令测试在分派前检查命令已注册，避免把输入框出现视为组件加载完成。原有行为断言与超时保持不变，最终整套通过。

## 实施任务

- [x] **T1 固定基线。** 记录源码版本、工作树差异、Node、pnpm 和构建日志。在项目根目录执行 `pnpm build --verbose`，用下方命令记录两个入口、动态入口和依赖。使用独立临时数据根，记录世界列表、直达会话、世界详情和插件设置的冷启动与二次访问。保存浏览器请求清单和关键时间点，供 T7 同机对比。
- [x] **T2 处理第三方警告。** 在 Vite 的 onwarn 实现方案中的精确匹配。用 Vite JS API 解析配置，向回调传入真实警告和记录调用的默认处理函数。正例覆盖两条 React Router 指令、两条 Zod 注释及 Windows 路径。反例覆盖业务文件、相同包的新注释、缺失 ID、不同指令、未知错误和大包警告，要求由默认处理函数处理一次。此阶段保留平台自身两类警告。
- [x] **T3 消除混合导入。** 改为 ModelConnectionTest 显式传入 api。加无 DOM 单测，覆盖点击前无请求、路径编码、已取消、请求中取消、异常响应及用量解析。浏览器验证点击后仅一次 POST、失败提示、切换配置与卸载。确认 request.ts 混合导入警告消失。
- [x] **T4 优化 Host。** 在世界页公开入口区分列表和详情，App 通过页面公开入口懒加载其余五个模块，路由器管理初始加载和异常恢复。合并 React 与路由运行时。保留两条插件路径、会话直达和查询参数。验证列表不下载详情、会话、模板编辑器及管理页面专用 JS/CSS。测试弱网快速切换、前进后退、重载、页面资源 404 和恢复，确认侧栏、主题、草稿及会话连接不受影响。
- [x] **T5 优化 Frame。** 先验证静态分组，再验证 loader 首次编译时导入。单测覆盖空 batch、初始化前 clear、并发首次加载、单个取消、全部释放、编译失败与重试。浏览器验证无作者组件时不取编译器和 Wasm，有组件时每个文档只加载一份编译器模块。覆盖世界介绍、插件设置、会话动态组件、卸载再挂载、断开连接，检查输入法和 Markdown 操作。
- [x] **T6 补充回归检查。** 复用双来源浏览器夹具，在导航前监听 `page.on('request')` 和响应，按 URL 来源区分 Host 和 Frame。夹具原有 requests 只收集 API。使用本次构建得到的入口和资源映射，禁止写死哈希。测试路由加载、组件依赖和失败回退。发行测试检查单个 JS 体积和静态资源可达性，保留许可证、Worker、Wasm、隔离和既有 CLI 断言。不要把构建探针或测试清单写进发行目录。
- [x] **T7 联合验收与交付。** 实测差异决定是否保留 Frame 的加载时机调整。更新 Web、舞台文档和测试场景，记录各端证据、未验证项与回退方式。最后检查 git diff 范围，不合并无关工作树修改。

## 计划文件树

`~` 表示修改，`+` 表示新增。无删除项。路径相对 SillyRealms。

```text
apps/web/
  ~ vite.config.ts                              已知依赖警告、双入口分包
  src/host/
    ~ pages/models/connection-test.ts           移除默认动态导入
    ~ pages/models/ModelConnectionTest.tsx      显式注入请求
    + pages/models/connection-test.test.ts      请求和取消单测
    ~ pages/worlds/index.tsx                    列表和详情拆开
    ~ shell/App.tsx                             五个页面模块按需加载
    ~ shell/main.tsx                            传入完整路由表并提前解析深链
  src/frame/
    ~ loader.ts                                 延后获取编译器，保留实例边界
    + loader.test.ts                            并发、取消、释放与失败
tests/
  + product/page-loading.spec.ts                路由及模型测试交互
  + stage/compiler-loading.spec.ts              两类会话和非会话入口
  ~ release/standalone.test.mjs                 真实服务访问分包与体积检查
  ~ scenarios.md                                新增回归场景及证据
docs/
  ~ web-ui.md                                   双入口加载、构建诊断与测量方法
  ~ runtime/stage.md                            编译器时机、缓存生命周期与失败
~ apps/web/AGENTS.md                            页面依赖和加载器归属
~ tests/stage/story-run-aside.spec.ts           确认开合写入顺序后再刷新验证
~ tests/stage/story-reveal.spec.ts              等待扩展命令注册再分派
```

现有模块规范已覆盖这些入口，无需改动架构规则。若实现演变为核心模块职责重构，按项目约定同步对应 AGENTS.md。无新增包、脚本入口、跨端协议或数据迁移。

## 构建复测

先完成 workspace 依赖包构建。下方命令复测运行时 JS 字节，不落盘，逐行输出入口文件、入口自身 kB、合计 kB 和所需 JS 数。动态入口一行包含该文档入口，未计打开它之前的其他路由。模板编辑器的完整访问路径还要合并预设页。执行前后用同一命令，保留原始数值。

```sh
pnpm --filter @sillyrealms/web exec node --input-type=module <<'NODE'
import {build} from 'vite'
for (const mode of ['production', 'frame']) {
  const {output} = await build({
    mode, configLoader: 'runner', logLevel: 'warn', build: {write: false}
  })
  const chunks = output.filter(c => c.type === 'chunk')
  const files = new Map(chunks.map(c => [c.fileName, c]))
  const entry = chunks.find(c => c.isEntry)
  const size = c => Buffer.byteLength(c.code) / 1000
  console.log(mode, 'max kB', Math.max(...chunks.map(size)))
  for (const c of chunks.filter(c => c.isEntry || c.isDynamicEntry)) {
    const needed = new Set([entry, c])
    for (const file of needed) for (const id of file.imports) {
      if (!files.has(id)) throw Error('Unexpected import ' + id)
      needed.add(files.get(id))
    }
    const total = [...needed].reduce((sum, file) => sum + size(file), 0)
    console.log(c.fileName, size(c), total.toFixed(2), needed.size)
  }
}
NODE
```

## 验收标准

1. **构建。** 默认和详细构建都成功，四类警告消失。保留 Vite 默认 500 kB 提示阈值。建议额外按 UTF-8 字节检查任一 JS 不超过 500,000 字节。这个检查比 Vite 按代码字符串长度判断更严格。以世界列表 ≤ 700 kB、无组件 Frame ≤ 1050 kB 作为本次优化目标，和单文件限制分别记录。若选择静态编译器备选，明确记录放弃 Frame 入口体积目标及性能依据。
2. **功能。** 冷启动列表、直达详情、直达会话、管理页互切、真实组件挂载及错误恢复均通过。检查浏览器控制台、请求状态、脚本 MIME、样式先后顺序、同源预加载、跨来源隔离以及有无重复请求。覆盖桌面与窄屏、浅色与深色、有内容的交互。资源不可用时能显示错误并允许用户恢复，禁止自动刷新循环。
3. **体验。** 使用同一机器、同一版本数据副本和相同缓存条件，交错运行基线与候选，建议每组至少 10 次，记录中位数及慢样本。测量导航到卡片可点、会话输入框可编辑、首个实际组件可操作，以及从列表进入详情的耗时。区分冷启动、同页二次打开与弱网。建议把重复出现的中位数回退超过 10% 且超过 50 ms 作为调查线，先排除环境波动，再定位请求瀑布和 JS 执行。若动态编译器造成稳定回退，采用静态备选并复测。对比结果见上方实测记录。
4. **发行。** 冒烟验证 Web、桌面和 Android 的静态资源均由所属来源提供，无 404 或跨来源借用。构建、脚本测试、浏览器和设备实测分开记录。检查 `pnpm dev` 时使用临时 SR_DATA_ROOT，避免与已运行服务争用固定端口。保持用户原服务和数据不变。

### 回归命令

在仓库根目录依次执行。单独运行原生和发行测试前确认所需固定端口可用。桌面、Android 构建均会重建前端，避免并发覆盖 dist。

```sh
pnpm lint
pnpm typecheck
pnpm build --verbose
pnpm test
pnpm test:product
pnpm test:stage
pnpm desktop:build
pnpm android:assets
pnpm test:native
pnpm test:release
node tools/release/verify.mjs apps/desktop/dist/content apps/android/build/content
```
