# 本机服务与 HTTP 调用

## 内容管理 API

升级时同步更新管理客户端，并刷新已打开的页面。世界详情使用[世界卡 1.0 字段](world.md#升级与换卡)，无更新地址与尚未检查分别返回 `noSource`、`notChecked`。版本目录的 `specVersion` 表示原包协议。预设详情的 `definition.specVersion` 为字符串 `"1.1"`。未知协议按来源报告 `WORLD_SPEC_UNSUPPORTED`、`WORLD_INDEX_SCHEMA_UNSUPPORTED` 或 `PRESET_SPEC_UNSUPPORTED`。主题和插件的安装确认规则各自独立。

## 应用更新

启动选项 update 由可信宿主注入。配置公钥与安装能力的桌面和 Android 入口在 ready 后首次检查，此后只在距本次构建上次成功检查超过 24 小时的启动时自动检查。Web 只返回本地版本。原生应用和每个插件独立保存成功时间，同一工作区共享 GitHub REST 限流。`checkedAt` 与 `retryAt` 分别是可选的上次成功时间和最早可重试时间，使用 Unix 毫秒。未配置的嵌入服务不注册此模块。管理页 GET /api/v1/app-update 读取本地状态，wait=1 等待已在途检查。POST /api/v1/app-update/check 接受空 JSON 对象，合并并发检查。每个 POST 必须来自管理端 Origin，拒绝会话绑定。仅有验证公钥和安装器的原生入口注册 upgrade 与 cancel 两个子路径。前者接收 candidate、requestId 和可选的 open，后者仅接收进行中下载的 task。客户端无法注入地址和安装路径。

状态从 checking 进入 empty、current、available 或 failed。用户确认后进入 downloading、preparing、installing。桌面手动安装下载后停在 downloaded。再次提交同一候选、新 requestId 和 open=true 后重新核验版本、备份并交给系统打开。打开成功解除写入限制，只有新进程报告的版本才能确认升级。取消下载回到 available。交接失败恢复原服务的写入。进程重启后由宿主报告实际安装版本。相同构建可恢复上次展示结果，不恢复下载任务和安装权。下载或打开前复核发行身份和签名，继续由原生宿主独立验签。安装权限与插件及世界发布接口独立。

## 启动与访问

服务通过 `@sillyrealms/server` 导出 `start`，接收绝对目录 dataRoot、凭据接口 credentials、不同的 webOrigin 和 stageOrigin，以及可选的 canAccessSession 和启动进度回调 progress。返回 fetch、ready、close。宿主监听成功后调用 ready() 启动异步检查。进程入口 `apps/server/dist/main/launch.js` 从 SR_DATA_ROOT、SR_WEB_ORIGIN、SR_STAGE_ORIGIN、SR_PORT 读取配置，仅监听 127.0.0.1。进程凭据实现面向 macOS，其他系统由宿主注入。

嵌入式启动回调使用 [LaunchPhase](../../packages/contracts/src/native.ts)。依次报告 `workspace`、`themes`、`plugins`。仅有对应待办时报告 `preinstall`（插件）和 `content`（世界）。已启动查新的原生宿主收到 `updates` 后直接继续交接。`ready` 只代表服务可用，页面何时可操作见[原生开屏与恢复](../native-launch.md)。

三个宿主都从服务端私有的 `dist/bootstrap/` 读取索引、模板和按需打开的归档。按以下顺序启动。

1. 初始化工作区。验证索引和模板，取得数据根独占权。仅空目录登记首装快照，先在 `.sr-creating/` 建库，再依次交接数据库与待办文件。已有库按[存储与身份](../release/cutover.md#存储与身份)核对身份，V10 和 V11 备份后迁移至 V12，拒绝范围外版本。
2. 检查内置资源。按 ID 和文件摘要核对主题及配套样式，按需修复。确保系统预设和有效默认引用，再装载已启用插件。
3. 检查预装资源。逐项核对首装待办和业务记录，已完成的归档无需打开。失败只保留对应待办。详见[恢复说明](../recovery.md)。
4. 绑定监听后进入就绪状态。关服时取消在途执行，排空写入，关闭插件与数据库，释放锁。

除 `GET /health`，前缀为 `/api/v1`。JSON 返回 success、errorCode、errorMessage、data。请求错误返回 HTTP 400，访问失败 403，记录缺失 404，版本或使用冲突 409，停服 503。世界卡导入冲突以成功结果的 conflict 交给界面确认，二次请求用 decision 查询参数提交 JSON。上传支持 file 表单，世界及插件也接受 ZIP 二进制。资源 GET 支持范围、ETag 和 HEAD。

| HTTP | 数据和所有者 |
|---|---|
| GET deployment | stageOrigin、stageEntry、debug。页面按 origin 分离 |
| GET providers/models、api-model-configs、api-model-configs/options/text、api-model-configs/:id | Models 目录、连接、轻量选项和详情。列表按 limit、offset 或 cursor 分页，按 ID 读取使用详情接口。文本选项支持 identity=1 |
| GET api-model-configs/:id/selection | 会话模型选择器读取连接名称和思考级别，不查询密钥 |
| GET api-model-configs/:id/references | 删除前查询默认设置与会话引用。返回配置名称、isDefault、hasOtherDefault、sessions 和 revision |
| POST api-model-configs、PATCH / DELETE api-model-configs/:id、POST 同路径 /test、GET /parameters?operation=tts | Models 保存密钥、测试与语音定义。请求不会返回密钥 |
| GET agent-definitions、/options、/template、/items/:id | Agent Definitions 分页、新建草稿正文和详情。筛选 id，游标 cursor |
| POST agent-definitions、PUT / DELETE agent-definitions/items/:id、POST 同路径 /copy、/reset | definition 与 expectedRevision，按需要提交 expectedReferenceCount |
| GET / PATCH app-settings | Settings 管理连接、预设、语言和代理 |
| GET worlds、GET / PATCH / DELETE worlds/:id、POST worlds/import | World 管理、确认、导入。删除核对 expectedSessionCount、deleteSessions |
| GET worlds/tags、POST worlds/tags/move、/rename、/delete | 标签顺序 names、名称 name 与 next |
| GET worlds/:id/export、/versions、/session-count、/ui/component-sources，POST /versions/refresh、/apply-version | 世界管理，介绍页组件源码仅供管理，传 expectedRevision 和一个或多个 id，修订失效返回 WORLD_CONFLICT。版本确认 version、expectedSha256、expectedRevision |
| GET / POST world-sessions、GET / PATCH / DELETE world-sessions/:id | 仅管理端可操作存档分组、建档及存档详情。列表先按访问条件筛选 |
| GET sessions/:id、PATCH sessions/:id、GET /events | 仅管理端获取完整详情或修改配置。详情含 runtimeConfig、effectiveAgentId 和世界展示。PATCH 一次修改一项。SSE 独立订阅，组件绑定仅接收会话业务事件 |
| GET sessions/:id/ui | 管理端只读目录 ui 及 uiErrors。按来源返回 providerType、providerId、name、version、components、slots、messageRules 和可选样式 |
| POST sessions/:id/ui/components | 管理端按 providerType、providerId、version 和 components 批量取源码，每项传 id 与 path，返回文件、版本及 Host 专用的 binding，含 providerType、providerId、token |
| POST sessions/:id/world/state/query、/update | World 直接处理 target 与 paths 或 updates，支持 global、session、run。全局变更仅发给同世界的存档观察者 |
| POST sessions/:id/world/state/latestRunSnapshot、/previousRunSnapshot | 读取[世界轮次快照](world.md#状态读写)。JSON 请求体可传 threadId，默认 main。previousRunSnapshot 还须传 runId，排除该轮。返回完整快照或 null |
| GET / POST sessions/:id/threads、GET / DELETE 同路径 /:threadId | Threads 主线和附加对话。创建传 id |
| GET / POST 上述单条 Thread 下的 runs、GET runs/:runId、POST runs/:runId/stop、GET usage | 正式提交传 `agentId` 与 `input`。查询展示历史、停止、用量。查询不返回模型上下文 |
| GET sessions/:id/threads/:threadId/contexts | 管理查询当前有效注入，返回 threadId、throughEntryId、items 和 providerNames。默认每条含 entryId、runId、timestamp、provider、key、title。同时传 providerType 和 toolName 时，按历史顺序插入匹配的成功工具结果，每条含 entryId、runId、timestamp 和带 data 的 provider。providerNames 只含来源身份及展示名。拒绝组件绑定 |
| GET sessions/:id/threads/:threadId/contexts/:entryId | 重新检查当前有效范围。动态注入返回 entryId、title、content 和可选 detail。带数据的成功工具结果返回 entryId、title 为 null、provider 和当时的完整文本 content。拒绝查询参数和组件绑定 |
| POST sessions/:id/threads/:threadId/runs/:runId/tool-details | 平台阅读器查询一次已提交的调用。传 `{assistantEntryId,resultEntryId,toolCallId}`，返回 `{toolCallId,arguments,content,provider}`。content 只含当时提交的文本块。拒绝组件绑定，记录归属或配对不符返回 404 |
| DELETE sessions/:id/threads/:threadId/runs/tail | 会话绑定必须传单个非空 `?runId=<id>`，受信任的本机调用可以省略，禁止首尾空白和非空请求体。返回完整 [RunDeleted](session-runtime.md#删除尾轮)。目标与实际尾轮不符时返回 409 RUN_CONFLICT，忙碌时返回 409 THREAD_BUSY 或 UPDATE_BUSY |
| POST runs/:runId/data/get、/set、/delete | RunData 按来源绑定，传 key、value、version |
| POST agent/execute | 请求体传 `agentId`、`input`，可带 `sessionId` 和对应的 `threadId`。重新按预设构建上下文 |
| POST agent/complete | 请求体传 `messages`，可带 `sessionId`、`plugins` 与 `options.maxOutputTokens`。由调用方组织全部消息 |
| POST plugins/{完整 ID}/uninstall | 管理端确认后传 `{installationRevision,deleteData}`。前者来自插件列表或安装结果，后者必须是布尔值。返回空对象。安装被替换返回 `PLUGIN_UNINSTALL_CONFLICT`，删除私有数据时仍有任务占用返回 `PLUGIN_IN_USE`，两种冲突均为 HTTP 409 |
| POST plugins/inspect | JSON `{url}` 或单个 ZIP 文件。返回 installId、expiresAt、operation、来源、已装和候选版本、清单、说明、能力变化与预设影响。未安装或已卸载时返回 `operation: "install"`、`previous: null`、`versionChange: 0`，不返回旧安装版本。`retainedData` 表明仍有同 ID 的私有数据，`previousTasks` 提示同 ID 的旧任务可能继续写入。两者都不返回数据正文。预检不执行脚本 |
| POST plugins/{完整 ID}/inspect | GitHub 传空 JSON 对象，本地上传 ZIP。只允许已装 ID 和原来源。GitHub 还需匹配已绑定的数字仓库 ID。[仓库身份](plugins.md#公开仓库与版本)冲突返回 `PLUGIN_ORIGIN_CONFLICT`，清单与仓库全名不符返回 `GITHUB_PLUGIN_ID_MISMATCH` |
| POST plugins/install、DELETE plugins/inspect/:installId | 发布只接收 `{installId}`，拒绝直接提交 ZIP。取消释放未领取凭证。凭证仅限本次服务，10 分钟内有效 |
| GitHub 预检进度 | 上述两个预检入口传 JSON 并指定 `Accept: text/event-stream` 时，`progress` 事件中的 `phase` 依次为 `checking`、`downloading`、`verifying`。下载中可带累计接收的 `bytes`。以 `result` 返回预检结果，或以 `error` 返回错误。取消流会中止在途请求。默认 JSON 响应及本地 ZIP 流程保持不变 |
| POST plugins/updates/check | 仅管理端，空对象，无查询参数。手动检查已装 GitHub 插件，跳过时间缓存并复用在途检查。`total` 为目标数，`checked` 为成功数，`newer` 为其中发现新版数，`failed` 为检查失败数，`skipped` 为限流、取消等跳过数。可返回 `retryAt` |
| GET plugins/updates | 全局管理 SSE，事件 `updates` 含 count、可选 id 和 reason。首帧 snapshot，变更分 catalog、pin、upgrade。count 为有新版提示的数量，同一项提示版本变化也发送 upgrade。只读本地状态 |
| GET plugins、PATCH plugins/{完整 ID}/enabled、POST /retry、GET /pages、GET /pages/{home 或 settings}、POST /data/get、/list、/set、/delete | 完整 ID 为 `publisher/name`，列表与预设插件目录均返回 `source`。管理列表包含 `items` 和可选 `retryAt`。GitHub 项的 `github` 展示仓库名和 `releaseId`、`assetId`、`sha256`，旧快照展示真实 `commit`。可选 `newRelease: {version, checkedAt}` 仅表示发现新版。管理列表返回 `installationRevision` 和 `instanceId`，分别标识本进程的安装与当前加载实例。来源限 local 与 github。首次安装、预装和卸载后重装默认启用，覆盖安装保留原开关。仅通过 `PATCH /enabled` 设置整包开关，请求体只接受布尔字段 `enabled`。列表保留声明元数据，移除能力开关数组和分项更新接口。停用后组件身份失效 |
| GET plugins/navigation、GET plugins/{完整 ID}/icon | pinnedPlugins 按顺序保留固定偏好，items 仅包含已启用、加载成功且声明主页的固定插件，page 始终为 home。图标仅允许读取与 revision 匹配的当前声明文件 |
| PATCH plugins/{完整 ID}/pinned | 提交 installationRevision 和布尔 pinned。设为 true 需要 pages.home，否则返回 PLUGIN_PAGE_MISSING。允许取消已有固定。固定变更仅通知管理端 |
| POST sessions/:id/assets/get、sessions/:id/assets/read | 校验会话访问权和组件绑定。查询返回来源、文件页或单个文件，读取返回二进制响应，整读上限 100,000,000 字节 |
| GET / HEAD assets/resolved/:ticket | 单文件只读凭证，复核会话、调用者、目标实例和打开的文件身份，支持 Range 和 ETag。文件覆盖、来源换版或重启后重新查询 |
| POST capabilities/image、capabilities/tts、GET / HEAD / POST assets/* | 媒体和文件。已装资源位于 worlds/:id/assets 或 plugins/:publisher/:name/assets。上传只接受绑定所有者，返回文件描述和 created。用户上传和生成结果按所有者单独存储，包内相对 URI 保持 sr-asset://assets/。参见 [图片模型支持目录与参数示例](../image-models/README.md) |
| GET themes、markdown-styles、markdown-styles/:id，POST 各自 /import，DELETE 各自 /:id | Appearance 返回内置标记和默认主题映射。导入与删除校验主题及配套阅读样式权限 |

会话分页和单轮刷新只返回展示用的调用记录。工具结果依据助手消息 ID 和同批次顺序配对，列表 SQL 省略工具正文、来源自定义数据和调用参数。详情读取校验会话、Thread、Run、消息角色、调用序号、调用 ID 和名称，独立于观测开关。不会重跑工具，也不会返回同批其他调用的参数。

工具结果的 `ext_data.tool` 保存 assistantEntryId、order、status 和可选的 `display.label`。工具进度和历史列表仅展示名称与状态。同级 `ext_data.provider` 是详情中的 `{providerType,providerId,toolName,data}`。前三项来自平台绑定的来源和工具原名。内置工具使用 `builtin` 和空值 `null`，世界与插件使用各自的来源标识。成功结果的 data 为工具返回的 JSON 对象，未提供、失败或中断时为 `null`。`payload` 只包含 `message`，模型正文保存在 `message.content`。工具详情要求记录含完整的 `provider`。

[观测接口](trace.md)归属 sessions/:id/traces，供授权 Host 分页查询，正文单独读取。

PATCH 的 ui 接受 slot.enabled 或 messageRule.enabled 配合 target 和 enabled，或 messageRules.order 配合 order 数组。身份是 {providerType,providerId,id}，目标 id 使用挂载项或规则 ID。非空顺序必须完整排列当前目录，空数组重置。也可单独提交一个布尔偏好 observationEnabled、storyAfterExpanded、storyRunAsideExpanded。响应含 sessionId、title、runtimeConfig、effectiveAgentId。详见[会话](session-runtime.md)。

Host 保管 X-SR-Binding，凭据不进入 Frame、作者组件或日志。当前进程按 HTTP 方法和已注册路由校验签名、用途、来源、实例与目标。带头请求未获授权时直接拒绝。绑定不开放管理接口。无头受信任调用保持原有范围。

- session 绑定 providerType、providerId、instance、sessionId 和 componentId。插件使用当前运行实例，世界使用安装修订。只访问绑定存档。会话组件删尾须带 runId，服务端在删除时核对目标。单轮附属数据通过 `POST sessions/:id/threads/:threadId/runs/:runId/data/{get,set,delete}` 访问，跨轮查询用 `POST sessions/:id/threads/:threadId/runs/data/query`。
- 管理端加载 `GET plugins/:publisher/:name/pages/:page`，同时获取源码、instanceId 和 settings 绑定。该绑定只包含 kind、providerType（plugin）、providerId 和 instance。插件重载、停用或卸载后旧绑定失效。Host 订阅目录通知，按插件、页面和实例重挂页面。
- settings 绑定仅允许本插件的 `POST plugins/:publisher/:name/data/{get,list,set,delete}` 以及 `POST plugins/:publisher/:name/run-data/{get,query}`。前者不传 sessionId。后者在 JSON 中显式传 sessionId、key 和可选 threadId（默认 main）。get 还要传 runId，query 可传 limit、cursor。每页复核存档访问权，服务端按真实来源派生 namespace。禁止跨档写删、读取正文、世界状态或执行推理。两种页面的公开模型配置和自身 URI 查询不使用此绑定。
- [分页契约](plugins.md) 使用 runs.seq 倒序，签名游标绑定存档、线程、来源、键、首屏上界和已返回末轮。无需修改表结构，服务端脚本的历史窗口仍独立。

Frame 只直接读取资源，通过 Host 调用其他能力。管理端和无 Origin 的嵌入调用方属于受信任的本机部署。

会话订阅的公开通知统一使用 [session.event](session-runtime.md#会话事件)，与单次执行进度和 Host 控制消息分开传递。

## Agent 请求与响应

三个入口共用[请求字段校验](../../packages/contracts/src/agent-ui.ts)，上下文与预算见[三种推理调用](models-and-agents.md#三种推理调用)。HTTP 请求可带 `modelConfigId`、`tag`、`options` 和 1 至 2147483647 之间的整数 `timeoutMs`。正式线程目标取自路径，请求体如有 `threadId` 必须与之相同。临时调用的 `sessionId` 由 Host 从绑定提供，服务端核验目标和来源。执行 ID、来源身份、执行方式与写入权限均由宿主确定，不能通过附加请求字段提交。

默认返回 JSON。以下字段位于成功响应的 `data` 内。使用 `Accept: text/event-stream` 时，同一结果由 `result` 事件交付，错误由 `error` 事件报告。

| 调用 | 结果 |
|---|---|
| `run` | `runId`、`threadId`、`text`、`usage`、`status`、`stopReason`。完成时为 `completed` 与 `null`，已保存中止结果时为 `stopped` 与停止原因。`text` 来自本轮最终公开回复，失败时只保留已保存的可见片段 |
| `execute`、`complete` | `text`、`usage`、`finishReason`。正常结束为 `stop`，达到输出上限为 `length`。使用结构化输出前先检查结束原因，再校验正文 |

`usage` 累计本次调用实际发生的模型请求，包括摘要与工具续调。缺失用量时保留已知数值并标为 `complete: false`。输入已包含缓存读写，输出已包含推理消耗。临时调用不会计入线程累计。

正式轮次受理事务提交后，SSE 先发送 `accepted`，包含 `sessionId`、`threadId`、`runId`、`userEntryId` 和 `tipEntryId`。临时调用没有受理事件。三种调用的请求进度为 `agent.delta`、`agent.tool`、`agent.usage`，`run` 和 `execute` 还会发送 `agent.compacting` 和 `agent.compacted`。进度只包含对应步骤的数据。只有正式轮次的工具结果提供持久化的 `resultEntryId`，临时压缩的 `entryId` 固定为空值。各条助手消息用 `messageId` 区分，文本和可见思考的偏移分别从零开始，按 UTF-16 计算。临时进度只交付当前连接。有会话的调用另行广播执行开始和结束的公开元数据。会话订阅和请求进度分别遵循 [session-events](../../packages/contracts/src/session-events.ts) 和 [stream](../../packages/contracts/src/stream.ts)。

慢客户端达到 256 个缓冲块后关闭流。断线或取消请求会中断临时推理和未受理的正式推理。正式受理后连接只负责观察，需用 `POST sessions/:id/threads/:threadId/runs/:runId/stop` 显式停止。原任务超时和关服仍会中断执行。断线时受理回执可能尚未送达，重新连接应先读取线程状态与历史，避免重复提交。

[公开嵌入测试](../../tests/distribution.test.ts) · [双通道样例](../../tests/server-flow.test.ts) · [断线与恢复](../../tests/server-faults.test.ts) · [媒体](../../tests/server-media.test.ts) · [原生生图与模型连接](../../tests/native-images.test.ts)

## 原生宿主和管理端

`startEmbedded(boot, credentials, onLost)` 由桌面 utilityProcess 和 Android 私有服务调用。Boot 含 type、root、resources、token。两个入口只监听回环地址，Host 45860、Frame 45861。宿主控制通道负责令牌与退出。Frame 只能读取单独构建的静态入口，管理请求由 Host 发起。除 GET 或 HEAD 公开资源外，嵌入 API 要求宿主请求头。网络凭据不会发给 Frame。

- 在创建存档前，介绍组件可通过平台 World SDK 使用 `POST worlds/:id/state/query` 与 `POST worlds/:id/state/update` 操作 global。进入会话后使用 sessions 路由。两者都由 World 执行状态写入与通知。
- 世界卡统一通过 export 下载当前安装版本的 ZIP，响应包含带 UTF-8 文件名的 Content-Disposition。原件下载路由已移除，旧请求返回 404。Android 使用系统文件选择器，取消不写目标。
- 修改模型连接时省略 `apiKey` 保留已存凭据，传入新密钥会替换原密钥。传入 `null`、空串或纯空白时拒绝整个更新。切换供应商必须提供新密钥。删除连接时清理对应凭据。密钥存储不可用时报告失败。
- Host 仅在打开且会话模型为空时调用 `PATCH sessions/:id` 提交 `{onlyIfModelUnset:true}`。组件刷新保留当前选择。
- 删除连接时提交 `{expectedRevision:revision}` 确认当前引用。配置或引用变化返回 `MODEL_DELETE_CONFLICT`，需要重新预览。引用查询和确认删除均要求管理权限及相关会话的访问权限。无请求体的 DELETE 仅允许删除无引用配置，有引用时返回 `MODEL_IN_USE`。
