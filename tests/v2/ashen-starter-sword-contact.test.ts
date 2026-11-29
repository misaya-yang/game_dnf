import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';
import {DepthDashTail,starterSwordContact,starterSwordContactStrokes} from '../../src/game/vfx/starterSwordContact';

const hit:CombatEvent={id:7,time:1.75,type:'hit',actorId:'player',targetId:'ashbone#1',
  moveId:'cinder_slash',x:236,y:420,z:59,dir:1,amount:39,data:{blocked:false,impact:'heavy',secondary:false}};
const project=(e:CombatEvent=hit)=>starterSwordContact(e)!;
it('only a real resolved primary hit makes a contact; a release, damage-over-time, blocked metadata omission, and zero damage are not contacts',()=>{
 expect(project()).toEqual({id:7,targetId:'ashbone#1',x:236,y:361,dir:1,start:1.75,kind:'ember'});
 const no:Partial<CombatEvent>[]=[{type:'action',phase:'strike'},{type:'projectile',phase:'release'},
  {actorId:'ashbone#1',targetId:'player'},{targetId:'player'},{data:{...hit.data,secondary:true}},
  {data:{impact:'heavy',secondary:false}},{amount:0},{moveId:'ground_2'},{z:NaN},{time:Infinity}];
 for(const d of no)expect(starterSwordContact({...hit,...d})).toBeUndefined();
});
it('partial guard returns chip backwards, actual guard break is separate, only actual lift goes up',()=>{
 const guard=project({...hit,amount:1,data:{blocked:true,secondary:false,impact:'guard'}});
 const opening=project({...hit,amount:1,data:{blocked:true,secondary:false,impact:'guard',earnedBreak:true}});
 expect([guard.kind,opening.kind]).toEqual(['guard','break']);
 const pts=(m:ReturnType<typeof project>)=>starterSwordContactStrokes(m,1.8,true).flatMap(x=>x.points);
 expect(Math.min(...pts(guard).map(p=>p.x))).toBeLessThan(hit.x!-10);
 expect(Math.max(...pts(guard).map(p=>p.x))).toBeLessThan(hit.x!+4);
 expect(Math.max(...pts(opening).map(p=>p.x))).toBeGreaterThan(hit.x!+10);
 const lift=(impact:string,launched=impact==='launch')=>project({...hit,moveId:'sky_break',data:{...hit.data,impact,launched}});
 expect(['launch','break','heavy','tap'].map(v=>lift(v).kind)).toEqual(['lift','break','cross','cross']);
 expect(lift('launch',false).kind).toBe('cross');
 expect(Math.min(...pts(lift('launch')).map(p=>p.y))).toBeLessThan(project().y-30);
});
it('each outcome is directional, local, temporary and still geometrically readable in reduced effects',()=>{
 const all=['cinder_slash','sky_break','ashen_step','reed_wave'].map(moveId=>project({...hit,moveId,data:{...hit.data,impact:'launch',launched:true}}));
 expect(all.map(m=>m.kind)).toEqual(['ember','lift','cross','wave']);
 for(const m of all){
  const full=starterSwordContactStrokes(m,1.8,false),quiet=starterSwordContactStrokes(m,1.8,true);
  expect(full.length).toBeGreaterThan(2);
  expect(quiet.map(q=>q.points)).toEqual(full.map(q=>q.points));
  expect(quiet.every((q,i)=>q.opacity<full[i].opacity)).toBe(true);
  const left=starterSwordContactStrokes({...m,dir:-1},1.8,true);
  for(const [i,r] of left.entries())for(const [j,p] of r.points.entries()){
   expect(p.x).toBeCloseTo(2*m.x-quiet[i].points[j].x,9);expect(p.y).toBe(quiet[i].points[j].y);
   expect(Math.hypot(p.x-m.x,p.y-m.y)).toBeLessThan(45);
  }
  expect(starterSwordContactStrokes(m,1.6,true)).toEqual([]);
  expect(starterSwordContactStrokes(m,2,true)).toEqual([]);
 }
});

function opening(key:'KeyQ'|'KeyE'|'KeyR'|'KeyF',room:boolean,n=48){
 const c=Campaign.newGame('swordsman','standard',null);
 if(room){expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt','standard')).toBe(true);}
 const sim=new CombatSystem({player:c.getLoadout(),enemies:room?c.spawns():[],width:c.currentRoom()?.width??1280,
  difficulty:'standard',seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 if(room&&c.checkpoint())sim.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
 try{
  for(let i=0;i<200;i++){
   if(room&&key!=='KeyF'){
    if(i===0){input.setKey('KeyD',true);input.setKey('KeyW',true);}
    if(i===1)input.setKey('KeyW',false);
    if(i===37)input.setKey('KeyD',false);
   }
   if(i===n){input.setKey(key,true);input.setKey(key,false);}
   sim.update(1/60,input.sample());events.push(...sim.drainEvents());
  }
  return {ev:events,marks:events.flatMap(e=>starterSwordContact(e)??[])};
 }finally{input.dispose();sim.dispose();}
}
it('starts and resolves only real first-room contacts; the same skill cast in an empty town never produces a contact',()=>{
 for(const key of ['KeyQ','KeyE','KeyR','KeyF'] as const){
  const time=key==='KeyF'?0:48, a=opening(key,true,time),b=opening(key,false,time);
  const first=a.ev.find(e=>e.type==='action'&&e.actorId==='player'&&e.phase==='strike');
  expect(first?.moveId).toBeDefined();
  expect(b.ev.some(e=>e.moveId===first?.moveId&&e.type==='action'&&e.phase==='strike')).toBe(true);
  expect(b.marks).toEqual([]);
  expect(a.marks[0]).toMatchObject({kind:({KeyQ:'break',KeyE:'lift',KeyR:'cross',KeyF:'wave'} as const)[key],targetId:'path/mob0'});
  for(const m of a.marks){
   const e=a.ev.find(e=>e.id===m.id);
   expect(e).toMatchObject({type:'hit',targetId:m.targetId,x:m.x,time:m.start});
   expect(m.y).toBe(e!.y!-e!.z!);
  }
 }
});

it('a lane-cut foot tail follows measured transit only, does not overrun a wall and expires on cancellation',()=>{
 const t=new DepthDashTail();
 expect(t.sample({x:290,y:420,time:2,elapsed:.1})).toEqual([]);
 expect(t.sample({x:305,y:420,time:2.025,elapsed:.125})).toEqual([]);
 const moved=t.sample({x:323,y:427,time:2.05,elapsed:.15});
 expect(moved[0].at(-1)).toEqual({x:323,y:424});
 expect(moved[1].at(-1)).toEqual({x:323,y:431});
 expect(t.sample({x:323,y:427,time:2.075,elapsed:.175})).toEqual(moved);
 expect(t.sample({x:323,y:427,time:2.2,elapsed:.3})).toEqual([]);
 expect(t.sample(undefined)).toEqual([]);
 expect(t.sample({x:250,y:520,time:2.3,elapsed:.1})).toEqual([]);
});
