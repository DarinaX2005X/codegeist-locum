"""Capture the isolated rehearsal only. Run while the local server is listening on port 5347."""
from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import run
from playwright.sync_api import sync_playwright

docs = Path(__file__).resolve().parents[1] / "docs"
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={"width": 1440, "height": 900}, record_video_dir=tmp,
                            record_video_size={"width": 1440, "height": 900})
    page.goto("http://127.0.0.1:5347/")
    page.get_by_role("button", name="Simulate arrival").wait_for()
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(1450)
    for label in ["Simulate arrival", "Refunds", "Mention", "Simulate arrival", "Partnerships", "Simulate arrival", "Switchboard"]:
        page.get_by_role("button", name=label, exact=(label != 'Switchboard')).click()
        page.wait_for_timeout(1100 if label != "Mention" else 650)
    page.wait_for_timeout(500)
    video = page.video
    page.close()
    browser.close()
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", "1", "-i", str(video.path()),
         "-vf", "fps=12,scale=840:-1:flags=lanczos", "-c:v", "libwebp_anim", "-loop", "0", "-quality", "80",
         "-compression_level", "5", str(docs / "routes.webp")], check=True)

