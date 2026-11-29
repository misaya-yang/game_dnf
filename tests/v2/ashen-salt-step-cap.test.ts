import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,ZoneViewState} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/tidalwell-sluice-mage-real-entry.raw.json',import.meta.url));
const move='brineknight-1',foe='sluice/mob0';
type Edge=readonly [number,string,boolean];
const route=(release:number,counter=false):Edge[]=>[
  [0,'KeyD',true],[18,'KeyD',false],[44,'KeyA',true],[release,'KeyA',false],
  ...(counter?[[142,'KeyD',true],[143,'KeyJ',true],[143,'KeyJ',false],[144,'KeyD',false]] as const:[]),
];
function projection(z:ZoneViewState,x:number,y:number){
  const dx=z.targetX!-z.x,dy=(z.targetY!-z.y)*1.45,len=Math.hypot(dx,dy),px=x-z.x,py=(y-z.y)*1.45;
  return {beyond:(px*dx+py*dy)/len-len,cross:(-px*dy+py*dx)/len};
}
function replay(tape:Edge[]){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('4fba9d866fad0dde966bcdc52d15f8eb12f2da3b0adc99514d2693e9d2395324');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.visited,c.state.runCounter+17])
    .toEqual(['mage','standard',9,['steps','sluice'],22]);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,seed:c.state.runCounter+17,
    difficulty:c.state.difficulty,spawn:{x:176,y:445}});
  s.restore(c.checkpoint()!);
  const k=new InputController(new EventTarget() as Window),p=s.player,a=s.enemies.find(x=>x.uid===foe)!;
  expect([p.hp,a.hp]).toEqual([403,270]);
  const events:(CombatEvent&{tick:number})[]=[];
  const frames=Array.from({length:185},(_,tick)=>{
    for(const [at,key,on] of tape)if(at===tick)k.setKey(key,on);
    s.update(1/60,k.sample());
    const warning=s.snapshot.zones.find(z=>z.owner===foe&&z.kind==='tell-charge');
    for(const e of s.drainEvents())events.push({...e,tick});
    return {tick,eyes:warning&&{...warning},p:{x:p.x,y:p.y},hp:p.hp,
      phase:a.action?.phase,age:a.action?.elapsed,x:a.x,y:a.y};
  });
  const commits=events.filter(e=>e.actorId===foe&&e.type==='action'&&e.moveId===move);
  const hurt=events.filter(e=>e.targetId==='player'&&e.type==='hit');
  const playerHits=events.filter(e=>e.actorId==='player'&&e.type==='hit');
  k.dispose();s.dispose();return {frames,commits,hurt,playerHits};
}
it('真盐闸：退出同一条盐脊截步的端外 45 仍有时间回身，用 J 打到真正破绽',()=>{
  const x=replay(route(72,true));
  expect(x.commits.map(e=>[e.tick,e.phase,e.duration])).toEqual([[17,'windup',1.1448],[86,'strike',undefined],[139,'opening',1.05]]);
  const mark=x.frames[17].eyes!;
  expect(mark.targetX).toBeCloseTo(177.610008922276,8);
  const f=x.frames[134],oldDangerOutside=projection(mark,f.p.x,f.p.y);
  expect(oldDangerOutside.beyond).toBeCloseTo(45.4196,4);
  expect(Math.abs(oldDangerOutside.cross)).toBeLessThan(2);
  expect(f.phase).toBe('active');expect(f.eyes?.active).toBe(true);
  expect(x.hurt).toEqual([]);
  expect(x.playerHits).toMatchObject([{tick:148,moveId:'mage_spark',targetId:foe,amount:65,data:{opening:true,blocked:false}}]);
});
it('少退一步，脚仍在原盐脊截步线内则原样扣血，没有送破绽',()=>{
  const x=replay(route(56)),mark=x.frames[17].eyes!,hp=x.hurt[0];
  expect(x.hurt).toMatchObject([{tick:122,moveId:move,actorId:foe,amount:24}]);
  expect(projection(mark,hp.targetX!,hp.targetY!).beyond).toBeCloseTo(-24.702,2);
  expect(x.commits.some(e=>e.phase==='opening')).toBe(false);
});
it('同一真实承诺：预警高亮与实际冲刺同拍，线内外的身体行程不变',()=>{
  const x=replay(route(72)),inside=replay(route(56));
  expect(x.frames[17].eyes).toEqual(inside.frames[17].eyes);
  for(const arm of [x,inside]){
    const from=arm.frames.findIndex(f=>f.phase==='active');
    const end=arm.frames.findIndex(f=>f.phase==='recovery');
    expect(from).toBe(86);expect(end).toBeGreaterThan(138);
    expect(arm.frames[from-1].eyes?.active).toBe(false);
    expect(arm.frames.slice(from,end).every(f=>f.eyes?.active)).toBe(true);
    expect(arm.frames[end].eyes).toBeUndefined();
    expect(arm.frames[end].x).toBeCloseTo(177.610008922276,8);
  }
  const path=(a:typeof x)=>new Map(a.frames.filter(f=>f.phase==='active').map(f=>[f.age,[f.x,f.y]]));
  expect(path(x)).toEqual(path(inside));
});
