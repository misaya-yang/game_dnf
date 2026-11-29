import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import type Phaser from 'phaser';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {StarterSwordPass} from '../../src/game/vfx/starterSwordPass';
import type {CombatEvent} from '../../src/shared/types';

const cases={
 path:[34,-12,38,'E','',46,50],
 follow:[34,-12,38,'E','',46,50],
 kiln:[101,6,105,'E','W',112,117],
 missed:[101,6,105,'E','',112,-1],
 cheap:[46,18,50,'I','W',57,-1],
 boss:[156,8,161,'E','W',168,-1],
} as const;

function play(label:keyof typeof cases,effects:boolean){
 const room=label==='boss'?'chief':label==='path'||label==='follow'?'path':'kiln',
  fixture=room==='path'?'first-rootcourt-path-entry':room==='chief'?'first-herl-neutral-confirm':'first-sword-kiln-rise-retreat';
 const c=new Campaign(JSON.parse(readFileSync(new URL('./fixtures/'+fixture+'.raw.json',import.meta.url),'utf8')),null);
 expect(c.currentRoom()?.key).toBe(room);expect(c.state.difficulty).toBe('standard');expect(c.state.classId).toBe('swordsman');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 sim.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),fx=new StarterSwordPass(),rows=[],events:CombatEvent[]=[];
 const [drive,slip,press,key,lane,hit,up]=cases[label],slide=slip<0?'KeyW':'KeyS';
 const tap=(code:string)=>{input.setKey(code,true);input.setKey(code,false);};
 let follow=-1,jump=-1,col=0,stroke:Array<[number,number]>=[],hot:Array<[number,number]>[]=[];
 const g=new Proxy({lineStyle(_w:number,c:number){col=c;return g;},
   beginPath(){stroke=[];return g;},moveTo(x:number,y:number){stroke.push([x,y]);return g;},
   lineTo(x:number,y:number){stroke.push([x,y]);return g;},
   strokePath(){if(col===0xc9f9e8||col===0x81d1cb)hot.push(stroke);return g;}},
  {get:(o,n)=>n in o?o[n as keyof typeof o]:()=>g}) as unknown as Phaser.GameObjects.Graphics;
 try{
  input.setKey('KeyD',true);input.setKey(slide,true);
  for(let t=0;t<press+75;t++){
   if(t===drive)input.setKey('KeyD',false);if(t===Math.abs(slip))input.setKey(slide,false);
   if(t===press){if(lane)input.setKey('Key'+lane,true);tap('Key'+key);if(lane)input.setKey('Key'+lane,false);}
   if(t===follow)tap('KeyJ');if(t===jump)tap('Space');
   sim.update(1/60,input.sample());const f=sim.snapshot,p=f.player,list=sim.drainEvents();events.push(...list);
   if(label==='follow'&&list.some(e=>e.moveId==='sky_break'&&e.phase==='chase'))follow=t+7;
   if(label==='cheap'&&list.some(e=>e.type==='hit'&&e.moveId==='sword_rise'&&e.data?.impact==='launch'))jump=t+1;
   fx.consume(list,()=>undefined);
   hot=[];fx.draw(g,g,f.time,{effects,reducedFlash:true,reducedShake:true,muted:true},p);
   rows.push({t,z:p.z,x:p.x,y:p.y,action:p.action?.id,hot,e:list});
  }
 }finally{fx.clear();input.dispose();sim.dispose();}
 return {rows,events,hit,up};
}
it('真实 E 自追：付费主刃仍原拍，停顿时没有第二静止高弧，只有起升后真实脚线',()=>{
 for(const label of ['path','kiln'] as const)for(const effects of [false,true]){
  const r=play(label,effects),h=r.rows[r.hit],u=r.rows[r.up];
  expect(h.e.find(e=>e.type==='hit'&&e.moveId==='sky_break')?.amount).toBe(label==='path'?40:46);
  expect(h.e.some(e=>e.moveId==='sky_break'&&e.phase==='chase')).toBe(true);
  expect(h.z).toBe(1);
  expect(r.rows.slice(0,r.up).every(v=>!v.hot.length)).toBe(true);
  expect(u.z).toBeCloseTo(8.11389,5);
  expect(u.hot).toHaveLength(2);
  for(const [i,one]of u.hot.entries()){
   expect(one.at(-1)).toEqual([u.x+(i?6:-6),u.y-u.z+3]);
   expect(one.length).toBeGreaterThan(1);
   expect(one[0][1]).toBeGreaterThan(one.at(-1)![1]);
  }
 }
});
it('未触、Boss不抬、普通I后自己接空和真空J接管都不借付费 E 上升尾迹',()=>{
 for(const label of ['missed','boss','cheap'] as const){
  const r=play(label,false);
  expect(r.rows.every(v=>!v.hot.length)).toBe(true);
  if(label==='boss')expect(r.events.find(e=>e.type==='hit'&&e.moveId==='sky_break')?.amount).toBe(52);
  if(label==='cheap'){
   expect(r.events.find(e=>e.type==='hit'&&e.moveId==='sword_rise')?.amount).toBe(29);
   expect(r.events.some(e=>e.moveId==='jump'&&e.phase==='chase')).toBe(true);
   expect(r.rows.some(v=>v.z>8)).toBe(true);
  }
 }
 const f=play('follow',false);
 expect(f.rows[f.up].hot).toHaveLength(2);
 const j=f.rows.find(x=>x.action==='air_1')!;
 expect(j.hot).toEqual([]);expect(j.z).toBeGreaterThan(27);
 expect(f.events.find(e=>e.type==='hit'&&e.moveId==='air_1')?.amount).toBe(26);
});
