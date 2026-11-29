import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {footworkStrokes,frostSolePrint,SwordBrakePrint,type GroundPrint} from '../../src/game/vfx/skillFootwork';
import type {CombatEvent} from '../../src/shared/types';
import raw from './fixtures/first-rootcourt-path-entry.raw.json';

type Edge=[number,string,boolean];
const tap=(t:number,key:string):Edge[]=>[[t,key,true],[t,key,false]];
function play(job:'swordsman'|'mage',where:'Town'|'Dungeon',x:number,script:Edge[]){
 const c=where==='Dungeon'?new Campaign(structuredClone(raw) as unknown as ConstructorParameters<typeof Campaign>[0],null):
  Campaign.newGame(job,'standard',null);
 expect(c.state.classId).toBe(job);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:where==='Dungeon'?c.spawns():[],
  width:c.currentRoom()?.width??1280,spawn:{x,y:445},seed:c.state.runCounter+17,difficulty:'standard'});
 if(where==='Dungeon'&&c.checkpoint())sim.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),rig=new SwordBrakePrint();
 const output:CombatEvent[]=[],steel:{p:GroundPrint;phase:string;elapsed:number}[]=[],frost:GroundPrint[]=[];
 try{
  for(let t=0;t<145;t++){
   for(const [at,key,on] of script)if(at===t)input.setKey(key,on);
   sim.update(1/60,input.sample());const f=sim.snapshot,es=sim.drainEvents();
   output.push(...es);
   const p=rig.sample(f.player,f.time);
   if(p)steel.push({p,phase:f.player.action!.phase,elapsed:f.player.action!.elapsed});
   expect(rig.sample(f.player,f.time)).toBeUndefined(); // duplicate frame/hitstop does not reprint
   for(const e of es){const v=frostSolePrint(e);if(v)frost.push(v);}
  }
  return {output,steel,frost};
 }finally{input.dispose();sim.dispose();}
}
const approach:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[18,'KeyD',false],[31,'KeyW',false]];
it('real first-room straight miss and diagonal three-hit each have precisely one honest recovery plant',()=>{
 const plain=play('swordsman','Dungeon',176,[...approach,...tap(37,'KeyR')]);
 const lane=play('swordsman','Dungeon',176,[...approach,[37,'KeyS',true],...tap(37,'KeyR'),[38,'KeyS',false]]);
 const real=(o:typeof lane)=>o.output.filter(e=>e.type==='hit'&&e.moveId==='ashen_step');
 expect(real(plain)).toHaveLength(0);
 expect(real(lane).map(e=>e.amount)).toEqual([16,16,22]);
 for(const a of [plain,lane]){
  expect(a.steel).toHaveLength(1);const {p,phase}=a.steel[0];
  expect(phase).toBe('recovery');expect(p.style).toBe('steel-heel');
  expect(p.time).toBeGreaterThan(a.output.filter(e=>e.moveId==='ashen_step'&&e.phase==='volley').at(-1)!.time);
  expect(a.frost).toEqual([]);
  expect(footworkStrokes(p,p.time+.05,true).flatMap(q=>q.points)
    .every(q=>Math.hypot(p.x-q.x,p.y-q.y)<46)).toBe(true);
  expect(footworkStrokes(p,p.time+.3,false)).toEqual([]);
 }
 expect(plain.steel[0].p.dy).toBe(0);
 expect(lane.steel[0].p.dy).toBeGreaterThan(.3);
});
it('a paid R with no travel, canceled during cutting, or in the air cannot create a hard ground brake',()=>{
 const blocked=play('swordsman','Town',1240,tap(0,'KeyR'));
 expect(blocked.output.some(e=>e.moveId==='ashen_step'&&e.phase==='strike')).toBe(true);
 expect(blocked.steel).toEqual([]);
 const canceled=play('swordsman','Town',345,[...tap(0,'KeyR'),...tap(11,'KeyK')]);
 expect(canceled.output.some(e=>e.moveId==='dodge'&&e.phase==='start')).toBe(true);
 expect(canceled.steel).toEqual([]);
 const airborne=play('swordsman','Town',345,[...tap(0,'Space'),...tap(7,'KeyR')]);
 expect(airborne.output.find(e=>e.moveId==='ashen_step'&&e.phase==='strike')?.z).toBeGreaterThan(15);
 expect(airborne.steel).toEqual([]);
});
it('a real mage blink uses only its grounded destination, clamps the tiny wall plant and never puts a boot on the air',()=>{
 const clearly=play('mage','Town',340,tap(0,'KeyF'));
 const wall=play('mage','Town',1240,tap(0,'KeyF'));
 const air=play('mage','Town',340,[...tap(0,'Space'),...tap(7,'KeyF')]);
 for(const [trial,style] of [[clearly,'ice-sole'],[wall,'ice-wall']] as const){
  const e=trial.output.find(e=>e.phase==='blink'&&e.moveId==='rime_step')!;
  expect(trial.frost).toEqual([{x:e.targetX,y:e.targetY,time:e.time,style,dx:1,dy:0}]);
  expect(trial.output.filter(e=>e.type==='hit')).toEqual([]);
  const a=footworkStrokes(trial.frost[0],e.time+.035,true);
  expect(a.length).toBe(style==='ice-wall'?2:4);
  expect(a.every(v=>v.points.every(p=>Math.abs(p.x-e.targetX!)<32))).toBe(true);
  expect(footworkStrokes(trial.frost[0],e.time+.31,true)).toEqual([]);
 }
 const receipt=air.output.find(e=>e.phase==='blink'&&e.moveId==='rime_step')!;
 expect(receipt.z).toBeGreaterThan(15);expect(air.frost).toEqual([]);
 expect(frostSolePrint({...receipt,z:0,data:{...receipt.data,targetZ:NaN}})).toBeUndefined();
});
