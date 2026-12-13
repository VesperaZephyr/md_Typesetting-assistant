export type Assets = Record<string, string>;

export function cleanPath(path: string) {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return '';
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}

export const imagePath = /\.(?:png|jpe?g|gif|webp)$/i;
export function readPicture(file: File) {
  if (!imagePath.test(file.name)) throw new Error('请选择 PNG、JPEG、GIF 或 WebP 图片');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败：' + file.name));
    reader.onload = () => {
      const src = String(reader.result);
      if (!/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(src)) return reject(new Error('图片格式不符：' + file.name));
      const img = new Image();
      img.onload = () => resolve(src);
      img.onerror = () => reject(new Error('图片无法解码：' + file.name));
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function projectFiles(files: File[]) {
  const map = new Map<string, File>();
  for (const file of files) {
    const path = file.webkitRelativePath?.replace(/^[^/]+\//, '') || file.name;
    if (!/\.(tex|sty|md|markdown)$/i.test(path) && !imagePath.test(path)) continue;
    if (cleanPath(path) !== path || /[:\x00-\x1f]/.test(path)) throw new Error('文件路径无效：' + path);
    if (map.has(path)) throw new Error('文件名重复，请改选工程目录：' + path);
    map.set(path, file);
  }
  return map;
}

export async function importProject(files: Map<string, File>, entry: string) {
  const root = entry.slice(0, entry.lastIndexOf('/') + 1);
  const visited = new Set<string>();
  const warnings = new Set<string>();
  const dirs: string[] = [];
  const images = new Set<string>();
  const packages = new Set<string>();
  const latex = /\.tex$/i.test(entry);
  let total = 0;
  function locate(name: string, base: string, extensions: string[]) {
    for (const prefix of [root, base, ...dirs]) {
      for (const ext of extensions) {
        const key = cleanPath(prefix + name.trim() + ext);
        if (files.has(key)) return key;
      }
    }
  }
  function image(name: string, base: string) {
    if (/^(?:https?:|data:|\/\/)/i.test(name)) return name;
    let decoded = name;
    try { decoded = decodeURIComponent(name); } catch { /* literal % */ }
    const path = locate(decoded, base, ['', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.PNG', '.JPG', '.JPEG']);
    if (!path || !imagePath.test(path)) { warnings.add('缺少或不支持的图片：' + name); return name; }
    images.add(path);
    return path;
  }
  async function expand(path: string, stack: string[]): Promise<string> {
    if (stack.includes(path)) throw new Error('循环引用：' + [...stack, path].join(' → '));
    if (stack.length > 64) throw new Error('工程嵌套过深');
    const file = files.get(path);
    if (!file) throw new Error('未找到主文件');
    total += file.size;
    if (total > 32 * 1024 * 1024) throw new Error('展开后的文本超过 32 MiB，请分章导入');
    visited.add(path);
    const text = (await file.text()).replace(/\r\n?/g, '\n');
    const base = path.slice(0, path.lastIndexOf('/') + 1);
    if (!latex) {
      return text.replace(/^\x60{3}[^\n]*\n[\s\S]*?^\x60{3}[ \t]*$|\x60[^\n\x60]*\x60|(!\[[^\]\n]*\]\()([^)\n]+)\)/gm,
        (all, prefix, src) => {
          if (!prefix || /^(?:https?:|data:|\/\/)/i.test(src)) return all;
          const match = /^(?:<([^>]+)>|(.+?))(\s+["'][^"']*["'])?$/.exec(src);
          if (!match) return all;
          const path = image(match[1] || match[2], base);
          if (!images.has(path)) return all;
          return prefix + encodeURI(path).replace(/\(/g,'%28').replace(/\)/g,'%29') + (match[3] ?? '') + ')';
        });
    }
    const tokens = /\\begin\{(verbatim|lstlisting|minted)\}[\s\S]*?\\end\{\1\}|\\[%\\]|%[^\n]*|\\graphicspath\s*\{((?:\s*\{[^{}]*\}\s*)+)\}|\\(input|include|usepackage|RequirePackage|includegraphics)\*?\s*(?:\[[^\]]*\]\s*)?\{([^{}\n]+)\}|\\input\s+([^\s%{}]+)/g;
    let result = '', offset = 0;
    for (const m of text.matchAll(tokens)) {
      const [raw,, paths, kind, arg, bare] = m;
      result += text.slice(offset, m.index);
      offset = m.index! + raw.length;
      if (paths) {
        for (const dir of paths.matchAll(/\{([^}]*)\}/g)) dirs.push(root + dir[1] + '/');
      } else if (kind === 'includegraphics') {
        result += raw.slice(0, raw.lastIndexOf('{') + 1) + image(arg, base) + '}';
      } else if (kind === 'usepackage' || kind === 'RequirePackage') {
        const external: string[] = [];
        for (const name of arg.split(',')) {
          const key = locate(name, base, ['.sty']);
          if (!key) { external.push(name); continue; }
          if (packages.has(key)) continue;
          packages.add(key);
          const sty = await expand(key, [...stack, path]);
          result += '\n' + sty.replace(/^\\(?:NeedsTeXFormat|ProvidesPackage|endinput)\b.*$/gm, '') + '\n';
        }
        if (external.length) result += raw.slice(0, raw.lastIndexOf('{') + 1) + external.join(',') + '}';
      } else if (kind || bare) {
        const name = arg || bare;
        const key = locate(name, base, ['', '.tex']);
        if (!key || !/\.(tex|sty)$/i.test(key)) throw new Error(path + ' 缺少引用文件：' + name);
        const body = await expand(key, [...stack, path]);
        result += kind === 'include' ? '\n\n' + body + '\n\n' : body;
      } else result += raw;
    }
    return result + text.slice(offset);
  }
  const content = await expand(entry, []);
  const assets: Assets = {};
  for (const path of images) assets[path] = await readPicture(files.get(path)!);
  return { content, assets, latex, count: visited.size, warnings: [...warnings] };
}
