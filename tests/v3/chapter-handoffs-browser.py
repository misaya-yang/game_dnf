"""Replay game-written checkpoints with native inputs against a running production build."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--url', required=True)
parser.add_argument('--chromium', required=True)
parser.add_argument('--output', type=Path, required=True)
parser.add_argument('--before', action='store_true', help='Measure only the original door crossing')
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)


errors = []


def resume(browser, fixture):
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    page.on('pageerror', lambda error: errors.append(str(error)))
    raw = (ROOT / 'tests/v2/fixtures' / (fixture + '.raw.json')).read_text()
    page.add_init_script("if(!localStorage.getItem('ashen_oath_v2'))localStorage.setItem('ashen_oath_v2'," + json.dumps(raw) + ")")
    page.clock.install()
    page.goto(args.url, wait_until='networkidle')
    build = page.locator('[data-running-build]').get_attribute('data-running-build')
    page.locator('#continueGame').click()
    page.wait_for_function("['Town','Dungeon','Results'].includes(window.__ASHEN__.snapshot().scene)")
    return page, build


def snapshot(page):
    return page.evaluate('window.__ASHEN__.snapshot()')


def wait_desk(page, host):
    page.wait_for_function("host=>window.__ASHEN__.snapshot().interaction?.id===host", arg=host)
    page.keyboard.press('KeyE')
    expect(page.locator('[role="dialog"] .spoken')).to_be_visible()


def held_door(browser):
    page, build = resume(browser, 'bmsv-swordsman-first-kiln')
    # Walk back to the already cleared path, then enter the kiln without releasing D.
    page.wait_for_function("window.__ASHEN__.snapshot().interaction?.kind==='back'")
    page.keyboard.press('KeyE')
    page.wait_for_function("window.__ASHEN__.snapshot().campaign.run.room==='path' && window.__ASHEN__.snapshot().combat?.player.x>800")
    page.clock.pause_at(page.evaluate('Date.now()') + 150)
    page.keyboard.down('KeyD')
    for _ in range(150):
        page.clock.run_for(35)
        view = snapshot(page)
        if view['campaign']['run']['room']=='kiln' and view['combat'] and view['combat']['player']['x'] < 400:
            break
    else:
        raise AssertionError('The forward door never opened')
    x = view['combat']['player']['x']
    frames = []
    for ticks in (0, 8, 16, 24):
        if ticks:
            page.clock.run_for(134)
        px = snapshot(page)['combat']['player']['x']
        frames.append(round(px, 2))
        page.screenshot(path=args.output / f'door-{build}-{ticks}.jpg', type='jpeg', quality=82)
    page.keyboard.up('KeyD')
    if args.before:
        assert abs(frames[-1]-x)<1, frames
    else:
        assert frames[-1]-x>55, frames
    page.close()
    return {'build': build, 'x': frames}


def chapter(browser, fixture, giver, incoming, destination, next_host, arrival, spoken):
    page, build = resume(browser, fixture)
    view = snapshot(page)
    if view['scene']=='Results':
        page.locator('#returnTown').click()
    wait_desk(page, giver)
    if incoming:
        report = page.locator(f'[data-report="{incoming}"]')
        expect(report).to_be_enabled()
        assert page.locator('[data-chapter-travel]').count()==0
        report.click()
    name = fixture.split('.')[0]
    if next_host != giver:
        go = page.locator(f'[data-chapter-travel="{destination}"]')
        expect(go).to_be_visible()
        if incoming=='q1':
            page.screenshot(path=args.output / f'{name}-{build}.jpg', quality=85)
        go.click()
        wait_desk(page, next_host)
    assert snapshot(page)['campaign']['town']==arrival
    expect(page.locator('.spoken')).to_contain_text(spoken)
    accept = page.locator(f'[data-accept="{destination}"]')
    expect(accept).to_be_enabled()
    accept.click()
    expect(page.locator(f'[data-quest-route="{destination}"]')).to_be_enabled()
    page.locator(f'[data-quest-route="{destination}"]').click()
    page.wait_for_function("window.__ASHEN__.snapshot().scene==='WorldMap'")
    assert snapshot(page)['campaign']['run'] is None
    page.locator('#enterDungeon').click()
    page.wait_for_function("window.__ASHEN__.snapshot().scene==='Dungeon'")
    state = snapshot(page)['campaign']
    assert state['quests'][destination]=='active'
    page.close()
    return (fixture, destination, state['run']['dungeon'])


def start_journey(browser):
    page = browser.new_page(viewport={'width':1280,'height':720})
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(args.url, wait_until='networkidle')
    page.locator('#newGame').click()
    page.locator('[data-class="swordsman"]').click()
    page.locator('#beginJourney').click()
    wait_desk(page,'keeper')
    page.locator('[data-accept="q1"]').click()
    page.locator('[data-quest-route="q1"]').click()
    page.wait_for_function("window.__ASHEN__.snapshot().scene==='WorldMap'")
    page.locator('#enterDungeon').click()
    page.wait_for_function("window.__ASHEN__.snapshot().scene==='Dungeon'")
    assert snapshot(page)['campaign']['run']['room']=='path'
    page.close()


def ending(browser, choice, after):
    page, _ = resume(browser, 'earned-native-unselected-ending')
    wait_desk(page,'keeper')
    page.get_by_role('button',name='走向环心').click()
    page.locator(f'[data-ending-preview="{choice}"]').click()
    assert snapshot(page)['campaign']['ending'] is None
    page.locator(f'[data-ending-confirm="{choice}"]').click()
    page.reload(wait_until='networkidle')
    page.locator('#continueGame').click()
    wait_desk(page,'keeper')
    expect(page.locator('.spoken')).to_contain_text(after)
    expect(page.get_by_role('button',name='回看结局')).to_be_visible()
    page.close()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, args=['--enable-unsafe-swiftshader'])
    report = {'door': held_door(browser)}
    if not args.before:
        start_journey(browser)
        cases = [
            ('root-receipt-first-genuine','keeper','q1','q2','scribe','greyharbor','守火庭的船'),
            ('root-receipt-pending-first-report','keeper','q1','q2','scribe','greyharbor','替小禾记上'),
            ('first-bell-for-delivery-focus','scribe','q2','q3','pilot','moonquay','盐契院'),
            ('mi7-swordsman-post-q3','pilot',None,'q4','standard','frostwatch','伤兵的归令'),
            ('ctq-mage-post-q4','standard',None,'q5','standard','frostwatch','旧门轴'),
            ('cxrp-swordsman-post-q5-ending-gate','standard',None,'q6','keeper','sanctuary','五枚誓印')
        ]
        report['chapters'] = [chapter(browser, *case) for case in cases]
        for choice, after in [('rekindle','值夜簿'),('break','早船回来了')]:
            ending(browser, choice, after)
        report['endings'] = ['rekindle','break']
    print(json.dumps(report, ensure_ascii=False), flush=True)
    assert not errors, errors
    browser.close()
