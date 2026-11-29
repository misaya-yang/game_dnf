#!/usr/bin/env python3
"""Compare two rendered builds at the exact same naturally earned desk-side checkpoint."""
from pathlib import Path
import argparse,base64,json,math,runpy,time
import numpy as np
from PIL import Image,ImageFilter
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
Q=runpy.run_path(str(ROOT/'tools/check-indoor-threat-occlusion.py'))
serve,wait,state,Controller,boot,project,screenshot,opacity_evidence=(Q[k] for k in
    ('serve','wait','state','Controller','boot','project','screenshot','opacity_evidence'))
SITE=Q['ROOMS']['vestry']
FLAGS=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader']

def ctx_page(b,url,raw):
    c=b.new_context(viewport={'width':1280,'height':720},storage_state={'cookies':[],'origins':[
        {'origin':url,'localStorage':[{'name':'ashen_oath_v2','value':raw.decode()}]}]})
    p=c.new_page();bad=[]
    p.on('pageerror',lambda e:bad.append(str(e)));p.on('response',lambda r:bad.append(f'{r.status} {r.url}') if r.status>=400 else None)
    p.goto(url+'/');assert p.evaluate("localStorage.getItem('ashen_oath_v2')").encode()==raw;p.click('#continueGame')
    return c,p,bad

def earn(b,url,orig,out):
    c,p,bad=ctx_page(b,url,orig)
    try:
        ctl=Controller(p)
        if (json.loads(orig).get('run') or {}).get('room')!='vestry':boot(p,'vestry',ctl)
        wait(p,"window.__ASHEN__.snapshot().scene==='Dungeon'&&window.__ASHEN__.snapshot().combat&&window.__ASHEN__.snapshot().campaign.run?.room==='vestry'")
        deadline=time.monotonic()+34
        while time.monotonic()<deadline:
            s=state(p);u=s['p'];assert u and u['hp']>0,s;ctl.t=s['t'];ctl.room='vestry'
            if abs(u['x']-890)<=12 and 443<=u['y']<=454 and u['z']<=.01 and s['enemies']:
                ctl.hold(());p.keyboard.press('Escape')
                p.get_by_role('button',name='保存并返回标题',exact=True).click()
                wait(p,"window.__ASHEN__.snapshot().scene==='Title'")
                raw=p.evaluate("localStorage.getItem('ashen_oath_v2')").encode()
                saved=json.loads(raw);r=saved['run'];pos=r['checkpoint']['player'];alive=[e for e in r['checkpoint']['enemies'] if not e['dead']]
                assert r['dungeon']=='belltower' and r['room']=='vestry' and abs(pos['x']-890)<75 and alive and not r['events'].get('bell_roll_note') and not bad,(r,bad)
                if not 433<=pos['y']<=456:
                    p.click('#continueGame')
                    wait(p,"window.__ASHEN__.snapshot().scene==='Dungeon'&&window.__ASHEN__.snapshot().combat&&window.__ASHEN__.snapshot().campaign.run?.room==='vestry'")
                    continue
                (out/'earned-desk-cover-save.json').write_bytes(raw);return raw
            ctl.hold(ctl.walk(u,890,446,8,3));ctl.heal(u)
            p.wait_for_timeout(36)
        raise RuntimeError('Could not save at the natural behind-desk position without killing every enemy.')
    finally:c.close()

def use(b,url,raw,lab,src,ref,out):
    c,p,bad=ctx_page(b,url,raw)
    try:
        wait(p,"window.__ASHEN__.snapshot().scene==='Dungeon'&&window.__ASHEN__.snapshot().combat&&window.__ASHEN__.snapshot().campaign.run?.room==='vestry'")
        save=json.loads(raw)['run']['checkpoint']['player']
        p.evaluate(Q['PROBE'],{'room':'vestry','site':SITE});t0=time.monotonic()
        while time.monotonic()-t0<15:
            s=state(p)
            if s['p'] and (s['p']['hp']<save['hp'] or p.evaluate('window.__INDOOR_VIEW_AUDIT__.length()')>=10):break
            p.wait_for_timeout(55)
        p.evaluate('window.__INDOOR_VIEW_AUDIT__.stop()');rows=[]
        manifest={e['key']:e for e in json.loads((src/'assets/manifest-v2.json').read_bytes())['files']}
        image=project(src/manifest['prop:lead-seal-desk']['path'],890,466,85)
        clean=np.asarray(Image.open(ref).convert('RGB'),dtype=float)
        for i in range(p.evaluate('window.__INDOOR_VIEW_AUDIT__.length()')):
            f=p.evaluate("idx=>window.__INDOOR_VIEW_AUDIT__.next(idx)",i)
            png=base64.b64decode(f.pop('png'));fn=out/f'{lab}-locked-{i:02d}.png';fn.write_bytes(png)
            u=next(a for a in f['players'] if a['uid']=='player')
            d=math.hypot(u['x']-save['x'],u['y']-save['y'])
            if u['z']>.02 or d>.02:continue
            photo=Image.open(fn).convert('RGB')
            fits=opacity_evidence(f,photo,clean,SITE,{'lead-desk':image},src/'assets',manifest)
            P=next(o['sprite'] for o in f['art'] if o['uid']=='player')
            rows.append({'frame':fn.name,'t':f['t'],'foot':[u['x'],u['y'],u['z']],
                'sprite':[P['texture'],P['frame'],P['flipX']],'phase':[(z['owner'],z['kind'],z['active']) for z in f['zones']],
                'opacity':next((x for x in fits if x['role']=='behind-overlap'),None)})
        assert not bad,bad
        return {'rows':rows,'start':save,'errors':bad,'entry':next((src/'build/app').glob('game-*.js')).name}
    finally:c.close()

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--base',required=True,type=Path);ap.add_argument('--new',required=True,type=Path)
    ap.add_argument('--greyharbor',required=True,type=Path);ap.add_argument('--ref',required=True,type=Path);ap.add_argument('--out',required=True,type=Path)
    ap.add_argument('--chromium',required=True);ap.add_argument('--earned',type=Path);ap.add_argument('--reanchor',type=Path);ap.add_argument('--expect-unchanged',action='store_true');a=ap.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    src=[a.base.resolve(),a.new.resolve()]
    servers=[serve(v/'build',v/'assets') for v in src]
    try:
      with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=a.chromium,args=FLAGS)
        blob=a.earned.read_bytes() if a.earned else earn(b,servers[0][1],(a.reanchor or a.greyharbor).read_bytes(),a.out)
        arms={n:use(b,u,blob,n,s,a.ref,a.out) for n,s,(_,u) in zip(['control','reveal'],src,servers)}
        same=[(x,y) for x in arms['control']['rows'] for y in arms['reveal']['rows']
              if x['foot']==y['foot'] and x['sprite']==y['sprite'] and x['phase']==y['phase']
              and abs(x['t']-y['t'])<1e-6 and x['opacity'] and y['opacity']]
        best=sorted(same,key=lambda r:abs(r[0]['t']-r[1]['t']))
        if a.expect_unchanged:
            honest=[x for x in best if abs(x[0]['opacity']['medianOpacity']-x[1]['opacity']['medianOpacity'])<.015]
        else:
            honest=[x for x in best if x[0]['opacity']['medianOpacity']>.88 and x[1]['opacity']['medianOpacity']<.57]
        prop=project(src[1]/'assets/world/lead-seal-desk.webp',890,466,85)
        support=np.asarray(Image.fromarray(prop[:,:,3]).filter(ImageFilter.MaxFilter(7)))>0
        causal=[]
        for first,second in honest[:5]:
            left=np.asarray(Image.open(a.out/first['frame']).convert('RGB'),dtype=int)
            right=np.asarray(Image.open(a.out/second['frame']).convert('RGB'),dtype=int)
            changed=np.max(np.abs(left-right),axis=2)>2
            causal.append({'pair':[first['frame'],second['frame']],'changed':int(changed.sum()),'outsideProp':int((changed&~support).sum())})
        result={'slotSHA256':Q['sha'](blob),'arms':arms,'match':honest[:5],'pixelCausality':causal,'expectedUnchanged':a.expect_unchanged,
                'condition':'Same untouched earned checkpoint, foot, time, sprite frame / facing and active warning phase.'}
        Q['write'](a.out/'locked-spot.json',result)
        assert honest,'No exact frame pair under the physical camera. Preserve evidence instead of assuming success.'
        assert all(x['outsideProp']==0 and (x['changed']==0 if a.expect_unchanged else x['changed']>1000) for x in causal),causal
        print('Exact paired vestry spot:',json.dumps(honest[0],ensure_ascii=False),flush=True)
        b.close()
    finally:
      for thread,_ in servers:thread.shutdown()
if __name__=='__main__':main()
