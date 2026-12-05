"""在独立浏览器配置中用合成输入验证离线填写、播放和下载，不产生真人试用结果。"""
import json
from pathlib import Path
import re
import tempfile
from zipfile import ZipFile

from playwright.sync_api import sync_playwright


ROOT=Path(__file__).resolve().parents[3]
PACKAGE=ROOT/"Evidence/UserStudy/DirectorStudio-06-User-Study.zip"
EDGE=Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")


def record(page,selector):
    with page.expect_download() as event:
        page.locator(selector).click()
    return json.loads(Path(event.value.path()).read_text("utf-8"))


with tempfile.TemporaryDirectory(prefix="DirectorUserStudyQA-") as temp, sync_playwright() as runtime:
    case=Path(temp)
    with ZipFile(PACKAGE) as package:
        assert set(package.namelist())=={"index.html","media/k4.mp4","media/q7.mp4"}
        package.extractall(case)
    browser=runtime.chromium.launch(executable_path=str(EDGE),headless=True,args=["--disable-gpu"])
    page=browser.new_page(accept_downloads=True,viewport={"width":960,"height":720})
    page.on("pageerror",lambda e: (_ for _ in ()).throw(e))
    page.goto((case/"index.html").as_uri())
    page.locator("#person").fill("QA-自动化")
    page.locator("#role").select_option("首次使用的创作者")
    page.locator("#navTrial").click()
    page.locator("#experience").select_option("第一次使用")
    page.locator("#start").click()
    assert page.locator("#start").is_disabled()
    page.reload()
    assert page.locator("#start").is_disabled() and page.locator("#trial").is_visible()
    for name in ["actionA","actionB","feedback","camera"]: page.locator("#"+name).check()
    page.locator("#help").select_option("接受了操作提示")
    page.locator("#what").fill("测试夹具，不是用户作品")
    page.locator("#done").click()
    page.locator("#project").fill("QA.directorpack")
    row=record(page,"#saveTrial")
    assert row["outcome"]=="已完成" and row["help"]=="接受了操作提示" and row["project"]=="QA.directorpack"
    assert set(row["milestoneSeconds"])=={"actionA","actionB","feedback","camera"}
    assert row["elapsedSeconds"]>=max(row["milestoneSeconds"].values())
    page.locator("#navReview").click()
    for i,label in enumerate(["A","B"]):
        field=page.locator("#clips fieldset").nth(i)
        field.get_by_role("button").click()
        field.get_by_text(re.compile("完整看过 1 次")).wait_for(timeout=15000)
        assert field.locator("video").evaluate("v=>v.playbackRate===1 && v.videoWidth===960")
        field.locator("textarea").fill("仅验证输入"+label)
    page.locator("#preference").select_option("难以分辨")
    row=record(page,"#saveReview")
    assert set(row["mapping"].values())=={"q7","k4"} and row["completedViews"]=={"A":1,"B":1}
    assert row["observations"]["B"].endswith("B") and row["preference"]=="难以分辨"
    page.once("dialog",lambda dialog:dialog.accept())
    page.locator("#new").click()
    page.locator("#person").fill("QA-未完成")
    page.locator("#role").select_option("首次使用的创作者")
    page.locator("#navTrial").click()
    page.locator("#experience").select_option("第一次使用")
    page.locator("#start").click()
    page.locator("#actionA").check()
    page.locator("#stop").click()
    row=record(page,"#saveTrial")
    assert row["outcome"]=="未完成" and set(row["milestoneSeconds"])=={"actionA"}
    browser.close()
print("合成回归通过：原速完整播放、两类下载、未完成、求助、刷新续填与新参与者。")
