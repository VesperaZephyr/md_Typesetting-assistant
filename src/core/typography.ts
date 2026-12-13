export const fonts = {
  sans: ['系统黑体', 'Optima-Regular, Optima, PingFangSC-light, PingFang TC, "PingFang SC", Cambria, Cochin, Georgia, Times, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif'],
  serif: ['宋体', 'Georgia, "Nimbus Roman No9 L", "Songti SC", SimSun, "Times New Roman", serif'],
  song: ['思源宋体', '"Source Han Serif SC", "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", STSong, SimSun, serif'],
  kai: ['楷体', 'KaiTi, "楷体", "Kaiti SC", STKaiti, "AR PL UKai CN", "Noto Serif SC", SimSun, serif'],
  fang: ['仿宋', 'FangSong, "仿宋", "FangSong_GB2312", "STFangsong", "Songti SC", SimSun, serif'],
  hei: ['黑体', 'SimHei, "黑体", "Heiti SC", "Microsoft YaHei", sans-serif'],
  yahei: ['微软雅黑', '"Microsoft YaHei", "微软雅黑", "PingFang SC", "Noto Sans SC", sans-serif'],
  sourceSans: ['思源黑体', '"Source Han Sans SC", "Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif'],
  mono: ['等宽体', 'Consolas, "JetBrains Mono", Menlo, "Courier New", monospace'],
} as const;

export type FontFamilyType = keyof typeof fonts;
export type TextFace = FontFamilyType | 'inherit';
export type CardStyle = 'classic' | 'grid' | 'rule' | 'plain' | 'tint';

export const westernFonts = {
  auto: '跟随中文字体', times: 'Times New Roman', georgia: 'Georgia', garamond: 'Garamond',
  palatino: 'Palatino Linotype', cambria: 'Cambria', baskerville: 'Baskerville',
  arial: 'Arial', calibri: 'Calibri', verdana: 'Verdana',
} as const;
export type WesternFont = keyof typeof westernFonts;

export function fontStack(key?: TextFace, western: WesternFont = 'auto') {
  if (!key || key === 'inherit') return 'inherit';
  const chinese = fonts[key]?.[1] ?? fonts.song[1];
  if (western === 'auto' || !Object.hasOwnProperty.call(westernFonts, western)) return chinese;
  const fallback = ['arial','calibri','verdana'].includes(western) ? 'Arial' : '"Times New Roman"';
  const face = westernFonts[western];
  return '"' + face + '", ' + (western === 'times' || western === 'arial' ? '' : fallback + ', ') + chinese;
}

export function inferFace(root: string): FontFamilyType {
  const family = /font-family:\s*([^;]+)/i.exec(root)?.[1] ?? '';
  for (const [key, [, stack]] of Object.entries(fonts)) if (stack === family.trim()) return key as FontFamilyType;
  if (/KaiTi|Kaiti SC|楷体/i.test(family)) return 'kai';
  if (/FangSong|仿宋/i.test(family)) return 'fang';
  if (/mono|Consolas|Courier/i.test(family)) return 'mono';
  if (/sans-serif/i.test(family)) return 'sans';
  return /serif|Songti|SimSun|Times/i.test(family) ? 'serif' : 'sans';
}
