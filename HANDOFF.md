# MD 排版助手交接

更新于 2026-12-03。交接基线是 `main` 的 `17b566d`，本轮改动尚未提交（另含在此之前的 `compactenum` 支持与知乎文内链接去壳）。项目把 Markdown 和常见 LaTeX 片段转换成适合公众号、知乎的内容。用户主要用它发布含定理、证明、公式和交换图的数学文章。 [GitHub 仓库](https://github.com/VesperaZephyr/md_Typesetting-assistant) · [线上工具](https://vesperazephyr.github.io/md_Typesetting-assistant/) · [基线部署记录](https://github.com/VesperaZephyr/md_Typesetting-assistant/actions/runs/45823609036)

## 最近修复和验收范围

第二轮针对「粘贴到知乎后多出空行 / 空格 / 换行，交换图进不去」做了一轮实证修复。判断依据不是猜的：知乎的公式服务 `https://www.zhihu.com/equation?tex=…` 可以匿名访问，抓它的 SVG 就能看出哪条 TeX 会渲染成红色报错（错误 SVG 带 `fill="rgb(247, 86, 89)"`）；导出 HTML 的结构则用 Playwright 读 `#htmlView` 逐项断言。

1. **知乎结构压平**（新增 `src/core/zhihuTidy.ts`）：`<section>`/`<div>` 外壳拆掉或换成 `<p>`；列表项里的 `<p>` 拆掉；只放锚点的空段落删除（原先会变成一个空行）；段首段尾的 `<br>`、块与块之间的换行空白、`<br>` 两侧的空白全部清掉；行内空 `<span>` 删除。实测样稿的 `SECTION` 从 4 个降到 0，空段落从 1 个降到 0，导出 HTML 里的裸换行只剩公式 `alt` 和 `<pre>` 里该有的。
2. **定理卡片不再撑开**：知乎里 `blockquote` 只装行内内容，原先标题与正文各是一个 `<p>`，被合并时用 `<br><br>`，粘出来就是标题和正文之间一整行空白。现在合并成单段、段落之间只用一个 `<br>`。
3. **列表压成单段**：自定义编号（`(i)`、`(a)`）先后试过两种写法，都在真实知乎编辑器里失败——`section[role=list]` 行结构会变成「每项一个段落、项间一大截空白」；`ol[type="i"]`+`start` 会被归一化成 `1. 2.`（属性被丢弃）。最终改成：整块压成一个 `<p>`，每项一行用 `<br>` 分隔，编号写成正文文本，嵌套项用两个全角空格缩进。普通 `1.` 编号仍用原生 `ol`。公众号仍走 section 行结构。
4. **中文软换行不再产生空格**：markdown-it 的软换行默认输出空白，中文段落折行就会在知乎里显示成「中文 中文」。新增 `cjk_softbreak` 规则，只在两侧涉及中日韩文字时去掉；英文折行仍保留词间空格。
5. **列表标签后的双空格**：`\item` 替换时多带了一个空格，导出成 `(i)  第一项`。已去掉。
6. **知乎公式兼容**：实测 `\mathds`、`\textcolor`、`\qed`、`\intertext`、`\shortintertext` 在知乎一律渲染成红色报错。导出时分别换成 `\mathbb`、`{\color{c} …}`、`\square`、独占一行的 `\text{…}`，改完再回查服务确认可渲染。MathJax 预览侧也给 `\mathds` 补了兼容宏（v3 没有 dsfont）。
7. **交换图**：序号改为按出现顺序 1…N（不再沿用公式占位符下标，以前会出现「第一张图叫 tikzcd-6.png」）。知乎剪贴板里的占位行是「【交换图 1 ｜ 在此粘贴 tikzcd-1.png 后删除本行】」；「更多 → 下载交换图 ZIP」把全部 PNG 打成一个包（`src/core/zip.ts`，store 模式、零依赖）。**实测知乎忽略 `img` 的 `width`/`height`，按位图原始像素显示**，所以知乎与「复制/下载 PNG」统一按 3 倍导出（`svgToPng(svg, 3)`），否则图在正文里偏小偏糊。实测把 PNG 放进剪贴板后在知乎编辑器里 Ctrl+V 可以直接上传成功。**实测知乎拒收 base64 图片**：把带 `data:image/png;base64,…` 的 `<img>` 连正文一起粘进去，图片位置会显示「图片导入失败，请重新上传」，所以「复制到知乎」必须走占位行（`zhihuClipboardHtml` 把 `[data-zhihu-diagram]` 换成纯文本占位），下载的 HTML 内嵌 PNG 只用于本地存档，不能再复制进知乎。

第一轮（同一工作区、仍未提交）做的是：`\$` 转义、行内行间公式拆块、`thebibliography`/`\cite`、figure 外的 `\includegraphics`、`\captionof`、下载文件名、`Esc` 关弹窗等。

验收：`npm test` 74 项通过，`npm run typecheck` 无错误，`npm run build` 产出单文件。用 Playwright 对综合样稿（定理、证明、`(i)`/`(a)` 嵌套列表、两张交换图、脚注、代码、表格、`\mathds`/`\textcolor`）核对了导出结构和预览截图；样稿里 9 条公式全部通过知乎公式服务校验。

**这一轮补上了真实编辑器实测。** 方法是把导出 HTML 落成本地页，在独立桌面（computer use）里用已登录的 Edge 打开，全选复制后粘进一篇新草稿，逐屏截图核对。据此确认了四条此前只能推测、甚至猜错的结论：

- 知乎**丢弃**元素的 `type` / `start` 属性与**全部行内 `style`**（`color`、`background`、`list-style` 一律失效），只保留语义标签：`p`、`h2`–`h6`、`blockquote`、`ol`、`ul`、`li`、`pre`、`code`、`table`、`img`、`strong`、`em`、`u`、`a`、`br`。
- `<br>` 与全角空格缩进都能保留，所以「单段 + `<br>`」是知乎里唯一既能保住自定义编号、又不会撑出段距的写法。
- 表格**能**保留行列与边框（表头也留），此前「知乎正文不支持表格」的判断是错的，已把警告改成「列宽受知乎控制、宽表可能被压窄」。**但表格单元格里的图片会被丢掉、只留替代文字**，所以单元格内的公式显示成 `H`、`T^*` 纯文本——含公式的表格只能整表转图（已加针对性警告）。
- 交换图用 3 倍 PNG 才够清晰；图片按位图像素显示，`width`/`height` 不起作用。690 宽的位图粘进正文后正好铺满正文栏（实测 690×240 的图占满整栏，1px 细线不虚），所以 3 倍是「能铺满又不虚」的合适倍数。
- 知乎**拒收 base64 图片**：`<img src="data:image/png;base64,…">` 粘进去会渲染成灰色方块并提示「图片导入失败，请重新上传」，正文其余部分正常。图片只能以**位图**形式从剪贴板粘贴，或用知乎自己的上传按钮选本地文件。

最后一条是这轮最关键的修正：此前以为「导出里内嵌 PNG 就等于用户能直接粘贴」，实测不成立，所以知乎侧的插图路径只能是「占位行 + 位图粘贴」。

**踩坑记录（复现时省时间）**：独立桌面里用 `Set-Clipboard` 或自建 CF_HTML 写剪贴板，知乎会把它当**纯文本**粘贴（中文还会因 CF_HTML 必须按 UTF-8 字节写入而变乱码）；用页面里的 `navigator.clipboard.write([new ClipboardItem({'text/html': …})])` 或浏览器自身的「全选 + 复制」才是 HTML 通道。另外该环境的剪贴板与主会话**联动**，外部复制会覆盖，复制与粘贴之间要尽量一口气完成。

| 功能 | 当前行为与边界 |
| --- | --- |
| 稿件管理 | 「我的文章」可新建、改名、切换和删除稿件。正文、输入格式和排版设置按稿保存。导入文件或载入示例会另建一篇。稿件存于当前浏览器，跨设备靠下载并重新导入源文件。 |
| 编辑工具 | 选区可加粗、斜体、下划线、加删除线或转引用。脚注正文集中放在文末。支持查找上一个或下一个、区分大小写、逐项或全部替换。 |
| 预览与长稿 | 支持实时和手动刷新、桌面和手机宽度、双向同步滚动及定位到当前段。刷新或同一标签页重载会恢复当前稿件的滚动位置。已用 220 个公式的稿件验证分批渲染和自动保存。大文档的 LaTeX 预处理与 Markdown 解析仍在主线程。 |
| LaTeX | 常见定理与组合环境、嵌套列表、色盒和文内引用可转换。`proof` 使用正文段落，长证明导出时不整体包装成引用块。`aligned` 放在 `\[...\]` 内时保持无编号，放进 `equation` 才由外层编号。 |
| 数学提取 | 公式先于 Markdown 解析提取；`\$` 不开启公式，`\\$` 仍是换行后公式。行间公式夹在正文行内时自动拆块，列表项内不拆。 |
| 参考文献 | `thebibliography` 转文末编号清单，`\bibitem` 复用有序列表与编号机制，`\bibitem[标签]` 保留标签。`\cite` 系列给可跳转编号，`\upcite` 排上标，缺失条目进警告。BibTeX 的 `\bibliography` 不展开。 |
| 插图 | figure 环境内走 `\caption` + `![]()`；figure 之外直接 `\includegraphics` 转 `<img>`，`width=0.6\textwidth`→`60%`、`8cm` 原样保留。`\captionof` 转粗体图注，`.pdf` 图片提示转格式。 |
| 编号和引用 | `enumerate` 支持 `(1)`、`(i)`、字母、`start`、`ref` 和逐项标签。公众号导出将自定义编号写进正文（`section[role=list]` 行结构）。知乎导出把自定义编号压成「单段 + `<br>` + 正文标签」，因为知乎会丢掉 `ol` 的 `type`/`start`；普通 `1.` 编号仍用原生 `ol`。排版助手预览和下载的 HTML 可跳转，复制到公众号时改为可读的引用编号，微信手机预览的文内锚点无法可靠跳转。 |
| TikZ-CD | Markdown 和 LaTeX 模式均可直接放入 `tikzcd`，常见箭头及标签离线渲染，预览可复制或下载 PNG。序号按出现顺序 1…N，知乎剪贴板留「【交换图 N ｜ 在此粘贴 tikzcd-N.png 后删除本行】」占位；「更多 → 下载交换图 ZIP」一次打包全部 PNG。知乎拒收 base64 图片，插图只能位图粘贴或本地文件上传。复杂自定义样式、环形箭头和普通 `tikzpicture` 会保留源码并给出警告。 |
| 知乎富文本 | 导出前经 `tidyZhihuMarkup()` 压平：拆 `<section>`、删空段落与块间换行、自定义列表压成单段、引用块合并成单段。中文软换行不产生空格。表格会保留行列但列宽受知乎控制，有提示。**实测知乎会丢弃元素上的 `type`/`start` 与全部行内 `style`**，只认语义标签。 |
| 知乎公式 | 走 `zhihu.com/equation`（`eeimg=1/2`）。`\mathds`、`\textcolor`、`\qed`、`\intertext`、`\shortintertext` 会被换成可渲染的等价写法；mathtools 的 `\coloneqq` 系列换成 `:=`/`=:`。 |
| 主题 | 保留 15 套 mdnice 主题和 4 套用户提供的奇幻主题。七套旧内置主题已移除，引用旧主题的稿件回退到「橙心」。奇幻主题通过原始 JSON 样式渲染，选择预设时直接套用原 CSS。 |

## 从哪里改

| 文件 | 职责 |
| --- | --- |
| [`src/main.ts`](src/main.ts) | 编辑器、稿件管理、自动保存、语法工具、查找替换、预览 iframe、主题界面及复制下载入口。 |
| [`src/core/pipeline.ts`](src/core/pipeline.ts) | 转换主入口 `convert()`，生成 `previewHtml`、`exportHtml` 和 `plainText`。长公式列表分批执行，并按版本取消过期转换。 |
| [`src/core/latex.ts`](src/core/latex.ts)、[`enumerate.ts`](src/core/enumerate.ts) | LaTeX 文本和环境转换，包括定理计数、引用、编号格式、证明及色盒；`convertBibliography`/`replaceCitations` 处理文献表与 `\cite`，`convertStandaloneImages`/`convertCaptionOf` 处理 figure 外的插图。 |
| [`src/core/mathExtract.ts`](src/core/mathExtract.ts)、[`markdown.ts`](src/core/markdown.ts)、[`mathRender.ts`](src/core/mathRender.ts) | 将公式和交换图保护为占位符，生成 Markdown 块和脚注，调用 MathJax 输出 SVG 或 PNG。`markdown.ts` 的 `split_inline_display_math` 负责把正文行内的行间公式拆成独立块（行内解析之前执行，新段落沿用原 `map` 以保留行号）。 |
| [`src/core/articleLayout.ts`](src/core/articleLayout.ts)、[`exporters.ts`](src/core/exporters.ts)、[`clipboard.ts`](src/core/clipboard.ts) | 行内公式间距、定理卡片、证毕符号、列表的 HTML 布局（`layoutEnumerations` 分 `preview`/`wechat`/`zhihu` 三种模式），以及平台清理、知乎公式别名和剪贴板写入。 |
| [`src/core/zhihuTidy.ts`](src/core/zhihuTidy.ts)、[`zip.ts`](src/core/zip.ts) | 知乎导出的结构压平（拆壳、删空段落、清块间空白、合并引用块、包裹裸图片），以及交换图 PNG 的零依赖打包。 |
| [`src/core/editorScroll.ts`](src/core/editorScroll.ts)、[`sourceLocation.ts`](src/core/sourceLocation.ts) | 测量源文实际换行，定位滚动位置。Markdown 按源文行号映射，LaTeX 按正文片段近似匹配，找不到锚点时按滚动比例处理。 |
| [`src/core/editorTools.ts`](src/core/editorTools.ts) | 格式按钮和查找替换所用的文本编辑逻辑。 |
| [`src/core/tikzcd.ts`](src/core/tikzcd.ts)、[`tikzRender.ts`](src/core/tikzRender.ts) | 解析交换图矩阵、箭头、标签与常用选项，再布置 SVG。 |
| [`src/core/themes.ts`](src/core/themes.ts)、[主题 JSON](src/core/theme-presets) | 内置主题、可视化设置、CSS 内联和四套奇幻主题原始文件。 |

稿件和设置用 `localStorage` 键 `md2publish.v1`。滚动位置放在 `sessionStorage`，每篇稿件使用 `md2publish.scroll.v1:<id>`。改存储前用旧草稿和多篇稿件分别验证迁移。更新预览时保持 iframe 的脚本沙箱，用 `postMessage` 同步位置。滚动消息带渲染版本，旧 iframe 的回报不能覆盖新预览的位置。

公式和交换图在 LaTeX 文本转换及 Markdown 解析之前提取，写入 HTML 时才替换占位符。证毕符号在公式替换之后、列表改写之前定位，这样既能找到结尾的 SVG 或 PNG，又能找到证明最后一个列表项。回归时最好同时保留这两种结尾。

公众号模式要依次看工具预览、下载的 HTML 和实际剪贴板。三者共享大部分内容，`wechatClipboardHtml()` 会专门处理复制时的文内引用。用户反馈中的「手机预览」也要问清是工具里的 375 px 视图，还是微信 App 里的图文预览。

## 本地运行与发布

CI 使用 Node.js 20。Windows PowerShell 可用下列命令。

```powershell
npm.cmd ci
npm.cmd run dev
npm.cmd test
npm.cmd run build
npm.cmd run preview
```

[`scripts/test-core.ts`](scripts/test-core.ts) 是 `npm test` 的入口，基线通过 74 项。生产包是 `dist/index.html`，Vite 会把依赖内联为单文件，可双击打开。GitHub Pages 由 [`.github/workflows/build.yml`](.github/workflows/build.yml) 构建并发布 `dist/`。Pages 的 Source 应为 **GitHub Actions**。仓库根目录的 `index.html` 是 Vite 源入口，直接按分支发布曾造成白屏。更新后同时确认 Actions 通过和公开网址载入新版，必要时在独立浏览器会话复查。

这个工作区的 HTTPS 推送曾遇到连接被重置。如果重试，先核对远端分支是否已经更新。有权限时可通过 GitHub Git API 对照提交的完整文件树，只在父提交匹配时快进更新 `main`。

## 下次改动优先核对的场景

1. **公众号实际粘贴。** 这轮 Edge 验证能证明生成的 HTML 和预览位置正确。微信 App 的样式处理还需要实测，尤其是证明末尾两三个字、行间公式旁的 `∎`、自定义编号和脚注。对于排版问题，优先取得最短出问题的原稿、使用的主题，以及预览来自哪个应用。
2. **长稿性能。** 现有优化合并了自动保存写入、延迟填充隐藏的 HTML 源码视图，并让出主线程给输入事件。如果还有卡顿，用同一份长稿区分粘贴后首次转换、公式渲染、改一字重渲染和切主题。同步滚动可用相同稿件对照桌面与手机宽度，量实际对应段落，避免只看滚动百分比。
3. **扩展 LaTeX 与交换图。** 以用户的失败样本为起点。修改编号、引用或占位符时同时检查公式、代码块、嵌套列表及导出 HTML。扩展 `tikzcd` 时对照原图逐条确认起止点和箭头头尾，再看虚实线、标签侧别与最终窄屏布局。留意保留单文件离线使用方式。
4. **参考文献的边界。** 目前按 bibitem 出现顺序编号，不做 BibTeX/`biblatex` 解析，也不支持 `\cite` 的关键字排序或年份格式；`\bibitem[标签]` 走的是「显式编号」分支，和 `\setlist` 标签机制共用同一条路径，改动时两边都要回归。文献条目正文会被压成单行，若之后要支持条目内换行或二级段落，需要重新设计这里的拼接方式。
5. **知乎 `$…$` 文本模式与显示环境。** 纯文本输出现在会去掉锚点和 `<a>`，但行间公式仍保留 `\begin{equation}` 外层包在 `$$…$$` 里。知乎自己的渲染器对「`$$` 内再套 `equation/align`」是否容忍尚未实测；若用户反馈报错，可考虑在 `zhihuEquationText` 前把外层环境换成 `aligned/gathered` 或去掉外层。
6. **真实知乎复核已经跑通，可以复用。** 独立桌面（computer use）里用用户扫码登录过的 Edge，把导出 HTML 落成本地页（或在项目里起 `vite` 打开 `clip.html` 点「复制到剪贴板」），复制后粘进知乎新草稿，再用截图脚本逐屏核对。要复现这套流程，注意三点：① 剪贴板与主会话联动，复制与粘贴要连着做完；② 只认浏览器复制或 `ClipboardItem` 的 `text/html`，自建 CF_HTML 会被当纯文本；③ 独立桌面里偶尔有 `kmenureg.exe` 崩溃弹窗，进程退出后窗口会变成点不动的“僵尸”，截图与键盘操作要避开它所在的矩形区域。
7. **把浏览器复现用例留下来。** 之前的 Edge 检查是临时运行的，仓库主要持久化的是核心测试。若手机错位或平台导出问题反复出现，可以把复现稿整理成固定样本，复查预览、复制和下载三条入口。
