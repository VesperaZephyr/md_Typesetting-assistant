/**
 * 知乎富文本粘贴前的结构整理。
 *
 * 知乎编辑器只稳定认识少量语义标签（p / h1–h6 / blockquote / ol / ul / li / pre /
 * code / img / strong / em / a / br / hr）。遇到 <section>、<div>、段落里套块级元素、
 * 只含锚点的空段落、段首段尾的 <br>、块与块之间的换行空白时，它会按自己的规则补救，
 * 补救的结果就是用户看到的多余空行、列表被拆散、公式前后多出间距。
 *
 * 这里把导出的 HTML 压成知乎自己产出的那种扁平结构，再交给剪贴板。
 */

const BLOCK_TAGS = new Set([
  'P', 'DIV', 'SECTION', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'PRE', 'TABLE',
  'FIGURE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR',
]);

const INLINE_ONLY_OK = new Set(['IMG', 'SVG', 'BR', 'HR', 'VIDEO', 'AUDIO']);

function isBlock(el: Element): boolean {
  return BLOCK_TAGS.has(el.tagName);
}

function insidePre(el: Element): boolean {
  return !!el.closest('pre,code');
}

/** 段落里是否有可见内容（文字、图片、公式、表格、代码）。 */
function hasVisibleContent(el: Element): boolean {
  if (el.querySelector('img,svg,video,audio,table,pre,hr')) return true;
  return (el.textContent ?? '').trim().length > 0;
}

/**
 * <section> / <div> / <figure>：知乎没有对应样式，留着只会被它按未知块处理。
 * 只含行内内容 → 换成 <p>；含块级子元素 → 拆掉外壳，把子元素交给上一层。
 */
function flattenContainers(root: DocumentFragment): void {
  for (const el of Array.from(root.querySelectorAll('section,div,figure'))) {
    if (!el.parentNode || insidePre(el)) continue;
    const rows = el.getAttribute('role') === 'list'
      ? Array.from(el.children).filter((child) => child.getAttribute('role') === 'listitem') : [];
    if (rows.length) {
      // 公众号的「显式编号列表」结构，知乎退回成原生列表（标签已写成行内文字）。
      const list = document.createElement('ul');
      for (const row of rows) {
        const item = document.createElement('li');
        item.append(...Array.from(row.childNodes));
        for (const paragraph of Array.from(item.querySelectorAll(':scope > p'))) {
          paragraph.replaceWith(...Array.from(paragraph.childNodes));
        }
        list.append(item);
      }
      el.replaceWith(list);
      continue;
    }
    if (Array.from(el.children).some(isBlock)) {
      el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    const paragraph = document.createElement('p');
    for (const attr of Array.from(el.attributes)) {
      if (attr.name === 'style' || attr.name === 'class' || attr.name === 'role') continue;
      paragraph.setAttribute(attr.name, attr.value);
    }
    paragraph.append(...Array.from(el.childNodes));
    el.replaceWith(paragraph);
  }
}

/** 列表项里的 <p> 会在知乎里多出一段间距，只保留行内内容。 */
function unwrapParagraphsInItems(root: DocumentFragment): void {
  for (const item of Array.from(root.querySelectorAll('li'))) {
    for (const paragraph of Array.from(item.querySelectorAll(':scope > p'))) {
      if (Array.from(paragraph.children).some(isBlock)) continue;
      paragraph.replaceWith(...Array.from(paragraph.childNodes));
    }
  }
}

/** 删掉文本节点首尾的空白；整节点都是空白时直接移除。全角空格（U+3000）是排版缩进，保留。 */
function trimTextEdge(node: Node | null, side: 'start' | 'end'): boolean {
  if (!node || node.nodeType !== Node.TEXT_NODE) return false;
  const text = node.textContent ?? '';
  const trimmed = side === 'start' ? text.replace(/^[ \t\r\n\u00a0]+/, '') : text.replace(/[ \t\r\n\u00a0]+$/, '');
  if (trimmed === text) return false;
  if (!trimmed) {
    node.parentNode?.removeChild(node);
    return true;
  }
  node.textContent = trimmed;
  return false;
}

/** 段首、段尾的 <br> 与首尾空白都会变成空行或行首缩进。 */
function trimBlockEdges(root: DocumentFragment): void {
  const blocks = Array.from(root.querySelectorAll('p,li,blockquote,h1,h2,h3,h4,h5,h6,figcaption'));
  for (const block of blocks) {
    if (insidePre(block)) continue;
    while (block.firstChild) {
      const first = block.firstChild;
      if (first.nodeName === 'BR') { first.parentNode?.removeChild(first); continue; }
      if (trimTextEdge(first, 'start')) continue;
      break;
    }
    while (block.lastChild) {
      const last = block.lastChild;
      if (last.nodeName === 'BR') { last.parentNode?.removeChild(last); continue; }
      if (trimTextEdge(last, 'end')) continue;
      break;
    }
  }
  // <br> 两侧的空白会在换行后留下行首/行尾空格。
  for (const br of Array.from(root.querySelectorAll('br'))) {
    trimTextEdge(br.previousSibling, 'end');
    trimTextEdge(br.nextSibling, 'start');
  }
}

/**
 * 知乎的引用块只装行内内容；块内多个 <p> 会被它拆成带段间距的多段。
 * 定理卡片的「标题 + 正文」正好是这种结构，合并成单段、用 <br> 换行才紧凑。
 */
function compactQuotes(root: DocumentFragment): void {
  for (const quote of Array.from(root.querySelectorAll('blockquote'))) {
    const paragraphs = Array.from(quote.children);
    if (!paragraphs.length || !paragraphs.every((el) => el.tagName === 'P')) continue;
    if (paragraphs.some((p) => p.querySelector('p,div,section,ul,ol,blockquote,pre,table,h1,h2,h3,h4,h5,h6'))) continue;
    const content = document.createDocumentFragment();
    for (const [index, paragraph] of paragraphs.entries()) {
      if (index) content.append(document.createElement('br'));
      content.append(...Array.from(paragraph.childNodes));
    }
    quote.replaceChildren(content);
  }
}

/** 只放锚点的空段落：锚点并到相邻段落，段落本身删掉（否则就是一个空行）。 */
function pruneEmptyBlocks(root: DocumentFragment): void {
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const el of Array.from(root.querySelectorAll('p'))) {
      if (!el.parentNode || hasVisibleContent(el)) continue;
      const anchors = Array.from(el.querySelectorAll('span[id],a[id]'));
      let host = el.previousElementSibling;
      while (host && !hasVisibleContent(host)) host = host.previousElementSibling;
      // 知乎里文内链接会被清掉，锚点只在段落内部才有意义；否则直接丢弃。
      if (host && /^(P|LI|H[1-6]|TD|TH)$/.test(host.tagName)) {
        for (const anchor of anchors) host.append(anchor);
      }
      el.remove();
      changed = true;
    }
    if (!changed) break;
  }
}

/** 空的行内壳子（<span></span>）同样会被折成一个空位。 */
function pruneEmptyInline(root: DocumentFragment): void {
  for (const el of Array.from(root.querySelectorAll('span,a'))) {
    if (insidePre(el)) continue;
    if (el.textContent) continue;
    if (el.querySelector('img,svg')) continue;
    // 知乎不认文内锚点：只剩 id 的空 <span> 留着只会把空白切开。列表项等块级锚点保留。
    el.remove();
  }
}

/**
 * 块与块之间、块首块尾的空白文本节点会被知乎渲染成空行或多余空格。
 * 段落内部的空白（英文换行产生的空格）保持不动。
 */
function collapseBlockWhitespace(root: DocumentFragment): void {
  const containers: Element[] = [root as unknown as Element,
    ...Array.from(root.querySelectorAll('blockquote,li,td,th,ol,ul'))];
  for (const container of containers) {
    for (const child of Array.from(container.childNodes)) {
      if (child.nodeType !== Node.TEXT_NODE || child.textContent?.trim()) continue;
      const previous = child.previousSibling;
      const next = child.nextSibling;
      const atEdge = !previous || !next;
      // 只有块级相邻（或位于容器首尾）的空白才是排版噪声；行内元素之间的空格必须留下。
      const besideBlock = (previous?.nodeType === Node.ELEMENT_NODE && isBlock(previous as Element))
        || (next?.nodeType === Node.ELEMENT_NODE && isBlock(next as Element));
      if (atEdge || besideBlock) child.parentNode?.removeChild(child);
    }
    // 块级元素紧邻的文本节点，尾部/首部的换行同样只是缩进痕迹。
    for (const child of Array.from(container.children)) {
      if (!isBlock(child)) continue;
      trimTextEdge(child.previousSibling, 'end');
      trimTextEdge(child.nextSibling, 'start');
    }
  }
  for (const paragraph of Array.from(root.querySelectorAll('p,h1,h2,h3,h4,h5,h6'))) {
    if (insidePre(paragraph)) continue;
    const trim = (node: Node | null) => {
      if (node && node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) node.parentNode?.removeChild(node);
    };
    trim(paragraph.firstChild);
    trim(paragraph.lastChild);
  }
}

/** 裸露在块级位置的图片/公式会被并进相邻段落，包一层 <p> 更稳。 */
function wrapLooseMedia(root: DocumentFragment): void {
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (!INLINE_ONLY_OK.has(el.tagName)) continue;
    if (el.tagName === 'BR' || el.tagName === 'HR') continue;
    const paragraph = document.createElement('p');
    el.replaceWith(paragraph);
    paragraph.append(el);
  }
}

/** 知乎富文本导出的收尾整理。 */
export function tidyZhihuMarkup(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const root = template.content;
  flattenContainers(root);
  unwrapParagraphsInItems(root);
  compactQuotes(root);
  pruneEmptyInline(root);
  // 删掉空壳后会留下相邻的文本节点，先合并，否则行首空白会藏在第二段里。
  root.normalize();
  trimBlockEdges(root);
  pruneEmptyBlocks(root);
  collapseBlockWhitespace(root);
  wrapLooseMedia(root);
  return template.innerHTML;
}
