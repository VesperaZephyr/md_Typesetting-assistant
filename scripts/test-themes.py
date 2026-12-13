"""Run after npm run build using Playwright Chromium."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import sys

sample = r"""# 1 完备性

## 1.1 柯西列

怎样判断一个数列收敛？如果事先不知道极限，能否只比较数列中各项之间的距离？

> **定义 1.1**
>
> 设 $(X,d)$ 是度量空间。若对任意 $\varepsilon>0$，存在正整数 $N$，使得当 $m,n>N$ 时，总有
> $$d(x_m,x_n)<\varepsilon,$$
> 则称 $(x_n)$ 是 **柯西列**。

> **定理 1.2**
>
> 度量空间中的每个收敛列都是柯西列。

> 这里并没有假定空间是完备的。"""
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    p = browser.new_page(viewport={"width":1440,"height":920})
    p.set_default_timeout(6000)
    p.on("pageerror", lambda e: print(e))
    p.goto(Path("dist/index.html").resolve().as_uri())
    expect(p.locator("#stats")).to_contain_text("公式")
    p.locator(".cm-content").click()
    p.keyboard.press("Control+a")
    p.keyboard.insert_text(sample)
    p.wait_for_timeout(650)
    p.click('#themeEditBtn')
    p.click('[data-category=reading]')
    expect(p.locator('.gallery-card:visible')).to_have_count(4)
    preview = p.frame_locator('#preview')
    cards = preview.locator('blockquote')
    def capture(name):
        if len(sys.argv)>1:
            p.set_viewport_size({"width":1440,"height":1260})
            p.wait_for_timeout(150)
            preview.locator('body > section').first.screenshot(path=sys.argv[1]+'/'+name+'.png')
            p.set_viewport_size({"width":1440,"height":920})

    for index, name in enumerate(['方格讲义','书页','朱笔小笺','仿宋札记']):
        p.click('[data-theme="'+name+'"]')
        p.wait_for_timeout(450)
        expect(cards).to_have_count(3)
        print(name, cards.first.evaluate("e=>e.style.fontFamily"))
        if len(sys.argv)>1:
            if not index:
                p.locator('.drawer-card').screenshot(path=sys.argv[1]+'/theme-editor.png')
            capture('reading-'+str(index))
    for group in ['art', 'world']:
        p.click(f'[data-category={group}]')
        expect(p.locator('.gallery-card:visible')).to_have_count(4)
        for index in range(4):
            p.locator('.gallery-card:visible').nth(index).click()
            p.wait_for_timeout(500)
            expect(preview.locator('h1 + svg')).to_be_visible()
            expect(cards).to_have_count(3)
            capture(f'{group}-{index}')
            if group == 'world':
                p.set_viewport_size({"width":390,"height":844})
                p.wait_for_timeout(180)
                assert preview.locator('body').evaluate('e=>e.scrollWidth <= e.clientWidth + 1')
                p.set_viewport_size({"width":1440,"height":920})
    p.click('[data-category=reading]')
    p.click('[data-theme="方格讲义"]')
    p.select_option('#vWesternFont','times')
    p.select_option('#vFontFamily','kai')
    p.select_option('#vHeadingFont','hei')
    p.select_option('#vQuoteFont','fang')
    p.locator('#vGap').fill('0.75')
    p.locator('#vSpacing').fill('0.6')
    cdp = p.context.new_cdp_session(p)
    cdp.send('DOM.enable')
    cdp.send('CSS.enable')
    node = cdp.send('DOM.querySelector', {'nodeId':cdp.send('DOM.getDocument')['root']['nodeId'],'selector':'#typeSpecimen p'})
    print('Rendered fonts', cdp.send('CSS.getPlatformFontsForNode',node)['fonts'])
    assert p.locator('#typeSpecimen p').evaluate('e=>getComputedStyle(e).fontFamily').startswith('"Times New Roman", KaiTi')
    p.fill('#vThemeSaveName','手稿')
    p.click('#vThemeSaveBtn')
    expect(p.locator("#articleSaveStatus")).to_have_text("已保存到此浏览器")
    p.reload()
    expect(p.locator('#theme')).to_have_value('手稿')
    expect(cards).to_have_count(3)
    assert 'KaiTi' in cards.first.evaluate("e=>getComputedStyle(e).fontFamily")
    assert 'FangSong' in cards.last.evaluate("e=>getComputedStyle(e).fontFamily")
    assert 'SimHei' in preview.locator('h2').evaluate("e=>getComputedStyle(e).fontFamily")
    p.evaluate("""Object.defineProperty(navigator,'clipboard',{value:{write:async ([item])=>{window.payload=await (await item.getType('text/html')).text()}}})""")
    p.click('#copyBtn')
    p.wait_for_function("!!window.payload")
    html = p.evaluate("window.payload")
    for needle in ['Times New Roman','KaiTi','FangSong','SimHei','0.6px','0.75em','linear-gradient']:
        assert needle in html, needle
    assert 'data-latex-theorem' not in html
    p.set_viewport_size({"width":390,"height":844})
    p.click('#themeEditBtn')
    assert p.locator('#visualTabPanel').evaluate('e=>e.scrollWidth<=e.clientWidth')
    expect(p.locator('#vFontFamily')).to_have_value('kai')
    p.click('[data-category=art]')
    p.locator('.gallery-card:visible').first.click()
    p.select_option('#vFontFamily','fang')
    import json
    styled = json.loads(p.input_value('#themeJson'))['styles']
    assert 'FangSong' in styled['root'] and 'background' in styled['root']
    assert 'letter-spacing' in styled['h1']
    p.click('#themeCloseBtn')
    expect(p.locator('#theme')).to_have_value('手稿')
    p.set_viewport_size({"width":1440,"height":920})
    p.select_option('#format','latex')
    p.locator('.cm-content').click()
    p.keyboard.press('Control+a')
    p.keyboard.insert_text(r'\begin{theorem}度量空间中的收敛列都是柯西列。\end{theorem}')
    expect(cards).to_have_count(1)
    assert 'linear-gradient' in cards.first.evaluate("e=>e.style.backgroundImage")
    p.keyboard.press('Control+a')
    p.keyboard.insert_text(r'''\section{有限测度空间}
\begin{lemma}[有限测度空间上的代数等式]\label{L}
设 $A,B$ 是可测集，则
\[\mu(A\cup B)=\mu(A)+\mu(B)-\mu(A\cap B).\]
\end{lemma}
\begin{theorem}[连续性]\label{T}设 $A_n$ 单调递增，则 $\mu(A_n)\to\mu(\bigcup_n A_n)$。\end{theorem}
\begin{example}参见\autoref{L}与\autoref{T}。\end{example}''')
    expect(cards).to_have_count(3)
    expect(cards.first.locator('strong').first).to_have_text('引理 1（有限测度空间上的代数等式）')
    expect(cards.nth(1).locator('strong').first).to_have_text('定理 2（连续性）')
    if len(sys.argv)>1:
        capture('theorem')
    for mode, number in [('separate',1),('groups',2)]:
        p.click('#mathBtn')
        p.select_option('#counterMode',mode)
        if mode == 'groups':
            p.fill('#counterGroups','theorem lemma\nlemma example')
            p.click('#saveMath')
            expect(p.locator('#mathStatus')).to_contain_text('重复分组')
            p.fill('#counterGroups','theorem lemma')
        p.click('#saveMath')
        expect(cards.nth(1).locator('strong').first).to_have_text(f'定理 {number}（连续性）')
        expect(cards.last).to_contain_text('例 1')
        expect(cards.last).to_contain_text(f'定理 {number}')
    p.reload()
    p.click('#mathBtn')
    expect(p.locator('#counterMode')).to_have_value('groups')
    expect(p.locator('#counterGroups')).to_have_value('theorem lemma')
    p.keyboard.press("Escape")
    p.click('#articlesBtn')
    with p.expect_download() as backup:
        p.click('#exportLibrary')
    data = json.loads(Path(backup.value.path()).read_text(encoding='utf8'))
    assert data['articles'][0]['numbering']['mode'] == 'groups'
    p.click('#newArticleBtn')
    p.click('#mathBtn')
    expect(p.locator('#counterMode')).to_have_value('shared')
    print('PASS: reading themes, fonts, spacing, save, export, mobile')
    browser.close()
