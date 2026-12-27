# 世界卡版本目录实施任务

配套[技术方案](design.md)。已完成实现，按直接压缩所选版本目录验收。所有破坏性演练使用隔离数据根。

## 任务与交付顺序

| 顺序 | 可执行任务 | 验收结果 |
|---|---|---|
| 1 | 建立安装定位查询与路径校验，准备带不同封面、样式、组件的多个版本和同版本不同内容的夹具 | 数据库按安装 ID 只返回一个当前定义。版本号与 revision 分离。无效路径、链接、非法版本被拒绝 |
| 2 | 将 ZIP、JSON、作者目录、预装和远程输入统一成完整待发布目录。拆分数据库覆盖和磁盘替换判断 | JSON 有 world.json，ZIP 无额外包装层。预检和取消无新目录。下载摘要及大小按接收的字节校验 |
| 3 | 实现单版本目录切换、失败还原、故障记录与删除互斥 | 首装、新增、覆盖当前、覆盖非当前、降级和另存独立通过。故障后可恢复，不改变无关版本或副本 |
| 4 | 把世界素材、组件、样式和导出绑定到同一当前版本。保留来源修订失效检查 | 同版本替换后旧组件失效，降级后全部包内文件来自低版本。导出中途切换不产生混合包 |
| 5 | 收敛下载接口、菜单、三语提示和原生保存契约 | /original 返回 404。Web、桌面和 Android 只导出 ZIP。取消保存不写目标。删除提示覆盖所有本地版本 |
| 6 | 在独立数据根实现并演练旧目录转换、重启恢复、冲突诊断与回退 | 旧 ZIP、空 package 的 JSON、已改名副本与预装卡均可升级。第二次启动不重复转换。原件离开活动目录，数据库与存档保持原值 |
| 7 | 完成平台回归、跨端验证与文档更新 | 对照下表记录实测结果和未测环境。核对插件安装、资源读写及发行输入无变化 |

先完成 1–3，再接入 4–6，最后执行 7。编写迁移逻辑与在真实数据根执行迁移分开授权。

## 计划文件树

`+` 表示新增，`~` 表示修改。删除旧入口及相关分支，不删除整个源码文件。以下为计划范围。实际实现将启动编排放在 library/index.ts，目录转换放在 content/index.ts，未单独增加 layout.ts。文件交付在 infra/files 和 api/routes/media.ts 增加打开时复核。组件与样式的回归集中在 tests/world-layout.test.ts。

```text
SillyRealms/
├── apps/server/
│   ├── ~ AGENTS.md                         记录 World 路径解析与存储职责
│   └── src/
│       ├── ~ main/compose.ts                持锁后、预装和服务开放前调用恢复及转换
│       ├── ~ api/routes/worlds.ts           移除原件，单一 ZIP 响应和临时文件释放
│       └── world/
│           ├── ~ store/worlds.ts            读取当前作品版本、修订、安装身份，分批列出迁移目标
│           ├── ~ content/index.ts           统一暂存、显式版本定位及公开文件操作
│           ├── ~ content/files.ts           校验安装根、版本目录与限定包内路径
│           ├── ~ content/archive.ts         JSON 落盘、ZIP 解包、直接归档版本内容
│           ├── + content/publication.ts     目标目录切换、撤回、暂存和中断记录
│           ├── ~ library/install.ts         处理目标安装 ID、副本身份与修订提交
│           ├── ~ library/index.ts           绑定素材与导出，移除 original，公开恢复入口
│           ├── + library/layout.ts          核对库中安装与故障记录，组织旧布局转换
│           ├── ~ read/index.ts              组件与样式绑定定位信息
│           └── ~ sessions/index.ts          组合删卡、删档与目录回收
├── apps/web/src/
│   ├── ~ host/pages/worlds/WorldActions.tsx 仅保留导出动作，说明删除范围
│   ├── ~ host/pages/worlds/download.ts       固定请求 export，保留 UTF-8 文件名
│   ├── ~ host/transport/android.ts           更新 saveWorld 调用
│   ├── ~ ui/i18n/locales/management.ts       三语菜单与确认文案
│   └── ~ ui/i18n/locales/errors.ts           文件冲突与恢复提示，核对旧原件专属文案
├── ~ packages/contracts/src/native.ts        收窄 Android 请求定义
├── ~ apps/android/app/src/main/java/com/sillyrealms/android/MainActivity.kt
│                                             固定导出地址，保持选择器与取消逻辑
├── tests/
│   ├── ~ world-library.test.ts               版本矩阵、身份、原件断言替换、导出清单
│   ├── + world-layout.test.ts                旧布局、重启、失败还原和并发覆盖
│   ├── ~ world-provider.test.ts              样式、组件切换与修订失效
│   ├── ~ server-media.test.ts                世界素材按当前版本读取，插件不变
│   ├── ~ server-flow.test.ts                 单一导出、旧路由 404、ZIP 内容
│   ├── ~ initialization.test.ts              启动时序与预装不复活
│   ├── ~ product/pages.spec.ts               菜单、同版本重装、降级、副本下载与删除
│   └── ~ native/android.test.mjs             服务端导出与原件移除，另做原生保存实测
└── docs/
    ├── ~ runtime/world.md                    目录、覆盖、导出和删除语义
    ├── ~ runtime/server.md                   移除原件接口，更新下载约定
    ├── ~ web-ui.md                           菜单和多端回归步骤
    └── ~ recovery.md                         旧目录转换、空间不足、中断与回退
```

复用 [versions.ts](../../apps/server/src/world/library/versions.ts) 的远程校验和 [replacement.ts](../../apps/server/src/world/sessions/replacement.ts) 的存档约束。通过 World 已有公开入口组合，预期无需调整模块依赖图、SQLite schema、插件模块和发行清单。

## 必测矩阵

| 场景 | 关键断言 |
|---|---|
| 1.0.0 → 2.0.0 → 1.2.0 A → 2.0.0 → 1.2.0 B | 每次确认前后检查库中一条定义、版本目录集合及文件内容。最后只导出 B。A 独有文件消失，无关版本的文件摘要不变 |
| 同版本 ZIP 改为纯 JSON | 旧组件、图片和样式不残留。新目录和导出 ZIP 均只有 world.json，重新导入成功 |
| 数据库当前版本目录缺失 | 无历史回退，不以最高版本代替，不用缓存掩盖损坏 |
| 同名不同 ID、另存副本、改名与批量改标签 | 按目标安装 ID 写目录。副本导出保留独立 ID，去掉原更新地址。验证本地文件名和包内字段的差异 |
| 旧存档与远程版本 | 不兼容的角色或状态、过期 token、过期 revision、摘要不符、下载取消都不改变有效版本和目录 |
| 发布、覆盖、删除各阶段终止 | 分别在旧目录移走、新目标落位、数据库提交和清理前后中断重启。检查同版本重装按修订恢复，重复恢复无副作用 |
| 并发导出、组件加载、同 ID 重装 | 只能返回单一版本或明确冲突。不会误删重装后的文件，无临时包泄漏 |
| 旧数据升级 | 覆盖 ZIP、JSON、重名副本、损坏清单、链接、空间不足、同名目标冲突和迁移中断。验证备份可完整恢复 |
| 跨端与范围 | 下载仅含当前包，排除玩家状态、uploads、其他版本和原件。插件版本目录与资源调用保持原行为 |

从仓库根目录运行 `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:product`、`pnpm test:stage`。按现有原生构建前提执行 `pnpm desktop:build`、`pnpm android:assets`、`pnpm test:native`。另行编译 Android 应用，验证系统文件选择器保存与取消。Node 侧 HTTP 测试无法覆盖 Kotlin 界面与文件写入。记录可用设备、覆盖范围和失败证据。

## 本次验证记录

- lint、typecheck、pnpm test 通过。继续完善删除校验和旧目录核对后，重跑世界卡、服务、启动、媒体与恢复相关 8 个文件，共 61 项通过。
- 产品测试 93 项通过。舞台测试 78 项通过，依赖外部世界包的 1 项另用《小饭馆》1.2.0 验证通过。同一实际包的副本导出删除流程也通过。
- 默认原生端口已被本机正在运行的程序使用。临时构建副本将两个端口改为 51846、51847，保留原测试与断言，Android 服务和桌面测试共 4 项通过。项目端口未改。Android Debug APK 构建成功。没有连接设备，未实测系统文件选择器。
- 故障测试覆盖模拟中断现场、数据库回滚和重新启动。未在真实存档上迁移、制造磁盘耗尽或执行设备断电演练。
