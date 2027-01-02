# 参与 SillyRealms

欢迎提交世界卡、插件、问题反馈和代码改进。

- 分享作品请参考[作者文档](docs/authoring.md)与[发行内容](distribution/README.md)，说明体验入口、版本、所需能力和素材授权。
- [反馈问题](https://github.com/SillyRealms/SillyRealms/issues)时请说明系统、应用版本、复现步骤、预期与实际结果。请先清除密钥、个人存档和观测正文中的敏感内容。
- 按[本地开发](#本地开发)启动项目。修改前了解[模块边界](docs/architecture.md)，为行为变化增加回归测试，按[检查命令](#本地检查)验证。涉及平台构建时另见[原生验收](docs/release/cutover.md#本地原生验收)。

## 代码贡献与签署

提交前阅读 [DCO 1.1](https://developercertificate.org/) 和[模块授权范围](LICENSING.md)。使用 `git commit -s` 为自己的每个提交添加 Signed-off-by 行，确认具备提交权。姓名、邮箱及贡献记录会公开。只为自己有权确认的贡献签署。

贡献者保留自己的权利，按目标模块的许可提交原创代码。核心协议以[英文正式版](LICENSE)为准，另有[中文参考译文](LICENSE.zh-CN.md)。

- 向核心提交代码时，请在合并请求或提交说明中明确确认“我同意 [SRCL-1.0](LICENSE) 第 2 条，允许项目维护主体按调整后的许可发布我的贡献，并将其用于 SillyRealms 商业版本及云服务。”DCO 签署仅确认提交资格，不能替代这项授权。
- 向 SDK、插件 SDK 和 Contracts 提交代码适用 Apache-2.0。仅对这些包的贡献无需确认 SRCL 条款。
- 作品投稿按作者单独授予的权限处理。

请勿把无权按上述条件授权的实现直接并入核心。引入外部组件请注明来源、版本、许可和改动，保留原声明。作品投稿单独说明作者、素材权利和允许的用途，按[发行内容说明](distribution/README.md)记录。维护者在合并前核对签署行、模块范围及相应的授权确认。

## 本地开发

用 Node 22.23.2 和 pnpm 10.12.1，在仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开 <http://127.0.0.1:45862>。另一个端口 45863 专供舞台。首次启动安装发行内容，进入模型管理添加文本模型即可开始对话。已构建时用 `pnpm start`。停止用 Ctrl+C。

`pnpm dev` 显示构建进度、警告摘要和启动结果。只构建用 `pnpm build`。三条命令都可追加 `--verbose` 查看详细日志，例如 `pnpm dev --verbose`。CI 和重定向输出使用静态纯文本。

Web 默认数据目录为 `~/.sillyrealms/data/`，可用 `SR_DATA_ROOT` 指定其他绝对路径。首次启动不会自动迁移旧目录。Web 入口面向本机单用户，持久化密钥使用 macOS 钥匙串。数据库版本要求与重置步骤见[存储与身份](docs/release/cutover.md#存储与身份)。

## 本地检查

完整本地检查按顺序运行。页面用例需要本机 Chrome 或 Playwright Chromium。验收前先关闭占用测试端口的 SillyRealms 实例。

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm smoke
pnpm test:stage
pnpm test:product
pnpm test:release
```

架构检查报告源文件、行、违规目标和规则。smoke 使用临时 SQLite。test:release 在临时数据根启动真实 Web 进程并模拟故障，校验产物后输出 dist/release/inventory.json。原生验证另见交付说明。

## 相关资料

- [玩家流程](docs/product.md) · [维护与模块边界](docs/architecture.md) · [插件与世界卡](docs/authoring.md)
- [发布规范](docs/release/README.md) · [验证矩阵](docs/release/matrix.md) · [限制](docs/release/limitations.md) · [构建与交付](docs/release/cutover.md) · [恢复](docs/recovery.md)
- [测试索引](tests/scenarios.md) · [发行内容来源](distribution/README.md)

[社区承诺](docs/community-promise.md) · [创作者权益](docs/creator-rights.md) · [许可问答](docs/licensing-faq.md) · [品牌使用](TRADEMARK.md)

SDK、插件 SDK 和 Contracts 采用 Apache-2.0。作品与素材另行授权。分发前请核对[授权范围](LICENSING.md)、[第三方声明](THIRD-PARTY-NOTICES.md)和[发行授权记录](distribution/rights.json)，运行 `pnpm license:publish`。若发行输入含待核实或受限内容，请勿对外发布整包或完整源码快照。
