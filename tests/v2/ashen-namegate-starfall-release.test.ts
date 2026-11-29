import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {laneDistance} from '../../src/game/combat/groundGeometry';
import type {CombatEvent} from '../../src/shared/types';

const dt=1/60,seer='namegate/mob1',starfall='starseer-0',selfRing='starseer-1';
type KeyEdge=[tick:number,key:string,held:boolean];
const hold=(key:string,start:number,stop:number):KeyEdge[]=>[[start,key,true],[stop,key,false]];

function namegate(tape:KeyEdge[],steps=130){
  const raw=readFileSync(new URL('./fixtures/earned-cxrp-sword-before-namegate.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe('2078b6e590cb3e7534a07f08ee2a3aec43a6e86b3e74ea3183e5fbb728798e2c');
  const c=new Campaign(JSON.parse(raw),null);
  expect([c.state.classId,c.state.level,c.state.town,c.state.difficulty,c.state.run,c.state.runCounter]).toEqual(
    ['swordsman',16,'frostwatch','standard',null,5]);
  for(const q of ['q1','q2','q3','q4','q5'])expect(c.missionStatus(q)).toBe('complete');
  expect(c.travelTown('sanctuary')).toBe(true);
  expect(c.acceptQuest('q6','keeper')).toBe(true);
  expect(c.enterDungeon('hollowthrone','standard')).toBe(true);
  const room=c.currentRoom()!;
  expect(room.key).toBe('namegate');
  const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width??1280,difficulty:c.state.difficulty,
    seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  const input=new InputController(new EventTarget() as Window);
  const foe=g.enemies.find(e=>e.uid===seer)!;
  expect(foe.definitionId).toBe('starseer');
  const frames:Array<{foot:{x:number;y:number;z:number};hp:number;invulnerable:boolean;tellActive:boolean|undefined;phase:string|undefined}>=[];
  const events:Array<{t:number;e:CombatEvent}>=[];
  try{
    for(let t=0;t<steps;t++){
      for(const [tick,key,held] of tape)if(tick===t)input.setKey(key,held);
      g.update(dt,input.sample());
      for(const e of g.drainEvents())events.push({t,e});
      const tell=g.snapshot.zones.find(z=>z.owner===seer&&z.kind==='tell-slam');
      frames.push({foot:{x:g.player.x,y:g.player.y,z:g.player.z},hp:g.player.hp,invulnerable:g.player.invulnerable>0,
        tellActive:tell?.active,phase:foe.action?.phase});
    }
  }finally{g.dispose();input.dispose();}
  return {
    frames,events,
    lock:events.find(({e})=>e.actorId===seer&&e.moveId===starfall&&e.type==='action'&&e.phase==='windup')!,
    releases:events.filter(({e})=>e.actorId===seer&&e.moveId===starfall&&e.type==='action'&&e.phase==='strike'),
    pulses:events.filter(({e})=>e.actorId===seer&&e.moveId===starfall&&e.type==='zone'&&e.phase==='pulse'),
    damage:events.filter(({e})=>e.actorId===seer&&e.moveId===starfall&&e.type==='hit'&&e.targetId==='player'),
    blade:events.filter(({e})=>e.actorId==='player'&&e.moveId==='sky_break'&&e.type==='hit'&&e.targetId===seer),
  };
}

const close=[...hold('KeyD',0,115),...hold('KeyS',81,87)];

describe('无名门占星者：锁脚预兆不抢在仍可中断的真实落星前亮或发声',()=>{
  it('真六章首房最后一拍的实中挑月取消落星，连提前一帧的区域音画都不能漏',()=>{
    const early=namegate([...close,...hold('KeyE',114,115)]);
    expect(early.lock.t).toBe(62);
    expect(early.blade.map(({t,e})=>[t,e.amount,e.data?.launched])).toEqual([[121,124,true]]);
    expect(early.releases).toEqual([]);
    expect(early.damage).toEqual([]);
    expect(early.frames[121].tellActive).toBeUndefined();
    expect(early.pulses).toEqual([]);
    expect(early.frames[120]).toMatchObject({phase:'startup',tellActive:false});
  });
  it('同一路迟一拍的挑月仍打中，却不能抹去已经真的落下的星',()=>{
    const late=namegate([...close,...hold('KeyE',115,116)]);
    expect(late.lock.t).toBe(62);
    expect(late.lock.e.targetX).toBeCloseTo(443.383333,5);
    expect(late.lock.e.targetY).toBe(445);
    expect(late.blade.map(({t,e})=>[t,e.amount,e.data?.launched])).toEqual([[122,124,true]]);
    expect(late.releases.map(({t})=>t)).toEqual([121]);
    expect(late.pulses.map(({t})=>t)).toEqual([121]);
    expect(late.pulses[0].e.id).toBeGreaterThan(late.releases[0].e.id);
    expect(late.frames[121]).toMatchObject({phase:'active',tellActive:true});
  });
  it('同一固定圈边相差一拍走位仍是实伤44 / 踩出0，原生第二招波环也仍能命中',()=>{
    const inside=namegate([...hold('KeyD',0,72),...hold('KeyW',96,110)]);
    const outside=namegate([...hold('KeyD',0,72),...hold('KeyW',96,111)]);
    expect(inside.lock.e.targetX).toBe(outside.lock.e.targetX);
    expect(inside.lock.e.targetY).toBe(outside.lock.e.targetY);
    const lock={x:inside.lock.e.targetX!,y:inside.lock.e.targetY!};
    expect(laneDistance(inside.frames[121].foot,lock)).toBeCloseTo(90.811532,5);
    expect(laneDistance(outside.frames[121].foot,lock)).toBeCloseTo(95.514040,5);
    expect(inside.frames[120].invulnerable).toBe(false);
    expect(outside.frames[120].invulnerable).toBe(false);
    expect(inside.frames[121].hp).toBe(536);
    expect(outside.frames[121].hp).toBe(580);
    expect(inside.releases.map(({t})=>t)).toEqual([121]);
    expect(outside.releases.map(({t})=>t)).toEqual([121]);
    expect(inside.damage.map(({t,e})=>[t,e.amount])).toEqual([[121,44]]);
    expect(outside.damage).toEqual([]);
    const second=namegate(hold('KeyD',0,120),310);
    expect(second.events.filter(({e})=>e.actorId===seer&&e.moveId===selfRing&&e.type==='action'&&e.phase==='strike')
      .map(({t})=>t)).toEqual([275]);
    expect(second.events.filter(({e})=>e.actorId===seer&&e.moveId===selfRing&&e.type==='hit'&&e.targetId==='player')
      .map(({t,e})=>[t,e.amount])).toEqual([[292,37]]);
  });
});
