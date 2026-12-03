import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js/lib/common';
import { displayMathPlaceholders, type MathSeg } from './mathExtract';

/** 独立的 markdown-it 实例：开启 html 透传，关闭会「自作聪明」的排版替换。 */
export const md: MarkdownIt = new MarkdownIt({
  html: true,
  linkify: true,
  breaks: false,
  typographer: false,
  highlight(str, lang) {
    if (lang) {
      const language = hljs.getLanguage(lang) ? lang : undefined;
      if (language) {
        try {
          return `<pre><code class="hljs language-${language}">${hljs.highlight(str, { language }).value}</code></pre>\n`;
        } catch { /* fallthrough */ }
      }
      // 无法识别的语言：保留 language 标记，交给平台处理
      return `<pre><code class="language-${lang}">${md.utils.escapeHtml(str)}</code></pre>\n`;
    }
    return `<pre><code>${md.utils.escapeHtml(str)}</code></pre>\n`;
  },
});

/** 阻止 markdown-it 自动把裸链接包成 <a> 时加多余属性，保持输出干净。 */
md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
  const token = tokens[idx]!;
  const href = token.attrGet('href');
  token.attrSet('href', href || '');
  return self.renderToken(tokens, idx, options);
};

md.block.ruler.before('paragraph', 'display_math', (state, start, _end, silent) => {
  const text = state.src.slice(state.bMarks[start]! + state.tShift[start]!, state.eMarks[start]!).trim();
  if (!(state.env.displayMathPlaceholders as Set<string> | undefined)?.has(text)) return false;
  if (silent) return true;
  const token = state.push('display_math', 'p', 0);
  token.block = true;
  token.content = text;
  token.map = [start, start + 1];
  state.line = start + 1;
  return true;
}, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });

md.renderer.rules.display_math = (tokens, index, _options, _env, renderer) => {
  const token = tokens[index]!;
  return '<p' + renderer.renderAttrs(token) + '>' + token.content + '</p>\n';
};

/**
 * 行间公式夹在正文行中时（例如「能量 $$E=mc^2$$ 与质量有关」），默认会生成
 * `<p>能量 <section>…</section> 与质量有关</p>`：`<p>` 里嵌块级 `<section>` 是非法结构，
 * 微信和知乎解析器会各自补救，导致多出空行或段落被拆散。
 * 这里在行内解析之前把段落拆成「前文 / 公式块 / 后文」三段，让公式独立成块。
 */
md.core.ruler.before('inline', 'split_inline_display_math', (state) => {
  const display = state.env.displayMathPlaceholders as Set<string> | undefined;
  if (!display?.size) return;
  const output: typeof state.tokens = [];
  let split = false;
  for (let i = 0; i < state.tokens.length; i++) {
    const open = state.tokens[i]!;
    const inline = state.tokens[i + 1];
    const close = state.tokens[i + 2];
    if (open.type !== 'paragraph_open' || open.level !== 0
      || inline?.type !== 'inline' || close?.type !== 'paragraph_close') {
      output.push(open);
      continue;
    }
    const parts: Array<{ text?: string; math?: string }> = [];
    let cursor = 0;
    for (const match of inline.content.matchAll(/@@MATH(\d+)@@/g)) {
      if (!display.has(match[0])) continue;
      if (match.index > cursor) parts.push({ text: inline.content.slice(cursor, match.index) });
      parts.push({ math: match[0] });
      cursor = match.index + match[0].length;
    }
    if (!parts.length) {
      output.push(open);
      continue;
    }
    if (cursor < inline.content.length) parts.push({ text: inline.content.slice(cursor) });
    for (const part of parts) {
      if (part.text !== undefined) {
        if (!part.text.trim()) continue;
        const paragraph = new state.Token('paragraph_open', 'p', 1);
        paragraph.block = true;
        paragraph.map = open.map;
        const text = new state.Token('inline', '', 0);
        text.content = part.text.trim();
        text.map = inline.map;
        text.level = 1;
        text.children = [];
        const paragraphEnd = new state.Token('paragraph_close', 'p', -1);
        paragraphEnd.block = true;
        output.push(paragraph, text, paragraphEnd);
      } else if (part.math) {
        const math = new state.Token('display_math', 'p', 0);
        math.block = true;
        math.content = part.math;
        math.map = inline.map;
        output.push(math);
      }
    }
    split = true;
    i += 2;
  }
  if (split) state.tokens = output;
});

/**
 * 中文段落里的换行不该变成空格。
 * Markdown 的软换行默认输出一个空白，HTML 里会显示成「中文 中文」这样的空隙；
 * 知乎与公众号都会把它当成正文里的真实空格。这里只在两侧涉及中日韩文字时去掉它。
 */
const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const MATH_PLACEHOLDER_ONLY = /@@MATH\d+@@/g;

function edgeChar(children: Array<{ type: string; content: string }>, from: number, step: -1 | 1): string | null {
  for (let i = from; i >= 0 && i < children.length; i += step) {
    const token = children[i];
    if (!token) return null;
    if (token.type === 'softbreak' || token.type === 'hardbreak') return null;
    if (token.type !== 'text') return null;
    const text = token.content.replace(MATH_PLACEHOLDER_ONLY, '');
    const trimmed = step === -1 ? text.trimEnd() : text.trimStart();
    if (!trimmed) continue;
    const chars = Array.from(trimmed);
    return step === -1 ? chars[chars.length - 1]! : chars[0]!;
  }
  return null;
}

md.core.ruler.after('inline', 'cjk_softbreak', (state) => {
  for (const token of state.tokens) {
    const children = token.children;
    if (token.type !== 'inline' || !children) continue;
    for (let i = 0; i < children.length; i++) {
      const child = children[i]!;
      if (child.type !== 'softbreak') continue;
      const before = edgeChar(children, i - 1, -1);
      const after = edgeChar(children, i + 1, 1);
      if (!before || !after) continue;
      if (!CJK_CHAR.test(before) && !CJK_CHAR.test(after)) continue;
      child.type = 'text';
      child.content = '';
      child.markup = '';
    }
  }
});

md.block.ruler.before('reference', 'article_footnote_definition', (state, line, end, silent) => {
  if (state.sCount[line]! - state.blkIndent >= 4) return false;
  const content = state.src.slice(state.bMarks[line]! + state.tShift[line]!, state.eMarks[line]!);
  const definition = /^\[\^([^\s\[\]]+)\]:[ \t]*(.*)$/.exec(content);
  if (!definition) return false;
  if (silent) return true;
  const parts = [definition[2]!];
  let next = line + 1;
  while (next < end && state.sCount[next]! - state.blkIndent >= 4 && !state.isEmpty(next)) {
    parts.push(state.src.slice(state.bMarks[next]! + state.tShift[next]!, state.eMarks[next]!));
    next++;
  }
  const definitions: Map<string, string> = state.env.articleFootnotes ??= new Map();
  if (!definitions.has(definition[1]!)) definitions.set(definition[1]!, parts.join('\n'));
  state.line = next;
  return true;
}, { alt: ['paragraph', 'reference'] });

md.inline.ruler.before('link', 'article_footnote_reference', (state, silent) => {
  if (state.src[state.pos] !== '[' || state.src[state.pos + 1] !== '^') return false;
  const reference = /^\[\^([^\s\[\]]+)\]/.exec(state.src.slice(state.pos));
  const definitions: Map<string, string> | undefined = state.env.articleFootnotes;
  if (!reference || !definitions?.has(reference[1]!)) return false;
  if (!silent) {
    const order: Map<string, number> = state.env.articleFootnoteOrder ??= new Map();
    const id = reference[1]!;
    if (!order.has(id)) order.set(id, order.size + 1);
    const number = order.get(id)!;
    state.push('html_inline', '', 0).content =
      '<sup><a href="#latex-ref-footnote-' + number + '">[' + number + ']</a></sup>';
  }
  state.pos += reference[0].length;
  return true;
});

md.core.ruler.after('inline', 'article_footnotes', (state) => {
  const order: Map<string, number> | undefined = state.env.articleFootnoteOrder;
  if (!order?.size) return;
  const definitions: Map<string, string> = state.env.articleFootnotes;
  const notes = Array.from(order, ([id, number]) => '<li id="latex-ref-footnote-' + number + '"><p>'
    + state.md.renderInline(definitions.get(id)!) + '</p></li>');
  const token = new state.Token('html_block', '', 0);
  token.block = true;
  token.content = '<section><p><strong>脚注</strong></p><ol>' + notes.join('') + '</ol></section>\n';
  state.tokens.push(token);
});

/** Map rendered Markdown blocks back to source lines, including formulas spanning multiple lines. */
export function renderMarkdownWithSourceLines(skeleton: string, segs: MathSeg[]): string {
  const lines = [0];
  for (const line of skeleton.split('\n')) {
    let originalLines = 1;
    for (const match of line.matchAll(/@@MATH(\d+)@@/g)) {
      const raw = segs[Number(match[1])]?.raw;
      if (raw) originalLines += raw.split('\n').length - 1;
    }
    lines.push(lines[lines.length - 1]! + originalLines);
  }
  const env = { displayMathPlaceholders: displayMathPlaceholders(segs) };
  const tokens = md.parse(skeleton, env);
  for (const token of tokens) {
    if (token.map && (token.nesting === 1 || token.type === 'display_math') && /^(p|li|h[1-6]|blockquote|table)$/.test(token.tag)) {
      const [start, end] = token.map;
      if (lines[start] !== undefined && lines[end] !== undefined) {
        token.attrSet('data-source-lines', lines[start] + ':' + lines[end]);
      }
    }
  }
  return md.renderer.render(tokens, md.options, env);
}
