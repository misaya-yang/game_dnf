#!/usr/bin/env python3
"""Measure actual same-build ground-warning visibility with normal campaign controls.

Two earned saves, two chapters, no scene jump, injected geometry, hit edits or
renderer changes. A browser rAF observer freezes WebGL and the read-only telemetry
from the same draw; scoring happens after the combat capture.
"""
import argparse
import base64
import hashlib
import json
import math
import runpy
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
CORE=runpy.run_path(str(ROOT/'tools/check-bell-chamber-staging.py'))
serve,Controller=CORE['serve'],CORE['Controller']
LAYERS={
 'market-mid':('market','censer','censer-0',86,None),
 'market-rear':('market','censer','censer-0',86,344),
 'market-open':('market','censer','censer-0',86,543),
 'market-edge':('market','censer','censer-0',86,542),
 'market-clear':('market','censer','censer-0',86,542),
 'herl-slam':('chief','rootwarden','rootwarden-thorn',85,None),
}
PROBE="""({room,foe,move,radius,which,maxMs}) => {
  const D=window.__ASHEN__,records=new Map();
  let locked,stopped=false,previous=null;
  const deadline=performance.now()+maxMs;
  const grab=(reusable)=>{
    const canvas=document.querySelector('#phaser-game canvas'),target=reusable??document.createElement('canvas');
    if(!reusable){target.width=canvas.width;target.height=canvas.height;}
    target.getContext('2d').drawImage(canvas,0,0);
    return target;
  };
  const loop=()=>{
    if(stopped||performance.now()>=deadline||records.has('impact'))return;
    const s=D.snapshot(),b=s.combat;
    if(!b||s.scene!=='Dungeon'||s.campaign.run?.room!==room){requestAnimationFrame(loop);return;}
    const f=b.enemies.find(e=>e.definitionId===foe&&!e.dead),p=b.player,
      g=b.enemies.find(e=>e.definitionId==='bellpilgrim'&&!e.dead);
    const a=f?.action;
    const z=b.zones.find(v=>v.owner===f?.uid&&v.kind==='tell-slam'&&v.radius===radius&&a?.id===move);
    if(!locked&&z&&z.delay>.45&&g){
      const distance=Math.hypot(g.x-z.x,(g.y-z.y)*1.65);
      if((which==='market-mid'&&distance<=radius-2&&z.y>391&&z.y<492)||
         (which==='market-rear'&&distance<=radius+5&&z.y<382)||
         (['market-open','market-edge'].includes(which)&&distance>radius+35&&z.y>483)||
         which==='market-clear')locked=z.id;
    }else if(!locked&&z&&z.delay>.45&&which==='herl-slam')locked=z.id;
    const meta=(label,zone)=>({t:b.time,room:s.campaign.run.room,width:b.width,zone,
      player:p,guard:g,foe:f,boardDistance:g&&zone?Math.hypot(g.x-zone.x,(g.y-zone.y)*1.65):null,
      strike:D.events().find(e=>zone&&e.moveId===move&&e.phase==='strike'&&Math.abs(e.time-b.time)<.14),
      settings:s.campaign.settings,art:D.art(),renderer:D.renderer(),label});
    const snap=(label)=>{records.set(label,{meta:meta(label,z),canvas:grab()});};
    if(z?.id===locked&&locked!==undefined){
      if(!records.has('early')){
        if(previous)records.set('before',previous);
        snap('early');
      }
      if(z.delay<=.15&&z.delay>=.07&&!z.active&&!records.has('late'))snap('late');
      // The field countdown can switch active one fixed step before the Foes
      // simulation releases the actual hit. Observe the real strike, not that preview.
      if(z.active&&a?.phase==='active'&&D.events().some(e=>
        e.moveId===move&&e.phase==='strike'&&e.actorId===f.uid&&Math.abs(e.time-b.time)<.052))snap('impact');
    }else if(!locked&&(!previous||b.time-previous.meta.t>=.09)){
      // Sparse no-warning reference; kept only around the exact first authored mark.
      previous={meta:meta('before',null),canvas:grab(previous?.canvas)};
    }
    requestAnimationFrame(loop);
  };
  Object.defineProperty(window,'__SCENE_WARNING_PROBE__',{configurable:true,value:{
    keys:()=>[...records.keys()],
    stamp:()=>records.get('early')?.meta.zone??null,
    get:key=>{const v=records.get(key);return v?{...v.meta,png:v.canvas.toDataURL('image/png').split(',')[1]}:null;},
    stop:()=>{stopped=true;},
  }});
  requestAnimationFrame(loop);
}"""

def sha(b):return hashlib.sha256(b).hexdigest()
def write(path,value):path.write_text(json.dumps(value,ensure_ascii=False,indent=2))
def wait(page,cb,args=None,timeout=20000):page.wait_for_function(cb,arg=args,timeout=timeout,polling='raf')
def state(page):
    return page.evaluate("""()=>{
      const d=window.__ASHEN__,s=d.snapshot(),b=s.combat,a=v=>v&&({d:v.definitionId,id:v.uid,x:v.x,y:v.y,z:v.z,
        hp:v.hp,maxHp:v.maxHp,dir:v.dir,flasks:v.flasks,stamina:v.stamina,mana:v.mana,cd:v.cooldowns,
        act:v.action?.id,ph:v.action?.phase,elapsed:v.action?.elapsed,start:v.action?.startup});
      return {room:s.campaign.run?.room,scene:s.scene,screen:s.screen,w:b?.width,t:b?.time,p:a(b?.player),
        enemies:b?.enemies.filter(e=>!e.dead).map(a)??[],inter:s.interaction,classId:s.campaign.classId,
        load:s.campaign.books[s.campaign.classId].equipped,settings:s.campaign.settings,events:d.events().slice(-80)};}""")
def disable_friend_fx(page):
    page.keyboard.press('Escape')
    page.get_by_label('友方技能特效',exact=True).uncheck()
    page.get_by_label('减轻镜头震动',exact=True).check()
    page.get_by_label('减轻闪光',exact=True).check()
    page.keyboard.press('Escape')
def enter(page,ctl,kind):
    if kind.startswith('market'):
        wait(page,"window.__ASHEN__.snapshot().scene==='Town' && window.__ASHEN__.snapshot().combat && window.__ASHEN__.snapshot().campaign.town==='greyharbor'")
        page.keyboard.press('KeyG');page.locator('[data-accept=q2]').click()
        page.keyboard.press('Escape');page.keyboard.press('Tab')
        page.locator('[data-dungeon=belltower]').click();page.click('#enterDungeon')
        wait(page,"window.__ASHEN__.snapshot().campaign.run?.room==='market' && window.__ASHEN__.snapshot().combat")
        disable_friend_fx(page)
    else:
        wait(page,"window.__ASHEN__.snapshot().campaign.run?.room==='kiln' && window.__ASHEN__.snapshot().combat")
        disable_friend_fx(page)
        end=time.monotonic()+75
        while time.monotonic()<end:
            s=state(page);p=s.get('p')
            if not p:page.wait_for_timeout(48);continue
            if s['room']=='chief':ctl.hold(());return
            assert s['room']=='kiln' and p['hp']>0,s
            ctl.t=s['t'];ctl.room=s['room']
            if s['enemies']:
                ctl.attack(s,p,min(s['enemies'],key=lambda e:abs(e['x']-p['x'])+1.8*abs(e['y']-p['y'])))
            else:
                ctl.hold(ctl.walk(p,s['w']-103,381,8,8));i=s['inter']
                if i and i['kind']=='door' and i['id']=='chief' and i['open']:ctl.tap('KeyG')
            page.wait_for_timeout(45)
        raise RuntimeError('Natural kiln→chief entry timed out')

def foot_d(p,z):
    return math.hypot(p['x']-z['x'],1.65*(p['y']-z['y']))

def edge_step(page,ctl,z,kind,edge_target):
    """Step in production with short, measured key taps; never write player or clock."""
    ctl.hold(())
    s=state(page);p=s['p'];want=edge_target if kind=='market-edge' else 111
    alongX=kind=='market-clear' or abs((p['y']-z['y'])*1.65)<=66
    dx=p['x']-z['x'];dy=p['y']-z['y']
    side=(1 if dx>=0 else -1) if alongX else (1 if z['y']<448 else -1)
    vector=('KeyD','KeyA') if alongX else ('KeyS','KeyW')
    data=[];deadline=s['t']+max(.33,min(.73,z['delay']-.26))
    for attempt in range(7):
        p=s['p'];dist=foot_d(p,z);data.append([s['t'],p['x'],p['y'],p['z'],dist])
        if (87<=dist<=93.8 if kind=='market-edge' else 99<=dist) or s['t']>deadline:return data
        key=vector[0 if ((dist<want)==(side>0)) else 1]
        # Keyup is sent by Chromium automatically at this duration: large stalls
        # do not leave the key held while the Python driver waits for a response.
        held_ms=max(8,min(50,round(abs(dist-want)*1.25)))
        page.keyboard.press(key,delay=held_ms)
        ctl.keys.append([ctl.room,round(s['t'],3),'step-tap',key,held_ms])
        wait(page,"t=>window.__ASHEN__.snapshot().combat.time>t",s['t']+.007,timeout=700)
        s=state(page)
    return data

def gather(page,ctl,case,out,edge_target):
    room,foe,move,radius,back=LAYERS[case]
    wait(page,"r=>{const s=window.__ASHEN__.snapshot();return s.scene==='Dungeon'&&s.combat&&s.campaign.run?.room===r&&!s.training}",room)
    page.evaluate(PROBE,dict(room=room,foe=foe,move=move,radius=radius,which=case,maxMs=48500))
    deadline=time.monotonic()+46
    events={};initial=state(page);edgeObserved=[];s={}
    while time.monotonic()<deadline:
        s=state(page);p=s.get('p');ctl.t=s.get('t') or 0;ctl.room=room
        if not p:page.wait_for_timeout(35);continue
        assert p['hp']>0,(case,p,events)
        e=next((x for x in s['enemies'] if x['d']==foe),None);g=next((x for x in s['enemies'] if x['d']=='bellpilgrim'),None)
        for ev in s['events']:
            if ev.get('moveId')==move or ev.get('targetId')=='player':
                events[ev['id']]=ev
        keys,mark=page.evaluate("()=>[window.__SCENE_WARNING_PROBE__.keys(),window.__SCENE_WARNING_PROBE__.stamp()]")
        if 'impact' in keys:
            ctl.hold(());
            # Require the ordinary Foes strike in the combat event log.
            wait(page,"move=>window.__ASHEN__.events().some(e=>e.moveId===move&&e.phase==='strike')",move,timeout=900)
            s=state(page)
            for ev in s['events']:
                if ev.get('moveId')==move or ev.get('targetId')=='player':events[ev['id']]=ev
            break
        if mark:
            if case=='market-edge' and not edgeObserved:
                edgeObserved=edge_step(page,ctl,mark,case,edge_target)
            elif case=='market-clear' and foot_d(p,mark)<111:
                ctl.hold(('KeyD' if mark['x']<640 else 'KeyA',))
            else:ctl.hold(()) # Preserve the chosen foot after the live onset.
        elif case=='market-mid' and g:
            ctl.hold(ctl.walk(p,g['x']-70,g['y'],11,8));ctl.heal(p)
        elif case=='market-rear' and g:
            ctl.hold(ctl.walk(p,g['x']-70,min(350,max(339,g['y']-10)),11,8));ctl.heal(p)
        elif case in ('market-open','market-edge','market-clear'):
            ctl.hold(ctl.walk(p,650,back,12,8));ctl.heal(p)
        elif case=='herl-slam' and e:
            # The natural distant targeted move uses radius 85 vs market 86.
            # Stay safely at medium-far spacing long enough to provoke it; no combat hooks.
            tx=max(170,min(520,e['x']-415));ctl.hold(ctl.walk(p,tx,453,24,11))
            if not ctl.heal(p) and e.get('ph')=='startup' and e.get('act') not in (move,'rootwarden-rite'):
                rem=(e.get('start') or .9)-(e.get('elapsed') or 0)
                if .02<rem<.115:ctl.tap('KeyK',.65)
        page.wait_for_timeout(12 if case in ('market-edge','market-clear') and mark else 32)
    ctl.hold(())
    page.evaluate('window.__SCENE_WARNING_PROBE__.stop()')
    data={name:page.evaluate("k=>window.__SCENE_WARNING_PROBE__.get(k)",name) for name in page.evaluate('window.__SCENE_WARNING_PROBE__.keys()')}
    for name,info in data.items():
        file=out/f'{case}-{name}.png';file.write_bytes(base64.b64decode(info.pop('png')));info['sha256']=sha(file.read_bytes())
    run={'case':case,'frames':data,'actualEvents':list(events.values()),'keys':ctl.keys,'initial':initial,'edgeMoves':edgeObserved,'end':s}
    write(out/f'{case}-raw.json',run)
    if not {'early','late','impact'}.issubset(data):raise RuntimeError(f'{case}: missing {set(("early","late","impact"))-set(data)} in 46 s')
    return run

def media(a,key,frame,assets,manifest):
    row=manifest.get(key)
    if not row:return None
    p=assets.parent/row['path']
    img=Image.open(p).convert('RGBA')
    if 'frameWidth' in row:
        w,h=row['frameWidth'],row['frameHeight'];col=img.width//w
        on=int(frame)
        x=(on%col)*w;y=(on//col)*h
        img=img.crop((x,y,x+w,y+h))
    return np.asarray(img.getchannel('A'))

def available_sprite_masks(f,assets,manifest):
    res={}
    for v in f['art']:
        g=v['sprite']
        if not g or not g['visible']:continue
        try:m=media(v,g['texture'],g['frame'],assets,manifest)
        except (ValueError,TypeError,FileNotFoundError):m=None
        if m is not None:res[v['uid']]=(g,m)
    return res

def draw_readability(pixels,art,f,cam,disk,base_pixels=None,padding=0):
    z=f['zone'];r=z['radius']+padding;h=r/1.65;cx=z['x']-cam;cy=z['y'];rows=[]
    def uv(x,y):
        return pixels[int(round(y)),int(round(x))]
    for a in np.linspace(0,2*math.pi,192,endpoint=False):
        ax,bx=math.cos(a),math.sin(a);x=cx+r*ax;y=cy+h*bx
        if not (11<x<1269 and 14<y<705):continue
        n=math.hypot(ax/r,bx/h);nx,ny=(ax/r/n,bx/h/n)
        side=np.median([uv(x+q*nx,y+q*ny) for q in (-8,-7,7,8)],axis=0)
        inky=max([uv(x+q*nx,y+q*ny) for q in (-2,-1,0,1,2)],key=lambda c:c[0]-c[2])
        ink=inky-side
        covered=[]
        for uid,(s,b) in art.items():
            yy=(y-s['y'])/s['scaleY']+s['originY']*b.shape[0]
            xx=(x+cam-s['x'])/s['scaleX']+s['originX']*b.shape[1]
            if s['flipX']:xx=b.shape[1]-1-xx
            if 0<=yy<b.shape[0] and 0<=xx<b.shape[1] and b[int(yy),int(xx)]>155:covered.append(uid)
        warm=float(ink[0]-ink[2]);norm=float(np.linalg.norm(ink))
        row={'x':round(x,2),'y':round(y,2),'playable':332<=y<=566,'sprites':covered,
             'board':bool(f.get('guard') and f['guard']['uid'] in covered),'warmEdge':round(warm,2),
             'rgbEdge':round(norm,2),'strong':warm>=30 and norm>=28}
        if base_pixels is not None and not covered:
            target=base_pixels[int(round(y)),int(round(x))]
            row['baselineFloorWarmth']=round(float(target[0]-target[2]),2)
        rows.append(row)
    def stats(a):
        return {'count':len(a),'strong':sum(v['strong'] for v in a),
                'strongFraction':round(sum(v['strong'] for v in a)/len(a),4) if a else None,
                'medianWarm':round(float(np.median([v['warmEdge'] for v in a])),2) if a else None,
                'lowDecileWarm':round(float(np.quantile([v['warmEdge'] for v in a],.1)),2) if a else None}
    return {'all':stats(rows),'playable':stats([v for v in rows if v['playable']]),
            'walkableGround':stats([v for v in rows if v['playable'] and not v['sprites']]),
            'sprites':stats([v for v in rows if v['sprites']]),'onBoard':stats([v for v in rows if v['board']]),
            'outsideWalkable':stats([v for v in rows if not v['playable']]),'samples':rows}

def camera_offset(img,assets,f):
    if f['width']<=1280:return 0
    # The old ashwood sky moves 130 px for a 140 px stage scroll. Fit the actual
    # no-character wall/sky strip independently of actor position or elapsed time.
    ref=Image.open(assets/'bg-ashwood-hd.webp').convert('RGB').resize((1410,755),Image.Resampling.BILINEAR)
    x,y,w,h=290,15,720,100
    real=np.asarray(img.crop((x,y,x+w,y+h)).resize((160,24)),dtype=float)
    err=[np.mean(np.abs(real-np.asarray(ref.crop((x+dx,y+218,x+w+dx,y+h+218)).resize((160,24)),dtype=float))) for dx in range(131)]
    return min(range(len(err)),key=err.__getitem__)*(f['width']-1280)/130

def score(case,run,out,assets,manifest,padding):
    phases=run['frames'];png=Image.open(out/f'{case}-before.png').convert('RGB') if 'before' in phases else None
    n=np.asarray(png,dtype=float) if png else None
    result={}
    if png:
        # A fixed 9×6 bare-paving texture panel excludes the actors and world-door sites.
        box=png.crop((344,507,1010,555)).convert('L')
        y=np.asarray(box,dtype=float)
        result['backgroundLocalVariation']=float(np.mean(np.abs(y-np.asarray(box.filter(ImageFilter.GaussianBlur(2)),dtype=float))))
    for key in ('early','late','impact'):
        f=phases[key];p=Image.open(out/f'{case}-{key}.png').convert('RGB');cam=camera_offset(p,assets,f)
        model=available_sprite_masks(f,assets,manifest)
        pixels=np.asarray(p,dtype=float)
        data=draw_readability(pixels,model,f,cam,key,n,padding)
        historical=draw_readability(pixels,model,f,cam,key,n) if padding else data
        result[key]={k:v for k,v in data.items() if k!='samples'}
        result[key]['oldRimComparison']=historical['walkableGround']
        result[key]['testedAxes']=[f['zone']['radius']+padding,(f['zone']['radius']+padding)/1.65]
        result[key].update({'center':[f['zone']['x'],f['zone']['y']],'delay':f['zone']['delay'],
            'radius':f['zone']['radius'],'cam':round(cam,2),'boardDistance':f['boardDistance'],
            'playerFoot':[f['player']['x'],f['player']['y'],f['player']['z']]})
        canvas=p.copy();ink=ImageDraw.Draw(canvas)
        for row in data['samples']:
            x,y=row['x'],row['y'];flag=row['strong']
            col='#9aefad' if flag else '#f951bd'
            if row['board']:col='#e1fba3' if flag else '#ffef58'
            ink.ellipse((x-1,y-1,x+1,y+1),fill=col)
        canvas.save(out/f'{case}-{key}-sampled.webp',quality=85)
        write(out/f'{case}-{key}-pixels.json',data)
    result['actualHits']=[x for x in run['actualEvents'] if x.get('type')=='hit' and x.get('moveId')==LAYERS[case][2]]
    result['boardOpenings']=[x for x in run['actualEvents'] if x.get('phase')=='shield-open']
    impact=phases['impact'];z=impact['zone']
    result['strikeConfirmed']=impact['strike']
    result['hitAtObservedPulse']=[{**h,'distanceFromPaintedCenter':math.hypot(h['targetX']-z['x'],(h['targetY']-z['y'])*1.65),
        'displayRadius':z['radius']+padding,'normalBodyPadding':8} for h in result['actualHits'] if
        h.get('targetId')=='player' and abs(h['time']-impact['t'])<.10 and h.get('targetX') is not None]
    if case=='market-edge':
        result['physicalRingBeyondPainted']=[h for h in result['hitAtObservedPulse'] if z['radius']+padding+.5<h['distanceFromPaintedCenter']<=z['radius']+8+.2]
        result['historicalVisualGapContact']=[h for h in result['hitAtObservedPulse'] if z['radius']+.5<h['distanceFromPaintedCenter']<=z['radius']+8+.2]
    if padding:
        info=result['impact'];border=info['walkableGround'];old=info['oldRimComparison']
        assert border['strongFraction']>=.94 and old['strongFraction']<.19,(info,case)
        if case=='market-edge':assert result['historicalVisualGapContact'] and not result['physicalRingBeyondPainted'],result
        if case=='market-clear':assert foot_d(impact['player'],z)>z['radius']+padding and not result['hitAtObservedPulse'],result
    return result

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--build',type=Path,required=True);ap.add_argument('--assets',type=Path,required=True)
    ap.add_argument('--greyharbor',type=Path,required=True);ap.add_argument('--kiln',type=Path,required=True)
    ap.add_argument('--out',type=Path,required=True);ap.add_argument('--chromium',required=True)
    ap.add_argument('--cases',nargs='+',choices=LAYERS,default=[c for c in LAYERS if c not in ('market-edge','market-clear')])
    ap.add_argument('--edge-target',type=float,default=90,help='Desired lateral distance from actual circle center, normal keyboard motion only')
    ap.add_argument('--paint-padding',type=int,choices=[0,8],default=0,help='Actively measure both the padded ground boundary and historical rim')
    a=ap.parse_args(); assert 87<=a.edge_target<94
    a.out.mkdir(parents=True,exist_ok=True);a.assets=a.assets.resolve()
    report={'bundles':{p.name:sha(p.read_bytes()) for p in (a.build/'app').glob('*.js')},'findings':{},'faults':{}}
    manifest={e['key']:e for e in json.loads((a.assets/'manifest-v2.json').read_bytes())['files']}
    listener,origin=serve(a.build.resolve(),a.assets)
    try:
        with sync_playwright() as pw:
            b=pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader'])
            for case in a.cases:
                raw=(a.greyharbor if case.startswith('market') else a.kiln).read_text();expected=sha(raw.encode())
                state0={'cookies':[],'origins':[{'origin':origin,'localStorage':[{'name':'ashen_oath_v2','value':raw}]}]}
                with b.new_context(viewport={'width':1280,'height':720},storage_state=state0) as ctx:
                    p=ctx.new_page();errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
                    p.on('response',lambda r:errors.append(f'{r.status} {r.url}') if r.status>=400 else None)
                    ctl=Controller(p)
                    try:
                        p.goto(origin+'/');assert sha(p.evaluate("localStorage.getItem('ashen_oath_v2')").encode())==expected
                        p.click('#continueGame');enter(p,ctl,case)
                        run=gather(p,ctl,case,a.out,a.edge_target);data=score(case,run,a.out,a.assets,manifest,a.paint_padding)
                        data['startingSaveSHA256']=expected;data['browserErrors']=errors
                        assert not errors,errors
                        report['findings'][case]=data
                        print(case,{k:v['walkableGround'] for k,v in data.items() if k in ('early','late','impact')},flush=True)
                    except Exception as exc:
                        report['faults'][case]=str(exc);print(case,str(exc),flush=True)
                write(a.out/'same-build-warning-report.json',report)
            b.close()
    finally:listener.shutdown()
    if report['faults']:raise SystemExit(1)

if __name__=='__main__':main()
