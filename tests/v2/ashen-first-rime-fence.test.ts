import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent,CombatSnapshot,ProjectileViewState,VisualSettings,ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));
const raw=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url));
type Plan={advance:number;depth:number;cast:number;end:number;aim?:'KeyW'|'KeyS';jump?:number;spark?:number;omit?:true};
const dog:Plan={advance:94,depth:0,cast:111,end:270,aim:'KeyS'};
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
type Noise=readonly [from:number,to:number,seconds:number,gain:number,q?:number,pan?:number];
type Note=readonly [from:number,to:number,seconds:number,gain:number,w?:OscillatorType,delay?:number];
function play(o:Plan,settings=low){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.dungeon,c.currentRoom()?.key]).toEqual(['mage',1,'standard','rootcourt','path']);
  expect(c.currentBook().equipped[1]).toBe('rime_bolt');
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:c.state.difficulty,seed:c.state.runCounter+17,
    width:c.currentRoom()!.width||1280,training:false,spawn:{x:176,y:445}});
  if(c.checkpoint())s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),events:{t:number;e:CombatEvent}[]=[],frames=[];
  const audio=new Soundscape({} as never),mix=audio as unknown as {
    ready():boolean;rustle(...x:Noise):void;note(...x:Note):void
  };
  const ready=vi.spyOn(mix,'ready').mockReturnValue(true),noise=vi.spyOn(mix,'rustle').mockImplementation(()=>{}),
    tone=vi.spyOn(mix,'note').mockImplementation(()=>{});
  const sounds=new Map<number,{f:Noise[];n:Note[]}>();
  const tap=(n:string)=>{i.setKey(n,true);i.setKey(n,false);};
  const snap=()=>{
    const h=s.enemies.find(e=>e.uid==='path/mob1')!;
    const frame=s.snapshot,wall=frame.zones.find(z=>z.kind==='ice-fence'),needle=frame.projectiles.find(b=>b.team==='player'&&b.kind==='bolt'&&b.element==='frost');
    return {x:s.player.x,y:s.player.y,z:s.player.z,mp:s.player.mana,cd:s.player.cooldowns.rime_bolt||0,
      dog:{x:h.x,y:h.y,hp:h.hp,action:h.action?.id,phase:h.action?.phase,frost:h.statuses.skillFrost||0,inv:h.invulnerable},
      wall:wall&&{...wall},needle:needle&&{...needle}};
  };
  try{
    if(o.advance)i.setKey('KeyD',true);
    if(o.depth)i.setKey(o.depth>0?'KeyS':'KeyW',true);
    for(let t=0;t<o.end&&!s.player.dead;t++){
      if(t===o.advance)i.setKey('KeyD',false);
      if(o.depth&&t===Math.abs(o.depth))i.setKey(o.depth>0?'KeyS':'KeyW',false);
      if(t===o.cast){
        if(o.aim)i.setKey(o.aim,true);
        if(!o.omit)tap('KeyE');
        if(o.aim)i.setKey(o.aim,false);
      }
      if(t===o.jump)tap('Space');if(t===o.spark)tap('KeyR');
      const pre=snap();s.update(1/60,i.sample());frames.push({pre,post:snap()});
      const batch=s.drainEvents();noise.mockClear();tone.mockClear();
      audio.consume(batch,settings,s.snapshot.player);
      if(noise.mock.calls.length||tone.mock.calls.length)sounds.set(t,{f:noise.mock.calls.slice(),n:tone.mock.calls.slice()});
      for(const e of batch){
        if(e.type==='kill'){
          const enemy=s.enemies.find(x=>x.uid===e.targetId);
          if(enemy)c.recordKill(enemy.uid,enemy.definitionId);
        }
        events.push({t,e});
      }
    }
  }finally{i.dispose();s.dispose();audio.destroy();}
  const of=(f:(e:CombatEvent)=>boolean)=>events.filter(({e})=>f(e));
  const marks=of(e=>e.kind==='ice-fence'&&e.type==='zone');
  const shots=of(e=>e.moveId==='rime_bolt'&&e.type==='projectile');
  const hit=(m:string)=>of(e=>e.moveId===m&&e.type==='hit'&&e.actorId==='player').map(({t,e})=>[t,e.targetId,e.amount,!!e.data?.secondary]);
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(({t})=>t>=o.cast).map(({t,e})=>[t,e.moveId,e.amount]);
  return {events,frames,marks,shots,hit,hurt,sounds,ready:ready.mock.calls.length,
    at:(t:number)=>sounds.get(t)??{f:[],n:[]}};
}
it('正式第一战：北侧漏过犬扑；南侧则脚位真实穿栏才碎冰、打断且可被雷消费',()=>{
  const a=play(dog),wrong=play({...dog,aim:'KeyW'}),empty=play({...dog,omit:true}),combo=play({...dog,spark:146});
  expect(a.frames.slice(0,111)).toEqual(wrong.frames.slice(0,111));
  expect(a.frames[111].pre).toEqual(wrong.frames[111].pre);
  expect(empty.frames[111].post.mp-a.frames[111].post.mp).toBeCloseTo(11,8);
  expect(a.frames[111].post.cd).toBeCloseTo(3.3,8);
  expect(a.shots).toEqual([]);
  expect(a.marks.map(({t,e})=>[t,e.phase,e.targetId])).toEqual([[116,'mark',undefined],[140,'shatter','path/mob1']]);
  expect(a.frames[116].post.wall?.active).toBe(false);expect(a.frames[122].post.wall?.active).toBe(true);
  const wall=a.frames[139].post.wall!;
  expect(a.frames[139].post.dog).toMatchObject({action:'thornhound-0',phase:'active',hp:78});
  expect(a.frames[139].post.dog.x).toBeGreaterThan(wall.x);
  expect(a.frames[140].post.dog.x).toBeLessThan(wall.x);
  expect(a.frames[140].post.wall).toBeUndefined();
  expect(a.frames[140].post.dog).toMatchObject({action:undefined,hp:42,frost:1});
  expect(a.hit('rime_bolt')).toEqual([[140,'path/mob1',36,false]]);
  expect(a.hurt).toEqual([[254,'ashbone-1',12]]);
  expect(wrong.marks.map(({e})=>e.phase)).toEqual(['mark']);expect(wrong.hit('rime_bolt')).toEqual([]);
  expect(wrong.hurt).toEqual([[148,'thornhound-0',18],[243,'ashbone-1',12]]);
  expect(wrong.frames.at(-1)?.post.wall).toBeUndefined();
  expect(combo.hit('spark_chain')).toEqual([[162,'path/mob1',27,false],[170,'path/mob1',14,true]]);
  expect(combo.frames[162].post.dog.frost).toBe(0);
});
it('原直针保留贯穿；布栏并非附送冰针，在空中也不能伪造落地冰栏',()=>{
  const alt={advance:24,depth:23,cast:217,end:350};
  const line=play(alt),trap=play({...alt,aim:'KeyS'}),air=play({...dog,jump:102});
  expect(line.frames.slice(0,217)).toEqual(trap.frames.slice(0,217));
  expect(line.marks).toEqual([]);
  expect(line.shots).toHaveLength(1);
  expect(line.hit('rime_bolt')).toEqual([[223,'path/mob0',40,false]]);
  expect(trap.shots).toEqual([]);
  expect(trap.hit('rime_bolt')).toEqual([[291,'path/mob1',36,false]]);
  expect(line.hurt).toEqual([[301,'thornhound-0',18]]);expect(trap.hurt).toEqual([]);
  expect(air.frames[111].pre.z).toBeGreaterThan(50);
  expect(air.shots).toHaveLength(1);expect(air.marks).toEqual([]);
});
it('关友方特效也画真实110纵深与透明冰棱；只消费真实踏碎事件',()=>{
  const a=play(dog),b=play({...dog,aim:'KeyW'}),z=a.frames[138].post.wall!;
  const lines:number[][]=[],polys:number[][]=[];
  const ink={lineStyle(){return this;},fillStyle(){return this;},beginPath(){return this;},
    moveTo(x:number,y:number){polys.push([x,y]);return this;},
    lineTo(x:number,y:number){polys.push([x,y]);return this;},
    closePath(){return this;},fillPath(){return this;},strokePath(){return this;},
    lineBetween(...pts:number[]){lines.push(pts);return this;}};
  const view=Object.assign(Object.create(CombatEffects.prototype),{ground:ink,settings:{effects:false,reducedFlash:true,reducedShake:true,muted:true},iceBreaks:[]}) as
    {drawField(z:ZoneViewState,frame:Pick<CombatSnapshot,'time'>,ids:Set<number>):void;consume(events:CombatEvent[]):void;iceBreaks:{x:number;y:number;time:number}[]};
  view.drawField(z,{time:0},new Set());
  expect(z.depth*2).toBe(110);
  expect(lines).toContainEqual([z.x,z.y-z.depth,z.x,z.y+z.depth]);
  expect(polys).toHaveLength(30); // five outlined ice facets, each with a glint
  view.consume(b.marks.map(({e})=>e));expect(view.iceBreaks).toEqual([]);
  view.consume(a.marks.map(({e})=>e));
  expect(view.iceBreaks).toEqual([{x:a.marks[1].e.x,y:a.marks[1].e.y,time:a.marks[1].e.time}]);
});

const frostVoices=[4525,1015,3485];
const tune=(a:ReturnType<typeof play>)=>[...a.sounds].flatMap(([t,v])=>v.f.filter(r=>frostVoices.includes(r[0])).map(r=>[t,r[0]]));
it('E 直冰针只响实出杖，两个真布栏只响结冰；南线实际同拍伤犬才有裂响',()=>{
  const south=play(dog),north=play({...dog,aim:'KeyW'}),none=play({...dog,omit:true});
  expect(south.events.filter(e=>e.t<111)).toEqual(north.events.filter(e=>e.t<111));
  expect(tune(south)).toEqual([[116,1015],[140,3485]]);
  expect(tune(north)).toEqual([[116,1015]]);
  expect(tune(none)).toEqual([]);
  expect(south.at(116).f.map(f=>f[0])).not.toContain(3400);
  expect(south.at(116).n).toEqual([]);
  expect(south.frames[116].post.wall?.active).toBe(false);
  expect(south.frames[122].post.wall?.active).toBe(true);
  expect(tune(south).some(([t])=>t===122)).toBe(false);
  expect(north.frames.at(-1)?.post.wall).toBeUndefined();
  const crush=south.events.filter(({t,e})=>t===140&&e.moveId==='rime_bolt').map(({e})=>[e.type,e.phase,e.targetId,e.amount]);
  expect(crush).toEqual([['hit',undefined,'path/mob1',36],['zone','shatter','path/mob1',undefined]]);
  for(const [t,f] of [[116,1015],[140,3485]]){
    const basis=south.events.find(v=>v.t===t&&v.e.kind==='ice-fence')!.e;
    const sample=south.at(t).f.find(r=>r[0]===f)!;
    expect(sample[5]).toBeCloseTo((basis.x!-south.frames[t].post.x)/190,8);
  }
  expect(south.at(140).n.map(a=>a[0])).toContain(156);

  const line=play({advance:24,depth:18,cast:205,end:330}),air=play({...dog,jump:102});
  for(const a of [line,air]){
    const shot=a.shots[0].t;
    expect(tune(a)).toEqual([[shot,4525]]);
    expect(a.at(shot).f).toContainEqual([4525,1915,.068,.089,1.92]);
    expect(a.at(shot).f.map(v=>v[0])).not.toContain(3400);
    expect(a.at(shot).n.map(v=>v[0]).filter(f=>[1340,2370].includes(f))).toEqual([]);
  }
  expect(line.hit('rime_bolt')).toEqual([[211,'path/mob0',40,false]]);
});
it('晚 E 扣费后真被截停不造栏，低 FX、减闪和静音不改变任何事件',()=>{
 const o:Plan={advance:0,depth:0,cast:196,end:221,aim:'KeyS'},stopped=play(o);
 expect(stopped.events.find(({e})=>e.moveId==='rime_bolt'&&e.phase==='start')?.t).toBe(196);
 expect(stopped.frames[196].pre.mp-stopped.frames[196].post.mp).toBeCloseTo(11,8);
 expect(stopped.events.find(({e})=>e.moveId==='rime_bolt'&&e.phase==='interrupted')?.t).toBe(197);
 expect(stopped.hurt).toEqual([[197,'ashbone-0',14]]);
 expect(stopped.shots).toEqual([]);expect(stopped.marks).toEqual([]);expect(tune(stopped)).toEqual([]);
 const a=play(dog),full=play(dog,{...low,effects:true,reducedFlash:false,reducedShake:false}),mute=play(dog,{...low,muted:true});
 expect(full.events).toEqual(a.events);expect(full.sounds).toEqual(a.sounds);
 expect(mute.events).toEqual(a.events);expect(mute.sounds.size).toBe(0);expect(mute.ready).toBe(0);
});
it('与柴刀同拍真实出杖或结栏，原敌声和受击声都不被换掉',()=>{
 const edge:Plan={advance:0,depth:0,cast:192,end:207},idle=play({...edge,omit:true}),r=play(edge),wall=play({...edge,aim:'KeyS'}),t=197;
 expect(r.shots[0].t).toBe(t);
 expect(wall.marks.map(({t,e})=>[t,e.phase])).toEqual([[t,'mark']]);
 expect(r.hit('rime_bolt')).toEqual([[t,'path/mob0',36,false]]);
 expect(wall.hit('rime_bolt')).toEqual([]);
 for(const a of [r,wall]){
  expect(a.hurt[0]).toEqual([t,'ashbone-0',14]);
  expect(a.at(t).n.slice(0,idle.at(t).n.length)).toEqual(idle.at(t).n);
  const other=a.at(t).f.filter(x=>!frostVoices.includes(x[0]));
  const old=idle.at(t).f,src=a.events.find(x=>x.t===t&&x.e.moveId==='ashbone-0'&&x.e.phase==='strike')!.e,
    spot=a.frames[t].post,d=Math.hypot(src.x!-spot.x,(src.y!-spot.y)*1.6);
  expect([...other[0].slice(0,3),...other[0].slice(4)]).toEqual([...old[0].slice(0,3),...old[0].slice(4)]);
  expect(other[0][3]).toBeCloseTo(.121*.30*Math.max(.42,1/(1+Math.max(0,d-38)/220)),8);
  expect(other.slice(1,old.length)).toEqual(old.slice(1));
  expect(a.at(t).f.filter(x=>frostVoices.includes(x[0]))).toHaveLength(1);
  expect(other.length-idle.at(t).f.length).toBe(a===r?1:0);
  expect(a.at(t).n.slice(idle.at(t).n.length).map(n=>n[0])).toEqual(a===r?[447,156,1800]:[]);
 }
});

it('低效果真 E 也有窄冰针；穿过两敌继续、失活即无，只有真实冰栏占纵深',()=>{
  const firing=play({advance:0,depth:0,cast:24,end:109}),wall=play(dog),air=play({...dog,jump:102});
  expect(firing.hit('rime_bolt')).toEqual([[39,'path/mob0',36,false],[67,'path/mob1',36,false]]);
  expect(firing.frames[39].post.needle?.starterRimeNeedle).toBe(true);
  expect(firing.frames[67].post.needle?.starterRimeNeedle).toBe(true);
  const timeout=firing.frames.findIndex((f,i)=>i>67&&f.post.needle===undefined);
  expect(timeout).toBeGreaterThan(90);expect(firing.frames[timeout-1].post.needle?.life).toBeGreaterThan(0);
  expect(wall.frames.every(f=>f.post.needle===undefined)).toBe(true);
  expect(air.frames[116].post.needle?.starterRimeNeedle).toBe(true);
  expect(air.frames[116].post.wall).toBeUndefined();
  function points(shot:ProjectileViewState,effects:boolean){
    const ops:Array<[string,...number[]]>=[];
    const ink=new Proxy({},{get:(_target,op)=>(...a:number[])=>{ops.push([String(op),...a]);return ink;}});
    const images=new Set<number>();
    const render=Object.assign(Object.create(CombatEffects.prototype),{ink,settings:{effects,reducedFlash:true}}) as
      {drawShot(b:ProjectileViewState,live:Set<number>,dt:number):void};
    render.drawShot(shot,images,1/60);expect(images.size).toBe(0);
    return ops;
  }
  for(const sample of [firing.frames[29],firing.frames[40],air.frames[116]]){
    const b=sample.post.needle!;
    const low=points(b,false),full=points(b,true);
    expect(low.filter(c=>c[0]==='fillPath')).toHaveLength(2);
    expect(full.slice(0,low.length)).toEqual(low);
    const front=low.find(c=>c[0]==='moveTo')!;
    const r=b.radius*.96,a=b.rotation!;
    expect(front[1]).toBeCloseTo(b.x+r*Math.cos(a),8);
    expect(front[2]).toBeCloseTo(b.y-b.z+r*Math.sin(a),8);
    expect(points({...b,life:0},false)).toEqual([]);
  }
});
