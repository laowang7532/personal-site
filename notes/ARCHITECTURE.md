# 架构说明

> 状态：v2 已落地（批次 0–4）；主题切换核心已落地（2026-11-18）。线上仍由 WorkBuddy 定时任务发布。

## 1. 为什么是 MPA

线上 Caddy 的配置不可修改，不能依赖 `try_files` 回退，也不能使用 history 路由。因此每篇文章必须在构建期输出真实的
`posts/<slug>.html`，URL 与 v1 完全一致。Vite 多入口天然满足这一点，且不需要引入 SSR / SSG 框架。

代价是每次跳转整页刷新，用 **Cross-Document View Transitions** 补观感：

```css
@view-transition {
  navigation: auto;
}
```

Chromium / Safari 生效，Firefox 自动降级为普通跳转。

## 2. 目录职责

| 路径                         | 职责                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------- |
| `index.html`、`posts/*.html` | 极薄入口壳，只负责挂载与 SEO 元信息；`posts/*.html` 由 `scripts/gen-entries.mjs` 依据 md 生成 |
| `src/entries/`               | 入口脚本，读取入口壳上的 `data-page` / `data-slug` 并挂载对应页面                             |
| `src/pages/`                 | 页面级组件：`HomePage.vue`、`PostPage.vue`                                                    |
| `src/components/`            | 可复用组件：翻页导轨、加载动画、纹络、光标、贴纸、主题切换、各内容区块、文章目录              |
| `src/composables/`           | 有状态、有副作用的逻辑：翻页、加载、纹络、贴纸、滚动入场、时钟、主题                          |
| `src/content/posts/`         | 文章正文 + frontmatter，唯一内容源                                                            |
| `src/content/profile.json`   | 个人资料、封面、联系与页脚文案，唯一资料源                                                    |
| `src/content/photos.json`    | 照片墙槽位与照片库索引                                                                        |
| `src/assets/`                | 贴纸与加载海报等本地静态素材                                                                  |
| `src/styles/`                | UnoCSS 难以覆盖的全局样式：reset、grain、keyframes、文章正文排版、主题覆盖                    |
| `src/utils/content.ts`       | 构建期读取 md，产出文章列表与详情                                                             |
| `src/utils/profile.ts`       | 资料 JSON 导出、`**强调**` 与换行渲染                                                         |
| `vite/content.ts`            | Markdown 构建插件：gray-matter + markdown-it + 自定义规则                                     |
| `vite/legacy-redirect.ts`    | 原样输出 `docs/web-101.html`，避免 Vite 改写旧链接页                                          |
| `vite/profile-html.ts`       | 把 `profile.json` 的标题与描述注入首页入口壳                                                  |
| `vite/theme-boot.ts`         | 向所有 HTML 入口注入首屏主题启动脚本与首屏底色，避免主题闪烁                                  |
| `vite/studio.ts`             | 仅 dev 生效的内容工作台：本地 API、原子写入、照片落盘                                         |
| `vite/studio/`               | 工作台前端（HTML / CSS / 原生 JS），不进入生产构建                                            |
| `scripts/`                   | 构建期工具：生成入口、新建文章、发布、截图                                                    |
| `public/`                    | 原样复制到 dist 的静态资源（照片）                                                            |
| `notes/`                     | 内部文档、站内编辑规划与基线截图，不进入构建产物                                              |

## 3. 数据流

```
src/content/posts/*.md
        │  (构建期：gray-matter 解析 frontmatter，markdown-it 渲染正文)
        ▼
vite/content.ts ──► ?markdown 模块 ──► src/utils/content.ts
                                              │
                    ┌─────────────────────────┴─────────────────────────┐
                    ▼                                                   ▼
               HomePage.vue                                        PostPage.vue
                    │                                                   │
                    └──────────────► dist/index.html / posts/*.html ◄────┘

scripts/gen-entries.mjs ──► posts/<slug>.html 入口壳（构建前自动执行）

src/content/profile.json ──► src/utils/profile.ts ──► Hero / About / Contact / Footer
                                   │
src/content/photos.json ───────────┴──► PhotoWall.vue（t1–t8，空槽位用渐变占位）
```

Markdown 解析发生在构建期，markdown-it 不进入客户端 bundle；首屏只包含 Vue 运行时与渲染后的正文。
资料与照片 JSON 直接编进 bundle，体积极小，但改完需要 Vite 热更新或重新构建。

## 4. 样式与 design tokens

- `uno.config.ts` 是**唯一**的配色、字体、缓动、断点来源；深、浅两套调色板都由它定义，
  构建时输出为 CSS 变量（`--ink-rgb`、`--orange-rgb`、`--line-table` 等）。Uno 颜色写成
  `rgb(var(--x-rgb) / <alpha-value>)`，所以 `text-ink/60` 这类透明度工具类在两套主题下都成立。
- 常规布局、间距、响应式用 UnoCSS 原子类；以下内容放在 `src/styles/`：
  - `base.css`：reset、border preflight、grain、`.reveal`、View Transitions、reduced-motion；
  - `theme.css`：只放无法用变量表达的主题差异（混合模式、顶栏渐隐、文章页按钮定位）；
  - `home.css`：翻页层叠与 3D 动画、翻页导轨、加载动画、首页区块、marquee、照片墙、贴纸、光标、响应式；
  - `article.css`：v1 `post.css` 的等价迁移，作用域限定在 `.post-wrap` / `.post-body` / `.article-content`。
- 正文排版（表格、引用、代码、`.note`、`.steps`、`.chain`）属于 `v-html` 内容，只能靠全局
  CSS 选择器，因此不拆成 Uno 原子类。
- 命名为 `text-xs` 一类会附带默认行高的 Uno 工具类不要用在需要精确复刻 v1 的位置，
  统一用 `text-[12px]` 这类任意值，避免 1px 基线漂移。

## 5. 文章渲染与目录

- `src/content/posts/*.md` 的 frontmatter 决定列表展示、排序、是否产出页面：
  `draft: true` 的条目只出现在首页列表，不生成入口；`order` 升序，草稿永远排最后。
- `vite/content.ts` 在构建期把 md 转成 `Post` 对象，通过 `?markdown` 查询串交给
  `import.meta.glob(..., { eager: true })`，因此运行时没有 Markdown 解析器。
- 标题锚点使用 `## 标题 {#id}`；`heading_anchors` 规则剥掉 `{#id}`，写入 `id`，并把
  二级标题收集为 `headings`。只有 frontmatter `toc: true` 且存在 headings 时才渲染目录。
- `cjk_strong` 规则修复 CommonMark 的中文加粗边界问题：当闭合 `**` 前是中文标点、后是
  中文字符时，CommonMark 不识别为强调，页面会漏出字面量星号；该规则只处理文本 token，
  不碰代码块。
- 旧链接 `docs/web-101.html` 含 canonical、meta refresh 与兜底 `<a>`；它作为静态文件
  由 `legacyRedirectPlugin` 在 `generateBundle` 阶段原样写入，避免被 Vite 当成入口改写。

## 6. 组件与动效边界

| 动效            | 出现位置     | 实现                                                                                                        |
| --------------- | ------------ | ----------------------------------------------------------------------------------------------------------- |
| 首次彩蛋 / 翻页 | 首页首次进入 | `usePageLoader` + `PosterScene`：随机海报卡片 → 小王同学 → 首页；会话内只播放一次                           |
| 首页书页翻动    | 首页         | `useDeck` + `.deck-page`：五页叠放，绕左缘 `rotateY(-112deg)`；前进时当前页翻出，后退时上一页翻回盖住当前页 |
| 渐变纹络        | 首页         | `useVeins` + canvas，曲线算法与 v1 一致；reduced-motion 画静态帧                                            |
| 自定义光标      | 首页桌面端   | `CursorDot.vue`；橙色小点，悬停标题 / 链接 / 按钮时放大成实心反色圆；触屏不启用；小圆按钮上不放大           |
| 封面地球        | 首页封面右侧 | `GlobeCanvas`：WebGL1 着色器 + 2048 Blue Marble 贴图；可拖动、1×–6× 自由缩放、分级国名 / 省界省名 / 城市名、旅行飞行线、IP 定位高亮；弱机自动切 Canvas 2D 线框；<1024px 隐藏 |
| 可拖拽贴纸      | 首页         | `useStickers`，5 枚小贴纸 + 3 张随机兔子（刷新 / 开关重抽，9 选 3 不重复）                                  |
| 贴纸大图预览    | 首页贴纸     | 兔子右上角放大镜按钮；悬停 / 聚焦弹出发光卡，指针 3D 起伏，翻面看日期与逐字写出的小记                       |
| 贴纸开关        | 首页顶栏     | W/H 左侧的 autumn 兔子卡片；状态在 `useStickers`，`localStorage` 记忆；关闭时收贴纸并关预览                 |
| 翻页导轨        | 首页右侧     | `DeckRail`：竖排「翻页」，当前页橙色长线；点击跳到对应页                                                    |
| 顶栏导航        | 首页顶栏     | 封面隐藏，翻到内页后淡入并高亮当前页；保留 logo、贴纸开关与时钟                                             |
| 首屏跑马灯      | 首页首屏底部 | 6 组重复内容 + 1/6 位移，无缝循环；标签与组数见 `MarqueeBand.vue`                                           |
| 滚动入场        | 首页         | `useReveal`，IntersectionObserver，阈值与延迟与 v1 一致                                                     |

首页区块组件只负责结构与 Uno 类，不直接操作 DOM；动效统一由 `composables/` 管理，
方便在文章页复用时不带首页副作用。

### 6.1 首页翻页层

- 五个 `section.deck-page` 同时挂载在 `main.deck` 内，`useDeck` 的 `activeIndex`
  决定 `is-active` / `is-before` / `is-after`。离开页固定 `rotateY(-112deg)`，
  `transform-origin: left center`，父层 `perspective: 3000px`。
- 翻页时只有 `flipFrom`（前进）或 `flipTo`（后退）拿到最高 z-index，进入页留在下层，
  纸面阴影 `::after` 随翻动加深；跨页跳转时 `is-skip` 让中间页直接落到终态。
- 两个方向动作不同：前进时当前页 `is-flip-out` 从 0° 翻到 -112°；后退时上一页
  `is-flip-in` 从 -112° 翻回 0°，盖在当前页上方，当前页 `is-flip-under` 同时压暗。
  翻回来的页落定后带 `is-back-landed`，不再叠加内容上浮。
- 每页 `.deck-scroll` 独立纵向滚动，切页后回到顶部；`body.deck-mode` 锁住文档滚动，
  离开首页时释放。文章页仍是普通文档滚动。
- hash 是唯一外部状态：`#top` / `#about` / `#photos` / `#writing` / `#contact`。
  文档内 `a[href^="#"]` 由 `useDeck` 拦截并 `pushState`，`popstate` 恢复页面；
  `←` / `→`、滚轮与单指横滑分别映射上一页 / 下一页。
- 滚轮先交给当前页的 `.deck-scroll`；内容还能滚时原生滚动，到达上下边界后累计
  `deltaY`（可滚动页 70、整页适配页 24）再翻页。翻页动画和随后的惯性滚动用时间戳
  锁住，避免一次滑动连翻多页。
- 非活动页设置 `inert` 与 `aria-hidden`；右侧 `DeckRail` 和一条 `aria-live` 文案
  负责导航与反馈。翻页动画在 `prefers-reduced-motion` 下直接切换。

### 6.2 贴纸与加载彩蛋

贴纸在窄屏（≤640px）隐藏火花、星星与第三只兔子，保留两只兔子、爱心、音符和花；
≤900px 时小贴纸缩到 36px 并收进右侧留白，兔子贴纸缩到 `--sticker-size × 0.8`，
避免压住正文或被翻页导轨挡住。兔子池共 9 张素材：最早一张是透明底剪纸，后 8 张保留
原画纸色并做圆角裁切；每次刷新和每次开关从池中不重复随机抽 3 张，不再有跟随鼠标的
兔子。每张兔子右上角有放大镜按钮，悬停 / 聚焦弹出发光预览卡：深色卡面随指针做左右 /
上下的 3D 起伏，背后是缓慢旋转的橙色光晕；点「翻面」或图片翻到背面，显示这张图的绘制
日期（`rabbitPool[].date`，未填时显示「日期待补充」）和一段随手记
（`rabbitPool[].desc`）。小记逐字写出，标点后停一拍、字间带轻微随机间隔；透明占位的
全量文字撑住高度，打字层绝对定位叠在上面，逐字显示时卡片不跳。预览卡在浅色主题下仍是
深色卡面，卡内文字固定使用深色主题的浅色令牌。触屏点击打开、点遮罩或按 Esc 关闭；
预览打开期间捕获左右方向键，避免误翻后面的页面。所有兔子都是内嵌 WebP 的 SVG 封装，
不是矢量描摹。

加载彩蛋由 `PosterScene.vue` 渲染随机电影海报卡片：背景是同一张海报的高斯模糊环境光，
卡片带入场、轻浮动、扫光和底部进度线。`PageLoader.vue` 在新会话从
`src/assets/loader/poster-*.jpg` 随机选一张，并用 `localStorage` 避开上一次播放的那张；
卡片宽度取 `min(78vw, 46vh, 420px)`，手机与桌面都保持海报完整比例，不裁切文字。
海报素材由站点作者提供，版权归原片方。

### 6.3 封面地球

`GlobeCanvas.vue` 渲染封面右侧的写实地球：WebGL1 全屏三角形 + 片元着色器在单位球上
做光线求交，不引入 three.js 或任何三维库。

- **贴图**：NASA Blue Marble 风格的等距圆柱地球图（three.js 示例中的
  `earth_atmos_2048.jpg`，public domain），压成 2048×1024 WebP
  （`src/assets/earth/earth.webp`，约 171 KB）。挂载后延迟 600–1500ms、且视口 ≥1024px
  才按需加载，并用约 0.5s 从深蓝占位色淡入。纹理使用 `LINEAR` 过滤、不生成 mipmap：
  球面 uv 在 ±180° 接缝处导数不连续，mipmap 会自动选到最高层，在太平洋上留下一条
  平均色的接缝亮线；2048 贴图直接线性过滤在 1×–6× 下都够用。
- **球面**：经纬映射、yaw / pitch 旋转、昼夜漫反射、海面高光、大气边缘与球外辉光都在
  片元着色器里完成；token 有 `uYaw` / `uPitch` / `uPulse` / `uMarker` / `uMarkerScale` /
  `uMapReady`，没有每帧上传的顶点或纹理数据。`uMarkerScale = 1 / 舞台缩放`，让高亮核心
  和呼吸环在放大后保持同样的屏幕尺寸，不会变成一个大光环。
- **屏幕空间矢量层**：`src/utils/globeOverlay.ts` 画在一张铺满 `100vw × 100vh` 的
  Canvas 2D 上，用舞台当前的 `getBoundingClientRect()` 求球心与半径，所有经纬点
  实时旋转、投影，背面按 `z > 0.02` 剔除。画布按 DPR 放大（上限 4096×4096），
  线宽 / 字号乘 DPR、不乘舞台缩放，所以任何缩放下文字和线条都保持 CSS 像素的锐度；
  投影坐标也要从 CSS px 换算到 backing px（`element.width / clientWidth`），否则视网膜屏
  会画到左上角一半的位置。
  - 世界国界：Natural Earth 110m，抽稀后 273 个环、约 6.1k 点（`world-borders.json`，75 KB）。
  - 中国省界：DataV.GeoAtlas 省级边界，34 个省级区域、201 个环、约 6.2k 点
    （`china-provinces.json`，81 KB）。
  - 中国国界：`chinaBorder.ts` 中保留的全国边界（大陆、海南、台湾主岛、南海诸岛界线，
    826 个点），橙色双描边压在最上层。
  - 标注：`world-labels.json`（177 条，ISO 码运行时用 `Intl.DisplayNames('zh-CN')` 取短名，
    台湾不重复画国名）、`china-provinces.json` 的省中心、`china-cities.json`
    （354 座城市，`rank 0` 为省会 / 主要城市）。分级阈值：国名 1× 起、省界 1.35× 起、
    省名 1.55× 起、省会 3.7× 起、其余城市 4.7× 起，国名在 2.9×–4.4× 之间淡出。
    每个标签先按优先级排序（旅行点 > 省会 > 省名 > 普通城市 > 国名），再做屏幕矩形碰撞，
    放不下的直接跳过；带深色描边保证压在陆地 / 海洋上都可读。
- **旅行飞行线**：`src/content/travel.json` 保存家乡、常驻地与去过的城市。模块加载时把每段
  路线预计算成球面大圆采样点（slerp），绘制时按 `1 + lift · sin(πt)` 在视图空间抬升，
  投影成向外鼓起的弧线；宽而淡的光晕 + 流动虚线 + 一小段由暗到亮的彗星拖尾，彗星每 3.4s
  循环一次，各路线用相位错开。旅行点用固定屏幕尺寸的橙色圆点和深色胶囊标签
  （青岛 · 常驻 / 诸城 · 家乡 / 泰安 / 深圳 / 黄岛），碰撞优先级最高。
  `prefers-reduced-motion` 下不跑彗星和虚线流动，只保留静态弧线与圆点。
- **数据体积**：四份 geo JSON 与旅行线一起打进异步 `globeOverlay` chunk
  （约 219 KB raw / 74 KB gzip），首屏不需要；`travel.json` 只有几百字节。
- **交互**：指针按住拖动旋转（松手带惯性）。在地球上滚轮 / 触控板捏合 / 双指捏合时，
  `@wheel` 处理器 `preventDefault + stopPropagation`，只在「全景」与「固定放大态」之间切换，
  与指针位置无关：放大时球体左缘停在视口 1/3、占页面右侧约 2/3，倍率固定 6×，镜头按
  可见区中心做 yaw 补偿，缩放前的视点原地放大；向下滚 / 再捏合回到全景。按钮 / 双击
  进入同一布局，按钮会按球面投影反解 yaw + pitch，把高亮标记送到可见区中心；`Esc` 或
  「回到全景」退出，放大期间没拖动过时还原进入前的镜头角度。舞台的 `zoomLevel` +
  `panX / panY` 与镜头补间一样由 rAF 逐帧推进（ease-out-cubic，900ms），和屏幕空间矢量层
  在同一帧计算，避免 CSS 合成器动画与主线程绘制差一两帧造成边界追不上球体；进入放大态时
  同步把 `renderScale` 提到 `min(2.5, zoom)`（上限 2048）重分配缓冲，退出后延迟降回 1。
  hero 文案淡到 25%、跑马灯 30%、贴纸 12%。`useDeck` 的 wheel 监听在 document 上，
  地球内的事件被 `stopPropagation` 截住，所以在地球上滚轮不会翻页；在地球外仍然正常翻页。
  `touch-action: none` 与手势排除表保证横滑不会翻页；离开封面页自动退出聚焦。
- **高亮**：默认北京；页面空闲后向 `get.geojs.io` 请求一次 IP 粗略定位
  （`credentials: omit`、`referrerPolicy: no-referrer`，4s 超时，尊重 DNT / GPC，
  <1024px 或离线时跳过），失败保持北京。标记是橙色实心点 + 呼吸扩散环，说明文字显示
  「你在这里 · 国家」，按钮同步变成「放大到我这里」。
- **性能与兜底**：30fps（拖动 / 缩放 / 聚焦动画时 60fps）、画布 DPR 上限 2；只有「封面页激活 +
  画布在视口内 + 标签页前台 + 渲染器可用」时才启动 `requestAnimationFrame`，任一条件不满足
  立即停帧；`prefers-reduced-motion` 下只画静态帧（缩放直接到位），拖动、滚轮和定位仍可用；
  上下文丢失 2.5s 未恢复时自动降级。WebGL 创建失败、`WEBGL_debug_renderer_info` 报告
  SwiftShader / llvmpipe、`hardwareConcurrency` / `deviceMemory` ≤ 2，或空闲时用
  `gl.finish()` 实测帧耗时中位数 > 16ms（4 帧取中位数，等 4.4s 加载彩蛋结束后再测），
  都会动态 `import()` `src/utils/liteGlobe.ts`（Canvas 2D 经纬线框 + 光晕 + 同款标记，
  gzip 约 1.2 KB，不进入首屏包），交互、矢量层与缩放逻辑完全复用；线框版的经纬线和标记
  也按 `1 / zoom` 保持屏幕尺寸。`?globe=lite` / `?globe=webgl` 可强制指定，便于对比与排查。
  两者都不可用时显示 CSS 球体。
- **布局**：绝对定位在封面右侧并垂直居中，`width: clamp(320px, min(40vw, 65vh), 560px)`；
  不参与 hero 文本的宽度计算，所以放大 / 左移不会挤动标题。≤1023px 隐藏，移动端不加载贴图；
  聚焦状态下窗口缩到 <1024px 会自动退出聚焦。

### 6.4 内容工作台

`vite/studio.ts` 是一个 `apply: 'serve'` 的 Vite 插件：在 dev server 上挂
`/studio` 页面与 `/__studio/api/*` 接口，生产构建里完全不存在。它只接受
`localhost` / `127.0.0.1` / `::1`，没有登录鉴权，因此不能通过 `--host` 暴露。

- 文章：扫描 `src/content/posts/*.md`，frontmatter 用 gray-matter 读写；删除时移到
  `.studio-trash/`（已 gitignore），并可调用 `scripts/gen-entries.mjs` 重建入口壳。
- 照片：浏览器 canvas 先把图片缩到长边 ≤1600px 并导出 WebP，再 POST 原始字节；
  服务端校验 RIFF/WEBP 头、解析 VP8/VP8L/VP8X 尺寸、按内容哈希落盘到
  `public/assets/photos/`，最后把索引写进 `src/content/photos.json`。这样不需要
  sharp 或原生依赖。
- 资料：直接读写 `src/content/profile.json`；`vite/profile-html.ts` 在 dev/build 时
  把标题与描述注入首页入口壳。
- 所有写入走「同目录临时文件 + rename」，JSON 统一 2 空格缩进；路径由 slug 规则、
  固定文件名与内容哈希生成，不接受任意路径。

## 7. 构建与发布

```
npm run build
  ├─ prebuild: npm run gen        生成 posts/<slug>.html
  ├─ vue-tsc --noEmit             类型检查
  └─ vite build                   多入口构建到 dist/
        ├─ dist/index.html
        ├─ dist/posts/*.html
        ├─ dist/docs/web-101.html
        └─ dist/assets/*.{js,css}
```

`npm run deploy` 在构建后写入 `dist/release.json`（文件清单），把 `dist/` 提交到
`dist` 孤儿分支并 push，打印 commit SHA 与 jsDelivr 地址。服务器按该 SHA 从
jsDelivr 下载，失败用 `/var/www/site-prev` 整目录回滚。详细步骤见
[`DEPLOY.md`](DEPLOY.md)。

## 8. 主题切换（浅色 / 深色）

- **令牌**：`uno.config.ts` 内定义深、浅两套调色板，构建时输出 `:root`（深色，默认）与
  `html[data-theme='light']` 两组变量。每个颜色同时给出 `--x` 与 `--x-rgb` 两种形式；
  Uno 颜色使用 `rgba(var(--x-rgb), <alpha-value>)`，组件无需知道当前主题。这里必须用
  `rgba()` 的逗号语法：`--x-rgb` 是 `31,28,23`，写成 `rgb(var(--x-rgb) / <alpha-value>)`
  会拼出 `rgb(31,28,23 / 1)` 这种非法值，整条 `color` 声明被丢弃，元素回退到继承色。
  `color-scheme` 同步切换，原生滚动条、表单控件与 `accent-color` 会跟随。
- **状态**：`src/composables/useTheme.ts`。优先级为
  `localStorage['personal-site:theme']` > `prefers-color-scheme`；手动切换会写入
  localStorage，之后不再跟随系统。监听系统主题变化（仅在用户没有手动选择时）、
  `storage`（多标签同步）与 `pageshow`（bfcache 恢复）。
- **防闪烁**：`vite/theme-boot.ts` 通过 `transformIndexHtml` 在 `<head>` 最前面注入一段
  内联 IIFE，在 CSS 与模块脚本执行前设置 `<html data-theme>` 与 `theme-color`，并注入
  首屏底色。`index.html` 与 `scripts/gen-entries.mjs` 不再各自维护固定背景样式。
- **入口**：首页顶栏右侧与文章页右上角的 `ThemeToggle.vue`；纯图标按钮带
  `aria-label` / `title`，键盘可操作。文章页没有顶栏，按钮用 `.post-theme-toggle` 固定定位。
- **无法变量化的差异**：集中在 `src/styles/theme.css`。深色下顶栏文字用
  `mix-blend-mode: difference` 自适应底层颜色，浅色主题改回普通叠色并加一层纸色渐隐，
  保证内页滚动时导航可读；贴纸开关不参与混合，保持原色。自定义光标在深浅两套主题下
  都用橙色。翻页导轨的说明与横线在浅色下略提亮。
- **固定深色区域**：加载彩蛋与贴纸预览卡在两种主题下都保持深色，作为「影院 / 灯箱」式视觉，
  不做反转。
- **颗粒质感**：`body::after` 固定在 `z-index: 650`，高于首页翻页层（2）与顶栏（600），
  低于光标、贴纸预览和加载彩蛋。浅色用 `opacity: .1` + `mix-blend-mode: multiply`，
  深色用 `.045` + `normal`。
- **Canvas**：`useVeins` 监听主题，切换后重新读取 `--ink-rgb` 并重绘；地球着色器使用固定的
  太空 / 大气颜色，不依赖主题，只有下方说明文字和按钮使用主题令牌。
- **成本**：新增约 1 个 composable + 1 个按钮组件与少量覆盖样式，加上封面地球的渲染逻辑；
  当前首页 JS gzip 62.5 KB、CSS gzip 11.3 KB，仍在 65 / 15 KB 预算内。
  设计与验收细节见 [`docs/theme-plan.md`](../docs/theme-plan.md)。

## 9. 视觉回归结果

基线：`notes/baseline/`，5 个页面 × 1280 / 768 / 500，共 15 张。

| 页面                     | 布局偏差     | 像素差异                                                                 |
| ------------------------ | ------------ | ------------------------------------------------------------------------ |
| 首页                     | 已改为翻页式 | 不再与 v1 首页逐像素对照；封面 / 关于 / 照片 / 博客 / 联系为预期视觉改版 |
| `posts/web-101.html`     | 0px          | 0                                                                        |
| `posts/hello-world.html` | 0px          | 0                                                                        |
| `posts/why-i-build.html` | 0px          | 0                                                                        |
| `docs/web-101.html`      | 0px          | 0                                                                        |

1280 / 768 / 500 与 375 / 320 宽度下均无页面横向溢出；翻页页面的正文在内部
`.deck-scroll` 中滚动。主题切换另在 1280 / 500 / 375 截取深浅两套（输出在
`notes/snapshots/theme-check/`，仅本地、已 gitignore）。首屏 JS gzip 约 62.5 KB、
CSS gzip 约 11.3 KB；封面地球贴图 171 KB 在空闲后加载，矢量层（国界 / 省界 / 城市 /
飞行线，gzip 约 74 KB）与弱机兜底的线框渲染 1.2 KB 都是异步 chunk；加载彩蛋海报为
3 张本地 JPEG（61–81 KB/张），单次只加载随机选中的一张。

## 10. 已知取舍

- **主题只有两个持久状态**：首次访问跟随系统，手动切换后固定为用户选择，不提供「恢复跟随系统」
  的第三个选项。这样按钮语义简单（切换当前主题）；想回到跟随系统需清除
  `localStorage['personal-site:theme']`。加载彩蛋与贴纸预览卡固定深色，也是有意为之，
  不随主题反转。
- **保留 v1 的 CSS 特异性怪癖**：`#about .about-text p` 会覆盖 `.big`，导致大段落实际为
  15.5px / 18px 行高。为 0px 漂移，v2 显式保留并在 `AboutSection.vue` 注释说明。
- **文章正文没有改用 Uno / Typography 预设**：`v-html` 内容无法被作用域样式命中，
  手写 `article.css` 是复刻 v1 最稳的方式。
- **入口壳是生成物**：`posts/*.html` 带生成标记，`npm run gen` 只清理带标记的旧文件，
  不会误删 v1 遗留页面；迁移完成后 v1 文件已删除，仓库只保留 v2 结构。
- **照片体积由构建保留**：Studio 上传的文件按内容哈希命名，手动放入 `public/assets/photos/`
  的图片按原名保留；发布时整目录同步，不会每次重传未变的图片。
- **贴纸固定定位**：贴纸始终固定在视口边缘，不随页面内容滚动；窄屏减少数量并把小贴纸
  缩到右侧留白，避免遮挡标题与正文。兔子素材是内嵌 WebP 的 SVG 封装，而不是矢量描摹，
  这样能保留手绘纸纹；最早一张约 76 KB，8 张新素材各 34–48 KB。随机池是 9 选 3，
  一次最多请求抽中的 3 张（另加开关图标直接引用的 autumn），未抽中的不会请求。
- **翻页与滚动并存**：首页用 `body.deck-mode` 禁用文档滚动，但每页内部仍可滚动；
  文章页不加载 `useDeck`，保持浏览器原生的滚动与历史行为。
- **工作台只在 dev**：没有登录、session 与线上写接口，鉴权边界就是「只监听本机」。
  这与服务器不能改 Caddy、没有备案条件的现状匹配；需要远程编辑时优先用 SSH / Tailscale
  隧道，而不是把 Studio 暴露到公网。
- **照片转码在浏览器**：省掉 sharp 与原生依赖，但 Safari 对 WebP 编码的版本有要求；
  工作台是给自己用的，遇到不支持的浏览器就先转成 JPG 再上传。
- **地球深缩放的清晰度上限**：卫星贴图只有 2048×1024，放大到 4× 以上地面纹理不可避免地
  变软；深缩放主要由屏幕空间的省界、城市点和文字承担可读性，不为 6× 再额外加载更大的
  贴图（4K Blue Marble 会让异步资源翻几倍，而首屏体验并不受益）。
