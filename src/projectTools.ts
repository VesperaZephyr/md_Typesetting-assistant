import type { AppState } from './main';
import type { createSourceEditor } from './sourceEditor';
import type { ConvertResult, InputFormat } from './core/pipeline';
import { importProject, projectFiles, readPicture, type Assets } from './core/project';
import { renderTikzDiagram } from './core/tikzRender';
import { extractMath } from './core/mathExtract';
import { latexToMarkdown, personalMacros } from './core/latex';
import { svgToPng } from './core/mathRender';
import { tablePng, raster } from './core/tablePng';
import { createZip, dataUrlBytes } from './core/zip';

export const projectMarkup = `<dialog id="projectDialog" class="articles-dialog" aria-label="工程与图表">
  <div class="modal-head">
    <div class="tabs">
      <button class="tab" data-tool="project">工程导入</button><button class="tab" data-tool="pictures">图片</button>
      <button class="tab" data-tool="tikz">交换图</button><button class="tab" data-tool="tables">表格</button>
    </div>
    <form method="dialog"><button class="modal-close" aria-label="关闭工程与图表">✕</button></form>
  </div>
  <div class="modal-body">
    <section id="projectPanel">
      <p>选择工程目录或一组文件，再指定主文件。展开引用后新建一篇文章，原文件保持不变。</p>
      <input type="file" hidden id="folderFiles" webkitdirectory multiple>
      <input type="file" hidden id="multiFiles" multiple accept=".tex,.sty,.md,.markdown,.png,.jpeg,.jpg,.gif,.webp">
      <button id="chooseFolder" class="btn ghost">选择目录</button>
      <button id="chooseFiles" class="btn ghost">选择多个文件</button>
      <label class="tool-field">主文件 <select disabled id="entryFile"></select></label>
      <button id="doImport" disabled class="btn primary">导入为新文章</button>
    </section>
    <section id="picturesPanel" hidden>
      <p>添加 PNG、JPEG、GIF 或 WebP 图片。文件名与正文路径相同时会自动匹配。</p>
      <input type="file" hidden id="assetFiles" multiple accept="image/png,image/jpeg,image/gif,image/webp">
      <button id="choosePictures" class="btn primary">添加图片</button>
      <button id="assetZip" class="btn ghost">下载图片 ZIP</button>
      <div id="pictureList"></div>
    </section>
    <section id="tikzPanel" hidden>
      <label>选择交换图 <select id="diagramChoice"></select></label>
      <textarea id="diagramSource" rows="7" spellcheck="false" aria-label="TikZ-CD 源码"></textarea>
      <div class="tool-image"><img id="diagramPreview" alt="交换图预览"></div>
      <button id="applyDiagram" class="btn primary">插入正文</button>
      <button id="diagramDownload" class="btn ghost">下载 PNG</button>
    </section>
    <section id="tablesPanel" hidden>
      <p>根据当前主题和公式预览生成高清 PNG。复制后可粘贴到平台编辑器，原表格会保留。</p>
      <select id="tableChoice" aria-label="选择表格"></select>
      <div class="tool-image"><img id="tablePreview" alt="表格预览"></div>
      <button id="tableCopy" class="btn primary">复制 PNG</button>
      <button id="tableDownload" class="btn ghost">下载 PNG</button>
      <button id="tableKeep" class="btn ghost">存入图片库</button>
    </section>
    <div id="toolStatus" role="status"></div>
  </div>
</dialog>`;

function download(url: string, name: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

export function installProjectTools(api: {
  state: AppState; editor: ReturnType<typeof createSourceEditor>;
  result(): ConvertResult | null;
  importArticle(title: string, content: string, format: InputFormat, assets: Assets): void;
  changeAssets(assets: Assets): void; error(): string;
}) {
  const { state, editor } = api;
  const dialog = document.querySelector<HTMLDialogElement>('#projectDialog')!;
  const el = <T extends HTMLElement = HTMLButtonElement>(id: string) => dialog.querySelector<T>('#' + id)!;
  const status = (message: string) => { el('toolStatus').textContent = message; };
  const fail = (e: unknown) => status(e instanceof Error ? e.message : '操作没有完成');
  let revision = 0;
  function open(tab: string) {
    revision++;
    window.clearTimeout(timer);
    status('');
    for (const button of dialog.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      const selected = button.dataset.tool === tab;
      button.classList.toggle('active', selected);
      el(button.dataset.tool + 'Panel').hidden = !selected;
    }
    if (!dialog.open) dialog.showModal();
    if (tab === 'pictures') pictures();
    if (tab === 'tikz') diagrams();
    if (tab === 'tables') tables();
  }
  document.getElementById('projectBtn')!.onclick = () => open('project');
  document.getElementById('resourcesBtn')!.onclick = () => open('pictures');
  for (const button of dialog.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
    button.onclick = () => open(button.dataset.tool!);
  }
  function insert(text: string, start = editor.selectionStart, end = editor.selectionEnd) {
    dialog.close();
    editor.edit({ start, end, text, selectionStart: start + text.length, selectionEnd: start + text.length });
  }
  async function copy(src: string) {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error();
      const data = raster(src).then(async url => (await fetch(url)).blob());
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': data })]);
      status('已复制 PNG，可粘贴到目标编辑器。');
    } catch { status('浏览器未允许复制图片，请下载 PNG 后上传。'); }
  }

  let files = new Map<string, File>();
  const entry = el<HTMLSelectElement>('entryFile');
  for (const [button, input] of [['chooseFolder','folderFiles'], ['chooseFiles','multiFiles']]) {
    const picker = el<HTMLInputElement>(input);
    el(button).onclick = () => picker.click();
    picker.onchange = () => {
      revision++;
      try {
        files = projectFiles(Array.from(picker.files ?? []));
        const options = [...files.keys()].filter(n => /\.(tex|md|markdown)$/i.test(n));
        const score = (n: string) => /(^|\/)main\.tex$/i.test(n) ? 0 : /\.md$/i.test(n) ? 1 : 2;
        options.sort((a,b) => score(a)-score(b) || a.localeCompare(b));
        entry.replaceChildren(...options.map(n => new Option(n,n)));
        el('doImport').disabled = entry.disabled = !options.length;
        status(options.length ? '已选择 ' + files.size + ' 个相关文件，请核对主文件。' : '未找到 .tex 或 .md 主文件。');
      } catch (e) { el('doImport').disabled = true; fail(e); }
      picker.value = '';
    };
  }
  el('doImport').onclick = async () => {
    if (api.error()) return status(api.error());
    const token = ++revision;
    const path = entry.value;
    status('正在展开工程…');
    try {
      const result = await importProject(files, path);
      if (token !== revision) return;
      if (result.warnings.length && !confirm(result.warnings.join('\n') + '\n仍要导入吗？')) return status('已取消导入');
      const title = path.split('/').pop()!.replace(/\.[^.]+$/, '').slice(0,120);
      dialog.close();
      api.importArticle(title, result.content, result.latex ? 'latex' : 'markdown', result.assets);
    } catch (e) { if (token === revision) fail(e); }
  };

  function pictures() {
    const list = el('pictureList');
    list.replaceChildren();
    el('assetZip').disabled = !Object.keys(state.assets).length;
    for (const [name, src] of Object.entries(state.assets)) {
      const row = document.createElement('div');
      const img = new Image();
      img.src = src;
      const title = document.createElement('span');
      title.textContent = name;
      row.append(img, title);
      function button(label: string, action: () => void) {
        const b = document.createElement('button');
        b.className = 'pane-btn';
        b.textContent = label;
        b.onclick = action;
        row.append(b);
      }
      button('插入', () => insert('\n\n' + (state.inputFormat === 'latex'
        ? '\\includegraphics{' + name + '}' : '![](' + encodeURI(name).replace(/\(/g,'%28').replace(/\)/g,'%29') + ')') + '\n\n'));
      button('复制 PNG', () => void copy(src));
      button('下载', () => download(src, name.split('/').pop()!));
      button('移除', () => {
        if (!confirm('从本篇移除 ' + name + '？正文引用会保留。')) return;
        const next = { ...state.assets };
        delete next[name];
        api.changeAssets(next);
        pictures();
      });
      list.append(row);
    }
  }
  const assets = el<HTMLInputElement>('assetFiles');
  el('choosePictures').onclick = () => assets.click();
  assets.onchange = async () => {
    const token = ++revision;
    const next = { ...state.assets };
    try {
      for (const file of Array.from(assets.files ?? [])) {
        if (/[:\\/\x00-\x1f]/.test(file.name)) throw new Error('文件名不适合打包，请先重命名。');
        if (next[file.name] && !confirm('替换当前文章的 ' + file.name + '？')) continue;
        next[file.name] = await readPicture(file);
      }
      if (token !== revision) return;
      api.changeAssets(next);
      pictures();
      status('本篇共 ' + Object.keys(next).length + ' 张图片');
    } catch (e) { fail(e); }
    finally { assets.value = ''; }
  };
  el('assetZip').onclick = () => {
    const entries = Object.entries(state.assets).map(([name, src]) => ({ name, data: dataUrlBytes(src) }));
    const url = URL.createObjectURL(createZip(entries));
    download(url, 'images.zip');
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };

  const choice = el<HTMLSelectElement>('diagramChoice');
  const source = el<HTMLTextAreaElement>('diagramSource');
  const preview = el<HTMLImageElement>('diagramPreview');
  let timer: number | undefined;
  function diagrams() {
    const segments = extractMath(editor.value).segs.filter(s => s.diagram === 'tikzcd');
    choice.replaceChildren(new Option('新建交换图',''), ...segments.map((s,i) => new Option('交换图 ' + (i+1), String(i))));
    const selected = segments.findIndex(s => s.offset! <= editor.selectionStart && editor.selectionStart <= s.offset! + s.raw.length);
    choice.selectedIndex = selected + 1;
    const local = state.inputFormat === 'latex' ? latexToMarkdown(editor.value).macros : [];
    const shared = personalMacros(state.macroSource).filter(m => !local.some(a => a.name === m.name));
    const preamble = [...shared, ...local].map(m => m.def).join('\n');
    function render() {
      window.clearTimeout(timer);
      try {
        const svg = renderTikzDiagram(source.value, preamble, '#222', '#fff');
        preview.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        preview.hidden = false;
        el('diagramDownload').onclick = async () => {
          try { download((await svgToPng(svg, 3)).dataUrl, 'diagram.png'); } catch (e) { fail(e); }
        };
        el('applyDiagram').disabled = el('diagramDownload').disabled = false;
        status('');
      } catch (e) {
        preview.hidden = true;
        el('applyDiagram').disabled = el('diagramDownload').disabled = true;
        fail(e);
      }
    }
    function select() {
      const seg = segments[choice.selectedIndex-1];
      source.value = seg?.tex ?? String.raw`\begin{tikzcd}
A \arrow[r,"f"] \arrow[d,"g"'] & B \arrow[d,"h"] \\
C \arrow[r,"k"'] & D
\end{tikzcd}`;
      el('applyDiagram').textContent = seg ? '更新正文中的交换图' : '插入正文';
      el('applyDiagram').onclick = () => {
        if (!seg) return insert('\n\n' + source.value + '\n\n', editor.selectionEnd, editor.selectionEnd);
        const start = seg.offset! + seg.raw.indexOf(seg.tex);
        insert(source.value, start, start + seg.tex.length);
      };
      render();
    }
    choice.onchange = select;
    source.oninput = () => {
      el('applyDiagram').disabled = el('diagramDownload').disabled = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(render, 200);
    };
    select();
  }

  const tableChoice = el<HTMLSelectElement>('tableChoice');
  const tablePreview = el<HTMLImageElement>('tablePreview');
  function tables() {
    const tpl = document.createElement('template');
    const result = api.result();
    tpl.innerHTML = result?.previewHtml ?? '';
    const items = Array.from(tpl.content.querySelectorAll('table'));
    tableChoice.replaceChildren(...items.map((t,i) => new Option('表格 ' + (i+1) + ' · ' + t.rows.length + ' 行', String(i))));
    async function show() {
      const token = ++revision;
      tablePreview.hidden = true;
      el('tableCopy').disabled = el('tableDownload').disabled = el('tableKeep').disabled = true;
      if (!items.length) return status(result ? '当前文章没有表格。' : '预览正在更新，请稍后重新选择「表格」。');
      status('正在生成高清图片…');
      const index = tableChoice.selectedIndex;
      try {
        const url = await tablePng(items[index]);
        if (revision !== token) return;
        tablePreview.src = url;
        tablePreview.hidden = false;
        const name = 'table-' + (index+1) + '.png';
        el('tableCopy').onclick = () => void copy(url);
        el('tableDownload').onclick = () => download(url, name);
        el('tableKeep').onclick = () => {
          if (state.assets[name] && !confirm('替换当前文章的 ' + name + '？')) return;
          api.changeAssets({ ...state.assets, [name]: url });
          status('已存入「图片」，可从那里插入正文。');
        };
        el('tableCopy').disabled = el('tableDownload').disabled = el('tableKeep').disabled = false;
        status('');
      } catch (e) { if (revision === token) fail(e); }
    }
    tableChoice.onchange = show;
    void show();
  }
  dialog.onclose = () => {
    revision++;
    window.clearTimeout(timer);
    files.clear();
    entry.replaceChildren();
    el('doImport').disabled = entry.disabled = true;
    el('pictureList').replaceChildren();
    tablePreview.removeAttribute('src');
    preview.removeAttribute('src');
    tableChoice.onchange = choice.onchange = source.oninput = null;
    for (const id of ['applyDiagram','diagramDownload','tableCopy','tableDownload','tableKeep']) el(id).onclick = null;
  };
}
