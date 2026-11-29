import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent,CombatSnapshot,ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));
const raw=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url));
type Plan={advance:number;depth:number;cast:number;end:number;aim?:'KeyW'|'KeyS';jump?:number;spark?:number;omit?:true};
const dog:Plan={advance:94,depth:0,cast:111,end:270,aim:'KeyS'};
function play(o:Plan){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.dungeon,c.currentRoom()?.key]).toEqual(['mage',1,'standard','rootcourt','path']);
  expect(c.currentBook().equipped[1]).toBe('rime_bolt');
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:c.state.difficulty,seed:c.state.runCounter+17,
    width:c.currentRoom()!.width||1280,training:false,spawn:{x:176,y:445}});
  if(c.checkpoint())s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),events:{t:number;e:CombatEvent}[]=[],frames=[];
  const tap=(n:string)=>{i.setKey(n,true);i.setKey(n,false);};
  const snap=()=>{
    const h=s.enemies.find(e=>e.uid==='path/mob1')!;
    const wall=s.snapshot.zones.find(z=>z.kind==='ice-fence');
    return {x:s.player.x,y:s.player.y,z:s.player.z,mp:s.player.mana,cd:s.player.cooldowns.rime_bolt||0,
      dog:{x:h.x,y:h.y,hp:h.hp,action:h.action?.id,phase:h.action?.phase,frost:h.statuses.skillFrost||0,inv:h.invulnerable},
      wall:wall&&{...wall}};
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
      for(const e of s.drainEvents()){
        if(e.type==='kill'){
          const enemy=s.enemies.find(x=>x.uid===e.targetId);
          if(enemy)c.recordKill(enemy.uid,enemy.definitionId);
        }
        events.push({t,e});
      }
    }
  }finally{i.dispose();s.dispose();}
  const of=(f:(e:CombatEvent)=>boolean)=>events.filter(({e})=>f(e));
  const marks=of(e=>e.kind==='ice-fence'&&e.type==='zone');
  const shots=of(e=>e.moveId==='rime_bolt'&&e.type==='projectile');
  const hit=(m:string)=>of(e=>e.moveId===m&&e.type==='hit'&&e.actorId==='player').map(({t,e})=>[t,e.targetId,e.amount,!!e.data?.secondary]);
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(({t})=>t>=o.cast).map(({t,e})=>[t,e.moveId,e.amount]);
  return {events,frames,marks,shots,hit,hurt};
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
  expect(a.hurt).toEqual([[246,'ashbone-1',12]]);
  expect(wrong.marks.map(({e})=>e.phase)).toEqual(['mark']);expect(wrong.hit('rime_bolt')).toEqual([]);
  expect(wrong.hurt).toEqual([[148,'thornhound-0',18],[241,'ashbone-1',12]]);
  expect(wrong.frames.at(-1)?.post.wall).toBeUndefined();
  expect(combo.hit('spark_chain')).toEqual([[155,'path/mob1',27,false],[161,'path/mob1',14,true]]);
  expect(combo.frames[155].post.dog.frost).toBe(0);
});
it('原直针保留贯穿；布栏并非附送冰针，在空中也不能伪造落地冰栏',()=>{
  const alt={advance:24,depth:18,cast:205,end:340};
  const line=play(alt),trap=play({...alt,aim:'KeyS'}),air=play({...dog,jump:102});
  expect(line.frames.slice(0,205)).toEqual(trap.frames.slice(0,205));
  expect(line.marks).toEqual([]);
  expect(line.shots).toHaveLength(1);
  expect(line.hit('rime_bolt')).toEqual([[210,'path/mob0',40,false]]);
  expect(trap.shots).toEqual([]);
  expect(trap.hit('rime_bolt')).toEqual([[279,'path/mob1',36,false]]);
  expect(line.hurt).toEqual([[287,'thornhound-0',18]]);expect(trap.hurt).toEqual([]);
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
