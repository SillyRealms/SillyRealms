# 插件页面与导航 · 实施方案

## 评估和边界

可实施。现有世界介绍与插件设置已共用 PackageView、隔离来源的 Frame、TSX 加载器和受限桥。沿用这条链路，新增业务编排集中在 `apps/web/src/host/plugin-pages/`。现有管理页、Shell、协议、服务端和原生入口各自接线。保留 React SDK 0.4.0 接口、样式体系、资源 API、构建流程和服务端运行时。

严格升级会使旧包暂时不可用。保持旧安装记录、来源、启停状态、用户数据、更新与卸载能力。已安装包由用户升级，不按预装覆盖。保留行动建议预装，发行输入必须来自适配后的独立仓库正式 Release，按 distribution/README.md 获取并核对，旧快照无法通过新发行校验。工作区两个插件在平台完成后适配，其余第三方包由作者升级。

## 清单与页面

```json
{
  "specVersion": "0.4",
  "id": "example/memory",
  "version": "1.0.0",
  "name": "记忆管理",
  "pinned": true,
  "pages": {"home": "components/pages/Home.tsx", "settings": "components/Settings.tsx"}
}
```

去掉顶层 settings。pages 可省略，声明时严格限定上述两个键、至少一个，各值为 components/ 内的单个 .tsx 入口，支持子目录。pinned 为可选布尔值，默认 false，无页面时不能为 true。无页面包仍须有其他有效贡献。Contracts、JSON Schema、打包、预检、安装和重载共用校验。作者工具合并收集依赖，服务端按页面独立交付依赖，静态声明错误定位到对应字段。页面编译、运行错误仅影响当前页面。

| 页面 | 管理详情 | 固定入口 |
| --- | --- | --- |
| 无 | 管理 | 不显示固定开关和主页入口 |
| home | 管理、打开主页 | home |
| settings | 管理、设置标签 | settings |
| 两者 | 管理、设置标签、打开主页 | home |

## 运行边界与实例

```mermaid
flowchart LR
  Shell --> Host[Host 路由与页面选择]
  Host --> API[管理 API /pages/:page]
  API --> Plugins[插件实例与页面依赖]
  Host --> Mount[PackageView]
  World[世界详情] --> Mount
  Mount --> Frame[独立来源 Frame 14]
  Frame --> Component[TSX 加载器和 React SDK]
  Component --> Bridge[受限消息桥]
  Bridge --> Host
```

| Frame kind | layout | Host 选择 |
| --- | --- | --- |
| session | fill | 会话舞台 |
| world | autoHeight | 世界、角色和开局介绍 |
| plugin | fill | 主页占满主内容区 |
| plugin | autoHeight | 管理详情内设置标签 |

Host 通过 `GET /plugins/:publisher/:name/pages/:page` 向当前活动实例取单页和绑定，核对 instanceId，凭证留在 Host。保留现有 settings 用途绑定，允许本插件 PluginData 四项及指定存档 RunData 两项读取，服务端逐次复核。模型与素材沿用现行接口。Frame 无页面子类型。来源、窗口、握手和协议校验保持不变。

路由为 `#/plugins`、`#/plugins/:publisher/:name` 及详情后缀 `/home`、`/settings`。原生恢复只放行完整合法路径。页面键为插件 ID、页面和 instanceId。切换、同版本覆盖、升级时重新挂载。离开、失效和重试释放通信、观察器及请求。停用、失效或缺少该入口返回详情，卸载返回列表。切换主题和语言原地更新 Frame、样式与 SDK 上下文，Pin、无关变更和同实例重连保留输入。

Host 捕获页面请求、初始化超时、连接中断、编译和渲染失败，显示平台错误页，允许重载、返回管理、查看与复制有界的文本详情。不得输出绑定或完整请求。不修改启用、固定或其他页面状态。

## 持久化与刷新

V10 先备份再事务升级到 V11，新增独立 plugin_pins 表，插件 ID 唯一，按 position 顺序查询。旧安装初始不固定。首次安装和卸载后重装在安装事务内按清单初始化，启停、失败、重试、覆盖和升级不重算。卸载无论是否保留数据都在同一事务删除偏好。写入携带 installationRevision 并按插件串行，重复开启不移位，取消再开启追加。停用、失效、升级移除页面时隐藏导航并保留偏好。当前没有页面时始终隐藏固定开关和主页入口，已有固定记录也不例外。已打开的主页退出到管理详情，旧链接同样回退。

全局单条管理 SSE 订阅，首次与重连重新对账。轻量 `GET /plugins/navigation` 输出有序 pinnedPlugins 与可见项，复用本地化名称、图标及优先页面。详情经 `PATCH /plugins/:publisher/:name/pinned` 更新。固定变化独立通知，不刷新会话实例。列表与详情按需读取目录，旧请求不能覆盖新结果。

## 发布与回退

按任务表验证全新与已有工作区、失败回滚、跨窗口和原生恢复。升级前备份完整工作区，回退时关闭服务，将原应用、原发行输入和同一时点完整工作区一起恢复。禁止直接降 user_version 或用单库备份覆盖已发生文件变化的目录。发行前分别验证两个独立插件并核对正式快照。
