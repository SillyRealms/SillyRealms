# useSRAssets() 实施任务

待评审，以下均未执行。范围以[技术方案](design.md)为准。先锁定来源边界和三个方法的语义，再接通一条真实组件调用链。所有样例用平台自有最小夹具，不改发布插件或独立世界项目。

## 任务及完成条件

- [ ] **1. 固定契约和兼容基线**
  记录原始 write 返回值、URL 展示、已有 uploads 和世界分组读取的测试结果。补充来源清单、单来源文件页、引用和读取参数的严格契约。禁止调用方在写入时传入来源，禁止任意世界查询。验证类型与运行时校验一致，SDK 仅公开 get、read、write。
- [ ] **2. 两种来源共用同一套素材路径规则**，依赖 1
  复用包路径和安全打开逻辑，补齐仅遍历 assets 的目录函数、按路径取元数据及有界字节读取。目录和精确查询执行同一可见性规则。测试多层路径、中文名称、保留产物、空目录、路径穿越、编码绕过、歧义路径、符号链接、超限和取消。
- [ ] **3. 接入当前世界安装**，依赖 2
  世界库复用 installed、verify 和文件解析器。测试先装 v2 再装 v1，同版再次替换，磁盘仍保留其他版本。验证仅当前安装可查，旧引用及旧游标拒绝，读取不会打开其他版本或读取完整 world.json。
- [ ] **4. 接入活动插件**，依赖 2
  提供只含活动包摘要的插件入口，按实例复核查找文件。测试停用、启用失败、重装、卸载、无 UI、空素材、关闭插槽和预设未选择。验证原生世界来源不重复，停用不影响旧安装布局。
- [ ] **5. 组装会话资源服务和内部路由**，依赖 3、4
  注入当前目标及两种来源，完成有界分页、来源复核、会话权限和二进制响应。用两个真实会话交叉试验绑定，阻止伪造来源、历史版本和他人上传读取。模拟在目录遍历或文件读取中替换目标，返回失效错误。确认 get 无媒体正文，来源清单不触发磁盘扫描，精确查询不遍历整包。
- [ ] **6. 接通 SDK、Frame 和 Host**，依赖 1、5
  协调更新协议和类型导出，验证 Host 仅在有效会话中转发请求。通过 MessagePort 验证 Blob、MIME、字节完整性和取消。用已有 write 写入后按返回 URI 读取，验证 JSON 资源和 JSON 错误响应可以区分。覆盖旧 URL、旧版桥拒绝和无会话入口。
- [ ] **7. 端到端验证与文档**，依赖 6
  从真实世界组件和插件组件双向验收下表，补充作者示例、可枚举范围、同名语义、限制与失效恢复。运行回归命令，记录环境及结果。按工作区要求同步核心链路相关协作说明，仓库 AGENTS.md 只维护稳定职责和约束，接口细节留在 docs。

## 计划文件树

路径相对 SillyRealms 根目录。下列为下一阶段预计改动，本期仅交付两份方案文件。无计划删除项。

```text
packages/
  contracts/
    package.json                          修改  导出 assets 契约
    src/assets.ts                         新增  来源、查询、文件页与引用校验
    src/frame.ts                          修改  两个新消息和协议版本
  sr-sdk/src/
    types.ts                              修改  SRAssets 接口与公共类型
    services.ts                           修改  接通 get、read，保留 write
    index.ts                              修改  对作者导出类型，沿用原 Hook
apps/
  server/src/
    infra/files/
      assets.ts                           修改  抽取有界读取，保持 uploads 语义
      asset-directory.ts                  新增  受限目录遍历及文件元数据
      asset-directory.test.ts             新增  路径及文件边界
    world/
      content/index.ts                    修改  仅定位当前版本内的素材目录
      library/index.ts                    修改  当前安装摘要及读前读后复核
    platform/
      plugins/files.ts                    修改  从现有包定位素材目录
      plugins/index.ts                    修改  活动来源摘要和实例检查
      assets/index.ts                     新增  会话来源、目录分页和引用读取
      assets/index.test.ts                新增  访问规则、缓存失效和竞态
    api/routes/assets.ts                  新增  绑定请求、响应和错误映射
    main/compose.ts                       修改  注入目标与来源，注册路由
  web/src/host/client/sdk.ts              修改  绑定校验、分派与二进制响应
tools/architecture/
  modules.mjs                             修改  登记最小内部依赖
  check.test.mjs                          修改  允许公开入口，禁止绕过来源模块
tests/
  server-assets.test.ts                   新增  真实安装、会话授权和读写
  server-media.test.ts                    修改  旧写入、分段响应、生成结果回读
  stage/assets.spec.ts                    新增  真实组件通过 SDK 获取和读写
docs/
  authoring.md                            修改  三方法用法和随包可见性说明
  runtime/stage.md                        修改  桥协议、生命周期和展示边界
  runtime/server.md                       修改  绑定、读取范围和运行时存储
  runtime/plugins.md                      修改  活动插件来源及素材范围
  runtime/world.md                        修改  当前安装、资源分组与文件区别
AGENTS.md                                 核对并按需修改  稳定的跨模块职责约束
```

依赖登记应允许 Contracts 为 SDK、Frame 和服务提供同一份资源契约，世界内容与插件包模块按需复用文件层。API 只依赖资源服务公开类型，组合根注入世界库及插件模块公开入口。反例应拦截资源服务直接读世界 SQL、扫描插件安装根，或 Agent 依赖资源服务。保持旧媒体路由与写入流程单一，不增加平行写入实现。

## 验收矩阵

| 场景 | 可观察结果 |
| --- | --- |
| 世界 W、插件 A、B 都有 assets/map.png | 三个引用分别返回预期字节。W 能读 A，A 能读 W 和 B，其他安装 W2 不出现在目录 |
| B 没有 UI 或位置关闭 | 只要仍处于活动状态就可查。停用后从清单消失，原引用无法再次读取 |
| 世界卡使用现有 data.resources 声明 | 保留分组 type、prompt、items 和条目 id、asset、prompt。校验规则与 useSRWorld().resources 视图保持原状，导出后声明不变 |
| 已声明的本地素材和未声明的随包 JSON | 都能按本地路径找到。远程条目不触发网络请求，get、read、write 均不增删或改写声明 |
| 两个包各含 201 个文件 | 只查所选来源，分页 100、100、1，无重复遗漏。精确查询不受分页位置影响 |
| 同名上传与包文件内容不同 | 字符串读命中调用者上传，引用读命中包文件。写入无法修改其他来源、包文件或导出 ZIP |
| 重启后同来源再次读取自己的 URI | 已有 uploads 仍能读取。其他来源无法通过新方法取得这份上传 |
| 调用者换会话、替换世界或插件 | 错绑请求失败，旧引用不可静默指向新实例。读途中卸载调用组件无迟到渲染 |
| 写入非法 JSON、伪媒体、超限或中途取消 | 发布前失败不改变旧文件，临时文件被清理。已发布的文件按原 URI 可核对 |
| 图片、文本、音频、作者约定二进制 | 读取始终返回 Blob，不新增类型 API。图片展示后释放对象 URL，旧 URL 仍可 HEAD、Range |
| 无会话设置页和世界介绍 | 无法使用新会话方法，原授权功能不变。仅进入会话时不预取任何素材目录 |
| 回退匹配的宿主和旧组件 | 无数据迁移，安装包、上传、原 URL 与媒体能力仍可使用 |

## 实施时的验证命令

先用 `pnpm exec vitest run tests/server-assets.test.ts tests/server-media.test.ts` 定位服务链路问题，用 `pnpm exec vitest run tests/stage/assets.spec.ts` 验证真实组件。根据测试配置先构建必需的工作区产物。

合并前运行 `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:stage`、`pnpm test:product`。桥协议和二进制传输变更还需执行 `pnpm desktop:build`、`pnpm android:assets`、`pnpm test:native`，分别记录打包和实际 WebView 读写验证结果。构建成功不能代替运行时验证。
