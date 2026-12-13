"""Check visible selection in a disposable Chromium profile, locally or against a supplied Pages URL."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    page.goto(sys.argv[1] if len(sys.argv) > 1 else Path('dist/index.html').resolve().as_uri())
    page.set_default_timeout(6000)
    expect(page.locator('#stats')).to_contain_text('公式')
    content = page.locator('.cm-content')
    content.click()
    page.keyboard.press('Control+a')
    page.keyboard.insert_text('选中这段文字 abcdefg\n这是第二行')
    first = page.locator('.cm-line').first
    x, y = first.evaluate("""line => {
        const r = document.createRange()
        r.selectNodeContents(line)
        const rect = r.getBoundingClientRect()
        return [rect.left, rect.top + rect.height/2]
    }""")
    page.mouse.move(x+1, y)
    page.mouse.down()
    page.mouse.move(x+84, y, steps=15)
    page.mouse.up()
    page.wait_for_timeout(250)
    selected = page.evaluate('getSelection().toString()')
    print('selection:', selected, first.evaluate('e=>getComputedStyle(e).backgroundColor'))
    assert selected == '选中这段文字'
    if len(sys.argv) > 2:
        first.screenshot(path=sys.argv[2])
    expect(page.locator('.cm-selectionBackground').first).to_be_visible()
    assert first.evaluate('e=>getComputedStyle(e).backgroundColor.startsWith("rgba(")')
    page.keyboard.press('Control+c')
    page.keyboard.press('Control+End')
    page.keyboard.press('Control+v')
    expect(page.locator('.cm-line').last).to_contain_text('这是第二行选中这段文字')
    page.keyboard.press('Control+z')
    page.keyboard.press('Control+Home')
    for _ in range(6):
        page.keyboard.press('Shift+ArrowRight')
    page.click('[data-format-action=bold]')
    expect(first).to_contain_text('**选中这段文字** abcdefg')
    page.keyboard.press('Control+z')
    page.keyboard.press('Control+Home')
    page.keyboard.press('Shift+End')
    assert page.evaluate('getSelection().toString()') == '选中这段文字 abcdefg'
    page.keyboard.press('Control+a')
    assert '这是第二行' in page.evaluate('getSelection().toString()')
    browser.close()
