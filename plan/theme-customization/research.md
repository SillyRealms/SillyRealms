# SR 主题定制与美化需求调研

2026-12-30 · [技术与产品方案](design.md) · [实施任务](tasks.md)

**建议先让玩家选一张喜欢的图，在世界库和普通会话里都能看到，打开长文仍能看清引用、对白和输入提示。** 主题作者继续提供整套风格，玩家只保存自己的调整。第一批开放背景、阅读底色和局部磨砂，下一批开放排版、消息外观和按世界记忆。现有样式里有两处声明与显示不一致，建议先处理。

## 1. 结论来自哪里

- **项目核对**　基线为 SillyRealms `e4ae761a`，调研期间复核到 `5f02ef47`，差异仅为其他计划文档。检查主题安装、校验、设置、宿主页面（Host）、独立来源的会话舞台（Frame）、世界样式和原生窗口。Web 基于 React 19、Vite、自有组件和 CSS 变量，已有浅色与深色。可沿用现有设计系统。
- **浏览器观察**　使用已有本地构建、独立临时数据根和 Chrome 159.0.8154.113，无模型调用。用同一测试开局展示引号、普通段落和引用，分别在两种视口检查三套内置主题，尺寸为 1280 × 840 与 375 × 812，阅读样式均为默认。另看亮色设置页两种宽度，并在宽屏奶油主题模拟减少透明度。核对截图和计算样式，未重新构建，未做原生真机或 GPU 性能基准。
- **外部依据**　查产品官方文档、社区扩展说明、公开问题和 W3C 标准。对 SR 仓库的中英文关键词检索未找到足以判断优先级的独立反馈。以下排序依据任务价值、平台已有能力和风险，不能推断玩家比例。文中的百分比实验来自颜色合成计算，未给现有应用叠加壁纸。

## 2. 玩家到底想调整什么

| 使用场景 | 玩家希望得到的结果 | 建议开放 | 如何判断有用 |
|---|---|---|---|
| 想把一张横向插画放到手机上 | 人物仍在画面内，字不压在脸上 | 全局静态壁纸、拖动焦点、横竖屏预览、图像强度 | 换方向保留焦点，无拉伸，设置页仍可操作 |
| 喜欢通透界面，正文要清晰 | 两侧看景，中心读字，输入框略带磨砂 | 背景柔化、阅读底色不透明度、侧栏和输入区材质分别调 | 黑白极端底图下连引用、占位符也清楚 |
| 连读几十轮 | 分清叙述、对白和自己的行动，久读不累 | 字体、行高、段距、栏宽、对白强调、玩家消息样式 | 不改写消息，调整后仍在同一段附近 |
| 切换题材和存档 | 科幻世界自动恢复夜景，日常世界继续用全局风格 | 按安装世界记忆，之后再评估单存档覆盖 | 换世界、回到原世界都恢复预期，支持解除绑定 |
| 喜欢主题配色，不喜欢它的某个细节 | 留住字体和背景，只调圆角或强调色 | 主题内局部覆盖、对比预览、恢复这一项、另存搭配 | 主题升级后覆盖可追踪、可清除 |
| 创作者准备发行作品 | 作品有舞台风格，不破坏玩家的导航和输入 | 沿用作品局部样式，提供预览、材质示例和诊断 | 退出世界后管理页、其他作品无残留 |
| 低性能手机或对透明敏感 | 关闭滤镜后仍能用同一套配色 | 一键清晰模式、减少动态、实色选项 | 无需系统支持或重启，打开后能一键恢复 |

## 3. SR 已开放的能力

| 层次 | 当前可以做什么 | 实际边界与后续机会 |
|---|---|---|
| [设置](../../apps/web/src/host/pages/settings/SettingsPage.tsx#L126) 与 [偏好](../../apps/web/src/host/controls/appearance/reading-style.ts) | 每个界面主题显示三个色样，主题和阅读样式可分别选择、导入、删除。三套内置主题受保护。选项保存于当前 Host 来源的 `sr:appearance` | UI 名称为「暗色」「亮色」「奶油狂野像素」。手动切换主题只改 id，导入带阅读样式的包同时选中两者。无个人壁纸、材质预览、回退或按世界绑定。已有马赛克密度属于封面显示 |
| [主题包](../../apps/server/src/platform/appearance/archive.ts) 与 [配色 JSON](../../apps/server/src/platform/appearance/theme-file.ts) | 旧 JSON 要求 11 个六位色值。ZIP 包含 `manifest.json`、`theme.css` 和可选 `reading.css`，单包单一明暗模式 | ZIP 上限 400 KiB，三文件分别为 8、128、256 KiB。包不能夹带图片。清单 version 是作品版本。非内置同 ID 导入直接替换，不能把试用等同于安装 |
| [调色板](../../apps/server/src/platform/appearance/theme-palette.ts) 与 [主题规则](../../apps/server/src/platform/appearance/theme-contract.ts) | 运行时枚举出 67 个颜色变量、9 个圆角变量、40 个组件目标和 9 个上下文。覆盖选区、媒体遮罩、状态、用量、阅读、输入等。圆角可设 0–32px | 数量代表解析器许可范围，不代表每项都已渲染。选择器可区分状态，允许有限颜色、边框、阴影、字体和小幅位移。没有背景资源入口或通用滤镜权限 |
| [阅读样式](../../apps/server/src/platform/appearance/reading-style.ts) 与 [默认正文](../../apps/web/src/ui/markdown/default.css) | 可分玩家和助手、引号、链接、列表、表格、代码，设局部字体、行距、间距、颜色和受限渐变。默认行高 1.75，[会话字号](../../apps/web/src/host/stage/SessionPanel.tsx#L164) 13–21px | 阅读 CSS 有独立作用域和作者规则，无法拿来铺宿主壁纸。世界和阅读样式都可能控制字体，未来要显示最终来源 |
| [作品舞台](../../docs/authoring.md#只用-css-定制作品) 与 [样式校验](../../apps/server/src/world/content/stage-style.ts) | 世界 ZIP 的 `data.ui.style` 可引用包内图片、字体，设置舞台背景、`--sr-world-overlay`、宽度、字距、消息与侧栏。限 64 KiB、64 个引用文件 | [Frame](../../apps/web/src/frame/layout.tsx#L65) 将作品样式放在舞台内，输入框在外。玩家壁纸、作品布景、插件自绘画面拥有不同作用域 |
| [输入材质](../../apps/web/src/ui/styles/composer-material.css) 与 [原生窗口](../../apps/desktop/src/main.ts#L59) | 输入区已有局部磨砂和减少透明度分支。桌面侧栏按系统能力应用 macOS vibrancy 或 Windows acrylic，网页侧栏另有底色 | 系统窗口透出桌面、应用内壁纸、控件后方模糊是三种效果。不能用一个“全局透明度”保证三端相同 |

### 直接探测主题解析器

用当前构建分别调用 [parseThemeStyle](../../apps/server/src/platform/appearance/theme-style.ts) 和 [resolveTheme](../../apps/server/src/platform/appearance/theme-palette.ts)。下表是各自独立的输入，未安装到用户库。

| 试项 | 结果 | 对方案的影响 |
|---|---|---|
| `.sr-panel` 的 `background-color: rgba(1,2,3,.7)` | 接受 | 作者已有局部透明底色能力，未覆盖合成后的可读性检查 |
| 同一面板设置 `opacity: .8` 或 `backdrop-filter: blur(8px)` | 拒绝 | 新效果由平台把受限参数转成样式 |
| 根级 `background-image: url(bg.jpg)` | 拒绝 | 个人图片单独选取，保持原主题包限制 |
| 根级半透明 `--canvas` | 颜色可解析，配色对比校验拒绝 | 保留不透明基础色，在绘制层改变透明度 |
| 浅色下设置 `--reading-bg: rgba(10,20,30,.1)` 和 `--reading-text: #171717` | 接受 | 阅读配对检查的是 reading-surface，实际舞台可能是 reading-bg。通过安装校验无法证明最终可读 |
| 根级 `--composer-material: solid` | 接受，输出到 body 变量 | 仍需验证是否真正关闭滤镜 |

## 4. 实际画面与差异

### 4.1 三套主题的同一段开局

数据来自 `GET /themes` 与 Chrome 计算样式。两个宽度下结果一致。这里的对白是默认阅读样式中的 `[data-md-part="quote-text"]`，没有选用奶油的配套阅读 CSS。

| 主题 | 舞台底色 | 解析后 reading-speech | 实际对白 | 输入区结果 |
|---|---|---|---|---|
| 暗色 · neutral-gray | #161618 | #efb05d | #d6bcad | 底色 86%，模糊 24px，饱和度 125% |
| 亮色 · warm-white | #F2F0EB | #a65b00 | #80553f | 同上 |
| 奶油狂野像素 | #FAF1DB | #813653 | #80553f | 同上，虽已声明 solid |

- **实色未生效。** [奶油主题](../../distribution/builtin/themes/cream/theme.css#L64) 的 body 变量实测为 solid，页面没有 `data-composer-material`。样式表以这个属性选择实色分支。[主题目录输出](../../apps/server/src/platform/appearance/index.ts) 返回编译后的样式，没有单独传递解析出的材质字段。[Frame 初始化](../../apps/web/src/frame/root.tsx#L48) 没有设置对应属性。宽屏模拟减少透明度后滤镜确实变为 none、背景不透明，说明可沿用该绘制路径。
- **对白声明与最终用色分离。** 默认 CSS 读 `--sr-story-dialogue` 的两种明暗预设。[奶油的阅读样式](../../distribution/builtin/themes/cream/reading.css) 另有局部对白规则。暗色和亮色包没有显式填写 reading-speech，它们的值由调色板派生。直接把亮色派生值接到舞台，`#a65b00` 对 `#F2F0EB` 只有约 4.48∶1。应保留未显式指定时的现有默认色，并检查作者显式值。
- **同一张图会被多层底色挡住。** [应用外壳](../../apps/web/src/host/shell/AppShell.module.css) 有 layout、桌面 canvas 和独立 sidebar。实测会话正文祖先中 Frame 的 body 和 frame-content 各绘制一次不透明底色。[舞台规则](../../apps/web/src/ui/frame.css#L261) 还把作品遮罩绘在 stage-regular 上。只给网页 body 加背景无法解决。
- **窄屏要改变构图。** 无伴随栏的样例中，正文在 1280px 宽屏占 680px，左右共余 600px。在 375px 窄屏占 347px，左右仅余 28px。桌面可以在两侧充分露图，手机要靠上方和段落外留白、焦点裁切及较淡的衬底。不要在手机继续挤窄正文。
- **设置页已有四行。** 375px 下「语言与外观」占首屏约三分之一。建议只增一个带缩略预览的「背景与材质」入口，详细参数进入二级编辑页。避免长滑杆列表把默认预设和模型推到更深处。

### 4.2 可读性实验

假设读者把一张亮图放在暗色主题背后，或把一张暗图放在浅色主题背后。取纯白或纯黑作为极端像素。用 `reading-bg` 作底色，按 sRGB 每通道计算 `round(底色 × 不透明度 + 背图 × (1 − 不透明度))`，再用仓库的 contrast 函数计算前景对合成色的比值。表中数字用于展示，判断使用未舍入值。没有把模糊当作对比度保证。

| 主题与背图 | 底色 100% 时引用 | 80% 时正文 | 80% 时默认对白 | 80% 时引用 | 95% 时引用 |
|---|---:|---:|---:|---:|---:|
| 暗色叠白图 | 6.96 | 8.34 | 5.32 | **3.69** | 6.12 |
| 亮色叠黑图 | 5.17 | 8.20 | **3.51** | **3.24** | 4.64 |
| 奶油叠黑图 | 6.16 | 8.07 | **3.56** | **3.86** | 5.53 |

**正文通过，引用可能先失效。** 对这三套色板的引用文字，按整百分比试算分别至少需要 86%、94%、87% 的阅读底色。亮色的侧栏辅助文字在 95% 时也仅 4.31∶1。95% 可作阅读区试配起点，不能设成所有区域通用的合格值。真实页面还需核对半透明文字、渐变、选中、占位符、焦点及图片裁切。此处没有认定现有默认页面低于标准。

| 观察项 | 等级 | 位置与依据 | 建议 | 工作量与证据 |
|---|---|---|---|---|
| 图片后方的文字对比 | P0 上线前风险 | 阅读列、侧栏，WCAG 1.4.3，Refactoring UI §5.6、§7.2 | 按区域检测，必要时加深衬底或恢复实色 | 跨模块，颜色模拟 |
| 材质表达不一致 | P1 | 输入区，§6.2.1 | 贯通已声明的实色和磨砂，验证最终滤镜 | 单模块为主，浏览器确认 |
| 对白色来源不一致 | P1 | 开局和会话，§1.5、§5.6 | 统一默认映射，区分显式覆盖和派生色 | 跨模块，会话实测、开局详情待验 |
| 选主题时缺少代表性预览 | P2 | 设置，§2.1、§8.3 | 用样本文字、输入区和侧栏展示实际效果 | 单页面，浏览器确认 |

### 4.3 规范怎样落地

- 对照 [WCAG 2.2 文字对比](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) 和 [有背景图片时的 G18 技术](https://www.w3.org/WAI/WCAG22/Techniques/general/G18)，普通文字至少 4.5∶1，符合大字号定义的文字至少 3∶1。背景以文字实际覆盖处为准。SR 的常规正文统一按 4.5∶1 验收。
- [必要的非文字识别和状态线索](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)至少 3∶1。现有 control-border 对 canvas 校验门槛仅为 2。亮色词元约 2.37∶1，暗色约 2.99∶1。需检查具体控件与相邻色，尤其依赖边界识别的空输入框。装饰线或有其他充足识别线索的边框不能据此一概判定失败。
- [文字间距](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html)要求用户调整间距时仍能使用，[重排](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)覆盖 320 CSS px。保留字号、缩放与键盘操作，文字间距测试不规定所有主题的默认行高。
- [MDN 对 opacity 的解释](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/opacity)说明它会连子内容一起变淡。[backdrop-filter](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/backdrop-filter)受背后绘制范围限制，[web.dev](https://web.dev/articles/backdrop-filter)建议部署前测性能。静态壁纸柔化与实时控件磨砂应分别计算成本。
- [减少透明度偏好](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-transparency)支持范围有限，要提供应用内开关。[强制颜色模式](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/forced-colors)会移除部分阴影和背景，但可能保留 URL 图片。平台应主动隐藏装饰图并保留可见边界。

## 5. 同类产品和美化社区

| 参考来源 | 能解决的具体任务 | SR 取舍 |
|---|---|---|
| [SillyTavern 界面定制](https://docs.sillytavern.app/usage/core-concepts/uicustomization/) | 保存、另存和交换主题，切换文档与气泡，调整局部透明、聊天宽度、模糊强度，也可关闭模糊 | 玩家先选效果，再展开分区参数。优先阅读列、对白和玩家消息，保留固定的宿主交互边界 |
| [NovelAI 主题编辑器](https://docs.novelai.net/en/text/usersettings/theme/) | 在改颜色、标题和正文字体时直接看到结果，确认后保存，可导出 | 预览必须出现真字号的正文、引号和引用。高级自定义采用已校验的语义选项 |
| [Signal 颜色、背景与主题](https://support.signal.org/hc/en-us/articles/360007320951-Chat-Colors-Wallpaper-and-Themes) | 全局默认与指定聊天独立设置，只有本机用户看到自己的壁纸 | 玩家偏好独立于世界发行包，区分继承、指定和明确关闭 |
| [Telegram 背景](https://telegram.org/blog/backgrounds-2-0) | 照片、纯色、图案强度、模糊与动态效果可组合 | 第一批开放静态图和柔化。图案、双色渐变可后续增加，动态效果留待性能评估 |
| [Apple Books 阅读设置](https://support.apple.com/guide/iphone/read-books-iphc1af7c57/27/ios/27) | 在阅读时调整字体、行距、字距和边距，能重置主题 | 会话内提供阅读入口，字号继续按存档保存。调整后保留阅读位置 |
| [VS Code 主题](https://code.visualstudio.com/docs/configure/themes) | 浏览主题时预览，支持只对指定主题覆盖颜色 | 允许主题升级和个人局部覆盖并存，恢复时只清自己的修改 |
| [中文社区美化管理器说明](https://github.com/wintome/sillytavern-theme-manager/blob/main/README.md) | 作者描述了美化缩略图、收藏、背景绑定、角色关联和日夜切换 | 主题多了再加收藏与分组。缩略图使用固定样例，避免截取私人聊天或联动脚本 |

三个公开个案补充了产品文档不易看出的细节。个案只能说明有人遇到过该问题。

1. [按聊天恢复主题和背景的请求](https://github.com/SillyTavern/SillyTavern/issues/3343)说明重新进入故事时恢复氛围有价值。SR 的安装世界有多个存档，适合先按世界绑定。
2. [根据壁纸生成配色的讨论](https://github.com/SillyTavern/SillyTavern/issues/5161)指出平均取色发灰，单改一块面板会破坏整体关系。自动取色以后可做成几组可预览的建议，不直接覆盖作者主题。
3. [切回原主题仍残留透明背景的旧报告](https://github.com/SillyTavern/SillyTavern/issues/1225)提供了具体回归用例。反复执行 A → B → A，同时核对变量、样式节点、滤镜和截图。

## 6. 开放顺序与验证需求

**先做**　修正材质与对白映射。让玩家导入一张本机图片，调整位置、柔化和显眼程度，给侧栏、输入区选择材质，保留可读的阅读底和一键恢复。详细取舍见[首版方案](design.md)。

**接着做**　按世界记忆、系统明暗配对、个人阅读排版、玩家消息气泡与文档两种表现、强调色与圆角档位、另存搭配。公开稳定的作者参数前，先确定哪些控件确实消费它们。

**独立评估**　主题包内背景、按存档覆盖、图案与渐变、自动取色、搭配分享。跨设备同步涉及个人图片的存储和授权。动态视频、逐条消息磨砂、远程 CSS、任意脚本、隐藏系统确认控件不进入本次范围。

**建议的需求验证**　找 6–8 名长文玩家、手机玩家和主题作者，分别用高亮图、夜景和自带样式的作品完成更换壁纸、减弱背景、保留作者舞台、恢复默认四项任务。记录首次成功耗时、误改范围、能否读清引用、是否能说明“为什么这张图没出现”。这一轮用于找到交互问题，按世界绑定与自动取色的排序再据访谈调整。尚未执行用户访谈。
