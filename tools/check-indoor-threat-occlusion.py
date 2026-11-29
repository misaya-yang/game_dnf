#!/usr/bin/env python3
"""Do authored clutter, a real fighter pose and a live warning overlap enough to alter readability?

An audit of two optional rooms on one exact production build. It uses real keyboard
movement from earned saves, read-only game geometry and true decoded asset alpha.
No game state writes except normal title/keyboard/menu input.
"""
import argparse,base64,hashlib,json,math,runpy,time
from pathlib import Path
from functools import lru_cache

import numpy as np
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
HELP=runpy.run_path(str(ROOT/'tools/check-market-warning-readability.py'))
serve,Controller,wait,state= [HELP[k] for k in ('serve','Controller','wait','state')]
disable_friend_fx=HELP['disable_friend_fx'];masks=HELP['available_sprite_masks']
ROOMS={
 'hollow':{'campaign':'rootcourt','x':815,'y':459,'marks':['cage','captive'],
      'objects':[('cage','prop:cage',85),('captive','npc:wanderer',119)]},
 'vestry':{'campaign':'belltower','x':890,'y':466,'marks':['lead-desk'],
      'objects':[('lead-desk','prop:lead-seal-desk',85)]},
}
# A case needs substantial actor obstruction AND materially missing warning
# outline in the same local covered area. Other angular positions on that same
# warning are the control (not a different attack colour/alpha).
CUTS={'body':.28,'feet':.55,'weapon':.40,'minEdgeSamples':14,'edgeRecallDrop':.30,'minControlEdgeRecall':.75}
PROBE="""({room,site}) => {
  const d=window.__ASHEN__,data=[];let stopped=false,last=-10,wall=performance.now()+67000;
  const poll=()=>{
    if(stopped||performance.now()>wall||data.length>=25)return;
    const current=d.snapshot(),b=current.combat;
    if(current.campaign.run?.room===room&&b&&b.time-last>.20){
      const live=[b.player,...b.enemies.filter(v=>!v.dead)].filter(v=>
        Math.abs(v.x-site.x)<163&&v.y>site.y-118&&v.y<site.y+72);
      const relevant=b.zones.filter(v=>v.team==='enemy'&&v.delay<=1.30&&!v.safe&&
        (v.kind==='tell-charge'||v.kind==='tell-bolt'||v.kind==='tell-melee'||v.kind==='tell-combo'||
         v.kind==='tell-slam'||v.kind==='tell-beam'||v.kind==='ritual-circle'));
      if(live.length&&relevant.length){
        const canvas=document.querySelector('#phaser-game canvas'),f=document.createElement('canvas');
        f.width=canvas.width;f.height=canvas.height;f.getContext('2d').drawImage(canvas,0,0);
        const players=[b.player,...b.enemies].filter(a=>!a.dead).map(a=>({
          x:a.x,y:a.y,z:a.z,uid:a.uid,id:a.definitionId,hp:a.hp,pose:a.pose,phase:a.action?.phase,move:a.action?.id,flash:a.hitFlash
        }));
        data.push({f,t:b.time,players,art:d.art(),zones:relevant,settings:current.campaign.settings});
        last=b.time;
      }
    }
    requestAnimationFrame(poll);
  };
  Object.defineProperty(window,'__INDOOR_VIEW_AUDIT__',{configurable:true,value:{
    stop:()=>{stopped=true;},length:()=>data.length,
    next:i=>{const {f,...v}=data[i];return {...v,png:f.toDataURL('image/png').split(',')[1]};}
  }});
  requestAnimationFrame(poll);
}"""
def write(file,value):file.write_text(json.dumps(value,indent=2,ensure_ascii=False))
def sha(blob):return hashlib.sha256(blob).hexdigest()
def boot(page,room,ctl):
    if room=='hollow':
        wait(page,"window.__ASHEN__?.snapshot().campaign?.run?.room==='hollow' && window.__ASHEN__.snapshot().combat")
        disable_friend_fx(page);return
    wait(page,"window.__ASHEN__.snapshot().scene==='Town' && window.__ASHEN__.snapshot().combat && window.__ASHEN__.snapshot().campaign.town==='greyharbor'")
    page.keyboard.press('KeyG');page.locator('[data-accept=q2]').click();page.keyboard.press('Escape')
    page.keyboard.press('Tab');page.locator('[data-dungeon=belltower]').click();page.click('#enterDungeon')
    wait(page,"window.__ASHEN__.snapshot().campaign.run?.room==='market' && window.__ASHEN__.snapshot().combat")
    disable_friend_fx(page)
    # Transit only. No frame or scene decision for the already-audited market.
    t0=time.monotonic();ctl.room='market'
    while time.monotonic()-t0<64:
        s=state(page);p=s.get('p')
        if s['room']=='vestry':
            ctl.hold(());return
        if not p or s['screen']!='play':page.wait_for_timeout(60);continue
        assert p['hp']>0,s
        ctl.t=s['t']
        if s['enemies']:
            ctl.attack(s,p,min(s['enemies'],key=lambda e:abs(e['x']-p['x'])+1.8*abs(e['y']-p['y'])))
        else:
            ctl.hold(ctl.walk(p,s['w']-103,519,8,8));i=s['inter']
            if i and i['kind']=='door' and i['id']=='vestry' and i['open']:ctl.tap('KeyG')
        page.wait_for_timeout(55)
    raise RuntimeError('No natural vestry entry')

def screenshot(page,path):
    blob=page.evaluate("""()=>new Promise(done=>requestAnimationFrame(()=>{
      const raw=document.querySelector('#phaser-game canvas'),f=document.createElement('canvas');
      f.width=raw.width;f.height=raw.height;f.getContext('2d').drawImage(raw,0,0);
      done(f.toDataURL('image/png').split(',')[1]);
    }))""")
    b=base64.b64decode(blob);path.write_bytes(b);return sha(b)

def try_object(page,ctl,room,site,out):
    """Do not exit at the screenshot. Clear actual enemies and press normal G."""
    event='seventh_lamp_rescue' if room=='hollow' else 'bell_roll_note';deadline=time.monotonic()+68
    arm=None
    try:
        while time.monotonic()<deadline:
            s=state(page);p=s.get('p');ctl.t=s.get('t') or 0;ctl.room=s.get('room')
            if not p:page.wait_for_timeout(54);continue
            assert p['hp']>0,(room,s)
            if s['enemies']:
                ctl.attack(s,p,min(s['enemies'],key=lambda e:abs(e['x']-p['x'])+1.8*abs(e['y']-p['y'])))
            else:
                nearest=s['inter']
                want=ctl.walk(p,site['x'],site['y']+29,10,8);ctl.hold(want)
                if nearest and nearest.get('id')==event:
                    ctl.hold(())
                    arm={'mark':nearest,'foot':[p['x'],p['y'],p['z']],
                         'before':screenshot(page,out/f'{room}-interaction-before.png')}
                    page.keyboard.press('KeyG')
                    wait(page,"p=>!!window.__ASHEN__.snapshot().campaign.run?.events[p]",event,timeout=4500)
                    arm['after']=screenshot(page,out/f'{room}-interaction-after.png')
                    arm['accepted'] = page.evaluate("p=>!!window.__ASHEN__.snapshot().campaign.run.events[p]",event)
                    arm['proof']=page.evaluate("!!window.__ASHEN__.snapshot().campaign.claims['proof:belltower:original']") if room=='vestry' else None
                    return arm
            page.wait_for_timeout(50)
        raise RuntimeError(room+' clear / real object interact timed out: '+str(state(page).get('p')))
    finally:ctl.hold(())

def collect(page,ctl,room,site,out):
    wait(page,"r=>{const s=window.__ASHEN__.snapshot();return s.scene==='Dungeon'&&s.combat&&s.campaign.run?.room===r&&!s.training;}",room)
    screenshot(page,out/f'{room}-foreground-reference.png')
    page.evaluate(PROBE,{'room':room,'site':site})
    ctl.room=room;started=time.monotonic();log=[];eventLog={};end=None
    # First go behind the needed prop, then cross to its front and back.
    while time.monotonic()-started<52:
        s=state(page);p=s.get('p');end=s
        if not p:page.wait_for_timeout(52);continue
        ctl.t=s['t'];siteX,siteY=site['x'],site['y']
        for e in s['events']:eventLog[(e['id'],e['time'])]=e
        if p['hp']<=0:break
        phase=min(3,max(0,int((s['t']-2.45)//4.35)))
        tx=siteX+(-21,20,15,-18)[phase];ty=siteY+(-31,-57,+34,-24)[phase]
        if not log or s['t']-log[-1][0]>.27:log.append([s['t'],p['x'],p['y'],p['z'],p['hp'],phase])
        want=ctl.walk(p,tx,ty,8,7);ctl.hold(want)
        if p['hp']<p['maxHp']*.67:
            # Real flask use, not invulnerability or artificial time.
            if p['flasks']:ctl.tap('KeyH',.75,'heal')
            elif p['hp']<p['maxHp']*.25 and not want and s['enemies']:ctl.tap('KeyK',.82,'recover')
        if s['t']>=18.6 or (s['t']>=10.2 and page.evaluate('window.__INDOOR_VIEW_AUDIT__.length()')>=23):break
        page.wait_for_timeout(45)
    ctl.hold(());page.evaluate('window.__INDOOR_VIEW_AUDIT__.stop()')
    snaps=[]
    n=page.evaluate('window.__INDOOR_VIEW_AUDIT__.length()')
    for i in range(n):
        v=page.evaluate("i=>window.__INDOOR_VIEW_AUDIT__.next(i)",i)
        file=out/f'{room}-frame-{i:02d}.png'
        raw=base64.b64decode(v.pop('png'));file.write_bytes(raw)
        snaps.append({**v,'frame':file.name,'sha256':sha(raw)})
    ret={'room':room,'snapshots':snaps,'keys':ctl.keys,'trace':log,'endHealth':(end.get('p') or {}).get('hp'),
         'events':list(eventLog.values())}
    write(out/f'{room}-raw.json',ret)
    assert n>=4,(room,n,log[-4:])
    return ret

def project(asset,px,py,height):
    im=Image.open(asset).convert('RGBA');w=round(height*im.width/im.height)
    canvas=Image.new('RGBA',(1280,720));canvas.paste(im.resize((w,height),Image.Resampling.LANCZOS),
        (round(px-w/2),round(py-height)))
    return np.asarray(canvas)
def collar(f,art):
    res={}
    for uid,(pose,alpha) in art.items():
        scaleX=pose['scaleX'];scaleY=pose['scaleY'];H,W=alpha.shape
        if not scaleX or not scaleY:continue
        A=Image.fromarray(alpha)
        if pose['flipX']:A=A.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        ww=max(1,round(W*abs(scaleX)));hh=max(1,round(H*abs(scaleY)))
        canvas=Image.new('L',(1280,720));ox=round(pose['x']-pose['originX']*ww);oy=round(pose['y']-pose['originY']*hh)
        canvas.paste(A.resize((ww,hh),Image.Resampling.BILINEAR),(ox,oy))
        res[uid]=np.asarray(canvas)>155
    return res
def keeper(m,x,y):
    i,j=int(round(x)),int(round(y))
    return 0<=i<m.shape[1] and 0<=j<m.shape[0] and m[j,i]
def path(a,b,N=40):
    x=b[0]-a[0];y=b[1]-a[1];L=math.hypot(x,y) or 1
    return [(a[0]+x*t,a[1]+y*t,-y/L,x/L) for t in np.linspace(.10,.90,N)]
def shape(z):
    kind=z['kind'];x=z['x'];y=z['y'];sg=z['dir']
    if kind in ('tell-bolt','tell-charge','tell-melee','tell-combo','tell-beam'):
        if kind in ('tell-bolt','tell-charge'):
            sx=x;ex=z.get('targetX') if z.get('targetX') is not None else x+sg*z['width']
            ey=z['targetY'] if z.get('targetY') is not None else y
            half=10 if kind=='tell-bolt' else max(6,z['depth'])
        else:
            beam=kind=='tell-beam';sx=x-sg*(14 if beam else 28);ex=x+sg*(z['width']+(0 if beam else 17))
            ey=y;half=max(3,z['depth']*(.52 if beam else 1))*1.45
        dx=ex-sx;dy=(ey-y)*1.45;L=math.hypot(dx,dy) or 1;nx=-dy/L*half;ny=dx/L*half/1.45
        return path((sx+nx,y+ny),(ex+nx,ey+ny),120)+path((sx-nx,y-ny),(ex-nx,ey-ny),120)
    r=z['radius']+8 if kind=='tell-slam' else z['radius'];h=r/1.65 if kind=='tell-slam' else z['depth']
    if min(r,h)<=0:return []
    t=[]
    for a in np.linspace(0,2*math.pi,180,endpoint=False):
        c=math.cos(a);s=math.sin(a);L=math.hypot(c/r,s/h)
        t.append((x+r*c,y+h*s,c/r/L,s/h/L))
    return t
def occupation(f,asymmetric,alpha,site):
    geos={obj['uid']:obj['geometry'] for obj in f['art']};figures=[]
    visible=(alpha>172)
    for a in f['players']:
        uid=a['uid'];img=asymmetric.get(uid)
        if img is None or img.sum()==0:continue
        art=a['y']<=site['y'] # an asset cannot cover an actor drawn in front
        body=float((visible&img).sum()/img.sum()) if art else 0.
        X=int(round(a['x']));Y=int(round(a['y']-a['z']))
        foot=float(visible[max(0,Y-3):min(720,Y+4),max(0,X-7):min(1280,X+8)].mean()) if art else 0.
        G=geos[uid];u=G['hand'];v=G['tip']
        weapon=float(np.mean([keeper(visible,x,y) for x,y,*_ in path((u['x'],u['y']),(v['x'],v['y']),25)])) if art else 0.
        figures.append(dict(uid=uid,id=a['id'],body=round(body,4),feet=round(foot,4),weapon=round(weapon,4),ground=[a['x'],a['y'],a['z']],
                           rear=art,phase=a['phase'],move=a['move']))
    return figures
def readability(frame,pixels,assets,manifest,site,props):
    aper=collar(frame,masks(frame,assets,manifest));lit=props[:,:,3]>172
    people=occupation(frame,aper,props[:,:,3],site)
    danger=[]
    def color(i,j):
        return pixels[int(round(j)),int(round(i)),:3]
    for z in frame['zones']:
        both=[]
        for x,y,nx,ny in shape(z):
            if not(12<x<1268 and 332<=y<=566):continue
            bg=np.median([color(x+i*nx,y+i*ny) for i in (-8,-7,7,8)],axis=0)
            stroke=max([color(x+i*nx,y+i*ny) for i in (-2,-1,0,1,2)],key=lambda c:c[0]-c[2])
            gap=stroke-bg;warm=float(gap[0]-gap[2]);rel=bool(warm>=30 and np.linalg.norm(gap)>=28)
            covered=bool(keeper(lit,x,y))
            both.append({'x':round(x,2),'y':round(y,2),'ink':round(warm,2),'strong':rel,'prop':covered})
        if not both:continue
        fore=[v['strong'] for v in both if v['prop']];other=[v['strong'] for v in both if not v['prop']]
        n=len(fore);k=len(other)
        danger.append({'id':z['id'],'owner':z['owner'],'kind':z['kind'],'delay':z['delay'],
           'active':bool(z['active']),'onProp':n,'offProp':k,'onRatio':float(np.mean(fore)) if n else None,
           'offRatio':float(np.mean(other)) if k else None,'points':both})
    return people,danger
@lru_cache(maxsize=150)
def decoded_actor(source,tileW,tileH,idx):
    image=Image.open(source).convert('RGBA')
    if tileW:
        wide=image.width//tileW;x=idx%wide*tileW;y=idx//wide*tileH
        image=image.crop((x,y,x+tileW,y+tileH))
    return image

def actor_rgba(sprite,assets,manifest):
    row=manifest.get(sprite['texture'])
    if not row:return None
    tileW=row.get('frameWidth',0);tileH=row.get('frameHeight',0)
    im=decoded_actor(assets.parent/row['path'],tileW,tileH,int(sprite['frame']) if tileW else 0)
    if sprite['flipX']:im=im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    w=round(im.width*sprite['scaleX']);h=round(im.height*sprite['scaleY'])
    x=round(sprite['x']-sprite['originX']*w);y=round(sprite['y']-sprite['originY']*h)
    pic=Image.new('RGBA',(1280,720));pic.paste(im.resize((w,h),Image.Resampling.BILINEAR),(x,y))
    return np.asarray(pic,dtype=float)

def opacity_evidence(snapshot,image,clean,site,individual,assets,manifest):
    hero=next((q for q in snapshot['players'] if q['uid']=='player'),None)
    render=next((q['sprite'] for q in snapshot['art'] if q['uid']=='player' and q['sprite']),None)
    if hero is None or render is None:return []
    actor=actor_rgba(render,assets,manifest);live=np.asarray(image,dtype=float);asset_masks={n:a[:,:,3] for n,a in individual.items()}
    if actor is None:return []
    foeMask=np.zeros((720,1280),dtype=bool)
    for x in snapshot['art']:
        if x['uid']!='player' and x['sprite'] and x['sprite']['visible']:
            px=actor_rgba(x['sprite'],assets,manifest)
            if px is not None:foeMask|=px[:,:,3]>50
    # Measure only single layer interiors (cage and captive never get conflated).
    # Regress observed color against exact hero source and in-game fully opaque
    # reference colors, with a residual gate to exclude orange strokes and labels.
    r=[]
    A=actor[:,:,:3];P=clean;aMask=actor[:,:,3]
    for name,mask in asset_masks.items():
        single=(mask>233)&~foeMask
        for other,otherM in asset_masks.items():
            if name!=other:single&=otherM<23
        if hero['y']<site['y']-.5 and not (hero.get('flash') or 0):
            ok=single&(aMask>214)
            S=A[ok];F=P[ok];W=live[ok];V=(F-S)
            det=(V*V).sum(axis=1)
            with np.errstate(divide='ignore',invalid='ignore'):
                coef=((W-S)*V).sum(axis=1)/np.maximum(det,1)
            err=np.mean(np.abs(S+coef[:,None]*V-W),axis=1)
            keep=(det>680)&(err<14)&(coef>-.12)&(coef<1.16)
            if keep.sum()>=18:
                coef=coef[keep]
                r.append({'asset':name,'role':'behind-overlap','samples':int(len(coef)),
                         'medianOpacity':round(float(np.median(coef)),3),'q20':round(float(np.quantile(coef,.2)),3),
                         'q80':round(float(np.quantile(coef,.8)),3),'foot':[hero['x'],hero['y'],hero['z']]})
        elif hero['y']>site['y']+10:
            ok=single&(aMask<12)
            if ok.sum()>=70:
                delta=np.mean(abs(live[ok]-clean[ok]),axis=1)
                r.append({'asset':name,'role':'front-restoration','samples':int(ok.sum()),
                          'restoredMedianMAE':round(float(np.median(delta)),3),
                          'restoredQ80MAE':round(float(np.quantile(delta,.8)),3),'foot':[hero['x'],hero['y'],hero['z']]})
    return r
def score(room,ret,out,assets,manifest):
    site=ROOMS[room]
    combo=Image.new('RGBA',(1280,720));individual={}
    for name,prop,h in site['objects']:
        im=project(assets.parent/manifest[prop]['path'],site['x'],site['y'],h);combo=Image.alpha_composite(combo,Image.fromarray(im));individual[name]=im
    clean=np.asarray(Image.open(out/f'{room}-foreground-reference.png').convert('RGB'),dtype=float)
    prop=np.asarray(combo)
    metrics=[];examples=[];counts={'bodyThresholdFrames':0,'warningsCrossingClutter':0,'crossingAtLeast14':0,'concurrentTestable':0}
    for f in ret['snapshots']:
        image=Image.open(out/f['frame']).convert('RGB')
        people,danger=readability(f,np.asarray(image,dtype=float),assets,manifest,site,prop)
        row={'frame':f['frame'],'t':f['t'],'actors':people,'tells':[],
             'opacityFit':opacity_evidence(f,image,clean,site,individual,assets,manifest)}
        occludable=[p for p in people if p['body']>=CUTS['body'] or p['feet']>=CUTS['feet'] or p['weapon']>=CUTS['weapon']]
        counts['bodyThresholdFrames']+=bool(occludable)
        for z in danger:
            row['tells'].append({k:v for k,v in z.items() if k!='points'})
            counts['warningsCrossingClutter']+=z['onProp']>0
            if z['onProp']<CUTS['minEdgeSamples'] or z['offProp']<14:continue
            counts['crossingAtLeast14']+=1
            involved=[p for p in occludable if p['uid'] in ('player',z['owner'])]
            if involved:counts['concurrentTestable']+=1
            if involved and z['offRatio']>=CUTS['minControlEdgeRecall'] and z['offRatio']-z['onRatio']>=CUTS['edgeRecallDrop']:
                art=image.copy();d=ImageDraw.Draw(art)
                for q in z['points']:
                    x,y=q['x'],q['y'];col='#8af9bb' if q['strong'] else ('#f765dc' if q['prop'] else '#7d8b88')
                    d.ellipse((x-1,y-1,x+1,y+1),fill=col)
                art.save(out/(f['frame'].replace('.png','-trigger-qc.webp')),quality=88)
                examples.append({'frame':f['frame'],'time':f['t'],'occluded':involved,'tell':z})
        metrics.append(row)
    return {'room':room,'frames':len(metrics),'criteria':CUTS,'counts':counts,'candidates':examples,'metrics':metrics,
            'steps':ret['trace'][-8:],'positivePredicate':'High actor/foot/hand cover and same-tell local edge drop when collocated'}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--build',type=Path,required=True);p.add_argument('--assets',type=Path,required=True)
    p.add_argument('--chromium',required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--hollow',type=Path,required=True)
    p.add_argument('--greyharbor',type=Path,required=True);p.add_argument('--complete-object',action='store_true');p.add_argument('--rooms',nargs='+',choices=ROOMS,default=list(ROOMS));a=p.parse_args()
    a.assets=a.assets.resolve();a.out.mkdir(parents=True,exist_ok=True)
    manifest={e['key']:e for e in json.loads((a.assets/'manifest-v2.json').read_text())['files']}
    report={'build':{f.name:sha(f.read_bytes()) for f in (a.build/'app').glob('*.js')},'cases':{},'failures':{}}
    handler,origin=serve(a.build.resolve(),a.assets)
    try:
        with sync_playwright() as playwright:
            b=playwright.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader'])
            for room in a.rooms:
                raw=(a.hollow if room=='hollow' else a.greyharbor).read_bytes()
                storage={'cookies':[],'origins':[{'origin':origin,'localStorage':[{'name':'ashen_oath_v2','value':raw.decode()}]}]}
                page=b.new_page(viewport={'width':1280,'height':720},storage_state=storage)
                errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
                page.on('response',lambda r:errors.append(str(r.status)+' '+r.url) if r.status>=400 else None)
                try:
                    page.goto(origin+'/');assert page.evaluate("localStorage.getItem('ashen_oath_v2')").encode()==raw
                    page.click('#continueGame');ctl=Controller(page);boot(page,room,ctl)
                    capture=collect(page,ctl,room,ROOMS[room],a.out)
                    real=try_object(page,ctl,room,ROOMS[room],a.out) if a.complete_object else None
                    data=score(room,capture,a.out,a.assets,manifest)
                    if real:data['actualInteraction']=real
                    assert not errors,errors
                    data['saveSHA256']=sha(raw);data['errors']=errors;report['cases'][room]=data
                    print(room,data['counts'],'joint screens',len(data['candidates']),flush=True)
                except Exception as e:
                    report['failures'][room]=str(e);print(room,str(e),flush=True)
                finally:page.close()
                write(a.out/'clutter-threat-report.json',report)
            b.close()
    finally:handler.shutdown()
    if report['failures']:raise SystemExit(1)
if __name__=='__main__':main()
