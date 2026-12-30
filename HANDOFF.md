# TabFade（扉的页）交接文档（Handoff）

> 面向后续合并多款 Firefox 体验优化、统一文档口径的协调者与开发者。
> 本文描述**当前源码的真实行为**，与 `README.md`（用户向）、`HARNESS.md`（接口契约）互为补充。
> 基准版本：源码 `1.0.3`（中文名定为“扉的页”，扩展界面随 `zh_CN` 语言显示中文名；英文环境保持 TabFade）。编写日期：2026-11-30；2026-12-29 更新到 1.0.2（文档漂移修复、打包脚本、store 截图入仓、本地 Git 仓库）；2026-12-30 更新到 1.0.3（中文名“扉的页”，弹窗/设置页品牌名随语言切换）。

---

## 1. 项目一句话与当前状态

**TabFade** 是一个 Manifest V3 浏览器扩展：切换到某个标签页时，新出现的网页以“模糊显现 / 角度擦除 / 模糊收缩”其中一种动画入场。它只操作自己的覆盖层，不修改网页 DOM 与样式。

| 项目 | 状态 |
| --- | --- |
| 源码版本 | `manifest.json` / `package.json` 均 `1.0.3`（2026-12-30 从 1.0.2 升级，加入中文名“扉的页”） |
| Firefox | `1.0.1` 已通过 AMO **unlisted（自托管）签名**；`1.0.3` 待打包并提交 listed |
| Chrome / Edge | `1.0.1` 已在本机 Edge 实测通过；`1.0.3` 打包产物在 `dist/chrome`，未上架 |
| 图标 | 已有（SVG 源 + 5 个清单尺寸 + 300/256/512 商店素材） |
| 截图 | 已有 3 张 1280×800，已入仓 `store/` |
| 开源 | 已定 MIT；`LICENSE`、`PRIVACY.md`、`README.md` 已写好；本地 Git 仓库已初始化（`main`，tag `v1.0.3`），GitHub 远端待创建/推送 |
| 下一次发布 | `1.0.3`（AMO 同一附加组件的版本号唯一，`1.0.1` 已被占用） |

> 2026-12-30：`manifest.json` 与 `package.json` 统一为 `1.0.3`；`zh_CN` 下 `extName`/`actionTitle` 为“扉的页”，`optionsTitle` 为“扉的页 设置”，popup 与 options 页的品牌标题通过 `browser.i18n` 读取 `extName`；英文环境仍显示 TabFade。`npm run package` 生成 `dist/tabfade-<target>-1.0.3.zip`（zip 内路径统一为 `/`）。工作区根目录遗留的 `tabfade-*.zip` 为历史包，不属于仓库内容。

---

## 2. 脚本特点（架构总览）

无构建步骤、无第三方依赖，源码即产物。

```text
manifest.json           Firefox 版为准；Chrome 版由它转换生成
shared.js               设置默认值/校验、域名规则、缓动解析、cubic-bezier 求值
background.js           监听 tabs.onActivated，向目标标签发送激活动画消息
content.js              常驻覆盖层 + 预置 + 三种动画的实现
options/                详细设置页（暗色玻璃拟态，右侧悬浮操作栏）
popup/                  工具栏弹窗（总开关胶囊按钮 + 状态摘要）
icons/                  图标 PNG 与 SVG 源文件
_locales/en, zh_CN      扩展文案；en 为 default_locale（其他语言回退到英文）
tests/                  node:test 单元测试（8 项）
```

核心特征：

1. **常驻单覆盖层**。每个页面生命周期内只有一个 shadow host（`shell`），首帧准备与动画播放都在同一层上完成，不重复创建/销毁。
2. **预置（arm）与播放分离**。标签页隐藏时就把覆盖层显示出来并设好起始状态；可见时只推进动画进度。目的是让切换首帧就是模糊态。
3. **预置态只允许 `backdrop-filter`**。不允许任何绘制内容（白纱、光带、玻璃、灰板），否则会出现在 Firefox 标签悬停缩略图里。
4. **三种效果共用一套时长与缓动**。`durationMs` 与 `easing` 对所有效果一致，每个效果都必须把可见变化铺满 `eased: 0 → 1`。
5. **零网络、零数据收集**。权限只有 `storage` 与 http/https 页面访问；`data_collection_permissions.required = ["none"]`。
6. **Firefox / Chromium 双兼容**。`shared.js` 顶部把 `chrome` 别名为 `browser`；`background.js` 用 `importScripts('shared.js')` 兜底 Chrome Service Worker。

---

## 3. 设计风格

### 3.1 动效风格

- **克制、只做“清晰度”**：去掉早期版本的白色雾面、玻璃膜、镜面高光。模糊效果只有 `blur()` 半径变化；擦除是把模糊擦掉而不是遮罩揭开；收缩是把模糊核向中心收小并同步衰减半径。
- **默认参数**：时长 `350 ms`、初始模糊 `24 px`、曲线 `cubic-bezier(0.22, 1, 0.36, 1)`（快出慢停的 ease-out 手感）、擦除角度 `35°`、光带强度 `85%`。
- **效果命名**：UI 与文档使用英文效果名 + 中文说明：`Blur Reveal · 模糊渐变`、`Angular Wipe · 角度擦除`、`Blur Contract · 模糊收缩`。内部 id：`blur` / `wipe` / `contract`（早期 `liquid` 已废弃，不保留迁移）。
- **性能取舍**：模糊半径用粗阶梯更新（每步 ≥ 3%）；擦除遮罩位置按 0.2% 取整；光带只走 `transform/opacity`。144Hz 屏上原型实测约 138–142 fps、7 ms/帧（隐藏→可见扫描原型数据，非本轮重测）。

### 3.2 界面风格（设置页 / 弹窗）

- 深色底 `#11151c` + 左上蓝、右上紫的低饱和径向光晕；卡片 `rgba(26,33,44,.82)`、18px 圆角、细描边 `rgba(185,204,229,.14)`。
- 字体栈 `Inter, ui-sans-serif, system-ui, ...`；标题收紧字距，数值输出使用等宽数字（`tabular-nums`）。
- 主色浅蓝 `#b4d4f8` / `#8bb8ed`；开启态绿色指示点 `#5ee3a0` + 蓝色描边胶囊。
- **总开关用胶囊按钮而非复选框**（弹窗与设置页一致），点击即保存；其余字段由“保存设置”提交，“恢复默认”写回 `DEFAULTS`。
- 设置页操作栏（状态文字 + 恢复默认 + 保存）在右侧垂直居中悬浮（`position: fixed`）；窗口宽度 < 1000px 时变为底部横条，< 640px 时单列布局。
- 中文为主文案，英文按原意简译，不做过度解释；所有文案走 `_locales`。
- 注释用英文，UI 文案走 i18n；代码风格：原生 ES2020、IIFE、`'use strict'`、无框架、无转译。

### 3.3 图标风格

`icons/tabfade.svg`：黑色圆角方形底 → 内嵌圆角矩形浅灰底 `#E6E8EB` → 左上三角为浅蓝 `#A9C8FF`，对角线用 `feGaussianBlur stdDeviation="15"` 羽化并在圆角矩形内裁切。用无头 Edge 从 SVG 渲染 512 母版再双三次下采样出各尺寸。清单使用 16/32/48/96/128；300 供 Edge 商店，256/512 备用。

---

## 4. 生命周期

### 4.1 页面级状态机（`content.js`）

```text
document_start
  └─ 读取 storage(DEFAULTS) → settingsReady
       └─ 若 visibilityState === 'hidden' → armPreset()

hidden 状态
  armPreset()
    ├─ 校验：settingsReady、仍 hidden、shouldRunForUrl
    ├─ ensureShell()：创建 host + closed shadow root + .stage + blurLayer
    ├─ prepareBlurLayer(masked = animation !== 'blur')
    ├─ resetStage()：移除光带等子节点；masked 层恢复全不透明 mask
    ├─ applyBlur(blurFor(settings))
    └─ showShell()：host 加 data-tabfade-show

visible 状态（两条路径，去重）
  ├─ background 消息 TABFADE_TAB_ACTIVATED { rapid, timestamp }
  └─ visibilitychange → visible
        └─ attemptActivation(rapidFromMessage)
              ├─ 守卫：activationInFlight || activeAnimation → 直接返回
              ├─ await settingsReadyPromise
              ├─ isRapid = 消息 rapid 或 (now - hiddenAt) < rapidThresholdMs
              ├─ 若不可见 / URL 不再允许 / 开启快速跳过且 isRapid → disarmPreset() 后返回
              ├─ 若距上次 < 60ms → 返回
              └─ startAnimation(settings)
                    ├─ prepareBlurLayer + resetStage + applyBlur + showShell
                    ├─ 读取主题色（仅此时）
                    ├─ 选择 builder + renderFrame(0)
                    └─ rAF 循环：progress = clamp(elapsed / durationMs, 0, 1)
                          eased = cubicBezierAt(progress, easing)（末帧强制 1）
                          finish()：renderFrame(1) → hideShell() → resetStage()

隐藏 / 卸载
  ├─ visibilitychange → hidden：hiddenAt = now；cancelActiveAnimation()；armPreset()
  ├─ pagehide：cancelActiveAnimation()；disarmPreset()
  └─ storage.onChanged：重读设置；hidden → armPreset()；visible 且不再允许 → disarmPreset()
```

关键行为说明：

- **`armPreset()` 与 `disarmPreset()`**：预置态 = 覆盖层可见 + 只含模糊层。所有早退路径（站点被过滤、快速切换跳过、页面隐藏）都必须 `disarmPreset()`，否则模糊会一直挂在页面上。
- **`cancelActiveAnimation()`** 只取消 rAF 并清理舞台，不隐藏 host；随后调用方要么 `armPreset()`（隐藏时），要么 `disarmPreset()`（pagehide）。
- **两次触发去重**：后台消息与 `visibilitychange` 可能先后到达。用 `activationInFlight || activeAnimation` 防止动画中途重建；`pendingActivation` 1200ms 内有效；60ms 节流。
- **`hiddenAt === null`** 表示该页从未被隐藏过（新载入页面），此时不判为快速切换。
- 页面可见时收到 `storage.onChanged` 只更新 `settings`；动画中的页面不会重建当前动画，下一次切换生效。

### 4.2 覆盖层结构

```text
host[data-tabfade="true"][data-tabfade-show]   (closed shadow root)
└─ .stage
   └─ .layer (blurLayer)        ← 常驻；backdrop-filter: blur(Npx)
   └─ .band                      ← 仅 wipe 激活后创建，resetStage 移除
```

- `:host`：`all: initial !important` 重置，`position: fixed; inset: 0; 100vw/100vh; z-index: 2147483647; pointer-events: none`，最后声明 `visibility: hidden !important`；`[data-tabfade-show]` 才 `visibility: visible !important`。
- 覆盖层及其祖先**不得**出现 `isolation`、`contain`、`opacity` 等会创建 backdrop root 的属性。
- `pointer-events: none`，不拦截网页交互；shadow root 为 `closed`，样式隔离。

### 4.3 后台（`background.js`）

- `tabs.onActivated({ tabId, windowId })`：按 `windowId` 记录上次激活时间，间隔小于 `rapidThresholdMs` 记 `rapid: true`，`tabs.sendMessage(tabId, { type: 'TABFADE_TAB_ACTIVATED', rapid, timestamp })`；发送失败静默（受保护页或无内容脚本），由 `visibilitychange` 兜底。
- 设置缓存随 `storage.onChanged` 刷新。

### 4.4 三种效果（`content.js` builder）

| id | 名称 | 实现要点 | 结束状态 |
| --- | --- | --- | --- |
| `blur` | Blur Reveal | `remaining = 1 - eased`；`blur × remaining`，半径每变化 ≥3% 才写一次样式；`remaining ≤ 0.001` 时设为 `none` | 无模糊 |
| `wipe` | Angular Wipe | 在 `blurLayer` 上写 `mask-image: linear-gradient(deg, transparent 0…edge, #000 (edge+16%)…100%)`；`edge` 从 `-16%` 线性到 `100%`（行程 116%）；`.band` 跟随前沿移动，透明度 `0.72 × sin(π·eased)` | mask 停在全透明区，随后 `resetStage` 恢复 `OPAQUE_MASK` |
| `contract` | Blur Contract | `retract = ease-in-out(eased)`；`core = 116 - 148×retract`（116% → −32%）；`radial-gradient` 以 `core` 为不透明边界、`core+22%` 为过渡；`blur` 乘以 `clamp((core+22)/100, 0, 1)` | blur 归 0，核心移出屏幕 |

主题色：`readThemeColor()` 只读 `meta[name="theme-color" i]`，取第一个无 `media` 或 `matchMedia` 匹配且 `CSS.supports('color', …)` 的值；经 `color-mix(in srgb, <color> <strength>%, transparent)` 调淡，仅用于 wipe 光带；不支持或未设置时退回白色高光。全程不写网页 DOM。

### 4.5 设置与文案

- 默认值唯一来源：`shared.js` 的 `DEFAULTS`。`normalizeSettings()` 对所有数值做钳制、对枚举做安全回退、对域名做归一化。
- 设置页：`enabled` 点击即存；其余点“保存设置”写整包；恢复默认写 `DEFAULTS`。`linear/预设/cubic-bezier` 由 `parseEasing()` 校验，非法时聚焦输入框并提示。
- 多语言：`manifest.default_locale = "en"`；`zh_CN` 与 `en` 两份 `messages.json`；浏览器语言为简体中文时显示中文，其他所有语言（含英文与其他语种）回退到英文。新增文案必须同时加入两份文件。
- 清单名称/描述/工具栏标题走 `__MSG_extName__` / `__MSG_extDesc__` / `__MSG_actionTitle__`。

---

## 5. 遇到的难点与结论（请勿重复踩坑）

1. **切换首帧先闪一遍清晰网页**
   现象：动画在激活时创建覆盖层，用户总能先看到一帧原始页面。
   原因：Firefox 先绘制新标签首帧，之后才把 `visibilitychange` 派发给内容脚本；激活时创建的层永远晚一帧。
   结论：覆盖层必须**常驻**，在 `hidden` 时预置好模糊并显示；`visible` 时只播放。已在 1.0.x 实测稳定。

2. **预置层会污染标签悬停缩略图**
   现象：预置不透明灰板/白纱能消除闪烁，但 Firefox 的标签悬停缩略图里也会出现灰板，挡住预览。
   结论：Firefox 截缩略图不包含 `backdrop-filter`，但会包含绘制内容。因此**预置态只能是纯滤镜**；所有绘制元素（`.band`）只在激活后创建。缩略图是清晰页面，无需开关。

3. **`backdrop-filter` 失效 / 闪烁**
   原因：覆盖层祖先上的 `isolation`、`contain`、`opacity` 会形成 backdrop root，切断滤镜与页面的合成。
   结论：这些属性禁止出现在 host 及祖先上。覆盖层样式在 shadow root 内自洽，不依赖外部 CSS。

4. **模糊层中途加 `mask` 不产生动画**
   现象：在激活时才给已存在层加 `mask-image`，整段动画模糊一直全屏，直到结尾才突然清晰。
   原因：Firefox 只为“创建时就带 mask”的层持续追踪 mask 变化。
   结论：需要 mask 的效果（wipe / contract）在预置阶段就通过 `prepareBlurLayer()` 换成带 `OPAQUE_MASK` 的新层；`resetStage()` 对该层恢复 `OPAQUE_MASK` 而不是清空。切换 mask 需求只允许在隐藏时或激活同步阶段做。

5. **擦除结束后模糊“回来了”**
   现象：擦除扫完又恢复整屏模糊。
   原因：`:host { all: initial !important }` 的 `all` 覆盖了内联 `visibility: hidden`，host 从未真正隐藏，动画结束把 mask 恢复全不透明时 24px 模糊立即重新可见。
   结论：隐藏必须用 `!important` 规则且写在 reset 之后，显示用属性选择器 `:host([data-tabfade-show])`；`finish()` 先 `hideShell()` 再 `resetStage()`。

6. **擦除、收缩的时长与模糊不一致**
   原因：擦除行程 `-24% → 124%`，但 100% 时屏幕已全清晰，实际在约 83.8% 时长就结束；收缩把进度映射为 `(eased - 0.06) / 0.86`，前 6% 静止、约 92% 处完成。模糊是全程线性到 0，因此另两者“短一截且带停顿”。
   结论：擦除改为 `-feather → 100%` 并由 `sin(π·eased)` 控制光带；收缩去掉偏移，ease-in-out 映射到全程。**任何新效果都必须让可见变化铺满 0→1**。

7. **快速切换 / 站点过滤 / 关闭开关后页面残留模糊**
   原因：`attemptActivation()` 早退时没有清理预置层。
   结论：每个早退分支都调用 `disarmPreset()`；`startAnimation()` 自身也会 `resetStage()` 后重设。

8. **Chrome 兼容**
   - `browser` 命名空间不存在：`shared.js` 顶部 `globalThis.browser = chrome`（MV3 已支持 Promise）。
   - Service Worker 没有 `background.scripts`：`background.js` 用 `importScripts('shared.js')` 兜底。
   - Chrome 清单由 Firefox 清单生成：删除 `browser_specific_settings`，`background` 改为 `service_worker: "background.js"`，加 `minimum_chrome_version: "102"`。

9. **打包 zip 的路径分隔符**
   PowerShell 5 的 `Compress-Archive` 会写入反斜杠路径，浏览器解压后得到根目录下名为 `_locales\en\messages.json` 的文件：Edge 报“以 `_` 开头的文件名被系统保留”，Firefox 报“附加组件已损坏”。必须用 `ZipArchive` 或 Node 逐条写入 `/` 分隔路径。

10. **AMO 新提交的强制字段**
    `browser_specific_settings.gecko.data_collection_permissions` 缺失会被验证直接拒绝。本扩展无采集，声明 `required: ["none"]`。此外 `gecko.id` 首次上架后不可更改，当前固定为 `tabfade@shangmizumu`。

11. **`about:` 页与受保护页无效**
    内容脚本无法运行在 Firefox 内部页、扩展页、AMO 等，属平台限制，文档需如实说明。

12. **骨架页方案已放弃**
    曾尝试在空白/慢加载页显示骨架。放弃原因：Firefox 新标签在内容传输前无法加载任何扩展样式，等能绘制样式的时机页面内容已到；而且预置层只允许滤镜，无法抢在内容前显示。相关代码已全部删除，不要重新引入。

---

## 6. 注意事项 / 修改守则

### 6.1 硬约束（改代码前必读）

- [ ] 预置态（`armPreset()` 到 `attemptActivation` 之间）的 DOM 里**只能有 `backdrop-filter` 层**，不得添加任何可见绘制元素。
- [ ] 不在任何覆盖层祖先（含 host）上设置 `isolation` / `contain` / `opacity`；不在 `.stage` 上设置会影响 backdrop root 的属性。
- [ ] `:host` 的 `visibility: hidden !important` 必须保留在 `all: initial !important` 之后，不要改回内联样式控制显隐。
- [ ] 需要 mask 的层必须“出生即带 mask”；不要在动画中途把无 mask 层改成有 mask 层。
- [ ] `attemptActivation()` 中任何早退分支都要 `disarmPreset()`。
- [ ] 新效果必须使用外层传入的 `eased`（0→1）并让可见变化在 `eased = 1` 时恰好结束；内部再加 easing 时映射到整个区间，不做起点/终点留白。
- [ ] `finish()` 顺序保持：`renderFrame(1)` → `hideShell()` → `resetStage()`。
- [ ] 不在 `content.js` 里主动创建计时器/定时器（由 `requestAnimationFrame` 驱动）。
- [ ] 不读取网页正文、不注入网页 DOM、不发起网络请求；主题色只取 `meta[name="theme-color"]`。

### 6.2 文档与版本一致性

- **每完成一轮修复/更新，同步升版本号**（`manifest.json` 与 `package.json` 两处）。已提交给 AMO 的版本号不可复用；当前版本为 `1.0.3`。
- 默认值改动时必须同步：`shared.js` 的 `DEFAULTS` → `options/options.html` 里 `<output>` 的静态回退文字 → `HARNESS.md` 配置表 → `README.md` 默认参数表。
- 新增或改名 UI 文案必须同步 `_locales/en/messages.json` 与 `_locales/zh_CN/messages.json`；`en` 是默认语言，也是其他语种的回退。
- Firefox 清单是唯一事实源；Chrome 清单必须由它生成，不要手改 `dist/chrome/manifest.json`。
- 打包后 zip 内条目路径必须是 `/`；扩展包只包含运行时文件，不要把 `tests/`、`store/`、`HANDOFF.md`、`*.zip` 打进去。
- 修改效果名/术语时，按第 8 节术语表统一，避免 README 与 UI 叫法不一致。

### 6.3 已修复的文档漂移（2026-12-29）

| 位置 | 处理结果 |
| --- | --- |
| `HARNESS.md` §2 | 已修正：`durationMs` → `350`，`blurPx` → `24` |
| `content.js` L440–443 | 已删除残留的 `Liquid glass` 旧注释 |
| `options/options.js` L18–21 | 已删除无引用的 `controls` 死代码数组 |
| `README.md` | 3 张截图已复制进项目 `store/`，图片路径有效 |
| `README.md` | 商店链接仍是 `<待上架>` 占位，AMO listed 上架后回填真实 URL |
| 项目目录 | 已补 `.gitignore`、`scripts/package.mjs`（`npm run package`）；本地 Git 仓库已初始化 |

### 6.4 合并多个 Firefox 体验优化的建议

- 任何需要“覆盖切换首帧”的新视觉效果，都必须复用现有 `shell / armPreset / startAnimation` 生命周期，不要另起一套覆盖层或第二个 host，否则会互相遮挡、同时触发 backdrop root 问题，并重复争抢 `visibilitychange`。
- 新的后台消息类型使用 `TABFADE_` 前缀；`settings` 新键先在 `shared.js` 增加默认值与 `normalizeSettings()` 校验，再改 UI。
- 若新增功能不需要页面覆盖层（例如其他浏览器行为优化），应放在独立脚本/模块中，不修改 `content.js` 的预置假设。
- 合并后统一做一次：默认值核对 → 中英文案核对 → README/HARNESS/HANDOFF 术语核对 → `npm test` → 双版本打包 → 至少一轮 Firefox 首帧/缩略图/残留模糊回归。

---

## 7. 验收与验证方法

- 单元测试：`npm test`（`node --test tests/*.test.cjs`），当前 8 项通过。
- Firefox 临时载入：`about:debugging#/runtime/this-firefox` → 载入 `dist/firefox/manifest.json`（或项目目录 `manifest.json`）。
- Edge/Chrome 载入：扩展页开启开发人员模式 → 加载已解压的扩展 → 选 `dist/chrome`。
- 必做回归：
  1. 慢速切标签：首帧是否直接是模糊，无清晰闪帧；
  2. 悬停标签页：缩略图是否为清晰页面（不含模糊、光带、mask 痕迹）；
  3. 三种效果各切一次：结束时无残留模糊；设同一时长（如 800ms）三者同时结束；
  4. 快速连切：开启“快速切换跳过”时页面保持清晰；
  5. 黑名单/白名单与关闭开关后：目标页无模糊残留；
  6. 144Hz 下擦除与收缩的流畅度（原型数据 138–142 fps，改动后需重测）。
- 性能模式：采样上限与模糊上限应分别作用（`performanceSampleFps`、`performanceBlurCapPx`）。

---

## 8. 术语表

| 中文 | English | 代码标识 / 位置 | 含义 |
| --- | --- | --- | --- |
| 预置 / 预置态 | armed preset | `armPreset()`、`shell` | 标签隐藏时提前显示覆盖层并设好起始模糊 |
| 解除预置 | disarm | `disarmPreset()` | 隐藏覆盖层并清理舞台 |
| 覆盖层宿主 | overlay host | `host`、`[data-tabfade]` | 挂在 `documentElement` 下的常驻 shadow host |
| 舞台 | stage | `.stage` | 覆盖层内容器 |
| 模糊层 | blur layer | `.layer` / `blurLayer` | 承载 `backdrop-filter` 的常驻层 |
| 蒙版层 / 带 mask 的层 | masked layer | `item.masked`、`OPAQUE_MASK` | 创建即带 mask、供 wipe/contract 编辑的模糊层 |
| 背景根 | backdrop root | — | 令 `backdrop-filter` 失效的合成边界 |
| 切换缩略图 | tab thumbnail | — | 悬停标签时的窗口预览，不含滤镜但会包含绘制内容 |
| 激活 | activation | `attemptActivation()` | 标签可见后尝试开始动画 |
| 快速切换 | rapid switch | `skipRapidSwitch`、`rapidThresholdMs` | 与上次激活间隔小于阈值的切换 |
| 模糊显现 | Blur Reveal | `blur` | 半径从设定值降到 0 |
| 角度擦除 | Angular Wipe | `wipe` | 用移动软边 mask 擦掉模糊 |
| 擦除角度 | wipe angle | `wipeAngleDeg` | 擦除方向角度 |
| 擦除前沿 | erase front / edge | `edge` | mask 渐变中从不透明到透明的分界位置 |
| 羽化带宽 | feather | `feather = 16` | 前沿软边宽度（占渐变线百分比） |
| 擦除光带 | light band | `.band` | 跟随前沿的主题色高光条，仅在激活后存在 |
| 光带强度 | band strength | `initialOpacity` | 40%–100%，对应光带颜色浓度 |
| 模糊收缩 | Blur Contract | `contract` | 径向 mask 把模糊核收向中心 |
| 模糊核 | blur core | `core` | 收缩效果中仍保留模糊的径向范围 |
| 主题色 | theme color | `readThemeColor()`、`themeTint()` | 取自 `meta[name="theme-color"]` |
| 缓动曲线 | easing | `easing`、`cubicBezierAt()` | 预设或自定义 cubic-bezier |
| 性能优先模式 | performance mode | `performanceMode` | 限制采样率与模糊半径上限 |
| 采样上限 | sampling cap | `normalSampleFps` / `performanceSampleFps` | 0 表示跟随显示器刷新率 |
| 模糊上限 | blur cap | `performanceBlurCapPx` | 性能模式下的最大模糊半径 |
| 站点过滤 | site filter | `mode`、`siteList` | 黑名单 / 白名单 |
| 自托管签名 | unlisted | AMO 渠道 | 只签名不上架 |
| 商店上架 | listed | AMO / Edge 商店 | 公开分发 |
| 数据收集声明 | data collection permissions | `gecko.data_collection_permissions` | AMO 强制字段，本扩展为 `none` |

---

## 9. 发布相关备忘（供协调者参考）

- 仓库地址（已定）：`https://github.com/shangmizumu`，仓库名按 `tabfade`（`PRIVACY.md` 中的 Issues 链接已按此书写，如改名需同步）。
- 许可证：MIT（`LICENSE`，署名 `TabFade contributors`）。
- Firefox 扩展 id：`tabfade@shangmizumu`（已用于 1.0.1 签名，不可更换；无需自有域名）。
- Edge 隐私政策 URL：可用 `https://github.com/shangmizumu/tabfade/blob/main/PRIVACY.md`。
- 商店截图：`store/01-blur-progression.png`（左最模糊 / 中中等 / 右清晰，三段拼接）、`02-settings-scope.png`、`03-settings-performance.png`，均为 1280×800 PNG；Edge 另需 300×300 图标（`icons/icon-300.png`）。
- 当前工作区里存在多份历史实验目录/压缩包（`tabfade-*-probe*`、`tabfade-framework-0.*` 等），不属于发布物，建仓库时不要纳入版本控制。
