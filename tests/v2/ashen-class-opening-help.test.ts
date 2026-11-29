/** Fresh standard careers, official Q1 route and normal InputController commands, then real Help SSR. */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime,type UiState} from '../../src/game/Runtime';
import type {ClassId,CombatEvent} from '../../src/shared/types';
import {Panels} from '../../src/ui/Panels';

const directions=['KeyW','KeyS','KeyD'] as const;
const swordActions=['sword_rise','heel_break','sword_lunge'];
const labelledSword=['W + I','S + I','A / D + I','踏盾踢','突进重刺'];
function fresh(hero:ClassId,field:boolean){
 let raw:string|null=null;
 const disk={getItem:()=>raw,setItem:(_k:string,s:string)=>{raw=s;}};
 const c=Campaign.newGame(hero,'standard',disk);
 expect(c.state.classId).toBe(hero);expect(c.state.level).toBe(1);
 expect(c.state.townPosition).toEqual({x:282,y:445});
 if(field){
  expect(c.acceptQuest('q1','keeper')).toBe(true);
  expect(c.enterDungeon('rootcourt','standard')).toBe(true);
  expect(c.currentRoom()?.key).toBe('path');
 }
 runtime.campaign=c;return {c,raw:()=>raw};
}
function sim(c:Campaign){
 return new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:c.state.difficulty,
  seed:c.state.runCounter+17,width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},training:false});
}
function presses(hero:ClassId,dir:string,button='KeyI',release=4){
 const {c}=fresh(hero,true),arena=sim(c),io=new InputController(new EventTarget() as Window);
 const events:CombatEvent[]=[];
 try{
  if(dir)io.setKey(dir,true);
  io.setKey(button,true);
  for(let n=0;n<52;n++){
   if(n===release){io.setKey(button,false);if(dir)io.setKey(dir,false);}
   arena.update(1/60,io.sample());events.push(...arena.drainEvents());
  }
 }finally{io.dispose();arena.dispose();}
 return events;
}
function render(c:Campaign,ask=true){
 const view:UiState={...runtime.getSnapshot(),campaign:c.state,combat:null,
  scene:c.state.route==='town'?'Town':'Dungeon',screen:'play',training:false,
  panels:[{id:1,kind:'pause'},...(ask?[{id:2,kind:'help' as const}]:[])]};
 return renderToStaticMarkup(createElement(Panels,{view}));
}
const moves=(x:CombatEvent[])=>x.filter(x=>x.type==='action'&&x.actorId==='player'&&x.phase==='start').map(x=>x.moveId);
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.campaign=null;runtime.bindCombat(null);});

it('实际Lv1法师三个方向+I都发棱光，不应在自己的帮助里把剑士的上挑、踏盾踢、突刺写成能用',()=>{
 for(const dir of directions){
  const got=moves(presses('mage',dir));
  expect(got.slice(0,2)).toEqual(['mage_charge','mage_prism']);
  expect(got.some(x=>swordActions.includes(x!))).toBe(false);
 }
 const {c,raw}=fresh('mage',true),before=raw(),help=render(c);
 for(const wrong of labelledSword)expect(help).not.toContain(wrong);
 expect(help).toContain('近处点按放棱光');
 expect(help).toContain('蓄够再松手贯日');
 expect(help).toContain('命中可补星辉');
 expect(render(c,false)).not.toContain('近处点按放棱光');
 expect(raw()).toBe(before);
});
it('同一首房剑士的三个输入真的各有一招，保留横移、踏盾、上挑的按键说明，不把法师的回星写进去',()=>{
 for(const [i,dir] of directions.entries())expect(moves(presses('swordsman',dir))[0]).toBe(swordActions[i]);
 const {c,raw}=fresh('swordsman',true),old=raw(),help=render(c);
 for(const label of labelledSword)expect(help).toContain(label);
 expect(help).not.toContain('近处点按放棱光');
 expect(help).not.toContain('命中可补星辉');
 expect(help).toContain('实际挑飞后再接空格');
 expect(raw()).toBe(old);
});
it('法师真首房直针/布栏是实际两条动作；提示使用当前已装备键，收下技能后不再给空键',()=>{
 const direct=presses('mage','', 'KeyE'),fence=presses('mage','KeyS','KeyE');
 expect(direct.some(e=>e.type==='projectile'&&e.moveId==='rime_bolt'&&e.phase==='release')).toBe(true);
 expect(direct.some(e=>e.kind==='ice-fence')).toBe(false);
 expect(fence.some(e=>e.type==='zone'&&e.kind==='ice-fence'&&e.phase==='mark')).toBe(true);
 expect(fence.some(e=>e.type==='projectile'&&e.moveId==='rime_bolt')).toBe(false);
 const {c,raw}=fresh('mage',false);
 expect(render(c)).toContain('W / S + E');
 expect(render(c)).toContain('R 叩星电');
 expect(c.equipSkill('rime_bolt',4)).toBe(true);
 expect(c.equipSkill(null,2)).toBe(true);
 const before=raw(),swap=render(c);
 expect(swap).not.toContain('W / S + E');
 expect(swap).not.toContain('R 叩星电');
 expect(swap).toContain('W / S + C');
 expect(c.currentBook().equipped.slice(1,5)).toEqual([null,null,'rime_step','rime_bolt']);
 expect(raw()).toBe(before);
 expect(c.equipSkill(null,4)).toBe(true);
 expect(render(c)).not.toContain('W / S + C');
});
