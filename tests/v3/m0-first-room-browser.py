"""Native-input first-room clear and persistence check on isolated Chromium contexts."""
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
    page.keyboard.press('KeyG')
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
    page.keyboard.press('Escape')
    advance(page, 100)
    s = snap(page)
    assert s['paused']
    paused = s['combat']['time']
    advance(page, 400)
    assert snap(page)['combat']['time'] == paused
    page.keyboard.press('Escape')
    advance(page, 100)
    assert not snap(page)['paused']

    for step in range(400):
        s = snap(page)['combat']
        p = s['player']
        assert not p['dead']
        enemies = [e for e in s['enemies'] if not e['dead']]
        if not enemies:
            break
        e = min(enemies, key=lambda e: abs(e['x']-p['x'])+1.3*abs(e['y']-p['y']))
        dx, dy = e['x']-p['x'], e['y']-p['y']
        wanted = set()
        if abs(dx) > 69 or p['dir']*dx < -2:
            wanted.add('KeyD' if dx > 0 else 'KeyA')
        if abs(dy) > 17:
            wanted.add('KeyS' if dy > 0 else 'KeyW')
        if abs(dx) < 123 and abs(dy) < 42:
            wanted.add('KeyJ')
        set_keys(wanted)
        if 'KeyJ' in wanted and step % 27 == 8 and (p.get('cooldowns', {}).get('cinder_slash') or 0) == 0:
            page.keyboard.press('KeyQ')
        advance(page, 65)
    set_keys(set())
    advance(page, 120)
    s = snap(page)
    assert s['combat']['complete'], s['combat']
    slayed = sorted(s['campaign']['run']['slain']['path'])
    assert slayed == ['path/mob0', 'path/mob1'], slayed
    earned = s['campaign']['run']['earned']
    hp = s['combat']['player']['hp']
    page.screenshot(path=str(output / 'first-room-clear.jpg'), type='jpeg', quality=92)
    # The open door is a real scene interaction. No diagnostic write methods exist.
    go(s['combat']['width'] - 103, 449, 8, 8)
    s = snap(page)
    if s['campaign']['run']['room'] == 'path':
        page.keyboard.press('KeyG')
    advance(page, 550)
    s = snap(page)
    assert s['campaign']['run']['room'] == 'kiln', s.get('interaction')
    assert sorted(s['campaign']['run']['slain']['path']) == slayed
    assert s['campaign']['run']['earned'] == earned
    page.screenshot(path=str(output / 'next-room.jpg'), type='jpeg', quality=92)

    page.clock.resume()
    page.reload(wait_until='networkidle')
    page.locator('#continueGame').click()
    page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Dungeon'")
    s = snap(page)
    assert s['campaign']['run']['room'] == 'kiln'
    assert sorted(s['campaign']['run']['slain']['path']) == slayed
    assert s['campaign']['run']['earned'] == earned
    assert not failures and not missing, (failures, missing)
    return {'room_after_reload': 'kiln', 'q1': s['campaign']['quests']['q1'],
            'slain': slayed, 'earned': earned, 'hp_at_clear': hp, 'paused_fixed_time': paused}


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
