/**
 * 核心回归测试：node_modules/.bin/tsx scripts/test-core.ts
 */
import { displayMathPlaceholders, extractMath } from '../src/core/mathExtract';
import { latexToMarkdown, personalMacros, expandZhihuMacros } from '../src/core/latex';
import { md, renderMarkdownWithSourceLines } from '../src/core/markdown';
import { sourceLocation } from '../src/core/sourceLocation';
import { findText, formatSelection, insertFootnote, replaceAllText } from '../src/core/editorTools';
import { parseTikzDiagram } from '../src/core/tikzcd';
import { normalizeZhihuTex, zhihuEquationImg, zhihuEquationText, diagramFilename, diagramPlaceholder } from '../src/core/exporters';
import { enumerationScheme } from '../src/core/articleLayout';
import { buildThemeFromVisualConfig, validateTheme, BUILTIN_THEMES } from '../src/core/themes';

let failed = 0;
let passed = 0;

function check(name: string, cond: boolean, extra?: string) {
  if (cond) {
    passed++;
    console.log('  ✓ ' + name);
  } else {
    failed++;
    console.error('  ✗ ' + name + (extra ? ' — ' + extra : ''));
  }
}

console.log('\n[知乎公式]');
{
  const tex = normalizeZhihuTex(String.raw`x\coloneqq\frac{a}{b}`);
  check('知乎行内与行间公式使用不同的原生标记，且 URL 与替代文本同源',
    tex === String.raw`x:=\frac{a}{b}`
    && zhihuEquationImg(tex, false).includes('eeimg="1"')
    && zhihuEquationImg(tex, true).includes('eeimg="2"')
    && zhihuEquationImg(tex, true).includes('tex=' + encodeURIComponent(tex))
    && zhihuEquationImg(tex, true).includes('alt="' + tex + '"'));
  const aligned = String.raw`\begin{aligned}x&\coloneqq1\\\coloneqqSymbol&=2\end{aligned}`;
  check('仅替换完整命令，保留多行对齐与 Markdown 行间定界符',
    zhihuEquationText(normalizeZhihuTex(aligned), true)
    === String.raw`$$\begin{aligned}x&:=1\\\coloneqqSymbol&=2\end{aligned}$$`);
  check('其余 mathtools 定界命令同样换成等价符号',
    normalizeZhihuTex(String.raw`a\eqqcolon b`) === 'a=: b'
    && normalizeZhihuTex(String.raw`c\coloneq d`) === 'c:= d');
  check('知乎会报错的字体、颜色与证毕命令换成等价写法',
    normalizeZhihuTex(String.raw`\mathds{1}`) === String.raw`\mathbb{1}`
    && normalizeZhihuTex(String.raw`\textcolor{red}{x}`) === String.raw`{\color{red}x}`
    && normalizeZhihuTex(String.raw`a\qed`) === String.raw`a\square`);
  check('\\intertext 退化成独占一行的 \\text',
    normalizeZhihuTex(String.raw`a\\\intertext{其中}b`) === String.raw`a\\\text{其中}\\b`
    && normalizeZhihuTex(String.raw`a\\\shortintertext{其中}b`) === String.raw`a\\\text{其中}\\b`);
}

console.log('\n[知乎结构]');
{
  const roman = enumerationScheme(['(i)', '(ii)', '(iii)']);
  check('(i)(ii) 映射为原生罗马编号', roman?.type === 'i' && roman.start === 1);
  const alph = enumerationScheme(['(a)', '(b)']);
  check('(a)(b) 映射为原生字母编号', alph?.type === 'a' && alph.start === 1);
  const arabic = enumerationScheme(['3.', '4.']);
  check('起始不为 1 的阿拉伯编号保留 start', arabic?.type === '1' && arabic.start === 3);
  check('无法连续解释的标签不强行映射', enumerationScheme(['步骤 1', '备注']) === null);
  check('交换图文件名按出现顺序编号', diagramFilename('1') === 'tikzcd-1.png' && diagramFilename('3') === 'tikzcd-3.png');
  // 知乎拒收 base64 图片（实测提示「图片导入失败」），剪贴板里只能是纯文本占位行。
  check('知乎占位行只给文件名、不含 data URI',
    diagramPlaceholder('2') === '【交换图 2 ｜ 在此粘贴 tikzcd-2.png 后删除本行】'
    && !/data:|base64/i.test(diagramPlaceholder('2')));
}

console.log('\n[mathExtract]');
{
  const src = 'Text\n\\begin{align*}\na &= b \\\\\nc &= d\n\\end{align*}\nEnd';
  const r = extractMath(src);
  check('align* 识别为行间公式', r.segs.length === 1 && r.segs[0]!.display && r.segs[0]!.tex.startsWith('\\begin{align*}'));
  check('align* 生成占位符', r.text.includes('@@MATH0@@'));

  const g = extractMath('\\begin{gather*}\nx = 1 \\\\\ny = 2\n\\end{gather*}');
  check('gather* 识别', g.segs.length === 1 && g.segs[0]!.tex.startsWith('\\begin{gather*}'));

  const d = extractMath('公式 $e^{i\\pi}+1=0$ 与 $\\frac{a}{b}$。');
  check('行内公式提取', d.segs.length === 2 && d.segs.every((s) => !s.display));

  const money = extractMath('价格 $5 和 $10，公式 $x+1$。');
  check('货币 $ 不误判', money.segs.length === 1 && money.segs[0]!.tex === 'x+1');

  const code = extractMath('`$x$` 和\n```\n$y$\n```\n');
  check('行内代码/围栏中的 $ 不提取', code.segs.length === 0);
}

console.log('\n[LaTeX → Markdown]');
{
  const source = String.raw`\begin{proposition}
设 $u\ne 0$。下列条件等价：
\begin{compactenum}[(1)]
  \item 甲。\label{itm:first}
  \item 乙。
\end{compactenum}
见条目 \ref{itm:first}。
\end{proposition}`;
  const result = latexToMarkdown(source);
  const html = md.render(result.markdown);
  check('定理中的 compactenum 导出为列表并保留编号与引用',
    !html.includes('compactenum') && html.includes('<ol>')
    && html.includes('data-enumerate-label="(1)"') && html.includes('data-enumerate-label="(2)"')
    && /见条目 <a href="#latex-ref-\d+">1<\/a>/.test(html));
}
{
  const money = extractMath(String.raw`单价 \$5，共$x$元，另见 \$10 与 $\alpha$。`);
  check('转义的 \\$ 不开启行内公式',
    money.segs.length === 2 && money.segs.map((segment) => segment.tex).join('|') === 'x|\\alpha',
    money.segs.map((segment) => segment.tex).join('|'));
  check('被转义的美元符号原样保留', money.text.includes('\\$5') && money.text.includes('\\$10'));
}
{
  const source = extractMath('能量 $$E=mc^2$$ 与质量有关。');
  const html = md.render(source.text, { displayMathPlaceholders: displayMathPlaceholders(source.segs) });
  check('行内出现的行间公式拆成独立块',
    /<p[^>]*>能量<\/p>\s*<p[^>]*>@@MATH0@@<\/p>\s*<p[^>]*>与质量有关。<\/p>/.test(html), html);
  const list = extractMath('- 项目 $$x$$ 说明');
  const listHtml = md.render(list.text, { displayMathPlaceholders: displayMathPlaceholders(list.segs) });
  check('列表内的行间公式不破坏列表结构', /<ul>\s*<li>项目 @@MATH0@@ 说明<\/li>\s*<\/ul>/.test(listHtml), listHtml);
}
{
  const source = String.raw`见 \cite{knuth}、\cite[p.~3]{aluffi} 与 \upcite{knuth}。
\begin{thebibliography}{9}
\bibitem{knuth} D. Knuth, \emph{The TeXbook}, 1984.
\bibitem[Al09]{aluffi} P. Aluffi, \emph{Algebra: Chapter 0}, 2009.
\end{thebibliography}`;
  const result = latexToMarkdown(source);
  const html = md.render(result.markdown);
  check('thebibliography 转成编号清单并保留条目正文',
    !html.includes('thebibliography') && !html.includes('\\bibitem') && html.includes('<ol>')
      && html.includes('<em>The TeXbook<\/em>') && html.includes('<strong>参考文献<\/strong>'), html);
  check('\\cite 输出可跳转的编号，\\upcite 输出上标',
    /href="#latex-ref-bib-1">1<\/a>/.test(html) && html.includes('#latex-ref-bib-2">Al09</a>')
      && /<sup>\[/.test(html) && html.includes('p. 3'), html);
  check('每条文末文献都有对应锚点',
    [...html.matchAll(/href="#(latex-ref-bib-[^"]+)"/g)].every((m) => html.includes('id="' + m[1] + '"')), html);
  const missing = latexToMarkdown(String.raw`见\cite{none}。
\begin{thebibliography}{9}
\bibitem{knuth} D. Knuth, \emph{The TeXbook}, 1984.
\end{thebibliography}`);
  check('缺失的文献条目给出警告', missing.warnings.some((warning) => warning.includes('文献条目不存在')));
  const noList = latexToMarkdown(String.raw`见\cite{abc}。`);
  check('没有文献表时保留文献标签并提示',
    noList.markdown.includes('[abc]') && noList.warnings.some((warning) => warning.includes('thebibliography')));
}
{
  const source = String.raw`\begin{center}
\includegraphics[width=0.6\textwidth]{figs/plot.png}
\end{center}
\captionof{figure}{损失曲线}`;
  const result = latexToMarkdown(source);
  const html = md.render(result.markdown);
  check('figure 之外的 includegraphics 转成按比例缩放的图片',
    /<img src="figs\/plot\.png"[^>]*width:60%/.test(html), html);
  check('\\captionof 转成粗体图注', html.includes('<strong>损失曲线</strong>'), html);
  check('绝对长度与 PDF 图片的处理',
    /width:8cm/.test(latexToMarkdown(String.raw`\includegraphics[width=8cm]{a.png}`).markdown)
      && latexToMarkdown(String.raw`\includegraphics{a.pdf}`).warnings.some((warning) => warning.includes('PDF')));
}
{
  const aligned = String.raw`\begin{aligned}
a &= b+c \\
  &= d
\end{aligned}`;
  const source = '前文\n\\[' + aligned + '\\]\n后文';
  const escaped = '\\\\[' + aligned + '\\\\]';
  const mdResult = extractMath(source);
  check('正常和双反斜线方括号都完整提取 aligned',
    mdResult.segs[0]?.tex === aligned && extractMath(escaped).segs[0]?.tex === aligned);
  check('aligned 单独成块，紧邻正文时不进入段落内部',
    /<p[^>]*>前文<\/p>\s*<p[^>]*>@@MATH0@@<\/p>\s*<p[^>]*>后文<\/p>/.test(
      renderMarkdownWithSourceLines(mdResult.text, mdResult.segs)));
  const latexResult = latexToMarkdown(source + '\n\\begin{equation}' + aligned + '\\end{equation}');
  check('不向 aligned 插入 tag，只有外层 equation 编号',
    latexResult.segs[0]?.tex === aligned && latexResult.segs[1]?.tex.endsWith('\\tag{1}\n\\end{equation}'),
    latexResult.segs.map((segment) => segment.tex).join('\n'));
  const unnumbered = latexToMarkdown(String.raw`\[\begin{gathered}x \\ y\end{gathered}\]
\[\begin{pmatrix}1&0\\0&1\end{pmatrix}\]`);
  check('gathered 和矩阵子环境也不占公式编号',
    unnumbered.segs.length === 2 && unnumbered.segs.every((segment) => !segment.tex.includes('\\tag')));
}
{
  const tex = String.raw`\documentclass{article}
\newcommand{\R}{\mathbb{R}}
\title{测试}
\begin{document}
\section{方法}
\begin{table}[h]
\caption{实验数据}
\centering
\begin{tabular}{cc}
\hline
A & B \\
\hline
1 & 2 \\
\hline
\end{tabular}
\end{table}
\begin{keywords}
傅里叶变换, 调和分析
\end{keywords}
\section{结论}
设 $x \in \R$。
\end{document}`;
  const r = latexToMarkdown(tex);
  check('title 保留', r.markdown.startsWith('# 测试'));
  check('table 环境 caption 转粗体', r.markdown.includes('**实验数据**'));
  check('tabular 转 markdown 表格', r.markdown.includes('| A | B |'));
  check('keywords 环境', r.markdown.includes('**关键词：** 傅里叶变换, 调和分析'));
  check('table 环境不残留', !r.markdown.includes('\\begin{table}'));
  check('数学宏收集', r.preamble.includes('\\newcommand{\\R}{\\mathbb{R}}'));
  check('section 转标题', r.markdown.includes('## 方法') && r.markdown.includes('## 结论'));
}

{
  const source = String.raw`\begin{enumerate}
\item \colorbox{yellow}{高亮 \textbf{内容}}
\begin{itemize}
\item 内层第一项
\begin{enumerate}
\item 内层细项
\end{enumerate}
\item \fcolorbox{blue}{blue!10}{第二项}
\end{itemize}
\item 外层末项
\end{enumerate}

\begin{tcolorbox}[
  colback=blue!10, colframe=blue, title={带列表的色盒}
]
\begin{itemize}
\item 色盒第一项
\item 色盒第二项
\end{itemize}
\end{tcolorbox}`;
  const r = latexToMarkdown(source);
  const html = md.render(r.markdown);
  check('有序、无序列表混排并保留行内色盒',
    /<ol>\s*<li>[\s\S]*?<span style="background-color:#ffff00[^"]*">高亮 <strong>内容<\/strong><\/span>[\s\S]*?<ul>[\s\S]*?<ol>[\s\S]*?内层细项[\s\S]*?<\/ol>[\s\S]*?第二项<\/span>[\s\S]*?<\/ul>[\s\S]*?外层末项/.test(html), html);
  check('块级色盒包住完整列表',
    /<div style="[^"]*background-color:rgb\(230,230,255\)[^"]*">[\s\S]*?<strong>带列表的色盒<\/strong>[\s\S]*?<ul>[\s\S]*?色盒第二项[\s\S]*?<\/ul>[\s\S]*?<\/div>/.test(html), html);
}

{
  const source = String.raw`\newtheorem{definition-theorem}{定义—定理}[section]
\newtheorem{definition-proposition}[definition-theorem]{定义—命题}
\numberwithin{equation}{section}
\section{方法}\label{sec:method}
见 \ref{sec:method}、\autoref{theorem:forward}、\cref{prop:shared,fig:sample} 和 \eqref{eq:later}。
\begin{definition-theorem}[基本性质]\label{theorem:forward}
\begin{itemize}
\item 第一项
\end{itemize}
\end{definition-theorem}
\begin{definition-proposition}\label{prop:shared} 命题内容。\end{definition-proposition}
\begin{align}
x &= 1 \label{eq:first} \\
y &= 2 \notag \\
z &= x+y \label{eq:later}
\end{align}
\begin{figure}
\includegraphics{sample.png}
\caption{示意图}\label{fig:sample}
\end{figure}
\begin{definition-theorem*} 非编号说明。\end{definition-theorem*}`;
  const r = latexToMarkdown(source);
  const html = md.render(r.markdown);
  check('前向引用、多个标签与公式编号可定位',
    [...html.matchAll(/href="#([^"]+)"/g)].every((m) => html.includes('id="' + m[1] + '"'))
      && />定义—定理 1\.1<\/a>/.test(html) && />定义—命题 1\.2<\/a>/.test(html)
      && />图 1<\/a>/.test(html) && />\(1\.2\)<\/a>/.test(html), html);
  check('定理中保留列表，支持未声明的组合环境',
    /<blockquote data-latex-theorem="theorem">[\s\S]*?<ul>[\s\S]*?第一项/.test(html)
      && html.includes('data-latex-theorem="proposition"') && html.includes('定义–定理'), html);
  const math = r.segs[0]!;
  check('编号公式行生成对应标签，跳过 notag',
    math.tex.includes('\\tag{1.1}') && math.tex.includes('\\tag{1.2}')
      && !math.tex.includes('\\label') && !math.tex.includes('\\tag{1.3}'), math.tex);
  check('解析失败的引用显示问号与标签警告',
    latexToMarkdown(String.raw`\ref{missing}`).warnings.some((message) => message.includes('missing')));
}

{
  const result = latexToMarkdown('\\section{标题}\\label{duplicate}\n\\section{另一个标题}\\label{duplicate}\n见 \\ref{duplicate} 和 \\ref{missing}。');
  check('重复和缺失的引用分别标记，重复引用不跳到错误目标',
    result.markdown.includes('data-latex-ref-issue="duplicate"')
      && result.markdown.includes('data-latex-ref-issue="missing"')
      && !result.markdown.includes('href=')
      && result.warnings.some((warning) => warning.includes('重复标签')));
  const markdown = '第一段\n\n$$\nx^2\n$$\n\n目标段';
  const math = extractMath(markdown);
  const html = renderMarkdownWithSourceLines(math.text, math.segs);
  check('Markdown 多行公式及后续段落映射到原文行',
    html.includes('data-source-lines="2:5"') && html.includes('data-source-lines="6:7">目标段'), html);
  const latex = '\\begin{definition}\n中文句子 $x$ 引用 \\ref{thm:sample}。\n\\end{definition}';
  const location = sourceLocation(latex, latex.indexOf('中文'));
  check('LaTeX 定位文本跳过公式与引用标记',
    location.line === 1 && location.probes[0] === '中文句子引用');
}

{
  const proofText = '这里是用于检查长证明导出行为的正文。'.repeat(24);
  const source = String.raw`\begin{theorem}
定理卡片。
\end{theorem}
\begin{proof}[直接证明]
` + proofText + String.raw`

\begin{enumerate}
\item 第一步。
\item 第二步。
\end{enumerate}

\[x=1\]
\qed
\end{proof}`;
  const result = latexToMarkdown(source);
  const html = md.render(result.markdown);
  check('超过 300 字的证明作为正文导出，定理仍为卡片',
    /<\/blockquote>\s*<p><strong>证明<\/strong>（直接证明）<\/p>/.test(html)
      && html.includes('<p>' + proofText + '</p>') && (html.match(/<blockquote/g) || []).length === 1, html);
  check('普通证明保留列表、公式和单个证毕符号',
    html.includes('<ol>') && result.segs[0]?.tex === 'x=1' && (html.match(/∎/g) || []).length === 1, html);
  const displayProof = latexToMarkdown(String.raw`\begin{proof}
\[x=1\qedhere\]\qed
\end{proof}`);
  check('从行间公式取出 qedhere 并保留单个证毕符号',
    displayProof.segs[0]?.tex === 'x=1' && (displayProof.markdown.match(/∎/g) || []).length === 1
      && /@@MATH0@@\s*\n\n\s*<span data-proof-end/.test(displayProof.markdown), displayProof.markdown);
}

{
  const source = String.raw`\setlist[enumerate,2]{label=(\roman*)}
\begin{enumerate}[label={[\arabic*]}, start=3, ref=\arabic*]
\item\label{item:first} 第三项。
\begin{enumerate}
\item\label{item:sub} 罗马编号。
\end{enumerate}
\item[补充] 自定义标签。
\item 第四项。
\end{enumerate}
见 \ref{item:first} 和 \ref{item:sub}。
\begin{enumerate}[(I)]
\item 大写罗马编号。
\end{enumerate}`;
  const r = latexToMarkdown(source);
  check('列表保留方括号、罗马数字、起始号和逐项标签',
    ['[3]', '(i)', '补充', '[4]', '(I)'].every((label) => r.markdown.includes('data-enumerate-label="' + label + '"')),
    r.markdown);
  check('列表 ref 设置和嵌套条目引用与编号一致',
    /href="#latex-ref-1">3<\/a>/.test(r.markdown) && /href="#latex-ref-2">\(i\)<\/a>/.test(r.markdown),
    r.markdown);
  const alternate = latexToMarkdown(String.raw`\renewcommand{\labelenumi}{(\alph{enumi})}
\begin{enumerate}
\item 首项。
\item[$\star$] 特殊项。
\item 次项。
\end{enumerate}`);
  check('支持旧版 labelenumi 和数学文本标签，手填标签不占自动编号',
    ['(a)', '★', '(b)'].every((label) => alternate.markdown.includes('data-enumerate-label="' + label + '"'))
      && !alternate.preamble.includes('labelenumi'), alternate.markdown);
}

console.log('\n[TikZ-CD]');
{
  const source = String.raw`\begin{tikzcd}[column sep=1.5cm,ampersand replacement=\&]
{A_{1}} \arrow[r, "f", hook] \arrow[rd, "{h_1,h_2}"', dashed] \& B \\
C \& D \arrow[from=2-2,to=1-2, "p", two heads] \arrow[l, bend left=25, "q"{description}] \\
\end{tikzcd}`;
  const diagram = parseTikzDiagram(source);
  check('保留矩阵列、箭头起止、折向和标签侧别',
    JSON.stringify(diagram.cells) === JSON.stringify([['{A_{1}}', 'B'], ['C', 'D']])
      && diagram.arrows[0]?.from.column === 0 && diagram.arrows[0]?.to.column === 1
      && diagram.arrows[1]?.to.row === 1 && diagram.arrows[1]?.to.column === 1
      && diagram.arrows[1]?.labels[0]?.side === 'swap'
      && diagram.arrows[2]?.from.row === 1 && diagram.arrows[2]?.to.row === 0
      && diagram.arrows[2]?.to.column === 1);
  check('识别钩尾、双头、虚线、弯箭和居中标签',
    diagram.arrows[0]?.tail === 'hook' && diagram.arrows[1]?.line === 'dash'
      && diagram.arrows[2]?.head === 'double' && diagram.arrows[3]?.bend === 25
      && diagram.arrows[3]?.labels[0]?.centered === true);
  const markdown = '图前一段\n' + source + '\n图后一段';
  const segments = extractMath(markdown);
  const html = renderMarkdownWithSourceLines(segments.text, segments.segs);
  check('连续的 Markdown 正文和交换图分为三个块，保留源码行号',
    /<p[^>]*>图前一段<\/p>\s*<p data-source-lines="1:5">@@MATH0@@<\/p>\s*<p[^>]*>图后一段<\/p>/.test(html), html);
  const latex = latexToMarkdown('\\[' + source + '\\]');
  check('LaTeX 公式定界符内整张提取，原样保护 TikZ 命令',
    latex.segs[0]?.diagram === 'tikzcd' && latex.segs[0]?.tex === source && !latex.segs[0]?.tex.includes('\\tag'));
  const code = extractMath('```latex\n' + source + '\n```');
  check('代码围栏内的交换图保持源码',
    code.segs.length === 0 && extractMath('  ~~~latex\n' + source + '\n  ~~~').segs.length === 0);
  const problem = (diagramSource: string) => {
    try { parseTikzDiagram(diagramSource); return ''; }
    catch (error) { return error instanceof Error ? error.message : String(error); }
  };
  check('未知选项和越界箭头显式报错',
    problem(source.replace('hook', 'loop')).includes('loop')
      && problem(source.replace('arrow[r,', 'arrow[rr,')).includes('超出矩阵'));
}

console.log('\n[编辑工具]');
{
  const source = '选择这里\n第二行';
  check('同一选区可按 Markdown 或 LaTeX 规则加粗',
    formatSelection(source, 0, 2, 'bold', 'markdown').text === '**选择**'
      && formatSelection(source, 0, 2, 'bold', 'latex').text === '\\textbf{选择}');
  check('选区引用按整行处理，LaTeX 删除线进入排版',
    formatSelection(source, 1, source.length, 'quote', 'markdown').text === '> 选择这里\n> 第二行'
      && md.render(latexToMarkdown('\\sout{去掉}').markdown).includes('<s>去掉</s>'));
  const note = insertFootnote('正文[^1]\n\n[^1]: 第一条', 2, '第二条\n续行', 'markdown');
  const noteSource = '正文'.slice(0, note.start) + note.text;
  const html = md.render(noteSource);
  check('Markdown 脚注分配独立编号，文末保留跨行内容',
    note.text.startsWith('[^2]') && html.includes('href="#latex-ref-footnote-1"') && html.includes('第二条续行'));
  check('中文软换行不产生空格，英文软换行保留空格',
    md.render('中文第一行\n中文第二行').includes('中文第一行中文第二行')
    && !md.render('中文第一行\n中文第二行').includes('中文第一行 中文第二行')
    && /English\s+words/.test(md.render('English\nwords')));
  check('中文与行内公式之间的换行同样不产生空格',
    md.render('见 $x$\n可得').includes('见 $x$可得')
    && !md.render('见 $x$\n可得').includes('$x$\n可得'));
  const latex = md.render(latexToMarkdown(String.raw`句子\footnote{见 \textbf{论文}。}。`).markdown);
  check('LaTeX 脚注保留文末来源和原有内联格式',
    latex.includes('href="#latex-ref-footnote-1"') && latex.includes('见 <strong>论文</strong>。'));
  check('脚注语法在行内代码中保持原文',
    md.render('`[^1]`\n\n[^1]: 请忽略。').includes('<code>[^1]</code>')
      && !md.render('`[^1]`\n\n[^1]: 请忽略。').includes('latex-ref-footnote'));
  check('查找按字面匹配并可区分大小写，替换文本不展开 $',
    findText('A. a. A!', 'a.', false).length === 2
      && findText('A. a. A!', 'a.', true).length === 1
      && replaceAllText('x+x', '+', '$&', false) === 'x$&x');
}

console.log('\n[主题系统]');
{
  const t = buildThemeFromVisualConfig('测试主题', {
    primaryColor: '#ef7060',
    textColor: '#222222',
    fontFamily: 'sans',
    fontSize: 15,
    lineHeight: 1.8,
    justify: true,
    indent: false,
    h2Style: 'solid-pill',
    quoteStyle: 'bar',
    tableStyle: 'striped',
    strongStyle: 'color',
    codeTheme: 'one-dark',
  });
  check('实色徽章 H2', t.styles.h2!.includes('#ef7060') && t.styles.h2!.includes('border-radius:4px'));
  check('两端对齐', t.styles.root!.includes('justify'));
  check('主题可校验', validateTheme(t) === null);
  check('阅读主题保留楷体与仿宋', BUILTIN_THEMES.filter(t => t.category === 'reading').length === 4
    && BUILTIN_THEMES.find(t => t.name === '朱笔小笺')!.styles.root.includes('KaiTi')
    && BUILTIN_THEMES.find(t => t.name === '仿宋札记')!.styles.root.includes('FangSong'));
  check('三类主题均可用且名称唯一', new Set(BUILTIN_THEMES.map(t => t.name)).size === 12 &&
    BUILTIN_THEMES.filter(t => t.category === 'world').length === 4 &&
    BUILTIN_THEMES.filter(t => t.category === 'art').length === 4 && BUILTIN_THEMES.every(t => !validateTheme(t)));
  check('西文优先，中文回退到楷体', BUILTIN_THEMES.find(t => t.name === '月桂手抄本')!.styles.root.includes('"Times New Roman", KaiTi'));
}

{
  const source = String.raw`\begin{theorem}\label{t}甲\end{theorem}
\begin{lemma}[有限测度空间上的代数等式]\label{l}乙\end{lemma}
\begin{proof}略。\end{proof}
\begin{theorem*}略。\end{theorem*}
\begin{definition}\label{d}丙\end{definition}
\begin{example}\label{e}丁\end{example}
见\autoref{l}和\autoref{e}。`;
  const shared = md.render(latexToMarkdown(source).markdown);
  check('默认共用编号，副标题在同一个标签里', shared.includes('<strong>引理 2（有限测度空间上的代数等式）</strong>') && shared.includes('>引理 2</a>'), shared);
  check('证明、星号环境不计数', shared.includes('>例 4</a>') && shared.includes('定义 3'));
  const separate = latexToMarkdown(source, { mode:'separate', groups:'' }).markdown;
  check('按环境分别计数', separate.includes('引理 1') && separate.includes('定义 1') && separate.includes('>例 1</a>'));
  const grouped = latexToMarkdown(source, { mode:'groups', groups:'theorem lemma\ndefinition,example' }).markdown;
  check('两组独立编号且引用一致', grouped.includes('>引理 2</a>') && grouped.includes('定义 1') && grouped.includes('>例 2</a>'));
  const custom = latexToMarkdown(String.raw`\newtheorem{thm}{定理}[section]\newtheorem{lem}[thm]{引理}
\section{节}\begin{thm}甲\end{thm}\begin{lem}乙\end{lem}\begin{example}丙\end{example}`, {mode:'source',groups:''}).markdown;
  check('按原稿共享计数器和分节', custom.includes('定理 1.1') && custom.includes('引理 1.2') && custom.includes('例 1'));
}

import { documentOutline, publicationChecks } from '../src/core/workbench';
{
  const headings = documentOutline('# 正文\n~~~ts\n## 示例\n~~~\n## 第二节\n**定理 1**', false);
  check('大纲跳过围栏代码并保留实际行号', headings.map(h => h.line).join() === '0,4,5');
  const tex = documentOutline('% \\section{注释}\n\\section*{第一节}\n\\begin{theorem}[紧性]', true);
  check('识别星号章节和定理名', tex.length === 2 && tex[1].title === '定理 紧性');
  const checks = publicationChecks('\\label{a}\n\\cref{a,b}\n\\label{a}\n![图](pic.png)', [
    '重复标签: a', '交叉引用: 请核对标签：b', '检测到 1 个本地路径图片（pic.png）：请上传。', '已将 2 个外部链接转为文末参考链接']);
  check('定位重复标签和多目标引用', checks[0].targets.join() === '0,2' && checks[1].targets.join() === '1');
  check('定位本地图片并区分提示', checks[2].targets.join() === '3' && checks[3].info);
}

import { changedLines, readBackup } from '../src/core/library';
{
  const diff = changedLines('开头\n旧稿\n结尾', '开头\n新稿\n补充\n结尾');
  check('历史版本对比折叠相同首尾', diff.start === 2 && diff.before.join() === '旧稿' && diff.after.join() === '新稿,补充');
  const insert = changedLines('甲\n乙', '甲\n丙\n乙');
  check('历史版本识别插入行', insert.start === 2 && !insert.before.length && insert.after.join() === '丙');
  let rejected = false;
  try {
    readBackup(JSON.stringify({ format: 'md2publish-library', version: 1, articles: [{title:'缺少正文'}],
      customThemes: {}, versions: [] }), {}, () => 'fresh');
  } catch { rejected = true; }
  check('拒绝无效备份文章', rejected);
}

{
  const macros = personalMacros('\\newcommand{\\RR}{\\mathbb{R}}\\newcommand{\\pair}[2]{(#1,#2)}\\DeclareMathOperator{\\rankOf}{rank}');
  check('知乎嵌套宏与多参数宏', expandZhihuMacros('\\pair{\\RR}{x_{1}}', macros).tex === '(\\mathbb{R},x_{1})');
  check('知乎算子保留正体', expandZhihuMacros('\\rankOf A', macros).tex === '\\operatorname{rank} A');
  check('缺少参数时保留命令并提示', expandZhihuMacros('\\pair{x}', macros).usedArgMacros.includes('\\pair'));
  check('递归宏终止并提示', expandZhihuMacros('\\loopMe', personalMacros('\\newcommand{\\loopMe}{\\loopMe}')).usedArgMacros.includes('\\loopMe'));
  check('公式偏移跳过行内代码', extractMath('＃ `$x$` $y$').segs[0].offset === 8);
}

console.log(`\n结果：${passed} 通过，${failed} 失败\n`);
if (failed > 0) process.exitCode = 1;
