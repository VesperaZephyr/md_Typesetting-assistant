import type { Theme } from './themes';
import { fontStack } from './typography';
import type { MathSeg } from './mathExtract';

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const CLOSING_PUNCTUATION = /^[，。、；：！？）］】》〉」』”’％…,.!?:;]{1,3}/;

/** Keep CJK spacing and punctuation outside the formula SVG/PNG so they inherit the article font. */
export function layoutInlineMath(root: DocumentFragment, segs: MathSeg[]) {
  if (!segs.length) return;
  for (const paragraph of root.querySelectorAll<HTMLElement>('p')) {
    if (!CJK.test(paragraph.textContent ?? '')) continue;
    if (!paragraph.style.lineBreak) paragraph.style.lineBreak = 'strict';
    if (!paragraph.style.getPropertyValue('text-wrap')) paragraph.style.setProperty('text-wrap', 'pretty');
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (text.data.includes('@@MATH') && !text.parentElement?.closest('pre,code,script,style,textarea')) textNodes.push(text);
  }

  for (const node of textNodes) {
    const text = node.data;
    let cursor = 0;
    const output = document.createDocumentFragment();
    for (const match of text.matchAll(/@@MATH(\d+)@@/g)) {
      if (segs[Number(match[1])]?.display !== false) continue;
      const start = match.index;
      const end = start + match[0].length;
      const left = start > 0 ? text.slice(Math.max(0, start - 2), start) : node.previousSibling?.textContent ?? '';
      const right = end < text.length ? text.slice(end) : node.nextSibling?.textContent ?? '';
      const punctuation = CLOSING_PUNCTUATION.exec(text.slice(end))?.[0] ?? '';
      const leftGap = CJK.test(Array.from(left.slice(-2)).pop() ?? '');
      const rightGap = CJK.test(String.fromCodePoint(right.codePointAt(0) ?? 0));
      if (!leftGap && !rightGap && !punctuation) continue;

      const formula = document.createElement('span');
      if (leftGap) formula.style.marginLeft = '0.18em';
      if (rightGap) formula.style.marginRight = '0.18em';
      if (punctuation) formula.style.whiteSpace = 'nowrap';
      formula.textContent = match[0] + punctuation;
      output.append(text.slice(cursor, start), formula);
      cursor = end + punctuation.length;
    }
    if (cursor) {
      output.append(text.slice(cursor));
      node.replaceWith(output);
    }
  }
}

const CARD_COLORS = new Map([
  ['definition', '#0e8070'], ['axiom', '#0e8070'],
  ['theorem', '#3f67c5'], ['lemma', '#157e9a'],
  ['proposition', '#aa641b'], ['corollary', '#b84768'],
  ['example', '#9b572d'], ['question', '#7653a7'],
  ['remark', '#667085'], ['note', '#667085'],
]);

const cardTitles = new Map(Object.entries({
  定义:'definition', 定理:'theorem', 引理:'lemma', 命题:'proposition', 推论:'corollary',
  公理:'axiom', 问题:'question', 例:'example', 评注:'remark', 证明:'proof', 注意:'note',
}));

export function styleTheoremCards(root: DocumentFragment, theme: Theme) {
  const cfg = theme.visualConfig;
  const mode = cfg?.cardStyle ?? 'classic';
  for (const card of root.querySelectorAll<HTMLElement>('blockquote')) {
    const heading = card.querySelector<HTMLElement>(':scope > p:first-child > strong:first-child');
    const label = heading?.textContent?.trim().match(/^(定义|定理|引理|命题|推论|公理|问题|例|评注|证明|注意)(?=$|[\s\d.（(:：])/u);
    const kind = card.dataset.latexTheorem || (mode !== 'classic' && label && cardTitles.get(label[1]));
    if (!kind) continue;
    const color = CARD_COLORS.get(kind) ?? '#526171';
    if (mode !== 'classic' && cfg) {
      const proof = kind === 'proof';
      const accent = mode === 'grid' ? color : cfg.primaryColor;
      const grid = mode === 'grid' && !proof;
      card.style.cssText = 'margin:1.55em 0;border:0;color:' + cfg.textColor + ';font-family:' + fontStack(cfg.fontFamily, cfg.westernFont) + ';';
      if (grid) {
        card.style.cssText += 'padding:.05em 1em .65em;border-radius:5px;background-color:' + color + '0e;'
          + 'background-image:linear-gradient(110deg,white -30%,transparent 98%),linear-gradient(' + color
          + '0c 1px,transparent 1px),linear-gradient(90deg,' + color + '0c 1px,transparent 1px);'
          + 'background-size:100% 100%,14px 14px,14px 14px;';
      } else if (mode === 'rule') {
        card.style.cssText += 'border-left:2px solid ' + accent + ';padding:.05em 0 .05em 1em;';
      } else if (mode === 'tint' && !proof) {
        card.style.cssText += 'padding:.5em 1em;background:' + accent + '0d;';
      } else if (proof && mode !== 'plain') {
        card.style.cssText += 'padding:.4em .95em;border:1px dashed #bdc3c8;';
      }
      for (const para of card.querySelectorAll<HTMLElement>(':scope > p')) {
        para.style.cssText += ';margin:.48em 0;text-indent:0;color:inherit;';
      }
      if (heading) {
        heading.style.cssText = 'font-weight:700;color:' + accent + ';font-family:' + fontStack(cfg.headingFont, cfg.westernFont) + ';margin-right:.35em;';
        if (grid) {
          heading.style.cssText += 'background:' + color + '1a;padding:.18em .6em;border-radius:4px;font-size:.93em;display:inline-block;';
          heading.parentElement!.style.marginTop = '-.85em';
        }
      }
      continue;
    }
    card.style.padding = '0.85em 1em';
    card.style.border = '1px solid ' + color + '66';
    card.style.borderLeftWidth = '4px';
    card.style.borderRadius = '8px';
    card.style.backgroundColor = color + '12';
    if (heading) {
      heading.style.color = '#fff';
      heading.style.backgroundColor = color;
      heading.style.borderRadius = '4px';
      heading.style.padding = '0.12em 0.45em';
    }
  }
}

export function highlightReferenceIssues(root: DocumentFragment) {
  for (const ref of root.querySelectorAll<HTMLElement>('[data-latex-ref-issue]')) {
    const duplicate = ref.dataset.latexRefIssue === 'duplicate';
    ref.style.backgroundColor = duplicate ? '#fff0cf' : '#ffe7ea';
    ref.style.color = duplicate ? '#754600' : '#9f253b';
    ref.style.borderBottom = '1px dashed currentColor';
    ref.style.borderRadius = '3px';
    ref.style.padding = '0 0.2em';
  }
}

function lastProofBlock(block: Element | null): Element | null {
  while (block && /^(OL|UL|LI|BLOCKQUOTE|DIV)$/.test(block.tagName)) {
    const child = block.lastElementChild;
    if (!child) break;
    if (block.tagName === 'LI' && (!/^(P|OL|UL|SECTION|DIV|BLOCKQUOTE)$/.test(child.tagName)
      || child.nextSibling?.textContent?.trim())) break;
    block = child;
  }
  return block;
}

function keepProofEndTogether(marker: HTMLElement) {
  const group = document.createElement('span');
  group.style.whiteSpace = 'nowrap';
  let previous = marker.previousSibling;
  while (previous && (previous.nodeType === Node.TEXT_NODE && !previous.textContent?.trim()
    || previous instanceof HTMLBRElement)) {
    const sibling = previous.previousSibling;
    previous.parentNode?.removeChild(previous);
    previous = sibling;
  }
  marker.before(group);
  if (previous instanceof Text) {
    previous.data = previous.data.trimEnd();
    const tail = /(?:\p{Script=Han}{1,3}|[\p{L}\p{N}]{1,16}|[^\s])\p{P}{0,4}$/u.exec(previous.data);
    if (tail) group.append(previous.splitText(tail.index));
  } else if (previous instanceof Element && /^(SPAN|EM|STRONG|S|U|CODE|A|IMG|SVG)$/i.test(previous.tagName)
    && ((previous.textContent?.length ?? 0) <= 32 || previous.matches('svg,img'))) {
    group.append(previous);
  }
  group.append('\u2060\u00a0', marker);
}

function placeSymbolBesideDisplay(graphic: Element, marker: HTMLElement) {
  const table = document.createElement('table');
  table.setAttribute('role', 'presentation');
  table.style.cssText = 'width:100%;margin:0;border:0;border-collapse:collapse;table-layout:fixed;';
  const row = table.insertRow();
  const left = row.insertCell();
  const center = row.insertCell();
  const right = row.insertCell();
  left.style.cssText = 'width:1.5em;border:0;padding:0;';
  center.style.cssText = 'border:0;padding:0;text-align:center;';
  right.style.cssText = 'width:1.5em;border:0;padding:0;text-align:right;vertical-align:bottom;';
  right.setAttribute('align', 'right');
  right.setAttribute('valign', 'bottom');
  graphic.replaceWith(table);
  center.append(graphic);
  right.append(marker);
}

/** Keep an inline symbol attached to the last text or give a display formula a shared row. */
export function layoutProofEnds(html: string, besideDisplay: boolean): string {
  if (!html.includes('data-proof-end')) return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const marker of template.content.querySelectorAll<HTMLElement>('span[data-proof-end]')) {
    marker.removeAttribute('data-proof-end');
    const paragraph = marker.parentElement;
    const separate = paragraph?.tagName === 'P' && Array.from(paragraph.childNodes).every(
      (node) => node === marker || (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()));
    if (!separate) {
      keepProofEndTogether(marker);
      continue;
    }
    const previous = lastProofBlock(paragraph.previousElementSibling) as HTMLElement | null;
    if (previous && /^(P|LI)$/.test(previous.tagName) && !previous.querySelector(':scope > img[eeimg="2"]')) {
      previous.append(marker);
      paragraph.remove();
      keepProofEndTogether(marker);
    } else if (besideDisplay && previous?.tagName === 'SECTION') {
      const graphic = previous.querySelector(':scope > svg, :scope > img');
      if (graphic) {
        placeSymbolBesideDisplay(graphic, marker);
        paragraph.remove();
      } else {
        paragraph.style.textAlign = 'right';
      }
    } else if (besideDisplay) {
      paragraph.style.textAlign = 'right';
    }
  }
  return template.innerHTML;
}

const ROMAN_VALUES: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };

function romanValue(text: string): number | null {
  const lower = text.toLowerCase();
  if (!/^[ivxlcdm]+$/.test(lower)) return null;
  let total = 0;
  for (let i = 0; i < lower.length; i++) {
    const current = ROMAN_VALUES[lower[i]!]!;
    const next = ROMAN_VALUES[lower[i + 1] ?? ''] ?? 0;
    total += current < next ? -current : current;
  }
  return total > 0 ? total : null;
}

/** 一个标签可能既是字母又是罗马数字（如 i），先列出所有解释，再挑能连续的那个。 */
function labelReadings(label: string): Array<{ type: string; value: number }> {
  const core = label.trim()
    .replace(/^[（(]\s*/, '').replace(/\s*[）)]$/, '')
    .replace(/[.．、:：]$/, '').trim();
  const readings: Array<{ type: string; value: number }> = [];
  if (/^\d{1,4}$/.test(core)) readings.push({ type: '1', value: Number(core) });
  if (/^[a-z]$/.test(core)) readings.push({ type: 'a', value: core.charCodeAt(0) - 96 });
  if (/^[A-Z]$/.test(core)) readings.push({ type: 'A', value: core.charCodeAt(0) - 64 });
  const roman = romanValue(core);
  if (roman !== null) readings.push({ type: core === core.toLowerCase() ? 'i' : 'I', value: roman });
  return readings;
}

/** 找出能解释整组标签的编号体系，用于知乎的原生 `ol[type]`。 */
export function enumerationScheme(labels: string[]): { type: string; start: number } | null {
  const readings = labels.map(labelReadings);
  for (const type of ['1', 'a', 'A', 'i', 'I']) {
    const values = readings.map((options) => options.find((option) => option.type === type)?.value);
    if (values.some((value) => value === undefined)) continue;
    const numbers = values as number[];
    const consecutive = numbers.every((value, index) => index === 0 || value === numbers[index - 1]! + 1);
    if (consecutive) return { type, start: numbers[0]! };
  }
  return null;
}

export type EnumerationMode = 'preview' | 'wechat' | 'zhihu';

const BLOCK_TAGS = new Set([
  'P', 'DIV', 'SECTION', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'FIGURE',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR',
]);
/** 嵌套层级缩进：两个全角空格（知乎保留全角空格，普通空格会被折叠）。 */
const INDENT = '\u3000\u3000';

function nodeHtml(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node as Text).data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  return (node as Element).outerHTML;
}

/** 把一个块级子元素摊成若干文本行：段落按 <br> 断行，列表按项断行。 */
function blockLines(element: Element): string[] {
  if (element.tagName === 'UL' || element.tagName === 'OL') {
    const lines: string[] = [];
    for (const item of Array.from(element.querySelectorAll<HTMLLIElement>(':scope > li'))) {
      for (const part of item.innerHTML.split(/<br\s*\/?>/i)) {
        const text = part.trim();
        if (text) lines.push(text);
      }
    }
    return lines;
  }
  return element.innerHTML.split(/<br\s*\/?>/i).map((part) => part.trim()).filter(Boolean);
}

/**
 * 知乎版列表：压成单个段落 + <br> 换行。
 * 编号写成正文文本（知乎会把 ol 归一化成阿拉伯数字、并丢掉 type/start），
 * 嵌套项用全角空格缩进，整块只占一个段落以免段间距过大。
 */
function flattenListToLines(list: HTMLOListElement, labels: Array<HTMLElement | null>): void {
  const items = Array.from(list.querySelectorAll<HTMLLIElement>(':scope > li'));
  const lines: string[] = [];
  items.forEach((item, index) => {
    const label = labels[index]?.dataset.enumerateLabel ?? '';
    // 先摘掉标签 span：否则它会被当成正文的一部分，导致编号重复。
    for (const stray of Array.from(item.querySelectorAll('span[data-enumerate-label]'))) stray.remove();
    const own: string[] = [];
    const nested: string[] = [];
    let inline = '';
    for (const child of Array.from(item.childNodes)) {
      const element = child.nodeType === Node.ELEMENT_NODE ? (child as Element) : null;
      if (element && BLOCK_TAGS.has(element.tagName)) {
        // 段落算本级内容；列表（含已扁平化的嵌套列表）算下一级，缩进在下面统一加。
        const isList = element.tagName === 'UL' || element.tagName === 'OL'
          || element.hasAttribute('data-list-lines');
        (isList ? nested : own).push(...blockLines(element));
        continue;
      }
      inline += nodeHtml(child);
    }
    const head = inline.trim();
    if (head) own.unshift(head);
    if (own.length) {
      own[0] = (label ? label + ' ' : '') + own[0];
      lines.push(...own);
    } else if (label) lines.push(label);
    for (const line of nested) lines.push(INDENT + line);
  });
  if (!lines.length) {
    list.remove();
    return;
  }
  const paragraph = document.createElement('p');
  // 标记来源，供外层列表判断「这是嵌套列表而不是普通段落」。
  paragraph.setAttribute('data-list-lines', '');
  paragraph.innerHTML = lines.join('<br>');
  list.replaceWith(paragraph);
}

/** The HTML on the clipboard carries visible labels independently of editor CSS or list counters. */
export function layoutEnumerations(html: string, mode: EnumerationMode): string {
  if (!html.includes('data-enumerate-label')) return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  const lists = Array.from(template.content.querySelectorAll<HTMLOListElement>('ol')).reverse();
  for (const list of lists) {
    const items = Array.from(list.querySelectorAll<HTMLLIElement>(':scope > li'));
    const labels = items.map((item) => item.querySelector<HTMLElement>(
      ':scope > span[data-enumerate-label], :scope > p:first-child > span[data-enumerate-label]'));
    if (!labels.length || labels.some((label) => !label)) continue;
    const first = Number(labels[0]?.dataset.enumerateNative);
    const explicit = labels.some((label) => !label?.dataset.enumerateNative) || (mode !== 'preview' && first !== 1);
    // 知乎的引用块只容得下行内内容：块里出现 <ol>/<ul> 时，编辑器会把整个列表提到引用块之外，
    // 定义/定理卡片的正文因此被拦腰截断。所以引用块内的列表不论编号是否自定义，都必须写成文本行。
    const quoted = mode === 'zhihu' && !!list.closest('blockquote');
    if (!explicit && !quoted) {
      if (first !== 1) list.start = first;
      for (const label of labels) label?.remove();
      continue;
    }
    if (mode === 'zhihu') {
      // 知乎编辑器会丢掉 ol 的 type/start 与全部行内 style（实测：`ol[type=i]` 会变成 1. 2.），
      // 所以编号只能用文本表达：整块压成一段，每项一行、行内用 <br> 分隔，嵌套项用全角空格缩进。
      flattenListToLines(list, labels);
      continue;
    }
    for (const label of labels) {
      const value = label!.dataset.enumerateLabel ?? '';
      label!.removeAttribute('data-enumerate-label');
      label!.removeAttribute('data-enumerate-native');
      if (value) {
        label!.textContent = value;
        label!.style.whiteSpace = 'nowrap';
        const next = label!.nextSibling;
        if (!(next?.nodeType === Node.TEXT_NODE && /^[ \t]/.test(next.textContent ?? ''))) label!.after(' ');
      } else label!.remove();
    }
    if (mode === 'preview') {
      list.style.listStyleType = 'none';
      continue;
    }
    const section = document.createElement('section');
    section.setAttribute('role', 'list');
    section.style.cssText = list.style.cssText;
    for (const item of items) {
      const row = document.createElement('section');
      row.setAttribute('role', 'listitem');
      row.style.cssText = item.style.cssText;
      row.append(...Array.from(item.childNodes));
      section.append(row);
    }
    list.replaceWith(section);
  }
  for (const marker of template.content.querySelectorAll<HTMLElement>('[data-enumerate-label]')) {
    // If additional authored HTML prevents list recognition, keep the label as plain text.
    marker.replaceWith(marker.dataset.enumerateLabel ?? '');
  }
  for (const block of template.content.querySelectorAll('[data-list-lines]')) {
    block.removeAttribute('data-list-lines');
  }
  return template.innerHTML;
}
