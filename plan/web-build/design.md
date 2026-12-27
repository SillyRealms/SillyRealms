# SillyRealms 前端构建警告与加载优化

已实施。配套[执行任务和验证记录](tasks.md)。下文的候选对比保留设计阶段数据，最终实现根据真实浏览器测量改用路由器的 lazy 能力。

## 推荐决策

保留世界列表直出，分别延后世界详情、会话和四个管理页。Frame 先加载舞台与输入框，首次需要编译作者组件时再取编译器。对始终一起使用的依赖做少量显式分包。模型连接测试由界面传入请求函数。两类依赖警告只识别已核对的文件和具体内容。

保持现有 Vite 500 kB 警告阈值和 CLI 诊断能力。验收同时看默认入口字节数、用户操作耗时和异常恢复。首个会话往往有组件，编译器是否延迟加载以真实组件出现时间为最终依据。

## 证据和选择

基于本地工作树（HEAD 为 `e577f9c8`，含未提交改动），使用项目安装的 Vite 6.3.5，分别以 production 和 frame 模式运行 `build({build:{write:false}})`。用构建前的内存转换模拟导入和分包，检查输出 HTML、静态依赖和动态入口。下表为压缩混淆后、传输压缩前的 JS，按 UTF-8 字节计算，1 kB 为 1000 字节，四舍五入。入口合计沿静态 imports 递归去重，按需路由另加相应动态入口及其静态依赖。统计不含 CSS、Wasm、Worker 及接口数据。

| Host 方案 | 世界列表 JS | 列表 JS 文件数 | 最大 JS 分包 |
| --- | ---: | ---: | ---: |
| 当前构建 | 969 kB | 1 | 969 kB |
| 仅延后模型、插件、预设、设置 | 899 kB | 1 | 899 kB |
| 所有页面延后，世界列表与详情同包，单拆 React 和 Zod | 847 kB | 16 | 364 kB |
| 列表常驻、详情单独延后、会话和管理页延后，单拆 React | 669 kB | 2 | 475 kB |
| **推荐，React 与 Router 合包** | **670 kB** | **2** | **389 kB** |

最后两种方案首屏体积相近。把 Router 放进已必需的 React 包，最大分包有更多增长余量。列表首屏 CSS 预计由 141 kB 降至 54 kB。世界详情和会话都通过 Host 的舞台模块使用通道及其校验依赖。两条路径同时延后，列表才可以省掉这部分依赖。所有页面一起懒加载时，约 558 kB 的外壳仍需加载世界列表模块才能使用。

推荐方案冷启动直达世界详情约 847 kB / 9 个 Host JS 文件，直达会话约 846 kB / 12 个 Host JS 文件，均未计独立 Frame。合并图标的候选能把会话降到 8 个文件，但列表增加约 11 kB。先保留路由间的自然共享，若直达受请求数拖慢，再用同一设备对比这个选项。

| Frame 方案 | 入口 JS | 入口 JS 文件数 | 最大 JS 分包 | 首次用到编译器后合计 |
| --- | ---: | ---: | ---: | ---: |
| 当前构建 | 1401 kB | 1 | 1401 kB | 1401 kB |
| 只拆静态包，单列解析与编译依赖 | 1394 kB | 6 | 420 kB | 1394 kB |
| 仅延后编译器 | 1020 kB | 1 | 1020 kB | 1397 kB |
| **推荐，延后编译器并拆 React、编辑器、Zod** | **1018 kB** | **5** | **417 kB** | **1395 kB** |

Frame 减少的约 383 kB 主要惠及无需编译的会话。带组件会话、作品介绍和插件设置仍需约 377 kB 编译器 JS。现有 `compiler.ts` 已在第一次实际编译时初始化约 12.33 MB 的 `/esbuild.wasm`。本方案不改变 Wasm 的大小、地址和触发条件。内存构建验证了产物结构和警告处理，未运行候选页面，不能由体积推算启动耗时。

复测时工作树仍在变化。执行清单中的复测命令得到 Host 968.82 kB、Frame 1401.76 kB。同轮候选的 Host 仍为 670 kB，Frame 为 1019 kB，最大分包分别为 389 和 418 kB。两轮结论一致，表中保留首轮横向对比值。

## 实施设计

### 1. 依赖警告限定到已知来源

在 `apps/web/vite.config.ts` 的 `build.rollupOptions.onwarn` 统一处理双入口。归一化路径分隔符，要求真实的 `/node_modules/` 路径段，按最后一个该段之后的完整包内路径匹配，兼容 pnpm 嵌套目录。缺失 ID、未知路径或内容均调用 Vite 提供的默认处理函数。保留报错、分包警告和 CLI 汇总测试。

| Rollup 代码 | 允许的完整包内路径 | 必须同时满足 |
| --- | --- | --- |
| MODULE_LEVEL_DIRECTIVE | `react-router/dist/development/index.mjs`、`react-router/dist/development/dom-export.mjs` | 指令为 `"use client"`，两入口均为浏览器客户端 |
| INVALID_ANNOTATION | `zod/v4/core/util.js` | 说明注释同时包含 `@__PURE__` 和 `IIFE: esbuild never tree-shakes` |
| INVALID_ANNOTATION | `zod/v4/core/regexes.js` | 说明注释同时包含 `@__PURE__` 和 `Anchors a pattern source` |

当前 React Router 7.9.6 与 Zod 4.6.7 在 Host 命中 4 次、Frame 命中 2 次。升级时核对原始日志，若上游修复即删除对应匹配。可在内存诊断构建中显式覆盖 onwarn 并转交默认处理器来查看原始警告。CLI 的 `--verbose` 只能看到 Vite 继续输出的内容。不要直接改依赖源文件或在 CLI 中按整行关键字吞掉警告。

### 2. 模型连接测试

`request.ts` 顶层读取 document。保留 `connection-test.ts` 的纯逻辑和现有请求类型，移除动态导入与默认实现，由 `ModelConnectionTest.tsx` 静态导入 api 并显式传入。函数参数建议为 `(modelConfigId, request, signal?)`，同步更新唯一调用点。请求仍只在点击后发出，保留 URL 编码、取消、返回值校验、提示与凭证边界。

### 3. Host 路由

- 保留 `main.tsx` 的地址转换、Hash Router、AppShell、ManagementProvider 及世界列表静态加载。在 `App.tsx` 中声明数据路由，通过 lazy 和字面量 import 引用五个既有页面 index，映射具名导出。插件列表和详情共用一个加载函数。
- 在 `worlds/index.tsx` 内静态导出 WorldLibraryPage，导出 loadWorldDetailPage 延迟取得详情。Shell 继续经 index 访问，避免跨模块导入内部文件。保留现有模板编辑器的二次按需加载。
- 首版 React.lazy 加 Outlet Suspense 的直达会话耗时出现明显回退。将路由表交给 createHashRouter，直接匹配地址，页面请求与外观读取并行。共用初始 Loading 和路由错误边界，用户点击重试才重新加载。站内切换保留原页面和导航直到下一页就绪。AppShell 与 Outlet context 无需修改。

### 4. Frame 加载与生命周期

在 `frame/loader.ts` 内将编译器改为首次 load 时字面量动态导入 `@sillyrealms/ui-compiler/compiler`，保留公开入口。root 与 extensions 分别创建 loader，按实例持有编译器。可直接 await 模块、检查取消，再用同步的空值赋值懒建实例。利用模块加载器合并同一模块导入，无需全局新缓存。不得让首个调用的 AbortSignal 取消其他调用。

- 导入前后和 prepare 后检查 signal，保留现有执行前检查。clear 只清已创建实例的编译缓存，空批次及 clear 都不能触发下载。保持 batch 的按 scope 缓存、并发和局部失败语义。
- 保留 extensions 的实例计数、最后一个使用者释放、失败条目淘汰和 ui.retry。编译器文件失败继续走组件异常反馈。浏览器可能缓存模块失败，需验证同页重试与用户重新加载的实际行为，不承诺每次重试均会重新下载。
- CodeMirror 保持输入框同步可用。继续由编译器检查模块声明与 npm 资源，保持内容安全策略、SDK 共享实例及双来源隔离。若带组件场景实测明显变慢，撤回这一处懒加载，改用已对比的静态解析与编译分组。

### 5. 构建与发布

在原有两次独立构建上设置 `output.manualChunks` 和 `onlyExplicitManualChunks: true`，仅按精确包名或作用域匹配，其他模块交给 Rollup。Host 仅分出 react、react-dom、scheduler、react-router 和 react-router-dom 组成的框架包。Frame 分为 React 运行时、编辑器（@codemirror、@lezer、@marijn、style-mod、w3c-keyname）和 zod 三组。编译器由动态导入自然成包。静态备选才增加 @babel 与 esbuild-wasm 分组。

保持独立目录、默认哈希文件名和单层 `/assets/`。服务端 `surfaces.ts` 只接受该目录下符合文件名规则的静态资源。原生打包 `bundle-runtime.mjs` 会递归复制 host 和 frame，`verify.mjs` 校验内容清单。保留 `/assets/licenses.txt`、Worker 和 Wasm。无需跨来源共享 JS、放宽路径或修改服务端缓存。验证两端页面自身的 modulepreload 不提前拉取延迟模块。

## 范围和交付

| 领域 | 判断 | 约束 |
| --- | --- | --- |
| 数据库 | 不涉及 | 无数据写入、迁移或备份变更 |
| 架构 | 涉及 | 仅前端加载时机与分包，保持现有模块归属和公开入口 |
| 接口 | 涉及 | 仅内部函数签名，HTTP、SDK、桥协议不变 |
| 依赖 | 涉及 | 使用已锁定依赖，无增删、升级或锁文件变更 |
| 安全 | 涉及 | 验证同源资源、隔离、授权及编译检查，权限不变 |
| 兼容策略 | 涉及 | 保留 Web、桌面、Android 的路径、深链与失败恢复行为，无旧数据兼容分支 |

按[任务清单](tasks.md)逐项交付。应用加载行为变化同步维护 Web 与舞台文档，现有架构原则及跨模块授权保持不变。若需要改变模块职责或契约，先重审范围。按任务保留独立改动，回退时同步撤回对应分组和导入，重建并整套替换 HTML 与哈希资源，避免新旧文件混用。无需数据库恢复。
