import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {cleanNormalContact,contactRays,normalBladeStrip} from '../../src/game/vfx/normalBladeStyle';
import type {CombatEvent} from '../../src/shared/types';
import earned from './fixtures/first-rootcourt-path-entry.raw.json';

function run(fight:boolean){
 const c=fight?new Campaign(structuredClone(earned) as unknown as ConstructorParameters<typeof Campaign>[0],null):Campaign.newGame('swordsman','standard',null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:fight?c.spawns():[],width:c.currentRoom()?.width??1280,
  difficulty:'standard',seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 if(fight&&c.checkpoint())sim.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
 try{
  if(!fight)k.setKey('KeyJ',true);
  else{k.setKey('KeyD',true);k.setKey('KeyW',true);}
  for(let i=0;i<150;i++){
   if(fight&&i===21)k.setKey('KeyW',false);
   if(fight&&i===34)k.setKey('KeyJ',true);
   if(fight&&i===50)k.setKey('KeyD',false);
   sim.update(1/60,k.sample());events.push(...sim.drainEvents());
  }
  return events;
 }finally{k.dispose();sim.dispose();}
}

it('six true releases retain separate ink silhouettes while empty inputs create no hit art',()=>{
 const events=run(false),strokes=events.filter(e=>e.type==='action'&&e.phase==='strike'&&e.moveId?.startsWith('ground_'));
 expect(strokes.slice(0,6).map(e=>e.moveId)).toEqual([1,2,3,4,5,6].map(n=>'ground_'+n));
 expect(events.some(e=>e.type==='hit')).toBe(false);
 expect(events.every(e=>!cleanNormalContact(e))).toBe(true);
 const socket=[1,2,3,4,5].map((x,i)=>({x:50+x*5,y:50+i*3,hx:10+x*5,hy:88+i*3}));
 const six=strokes.slice(0,6).map(e=>normalBladeStrip(e.moveId!,socket)!);
 expect(new Set(six.map(x=>x.style.kind)).size).toBe(6);
 expect(six[2].mark[0].x).toBeLessThan(six[0].mark[0].x);
 expect(six[2].style.band).toBeLessThan(six[4].style.band);
 expect(six[5].style.width).toBeGreaterThan(six[0].style.width);
 for(const q of six)expect(q.mark[1]).toEqual({x:75,y:62});
});

it('draws only the actual position and lifetime of a real normal hit in the first room',()=>{
 const es=run(true);
 const resolved=es.filter(e=>!!cleanNormalContact(e));
 expect(resolved.length).toBeGreaterThan(1);
 const e=resolved[0],style=cleanNormalContact(e,{x:20,y:45,tipX:65,tipY:75})!;
 expect(e.actorId).toBe('player');
 expect(style.x).toBe(e.x);expect(style.y).toBe(e.y!-e.z!);
 const now=contactRays(style,e.time+.025)!;
 expect(now.rays.length).toBe(style.style.count);
 for(const r of now.rays){
  expect(r[0]).toEqual({x:e.x,y:e.y!-e.z!});
  expect(Math.hypot(r[1].x-r[0].x,r[1].y-r[0].y)).toBeLessThan(34);
 }
 expect(contactRays(style,e.time+.5)).toBeUndefined();
 expect(cleanNormalContact({...e,data:{...e.data,blocked:true}})).toBeUndefined();
 expect(cleanNormalContact({...e,moveId:'cinder_slash'})).toBeUndefined();
});
