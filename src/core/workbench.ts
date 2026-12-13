export interface Entry { line: number; title: string; depth: number }
const environments: Record<string, string> = {
  theorem: '定理', thm: '定理', lemma: '引理', proposition: '命题', corollary: '推论',
  definition: '定义', defn: '定义', example: '例', exercise: '习题', remark: '注',
};

export function documentOutline(source: string, latex: boolean) {
  const entries: Entry[] = [];
  let fence = '', section = 0, verbatim = '';
  source.split('\n').forEach((raw, line) => {
    if (!latex) {
      const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(raw);
      if (marker && !fence) { fence = marker[1]; return; }
      if (fence) {
        if (marker?.[1].startsWith(fence) && !marker[2].trim()) fence = '';
        return;
      }
      const h = /^ {0,3}(#{1,6})\s+(.+)/.exec(raw);
      if (h) entries.push({ line, depth: section = h[1].length, title: h[2].replace(/\s+#+\s*$/, '') });
      const card = /^\s*(?:>\s*)?(?:\*\*|【)(定理|定义|例题?|引理|命题|推论|习题)(.*)/.exec(raw);
      if (card) entries.push({ line, depth: section + 1, title: (card[1] + card[2]).replace(/\*\*|】/g, '').slice(0, 64) });
      return;
    }
    const text = raw.replace(/(?<!\\)%.*/, '').trim();
    if (verbatim) { if (text.includes('\\end{' + verbatim + '}')) verbatim = ''; return; }
    verbatim = /^\\begin\{(verbatim|lstlisting|minted)\}/.exec(text)?.[1] ?? '';
    const h = /^\\(chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\])?\{(.+)/.exec(text);
    if (h) entries.push({ line, depth: section = ['chapter','section','subsection','subsubsection','paragraph'].indexOf(h[1]) + 1,
      title: h[2].split(/\\label\s*\{/)[0].trim().replace(/\}$/, '') });
    const env = /^\\begin\{([a-z]+)\*?\}\s*(?:\[([^\]]*)\])?/.exec(text);
    if (env && Object.hasOwnProperty.call(environments, env[1])) entries.push({
      line, depth: section + 1, title: environments[env[1]] + ' ' + (env[2] || /\\label\{([^}]+)/.exec(text)?.[1] || ''),
    });
  });
  return entries;
}

export function publicationChecks(source: string, warnings: string[]) {
  const lines = source.split('\n');
  return warnings.map(message => {
    const targets: number[] = [];
    const labels = /^(交叉引用: 请核对标签：|重复标签: )(.+)/.exec(message);
    const formula = /^公式渲染失败: .*?（([\s\S]+)…）$/.exec(message)?.[1]?.split('\n')[0];
    const images = /^检测到 \d+ 个本地路径图片（(.+?)）/.exec(message)?.[1].split('、');
    const diagram = message.startsWith('交换图未能渲染') || message.includes('【交换图 N】');
    if (labels || formula || images || diagram) {
      const keys = new Set(labels?.[2].split('、'));
      const pattern = message.startsWith('重复标签') ? /\\label\s*\{([^}]+)\}/g : /\\(?:auto|eq|c|C|page)?ref\*?\s*\{([^}]+)\}/g;
      lines.forEach((text, line) => {
        if ((labels && Array.from(text.matchAll(pattern)).some(m => m[1].split(',').some(k => keys.has(k.trim()))))
          || (formula && text.includes(formula)) || images?.some(path => text.includes(path))
          || (diagram && /\\begin\{tikz(?:cd|picture)\}/.test(text))) targets.push(line);
      });
    }
    return { message, targets, info: /^(已将|公众号手机预览)/.test(message) };
  });
}
