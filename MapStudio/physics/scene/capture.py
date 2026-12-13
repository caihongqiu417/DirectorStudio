"""Offline smoke test and frame cache of our own generated HTML, software only."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

base = Path(os.environ['MAP_DIST']).resolve()
out = Path(sys.argv[1]).resolve()
assert out.is_relative_to(base) and base.drive.lower() == 'c:'
takes = json.loads((out / 'takes.json').read_text('utf-8'))
with tempfile.TemporaryDirectory(dir=base) as cache, sync_playwright() as pw:
    context = pw.chromium.launch_persistent_context(
        cache, executable_path=os.getenv('CHROME', 'C:/Program Files/Google/Chrome/Application/chrome.exe'),
        headless=True, offline=True, downloads_path=cache, viewport={'width': 1160, 'height': 760},
        args=['--disable-gpu', '--disable-webgl', '--disable-background-networking', '--disable-sync',
              '--no-first-run', '--disable-component-update', '--disk-cache-dir='+cache+'/files'])
    page = context.pages[0]
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    for take in takes:
        stem = take['prefix']
        page.goto((out / (stem+'.html')).as_uri())
        assert not errors, errors
        page.set_default_timeout(4000)
        frame = page.locator('#timeline')
        def seek(i):
            frame.fill(str(i))
            assert page.locator('#status').inner_text().startswith('帧 '+str(i)+' /')
        seek(take['tick'])
        assert page.locator('#save').is_disabled()
        page.screenshot(path=out / (stem+'.png'))
        page.click('#flip')
        page.screenshot(path=out / (stem+'.reverse.png'))
        page.click('#flip')
        page.click('#accept')
        with page.expect_download() as download:
            page.click('#save')
        assert json.loads(download.value.path().read_text('utf-8')) == json.loads((out/(stem+'.edited.json')).read_text('utf-8'))
        page.click('#undo')
        assert '0.00 mm' in page.locator('#delta').inner_text()
        page.locator('input[type=number]').first.fill('3')
        assert '3.00 mm' in page.locator('#delta').inner_text()
        page.click('#undo')
        page.click('#step')
        page.click('#back')
        assert frame.input_value() == str(take['tick'])
        page.reload()
        with tempfile.TemporaryDirectory(dir=base) as images:
            for i in range(take['duration']):
                seek(i)
                page.screenshot(path=Path(images) / f'{i:04}.png')
            subprocess.run(['ffmpeg','-n','-loglevel','error','-threads','1','-framerate',str(take['fps']),
                            '-i',images+'/%04d.png','-c:v','libx264','-crf','17','-pix_fmt','yuv420p',
                            '-threads','1','-movflags','+faststart',str(out/(stem+'.mp4'))],check=True)
        assert not errors, errors
        print(stem, 'checked', take['duration'], 'frames')
    context.close()
