import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/tidalwell-steps-first-earned-harpoon.raw.json',import.meta.url));
const spear='steps/mob0',guard='steps/mob2',move='harpooner-0',holding='挡在叉手前';
type Edge=readonly [number,string,boolean];
const base:Edge[]=[[0,'KeyD',true],[117,'KeyD',false],[287,'KeyD',true],[287,'KeyS',true]];
const flank:Edge[]=[...base,[287,'KeyK',true],[288,'KeyK',false],[291,'KeyS',false],[313,'KeyD',false],
  [314,'KeyA',true],[314,'KeyJ',true],[316,'KeyA',false],[316,'KeyJ',false]];
const front:Edge[]=[...base,[290,'KeyD',false],[299,'KeyS',false],[314,'KeyJ',true],[316,'KeyJ',false]];
function play(tape:Edge[]){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('81c3139b52e421df6726a357403e4e788aa3e0b3bfeb3a4e57e2c5feb04d3769');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.currentRoom()?.key,c.state.runCounter+17]).toEqual(['mage','standard','steps',20]);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  const cp=c.checkpoint();if(cp)s.restore(cp);
  const k=new InputController(new EventTarget() as Window),p=s.player,g=s.enemies.find(x=>x.uid===guard)!,h=s.enemies.find(x=>x.uid===spear)!;
  expect([p.hp,g.hp,h.hp]).toEqual([364,270,170]);
  const journal:(CombatEvent&{tick:number})[]=[];
  const frames=Array.from({length:356},(_,tick)=>{
    for(const [at,key,on] of tape)if(at===tick)k.setKey(key,on);
    s.update(1/60,k.sample());
    for(const e of s.drainEvents())journal.push({...e,tick});
    return {p:{x:p.x,y:p.y,z:p.z,hp:p.hp,dir:p.dir},g:{x:g.x,y:g.y,dir:g.dir,state:g.aiState,pose:g.pose,action:g.action?.id,half:body(g).x,opening:g.statuses.opening||0},
      h:{phase:h.action?.phase,id:h.action?.id}};
  });
  k.dispose();s.dispose();
  return {frames,journal,shots:journal.filter(e=>e.actorId===spear&&e.type==='projectile'&&e.moveId===move),
    hits:journal.filter(e=>e.type==='hit'&&e.targetId===guard&&e.actorId==='player'),
    hurt:journal.filter(e=>e.type==='hit'&&e.targetId==='player')};
}
it('真井阶第二支叉已锁，侧闪穿盾反身 J 才能趁敌方分工打到实体背面',()=>{
  const r=play(flank),hit=r.hits[0],f=r.frames[321],start=r.frames[286].g;
  expect(r.hurt).toEqual([]);
  expect(r.journal.some(e=>e.actorId==='player'&&e.moveId==='mage_blink'&&e.phase==='start'&&e.tick===287)).toBe(true);
  expect(r.hits).toMatchObject([{tick:321,moveId:'mage_spark',amount:35,data:{blocked:false,opening:false}}]);
  expect(r.frames[286].h).toMatchObject({phase:'startup',id:move});
  expect(start.state).not.toBe(holding);
  expect(f.g).toMatchObject({dir:-1,state:holding,pose:'idle',opening:0});
  expect(f.p.x-f.g.x).toBeGreaterThan(f.g.half+20);
  expect(f.p.dir).toBe(-1);expect(f.h).toMatchObject({phase:'startup',id:move});
  expect([f.g.x,f.g.y]).toEqual([start.x,start.y]);
  expect(r.shots.map(x=>[x.tick,x.targetX,x.targetY])).toEqual([[81,346.9499999999997,445],[331,688.8499999999991,445]]);
});
it('同一首段不穿盾，真正面仍挡；护叉不取消浮灵的实伤或后方投掷',()=>{
  const r=play(front),f=r.frames[319];
  expect(r.hits).toMatchObject([{tick:319,moveId:'mage_spark',amount:13,data:{blocked:true,opening:false}}]);
  expect(f.p.x-f.g.x).toBeLessThan(-f.g.half);
  expect(f.g).toMatchObject({dir:-1,opening:0});expect(f.p.dir).toBe(1);
  expect(r.hurt.map(e=>[e.tick,e.moveId,e.amount])).toEqual([[299,'drownedglider-0',25]]);
  expect(r.shots.map(e=>e.tick)).toEqual([81,334]);
});
it('第一支叉没有前卫就不凭空站定，第二支离手后停止护叉并再次面对对手',()=>{
  const r=play(flank);
  expect(r.frames.slice(0,287).some(f=>f.g.state===holding)).toBe(false);
  expect(r.frames[287].g.state).toBe(holding);expect(r.frames[287].h.phase).toBe('startup');
  expect(r.frames[339].g).toMatchObject({dir:1,action:'brineknight-0'});
  expect(r.frames.slice(331).some(f=>f.g.state===holding)).toBe(false);
});
