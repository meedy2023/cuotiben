# 错题本 · 回归用例列表（全站统一入口）

> **强制约定**：每次修改 `index.html` 并完成发布后，必须把本次涉及的**所有问题/Bug**统一登记进本文件，并保证编号连续无缺口。
> 每次修改后按「第〇节 Bug↔用例对照索引」回查相关用例，发布前按「第六节 勾选清单」逐项确认。
> 应用为单文件 `index.html`，发布目录即 `cuotiben/`，线上地址 `https://cuotiben-62421.app.workbuddy.host/?sharecode=2HJBQTXR2B`。

---

## 〇、Bug ↔ 用例对照索引

| Bug / 问题简述 | 版本 | 对应用例 | 状态 |
|---|---|---|---|
| 首次打开白屏时间长（head 阻塞 + 空容器） | s→t | TC-01 / TC-02 / TC-03 | 已修复 |
| 冷启动仍慢白屏（服务器无 Cache-Control，每次重下 237KB） | t→u | TC-36 / TC-37 / TC-38 / TC-05 | 已修复（SW 缓存） |
| 弱网/首次/断网/主屏仍白屏（骨架 DOM 在 24KB 字节流深处 + 主 CSS render-blocking） | u→w | TC-39 / TC-40 / TC-41 | 已修复（App Shell 启动画面） |
| 长空闲已登录首次启动白屏（内联大脚本同任务执行，启动画面未获绘制帧） | w→x | TC-42 / TC-43 / TC-44 | 已修复（大脚本外置 + 双帧保底） |
| 5G 下杀进程后首次启动仍白屏（PWA 原生启动图白色 + SW 冷启动等待） | x→y | TC-45 / TC-46 | 已修复（启动图同色 + 导航预加载） |
| 外置脚本加载失败时启动画面永久停留（app.js 失败/403/挂起/顶层异常，hideBoot 只在 app.js 内） | y→z | TC-47 / TC-48 / TC-49 / TC-50 / TC-51 / TC-52 | 已修复（onerror 即时 + 全局 error + 12s 看门狗） |
| 主屏 PWA 长时间不用首次打开永久白屏进不去（iOS 清 SW 缓存+冻结，`e.preloadResponse` 无超时永久挂起，HTML 卡在 SW 门外） | z→20261204a | TC-53 / TC-54 / TC-55 / TC-56 | 已修复（导航硬超时竞速 + 内联兜底壳 + 缓存版本 v4） |
| 兜底硬超时 6s 等待过久，用户干等白屏时间长 | 20261204a→b | TC-54 | 已调优（导航竞速 6s→3s，弱网不误伤，缓存 v5） |
| **上述超时竞速仍无效**：冻结的 SW 内 `setTimeout` 也可能不触发，竞速救不了被卡在门外的 HTML | 20261204b→v6 | SW-01 / SW-02 / SW-03 / SW-04 / SW-05 / SW-06 / SW-07 | 已根治（v6 导航完全不接管，浏览器直连 HTML；关导航预加载；v=6+updateViaCache:none 强制换旧 SW；页面一次性迁移注销冻结 SW） |
| 登录成功仍提示未登录（回调缺 provider / 竞态 / 状态残留） | q（已回退） | TC-10 / TC-11 | 已回退·保留用例 |
| tab 切换白屏（目标 tab 与科目不符时全隐藏） | r（已回退） | TC-12 | 已回退·保留用例 |
| 语文数据"丢失"（删主屏图标清空 localStorage） | p（已回退） | TC-13 | 已回退·保留用例 |
| 清空全部后刷新种子复活 | l | TC-14 | 已修复 |
| 练习纸返回→再生成，返回按钮消失 | i | TC-15 | 已修复 |
| 同步状态三处不一致（顶栏/弹窗/说明页） | — | TC-16 | 已修复 |
| 退出登录后弹窗仍显示已登录 | — | TC-17 | 已修复 |
| 云同步弹窗按钮样式错乱 | — | TC-18 | 已修复 |
| 同步状态卡在"同步中" | l | TC-19 | 已修复 |
| AI 把错字本身当正确字（帆/帜） | — | TC-20 | 已修复 |
| 识别结果"解析正确但结果不对"（威/微、jié/jiē） | — | TC-21 | 已修复 |
| 漏写字被报成相邻字（"轻"漏写报成"快"） | — | TC-22 | 已修复 |
| 识别不准（幻觉字"耀"、漏"帆"） | — | TC-23 | 已修复 |
| 识别慢（单图 124s） | — | TC-24 | 已修复 |
| 横版照片识别差 | — | TC-25 | 已修复 |
| 上传照片变黑洞（除零 NaN） | — | TC-26 | 已修复 |
| 识别成功却报失败（全对空结果） | — | TC-27 | 已修复 |
| 干扰图被硬凑成错字 | — | TC-28 | 已修复 |
| 删图后编号残留（只剩 1 张显示"图2"） | — | TC-29 | 已修复 |
| 各页面批改/改级时输入框失焦内容清空 | — | TC-30 | 已修复 |
| 练习纸左侧被裁（缺 body padding） | — | TC-31 | 已修复 |
| iOS 练习纸复制/打印按钮无反应 | — | TC-32 | 已修复 |
| iOS 主屏登录键盘不弹 / 一部手机扫码 | — | TC-33 | 已修复 |
| PWA 一直打开旧版（启发式缓存） | a | TC-34 | 已修复 |
| 320px 标签 emoji 文字重叠 / 横向溢出 | — | TC-35 | 已修复 |

> 说明：标注「已回退」的功能（q/r/p）当前代码不含，但用例保留——若日后恢复英语/多科目功能，这些用例必须重新通过。

---

## 一、首屏与秒开（最高优先级 · 本次修改）

### TC-01 首屏骨架即时绘制
- **场景**：冷加载（清缓存）应用首页。
- **步骤**：① 用 Chrome DevTools Protocol 清缓存 + 禁缓存加载线上 URL；② 监听 `first-contentful-paint`；③ 轮询 `#today .skel-line` 出现时机。
- **预期**：骨架 HTML 在下载完成后立即出现；FCP 发生在真实数据渲染之前；骨架出现时间紧贴 `responseEnd`（无额外阻塞）。
- **关键指标**：head ≤ 25KB；骨架 HTML 在 `<body>` 起始附近（不晚于 25KB 字节流处）。

### TC-02 head 体积与图标延后
- **场景**：检查 HTML 结构。
- **步骤**：① 统计 `<head>` 内字节数；② 统计 `data:image/png;base64` 出现次数；③ 检查图标注入脚本位置。
- **预期**：head ≤ 25KB（当前 ~20KB）；图标 base64 只出现 1 次；注入脚本位于 `</body>` 前；favicon/apple-touch-icon/manifest 图标运行时被注入且外观正确。

### TC-03 真实内容渲染与 PWA 完整性
- **场景**：首屏加载完成后。
- **步骤**：① 确认 `#today` 出现 `.due-char` 或"今天没有到期"提示（骨架被替换）；② 确认 `window.__appReady===true`；③ 检查页签图标显示、manifest 含 name/display/start_url、可添加到主屏。
- **预期**：骨架被真实内容替换；无 JS 异常；PWA 安装三要素齐全。

### TC-04 SDK 延后执行顺序
- **场景**：脚本执行时序。
- **步骤**：按顺序执行三段脚本（业务→SDK→启动），观察 `renderToday` 时 `typeof WorkBuddyCloud`。
- **预期**：业务脚本渲染首屏时 SDK 未加载（`undefined`）也能完成；SDK 执行后 `WorkBuddyCloud` 就绪；启动脚本在 SDK 之后调用 `restoreAuth()`。
- **验证法**：mock 测试须把三段 `<script>` 拼接后一次 `vm.runInThisContext` 执行（等同浏览器多 script 共享全局）；分段执行会产生假阴性。

### TC-05 更新检测所有环境触发（u 版起，配合 SW）
- **场景**：引入 SW 后普通浏览器也会命中缓存，故所有环境都需检测版本。
- **步骤**：① 普通浏览器加载，观察是否发起带 `_cv` 的更新检测请求；② 主屏 App 加载；③ 练习纸 `?sheet` 快照页加载。
- **预期**：普通浏览器与主屏 App 均触发 `checkAppUpdate()`（带 `_cv` 参数）；`?sheet` 快照页跳过检测（避免打印时被重载打断）。
- **变更说明**：t 版为"仅主屏触发"；u 版因 SW 缓存优先会让普通浏览器停留旧版，改为所有环境检测。

### TC-36 Service Worker 注册与缓存（u 版新增 · 冷启动秒开核心）
- **场景**：首次在线访问。
- **步骤**：① CDP 加载线上 URL；② 读 `navigator.serviceWorker.getRegistrations()`；③ 读 `caches.keys()`；④ 检查缓存条目 URL 是否含 sharecode。
- **预期**：SW 注册成功，scope 为域名根 `/`；存在 `cuotiben-shell-v3` 缓存；缓存条目含 `https://<host>/?sharecode=<码>` 以及 `app.js?sharecode=<码>`、`sdk.js?sharecode=<码>`、`icons.js?sharecode=<码>`；`controller=true`；`navigationPreload.getState().enabled===true`。
- **关键**：SW 脚本 `sw.js` 需带 `?sharecode=` 才能访问（平台对无 sharecode 的静态资源返回 403），注册时从当前 URL 透传 sharecode；外置脚本同样必须带 sharecode。

### TC-37 离线/断网冷启动秒开（u 版新增）
- **场景**：模拟冷启动——SW 已缓存，清 HTTP 缓存并断网后重新导航。
- **步骤**：① 首次在线访问让 SW 装好；② `Network.clearBrowserCache` + `Network.emulateNetworkConditions({offline:true})`；③ 新标签页导航到应用；④ 轮询 `#today` 出现真实内容。
- **预期**：完全断网仍能完整加载（标题、`#today` 内容、body 齐全）；`swController=true`；今日内容就绪 < 300ms（实测在线 165ms / 离线 103ms）。
- **意义**：证明不再依赖 TTFB + 237KB 下载，冷启动从 Cache Storage 毫秒返回。

### TC-38 更新检测穿透 SW 缓存（u 版新增 · 防卡旧版）
- **场景**：SW 缓存优先时，版本更新必须能拿到线上最新 HTML。
- **步骤**：① SW 已缓存旧版；② 发起带 `_cv` 的 fetch（`cache:'no-store'`）；③ CDP 监听 `Network.responseReceived`。
- **预期**：带 `_cv` 请求 `status=200`、`fromDiskCache=false`，确属真实网络响应；版本号为线上最新；`location.replace(?_v=...)` 更新重载同样走网络并刷新缓存。
- **理由**：SW 对 `_cv`/`_v` 请求直接走网络分支，缓存仅用于普通导航；否则用户会永久卡在缓存旧版。

### TC-39 启动画面前置（w 版新增 · 弱网/首次根治）
- **场景**：SW 缓存未命中——首次访问/清缓存/无痕/主屏冷启动缓存丢失，弱网或断网。
- **步骤**：① 静态分析 HTML 字节流前 5KB；② 检查是否含启动画面 DOM 与骨架样式；③ 正常加载后 100ms 观察画面；④ 2.5s 后观察是否移除。
- **预期**：启动画面 DOM 在前 5KB（实测 ~4.2KB）即可绘制，含顶栏/副标题/页签占位/骨架卡片/提示文案；100ms 时可见"首次打开需加载应用，请稍候…"；真实内容就绪后淡出移除。
- **原理**：关键 CSS（~1.2KB）+ `document.write` 启动画面在 head 最前；主 CSS 改 `media=print` onload 切 `all`（非阻塞）。弱网只下载前几 KB 即可显示完整启动画面，不再白屏等 24KB。

### TC-40 主样式在启动画面移除后完整生效（w 版新增）
- **场景**：App Shell 改造后样式回归。
- **步骤**：加载完成后读 `fullcss.media`、顶栏 background-image、卡片 border-radius、body 背景色、`#today` 内容长度。
- **预期**：`fullcss.media==='all'`；顶栏渐变 `linear-gradient(135deg,#4f9fff,#6c63ff)`；卡片圆角 16px；body 背景 #f0f4ff；今日内容就绪（>50 字）。`media=print` onload 切换失败时有内联兜底脚本强制切回。

### TC-41 sheet 快照页与打印不被启动画面遮挡（w 版新增）
- **场景**：分享的练习纸快照（`?sheet`）+ 打印。
- **步骤**：① 加载 `?sheet=1`，检查启动画面被移除、`body.sheetmode` 存在、`.app` display=none；② `@media print` 下启动画面 `display:none`。
- **预期**：sheet 分支调用 `hideBoot()` 移除启动画面（该分支不走 `renderAll()`，曾会永久遮挡）；打印样式强制隐藏 `#bootscreen`，不污染练习纸打印。

### TC-42 外置脚本让启动画面先绘制（x 版新增 · 长空闲冷启动根治）
- **场景**：已登录用户长时间不启动应用后首次打开；或脚本编译缓存被回收、外置脚本响应慢。
- **步骤**：① CDP `Fetch.enable` 拦截 `app.js` 并延迟 1.5s；② 导航到应用首页；③ 700ms 时读取 `#bootscreen` 数量、`.hint` 文案、容器高度；④ 加载完成后再读一次。
- **预期**：脚本延迟期间 `#bootscreen` 数量=1、高度>400、提示为“首次打开需加载应用，请稍候…”；加载完成后 `#bootscreen`=0、`__appReady=true`、`#today` 有真实内容。证明外置脚本让解析器在 `<script src>` 处让出绘制机会，用户先看到启动画面而不是白屏。
- **实测**：延迟 app.js 1500ms，700ms 时启动画面完整可见；3.9s 时启动画面移除、今日内容 397 字。

### TC-43 外置资源顺序与 sharecode（x 版新增）
- **场景**：拆壳后的资源加载与版本更新。
- **步骤**：① 读取 `document.scripts` 中带 src 的资源顺序；② 检查每个 URL 是否带 `?sharecode=<码>`；③ 检查 `APP_VERSION` 只在 index.html 内联定义一次、app.js 无重复声明；④ `node --check` 检查 app.js / sdk.js / icons.js / sw.js。
- **预期**：顺序固定为 `app.js → sdk.js → icons.js`；外置资源均带 sharecode（平台 403 限制）；`APP_VERSION` 为当前发布版（现为 `20261203z`）且更新检测仍能匹配；四段 JS 语法检查全部通过。

### TC-44 已登录长空闲冷启动白屏修复（x 版新增）
- **场景**：登录态保持、模拟长时间未启动导致脚本编译缓存丢失。
- **步骤**：① 登录并写入本地错字数据；② 清空 JS code cache / 使用全新 profile；③ 冷启动应用；④ 观察首帧与最终状态；⑤ 触发版本更新后再次启动。
- **预期**：首帧可见启动画面（不是纯白）；`hideBoot()` 至少等待一个 rAF 帧且最短 100ms，确保启动画面真实绘制过；会话恢复与云同步不阻塞首屏；发现新版时先删除 `cuotiben-shell-*` 旧缓存再重载，外置资源重新拉取，不停留在旧版。

### TC-45 PWA 原生启动图与应用底色一致（y 版新增）
- **场景**：5G 网络下杀掉进程后首次从主屏图标启动。
- **步骤**：① 检查 manifest（head 内联版 + icons.js 运行时重建版）的 `background_color`；② 主屏冷启动观察 OS/浏览器原生启动图颜色。
- **预期**：两处 `background_color` 均为 `#f0f4ff`（与 `#bootscreen` 背景一致），原生启动图不再是刺眼纯白 `#ffffff`；Web 内容首帧出现时颜色连续，无白→蓝跳变。

### TC-46 Service Worker 导航预加载（y 版新增）
- **场景**：进程被杀后 Service Worker 冷启动。
- **步骤**：① 注册 SW 并等待 activate；② 读 `navigator.serviceWorker.ready` → `registration.navigationPreload.getState()`；③ 冷启动导航并观察 `fetch` 事件中 `e.preloadResponse` 是否被使用。
- **预期**：`navigationPreload.enabled===true`；导航请求在 SW 启动期间已并行发出，缓存命中时仍走缓存优先，同时用预加载响应刷新缓存；不再出现"等 SW 启动完才发导航请求"的白屏空档。

### TC-47 外置 app.js 加载失败不再永久卡启动画面（z 版新增 · 本轮核心 Bug）
- **场景**：app.js 请求失败（403 / 断网 / DNS 失败）。旧版 `hideBoot()` 只在 app.js 内，app.js 挂了就没人移除启动画面，永久停在"请稍候…"。
- **步骤**：① CDP `Fetch.fulfillRequest` 让 `app.js` 返回 403；② 导航首页；③ 600ms / 2s / 5s 读 `#bootscreen`、`#boothint`、`window.__appFailed`、是否有重试链接。
- **预期**：600ms 即显示"加载失败，请检查网络后 点此重试"，`__appFailed=true`、`#boothint a` 存在；点击重试调用 `location.reload()`。不再无限"请稍候"。
- **实测**：z 版 600ms/2s/5s 均有重试链接；修复前 y 版 500ms~12s 始终 boot=true、无重试、ready=false。
- **实现**：`__loadAsset` 生成的 `<script>` 带 `onerror="window.__assetFail(this.src)"`，`__assetFail` 仅对含 `app.js` 的 src 触发（sdk/icons 失败不影响首页，避免误报）。

### TC-48 全部外置资源 403（无 sharecode）显示重试（z 版新增）
- **场景**：用户分享的链接丢失 sharecode，平台对 `app.js`/`sdk.js`/`icons.js` 返回 403。
- **步骤**：① CDP 拦截三个外置脚本全部返回 403；② 导航首页；③ 观察启动画面。
- **预期**：由 app.js 的 onerror 触发兜底，显示重试入口，不永久"请稍候"。
- **实测**：z 版 600ms/2s 显示重试链接。

### TC-49 app.js 请求挂起（无 error 事件）由看门狗兜底（z 版新增）
- **场景**：请求既不成功也不失败（网络挂起 / 代理黑洞），浏览器不触发 onerror。
- **步骤**：① CDP `Fetch.enable` 拦截 `app.js` 后故意不 continue；② 导航；③ 1s/5s 仍"请稍候"，13s 读状态。
- **预期**：12s 看门狗 `window.__bootWatchdog` 触发 `__showBootError()`，显示重试；且因 `__appReady` 仍 false，不会被误判为成功。
- **实测**：z 版 1s/5s 正常"请稍候"，13s 显示重试链接。

### TC-50 app.js 顶层运行时异常由全局 error 兜底（z 版新增）
- **场景**：app.js 返回 200 但内容抛异常（语法错误 / 顶层 crash / 数据损坏导致 render 抛错）。
- **步骤**：① CDP 拦截 app.js 返回 200 + `throw new Error(...)` 脚本体；② 导航；③ 600ms 读状态。
- **预期**：`window.addEventListener('error')` 捕获到带 `e.message` 的 JS 异常（忽略无 message 的资源 error），立即显示重试。
- **实测**：z 版 600ms 即显示重试链接，`__appFailed=true`。
- **关键**：只认 `e.message||e.error` 的 JS 异常；图片/图标等资源 error 无 message，交给 `__assetFail` 精确判定，避免误报。

### TC-51 sdk.js / icons.js 延迟不阻塞首屏（z 版回归确认）
- **场景**：app.js 正常，sdk.js 或 icons.js 各延迟 2s。
- **步骤**：CDP 分别延迟 sdk.js / icons.js，300ms/1s/2.8s 读 `boot`/`ready`/`#today` 长度。
- **预期**：启动画面在 1s 内移除、`__appReady=true`、today 内容就绪（369 字）；sdk/icons 延迟不影响首屏（它们不参与首屏渲染）。
- **实测**：sdk 延迟与 icons 延迟均在 1s 时 boot=false、ready=true、today=369。

### TC-52 sheet 快照页与打印不受兜底影响（z 版回归确认）
- **场景**：`?sheet=1` 快照页 + 打印。
- **步骤**：① 加载 sheet 页，观察启动画面移除与 `body.sheetmode`；② 检查 `@media print` 下 `#bootscreen{display:none!important}`。
- **预期**：sheet 分支由 app.js 调 `hideBoot()` 移除启动画面（此时 app.js 正常加载，兜底不介入）；`@media print` 强制隐藏启动画面，不污染打印。全局 error 监听不因 sheet 页正常逻辑误触发。
- **实测**：sheet 页 1s 时 boot=false、sheetmode=true。

### TC-53 SW 导航缓存命中立即返回（20261204a 版新增 · 秒开不回退）
- **场景**：SW 已缓存 HTML 壳，主屏/浏览器常规冷启动。
- **步骤**：① SW activate 后导航；② 观察 `respondWith` 兑现耗时；③ 确认网络刷新在后台进行、不阻塞首帧。
- **预期**：`caches.match(shellKey())` 命中时立即返回缓存（0ms 级），网络刷新放后台；不因 `fetch`/`preloadResponse` 挂起而延迟首帧。
- **实测**：`_sw_test.mjs` 场景1——缓存命中 0ms 返回 `<title>CACHED</title>`，网络设为永久挂起也不影响。

### TC-54 SW 缓存空 + 网络/preload 全挂起 → 3s 兜底页（本 Bug 核心回归）
- **场景**：主屏 PWA 长时间不用，iOS 清空了 Cache Storage 且冻结 SW；导航请求到达 SW，但 `e.preloadResponse` 与 `fetch(req)` 均永久挂起（旧版此处 `respondWith` 永不兑现 = 永久白屏进不去）。
- **步骤**：① mock SW 运行环境，`caches.match` 返回 null，`fetch`/`preloadResponse` 为永不 settle 的 Promise；② 触发 navigate fetch 事件；③ 计时观察 `respondWith` 是否兑现。
- **预期**：3s 硬超时竞速触发，返回内联兜底页（浅蓝底 + "正在准备今日练习…" + "点此重试"，含最多 3 次自动重试），**绝不永久挂起**；页面代码从此有机会执行并自愈。3s 足够覆盖 5G/弱网（0.3Mbps 实测 1~2s）真实网络，不误伤慢网用户；不低于 2s 以免弱网被兜底页打断。
- **实测**：`sw_nav_test.mjs` 场景2——约 3001ms 准时返回兜底页，含兜底文案=true。

### TC-55 SW 网络失败/成功路径正确兜底（20261204a 版新增）
- **场景**：缓存为空时网络请求失败或成功。
- **步骤**：① mock `fetch` 抛错（离线）、无 preload；② mock `fetch` 正常返回真实 HTML。
- **预期**：失败→立即返回内联兜底页（不等满 3s）；成功→返回真实 HTML。两条路径都在有限时间内兑现。
- **实测**：`sw_nav_test.mjs` 场景3 失败 0ms 兜底、场景4 成功返回 `<title>LIVE</title>`。

### TC-56 版本更新清旧缓存 + CACHE 版本递增（20261204a 版新增）
- **场景**：已装旧版用户端存在损坏/过期的 `cuotiben-shell-*` 缓存。
- **步骤**：① 检查 `index.html` 的 `APP_VERSION` 已升到 `20261204a`、`sw.js` 的 `CACHE` 为 `cuotiben-shell-v4`；② 触发 `checkAppUpdate()`；③ 观察旧缓存被删 + 重载带 `_v` 参数。
- **预期**：更新检测匹配到新版版本号 → 删除所有 `cuotiben-shell-*` 旧缓存 → 带 `_v` 重载拿新版；SW activate 也清理非 v4 的旧缓存并 `skipWaiting`+`clients.claim` 立即接管。已装用户 1~2 次打开内自愈。
- **关键**：`APP_VERSION`（index.html 内联）与 `CACHE`（sw.js）必须同时递增，只改其一会导致旧缓存不清或版本检测失效。

### SW-01 导航请求完全不接管（v6 根治核心 · 2026-12-17）
- **场景**：iOS 长时间不用清缓存+冻结 SW，主屏冷启动；旧版靠 SW 的 `respondWith` 交付 HTML，冻结后永不兑现 → 白屏。
- **关键认知**：冻结的 SW 里 `setTimeout` 也可能不触发，TC-54 的"超时竞速"救不了被卡在门外的 HTML。唯一根治 = 导航根本不经过 SW。
- **步骤**：① 沙箱运行真实 `sw.js`；② 触发 navigate fetch 事件；③ 观察 `respondWith` 是否被调用。
- **预期**：navigate 事件 `respondWith` 调用次数 = 0，浏览器直接联网取 HTML；HTML 自带内联 critical CSS + 启动画面，到达即绘制。缓存命中/落空两种状态都不接管。
- **实测**：`sw_nav_test.mjs` 场景1/2——respondWith=0。

### SW-02 源码彻底移除 e.preloadResponse / networkSource（2026-12-17）
- **场景**：`e.preloadResponse` 正是 iOS 冷启动永久挂起的元凶；旧 `networkSource = e.preloadResponse ? ... : fetch(req)` 无超时。
- **预期**：v6 `sw.js` 代码区（去注释）不含 `preloadResponse`、`networkSource`；activate 主动 `navigationPreload.disable()`。
- **实测**：`sw_nav_test.mjs` 场景4/5/6 全绿。

### SW-03 静态资源硬超时不挂起（2026-12-17）
- **场景**：缓存空 + `fetch(app.js)` 永久挂起。
- **预期**：3.5s 硬超时内兑现空响应，`respondWith` 必兑现，不永久挂起。
- **实测**：`sw_nav_test.mjs` 场景3 全绿。

### SW-04 v=6 + updateViaCache:none 强制替换冻结旧 SW（2026-12-17）
- **场景**：设备上遗留冻结的旧 SW（v5/v4），即使服务器更新 sw.js 内容，浏览器因脚本 URL 不变 + HTTP 缓存不会替换。
- **预期**：注册 URL 带 `?v=6` 且 `updateViaCache:'none'`，并 `reg.update()` 主动检查；脚本 URL 变化迫使浏览器丢弃旧 SW、安装 v6。
- **实测**：`sw_nav_test.mjs` 场景7/8 全绿。

### SW-05 页面一次性迁移注销所有遗留 SW（2026-12-17）
- **场景**：热启动能进页面时（SW 还热），借机永久清除冻结隐患。
- **预期**：`<head>` 迁移脚本用 `sessionStorage` 标记防循环；一旦控制者是旧 SW，注销所有注册 + 清空 Cache Storage + 重载一次；之后冷启动不再经过 SW。
- **实测**：`sw_nav_test.mjs` 场景9 全绿；浏览器实测 `migrated=1` 且新注册脚本含 v=6。

### SW-06 缓存版本 v6 清理旧缓存（2026-12-17）
- **预期**：`CACHE='cuotiben-shell-v6'`，activate 删除所有 `cuotiben-shell-*` 非 v6 缓存并 `clients.claim()`。
- **实测**：`sw_nav_test.mjs` 场景10 全绿。

### SW-07 浏览器实测：迁移后正常加载 + 新 SW 注册（2026-12-17）
- **步骤**：无头浏览器全新 profile 访问正式域名，等待 7s，读 title/body/regs/migrated。
- **预期**：body 非空、`migrated=1`、存在脚本含 `v=6` 的 SW 注册、无重载死循环。
- **实测**：见发布记录。

---

## 二、数据与存储

### TC-06 清空后不复活种子
- 清空全部错字 → 刷新 → 应仍为空（不出现 seed 的 5 个字）。依赖 `load()` 用 localStorage 键是否存在区分"未初始化/已清空"。

### TC-07 导入备份兼容与去重
- 导入 v1 纯数组 / v2 / v3 备份均能正确加载；恶意 id 被过滤；字段缺失自动补齐；汉字去重正常。

### TC-08 云同步合并
- 逐字合并、墓碑删除、hist 按日期去重不丢打卡；较新 `updated_ms` 胜出；登录态与顶栏状态一致。

### TC-09 语文数据恢复（已回退功能）
- 一键恢复链接 `?restore=` 能按 uid 合并、保留较新记录、执行后清 URL 参数。（当前版本不含，恢复该功能后必测）

---

## 三、登录与同步（含已回退用例）

### TC-10 登录后状态一致（已回退 q）
- 微信扫码/回调登录后顶栏显示"已同步"，非"未登录"；无 provider 参数回调也能消费 code；旧 getSession 结果不覆盖新登录态。

### TC-11 会话恢复竞态 / 状态纠正（已回退 q）
- 会话有效但状态残留 off 时强制纠正；顶栏/弹窗/说明页三处统一刷新。

### TC-12 tab 切换不白屏（已回退 r）
- 穷举所有 科目×tab 组合；交叉场景（英语科目激活 today、语文科目激活 en_gk）均有可见内容。

### TC-13 iOS 主屏登录（已修复）
- iOS 主屏只显示扫码入口；普通浏览器保留手机号+扫码；一部手机用微信内手机号验证码登录。

### TC-14 主屏 App 自动更新（已修复）
- 部署新版本递增 `APP_VERSION` 后，主屏 App 能检测到并自动重载到新版。

### TC-15 同步状态展示统一（已修复）
- off/syncing/done/error 四态下顶栏、弹窗状态条、说明页文案一致；"用云端覆盖"有橙色警示。

### TC-16 退出登录弹窗关闭（已修复）
- 退出登录后弹窗切回未登录态并关闭，无"已登录"残留。

### TC-17 云同步弹窗按钮样式（已修复）
- 4 个按钮样式一致、对齐，无黑边/灰底/紫字混搭。

---

## 四、拍照识错与练习纸

### TC-18 AI 结果字正确（已修复）
- 解释说"应为帆"时 char=帆（不是"帜"）；char 必须能在 word 中找到；拼音同步校正。

### TC-19 解析正确结果正确（已修复）
- 位置锚点+词语锚点+拼音表三重校验；威≠微、帆≠船、街读 jiē 不读 jié；核对页显示"已校正"提示。

### TC-20 漏写/幻觉/干扰图（已修复）
- 漏写字不被报成相邻字；不报拼音词语外的字；风景/印刷图输出空且不计入失败。

### TC-21 识别速度（已修复）
- 单图不出现 124s 卡顿；超时用 AbortController 真正取消；仅解析失败重试一次；云服务 stream:true。

### TC-22 横版识别 / 黑洞图（已修复）
- 横版照片切片识别；n=1 时无除零 NaN、画布不变黑；HEIC/超大图解码失败有提示。

### TC-23 识别成功/失败判断（已修复）
- 全对空结果也判为成功；仅全部片真失败才报错；来源编号用当前显示编号。

### TC-24 删图编号 / 多图分组（已修复）
- 删图后编号重排（图1..图N）；同源切片标"图1·1/图1·2"；单片失败不中断。

### TC-25 批改不失焦（已修复）
- markResult/delChar/setLevel 只刷新数据区不重建输入表单；仅 addChar 提交后清空表单。

### TC-26 练习纸生成/返回/分享（已修复）
- 生成→返回→再生成，返回按钮仍在；iOS 复制/打印按钮有兜底（系统分享/clipboard/浮层）；左侧不被裁。

---

## 五、适配与兼容

### TC-27 多机型无横向溢出（已修复）
- 320/360/390/430 手机 + Pad 竖横屏，各页面 `scrollWidth<=clientWidth`；管理页表格横向滚动。

### TC-28 小屏标签不重叠（已修复）
- 320px 下 tab 图标与文字分 span 不重叠。

---

## 六、发布前勾选清单

每次发布前逐项确认（打勾）：
- [ ] `APP_VERSION` 已递增（**强制**，否则主屏 App 不更新）
- [ ] `node --check` 全部内联 `<script>` 通过
- [ ] 本次涉及的 Bug 均有对应回归用例，编号连续无缺口
- [ ] 第〇节对照索引已更新本次修改
- [ ] 首屏类改动：关键 CSS 内联在最前、启动画面 DOM 在前 5KB、主 CSS `media=print` onload 切回、FCP 实测无回退
- [ ] 外置脚本改动：`app.js` / `sdk.js` / `icons.js` 均 `node --check` 通过；sharecode 透传正确；hideBoot 双帧保底（TC-42 / TC-43 / TC-44）
- [ ] 若改动 `sw.js`：**v6 起导航请求一律不接管（`respondWith` 0 次，SW-01），源码代码区无 `e.preloadResponse`/`networkSource`（SW-02），activate 关闭 navigationPreload；静态资源必须带硬超时（SW-03）**；CACHE 递增、预缓存外置资源、验证更新穿透（TC-38）；`node sw_nav_test.mjs` 10 场景全绿
- [ ] 若改 SW 版本：注册 URL 带 `?v=N` + `updateViaCache:'none'` + `reg.update()`（SW-04）；页面 `<head>` 一次性迁移脚本注销旧 SW+清缓存+重载、sessionStorage 防循环（SW-05）；浏览器实测迁移后正常加载且新 SW 含 v=N（SW-07）
- [ ] 若改版本号：`APP_VERSION`（index.html）与 `CACHE`（sw.js）必须同时递增，否则旧缓存不清/版本检测失效（TC-56）
- [ ] 若改动 PWA 外观：manifest 两处 `background_color` 与启动画面同色（TC-45）
- [ ] 启动兜底：外置 `<script>` 带 `onerror`、`window.__assetFail`/全局 `error`/`__bootWatchdog` 三道兜底齐全，失败时显示重试而非永久"请稍候"（TC-47~TC-50）
- [ ] 同步 `错题本MVP.html` 副本及同级 `app.js` / `sdk.js` / `icons.js` / `sw.js`
- [ ] `git commit` + `git push origin main`
- [ ] `workbuddy_sites_deploy` 更新线上
- [ ] curl 验证线上版本号与新标记
- [ ] 追加工作日志 `.workbuddy/memory/YYYY-MM-DD.md`

---

## 七、变更记录

| 日期 | 版本 | 变更 | 对应用例 |
|---|---|---|---|
| 2026-12-17 | v6 | **白屏彻底根治**：v5 超时竞速仍无效后定位到"冻结 SW 内 setTimeout 也可能不触发"。v6 改为导航请求完全不接管（respondWith 调用 0 次），浏览器直连 HTML，SW 物理上无法卡门；activate 关闭 navigationPreload 并从源码移除 `e.preloadResponse`/`networkSource`；注册 URL 加 `?v=6` + `updateViaCache:'none'` + `reg.update()` 强制替换冻结旧 SW；页面 `<head>` 加一次性迁移脚本（注销所有 SW+清缓存+重载一次，sessionStorage 防循环）；CACHE→v6；静态资源超时 8s→3.5s | SW-01 / SW-02 / SW-03 / SW-04 / SW-05 / SW-06 / SW-07 |
| 2026-12-17 | 20261204b | 导航兜底硬超时 6s→3s（覆盖真实弱网 1~2s、不误伤；卡死时 3s 出兜底页），CACHE→v5，APP_VERSION→20261204b，测试脚本预算与断言同步 | TC-54 |
| 2026-12-17 | 20261204a | 主屏 PWA 长时间不用首次打开永久白屏根治：SW 导航分支加硬超时竞速（缓存 1.5s / 网络+preload 6s / 资源 8s）+ 内联浅蓝兜底启动页（带≤3次自动重试）；任何路径都不再永久挂起 HTML；CACHE→v4，APP_VERSION→20261204a 触发已装用户清旧缓存自愈 | TC-53 / TC-54 / TC-55 / TC-56 |
| 2026-12-17 | 20261203z | 全面白屏卡点审计：修复外置脚本加载失败时启动画面永久停留——HTML 壳内置三道兜底（script `onerror`→`__assetFail`、全局 `error` 监听 JS 顶层异常、12s `__bootWatchdog` 看门狗），失败时显示"加载失败·点此重试"而非无限"请稍候" | TC-47 / TC-48 / TC-49 / TC-50 / TC-51 / TC-52 |
| 2026-12-17 | 20261203y | 5G 杀进程首启白屏：manifest `background_color` 由白改启动画面同色 `#f0f4ff`；SW v3 开启 navigationPreload 并用 `e.preloadResponse` 并行发导航请求 | TC-45 / TC-46 |
| 2026-12-16 | 20261203x | 长空闲已登录首次启动白屏根治：业务脚本/云SDK/图标外置为 app.js/sdk.js/icons.js，让解析器先绘制启动画面；hideBoot 双 rAF + 最短 100ms 保底；SW v2 预缓存外置资源，更新时先清旧缓存 | TC-42 / TC-43 / TC-44 |
| 2026-12-16 | 20261203w | 弱网/首次/断网白屏根治：App Shell 启动画面前置到字节流前 4KB（关键CSS内联+主CSS非阻塞+document.write启动画面），内容就绪后淡出移除；修复 sheet 快照页/打印遮挡 | TC-39 / TC-40 / TC-41 |
| 2026-12-16 | 20261203u | 冷启动秒开根治：新增 Service Worker 预缓存整个应用，导航缓存优先；更新检测/版本重载走网络穿透缓存；版本检测放开到所有环境 | TC-36 / TC-37 / TC-38 / TC-05 |
| 2026-12-09 | 20261203t | 首屏秒开进阶：图标 base64 三合一延后注入，head 90KB→20KB，文件 -48KB，FCP 436ms→244~272ms | TC-01~05 |
| 2026-12-04 | 20261203s | 首屏秒开：静态骨架 + SDK 延后 + 更新检测仅主屏 | TC-01 / TC-04 / TC-05 |
| 2026-12-03 | 20261203l | 全量审计 8 项低风险修复 | TC-06 / TC-16 / TC-19 等 |
