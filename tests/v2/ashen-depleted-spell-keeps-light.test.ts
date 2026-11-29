import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const path=['path','first-mage-path-earned-low-mana','630a04cf36d54eb464a44897f66c19f02c9b81ceb4c3124e676ff1fba770cbd9',18,16,18] as const;
const kiln=['kiln','first-mage-kiln-earned-low-mana','83a7b7e4ef34f30482c85cf9caf0042bf50e2f59ae06edf64f81435b4abbd8f1',0,-4,68] as const;
const ready=['path','first-mage-path-explicit-aim','ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364',18,16,18] as const;
function run(o:typeof path|typeof kiln|typeof ready,keys:string[]){
 const [room,fixture,pin,walk,slide,at]=o;
 const raw=readFileSync(new URL('./fixtures/'+fixture+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(pin);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.run?.room]).toEqual(['mage','standard',room]);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const p=s.player,i=new InputController(new EventTarget() as Window),axis=slide<0?'KeyW':'KeyS';
 const trace:(CombatEvent&{tick:number})[]=[];let before:unknown,events:unknown,first:unknown;
 try{
  for(let t=0;t<=at+92&&!p.dead;t++){
   if(t===0){if(walk)i.setKey('KeyD',true);if(slide)i.setKey(axis,true);}
   if(t===walk&&walk)i.setKey('KeyD',false);
   if(t===Math.abs(slide)&&slide)i.setKey(axis,false);
   if(t===at){before=structuredClone(s.snapshot);for(const key of keys){i.setKey(key,true);i.setKey(key,false);}}
   const f=i.sample();if(t===at)events=f.events?.map(e=>e.kind);
   s.update(1/60,f);trace.push(...s.drainEvents().map(e=>({...e,tick:t})));
   if(t===at)first={mana:p.mana,ready:Object.keys(p.cooldowns).filter(k=>!!p.cooldowns[k])};
  }
  const start=trace.filter(e=>e.actorId==='player'&&e.phase==='start');
  const hit=trace.filter(e=>e.type==='hit').map(e=>[e.moveId,e.targetId,e.amount,e.tick]);
  const messages=trace.filter(e=>e.type==='message'&&e.text?.includes('星辉不足'));
  return {before,events,first,start,messages,hit,trace};
 }finally{i.dispose();s.dispose();}
}
it.each(['KeyQ','KeyE'])('空星辉真小径 %s+J，提示仍在但真轻击反应和回蓝不再等一拍',key=>{
 const j=run(path,['KeyJ']),chord=run(path,[key,'KeyJ']),failed=run(path,[key]);
 expect(chord.before).toEqual(j.before);expect(chord.first).toEqual(j.first);
 expect(chord.events).toEqual(['skill','light']);
 expect(chord.messages.map(e=>e.tick)).toEqual([18]);expect(chord.messages).toEqual(failed.messages);
 expect(chord.start.map(e=>[e.moveId,e.tick])).toEqual([['mage_spark',18]]);
 expect(chord.hit).toEqual(j.hit);
 // Paid/failed input must match J-only even after the same real hound retaliation.
 expect(chord.hit).toEqual([['mage_spark','path/mob1',19,23],['thornhound-0','player',18,95]]);
 expect(chord.trace.filter(e=>e.type!=='message').map(({id,...e})=>e)).toEqual(j.trace.filter(e=>e.type!=='message').map(({id,...e})=>e));
});
it('空星辉真炭窑，不改已经要扣的14；现在被打断前真实送出的轻击能中并恢复自己的基本循环',()=>{
 const j=run(kiln,['KeyJ']),chord=run(kiln,['KeyE','KeyJ']);
 expect(chord.before).toEqual(j.before);expect(chord.hit).toEqual(j.hit);
 expect(chord.hit).toEqual([['ashbone-0','player',14,73],['mage_spark','kiln/mob0',19,79]]);
});
it('确实付得起时先出的技能继续拥有该拍，不优先普通攻击；不凭空给没按过的J',()=>{
 const q=run(ready,['KeyQ','KeyJ']),j=run(ready,['KeyQ']),failed=run(path,['KeyQ']);
 expect(q.messages).toHaveLength(0);
 expect(q.start[0]).toEqual(j.start[0]);
 expect(q.start[0]?.moveId).toBe('cinder_bolt');expect(q.start[0]?.tick).toBe(18);
 expect(failed.messages.map(e=>e.tick)).toEqual([18]);expect(failed.start).toHaveLength(0);
});
