import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,ProjectileViewState} from '../../src/shared/types';

// The original game-written, first-visit standard kiln, level 1. Same seed,
// save bytes and key movement in each pair; only the press order names a lane.
const raw=readFileSync(new URL('./fixtures/first-sword-kiln-rise-retreat.raw.json',import.meta.url));
type Options={drive:number,slide:number,at:number,order:'lane-first'|'cast-first',depth?:1|-1,horizontal?:boolean,left?:boolean,repeat?:boolean};
function play({drive,slide,at,order,depth=-1,horizontal=false,left=false,repeat=false}:Options){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('eadbc9641aa9d4816de9c9f3e0d57d4a1e517e6f44db35042dcb3a43b08e2a9e');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.room,c.currentBook().equipped[3]]).toEqual(['swordsman',1,'standard','kiln','reed_wave']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},difficulty:'standard',seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);const k=new InputController(new EventTarget() as Window),p=s.player;
 const tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 const lane=depth<0?'KeyW':'KeyS',step=slide<0?'KeyW':'KeyS';
 const journal:CombatEvent[]=[],course:ProjectileViewState[]=[];
 let pre:number[]|undefined,castCost:number|undefined,castDebt:number|undefined;
 for(let t=0;t<at+116;t++){
  if(t===0){if(drive)k.setKey('KeyD',true);if(slide)k.setKey(step,true);}
  if(t===drive&&drive)k.setKey('KeyD',false);
  if(t===Math.abs(slide)&&slide)k.setKey(step,false);
  if(left&&t===at-2)tap('KeyA');
  if(t===at){
   pre=[p.x,p.y,p.hp,p.stamina,s.snapshot.time];
   if(horizontal)k.setKey('KeyD',true);
   if(order==='lane-first')k.setKey(lane,true);
   tap('KeyF');
   if(order==='cast-first')k.setKey(lane,true);
   k.setKey(lane,false);if(horizontal)k.setKey('KeyD',false);
  }
  if(repeat&&t===at+48)tap('KeyF');
  const stamina=p.stamina;s.update(1/60,k.sample());const events=s.drainEvents();
  if(events.some(v=>v.actorId==='player'&&v.moveId==='reed_wave'&&v.phase==='start')){castCost=stamina-p.stamina;castDebt=p.cooldowns.reed_wave;}
  journal.push(...events);
  const wave=s.snapshot.projectiles.find(v=>v.owner==='player'&&v.kind==='wave');
  if(wave)course.push({...wave});
 }
 const one=(phase:string)=>journal.find(v=>v.moveId==='reed_wave'&&v.phase===phase&&v.actorId==='player');
 const hits=journal.filter(v=>v.actorId==='player'&&v.moveId==='reed_wave'&&v.type==='hit').map(v=>[v.targetId,v.amount,v.data?.impact]);
 const hurt=journal.filter(v=>v.targetId==='player'&&v.type==='hit').map(v=>[v.moveId,v.amount]);
 const bow=(phase:string)=>journal.find(v=>v.actorId==='kiln/mob1'&&v.moveId==='cinderbow-0'&&v.phase===phase);
 const hp=p.hp;s.dispose();k.dispose();
 return {pre,hp,castCost,castDebt,course,hits,hurt,start:one('start')!,wave:one('release')!,draw:bow('windup')!,arrow:bow('release'),
  uses:journal.filter(v=>v.actorId==='player'&&v.moveId==='reed_wave'&&v.phase==='start').length};
}
const crossing={drive:48,slide:34,at:56} as const;
it('首趟炭窑：同帧、同脚位、同刀尖，斜放截不同纵深的弓，直放被箭罚 15',()=>{
 const routed=play({...crossing,order:'lane-first',repeat:true}),straight=play({...crossing,order:'cast-first',repeat:true});
 expect(routed.pre).toEqual(straight.pre);expect(routed.pre?.[0]).toBeCloseTo(342.7491472895,5);
 for(const {castCost,castDebt,uses} of [routed,straight]){expect(castCost).toBe(13);expect(castDebt).toBe(3.7);expect(uses).toBe(1);}
 expect(routed.start).toEqual(straight.start);expect(routed.draw).toEqual(straight.draw);
 for(const attr of ['x','y','z','time','dir'] as const)expect(routed.wave[attr]).toBe(straight.wave[attr]);
 expect(routed.hits).toEqual([['kiln/mob1',35,'break']]);expect(routed.arrow).toBeUndefined();expect(routed.hurt).toEqual([]);
 expect(straight.hits).toEqual([]);expect(straight.arrow?.time).toBeCloseTo(1.80,6);expect(straight.hurt).toEqual([['cinderbow-0',15]]);
 const [first,second]=routed.course;
 expect(first.vx).toBeCloseTo(690,9);expect(first.vy).toBeCloseTo(-303.6,9);expect(first.rotation!).toBeLessThan(0);
 expect(second.y-second.z).toBeLessThan(first.y-first.z);expect(straight.course[0].vy).toBe(0);
});
it('同档开场纵深重合时，直放可以一次穿三个；两个斜线都不送命中',()=>{
 const at={drive:0,slide:0,at:39} as const;
 const direct=play({...at,order:'cast-first'}),up=play({...at,order:'lane-first'}),down=play({...at,depth:1,order:'lane-first'});
 expect(direct.pre).toEqual(up.pre);expect(direct.wave.y).toBe(up.wave.y);
 expect(direct.hits).toEqual([['kiln/mob0',42,'tap'],['kiln/mob1',42,'break'],['kiln/mob2',42,'tap']]);
 expect(up.hits).toEqual([]);expect(down.hits).toEqual([]);
});
it('认得箭头已飞：迟斜切依然耗气并打到弓手，但自己的伤害不能撤销',()=>{
 const v=play({...crossing,at:108,order:'lane-first'});
 expect(v.castCost).toBe(13);expect(v.hits).toEqual([['kiln/mob1',40,'break']]);expect(v.arrow?.time).toBeCloseTo(1.8,6);
 expect(v.wave.time).toBeGreaterThan(v.arrow!.time);expect(v.hurt).toEqual([['cinderbow-0',15]]);
});
it('左右键在出招边上时选原直波；斜切沿面对镜像，截到边仍直线而不转弯',()=>{
 const horizontal=play({...crossing,order:'lane-first',horizontal:true});expect(horizontal.course[0].vy).toBe(0);expect(horizontal.course[0].radius).toBe(17);
 const clipped=play({drive:0,slide:32,at:38,order:'lane-first',depth:1});expect(clipped.wave.targetY).toBeCloseTo(566,7);
 expect(clipped.course[0].vy).toBeCloseTo(303.6,8);expect(clipped.course.every(v=>v.y<=566+.000001)).toBe(true);
 const left=play({...crossing,at:57,order:'lane-first',left:true});expect(left.wave.dir).toBe(-1);
 expect(left.course[0].vx).toBe(-690);expect(left.course[0].vy).toBeCloseTo(-303.6,8);
 expect(left.wave.targetX).toBeLessThan(left.wave.x!);expect(left.wave.targetY).toBeLessThan(left.wave.y!);
});
