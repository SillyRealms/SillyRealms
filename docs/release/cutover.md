# 构建与交付

从仓库根目录按 [贡献指南](../../CONTRIBUTING.md#本地开发) 安装依赖并运行检查。Web 使用本机 45862 和 45863，原生宿主使用 45860 和 45861。构建和原生验证需串行执行，避免中途重写同一输出目录。

## 应用升级发行

首次安装需取得包含更新器的基线包。桌面标签 vX.Y.Z 和 Android 标签 android-vX.Y.Z 按端发布，Android 直发使用 assembleDirect 并递增 versionCode。Web 以 web-vX.Y.Z 的正式 Release 提供版本说明，server 与 web 的 package.json 版本须一致。客户端固定读取 SillyRealms/SillyRealms 的公开 Releases，忽略草稿、预发布与无关标签。

发布维护者在受保护的环境中保管 P-256 私钥。仓库变量 SR_UPDATE_PUBLIC_KEY 是对应 SPKI DER 的 Base64，签名步骤的 SR_UPDATE_SIGNING_KEY 是 PEM 私钥。Windows 另设 SR_WIN_PUBLISHER 为受信任证书的发布者名称。继续使用现有平台的签名凭据和 macOS 公证。首次发布前核实实际公钥及签名身份，后续保持连续。当前客户端只认打包时的公钥，直接替换公钥将中断老版本更新。不要提交私钥或将其传入客户端构建。

标签工作流验证发行权限、签名并上传草稿。macOS 在 DMG 之外提供分架构 ZIP，Windows 提供 NSIS EXE，Android 提供 APK。工具 tools/release/update-manifest.mjs 比对本地字节与 GitHub 资产摘要，签发 sr-update.json 与 sr-update.sig。签名覆盖版本、附件、说明摘要、产品身份和兼容范围。桌面更新器的本地元数据由已验证的安装包生成，禁止另读仓库级 latest。首版签名清单支持数据库 7 和应用 0.1.0 起的兼容版本。变更数据库支持范围前验证连续升级与恢复。

发布前逐条核对面向用户的说明。更改草稿说明或资产后必须对同一提交和最终资产重新执行签名及回读，签名不符不得发布。按两份测试包验证每个目标，核对匿名下载、签名、取消、升级和原存档。正式发布需另行授权。撤回异常 Release，已安装用户通过更高版本修复。

## 存储与身份

产品显示名称统一为 SillyRealms。Web 默认数据目录已调整，原生端的数据位置、安装身份和密钥标识保持不变。首次启动只安装[发行清单](../../distribution/manifest.json)中的内容，不导入旧版存档。

数据库 application_id 保持 `0x53525633`，只接受 user_version 为 8 的数据库，不执行历史数据迁移。版本或身份不符的库在开库前返回 `DATABASE_IDENTITY`，非空无库目录返回 `FOREIGN_DATA_ROOT`。请保留原件和对应程序。如需另行初始化，请指定独立空数据根。旧程序不能直接读取新库，回退时按[恢复说明](../recovery.md)成对恢复。

插件表使用 `deleted` 记录卸载状态。仅接受字符串协议 `"0.1"` 的插件包，旧包需要重新打包。单段插件 ID 不提供别名。预设与包内预设均只接受 `specVersion: "1.0"`。

发行包携带经过核验的 [GitHub 预装快照](../../distribution/README.md#插件来源)。首次预装无需联网。已卸载的插件不会在重启或升级后自动恢复。

| 环境 | 固定标识与默认位置 |
|---|---|
| Web | `~/.sillyrealms/data/`。可用绝对路径 `SR_DATA_ROOT` 指定独立数据根 |
| 桌面 | 应用 ID 为 `com.sillyrealms.next.desktop`。macOS 使用 `~/Library/Application Support/SillyRealms Next/data`，Windows 使用 `%LOCALAPPDATA%\SillyRealms Next\data` |
| Electron | 在系统应用配置目录下保留 `SillyRealms Next` 和分区 `persist:sr-next`。测试可用 `--user-data-dir` 指向临时目录 |
| 凭据 | macOS 钥匙串服务为 `SillyRealms.independent.api-model`。Windows 保留数据目录内的加密凭据 |
| Android | 应用 ID 为 `com.sillyrealms.next`，使用应用私有目录和 Keystore 别名 `sr-next-models-v1` |

Web 不会自动读取或搬迁原目录 `~/.sillyrealms-next/web`。如需重置 Web 本地数据，先停止服务并核对实际数据根，备份需要保留的内容，再移走或删除整个数据根。下次启动将重新初始化。只删除数据库文件会留下其他资源，可能触发 `FOREIGN_DATA_ROOT`。重置数据根不会清除 macOS 钥匙串里的密钥或浏览器站点数据。

切换前的源码由 Git 标签 `archive/pre-next` 标记，可在仓库外通过 `git archive archive/pre-next` 提取。该标签只包含已提交的内容。数据备份单独保存，恢复步骤见[恢复说明](../recovery.md)。

## 增量迁移

[版本清单](../../apps/server/src/main/migrations.ts)独立于应用版本。启动检查清单从基线到目标是否连续且每步只前进一版。新库使用各模块最新完整 schema 直接建库。同版启动不创建备份，不执行历史步骤。受支持的旧库只执行尚未完成的步骤。

[迁移执行器](../../apps/server/src/infra/sqlite/migrate.ts)在业务初始化前检查源库，使用 SQLite 备份接口制作并校验[升级前副本](../recovery.md#数据库迁移失败)。整条链在同一个事务中执行。每步成功后更新 user_version，提交前检查完整性、外键，并与按当前 schema 新建的内存库对照表、列、外键和索引等结构。校验失败或任一步抛错都会回滚整条链。应用后续的内容初始化和文件操作在此事务范围之外。

新增版本时按以下步骤维护。

1. 在表所属模块更新完整建表定义，并编写从上一版转换的同步函数。通过业务模块公开入口提供，固定当时的 SQL 和转换语义。已发布步骤不修改。
2. 在版本清单末尾追加 `{from:7,to:8,up:migrate7To8}` 这样的步骤，同时把 current 提升到目标版本。多个模块参与同一版时由组合根在同一步内按依赖顺序调用。步骤只使用传入的 prepare 和 exec，返回 undefined，失败抛错。
3. 保留[冻结的 V7 结构](../../tests/fixtures/schema-v7.sql)，增加新版历史夹具和业务数据断言。[入口测试](../../tests/database-migrations.test.ts)核对拒绝旧库及新库重启，[执行器测试](../../apps/server/src/infra/sqlite/migrate.test.ts)覆盖连续升级、备份和回滚。另测 CHECK 约束、生成列表达式和业务 JSON 含义，单靠 SQLite 元数据不能验证全部语义。

## 本地原生验收

Android 需要 JDK 17、compileSdk 36、Build Tools 35.0.0、NDK 28.2.13676358、CMake 3.22.1。准备脚本校验 runtime.lock.json，可指定 SR_ANDROID_NODE_HOME 提供已校验的 SDK。以下示例在 Apple Silicon 上生成本地测试包并运行两端验证。

```sh
SR_RELEASE_SIGNED=false pnpm desktop:package
./apps/android/gradlew -p apps/android :app:assembleDebug :app:assembleDebugAndroidTest
bundle="$PWD/apps/desktop/dist/packages/mac-arm64/SillyRealms.app"
SR_TEST_DESKTOP="$bundle/Contents/MacOS/SillyRealms" pnpm test:native
node tools/release/verify.mjs apps/android/build/content apps/desktop/dist/content "$bundle/Contents/Resources/sr"
```

仅验证嵌入内容时，可依次运行 `pnpm desktop:build`、`pnpm android:assets`、`pnpm test:native`。Android 设备测试另需在专用 arm64 测试设备上安装两份 Debug APK，再运行 `adb shell am instrument -w com.sillyrealms.next.test/androidx.test.runner.AndroidJUnitRunner`。本地脚本测试与设备证据分开记录，见[验证矩阵](matrix.md)与[限制](limitations.md)。

## CI

[常规检查](../../.github/workflows/ci.yml) 从根提交归档解包，验证源码可独立安装、构建和测试。手动运行[桌面](../../.github/workflows/desktop.yml)或 [Android](../../.github/workflows/android.yml) 工作流可生成内部测试包。正式发布分别使用与应用版本匹配的 `vX.Y.Z` 或 `android-vX.Y.Z` 标签，经签名和验证后生成草稿。归档标签不会触发发布。

## 授权与发行声明

1. 在仓库根目录执行 `pnpm license:check`。核对各工作区的许可字段、SRCL 英文正文、中文参考译文和 Apache-2.0 许可全文、原生声明以及[发行授权记录](../../distribution/README.md#再发行授权)。缺项或不匹配会报错。待审、受限及摘要变化允许本地验收，输出复核列表。
2. 运行 `pnpm build` 和 `pnpm test:release`。在设置页打开“软件许可与第三方声明”，核对英文主协议，分别展开中文参考译文和附加声明，检查三个 Apache-2.0 包和第三方声明。Web 的 `host/assets/licenses.txt` 随桌面资源目录和 Android 的 sr.zip 一并交付。原生资源重建后，运行 `node tools/release/verify.mjs apps/desktop/dist/content apps/android/build/content` 校验字节一致性。只有单端时只传该端目录。
3. 对外分发源码、Web、安装包或托管前运行 `pnpm license:publish`，并人工核对最终交付的文件与[第三方声明](../../THIRD-PARTY-NOTICES.md)。桌面和 Android 标签工作流在签名前执行严格检查。内部构建不代表获得发布许可。检查失败时保留本地验收，暂停对外发布并核对具体来源。
4. 核对发行用途。若属于 [SRCL 第 1 条](../../LICENSE) 所列的平台商业发行或运营，须事先取得许可方的明确书面授权。分发时保留 SRCL、Apache License 2.0 全文、修改标记和适用声明。按各组件许可核对额外义务。
5. 归档本版源码、授权记录、产物清单和对应下载地址。回退时恢复同一版本的程序、源码和声明。不要用新版本的许可替换历史版本的记录。

## 资源切换

使用完整的服务端 dist，包含 bootstrap，三端均无需复制 distribution。验证全新工作区、保留数据升级、主题和配套样式修复、预装删除后重启，以及缺失初始化记录时不会恢复预装。模板变更应提升 version，保留已有系统预设。

## 三端 Beta 发行

三个标签分别使用 `vX.Y.Z-beta.N`、`android-vX.Y.Z-beta.N` 和 `web-vX.Y.Z-beta.N`，对应桌面、Android 和 Web。统一应用版本，Android 逐次增加 versionCode。所有 Beta 设置为 GitHub 预发布，使用手动安装，不发布稳定渠道更新清单。客户端仍只选择稳定候选。

桌面标签仅在明确匹配 Beta 版本时允许内部打包，无 Apple 公证和 Windows 发布者签名。稳定标签仍强制签名和公证。Android 按构建回执验证未签名 APK 后使用持续保管的本地密钥签名。Web 使用 `pnpm web:package` 生成自带依赖的 tar.gz，在解压目录参照[启动说明](web.md)验证。公开前检查分发记录、资源清单、构建提交和附件 SHA-256。
