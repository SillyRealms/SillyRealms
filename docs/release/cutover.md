# 构建与交付

定版前先读[发布规范](README.md)，确认渠道、版本、正文和附件。下文按实际执行顺序组织。示例中的 `0.1.3-beta` 仅演示命令，执行前请替换为目标版本。所有命令均在 SillyRealms 仓库根目录运行。

## 统一发行步骤

### 1. 准备源码与发行输入

1. 按[本地开发](../../CONTRIBUTING.md#本地开发)准备 Node.js 22.23.2、pnpm 10.12.1 和锁定依赖。核对本次变更范围，保留无关工作。准备签名机上的 Git、已登录目标仓库的 GitHub CLI、Android SDK 及[签名身份](#签名与凭据)。
2. 同步[应用版本及版本码](README.md#版本与标签)，写好[本版正文](README.md#release-正文)。比对上次公开发行的实际版本和签名身份。检查[发行资源](#资源切换)、[数据兼容性](#存储与身份)及 OTA 清单兼容范围。
3. 执行[授权与发行检查](#授权与发行声明)，按变更选择[验证用例](matrix.md)。交付时记录本次证据和[未测项](limitations.md)，历史验收不自动沿用。以下命令可复验应用更新链路。

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm build
pnpm exec vitest run tests/app-update.test.ts
pnpm exec vitest run tests/product/app-update.spec.ts --no-file-parallelism
node --test tools/release/update-manifest.test.mjs
pnpm license:publish
```

### 2. 签署提交与打标签

按[贡献与签署要求](../../CONTRIBUTING.md#代码贡献与签署)完成变更复核、本人授权确认和 `git commit -s`。提交前确认暂存范围。对外推送前核对目标远端与现有标签，确认本次发布范围。示例假设当前分支为 `main`，且已准备好待发布提交。

```sh
version=0.1.3-beta
tag="v$version"
git status --short --branch
git remote get-url origin
git ls-remote --tags origin "refs/tags/$tag"
git show "HEAD:docs/release/$version.md"
```

确认标签尚未占用、工作区干净、正文和版本都已进入目标提交后执行下列命令。仓库如要求走合并请求，先合入变更，再从合入后的提交打标签。

```sh
git tag -a "$tag" -m "SillyRealms $version"
git push --atomic origin HEAD:main "refs/tags/$tag"
```

### 3. 构建与核对回执

[常规 CI](../../.github/workflows/ci.yml)检查分支提交的独立源码归档。[Android](../../.github/workflows/android.yml) 和[桌面](../../.github/workflows/desktop.yml)工作流由同一个 `v*` 标签触发。工作流只有仓库内容读取权限，产物上传到 Actions。创建 GitHub Release 和签署更新清单在本地签名机执行。

| 构建目标 | 标准来源 | 签名机复核 |
| --- | --- | --- |
| Android ARM64 | Linux 构建 `assembleDirect` 未签名 APK | 核对应用 ID、名称、版本码、架构和内置更新公钥，本地签署，检查证书连续性及对齐 |
| macOS 两种架构 | 分架构 Mac 运行器 | 核对 DMG、架构及内置公钥，正式版另核对 ZIP、开发者签名和公证 |
| Windows x64 | Windows 运行器 | 核对 NSIS 安装包和内置公钥，正式版另核对发布者签名 |
| Web | 相同标签源码 | 依照[本地开发](../../CONTRIBUTING.md#本地开发)启动，核对工作区和管理页面 |

[标准发布脚本](../../tools/release/publish.mjs)只接收两个标签推送工作流均成功的结果。它按事件、提交和标签选择运行记录，使用[构建回执](../../tools/release/receipt.mjs)检查文件集合、提交、标签、公钥和逐文件摘要。另核对常规 CI 结果。手动工作流和本地测试包不会自动成为发布输入。

**本地补包例外。** 若云端排队或不可用，先确认允许替换的目标和范围。使用独立干净目录检出同一标签及锁文件，验证依赖、资源与公钥，按对应平台工作流构建并生成同格式回执。保留其他成功任务的原始产物，逐份核验来源、摘要和签名。记录替代原因、构建环境、提交、回执及未验证项。标准脚本没有本地产物入口，需单独审核补包和汇总步骤，不能把失败或取消的工作流标为成功。Windows 语音组件当前使用 [Windows C# 编译器](../../apps/desktop/scripts/build-speech.mjs)，单台 Mac 尚未覆盖全平台构建。

如需为本地补包生成回执，先核实实际安装包内的公钥和版本，再将该目标的安装包单独放进空目录。以下示例假设安装包已放进 `dist/release/local-input`。回执只记录构建来源和摘要，不能代替更新清单签名。

```sh
test "$(git rev-parse HEAD)" = "$(git rev-parse "$tag^{commit}")" &&
  GITHUB_SHA="$(git rev-parse HEAD)" GITHUB_REF_NAME="$tag" \
  SR_UPDATE_PUBLIC_KEY="$(node tools/release/local-keys.mjs public)" \
  node tools/release/receipt.mjs dist/release/local-input
```

### 4. 建草稿并签名

在签名机的干净工作区检出目标标签，确认 `git rev-parse HEAD` 与远端标签所指提交一致。以下命令使用上文的 `version` 和 `tag`。先检查同名 Release 是否存在，已有草稿就复用，已公开则停止。

- **Beta** 直接执行 `pnpm release "$version"`。脚本自动读取对应版本的 Markdown，创建预发布草稿，并校验草稿正文与标签内的文案一致。
- **正式版** 当前脚本新建草稿时会默认生成 GitHub 提交摘要。为遵循正文规范，先用以下命令创建正式版草稿，已有草稿则人工核对正文。再执行 `pnpm release "$version"` 复用它。正式版正文一致性目前由发布者核对。

```sh
# 仅在正式版尚无草稿时执行，version 为不含 -beta 的版本号
gh release create "$tag" --repo SillyRealms/SillyRealms --verify-tag --draft \
  --title "SillyRealms $version" --notes-file "docs/release/$version.md"
```

脚本下载并核验构建回执，签署 APK，生成 `SHA256SUMS`，上传缺少的附件。随后根据 GitHub 回读的最终正文和资产生成[签名清单](../../tools/release/update-manifest.mjs)，回读全部附件并核对摘要。输出保存在 `dist/release/<version>/combined/`。执行时不要并发修改草稿。

### 5. 公开与回读

对照[交付清单](README.md#交付清单)复核草稿、附件数量和说明。取得本次公开发布授权后，在相同提交执行以下命令。

```sh
pnpm release "$version" --publish
gh release view "$tag" --repo SillyRealms/SillyRealms --json url,isDraft,isPrerelease,assets
```

`--publish` 会重新核验输入、生成签名并公开草稿。若无草稿，它也可直接创建并公开，正式版务必先按上一步准备正文。不要用 GitHub 页面直接公开尚未签署的草稿。

1. 用未登录的请求访问公开 Release 及下载地址。核对标签、版本、预发布标记、正文摘要、签名、附件 ID 和大小。将安装包和 `SHA256SUMS` 下载到同一空目录，在 macOS 执行 `shasum -a 256 -c SHA256SUMS`。
2. 按[更新验收](matrix.md#应用更新)验证上一兼容版本的选包、取消、安装交接、重启版本及原存档。同版再次检查不得重复提示。区分模拟、真机和公开下载证据。
3. 归档提交、标签、工作流或本地构建来源、回执、公开地址、摘要、验收记录及未测项。密钥、用户数据和带凭据的日志不得进入公开材料。

## 中断、撤回与恢复

| 情况 | 处理 |
| --- | --- |
| 云端构建失败 | 查失败步骤。偶发错误可重试相同提交。需要改源码时重新定版，不移动已推送标签 |
| 草稿上传中断 | 先确认没有其他上传任务。核对远端已上传附件的状态和摘要。相同输入可重跑草稿步骤补缺，脚本不会覆盖已有安装包 |
| 草稿正文、附件或签名有变化 | 停止公开。检查差异，恢复与标签一致的正文和对应产物后重新签署、回读。更换附件会改变资产 ID |
| 公钥、证书、摘要或版本不一致 | 保留草稿和证据，核实来源。禁止跳过校验、临时换密钥或降级安装 |
| 公开后发现问题 | 依发布授权撤回问题版本，检查公开列表不再提供该版本。已安装用户通过更高版本修复。不要直接编辑已签名正文或替换附件 |
| 数据需要恢复 | 退出应用，保留当前副本和升级前备份，按[恢复说明](../recovery.md)成对恢复应用与数据。切换源码或撤回 Release 不会恢复本地数据 |

## 签名与凭据

- 更新清单使用 P-256 密钥。Android 应用签名使用独立的发行密钥。两份私钥由本地签名机保管，保护好密钥文件、口令与恢复副本。GitHub 仓库变量 `SR_UPDATE_PUBLIC_KEY` 仅存放 SPKI DER 公钥的 Base64。Android 和桌面安装包均嵌入该公钥。
- 发布前用 `node tools/release/local-keys.mjs check` 检查本地签名身份可用性，用 `node tools/release/local-keys.mjs public` 对照仓库变量。不要在发布中执行 `init`。已有客户端只信任内置公钥，密钥轮换需要单独的过渡方案。Android 覆盖安装还要求证书连续和更高的版本码。
- 正式 macOS 工作流使用 `MAC_CSC_LINK`、`MAC_CSC_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`。正式 Windows 工作流使用 `WIN_CSC_LINK`、`WIN_CSC_PASSWORD` 和发布者变量 `SR_WIN_PUBLISHER`。平台签名凭据只通过对应工作流的受保护配置提供。核对 macOS 公证、Windows Authenticode 和预期发布者。

## 应用升级发行

从 0.1.2-beta 起支持[统一更新渠道](README.md#更新渠道)。0.1.1-beta.1 用户需手动安装一次新基线。Android 经系统确认覆盖安装。正式桌面版之间使用 macOS ZIP 或 Windows NSIS 自动安装。当前桌面包未启用系统签名自动安装，或目标为 Beta 时，下载验证后由用户点击「打开安装包」完成安装。

清单 schema 2 将仓库、标签、提交、Release ID、说明摘要、兼容范围和各平台目标一并签名。每个目标包含应用身份、平台、资产 ID、名称、大小及 SHA-256，Android 还包含版本码。当前最低应用版本为 `0.1.2-beta`，数据库兼容范围为 V10 至 V12。检查[数据库清单](../../apps/server/src/main/migrations.ts)和[签名清单生成器](../../tools/release/update-manifest.mjs)一致，并验证拒绝不匹配的版本与结构。服务负责[检查、下载与取消](../runtime/server.md#应用更新)，宿主负责最终核验与系统交接。

## 存储与身份

产品显示名称统一为 SillyRealms。Web 默认数据目录已调整，原生端的数据位置、安装身份和密钥标识保持不变。首次启动只安装[发行清单](../../distribution/manifest.json)中的内容，不导入旧版存档。

数据库 application_id 保持 `0x53525633`，接受 V10 和 V11 增量升级及布局匹配的 V12 数据库。版本或身份不符的库在开库前返回 `DATABASE_IDENTITY`，非空无库目录返回 `FOREIGN_DATA_ROOT`。请保留原件和对应程序。如需另行初始化，请指定独立空数据根。旧程序不能直接读取新库，回退时按[恢复说明](../recovery.md)成对恢复。

插件表使用 `deleted` 记录卸载状态，`source` 仅有 `github`、`local`。`pin_position` 为空表示未固定，已固定的插件按该列升序排列。唯一索引仅包含非空位置，卸载时清空该列。World 的安装和会话绑定独立维护，插件表无世界引擎条目或保留 ID。插件包只接受 `specVersion: "0.4"`。世界卡使用 `specVersion: "1.0"`，系统预设、用户预设和包内 Agent Definition 均使用 `specVersion: "1.1"`。不转换旧字段、ID 或历史业务数据。

发行包携带 [GitHub 预装快照](../../distribution/README.md#插件来源)。首次预装无需联网。所有插件首次安装默认启用，标准叙事默认关联「状态与记忆」。升级保留已有开关及预设。已卸载的插件不会在重启或升级后自动恢复。

| 环境 | 固定标识与默认位置 |
|---|---|
| Web | `~/.sillyrealms/data/`。可用绝对路径 `SR_DATA_ROOT` 指定独立数据根 |
| 桌面 | 应用 ID 为 `com.sillyrealms.next.desktop`。macOS 使用 `~/Library/Application Support/SillyRealms Next/data`，Windows 使用 `%LOCALAPPDATA%\SillyRealms Next\data` |
| Electron | 在系统应用配置目录下保留 `SillyRealms Next` 和分区 `persist:sr-next`。测试可用 `--user-data-dir` 指向临时目录 |
| 凭据 | macOS 钥匙串服务为 `SillyRealms.independent.api-model`。Windows 保留数据目录内的加密凭据 |
| Android | 应用 ID 为 `com.sillyrealms.next`，使用应用私有目录和 Keystore 别名 `sr-next-models-v1` |

Web 不会自动读取或搬迁原目录 `~/.sillyrealms-next/web`。如需重置 Web 本地数据，先停止服务并核对实际数据根，备份需要保留的内容，再移走或删除整个数据根。下次启动将重新初始化。只删除数据库文件会留下其他资源，可能触发 `FOREIGN_DATA_ROOT`。重置数据根不会清除 macOS 钥匙串里的密钥或浏览器站点数据。

源码归档只包含已提交的内容。数据备份单独保存，恢复步骤见[恢复说明](../recovery.md)。

## 上下文贡献升级

同一次提交构建服务端、Contracts 0.4.0、[前端 SDK 0.6.0](../authoring.md#前端-sdk-060)、插件 SDK 0.4.0、Host 和 Frame，核对[桥协议 16](../../packages/contracts/src/frame.ts)。版本不一致时拒绝握手。重新加载已打开的页面，回退时恢复同一版本的程序与完整数据根。世界安装只读取当前版本目录，旧 package/source 布局不转换。

发布前核对声明 `dynamicContext` 的脚本。临时和持久贡献均包含 key、title、content、retention，说明使用 detail。工具、UI 和资源使用 `providerType` 与 `providerId` 确认身份。工具只接受 `text` 和可选的 `data`。升级前核对插件返回值和存档中的工具结果格式，平台不转换旧格式。预设选择由 `useWorld` 和有序 `plugins` 数组决定。

核对 [Agent 请求与取消规则](../runtime/stage.md#agent-调用与取消)。`run` 与 `execute` 显式传入 `agentId` 和 `input`，`complete` 使用完整 `messages` 和可选的 `plugins`。确认断连时已受理的正式轮次继续结算，临时调用中止且不写线程。每次推理独立记录用量与观测。

插件清单版本仍为 `0.4`。核对 [9 个服务端 Hook](../runtime/plugins.md#hook-名称和触发资格) 与 `(param, ctx)` 签名，旧名称直接拒绝。执行身份来自 `ctx.execution`，删轮通知独立派发。服务端插件没有 Agent 调用入口。协议变更不增加数据库迁移。

## 增量迁移

[当前版本清单](../../apps/server/src/main/migrations.ts)基线为 V10，目标为 V12。升级前创建 `.migration-backup.sqlite`，所有步骤在同一事务内执行。V10 升至 V11 时创建空的 `plugin_pins`，已有插件默认未固定。V11 升至 V12 时将固定位置写入 `plugins.pin_position`，保留停用插件的顺序，再删除旧表。新库直接使用各模块完整 schema。重开同版库先检查身份、完整性和外键，再与同版新库核对对象、约束、列、索引、外键和表标志。同版本缺表返回 `DATABASE_INCOMPLETE`，其他布局差异返回 `DATABASE_SCHEMA_MISMATCH`。V10 以下或高于 V12 的工作区拒绝打开。请按[恢复说明](../recovery.md#数据库迁移失败)保留原有工作区。

通用[迁移执行器](../../apps/server/src/infra/sqlite/migrate.ts)和[执行器测试](../../apps/server/src/infra/sqlite/migrate.test.ts)继续保留，独立验证连续步骤、备份与事务回滚。[应用入口测试](../../tests/database-migrations.test.ts)用冻结的 V7、V10 夹具和 V11 增量结构建立隔离测试库，核对固定顺序、备份、重开与回滚，验证拒绝旧版、未来版本、错误身份和同版结构漂移，核对原文件未改写。

## 本地原生验收

Web 使用本机 45862 和 45863，原生宿主使用 45860 和 45861。构建和原生验证需串行执行，避免中途重写同一输出目录。

Android 需要 JDK 17、compileSdk 36、Build Tools 35.0.0、NDK 28.2.13676358、CMake 3.22.1。准备脚本校验 runtime.lock.json，可指定 SR_ANDROID_NODE_HOME 提供已校验的 SDK。以下示例在 Apple Silicon 上生成本地测试包并运行两端验证。

```sh
SR_RELEASE_SIGNED=false pnpm desktop:package
./apps/android/gradlew -p apps/android :app:assembleDebug :app:assembleDebugAndroidTest
bundle="$PWD/apps/desktop/dist/packages/mac-arm64/SillyRealms.app"
SR_TEST_DESKTOP="$bundle/Contents/MacOS/SillyRealms" pnpm test:native
node tools/release/verify.mjs apps/android/build/content apps/desktop/dist/content "$bundle/Contents/Resources/sr"
```

仅验证嵌入内容时，可依次运行 `pnpm desktop:build`、`pnpm android:assets`、`pnpm test:native`。Android 设备测试另需在专用 arm64 测试设备上安装两份 Debug APK，再运行 `adb shell am instrument -w com.sillyrealms.next.test/androidx.test.runner.AndroidJUnitRunner`。本地脚本测试与设备证据分开记录，见[验证矩阵](matrix.md)与[限制](limitations.md)。

## 授权与发行声明

1. 在仓库根目录执行 `pnpm license:check`。核对各工作区的许可字段、SRCL 英文正文、中文参考译文和 Apache-2.0 许可全文、原生声明以及[发行授权记录](../../distribution/README.md#再发行授权)。缺项或不匹配会报错。待审、受限及摘要变化允许本地验收，输出复核列表。
2. 运行 `pnpm build` 和 `pnpm test:release`。在设置页打开“软件许可与第三方声明”，核对英文主协议，分别展开中文参考译文和附加声明，检查三个 Apache-2.0 包和第三方声明。Web 的 `host/assets/licenses.txt` 随桌面资源目录和 Android 的 sr.zip 一并交付。原生资源重建后，运行 `node tools/release/verify.mjs apps/desktop/dist/content apps/android/build/content` 校验字节一致性。只有单端时只传该端目录。
3. 对外分发源码、Web、安装包或托管前运行 `pnpm license:publish`，并人工核对最终交付的文件与[第三方声明](../../THIRD-PARTY-NOTICES.md)。桌面和 Android 标签工作流在签名前执行严格检查。内部构建不代表获得发布许可。检查失败时保留本地验收，暂停对外发布并核对具体来源。
4. 核对发行用途。若属于 [SRCL 第 1 条](../../LICENSE) 所列的平台商业发行或运营，须事先取得许可方的明确书面授权。分发时保留 SRCL、Apache License 2.0 全文、修改标记和适用声明。按各组件许可核对额外义务。
5. 归档本版源码、授权记录、产物清单和对应下载地址。回退时恢复同一版本的程序、源码和声明。不要用新版本的许可替换历史版本的记录。

## 资源切换

使用完整的服务端 dist，包含 bootstrap，三端均无需复制 distribution。按[发行输入说明](../../distribution/README.md)先编译协议校验器，再锁定正式预装原件，最后完整构建。验证全新工作区、同一基线重开、旧库拒绝、主题和配套样式修复、预装删除后重启，以及缺失初始化记录时不会恢复预装。模板变更应提升 version，保留已有系统预设。
