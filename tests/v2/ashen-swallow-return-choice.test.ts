import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent,ProjectileViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>undefined}));

const raw={
 path:['learned-hook-first-path','b425c89df9ff790c22ae305c7a3c705cae366bd138c507f1fbe73e60676a9203'],
 script:['first-sword-bell-script-guard','c58dd78fafbaae7044b568cf4ed064bbfc6156d17ef459ebf5dc0a7fe8c70266']
} as const;
function play(room:keyof typeof raw,mode:'return'|'neutral'){
 const [label,sha]=raw[room], bytes=readFileSync(new URL('./fixtures/'+label+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(bytes.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.run?.room]).toEqual(['swordsman','standard',room]);
 expect(c.learn('swallow_blades')).toBe(true);expect(c.equipSkill('swallow_blades',4)).toBe(true);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,difficulty:c.state.difficulty,seed:c.state.runCounter+17});s.restore(c.checkpoint()!);
 const key=new InputController(new EventTarget() as Window), p=s.player;
 const at=room==='script'?119:72,ev:(CombatEvent&{step:number})[]=[], 
  views:{step:number;blade:ProjectileViewState}[]=[];
 let money=0,cd=0,prefix:unknown;
 const tap=(k:string)=>{key.setKey(k,true);key.setKey(k,false);};
 try{
  if(room==='script')key.setKey('KeyS',true);
  for(let i=0;i<=at+166&&!p.dead;i++){
   if(room==='script'&&i===22)key.setKey('KeyS',false);
   if(room==='path'&&i===at+8)key.setKey('KeyW',true);
   if(room==='path'&&i===at+32)key.setKey('KeyW',false);
   const st=p.stamina;
   if(i===at){prefix=structuredClone(s.snapshot);if(mode==='return')key.setKey('KeyW',true);tap('KeyC');if(mode==='return')key.setKey('KeyW',false);}
   s.update(1/60,key.sample());if(i===at){money=st-p.stamina;cd=p.cooldowns.swallow_blades;}
   ev.push(...s.drainEvents().map(e=>({...e,step:i})));
   views.push(...s.snapshot.projectiles.filter(x=>x.owner==='player'&&x.kind==='blades').map(x=>({step:i,blade:structuredClone(x)})));
  }
 }finally{s.dispose();key.dispose();}
 const contacts=ev.filter(e=>e.moveId==='swallow_blades'&&e.type==='hit').map(e=>[e.step,e.targetId,e.amount,e.data?.blocked]);
 const turns=ev.filter(e=>e.moveId==='swallow_blades'&&e.phase==='return').map(e=>e.step);
 const hurt=ev.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.step,e.moveId,e.amount]);
 const start=ev.find(e=>e.moveId==='swallow_blades'&&e.phase==='start');
 return {start,contacts,turns,hurt,money,cd,views,prefix};
}
it('真抄钟回廊的三剑返程实际跨到正面盾背后，去程不穿怪白拿伤害',()=>{
 const a=play('script','return'),b=play('script','neutral');
 expect(a.prefix).toEqual(b.prefix);expect([a.money,a.cd,b.money,b.cd]).toEqual([16,5.1,16,5.1]);
 expect(a.turns).toEqual([159,171,181]);
 expect(a.contacts).toEqual([[198,'script/mob1',24,false],[210,'script/mob1',21,false],[226,'script/mob1',27,false]]);
 expect(b.contacts).toEqual([[140,'script/mob1',12,true],[148,'script/mob1',12,true],[156,'script/mob1',12,true]]);
 expect(a.hurt).toEqual([[162,'bellpilgrim-1',18],[219,'censer-0',25]]);
 expect(b.hurt).toEqual([[168,'bellpilgrim-1',18],[221,'censer-0',25]]);
 expect(a.views.every(x=>x.blade.committedReturn===true)).toBe(true);
 expect(a.views.some(x=>!x.blade.returning&&x.blade.vx>0)).toBe(true);
 expect(a.views.some(x=>x.blade.returning&&x.blade.vx<0)).toBe(true);
 expect(b.views.some(x=>x.blade.committedReturn)).toBe(false);
});
it('真小径近压力反例：快速寻敌 3×25 且无伤；等返身 3×19，仍会吃柴刀14',()=>{
 const a=play('path','return'),b=play('path','neutral');
 expect(a.prefix).toEqual(b.prefix);
 expect(b.contacts).toEqual([[90,'path/mob0',25,false],[100,'path/mob0',25,false],[113,'path/mob0',25,false]]);
 expect(b.hurt).toEqual([]);
 expect(a.contacts).toEqual([[134,'path/mob0',19,false],[146,'path/mob0',19,false],[159,'path/mob0',19,false]]);
 expect(a.hurt).toEqual([[232,'ashbone-0',14]]);
});

it('低效果显示的只是正在飞的真剑，外出空轮廓、返程实刃',()=>{
 const v=play('script','return').views;
 const phases=[v.find(x=>!x.blade.returning)!.blade,v.find(x=>x.blade.returning&&x.blade.vx<0)!.blade];
 const draws=phases.map(blade=>{
  const calls:{name:string;args:number[]}[]=[];
  const brush:object=new Proxy({},{get:(_,m)=>((...args:number[])=>{calls.push({name:String(m),args});return brush;})});
  const draw=CombatEffects.prototype as unknown as {drawShot(self:ProjectileViewState,live:Set<number>,dt:number):void};
  draw.drawShot.call({ink:brush,settings:{effects:false,reducedFlash:true}},blade,new Set(),1/60);
  expect(calls.some(c=>c.name==='strokePath')).toBe(true);
  for(const c of calls.filter(c=>['moveTo','lineTo'].includes(c.name))){
   expect(Math.hypot(c.args[0]-blade.x,c.args[1]-(blade.y-blade.z))).toBeLessThanOrEqual(10);
  }
  return calls;
 });
 expect(draws[0].some(c=>c.name==='fillStyle')).toBe(false);
 expect(draws[1].some(c=>c.name==='fillStyle'&&c.args[0]===0xc4eced)).toBe(true);
});
