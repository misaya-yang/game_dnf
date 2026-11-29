#!/usr/bin/env python3
"""Paired, earned-save WebGL review for the cloister rear walk surface."""
import argparse
import base64
import hashlib
import json
import runpy
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

HERE=Path(__file__).resolve().parents[1]
Q=runpy.run_path(str(HERE/'tools/check-market-warning-readability.py'))
serve,Controller,state,wait=[Q[k] for k in ('serve','Controller','state','wait')]
KEY='ashen_oath_v2'
ANCHORS={'rear-west':(117,332),'rear-cross':(508,332),'rear-column':(884,332),
         'rear-east':(1172,332),'middle-control':(887,448)}
FRAME_W='''({want,after,n,mm,kind})=>{
  const d=window.__ASHEN__,records=[]; let start=null,until=performance.now()+mm,mark=null,stopped=false;
  function poll(){
    if(stopped||performance.now()>until||records.length>=n)return; 
    const s=d.snapshot(), b=s.combat, p=b?.player;
    if(s.scene!=='Dungeon'||s.campaign.run?.room!=='script'||!p){requestAnimationFrame(poll);return;}
    if(start===null)start=b.time;
    const art=d.art(),hero=art.find(x=>x.uid==='player');
    const t=b.time-start,f=b.enemies.find(x=>x.definitionId==='censer'&&!x.dead);
    const z=b.zones.find(x=>x.owner===f?.uid&&x.kind==='tell-slam'&&f?.action?.id==='censer-0'&&!x.active&&x.delay>.045);
    const actual=d.events().filter(e=>e.actorId===f?.uid&&e.type==='action'&&(e.phase==='windup'||e.phase==='strike')&&e.moveId==='censer-0').slice(-1);
    if(hero?.sprite&&Number.isFinite(p.x)&&(kind==='tell'?
       z&&z.delay<=[1.19,.80,.42,.14][records.length]:
       t>after+(records.at(-1)?.delta??0))){
      if(!mark&&z)mark=z.id;
      if(kind!=='tell'||z.id===mark){
        const pg=document.querySelector('#phaser-game canvas'),target=document.createElement('canvas');target.width=pg.width;target.height=pg.height;
        target.getContext('2d').drawImage(pg,0,0);
        records.push({canvas:target,t:b.time,delta:t,p:{x:p.x,y:p.y,z:p.z,hp:p.hp,dir:p.dir,
         vx:p.vx,vy:p.vy,pose:p.pose},s:hero.sprite,geom:hero.geometry,room:s.campaign.run.room,width:b.width,
          foes:b.enemies.filter(e=>!e.dead).map(e=>[e.uid,e.x,e.y,e.z,e.hp,e.pose]),
          art,zone:z??null,actual,r:d.renderer(),gpu:d.textures().images.filter(x=>x.key.includes('cloister'))});
      }
    } 
    requestAnimationFrame(poll);
  }
  window.__CLOISTER_RAF__={n:()=>records.length,fetch:i=>{
   const {canvas,...info}=records[i];return {...info,png:canvas.toDataURL().split(',')[1]};},stop:()=>{stopped=true;}};
  requestAnimationFrame(poll);
}'''
def sha(b):return hashlib.sha256(b).hexdigest()
def dump(path,obj):path.write_text(json.dumps(obj,ensure_ascii=False,indent=2))
def open_panel(p,b,url,raw):
    p.goto(url+'/')
    assert p.evaluate("()=>localStorage.getItem('ashen_oath_v2')").encode()==raw
    p.click('#continueGame')
def script_ready(p):
    wait(p,"()=>{const s=window.__ASHEN__.snapshot();return s.scene==='Dungeon'&&s.campaign.run?.room==='script'&&s.combat&&!s.training}")
def attach(ctx,err):
    p=ctx.new_page()
    p.on('pageerror',lambda e:err.append(str(e)))
    p.on('response',lambda r:err.append(f'{r.status} {r.url}') if r.status>=400 else None)
    return p
def ctx(b,url,raw):
    return b.new_context(viewport={'width':1280,'height':720},storage_state={'cookies':[],'origins':[
      {'origin':url,'localStorage':[{'name':KEY,'value':raw.decode()}]}]})
def save_anchors(b,url,raw,out,labels=None):
    out.mkdir(parents=True,exist_ok=True);facts={}
    for kind in (labels or ANCHORS):
      tx,ty=ANCHORS[kind]; tol=17 if kind=='rear-column' else 29
      c=ctx(b,url,raw);errors=[];p=attach(c,errors)
      try:
        open_panel(p,b,url,raw);script_ready(p);ctl=Controller(p);ctl.room='script'
        limit=time.monotonic()+24
        while time.monotonic()<limit:
          s=state(p);u=s['p'];ctl.t=s['t']
          assert s['room']=='script' and u['hp']>0,s
          dx,dy=tx-u['x'],ty-u['y']
          if abs(dx)<=tol-5 and abs(dy)<=2 and abs(u['z'])<.01 and s['enemies']:
              ctl.hold(());p.keyboard.press('Escape')
              p.get_by_role('button',name='保存并返回标题',exact=True).click()
              wait(p,"()=>window.__ASHEN__.snapshot().scene==='Title'")
              save=p.evaluate("()=>localStorage.getItem('ashen_oath_v2')").encode()
              campaign=json.loads(save);foot=campaign['run']['checkpoint']['player']
              assert campaign['run']['room']=='script',(kind,foot)
              if abs(foot['x']-tx)>tol or abs(foot['y']-ty)>5:
                  print(kind,'re-aim natural stop',round(foot['x'],1),round(foot['y'],1),flush=True)
                  p.click('#continueGame');script_ready(p);continue
              target=out/(kind+'.json');target.write_bytes(save)
              assert not errors,errors
              facts[kind]={'file':target.name,'sha256':sha(save),'foot':foot,'keys':ctl.keys[:]}
              dump(out/'earned-anchors.json',{'originalSHA':sha(raw),'anchors':facts,'errors':[]})
              print('earned',kind,round(foot['x'],2),round(foot['y'],2),flush=True)
              break
          if abs(dx)<=64 and abs(dy)<21:
              ctl.hold(())
              if abs(dx)>tol-6:
                  key='KeyD' if dx>0 else 'KeyA'
                  p.keyboard.press(key,delay=int(min(105,max(50,abs(dx)*1.25))))
                  ctl.keys.append(['script',round(ctl.t,3),'fine',key])
              if abs(dy)>1.8:
                  key='KeyS' if dy>0 else 'KeyW'
                  p.keyboard.press(key,delay=int(min(75,max(46,abs(dy)*3))))
                  ctl.keys.append(['script',round(ctl.t,3),'fine',key])
          else:ctl.hold(ctl.walk(u,tx,ty,34,10))
          ctl.heal(u);p.wait_for_timeout(28)
        else:raise AssertionError(('anchor',kind,state(p)))
      finally:c.close()
    return facts
def capture(b,url,out,raw,tag,kind='paired'):
    out.mkdir(parents=True,exist_ok=True); c=ctx(b,url,raw); errors=[];p=attach(c,errors)
    try:
      open_panel(p,b,url,raw);script_ready(p)
      if kind=='tell':Q['disable_friend_fx'](p)
      p.evaluate(FRAME_W,{ 'want':tag, 'after': .090 if kind=='paired' else .067,
                           'n':6 if kind=='paired' else 4, 'mm':3400 if kind=='paired' else 13500,'kind':kind})
      wait(p,'n=>window.__CLOISTER_RAF__?.n()>=n',4 if kind=='tell' else 3,timeout=20000)
      p.wait_for_timeout(340 if kind=='paired' else 235)
      p.evaluate('()=>window.__CLOISTER_RAF__.stop()')
      records=[]
      for i in range(p.evaluate('()=>window.__CLOISTER_RAF__.n()')):
          f=p.evaluate('(i)=>window.__CLOISTER_RAF__.fetch(i)',i)
          save=base64.b64decode(f.pop('png'));path=out/f'{tag}-{kind}-{i}.png';path.write_bytes(save)
          f.update(file=path.name,sha256=sha(save));records.append(f)
      assert not errors,(tag,errors)
      assert all(f['r']['webgl'] and f['room']=='script' for f in records),tag
      return {'records':records,'errors':errors,'originalSHA':sha(raw)}
    finally:c.close()
def play_through(b,url,out,raw):
    c=ctx(b,url,raw);errors=[];p=attach(c,errors)
    try:
      open_panel(p,b,url,raw);script_ready(p);ctl=Controller(p);ctl.room='script';last=[];before=None
      limit=time.monotonic()+50
      while time.monotonic()<limit:
        s=state(p);u=s.get('p')
        if s['room']=='choir':
            ctl.hold(())
            wait(p,"()=>!window.__ASHEN__.textures().images.some(a=>a.key.includes('cloister'))",timeout=5500)
            assert not errors,errors
            return {'door':before,'room':s['room'],'time':s['t'],'history':last,'outstandingSourceAfterExit':False,
                    'keys':ctl.keys,'errors':errors,'originalSHA':sha(raw)}
        if not u:p.wait_for_timeout(45);continue
        assert s['room']=='script' and u['hp']>0,s
        ctl.t=s['t'];foes=s['enemies']
        if not last or s['t']-last[-1][0]>.3:last.append([s['t'],u['x'],u['y'],u['hp'],len(foes)])
        if foes:ctl.attack(s,u,min(foes,key=lambda e:abs(e['x']-u['x'])+1.8*abs(e['y']-u['y'])))
        else:
            i=s['inter'];ctl.hold(ctl.walk(u,s['w']-101,447,5,8))
            if i and i['kind']=='door' and i['id']=='choir' and i['open']:
                before=i;ctl.tap('KeyG')
        p.wait_for_timeout(40)
      raise RuntimeError('No normal script→choir transit: '+str(state(p)))
    finally:c.close()
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--baseline',required=True,type=Path);p.add_argument('--candidate',required=True,type=Path)
    p.add_argument('--slot',required=True,type=Path);p.add_argument('--out',required=True,type=Path);p.add_argument('--chromium',required=True)
    p.add_argument('--anchor-dir',type=Path);p.add_argument('--labels',nargs='+',choices=ANCHORS);p.add_argument('--warn',action='store_true');p.add_argument('--transit',action='store_true')
    a=p.parse_args();o=a.out.resolve();o.mkdir(parents=True,exist_ok=True);slot=a.slot.read_bytes()
    dst={'base':a.baseline.resolve(),'new':a.candidate.resolve()}
    urls={k:serve(v/'build',v/'assets') for k,v in dst.items()}
    r={'entries':{k:next((v/'build/app').glob('game-*.js')).name for k,v in dst.items()},
       'anchors':{},'captures':{},'err':{}}
    try:
      with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader'])
        anch=a.anchor_dir.resolve() if a.anchor_dir else o/'earned'
        r['anchors']=save_anchors(b,urls['base'][1],slot,anch,a.labels) if not a.anchor_dir else json.loads((anch/'earned-anchors.json').read_text())['anchors']
        dump(o/'raw.json',r)
        for k,(_,url) in urls.items():
          for label,d in r['anchors'].items():
            if a.labels and label not in a.labels:continue
            try:
              raw=(anch/d['file']).read_bytes(); assert d['sha256']==sha(raw)
              reached=capture(b,url,o/k,raw,label)
              print(k,label,[{**f['p'],'t':f['t'],'frame':f['s']['frame']} for f in reached['records'][:2]],flush=True)
              r['captures'][k+'/'+label]=reached
            except Exception as e:r['err'][k+'/'+label]=str(e)
            dump(o/'raw.json',r)
          if a.warn:
            try:
              r['captures'][k+'/warning']=capture(b,url,o/k,(anch/r['anchors']['rear-column']['file']).read_bytes(),'rear-column','tell')
              f=r['captures'][k+'/warning']['records'][0]; print(k,'warning',f['p'],f['zone'],flush=True)
            except Exception as e:r['err'][k+'/warning']=str(e)
            dump(o/'raw.json',r)
          if a.transit:
            try:r['captures'][k+'/transit']=play_through(b,url,o/k,slot); print(k,'transit',r['captures'][k+'/transit']['room'],flush=True)
            except Exception as e:r['err'][k+'/transit']=str(e)
            dump(o/'raw.json',r)
        b.close()
    finally:
      for h,_ in urls.values():h.shutdown()
    if r['err']:raise SystemExit(1)
if __name__=='__main__':main()
