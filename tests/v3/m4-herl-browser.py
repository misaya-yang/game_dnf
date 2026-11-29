"""Native Chrome / actual Herl arena, using only an archived room entry and game controls."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright
import argparse,json

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--chromium',required=True)
p.add_argument('--build',required=True,type=Path)
p.add_argument('--output',required=True,type=Path)
p.add_argument('--verify-art',action='store_true')
args=p.parse_args()
root=Path(__file__).resolve().parents[2]
args.output.mkdir(parents=True,exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
    def translate_path(self,path):
        path=Path(super().translate_path(path)).relative_to(args.build)
        return str((root if path.parts[:1]==('assets',) else args.build)/path)
    def log_message(self,*_):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=args.build))
server.handle_error=lambda *_:None
Thread(target=server.serve_forever,daemon=True).start()
fixture=(root/'tests/v2/fixtures/first-rootcourt-chief-thorn.raw.json').read_text()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--use-angle=metal'])
    page=browser.new_page(viewport={'width':1280,'height':720})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script("if(!localStorage.getItem('ashen_oath_v2'))localStorage.setItem('ashen_oath_v2',"+json.dumps(fixture)+")")
    page.clock.install()
    page.goto(f'http://127.0.0.1:{server.server_port}',wait_until='networkidle')
    page.locator('#continueGame').click()
    page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Dungeon'")
    page.clock.pause_at(page.evaluate('Date.now()')+150)
    held=set()
    def keys(wanted):
        for k in sorted(held-wanted):page.keyboard.up(k)
        for k in sorted(wanted-held):page.keyboard.down(k)
        held.clear(); held.update(wanted)
    def snapshot():return page.evaluate("window.__ASHEN__.snapshot()")
    trace=[]; frames=set(); events={}; art_receipts={}
    for i in range(1000):
        v=snapshot()
        if v['scene']!='Dungeon':break
        fight=v['combat']; player=fight['player']
        boss=next(a for a in fight['enemies'] if a['uid']=='chief/chief')
        if boss['dead'] or player['dead']:break
        act=boss['action'] or {};phase=act.get('phase'); remaining=act.get('startup',0)-act.get('elapsed',0)
        dx,dy=boss['x']-player['x'],boss['y']-player['y']; distance=abs(dx)+abs(dy)*1.5
        if i%6==0:trace.append([round(fight['time'],3),player['hp'],boss['hp'],boss['poise'],boss['phase'],act.get('id'),phase])
        for event in page.evaluate('window.__ASHEN__.events()'):
            if event['type'] in ('phase','clear','kill','player-death') or (event.get('actorId')=='chief/chief' and event.get('phase') in ('windup','opening')) or event.get('moveId')=='boss_execute':
                events[event['id']]=event
        frame='phase-transition' if boss['statuses'].get('bossTransition',0)>1 else act.get('id') if phase=='startup' and boss['phase'] in (1,2) else None
        if frame and frame not in frames and len(frames)<24:
            frames.add(frame);page.screenshot(path=str(args.output/(frame.replace(':','_')+'.jpg')),type='jpeg',quality=88)
            if args.verify_art:
                actor=page.evaluate("window.__ASHEN__.art().find(a=>a.uid==='chief/chief')")
                art_receipts[frame]=actor['geometry']['texture'] if actor else None
        cooldown=player['cooldowns']; can_chase=not player['stagger'] and not player['statuses'].get('down')
        danger=phase=='startup' and (distance<225 or act.get('kind') in ('charge','ring','slam')) and remaining<=.13
        if danger and not cooldown.get('dodge') and can_chase:
            keys({'KeyW' if player['y']>430 else 'KeyS'});page.keyboard.press('KeyL')
        else:
            wanted=set()
            if abs(dx)>80 or dx*player['dir']<0:wanted.add('KeyD' if dx>0 else 'KeyA')
            if abs(dy)>15:wanted.add('KeyS' if dy>0 else 'KeyW')
            keys(wanted)
            if can_chase:
                if player['hp']<player['maxHp']*.54 and player['flasks'] and not cooldown.get('heal'):
                    page.keyboard.press('KeyQ')
                elif boss['statuses'].get('bossCollapse',0)>.22 and distance<140:
                    page.keyboard.press('KeyJ')
                elif distance<148:
                    slots=v['campaign']['books']['swordsman']['equipped']
                    attack=next((k for j,k in enumerate(('KeyU','KeyI','KeyO','KeyP')) if slots[j] and slots[j]!='ashen_step' and not cooldown.get(slots[j])),None)
                    if i%5==0 and attack:page.keyboard.press(attack)
                    elif i%3==0:page.keyboard.press('KeyJ')
        page.clock.run_for(60)
    keys(set());page.clock.run_for(800)
    v=snapshot()
    for event in page.evaluate('window.__ASHEN__.events()'):events[event['id']]=event
    disposition=v['campaign'].get('result')
    evidence={'result':disposition,'errors':errors,'frames':sorted(frames),'trace':trace,
        'events':list(events.values()),'lastScene':v['scene'],'art':art_receipts}
    (args.output/'result.json').write_text(json.dumps(evidence,indent=2))
    page.screenshot(path=str(args.output/'terminal.jpg'),type='jpeg',quality=88)
    assert not errors,errors
    assert disposition and disposition['reason']=='victory',(disposition,trace[-5:])
    assert any(row[4]==2 for row in trace)
    if args.verify_art:
        shown={k.split(':')[0] for k,v in art_receipts.items() if v and v.startswith('actor:v3_rootwarden:')}
        assert len(shown)>=3,(shown,art_receipts)
    browser.close()
server.shutdown()
