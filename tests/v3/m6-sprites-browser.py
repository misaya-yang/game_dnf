"""Before/after the curated atlas: real six-tap sword input, same arena and browser."""
import argparse,functools,io,json,re,threading
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--chromium',required=True)
p.add_argument('--base',required=True,type=Path)
p.add_argument('--candidate',required=True,type=Path)
p.add_argument('--output',required=True,type=Path)
p.add_argument('--new',default='ground_3,ground_6')
o=p.parse_args();root=Path(__file__).resolve().parents[2];o.output.mkdir(parents=True,exist_ok=True)
new=set(o.new.split(','))
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,build,**kw):
        self.build=build
        super().__init__(*args,directory=build,**kw)
    def translate_path(self,path):
        rel=Path(super().translate_path(path)).relative_to(self.build)
        return str((root if rel.parts[:1]==('assets',) else self.build)/rel)
    def log_message(self,*_):pass

def run(browser,build):
    build=build.resolve()
    server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,build=build))
    server.handle_error=lambda *_:None
    threading.Thread(target=server.serve_forever,daemon=True).start()
    page=browser.new_page(viewport={'width':1280,'height':720})
    errors=[];received=set()
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('response',lambda r:received.add(r.url) if 'sprites_v3' in r.url and r.ok else None)
    page.clock.install()
    try:
        page.goto(f'http://127.0.0.1:{server.server_port}',wait_until='networkidle')
        page.get_by_role('button',name='进入演武场',exact=False).click()
        page.locator('[data-practice-class="swordsman"]').click()
        page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Training'")
        page.keyboard.press('Escape')
        page.get_by_role('button',name='装配连段练习').click()
        page.wait_for_function("window.__ASHEN__.snapshot().combat?.enemies?.[0]?.uid==='drill-center'")
        page.clock.pause_at(page.evaluate('Date.now()')+140)
        frames={}
        for tick in range(148):
            if tick%21==0 and tick<=105:page.keyboard.press('KeyJ')
            page.clock.run_for(1000/60)
            state=page.evaluate("""() => {const d=window.__ASHEN__,s=d.snapshot().combat;
              return {art:d.art().find(a=>a.uid==='player'),time:s.time,y:s.player.y,x:s.player.x};}""")
            actor=state['art'];act=actor and actor['action']
            if not act or act['id'] not in new:continue
            move=(act['id'],act['phase'])
            if move in frames:continue
            png=Image.open(io.BytesIO(page.screenshot())).convert('RGB')
            x=max(0,min(1280-330,round(actor['geometry']['footX'])-136))
            crop=png.crop((x,234,x+330,480))
            frames[move]={'trace':dict(state,action=act),'image':crop}
        events=page.evaluate('window.__ASHEN__.events()')
        actions=[e['moveId'] for e in events if e['type']=='action' and e.get('phase')=='start' and e.get('actorId')=='player']
        assert [f'ground_{i}' for i in range(1,7)]==actions,actions
        page.keyboard.press('KeyT');page.clock.run_for(280)
        page.keyboard.down('KeyD');page.clock.run_for(520);page.keyboard.up('KeyD');page.clock.run_for(50)
        page.keyboard.press('KeyJ');page.clock.run_for(395)
        hits=[[e['moveId'],e.get('targetId'),e.get('amount')] for e in page.evaluate('window.__ASHEN__.events()') if e['type']=='hit' and e.get('actorId')=='player']
        assert all((name,'active') in frames for name in new),list(frames)
        assert not errors,errors
        return { 'frames':frames,'hits':hits,'build':re.search(r'game-([\w-]+)\.js',(build/'index.html').read_text())[1], 'assets':sorted(received)}
    finally:
        page.close();server.shutdown()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=o.chromium,headless=True,args=['--no-sandbox','--use-angle=metal'])
    base=run(browser,o.base);test=run(browser,o.candidate)
    assert base['hits'] and base['hits']==test['hits'],(base['hits'],test['hits'])
    written={}
    for name in sorted(new):
        board=Image.new('RGB',(990,528),(20,20,27));d=ImageDraw.Draw(board)
        for row,case in enumerate((base,test)):
            for col,phase in enumerate(('startup','active','recovery')):
                entry=case['frames'].get((name,phase))
                if not entry:continue
                if row:assert 'actor:v3_hero_sword:'+name==entry['trace']['art']['geometry']['texture'],entry['trace']['art']
                bx=col*330;by=row*264
                d.text((bx+5,by+4),case['build']+' · '+name+' · '+phase,fill='white')
                board.paste(entry['image'],(bx,by+18))
            written[case['build']]=[v['trace'] for v in case['frames'].values()]
        board.save(o.output/(name+'-'+test['build']+'.webp'),quality=94)
    (o.output/'result.json').write_text(json.dumps({'frames':written,'hits':test['hits'],'assets':test['assets']},indent=2))
    browser.close()
