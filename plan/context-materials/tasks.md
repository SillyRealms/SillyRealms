# /context 有效资料面板实施清单

配套[设计与统计口径](design.md)。以下均为待实施任务。本轮只新增 `plan/context-materials/design.md` 与 `plan/context-materials/tasks.md`。文件树列出后续预计改动，所有路径相对于 SillyRealms 仓库。

## 计划文件树

标记 `+` 为新增，`~` 为修改。没有计划删除的文件。目录缩进表示归属，右侧说明各文件用途。

```text
packages/contracts/src/
  ~ session-events.ts               ContextItem 注入方式、工具位置、标题来源和单项详情类型
  ~ frame.ts                        contexts.detail 严格校验可选 refIndex，更新内部桥协议

apps/server/src/
  ~ main/compose.ts                 装配 World 只读资料解析器和 Threads，保留恢复时序
  ~ api/routes/threads.ts           新增单引用详情 GET，复用管理授权和目标校验
  world/
    capabilities/
      ~ index.ts                    公开世界资料读取器，沿用现有允许的模块入口
      ~ read-materials.ts           display 按成功引用顺序给出本次目录标题
      + context-materials.ts        识别世界资料、还原标题、对齐成功项并选取单条正文
      + context-materials.test.ts   多条、重复、部分失败、旧标题和异常映射
      ~ provider.test.ts            核对展示标题顺序与原工具返回内容
    store/
      ~ projection.ts               按安装 ID、类别和资料 ID 批量查询现有目录名称
  platform/
    agent/
      ~ capabilities.ts             内部工具展示类型增加可选引用标题
      ~ history.ts                  ToolRecord 复用内部展示类型
      ~ tools/result.ts             校验标题及引用数量，展示异常不改变调用结果
    threads/
      ~ index.ts                    接入可选只读解析器，公开其类型与引用详情入口
      ~ record.ts                   落库时分离展示标题，保留原 display 的公开字段
      ~ record.test.ts              验证记录幂等、标题隔离与原有记录格式
      store/
        ~ contexts.ts               有效区间内查询工具引用元数据，按目标读取指定结果
      history/
        ~ contexts.ts               合并两个有序来源，验证引用位置、有效性与调用归属
        ~ tool-detail.ts            提取可复用的工具调用配对校验，原工具详情输出不变
        ~ contexts.test.ts          目标隔离、有效范围、原位置、删除与恢复
        ~ cost.test.ts              监测查询数量、返回字段和长历史下的查询计划

apps/web/src/
  host/
    ~ client/sdk.ts                 仅平台作用域按 refIndex 选择详情路径，保留索引 0
    ~ transport/channel.test.ts     更新握手版本断言并覆盖版本不匹配
  frame/
    + context-groups.ts             按来源和资料键分组，仅保留有效次数与最新位置
    + context-groups.test.ts        验证跨方式合并、跨来源隔离、计数和位置更新
    ~ SessionContexts.tsx           每份资料一行，点击查看有效正文，移除逐次列表和时间
    ~ SessionContexts.module.css    次数与长标题适配，清除逐次展开相关样式
  ui/i18n/locales/
    ~ sessions.ts                   中英日计数、详情加载方式、标题来源及读屏文案

tests/
  ~ world-capabilities.test.ts      正式工具结果、引用顺序、模型续调和压缩输入回归
  ~ thread-context.test.ts          管理查询、授权、新旧详情、旧数据和异常路径
  ~ stage/thread-context.spec.ts    真实浏览器验证混合来源与异步刷新
  ~ product/plugin-pages.spec.ts    仅更新模拟成功握手版本，保留握手后超时场景
  ~ scenarios.md                    补充场景与测试入口

docs/
  runtime/
    ~ server.md                     管理路由、字段、索引语义与错误码
    ~ stage.md                      /context 有效条目、加载次数和实时刷新
    ~ world-capabilities.md         世界资料工具成功引用、标题和正文快照
    ~ session-runtime.md            更新桥协议标识并说明复用已有 run.tool
    ~ plugins.md                    仅同步现有桥协议说明
  ~ authoring.md                    同步桥版本，组件 SDK 入口不变
  ~ plugin-development.md           仅同步现有桥协议说明
  ~ release/cutover.md              同步构建及版本一致性检查
~ AGENTS.md                         同步 Host 与 Frame 版本基线
~ apps/server/AGENTS.md             记录历史查询与来源解析的长期职责边界
~ apps/web/AGENTS.md                同步桥版本以及平台详情位置约束
```

计划新增两个生产文件、两个配套单测文件。协议版本相关文件按当前 16 → 17 基线列出，实施前再次比对。已有文档中的产品说明以对应 runtime 文档为准，AGENTS 仅维护长期边界和工程基线。

### 删除及保留

| 原有实现 | 实施动作 |
| --- | --- |
| `list.items.length` 作为顶部资料总数，`group.count++` 逐记录累加 | 移除两种计算，统一按来源内不同资料键计数 |
| 组件内 `bySource` 和 `entryId` 单字段选择 | 以来源和资料键保持选中，详情按最新有效位置加载，切换 Thread 时重置 |
| 多次记录必须先展开再按时间点击 | 删除逐次子列表、条目展开按钮、对应样式和加载时间展示。每行只有标题与可选的 ×N。保留来源折叠 |
| 现有动态记录和 `GET /contexts/:entryId` | 原样保留历史正文和读取能力，列表补方式标记 |
| 模型工具循环、预算、压缩、去重、Trace、普通工具详情与 SDK | 保持行为，增加回归验证。无新表、无迁移、无数据清理、无新增依赖 |
| 世界卡配置、独立插件、发行资源、其他已有计划 | 均不修改。现有工作区中其他改动按文件及差异块分别核对 |

## 可执行任务

- [ ] **T1　锁定契约与示例**。核对工作区已有变更、桥协议和测试夹具。定义 `ContextOrigin` 联合类型、标题来源及工具详情返回字段。新增零基索引的严格校验，动态请求仍只带原字段。同步版本断言和握手夹具。完成条件为类型可区分三种方式，0 可用，负数、小数、溢出和未知字段被拒绝。
- [ ] **T2　保存新资料标题**。实现内部展示结果的可选 `referenceTitles`，复用原 `display` 回调。记录时标题单独放入 `ext_data.tool.referenceTitles`。完成条件为重复成功引用保留标题位置，缺失项不占位，无标题时保持旧格式。工具消息、引用、原展示文案与调用配对不变，公开历史没有新增标题数组。
- [ ] **T3　实现通用历史读取**。依赖 T1。由 Threads 声明只读接口，使用调用方提供的来源类型和工具名作为绑定参数。列表在同一上界读取两个序列的轻量字段，详情仅按目标读取一个结果并复用配对校验。完成条件为无业务工具常量、无窗口外数据、无逐项详情查询，原 `contextKeys` 及 `references` 推理查询行为不变。
- [ ] **T4　实现 World 资料解析**。依赖 T2、T3。World 读取器识别本来源工具与关键词条目，处理旧标题批量查询、成功项顺序、同一结果重复引用、正文校验和类别映射。组合根注入读取器。完成条件为 `[A, 缺失, A, B]` 正确得到位置 `0、2`，旧记录正文不受世界升级影响，无同名插件工具混入。
- [ ] **T5　接通管理 API 和桥**。依赖 T1、T4。保持现有列表与动态路径，新增工具单引用详情路由，Host 转发索引。检查平台身份、访问权限、Thread、有效范围、引用及字段白名单。完成条件为合法详情只返回一项，伪造请求和其他 Thread 请求拿不到正文，历史详情请求行为不变。
- [ ] **T6　展示有效资料清单**。依赖 T1。按来源和资料键归并，每个键只维护次数和最新有效项。来源及顶部统计去重后的条目数量。点击条目直接查看有效正文。完成条件为设计示例显示 1 个来源、3 条资料，李鸟儿只出现一行并显示 ×3，单次条目省略 ×1。界面无逐次加载入口，列表和详情都不显示加载时间。
- [ ] **T7　接入运行中刷新**。依赖 T5、T6。订阅已成功提交的 `run.tool`，保留压缩、结算、删轮与 Thread 事件。合并连续刷新并取消过时请求。选中资料仍有效时跟随最新有效位置，次数归零时移除并清空对应正文。完成条件为结算前可见新资料，仅计数变化不重新取正文，切换和关闭后不显示迟到结果。
- [ ] **T8　验证兼容、安全与成本**。依赖 T2 至 T7。执行下表的单测、HTTP、脚本模型与浏览器用例。在独立临时数据根以新旧数据互读，核对 SQL 返回字段及模型输入。完成条件为记录测试结果、实际覆盖环境和任何偏差。不得使用用户真实存档做破坏性验证。
- [ ] **T9　同步文档与交付检查**。依赖 T8。同步文件树所列规范、接口、版本、场景和工程说明，检查实际 diff，分别确认既有改动未被覆盖。完成条件为协议、文档与实测一致，能说明兼容边界及恢复步骤。

## 验收矩阵

| 测试 | 数据与操作 | 预期 |
| --- | --- | --- |
| 统计 | 关键词 1 条，批量成功 A、B，A 再成功 2 次 | 1 个来源，3 条资料，A 只出现一行并显示 ×3。其余两条不显示 ×1。收起来源不改变数字 |
| 混合方式 | 同来源同键分别以关键词和工具写入，另有插件使用同键 | 前两条合并为一行并显示 ×2，插件单列。不同类别同 ID 也分开 |
| 批量定位 | `[A, 缺失, A, B]`，A 和 B 共用同一结果 ID | A 的索引是 0，B 的索引是 2。来回切换正文准确，重复位置 1 不单独开放 |
| 失败 | 全部不可用、工具错误、中断、业务工具、伪造来源 | 不增加资料和次数。坏映射不能返回其他正文 |
| 顺序 | 两次时间相同、时间回拨、同轮多次调用 | 按历史序号取最新正文，不依赖时间排序。列表与详情均无加载时间 |
| 旧存档 | 缺标题快照、目录改名或移除、同名不同安装 | 同一安装可用当前名称并标注，否则使用资料键。正文严格来自历史 |
| 历史窗口 | 删尾轮、压缩覆盖、删除含压缩的尾轮 | 按有效范围重算次数。次数降至 1 时隐藏次数，归零时移除条目。删除最新一次后仍有有效记录则展示剩余最新正文 |
| 隔离 | 同会话不同 Thread、不同会话、无权限、伪造绑定、越界或非法索引 | 拒绝错误访问。列表无正文，单项无同批其他正文，不公开原始 details |
| 并发 | 成功事件后暂缓模型续调，连续刷新，切换 Thread，快速换条目，退出面板 | 结算前可见，旧响应无法覆盖新选择，关闭后无持续请求 |
| 界面 | 简中、英语、日语，明暗主题，桌面、手机纵横屏，键盘操作 | 每条仅有标题和可选次数，一个可聚焦按钮。无逐次子行、时间及条目展开控件。来源折叠、长标题、返回和焦点正常 |
| 执行隔离 | 有无标题快照的同一工具结果，对比正式消息、预算、压缩与模型请求 | 工具正文与引用一致，预算估算和压缩输入不含新增展示字段。打开面板不增加请求模型次数 |
| 性能 | 固定有效区间，改变已压缩历史总量，另测单次大批量与长正文 | 查询受目标和有效区间限制，列表不返回完整 payload，无按条查询标题。点击后仅发单条详情请求 |
| 版本 | 新旧 Host、Frame 交叉握手，旧版读取带标题的临时存档 | 版本错配被拒绝，匹配成功，原记录结构与旧查询仍可用 |

### 实施后的验证命令

在仓库根目录运行。浏览器用例读取构建产物，先完成构建。HTTP 和浏览器测试复用 `tests/fixtures/model-server.ts` 的脚本模型与仓库内世界夹具，批量场景用测试内构造的按需角色和世界书，无需外部插件或相邻世界目录。

```sh
pnpm build
pnpm typecheck
pnpm lint
pnpm --filter @sillyrealms/server test
pnpm --filter @sillyrealms/web test
pnpm exec vitest run --no-file-parallelism tests/thread-context.test.ts tests/world-capabilities.test.ts
pnpm exec vitest run --no-file-parallelism tests/stage/thread-context.spec.ts tests/stage/bridge.spec.ts tests/product/plugin-pages.spec.ts
git diff --check
```

上述命令属于实施后的验收计划，未将原有功能的测试结果计为新功能通过。若发现当前存档缺少结构化资料结果，记录实际范围，保留原始工具历史，不以当前世界正文替代。
