import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {foeClip} from '../../src/game/animation/foeRig';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-rootcourt-hollow-entry.raw.json',import.meta.url));
const root='hollow/mob0',move='rootguard-0';
type Edge=readonly [number,string,boolean];
const counter:Edge[]=[
  [0,'KeyD',true],[0,'KeyW',true],[1,'KeyW',false],[72,'KeyW',true],[90,'KeyD',false],[103,'KeyW',false],
  [135,'KeyS',true],[159,'KeyJ',true],[163,'KeyS',false],[172,'KeyS',true],[173,'KeyS',false],
];

function play(tape:Edge[]){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ae363990d50b9b8ba624735fbac6299deb33ddd3aa01f4f6451121f7d357dc5d');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.visited]).toEqual(['swordsman','standard',2,['path','kiln','hollow']]);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  s.restore(c.checkpoint()!);
  const k=new InputController(new EventTarget() as Window),g=s.enemies[0];
  expect([g.uid,g.hp,s.player.hp]).toEqual([root,245,229]);
  const events:(CombatEvent&{tick:number})[]=[];
  const frames=Array.from({length:226},(_,tick)=>{
    for(const [at,key,on] of tape)if(at===tick)k.setKey(key,on);
    s.update(1/60,k.sample());
    for(const e of s.drainEvents())events.push({...e,tick});
    return {time:s.snapshot.time,phase:g.action?.phase,opening:g.statuses.opening||0,pose:g.pose,
      poseTime:g.poseTime,clip:foeClip(g,'shield'),hp:s.player.hp};
  });
  k.dispose();s.dispose();
  const foe=events.filter(e=>e.actorId===root&&e.type==='action'&&e.moveId===move);
  const hits=events.filter(e=>e.type==='hit'&&e.targetId===root&&e.actorId==='player');
  const hurt=events.filter(e=>e.type==='hit'&&e.targetId==='player');
  return {frames,foe,hits,hurt};
}

it('真首次树洞：侧步让盾击落空，普通攻击的真实受击表现不提前重置盾防',()=>{
  const x=play(counter),outside=play(counter.filter(e=>e[1]!=='KeyJ'));
  expect(x.foe.slice(0,3).map(e=>[e.tick,e.phase,e.duration])).toEqual([[71,'windup',1.026],[133,'strike',undefined],[142,'opening',.83]]);
  expect(x.hurt).toEqual([]);
  expect(x.hits.map(e=>[e.tick,e.moveId,e.amount,e.data?.opening,e.data?.blocked])).toEqual([
    [162,'ground_1',33,true,false],[173,'ground_2',37,true,false],[185,'ground_3',42,true,false],
    [200,'ground_4',11,false,true],[214,'ground_5',12,false,true],
  ]);
  expect(x.frames[162]).toMatchObject({phase:'recovery',pose:'hurt',clip:'hurt'});
  expect(x.frames[166].poseTime).toBeGreaterThan(x.frames[162].poseTime);
  expect(x.frames[172]).toMatchObject({phase:'recovery',pose:'recover',clip:'attack'});
  // Keep the absolute authored recovery: the three real hits add wall ticks
  // through ordinary hitstop, not simulation time to the shield's commitment.
  const rebrace=(f:typeof x.frames)=>f.slice(143).find(e=>!e.phase&&e.opening===0)!;
  expect(rebrace(x.frames).time).toBeCloseTo(3.30,8);
  expect(rebrace(x.frames).time).toBe(rebrace(outside.frames).time);
  expect(x.foe.slice(3).some(e=>e.phase==='windup'&&e.time<rebrace(x.frames).time)).toBe(false);
});
it('不换道依旧吃原盾击，命中不可领取落空破绽',()=>{
  const x=play([[0,'KeyD',true],[0,'KeyW',true],[1,'KeyW',false],[72,'KeyD',false]]);
  expect(x.foe.slice(0,2).map(e=>[e.tick,e.phase])).toEqual([[71,'windup'],[133,'strike']]);
  expect(x.foe.filter(e=>e.phase==='opening')).toEqual([]);
  expect(x.hurt.map(e=>[e.tick,e.moveId,e.amount])).toEqual([[133,move,23]]);
  expect(x.hits).toEqual([]);
});
it('同一条躲路等到原破绽结束，真正面晚攻仍架盾',()=>{
  const x=play([...counter.filter(e=>e[1]!=='KeyJ'),[197,'KeyJ',true],[202,'KeyJ',false]]);
  expect(x.foe.find(e=>e.phase==='opening')).toMatchObject({tick:142,duration:.83});
  expect(x.hurt).toEqual([]);
  expect(x.hits).toMatchObject([{tick:200,moveId:'ground_1',amount:9,data:{opening:false,blocked:true}}]);
});
