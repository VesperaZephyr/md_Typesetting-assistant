"""Run with Playwright Chromium after building. Uses an isolated browser profile."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
import json
import zipfile
import struct

with sync_playwright() as pw, TemporaryDirectory() as temp:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={"width": 1450, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(6000)
    page.goto(Path('dist/index.html').resolve().as_uri())
    preview = page.frame_locator('#preview')
    expect(page.locator('#stats')).to_contain_text('公式')
    page.on("dialog", lambda d: d.accept())

    def tool(name):
        page.click('[data-tool="'+name+'"]')

    def download(button):
        with page.expect_download() as event:
            page.click(button)
        return Path(event.value.path())

    def png(button):
        data = download(button).read_bytes()
        assert data.startswith(b'\x89PNG')
        w, h = struct.unpack('>II',data[16:24])
        print(button,w,h,len(data))
        assert w > 120 and h > 60 and len(data) > 1800
        if __import__('os').getenv('MD_PREVIEW_TEST'):
            Path('test-'+button[1:]+'.png').write_bytes(data)

    page.click('#resourcesBtn')
    tool('tables')
    page.wait_for_timeout(700)
    print('table status',page.locator('#toolStatus').inner_text())
    png('#tableDownload')
    page.click('#tableKeep')
    tool('pictures')
    expect(page.locator('#pictureList img')).to_have_count(1)
    tool('tikz')
    png('#diagramDownload')
    page.click('#applyDiagram')
    expect(page.locator('#stats')).to_contain_text('1 张交换图')
    page.click('#resourcesBtn')
    tool('tikz')
    page.select_option('#diagramChoice','0')
    page.fill('#diagramSource',r'\begin{tikzcd}X \arrow[r,"f"] & Y\end{tikzcd}')
    page.click('#applyDiagram')
    expect(page.locator('.cm-content')).to_contain_text('X \\arrow')
    page.click('#moreBtn')
    page.click('#projectBtn')
    root = Path(temp)
    (root/'ch').mkdir()
    (root/'img').mkdir()
    (root/'main.tex').write_text(r'''\documentclass{article}
\usepackage{custom}
\graphicspath{{img/}}
\begin{document}
% \input{skip}
\input{ch/one}
\end{document}''',encoding='utf8')
    (root/'custom.sty').write_text(r'\newcommand{\myfield}{\mathbb{K}}',encoding='utf8')
    (root/'ch/one.tex').write_text('\\section{正文}\n$\\myfield$\n\\include{two}',encoding='utf8')
    (root/'ch/two.tex').write_text(r'\includegraphics[width=.6\linewidth]{figure}',encoding='utf8')
    fixture = Path('zhihu-repair')
    picture = fixture/'tikzcd-125.png'
    (root/'img/figure.png').write_bytes(picture.read_bytes())
    # Missing chapters and recursive includes should keep the original article open.
    for body, message in [(r'\input{missing}', '缺少引用文件'), (r'\input{main}', '循环引用')]:
        page.set_input_files('#multiFiles', {'name':'main.tex','mimeType':'text/plain','buffer':body.encode()})
        page.click('#doImport')
        expect(page.locator('#toolStatus')).to_contain_text(message)
    page.set_input_files('#folderFiles',str(root))
    expect(page.locator('#entryFile')).to_have_value('main.tex')
    page.click('#doImport')
    expect(page.locator('#projectDialog')).not_to_be_visible()
    expect(preview.locator('img[src^="data:image/png"]')).to_have_count(1)
    expect(preview.locator('svg')).to_have_count(1)
    expect(page.locator('.math-error')).to_have_count(0)
    page.reload()
    expect(preview.locator('img[src^="data:image/png"]')).to_have_count(1)
    page.click('#resourcesBtn')
    with zipfile.ZipFile(download('#assetZip')) as z:
        assert z.read('img/figure.png') == picture.read_bytes()
    page.keyboard.press('Escape')
    page.click('#articlesBtn')
    backup = download('#exportLibrary')
    data = json.loads(backup.read_text(encoding='utf8'))
    assert 'img/figure.png' in data['articles'][0]['assets']
    page.set_input_files('#backupFile',str(backup))
    expect(page.locator('#articleList li')).to_have_count(4)
    page.locator('#articleList .article-open').first.click()
    expect(preview.locator('img[src^="data:image/png"]')).to_have_count(1)
    page.click('#moreBtn')
    page.click('#projectBtn')
    page.set_input_files('#folderFiles',str(fixture.resolve()))
    page.click('#doImport')
    expect(page.locator('#stats')).to_contain_text('1034 个公式',timeout=60000)
    expect(preview.locator('img[src^="data:image/png"]')).to_have_count(3,timeout=30000)
    page.click('#warnBtn')
    assert '本地路径图片' not in page.locator('#warnList').inner_text()
    page.click('#warnCloseBtn')
    page.evaluate("""Object.defineProperty(navigator,'clipboard',{value:{write:async ([item])=>{window.payload=await (await item.getType('text/html')).text()}}})""")
    page.click('[data-platform=zhihu]')
    page.click('[data-tab=html]')
    page.wait_for_function("document.querySelector('#htmlView').textContent.includes('data-local-picture')", timeout=30000)
    page.click('#copyBtn')
    page.wait_for_function('!!window.payload')
    assert page.evaluate("window.payload.includes('【插图 tikzcd-125.png') && !window.payload.includes('data:image/png')")
    page.set_viewport_size({'width':390, 'height':844})
    page.click('#resourcesBtn')
    expect(page.locator('#pictureList img')).to_have_count(3)
    assert page.locator('#projectDialog').evaluate('(e) => e.scrollWidth <= e.clientWidth')
    assert not errors, errors
    print("PASS: table, diagram, multi-file TeX, images, ZIP, backup, 1034 formulas, Zhihu placeholders")
    browser.close()
