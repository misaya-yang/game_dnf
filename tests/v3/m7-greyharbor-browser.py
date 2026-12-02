"""Play a mage through the first late-chapter encounter on a real embark, then reload its opened doors."""
import argparse,json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--url',required=True)
p.add_argument('--output',type=Path,required=True)
p.add_argument('--chromium',required=True)
args=p.parse_args()
args.output.mkdir(parents=True,exist_ok=True)
root=Path(__file__).resolve().parents[2]
raw=(root/'tests/v2/fixtures/q1-native-mage-greyharbor.raw.json').read_text()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=args.chromium,args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1280,'height':720})
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.add_init_script("if(!localStorage.getItem('ashen_oath_v2'))localStorage.setItem('ashen_oath_v2',"+json.dumps(raw)+")")
    page.clock.install()
    page.goto(args.url,wait_until='networkidle')
    build=page.locator('[data-running-build]').get_attribute('data-running-build')
    page.locator('#continueGame').click()
    page.wait_for_function("window.__ASHEN__.snapshot().interaction?.id==='scribe'")
    page.keyboard.press('KeyE')
    page.locator('[data-accept=q2]').click()
    page.locator('[data-quest-route=q2]').click()
    page.locator('#enterDungeon').click()
    page.wait_for_function("window.__ASHEN__.snapshot().scene==='Dungeon'")
    page.clock.pause_at(page.evaluate('Date.now()')+150)
    held=set()
    def keys(wanted):
        for key in held-wanted:page.keyboard.up(key)
        for key in wanted-held:page.keyboard.down(key)
        held.clear();held.update(wanted)
    groups=set()
    for i in range(1600):
        f=page.evaluate("window.__ASHEN__.snapshot()")
        g=f['combat'];run=f['campaign']['run']
        player=g['player'];enemies=[a for a in g['enemies'] if not a['dead']]
        if not enemies or player['dead']:
            if not enemies and len(run['slain'].get('market',[]))==8:break
            if player['dead']:raise AssertionError('mage fell in market')
            page.clock.run_for(90);continue
        wave=max(a['statuses']['pack'] for a in enemies)
        if wave not in groups:
            groups.add(wave)
            page.screenshot(path=args.output/f'wave-{wave}.jpg',type='jpeg',quality=85)
        b=min(enemies,key=lambda a:abs(a['x']-player['x'])+1.7*abs(a['y']-player['y']))
        dx,dy=b['x']-player['x'],b['y']-player['y']
        wanted=set()
        if abs(dx)>324 or dx*player['dir']<0:wanted.add('KeyD' if dx>0 else 'KeyA')
        if abs(dy)>10:wanted.add('KeyS' if dy>0 else 'KeyW')
        keys(wanted)
        if player['hp']<player['maxHp']*.6 and player['flasks'] and not player['cooldowns'].get('heal'):page.keyboard.press('KeyQ')
        elif abs(dx)<430 and abs(dy)<43:
            slots=f['campaign']['books']['mage']['equipped']
            ready=next((key for key,s in zip(('KeyU','KeyI','KeyO','KeyP'),slots) if s and s!='rime_step' and not player['cooldowns'].get(s)),None)
            if ready and i%4==0:page.keyboard.press(ready)
            elif i%2==0:page.keyboard.press('KeyJ')
        page.clock.run_for(90)
    keys(set())
    assert groups=={0,1,2},groups
    assert len(run['slain']['market'])==8
    assert run['room']=='market' and f['campaign']['quests']['q2']=='active'
    page.clock.run_for(500)
    page.screenshot(path=args.output/'cleared.jpg',type='jpeg',quality=86)
    page.keyboard.press('Escape')
    page.get_by_role('button',name='保存并返回标题').click()
    page.clock.resume()
    expect(page.locator('#continueGame')).to_be_visible()
    page.reload(wait_until='networkidle')
    page.locator('#continueGame').click()
    page.wait_for_function("window.__ASHEN__.snapshot().scene==='Dungeon'")
    again=page.evaluate('window.__ASHEN__.snapshot()')
    assert again['campaign']['run']['slain']['market']==run['slain']['market']
    assert again['campaign']['run']['earned']==run['earned']
    assert not errors,errors
    (args.output/'result.json').write_text(json.dumps(dict(build=build,waves=sorted(groups),hp=player['hp'],slain=run['slain'],earned=run['earned'],errors=errors),indent=2))
    browser.close()
