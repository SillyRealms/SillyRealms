# 发行资源

`distribution/` 只保存构建输入。根目录执行 `pnpm build` 时，服务端编译后由 [构建工具](../tools/release/build-resources.mjs)读取 [manifest.json](manifest.json)，校验主题、模板、世界卡及插件快照，把确定性归档、摘要、索引和版本信息写入 `apps/server/dist/bootstrap/`。Web、桌面和 Android 均随服务端携带这份私有资源。运行中无需访问源码、相邻仓库或此目录。

| 目录 | 交付内容 | 工作区规则 |
| --- | --- | --- |
| `builtin/themes/` | 中性灰、暖白、奶油。主题可带阅读样式 | 每次启动补缺、修复和整包同步，保留用户选择 |
| `builtin/templates/` | 只读的 `narrative-template.json` | 供新建、补齐系统预设和主动恢复使用。已有预设保留修改 |
| `preinstall/worlds/driving/` | 《教妹妹开车》及素材许可 | 新工作区安装一次，之后由用户管理 |
| `preinstall/plugins/` | 行动建议 GitHub 快照 ZIP | 首装离线安装，允许后续停用、卸载或手动更新 |

资源使用 `version` 表示版本。世界和预设格式为 `specVersion: "1.0"`。世界卡版本取自作品的 `publication.release.version`。打包去除代码文件的 `.txt` 后缀。只处理清单选中的原件。小饭馆仅用于外部专项验收，详见[测试样本](../tests/scenarios.md)。

## 插件来源

世界引擎由宿主注册。行动建议由独立仓库发布，`preinstall.plugins` 锁定仓库身份、版本、提交、原始归档和摘要。用户看到的安装来源为 GitHub，平台升级不会覆盖已装插件或恢复已卸载的插件。

维护快照时先执行 `pnpm build`，再运行 `node tools/release/prepare-preinstalled.mjs owner/repository`。此维护命令需要联网，读取最新正式 Release 并校验来源。复核清单和 ZIP 后一起交付。正常构建仅校验本地文件。更新后运行 `pnpm build`、`pnpm test:stage` 和 `pnpm test:release`。

## 再发行授权

[授权记录](rights.json)按清单引用的相对来源路径登记，目录从 `distribution/` 起算。每一项必须说明署名或来源、授权依据及范围。请勿提交私人合同或联系方式。

| status | 含义 |
| --- | --- |
| pending | 需要核实来源、许可或随包分发范围 |
| restricted | 已知存在限制，现有依据不足以覆盖计划的公开分发 |
| cleared | 已核准该版本随社区版公开分发。evidence 指明可复核的授权依据，sha256 固定已审内容 |

运行 `pnpm license:check` 获取当前摘要。单文件取原始字节的 SHA-256。目录按路径排序，依次将相对路径、零字节、文件 SHA-256 小写十六进制和换行送入 SHA-256。源文件变动后需重新核实，不能只刷新摘要。归档另按发行清单核对版本、提交及文件哈希。

公开前须获得覆盖相关用途的授权，或将未核准内容及其源文件移出公开发行范围，调整清单和相关验收。避免在公开源码快照中遗留无权分发的材料。社区版发行核准不自动涵盖会员运营、二创或模型训练。
