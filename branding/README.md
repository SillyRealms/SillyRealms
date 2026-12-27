# 产品资源与开屏

本目录是构建输入。导航、浏览器、桌面和 Android 使用下表中的原件。打包后不需要源码目录，也不会产品写入用户工作区。

| 需要调整 | 编辑位置 |
| --- | --- |
| 主标志和默认应用图标 | `identity/logo.svg` |
| 导航和开屏字标 | `identity/wordmark.svg`。柔和变体单独使用 `wordmark-soft.svg` |
| 颜色和图标留白 | `brand.json`。留白为单侧占整边的比例 |
| 仅替换应用图标 | 添加 `identity/app-icon.svg` 并把 `icon` 改为该文件名。改回 `logo.svg` 可恢复默认派生 |
| 粒子和版式 | `splash/split-star/config.json`、`particles.js` 和 `style.css` |
| 简中、英文、日文提示 | `splash/locales/` |
| 整套开屏与恢复 | 复制页面目录，保留下面的接口，在 `splash/manifest.json` 选择新目录 |

## 母版约束

主标志的 viewBox 从零开始。根节点用 `fill="currentColor"`，轮廓由直接子节点 `<path d="…"/>` 构成。将变换展开为路径并保留留白。字标允许分组、描边和变换，导航继承主题前景色。构建器检查 SVG 元素、属性、边界和非空轮廓。禁止脚本、嵌套远程资源、字体依赖和事件属性。

[构建工具](../tools/release/build-branding.mjs)使用锁定的 `@resvg/resvg-js` 2.6.2（MPL-2.0）做构建期矢量检查和 PNG 转换。不装入运行服务或浏览器。Electron Builder 负责平台图标转换，Android 由资源编译器生成自适应图标。产品使用遵循[商标规则](../TRADEMARK.md)。

## 更换页面

同一模板支持 `launch` 和 `restore`。构建器将 `{{policy}}`、`{{css}}`、`{{background}}`、`{{mark}}`、`{{wordmark}}` 和 `{{script}}` 替换为本地内容。脚本使用内联模块，内容安全策略只允许构建期计算过摘要的脚本。保留 `launch`、`status`、`label`、`track`、`fill`、`retry` 元素 ID。`particles.js` 提供 `createScene({mode, $, reduced, stillMotion, MARK, CONFIG, BRAND, introComplete})`，返回带 `pause(boolean)` 的对象。入场末帧绘制后调用一次 `introComplete()`，暂停期间不累计时长，指针交互和待机动画不影响此回调。绘制失败时样式使用 `data-static` 呈现静态标志。模板无需调用任何宿主接口。

公共 `runtime.js` 处理[宿主协议](../docs/native-launch.md)、文案、节流、重试及淡出。模板的 `config.json` 用毫秒配置聚合 `gatherMs`、成形停留 `introHoldMs`、进度收尾 `progressCompleteMs`、淡出 `exitFadeMs` 和恢复最短展示 `restoreMinMs`。随包仅交付启用的页面。变更后重建对应客户端，已安装的应用随整包更新。

## 验证

- `pnpm build` 生成 Web 图标和字标。`pnpm desktop:build` 与 `pnpm android:assets` 可独立生成各端开屏。
- `node --test tools/release/build-branding.test.mjs` 在临时目录验证替换和离线交互。macOS 使用本机 Chrome，其余环境使用 Playwright Chromium。
- `node tools/release/verify.mjs apps/desktop/dist/content apps/android/build/content` 重新生成母版产物并比对。仅构建一端时只传对应目录。
