"""Run with Python Playwright + Chromium after npm run build. No real user data."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    context = browser.new_context()
    context.route("**/*", lambda route: route.fulfill(path="dist/index.html", content_type="text/html"))
    page = context.new_page()
    errors = []
    context.on("weberror", lambda err: errors.append(str(err.error)))
    page.set_default_timeout(5000)
    url = "https://local.test/"
    page.add_init_script("""if (window === top && !localStorage.getItem('md2publish.v1'))
        localStorage.setItem('md2publish.v1',JSON.stringify({content:'旧版草稿', inputFormat:'markdown'}));""")

    def saved(p):
        expect(p.locator("#articleSaveStatus")).to_have_text("已保存到此浏览器")

    def replace(p, text):
        p.locator(".cm-content").click()
        p.keyboard.press("Control+a")
        p.keyboard.insert_text(text)
        expect(p.locator(".cm-content")).to_contain_text(text)
        saved(p)

    page.goto(url)
    saved(page)
    expect(page.locator(".cm-content")).to_contain_text("旧版草稿")
    replace(page, "第一次修改")
    page.reload()
    saved(page)
    expect(page.locator(".cm-content")).to_contain_text("第一次修改")
    assert json.loads(page.evaluate("localStorage.getItem('md2publish.v1')"))["content"] == "旧版草稿"
    page.click("#historyBtn")
    expect(page.locator("#versionPreview")).to_contain_text("旧版草稿")
    page.check("#compareVersion")
    expect(page.locator("#versionPreview")).to_contain_text("第一次修改")
    expect(page.locator("#versionPreview")).to_contain_text("旧版草稿")
    page.click("#pinVersion")
    expect(page.locator("#versionList li")).to_have_count(2)
    page.locator("#versionList button").last.click()
    page.click("#restoreVersion")
    saved(page)
    expect(page.locator(".cm-content")).to_contain_text("旧版草稿")
    page.click("#articlesBtn")
    page.fill("#articleSearch", "第一次修改")
    expect(page.locator("#articleList li")).to_have_count(1)
    page.fill("#articleSearch", "")
    expect(page.locator("#articleList li")).to_have_count(2)
    with page.expect_download() as export:
        page.click("#exportLibrary")
    path = Path(export.value.path())
    data = json.loads(path.read_text(encoding="utf8"))
    assert len(data["articles"]) == len(data["versions"]) == 2
    page.set_input_files("#backupFile", {"name":"bad.json","mimeType":"application/json","buffer":b"{}"})
    expect(page.locator("#articleDialogStatus")).to_contain_text("导入失败")
    expect(page.locator("#articleList li")).to_have_count(2)
    page.once("dialog", lambda dialog: dialog.accept())
    page.set_input_files("#backupFile", str(path))
    expect(page.locator("#articleList li")).to_have_count(4)
    page.locator("#articleList .article-open").nth(1).click()
    saved(page)
    page.click("#historyBtn")
    expect(page.locator("#versionList li")).to_have_count(2)
    for _ in range(21):
        page.click("#pinVersion")
        expect(page.locator("#pinVersion")).to_be_enabled()
    expect(page.locator("#versionList li")).to_have_count(20)
    page.keyboard.press("Escape")
    page.reload()
    saved(page)
    expect(page.locator(".cm-content")).to_contain_text("第一次修改")
    # A large inactive document must survive a reload and a subsequent export.
    data["articles"][0]["content"] = "x" * (6 * 1024 * 1024)
    page.click("#articlesBtn")
    page.once("dialog", lambda dialog: dialog.accept())
    page.set_input_files("#backupFile", {"name":"large.json","mimeType":"application/json",
                                        "buffer":json.dumps(data).encode()})
    expect(page.locator("#articleList li")).to_have_count(6)
    page.reload()
    saved(page)
    page.click("#articlesBtn")
    with page.expect_download() as large:
        page.click("#exportLibrary")
    restored = json.loads(Path(large.value.path()).read_text(encoding="utf8"))
    assert restored["articles"][0]["content"] == data["articles"][0]["content"]
    page.keyboard.press("Escape")
    other = context.new_page()
    other.goto(url)
    saved(other)
    replace(page, "第一标签页新稿")
    other.locator(".cm-content").click()
    other.keyboard.insert_text("冲突")
    expect(other.locator("#articleSaveStatus")).to_contain_text("另一标签页")
    page.reload()
    saved(page)
    expect(page.locator(".cm-content")).to_contain_text("第一标签页新稿")
    assert not errors, errors
    print("PASS: migration, reload, automatic + manual versions, restore, search, backup, import, cap, conflict")
    browser.close()
