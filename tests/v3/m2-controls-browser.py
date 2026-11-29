"""Test the new control paths through real browser keyboard and mouse input."""
import argparse
import functools
import json
from pathlib import Path
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--chromium',required=True)
p.add_argument('--build',type=Path,required=True)
p.add_argument('--output',type=Path,required=True)
args=p.parse_args()
root=Path(__file__).resolve().parents[2]
class Handler(SimpleHTTPRequestHandler):
    def translate_path(self,path):
        relative=Path(super().translate_path(path)).relative_to(args.build)
        return str((root if relative.parts[:1]==('assets',) else args.build)/relative)
    def log_message(self,*unused): pass
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=args.build))
threading.Thread(target=server.serve_forever,daemon=True).start()
args.output.mkdir(parents=True,exist_ok=True)
try:
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox'])
        page=browser.new_page(viewport={'width':1280,'height':720})
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        url=f'http://127.0.0.1:{server.server_port}/'
        page.goto(url,wait_until='networkidle')
        page.locator('#newGame').click()
        page.locator('[data-class="swordsman"]').click()
        page.locator('#beginJourney').click()
        page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Town'")
        page.keyboard.press('Escape')
        page.get_by_role('button',name='前往独立演武场').click()
        page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Training'")
        assert page.locator('.hotbar:not(.touch-hotbar) .hot-slot').count()==5
        page.keyboard.down('KeyJ')
        page.wait_for_function("window.__ASHEN__.events().some(e=>e.moveId==='ground_1'&&e.phase==='start')")
        page.wait_for_function("window.__ASHEN__.snapshot().combat.player.action?.id==='sword_charge'")
        page.keyboard.up('KeyJ')
        page.wait_for_function("window.__ASHEN__.events().some(e=>e.moveId==='sword_heavy'&&e.phase==='start')")
        page.keyboard.press('KeyT')
        page.mouse.move(650,365)
        page.mouse.down(button='right')
        page.wait_for_function("window.__ASHEN__.snapshot().combat.player.action?.id==='sword_charge'")
        page.mouse.up(button='right')
        page.keyboard.press('Escape')
        page.get_by_text('键盘改键',exact=True).click()
        page.get_by_role('button',name='普攻 / 蓄力 J',exact=True).click()
        page.keyboard.press('KeyZ')
        page.wait_for_function("localStorage.getItem('ashen_oath_controls_v3')?.includes('KeyZ')")
        page.reload(wait_until='networkidle')
        assert 'KeyZ' in page.evaluate("localStorage.getItem('ashen_oath_controls_v3')")
        assert 'KeyZ' not in (page.evaluate("localStorage.getItem('ashen_oath_v2')") or '')
        page.screenshot(path=str(args.output/'controls.png'))
        legacy=json.loads((root/'tests/v2/fixtures/first-rootcourt-path-entry.raw.json').read_text())
        restore=browser.new_page()
        restore.on('pageerror',lambda e:errors.append(str(e)))
        restore.add_init_script("localStorage.setItem('ashen_oath_v2',"+json.dumps(json.dumps(legacy))+")")
        restore.goto(url,wait_until='networkidle')
        restore.locator('#continueGame').click()
        restore.wait_for_function("window.__ASHEN__?.snapshot().scene==='Dungeon'")
        migrated=restore.evaluate("window.__ASHEN__.snapshot().campaign")
        assert migrated['books']['swordsman']['equipped']==legacy['books']['swordsman']['equipped'][:4]+[None]
        for field in ('xp','runes','inventory','level'):
            assert migrated[field]==legacy[field],field
        assert not errors,errors
        (args.output/'result.json').write_text(json.dumps({'slots':5,'tapHoldRelease':True,'rightClick':True,'separateRemap':True,'remapSurvivesReload':True,'archivedSaveContinued':True,'errors':errors},indent=2))
        browser.close()
finally:
    server.shutdown()
