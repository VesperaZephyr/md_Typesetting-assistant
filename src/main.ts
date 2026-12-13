import './style.css';
import { ornaments, type Ornament } from './core/ornaments';
import { fonts, fontStack, westernFonts, type WesternFont, type TextFace, type CardStyle } from './core/typography';
import { styleTheoremCards } from './core/articleLayout';
import { installProjectTools, projectMarkup } from './projectTools';
import type { Assets } from './core/project';
import { personalMacros, defaultNumbering, counterGroups, type Numbering } from './core/latex';
import { openLibrary, readBackup, backupData, changedLines, type Snapshot } from './core/library';
import { convert, type InputFormat, type Platform, type WechatMath } from './core/pipeline';
import {
  BUILTIN_THEMES, DEFAULT_THEME_NAME, validateTheme,
  customizeTheme, extractVisualConfig, applyThemeStyles,
  type Theme, type ThemeVisualConfig, type FontFamilyType, type H2StyleType,
  type BlockquoteStyleType, type TableStyleType, type StrongStyleType, type CodeThemeType,
} from './core/themes';
import { richCopy, textCopy } from './core/clipboard';
import { diagramFilename, wechatClipboardHtml, zhihuClipboardHtml } from './core/exporters';
import { findText, formatSelection, insertFootnote, replaceAllText, type TextEdit, type TextFormat, type TextMatch } from './core/editorTools';
import { renderTexToSvg, svgToPng } from './core/mathRender';
import { createZip, dataUrlBytes, type ZipEntry } from './core/zip';
import { sourceLocation, sourceSyncMap, type SourceLocation } from './core/sourceLocation';
import { createSourceEditor } from './sourceEditor';
import { documentOutline, publicationChecks } from './core/workbench';
import { SAMPLE_DOC } from './sample';

/* ------------------------------------------------------------------ */
/* 状态                                                                */
/* ------------------------------------------------------------------ */

export interface AppState {
  assets: Assets;
  content: string;
  inputFormat: InputFormat;
  platform: Platform;
  wechatMath: WechatMath;
  zhihuMath: 'eeimg' | 'dollar';
  zhihuPaste: 'rich' | 'plain';
  wechatLinkFootnotes: boolean;
  zhihuDemoteH1: boolean;
  livePreview: boolean;
  themeName: string;
  customThemes: Record<string, Theme>;
  numbering: Numbering;
  macroSource: string;
  fitMath: boolean;
  phoneWidth: boolean;
  syncScroll: boolean;
  activeArticleId: string;
  articleTitle: string;
  articles: Article[];
}

export type Article = { id: string; title: string } & Pick<AppState,
  'numbering' | 'assets' | 'content' | 'inputFormat' | 'platform' | 'wechatMath' | 'zhihuMath' | 'zhihuPaste'
  | 'wechatLinkFootnotes' | 'zhihuDemoteH1' | 'themeName'>;

const LS_KEY = 'md2publish.v1';
const UNTITLED = '未命名文章';
let library: Awaited<ReturnType<typeof openLibrary>> | undefined;
let storageError = '';
let writes = 0;
let lastWrite = Promise.resolve(true);

function snapshotArticle(current: AppState): Article {
  const { activeArticleId, articleTitle, content, inputFormat, platform, wechatMath,
    zhihuMath, zhihuPaste, wechatLinkFootnotes, zhihuDemoteH1, themeName } = current;
  return { numbering: current.numbering, assets: current.assets, id: activeArticleId, title: articleTitle.trim() || UNTITLED, content, inputFormat,
    platform, wechatMath, zhihuMath, zhihuPaste, wechatLinkFootnotes, zhihuDemoteH1, themeName };
}

function articleState(article: Article, customThemes = state.customThemes) {
  const { id, title, ...settings } = article;
  const knownTheme = BUILTIN_THEMES.some(t => t.name === article.themeName) || Object.hasOwnProperty.call(customThemes, article.themeName);
  return { ...settings, themeName: knownTheme ? article.themeName : DEFAULT_THEME_NAME, numbering: article.numbering ?? defaultNumbering(), assets: article.assets ?? {}, activeArticleId: id, articleTitle: title };
}

function loadState(read = false): AppState {
  const fallback: AppState = {
    assets: {}, content: SAMPLE_DOC,
    inputFormat: 'markdown',
    platform: 'wechat',
    wechatMath: 'svg',
    zhihuMath: 'eeimg',
    zhihuPaste: 'rich',
    wechatLinkFootnotes: true,
    zhihuDemoteH1: true,
    livePreview: true,
    themeName: DEFAULT_THEME_NAME,
    customThemes: {},
    numbering: defaultNumbering(), macroSource: '',
    fitMath: false,
    phoneWidth: false,
    syncScroll: true,
    activeArticleId: 'initial',
    articleTitle: '示例文章',
    articles: [],
  };
  try {
    const old = read && !library?.initial ? localStorage.getItem(LS_KEY) : null;
    if (library?.initial || old) {
      const saved: Partial<AppState> = library?.initial ?? JSON.parse(old!);
      const restored = { ...fallback, ...saved, content: saved.content ?? SAMPLE_DOC };
      const themeNames = new Set([...BUILTIN_THEMES, ...Object.values(restored.customThemes)].map(({ name }) => name));
      if (!themeNames.has(restored.themeName)) restored.themeName = DEFAULT_THEME_NAME;
      restored.articles = restored.articles.map((article) => themeNames.has(article.themeName)
        ? article : { ...article, themeName: DEFAULT_THEME_NAME });
      const active = restored.articles.find((article) => article.id === restored.activeArticleId);
      if (active) return { ...restored, ...articleState(active, restored.customThemes) };
      restored.articleTitle = restored.content === SAMPLE_DOC ? '示例文章' : '原有草稿';
      restored.articles = [snapshotArticle(restored)];
      return restored;
    }
  } catch {
    storageError = '原有数据无法读取，已暂停保存';
  }
  fallback.articles = [snapshotArticle(fallback)];
  return fallback;
}

const state = loadState();
let saveTimer: number | undefined;
let pendingSourceSave = false;

function articlesWithCurrent() {
  const active = snapshotArticle(state);
  return state.articles.map((article) => article.id === active.id ? active : article);
}

function persistState(next: AppState, manual = false, imported: Snapshot[] = []): boolean {
  if (!library || storageError) {
    showSaveStatus(storageError + '。请先下载源文件或备份，再刷新。', true);
    return false;
  }
  window.clearTimeout(saveTimer);
  pendingSourceSave = false;
  Object.assign(state, next);
  writes++;
  showSaveStatus('正在保存…');
  lastWrite = library.save(next, manual, imported).then(() => true, (error) => {
    storageError ||= error.message || '保存失败';
    return false;
  }).finally(() => {
    writes--;
    if (storageError) showSaveStatus(storageError + '。请先下载源文件或备份，再刷新。', true);
    else if (!writes && !pendingSourceSave) showSaveStatus('已保存到此浏览器');
  });
  return true;
}

function saveState() {
  persistState({ ...state, articles: articlesWithCurrent() });
}

function scheduleSourceSave() {
  pendingSourceSave = true;
  if (!storageError) showSaveStatus('正在编辑…');
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveState, 350);
}

function flushSource() {
  if (pendingSourceSave) saveState();
}
window.addEventListener('pagehide', flushSource);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSource(); });
window.addEventListener('beforeunload', event => {
  flushSource();
  if (writes || pendingSourceSave || storageError) {
    event.preventDefault();
    event.returnValue = true;
  }
});

function allThemes(): Theme[] {
  return [...BUILTIN_THEMES, ...Object.values(state.customThemes)];
}

/** 主题编辑器里调节时，优先使用此临时主题（实时生效） */
let activeThemeOverride: Theme | null = null;

function currentTheme(): Theme {
  if (activeThemeOverride) return activeThemeOverride;
  return allThemes().find((t) => t.name === state.themeName) || BUILTIN_THEMES[0]!;
}

/* ------------------------------------------------------------------ */
/* UI 骨架                                                             */
/* ------------------------------------------------------------------ */

const app = document.getElementById('app')!;
app.inert = true;

app.innerHTML = `
<header class="topbar">
  <div class="brand">MD 排版助手 <span class="brand-sub">知乎 & 公众号</span></div>
  <div class="controls">
    <button id="articlesBtn" class="btn ghost">我的文章</button>
    <label class="ctl">输入
      <select id="format">
        <option value="markdown">Markdown</option>
        <option value="latex">LaTeX（子集）</option>
      </select>
    </label>
    <div class="seg" id="platformSeg">
      <button data-platform="wechat" class="seg-btn">公众号</button>
      <button data-platform="zhihu" class="seg-btn">知乎</button>
    </div>
    <label class="ctl" id="themeCtl">主题
      <select id="theme"></select>
    </label>
    <button id="themeEditBtn" class="btn ghost primary-text" title="无需写 CSS，通过可视化表单自由调节排版与色彩">排版与主题</button>
    <label class="ctl" id="wechatMathCtl">公式
      <select id="wechatMath">
        <option value="svg">SVG 矢量（推荐）</option>
        <option value="svg-px">SVG 固定像素（兼容旧内核）</option>
        <option value="png">PNG 位图</option>
      </select>
    </label>
    <label class="ctl" id="zhihuMathCtl">公式
      <select id="zhihuMath">
        <option value="eeimg">知乎公式（区分行内与行间）</option>
        <option value="dollar">$…$ 文本（知乎自行渲染）</option>
      </select>
    </label>
    <label class="ctl" id="zhihuPasteCtl">粘贴方式
      <select id="zhihuPaste">
        <option value="rich">富文本</option>
        <option value="plain">Markdown 纯文本</option>
      </select>
    </label>
    <button id="copyBtn" class="btn primary">复制到公众号</button>
    <div class="menu-wrap">
      <button id="moreBtn" class="btn ghost">更多 ▾</button>
      <div id="moreMenu" class="menu hidden">
        <button id="projectBtn">导入工程</button>
        <button data-act="open">打开 .md / .tex 文件…</button>
        <button data-act="saveSource">保存源文件</button>
        <button data-act="downloadHtml">下载 HTML</button>
        <button data-act="saveDiagrams">下载交换图 ZIP</button>
        <button data-act="loadSample">载入示例</button>
        <button data-act="clear" class="danger">清空</button>
      </div>
    </div>
  </div>
</header>

<main class="workspace">
  <aside id="outline" class="pane hidden">
    <div class="pane-head"><strong>文档大纲</strong><button class="pane-btn" id="hideOutline" aria-label="关闭大纲">✕</button></div>
    <nav id="outlineItems" aria-label="文档大纲"></nav>
  </aside>
  <section class="pane editor-pane">
    <div class="pane-head">
      <button id="toggleOutline" class="pane-btn" aria-expanded="false" aria-controls="outline">☰ 大纲</button>
      <input id="articleTitle" class="article-title" aria-label="文章标题" placeholder="未命名文章" maxlength="120">
      <span class="pane-head-hint" id="inputHint"></span>
    </div>
    <div id="editorTools" class="editor-tools" role="toolbar" aria-label="正文格式">
      <button type="button" class="pane-btn" data-format-action="bold">加粗</button>
      <button type="button" class="pane-btn" data-format-action="italic">斜体</button>
      <button type="button" class="pane-btn" data-format-action="underline">下划线</button>
      <button type="button" class="pane-btn" data-format-action="strike">删除线</button>
      <button type="button" class="pane-btn" data-format-action="quote">引用</button>
      <button type="button" class="pane-btn" data-format-action="footnote">脚注</button>
      <button type="button" class="pane-btn" id="resourcesBtn">图表与资源</button>
      <button type="button" class="pane-btn" id="mathBtn">数学设置</button>
      <button type="button" class="pane-btn" id="findBtn" aria-controls="findPanel" aria-expanded="false" aria-keyshortcuts="Control+F Control+H">查找替换</button>
    </div>
    <div id="findPanel" class="find-panel hidden" aria-label="查找和替换">
      <div class="find-row">
        <input id="findQuery" type="search" aria-label="查找内容" placeholder="查找">
        <button type="button" class="pane-btn" id="findPrevious" title="上一个匹配" aria-label="上一个匹配">↑</button>
        <button type="button" class="pane-btn" id="findNext" title="下一个匹配" aria-label="下一个匹配">↓</button>
        <label class="pane-check"><input type="checkbox" id="findCase"> 区分大小写</label>
        <button type="button" class="pane-btn" id="findClose" aria-label="关闭查找">关闭</button>
      </div>
      <div class="find-row">
        <input id="replaceQuery" type="text" aria-label="替换为" placeholder="替换为">
        <button type="button" class="pane-btn" id="replaceOne">替换</button>
        <button type="button" class="pane-btn" id="replaceAll">全部替换</button>
        <span id="findStatus" role="status"></span>
      </div>
    </div>
    <div id="editor" class="source-editor"></div>
    <div class="statusbar"><span id="articleSaveStatus" role="status"></span>
      <button class="pane-btn" id="historyBtn">历史版本</button></div>
  </section>
  <section class="pane preview-pane">
    <div class="pane-head">
      <div class="tabs">
        <button class="tab active" data-tab="preview">预览</button>
        <button class="tab" data-tab="html">HTML 源码</button>
      </div>
      <div class="preview-opts">
        <label class="pane-check" title="关闭后仅在点击「刷新」时更新预览，适合超长文档">
          <input type="checkbox" id="livePreview"> 实时
        </label>
        <button id="refreshBtn" class="pane-btn" title="立即刷新预览（Ctrl+Enter）">刷新</button>
        <button id="locateBtn" class="pane-btn" title="在预览中定位光标所在段落">定位到当前段</button><span class="reverse-hint">双击预览返回源码</span>
        <label class="pane-check" id="wechatLinkWrap" title="公众号正文不支持外部链接，勾选后转为文末参考链接">
          <input type="checkbox" id="wechatLinkFootnotes"> 外链转引用
        </label>
        <label class="pane-check" id="zhihuH1Wrap" title="知乎文章标题单独填写，勾选后正文 H1 降为 H2">
          <input type="checkbox" id="zhihuDemoteH1"> H1→H2
        </label>
        <label class="phone-toggle"><input type="checkbox" id="phoneWidth"> 手机宽度</label>
        <label class="pane-check"><input type="checkbox" id="syncScroll"> 同步滚动</label>
      </div>
    </div>
    <div class="pane-body">
      <iframe title="文章预览，双击正文定位源码" id="preview" class="preview-frame" sandbox="allow-scripts"></iframe>
      <pre id="htmlView" class="html-view hidden"></pre>
    </div>
    <div class="statusbar">
      <span id="stats"></span>
      <button id="warnBtn" class="warn-btn">发布检查</button>
      <button id="copyPlainBtn" class="plain-copy hidden">复制 Markdown 文本</button>
    </div>
  </section>
</main>

<dialog id="footnoteDialog" class="articles-dialog" aria-labelledby="footnoteTitle">
  <div class="modal-head"><span id="footnoteTitle">添加脚注</span></div>
  <form id="footnoteForm" class="modal-body footnote-form">
    <textarea id="footnoteText" aria-label="脚注内容" rows="3" required placeholder="填写注释或参考文献" autofocus></textarea>
    <div class="footnote-actions">
      <button id="footnoteCancel" type="button" class="btn ghost">取消</button>
      <button type="submit" class="btn primary">插入脚注</button>
    </div>
  </form>
</dialog>

<!-- 主题抽屉：编辑主题时右侧预览始终可见 -->
<div id="themeModal" class="theme-drawer hidden">
  <div class="drawer-card">
    <div class="modal-head drawer-head">
      <div class="modal-tabs">
        <button class="modal-tab active" data-modaltab="visual">版式设计</button>
        <button class="modal-tab" data-modaltab="code">主题 JSON</button>
      </div>
      <button class="modal-close" id="themeCloseBtn" title="关闭（未保存的修改将还原）">✕</button>
    </div>

    <!-- 直观调节面板 -->
    <div id="visualTabPanel" class="drawer-body theme-visual-panel">
      <div class="gallery-head">
        <div class="vgroup-title">主题库 <span class="vgroup-sub">点击卡片即刻预览</span></div>
        <button type="button" id="galleryToggle" class="link-btn">收起</button>
      </div>
      <div class="gallery-filters" aria-label="主题分类">
        <button data-category="all" aria-pressed="true">全部</button>
        <button data-category="reading">阅读与讲义</button>
        <button data-category="world">世界纹样</button>
        <button data-category="art">西方奇幻</button>
        <button data-category="custom">我的</button>
      </div>
      <div id="themeGallery" class="theme-gallery"></div>

      <div class="visual-controls">
          <!-- 主题主色调 -->
          <div class="vgroup">
            <div class="vgroup-title">主题色</div>
            <div class="color-palette" id="colorPalette">
              <button type="button" class="color-dot" data-color="#315491" style="background:#315491" title="蓝墨"></button>
              <button type="button" class="color-dot" data-color="#943d30" style="background:#943d30" title="朱红"></button>
              <button type="button" class="color-dot" data-color="#216657" style="background:#216657" title="松绿"></button>
              <button type="button" class="color-dot" data-color="#343434" style="background:#343434" title="墨黑"></button>
              <button type="button" class="color-dot" data-color="#ef7060" style="background:#ef7060;" title="橙心暖橙"></button>
              <button type="button" class="color-dot" data-color="#35b378" style="background:#35b378;" title="绿意森林"></button>
              <button type="button" class="color-dot" data-color="#009688" style="background:#009688;" title="兰青雅墨"></button>
              <button type="button" class="color-dot" data-color="#773098" style="background:#773098;" title="姹紫高贵"></button>
              <button type="button" class="color-dot" data-color="#d84c37" style="background:#d84c37;" title="红绯朱红"></button>
              <button type="button" class="color-dot" data-color="#e29c45" style="background:#e29c45;" title="山吹金黄"></button>
              <button type="button" class="color-dot" data-color="#4a90d9" style="background:#4a90d9;" title="科技天蓝"></button>
              <button type="button" class="color-dot" data-color="#1a3c6e" style="background:#1a3c6e;" title="藏蓝学术"></button>
              <button type="button" class="color-dot" data-color="#40b8fa" style="background:#40b8fa;" title="全栈冰蓝"></button>
              <button type="button" class="color-dot" data-color="#2584b5" style="background:#2584b5;" title="雁栖湖蓝"></button>
              <button type="button" class="color-dot" data-color="#9c27b0" style="background:#9c27b0;" title="蔷薇雅紫"></button>
              <button type="button" class="color-dot" data-color="#52b788" style="background:#52b788;" title="嫩青初春"></button>
              <button type="button" class="color-dot" data-color="#e78e34" style="background:#e78e34;" title="柠檬暖黄"></button>
              <button type="button" class="color-dot" data-color="#212122" style="background:#212122;" title="极客暗黑"></button>
              <label class="custom-color-picker" title="自由选色">
                <input type="color" id="vPrimaryColor" value="#ef7060">
                <span id="vColorHex" class="color-hex-tag">#ef7060</span>
              </label>
            </div>
          </div>

          <!-- 正文排版 -->
          <div class="vgroup">
            <div class="vgroup-title">字体与段落</div>
            <div class="form-grid">
              <label class="vlabel">正文字体<select id="vFontFamily"></select></label>
              <label class="vlabel">西文字体<select id="vWesternFont"></select></label>
              <label class="vlabel">标题字体<select id="vHeadingFont"></select></label>
              <label class="vlabel">引文字体<select id="vQuoteFont"></select></label>
              <label class="vlabel">章饰<select id="vOrnament"></select></label>
              <label class="vlabel">正文颜色<input id="vTextColor" type="color"></label>
            </div>
            <div id="typeSpecimen">
              <div>第一节　数列的极限</div>
              <p>从 Cauchy 数列到 Banach 空间，1821 年。</p>
              <blockquote>“任意小”究竟是什么意思？</blockquote>
            </div>
            <small class="font-note">西文字体用于英文与数字，公式和代码独立排版。缺少所选字体时使用设备上的备用字体。</small>
            <div class="form-grid">
              <label class="vlabel">字距 <output id="spacingValue"></output>
                <input id="vSpacing" type="range" min="0" max="2" step="0.1"></label>
              <label class="vlabel">段距 <output id="gapValue"></output>
                <input id="vGap" type="range" min="0" max="2" step="0.05"></label>
            </div>
            <div class="form-grid type-buttons">
              <label class="vlabel">正文字号
                <div class="btn-group" id="vFontSizeGroup">
                  <button type="button" class="opt-btn" data-val="14">14px 紧凑</button>
                  <button type="button" class="opt-btn active" data-val="15">15px 标准</button>
                  <button type="button" class="opt-btn" data-val="16">16px 舒适</button>
                  <button type="button" class="opt-btn" data-val="17">17px 大字</button>
                  <button type="button" class="opt-btn" data-val="18">18px</button>
                </div>
              </label>

              <label class="vlabel">行间距
                <div class="btn-group" id="vLineHeightGroup">
                  <button type="button" class="opt-btn" data-val="1.6">1.6 紧凑</button>
                  <button type="button" class="opt-btn active" data-val="1.8">1.8 适中</button>
                  <button type="button" class="opt-btn" data-val="1.9">1.9</button>
                  <button type="button" class="opt-btn" data-val="2.0">2.0 舒缓</button>
                  <button type="button" class="opt-btn" data-val="2.2">2.2 宽松</button>
                </div>
              </label>

              <label class="vlabel">正文对齐与缩进
                <div class="switch-col">
                  <label class="switch-row">
                    <input type="checkbox" id="vJustify">
                    <span>两端对齐 (文本工整端正)</span>
                  </label>
                  <label class="switch-row">
                    <input type="checkbox" id="vIndent">
                    <span>首行缩进 2 字符 (适合传统散文/论文)</span>
                  </label>
                </div>
              </label>
            </div>
          </div>

          <!-- 标题与重点强调 -->
          <div class="vgroup">
            <div class="vgroup-title">章节与定理</div>
            <label class="vlabel">定义、定理与例题
              <select id="vCardStyle">
                <option value="grid">方格底纹 · 按类型分色</option>
                <option value="plain">书页 · 无边框</option>
                <option value="rule">旁线 · 单色</option>
                <option value="tint">浅底 · 单色</option>
                <option value="classic">原版彩色标签</option>
              </select>
            </label>
            <label class="switch-row"><input id="vChapterRule" type="checkbox">一级标题下加细线</label>
            <div class="vgroup-title">二级标题</div>
            <div class="btn-group h2-styles" id="vH2Group">
              <button type="button" class="opt-btn active" data-val="plain">素标题</button>
              <button type="button" class="opt-btn" data-val="hairline">通栏细线</button>
              <button type="button" class="opt-btn" data-val="solid-pill">实色徽章</button>
              <button type="button" class="opt-btn" data-val="border-left">▌ 左侧竖彩条</button>
              <button type="button" class="opt-btn" data-val="border-bottom">─ 底部强调线</button>
              <button type="button" class="opt-btn" data-val="pill">⬭ 胶囊圆角浅徽章</button>
              <button type="button" class="opt-btn" data-val="badge">▍ 宽彩块带底色</button>
              <button type="button" class="opt-btn" data-val="bracket">【 优雅方头括号 】</button>
              <button type="button" class="opt-btn" data-val="center">✦ 极简居中</button>
            </div>
          </div>

          <!-- 强调文字与表格风格 -->
          <div class="vgroup">
            <div class="vgroup-title">加粗强调 & 表格排版</div>
            <div class="form-grid">
              <label class="vlabel">加粗字 (Strong) 呈现
                <select id="vStrongStyle">
                  <option value="color">主题色高亮</option>
                  <option value="marker">荧光笔下划背景标记</option>
                  <option value="black">纯黑内敛加粗</option>
                </select>
              </label>
              <label class="vlabel">表格风格
                <select id="vTableStyle">
                  <option value="striped">交替斑马纹全网格 (易读)</option>
                  <option value="academic">学术经典三线表 (顶底粗线无竖线)</option>
                  <option value="bordered">简约全框方格</option>
                </select>
              </label>
            </div>
          </div>

          <!-- 引用块与代码 -->
          <div class="vgroup">
            <div class="vgroup-title">引用块 & 代码块配色</div>
            <div class="form-grid">
              <label class="vlabel">引用块风格
                <select id="vQuoteStyle">
                  <option value="bar">彩条浅底（经典好看）</option>
                  <option value="double-border">双线学术框</option>
                  <option value="card">浅灰微圆角卡片</option>
                  <option value="minimal">纯净极简灰边</option>
                </select>
              </label>
              <label class="vlabel">代码块配色
                <select id="vCodeTheme">
                  <option value="one-dark">One Dark (深色科技专业)</option>
                  <option value="github-light">GitHub Light (清爽浅白)</option>
                  <option value="dracula">Dracula (暗夜吸血鬼高对比)</option>
                  <option value="monokai">Monokai (复古暖调暗黑)</option>
                  <option value="solarized-light">Solarized Light (米黄护眼底)</option>
                </select>
              </label>
            </div>
          </div>
        </div>
      </div>

    <!-- 专家代码 (JSON) 面板 -->
    <div id="codeTabPanel" class="drawer-body theme-edit-body hidden">
      <div class="theme-edit-left">
        <div class="field-row">
          <label class="ctl">选择主题
            <select id="themeEditBase"></select>
          </label>
          <button id="themeLoadBtn" class="btn ghost">载入</button>
        </div>
        <textarea id="themeJson" spellcheck="false"></textarea>
      </div>
      <div class="theme-edit-right">
        <div class="theme-edit-hint">
          <strong>专家模式</strong>：支持任意 CSS 选择器（p / h2 / blockquote / pre / th / img…），值是内联 CSS。
          「root」是公众号全文外层容器。在直观模式调节时，本 JSON 会自动同步更新。
        </div>
        <div class="field-col">
          <label class="ctl">保存为 <input id="themeSaveName" type="text" placeholder="我的主题"></label>
          <div class="btn-row">
            <button id="themePreviewApplyBtn" class="btn ghost">临时预览</button>
            <button id="themeSaveBtn" class="btn primary">保存主题</button>
            <button id="themeExportBtn" class="btn ghost">导出 JSON</button>
            <button id="themeImportBtn" class="btn ghost">导入 JSON</button>
            <button id="themeDeleteBtn" class="btn danger ghost">删除当前</button>
          </div>
        </div>
      </div>
    </div>

    <div id="drawerFooter" class="drawer-footer">
      <div class="footer-row">
        <input id="vThemeSaveName" type="text" placeholder="自定义主题名称">
        <button id="vThemeResetBtn" class="btn ghost">还原修改</button>
        <button id="vThemeSaveBtn" class="btn primary">保存并应用</button>
      </div>
      <div class="footer-hint" id="themeDirtyHint">未保存的修改在关闭抽屉时会自动还原</div>
    </div>
  </div>
</div>

<div id="warnModal" class="modal hidden">
  <div class="modal-card">
    <div class="modal-head"><span>发布检查</span><button class="modal-close" id="warnCloseBtn">✕</button></div>
    <div class="modal-body"><ul id="warnList" class="warn-list"></ul></div>
  </div>
</div>

<input type="file" id="fileInput" accept=".md,.markdown,.txt,.tex" class="hidden">

<dialog id="articlesDialog" class="articles-dialog" aria-labelledby="articlesHeading">
  <div class="modal-head">
    <span id="articlesHeading">我的文章</span>
    <form method="dialog"><button class="modal-close" aria-label="关闭文章列表">✕</button></form>
  </div>
  <div class="modal-body">
    <div class="articles-actions">
      <button id="newArticleBtn" class="btn primary">新建文章</button>
      <button id="exportLibrary" class="btn ghost">导出备份</button>
      <button id="importLibrary" class="btn ghost">导入备份</button>
      <input hidden type="file" accept=".json" id="backupFile">
      <input id="articleSearch" type="search" placeholder="搜索标题或正文" aria-label="搜索标题或正文">
      <span id="articleDialogStatus" role="status"></span>
    </div>
    <ul id="articleList" class="article-list"></ul>
  </div>
</dialog>
${projectMarkup}
<dialog id="mathDialog" class="articles-dialog" aria-labelledby="mathHeading">
  <div class="modal-head"><span id="mathHeading">数学设置</span>
    <form method="dialog"><button class="modal-close" aria-label="关闭数学设置">✕</button></form>
  </div>
  <div class="modal-body">
    <label class="vlabel"><strong>定理环境编号 · 当前文章</strong>
      <select id="counterMode">
        <option value="shared">全部共用计数器</option>
        <option value="separate">每种环境分别计数</option>
        <option value="groups">自定义分组</option>
        <option value="source">沿用 LaTeX 原稿声明</option>
      </select>
    </label>
    <div id="counterOptions" hidden>
      <p>每行一组，环境名用空格或逗号分隔。未列出的环境分别计数。</p>
      <textarea id="counterGroups" rows="3" spellcheck="false" aria-label="计数器分组"></textarea>
    </div>
    <p>仅用于 LaTeX 定理类环境。证明和无编号环境不占号，交叉引用同步更新。</p>
    <label for="macroSource"><strong>个人宏库</strong> · 所有文章共用</label>
    <p>支持 newcommand、renewcommand、DeclareMathOperator 和 def。文章中的同名定义优先。</p>
    <textarea id="macroSource" spellcheck="false" rows="8"></textarea>
    <button class="pane-btn" id="macroExample">追加示例</button>
    <label class="math-fit"><input type="checkbox" id="fitMath"> 超宽行间公式等比缩放</label>
    <p>关闭时可横向滚动。该设置用于预览和公众号，知乎会重新排版。</p>
    <div id="mathStatus" role="alert"></div>
    <button class="btn primary" id="saveMath">保存并应用</button>
  </div>
</dialog>
<dialog id="versionsDialog" class="articles-dialog" aria-labelledby="versionHeading">
  <div class="modal-head">
    <span id="versionHeading">历史版本</span>
    <form method="dialog"><button class="modal-close" aria-label="关闭历史版本">✕</button></form>
  </div>
  <div class="modal-body">
    <div class="articles-actions"><button id="pinVersion" class="btn primary">保存当前版本</button>
      <span>每篇保留最近 20 个版本</span></div>
    <p id="versionStatus" role="status"></p>
    <ul id="versionList" class="article-list"></ul>
    <label><input type="checkbox" id="compareVersion"> 对比当前正文，折叠相同的开头与结尾</label>
    <pre id="versionPreview"></pre>
    <button class="btn primary" id="restoreVersion" disabled>恢复为新文章</button>
  </div>
</dialog>
`;

/* ------------------------------------------------------------------ */
/* 元素引用                                                            */
/* ------------------------------------------------------------------ */

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => app.querySelector(sel) as T;
const editor = createSourceEditor($('#editor'), onSourceChange, () => state.macroSource);
const preview = $<HTMLIFrameElement>('#preview');
const htmlView = $<HTMLElement>('#htmlView');
const themeSel = $<HTMLSelectElement>('#theme');
const copyBtn = $<HTMLButtonElement>('#copyBtn');
const statsEl = $<HTMLElement>('#stats');
const warnBtn = $<HTMLButtonElement>('#warnBtn');
const warnModal = $('#warnModal');
const copyPlainBtn = $<HTMLButtonElement>('#copyPlainBtn');
const fileInput = $<HTMLInputElement>('#fileInput');
const inputHint = $<HTMLElement>('#inputHint');
const locateBtn = $<HTMLButtonElement>('#locateBtn');
const articleTitle = $<HTMLInputElement>('#articleTitle');
const articlesDialog = $<HTMLDialogElement>('#articlesDialog');

function showSaveStatus(message: string, failed = false) {
  const status = $('#articleSaveStatus');
  status.textContent = message;
  status.classList.toggle('status-error', failed);
  $('#articleDialogStatus').textContent = failed ? message : '';
}

let lastResult: Awaited<ReturnType<typeof convert>> | null = null;
let lastError: string | null = null;
let activeTab: 'preview' | 'html' = 'preview';

/* ------------------------------------------------------------------ */
/* 核心：平滑双向同步滚动（postMessage，预览保持沙箱隔离）              */
/* ------------------------------------------------------------------ */

let previewScrollLockUntil = 0;
let editorScrollRaf = 0;
let previewReady = false;
let previewNeedsRestore = false;
let previewRevision = -1;
let previewArticleId: string | undefined;
let locationRequest = 0;
let pendingLocation: (SourceLocation & { id: number }) | null = null;

interface ScrollPosition { editor: number; preview: number }
const scrollPositions = new Map<string, ScrollPosition>();
const scrollKey = (id: string) => 'md2publish.scroll.v1:' + id;

function articleScrollPosition(): ScrollPosition {
  const id = state.activeArticleId;
  const cached = scrollPositions.get(id);
  if (cached) return cached;
  const position = { editor: 0, preview: 0 };
  try {
    const saved = JSON.parse(sessionStorage.getItem(scrollKey(id)) ?? 'null') as Partial<ScrollPosition> | null;
    if (typeof saved?.editor === 'number' && Number.isFinite(saved.editor) && saved.editor >= 0) position.editor = saved.editor;
    if (typeof saved?.preview === 'number' && Number.isFinite(saved.preview) && saved.preview >= 0) position.preview = saved.preview;
  } catch { /* the preview can still keep its current position in memory */ }
  scrollPositions.set(id, position);
  return position;
}

function rememberScroll(pane: keyof ScrollPosition, top: number) {
  if (!Number.isFinite(top) || top < 0) return;
  const position = articleScrollPosition();
  if (position[pane] === top) return;
  position[pane] = top;
  try { sessionStorage.setItem(scrollKey(state.activeArticleId), JSON.stringify(position)); }
  catch { /* storage may be disabled */ }
}

function restoreEditorScroll() {
  previewScrollLockUntil = Date.now() + 120;
  editor.scroll.scrollTop = articleScrollPosition().editor;
}

/** 注入预览 iframe 的滚动代理：沙箱内回传/接收滚动比例 */
const PREVIEW_SCROLL_SCRIPT = `<script>
(function () {
  var lock = false;
  var unlockTimer;
  var revision = Number(document.documentElement.dataset.previewRevision);
  var navigation;
  var anchors;
  var measuredWidth;
  var measuredHeight;
  function scroller() { return document.scrollingElement || document.documentElement || document.body; }
  function buildAnchors() {
    var el = scroller();
    if (anchors && measuredWidth === innerWidth && measuredHeight === el.scrollHeight) return anchors;
    measuredWidth = innerWidth;
    measuredHeight = el.scrollHeight;
    if (!navigation) {
      var raw = document.getElementById('md2-source-sync');
      navigation = raw ? JSON.parse(raw.textContent) : { count: 0, probes: [] };
    }
    var points = [];
    function add(line, element) {
      points.push([line, element.getBoundingClientRect().top + el.scrollTop]);
    }
    document.querySelectorAll('[data-source-lines]').forEach(function (element) {
      var line = Number(element.getAttribute('data-source-lines').split(':')[0]);
      if (Number.isFinite(line)) add(line, element);
    });
    if (!points.length && navigation.probes.length) {
      var byPrefix = new Map();
      document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li').forEach(function (node, index) {
        var text = node.textContent.replace(/[^\\p{L}\\p{N}]+/gu, '').toLowerCase();
        if (text.length < 4) return;
        var key = text.slice(0, 4);
        if (!byPrefix.has(key)) byPrefix.set(key, []);
        byPrefix.get(key).push({ index: index, node: node, text: text });
      });
      var previous = -1;
      var offsets = new Map();
      navigation.probes.forEach(function (probe) {
        var key = probe[1].slice(0, 4);
        var choices = byPrefix.get(key);
        if (!choices) return;
        var i = offsets.get(key) || 0;
        while (i < choices.length && choices[i].index <= previous) i++;
        var candidate = choices[i];
        if (candidate && candidate.text.startsWith(probe[1])) {
          add(probe[0], candidate.node);
          previous = candidate.index;
          i++;
        }
        offsets.set(key, i);
      });
    }
    if (!points.length) return anchors = [];
    anchors = [[0, 0]];
    points.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    points.forEach(function (point) {
      var last = anchors[anchors.length - 1];
      if (point[0] > last[0] && point[1] > last[1]) anchors.push(point);
    });
    anchors.push([navigation.count, measuredHeight]);
    return anchors;
  }
  function mappedPosition(value, axis) {
    var points = buildAnchors();
    if (points.length < 3) return null;
    var low = 0, high = points.length - 1;
    while (low + 1 < high) {
      var middle = (low + high) >>> 1;
      if (points[middle][axis] <= value) low = middle;
      else high = middle;
    }
    var a = points[low], b = points[high], other = 1 - axis;
    var ratio = Math.max(0, Math.min(1, (value - a[axis]) / Math.max(1, b[axis] - a[axis])));
    return a[other] + ratio * (b[other] - a[other]);
  }
  function programmaticScroll() {
    lock = true;
    clearTimeout(unlockTimer);
    unlockTimer = setTimeout(function () { lock = false; }, 100);
  }
  function reportScroll() {
    var el = scroller();
    var max = el.scrollHeight - el.clientHeight;
    parent.postMessage({ type: 'md2-scroll', revision: revision, top: el.scrollTop,
      ratio: max > 0 ? el.scrollTop / max : 0,
      line: !lock && max > 0 ? mappedPosition(el.scrollTop, 1) : null, sync: !lock }, '*');
  }
  document.addEventListener('DOMContentLoaded', function () {
    var initialTop = Number(document.documentElement.dataset.previewTop);
    if (initialTop > 0) {
      programmaticScroll();
      scroller().scrollTop = initialTop;
    }
  });
  function sourceBlock(request) {
    var mapped, span = Infinity;
    document.querySelectorAll('[data-source-lines]').forEach(function (element) {
      var range = element.getAttribute('data-source-lines').split(':').map(Number);
      var length = range[1] - range[0];
      if (range[0] <= request.line && request.line < range[1] && length <= span) {
        mapped = element;
        span = length;
      }
    });
    if (mapped) return mapped;
    var max = Math.max(1, scroller().scrollHeight);
    var top = scroller().scrollTop;
    var blocks = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,pre,th,td,blockquote'))
      .map(function (element) {
        return {
          element: element,
          text: element.textContent.replace(/[^\\p{L}\\p{N}]+/gu, '').toLowerCase(),
          distance: Math.abs((element.getBoundingClientRect().top + top) / max - request.progress)
        };
      });
    for (var probe of request.probes) {
      var best;
      for (var block of blocks) {
        if (!block.text.includes(probe)) continue;
        if (!best || best.element.contains(block.element) || block.distance < best.distance ||
            (block.distance === best.distance && block.text.length < best.text.length)) best = block;
      }
      if (best) return best.element;
    }
  }
  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (ev.source !== parent || !d || d.revision !== revision) return;
    if (d.type === 'md2-locate-source') {
      var target = sourceBlock(d);
      if (target) {
        programmaticScroll();
        target.scrollIntoView({ block: 'center' });
        reportScroll();
        target.animate([{ outline: '2px solid #4a7dd9' }, { outline: '2px solid transparent' }], 900);
      }
      parent.postMessage({ type: 'md2-locate-result', id: d.id, found: !!target }, '*');
      return;
    }
    if (d.type !== 'md2-scroll-to' && d.type !== 'md2-restore-scroll') return;
    var el = scroller();
    programmaticScroll();
    var max = Math.max(0, el.scrollHeight - el.clientHeight);
    if (d.type === 'md2-restore-scroll') {
      el.scrollTop = Math.min(max, Math.max(0, Number(d.top) || 0));
    } else {
      var ratio = Math.max(0, Math.min(1, Number(d.ratio) || 0));
      var mapped = ratio > 0 && ratio < 0.999 && typeof d.line === 'number' ? mappedPosition(d.line, 0) : null;
      el.scrollTop = mapped === null ? ratio * max : Math.min(max, mapped);
    }
    reportScroll();
  });
  document.addEventListener('scroll', reportScroll, { passive: true });
  document.addEventListener('dblclick', function (event) {
    if (event.target.closest('a,button,input')) return;
    var el = event.target.closest('[data-source-lines],p,li,pre,h1,h2,h3,h4,h5,h6,td,blockquote') || event.target;
    var source = el.closest('[data-source-lines]');
    var y = el.getBoundingClientRect().top + scroller().scrollTop;
    var line = source ? Number(source.dataset.sourceLines.split(':')[0]) : mappedPosition(y, 1);
    if (line == null) line = navigation.count * y / Math.max(1, scroller().scrollHeight);
    parent.postMessage({type:'md2-jump', revision:revision, line:Math.round(line)}, '*');
  });
  document.addEventListener('click', function (event) {
    var diagram = event.target.closest && event.target.closest('button[data-save-diagram],button[data-copy-diagram]');
    if (diagram) {
      parent.postMessage({ type: 'md2-diagram', revision: revision,
        diagramId: diagram.dataset.copyDiagram || diagram.dataset.saveDiagram,
        copy: diagram.hasAttribute('data-copy-diagram') }, '*');
      return;
    }
    var link = event.target.closest && event.target.closest('a[href^="#latex-ref-"]');
    if (!link) return;
    var target = document.getElementById(link.getAttribute('href').slice(1));
    if (target) { event.preventDefault(); target.scrollIntoView(); }
  });
})();
</script>`;

// 左侧编辑器滚动 -> 同步右侧预览
function syncPreviewScroll() {
  if (!state.syncScroll || !previewReady || activeTab !== 'preview'
    || previewArticleId !== state.activeArticleId || resultRevision !== conversionRevision) return;
  const max = editor.scroll.scrollHeight - editor.scroll.clientHeight;
  const ratio = max > 0 ? editor.scroll.scrollTop / max : 0;
  const line = ratio > 0 && ratio < 0.999 ? editor.lineAtTop(editor.scroll.scrollTop) : undefined;
  preview.contentWindow?.postMessage({ type: 'md2-scroll-to', revision: previewRevision, ratio, line }, '*');
}

function restorePreviewScroll() {
  if (!previewReady || !previewNeedsRestore || activeTab !== 'preview'
    || previewArticleId !== state.activeArticleId) return;
  previewNeedsRestore = false;
  preview.contentWindow?.postMessage({
    type: 'md2-restore-scroll', revision: previewRevision, top: articleScrollPosition().preview,
  }, '*');
}

function locateInPreview() {
  if (!previewReady || !pendingLocation || resultRevision !== conversionRevision) return false;
  previewNeedsRestore = false;
  preview.contentWindow?.postMessage({ type: 'md2-locate-source', revision: previewRevision, ...pendingLocation }, '*');
  pendingLocation = null;
  return true;
}

editor.scroll.addEventListener('scroll', () => {
  rememberScroll('editor', editor.scroll.scrollTop);
  if (!state.syncScroll || Date.now() < previewScrollLockUntil) return;
  if (editorScrollRaf) return;
  editorScrollRaf = requestAnimationFrame(() => {
    editorScrollRaf = 0;
    syncPreviewScroll();
  });
}, { passive: true });

// 右侧预览滚动 -> 同步左侧编辑器
window.addEventListener('message', (ev) => {
  if (ev.source !== preview.contentWindow) return;
  const d = ev.data as {
    type?: string; ratio?: number; top?: number; line?: number; sync?: boolean; revision?: number;
    id?: number; found?: boolean; diagramId?: string; copy?: boolean;
  } | null;
  if (d?.type === 'md2-jump' && typeof d.line === 'number' && Number.isFinite(d.line)
    && d.revision === previewRevision && previewArticleId === state.activeArticleId) {
    if (resultRevision !== conversionRevision) flash(locateBtn, '请先刷新预览');
    else { previewScrollLockUntil = Date.now() + 400; editor.jump(d.line); }
    return;
  }
  if (d?.type === 'md2-diagram' && typeof d.diagramId === 'string') {
    if (d.revision !== previewRevision || resultRevision !== conversionRevision
      || previewArticleId !== state.activeArticleId) return;
    const svg = lastResult?.diagramSvgs.get(d.diagramId);
    if (svg) {
      if (d.copy) void copyDiagramPng(svg);
      else void saveDiagramPng(svg, d.diagramId);
    }
    return;
  }
  if (d?.type === 'md2-locate-result' && d.id === locationRequest && !d.found) {
    flash(locateBtn, '未找到对应段落');
  }
  if (!d || d.type !== 'md2-scroll' || d.revision !== previewRevision || !previewReady
    || activeTab !== 'preview' || previewArticleId !== state.activeArticleId) return;
  if (typeof d.top === 'number') rememberScroll('preview', d.top);
  if (!state.syncScroll || !d.sync || resultRevision !== conversionRevision
    || typeof d.ratio !== 'number' || !Number.isFinite(d.ratio)) return;
  previewScrollLockUntil = Date.now() + 120;
  const max = editor.scroll.scrollHeight - editor.scroll.clientHeight;
  if (max > 0) editor.scroll.scrollTop = d.ratio > 0 && d.ratio < 0.999 && typeof d.line === 'number' && Number.isFinite(d.line)
    ? editor.topAtLine(d.line) : d.ratio * max;
});

async function saveDiagramPng(svg: string, id: string) {
  try {
    // 知乎/公众号都按位图像素显示，3 倍导出以免糊。
    const png = await svgToPng(svg, 3);
    const link = document.createElement('a');
    link.href = png.dataUrl;
    link.download = diagramFilename(id);
    link.click();
  } catch (error) {
    flash(statsEl, error instanceof Error ? error.message : '交换图下载失败');
  }
}

async function copyDiagramPng(svg: string) {
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      flash(statsEl, '此浏览器无法复制 PNG，请下载上传');
      return;
    }
    // 在点击激活仍有效时发起写入，延迟生成图片数据。
    const png = svgToPng(svg, 3).then(async ({ dataUrl }) => (await fetch(dataUrl)).blob());
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    flash(statsEl, '已复制 PNG，请在知乎插图位置粘贴');
  } catch {
    flash(statsEl, '复制 PNG 失败，请下载上传');
  }
}

/** 把当前文章里的全部交换图打成一个 zip，省去逐张下载。 */
async function saveAllDiagrams() {
  const result = lastResult && resultRevision === conversionRevision ? lastResult : null;
  if (!result || !result.diagramSvgs.size) {
    flash(statsEl, '本文没有交换图');
    return;
  }
  const entries: ZipEntry[] = [];
  for (const [id, svg] of result.diagramSvgs) {
    try {
      const png = await svgToPng(svg, 3);
      entries.push({ name: diagramFilename(id), data: dataUrlBytes(png.dataUrl) });
    } catch { /* 单张失败不影响其余图片 */ }
  }
  if (!entries.length) {
    flash(statsEl, '交换图打包失败');
    return;
  }
  const url = URL.createObjectURL(createZip(entries));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName('zip').replace(/\.zip$/, '') + '-交换图.zip';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  flash(statsEl, '已打包 ' + entries.length + ' 张交换图');
}

preview.addEventListener('load', () => {
  previewReady = true;
  if (!locateInPreview()) restorePreviewScroll();
});

/* ------------------------------------------------------------------ */
/* 转换与渲染                                                          */
/* ------------------------------------------------------------------ */

let convertTimer: number | undefined;
let converting = false;
let pendingConvert = false;
let conversionRevision = 0;
let runningRevision = -1;
let resultRevision = -1;

function showExportSource() {
  if (!lastResult) return;
  htmlView.textContent = state.platform === 'zhihu' && state.zhihuPaste === 'plain'
    ? lastResult.plainText
    : lastResult.exportHtml;
}

async function runConvert() {
  window.clearTimeout(convertTimer);
  const revision = ++conversionRevision;
  if (converting) { pendingConvert = true; return; }
  converting = true;
  runningRevision = revision;
  try {
    const result = await convert(state.content, {
      numbering: state.numbering, assets: state.assets, macroSource: state.macroSource, fitMath: state.fitMath,
      inputFormat: state.inputFormat,
      platform: state.platform,
      theme: currentTheme(),
      wechatMath: state.wechatMath,
      zhihuMath: state.zhihuMath,
      wechatLinkFootnotes: state.wechatLinkFootnotes,
      zhihuDemoteH1: state.zhihuDemoteH1,
      isCurrent: () => revision === conversionRevision,
    });
    if (revision !== conversionRevision) return;
    const replacePreview = result.previewHtml !== lastResult?.previewHtml || previewArticleId !== state.activeArticleId;
    editor.diagnose(result.issues.filter(i => i.error));
    lastResult = result;
    resultRevision = revision;
    lastError = null;
    $<HTMLButtonElement>('#refreshBtn').classList.remove('stale');

    // 预览（保持沙箱隔离；滚动由注入脚本与父页面通过 postMessage 联动）
    if (replacePreview) {
      previewReady = false;
      previewNeedsRestore = true;
      previewRevision = revision;
      previewArticleId = state.activeArticleId;
      const sourceMap = JSON.stringify(sourceSyncMap(state.content, state.inputFormat === 'latex'));
      preview.srcdoc = `<!doctype html><html data-preview-revision="${revision}" data-preview-top="${articleScrollPosition().preview}"><head><meta charset="utf-8"><script type="application/json" id="md2-source-sync">${sourceMap}</script>${PREVIEW_SCROLL_SCRIPT}<style>
      body{margin:0;padding:18px;background:#fff;}
      svg{max-width:100%;}
      button:is([data-save-diagram],[data-copy-diagram]){margin-top:8px;padding:2px 9px;border:1px solid #8e9cb3;border-radius:4px;background:#fff;color:#334155;font:12px system-ui;cursor:pointer;}
      </style></head><body>${result.previewHtml}</body></html>`;
    } else {
      locateInPreview();
    }

    if (activeTab === 'html') showExportSource();

    // 状态栏
    statsEl.textContent = result.stats.chars + ' 字 · ' + result.stats.mathCount + ' 个公式'
      + (result.stats.diagramCount ? ' · ' + result.stats.diagramCount + ' 张交换图' : '');
    statsEl.classList.remove('status-error');
    warnBtn.textContent = '发布检查' + (result.warnings.length ? ' · ' + result.warnings.length : '');
    warnBtn.classList.toggle('clean', !result.warnings.length);
    if (checksPending) showChecks();
    copyPlainBtn.classList.toggle('hidden', !(state.platform === 'zhihu' && state.zhihuPaste === 'plain'));
    inputHint.textContent = state.inputFormat === 'latex'
      ? 'LaTeX 子集：公式用 $…$ 或 equation/align/gather 环境'
      : 'Markdown';
  } catch (e) {
    if (revision !== conversionRevision) return;
    console.error(e);
    lastError = e instanceof Error ? e.message : String(e);
    if (pendingLocation) {
      pendingLocation = null;
      flash(locateBtn, '预览转换失败');
    }
    statsEl.textContent = '转换失败：' + lastError;
    statsEl.classList.add('status-error');
    errorRevision = revision;
    if (checksPending) showChecks();
    warnBtn.textContent = '⚠ 转换出错';
    warnBtn.classList.remove('hidden');
  } finally {
    converting = false;
    if (pendingConvert) { pendingConvert = false; runConvert(); }
  }
}

function scheduleConvert() {
  window.clearTimeout(convertTimer);
  // 自适应防抖：超长文档/公式很多时降低频率，避免输入卡顿
  const len = state.content.length;
  const mathCount = lastResult?.stats.mathCount ?? 0;
  const delay = len > 20000 ? 900 : mathCount > 60 ? 800 : len > 8000 ? 500 : 280;
  convertTimer = window.setTimeout(runConvert, delay);
}

/* ------------------------------------------------------------------ */
/* 控件同步                                                            */
/* ------------------------------------------------------------------ */

function refreshThemeOptions() {
  fillThemeSelect(themeSel);
  themeSel.value = allThemes().some((t) => t.name === state.themeName)
    ? state.themeName
    : DEFAULT_THEME_NAME;
}

function syncControls() {
  $<HTMLSelectElement>('#format').value = state.inputFormat;
  for (const btn of app.querySelectorAll<HTMLButtonElement>('#platformSeg .seg-btn')) {
    btn.classList.toggle('active', btn.dataset.platform === state.platform);
  }
  refreshThemeOptions();
  $<HTMLSelectElement>('#wechatMath').value = state.wechatMath;
  $<HTMLSelectElement>('#zhihuMath').value = state.zhihuMath;
  $<HTMLSelectElement>('#zhihuPaste').value = state.zhihuPaste;
  const isWechat = state.platform === 'wechat';
  $('#themeCtl').style.display = isWechat ? '' : 'none';
  $('#themeEditBtn').style.display = isWechat ? '' : 'none';
  $('#wechatMathCtl').style.display = isWechat ? '' : 'none';
  $('#zhihuMathCtl').style.display = isWechat ? 'none' : '';
  $('#zhihuPasteCtl').style.display = isWechat ? 'none' : '';
  $('#wechatLinkWrap').style.display = isWechat ? '' : 'none';
  $('#zhihuH1Wrap').style.display = isWechat ? 'none' : '';
  $<HTMLInputElement>('#wechatLinkFootnotes').checked = state.wechatLinkFootnotes;
  $<HTMLInputElement>('#zhihuDemoteH1').checked = state.zhihuDemoteH1;
  $<HTMLInputElement>('#livePreview').checked = state.livePreview;
  copyBtn.textContent = isWechat ? '复制到公众号' : '复制到知乎';
  $<HTMLInputElement>('#phoneWidth').checked = state.phoneWidth;
  $<HTMLInputElement>('#syncScroll').checked = state.syncScroll;
  document.body.classList.toggle('phone-width', state.phoneWidth);
}

/* ------------------------------------------------------------------ */
/* 事件绑定                                                            */
/* ------------------------------------------------------------------ */

function applyEditorEdit(edit: TextEdit) { editor.edit(edit); }

const noteDialog = $<HTMLDialogElement>('#footnoteDialog');
const noteText = $<HTMLTextAreaElement>('#footnoteText');
let noteOffset = 0;

$('#editorTools').addEventListener('mousedown', (event) => {
  if ((event.target as HTMLElement).closest('[data-format-action]')) event.preventDefault();
});
$('#editorTools').addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-format-action]');
  const action = button?.dataset.formatAction;
  if (!action) return;
  if (action === 'footnote') {
    noteOffset = editor.selectionEnd;
    noteText.value = '';
    noteDialog.showModal();
    return;
  }
  applyEditorEdit(formatSelection(editor.value, editor.selectionStart, editor.selectionEnd, action as TextFormat, state.inputFormat));
});
$('#footnoteCancel').addEventListener('click', () => noteDialog.close());
$('#footnoteForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!noteText.value.trim()) { noteText.focus(); return; }
  noteDialog.close();
  applyEditorEdit(insertFootnote(editor.value, noteOffset, noteText.value, state.inputFormat));
});

const findPanel = $('#findPanel');
const findQuery = $<HTMLInputElement>('#findQuery');
const replaceQuery = $<HTMLInputElement>('#replaceQuery');
const findCase = $<HTMLInputElement>('#findCase');
const findStatus = $('#findStatus');
const renderFindHighlights = editor.highlight;
let findTimer: number | undefined;
let findCache: { source: string; query: string; matchCase: boolean; matches: TextMatch[] } | undefined;
function currentMatches(): TextMatch[] {
  const source = editor.value;
  const query = findQuery.value;
  const matchCase = findCase.checked;
  if (findCache?.source === source && findCache.query === query && findCache.matchCase === matchCase) return findCache.matches;
  const matches = findText(source, query, matchCase);
  findCache = { source, query, matchCase, matches };
  return matches;
}

function showMatchStatus(matches: TextMatch[]) {
  const active = matches.findIndex((match) => match.start === editor.selectionStart && match.end === editor.selectionEnd);
  renderFindHighlights(matches, active);
  if (!findQuery.value) { findStatus.textContent = ''; return; }
  if (!matches.length) { findStatus.textContent = '无匹配'; return; }
  findStatus.textContent = active >= 0 ? (active + 1) + ' / ' + matches.length : matches.length + ' 处匹配';
}

function selectMatch(match: TextMatch) {
  editor.setSelectionRange(match.start, match.end);
}

function moveMatch(backward = false, includeCurrent = false) {
  window.clearTimeout(findTimer);
  const matches = currentMatches();
  if (matches.length) {
    const offset = editor.selectionStart;
    let match = matches.find((entry) => includeCurrent ? entry.start >= offset : entry.start > offset) ?? matches[0];
    if (backward) {
      match = matches[matches.length - 1];
      for (let i = matches.length - 1; i >= 0; i--) {
        if (matches[i]!.start < offset) { match = matches[i]; break; }
      }
    }
    if (match) selectMatch(match);
  }
  showMatchStatus(matches);
}

function openFind() {
  const selected = editor.value.slice(editor.selectionStart, editor.selectionEnd);
  if (findPanel.classList.contains('hidden') && selected && !selected.includes('\n') && selected.length <= 300) {
    findQuery.value = selected;
  }
  findPanel.classList.remove('hidden');
  $('#findBtn').setAttribute('aria-expanded', 'true');
  showMatchStatus(currentMatches());
  findQuery.focus();
  findQuery.select();
}

function closeFind() {
  window.clearTimeout(findTimer);
  findCache = undefined;
  renderFindHighlights([], -1);
  findPanel.classList.add('hidden');
  $('#findBtn').setAttribute('aria-expanded', 'false');
  editor.focus();
}

$('#findBtn').addEventListener('click', openFind);
$('#findClose').addEventListener('click', closeFind);
$('#findNext').addEventListener('click', () => moveMatch());
$('#findPrevious').addEventListener('click', () => moveMatch(true));
findQuery.addEventListener('input', () => {
  window.clearTimeout(findTimer);
  findTimer = window.setTimeout(() => moveMatch(false, true), 120);
});
findCase.addEventListener('change', () => moveMatch(false, true));
findPanel.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { event.stopPropagation(); closeFind(); }
  if (event.key === 'Enter' && (event.target === findQuery || event.target === replaceQuery)) {
    event.preventDefault();
    if (event.target === replaceQuery) $('#replaceOne').click();
    else moveMatch(event.shiftKey);
  }
});
$('#replaceOne').addEventListener('click', () => {
  const matches = currentMatches();
  const offset = editor.selectionStart;
  const match = matches.find((entry) => entry.start >= offset) ?? matches[0];
  if (!match) { showMatchStatus(matches); return; }
  const text = replaceQuery.value;
  const end = match.start + text.length;
  applyEditorEdit({ ...match, text, selectionStart: end, selectionEnd: end });
  moveMatch(false, true);
});
$('#replaceAll').addEventListener('click', () => {
  window.clearTimeout(findTimer);
  const matches = currentMatches();
  if (!matches.length) { showMatchStatus(matches); return; }
  const offset = editor.selectionStart;
  const text = replaceAllText(editor.value, findQuery.value, replaceQuery.value, findCase.checked);
  applyEditorEdit({ start: 0, end: editor.value.length, text,
    selectionStart: Math.min(offset, text.length), selectionEnd: Math.min(offset, text.length) });
  window.clearTimeout(findTimer);
  renderFindHighlights(currentMatches(), -1);
  findStatus.textContent = '已替换 ' + matches.length + ' 处';
});

function openArticle(article: Article, articles: Article[]) {
  if (!persistState({ ...state, ...articleState(article), articles })) return;
  if (articlesDialog.open) articlesDialog.close();
  editor.load(state.content, state.inputFormat === 'latex');
  refreshOutline();
  if (!findPanel.classList.contains('hidden')) showMatchStatus(currentMatches());
  pendingLocation = null;
  locationRequest++;
  articleTitle.value = state.articleTitle;
  closeThemeDrawer();
  syncControls();
  (article.content ? editor : articleTitle).focus({ preventScroll: true });
  restoreEditorScroll();
  runConvert();
  if (!article.content && article.title === UNTITLED) articleTitle.select();
}

function newArticleId() {
  return Date.now() + '-' + Math.random().toString(36).slice(2);
}

function createArticle(title = UNTITLED, content = '', inputFormat: InputFormat = 'markdown'): Article {
  const id = newArticleId();
  return { ...snapshotArticle(state), numbering: defaultNumbering(), assets: {}, id, title, content, inputFormat };
}

function addArticle(article: Article) {
  openArticle(article, [article, ...articlesWithCurrent()]);
}

const articleSearch = $<HTMLInputElement>('#articleSearch');
articleSearch.oninput = renderArticleList;
function renderArticleList() {
  const list = $('#articleList');
  list.replaceChildren();
  const query = articleSearch.value.trim().toLowerCase();
  for (const article of articlesWithCurrent()) {
    if (query && !article.title.toLowerCase().includes(query) && !article.content.toLowerCase().includes(query)) continue;
    const row = document.createElement('li');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'article-open';
    open.textContent = article.title;
    const active = article.id === state.activeArticleId;
    if (active) open.setAttribute('aria-current', 'true');
    open.addEventListener('click', () => {
      if (active) articlesDialog.close();
      else openArticle(article, articlesWithCurrent());
    });
    const format = document.createElement('span');
    format.textContent = article.inputFormat === 'latex' ? 'LaTeX' : 'Markdown';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn ghost danger';
    remove.textContent = '删除';
    remove.setAttribute('aria-label', `删除 ${article.title}`);
    remove.addEventListener('click', () => {
      if (!window.confirm(`确定删除「${article.title}」吗？其历史版本也会一并删除，无法恢复。`)) return;
      const remaining = articlesWithCurrent().filter(({ id }) => id !== article.id);
      if (active) {
        if (!remaining.length) remaining.push(createArticle());
        openArticle(remaining[0]!, remaining);
      } else if (persistState({ ...state, articles: remaining })) {
        renderArticleList();
        $('#newArticleBtn').focus();
      }
    });
    const duplicate = document.createElement('button');
    duplicate.className = 'pane-btn';
    duplicate.textContent = '副本';
    duplicate.onclick = () => addArticle({ ...article, id: newArticleId(), title: article.title.slice(0, 116) + '（副本）' });
    row.append(open, format, duplicate, remove);
    list.append(row);
  }
  if (!list.childElementCount) list.textContent = '没有匹配的文章';
}

const mathDialog = $<HTMLDialogElement>('#mathDialog');
const counterMode = $<HTMLSelectElement>('#counterMode');
const groupInput = $<HTMLTextAreaElement>('#counterGroups');
function showCounterOptions() { $('#counterOptions').hidden = counterMode.value !== 'groups'; }
counterMode.onchange = showCounterOptions;
const macroSource = $<HTMLTextAreaElement>('#macroSource');
const fitMath = $<HTMLInputElement>('#fitMath');
const exampleMacros = String.raw`\newcommand{\RR}{\mathbb{R}}
\newcommand{\normOf}[1]{\left\lVert #1 \right\rVert}
\DeclareMathOperator{\rankOf}{rank}`;
macroSource.placeholder = exampleMacros;
$('#mathBtn').onclick = () => {
  counterMode.value = state.numbering.mode;
  groupInput.value = state.numbering.groups;
  showCounterOptions();
  macroSource.value = state.macroSource;
  fitMath.checked = state.fitMath;
  $('#mathStatus').textContent = '';
  mathDialog.showModal();
};
$('#macroExample').onclick = () => {
  macroSource.value = [macroSource.value.trim(), exampleMacros].filter(Boolean).join('\n');
  macroSource.focus();
};
$('#saveMath').onclick = async () => {
  const source = macroSource.value.trim();
  try {
    const numbering: Numbering = { mode: counterMode.value as Numbering['mode'], groups: groupInput.value.trim() };
    counterGroups(numbering);
    const macros = personalMacros(source);
    if (macros.length) renderTexToSvg('x', false, macros.map(m => m.def).join('\n'));
    const previous = { numbering: state.numbering, articles: state.articles, macroSource: state.macroSource, fitMath: state.fitMath };
    const articles = articlesWithCurrent().map(a => a.id === state.activeArticleId ? { ...a, numbering } : a);
    if (!persistState({ ...state, articles, numbering, macroSource: source, fitMath: fitMath.checked }) || !await lastWrite) {
      Object.assign(state, previous);
      $('#mathStatus').textContent = storageError;
      return;
    }
    mathDialog.close();
    void runConvert();
  } catch (error) {
    $('#mathStatus').textContent = error instanceof Error ? error.message : '宏定义有误';
  }
};

const versionsDialog = $<HTMLDialogElement>('#versionsDialog');
const restoreVersion = $<HTMLButtonElement>('#restoreVersion');
const compareVersion = $<HTMLInputElement>('#compareVersion');
function previewVersion(article: Article) {
  const preview = $('#versionPreview');
  preview.scrollTop = 0;
  if (!compareVersion.checked) {
    preview.textContent = article.title + '\n\n' + article.content;
    return;
  }
  if (article.content === state.content) {
    preview.textContent = '正文完全相同';
    return;
  }
  const diff = changedLines(article.content, state.content);
  preview.textContent = '从第 ' + diff.start + ' 行起的变更范围\n';
  for (const [side, lines] of [['历史版本', diff.before], ['当前稿件', diff.after]] as const) {
    const part = document.createElement('span');
    part.textContent = side + ' · ' + lines.length + ' 行\n' + lines.join('\n');
    preview.append(part);
  }
}
const pinVersion = $<HTMLButtonElement>('#pinVersion');
let historyRequest = 0;
async function showVersions(pin = false) {
  const request = ++historyRequest;
  const id = state.activeArticleId;
  const list = $('#versionList');
  const status = $('#versionStatus');
  list.replaceChildren();
  $('#versionPreview').textContent = '';
  restoreVersion.disabled = true;
  pinVersion.disabled = true;
  status.textContent = '正在读取…';
  if (!versionsDialog.open) versionsDialog.showModal();
  try {
    if (pin) persistState({ ...state, articles: articlesWithCurrent() }, true);
    else flushSource();
    await lastWrite;
    if (!library || storageError) throw new Error(storageError);
    const versions = (await library.versions(id)).reverse();
    if (request !== historyRequest || id !== state.activeArticleId) return;
    status.textContent = versions.length ? '选择版本预览源码，恢复时会保留原稿。' : '还没有历史版本。可以先保存当前版本。';
    for (const { article, time, manual } of versions) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.className = 'article-open';
      button.textContent = new Date(time).toLocaleString() + (manual ? ' · 手动' : ' · 自动') + ' · ' + article.content.length + ' 字符';
      button.onclick = () => {
        list.querySelector('[aria-current]')?.removeAttribute('aria-current');
        button.setAttribute('aria-current', 'true');
        previewVersion(article);
        compareVersion.onchange = () => previewVersion(article);
        restoreVersion.disabled = false;
        restoreVersion.onclick = () => {
          if (storageError) { status.textContent = storageError; return; }
          versionsDialog.close();
          addArticle({ ...article, id: newArticleId(), title: article.title.slice(0, 116) + '（恢复）' });
        };
      };
      li.append(button);
      list.append(li);
      if (list.childElementCount === 1) button.click();
    }
  } catch (err) {
    status.textContent = err instanceof Error ? err.message : '历史版本读取失败';
  } finally {
    if (request === historyRequest) pinVersion.disabled = !!storageError;
  }
}
$('#historyBtn').onclick = () => void showVersions();
pinVersion.onclick = () => void showVersions(true);
versionsDialog.onclose = () => {
  historyRequest++;
  $('#versionList').replaceChildren();
  $('#versionPreview').textContent = '';
  restoreVersion.onclick = null;
  compareVersion.onchange = null;
  compareVersion.checked = false;
};

$('#exportLibrary').onclick = async () => {
  flushSource();
  await lastWrite;
  const articles = articlesWithCurrent();
  const ids = new Set(articles.map(a => a.id));
  let versions: Snapshot[] = [];
  try {
    if (!library) throw new Error();
    versions = (await library.versions()).filter(v => ids.has(v.article.id));
  } catch {
    if (!confirm('历史版本读取失败。仍要备份当前文章与自定义主题吗？')) return;
  }
  const data = backupData(articles, state.customThemes, versions, state.macroSource);
  download(JSON.stringify(data), 'md2publish-' + new Date().toISOString().slice(0, 10) + '.json', 'application/json');
};
const backupFile = $<HTMLInputElement>('#backupFile');
$('#importLibrary').onclick = () => backupFile.click();
backupFile.onchange = async () => {
  const file = backupFile.files?.[0];
  backupFile.value = '';
  if (!file) return;
  try {
    const data = readBackup(await file.text(), state.customThemes, newArticleId);
    if (!confirm('将新增 ' + data.articles.length + ' 篇文章和 ' + data.versions.length + ' 个历史版本。现有文章将保留。继续导入吗？')) return;
    const useMacros = data.macroSource && data.macroSource !== state.macroSource
      && confirm('备份包含个人宏库。是否同时应用到所有文章？取消则保留本机宏库，仅导入文章、历史和主题。');
    const next = { ...state, macroSource: useMacros ? data.macroSource : state.macroSource, customThemes: data.customThemes, articles: [...data.articles, ...articlesWithCurrent()] };
    const prior = { macroSource: state.macroSource, articles: state.articles, customThemes: state.customThemes };
    if (!persistState(next, false, data.versions)) return;
    if (!await lastWrite) {
      Object.assign(state, prior);
      renderArticleList();
      return;
    }
    if (useMacros) void runConvert();
    refreshThemeOptions();
    articleSearch.value = '';
    renderArticleList();
    $('#articleDialogStatus').textContent = '已导入 ' + data.articles.length + ' 篇文章';
  } catch {
    $('#articleDialogStatus').textContent = '导入失败，请选择排版助手导出的完整 JSON 备份。';
  }
};

$('#articlesBtn').addEventListener('click', () => {
  articleSearch.value = '';
  renderArticleList();
  articlesDialog.showModal();
});
$('#newArticleBtn').addEventListener('click', () => addArticle(createArticle()));
articleTitle.addEventListener('input', () => {
  state.articleTitle = articleTitle.value;
  scheduleSourceSave();
});

function onSourceChange() {
  window.clearTimeout(outlineTimer);
  outlineTimer = window.setTimeout(refreshOutline, 250);
  warnBtn.classList.remove('clean');
  warnBtn.textContent = '发布检查 · 待更新';
  state.content = editor.value;
  pendingLocation = null;
  locationRequest++;
  conversionRevision++;
  if (!findPanel.classList.contains('hidden')) {
    window.clearTimeout(findTimer);
    findTimer = window.setTimeout(() => showMatchStatus(currentMatches()), 150);
  }
  scheduleSourceSave();
  if (state.livePreview) {
    scheduleConvert();
  } else {
    $<HTMLButtonElement>('#refreshBtn').classList.add('stale');
  }
}

$<HTMLSelectElement>('#format').addEventListener('change', (e) => {
  state.inputFormat = (e.target as HTMLSelectElement).value as InputFormat;
  editor.setLanguage(state.inputFormat === 'latex');
  refreshOutline();
  saveState();
  runConvert();
});

$('#platformSeg').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.seg-btn');
  if (!btn?.dataset.platform) return;
  state.platform = btn.dataset.platform as Platform;
  saveState();
  syncControls();
  runConvert();
});

themeSel.addEventListener('change', () => {
  state.themeName = themeSel.value;
  activeThemeOverride = null;
  saveState();
  // 抽屉打开时从顶栏切主题，抽屉内的控件与画廊状态需要同步
  if (!themeModal.classList.contains('hidden')) {
    themeOriginalName = state.themeName;
    drawerSelectedName = state.themeName;
    curVisualConfig = extractVisualConfig(currentTheme());
    syncVisualUIFromConfig(curVisualConfig);
    markDirty(false);
    updateGalleryActive();
    themeJson.value = JSON.stringify(currentTheme(), null, 2);
  }
  runConvert();
});

$<HTMLSelectElement>('#wechatMath').addEventListener('change', (e) => {
  state.wechatMath = (e.target as HTMLSelectElement).value as WechatMath;
  saveState();
  runConvert();
});

$<HTMLSelectElement>('#zhihuMath').addEventListener('change', (e) => {
  state.zhihuMath = (e.target as HTMLSelectElement).value as 'eeimg' | 'dollar';
  saveState();
  runConvert();
});

$<HTMLSelectElement>('#zhihuPaste').addEventListener('change', (e) => {
  state.zhihuPaste = (e.target as HTMLSelectElement).value as 'rich' | 'plain';
  saveState();
  runConvert();
});

$<HTMLInputElement>('#phoneWidth').addEventListener('change', (e) => {
  state.phoneWidth = (e.target as HTMLInputElement).checked;
  saveState();
  syncControls();
  requestAnimationFrame(syncPreviewScroll);
});

$<HTMLInputElement>('#syncScroll').addEventListener('change', (e) => {
  state.syncScroll = (e.target as HTMLInputElement).checked;
  saveState();
  syncPreviewScroll();
});

$<HTMLInputElement>('#livePreview').addEventListener('change', (e) => {
  state.livePreview = (e.target as HTMLInputElement).checked;
  saveState();
  if (state.livePreview) runConvert();
  else if (resultRevision !== conversionRevision) {
    window.clearTimeout(convertTimer);
    $('#refreshBtn').classList.add('stale');
  }
});

$('#refreshBtn').addEventListener('click', () => runConvert());
locateBtn.addEventListener('click', () => {
  if (activeTab !== 'preview') $('.tab[data-tab="preview"]').click();
  pendingLocation = {
    ...sourceLocation(editor.value, editor.selectionStart, editor.selectionEnd),
    id: ++locationRequest,
  };
  if (resultRevision !== conversionRevision) {
    if (!converting || (runningRevision !== conversionRevision && !pendingConvert)) void runConvert();
    return;
  }
  locateInPreview();
});

$<HTMLInputElement>('#wechatLinkFootnotes').addEventListener('change', (e) => {
  state.wechatLinkFootnotes = (e.target as HTMLInputElement).checked;
  saveState();
  runConvert();
});

$<HTMLInputElement>('#zhihuDemoteH1').addEventListener('change', (e) => {
  state.zhihuDemoteH1 = (e.target as HTMLInputElement).checked;
  saveState();
  runConvert();
});

copyBtn.addEventListener('click', async () => {
  const result = resultForExport(copyBtn);
  if (!result) return;
  const plain = state.platform === 'zhihu' && state.zhihuPaste === 'plain';
  const html = state.platform === 'wechat'
    ? wechatClipboardHtml(result.exportHtml) : zhihuClipboardHtml(result.exportHtml);
  const how = plain
    ? (await textCopy(result.plainText) ? 'api' : 'fail')
    : await richCopy(html, html.replace(/<[^>]+>/g, ''));
  if (how === 'fail') {
    flash(copyBtn, '复制失败 ✕');
  } else {
    const hasZhihuDiagrams = state.platform === 'zhihu' && !plain && result.diagramSvgs.size > 0;
    flash(copyBtn, hasZhihuDiagrams ? '已复制，交换图请在占位行处粘贴' : '已复制，去目标编辑器粘贴 ✓');
  }
});

copyPlainBtn.addEventListener('click', async () => {
  const result = resultForExport(copyPlainBtn);
  if (!result) return;
  const ok = await textCopy(result.plainText);
  flash(copyPlainBtn, ok ? '已复制 ✓' : '复制失败 ✕');
});

function resultForExport(button: HTMLElement) {
  if (lastResult && resultRevision === conversionRevision) return lastResult;
  flash(button, '正在更新，请稍后重试');
  if (!converting || (runningRevision !== conversionRevision && !pendingConvert)) void runConvert();
  return null;
}

const buttonFlashes = new WeakMap<HTMLElement, { timer: number; label: string; message: string }>();

function flash(btn: HTMLElement, msg: string) {
  const previous = buttonFlashes.get(btn);
  if (previous) window.clearTimeout(previous.timer);
  const label = previous && btn.textContent === previous.message ? previous.label : btn.textContent ?? '';
  btn.textContent = msg;
  btn.classList.add('flashed');
  const timer = window.setTimeout(() => {
    if (btn.textContent === msg) btn.textContent = label;
    btn.classList.remove('flashed');
    buttonFlashes.delete(btn);
  }, 1800);
  buttonFlashes.set(btn, { timer, label, message: msg });
}

/* 预览 / 源码 tabs */
for (const tab of app.querySelectorAll<HTMLButtonElement>('.tab')) {
  tab.addEventListener('click', () => {
    activeTab = tab.dataset.tab as 'preview' | 'html';
    for (const t of app.querySelectorAll('.tab')) t.classList.toggle('active', t === tab);
    preview.classList.toggle('hidden', activeTab !== 'preview');
    htmlView.classList.toggle('hidden', activeTab !== 'html');
    if (activeTab === 'preview') restorePreviewScroll();
    else showExportSource();
  });
}

/* 更多菜单 */
const moreMenu = $('#moreMenu');
$('#moreBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  moreMenu.classList.toggle('hidden');
});
document.addEventListener('click', () => moreMenu.classList.add('hidden'));
moreMenu.addEventListener('click', async (e) => {
  const act = (e.target as HTMLElement).dataset.act;
  moreMenu.classList.add('hidden');
  if (act === 'open') fileInput.click();
  if (act === 'saveSource') saveSource();
  if (act === 'downloadHtml') {
    const result = resultForExport($('#moreBtn'));
    if (result) download(result.exportHtml, fileName('html'), 'text/html');
  }
  if (act === 'saveDiagrams') void saveAllDiagrams();
  if (act === 'loadSample') addArticle(createArticle('示例文章', SAMPLE_DOC));
  if (act === 'clear') {
    if (!window.confirm('清空前会保存一个历史版本。确定清空正文吗？')) return;
    const originalId = state.activeArticleId, originalText = state.content;
    if (state.content && (!persistState({ ...state, articles: articlesWithCurrent() }, true) || !await lastWrite)) return;
    if (state.activeArticleId !== originalId || state.content !== originalText) return;
    editor.load('', state.inputFormat === 'latex');
    refreshOutline();
    state.content = '';
    if (!findPanel.classList.contains('hidden')) showMatchStatus(currentMatches());
    saveState();
    runConvert();
  }
});

async function loadFile(file: File) {
  try {
    const content = await file.text();
    const title = file.name.replace(/\.(md|markdown|txt|tex)$/i, '').slice(0, 120) || UNTITLED;
    addArticle(createArticle(title, content, /\.tex$/i.test(file.name) ? 'latex' : 'markdown'));
  } catch {
    showSaveStatus('无法读取文件，请重新打开。', true);
  } finally {
    fileInput.value = '';
  }
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (file) await loadFile(file);
});

/* 拖拽 .md / .tex 到窗口直接打开 */
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', async (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  e.preventDefault();
  if (!app.inert && !app.querySelector('dialog[open]') && !versionsDialog.open && !articlesDialog.open) await loadFile(file);
});

/* 快捷键：Ctrl+S 保存、Ctrl+Shift+C 复制、Ctrl+O 打开、Ctrl+Enter 刷新 */
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod || $('#projectDialog').hasAttribute('open') || mathDialog.open || versionsDialog.open || articlesDialog.open || app.inert) return;
  const key = e.key.toLowerCase();
  if ((key === 'enter' || key === 'f' || key === 'h') && !noteDialog.open && !articlesDialog.open) e.stopPropagation();
  if (key === 's') {
    e.preventDefault();
    saveSource();
  } else if ((key === 'f' || key === 'h') && !noteDialog.open && !articlesDialog.open) {
    e.preventDefault();
    openFind();
    if (key === 'h') replaceQuery.focus();
  } else if (key === 'c' && e.shiftKey) {
    e.preventDefault();
    copyBtn.click();
  } else if (key === 'o') {
    e.preventDefault();
    fileInput.click();
  } else if (key === 'enter') {
    e.preventDefault();
    runConvert();
  }
}, true);

function saveSource() {
  if (state.inputFormat === 'latex') download(state.content, fileName('tex'), 'text/plain');
  else download(state.content, fileName('md'), 'text/markdown');
}

/** 用文章标题做文件名：去掉 Windows/macOS 不允许的字符，避免下载后还要手动改名。 */
function fileName(extension: string): string {
  const title = (state.articleTitle || '').trim()
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '-')
    .replace(/^[\s.\-]+/, '')
    .replace(/[\s.\-]+$/, '')
    .slice(0, 60);
  return (title || 'article') + '.' + extension;
}

function download(content: string, name: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/* 警告弹窗 */
const outline = $('#outline');
let outlineTimer: number | undefined;
function refreshOutline() {
  if (outline.classList.contains('hidden')) return;
  const nav = $('#outlineItems');
  const entries = documentOutline(editor.value, state.inputFormat === 'latex');
  nav.replaceChildren();
  if (!entries.length) nav.textContent = '添加标题或定理后，即可在这里跳转。';
  for (const item of entries) {
    const button = document.createElement('button');
    button.style.paddingLeft = 10 + (item.depth - 1) * 12 + 'px';
    button.textContent = item.title;
    button.title = item.title + ' · 第 ' + (item.line + 1) + ' 行';
    button.onclick = () => {
      if (matchMedia('(max-width: 1100px)').matches) setOutline(false);
      editor.jump(item.line);
      locateBtn.click();
    };
    nav.append(button);
  }
}
function setOutline(open: boolean) {
  outline.classList.toggle('hidden', !open);
  $('.workspace').classList.toggle('with-outline', open);
  $('#toggleOutline').setAttribute('aria-expanded', String(open));
  refreshOutline();
}
$('#toggleOutline').onclick = () => setOutline(outline.classList.contains('hidden'));
$('#hideOutline').onclick = () => setOutline(false);
matchMedia('(max-width: 1100px)').addEventListener('change', event => {
  if (event.matches) setOutline(false);
});


let checksPending = false, errorRevision = -1;
warnBtn.onclick = () => {
  if (resultRevision === conversionRevision || errorRevision === conversionRevision) showChecks();
  else { checksPending = true; void runConvert(); }
};
function showChecks() {
  checksPending = false;
  const list = $('#warnList');
  list.replaceChildren();
  const revision = conversionRevision;
  const checks = publicationChecks(state.content, lastError ? ['转换失败：' + lastError] : lastResult?.warnings || []);
  const platform = state.platform === 'wechat' ? '公众号' : '知乎';
  const summary = document.createElement('li');
  summary.textContent = platform + ' · ' + (checks.length ? checks.filter(c => !c.info).length + ' 项需核对，' +
    checks.filter(c => c.info).length + ' 条提示' : '本次转换未发现警告。粘贴后请核对平台显示效果。');
  list.append(summary);
  for (const check of checks.sort((a,b) => Number(a.info) - Number(b.info))) {
    const li = document.createElement('li');
    li.textContent = (check.info ? '提示 · ' : '') + check.message;
    const hits = lastError ? [] : lastResult?.issues.filter(i => i.message === check.message) ?? [];
    const widths = new Map(hits.map(i => [i.line, i.width]));
    if (hits[0]?.width) li.textContent = hits.length + ' 处' + check.message;
    const targets = hits.length ? widths.keys() : check.targets;
    for (const line of targets) {
      const button = document.createElement('button');
      button.className = 'pane-btn';
      const width = widths.get(line);
      button.textContent = '第 ' + (line + 1) + ' 行' + (width ? ' · 约 ' + width + ' px' : '');
      button.onclick = () => {
        warnModal.classList.add('hidden');
        if (revision === conversionRevision) editor.jump(line);
        else warnBtn.click();
      };
      li.append(' ', button);
    }
    list.append(li);
  }
  warnModal.classList.remove('hidden');
}
$('#warnCloseBtn').addEventListener('click', () => warnModal.classList.add('hidden'));

/* ------------------------------------------------------------------ */
/* 主题编辑器：可视化直观模式 + 专家代码模式                           */
/* ------------------------------------------------------------------ */

const themeModal = $('#themeModal');
const visualTabPanel = $('#visualTabPanel');
const codeTabPanel = $('#codeTabPanel');
const drawerFooter = $('#drawerFooter');
const themeJson = $<HTMLTextAreaElement>('#themeJson');
const themeBaseSel = $<HTMLSelectElement>('#themeEditBase');
const galleryBox = $('#themeGallery');
const dirtyHint = $('#themeDirtyHint');

// 可视化临时状态
let curVisualConfig: ThemeVisualConfig = extractVisualConfig(currentTheme());
let themeOriginalName = state.themeName;
let drawerSelectedName = state.themeName;
let themeDirty = false;

/** 按内置主题和自定义主题分组填充下拉框 */
function fillThemeSelect(sel: HTMLSelectElement) {
  sel.innerHTML = '';
  const groups: Array<[string, Theme[]]> = [
    ['阅读与讲义', BUILTIN_THEMES.filter(t => t.category === 'reading')],
    ['世界纹样', BUILTIN_THEMES.filter(t => t.category === 'world')],
    ['西方奇幻', BUILTIN_THEMES.filter(t => t.category === 'art')],
    ['我的自定义主题', Object.values(state.customThemes)],
  ];
  for (const [label, items] of groups) {
    if (!items.length) continue;
    const og = document.createElement('optgroup');
    og.label = label;
    for (const t of items) {
      const opt = document.createElement('option');
      opt.value = t.name;
      opt.textContent = t.name;
      og.appendChild(opt);
    }
    sel.appendChild(og);
  }
}

// 抽屉 Tab 切换
for (const tabBtn of app.querySelectorAll<HTMLButtonElement>('.modal-tab')) {
  tabBtn.addEventListener('click', () => {
    const tabName = tabBtn.dataset.modaltab;
    for (const b of app.querySelectorAll('.modal-tab')) b.classList.toggle('active', b === tabBtn);
    visualTabPanel.classList.toggle('hidden', tabName !== 'visual');
    codeTabPanel.classList.toggle('hidden', tabName !== 'code');
    drawerFooter.classList.toggle('hidden', tabName === 'code');
    if (tabName === 'code') {
      themeJson.value = JSON.stringify(currentTheme(), null, 2);
    }
  });
}

for (const id of ['vFontFamily', 'vHeadingFont', 'vQuoteFont']) {
  const select = $<HTMLSelectElement>('#' + id);
  if (id !== 'vFontFamily') select.add(new Option('跟随正文', 'inherit'));
  for (const [value, [label, family]] of Object.entries(fonts)) {
    const option = new Option(label, value);
    option.style.fontFamily = family;
    select.add(option);
  }
}
const westernSelect = $<HTMLSelectElement>('#vWesternFont');
for (const [value, name] of Object.entries(westernFonts)) {
  const option = new Option(name, value);
  option.style.fontFamily = fontStack('kai', value as WesternFont);
  westernSelect.add(option);
}
westernSelect.onchange = () => {
  curVisualConfig.westernFont = westernSelect.value as WesternFont;
  applyVisualChange();
};
const artSelect = $<HTMLSelectElement>('#vOrnament');
for (const [value, name] of Object.entries(ornaments)) artSelect.add(new Option(name, value));
artSelect.onchange = () => {
  curVisualConfig.ornament = artSelect.value as Ornament;
  applyVisualChange();
};
function showSpecimen(cfg: ThemeVisualConfig) {
  const specimen = $('#typeSpecimen');
  specimen.style.fontFamily = fontStack(cfg.fontFamily, cfg.westernFont);
  specimen.style.fontSize = cfg.fontSize + 'px';
  specimen.style.color = cfg.textColor;
  specimen.style.lineHeight = String(cfg.lineHeight);
  specimen.style.letterSpacing = (cfg.letterSpacing ?? .4) + 'px';
  $('#typeSpecimen div').style.fontFamily = fontStack(cfg.headingFont, cfg.westernFont);
  $('#typeSpecimen blockquote').style.fontFamily = fontStack(cfg.quoteFont, cfg.westernFont);
  $('#typeSpecimen blockquote').style.borderColor = cfg.primaryColor;
  $('#typeSpecimen p').style.margin = (cfg.paragraphGap ?? 1.25) + 'em 0';
  $('#spacingValue').textContent = specimen.style.letterSpacing;
  $('#gapValue').textContent = (cfg.paragraphGap ?? 1.25) + ' em';
}

function syncVisualUIFromConfig(cfg: ThemeVisualConfig) {
  curVisualConfig = { ...cfg };
  $<HTMLInputElement>('#vPrimaryColor').value = cfg.primaryColor;
  $('#vColorHex').textContent = cfg.primaryColor;

  // 调色盘激活高亮
  for (const dot of app.querySelectorAll<HTMLButtonElement>('.color-dot')) {
    dot.classList.toggle('active', dot.dataset.color?.toLowerCase() === cfg.primaryColor.toLowerCase());
  }

  westernSelect.value = cfg.westernFont ?? 'auto';
  artSelect.value = cfg.ornament ?? 'none';
  $<HTMLSelectElement>('#vFontFamily').value = cfg.fontFamily;
  $<HTMLSelectElement>('#vHeadingFont').value = cfg.headingFont ?? 'inherit';
  $<HTMLSelectElement>('#vQuoteFont').value = cfg.quoteFont ?? 'inherit';
  $<HTMLSelectElement>('#vCardStyle').value = cfg.cardStyle ?? 'classic';
  $<HTMLInputElement>('#vChapterRule').checked = !!cfg.chapterRule;
  $<HTMLInputElement>('#vTextColor').value = cfg.textColor;
  $<HTMLInputElement>('#vSpacing').value = String(cfg.letterSpacing ?? .4);
  $<HTMLInputElement>('#vGap').value = String(cfg.paragraphGap ?? 1.25);
  showSpecimen(cfg);

  for (const b of app.querySelectorAll<HTMLButtonElement>('#vFontSizeGroup .opt-btn')) {
    b.classList.toggle('active', parseInt(b.dataset.val!, 10) === cfg.fontSize);
  }

  for (const b of app.querySelectorAll<HTMLButtonElement>('#vLineHeightGroup .opt-btn')) {
    b.classList.toggle('active', parseFloat(b.dataset.val!) === cfg.lineHeight);
  }

  $<HTMLInputElement>('#vJustify').checked = cfg.justify;
  $<HTMLInputElement>('#vIndent').checked = cfg.indent;

  for (const b of app.querySelectorAll<HTMLButtonElement>('#vH2Group .opt-btn')) {
    b.classList.toggle('active', b.dataset.val === cfg.h2Style);
  }

  $<HTMLSelectElement>('#vStrongStyle').value = cfg.strongStyle;
  $<HTMLSelectElement>('#vTableStyle').value = cfg.tableStyle;
  $<HTMLSelectElement>('#vQuoteStyle').value = cfg.quoteStyle;
  $<HTMLSelectElement>('#vCodeTheme').value = cfg.codeTheme;
}

function markDirty(dirty: boolean) {
  themeDirty = dirty;
  dirtyHint.textContent = dirty
    ? '● 有未保存的修改，关闭抽屉将自动还原'
    : '未保存的修改在关闭抽屉时会自动还原';
  dirtyHint.classList.toggle('dirty', dirty);
}

function updateGalleryActive() {
  for (const card of galleryBox.querySelectorAll<HTMLElement>('.gallery-card')) {
    card.classList.toggle('active', card.dataset.theme === drawerSelectedName);
  }
}

const GALLERY_SAMPLE = '<h2>1.1 连续映射</h2><p>先从实数轴上的开区间说起。</p><blockquote data-latex-theorem="definition"><p><strong>定义 1.1</strong></p><p>每个开集的原像都是开集。</p></blockquote>';
function filterGallery(category: string) {
  for (const b of app.querySelectorAll<HTMLButtonElement>('[data-category]')) {
    b.setAttribute('aria-pressed', String(b.dataset.category === category));
  }
  let visible = 0;
  for (const card of galleryBox.querySelectorAll<HTMLElement>('.gallery-card')) {
    card.hidden = category !== 'all' && card.dataset.group !== category;
    if (!card.hidden) visible++;
  }
  galleryBox.classList.toggle('empty', !visible);
  galleryBox.scrollTop = 0;
}
for (const button of app.querySelectorAll<HTMLButtonElement>('[data-category]')) {
  button.onclick = () => {
    galleryBox.classList.remove('collapsed');
    $('#galleryToggle').textContent = '收起';
    filterGallery(button.dataset.category!);
  };
}

function buildGallery() {
  galleryBox.innerHTML = '';
  for (const t of allThemes()) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'gallery-card';
    card.dataset.theme = t.name;
    card.dataset.group = t.builtin ? t.category : 'custom';
    const thumb = document.createElement('div');
    thumb.className = 'gallery-thumb';
    const inner = document.createElement('div');
    inner.className = 'gallery-thumb-inner';
    inner.setAttribute('style', t.styles['root'] || '');
    const tpl = document.createElement('template');
    tpl.innerHTML = t.visualConfig?.ornament && t.visualConfig.ornament !== 'none'
      ? '<h1>第一章　完备性</h1><p>从 Cauchy 数列到 Banach 空间。</p>' : GALLERY_SAMPLE;
    applyThemeStyles(tpl.content, t);
    styleTheoremCards(tpl.content, t);
    inner.append(...Array.from(tpl.content.childNodes));
    thumb.appendChild(inner);
    const name = document.createElement('div');
    name.className = 'gallery-name';
    name.textContent = t.name;
    card.append(thumb, name);
    galleryBox.appendChild(card);
  }
  updateGalleryActive();
}

/** 用户在可视化界面改动任意一项时调用：更新 override 并即刻重绘 */
function applyVisualChange() {
  showSpecimen(curVisualConfig);
  const base = allThemes().find(t => t.name === drawerSelectedName) ?? currentTheme();
  const theme = customizeTheme(base, curVisualConfig);
  activeThemeOverride = theme;
  themeJson.value = JSON.stringify(theme, null, 2);
  markDirty(true);
  updateGalleryActive();
  runConvert();
}

function openThemeModal() {
  themeOriginalName = state.themeName;
  drawerSelectedName = state.themeName;
  curVisualConfig = extractVisualConfig(currentTheme());
  syncVisualUIFromConfig(curVisualConfig);
  fillThemeSelect(themeBaseSel);
  themeBaseSel.value = state.themeName;
  themeJson.value = JSON.stringify(currentTheme(), null, 2);
  buildGallery();
  filterGallery('all');
  markDirty(false);
  themeModal.classList.remove('hidden');
}

/** 关闭抽屉：丢弃未保存的临时主题，恢复已保存主题 */
function closeThemeDrawer() {
  if (themeModal.classList.contains('hidden')) return;
  themeModal.classList.add('hidden');
  if (activeThemeOverride) {
    activeThemeOverride = null;
    runConvert();
  }
}

$('#themeEditBtn').addEventListener('click', openThemeModal);
$('#themeCloseBtn').addEventListener('click', closeThemeDrawer);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  closeThemeDrawer();
  if (!warnModal.classList.contains('hidden')) warnModal.classList.add('hidden');
});

// 主题画廊：点击卡片即时套用
galleryBox.addEventListener('click', (e) => {
  const card = (e.target as HTMLElement).closest<HTMLElement>('.gallery-card');
  const name = card?.dataset.theme;
  if (!name) return;
  const t = allThemes().find((x) => x.name === name);
  if (!t) return;
  drawerSelectedName = name;
  curVisualConfig = extractVisualConfig(t);
  syncVisualUIFromConfig(curVisualConfig);
  markDirty(true);
  updateGalleryActive();
  // 选择预设时直接应用原样式，可视化参数仅用于后续手动调整。
  activeThemeOverride = t;
  themeJson.value = JSON.stringify(t, null, 2);
  runConvert();
});

// 画廊收起 / 展开
$('#galleryToggle').addEventListener('click', () => {
  const collapsed = galleryBox.classList.toggle('collapsed');
  $('#galleryToggle').textContent = collapsed ? '展开' : '收起';
});

// 调色盘点击
$('#colorPalette').addEventListener('click', (e) => {
  const dot = (e.target as HTMLElement).closest<HTMLButtonElement>('.color-dot');
  if (!dot?.dataset.color) return;
  curVisualConfig.primaryColor = dot.dataset.color;
  syncVisualUIFromConfig(curVisualConfig);
  applyVisualChange();
});

// 自定义颜色拾色器
$<HTMLInputElement>('#vPrimaryColor').addEventListener('input', (e) => {
  curVisualConfig.primaryColor = (e.target as HTMLInputElement).value;
  $('#vColorHex').textContent = curVisualConfig.primaryColor;
  for (const dot of app.querySelectorAll<HTMLButtonElement>('.color-dot')) dot.classList.remove('active');
  applyVisualChange();
});

// 字体选择
$<HTMLSelectElement>('#vFontFamily').addEventListener('change', (e) => {
  curVisualConfig.fontFamily = (e.target as HTMLSelectElement).value as FontFamilyType;
  applyVisualChange();
});

for (const [id, key] of [['vHeadingFont','headingFont'], ['vQuoteFont','quoteFont']] as const) {
  $<HTMLSelectElement>('#' + id).onchange = e => {
    curVisualConfig[key] = (e.target as HTMLSelectElement).value as TextFace;
    applyVisualChange();
  };
}
$<HTMLSelectElement>('#vCardStyle').onchange = e => {
  curVisualConfig.cardStyle = (e.target as HTMLSelectElement).value as CardStyle;
  applyVisualChange();
};
$<HTMLInputElement>('#vChapterRule').onchange = e => {
  curVisualConfig.chapterRule = (e.target as HTMLInputElement).checked;
  applyVisualChange();
};
$<HTMLInputElement>('#vTextColor').oninput = e => {
  curVisualConfig.textColor = (e.target as HTMLInputElement).value;
  applyVisualChange();
};
for (const [id, key] of [['vSpacing','letterSpacing'], ['vGap','paragraphGap']] as const) {
  $<HTMLInputElement>('#' + id).oninput = e => {
    curVisualConfig[key] = (e.target as HTMLInputElement).valueAsNumber;
    applyVisualChange();
  };
}

// 字号按钮组
$('#vFontSizeGroup').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.opt-btn');
  if (!btn?.dataset.val) return;
  curVisualConfig.fontSize = parseInt(btn.dataset.val, 10);
  syncVisualUIFromConfig(curVisualConfig);
  applyVisualChange();
});

// 行间距按钮组
$('#vLineHeightGroup').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.opt-btn');
  if (!btn?.dataset.val) return;
  curVisualConfig.lineHeight = parseFloat(btn.dataset.val);
  syncVisualUIFromConfig(curVisualConfig);
  applyVisualChange();
});

// 两端对齐与首行缩进
$<HTMLInputElement>('#vJustify').addEventListener('change', (e) => {
  curVisualConfig.justify = (e.target as HTMLInputElement).checked;
  applyVisualChange();
});
$<HTMLInputElement>('#vIndent').addEventListener('change', (e) => {
  curVisualConfig.indent = (e.target as HTMLInputElement).checked;
  applyVisualChange();
});

// H2 样式
$('#vH2Group').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.opt-btn');
  if (!btn?.dataset.val) return;
  curVisualConfig.h2Style = btn.dataset.val as H2StyleType;
  syncVisualUIFromConfig(curVisualConfig);
  applyVisualChange();
});

// 强调字、表格、引用块与代码
$<HTMLSelectElement>('#vStrongStyle').addEventListener('change', (e) => {
  curVisualConfig.strongStyle = (e.target as HTMLSelectElement).value as StrongStyleType;
  applyVisualChange();
});
$<HTMLSelectElement>('#vTableStyle').addEventListener('change', (e) => {
  curVisualConfig.tableStyle = (e.target as HTMLSelectElement).value as TableStyleType;
  applyVisualChange();
});
$<HTMLSelectElement>('#vQuoteStyle').addEventListener('change', (e) => {
  curVisualConfig.quoteStyle = (e.target as HTMLSelectElement).value as BlockquoteStyleType;
  applyVisualChange();
});
$<HTMLSelectElement>('#vCodeTheme').addEventListener('change', (e) => {
  curVisualConfig.codeTheme = (e.target as HTMLSelectElement).value as CodeThemeType;
  applyVisualChange();
});

// 可视化面板保存为主题
$('#vThemeSaveBtn').addEventListener('click', () => {
  const nameInput = $<HTMLInputElement>('#vThemeSaveName');
  const previewed = currentTheme();
  const requestedName = nameInput.value.trim();
  if (requestedName && BUILTIN_THEMES.some(t => t.name === requestedName)) {
    flash($('#vThemeSaveBtn'), '请换一个名称');
    return;
  }
  if (!requestedName && allThemes().includes(previewed)) {
    state.themeName = previewed.name;
  } else {
    let name = requestedName;
    if (!name) {
      let number = 1;
      do { name = drawerSelectedName + ' · 副本 ' + number++; } while (name in state.customThemes);
    }
    state.customThemes[name] = { name, styles: previewed.styles, hljs: previewed.hljs, visualConfig: previewed.visualConfig };
    state.themeName = name;
  }
  activeThemeOverride = null;
  saveState();
  syncControls();
  markDirty(false);
  themeModal.classList.add('hidden');
  runConvert();
  flash($('#themeEditBtn'), '已保存并应用 ✓');
  nameInput.value = '';
});

// 还原到打开抽屉时的主题（丢弃未保存修改）
$('#vThemeResetBtn').addEventListener('click', () => {
  const t = allThemes().find((x) => x.name === themeOriginalName) || BUILTIN_THEMES[0]!;
  drawerSelectedName = t.name;
  curVisualConfig = extractVisualConfig(t);
  syncVisualUIFromConfig(curVisualConfig);
  activeThemeOverride = null;
  markDirty(false);
  updateGalleryActive();
  runConvert();
  flash($('#vThemeResetBtn'), '已还原 ✓');
});

/* ------------------------------------------------------------------ */
/* 专家代码模式 (JSON) 事件                                            */
/* ------------------------------------------------------------------ */

$('#themeLoadBtn').addEventListener('click', () => {
  const t = allThemes().find((x) => x.name === themeBaseSel.value);
  if (t) themeJson.value = JSON.stringify(t, null, 2);
});

$('#themePreviewApplyBtn').addEventListener('click', () => {
  try {
    const json = JSON.parse(themeJson.value) as Theme;
    const err = validateTheme(json);
    if (err) { flash($('#themePreviewApplyBtn'), 'JSON 有误：' + err); return; }
    activeThemeOverride = json;
    markDirty(true);
    runConvert();
    flash($('#themePreviewApplyBtn'), '已临时预览 ✓');
  } catch {
    flash($('#themePreviewApplyBtn'), 'JSON 解析失败');
  }
});

$('#themeSaveBtn').addEventListener('click', () => {
  try {
    const json = JSON.parse(themeJson.value) as Theme;
    const err = validateTheme(json);
    if (err) { flash($('#themeSaveBtn'), 'JSON 有误：' + err); return; }
    const nameInput = $<HTMLInputElement>('#themeSaveName');
    const name = nameInput.value.trim() || json.name || '我的主题';
    const theme: Theme = { name, styles: json.styles, hljs: json.hljs || {} };
    state.customThemes[name] = theme;
    state.themeName = name;
    activeThemeOverride = null;
    saveState();
    syncControls();
    themeModal.classList.add('hidden');
    runConvert();
    flash($('#themeEditBtn'), '已保存并应用 ✓');
    nameInput.value = '';
  } catch {
    flash($('#themeSaveBtn'), 'JSON 解析失败');
  }
});

$('#themeExportBtn').addEventListener('click', () => {
  download(themeJson.value, 'theme.json', 'application/json');
});
$('#themeImportBtn').addEventListener('click', () => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const obj = JSON.parse(txt) as Theme;
      const err = validateTheme(obj);
      if (err) { alert('导入失败：' + err); return; }
      state.customThemes[obj.name] = obj;
      state.themeName = obj.name;
      activeThemeOverride = null;
      saveState();
      syncControls();
      runConvert();
      openThemeModal();
      alert(`已成功导入主题「${obj.name}」并应用！`);
    } catch {
      alert('导入失败：不是合法的 JSON 文件');
    }
  };
  input.click();
});

$('#themeDeleteBtn').addEventListener('click', () => {
  const name = state.themeName;
  if (BUILTIN_THEMES.some((t) => t.name === name)) {
    flash($('#themeDeleteBtn'), '内置主题不能删除');
    return;
  }
  if (state.customThemes[name]) {
    delete state.customThemes[name];
    state.themeName = DEFAULT_THEME_NAME;
    activeThemeOverride = null;
    saveState();
    syncControls();
    runConvert();
    flash($('#themeDeleteBtn'), '已删除 ✓');
  }
});

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

installProjectTools({
  state, editor,
  result: () => resultForExport($('#resourcesBtn')),
  importArticle(title, content, format, assets) {
    addArticle({ ...createArticle(title, content, format), assets });
  },
  changeAssets(assets) {
    state.assets = assets;
    saveState();
    void runConvert();
  },
  error: () => storageError,
});
async function start() {
  try { library = await openLibrary(); }
  catch { storageError = '无法打开文章库，当前仅能临时编辑'; }
  Object.assign(state, loadState(true));
  editor.load(state.content, state.inputFormat === 'latex');
  setOutline(matchMedia('(min-width: 1350px)').matches);
  articleTitle.value = state.articleTitle;
  syncControls();
  restoreEditorScroll();
  if (!library?.initial || storageError) saveState();
  else showSaveStatus('已保存到此浏览器');
  if (library) library.initial = null;
  app.inert = false;
  runConvert();
}
void start();
