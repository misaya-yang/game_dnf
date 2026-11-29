import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-kiln-frost-mark.raw.json',import.meta.url));
type Plan={walk:number;row:number;eAt:number;rAt:number;end:number;diag?:true};
const early:Plan={walk:23,row:0,eAt:25,rAt:60,end:176};
const later:Plan={walk:84,row:-34,eAt:337,rAt:384,end:500};
function play(plan:Plan,manual:boolean){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('b853f7325a980426b0673b538dbaaba28fa79b32d9f1886ec45762b562274c41');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.currentRoom()?.key]).toEqual(['mage',1,'standard','kiln']);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:'standard',seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),events:{t:number;e:CombatEvent}[]=[],frames=[];
  const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
  const read=()=>{
    const s0=s.snapshot,p=s0.player;
    return {time:s0.time,x:p.x,y:p.y,hp:p.hp,mp:p.mana,inv:p.invulnerable,phase:p.action?.phase,
      cd:p.cooldowns.spark_chain||0,foes:s0.enemies.map(e=>({x:e.x,y:e.y,hp:e.hp,phase:e.action?.phase,action:e.action?.id,
        elapsed:e.action?.elapsed,draw:e.action?.startup,frost:e.statuses.skillFrost||0})),
      warns:s0.zones.filter(z=>z.kind==='tell-bolt').map(z=>z.owner),
      inFlight:s0.projectiles.filter(z=>z.team==='enemy').map(z=>({owner:z.owner,id:z.id}))};
  };
  try{
    if(plan.walk)i.setKey('KeyD',true);if(plan.row)i.setKey('KeyW',true);
    for(let t=0;t<plan.end;t++){
      if(t===plan.walk)i.setKey('KeyD',false);if(t===Math.abs(plan.row))i.setKey('KeyW',false);
      if(t===plan.eAt)tap('KeyE');
      if(t===plan.rAt){
        if(plan.diag)i.setKey('KeyS',true);
        if(manual)i.setKey('KeyD',true);tap('KeyR');if(!manual)i.setKey('KeyD',true);
        i.setKey('KeyD',false);if(plan.diag)i.setKey('KeyS',false);
      }
      const pre=read();s.update(1/60,i.sample());const post=read();
      frames.push({pre,post,mpSpend:pre.mp-post.mp});
      events.push(...s.drainEvents().map(e=>({t,e})));
    }
  }finally{i.dispose();s.dispose();}
  const of=(f:(v:CombatEvent)=>boolean)=>events.filter(({e})=>f(e));
  const frost=of(e=>e.type==='hit'&&e.moveId==='rime_bolt').map(({t,e})=>[t,e.targetId,e.amount]);
  const arms=of(e=>e.type==='projectile'&&e.phase==='arc'&&e.moveId==='spark_chain').map(({t,e})=>[t,e.targetId,e.data?.primed,e.data?.conducted]);
  const cut=of(e=>e.type==='action'&&e.phase==='intercept'&&e.moveId==='spark_chain').map(({t,e})=>[t,e.targetId]);
  const shots=of(e=>e.actorId==='kiln/mob1'&&e.moveId==='cinderbow-0'&&e.type==='projectile'&&e.phase==='release').map(({t})=>t);
  const damage=of(e=>e.type==='hit'&&e.moveId==='spark_chain'&&e.actorId==='player').reduce((n,{e})=>n+e.amount!,0);
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(x=>x.t>=plan.rAt).map(({t,e})=>[t,e.actorId,e.moveId,e.amount]);
  return{events,frames,frost,arms,cut,shots,damage,hurt};
}
function matchChoice(p:Plan,plain:ReturnType<typeof play>,manual:ReturnType<typeof play>,arcTick:number){
  expect(plain.frames.slice(0,arcTick)).toEqual(manual.frames.slice(0,arcTick));
  expect(plain.frames[arcTick].pre).toEqual(manual.frames[arcTick].pre);
  const at=plain.frames[p.rAt],draw=at.pre.foes[1];
  expect(at.pre.inv).toBe(0);
  expect(draw.phase).toBe('startup');expect(draw.elapsed!).toBeGreaterThanOrEqual(draw.draw!*.50);
  expect(at.pre.warns).toEqual(['kiln/mob1']);expect(at.pre.inFlight).toEqual([]);
  expect(at.post.cd).toBe(4.5);expect(at.mpSpend).toBeCloseTo(12-6.4/60,6);
  expect(plain.arms[0][0]).toBe(arcTick);expect(manual.arms[0][0]).toBe(arcTick);
  expect(plain.cut).toEqual([]);expect(manual.cut).toEqual([[arcTick,'kiln/mob1']]);
  expect(plain.frames[arcTick].post.warns).toContain('kiln/mob1');expect(manual.frames[arcTick].post.warns).not.toContain('kiln/mob1');
}
it('首访炭窑：已有真霜标，朝待发的弓手放电才先截箭，不把霜标、跳距或干净闪避一并送掉',()=>{
  const plain=play(early,false),manual=play(early,true);matchChoice(early,plain,manual,69);
  expect(plain.frost).toEqual([[36,'kiln/mob0',36]]);expect(manual.frost).toEqual(plain.frost);
  expect(plain.arms).toEqual([[69,'kiln/mob0',true,false]]);expect(manual.arms).toEqual([[69,'kiln/mob1',false,false]]);
  expect([plain.frames[69].post.foes[0].frost,manual.frames[69].post.foes[0].frost]).toEqual([0,1]);
  expect([plain.damage,manual.damage]).toEqual([41,27]);
  expect(plain.shots).toEqual([94]);expect(manual.shots).toEqual([]);
  expect(plain.hurt).toEqual([[162,'kiln/mob1','cinderbow-0',15]]);expect(manual.hurt).toEqual([]);
});
it('两只亡卒已经压身时，先截弓会少传两跳，还要面对两次原本被压掉的近攻',()=>{
  const plain=play(later,false),manual=play(later,true);matchChoice(later,plain,manual,393);
  expect(manual.frost).toEqual([[342,'kiln/mob2',36]]);
  expect(plain.arms).toEqual([[393,'kiln/mob2',true,false],[405,'kiln/mob0',false,true],[415,'kiln/mob2',false,false]]);
  expect(manual.arms).toEqual([[393,'kiln/mob1',false,false]]);
  expect([plain.damage,manual.damage]).toEqual([63,27]);
  expect(plain.hurt).toEqual([[458,'kiln/mob1','cinderbow-0',15]]);
  expect(manual.hurt).toEqual([[450,'kiln/mob2','ashbone-0',14],[491,'kiln/mob0','ashbone-0',14]]);
});
it('尚未拉满、斜向、已射出时都不抢霜；没霜标仍保留原本的截箭',()=>{
  for(const plan of [{...early,rAt:58},{...early,diag:true as const},{...early,rAt:99}]){
    const manual=play(plan,true),plain=play(plan,false);
    expect(manual.events).toEqual(plain.events);expect(manual.frames).toEqual(plain.frames);
    expect(manual.cut).toEqual([]);expect(manual.arms[0][1]).toBe('kiln/mob0');
    if(plan.rAt===99){
      expect(manual.frames[99].pre.inFlight).toEqual([{owner:'kiln/mob1',id:3}]);
      expect(manual.frames[108].post.inFlight).toEqual([{owner:'kiln/mob1',id:3}]);
    }
  }
  const n={...early,eAt:-1},automatic=play(n,false),explicit=play(n,true);
  expect(explicit.events).toEqual(automatic.events);expect(explicit.frames).toEqual(automatic.frames);
  expect(automatic.cut).toEqual([[69,'kiln/mob1']]);
});
