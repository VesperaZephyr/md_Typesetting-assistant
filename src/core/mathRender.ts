/**
 * LaTeX → SVG / PNG 渲染（公众号用）。
 *
 * 用 MathJax v3 的 fontCache:'none'，让每个 <svg> 自包含全部字形路径，
 * 不依赖共享 <defs> —— 这是粘贴进公众号编辑器后公式不散架的关键。
 */
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { browserAdaptor } from 'mathjax-full/js/adaptors/browserAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';

let texJax: InstanceType<typeof TeX> | null = null;
let svgJax: InstanceType<typeof SVG> | null = null;
let mjDoc: ReturnType<typeof mathjax.document> | null = null;

let activePreamble = '';
function initMathJax(preamble: string) {
  if (mjDoc && preamble === activePreamble) return;
  if (!mjDoc) RegisterHTMLHandler(browserAdaptor());
  activePreamble = preamble;
  texJax = new TeX({ packages: AllPackages.filter(name => name !== 'noerrors' && name !== 'noundefined') });
  svgJax = new SVG({ fontCache: 'none' });
  mjDoc = mathjax.document('', { InputJax: texJax, OutputJax: svgJax });
}

export class MathRenderError extends Error {
  constructor(public tex: string, message: string) {
    super(message);
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

/* 全局缓存：同一公式（含宏前缀）渲染一次后复用，主题切换/重复转换不再重算 */
const SVG_CACHE = new Map<string, string>();
const PNG_CACHE = new Map<string, { dataUrl: string; width: number; height: number; vAlign: number }>();
const SVG_CACHE_LIMIT = 500;
const PNG_CACHE_LIMIT = 200;

function cacheKey(tex: string, display: boolean, preamble: string): string {
  return (display ? 'D' : 'I') + '|' + preamble + '|' + tex;
}

/** MathJax v3 没有 dsfont，\mathds 会渲染成红色报错；按 LaTeX 语义退到 \mathbb。 */
const COMPAT_MACROS: Array<{ test: RegExp; define: string }> = [
  { test: /\\mathds\b/, define: '\\newcommand{\\mathds}[1]{\\mathbb{#1}}' },
];

/** 渲染单个公式为自包含 <svg> 字符串（MathJax 原生 ex 单位）。 */
export function renderTexToSvg(tex: string, display: boolean, mathPreamble = ''): string {
  const key = cacheKey(tex, display, mathPreamble);
  const cached = SVG_CACHE.get(key);
  if (cached) return cached;
  initMathJax(mathPreamble);
  const shim = COMPAT_MACROS.filter((macro) => macro.test.test(tex)).map((macro) => macro.define).join('\n');
  const source = [shim, mathPreamble, tex].filter(Boolean).join('\n');
  let node: HTMLElement | null = null;
  try {
    node = mjDoc!.convert(source, { display }) as HTMLElement | null;
  } catch (e) {
    throw new MathRenderError(tex, e instanceof Error ? e.message : String(e));
  }
  if (!node) throw new MathRenderError(tex, 'MathJax 未返回结果');
  const svg = node.querySelector('svg');
  if (!svg || node.querySelector('[data-mjx-error],[data-mml-node="merror"]')) {
    const errEl = node.querySelector('[data-mjx-error]');
    throw new MathRenderError(tex, errEl?.getAttribute('data-mjx-error') || '未知公式错误');
  }
  const out = svg.cloneNode(true) as SVGSVGElement;
  out.setAttribute('xmlns', SVG_NS);
  out.setAttribute('xmlns:xlink', XLINK_NS);
  // MathJax 内部的 data-* 冗余属性全部去掉，减小体积
  for (const el of Array.from(out.querySelectorAll('[data-c],[data-mjx-error]'))) {
    el.removeAttribute('data-c');
    el.removeAttribute('data-mjx-error');
  }
  const result = new XMLSerializer().serializeToString(out);
  if (SVG_CACHE.size >= SVG_CACHE_LIMIT) SVG_CACHE.clear();
  SVG_CACHE.set(key, result);
  return result;
}

const EX_PX = 8; // MathJax 默认度量：1ex = 0.5em，16px 字号下 1ex = 8px

/** 把 ex 单位换成 px（数字 × EX_PX），用于 PNG 光栅化与兼容性兜底。 */
export function svgExToPx(svg: string): { svg: string; width: number; height: number; vAlign: number } {
  const num = (s: string | null) => {
    if (!s) return 0;
    const m = /(-?[\d.]+)ex/.exec(s);
    return m ? parseFloat(m[1]!) * EX_PX : parseFloat(s) || 0;
  };
  const div = document.createElement('div');
  div.innerHTML = svg;
  const el = div.querySelector('svg')!;
  const svgWidth = el.getAttribute('width');
  // MathJax uses a fluid width for tagged displays and supplies an intrinsic minimum width.
  const width = (svgWidth?.endsWith('%') ? num(el.style.minWidth) : 0) || num(svgWidth);
  const height = num(el.getAttribute('height'));
    const vAlign = num(el.style.verticalAlign || (el.getAttribute('style')?.match(/vertical-align:\s*(-?[\d.]+)ex/)?.[1] ?? null));
  el.setAttribute('width', String(width));
  el.setAttribute('height', String(height));
  el.setAttribute('style', `vertical-align:${vAlign}px`);
  return { svg: el.outerHTML, width, height, vAlign };
}

/** SVG → PNG base64（2 倍超采样，保证清晰度）。 */
export async function svgToPng(svg: string, scale = 2): Promise<{ dataUrl: string; width: number; height: number; vAlign: number }> {
  const { svg: pxSvg, width, height, vAlign } = svgExToPx(svg);
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(pxSvg);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('SVG 光栅化失败'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width * scale));
  canvas.height = Math.max(1, Math.ceil(height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);
  return { dataUrl: canvas.toDataURL('image/png'), width, height, vAlign };
}

/** 公式 → PNG（带缓存，重复导出/切主题不必重新光栅化）。 */
export async function renderTexToPng(
  tex: string,
  display: boolean,
  mathPreamble = '',
): Promise<{ dataUrl: string; width: number; height: number; vAlign: number }> {
  const key = cacheKey(tex, display, mathPreamble);
  const cached = PNG_CACHE.get(key);
  if (cached) return cached;
  const svg = renderTexToSvg(tex, display, mathPreamble);
  const png = await svgToPng(svg);
  if (PNG_CACHE.size >= PNG_CACHE_LIMIT) PNG_CACHE.clear();
  PNG_CACHE.set(key, png);
  return png;
}
