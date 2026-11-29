"""Actual native inputs and visible three-part artwork for both class awakenings."""
import argparse,json
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--chromium',required=True)
p.add_argument('--build',type=Path,required=True)
p.add_argument('--output',type=Path,required=True)
o=p.parse_args();root=Path(__file__).resolve().parents[2];o.output.mkdir(parents=True,exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
    def translate_path(self,path):
        rel=Path(super().translate_path(path)).relative_to(o.build)
        return str((root if rel.parts[:1]==('assets',) else o.build)/rel)
    def log_message(self,*_):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=o.build))
server.handle_error=lambda *_:None
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=o.chromium,headless=True,args=['--no-sandbox','--use-angle=metal'])
    report={}
    for who,id in [('swordsman','oath_wake'),('mage','falling_sun')]:
        page=browser.new_page(viewport={'width':1280,'height':720})
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.clock.install()
        page.goto(f'http://127.0.0.1:{server.server_port}',wait_until='networkidle')
        page.get_by_role('button',name='进入演武场',exact=False).click()
        page.locator(f'[data-practice-class="{who}"]').click()
        page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Training'")
        page.clock.pause_at(page.evaluate('Date.now()')+120)
        page.keyboard.press('Space')
        page.clock.run_for(260)
        box=page.locator(f'[data-awakening="{id}"]')
        assert box.is_visible()
        assert box.locator('img').evaluate("e => e.complete && e.naturalWidth > 0")
        page.screenshot(path=str(o.output/(who+'-intro.jpg')),type='jpeg',quality=90)
        page.clock.run_for(530)
        assert not box.count()
        page.screenshot(path=str(o.output/(who+'-barrage.jpg')),type='jpeg',quality=90)
        page.clock.run_for(465)
        page.screenshot(path=str(o.output/(who+'-final.jpg')),type='jpeg',quality=90)
        page.clock.run_for(800)
        events=page.evaluate('window.__ASHEN__.events()')
        phases=[e.get('phase') for e in events if e.get('moveId')==id and e.get('kind')=='awakening']
        assert phases==['formation','volley','volley','volley','volley','finisher','dissolve'],phases
        assert not errors,errors
        report[who]={'ability':id,'phases':phases,'introArt':True,'errors':errors}
        page.close()
    (o.output/'result.json').write_text(json.dumps(report,indent=2))
    browser.close()
server.shutdown()
