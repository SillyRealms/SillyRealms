# SillyRealms Web

解压后在此目录运行 `npm start` 或 `node apps/server/dist/main/web.js`。使用 Node.js 22.23.2 或较新的兼容版本，已包含运行依赖，无需安装。当前版本使用 macOS 钥匙串存储模型凭据，完整体验需要在 macOS 主机上启动。

在本机浏览器打开 http://127.0.0.1:45862 。服务仅绑定本机。舞台使用独立端口 45863。端口冲突时可以分别指定 `SR_WEB_PORT` 和 `SR_STAGE_PORT`。请保留两者的来源隔离。

默认数据位于 `~/.sillyrealms/data`。当前版本新建 V12，支持从 V10 和 V11 备份升级。首次启动可用 `SR_DATA_ROOT="$HOME/.sillyrealms/v12-data" npm start` 指向独立空目录。关闭时按 Ctrl+C。更换版本前请停服并备份完整数据目录。Web 版本需手动更换程序文件。同一基线且结构一致时可重用数据目录。遇到旧库时保留原程序与完整数据目录，请勿单独删除数据库或修改版本号。第三方声明见 `apps/web/dist/host/assets/licenses.txt`。
