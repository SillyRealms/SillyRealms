# 世界卡资源声明与 useSRAssets() 实施任务

本清单配套[统一方案](design.md)。按 SDK 0.2 和 Frame 9 的破坏性变更实施，主项目不改相邻独立作品。

## 交付清单

- [x] **1. 资源声明**　保留结构和 URI 安全检查，移除分类、内容、关联、重复及资源文件存在性检查。保留世界引擎投影、开场白及其他展示引用校验。
- [x] **2. 对象契约**　[公共类型与请求](../../packages/contracts/src/assets.ts) 和 [SDK 方法](../../packages/sr-sdk/src/types.ts) 只提供 get、read、write。
- [x] **3. 文件定位**　[文件层](../../apps/server/src/infra/files/asset-directory.ts) 限制路径，[来源服务](../../apps/server/src/platform/assets/index.ts) 区分显式包和自身上传。安装仅按当前版本定位，移除旧目录自动转换。
- [x] **4. 展示与读取**　[单文件凭证](../../apps/server/src/api/asset-ticket.ts) 和 [路由](../../apps/server/src/api/routes/assets.ts) 复核会话、实例、版本和文件身份，整读限量，展示支持 Range。
- [x] **5. 舞台调用**　[Host](../../apps/web/src/host/client/assets.ts) 区分组件、平台和无会话入口。[SDK](../../packages/sr-sdk/src/services.ts) 传递视图修订和取消信号。
- [x] **6. 来源与目录**　列出当前世界与活动插件，按需浏览单包文件，每页最多 100 项。每个文件自带展示地址。
- [x] **7. 主仓库调用方**　预装驾驶世界 1.2.1、舞台测试和作者示例切换新版。内置和独立作品均不提供旧接口。
- [x] **8. 验证**　检查协议、目录、HTTP、舞台、介绍页、原生构建和发行输入。对外分发需要单独复核驾驶世界源码摘要。

## 验收矩阵

| 场景 | 可观察结果 |
| --- | --- |
| 同一舞台加载世界、插件并打开 `/context` | 资源查询不请求 contexts 接口，打开弹窗仍由平台按需查询。没有有效上下文记录的已启用插件仍可提供随包文件 |
| 平台与组件互换调用身份、旧版 Frame 握手 | 组件不能调用 contexts.list 或 contexts.detail，平台身份不能代替资源绑定。会话内未携带组件令牌时，get、read、write 均被拒绝。旧协议触发不匹配提示 |
| 任意分组省略分组 prompt，sprite 引用 MP4，music 引用 PNG，自定义组引用 JSON、字体或未知格式 | 声明通过校验。平台不按 type 区分，文件访问与上传仍各自执行原有安全规则 |
| 重复分组 type、组内和跨组重复 id、重复或未定义的角色 ID | 导入、存储、世界视图和导出保留顺序、重复项及 metadata。世界引擎仍只按原规则提供分组与条目变量 |
| 字段类型错误、缺少条目 prompt、空 characterIds、非对象 metadata、非法 URI 或越界路径 | 仍拒绝导入，错误定位到字段。开场白使用未授权角色仍失败 |
| JSON、ZIP、作者目录仅在 resources 中声明缺失文件 | 可导入和导出。浏览无虚构文件，精确 get 返回 null，直接 read 返回 ASSET_NOT_FOUND |
| 相同缺失文件还被封面、头像或样式引用 | 其他引用依原规则拒绝。归档路径和组件依赖检查不变 |
| 按角色和 emotion 选中世界立绘 | 本地筛选不发请求。精确查询一次取得对象，直接绑定 img.src。没有额外 URL Hook 或 Blob 下载步骤 |
| 世界 W 与插件 A、B 都有 map.png，W 另有同名上传 | 三次显式来源查询都取得对应包文件。W 自身省略来源命中上传图。分别比对每份 URL 响应与 read(asset) 的字节、MIME、大小 |
| write 成功后直接预览、重启后恢复 | 返回对象直接展示，保存 uri 后通过自身 get 恢复。无需写后查询，原安装包、资源声明和导出 ZIP 不变 |
| 选择多个文件和大型媒体 | 201 项分为 100、100、1，每项可直接取 url，空包可列出。音视频支持 HEAD、206、416 和 ETag。整读超限仍可分段展示 |
| 两条声明共用文件、未声明 JSON、远程条目 | 同文件只列一次。可直接读 JSON，远程地址沿用展示逻辑，不代理下载。角色、metadata 与模型变量不变 |
| 同版替换、降级、插件停用再启用、同路径重写 | 新请求使用当前文件。旧 URL、对象和游标不得指向替换后的内容，失效后由新查询恢复 |
| 伪造来源、凭证、其他会话、符号链接、保留产物、外部 URL | 对应请求拒绝。不能透过文件服务请求任意网络地址，URL 不包含组件绑定或机器路径 |
| 世界介绍页或插件设置页 | 仅可展示自身已知 URI，原 HTTP(S) 图片仍可展示，跨来源、枚举、read 和 write 均拒绝 |
| 页面切换、组件卸载、读写中断、磁盘失败 | 丢弃迟到结果，关闭文件句柄。发布前失败不改变旧值，临时文件得到清理 |
| 旧内容 | 旧版世界卡协议和已删除的 SDK 具名导入拒绝加载。旧 package/source 目录既不作为来源也不自动转换 |

## 验证命令

构建后先执行 `pnpm --filter @sillyrealms/server exec vitest run src/world/content/protocol.test.ts src/world-provider/provider.test.ts`，再执行 `pnpm exec vitest run tests/server-assets.test.ts tests/server-media.test.ts tests/world-library.test.ts` 和 `pnpm exec vitest run --no-file-parallelism tests/stage/assets.spec.ts tests/stage/composition.spec.ts tests/stage/plugins.spec.ts`。

共用桥改动后执行 `pnpm exec vitest run --no-file-parallelism tests/thread-context.test.ts tests/stage/thread-context.spec.ts tests/stage/bridge.spec.ts`。复用现有管理路由、弹窗与握手测试，资源权限交叉用例见 `apps/web/src/host/client/sdk.test.ts`。保留 World Provider 现有的关键词和上下文断言，单独增加资源变量回归断言。

合并前执行 `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:stage`、`pnpm test:product`。涉及发行输入时按[发行输入说明](../../distribution/README.md)补 `pnpm test:release`。执行 `pnpm desktop:build`、`pnpm android:assets`、`pnpm test:native`，分别记录构建与实际宿主媒体验证结果。

## 验收记录

- 类型检查、架构检查、lint、全量常规测试通过。舞台套件通过 83 项，产品套件通过 94 项。首轮缺少外部样本而跳过的小饭馆用例已指定 1.3.0 导入包单独执行。
- 小饭馆 1.3.0 实包通过介绍页、角色姿态切换、账本结算、删轮恢复、开局、模板和存档恢复验证。独立作品不随平台发行。
- 桌面和 Android 资源构建通过，4 项原生宿主测试通过。Android 验证使用本机运行的打包服务，未做真机操作。
- 发行验证使用独立端口。驾驶世界源码改动产生新的目录摘要，公开分发前仍需复核授权。没有执行生产数据迁移或版本回退。
