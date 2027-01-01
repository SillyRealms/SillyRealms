# 模块边界与执行路径

```mermaid
flowchart TD
  Host[Web Host] -->|HTTP / SSE| API[Server API]
  Frame[Stage 与组件] -->|SDK / MessagePort| Host
  API --> Updates[应用更新]
  API --> PluginManagement[插件管理]
  PluginManagement --> GitHub[工作区 GitHub 请求与缓存]
  Updates --> GitHub
  Updates -->|签名整包交接| Native[原生宿主]
  API --> World[世界库与世界存档]
  World -->|建档事务| Sessions[Sessions]
  API --> SR[Session Runtime]
  SR --> Sessions
  SR -->|打开会话时读取| UI[静态 UI 声明]
  World -->|world/read| UI
  PR -->|插件清单| UI
  Host -->|平台布局与当前选择| Frame
  SR -->|按调用选择| Bound[本次绑定的能力]
  WP[world/capabilities] -->|useWorld 与会话绑定| Bound
  WP -->|按需取数据| World
  PR[Plugin Runtime] -->|有序显式依赖与整包启用状态| Bound
  PR -->|独立订阅| SR
  PR --> Skills[Skills 按需工具] --> Bound
  SR -->|传入执行参数| Agent[Agent]
  Agent -->|调用| Bound
  Agent -->|历史与记录契约| Threads[Threads]
  Agent -->|推理契约| Models[Models]
```

图中箭头表示运行时协作。源码依赖由 tools/architecture/modules.mjs 约束，组合根在 apps/server/src/main，HTTP 解析与流式输出归 api。agent 通过参数获得执行能力，独立编译无需 World、会话或插件实现。Threads 管理正式历史、写入凭证与恢复。Sessions 持有配置。世界业务拥有存档关系和状态。启用插件和插件私有数据分别归平台插件模块，脚本由独立 Worker 调用。

| 要改什么 | 从哪里开始 | 守住的边界 |
|---|---|---|
| 更新检查 | [应用](runtime/server.md#应用更新) 与 [插件](runtime/plugins.md#启动检查) | `main` 注入共享的 `infra/github`，各业务模块独立解释版本、检查结果和安装证据 |
| 应用库结构和历史数据 | [增量迁移](release/cutover.md#增量迁移) | 表所属模块定义 SQL，main 编排版本，infra/sqlite 负责事务和备份 |
| 消息、压缩、推理和工具循环 | apps/server/src/platform/agent | 不认识业务名称，模型续调复用已准备的能力 |
| Skill | [技能文件和执行权限](runtime/plugins.md#技能文件和执行权限) | 平台独立拥有索引和脚本执行，来源提供受限文件视图 |
| 预设、模型、计量 | [模型与预设](runtime/models-and-agents.md) | 供应商密钥按实际请求获取 |
| 会话、能力选择、Hook | [会话](runtime/session-runtime.md) | 执行不读取界面声明，runtimeConfig 保留公开选择 |
| 导入、开局、状态 | [世界业务](runtime/world.md) | 写状态走世界 API，独立于对话写入凭证 |
| 关键词、变量、资料工具 | [世界提供者](runtime/world-capabilities.md) | 按有效上下文决定是否去重 |
| 脚本与扩展 | [插件](runtime/plugins.md) | 实例租约与订阅独立，只有完成回调能追加推理 |
| 插件开发 | [开发工具](plugin-development.md) | CLI 交给 tools/plugin 生成类型及打包，经公开入口调用宿主的静态检查及隔离校验 |
| 舞台文件 | [组件文件访问](runtime/plugins.md#组件文件访问) | World Content 校验声明结构，Platform Assets 根据当前会话与插件实例选择文件，API 签发只读地址，Host 负责绑定与传输 |
| HTTP、SSE、资源 | [服务](runtime/server.md) | 入口复用同一装配，测试公开面不进入原生包 |
| 执行观测 | [Trace](runtime/trace.md) | 临时库隔离，按需查询执行链与正文 |
| 页面、命令与 SDK | [舞台](runtime/stage.md) | Host 管传输和选择，Frame 加载实际组件 |

packages 下 contracts 定义共享数据，sr-sdk 和 sr-plugin-sdk 分别面向组件与插件脚本，sr-ui-compiler 处理作者 UI。apps/desktop 和 apps/android 拥有原生宿主生命周期和系统能力。发行输入归 distribution，测试数据归 tests。增加新玩法时优先用作者包组合 SDK。分别运行 lint 和 test:release 检查依赖边与移除业务后的可编译性。

Provider 负责选择上下文并提供标题与说明。Session Runtime 按明确 agentId 取得定义并绑定来源，Agent 在预算前按当前 Thread 的有效历史判重。Threads 统一提供有效区间、历史过滤和玩家可读投影。Frame 的 `/context` 通过 Host 平台桥按需读取，不执行来源规则。

## 发行与初始化

[品牌构建](../branding/README.md)从本仓库母版派生 Web 图标、字标、原生图标和离线开屏。桌面与 Android 共用同一 HTML。管理主文档与临时页面通过各自受限的消息通道向宿主报告状态，详见[首屏交接与恢复](native-launch.md)。

[发行输入](../distribution/README.md)经构建工具校验后随服务端交付。宿主只负责提供工作区和显示启动进度。main 负责[启动顺序](runtime/server.md#启动与访问)，infra 负责应用资源访问和 SQLite 锁，platform/initialization 负责首次登记和恢复。主题统一从工作区 styles/themes 读取，阅读样式通过 styles/markdown 提供。主题归属由内部索引决定。预设模块负责模板和系统定义。插件和世界模块各自判定冲突、安装事实并提交。

世界定义和状态由 World 统一提供。Threads 验证轮次归属并保存快照，Session Runtime 绑定线程和执行窗口。组件、插件及模板共享[定义与状态语义](runtime/world-capabilities.md#模板变量)。
