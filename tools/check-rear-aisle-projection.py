#!/usr/bin/env python3
"""Walk the real rear lane and check where a scenic wall meets the gameplay floor."""
from pathlib import Path
import argparse,base64,hashlib,json,math,runpy,time
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
U=runpy.run_path(str(ROOT/'tools/check-market-warning-readability.py'))
C=runpy.run_path(str(ROOT/'tools/check-indoor-threat-occlusion.py'))
serve,Controller,state,wait,disable=[U[key] for key in ('serve','Controller','state','wait','disable_friend_fx')]
screenshot=C['screenshot']
LAYERS={'kiln':'rootcourt','script':'belltower'}

def digest(b):return hashlib.sha256(b).hexdigest()
def shot(page,out,name):
    r=page.evaluate("""()=>new Promise(ok=>requestAnimationFrame(()=>{
      const d=window.__ASHEN__,s=d.snapshot(),b=s.combat,p=b.player,canvas=document.querySelector('#phaser-game canvas');
      const temp=document.createElement('canvas');temp.width=canvas.width;temp.height=canvas.height;
      temp.getContext('2d').drawImage(canvas,0,0);
      ok({img:temp.toDataURL('image/png').split(',')[1],scene:s.scene,room:s.campaign.run.room,dungeon:s.campaign.run.dungeon,
        time:b.time,width:b.width,hero:{x:p.x,y:p.y,z:p.z,hp:p.hp,pose:p.pose},geom:d.art().find(a=>a.uid==='player'),
        alive:b.enemies.filter(v=>!v.dead).map(e=>[e.uid,e.definitionId,e.x,e.y,e.z,e.hp]),settings:s.campaign.settings});
    }))""")
    value=base64.b64decode(r.pop('img'));f=out/f'{name}.png';f.write_bytes(value)
    return {**r,'file':f.name,'sha':digest(value)}

def load(p,ctl,room,raw):
    old=json.loads(raw)
    if (old.get('run') or {}).get('room')==room:
        wait(p,"r=>window.__ASHEN__.snapshot().campaign.run?.room===r&&window.__ASHEN__.snapshot().combat",room)
        disable(p);return
    wait(p,"window.__ASHEN__.snapshot().scene==='Town'&&window.__ASHEN__.snapshot().combat&&window.__ASHEN__.snapshot().campaign.town==='greyharbor'")
    p.keyboard.press('KeyG');p.locator('[data-accept=q2]').click();p.keyboard.press('Escape');p.keyboard.press('Tab')
    p.locator('[data-dungeon=belltower]').click();p.click('#enterDungeon')
    wait(p,"window.__ASHEN__.snapshot().campaign.run?.room==='market'&&window.__ASHEN__.snapshot().combat")
    disable(p);ct=time.monotonic()+68;ctl.room='market'
    # Only natural transit. The market itself is not an evidence target.
    while time.monotonic()<ct:
        s=state(p);u=s.get('p')
        if s['room']=='script':ctl.hold(());return
        if not u or s['screen']!='play':p.wait_for_timeout(50);continue
        ctl.t=s['t'];assert u['hp']>0,s
        foes=s['enemies']
        if foes:ctl.attack(s,u,min(foes,key=lambda e:abs(e['x']-u['x'])+1.8*abs(e['y']-u['y'])))
        else:
            ctl.hold(ctl.walk(u,s['w']-103,381,8,8));i=s['inter']
            if i and i['kind']=='door' and i['id']=='script' and i['open']:ctl.tap('KeyG')
        p.wait_for_timeout(48)
    raise RuntimeError('Act II natural north door not reached')

def drive(p,ctl,room,out):
    wait(p,"r=>window.__ASHEN__.snapshot().scene==='Dungeon'&&window.__ASHEN__.snapshot().campaign.run?.room===r&&window.__ASHEN__.snapshot().combat",room)
    c=shot(p,out,room+'-reference');listened={};truePOS=[(314,332),(510,332),(704,332),(898,332),(1056,332),(1056,448)]
    seen=[c];t0=time.monotonic();trace=[]
    for wantX,wantY in truePOS:
        stop=time.monotonic()+8
        while time.monotonic()<stop:
            s=state(p);u=s.get('p')
            if not u:p.wait_for_timeout(40);continue
            ctl.t=s['t'];ctl.room=room
            assert s['room']==room and u['hp']>0,s
            if not trace or s['t']-trace[-1][0]>.14:trace.append((s['t'],u['x'],u['y'],u['z'],u['hp']))
            if abs(u['x']-wantX)<=14 and abs(u['y']-wantY)<=7 and u['z']<=.2:
                ctl.hold(())
                q=shot(p,out,f'{room}-walk-{wantX}-{wantY}')
                if abs(q['hero']['x']-wantX)<=24 and abs(q['hero']['y']-wantY)<=10 and q['hero']['z']<=.2:
                    seen.append(q);break
            ctl.hold(ctl.walk(u,wantX,wantY,9,3))
            ctl.heal(u)
            p.wait_for_timeout(36)
    ctl.hold(())
    return {'room':room,'frames':seen,'trace':trace,'keys':ctl.keys,'seconds':time.monotonic()-t0}

def save_kiln_backline(page,ctl,out):
    limit=time.monotonic()+20
    while time.monotonic()<limit:
        s=state(page);p=s.get('p')
        if not p:page.wait_for_timeout(32);continue
        assert p['hp']>0 and s['room']=='kiln',s
        ctl.t=s['t'];ctl.room='kiln'
        if 853<p['x']<920 and 332<=p['y']<=337 and p['z']<=.02 and s['enemies']:
            ctl.hold(());page.keyboard.press('Escape')
            page.get_by_role('button',name='保存并返回标题',exact=True).click()
            wait(page,"window.__ASHEN__.snapshot().scene==='Title'")
            raw=page.evaluate("localStorage.getItem('ashen_oath_v2')").encode()
            now=json.loads(raw)['run']['checkpoint']['player']
            if 843<now['x']<930 and 332<=now['y']<343:
                dest=out/'earned-kiln-backline-save.json';dest.write_bytes(raw)
                page.click('#continueGame')
                wait(page,"window.__ASHEN__.snapshot().scene==='Dungeon'&&window.__ASHEN__.snapshot().campaign.run?.room==='kiln'&&window.__ASHEN__.snapshot().combat")
                return {'name':dest.name,'sha':digest(raw),'checkpoint':now,'keys':ctl.keys}
            page.click('#continueGame')
            wait(page,"window.__ASHEN__.snapshot().scene==='Dungeon'&&window.__ASHEN__.snapshot().campaign.run?.room==='kiln'&&window.__ASHEN__.snapshot().combat")
        ctl.hold(ctl.walk(p,884,332,10,1));ctl.heal(p)
        page.wait_for_timeout(39)
    raise RuntimeError('No genuine aisle checkpoint')

def check_real_exit(page,ctl,out,target):
    limit=time.monotonic()+51;chosen=None;seen=[];ctl.room='kiln';event={}
    while time.monotonic()<limit:
        s=state(page);u=s.get('p')
        if s['room']==target:
            ctl.hold(())
            return {'actualRoom':target,'approach':chosen,'actorsNormalInputs':ctl.keys,'poseTrace':seen,'events':list(event.values())}
        if not u:page.wait_for_timeout(40);continue
        assert s['room']=='kiln' and u['hp']>0,s
        ctl.t=s['t']
        if not seen or s['t']-seen[-1][0]>.20:seen.append([s['t'],u['x'],u['y'],u['z'],u['hp']])
        for e in s['events']:event[(e['time'],e['id'])]=e
        if s['enemies']:
            ctl.attack(s,u,min(s['enemies'],key=lambda e:abs(e['x']-u['x'])+abs(e['y']-u['y'])*1.8))
        else:
            i=s['inter']
            if chosen is None and i and i.get('id')==target and i.get('open'):
                chosen={'door':i,'foot':[u['x'],u['y'],u['z']],'lastFrame':shot(page,out,'actual-exit-'+target)}
            ctl.hold(ctl.walk(u,s['w']-103,381 if target=='chief' else 519,8,8))
            if i and i.get('id')==target and i.get('open'):ctl.tap('KeyG')
        page.wait_for_timeout(45)
    raise RuntimeError('No ordinary upper/lower transit: '+str(state(page)))

def main():
    x=argparse.ArgumentParser(description=__doc__);x.add_argument('--src',required=True,type=Path)
    x.add_argument('--out',required=True,type=Path);x.add_argument('--chromium',required=True)
    x.add_argument('--kiln',required=True,type=Path);x.add_argument('--greyharbor',required=True,type=Path)
    x.add_argument('--script-slot',type=Path);x.add_argument('--rooms',choices=LAYERS,nargs='+',default=list(LAYERS))
    x.add_argument('--make-kiln-anchor',action='store_true');x.add_argument('--snapshot-only',action='store_true');x.add_argument('--kiln-exit',choices=['chief','hollow']);args=x.parse_args()
    src=args.src.resolve();o=args.out;o.mkdir(parents=True,exist_ok=True)
    server,url=serve(src/'build',src/'assets')
    report={'entry':next((src/'build/app').glob('game-*.js')).name,'cases':{},'failures':{}}
    try:
      with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader'])
        for room in args.rooms:
          raw=(args.kiln if room=='kiln' else args.script_slot or args.greyharbor).read_bytes()
          ctx=b.new_context(viewport={'width':1280,'height':720},storage_state={'cookies':[],'origins':[{'origin':url,
              'localStorage':[{'name':'ashen_oath_v2','value':raw.decode()}]}]})
          p=ctx.new_page();errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
          p.on('response',lambda r:errors.append(f'{r.status} {r.url}') if r.status>=400 else None)
          try:
            p.goto(url+'/');assert p.evaluate("localStorage.getItem('ashen_oath_v2')").encode()==raw
            p.click('#continueGame');ctl=Controller(p);load(p,ctl,room,raw)
            if room=='script' and not args.script_slot:
                p.keyboard.press('Escape');p.get_by_role('button',name='保存并返回标题',exact=True).click()
                wait(p,"window.__ASHEN__.snapshot().scene==='Title'")
                value=p.evaluate("localStorage.getItem('ashen_oath_v2')").encode()
                (o/'court-script-clean-entrance-save.json').write_bytes(value);p.click('#continueGame')
            saved=save_kiln_backline(p,ctl,o) if args.make_kiln_anchor and room=='kiln' else None
            if args.kiln_exit and room=='kiln':data={'room':room,'actualExit':check_real_exit(p,ctl,o,args.kiln_exit)}
            elif args.snapshot_only: data={'room':room,'frames':[shot(p,o,room+'-fixed')]}
            else:data=drive(p,ctl,room,o)
            if saved:data['saved']=saved
            data['errors']=errors;data['originalSlotSHA']=digest(raw);report['cases'][room]=data
            assert not errors,errors
            print(room,[(z['file'],[round(z['hero'][k],1) for k in ('x','y','z')]) for z in data.get('frames',[])],data.get('actualExit',{}).get('actualRoom',''),flush=True)
          except Exception as exc:
            report['failures'][room]=str(exc);print(room,str(exc),flush=True)
          finally:ctx.close()
          (o/'rear-feet.json').write_text(json.dumps(report,indent=2,ensure_ascii=False))
        b.close()
    finally:server.shutdown()
    if report['failures']:raise SystemExit(1)
if __name__=='__main__':main()
