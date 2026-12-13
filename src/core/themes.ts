/**
 * 主题系统：每个主题 = 「选择器 → 内联 CSS」映射 + 代码高亮配色。
 * 全部落到 style 属性上，公众号编辑器只认内联样式。
 *
 * 阅读与艺术主题，支持可视化调节与 JSON 编辑。
 */
import { ornament, type Ornament } from './ornaments';
import { fontStack, inferFace, type CardStyle, type TextFace, type FontFamilyType, type WesternFont } from './typography';

export interface Theme {
  name: string;
  /** 选择器 → CSS 声明串。支持任意合法 CSS 选择器；root 用于公众号外层容器。 */
  styles: Record<string, string>;
  /** highlight.js token → 颜色（用于 pre 代码块） */
  hljs: Record<string, string>;
  builtin?: boolean;
  /** 内置主题分组 */
  category?: 'reading' | 'art' | 'world';
  /** 如果由可视化配置生成，保存其配置快照便于二次可视化调节 */
  visualConfig?: ThemeVisualConfig;
}

export type { FontFamilyType } from './typography';
export type H2StyleType = 'plain' | 'hairline' | 'border-left' | 'border-bottom' | 'pill' | 'solid-pill' | 'bracket' | 'center' | 'badge';
export type BlockquoteStyleType = 'bar' | 'card' | 'double-border' | 'minimal';
export type TableStyleType = 'striped' | 'academic' | 'bordered';
export type StrongStyleType = 'color' | 'black' | 'marker';
export type CodeThemeType = 'one-dark' | 'github-light' | 'dracula' | 'monokai' | 'solarized-light';

export interface ThemeVisualConfig {
  primaryColor: string;
  textColor: string;
  fontFamily: FontFamilyType;
  westernFont?: WesternFont;
  ornament?: Ornament;
  headingFont?: TextFace;
  quoteFont?: TextFace;
  cardStyle?: CardStyle;
  paragraphGap?: number;
  letterSpacing?: number;
  chapterRule?: boolean;
  fontSize: number;          // 14 | 15 | 16 | 17
  lineHeight: number;        // 1.6 | 1.8 | 1.9 | 2.0 | 2.2
  justify: boolean;          // 两端对齐 text-align: justify
  indent: boolean;           // 首行缩进 2 字符
  h2Style: H2StyleType;
  quoteStyle: BlockquoteStyleType;
  tableStyle: TableStyleType;
  strongStyle: StrongStyleType;
  codeTheme: CodeThemeType;
}

export const DEFAULT_THEME_NAME = '方格讲义';

/* ------------------------------------------------------------------ */
/* 代码高亮配色方案                                                    */
/* ------------------------------------------------------------------ */

export function oneDark(): Record<string, string> {
  return {
    comment: '#5c6370', keyword: '#c678dd', string: '#98c379', number: '#d19a66',
    title: '#61afef', function: '#61afef', 'built_in': '#e6c07b', type: '#e6c07b',
    attr: '#d19a66', variable: '#e06c75', literal: '#d19a66', meta: '#61afef',
    tag: '#e06c75', name: '#e06c75', symbol: '#61afef', params: '#abb2bf',
    property: '#abb2bf', operator: '#56b6c2', punctuation: '#abb2bf',
    'selector-tag': '#e06c75', 'selector-class': '#d19a66', 'selector-id': '#61afef',
    section: '#61afef', bullet: '#d19a66', quote: '#5c6370', addition: '#98c379',
    deletion: '#e06c75', regexp: '#98c379', subst: '#e06c75', doctag: '#c678dd',
  };
}

export function githubLight(): Record<string, string> {
  return {
    comment: '#6e7781', keyword: '#cf222e', string: '#0a3069', number: '#0550ae',
    title: '#8250df', function: '#8250df', 'built_in': '#953800', type: '#953800',
    attr: '#116329', variable: '#953800', literal: '#0550ae', meta: '#0550ae',
    tag: '#116329', name: '#116329', symbol: '#0550ae', params: '#24292f',
    property: '#0550ae', operator: '#cf222e', punctuation: '#24292f',
    'selector-tag': '#116329', 'selector-class': '#0550ae', 'selector-id': '#8250df',
    section: '#0550ae', bullet: '#0550ae', quote: '#6e7781', addition: '#116329',
    deletion: '#82071e', regexp: '#0a3069', subst: '#24292f', doctag: '#cf222e',
  };
}

export function dracula(): Record<string, string> {
  return {
    comment: '#6272a4', keyword: '#ff79c6', string: '#f1fa8c', number: '#bd93f9',
    title: '#50fa7b', function: '#50fa7b', 'built_in': '#8be9fd', type: '#8be9fd',
    attr: '#50fa7b', variable: '#f8f8f2', literal: '#bd93f9', meta: '#ff79c6',
    tag: '#ff79c6', name: '#ff79c6', symbol: '#f1fa8c', params: '#ffb86c',
    property: '#f8f8f2', operator: '#ff79c6', punctuation: '#f8f8f2',
    'selector-tag': '#ff79c6', 'selector-class': '#50fa7b', 'selector-id': '#8be9fd',
    section: '#8be9fd', bullet: '#ffb86c', quote: '#6272a4', addition: '#50fa7b',
    deletion: '#ff5555', regexp: '#f1fa8c', subst: '#f8f8f2', doctag: '#ff79c6',
  };
}

export function monokai(): Record<string, string> {
  return {
    comment: '#75715e', keyword: '#f92672', string: '#e6db74', number: '#ae81ff',
    title: '#a6e22e', function: '#a6e22e', 'built_in': '#66d9ef', type: '#66d9ef',
    attr: '#a6e22e', variable: '#f8f8f2', literal: '#ae81ff', meta: '#75715e',
    tag: '#f92672', name: '#f92672', symbol: '#e6db74', params: '#fd971f',
    property: '#f8f8f2', operator: '#f92672', punctuation: '#f8f8f2',
    'selector-tag': '#f92672', 'selector-class': '#a6e22e', 'selector-id': '#66d9ef',
    section: '#66d9ef', bullet: '#fd971f', quote: '#75715e', addition: '#a6e22e',
    deletion: '#f92672', regexp: '#e6db74', subst: '#f8f8f2', doctag: '#f92672',
  };
}

export function solarizedLight(): Record<string, string> {
  return {
    comment: '#93a1a1', keyword: '#859900', string: '#2aa198', number: '#d33682',
    title: '#268bd2', function: '#268bd2', 'built_in': '#b58900', type: '#b58900',
    attr: '#2aa198', variable: '#657b83', literal: '#d33682', meta: '#cb4b16',
    tag: '#268bd2', name: '#268bd2', symbol: '#2aa198', params: '#657b83',
    property: '#657b83', operator: '#859900', punctuation: '#657b83',
    'selector-tag': '#859900', 'selector-class': '#268bd2', 'selector-id': '#268bd2',
    section: '#cb4b16', bullet: '#cb4b16', quote: '#93a1a1', addition: '#859900',
    deletion: '#dc322f', regexp: '#2aa198', subst: '#657b83', doctag: '#859900',
  };
}

/* ------------------------------------------------------------------ */
/* 辅助工具                                                            */
/* ------------------------------------------------------------------ */

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  return hex;
}

/**
 * 根据可视化参数一键构建完整主题
 */
export function buildThemeFromVisualConfig(name: string, config: ThemeVisualConfig): Theme {
  const p = config.primaryColor;
  const tc = config.textColor;
  const pLight = hexToRgba(p, 0.08);
  const pMedium = hexToRgba(p, 0.16);
  const pBorder = hexToRgba(p, 0.28);

  const fontCss = fontStack(config.fontFamily, config.westernFont);
  // H2 样式构造
  let h2Css = `margin:1.8em 0 1em;font-size:${config.fontSize + 4}px;font-weight:bold;line-height:1.4;`;
  if (config.h2Style === 'plain' || config.h2Style === 'hairline') {
    h2Css = 'margin:2em 0 .85em;font-size:' + (config.fontSize + 2) + 'px;color:' + tc + ';line-height:1.55;font-weight:700;';
    if (config.h2Style === 'hairline') h2Css += 'padding-bottom:.35em;border-bottom:1px solid ' + pBorder + ';';
  } else if (config.h2Style === 'solid-pill') {
    // 实心色块徽章，白字
    h2Css += `background:${p};color:#ffffff;padding:4px 14px;border-radius:4px;display:inline-block;letter-spacing:0.5px;`;
  } else if (config.h2Style === 'pill') {
    // 浅底胶囊徽章
    h2Css += `background:${pLight};color:${p};padding:5px 15px;border-radius:20px;display:inline-block;`;
  } else if (config.h2Style === 'border-bottom') {
    // 底部线条
    h2Css += `border-bottom:2px solid ${p};padding-bottom:5px;color:${p};display:inline-block;`;
  } else if (config.h2Style === 'border-left') {
    // 左粗竖条
    h2Css += `border-left:4.5px solid ${p};padding-left:11px;color:${tc};`;
  } else if (config.h2Style === 'bracket') {
    // 优雅方头括号
    h2Css += `text-align:center;color:${p};letter-spacing:1px;`;
  } else if (config.h2Style === 'center') {
    // 极简居中
    h2Css += `text-align:center;letter-spacing:1px;color:${tc};`;
  } else if (config.h2Style === 'badge') {
    // 左侧彩色强调块
    h2Css += `border-left:7px solid ${p};background:${pLight};padding:6px 14px;border-radius:0 6px 6px 0;color:${p};`;
  }

  // 引用块样式构造
  let bqCss = `margin:1.4em 0;padding:12px 16px;color:#555;`;
  if (config.quoteStyle === 'bar') {
    bqCss += `border-left:3.5px solid ${p};background:${pLight};border-radius:0 6px 6px 0;`;
  } else if (config.quoteStyle === 'card') {
    bqCss += `background:#f6f8fa;border:1px solid #e1e4e8;border-radius:8px;`;
  } else if (config.quoteStyle === 'double-border') {
    bqCss += `border-left:3.5px double ${p};background:${pLight};`;
  } else if (config.quoteStyle === 'minimal') {
    bqCss += `border-left:2px solid #888;background:transparent;padding:6px 14px;color:#666;`;
  }

  // 加粗强调构造
  let strongCss = 'font-weight:bold;';
  if (config.strongStyle === 'color') {
    strongCss += `color:${p};`;
  } else if (config.strongStyle === 'marker') {
    strongCss += `color:${tc};background:${pMedium};padding:1px 4px;border-radius:3px;`;
  } else {
    strongCss += `color:#111;`;
  }

  // 表格样式构造
  let tableCss = `border-collapse:collapse;width:100%;margin:1.3em 0;font-size:${config.fontSize - 1}px;`;
  let thCss = `padding:9px 12px;font-weight:bold;`;
  let tdCss = `padding:8px 12px;`;

  if (config.tableStyle === 'academic') {
    tableCss += `border-top:2px solid ${tc};border-bottom:2px solid ${tc};`;
    thCss += `border-bottom:1px solid ${tc};background:transparent;color:${tc};text-align:left;`;
    tdCss += `border:none;border-bottom:1px solid #eaecef;`;
  } else if (config.tableStyle === 'striped') {
    thCss += `border:1px solid #dfe2e5;background:${pLight};color:${tc};text-align:left;`;
    tdCss += `border:1px solid #dfe2e5;`;
  } else {
    thCss += `border:1px solid #dfe2e5;background:#f8f9fa;color:${tc};text-align:left;`;
    tdCss += `border:1px solid #dfe2e5;`;
  }

  // 代码块背景与配色
  let preBg = '#282c34';
  let preBorder = 'none';
  let preCodeColor = '#abb2bf';
  let hljsTokens = oneDark();

  if (config.codeTheme === 'github-light') {
    preBg = '#f6f8fa';
    preBorder = '1px solid #e1e4e8';
    preCodeColor = '#24292f';
    hljsTokens = githubLight();
  } else if (config.codeTheme === 'dracula') {
    preBg = '#282a36';
    preCodeColor = '#f8f8f2';
    hljsTokens = dracula();
  } else if (config.codeTheme === 'monokai') {
    preBg = '#272822';
    preCodeColor = '#f8f8f2';
    hljsTokens = monokai();
  } else if (config.codeTheme === 'solarized-light') {
    preBg = '#fdf6e3';
    preBorder = '1px solid #eee8d5';
    preCodeColor = '#657b83';
    hljsTokens = solarizedLight();
  }

  const justifyCss = config.justify ? 'text-align:justify;text-justify:inter-ideograph;' : '';

  const styles: Record<string, string> = {
    root: `font-size:${config.fontSize}px;color:${tc};line-height:${config.lineHeight};font-family:${fontCss};word-break:break-word;letter-spacing:${config.letterSpacing ?? 0.4}px;${justifyCss}`,
    p: `margin:${config.paragraphGap ?? 1.25}em 0;line-height:${config.lineHeight};${config.indent ? 'text-indent:2em;' : ''}`,
    h1: `margin:1.8em 0 1em;font-size:${config.fontSize + 7}px;font-weight:bold;text-align:center;color:${tc};letter-spacing:0.5px;line-height:1.3;`,
    h2: h2Css,
    h3: `margin:1.4em 0 0.8em;font-size:${config.fontSize + 2}px;font-weight:bold;color:${p};`,
    h4: `margin:1.2em 0 0.6em;font-size:${config.fontSize}px;font-weight:bold;color:${tc};`,
    h5: `margin:1em 0 0.5em;font-size:${config.fontSize}px;font-weight:bold;color:#555;`,
    h6: `margin:1em 0 0.5em;font-size:${config.fontSize - 1}px;color:#777;`,
    strong: strongCss,
    em: `font-style:italic;`,
    del: `text-decoration:line-through;color:#999;`,
    a: `color:${p};text-decoration:none;border-bottom:1px solid ${p};`,
    ul: `margin:1em 0;padding-left:1.5em;`,
    ol: `margin:1em 0;padding-left:1.7em;`,
    li: `margin:0.4em 0;line-height:${config.lineHeight};`,
    blockquote: bqCss,
    'blockquote p': `margin:0.4em 0;color:#555;${config.indent ? 'text-indent:0;' : ''}`,
    code: `background:${pLight};color:${p};padding:2px 6px;border-radius:4px;font-family:Menlo,Consolas,monospace;font-size:88%;`,
    pre: `background:${preBg};border:${preBorder};border-radius:7px;padding:14px 16px;overflow-x:auto;margin:1.4em 0;line-height:1.6;`,
    'pre code': `background:transparent;color:${preCodeColor};padding:0;border-radius:0;font-size:13px;font-family:Menlo,Consolas,monospace;`,
    table: tableCss,
    th: thCss,
    td: tdCss,
    img: `max-width:100%;border-radius:6px;margin:0 auto;display:block;`,
    hr: `border:none;border-top:1px dashed ${pBorder};margin:2em 0;`,
    figcaption: `text-align:center;color:#888;font-size:12.5px;margin-top:0.5em;`,
    sup: `font-size:75%;`,
  };

  for (const tag of ['h1','h2','h3','h4','h5','h6']) {
    if (config.headingFont && config.headingFont !== 'inherit') styles[tag] += 'font-family:' + fontStack(config.headingFont, config.westernFont) + ';';
  }
  if (config.chapterRule) styles.h1 += 'padding-bottom:.55em;border-bottom:1px solid ' + pBorder + ';';
  if (config.quoteFont && config.quoteFont !== 'inherit') styles.blockquote += 'font-family:' + fontStack(config.quoteFont, config.westernFont) + ';';
  if (config.cardStyle && config.cardStyle !== 'classic') {
    styles.root += 'line-break:strict;text-wrap:pretty;';
    styles['li p'] = 'text-indent:0;margin:.4em 0;';
  }
  if (config.ornament && config.ornament !== 'none') {
    const paper = { grove:'#fcfcf6', orbit:'#f9fafe', rose:'#fffaf3', compass:'#f7fbfa',
      peaks:'#faf9f3', waves:'#f6f9fc', mosaic:'#fffdf7', textile:'#fff9ef' }[config.ornament];
    const gold = config.ornament === 'orbit' ? '#8e94b3' : '#ad8850';
    styles.root += 'background-color:' + paper + ';padding:1px 4% 1em;';
    styles.h1 += 'color:' + p + ';letter-spacing:.09em;margin-top:1.25em;margin-bottom:.35em;';
    styles.h2 += 'color:' + p + ';letter-spacing:.035em;';
    styles.hr = 'margin:2em 16%;border:0;border-top:1px solid ' + gold + ';';
    if (config.ornament === 'peaks') {
      styles.h1 += 'letter-spacing:.22em;';
      styles.h2 += 'border-right:3px solid #b14e37;padding-right:.65em;text-align:right;';
      styles.blockquote += 'color:#52645d;';
    }
    if (config.ornament === 'waves') {
      styles.h2 += 'border-bottom:3px double ' + pBorder + ';';
      styles.blockquote += 'border-left:2px solid #b95132;padding-left:1em;';
    }
    if (config.ornament === 'mosaic') {
      styles.root += 'border:1px solid #d5b576;outline:1px solid ' + pBorder + ';outline-offset:-5px;';
      styles.h2 += 'letter-spacing:.12em;';
    }
    if (config.ornament === 'textile') {
      styles.h1 += 'text-align:left;letter-spacing:.02em;';
      styles.h2 += 'border-left:6px solid #c88b36;padding-left:.6em;';
      styles.blockquote += 'border-top:1px solid #ceae82;padding-top:.75em;';
    }
    if (config.ornament === 'rose') styles.root += 'border-top:4px double ' + gold + ';border-bottom:4px double ' + gold + ';';
    if (config.ornament === 'compass') styles.h2 += 'padding-left:.65em;border-left:4px double ' + gold + ';';
    if (config.ornament === 'grove') styles.blockquote += 'border-left:1px solid ' + gold + ';';
  }
  return {
    name,
    styles,
    hljs: hljsTokens,
    visualConfig: config,
  };
}

/** 从主题反推或智能提取 VisualConfig，如果找不到则用缺省值 */
export function extractVisualConfig(theme: Theme): ThemeVisualConfig {
  if (theme.visualConfig) {
    const cfg = { ...theme.visualConfig };
    const root = theme.styles.root || '';
    const gap = /(?:^|;)\s*margin:\s*([\d.]+)em/.exec(theme.styles.p || '');
    const spacing = /letter-spacing:\s*([\d.]+)px/.exec(root);
    if (spacing) cfg.letterSpacing ??= Number(spacing[1]);
    if (gap) cfg.paragraphGap ??= Number(gap[1]);
    if (theme.styles.h2?.includes('font-family:')) cfg.headingFont ??= inferFace(theme.styles.h2);
    return cfg;
  }
  const root = theme.styles['root'] || '';
  const h2 = theme.styles['h2'] || '';
  const strong = theme.styles['strong'] || '';
  const bq = theme.styles['blockquote'] || '';
  const p = theme.styles['p'] || '';
  const table = theme.styles['table'] || '';
  const pre = theme.styles['pre'] || '';

  // 提取主题色
  const colorM = /color:\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\))/.exec(strong)
    || /border-left:[^;]*?(#[0-9a-fA-F]{3,8})/.exec(h2)
    || /border-bottom:[^;]*?(#[0-9a-fA-F]{3,8})/.exec(h2)
    || /background:\s*(#[0-9a-fA-F]{3,8})/.exec(h2);
  const primaryColor = colorM ? colorM[1]! : '#ef7060';

  const textM = /color:\s*(#[0-9a-fA-F]{3,8})/.exec(root);
  const textColor = textM ? textM[1]! : '#222222';

  const fontFamily = inferFace(root);
  const sizeM = /font-size:\s*(\d+)px/.exec(root);
  const fontSize = sizeM ? parseInt(sizeM[1]!, 10) : 15;

  const lhM = /line-height:\s*([\d.]+)/.exec(root);
  const lineHeight = lhM ? parseFloat(lhM[1]!) : 1.8;

  const justify = /justify/.test(root);
  const indent = /text-indent:\s*2em/.test(p);

  let h2Style: H2StyleType = 'solid-pill';
  if (/color:#ffffff;padding:4px/.test(h2)) h2Style = 'solid-pill';
  else if (/border-left:\s*7px/.test(h2)) h2Style = 'badge';
  else if (/border-bottom/.test(h2)) h2Style = 'border-bottom';
  else if (/border-radius:\s*20px|border-radius:\s*1[5-9]px/.test(h2)) h2Style = 'pill';
  else if (/bracket/.test(h2)) h2Style = 'bracket';
  else if (/text-align:\s*center/.test(h2)) h2Style = 'center';
  else if (/border-left/.test(h2)) h2Style = 'border-left';

  let quoteStyle: BlockquoteStyleType = 'bar';
  if (/border-left:[^;]*double/.test(bq)) quoteStyle = 'double-border';
  else if (/border-left:\s*2px/.test(bq)) quoteStyle = 'minimal';
  else if (!/border-left/.test(bq) && /border:/.test(bq)) quoteStyle = 'card';

  let tableStyle: TableStyleType = 'striped';
  if (/border-top:2px/.test(table)) tableStyle = 'academic';
  else if (/border:1px/.test(table)) tableStyle = 'bordered';

  let strongStyle: StrongStyleType = 'color';
  if (/background:/.test(strong)) strongStyle = 'marker';
  else if (/color:#111/.test(strong)) strongStyle = 'black';

  let codeTheme: CodeThemeType = 'one-dark';
  if (pre.includes('#f6f8fa')) codeTheme = 'github-light';
  else if (pre.includes('#282a36')) codeTheme = 'dracula';
  else if (pre.includes('#272822')) codeTheme = 'monokai';
  else if (pre.includes('#fdf6e3')) codeTheme = 'solarized-light';

  return {
    primaryColor: primaryColor.startsWith('#') ? primaryColor : '#ef7060',
    textColor: textColor.startsWith('#') ? textColor : '#222222',
    fontFamily,
    fontSize: [14, 15, 16, 17].includes(fontSize) ? fontSize : 15,
    lineHeight: lineHeight >= 2.1 ? 2.2 : (lineHeight >= 1.95 ? 2.0 : (lineHeight <= 1.7 ? 1.6 : 1.8)),
    justify,
    indent,
    h2Style,
    quoteStyle,
    tableStyle,
    strongStyle,
    codeTheme,
  };
}

/* ------------------------------------------------------------------ */
/* 内置主题                                                           */
/* ------------------------------------------------------------------ */

const readingBase: ThemeVisualConfig = {
  primaryColor: '#315491', textColor: '#20232a', fontFamily: 'song', headingFont: 'song', quoteFont: 'kai',
  fontSize: 16, lineHeight: 1.9, letterSpacing: 0, paragraphGap: .95, justify: true, indent: false,
  h2Style: 'plain', chapterRule: true, quoteStyle: 'minimal', cardStyle: 'grid',
  strongStyle: 'black', tableStyle: 'academic', codeTheme: 'github-light',
};
const readingThemes: [string, Partial<ThemeVisualConfig>][] = [
  ['方格讲义', {}],
  ['书页', { primaryColor: '#343434', textColor: '#222222', fontFamily: 'serif', headingFont: 'hei',
    quoteFont: 'fang', indent: true, paragraphGap: .6, chapterRule: false, cardStyle: 'plain' }],
  ['朱笔小笺', { westernFont: 'times', primaryColor: '#943d30', textColor: '#302621', fontFamily: 'kai', headingFont: 'song',
    quoteFont: 'fang', fontSize: 17, lineHeight: 2, paragraphGap: 1, letterSpacing: .5, h2Style: 'hairline',
    chapterRule: false, strongStyle: 'color', cardStyle: 'rule' }],
  ['仿宋札记', { primaryColor: '#216657', textColor: '#202d29', fontFamily: 'fang', headingFont: 'kai',
    fontSize: 17, lineHeight: 2, paragraphGap: .8, letterSpacing: .3, h2Style: 'center', indent: true,
    cardStyle: 'tint', strongStyle: 'color' }],
];
const artThemes: [string, Partial<ThemeVisualConfig>][] = [
  ['月桂手抄本', { ornament:'grove', primaryColor:'#315d46', textColor:'#25352c', fontFamily:'kai',
    westernFont:'times', headingFont:'song', quoteFont:'fang', fontSize:17, lineHeight:2,
    cardStyle:'rule', strongStyle:'color', chapterRule:false }],
  ['星历表', { ornament:'orbit', primaryColor:'#344c82', textColor:'#212c48', fontFamily:'song',
    westernFont:'cambria', headingFont:'sourceSans', h2Style:'hairline', cardStyle:'tint', chapterRule:false }],
  ['蔷薇经卷', { ornament:'rose', primaryColor:'#812d42', textColor:'#38252a', fontFamily:'fang',
    westernFont:'garamond', headingFont:'kai', quoteFont:'song', fontSize:17, h2Style:'center',
    cardStyle:'plain', strongStyle:'color', chapterRule:false, indent:true }],
  ['远洋图志', { ornament:'compass', primaryColor:'#185862', textColor:'#263c3f', fontFamily:'serif',
    westernFont:'palatino', headingFont:'hei', quoteFont:'kai', h2Style:'plain',
    cardStyle:'rule', chapterRule:false, paragraphGap:.8 }],
];
const worldThemes: [string, Partial<ThemeVisualConfig>][] = [
  ['江山入卷', { ornament:'peaks', primaryColor:'#33554c', textColor:'#292f2a', fontFamily:'kai',
    headingFont:'kai', quoteFont:'fang', westernFont:'times', fontSize:18, lineHeight:2, letterSpacing:.4,
    paragraphGap:.75, indent:true, chapterRule:false, cardStyle:'plain' }],
  ['青海波', { ornament:'waves', primaryColor:'#214e78', textColor:'#243344', fontFamily:'song',
    headingFont:'serif', quoteFont:'kai', westernFont:'baskerville', paragraphGap:1.1,
    chapterRule:false, h2Style:'hairline', cardStyle:'tint', strongStyle:'color' }],
  ['非斯花砖', { ornament:'mosaic', primaryColor:'#09665f', textColor:'#302e27', fontFamily:'fang',
    headingFont:'song', quoteFont:'kai', westernFont:'palatino', fontSize:17, lineHeight:2,
    chapterRule:false, h2Style:'center', cardStyle:'rule', strongStyle:'color' }],
  ['安第斯织锦', { ornament:'textile', primaryColor:'#973c27', textColor:'#34312c', fontFamily:'sourceSans',
    headingFont:'hei', quoteFont:'song', westernFont:'georgia', paragraphGap:.85, lineHeight:1.85,
    chapterRule:false, cardStyle:'plain', strongStyle:'color' }],
];
export const BUILTIN_THEMES: Theme[] = [
  ...readingThemes.map(([name, options]): Theme => ({
    ...buildThemeFromVisualConfig(name, { ...readingBase, ...options }), builtin: true, category: 'reading',
  })),
  ...worldThemes.map(([name, options]): Theme => ({
    ...buildThemeFromVisualConfig(name, { ...readingBase, ...options }), builtin: true, category: 'world',
  })),
  ...artThemes.map(([name, options]): Theme => ({
    ...buildThemeFromVisualConfig(name, { ...readingBase, ...options }), builtin: true, category: 'art',
  })),
];

// Apply only changed declarations, preserving hand-written selectors and decorations.
export function customizeTheme(base: Theme, config: ThemeVisualConfig): Theme {
  const original = extractVisualConfig(base);
  const before = buildThemeFromVisualConfig('', original);
  const next = buildThemeFromVisualConfig('临时自定义', config);
  const styles = { ...base.styles };
  const css = () => document.createElement('span').style;
  for (const [selector, value] of Object.entries(next.styles)) {
    const prev = before.styles[selector];
    if (value === prev) continue;
    if (!prev || prev === styles[selector] ||
        (selector === 'h2' && original.h2Style !== config.h2Style) ||
        (selector === 'blockquote' && original.quoteStyle !== config.quoteStyle)) {
      styles[selector] = value;
      continue;
    }
    const a = css(), b = css(), merged = css();
    a.cssText = prev;
    b.cssText = value;
    merged.cssText = styles[selector] ?? '';
    for (const property of new Set([...Array.from(a), ...Array.from(b)])) {
      if (a.getPropertyValue(property) !== b.getPropertyValue(property))
        merged.setProperty(property, b.getPropertyValue(property));
    }
    styles[selector] = merged.cssText;
  }
  for (const key of Object.keys(before.styles)) {
    if (!(key in next.styles) && styles[key] === before.styles[key]) delete styles[key];
  }
  return { ...next, styles, hljs: config.codeTheme === original.codeTheme ? base.hljs : next.hljs };
}

/** 把主题样式套到 DOM 片段上：逐选择器 querySelectorAll，后应用的选择器覆盖先应用的。 */
export function applyThemeStyles(frag: DocumentFragment | HTMLElement, theme: Theme): string[] {
  const warnings: string[] = [];
  for (const [selector, css] of Object.entries(theme.styles)) {
    if (selector === 'root') continue;
    if (!css.trim()) continue;
    let nodes: NodeListOf<Element>;
    try {
      nodes = frag.querySelectorAll(selector);
    } catch {
      warnings.push(`主题选择器无效：${selector}`);
      continue;
    }
    for (const el of Array.from(nodes)) {
      const prev = el.getAttribute('style') || '';
      el.setAttribute('style', (prev ? prev + ';' : '') + css);
    }
  }
  const cfg = theme.visualConfig;
  if (cfg?.ornament && cfg.ornament !== 'none') {
    const headings = Array.from(frag.querySelectorAll<HTMLElement>('h1'));
    const firstSection = frag.querySelector('h2');
    if (!headings.length && firstSection) headings.push(firstSection);
    for (const heading of headings) {
      const art = ornament(cfg.ornament, cfg.primaryColor);
      if (art) heading.after(art);
    }
  }
  return warnings;
}

/** 校验主题 JSON 是否可用，返回错误信息或 null。 */
export function validateTheme(json: unknown): string | null {
  if (typeof json !== 'object' || json === null) return '主题必须是 JSON 对象';
  const t = json as Partial<Theme>;
  if (typeof t.name !== 'string' || !t.name.trim()) return '缺少 name 字段';
  if (typeof t.styles !== 'object' || t.styles === null) return '缺少 styles 字段';
  for (const [k, v] of Object.entries(t.styles)) {
    if (typeof v !== 'string') return `styles["${k}"] 应为字符串`;
  }
  if (t.hljs !== undefined && (typeof t.hljs !== 'object' || t.hljs === null)) return 'hljs 应为对象';
  return null;
}
