import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {laneDistance} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

const front='kiln/mob0',bow='kiln/mob1',rear='kiln/mob2',dt=1/60;
function kiln(r?:number,end=190){
  const raw=readFileSync(new URL('./fixtures/first-mage-kiln-frost-mark.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe('b853f7325a980426b0673b538dbaaba28fa79b32d9f1886ec45762b562274c41');
  const c=new Campaign(JSON.parse(raw),null),s=c.state;
  expect([s.classId,s.level,s.difficulty,s.run?.dungeon,s.run?.room]).toEqual(['mage',1,'standard','rootcourt','kiln']);
  const sim=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},enemies:c.spawns(),
    difficulty:s.difficulty,seed:s.runCounter+17});
  sim.restore(s.run!.checkpoint!);
  const input=new InputController(new EventTarget() as Window),log:CombatEvent[]=[];
  const point=(id:string)=>{
    const f=sim.enemies.find(e=>e.uid===id)!;
    return [f.statuses.slow||0,f.statuses.slowPower||0,f.statuses.skillFrost||0];
  };
  const frames:Array<{time:number;front:number[];rear:number[];eCooldown:number;mana:number}>=[];
  try{
    for(let n=0;n<=end;n++){
      // Short normal approach keeps the bow beyond the ordinary 175px hop.
      if(n===9)input.setKey('KeyD',true);if(n===27)input.setKey('KeyD',false);
      const k=n===0?'KeyE':n===69||n===89?'KeyJ':n===r?'KeyR':null;
      if(k){input.setKey(k,true);input.setKey(k,false);}
      sim.update(dt,input.sample());
      log.push(...sim.drainEvents());
      frames.push({time:sim.snapshot.time,front:point(front),rear:point(rear),eCooldown:sim.player.cooldowns.rime_bolt||0,mana:sim.player.mana});
    }
  }finally{sim.dispose();input.dispose();}
  return {frames,log};
}
const actual=(log:CombatEvent[],move:string)=>log.filter(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId===move&&!e.data?.secondary);
const arcs=(log:CombatEvent[])=>log.filter(e=>e.type==='projectile'&&e.moveId==='spark_chain'&&e.phase==='arc');

describe('凝霜针的传导标随真实付费命中到期，不借普攻冰矢的轻霜多活',()=>{
  it('真首访炭窑：一发针前后各中一人，前标先结束，轻霜仍在且后标继续',()=>{
    const g=kiln();
    const paid=actual(g.log,'rime_bolt'),basic=actual(g.log,'mage_twin');
    expect(paid.map(e=>e.targetId)).toEqual([front,rear]);
    expect(basic.every(e=>e.targetId===front)).toBe(true);
    expect(basic).toHaveLength(2);
    expect(basic[0].time-paid[0].time).toBeLessThan(1.65);
    expect(g.frames[142].time-paid[0].time).toBeCloseTo(1.65,8);
    expect(g.frames[142].front.slice(1)).toEqual([.33,1]);
    const f=g.frames[143];
    expect(f.time-paid[0].time).toBeCloseTo(1.65+dt,8);
    expect(f.front[0]).toBeGreaterThan(1);
    expect(f.front.slice(1)).toEqual([.18,0]);
    expect(f.rear.slice(1)).toEqual([.33,1]);
    expect(g.frames[178].rear[2]).toBe(0);
    expect(f.eCooldown).toBeGreaterThan(1);
  });
  it('同前缀迟放R，仍杀正面仍实碎轻霜，但不会靠过期标跨到弓手',()=>{
    const g=kiln(144);
    const landed=actual(g.log,'spark_chain'),arc=arcs(g.log);
    expect(g.frames[144].front).toEqual([expect.any(Number),.18,0]);
    expect(arc).toHaveLength(1);
    expect(arc[0]).toMatchObject({targetId:front,data:{primed:false,conducted:false}});
    expect(landed.map(e=>[e.targetId,e.amount])).toEqual([[front,23]]);
    expect(g.log.filter(e=>e.moveId==='spark_chain'&&e.kind==='shatter'&&e.phase==='pulse')).toHaveLength(1);
    expect(g.log.filter(e=>e.type==='action'&&e.phase==='start'&&e.moveId==='rime_bolt')).toHaveLength(1);
  });
  it('同前缀早放R，当付费标还真在时仍兑现远跨和碎裂，不削真实连携',()=>{
    const g=kiln(102),arc=arcs(g.log);
    expect(arc.map(e=>[e.targetId,e.data?.primed,e.data?.conducted])).toEqual([[front,true,false],[bow,false,true]]);
    expect(actual(g.log,'spark_chain').map(e=>[e.targetId,e.amount])).toEqual([[front,23],[bow,11]]);
    expect(g.log.filter(e=>e.moveId==='spark_chain'&&e.kind==='shatter'&&e.phase==='pulse')).toHaveLength(1);
    const hop=arc[1],span=laneDistance({x:hop.x!,y:hop.y!},{x:hop.targetX!,y:hop.targetY!});
    expect(span).toBeGreaterThan(175);
    expect(span).toBeLessThanOrEqual(227.5);
    expect(g.log.some(e=>e.type==='hit'&&e.targetId==='player')).toBe(false);
  });
});
