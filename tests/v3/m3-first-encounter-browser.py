"""Native-input M3 freshly launched first-room acceptance on isolated Chromium contexts."""
import argparse
import functools
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--chromium', required=True)
parser.add_argument('--output', required=True, type=Path)
parser.add_argument('builds', nargs='+', type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, build, **kw):
        self.build = build
        super().__init__(*a, directory=build, **kw)

    def translate_path(self, path):
        rel = Path(super().translate_path(path)).relative_to(self.build)
        return str((ROOT if rel.parts[:1] == ('assets',) else self.build) / rel)

    def log_message(self, *_):
        pass


def snap(page):
    return page.evaluate('window.__ASHEN__.snapshot()')


def advance(page, ms):
    page.clock.run_for(ms)


def play(page, address, output):
    failures, missing = [], []
    page.on('pageerror', lambda err: failures.append(str(err)))
    page.on('response', lambda result: missing.append(result.url) if result.status >= 400 else None)
    page.clock.install()
    page.goto(address, wait_until='networkidle')
    page.locator('#newGame').click()
    page.locator('[data-class="swordsman"]').click()
    page.locator('#beginJourney').click()
    page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Town'")
    page.clock.pause_at(page.evaluate('Date.now()') + 140)
    held = set()

    def set_keys(wanted):
        for key in sorted(held - wanted):
            page.keyboard.up(key)
        for key in sorted(wanted - held):
            page.keyboard.down(key)
        held.clear()
        held.update(wanted)

    def go(x, y, eps_x=9, eps_y=9):
        for _ in range(450):
            s = snap(page)
            if s['scene'] not in ('Town', 'Dungeon'):
                break
            p = s['combat']['player']
            dx, dy = x-p['x'], y-p['y']
            wanted = ({'KeyD' if dx > 0 else 'KeyA'} if abs(dx) > eps_x else set()) | (
                {'KeyS' if dy > 0 else 'KeyW'} if abs(dy) > eps_y else set())
            if not wanted or (s.get('interaction') or {}).get('id') == 'kiln' and s['interaction'].get('open'):
                break
            set_keys(wanted)
            advance(page, 32)
        set_keys(set())

    go(344, 438)
    page.keyboard.press('KeyE')
    advance(page, 120)
    page.locator('[data-accept="q1"]').click()
    advance(page, 65)
    assert snap(page)['campaign']['quests']['q1'] == 'active'
    page.keyboard.press('Escape')
    advance(page, 70)
    page.keyboard.press('Tab')
    advance(page, 180)
    assert page.evaluate("document.activeElement?.id") == 'closeWorldMap'
    page.locator('[data-dungeon="rootcourt"]').click()
    page.locator('#difficulty').select_option('standard')
    page.locator('#enterDungeon').click()
    advance(page, 750)
    s = snap(page)
    assert s['scene'] == 'Dungeon' and not s['training'] and s['campaign']['run']['room'] == 'path', s['scene']
    assert s['campaign']['run']['chapterOneWaves'] is True
    assert [e['uid'] for e in s['combat']['enemies']] == [f'path/mob{i}' for i in range(3)]
    page.screenshot(path=str(output/'wave1.jpg'),type='jpeg',quality=90)
    shown={0}; trail=[]
    for step in range(430):
        battle=snap(page)['combat']
        if battle['complete']:
            break
        p=battle['player']
        assert not p['dead'],(step,p['hp'],trail[-1])
        enemies=[e for e in battle['enemies'] if not e['dead']]
        trail.append({'step':step,'time':battle['time'],'hp':p['hp'],'alive':[e['uid'] for e in enemies]})
        if not enemies:
            advance(page,70)
            continue
        pack=enemies[0]['statuses']['pack']
        if pack not in shown:
            assert all(e['statuses']['pack']==pack for e in enemies)
            shown.add(pack)
            page.screenshot(path=str(output/f'wave{pack+1}.jpg'),type='jpeg',quality=90)
        e=min(enemies,key=lambda e:abs(e['x']-p['x'])+1.4*abs(e['y']-p['y']))
        dx,dy=e['x']-p['x'],e['y']-p['y']
        wanted=set()
        if abs(dx)>71 or dx*p['dir'] < -3:
            wanted.add('KeyD' if dx>0 else 'KeyA')
        if abs(dy)>16:
            wanted.add('KeyS' if dy>0 else 'KeyW')
        set_keys(wanted)
        if abs(dx)<120 and abs(dy)<46 and step%3==0:
            page.keyboard.press('KeyJ')
        if abs(dx)<125 and abs(dy)<41 and step%14==8:
            page.keyboard.press('KeyU')
        if abs(dx)<107 and abs(dy)<44 and step%23==6:
            page.keyboard.press('KeyI')
        if p['hp']<p['maxHp']*.52 and p['flasks']>0 and step%16==9:
            page.keyboard.press('KeyQ')
        advance(page,72)
    set_keys(set())
    s=snap(page)
    (output/'trace.json').write_text(json.dumps(trail,indent=2))
    assert s['combat']['complete'] and shown=={0,1},(shown,trail[-1])
    run=s['campaign']['run']
    assert sorted(run['slain']['path'])==[f'path/mob{i}' for i in range(6)]
    assert run['earned']['xp']==70 and run['earned']['runes']==70 and run['earned']['drops']=={'soot_token':1}
    page.screenshot(path=str(output/'clear.jpg'),type='jpeg',quality=90)
    assert not failures and not missing,(failures,missing)
    return {'waves':sorted(shown),'kills':run['slain']['path'],'earned':run['earned'],'hp':s['combat']['player']['hp'],'scriptedFrames':len(trail)}

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, headless=True,
                                args=['--no-sandbox', '--disable-dev-shm-usage'])
    results = []
    for i, directory in enumerate(args.builds):
        build = directory.resolve()
        server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, build=build))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        context = browser.new_context(viewport={'width': 1280, 'height': 720})
        out = args.output / str(i)
        out.mkdir(exist_ok=True)
        try:
            data = play(context.new_page(), f'http://127.0.0.1:{server.server_port}/', out)
            (out / 'result.json').write_text(json.dumps(data, indent=2)+'\n')
            results.append(data)
            print(directory, data, flush=True)
        finally:
            context.close()
            server.shutdown()
            server.server_close()
    browser.close()

for result in results[1:]:
    for field in ('room_after_reload', 'q1', 'slain', 'earned'):
        assert result[field] == results[0][field], (field, results)
