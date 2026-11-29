import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const fixt={
 kiln:['real-learned-kiln-replay','0aba832b8b4576e5bec54d84f4704777ed6e178b693ca4614029ae23d1cabb4a'],
 choir:['first-sword-bell-choir-standard','062761b8744f8fc99e0e84a586f7841f37df8f1fa536f5bd10f558377732b8d8']
}as const;
type R={room:keyof typeof fixt;walk:number;side:number;jump:number;delay:number;ground?:boolean};
function play(r:R,input:'left'|'right'|'neutral'){
 const [n,pin]=fixt[r.room];const raw=readFileSync(new URL('./fixtures/'+n+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(pin);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.run?.room]).toEqual(['swordsman','standard',r.room]);
 expect(c.learn('grave_dive')).toBe(true);expect(c.equipSkill('grave_dive',4)).toBe(true);
 const k=new InputController(new EventTarget() as Window),press=(x:string)=>{k.setKey(x,true);k.setKey(x,false);};
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});s.restore(c.checkpoint()!);
 const p=s.player,dir=r.side>0?'KeyS':'KeyW',key=input==='left'?'KeyA':input==='right'?'KeyD':null;
 const ev:(CombatEvent&{step:number})[]=[];let start:{x:number;y:number;z:number;st:number}|undefined,paid:number|undefined,cd=0,ifr=0;
 try{
  if(r.walk)k.setKey('KeyD',true);if(r.side)k.setKey(dir,true);
  for(let i=0;i<=r.jump+r.delay+120&&!p.dead;i++){
   if(i===r.walk&&r.walk)k.setKey('KeyD',false);
   if(i===Math.abs(r.side)&&r.side)k.setKey(dir,false);
   if(i===r.jump&&!r.ground)press('Space');
   if(i===r.jump+r.delay){
    start={x:p.x,y:p.y,z:p.z,st:p.stamina};
    if(key)k.setKey(key,true);press('KeyC');if(key)k.setKey(key,false);
   }
   s.update(1/60,k.sample());ev.push(...s.drainEvents().map(e=>({...e,step:i})));
   if(i===r.jump+r.delay&&start){paid=start.st-p.stamina;cd=p.cooldowns.grave_dive;ifr=p.invulnerable;}
  }
  return {start,paid,cd,ifr,down:ev.find(e=>e.moveId==='grave_dive'&&e.phase==='strike'),
   hits:ev.filter(e=>e.type==='hit'&&e.moveId==='grave_dive').map(e=>[e.step,e.targetId,e.amount]),
   hurt:ev.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.step,e.moveId,e.amount])};
 }finally{k.dispose();s.dispose();}
}
it('真复刷炭窑：空中左落避箭却放弃亡卒68，原位落仍能接触且仍吃箭15',()=>{
 const r={room:'kiln',walk:0,side:0,jump:104,delay:30} as const;
 const a=play(r,'left'),b=play(r,'neutral'),c=play(r,'right');
 expect(a.start).toEqual(b.start);expect(b.start).toEqual(c.start);
 expect(a.start!.z).toBeGreaterThan(45);
 expect([a,b,c].map(x=>[x.paid,x.cd,x.ifr,x.down?.step])).toEqual([[19,5.5,0,142],[19,5.5,0,142],[19,5.5,0,142]]);
 expect([a,b,c].map(x=>[x.down?.x,x.down?.y,x.down?.z])).toEqual([[104,445,0],[176,445,0],[248,445,0]]);
 expect([a.hits,a.hurt]).toEqual([[],[]]);expect(b.hits).toEqual([[152,'kiln/mob0',68]]);
 expect(b.hurt).toEqual([[249,'cinderbow-0',15]]);expect(c.hits).toEqual([[146,'kiln/mob0',68]]);
 expect(c.hurt).toEqual([[233,'cinderbow-0',15]]);
});
it('真唱席：同费用、同一拍、同脚起势；向司祭中心下落拦真实震击，反向落并不能免伤',()=>{
 const r={room:'choir',walk:50,side:12,jump:75,delay:18} as const;
 const a=play(r,'right'),b=play(r,'neutral'),c=play(r,'left');
 expect(a.start).toEqual(b.start);expect(b.start).toEqual(c.start);
 expect([a,b,c].map(x=>[x.paid,x.cd,x.ifr,x.down?.step])).toEqual([[19,5.5,0,101],[19,5.5,0,101],[19,5.5,0,101]]);
 expect(a.down!.x!-b.down!.x!).toBeCloseTo(72,8);expect(c.down!.x!-b.down!.x!).toBeCloseTo(-72,8);
 expect(a.hits).toEqual([[101,'choir/mob0',105]]);expect(a.hurt).toEqual([]);
 expect(b.hits).toEqual([[103,'choir/mob0',75]]);expect(b.hurt).toEqual([[114,'censer-0',25]]);
 expect(c.hits).toEqual([[110,'choir/mob0',75]]);expect(c.hurt).toEqual([[110,'censer-0',25]]);
});
it('输入相同的地面落碑不获得空中搬移、空中范围或无敌',()=>{
 const r={room:'kiln',walk:0,side:0,jump:30,delay:3,ground:true} as const;
 const a=play(r,'right'),b=play(r,'neutral');
 expect(a.start).toEqual(b.start);expect(a.start!.z).toBe(0);
 expect(a.paid).toBe(19);expect(a.ifr).toBe(0);expect(a.down!.step).toBe(b.down!.step);
 expect(Math.abs(a.down!.x!-b.down!.x!)).toBeLessThan(4);
});
