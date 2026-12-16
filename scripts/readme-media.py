"""Capture only Locum's isolated local sample on port 5347."""
from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import run
from playwright.sync_api import sync_playwright

docs = Path(__file__).resolve().parents[1] / "docs"
viewport = {"width": 1440, "height": 900}
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport=viewport, record_video_dir=tmp, record_video_size=viewport)
    page.goto("http://127.0.0.1:5347/")
    page.get_by_role("button", name="Send test request").wait_for()
    page.evaluate("document.fonts.ready")

    def click(label):
        page.get_by_role("button", name=label, exact=True).click()

    def capture(name):
        page.mouse.move(2, 2)
        page.wait_for_timeout(450)
        page.screenshot(path=docs / (name + ".png"), animations="disabled")

    page.wait_for_timeout(1500)
    capture("map")
    for label in ["Send test request", "Refunds", "Mention", "Send test request", "Partnerships", "Payments"]:
        click(label)
        page.wait_for_timeout(1750 if label.startswith("Send") else 1250)
    video = page.video
    page.close()
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", "1.5", "-i", str(video.path()),
         "-vf", "fps=14,scale=900:-1:flags=lanczos", "-c:v", "libwebp_anim", "-loop", "0", "-quality", "80",
         "-compression_level", "5", str(docs / "routes.webp")], check=True)

    page = browser.new_page(viewport=viewport, reduced_motion="reduce")
    page.goto("http://127.0.0.1:5347/")
    for label in ["Send test request", "Refunds", "Mention", "Send test request", "View arrivals"]:
        click(label)
    capture("live")
    click("Open issues")
    capture("tasks")
    click("Simulate handoff (4)")
    click("End sample cover")
    capture("return")
    browser.close()
