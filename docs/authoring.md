# 创建扩展

世界卡把界面写进 `data.ui`。插件把界面写进 `manifest.json` 顶层 `ui`。会话中所有启用的贡献共享平台提供的阅读区和输入框。服务端脚本负责变量、上下文、工具和生命周期 Hook。纯 UI 插件只需清单和用到的组件文件。

## 基础界面组件

先查阅[平台设计规范](web-ui.md#界面设计规范)和[公共组件目录](../apps/web/src/ui/components/ui/)。世界卡、会话插件、插件主页和设置页统一从 `@sillyrealms/sdk` 引用组件。可以写 `<SR.Button>`，也可以具名导入 `Button`。平台在 Frame 内提供实现、主题和交互，无需引入宿主源码或复制 CSS。服务端插件脚本不渲染这些组件。

| 组件 | 用法 |
| --- | --- |
| `Button` | 默认 `type="button"`。外观 `variant` 可取 `primary`、`secondary`、`ghost`、`text`。提交期间用 `loading` 禁用重复操作。 |
| `IconButton` | 通过子元素或 `icon` 传入图标，必填 `aria-label`。 |
| `RowButton` | 可点击的一行，内容由子元素排版。与其他按钮并排使用。 |
| `Field` | 为一个输入控件关联 `label`、可选的 `description` 和 `error`。原有世界状态类型 `Field` 仍可使用。 |
| `Input`、`Textarea` | 单行和多行输入，支持 React 原生属性和 `ref`。用 `event.currentTarget.value` 读值。 |
| `Select` | [受控单选](#公共选择器)，提供 `aria-label`、`value` 和 `onValueChange`。 |
| `Switch`、`Checkbox` | 传入 `label`、`checked` 和 `onChange(boolean)`。开关的可见标题由调用方排版，复选框同时展示标签。说明文字可用 `describedBy` 关联。 |
| `Range` | 用 `min`、`max`、`step` 设置范围，`event.currentTarget.valueAsNumber` 读取数值。 |
| `Panel` | 带主题背景、边框和内边距的区块，内容与操作区自行组合。 |
| `Badge` | 简短状态，`intent` 可取 `neutral`、`success`、`warning`、`danger`。长文可用 `overflow="wrap"` 或 `"truncate"`。 |
| `Loading` | 加载状态，`text` 省略时使用平台本地化文案。 |
| `InfoHelp` | `label` 命名帮助按钮，`text` 提供简短解释。支持悬停、键盘和触屏。 |
| `Tabs` | 受控标签栏，`variant` 支持 `underline` 和 `segmented`。每项提供唯一 `value`、`label`、目标面板的 `panelId` 和可选的 `disabled`。 |
| `Alert` | 行内反馈，`intent` 可取 `info`、`success`、`warning`、`error`。错误使用 `role="alert"`，其他状态使用 `role="status"`。 |

各组件的属性类型均可具名导入，如 `ButtonProps`、`SelectProps`、`TabsProps`。完整定义见[前端 SDK](../packages/sr-sdk/src/controls.ts)。

### 标签栏与草稿

`Tabs` 只渲染标签栏。用 `useId()` 区分同一页面上的多个实例。按左右方向键、Home 或 End 移动焦点，按回车或空格切换。下面的例子让两个面板保持挂载，切换后仍保留输入内容。

```tsx
import {useId, useState} from 'react'
import {SR} from '@sillyrealms/sdk'

export default function Notes() {
  const id = useId()
  const [tab, select] = useState('edit')
  const [note, change] = useState('')
  return <SR.Panel>
    <SR.Tabs label="笔记" variant="segmented" value={tab} onValueChange={select} items={[
      {value:'edit', label:'编辑', panelId:id+'-edit'},
      {value:'view', label:'预览', panelId:id+'-view'},
    ]}/>
    <div id={id+'-edit'} role="tabpanel" aria-label="编辑" hidden={tab!=='edit'}>
      <SR.Field label="内容">
        <SR.Textarea value={note} onChange={event=>change(event.currentTarget.value)}/>
      </SR.Field>
    </div>
    <div id={id+'-view'} role="tabpanel" aria-label="预览" hidden={tab!=='view'}>{note}</div>
  </SR.Panel>
}
```

### 公共选择器

禁止使用原生下拉框。用 `option` 声明字符串值、文字和禁用状态。组件通过 `onValueChange` 返回选中的字符串，调用方负责更新 `value`。长列表可加 `searchable`。

```tsx
import {useState} from 'react'
import {SR} from '@sillyrealms/sdk'

export default function Settings() {
  const [size, setSize] = useState('medium')
  return <SR.Select aria-label="字号" value={size} onValueChange={setSize}>
    <option value="medium">标准</option>
    <option value="large">大</option>
  </SR.Select>
}
```

## 前端 SDK 0.6.0

组件从 `@sillyrealms/sdk` 导入以下 17 个 Hook。Host 与 Frame 同步使用协议 16。服务端脚本使用 `@sillyrealms/plugin-sdk` 0.4.0。升级时需更新源码并重新生成声明，旧入口没有别名。

| 用途 | Hook | 能力 |
| --- | --- | --- |
| 响应式数据 | `useSRSession()`、`useSRWorld()`、`useSRState()` | 存档与线程快照、世界定义、单字段订阅 |
| 事件 | `useSRSessionEvents()` | subscribe 返回取消函数 |
| 线程 | `useSRThreadAPI()` | create、list、get、delete、usage |
| 轮次 | `useSRRunAPI()` | query、get、deleteTail、stop、getData、queryData、setData、deleteData |
| 世界状态 | `useSRStateAPI()` | query、update、latestRunSnapshot、previousRunSnapshot，作用域见[状态读写](runtime/stage.md#世界状态与组件) |
| 推理 | `useSRAgentAPI()`、`useSRModelConfigAPI()` | 正式 run、临时 execute、直接 complete，以及模型配置 list、describe |
| 生成与文件 | `useSRCapabilityAPI()`、`useSRAssetAPI()` | generateImages、tts，以及文件 get、read、write |
| 插件 | `useSRPlugin()` | 本插件 pluginData |
| 输入与命令 | `useSRComposer()`、`useSRCommand()` | setDraft、offerPrediction 及声明式命令 |
| 界面 | `useSRUI()`、`useSRUIState()`、`useSRLocale()` | 面板定位、来源内临时状态、当前语言 |

`useSRSession()` 仅返回 sessionId、title、runtimeConfig、thread。无会话时抛出 SESSION_REQUIRED。快照深度只读，包括 ui 内的数组和每个元素。runtimeConfig 包含 agentId、apiModelConfigId、thinkingLevel、fontSize、ui。agentId 只表示存档选择的预设仍然存在，缺失时为 null。执行时校验模型，按预设顺序使用可用插件。thread 包含 id、status、latestRunId、activeRunId。status 为 unknown、idle 或 generating。线程参数省略时使用 main，查询单轮、停止、删尾及单轮数据操作都需要 runId。累计用量通过 `useSRThreadAPI().usage()` 查询，单轮用量见 RunView。

在组件顶层调用 Hook，命令回调只接收 rawArgs 和 signal。普通异步任务可显式传入 AbortSignal。撤销输入预测时调用 `offerPrediction(text)` 返回的函数。注销命令会取消该注册的调用，已受理的正式推理仍会继续，主动停止使用 `runs.stop({runId,threadId})`。

```tsx
import {useSRAgentAPI, useSRCommand, useSRComposer, useSRSession} from '@sillyrealms/sdk'

export default function Suggest() {
  const {runtimeConfig, thread} = useSRSession()
  const agent = useSRAgentAPI()
  const composer = useSRComposer()
  useSRCommand({
    id: 'idea', title: '给出建议',
    async execute({rawArgs, signal}) {
      const {agentId} = runtimeConfig
      if (!agentId) return
      const reply = await agent.execute({
        agentId, threadId: thread.id, input: rawArgs || '给出一句行动建议'
      }, {signal})
      signal.throwIfAborted()
      if (reply.finishReason === 'stop') await composer.setDraft(reply.text)
    }
  })
  return null
}
```

### 选择 Agent 调用方式

插件和世界卡通过会话组件的 `useSRAgentAPI()` 发起请求。命令可复用组件顶层取得的 API。Host 绑定会话和来源，组件无需传递身份。插件主页、设置页和服务端脚本没有 Agent 调用权限。

| 方法 | 提交的内容 | 上下文与结果 |
| --- | --- | --- |
| `run` | `agentId`、非空 `input`，可选 `threadId` | 按预设重新构建上下文，受理后创建正式轮次，返回 `completed` 或 `stopped` |
| `execute` | 与 `run` 相同 | 读取线程窗口并重新构建预设上下文，临时压缩只在本次有效，不写线程 |
| `complete` | 完整有序的 `messages`，可选 `plugins` | 直接使用消息，不接受预设、线程或 `input`，不加载历史、不压缩、不写线程 |

下例把正式发送和翻译封装在一个自定义 Hook 中。会话组件在顶层调用 `useStoryActions()` 取得两个函数。前面的命令示例演示了 `execute`。

```ts
import {useSRAgentAPI} from '@sillyrealms/sdk'

export function useStoryActions() {
  const agent = useSRAgentAPI()

  async function send(input: string, signal: AbortSignal) {
    const reply = await agent.run(
      {agentId: 'narrative', input, threadId: 'main'},
      {signal, onAccepted: runId => console.log('已受理', runId)}
    )
    if (reply.status === 'stopped') throw Error(reply.stopReason)
    return reply.text
  }

  async function translate(name: string, signal: AbortSignal) {
    const reply = await agent.complete({
      tag: 'translate',
      messages: [
        {role: 'system', content: '翻译地名，只返回英文。'},
        {role: 'user', content: '南渡口'},
        {role: 'assistant', content: 'South Ferry Landing'},
        {role: 'user', content: name}
      ],
      options: {maxOutputTokens: 128}
    }, {signal, timeoutMs: 30000})
    if (reply.finishReason !== 'stop') throw Error('翻译已截断')
    return reply.text
  }

  return {send, translate}
}
```

三种方法均可传 `modelConfigId`、`tag` 和生成参数 `options.temperature`、`options.thinkingLevel`。省略模型时使用存档选择。用途标记 `tag` 只向发起插件实例的 Hook 公开，不能用于鉴权。调用控制 `signal`、`timeoutMs`、`onEvent` 放在第二个参数。只有 `run` 接受 `onAccepted`。

组件或插件设置页可以通过 `useSRModelConfigAPI().list()` 分页读取[模型连接](runtime/models-and-agents.md)。根据连接的 `taskTags` 筛选文本生成用途，再用该连接的 `thinkingLevels` 构建思考深度选项。它列出支持的档位，当前会话的选择见 `runtimeConfig.thinkingLevel`。提交时将连接的 `id` 作为 `modelConfigId`，自动选择的字段直接省略。

`onEvent` 只接收本次请求的 `agent.delta`、`agent.tool`、`agent.usage`。`run`、`execute` 还支持 `agent.compacting`、`agent.compacted`。通过 `await` 取得本次调用结果或捕获异常。要观察当前会话内的其他调用，订阅[平台事件](runtime/session-runtime.md#平台事件)。

```tsx
const events = useSRSessionEvents()
useEffect(() => events.subscribe(['agent.finished'], ({ data }) => {
  if (data.mode !== 'run' || data.status !== 'completed' || data.threadId !== 'main') return
  console.log(data.executionId, data.runId, data.agentId)
}), [events])
```

`agent.started` 与 `agent.finished` 的 `executionId` 一一对应。执行通知只传公开元数据。需要持久化后的轮次详情时，可按 `threadId`、`runId` 调用 `runs.get`。

`complete` 默认没有工具或技能。通过 `plugins: ['studio/shop']` 可加载该插件允许模型调用的工具和技能。消息按原顺序发送，工具续调保留完整前缀。每次请求均检查输入和预留输出，超限返回 `CONTEXT_WINDOW_EXCEEDED`。如果模型的最大输出量占满整个窗口，可在 `options.maxOutputTokens` 指定较小的预留值。两个临时方法都返回 `text`、`finishReason` 和 `usage`，`length` 表示截断。

卸载、断连或中断调用信号会取消临时请求和未受理的正式请求。正式受理以服务端事务提交为准，之后断开只会停止观察。要停止已受理的任务，使用准确的 `threadId`、`runId` 调用 `runs.stop`。回执丢失时先查询原线程，避免重复提交。详见[组件调用生命周期](runtime/stage.md#agent-调用与取消)。

## 发布插件

插件清单使用 `specVersion: "0.4"`。将原顶层 settings 移至 `pages.settings`，按需声明 `pages.home`。入口为 components 下的 TSX，见[页面与固定](runtime/plugins.md#页面与固定)。开发源文件、生成入口和构建产物的组织方式见 [插件开发 CLI](plugin-development.md)。升级旧包时按[名称与触发资格表](runtime/plugins.md#hook-名称和触发资格)更新订阅和实现，重新构建。宿主不加载或自动改写旧协议包。

先选定小写的 `publisher/name`。通过 GitHub 发布时，清单 ID 必须等于仓库完整名称的小写形式。例如仓库 `Alice/Memory` 的清单应填写 `alice/memory`。改名或转移后若全名变化，原插件无法继续更新。清单不能声明来源。

开发时可以上传 ZIP 并确认安装，也可以用 `1.0.0-rc.1` 这样的预发布版本。在线交付时，在公开仓库根目录提交清单及所有运行文件。将清单的正式版本设为例如 `1.2.0`，在同一提交创建 `v1.2.0` 并发布为最新正式 GitHub Release，在正文填写更新说明。分享仓库地址即可，无需上传附件。版本规则、限制和启动检查见[插件交付契约](runtime/plugins.md#公开仓库与版本)。

插件卸载时不会执行自定义脚本。用户可保留私有数据，且旧任务可能在新版本安装后完成。请处理跨版本数据格式，详见[卸载与历史数据](runtime/plugins.md#卸载与历史数据)。

## 最小插件

将下面的 manifest.json 和 components/Scene.tsx 放进 ZIP。安装后插件自动启用。打开会话，场景按钮出现在正文末尾。仅使用 UI 和系统预设时，无需在叙事预设中添加此插件。预设的插件列表控制 `run` 和 `execute` 使用的模板变量、动态上下文、工具和技能。

```json
{
  "specVersion": "0.4",
  "id": "example/scene",
  "name": "场景",
  "version": "1.0.0",
  "ui": {
    "components": [{"id":"Scene","path":"components/Scene.tsx"}],
    "slots": [{"id":"describe","slot":"story.after","name":"描述场景","component":"Scene"}]
  }
}
```

在 components/Scene.tsx 中，按钮按本次点击发起临时推理，使用用户库的标准叙事预设及其全部配置。运行前打开世界存档并选好模型。

```tsx
import {useState} from 'react'
import {useSRAgentAPI} from '@sillyrealms/sdk'

export default function Scene() {
  const agent = useSRAgentAPI()
  const [text, show] = useState('')
  async function ask() {
    try {
      const answer = await agent.execute({
        agentId: 'narrative', input: '用一句话描述当前场景'
      })
      show(answer.finishReason === 'stop' ? answer.text : '回复已截断')
    } catch {
      show('请检查模型和预设后再试')
    }
  }
  return <section><button onClick={ask}>描述场景</button><p>{text}</p></section>
}
```

## 添加服务端脚本

要在正式轮次完成后发布提示，可在上面的清单根级追加 `runtime`，然后重新生成声明。

```json
{
  "entry": "quickjs",
  "path": "runtime/main.js",
  "hooks": ["agentFinished"]
}
```

源入口引用生成的 `defineRuntime`。setup 同步完成绑定，异步工作写在具体处理函数中。这里仅向当前会话发布轮次 ID，不把助手正文发给其他组件。

```ts
import { defineRuntime } from './generated/runtime'

export default defineRuntime(plugin => {
  plugin.hook('agentFinished', async (param, ctx) => {
    const {mode, threadId, runId} = ctx.execution
    if (mode !== 'run' || threadId !== 'main' || param.status !== 'completed' || !runId) return
    await ctx.events?.emit({event: 'scene.ready', data: {runId}})
  })
})
```

将构建后的 JS 表达式放在 `runtime/main.js`。只需在已启用插件的会话组件中订阅 `scene.ready`，无需把插件加进预设。服务端 Hook 与组件订阅使用各自的名字。多文件 TypeScript、清单推导和直接编写 JS 对象表达式见[绑定运行时](runtime/plugins.md#绑定运行时)。

## 给插件添加 Skill

可直接参考[报价演示包](../tests/fixtures/extensions/demo/manifest.json)。从仓库根目录运行 `node tests/fixtures/extensions/skill-demo.mjs dist/skill-demo.zip`，将生成的 ZIP 导入插件页，确认安装随包预设。新装插件自动启用。选择 `Demo · Menu` 后输入「两碗米饭多少钱」。报价脚本读取包内价格表，每碗 4 个点数。测试使用受控模型，普通模型自行决定是否调用。

在插件包内新增 `skills/menu-pricing/SKILL.md`。入口不需要写进清单。描述用于模型决定何时读取，正文指导使用已索引的文件。

```markdown
---
name: menu-pricing
description: Calculate a quote from menu prices and item quantities.
---
Read references/menu.md to identify the item.
Run scripts/quote.js with item and count. Check ok before reporting the total.
```

[脚本源码](../tests/fixtures/extensions/demo/skills/menu-pricing/scripts/quote.js.txt)在 ZIP 内命名为 `scripts/quote.js`。它是带 `run(input, ctx)` 的独立 JS 对象表达式，作者可以用 `@sillyrealms/plugin-sdk` 的 `SkillScript`、`SkillContext` 校验类型。脚本仅能通过 `ctx.resources.readText(path)` 或 `readBytes(path)` 读取本技能的 references 和 assets，后者返回 Base64。报价不会写入库存。持久变更请单独设计业务工具。

[收据技能](../tests/fixtures/extensions/demo/skills/receipt/SKILL.md)设置了 `disable-model-invocation: true`，不会出现在模型可用目录中。报价技能允许自主调用，在 `plugins` 包含 `studio/shop` 的预设中由模型决定是否使用 `read_skill` 和 `run_skill_script`。请求不能直接附加技能或指定工具列表。

```ts
await agent.execute({
  agentId: 'studio/shop#story',
  input: '两碗米饭多少钱？'
})
```

这里使用包内原文。玩家选到的 `plugin:studio/shop#story` 是另一份独立可编辑的用户库副本。详见[技能文件和执行权限](runtime/plugins.md#技能文件和执行权限)、[Agent 定义](runtime/models-and-agents.md#agent-定义)和[执行契约](runtime/session-runtime.md)。

## 组件与消息规则

世界卡使用 `specVersion: "1.0"`，`data.lorebook` 直接使用数组。Agent 定义使用字符串 `specVersion: "1.1"`，插件清单使用 `"0.4"`。World 和插件直接提供各自的声明。全屏游戏可放在 `floating`，复用平台输入框。纯文本替换可以省略组件目录。纯 UI 插件省略 runtime。完整声明和依赖通过校验后才发布。

世界卡在 `data.ui.slots` 中声明插槽，插件在 `ui.slots` 中声明插槽。两者都只接受 `id`、`name`、`slot`、`component` 四个必填字段。世界卡和插件都用 `messageRules` 声明消息规则。以下是世界卡的 `data.ui` 示例。

```json
{
  "components": [{"id":"Ledger","path":"sr-asset://components/Ledger.tsx"}],
  "slots": [{
    "id":"ledger","slot":"sidebar.right","component":"Ledger",
    "name":{"default":"账本","translations":{"en":"Ledger","ja":"台帳"}}
  }],
  "messageRules": [{
    "id":"dice","name":"骰子","description":"突出点数","roles":["assistant"],
    "pattern":"点数(\\d+)","replacement":{"type":"markdown","text":"**$1** 点"}
  }]
}
```

| 位置 | 用途 |
| --- | --- |
| `header` | 纵向排列的页头 |
| `sidebar.left` 和 `sidebar.right` | 两侧箭头及标签页，收起时仍挂载 |
| `story.after` | 正文末尾的叙事附属区，共用阅读列和滚动容器，多个组件按声明名称显示为标签 |
| `story.run.aside` | 宽屏逐轮伴随栏，组件在所属轮次的正文范围内吸附，多轮共享标签选择 |
| `floating` | 悬浮面板、全屏画面和返回 null 的逻辑组件 |
| `composer.button` | 输入工具，空间不足时收纳 |

需要在最新一轮结束后提供交互时，可以在 `slots` 中声明 `{"id":"notes","name":"笔记","slot":"story.after","component":"Notes"}`，并在同一来源注册 `Notes`。已声明 `story.after` 的插件和世界卡直接使用附属区。`Notes` 是组件声明 ID，`notes` 是挂载项 ID。一个组件可以用不同 ID 挂载多次，玩家的启停选择按来源和挂载项独立保存。

平台默认向每个 `story.after` 入口组件传入最新主线轮次的 [StoryAfterProps](runtime/stage.md#叙事附属区)。清单无需添加字段。组件可以忽略所有参数、只解构所需字段，或从 SDK 导入类型。无参数函数可以继续使用。若组件曾检查 props 必须为空，或将全部 props 透传给 DOM，请改为只取所需字段。

```tsx
import type { StoryAfterProps } from '@sillyrealms/sdk'

export default function Notes({ runId, status, active }: StoryAfterProps) {
  if (!active || runId === null) return null
  if (status === 'running' || status === 'stopping') return null
  return <small>{status === 'completed' ? '本轮已完成' : '本轮已停止'}</small>
}
```

需要正文时可通过 `const runs = useSRRunAPI()` 取得轮次服务，按 `runs.get({runId, threadId})` 读取，或订阅事件。主线生成期间，平台隐藏整个附属区，完成或停止后恢复显示。临时隐藏不改变 `active`。切换标签、收起容器和开始新一轮时，已启用的实例保留，订阅与任务可能继续运行。组件自行处理数据刷新、过期请求、空状态和资源释放。即使返回 `null`，已启用的声明仍计入标签数量。

需要随历史回读逐轮展示时，可声明 `{"id":"scene","name":"场景","slot":"story.run.aside","component":"Scene"}`。世界卡和插件使用同一格式。平台默认提供 [StoryRunAsideProps](runtime/stage.md#叙事伴随栏)，无需增加清单字段。只读需要的参数，也可以完全忽略。

```tsx
import { useEffect, useState } from 'react'
import { useSRRunAPI, type StoryRunAsideProps } from '@sillyrealms/sdk'

export default function Scene({ threadId, runId, active }: StoryRunAsideProps) {
  const runs = useSRRunAPI()
  const [text, show] = useState('')
  useEffect(() => {
    if (!active) return
    let current = true
    show('正在读取…')
    runs.getData({threadId, runId, key:'scene'}).then(
      row => { if (current) show(typeof row?.value === 'string' ? row.value : '本轮没有记录') },
      () => { if (current) show('读取失败') }
    )
    return () => { current = false }
  }, [active, runs, runId, threadId])
  return active ? <p>{text}</p> : null
}
```

同一个声明可在不同轮次同时挂载。每个实例的 `runId` 固定，显式读取该轮的 `runs.get` 或本来源的 `runs.getData`。用会话和轮次区分数据，清理过期请求。远离视口时实例会回收，请持久化需要保留的数据。会话常驻命令应放在单实例入口。同一插件或世界卡内，命令 ID 必须唯一。不同来源可复用同一 ID，平台通过来源区分。手动输入匹配多个扩展命令时，玩家从菜单选择来源。无需给命令 ID 加插件前缀。

需要由命令打开组件时，在组件顶层调用 `useSRUI()`，在命令执行时传入本包的 `ui.slots[].id`。例如上面的场景组件使用 `scene`，无需指定容器名或 React 组件名。

```tsx
import { useSRCommand, useSRUI } from '@sillyrealms/sdk'

export default function SceneCommand() {
  const ui = useSRUI()
  useSRCommand({
    id: 'scene', title: '查看场景',
    execute() {
      const result = ui.reveal('scene')
      if (result === 'narrow') throw Error('请加宽阅读区后重试')
      if (result !== 'accepted') throw Error('场景组件暂不可用')
    }
  })
  return null
}
```

可把这个无可见按钮的入口放在 `composer.button`。逐轮组件可能尚未挂载或已随滚动回收，命令和长任务宜由舞台级入口持有。用 `useSRUIState` 共享进度，结果按轮次保存。`story.after` 的入口收起后仍然挂载，可直接注册命令并展开自身。详见[组件主动展开](runtime/stage.md#组件主动展开)。

每个位置先列世界卡来源，再按[插件展示顺序](runtime/plugins.md#安装与更新)排列，包内按声明顺序。同一实现可以贡献多次，每次分配独立 ID。插槽和规则各自要求同来源 ID 唯一。消息规则必须填写 `name` 和 `description`。插槽名称、规则名称和规则描述接受非空字符串或含 default 的翻译对象，翻译键限 zh-CN、en、ja。玩家的开关和规则优先级按 `providerType`、`providerId` 和挂载项或规则 ID 保存。缺少偏好时默认开启，采用声明顺序。已自定义排序时新规则追加在后，暂时缺席的来源保留偏好。改名或移动时保留 ID，换 ID 会作为新项启用。

规则的 roles 取 user 和 assistant 的非空子集，flags 默认 g，限不重复的 gimsu。替换使用 markdown 或 html 加 text，或 `{"type":"component","component":"Ledger"}`。命中组件收到 message、runId、providerType、providerId、ruleId、match、start、end、groups 和 namedGroups。文本支持 `$&`、`$0`、编号组、`$<name>` 和 `$$`。终态正文按[会话规则](runtime/stage.md)匹配。资源以规则来源为准。

使用 `<SR.Component component="Ledger" props={{compact:true}} />` 组合本包组件，`SR.Document` 自动使用当前来源。`SR.StoryView` 保留 before、after 和 renderMessage。浮层可以覆盖正文与侧栏，底部留出 `var(--sr-composer-inset)`。使用 `useSRUIState` 共享本来源临时状态。`useSRSession().runtimeConfig.ui` 可读取包括暂时缺席项在内的当前选择。组件自行决定业务行为。监听、计时器、音频等资源在卸载时释放。示例见[行动建议与预测](https://github.com/SillyRealms/action-suggestions/blob/main/manifest.json)。

通过 `useSRWorld({optional:true})` 获取[完整世界定义](runtime/world-capabilities.md#模板变量)，其中 worldId 为安装 ID，id 为作品 ID。该信息与推理时的 `useWorld` 相互独立。调用 `useSRAssetAPI()` 访问文件。插件组件和插件页面用 `useSRPlugin().pluginData`，会话轮次数据用 `useSRRunAPI()`。脚本权限见[插件调用](runtime/plugins.md)。

### 访问随包文件与上传文件

在组件中调用 `const assets = useSRAssetAPI()`。下表中的方法均为异步方法。

| 调用 | 结果 |
| --- | --- |
| `assets.get()` | 当前世界和已启用插件的 `{providerType,providerId,version}` 列表。无世界时不含 world 项 |
| `assets.get({providerType:'world',providerId:world.worldId})` | 浏览当前世界包的 `assets/`。每页最多 100 项，用 `nextCursor` 作为下次的 `cursor`，直到返回 null |
| `assets.get({providerType:'plugin',providerId:'demo/art',uri})` | 按完整插件 ID 查随包文件。缺失返回 null |
| `assets.get({ uri })` | 先查调用方自己的上传，再查自身包 |
| `assets.read(asset)` | 读取该对象对应的文件，返回 Blob。已知 URI 时也可直接 `assets.read(uri, {providerType, providerId})` |
| `assets.write('assets/user/result.png', file)` | 将 Blob 写入调用方自己的上传目录，返回新 Asset。不会修改安装包、资源声明或导出内容 |

单文件查询、文件页中的条目和写入结果都带 `providerType`、`providerId`、`uri`、`url`、`size`、`mimeType`。用 `asset.url` 直接展示。保存上传结果时只存 `asset.uri`，恢复时省略来源查询。保存随包文件选择时同时记录来源与 URI。来源停用、安装替换、文件覆盖或服务重启后重新查询。请勿外传或持久化带读取凭证的 URL。

文件路径接受 `assets/…` 和 `sr-asset://assets/…`。外部 HTTP(S) 地址由组件直接展示。读取文本可用 `await blob.text()`，整读上限 100,000,000 字节。上传仍需通过服务端内容检查。世界介绍页与插件页面只支持 `assets.get({ uri })` 展示自身文件。

### 按角色选择世界资源

在 `data.resources` 的条目上声明[角色关联与扩展元数据](runtime/world.md#资源与角色关联)。下面的立绘引用本卡中 ID 为 `alice` 的角色。示例组件和作者约定用 `emotion` 表达情绪，其他插件可以使用自己的字段。

```json
{
  "type": "sprite",
  "items": [
    {
      "id": "alice-happy",
      "asset": "sr-asset://assets/alice/happy.png",
      "prompt": "爱丽丝微笑",
      "characterIds": ["alice"],
      "metadata": { "emotion": "happy" }
    }
  ]
}
```

世界组件和插件组件都可以根据角色和约定字段选择资源。组件应处理未声明关联、字段缺失或类型不符的情况。多个插件需要独立约定时，可以用完整插件 ID 作为 `metadata` 的键，分别存放各自的对象。组件能读取这些数据，请勿存放密钥。

```tsx
import { useEffect, useState } from 'react'
import { useSRAssetAPI, useSRWorld } from '@sillyrealms/sdk'

export default function Portrait() {
  const assets = useSRAssetAPI()
  const world = useSRWorld({ optional: true })
  const uri = world?.resources
    .filter(group => group.type === 'sprite')
    .flatMap(group => group.items)
    .find(item => item.characterIds?.includes('alice') && item.metadata?.emotion === 'happy')?.asset
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    setUrl(undefined)
    if (!world || !uri) return
    if (/^https?:\/\//i.test(uri)) {
      setUrl(uri)
      return
    }
    let active = true
    assets.get({providerType:'world', providerId:world.worldId, uri}).then(
      asset => { if (active) setUrl(asset?.url) },
      () => { if (active) setUrl(undefined) }
    )
    return () => { active = false }
  }, [assets, uri, world])
  return url ? <img src={url} alt="爱丽丝微笑" /> : null
}
```

### 只用 CSS 定制作品

在 ZIP 里指定 `data.ui.style` 为 `sr-asset://assets/stage.css`，可以省略全部组件。下面的图片相对于 CSS 文件。样式在会话中随世界自动应用和卸载，保留读者字号，无额外开关。

```css
[data-sr-stage] {
  background: #faf3e7 url(paper.png) center / cover;
  --sr-world-overlay: rgba(255,250,238,.65);
  --sr-world-width: 720px;
  --sr-world-font: serif;
  --sr-world-line-height: 1.9;
  --sr-world-letter-spacing: .02em;
}
[data-sr-message][data-role="user"] {
  background-color: #f1dfc9;
  border-radius: 15px;
  padding: 10px 16px;
  align-self: flex-end;
}
[data-theme="dark"] [data-sr-stage] { --sr-world-overlay: rgba(22,18,16,.92) }
[data-sr-sidebar="right"] { background-color: #ede1cb }
```

还可选取 `[data-sr-story]`、`[data-sr-reading-root]` 和 assistant 消息。仅支持公开属性选择器、后代和逗号列表。允许包内图片和字体，`@font-face` 使用单个英文标识符命名，src 指向相对字体路径。文件最多 64 KiB、64 个引用资源。禁止外链、越界、全局选择器、嵌套规则、!important 和字体大小覆盖。校验范围见[样式解析](../apps/server/src/world/content/stage-style.ts)。脚本组件共享 Frame 文档，安装前请确认来源可信。

## 删除指定对话的最后一轮

组件和命令可以调用 `runs.deleteTail({threadId, runId}, options?)`。传入玩家确认的尾轮 ID，目标已变化时操作失败。省略 threadId 时使用 main。不接受数量或历史范围。仅在玩家确实要删除时调用，独立删除不会重发消息或更改输入框。

```ts
const runs = useSRRunAPI()

async function removeLastPrivateTurn(runId: string) {
  const { deletedRunId, latestRunId, tipEntryId } =
    await runs.deleteTail({ threadId: 'private/a', runId })
  return { deletedRunId, latestRunId, tipEntryId }
}
```

调用成功返回完整 `RunDeleted`，包含服务端 timestamp，和平台事件数据一致。此时 Frame 已更新历史并触发订阅。同一次删除只分发一次。需要在页面关闭后处理插件关联数据时，声明服务端[删除事件 Hook `runDeleted`](runtime/plugins.md#删除事件-hook)。

通过 `useSRSessionEvents().subscribe(['run.deleted'], listener)` 监听[删除结果](runtime/session-runtime.md#删除尾轮)。按 threadId 限定目标，按 deletedRunId 撤销界面上的建议或丢弃迟到结果。回执和通知可能先后到达，重复处理同一次删除应保持结果不变。

## 数据与时机

- 使用组件 SDK 的 `useSRSessionEvents()` 订阅 `run.settled`，按 `threadId` 和 `data.status === 'completed'` 筛选成功轮次。发送主线消息可先读取并检查 `session.runtimeConfig.agentId`。订阅随组件卸载释放，离页后已受理的正式轮次仍可由[服务端 Hook](runtime/plugins.md#hook-名称和触发资格)处理。
- 服务端脚本按需要在清单 `runtime` 声明 variables、dynamicContext、tools、hooks，导出同名实现。`variables` 提供结构化值，明确引用时才读取。`dynamicContext` 返回数组，每项含 key、title、content、retention，可选 detail 和 dedup。平台填写来源和消息。详见[贡献与历史查询](runtime/plugins.md#上下文贡献与历史查询)。
- 变量阶段可暂存本轮 RunData，动态上下文阶段可覆盖或删除它。已成功暂存的变量阶段操作仅随正式受理提交，未受理不落库。`execute` 有真实线程时可读取历史窗口，`complete` 没有线程窗口。
- 在 `runtime.hooks` 声明 `"agentFinished"` 并绑定 `plugin.hook('agentFinished', handler)`。执行通知按启用实例投递，无须加入预设。回调使用 `(param, ctx)`，从 `ctx.execution` 读取身份。只有正式成功结算的终态能按版本写入原轮。临时成功的正文只交付直接调用方及发起插件实例。服务端 Hook 无法发起推理。前端主动发起的每次推理都有独立的[观测与用量](runtime/trace.md)。
- 业务结果可用 runs.setData 存到已有轮次。世界 global、session、run 数据走 useSRStateAPI。[插件私有数据](runtime/plugins.md#插件私有数据)按插件 ID 组织，`pluginData.set` 默认仅新增，更新须传 `ifMatch`。这三者独立提交。
- [插件清单与脚本](runtime/plugins.md) · [世界能力](runtime/world-capabilities.md) · [组件与命令](runtime/stage.md) · [作者测试包](../tests/fixtures/extensions/index.ts) · [行动建议](https://github.com/SillyRealms/action-suggestions/blob/main/manifest.json)

## 世界卡轮次状态

在 `data.state.run` 中按显示顺序定义轮次字段。`data.openings[].state.run` 按字段 ID 声明某个开局的覆盖值。以下是世界卡片段，仍需保留完整作品的其他必填内容。

```json
{
  "specVersion": "1.0",
  "data": {
    "state": {
      "run": [
        {"id":"gold","type":"number","value":100,"min":0,"description":"{{user.name}}的金币"},
        {"id":"energy","type":"number","value":10,"description":"体力"}
      ]
    },
    "openings": [
      {"id":"poor","name":"贫穷开局","content":"你身无分文。","state":{"run":{"gold":0}}}
    ]
  }
}
```

此开局预览显示 `gold` 为 0、`energy` 为 10。字段定义和开局覆盖可通过 `world.state` 和 `world.openings` 读取。建档和后续叙事都不会自动写入轮次状态。全局和会话状态仍分别在安装与建档时初始化。

模板通过 `state.global`、`state.session`、`state.run` 按字段 ID 读取实际值。还没有保存轮次状态时，`state.run` 为空对象，组件的 `useSRState('gold', {scope:'run'})` 查询完成后返回 `exists: false`。首次写入要用 `useSRStateAPI().update` 指定已有轮次的 `runId`，同时提交 `gold` 和 `energy` 两个根字段。此后可用 `useSRState('gold', {scope:'run', runId})` 的 `set` 单独更新金币。详见[状态读写](runtime/world.md#状态读写)。

会话组件通过 `const state = useSRStateAPI()` 获取服务，插件脚本使用授权的 `ctx.state`。两端都可按下表读取世界状态。两个快照方法返回 `RunSnapshot | null`，有值时通过 `snapshot.values.gold` 读取金币，通过 `snapshot.runId` 和 `snapshot.version` 确认来源。

| 使用场景 | 调用 |
| --- | --- |
| 查看最新已保存的完整状态 | `await state.latestRunSnapshot()` |
| 重算指定轮次，读取它之前最近保存的完整状态 | `await state.previousRunSnapshot({ runId })` |
| 读取截至指定轮次的金币，包含该轮已保存的修改 | `await state.query({ scope: 'run', runId }, ['gold'])` |

## 工具名称

清单与脚本使用工具原名。平台先校验调用参数，工具提供方在实现内处理业务规则和结果。模型声明会消歧。`alice/memory` 的 `search` 通常为 `search_alice_memory`，`bob/wiki` 的同名工具为 `search_bob_wiki`。模型可自行决定是否调用。

技能内置工具沿用 `read_skill` 和 `run_skill_script`。世界工具 `read_materials` 只在存在可读资料时提供。平台工具使用原名。有歧义或过长的插件工具使用可读前缀、`__sr_` 及结构化身份摘要，总长至多 64 个 ASCII 字符。需要在指令中点名时按模型声明核对，平台不会改写自由文本。模板用 `<%- world.user.name %>` 读取玩家名。结果按原助手消息配对，停用、更新和重启均不改历史名称。
