"""Replay the scribe's lesson and the second-phase rite in a production build using native inputs."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--url', required=True)
parser.add_argument('--chromium', required=True)
parser.add_argument('--output', type=Path, required=True)
parser.add_argument('--before', action='store_true')
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
errors = []


def resume(browser, fixture, scene):
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    page.on('pageerror', lambda error: errors.append(str(error)))
    raw = (ROOT / 'tests/v2/fixtures' / (fixture + '.raw.json')).read_text()
    page.add_init_script("if(!localStorage.getItem('ashen_oath_v2'))localStorage.setItem('ashen_oath_v2'," + json.dumps(raw) + ")")
    page.clock.install()
    page.goto(args.url, wait_until='networkidle')
    build = page.locator('[data-running-build]').get_attribute('data-running-build')
    page.locator('#continueGame').click()
    page.wait_for_function("s=>window.__ASHEN__.snapshot().scene===s", arg=scene)
    page.clock.pause_at(page.evaluate('Date.now()') + 150)
    return page, build


def capture(page, tag):
    page.screenshot(path=args.output / (tag + '.jpg'), type='jpeg', quality=87)


def lesson(browser):
    page, build = resume(browser, 'q1-native-sword-greyharbor', 'Town')
    page.keyboard.press('KeyE')
    expect(page.locator('.spoken')).to_be_visible()
    if args.before:
        capture(page, 'scribe')
    else:
        button = page.get_by_role('button', name='听弦生敲一遍钟谱')
        button.click()
        for i, word in enumerate(('外钟', '内钟', '这一拍', '尾钟')):
            if i:
                page.clock.run_for(1230)
            expect(page.locator('.bell-lesson [role=status]')).to_contain_text(word)
            if i == 2:
                capture(page, 'scribe')
        page.get_by_role('button', name='再听一遍钟谱').click()
        page.clock.run_for(700)
        page.keyboard.press('Escape')
        page.clock.run_for(1300)
        page.keyboard.press('KeyE')
        expect(page.get_by_role('button', name='听弦生敲一遍钟谱')).to_be_visible()
        expect(page.locator('.bell-lesson [role=status]')).to_be_empty()
        page.locator('[data-accept="q2"]').click()
        expect(page.locator('.spoken')).to_contain_text('从墓市的下门走')
    page.close()
    return build


def boss(browser):
    page, build = resume(browser, 'sword-bell-chief-before-hook', 'Dungeon')
    held, seen, pictures = set(), set(), set()
    origin = None
    start = None
    pulses, openings, captions = [], [], {}
    def keys(wanted):
        for k in sorted(held - wanted):
            page.keyboard.up(k)
        for k in sorted(wanted - held):
            page.keyboard.down(k)
        held.clear()
        held.update(wanted)

    for i in range(800):
        frame, events, hud = page.evaluate("""() => [
          window.__ASHEN__.snapshot().combat,window.__ASHEN__.events(),
          document.querySelector('.boss-hud small')?.textContent]""")
        if not frame or not frame['enemies']:
            break
        p, b = frame['player'], frame['enemies'][0]
        for e in events:
            if e['id'] in seen:
                continue
            seen.add(e['id'])
            if e.get('moveId') != 'bellsaint-rite':
                continue
            if b['phase'] == 2 and e.get('phase') == 'windup' and origin is None:
                origin, start = (e['x'],e['y']), e['time']
            if start is not None and e['time'] >= start:
                if e['type'] == 'zone' and e.get('phase') == 'pulse':
                    pulses.append((e['kind'], round(e['time']-start,3)))
                if e['type'] == 'action' and e.get('phase') == 'opening':
                    openings.append(round(e['time']-start,3))
        if p['dead'] or b['dead']:
            break
        wanted = set()
        if origin is not None:
            # Read the grounded boss from its left, step out for the high note,
            # then return for the tail. A full quiet count is observable in phase two.
            sign = -1 if origin[0] > 225 else 1
            gap = 182 if len(pulses) == 1 else 64
            tx, ty = origin[0] + sign*gap, origin[1]
            age = frame['time']-start
            if hud:
                captions.setdefault(hud, round(age,2))
            if pulses:
                rel = age-pulses[0][1]
                for tag, threshold in [('outer',0),('inner',1.31),('hold',2.05),('third-count',2.67),('tail',3.76)]:
                    if tag not in pictures and rel >= threshold:
                        capture(page,tag)
                        pictures.add(tag)
                if rel >= 3.91:
                    break
        else:
            dx = b['x']-p['x']
            tx = b['x'] - (48 if dx >= 0 else -48)
            ty = b['y']
            if b['phase']==1 and abs(dx)<142 and abs(ty-p['y'])<40:
                wanted.add('KeyJ')
                if i % 5 == 0:
                    slots = ('cinder_slash','sky_break','ashen_step','reed_wave')
                    skill = next((k for s,k in zip(slots,('KeyU','KeyI','KeyO','KeyP'))
                                  if s != 'ashen_step' and not p['cooldowns'].get(s)),None)
                    if skill:
                        page.keyboard.press(skill)
        if abs(tx-p['x']) > 9:
            wanted.add('KeyD' if tx>p['x'] else 'KeyA')
        if abs(ty-p['y']) > 8:
            wanted.add('KeyS' if ty>p['y'] else 'KeyW')
        keys(wanted)
        if p['hp']<.6*p['maxHp'] and p['flasks'] and not p['cooldowns'].get('heal'):
            page.keyboard.press('KeyQ')
        page.clock.run_for(80)
    keys(set())
    result = dict(build=build, pulses=pulses, openings=openings, captions=captions,
                  frames=sorted(pictures), hp=[p['hp'],b['hp']], phase=b['phase'])
    print(json.dumps(result, ensure_ascii=False),flush=True)
    (args.output/'trace.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n')
    assert [p[0] for p in pulses] == ['ritual-ring','ritual-circle','ritual-ring'], result
    assert abs(pulses[1][1]-pulses[0][1]-1.23)<.025
    gap = pulses[2][1]-pulses[1][1]
    assert abs(gap-(1.34 if args.before else 2.46))<.025, result
    assert openings == [pulses[-1][1]], result
    if not args.before:
        assert any('空拍' in msg for msg in captions)
    page.close()
    return build


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, args=['--enable-unsafe-swiftshader'])
    assert lesson(browser) == boss(browser)
    browser.close()
    assert not errors, errors
