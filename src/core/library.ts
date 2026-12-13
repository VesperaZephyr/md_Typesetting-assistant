import { cleanPath } from './project';
import { counterGroups, defaultNumbering, personalMacros } from './latex';
import type { AppState, Article } from '../main';
import { BUILTIN_THEMES, DEFAULT_THEME_NAME, validateTheme, type Theme } from './themes';

export type Snapshot = { article: Article; time: number; manual: boolean };
type Settings = Pick<AppState, 'activeArticleId' | 'phoneWidth' | 'syncScroll' | 'livePreview' | 'customThemes' | 'macroSource' | 'fitMath'>;
type Meta = Settings & { revision: number; order: string[]; times: Record<string, number> };
const LIMIT = 20;
const range = (id: string) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function openLibrary() {
  const open = indexedDB.open('md2publish.library', 1);
  open.onupgradeneeded = () => {
    for (const name of ['meta', 'articles', 'versions']) open.result.createObjectStore(name);
  };
  const db = await request(open);
  db.onversionchange = () => db.close();
  const read = db.transaction(['meta', 'articles']);
  const [meta, rows]: [Meta | undefined, Article[]] = await Promise.all([
    request(read.objectStore('meta').get('library')), request(read.objectStore('articles').getAll()),
  ]);
  const records = new Map(rows.map(row => [row.id, row]));
  const articles = meta?.order.map(id => records.get(id)!);
  if (meta && (!articles?.length || articles.some(a => !a) || !records.has(meta.activeArticleId))) {
    throw new Error('文章记录不完整');
  }
  let revision = meta?.revision ?? 0;
  let times = meta?.times ?? {};
  let previous = records;
  let blocked = false;
  return {
    initial: meta && articles ? { ...meta, articles } : null,
    versions(id?: string): Promise<Snapshot[]> {
      return request(db.transaction('versions').objectStore('versions').getAll(id ? range(id) : undefined));
    },
    // All writes, including the revision comparison, share one transaction.
    save(state: AppState, manual = false, imported: Snapshot[] = []) {
      const { activeArticleId, livePreview, syncScroll, phoneWidth, customThemes, articles } = state;
      const current = new Map(articles.map(a => [a.id, a]));
      const expected = revision++;
      const before = previous;
      previous = current;
      const next: Meta = { macroSource: state.macroSource, fitMath: state.fitMath, activeArticleId, livePreview, syncScroll, phoneWidth,
        customThemes: structuredClone(customThemes), revision, order: [...current.keys()], times: { ...times } };
      const snapshots = [...imported];
      for (const a of articles) {
        const old = before.get(a.id);
        const last = next.times[a.id] ?? 0;
        const now = Math.max(Date.now(), last + 1);
        const pin = manual && a.id === activeArticleId;
        if (pin || (old && old.content && old.content !== a.content && now - last >= 300000)) {
          snapshots.push({ article: pin ? a : old!, time: now, manual: pin });
        }
      }
      for (const v of snapshots) {
        const id = v.article.id;
        next.times[id] = Math.max(next.times[id] ?? 0, v.time);
      }
      times = next.times;
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['meta', 'articles', 'versions'], 'readwrite');
        const metaStore = tx.objectStore('meta');
        const docs = tx.objectStore('articles');
        const versions = tx.objectStore('versions');
        let conflict = false;
        tx.oncomplete = () => resolve();
        tx.onabort = () => {
          blocked = true;
          reject(new Error(conflict ? '另一标签页已更新文章' : '浏览器存储写入失败'));
        };
        const check = metaStore.get('library');
        check.onsuccess = () => {
          if (blocked || (check.result?.revision ?? 0) !== expected) {
            conflict = true;
            tx.abort();
            return;
          }
          for (const id of before.keys()) if (!current.has(id)) {
            docs.delete(id);
            versions.delete(range(id));
            delete next.times[id];
          }
          for (const a of articles) if (before.get(a.id) !== a) docs.put(a, a.id);
          for (const v of snapshots) versions.put(v, [v.article.id, v.time]);
          for (const id of new Set(snapshots.map(v => v.article.id))) {
            const keys = versions.getAllKeys(range(id));
            keys.onsuccess = () => keys.result.slice(0, -LIMIT).forEach(key => versions.delete(key));
          }
          metaStore.put(next, 'library');
        };
      });
    },
  };
}

export function backupData(articles: Article[], customThemes: Record<string, Theme>, versions: Snapshot[], macroSource = '') {
  return { format: 'md2publish-library', version: 1, articles, customThemes, versions, macroSource };
}

// Validate the full file and allocate fresh IDs before modifying the current library.
export function readBackup(raw: string, existing: Record<string, Theme>, newId: () => string) {
  const data = JSON.parse(raw);
  const invalid = () => { throw new Error('备份格式或文章数据无效'); };
  if (data?.format !== 'md2publish-library' || data.version !== 1 || !Array.isArray(data.articles)
    || !data.articles.length || !Array.isArray(data.versions) || !data.customThemes
    || typeof data.customThemes !== 'object' || Array.isArray(data.customThemes)) invalid();
  const customThemes = { ...existing };
  const names = new Map(BUILTIN_THEMES.map(t => [t.name, t.name]));
  for (const [key, theme] of Object.entries(data.customThemes as Record<string, Theme>)) {
    if (validateTheme(theme) || key !== theme.name || key in Object.prototype) invalid();
    let name = key, suffix = 1;
    while (names.has(name) || name in customThemes) name = key + '（导入 ' + suffix++ + '）';
    customThemes[name] = { ...theme, name, builtin: false };
    names.set(key, name);
  }
  const ids = new Map<string, string>();
  function parse(a: Article, version: boolean): Article {
    if (!a || typeof a.id !== 'string' || !a.id || typeof a.title !== 'string' || typeof a.content !== 'string'
      || !['markdown','latex'].includes(a.inputFormat) || !['wechat','zhihu'].includes(a.platform)
      || !['svg','svg-px','png'].includes(a.wechatMath) || !['eeimg','dollar'].includes(a.zhihuMath)
      || !['plain','rich'].includes(a.zhihuPaste) || typeof a.themeName !== 'string'
      || typeof a.wechatLinkFootnotes !== 'boolean' || typeof a.zhihuDemoteH1 !== 'boolean'
      || ids.has(a.id) !== version) invalid();
    if (!version) ids.set(a.id, newId());
    const { title, content, inputFormat, platform, wechatMath, zhihuMath, zhihuPaste,
      wechatLinkFootnotes, zhihuDemoteH1 } = a;
    const numbering = a.numbering ?? defaultNumbering();
    if (!['shared','separate','groups','source'].includes(numbering.mode) || typeof numbering.groups !== 'string') invalid();
    counterGroups(numbering);
    const assets = a.assets ?? {};
    if (typeof assets !== 'object' || Array.isArray(assets) || Object.entries(assets).some(([name, src]) =>
      cleanPath(name) !== name || /[:\x00-\x1f]/.test(name) || !/\.(png|jpe?g|gif|webp)$/i.test(name) || typeof src !== 'string' ||
      !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/i.test(src))) invalid();
    return { numbering, assets, id: ids.get(a.id)!, title, content, inputFormat, platform, wechatMath, zhihuMath,
      zhihuPaste, wechatLinkFootnotes, zhihuDemoteH1, themeName: names.get(a.themeName) ?? DEFAULT_THEME_NAME };
  }
  const articles: Article[] = data.articles.map((a: Article) => parse(a, false));
  const versions: Snapshot[] = data.versions.map((v: Snapshot) => {
    if (!v || !Number.isSafeInteger(v.time) || v.time < 1 || v.time > 8640000000000000 || typeof v.manual !== 'boolean') invalid();
    return { article: parse(v.article, true), time: v.time, manual: v.manual };
  });
  const macroSource = data.macroSource ?? '';
  if (typeof macroSource !== 'string') invalid();
  personalMacros(macroSource);
  return { articles, versions, customThemes, macroSource };
}

// Collapse only the unchanged edges. This stays linear even for a complete rewrite.
export function changedLines(before: string, after: string) {
  const left = before.split('\n'), right = after.split('\n');
  const length = Math.min(left.length, right.length);
  let start = 0, tail = 0;
  while (start < length && left[start] === right[start]) start++;
  while (tail < length - start && left[left.length - tail - 1] === right[right.length - tail - 1]) tail++;
  return { start: start + 1, before: left.slice(start, left.length - tail), after: right.slice(start, right.length - tail) };
}
