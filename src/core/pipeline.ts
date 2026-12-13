/**
 * 转换管线总调度：
 *   源文本 →（LaTeX 预处理）→ 数学提取 → Markdown 渲染 → 代码高亮内联
 *         → 主题样式落地 → 平台整理（公众号/知乎）→ 公式标记替换 → 导出 HTML
 */
import { cleanPath, type Assets } from './project';
import { md, renderMarkdownWithSourceLines } from './markdown';
import { layoutInlineMath, styleTheoremCards, highlightReferenceIssues, layoutProofEnds, layoutEnumerations, type EnumerationMode } from './articleLayout';
import { displayMathPlaceholders, extractMath, restoreMath, type MathSeg } from './mathExtract';
import { type Numbering, latexToMarkdown, personalMacros, expandZhihuMacros, PROOF_END_MARKUP } from './latex';
import { renderTexToSvg, renderTexToPng, svgExToPx, svgToPng, MathRenderError } from './mathRender';
import { renderTikzDiagram } from './tikzRender';
import { tidyZhihuMarkup } from './zhihuTidy';
import { applyThemeStyles, type Theme } from './themes';
import {
  escapeAttr, inlineHljsColors, stripClasses, stripStyles,
  diagramFilename, normalizeZhihuQuotes, normalizeZhihuTex, zhihuEquationImg, zhihuEquationText, type ZhihuMathMode,
} from './exporters';

export type Platform = 'wechat' | 'zhihu';
export type InputFormat = 'markdown' | 'latex';
export type WechatMath = 'svg' | 'svg-px' | 'png';

export interface ConvertOptions {
  inputFormat: InputFormat;
  platform: Platform;
  theme: Theme;
  wechatMath: WechatMath;
  zhihuMath: ZhihuMathMode;
  /** 公众号：把外部链接转成文末「参考链接」（公众号正文不允许外链） */
  wechatLinkFootnotes?: boolean;
  /** 知乎：把正文里的 h1 降级为 h2（文章标题通常填在知乎标题栏） */
  zhihuDemoteH1?: boolean;
  assets?: Assets;
  numbering?: Numbering;
  macroSource?: string;
  fitMath?: boolean;
  isCurrent?: () => boolean;
}

export interface FormulaIssue { from: number; to: number; line: number; message: string; error: boolean; width?: number }
export interface ConvertResult {
  issues: FormulaIssue[];
  /** 最终粘贴用 HTML（随平台与公式模式变化） */
  exportHtml: string;
  /** 视觉预览 HTML：始终用当前主题 + SVG 公式，所见即所想 */
  previewHtml: string;
  /** 纯文本（知乎「粘贴 Markdown 文本」模式用，公式保留 $...$） */
  plainText: string;
  warnings: string[];
  stats: { chars: number; mathCount: number; diagramCount: number };
  diagramSvgs: Map<string, string>;
}

async function renderSegDiagram(seg: MathSeg, opts: ConvertOptions, preamble: string,
  warnings: string[], diagramCache: Map<string, string>, order: number,
  downloadable?: Map<string, string>): Promise<string> {
  try {
    if (seg.diagram === 'tikzpicture') throw new Error('普通 tikzpicture 暂不支持');
    const theme = document.createElement('span').style;
    if (opts.platform === 'wechat') theme.cssText = opts.theme.styles['root'] ?? '';
    const ink = theme.color || '#222222';
    const paper = theme.backgroundColor || '#ffffff';
    const key = JSON.stringify([ink, paper, seg.tex]);
    const svg = diagramCache.get(key) ?? renderTikzDiagram(seg.tex, preamble, ink, paper);
    diagramCache.set(key, svg);
    const diagramId = String(order);
    downloadable?.set(diagramId, svg);
    let markup = svg;
    if ((!downloadable && opts.platform === 'zhihu') || (opts.platform === 'wechat' && opts.wechatMath === 'png')) {
      // 知乎会忽略 img 的 width/height，按位图原始像素显示，因此按 3 倍导出才够清晰。
      const png = await svgToPng(svg, opts.platform === 'zhihu' ? 3 : 2);
      markup = '<img alt="交换图 ' + order + '" src="' + png.dataUrl + '" width="' + png.width + '" height="' + png.height
        + '" style="max-width:100%;height:auto;">';
    }
    const zhihu = opts.platform === 'zhihu';
    const controls = downloadable ? '<div>'
      + (zhihu ? '<span>' + diagramFilename(diagramId) + '</span> <button type="button" data-copy-diagram="'
        + diagramId + '">复制 PNG</button> ' : '')
      + '<button type="button" data-save-diagram="' + diagramId + '">下载 PNG</button></div>' : '';
    const exportMarker = zhihu && !downloadable ? ' data-zhihu-diagram="' + diagramId + '"' : '';
    return '<section' + exportMarker + ' style="text-align:center;margin:1.2em 0;overflow-x:auto;">'
      + markup + controls + '</section>';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warnings.push('交换图未能渲染：' + message);
    return '<pre style="white-space:pre-wrap;"><code>' + escapeAttr(seg.raw) + '</code></pre>';
  }
}

function renderSegSvg(seg: MathSeg, preamble: string, unit: 'ex' | 'px', fit = false): string {
  try {
    let svg = renderTexToSvg(seg.tex, seg.display, preamble);
    if (unit === 'px' || (seg.display && fit && svg.includes('width="100%"'))) svg = svgExToPx(svg).svg;
    if (seg.display) {
      const sizing = fit ? 'max-width:100%;height:auto;' : 'max-width:none;';
      svg = /^<svg\b[^>]*\sstyle="/.test(svg)
        ? svg.replace(/^(<svg\b[^>]*?\sstyle=")/, '$1' + sizing)
        : svg.replace('<svg ', '<svg style="' + sizing + '" ');
      return `<section style="text-align:center;margin:1.2em 0;overflow-x:auto;">${svg}</section>`;
    }
    return svg;
  } catch (e) {
    if (e instanceof MathRenderError) throw e;
    throw new MathRenderError(seg.tex, e instanceof Error ? e.message : String(e));
  }
}

function renderSegPng(seg: MathSeg, preamble: string, fit = false) {
  return (async () => {
    try {
      const png = await renderTexToPng(seg.tex, seg.display, preamble);
      const style = `vertical-align:${png.vAlign}px;width:${png.width}px;height:auto;${!seg.display || fit ? 'max-width:100%;' : ''}`;
      const img = `<img src="${png.dataUrl}" style="${style}" alt="公式">`;
      if (seg.display) {
        return `<section style="text-align:center;margin:1.2em 0;overflow-x:auto;">${img}</section>`;
      }
      return img;
    } catch (e) {
      if (e instanceof MathRenderError) throw e;
      throw new MathRenderError(seg.tex, e instanceof Error ? e.message : String(e));
    }
  })();
}

/** 公众号：外部链接转文末「参考链接」；mp.weixin.qq.com 内部链接保持可点击。 */
function applyLinkFootnotes(root: DocumentFragment | HTMLElement, warnings: string[]): void {
  const anchors = Array.from(root.querySelectorAll('a[href]'));
  if (!anchors.length) return;
  const entries: Array<{ url: string; num: number }> = [];
  const seen = new Map<string, number>();
  for (const a of anchors) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href.startsWith('#') || /^https?:\/\/mp\.weixin\.qq\.com\//i.test(href)) continue;
    let num = seen.get(href);
    if (!num) {
      num = entries.length + 1;
      seen.set(href, num);
      entries.push({ url: href, num });
    }
    const marker = document.createElement('span');
    marker.setAttribute('style', 'font-size:80%;color:#888888;');
    marker.textContent = `[${num}]`;
    a.replaceWith(...Array.from(a.childNodes), marker);
  }
  if (!entries.length) return;
  warnings.push(`已将 ${entries.length} 个外部链接转为文末参考链接（公众号正文不支持外链）。`);

  const sec = document.createElement('section');
  sec.setAttribute('style', 'margin-top:2.2em;padding-top:1em;border-top:1px solid #e5e7eb;font-size:13px;color:#666666;line-height:1.7;');
  const title = document.createElement('p');
  title.setAttribute('style', 'margin:0 0 0.5em;font-weight:bold;color:#333333;');
  title.textContent = '参考链接';
  sec.appendChild(title);
  for (const e of entries) {
    const p = document.createElement('p');
    p.setAttribute('style', 'margin:0.25em 0;word-break:break-all;');
    p.textContent = `[${e.num}] ${e.url}`;
    sec.appendChild(p);
  }
  root.appendChild(sec);
}

/** 知乎：正文 h1 降级为 h2（标题通常填在知乎单独的标题栏）。 */
function demoteH1ToH2(root: DocumentFragment | HTMLElement): void {
  for (const h1 of Array.from(root.querySelectorAll('h1'))) {
    const h2 = document.createElement('h2');
    for (const attr of Array.from(h1.attributes)) h2.setAttribute(attr.name, attr.value);
    h2.append(...Array.from(h1.childNodes));
    h1.replaceWith(h2);
  }
}

/** 提示本地相对路径图片（公众号/知乎无法读取） */
function warnLocalImages(html: string, warnings: string[]): void {
  const srcs = Array.from(html.matchAll(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi),
    (match) => match[1] ?? match[2] ?? '');
  const local = [...new Set(srcs.filter((s) => s && !/^(https?:|data:|blob:|\/\/)/i.test(s)))];
  if (local.length) {
    const sample = local.slice(0, 3).join('、');
    warnings.push(`检测到 ${local.length} 个本地路径图片（${sample}）：公众号/知乎无法读取，请先上传图床后替换。`);
  }
}

function conversionCheckpoint(isCurrent?: () => boolean) {
  let deadline = performance.now() + 12;
  const check = () => {
    if (isCurrent?.() === false) throw new DOMException('转换已更新', 'AbortError');
  };
  return () => {
    check();
    if (performance.now() < deadline) return undefined;
    return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
      check();
      deadline = performance.now() + 12;
    });
  };
}

/** 把骨架里的占位符替换成平台公式标记 */
async function substitute(
  skeletonHtml: string,
  segs: MathSeg[],
  opts: ConvertOptions,
  preamble: string,
  warnings: string[],
  diagramCache: Map<string, string>,
  checkpoint: ReturnType<typeof conversionCheckpoint>,
  downloadable?: Map<string, string>,
  report?: (index: number, message: string, error: boolean, width?: number) => void,
): Promise<string> {
  const renderLocally = opts.platform === 'wechat' || downloadable !== undefined;
  const cache = new Map<string, string>();
  // 交换图按出现顺序编号，剪贴板占位与下载文件名都用这个序号。
  const figureOrder = new Map<number, number>();
  let figureCount = 0;
  for (const [index, seg] of segs.entries()) if (seg.diagram) figureOrder.set(index, ++figureCount);
  const renderOne = async (seg: MathSeg, index: number): Promise<string> => {
    if (seg.diagram) {
      return renderSegDiagram(seg, opts, preamble, warnings, diagramCache, figureOrder.get(index) ?? index + 1, downloadable);
    }
    const key = (seg.display ? 'display|' : 'inline|') + seg.tex;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    let markup: string;
    try {
      if (renderLocally) {
        markup = opts.wechatMath === 'svg'
          ? renderSegSvg(seg, preamble, 'ex', opts.fitMath)
          : opts.wechatMath === 'svg-px'
            ? renderSegSvg(seg, preamble, 'px', opts.fitMath)
            : await renderSegPng(seg, preamble, opts.fitMath);
      } else if (opts.zhihuMath === 'eeimg') {
        markup = zhihuEquationImg(seg.tex, seg.display);
      } else {
        markup = escapeAttr(zhihuEquationText(seg.tex, seg.display));
      }
    } catch (e) {
      const msg = e instanceof MathRenderError ? `${e.message}（${seg.tex.slice(0, 40)}…）` : String(e);
      warnings.push(`公式渲染失败: ${msg}`);
      markup = renderLocally
        ? `<span style="color:#e05555;">[公式错误：${escapeAttr(seg.tex)}]</span>`
        : escapeAttr(zhihuEquationText(seg.tex, seg.display));
      return markup;
    }
    cache.set(key, markup);
    return markup;
  };
  // 先异步预渲染所有占位符，再做同步替换（replace 回调不能是 async）
  const rendered = new Map<string, string>();
  for (let i = 0; i < segs.length; i++) {
    const pause = checkpoint();
    if (pause) await pause;
    const seg = segs[i]!;
    const start = warnings.length;
    const markup = await renderOne(seg, i);
    rendered.set(seg.placeholder, markup);
    if (report && !seg.diagram) {
      if (warnings.length > start) report(i, warnings[start], true);
      else if (seg.display) {
        const width = /<svg\b[^>]*?\bwidth="([\d.]+)ex"/.exec(markup) ?? /min-width:\s*([\d.]+)ex/.exec(markup);
        if (width && Number(width[1]) * 8 > 343) {
          const policy = opts.platform === 'zhihu' ? '知乎会重新排版，建议手动拆行。'
            : opts.fitMath ? '已启用等比缩放，请核对字号。' : '可横向滚动，也可在「数学设置」启用缩放。';
          const msg = '行间公式可能超出手机正文宽度（按 343 px 估算）。' + policy;
          warnings.push(msg);
          report(i, msg, false, Math.round(Number(width[1]) * 8));
        }
      }
    }
  }

  // 行间公式独占段落时，把整个 <p> 一起替换为块级标记。
  // 否则会产出非法的 <p><section>…</section></p>，公众号解析时可能多出空行。
  let html = skeletonHtml;
  if (renderLocally || segs.some((seg) => seg.diagram)) {
    html = html.replace(/<p(?:\s[^>]*)?>\s*@@MATH(\d+)@@\s*<\/p>/g, (m0, idx: string) => {
      const seg = segs[Number(idx)];
      const markup = rendered.get('@@MATH' + idx + '@@');
      if (!seg?.display || !markup || (!renderLocally && !seg.diagram)) return m0;
      const sourceLines = /^<p[^>]* (data-source-lines="\d+:\d+")/.exec(m0)?.[1];
      return sourceLines ? markup.replace(/^<section\b/, '<section ' + sourceLines) : markup;
    });
  }
  html = html.replace(/@@MATH(\d+)@@/g, (m0, idx) => rendered.get('@@MATH' + idx + '@@') ?? m0);
  const mode: EnumerationMode = downloadable !== undefined ? 'preview'
    : opts.platform === 'zhihu' ? 'zhihu' : 'wechat';
  return layoutEnumerations(layoutProofEnds(html, renderLocally), mode);
}

/**
 * 主入口。
 */
export async function convert(source: string, opts: ConvertOptions): Promise<ConvertResult> {
  const checkpoint = conversionCheckpoint(opts.isCurrent);
  const warnings: string[] = [];
  let skeleton = source;
  let segs: MathSeg[] = [];
  let preamble = '';
  let mathMacros: ReturnType<typeof latexToMarkdown>['macros'] = [];

  if (opts.inputFormat === 'latex') {
    const r = latexToMarkdown(source, opts.numbering);
    skeleton = r.markdown;
    segs = r.segs;
    preamble = r.preamble;
    mathMacros = r.macros;
    warnings.push(...r.warnings);
  } else {
    const r = extractMath(source);
    skeleton = r.text;
    segs = r.segs;
  }

  if (opts.macroSource) {
    const local = new Set(mathMacros.map(m => m.name));
    const shared = personalMacros(opts.macroSource).filter(m => !local.has(m.name));
    mathMacros = [...shared, ...mathMacros];
    preamble = mathMacros.map(m => m.def).join('\n');
  }
  const issues: FormulaIssue[] = [];
  let originals: MathSeg[] | undefined;
  let scanned = 0, line = 0;
  function report(index: number, message: string, error: boolean, width?: number) {
    const seg = segs[index];
    let from = seg.offset;
    if (opts.inputFormat === 'latex') {
      originals ??= extractMath(source).segs;
      const original = originals[index];
      from = original?.raw === seg.raw ? original.offset : source.indexOf(seg.raw);
    }
    if (from === undefined || from < 0) return;
    if (from < scanned) { scanned = 0; line = 0; }
    while (scanned < from) if (source[scanned++] === '\n') line++;
    issues.push({ from, to: from + seg.raw.length, message, error, line, width });
  }

  let baseHtml = opts.inputFormat === 'markdown' ? renderMarkdownWithSourceLines(skeleton, segs)
    : md.render(skeleton, { displayMathPlaceholders: displayMathPlaceholders(segs) });
  const diagramCount = segs.filter((seg) => seg.diagram).length;
  const diagramCache = new Map<string, string>();
  const diagramSvgs = new Map<string, string>();
  if (opts.assets && Object.keys(opts.assets).length) {
    const images = document.createElement('template');
    images.innerHTML = baseHtml;
    let count = 0;
    for (const img of images.content.querySelectorAll('img[src]')) {
      let path = img.getAttribute('src')!;
      if (/^(?:[a-z]+:|\/\/)/i.test(path)) continue;
      try { path = decodeURIComponent(path); } catch { /* literal % */ }
      const name = cleanPath(path);
      if (!Object.prototype.hasOwnProperty.call(opts.assets, name)) continue;
      img.setAttribute('src', opts.assets[name]);
      if (opts.platform === 'zhihu') img.setAttribute('data-local-picture', name);
      count++;
    }
    if (count && opts.platform === 'zhihu') warnings.push('已匹配 ' + count + ' 张本地图片。知乎富文本使用文件名占位，请从「图表与资源」复制图片粘贴。');
    baseHtml = images.innerHTML;
  }
  warnLocalImages(baseHtml, warnings);
  const afterParsing = checkpoint();
  if (afterParsing) await afterParsing;

  /* ---- 视觉预览：主题 + SVG 公式，与平台无关 ---- */
  const previewTpl = document.createElement('template');
  previewTpl.innerHTML = baseHtml;
  inlineHljsColors(previewTpl.content, opts.theme);
  const themeWarnings = applyThemeStyles(previewTpl.content, opts.theme);
  warnings.push(...themeWarnings);
  layoutInlineMath(previewTpl.content, segs);
  styleTheoremCards(previewTpl.content, opts.theme);
  const wechatTpl = opts.platform === 'wechat' ? previewTpl.cloneNode(true) as HTMLTemplateElement : undefined;
  highlightReferenceIssues(previewTpl.content);
  stripClasses(previewTpl.content, { keepSourceLines: true });
  if (opts.platform === 'wechat' && opts.wechatLinkFootnotes) {
    applyLinkFootnotes(previewTpl.content, warnings);
  }
  const previewWrap = document.createElement('section');
  previewWrap.setAttribute('style', opts.theme.styles['root'] || '');
  previewWrap.append(...Array.from(previewTpl.content.childNodes));
  const previewSkeletonHtml = previewWrap.outerHTML;
  let previewHtml: string;
  try {
    previewHtml = await substitute(previewSkeletonHtml, segs, { ...opts, wechatMath: 'svg' }, preamble, warnings, diagramCache, checkpoint, diagramSvgs, report);
  } catch {
    previewHtml = previewSkeletonHtml;
  }
  const afterPreview = checkpoint();
  if (afterPreview) await afterPreview;

  /* ---- 导出 HTML：随平台变化 ---- */
  let exportHtml: string;
  let exportSegs = segs;
  if (wechatTpl) {
    const tpl = wechatTpl;
    if (tpl.content.querySelector('a[href^="#latex-ref-"]')) {
      warnings.push('公众号手机预览中的文内锚点不能可靠跳转，复制到公众号时会保留引用编号。排版助手预览和下载的 HTML 可点击跳转。');
    }
    stripClasses(tpl.content);
    if (opts.wechatLinkFootnotes) {
      applyLinkFootnotes(tpl.content, warnings);
    }
    const wrap = document.createElement('section');
    wrap.setAttribute('style', opts.theme.styles['root'] || '');
    wrap.append(...Array.from(tpl.content.childNodes));
    exportHtml = await substitute(wrap.outerHTML, segs, opts, preamble, warnings, diagramCache, checkpoint);
  } else {
    const tpl = document.createElement('template');
    tpl.innerHTML = baseHtml;
    // 知乎自带排版，只保留语义结构与公式标记
    stripStyles(tpl.content);
    stripClasses(tpl.content, {
      keepClass: (el, cls) => cls === 'content_image' && el.tagName === 'IMG',
    });
    // 知乎会把文内片段当成普通链接，显示链接图标且无法跳到导出的锚点。
    for (const link of tpl.content.querySelectorAll('a[href^="#latex-ref-"]')) {
      link.replaceWith(...Array.from(link.childNodes));
    }
    if (opts.zhihuDemoteH1) demoteH1ToH2(tpl.content);
    // 知乎公式不经过 MathJax，宏需要文本展开
    exportSegs = segs.map((seg) => {
      if (seg.diagram) return seg;
      const { tex, usedArgMacros } = expandZhihuMacros(seg.tex, mathMacros);
      if (usedArgMacros.length) {
        warnings.push(`宏 ${[...new Set(usedArgMacros)].join(' ')} 未能安全展开，请在知乎发布前手动展开`);
      }
      return { ...seg, tex: normalizeZhihuTex(tex) };
    });
    tpl.innerHTML = await substitute(tpl.innerHTML, exportSegs, opts, preamble, warnings, diagramCache, checkpoint);
    normalizeZhihuQuotes(tpl.content);
    // 知乎会按自己的规则补救未知结构，补救出来的就是空行与错位；这里先压平再交出去。
    exportHtml = tidyZhihuMarkup(tpl.innerHTML);
    if (tpl.content.querySelector('table')) {
      warnings.push('知乎对表格支持有限：会保留行列结构，但列宽与边框由它自己的样式决定，宽表可能被压缩，必要时改成图片。');
    }
    // 实测：知乎的表格单元格不接收图片，单元格里的公式图片被丢掉、只剩 alt 文字
    // （$H$ 变成 H，$T^*$ 变成 T^*）。这类表格要在知乎里显示公式，只能整表转成图片。
    if (/<t[dh][^>]*>(?:(?!<\/t[dh]>)[\s\S])*<img/i.test(exportHtml)) {
      warnings.push('知乎会丢掉表格单元格里的图片（公式图片只剩替代文字，例如 $H$ 显示为 H）。表格里要放公式，请把整张表转成图片，或直接把单元格写成文字。');
    }
    if (diagramSvgs.size) {
      warnings.push('知乎不接受 base64 图片：实测把带 data URI 的图粘贴进去，整块显示「图片导入失败，请重新上传」。所以复制出来的正文里交换图只是占位行「【交换图 N】」，请在预览里点该图的「复制 PNG」，回到知乎选中占位行粘贴；「更多 → 下载交换图 ZIP」可一次取走全部图片。');
    }
  }

  /* ---- 纯文本（知乎 Markdown 直贴模式） ---- */
  // 锚点与 <a> 只在网页里有用；纯文本模式要把它们还原成可读编号，否则粘贴后会出现原始 HTML。
  const plainSource = skeleton
    .split(PROOF_END_MARKUP).join('∎')
    .replace(/<span[^>]*\bid="latex-ref-[^"]*"[^>]*>\s*<\/span>/g, '')
    .replace(/<span[^>]*\bdata-latex-ref-issue="[^"]*"[^>]*>\s*(\?\?)\s*<\/span>/g, '$1')
    .replace(/<a\b[^>]*>([\s\S]*?)<\/a>/g, '$1')
    .replace(
      /^([ \t>]*)\d+\.[ \t]+<span data-enumerate-label="([^"]*)" data-enumerate-native="(\d*)"><\/span>[ \t]*/gm,
      (_match, indent: string, label: string, native: string) => indent + (native ? native + '.' : label
        .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')) + ' ',
    );
  const plainText = restoreMath(plainSource, exportSegs, (seg) =>
    seg.diagram ? seg.raw : zhihuEquationText(seg.tex, seg.display)
  );

  return {
    exportHtml,
    previewHtml,
    plainText,
    issues, warnings: [...new Set(warnings)],
    stats: { chars: source.length, mathCount: segs.length - diagramCount, diagramCount },
    diagramSvgs,
  };
}
