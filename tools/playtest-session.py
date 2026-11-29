#!/usr/bin/env python3
import json, sys, time, threading, functools, importlib.util, argparse
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright

parser=argparse.ArgumentParser(description='真实生产入口的键盘、界面操作与只读观测控制台；每行输入一条JSON命令。')
parser.add_argument('--output',type=Path,required=True)
parser.add_argument('--chromium',help='可选专用Chromium/Chrome Headless Shell可执行文件')
parser.add_argument('--storage',type=Path,help='已有Playwright存档快照；不会改写数值')
parser.add_argument('--port',type=int,default=8080)
parser.add_argument('--base-url',help='连接已由start.py启动的生产服务；不另启内置HTTP服务')
parser.add_argument('--no-video',action='store_true')
parser.add_argument('--compact',action='store_true',help='Keep full observations on disk and print a short operator view.')
args=parser.parse_args()
ROOT=args.output.resolve();ROOT.mkdir(parents=True,exist_ok=True)
PROJECT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('ashen_start', PROJECT/'start.py')
launcher=importlib.util.module_from_spec(spec);spec.loader.exec_module(launcher)
QuietHandler=launcher.GameRequestHandler
if not args.base_url:
 server=ThreadingHTTPServer(('127.0.0.1',args.port),functools.partial(QuietHandler,directory=str(PROJECT)))
 threading.Thread(target=server.serve_forever,daemon=True).start()
pw=sync_playwright().start()
browser=pw.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
errors=[];responses=[];command_count=0
ORIGIN=args.base_url.rstrip('/') if args.base_url else 'http://127.0.0.1:'+str(args.port)

def new_context(storage=None):
 kw={'viewport':{'width':1280,'height':720}}
 if not args.no_video:kw.update({'record_video_dir':str(ROOT/'recordings'),'record_video_size':{'width':1280,'height':720}})
 if storage:kw['storage_state']=str(Path(storage).resolve())
 ctx=browser.new_context(**kw);pg=ctx.new_page()
 pg.on('pageerror',lambda e:errors.append(str(e)))
 pg.on('console',lambda e:errors.append(e.text) if e.type=='error' else None)
 pg.on('response',lambda r:responses.append({'url':r.url,'status':r.status}) if r.status>=400 else None)
 return ctx,pg
storage=args.storage
context,page=new_context(storage)
page.goto(ORIGIN+'/',wait_until='networkidle')
STATE='''() => {
 const api=window.__ASHEN__;if(!api)return {title:document.title,text:document.body.innerText.slice(0,5000)};
 const v=api.snapshot(),s=v.campaign,sim=v.combat,p=sim?.player;
 return {title:document.title,scene:v.scene,screen:v.screen,paused:v.paused,pauseReasons:v.pauseReasons,panel:v.panels.at(-1)?.kind||null,
 training:v.training,classId:s?.classId,level:s?.level,xp:s?.xp,sp:s?.books[s.classId].points,runes:s?.runes,kills:s?.kills,deaths:s?.deaths,
 defeated:s?.defeated,skills:s?.books[s.classId].skills,equipped:s?.books[s.classId].equipped,quests:s?.quests,run:s?.run,result:s?.result,settings:s?.settings,
 time:sim?.time,combo:sim?.combo,p:p?{x:Math.round(p.x),y:Math.round(p.y),z:Math.round(p.z),hp:p.hp,maxHp:p.maxHp,flasks:p.flasks,
 stamina:Math.round(p.stamina),mana:Math.round(p.mana),action:p.action,pose:p.pose,dir:p.dir,cooldowns:p.cooldowns}:null,
 enemies:sim?.enemies.filter(e=>!e.dead).map(e=>({id:e.uid,definitionId:e.definitionId,x:Math.round(e.x),y:Math.round(e.y),z:Math.round(e.z),hp:e.hp,maxHp:e.maxHp,
 state:e.aiState,pose:e.pose,action:e.action,phase:e.phase,boss:e.boss,elite:e.elite,target:e.target})),
 zones:sim?.zones.map(z=>({kind:z.kind,team:z.team,x:z.x,y:z.y,radius:z.radius,active:z.active,delay:z.delay,safe:z.safe})),
 interact:v.interaction,text:document.body.innerText.slice(0,6500)};
}'''
def state():return page.evaluate(STATE)
def compact(s):
 if not args.compact:return s
 keep={k:v for k,v in s.items() if k not in ['run','zones','settings','text']}
 run=s.get('run')
 keep['run']={k:run.get(k) for k in ['id','dungeon','room','path','cleared','events']} if run else None
 keep['text']=s.get('text','')[-2600:]
 return keep
def keys(want,held):
 for k in held-want:page.keyboard.up(k)
 for k in want-held:page.keyboard.down(k)
 return want

def fight(seconds):
 # Use only browser keys. This controller samples visible game state; it does not modify game data.
 end=time.monotonic()+seconds;held=set();seen={};dodge_until=0;dodge_key=None;last_skill=0;turn=0;cast=0
 while time.monotonic()<end:
  s=state();p=s.get('p');foes=s.get('enemies',[])
  if not p or s.get('panel') or s.get('paused') or not foes:break
  with (ROOT/'combat-samples.jsonl').open('a') as capture:
   capture.write(json.dumps({'wall':time.time(),'scene':s.get('scene'),'room':(s.get('run') or {}).get('room'),
    'time':s.get('time'),'player':p,'enemies':foes},ensure_ascii=False)+'\n')
  turn+=1;now=time.monotonic();mage=s.get('classId')=='mage'
  target=min(foes,key=lambda e:abs(e['x']-p['x'])+abs(e['y']-p['y'])*2)
  dx=target['x']-p['x'];dy=target['y']-p['y'];want=set()
  threat=next((e for e in foes if e.get('action',{} ) and e['action']['phase']=='startup' and abs(e['x']-p['x'])<760),None)
  if threat:
   act=threat['action'];tag=(threat['id'],act['id'],round(s['time']-act['elapsed'],1));seen.setdefault(tag,now)
   if now-seen[tag]>.24 and act['startup']-act['elapsed']<.4 and turn%7 and now>dodge_until and act['kind'] in ['charge','slam','beam','combo','melee','ring','ritual']:
    dodge_key='KeyW' if p['y']>445 else 'KeyS';dodge_until=now+.42
    held=keys({dodge_key},held);page.keyboard.press('KeyK')
  if now<dodge_until:want={dodge_key}
  else:
   distance=260 if mage else 68
   if abs(dx)>distance or p['dir']!=(1 if dx>=0 else -1):want.add('KeyD' if dx>=0 else 'KeyA')
   elif mage and abs(dx)<145:want.add('KeyA' if dx>=0 else 'KeyD')
   if abs(dy)>(24 if mage else 18):want.add('KeyS' if dy>0 else 'KeyW')
   if abs(dx)<(560 if mage else 160) and abs(dy)<(55 if mage else 48):want.add('KeyJ')
  held=keys(want,held)
  if p['hp']<p['maxHp']*.55 and p['flasks'] and not p['action']:page.keyboard.press('KeyH')
  elif now>=dodge_until and now-last_skill>.65 and abs(dy)<55 and abs(dx)<(560 if mage else 260):
   choices=['KeyQ','KeyE','KeyR','KeyC','KeyV'] if mage else ['KeyQ','KeyE','KeyF','KeyC','KeyV']
   for i in range(len(choices)):
    k=choices[(cast+i)%len(choices)];slot={'KeyQ':0,'KeyE':1,'KeyR':2,'KeyF':3,'KeyC':4,'KeyV':5}[k];skill=s['equipped'][slot]
    if skill and not p['cooldowns'].get(skill) and (mage and p['mana']>24 or not mage and p['stamina']>42):
     page.keyboard.press(k);cast=(cast+i+1)%len(choices);last_skill=now;break
  page.wait_for_timeout(220)
 keys(set(),held)

def walk(x,y,limit=7):
 end=time.monotonic()+limit;held=set();initial=state();room=(initial.get('run') or {}).get('room');scene=initial.get('scene')
 while time.monotonic()<end:
  s=state();p=s.get('p')
  if not p or s.get('panel') or s.get('scene')!=scene or (s.get('run') or {}).get('room')!=room:break
  dx=x-p['x'];dy=y-p['y'];want=set()
  if abs(dx)>11:want.add('KeyD' if dx>0 else 'KeyA')
  if abs(dy)>9:want.add('KeyS' if dy>0 else 'KeyW')
  if not want:break
  held=keys(want,held);page.wait_for_timeout(55)
 keys(set(),held)

print(json.dumps({'ready':True,'browser':browser.version,'storage':str(storage) if storage else None,'state':compact(state())},ensure_ascii=False),flush=True)
for line in sys.stdin:
 try:
  cmd=json.loads(line);actions=cmd.get('actions',[cmd]);command_count+=1;observations=[]
  for a in actions:
   op=a.get('op')
   if op=='click':page.locator(a['selector']).click(timeout=4000)
   elif op=='ready':
    page.wait_for_function('expected=>{const v=window.__ASHEN__?.snapshot();return v?.scene===expected&&!v.paused&&(!["Town","Dungeon","Training"].includes(expected)||!!v.combat);}',arg=a['scene'],timeout=20000)
   elif op=='press':page.keyboard.press(a['key'])
   elif op=='down':page.keyboard.down(a['key'])
   elif op=='up':page.keyboard.up(a['key'])
   elif op=='hold':
    for k in a['keys']:page.keyboard.down(k)
    page.wait_for_timeout(min(20000,a.get('ms',500)))
    for k in a['keys']:page.keyboard.up(k)
   elif op=='wait':page.wait_for_timeout(min(20000,a.get('ms',200)))
   elif op=='fight':fight(min(25,a.get('seconds',15)))
   elif op=='walk':walk(a['x'],a['y'],a.get('seconds',7))
   elif op=='inspect':
    value=page.evaluate(a['expression']);observations.append(value);print(json.dumps({'inspection':value},ensure_ascii=False),flush=True)
   elif op=='reload':page.reload(wait_until='networkidle')
   elif op=='goto':page.goto(ORIGIN+a.get('path','/'),wait_until='networkidle')
   elif op=='shot':page.screenshot(path=str(ROOT/(a['name']+'.png')))
   elif op=='frames':
    for i in range(a.get('count',10)):
     page.screenshot(path=str(ROOT/(a.get('name','frame')+f'-{i:02d}.png')));page.wait_for_timeout(a.get('interval',35))
   elif op=='save_storage':context.storage_state(path=str(ROOT/(a['name']+'.json')))
   elif op=='fresh':
    context.close();context,page=new_context(a.get('storage'));page.goto(ORIGIN+a.get('path','/'),wait_until='networkidle')
   elif op=='focus_probe':
    before=state();other=context.new_page();other.goto('about:blank');other.bring_to_front();page.wait_for_timeout(250)
    native=state();method='browser tab activation'
    if 'focus' not in native.get('pauseReasons',[]):
     # Headless Shell keeps every tab focused. Exercise the browser lifecycle listener
     # explicitly; record this limitation rather than claiming native OS focus coverage.
     method='DOM blur/focus lifecycle events; headless tab activation emitted no blur'
     page.evaluate("window.dispatchEvent(new Event('blur'))")
    lost=state();page.wait_for_timeout(1000);frozen=state();page.bring_to_front()
    if method.startswith('DOM '):page.evaluate("window.dispatchEvent(new Event('focus'))")
    page.wait_for_timeout(250);back=state();other.close()
    probe={'method':method,'nativeTabObservation':native,'before':before,'lost':lost,'frozen':frozen,'back':back}
    (ROOT/'focus-probe.json').write_text(json.dumps(probe,ensure_ascii=False,indent=2))
    print(json.dumps({'focusProbe':probe},ensure_ascii=False),flush=True)
   elif op=='close':
    video=str(page.video.path()) if page.video else None;context.close();browser.close();pw.stop();print(json.dumps({'closed':True,'video':video}));sys.exit(0)
  snapshot=state();out={'state':snapshot,'errors':errors,'failedResponses':responses,'observations':observations}
  with (ROOT/'input-observations.jsonl').open('a') as f:f.write(json.dumps({'time':time.time(),'actions':actions,**out},ensure_ascii=False)+'\n')
  print(json.dumps({**out,'state':compact(snapshot)},ensure_ascii=False),flush=True)
 except Exception as e:print(json.dumps({'error':str(e),'errors':errors},ensure_ascii=False),flush=True)
