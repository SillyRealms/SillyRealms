# 用 SR CLI 开发插件

先写 `manifest.json`，再绑定声明的处理函数。SDK 从清单推导变量名、工具参数、Hook 输入和可用的上下文接口。只提供 UI、预设或技能的包可以直接做静态检查和构建。完整字段与生命周期见[插件安装与调用](runtime/plugins.md)。

组件和插件页面采用[前端 SDK 0.6.0](authoring.md#前端-sdk-060) 和 Frame 16。主页与设置页通过 [RunAPI 指定存档](runtime/plugins.md)读取本插件的轮次数据。服务端使用 `@sillyrealms/plugin-sdk` 0.4.0，插件清单协议为 0.4，见[页面与固定](runtime/plugins.md#页面与固定)。

写插件界面前先核对[设计规范](web-ui.md#界面设计规范)。插件主页、设置页和会话组件均可从 `@sillyrealms/sdk` 使用与世界卡相同的[基础界面组件](authoring.md#基础界面组件)。表单、标签面板和业务状态在插件内组合。下拉选择统一使用 `SR.Select`。

## 准备开发环境

在平台仓库根目录使用 [package.json](../package.json) 指定的 Node.js 和 pnpm 版本。首次使用或升级平台后先构建本地 SDK 和宿主。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm sr plugin --help
```

下例假定插件项目位于 `../weather`。命令接受绝对路径或相对当前目录的路径，省略时使用当前目录。也可以在插件目录直接执行 `node /path/to/SillyRealms/tools/cli/index.mjs plugin validate`。使用已链接的 `sr` 可执行文件时，对应命令是 `sr plugin validate`。

## 从一项工具开始

在插件根目录新建 `manifest.json`。这里的工具有一个必填的字符串参数，标题、描述和参数只写一次。

```json
{
  "specVersion": "0.4",
  "id": "demo/weather",
  "name": "天气",
  "version": "1.0.0",
  "runtime": {
    "entry": "quickjs",
    "path": "runtime/main.js",
    "tools": [
      {
        "name": "forecast",
        "title": "查询天气",
        "description": "读取指定地点最近记录的天气",
        "arguments": {"place": "string"}
      }
    ]
  }
}
```

运行 `pnpm sr plugin types ../weather`，然后在插件中创建以下两个源文件。清单始终写发布包内的 JS 路径。

`runtime/main.ts`

```ts
import { defineRuntime } from './generated/runtime'
import { bindForecast } from './forecast'

export default defineRuntime(plugin => {
  bindForecast(plugin)
})
```

`runtime/forecast.ts`

```ts
import type { Plugin } from './generated/runtime'

export function bindForecast(plugin: Plugin) {
  plugin.tool('forecast', async ({place}, _scope, ctx) => {
    if (!ctx.sessionId) return {text: '未绑定存档'}
    const row = await ctx.pluginData.get({
      scope: 'weather', scopeId: ctx.sessionId, key: place
    })
    return {text: row ? String(row.value) : '暂无天气记录'}
  })
}
```

`place` 会推导成 `string`。工具可能由没有会话的 `complete` 调用。按存档查数据前要检查 `ctx.sessionId`。修改清单后重新运行 `types`。更多示例见[变量、动态上下文、工具及 Hook 绑定](runtime/plugins.md#绑定运行时)。用 JavaScript 写模块时，将两个扩展名改成 `.js`，去掉类型导入与参数注解，在辅助函数上方写 `/** @param {import('./generated/runtime').Plugin} plugin */`。也可只写一份返回 [PluginEntry 对象的 JS 表达式](runtime/plugins.md#直接编写表达式)，直接运行 `validate` 和 `build`。

## 生成文件与编辑器

`runtime/generated/` 供工具生成文件使用。建议将它和 `dist/` 加入插件项目的 `.gitignore`。生成命令会覆盖同名产物，移动平台目录或在其他设备开发时应重新生成。

| 文件 | 用途 |
| --- | --- |
| `runtime.ts` | 导出当前插件的 `defineRuntime` 和 `Plugin`，调用平台的通用 SDK |
| `manifest.schema.json` | 来自 Contracts 的 JSON Schema，可在编辑器中关联根清单 |
| `tsconfig.json` | 提供本机平台 SDK 的类型路径和编译选项，供独立项目继承 |

在插件根目录的 `tsconfig.json` 中合并以下配置，即可让编辑器解析 SDK。纯 JS 项目可在编译选项中加 `"noImplicitAny": false`。

```json
{
  "extends": "./runtime/generated/tsconfig.json",
  "include": ["runtime/**/*.ts", "runtime/**/*.js"]
}
```

例如 VS Code 可以在项目设置中关联清单，保持清单字段符合严格协议。

```json
{
  "json.schemas": [
    {"fileMatch": ["/manifest.json"], "url": "./runtime/generated/manifest.schema.json"}
  ]
}
```

Schema 提供字段名、枚举和结构提示。跨文件引用、重名、路径限制及实际导出由校验命令和宿主检查。

## 检查与打包

```sh
pnpm sr plugin inspect ../weather
pnpm sr plugin validate ../weather
pnpm sr plugin build ../weather
```

| 命令 | 检查与输出 |
| --- | --- |
| `inspect` | 读取当前协议的清单及技能目录，输出 JSON。可在编写入口前查看能力和最低宿主版本，不执行脚本 |
| `validate` | 临时生成类型，检查入口和引用的模块，组装实际安装包，运行宿主静态检查与 QuickJS 导出检查。项目目录无写入 |
| `build` | 通过与 `validate` 相同的检查后，写入 `dist/demo--weather-1.0.0.zip` 并打印路径。失败时返回非零状态，原有 ZIP 保持不变 |

- 入口优先取清单指定位置的同名 `.ts`，否则取 `.js`。模块使用默认导出，可引用 `runtime/` 内的相对 JS、TS 文件和 `@sillyrealms/plugin-sdk`。构建使用平台固定编译选项，隔离工作目录内重新生成绑定，忽略上次生成的类型、作者构建钩子和项目依赖。模块打包为一份独立 JS 表达式。纯 JS 对象表达式保留原文。
- ZIP 包含清单、编译后的入口、声明的预设和语言文件、图标、两种页面和组件依赖、技能、素材及标准许可文件。检查通过后仍应核对发行内容和第三方许可。避免把私有文件放进 `assets/` 或 `skills/` 等随包目录。输入拒绝符号链接。
- `types` 和 `inspect` 允许查看要求更新宿主的清单。安装前检查会拒绝不满足的最低版本。宿主安装仍需先静态预检、用户确认，再在 QuickJS 中检查实际导出。CLI 通过校验不会在本机安装、启用、调用处理函数或授予任何额外权限。
- 本地验证可直接上传构建后的 ZIP。新装插件自动启用，将它加入预设即可测试 `run` 和 `execute` 的工具调用。测试 `complete` 时在请求的 `plugins` 中显式列出插件 ID。Hook 按已启用实例的声明分发。若通过 GitHub 发布，请将 `sr plugin build` 输出的 `dist/<publisher>--<name>-<version>.zip` 原样上传到 `v<version>` 正式 Release。先在草稿中上传附件，核对 GitHub 报告的大小与 SHA256 再发布。只上传源码或只创建标签无法在线安装。详见[公开仓库与版本](runtime/plugins.md#公开仓库与版本)。

## 定位错误和升级

参数错误会标出源文件、行列和相关清单字段。若收到 `PLUGIN_DECLARATION_MISMATCH`，按导出名和清单路径核对遗漏、重复、未声明或无效的绑定。各处理函数可以异步，注册必须在同步的 setup 内完成。校验通过仅说明包可加载，实际效果仍要在独立测试环境验证。

清单仅支持 `specVersion: "0.4"`，旧协议包会收到 `PLUGIN_SPEC_UNSUPPORTED`。页面使用 `pages.home` 和 `pages.settings`。无页面包省略 `pages`。仅当清单包含 `pages.home` 时才允许 `pinned: true`，固定入口始终打开主页。升级时同步核对 [9 个 Hook 及触发范围](runtime/plugins.md#hook-名称和触发资格)，更新清单、处理函数和插件自身版本，重新生成、检查并打包。

服务端 Hook 统一使用 `(param, ctx)`，事件参数在 `param`，除独立删轮通知外，通过 `ctx.execution` 读取执行元数据。只处理成功叙事时订阅 `agentFinished` 并检查 `ctx.execution.mode === 'run' && param.status === 'completed'`。服务端不提供 Agent 调用入口。前端会话组件通过 `useSRAgentAPI()` 发起推理，通过 `useSRSessionEvents()` 订阅平台或插件发布的事件。

会话插件通过 [ctx.world 和 ctx.state](runtime/plugins.md#世界定义与状态) 访问世界定义和实际值。组件对应 [useSRWorld 和 useSRState](runtime/stage.md)。
