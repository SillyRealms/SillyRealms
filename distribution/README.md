# 发行资源

`distribution/` 只保存构建输入。根目录执行 `pnpm build` 时，服务端编译后由 [构建工具](../tools/release/build-resources.mjs)读取 [manifest.json](manifest.json)，校验主题、模板、世界卡及插件快照，把确定性归档、摘要、索引和版本信息写入 `apps/server/dist/bootstrap/`。Web、桌面和 Android 均随服务端携带这份私有资源。运行中无需访问源码、相邻仓库或此目录。

| 目录 | 交付内容 | 工作区规则 |
| --- | --- | --- |
| `builtin/themes/` | 中性灰、暖白、奶油。主题可带阅读样式 | 每次启动补缺、修复和整包同步，保留用户选择 |
| `builtin/templates/` | 只读的 `narrative-template.json` | 供新建、补齐系统预设和主动恢复使用。已有预设保留修改 |
| `preinstall/worlds/driving/` | 《教妹妹开车》1.2.5 及素材许可 | 新工作区安装一次，之后由用户管理 |
| `preinstall/plugins/` | 行动建议 0.0.10、状态与记忆 0.0.2 的 GitHub 快照 ZIP | 新工作区离线安装，均默认关闭。玩家可分别启用、停用、卸载或手动更新 |

资源使用 `version` 表示版本。世界卡使用 `specVersion: "1.0"`，Agent Definition 使用 `specVersion: "1.1"`，插件使用 `specVersion: "0.4"`。标准叙事模板版本为 `1.2.0`，默认 `useWorld: true`、`plugins: []`。世界卡版本取自作品的 `publication.release.version`。打包去除代码文件的 `.txt` 后缀。只处理清单选中的原件。小饭馆仅用于外部专项验收，详见[测试样本](../tests/scenarios.md)。

## 插件来源

World 由平台直接提供。构建后的 bootstrap 索引使用 `schemaVersion: 2`，只包含版本字段、`template`、`themes`、`worlds` 和 `preinstalledPlugins`。首次初始化的 `initialization.json` 仍使用 `schemaVersion: 1`，其中 `pending.plugins` 和 `pending.worlds` 只记录待完成项。

[行动建议](https://github.com/SillyRealms/action-suggestions/releases/tag/v0.0.10)和[状态与记忆](https://github.com/SillyRealms/state-memory/releases/tag/v0.0.2)分别由独立仓库交付。`preinstall.plugins` 逐项锁定仓库身份、版本、原始归档和摘要。历史快照记录真实提交，使用维护命令新增或更新的输入记录 Release ID 和附件 ID。安装来源为 GitHub。平台升级不会向已有工作区追加新插件、覆盖已有安装或恢复已卸载插件。

行动建议的手动建议和输入预测分别使用包内预设 `sillyrealms/action-suggestions#suggestions` 与 `sillyrealms/action-suggestions#prediction`。两者都通过前端 SDK 0.6.0 的 `agent.execute()` 读取主线历史，使用 `useWorld: false`、`plugins: []`，不写入用户库或新增剧情轮次。输入预测默认关闭，开启后由会话组件监听主线 `run.settled`，仅在 `status` 为 `completed` 时请求预测。

状态与记忆依赖前端和服务端的[世界状态快照接口](../docs/runtime/world.md#状态读写)。预装不改变标准叙事模板的插件列表。

### 维护快照

如果插件协议和原件同时更新，先编译校验器，再取独立插件正式 Release。完整构建会校验已有归档，不能用它来引导尚未完成的协议切换。下列两条维护命令按本次需要更新的仓库分别执行。

```sh
pnpm install --frozen-lockfile
pnpm --filter '@sillyrealms/server...' build
node tools/release/prepare-preinstalled.mjs SillyRealms/action-suggestions
node tools/release/prepare-preinstalled.mjs SillyRealms/state-memory
```

只有维护命令需要联网。命令从最新正式 Release 选取[标准 ZIP 附件](../docs/runtime/plugins.md#公开仓库与版本)，检查仓库 ID、版本、附件大小与 SHA256 并保留原始字节。维护者复核清单、SDK 和授权后再提交发行输入。禁止手改 ZIP、从相邻仓库复制开发包或跳过检查。普通构建只校验已锁定的本地文件。更新后从独立检出运行 `pnpm build`、`pnpm test:stage` 和 `pnpm test:release`。

## 再发行授权

[授权记录](rights.json)按清单引用的相对来源路径登记，目录从 `distribution/` 起算。每一项必须说明署名或来源、授权依据及范围。请勿提交私人合同或联系方式。

| status | 含义 |
| --- | --- |
| pending | 需要核实来源、许可或随包分发范围 |
| restricted | 已知存在限制，现有依据不足以覆盖计划的公开分发 |
| cleared | 已核准该版本随社区版公开分发。evidence 指明可复核的授权依据，sha256 固定已审内容 |

运行 `pnpm license:check` 获取当前摘要。单文件取原始字节的 SHA-256。目录按路径排序，依次将相对路径、零字节、文件 SHA-256 小写十六进制和换行送入 SHA-256。源文件变动后需重新核实，不能只刷新摘要。归档另按发行清单核对版本、提交及文件哈希。

公开前须获得覆盖相关用途的授权，或将未核准内容及其源文件移出公开发行范围，调整清单和相关验收。避免在公开源码快照中遗留无权分发的材料。社区版发行核准不自动涵盖会员运营、二创或模型训练。
