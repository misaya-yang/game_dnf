import {describe,expect,it} from 'vitest';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {currentLoadout,freshState} from '../../src/domain/progression';
import type {ClassId,CombatEvent} from '../../src/shared/types';

function apparatus(hero:ClassId='swordsman'){
 const host=new EventTarget(),c=new CombatSystem({player:currentLoadout(freshState(hero)),enemies:[],width:1280,difficulty:'standard'});
 const input=new InputController(host as Window,undefined,()=>c.clearInput());
 const events:CombatEvent[]=[];
 const tick=(d=1/60)=>{const f=input.sample();c.update(d,f);events.push(...c.drainEvents());return f;};
 const steps=(n:number)=>{for(let i=0;i<n;i++)tick();};
 const pressed=(code:string)=>input.setKey(code,true),up=(code:string)=>input.setKey(code,false);
 const start=(e:CombatEvent)=>e.actorId==='player'&&e.type==='action'&&e.phase==='start';
 const starts=()=>events.filter(start).map(e=>e.moveId!);
 const pointer=(kind:string)=>{
  const p=new Event(kind,{cancelable:true});
  Object.defineProperties(p,{pointerType:{value:'mouse'},button:{value:2},target:{value:{tagName:'CANVAS'}}});host.dispatchEvent(p);
 };
 return {host,c,input,tick,steps,pressed,up,starts,events,pointer,dispose:()=>{input.dispose();c.dispose();}};
}

describe('指针中断不是抬起',()=>{
 it.each(['swordsman','mage'] as const)('满蓄 %s 意外取消没有资源或延迟释放，新键盘移动不断',hero=>{
  const h=apparatus(hero);try{
   const charge=hero==='mage'?'mage_charge':'sword_charge';
   h.pressed('TouchHeavy');h.steps(33);h.pressed('KeyW');h.tick();
   expect(h.c.player.action?.id).toBe(charge);
   const {y,mana,stamina}=h.c.player;h.input.cancelPointerKey('TouchHeavy');
   expect(h.tick()).toMatchObject({heavy:false,heavyReleased:false,y:-1,events:[{kind:'heavy-cancel'}]});
   expect(h.c.player.y).toBeLessThan(y);expect([h.c.player.mana,h.c.player.stamina]).toEqual([mana,stamina]);
   expect(h.c.player.action).toBeFalsy();h.steps(75);
   expect(h.starts()).toEqual([charge]);expect(h.events.some(e=>e.type==='action'&&e.moveId===charge&&e.phase==='interrupted')).toBe(true);
  }finally{h.dispose();}
 });
 it('同一采样点手指碰到后中断，不会凭空出短重击；独立J保留',()=>{
  const h=apparatus();try{
   h.pressed('TouchHeavy');h.input.cancelPointerKey('TouchHeavy');
   h.pressed('KeyJ');h.up('KeyJ');
   expect(h.tick().events?.map(e=>e.kind)).toEqual(['heavy','heavy-cancel','light']);
   h.steps(30);expect(h.starts()).toEqual(['ground_1']);
  }finally{h.dispose();}
 });
 it('已经提交真实抬起的蓄力，与后来新触下再取消分开',()=>{
  const h=apparatus();try{
   h.pressed('TouchHeavy');h.steps(33);
   h.up('TouchHeavy');h.pressed('TouchHeavy');h.input.cancelPointerKey('TouchHeavy');
   expect(h.tick().events?.map(e=>e.kind)).toEqual(['heavy-release','heavy','heavy-cancel']);
   h.steps(30);expect(h.starts()).toEqual(['sword_charge','sword_crescent']);
  }finally{h.dispose();}
 });
 it('后来的取消不撤回已合理付费的抱锋快拔，也不会补出第二重刀',()=>{
  const h=apparatus();try{
   h.pressed('TouchHeavy');h.steps(10);h.pressed('TouchLight');h.up('TouchLight');h.tick();
   expect(h.starts()).toEqual(['sword_charge','stance_draw']);const paid=h.c.player.stamina;
   h.input.cancelPointerKey('TouchHeavy');expect(h.tick().heavyReleased).toBe(false);
   expect(h.c.player.action?.id).toBe('stance_draw');expect(h.c.player.stamina).toBe(paid);
   h.steps(37);expect(h.starts()).toEqual(['sword_charge','stance_draw']);
   expect(h.events.some(e=>e.type==='action'&&e.phase==='strike'&&e.moveId==='stance_draw')).toBe(true);
  }finally{h.dispose();}
 });
 it('触重中断时保持真实I，只有I真实松开才出一次',()=>{
  const h=apparatus();try{
   h.pressed('TouchHeavy');h.steps(26);h.pressed('KeyI');h.steps(8);
   h.input.cancelPointerKey('TouchHeavy');const f=h.tick();expect(f.heavy).toBe(true);expect(f.events).toBeUndefined();
   expect(h.c.player.action?.id).toBe('sword_charge');
   h.up('KeyI');expect(h.tick().events?.map(e=>e.kind)).toEqual(['heavy-release']);h.steps(30);
   expect(h.starts()).toEqual(['sword_charge','sword_crescent']);
  }finally{h.dispose();}
 });
 it.each(['pointerup','pointercancel'])('鼠标右键使用同一终止契约：%s',terminal=>{
  const h=apparatus();try{
   h.pointer('pointerdown');h.steps(33);h.pointer(terminal);const f=h.tick();h.steps(30);
   const cancel=terminal==='pointercancel';
   expect(f.events?.map(e=>e.kind)).toEqual([cancel?'heavy-cancel':'heavy-release']);
   expect(f.heavyReleased).toBe(!cancel);expect(h.starts()).toEqual(cancel?['sword_charge']:['sword_charge','sword_crescent']);
  }finally{h.dispose();}
 });
});
