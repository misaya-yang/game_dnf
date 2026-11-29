import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {StarterMageSignatures} from '../../src/game/vfx/starterMageSignatures';
import {content} from '../../src/data/content';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-kiln-frost-mark.raw.json',import.meta.url));
type Case={walk:number;row:number;e:number;q:number;r:number;dir?:'KeyW'|'KeyS'};
const base:Case={walk:48,row:40,e:198,dir:'KeyW',q:180,r:272};
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
type Noise=readonly [from:number,to:number,duration:number,gain:number,q?:number,pan?:number];
type Note=readonly [from:number,to:number,duration:number,gain:number,w?:OscillatorType,delay?:number];
const snap=5685;
function play(o:Case,settings=low){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('b853f7325a980426b0673b538dbaaba28fa79b32d9f1886ec45762b562274c41');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.currentRoom()?.key]).toEqual(['mage',1,'standard','kiln']);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:'standard',seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window);
  const sound=new Soundscape({} as never),audio=sound as unknown as {ready():boolean;rustle(...v:Noise):void;note(...v:Note):void};
  const ready=vi.spyOn(audio,'ready').mockReturnValue(true),noise=vi.spyOn(audio,'rustle').mockImplementation(()=>{}),
    note=vi.spyOn(audio,'note').mockImplementation(()=>{});
  const heard=new Map<number,{noise:Noise[];note:Note[]}>(),feet:Array<readonly [number,number]>=[];
  const tap=(key:string,dir?:string)=>{if(dir)i.setKey(dir,true);i.setKey(key,true);i.setKey(key,false);if(dir)i.setKey(dir,false);};
  const row=o.row>0?'KeyS':'KeyW',steps=[],events:{t:number;e:CombatEvent}[]=[];
  const bolts=()=>s.snapshot.projectiles.filter(p=>p.team==='enemy').map(p=>({...p}));
  try{
    i.setKey('KeyD',true);i.setKey(row,true);
    for(let t=0;t<o.r+84;t++){
      if(t===o.walk)i.setKey('KeyD',false);if(t===Math.abs(o.row))i.setKey(row,false);
      if(t===o.q)tap('KeyQ');if(t===o.e)tap('KeyE',o.dir);if(t===o.r)tap('KeyR');
      const pre=bolts(),mana=s.player.mana;
      s.update(1/60,i.sample());
      const post=bolts();
      steps.push({pre,post,paid:mana-s.player.mana,cd:s.player.cooldowns.spark_chain||0});
      const batch=s.drainEvents(),hero=s.snapshot.player;
      events.push(...batch.map(e=>({t,e})));feet.push([hero.x,hero.y]);
      noise.mockClear();note.mockClear();sound.consume(batch,settings,hero);
      if(noise.mock.calls.length||note.mock.calls.length)heard.set(t,{noise:noise.mock.calls.slice(),note:note.mock.calls.slice()});
    }
  }finally{i.dispose();s.dispose();sound.destroy();}
  const of=(f:(e:CombatEvent)=>boolean)=>events.filter(({e})=>f(e));
  return {steps,events,feet,heard,ready:ready.mock.calls.length,
    snaps:[...heard].flatMap(([t,v])=>v.noise.filter(n=>n[0]===snap).map(r=>[t,r] as const)),
    arcs:of(e=>e.phase==='arc'&&e.moveId==='spark_chain'),cut:of(e=>e.kind==='frost-relay-arrow'),
    hurt:of(e=>e.type==='hit'&&e.targetId==='player').filter(v=>v.t>=o.r)};
}
it.each([[180,303,7,293],[-1,301,7,301]] as const)
('标准炭窑 Q=%s：旧刀口位置不变，已放箭的实体穿第二导线才断、用掉第三跳',(q,t,id,relay)=>{
  const x=play({...base,q});
  expect(x.events.some(({e})=>e.type==='hit'&&e.actorId==='player'&&e.moveId==='cinder_bolt')).toBe(q>=0);
  expect(x.steps[272].paid).toBeCloseTo(12-6.4/60,7);
  expect(x.steps[272].cd).toBe(4.5);
  expect(x.cut.map(({t,e})=>[t,e.targetId,e.data?.arrow])).toEqual([[t,'kiln/mob1',id]]);
  expect(x.arcs.map(({t,e})=>[t,e.targetId,e.data?.conducted])).toEqual([[281,'kiln/mob0',false],[relay,'kiln/mob2',true]]);
  expect(x.hurt).toEqual([]);
  const {e}=x.cut[0],{pre,post}=x.steps[t],arrow=pre.find(a=>a.id===id)!;
  expect(arrow).toMatchObject({owner:'kiln/mob1',kind:'enemy-bolt',team:'enemy'});
  expect(post.map(p=>p.id)).toEqual(pre.filter(p=>p.id!==id).map(p=>p.id));
  expect(e.x).toBeCloseTo(arrow.x+arrow.vx/60,9);expect(e.y).toBeCloseTo(arrow.y+arrow.vy/60,9);
  expect(x.events.some(({t,e})=>t===x.cut[0].t&&e.type==='hit'&&e.targetId==='kiln/mob1')).toBe(false);
  const a=x.arcs[1].e,dx=a.targetX!-a.x!,dy=(a.targetY!-a.y!)*1.65,dz=Number(a.data?.targetZ)-a.z!;
  const ax=e.x!-a.x!,ay=(e.y!-a.y!)*1.65,az=e.z!-a.z!,u=(ax*dx+ay*dy+az*dz)/(dx*dx+dy*dy+dz*dz);
  expect(u).toBeGreaterThan(.12);expect(u).toBeLessThan(.88);
  expect(Math.hypot(ax-dx*u,ay-dy*u,az-dz*u)).toBeLessThan(arrow.radius);
});
it('偏线、没有真霜、太早或太晚，以及没有真第三受体的导线不吞旧箭',()=>{
  // Keep the established independent negative lanes; they are not a shift
  // of the successful cast replay, and still put a real arrow into the player.
  const legacy:Case={walk:50,row:45,e:204,dir:'KeyW',q:223,r:272};
  const plans=[
    {...legacy,row:41},{...legacy,e:-1},{...legacy,r:266},{...legacy,r:281},
    {...legacy,walk:96,row:-42,e:394,q:425,r:461,dir:undefined},
  ];
  expect(plans.map(p=>{
    const a=play(p);expect(a.cut).toEqual([]);expect(a.snaps).toEqual([]);
    expect(a.hurt.map(({e})=>[e.actorId,e.moveId,e.amount])).toEqual([['kiln/mob1','cinderbow-0',15]]);
    return a.arcs.length;
  })).toEqual([1,1,3,3,2]);
});

function renderWire(event:CombatEvent,time:number,full=false){
  const m=new StarterMageSignatures(),lines:number[][][]=[],draw:number[][][]=[];
  let path:number[][]=[];
  const g={
    lineStyle(){return g;},fillStyle(){return g;},beginPath(){path=[];return g;},
    moveTo(x:number,y:number){path.push([x,y]);return g;},lineTo(x:number,y:number){path.push([x,y]);return g;},
    strokePath(){lines.push(path);return g;},fillPath(){draw.push(path);return g;},closePath(){return g;},
  };
  m.consume([event]);m.draw(g as unknown as Parameters<typeof m.draw>[0],{time},{effects:full,reducedFlash:!full});
  return {lines,draw};
}
it('截弧火花只读真截箭收据、钉在正飞弹的实际 x/y−z；高低效果都无鬼影',()=>{
  const c=play(base).cut[0].e,g=[c.x!,c.y!-c.z!];
  for(const full of [false,true]){
    const z=renderWire(c,c.time,full);
    expect(z.lines.slice(0,4).map(v=>v[0])).toEqual([g,g,g,g]);
    expect(z.lines.flat().every(([x,y])=>Math.abs(x-g[0])<14&&Math.abs(y-g[1])<14)).toBe(true);
    expect(z.draw).toHaveLength(1);
    expect(renderWire(c,c.time-.001,full)).toEqual({lines:[],draw:[]});
    expect(renderWire(c,c.time+.18,full)).toEqual({lines:[],draw:[]});
    for(const e of [{...c,kind:'bow-cut'},{...c,type:'hit' as const},{...c,data:{arrow:0}}])
      expect(renderWire(e,c.time,full)).toEqual({lines:[],draw:[]});
  }
  expect(content.skills.spark_chain.description).toContain('代价是放弃第三跳');
});

it('炭窑仅实际截箭点响短脆裂，两种真接触保留原导线/伤，不给预报、空线或静音附加音',()=>{
 for(const [o,t,id] of [[base,303,7],[{...base,q:-1},301,7]] as const){
  const a=play(o),e=a.cut[0].e;
  expect([a.cut[0].t,e.data?.arrow]).toEqual([t,id]);
  expect(a.snaps.map(r=>r[0])).toEqual([t]);
  const dx=e.x!-a.feet[t][0],dy=(e.y!-a.feet[t][1])*1.6,
    dist=Math.max(.42,1/(1+Math.max(0,Math.hypot(dx,dy)-38)/220)),pan=Math.max(-.82,Math.min(.82,dx/190));
  expect(a.snaps[0][1]).toEqual([5685,2760,.049,.077*dist,1.90,pan]);
  // The field still ticks all three slots; the arrow spends the last one.
  // A failed arc search (or spent relay) never plays normal arc thunder.
  const field=a.events.filter(({e})=>e.type==='zone'&&e.moveId==='spark_chain'&&e.kind==='chain'&&e.phase==='pulse');
  expect(field).toHaveLength(3);
  for(const {t:beat} of field){
   const real=Number(a.arcs.some(v=>v.t===beat));
   expect(a.heard.get(beat)?.noise.filter(v=>v[0]===5200).length??0).toBe(real);
   expect(a.heard.get(beat)?.note.filter(v=>v[0]===640).length??0).toBe(real);
  }
  expect(a.events.some(x=>x.t===t&&x.e.type==='hit'&&x.e.targetId===e.targetId)).toBe(false);
 }
 const a=play(base),full=play(base,{...low,effects:true,reducedFlash:false,reducedShake:false}),muted=play(base,{...low,muted:true});
 expect(full.events).toEqual(a.events);expect(full.heard).toEqual(a.heard);
 expect(muted.events).toEqual(a.events);expect(muted.heard.size).toBe(0);expect(muted.ready).toBe(0);
});
