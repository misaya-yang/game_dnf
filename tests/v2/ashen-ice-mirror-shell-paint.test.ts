import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {iceMirrorAbsorbTime,isIceMirrorShell} from '../../src/game/vfx/iceMirrorShell';
import type {CombatEvent} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));
const raw=readFileSync(new URL('./fixtures/first-mage-greyharbor-mirror-choice.raw.json',import.meta.url),'utf8');
const filler=0x72bfcf,crack=0xe1fcf2;
function play(mode:'spend'|'keep'|'absent'|'late',effects:boolean){
 const c=new Campaign(JSON.parse(raw),null);expect(c.state.townPosition).toEqual({x:282,y:445});
 expect(c.learn('ice_mirror',4)).toBe(true);expect(c.acceptQuest('q2','scribe')).toBe(true);
 expect(c.enterDungeon('belltower','standard')).toBe(true);expect(c.currentRoom()?.key).toBe('market');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,difficulty:c.state.difficulty,
   seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const input=new InputController(new EventTarget() as Window),frames=[],events:Array<CombatEvent&{tick:number}>=[];
 const graphs:Array<Array<[string,...number[]]>>=[];
 const make=(brush=false)=>{
  const log:Array<[string,...number[]]>=[];if(brush)graphs.push(log);
  const pen=new Proxy({},{get:(_target,k)=>k==='clear'?()=>{log.length=0;return pen;}: (...args:number[])=>{if(brush)log.push([String(k),...args]);return pen;}});
  return pen;
 };
 const scene={add:{graphics:()=>make(true),particles:()=>make(),image:()=>make()},registry:{set(){}},
  sys:{updateList:{remove(){}},game:{renderer:{type:1}}},cameras:{main:{worldView:{left:0,right:1280,top:0,bottom:720}}}} as unknown as Phaser.Scene;
 const renderer=new CombatEffects(scene,{effects,reducedFlash:true,reducedShake:true,muted:true});
 const tap=(key:string)=>{input.setKey(key,true);input.setKey(key,false);};
 try{
  input.setKey('KeyD',true);input.setKey('KeyS',true);
  for(let t=0;t<376;t++){
   if(t===13)input.setKey('KeyD',false);if(t===18)input.setKey('KeyS',false);
   if(mode!=='absent'&&t===(mode==='late'?109:105))tap('KeyC');
   if(mode==='spend'&&t===113){input.setKey('KeyD',true);tap('KeyE');input.setKey('KeyD',false);}
   sim.update(1/60,input.sample());const f=sim.snapshot,list=sim.drainEvents();events.push(...list.map(e=>({...e,tick:t})));
   renderer.consume(list);renderer.sync(f,1/60);
   const p=f.player,ward=f.zones.find(z=>isIceMirrorShell(z,p));
   const g=graphs[0],color=(pen:Array<[string,...number[]]>,c:number)=>pen.filter(q=>(q[0]==='lineStyle'?q[2]:q[1])===c);
   const shell=color(g,filler).length,edge=color(g,crack).length;
   expect(graphs.slice(1).every(q=>color(q,filler).length===0)).toBe(true);
   expect(shell).toBe(ward&&ward.active&&ward.life>0&&p.statuses.ward>0&&p.statuses.wardTime>0&&!p.dead?2:0);
   frames.push({t,shell,edge,ward:p.statuses.ward||0,hp:p.hp,marker:!!ward,p:structuredClone(p),events:list});
  }
 }finally{renderer.destroy();input.dispose();sim.dispose();}
 return {frames,events};
}
it('真墓市低/全效：实 C 才出现薄壳，吸收同一拍有玻璃应力，横向 E 舍壳同拍清除',()=>{
 for(const fx of [false,true]){
  const s=play('spend',fx);
  expect(s.frames.slice(0,105).every(v=>!v.shell&&!v.edge)).toBe(true);
  expect(s.frames[111].edge).toBe(0);
  const catchFrame=s.frames[112],gone=s.frames[113];
  expect(catchFrame.events.find(e=>e.phase==='ward-absorb')).toMatchObject({amount:17.6,targetId:'market/mob0'});
  expect(catchFrame).toMatchObject({shell:2,edge:2});expect(catchFrame.ward).toBeCloseTo(40.8,8);
  expect(gone).toMatchObject({shell:0,edge:0,ward:0,marker:false,hp:catchFrame.hp});
  expect(gone.events.some(e=>e.phase==='mirror-counter')).toBe(true);
  expect(s.events.filter(e=>e.moveId==='rime_bolt'&&e.type==='hit').map(e=>[e.tick,e.targetId,e.amount]))
   .toEqual([[118,'market/mob0',23],[143,'market/mob1',50],[169,'market/mob2',50]]);
 }
});
it('空按和晚于攻击无虚假接触；保壳时应力先收，剩余池真实耗尽或到时才退壳',()=>{
 const no=play('absent',false),late=play('late',false),kept=play('keep',false);
 expect(no.frames.every(f=>!f.shell&&!f.edge)).toBe(true);
 expect(late.frames[112]).toMatchObject({shell:0,edge:0});
 expect(late.events.find(e=>e.type==='hit'&&e.targetId==='player')).toMatchObject({tick:112,amount:18});
 expect(late.events.some(e=>e.phase==='ward-absorb')).toBe(false);
 expect(kept.frames[112]).toMatchObject({edge:2,shell:2});
 expect(kept.frames[126]).toMatchObject({edge:0,shell:2});
 expect(kept.frames.some((r,j,a)=>j>126&&a[j-1].shell===2&&r.shell===0)).toBe(true);
 const e=kept.events.find(e=>e.phase==='ward-absorb')!,p=kept.frames[112].p;
 expect(iceMirrorAbsorbTime(e,{...p,classId:'swordsman'})).toBeUndefined();
});
