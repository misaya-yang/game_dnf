import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {foeClip,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import {showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import {body} from '../../src/game/combat/collision';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

type Edge=readonly [tick:number,key:string,down:boolean];
const raw=readFileSync(new URL('./fixtures/first-sword-kiln-rise-retreat.raw.json',import.meta.url),'utf8');
const bow='kiln/mob1',sweep='cinderbow-1',arrow='cinderbow-0';
const base:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[17,'KeyW',false],[130,'KeyD',false]];
const backing:Edge[]=[[182,'KeyA',true],[190,'KeyA',false],[216,'KeyD',true],[228,'KeyD',false],
 [228,'KeyJ',true],[229,'KeyJ',false]];
const after=(at:number):Edge[]=>[[at,'KeyA',true],[at+3,'KeyA',false]];
const f=(n:number)=>+n.toFixed(4);

const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
type Noise=readonly [from:number,to:number,time:number,gain:number,q?:number,pan?:number];
type Note=readonly [from:number,to:number,time:number,gain:number,w?:OscillatorType,delay?:number];
const tap=(t:number,k:string):Edge[]=>[[t,k,true],[t,k,false]];
function walk(extra:Edge[],limit=380,settings=low){
 const c=new Campaign(JSON.parse(raw),null);
 expect([c.state.level,c.state.classId,c.state.difficulty,c.currentRoom()?.key]).toEqual([1,'swordsman','standard','kiln']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const p=s.player,b=s.enemies.find(a=>a.uid===bow)!,keys=new InputController(new EventTarget() as Window);
 const log:Array<CombatEvent&{tick:number}>=[],frames=[],tape=base.concat(extra);
 const sound=new Soundscape({} as never),m=sound as unknown as {ready():boolean;rustle(...a:Noise):void;note(...a:Note):void};
 const ready=vi.spyOn(m,'ready').mockReturnValue(true),noise=vi.spyOn(m,'rustle').mockImplementation(()=>{}),tone=vi.spyOn(m,'note').mockImplementation(()=>{});
 const audio=new Map<number,{f:Noise[];n:Note[]}>(),feet:Array<readonly [number,number]>=[];

 try{
  for(let t=0;t<limit;t++){
   for(const [n,key,on] of tape)if(n===t)keys.setKey(key,on);
   s.update(1/60,keys.sample());const batch=s.drainEvents();
   log.push(...batch.map(e=>({...e,tick:t})));feet.push([p.x,p.y]);
   noise.mockClear();tone.mockClear();sound.consume(batch,settings,s.snapshot.player);
   if(noise.mock.calls.length||tone.mock.calls.length)audio.set(t,{f:noise.mock.calls.slice(),n:tone.mock.calls.slice()});
   const z=s.snapshot.zones.find(z=>z.owner===bow&&z.kind==='tell-melee');
   const a=b.action,dir=a?.dir??b.dir,m=foePresentationModel(b,foeClip(b,nativeFoe(b)!),0);
   const local=(x:number)=>(x-m.origin[0])*m.scale*m.facing;
   const w={x:b.x+local(m.hand[0])*dir,y:b.y-b.z+(m.hand[1]-m.origin[1])*m.scale,
    tipX:b.x+local(m.tip[0])*dir,tipY:b.y-b.z+(m.tip[1]-m.origin[1])*m.scale};
   frames.push({p:[f(p.x),f(p.y),f(p.z),p.hp],bow:[f(b.x),f(b.y),f(b.z),b.hp,dir],
    center:f((p.x-b.x)*dir),previous:f((p.previous.x-b.previous.x)*dir),bodyX:body(p).x,depth:f(Math.abs(p.y-b.y)),
    active:a?.phase==='active',phase:a?.phase,bowEnd:f(Math.max(local(m.hand[0]),local(m.tip[0]))),
    front:z&&z.width+17,cropped:z&&showEnemyFloorTell(z,b,w,{left:0,right:20,top:0,bottom:720}),
    startup:a?.startup,age:a?.elapsed,inv:p.invulnerable});
  }
 }finally{keys.dispose();s.dispose();sound.destroy();}
 return {frames,log,feet,audio,ready:ready.mock.calls.length,at:(t:number)=>audio.get(t)??{f:[],n:[]},cues:(move:string,phase:string)=>log.filter(e=>e.actorId===bow&&e.moveId===move&&e.phase===phase),
  hits:log.filter(e=>e.actorId===bow&&e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount])};
}

it('真炭窑同一次锁定横持：后退离开弓身就真打空，回身只在原收势中实打一刀',()=>{
 const standing=walk([]),back=walk(backing);
 expect(back.frames[181]).toEqual(standing.frames[181]);
 expect(back.cues(sweep,'windup')[0]).toEqual(standing.cues(sweep,'windup')[0]);
 expect(back.cues(sweep,'windup')[0]).toMatchObject({tick:164,duration:.7020000000000001});
 expect(back.cues(sweep,'strike')[0]).toEqual(standing.cues(sweep,'strike')[0]);
 expect(back.cues(sweep,'strike')[0]).toMatchObject({tick:207});
 const f=back.frames[207];
 expect(f).toMatchObject({p:[593.1913,404.9547,0,205],bow:[706.7375,390.2823,0,75,-1],
  center:113.5462,bodyX:19,depth:14.6724,phase:'active',inv:0,front:83,cropped:true});
 expect(f.bowEnd).toBeLessThan(64.01);
 expect(f.center-f.bodyX-f.bowEnd).toBeGreaterThan(25);
 expect(back.cues(sweep,'opening')[0]).toMatchObject({tick:216,duration:.83});
 expect(back.log.find(e=>e.type==='hit'&&e.actorId==='player'&&e.targetId===bow)).toMatchObject({
  tick:231,moveId:'ground_1',amount:29,data:{opening:true}
 });
});

it('连续动作的第一步只在横持已生效时才判接触：提前一步退出和真实重叠有不同结果',()=>{
 const before=walk(after(206),300),tooLate=walk(after(207),300);
 expect(tooLate.frames[205]).toEqual(before.frames[205]);
 expect(before.frames[206]).toMatchObject({center:82.8629,phase:'startup'});
 expect(before.frames[207]).toMatchObject({center:87.2462,previous:82.8629,phase:'active',front:83,inv:0});
 const b=before.frames[207],last=before.frames[206];
 const cutoff=b.previous+(b.center-b.previous)*(b.startup!-last.age!)/(b.age!-last.age!);
 expect(cutoff).toBeGreaterThan(83);
 expect(before.hits.filter(([,m])=>m===sweep)).toEqual([]);
 expect(tooLate.frames[207]).toMatchObject({center:82.8629,phase:'active',front:83});
 expect(tooLate.hits.filter(([,m])=>m===sweep)).toEqual([[207,sweep,11]]);
 expect(tooLate.cues(sweep,'opening')).toEqual([]);
});

it('留下真实近身和远程压力：贴在弓端实扣11，两边先前仍实收同一发箭',()=>{
 const a=walk([]),b=walk(backing);
 expect(a.frames[207]).toMatchObject({center:78.4796,depth:14.6724,bodyX:19});
 expect(a.hits).toEqual([[97,arrow,15],[207,sweep,11]]);
 expect(b.cues(arrow,'release')[0]).toEqual(a.cues(arrow,'release')[0]);
 expect(b.cues(arrow,'release')[0]).toMatchObject({actorId:bow,tick:92,type:'projectile'});
 const liveArrows=b.hits.filter(([,move])=>move===arrow);
 expect(liveArrows).toHaveLength(2);
 expect(liveArrows[0]).toEqual([97,arrow,15]);
 const next=b.cues(arrow,'release')[1];
 // Earlier hitstop can move the later arrival, not remove the real arrow.
 expect(next).toMatchObject({actorId:bow,type:'projectile'});
 expect(liveArrows[1]).toEqual([next.tick,arrow,15]);
});

const bowWood=[835,1935];
const own=(a:ReturnType<typeof walk>)=>[...a.audio].flatMap(([t,v])=>v.f.filter(p=>bowWood.includes(p[0])).map(p=>[t,p[0]]));
function distance(a:ReturnType<typeof walk>,e:CombatEvent,t:number){
 const dx=e.x!-a.feet[t][0],dy=(e.y!-a.feet[t][1])*1.6;
 return {pan:Math.max(-.82,Math.min(.82,dx/190)),level:Math.max(.42,1/(1+Math.max(0,Math.hypot(dx,dy)-38)/220))};
}
it('横弓声音贴真实持弓与木扫：打空仍扫，挨11才有旧伤声，真箭不借这配方',()=>{
 const a=walk([],240),miss=walk(backing,240);
 expect(a.cues(sweep,'windup')[0]).toMatchObject({type:'action',kind:'melee',tick:164});
 expect(a.cues(sweep,'strike')[0]).toMatchObject({type:'action',kind:'melee',tick:207});
 expect(a.cues(sweep,'pulse')[0]).toMatchObject({type:'zone',kind:'tell-melee',tick:207});
 for(const r of [a,miss]){
  expect(own(r)).toEqual([[164,835],[207,1935]]);
  const start=distance(r,r.cues(sweep,'windup')[0],164),cut=distance(r,r.cues(sweep,'strike')[0],207);
  expect(r.at(164)).toEqual({f:[[835,355,.083,.054*start.level,.79,start.pan]],n:[]});
  const v=r.at(207).f[0];
  expect([...v.slice(0,3),...v.slice(4)]).toEqual([1935,455,.107,.95,cut.pan]);
  expect(v[3]).toBeCloseTo(.116*cut.level*(r===a?.30:1),8);
  expect(cut.pan).toBeGreaterThan(0);
  expect(r.at(207).f.map(v=>v[0]).filter(n=>[3400,4300].includes(n))).toEqual([]);
  expect(r.at(207).n.map(v=>v[0])).not.toContain(790);
  expect(r.at(92).f.some(v=>v[0]===4115)).toBe(true);
 }
 expect(a.hits).toEqual([[97,arrow,15],[207,sweep,11]]);
 expect(a.at(207).n.map(n=>n[0])).toEqual([984,1623,156]);
 expect(miss.hits).toEqual([[97,arrow,15]]);
 expect(miss.at(207).n).toEqual([]);
});
it('已经横持的弓真被挑开：装备擦声在前，确实没有本会在207挥出的木扫',()=>{
 const idle=walk([],225),stop=walk(tap(166,'KeyE'),225);
 expect(stop.log.filter(e=>e.tick<166)).toEqual(idle.log.filter(e=>e.tick<166));
 expect(stop.cues(sweep,'windup')).toHaveLength(1);
 expect(stop.log.find(e=>e.type==='hit'&&e.actorId==='player'&&e.targetId===bow)).toMatchObject({moveId:'sky_break'});
 expect(stop.cues(sweep,'strike')).toEqual([]);
 expect(own(stop)).toEqual([[164,835]]);expect(stop.at(207).f.map(n=>n[0])).not.toContain(1935);
 const full=walk([],225,{...low,effects:true,reducedFlash:false,reducedShake:false}),
  muted=walk([],225,{...low,muted:true});
 expect(full.log).toEqual(idle.log);expect(full.audio).toEqual(idle.audio);
 expect(muted.log).toEqual(idle.log);expect(muted.audio.size).toBe(0);expect(muted.ready).toBe(0);
});
