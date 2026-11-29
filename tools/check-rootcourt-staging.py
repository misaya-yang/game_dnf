#!/usr/bin/env python3
"""Capture the real first two rooms of a fresh journey. No saves, game commands or sim mutation."""
import argparse, hashlib, json, time, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from PIL import Image, ImageFilter
import numpy as np
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser()
parser.add_argument('--url',default='http://127.0.0.1:8080/')
parser.add_argument('--serve',type=Path,help='Serve this offline build+assets directory locally instead of --url')
parser.add_argument('--out',required=True,type=Path)
parser.add_argument('--chromium',help='An installed Chromium or Chrome for Testing binary')
parser.add_argument('--threat',action='store_true',help='Also wait for a live archer wind-up and measure its ground warning')
parser.add_argument('--reference',action='store_true',help='Capture older builds that lack room plates')
args=parser.parse_args();args.out.mkdir(parents=True,exist_ok=True)
S="""() => {const a=window.__ASHEN__,s=a.snapshot(),p=s.combat.player;return {
  room:s.campaign?.run?.room,training:s.training,paused:s.paused,p:[p.x,p.y,p.dir,p.hp,p.flasks,p.stamina],
  enemies:s.combat.enemies.filter(e=>!e.dead).map(e=>[e.x,e.y,e.hp,e.definitionId]),
  clear:s.campaign.run.cleared,interaction:s.interaction,plates:a.textures().images.map(t=>t.key).filter(k=>k.startsWith('rootcourt-plate:'))};}"""
def paint_match(path,room):
    # The Phaser texture list alone can't prove an asset was actually painted.
    # Compare the interior relief, not absolute exposure or transparent outlines.
    props={'path':('camp',651,387,228),'kiln':('kiln',896,407,332)}
    prop,x,y,w=props[room];file=Path(__file__).resolve().parents[1]/('assets/world/charcoal-'+prop+'.webp')
    if not file.exists(): return None
    asset=Image.open(file).convert('RGBA');h=round(w*asset.height/asset.width);size=(w//2,h//2)
    asset=asset.resize(size,Image.Resampling.LANCZOS); rgb=asset.convert('L')
    use=np.asarray(asset.getchannel('A').filter(ImageFilter.MinFilter(5)))>243
    def relief(img):
        return np.asarray(img,dtype=float)-np.asarray(img.filter(ImageFilter.GaussianBlur(2)),dtype=float)
    a=relief(rgb)[use];screen=Image.open(path).convert('L');scores=[]
    for dx in (-1,0,1):
        for dy in (-1,0,1):
            i=round(x-w/2)+dx;j=y-h+dy
            b=relief(screen.crop((i,j,i+w,j+h)).resize(size,Image.Resampling.LANCZOS))[use]
            scores.append(float(np.corrcoef(a,b)[0,1]))
    return round(max(scores),3)
def lane_contrast(path):
    # Fixed unoccupied foreground patches measure stone chatter, not fighter poses or UI.
    frame=Image.open(path).convert('L');values=[]
    for rect in ((315,505,515,550),(576,504,805,550),(877,507,1060,549)):
        img=frame.crop(rect);hp=np.asarray(img,dtype=float)-np.asarray(img.filter(ImageFilter.GaussianBlur(2)),dtype=float)
        values.append(float(np.mean(np.abs(hp))))
    return round(sum(values)/len(values),3)
def capture(p,room):
    p.wait_for_function("(r)=>window.__ASHEN__?.snapshot()?.scene==='Dungeon' && window.__ASHEN__.snapshot().campaign?.run?.room===r && window.__ASHEN__.snapshot().combat",arg=room)
    p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
    shot=args.out/(room+'.png');p.screenshot(path=shot)
    s=p.evaluate(S)
    assert s['room']==room and not s['training'] and len(s['enemies'])>0,(room,s)
    if not args.reference:
        assert set(s['plates'])=={'rootcourt-plate:air:'+room,'rootcourt-plate:contact'},s
    s['landmarkReliefCorrelation']=paint_match(shot,room);s['floorChatter']=lane_contrast(shot)
    if not args.reference:
        assert s['landmarkReliefCorrelation'] is not None and s['landmarkReliefCorrelation']>.35,(room,s)
    s['screenshotSHA256']=hashlib.sha256(shot.read_bytes()).hexdigest()
    return s
def threat(p):
    # This is frame observation, not combat manipulation: Phaser has just rendered its
    # public snapshot when the browser callback reads that same canvas and enemy pose.
    r=p.evaluate("""() => new Promise((resolve,reject)=>{
      const until=performance.now()+15000;
      const probe=()=>{
        const s=window.__ASHEN__.snapshot(),a=s.combat.enemies.find(e=>e.definitionId==='cinderbow' &&
          e.action?.phase==='startup' && e.action.elapsed>.18 && e.target && Math.abs(e.x-e.target.x)>150);
        if(a){
          try { resolve({png:document.querySelector('canvas').toDataURL('image/png'),move:a.action.id,
            elapsed:a.action.elapsed,startup:a.action.startup,from:[a.x+a.dir*15,a.y-8],
            to:[a.target.x,a.target.y-3],hp:s.combat.player.hp}); }catch(e){reject(String(e));}
        }else if(performance.now()>until)reject('No live archer wind-up in this sample');
        else requestAnimationFrame(probe);
      };
      requestAnimationFrame(probe);
    })""")
    import base64
    path=args.out/'archer-tell.png';path.write_bytes(base64.b64decode(r.pop('png').split(',',1)[1]))
    im=np.asarray(Image.open(path).convert('L'),dtype=float);x0,y0=r['from'];x1,y1=r['to'];diff=[]
    for t in np.linspace(.12,.88,115):
        x=round(x0+(x1-x0)*t);y=round(y0+(y1-y0)*t)
        # The two-pixel antialias footprint vs adjacent unmarked floor/silhouette.
        diff.append(max(im[y-1:y+2,x])-np.median(im[[y-6,y-4,y+4,y+6],x]))
    r['lineVsNeighbourMedianLuma']=round(float(np.median(diff)),2)
    if r['lineVsNeighbourMedianLuma']<8: raise RuntimeError('Wind-up was sampled but no visible warning line: '+str(r))
    return r
def travel(p):
    end=time.monotonic()+65;held=set();turn=0
    def hold(want):
        for key in held-want:p.keyboard.up(key)
        for key in want-held:p.keyboard.down(key)
        held.clear();held.update(want)
    try:
        while time.monotonic()<end:
            s=p.evaluate(S)
            if s['room']!='path':return s['room']
            x,y,facing,hp,flasks,st=s['p'];assert hp>0,s
            if hp<100 and flasks and not turn%9:p.keyboard.press('KeyH')
            if s['enemies']:ex,ey,*_=min(s['enemies'],key=lambda e:abs(e[0]-x)+2*abs(e[1]-y));dx=ex-x;dy=ey-y
            else:dx=1255-x;dy=449-y
            want=set()
            if abs(dx)>65 or (s['enemies'] and facing!=(1 if dx>=0 else -1)):want.add('KeyD' if dx>=0 else 'KeyA')
            if abs(dy)>13:want.add('KeyS' if dy>0 else 'KeyW')
            if s['enemies'] and abs(dx)<180 and abs(dy)<44:want.add('KeyJ')
            if not s['enemies']:want.add('KeyD')
            hold(want)
            if s['enemies'] and abs(dx)<220 and abs(dy)<42 and st>32 and turn%5==0:
                p.keyboard.press(['KeyQ','KeyE','KeyR','KeyF'][(turn//5)%4])
            if not s['enemies'] and dx<190 and turn%3==0:p.keyboard.press('KeyG')
            p.wait_for_timeout(100);turn+=1
        raise RuntimeError('Did not reach kiln through the right exit: '+str(p.evaluate(S)))
    finally:hold(set())
if args.serve:
    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self,*_):pass
        def translate_path(self,path):
            requested=Path(super().translate_path(path))
            if not requested.exists() and Path(self.directory).name=='build':
                rel=requested.relative_to(self.directory)
                if rel.parts and rel.parts[0]=='assets':return str(Path(self.directory).parent/rel)
            return str(requested)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(args.serve)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    args.url=f'http://127.0.0.1:{server.server_port}/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1280,'height':720})
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('response',lambda r:errors.append(f'{r.status} {r.url}') if r.status>=400 else None)
    page.goto(args.url,wait_until='networkidle');page.click('#newGame');page.click('#beginJourney')
    page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Town' && window.__ASHEN__?.snapshot().combat")
    page.keyboard.press('KeyG');page.locator('[data-accept=q1]').click();page.keyboard.press('Escape');page.keyboard.press('Tab');page.click('#enterDungeon')
    results={'path':capture(page,'path')};assert travel(page)=='kiln'
    results['kiln']=capture(page,'kiln')
    if args.threat:results['archerTell']=threat(page)
    results['renderer']=page.evaluate('window.__ASHEN__.renderer()')
    results['errors']=errors;assert not errors,errors
    (args.out/'staging.json').write_text(json.dumps(results,indent=2,ensure_ascii=False))
    print('Actual keyboard journey: path → kiln; path/kiln textures and separate captures verified.')
    browser.close()
