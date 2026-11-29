#!/usr/bin/env python3
"""Drive the public campaign and sample Bell Saint's real moving previews on WebGL.

Only restore an untouched save made by the game using its normal controls. From the
title onwards this probe uses keyboard/UI only and the read-only diagnostic.
"""
import argparse
import base64
import hashlib
import json
import math
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
STORAGE = 'ashen_oath_v2'
NOTES={'outer':('ritual-ring',305,89),'inner':('ritual-circle',149,78),'tail':('ritual-ring',275,82)}
STATE = """() => {
 const d=window.__ASHEN__,s=d.snapshot(),c=s.campaign,b=s.combat,a=v=>v&&({
  id:v.uid,d:v.definitionId,x:v.x,y:v.y,z:v.z,hp:v.hp,maxHp:v.maxHp,dir:v.dir,flasks:v.flasks,phase:v.phase,
  stamina:v.stamina,mana:v.mana,act:v.action?.id,ph:v.action?.phase,start:v.action?.startup,
  elapsed:v.action?.elapsed,opening:v.statuses.opening||0,cd:v.cooldowns
 });
 return {town:c?.town,dungeon:c?.run?.dungeon,room:c?.run?.room,visited:c?.run?.visited,done:c?.run?.events,
   flags:c?.flags,quest:c?.quests?.q2,scene:s.scene,screen:s.screen,training:s.training,inter:s.interaction,
   classId:c?.classId,load:c?.books?.[c?.classId]?.equipped,t:b?.time,w:b?.width,p:a(b?.player),
   enemies:b?.enemies.filter(v=>!v.dead).map(a),zones:b?.zones.filter(z=>z.owner==='chief/chief'&&z.kind.startsWith('ritual-')),
   ev:d.events().slice(-100)};
}"""
FRAME = """kind=>new Promise(resolve=>requestAnimationFrame(()=>{
  const d=window.__ASHEN__,s=d.snapshot(),b=s.combat;
  const png=document.querySelector('#phaser-game canvas').toDataURL('image/png').split(',')[1];
  const z=b.zones.find(v=>v.owner==='chief/chief' && v.kind===kind && v.active);
  resolve({png,w:b.width,t:b.time,zone:z||null,player:{x:b.player.x,y:b.player.y,z:b.player.z,hp:b.player.hp},
    boss:b.enemies.find(v=>v.uid==='chief/chief')?.action,roof:d.renderer()});
}))"""

# The compositor can finish a whole .24s hit zone while transferring a full frame
# back to Python. Freeze the first qualifying WebGL pixels on the browser rAF;
# retrieve and analyze those snapshots only after the real controls finish the tell.
PROBE = """({phase,notes}) => {
  const d=window.__ASHEN__,record=new Map();
  let active=true,wanted=new Map(),stopAt=performance.now()+(phase===2?170000:55000);
  const poll=()=>{
    if(!active||performance.now()>stopAt)return;
    const s=d.snapshot(),b=s.combat;
    const boss=b?.enemies.find(v=>v.uid==='chief/chief');
    if(s.scene==='Dungeon'&&s.campaign.run?.room==='chief'&&boss?.phase===phase){
      if(wanted.size===0){
        const z=b.zones.filter(v=>v.owner==='chief/chief'&&v.kind.startsWith('ritual-'));
        const list=Object.entries(notes).map(([name,[kind,radius,depth]])=>
          [name,z.find(v=>v.kind===kind&&v.radius===radius&&v.depth===depth)]);
        if(list.every(([,v])=>v))for(const [key,v] of list)wanted.set(key,v.id);
      }
      for(const [kind,id] of wanted){
        const z=b.zones.find(v=>v.id===id&&v.active);
        if(!z||record.has(kind))continue;
        const pg=document.querySelector('#phaser-game canvas'),target=document.createElement('canvas');
        target.width=pg.width;target.height=pg.height;target.getContext('2d').drawImage(pg,0,0);
        const f={w:b.width,t:b.time,zone:z,player:{x:b.player.x,y:b.player.y,z:b.player.z,hp:b.player.hp},
          boss:b.enemies.find(v=>v.uid==='chief/chief').action,roof:d.renderer()};
        record.set(kind,{f,target});
      }
    }
    if(record.size<Object.keys(notes).length)requestAnimationFrame(poll);
  };
  Object.defineProperty(window,'__BELL_VISUAL_PROBE__',{configurable:true,value:{
    keys:()=>[...record.keys()],
    get:kind=>{const {f,target}=record.get(kind);return {...f,png:target.toDataURL('image/png').split(',')[1]};},
    stop:()=>{active=false;}
  }});
  requestAnimationFrame(poll);
}"""

def serve(build, assets):
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def translate_path(self, path):
            p = Path(super().translate_path(path))
            parts = p.relative_to(self.directory).parts
            if parts and parts[0] == 'assets':
                return str(assets.joinpath(*parts[1:]))
            return str(p)

    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(build)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f'http://127.0.0.1:{server.server_port}'

def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2))

def capture(page, mode, out, assets, expected_notes=()):
    f=page.evaluate("k=>window.__BELL_VISUAL_PROBE__.get(k)",mode) if mode else page.evaluate(FRAME,None)
    src=f.pop('png')
    file=out/(('pulse-'+mode if mode else 'vestry')+'.png')
    file.write_bytes(base64.b64decode(src))
    f['sha256']=hashlib.sha256(file.read_bytes()).hexdigest()
    expected=Image.open(assets/'world'/('bell-vault-stage.webp' if mode else 'bell-vestry-stage.webp'))
    img=Image.open(file).convert('RGB')
    # A painted wall patch establishes which art actually reached the framebuffer,
    # rather than merely verifying its preload. It also estimates the camera crop
    # from the actual rendered X displacement, not a timing-based approximation.
    expected=expected.convert('RGB').resize((f['w'],720),Image.Resampling.LANCZOS)
    # No title, player sprite, or world interaction can cover this high strip.
    x,y,w,h=260,31,680,110;size=(170,28)
    observed=np.asarray(img.crop((x,y,x+w,y+h)).resize(size,Image.Resampling.BILINEAR),dtype=float)
    errors=[]
    for dx in range(max(0,f['w']-1280)+1):
        expectedPatch=expected.crop((x+dx,y,x+w+dx,y+h)).resize(size,Image.Resampling.BILINEAR)
        errors.append(float(np.mean(np.abs(observed-np.asarray(expectedPatch,dtype=float)))))
    dx=int(np.argmin(errors));f['paintMAE']=round(errors[dx],2);f['observedScrollX']=dx
    assert f['paintMAE']<5 and f['roof']['webgl'],(mode,f['paintMAE'],f['roof'])
    if not mode:return f
    z=f['zone']
    assert z and z['active'],f
    pixels=np.asarray(img,dtype=float)
    cx,cy=z['x']-dx,z['y'];r,h=z['radius'],z['depth']
    def warmth(x,y):
        sx=int(round(x));sy=int(round(y));q=pixels[sy,sx]
        return q[0]-q[2]
    def edge(r,h,frac):
        diff=[]
        for a in np.linspace(0,2*np.pi,144,endpoint=False):
            ax,bx=math.cos(a),math.sin(a);x=cx+frac*r*ax;y=cy+frac*h*bx
            if not (8<x<1272 and 331<y<574):continue
            # A 2 px maximum absorbs antialiasing; a local comparison ignores tint
            # and most foreground changes. Pick a displacement perpendicular to ellipse.
            norm=math.hypot(ax/r,bx/h);nx,ny=ax/r/norm,bx/h/norm
            center=max(warmth(x+k*nx,y+k*ny) for k in (-1,0,1))
            sides=np.median([warmth(x+k*nx,y+k*ny) for k in (-6,-5,5,6)])
            diff.append(float(center-sides))
        return {'count':len(diff),'median':round(float(np.median(diff)),2),
                'strongSamples':sum(v>22 for v in diff)}
    f['litBoundary']=[edge(r,h,k) for k in ((.88,1.12) if mode!='inner' else (1.,))]
    # The tail annulus overlaps the main ring slightly. Their actual boundary
    # curves are nonetheless different, apart from some intersection samples.
    f['otherBoundaryInSameFrame']={}
    for other in expected_notes:
        if other==mode:continue
        _,rr,hh=NOTES[other]
        f['otherBoundaryInSameFrame'][other]=[edge(rr,hh,k) for k in ((.88,1.12) if other!='inner' else (1.,))]
        for quiet in f['otherBoundaryInSameFrame'][other]:
            assert quiet['median']<10 and quiet['strongSamples']<quiet['count']*.30,(mode,other,quiet,z)
    for observed in f['litBoundary']:
        assert observed['count']>=50 and observed['median']>22,(mode,observed,z)
    return f

class Controller:
    def __init__(self,page):
        self.page=page;self.held=set();self.keys=[];self.t=0;self.room=None;self.used={}

    def sample(self):
        state=self.page.evaluate(STATE)
        self.t=state.get('t') or 0
        if state.get('room')!=self.room:self.room=state.get('room');self.used={}
        return state

    def hold(self,keys=()):
        keys=set(keys)
        for key in sorted(self.held-keys):self.page.keyboard.up(key)
        for key in sorted(keys-self.held):self.page.keyboard.down(key)
        if keys!=self.held:self.keys.append([self.room,round(self.t,3),'hold',sorted(keys)])
        self.held=keys

    def tap(self,key,interval=.31,group=None):
        tag=group or key
        if self.t-self.used.get(tag,-100)<interval:return False
        self.used[tag]=self.t;self.page.keyboard.press(key)
        self.keys.append([self.room,round(self.t,3),'tap',key])
        return True

    def walk(self,p,x,y,tx=9,ty=8):
        want=set()
        if abs(x-p['x'])>tx:want.add('KeyD' if x>p['x'] else 'KeyA')
        if abs(y-p['y'])>ty:want.add('KeyS' if y>p['y'] else 'KeyW')
        return want

    def heal(self,p):
        return p['hp']<p['maxHp']*.52 and p['flasks'] and self.tap('KeyH',1)

    def attack(self,s,p,e):
        mage=s['classId']=='mage';dx=e['x']-p['x'];dy=e['y']-p['y'];face=1 if dx>0 else -1
        want=set()
        reach=320 if mage else 61
        if abs(dx)>reach or (abs(dx)>8 and p['dir']!=face):want.add('KeyD' if dx>0 else 'KeyA')
        if abs(dy)>13:want.add('KeyS' if dy>0 else 'KeyW')
        aim=abs(dx)<(445 if mage else 115) and abs(dy)<36 and p['dir']==face
        if aim:want.add('KeyJ')
        self.hold(want)
        if self.heal(p) or not aim:return
        energy=p['mana'] if mage else p['stamina']
        if energy<25:return
        for i in (1,2,0,3) if mage else (0,1,3,2):
            move=(s['load']+[None]*6)[i]
            if move and not p['cd'].get(move,0) and self.tap(('KeyQ','KeyE','KeyR','KeyF')[i],.25,'skill'): break

def wait_room(page,room,timeout=30000):
    page.wait_for_function("""r=>{const s=window.__ASHEN__?.snapshot();return s?.scene==='Dungeon'&&s.combat&&
     s.campaign.run?.dungeon==='belltower'&&s.campaign.run?.room===r&&!s.training;}""",arg=room,timeout=timeout)

def seal_frame(page,out,assets,label,with_open):
    f=page.evaluate(FRAME,None);raw=base64.b64decode(f.pop('png'))
    f['sha256']=hashlib.sha256(raw).hexdigest()
    img_path=out/('seal-'+label+'.png');img_path.write_bytes(raw)
    file='lead-seal-desk-open.webp' if with_open and label!='before' else 'lead-seal-desk.webp'
    seal=Image.open(assets/'world'/file).convert('RGBA')
    f['matchedAsset']=file
    h=85;w=round(h*seal.width/seal.height)
    seal=seal.resize((w,h),Image.Resampling.LANCZOS)
    a=seal.getchannel('A').filter(ImageFilter.MinFilter(5))
    opaque=np.asarray(a)>246
    def rel(im):
        return np.asarray(im,dtype=float)-np.asarray(im.filter(ImageFilter.GaussianBlur(2)),dtype=float)
    target=rel(seal.convert('L'))[opaque];photo=Image.open(img_path).convert('L');score=[]
    for dx in (-1,0,1):
        for dy in (-1,0,1):
            x=round(890-w/2)+dx;y=466-h+dy
            snap=photo.crop((x,y,x+w,y+h));score.append(float(np.corrcoef(target,rel(snap)[opaque])[0,1]))
    f['assetReliefCorrelation']=round(max(score),3)
    f['topLuma']=float(np.mean(np.asarray(photo.crop((856,383,922,421)),dtype=float)))
    f['campaignFlag']=page.evaluate("!!window.__ASHEN__.snapshot().campaign.claims['proof:belltower:original']")
    f['inter']=page.evaluate('window.__ASHEN__.snapshot().interaction')
    if label=='before':
        assert f['assetReliefCorrelation']>.60 and not f['campaignFlag'],f
        assert f['inter'] and f['inter']['id']=='bell_roll_note',f
    else:assert f['campaignFlag'] and (not with_open or f['assetReliefCorrelation']>.60),f
    return f

def resident(page,name,with_seal=False,with_open=False):
    expected={'vestry':['bg:bell-vestry'],'chief':['bg:bell-vault']}.get(name,[])
    if name=='vestry' and with_seal:expected=expected+['prop:lead-seal-desk']
    if name=='vestry' and with_open:expected=expected+['prop:lead-seal-desk-open']
    sample="""()=>{
      const d=window.__ASHEN__,snapshot=d?.textures();
      return snapshot?{keys:snapshot.images.map(i=>i.key).filter(k=>k==='bg:bell-vault'||k==='bg:bell-vestry'||k==='prop:lead-seal-desk'||k==='prop:lead-seal-desk-open').sort(),
        gpu:snapshot.gpuTextureCount,bytes:snapshot.rgba8BaseLevelEquivalentBytes}:null;
    }"""
    page.wait_for_function("(expected)=>{const result=("+sample+")();return result&&JSON.stringify(result.keys)===JSON.stringify(expected);}",
                           arg=expected,timeout=12000)
    return {'where':name,**page.evaluate(sample)}

def run_to_chief(page,ctl,out,assets,vestry,limit,with_seal,with_open,reload_seal):
    room=None;frames={};visited=[];residency=[];seal={};deadline=time.monotonic()+limit
    while time.monotonic()<deadline:
        s=ctl.sample();nextRoom=s.get('room')
        if nextRoom!=room:
            room=nextRoom;ctl.hold(());visited.append(room)
            print('Reached',room,'hp',(s.get('p') or {}).get('hp'),flush=True)
            wait_room(page,room);residency.append(resident(page,room,with_seal,with_open))
            if room=='chief':
                if with_seal:assert set(seal)==({'before','after','reload'} if reload_seal else {'before','after'}),seal
                return {'visited':visited,'vestry':frames.get('vestry'),'residency':residency,'openedSeal':seal}
            if room=='vestry' and 'vestry' not in frames:
                wait_room(page,'vestry');frames[room]=capture(page,None,out,assets)
        p=s.get('p')
        if not p or s['screen']!='play':
            page.wait_for_timeout(100);continue
        assert p['hp']>0,s
        if with_seal and room=='vestry' and (s.get('done') or {}).get('bell_roll_note') and 'after' not in seal:
            seal['after']=seal_frame(page,out,assets,'after',with_open)
            if reload_seal:
                ctl.hold(());page.keyboard.press('Escape')
                page.get_by_role('button',name='保存并返回标题',exact=True).click()
                page.wait_for_function("window.__ASHEN__.snapshot().scene==='Title'")
                residency.append(resident(page,'Title'))
                page.click('#continueGame');wait_room(page,'vestry')
                residency.append(resident(page,'vestry',with_seal,with_open))
                seal['reload']=seal_frame(page,out,assets,'reload',with_open)
                continue
        if s['enemies']:
            e=min(s['enemies'],key=lambda v:abs(v['x']-p['x'])+abs(v['y']-p['y'])*1.7)
            ctl.attack(s,p,e)
        elif room=='vestry' and not (s.get('done') or {}).get('bell_roll_note'):
            inter=s.get('inter')
            if inter and inter['kind']=='object':
                ctl.hold(())
                if with_seal and 'before' not in seal:seal['before']=seal_frame(page,out,assets,'before',with_open)
                ctl.tap('KeyG')
            else:ctl.hold(ctl.walk(p,890,466,12,9))
        elif room:
            to={'market':'vestry' if vestry else 'script','script':'choir','vestry':'choir','choir':'chief'}[room]
            y=(519 if vestry else 381) if room=='market' else 449
            ctl.hold(ctl.walk(p,s['w']-103,y,8,8))
            inter=s.get('inter')
            if inter and inter['kind']=='door' and inter['id']==to and inter['open']:ctl.tap('KeyG')
        page.wait_for_timeout(49)
    raise RuntimeError('No bell chamber entry: '+json.dumps(ctl.sample(),ensure_ascii=False))

def bell(page,ctl,out,assets,limit,phase,hold_in=False):
    seen={};frames={};trace=[];watch=None;deadline=time.monotonic()+limit;s={};punish=None
    notes={k:NOTES[k] for k in (('outer','inner','tail') if phase==2 else ('outer','inner'))}
    page.evaluate(PROBE,{'phase':phase,'notes':notes})
    while time.monotonic()<deadline:
        s=ctl.sample();p=s.get('p');bs=s.get('enemies',[])
        if not p or not bs:page.wait_for_timeout(45);continue
        assert p['hp']>0,(trace[-8:],s)
        boss=bs[0]
        for e in s['ev']:seen[e['id']]=e
        zones=s.get('zones',[])
        pieces={n:next((z for z in zones if (z['kind'],z['radius'],z['depth'])==spec),None)
                for n,spec in notes.items()}
        if not watch and boss['phase']==phase and all(pieces.values()):
            h=pieces['inner']
            watch={'x':h['x'],'y':h['y'],'ids':{n:z['id'] for n,z in pieces.items()},'start':s['t'],'health':p['hp']}
            print('Read bell note queue phase',phase,watch,flush=True)
        if watch:
            for k,z in pieces.items():
                if z and z['id']!=watch['ids'][k]:pieces[k]=None
            origin=(watch['x'],watch['y']);dx=p['x']-origin[0];dy=p['y']-origin[1]
            radius=math.hypot(dx/149,dy/78)
            outer,inner,tail=pieces['outer'],pieces['inner'],pieces.get('tail')
            if not trace or s['t']-trace[-1][0]>.08:
                trace.append([round(s['t'],3),round(radius,3),round(p['hp'],1),p['x'],p['y'],p['z'],
                              {n:[round(z['delay'],3),z['active']] for n,z in pieces.items() if z}])
            if not any(pieces.values()) and s['t']>watch['start']+2.2:
                opening=next((e for e in reversed(s['ev']) if e.get('moveId')=='bellsaint-rite' and
                    e['time']>=watch['start'] and e.get('phase')=='opening'),None)
                # Actual punish, not just an opening notification. Release prior
                # W/S keys via shared controls and connect a normal advancing hit.
                if opening and s['t']<opening['time']+opening['duration']-.05:
                    ctl.attack(s,p,boss)
                    for e in seen.values():
                        if e.get('type')=='hit' and e.get('actorId')=='player' and e.get('targetId')=='chief/chief' and e['time']>=opening['time'] and e.get('data',{}).get('opening'):
                            punish=e;break
                    if not punish:page.wait_for_timeout(32);continue
                ctl.hold(())
                assert set(page.evaluate('window.__BELL_VISUAL_PROBE__.keys()'))==set(notes),trace
                for kind in notes:frames[kind]=capture(page,kind,out,assets,notes)
                page.evaluate('window.__BELL_VISUAL_PROBE__.stop()')
                selected=[e for e in seen.values() if e.get('moveId')=='bellsaint-rite' and e['time']>=watch['start']-.16]
                radii=[round(math.hypot((v['x']-origin[0])/149,(v['y']-origin[1])/78),3) for v in
                       (frames[n]['player'] for n in notes)]
                claim={'phase':phase,'frames':frames,'center':watch,'trace':trace,'events':selected,
                       'heldPointsScaledToInnerEllipse':radii,
                       'reaction':('Intentionally held inside after choosing the same correct spot for the first pulse.' if hold_in else
                                   'W/S on normal keyboard after each real pulse. No animation or position writes.'),
                       'bellRitualHits':[e for e in selected if e['type']=='hit' and e.get('targetId')=='player'],
                       'opening':[e for e in selected if e.get('phase')=='opening'],'punishedOpening':punish,
                       'maxHP':p['maxHp']}
                save(out/'bell-detail.json',claim)
                assert radii[0]<.83,claim
                if hold_in:
                    assert radii[1]<1 and len(claim['bellRitualHits'])==1 and not claim['opening'] and not punish,claim
                else:
                    assert radii[1]>1 and (phase==1 or radii[2]<.83),claim
                    assert not claim['bellRitualHits'] and claim['opening'] and punish,claim
                return claim
            core_x=origin[0]+(-32 if dx<0 else 32)
            if hold_in:ctl.hold(ctl.walk(p,core_x,origin[1],12,9))
            elif inner and inner['delay']>0 and ((outer and outer['active']) or not outer):
                safe_y=541 if origin[1]<445 else 350
                # If the live origin happens to hug a lane edge, pick the far
                # actual passable edge, never a marker baked into the background.
                ctl.hold(ctl.walk(p,core_x,safe_y,14,8))
            elif inner and inner['active'] and phase==1:ctl.hold(())
            else:ctl.hold(ctl.walk(p,core_x,origin[1],12,9))
        elif phase==2 and boss['phase']<2:
            ctl.attack(s,p,boss)
        else:
            dx=boss['x']-p['x'];dy=boss['y']-p['y']
            sign=1 if dx>=0 else -1;want=set()
            if abs(dx)>75:want.add('KeyD' if sign>0 else 'KeyA')
            if abs(dx)<40:want.add('KeyA' if sign>0 else 'KeyD')
            if abs(dy)>13:want.add('KeyS' if dy>0 else 'KeyW')
            ctl.hold(want)
            if not ctl.heal(p) and boss.get('ph')=='startup' and boss.get('act')!='bellsaint-rite':
                remain=(boss.get('start') or .9)-(boss.get('elapsed') or 0)
                if .015<remain<.16:ctl.tap('KeyK',.5)
        page.wait_for_timeout(32)
    save(out/'bell-timeout.json',{'state':s,'trace':trace,'frames':frames,'events':list(seen.values())})
    raise RuntimeError('Did not see live bell notes and a counter in the time budget')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build',type=Path,default=ROOT/'build')
    parser.add_argument('--assets',type=Path,default=ROOT/'assets')
    parser.add_argument('--earned',required=True,type=Path,help='Exact app save bytes at earned Greyharbor arrival or earned Bell Saint entry')
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--chromium');parser.add_argument('--vestry',action='store_true');parser.add_argument('--limit',type=int,default=105)
    parser.add_argument('--phase',type=int,choices=[1,2],default=1)
    parser.add_argument('--hold-incorrectly',action='store_true',help='Negative arm: intentionally hold core when actual inner pulse arrives')
    parser.add_argument('--with-seal',action='store_true',help='Require the scoped dedicated lead casket and validate real interaction at its visible feet')
    parser.add_argument('--with-open',action='store_true',help='Require the scoping and rendering of exact closed and opened casket textures')
    parser.add_argument('--reload-seal',action='store_true',help='Verify the casket remains open across a real save-to-title and Continue')
    parser.add_argument('--record-chief-save',action='store_true',help='Save and Continue the actually earned boss checkpoint before observing')
    a=parser.parse_args();a.out.mkdir(parents=True,exist_ok=True);a.assets=a.assets.resolve()
    assert not a.hold_incorrectly or a.phase==1,'The fixed-station negative arm runs at phase one.'
    assert not a.with_seal or a.vestry,'The scoped casket is on the optional vestry branch.'
    assert not a.with_open or a.with_seal,'The opened casket requires the active casket on the optional branch.'
    assert not a.reload_seal or a.with_open,'The replay assertion checks the opened sprite.'
    raw=a.earned.read_bytes();start=json.loads(raw)
    run=start.get('run') or {}
    chief=(start['route']=='dungeon' and run.get('dungeon')=='belltower' and run.get('room')=='chief')
    assert start['town']=='greyharbor' and start['quests']['q1']=='complete' and (chief or start['route']=='town'),a.earned
    if chief:
        assert run.get('checkpoint',{}).get('time',100)<3,a.earned
        assert not a.vestry,'A boss save cannot re-run the vestry branch'
    report={'initialSaveSHA256':hashlib.sha256(raw).hexdigest(),'start':{k:start[k] for k in ('classId','level','difficulty','town','quests')},
      'gameBuild':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((a.build/'app').glob('*.js'))},
      'assetHashes':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in
          [a.assets/'manifest-v2.json',*(a.assets/'world').glob('bell-*-stage.webp'),*(a.assets/'world').glob('lead-seal-desk*.webp')]}}
    listener,origin=serve(a.build.resolve(),a.assets)
    try:
        with sync_playwright() as pw:
            b=pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader'])
            context=b.new_context(viewport={'width':1280,'height':720},storage_state={'cookies':[],'origins':[{'origin':origin,
                         'localStorage':[{'name':STORAGE,'value':raw.decode('utf-8')}]}]})
            p=context.new_page();errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
            p.on('response',lambda r:errors.append(f'{r.status} {r.url}') if r.status>=400 else None)
            observedRequests=[]
            p.on('requestfinished',lambda r:observedRequests.append(r.url.rsplit('/',1)[-1]) if any(f in r.url for f in (
                'bell-vault-stage.webp','bell-vestry-stage.webp','lead-seal-desk.webp','lead-seal-desk-open.webp')) else None)
            ctl=Controller(p)
            try:
                p.goto(origin+'/');assert hashlib.sha256(p.evaluate("localStorage.getItem('ashen_oath_v2')").encode()).hexdigest()==report['initialSaveSHA256']
                p.wait_for_function("window.__ASHEN__?.snapshot().scene==='Title'")
                report['titleBefore']=resident(p,'Title');assert not observedRequests,observedRequests
                p.click('#continueGame')
                if chief:wait_room(p,'chief');report['directEarnedChief']=resident(p,'chief')
                else:
                    p.wait_for_function("window.__ASHEN__?.snapshot()?.scene==='Town' && window.__ASHEN__.snapshot().campaign.town==='greyharbor' && window.__ASHEN__.snapshot().combat")
                    report['townBefore']=resident(p,'Town');assert not observedRequests,observedRequests
                    s=ctl.sample()
                    if s['quest']=='available' or not s['quest']:
                        p.keyboard.press('KeyG');p.locator('[data-accept=q2]').click(timeout=5000);p.keyboard.press('Escape')
                    p.keyboard.press('Tab');p.locator('[data-dungeon=belltower]').click()
                    p.click('#enterDungeon');wait_room(p,'market')
                    report['path']=run_to_chief(p,ctl,a.out,a.assets,a.vestry,a.limit,a.with_seal,a.with_open,a.reload_seal)
                if a.record_chief_save:
                    ctl.hold(());p.keyboard.press('Escape')
                    p.get_by_role('button',name='保存并返回标题',exact=True).click()
                    p.wait_for_function("window.__ASHEN__.snapshot().scene==='Title'")
                    report['onCheckpointTitle']=resident(p,'Title')
                    real=p.evaluate("localStorage.getItem('ashen_oath_v2')").encode()
                    (a.out/'earned-chief-save.json').write_bytes(real)
                    report['earnedChiefSHA']=hashlib.sha256(real).hexdigest()
                    p.click('#continueGame');wait_room(p,'chief');report['onCheckpointResume']=resident(p,'chief')
                report['bells']=bell(p,ctl,a.out,a.assets,95 if a.phase==2 else 45,a.phase,a.hold_incorrectly)
                ctl.hold(());p.keyboard.press('Escape')
                p.get_by_role('button',name='保存并返回标题',exact=True).click()
                p.wait_for_function("window.__ASHEN__.snapshot().scene==='Title'")
                report['titleAfter']=resident(p,'Title')
                report['scopedPaintingRequests']=observedRequests
                expected=(['bell-vestry-stage.webp'] if a.vestry else [])+(['lead-seal-desk.webp'] if a.with_seal else [])
                expected+=['lead-seal-desk-open.webp'] if a.with_open else []
                expected=expected*(1+int(a.reload_seal))+['bell-vault-stage.webp']*(1+int(a.record_chief_save))
                assert sorted(observedRequests)==sorted(expected),observedRequests
            finally:
                ctl.hold(());report['keys']=ctl.keys;report['errors']=errors;save(a.out/'report.json',report)
                assert not errors,errors
                context.close();b.close()
    finally:listener.shutdown()

if __name__=='__main__':main()
