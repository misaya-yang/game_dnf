import {describe,expect,it} from 'vitest';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {currentLoadout,freshState} from '../../src/domain/progression';

function makePad(index:number,id='controller-'+index){return {index,id,connected:true,mapping:'standard',axes:[0,0],buttons:Array.from({length:17},()=>({pressed:false}))};}
function apparatus(){
 const win=new EventTarget(),pad=makePad(0);
 const status={attached:true,clears:0,other:null as ReturnType<typeof makePad>|null};
 Object.defineProperty(win,'navigator',{value:{getGamepads:()=>[status.attached?pad:null,status.other]}});
 const s=new CombatSystem({player:currentLoadout(freshState('swordsman')),enemies:[],width:1280,difficulty:'standard'});
 const i=new InputController(win as Window,undefined,()=>{status.clears++;s.clearInput()},()=>s.player.action?.id==='sword_charge');
 const tick=(dt=1/60)=>{const f=i.sample();s.update(dt,f);return f};
 const disconnect=(p=pad)=>{const e=new Event('gamepaddisconnected');Object.defineProperty(e,'gamepad',{value:{...p,connected:false}});win.dispatchEvent(e);};
 return {win,pad,status,s,i,tick,disconnect,dispose:()=>{i.dispose();s.dispose()}};
}
const starts=(s:CombatSystem)=>s.drainEvents().filter(e=>e.actorId==='player'&&e.type==='action'&&e.phase==='start').map(e=>e.moveId);
describe('手柄断连只退役自己；实际失焦仍全清',()=>{
 it('保住键盘持续的上移和同拍触控闪避；真失焦仍清',()=>{
  const h=apparatus();try{
   h.tick();h.i.setKey('KeyW',true);expect(h.tick().y).toBe(-1);
   h.i.setKey('TouchDodge',true);h.i.setKey('TouchDodge',false);h.status.attached=false;
   expect(h.tick()).toMatchObject({y:-1,dodge:true,events:[{kind:'dodge',x:0,y:-1,slot:null}]});
   expect(h.tick()).toMatchObject({y:-1,dodge:false});expect(h.status.clears).toBe(0);
   h.win.dispatchEvent(new Event('blur'));expect(h.tick().y).toBe(0);expect(h.status.clears).toBe(1);
  }finally{h.dispose()}
 });
 it('键盘蓄力遇静默手柄掉线不断；只有真实松 I 才出重刀',()=>{
  const h=apparatus();try{
   h.tick();h.i.setKey('KeyI',true);h.tick();for(let i=0;i<16;i++)h.tick();h.status.attached=false;
   const unplug=h.tick();expect([unplug.heavy,unplug.heavyReleased,h.s.player.action?.id]).toEqual([true,false,'sword_charge']);
   h.i.setKey('KeyI',false);expect(h.tick().heavyReleased).toBe(true);for(let i=0;i<60;i++)h.tick();
   const starts=h.s.drainEvents().filter(e=>e.type==='action'&&e.phase==='start').map(e=>e.moveId);
   expect(starts[0]).toBe('sword_charge');expect(starts).toHaveLength(2);
  }finally{h.dispose()}
 });
 it('真正握住手柄蓄力时断连：不能把断连当松手，也不能遗留蓄力',()=>{
  const h=apparatus();try{
   h.tick();h.pad.buttons[8].pressed=h.pad.buttons[2].pressed=true;for(let i=0;i<13;i++)h.tick();
   expect(h.s.player.action?.id).toBe('sword_charge');h.status.attached=false;
   expect(h.tick()).toMatchObject({heavy:false,heavyPressed:false,heavyReleased:false,padLost:[{epoch:1,heavy:'lost'}]});for(let i=0;i<100;i++)h.tick();
   expect(h.s.player.action).toBeFalsy();expect(h.status.clears).toBe(0);
   expect(h.s.drainEvents().filter(x=>x.actorId==='player'&&x.type==='action').map(x=>[x.moveId,x.phase])).toEqual([
    ['sword_charge','start'],['sword_charge','interrupted']
   ]);
  }finally{h.dispose()}
 });
 it('暂停期间只轮询且设备退役，恢复全清不会漏入按键；新鲜键盘输入仍立即开始',()=>{
  const h=apparatus();try{
   h.tick();h.pad.buttons[8].pressed=h.pad.buttons[2].pressed=true;
   for(let i=0;i<31;i++)h.tick();h.i.setKey('KeyW',true);h.tick();
   expect(h.s.player.action?.id).toBe('sword_charge');
   // Runtime.presentPanel calls clear; Scenes while paused only polls;
   // Runtime.closePanel calls clear again, before returning to sample.
   h.i.clear();expect(h.s.player.action).toBeFalsy();
   const fresh=makePad(1);fresh.buttons[8].pressed=fresh.buttons[2].pressed=true;
   h.status.attached=false;h.status.other=fresh;h.i.pollGamepad();h.i.clear();
   const f=h.tick();expect(f).toMatchObject({x:0,y:0,heavy:false,heavyPressed:false,heavyReleased:false});
   expect(f.padLost).toBeUndefined();expect(h.status.clears).toBe(2);
   h.i.setKey('KeyJ',true);expect(h.tick()).toMatchObject({lightPressed:true,heavy:false});
   expect(starts(h.s)).toEqual(['sword_charge','ground_1']);
  }finally{h.dispose()}
 });
 it('真的松键也不能藏着已退役手柄的未执行缓冲；键盘新命令可照常执行',()=>{
  const h=apparatus();try{
   h.tick();h.pad.buttons[0].pressed=true;h.i.pollGamepad();h.i.setKey('KeyJ',true);h.i.setKey('KeyJ',false);
   const press=h.tick(1/120);expect(press.events).toMatchObject([{kind:'jump',padEpoch:1},{kind:'light'}]);
   expect(h.s.player.action).toBeFalsy();expect(h.s.player.z).toBe(0);
   h.pad.buttons[0].pressed=false;h.i.pollGamepad();h.status.attached=false;
   const f=h.tick(1/120);
   expect(f).toMatchObject({jump:false,lightPressed:false,padLost:[{epoch:1,heavy:'none'}]});
   for(let i=0;i<40;i++)h.tick();
   const events=h.s.drainEvents().filter(e=>e.actorId==='player');
   expect(events.filter(e=>e.type==='action'&&e.phase==='start').map(e=>e.moveId)).toEqual(['ground_1']);
   expect(events.some(e=>e.type==='land'||e.moveId==='jump')).toBe(false);expect(h.status.clears).toBe(0);
   expect(h.s.player.z).toBe(0);
  }finally{h.dispose()}
 });
 it('下标较低的第二手柄出现不抢已选设备；同一设备的真实松手仍释放重刀',()=>{
  const h=apparatus();try{
   h.status.attached=false;const active=makePad(1);h.status.other=active;h.tick();
   active.buttons[8].pressed=active.buttons[2].pressed=true;for(let i=0;i<32;i++)h.tick();
   h.status.attached=true;h.pad.buttons[1].pressed=true;
   expect(h.tick()).toMatchObject({heavy:true,heavyReleased:false,dodge:false});expect(h.s.player.action?.id).toBe('sword_charge');
   // Browser may return a new wrapper every poll. Same index+id, real button up.
   h.status.other=makePad(1);expect(h.tick()).toMatchObject({heavy:false,heavyReleased:true,events:[{kind:'heavy-release',padEpoch:1}]});
   expect(starts(h.s)).toEqual(['sword_charge','sword_crescent']);
  }finally{h.dispose()}
 });
 it.each([false,true])('同槽换接（同型号真实事件=%s）只取消，不以新设备的中立作为松键',sameModel=>{
  const h=apparatus();try{
   h.tick();h.pad.buttons[8].pressed=h.pad.buttons[2].pressed=true;for(let i=0;i<32;i++)h.tick();
   const next=makePad(0,sameModel?h.pad.id:'replaced-player-pad');
   h.status.attached=false;h.status.other=next;next.axes[0]=.82;next.buttons[2].pressed=true;
   if(sameModel)h.disconnect();
   const loss=h.tick();expect(loss).toMatchObject({x:0,heavy:false,heavyReleased:false,light:false,lightPressed:false,padLost:[{epoch:1,heavy:'lost'}]});
   expect(h.s.player.action).toBeFalsy();expect(h.s.player.stamina).toBe(h.s.player.maxStamina);
   expect(h.tick()).toMatchObject({x:0,light:false,lightPressed:false});
   next.axes[0]=0;next.buttons[2].pressed=false;expect(h.tick()).toMatchObject({x:0,light:false,lightPressed:false});
   next.buttons[2].pressed=true;expect(h.tick()).toMatchObject({light:true,lightPressed:true,events:[{kind:'light',padEpoch:2}]});
   expect(starts(h.s)).toEqual(['sword_charge','ground_1']);
  }finally{h.dispose()}
 });
 it('真同时按住的键盘/触控蓄力可承接即将执行的手柄重击；真抬起才结算',()=>{
  const h=apparatus();try{
   h.tick();h.pad.buttons[8].pressed=h.pad.buttons[2].pressed=true;
   expect(h.tick(1/120).events).toMatchObject([{kind:'heavy',padEpoch:1}]);expect(h.s.player.action).toBeFalsy();
   h.i.setKey('TouchHeavy',true);h.status.attached=false;h.disconnect();
   expect(h.tick(1/120)).toMatchObject({heavy:true,heavyPressed:false,heavyReleased:false,padLost:[{epoch:1,heavy:'continued'}]});
   expect(h.s.player.action?.id).toBe('sword_charge');for(let i=0;i<31;i++)h.tick();
   h.i.setKey('TouchHeavy',false);expect(h.tick().heavyReleased).toBe(true);
   expect(starts(h.s)).toEqual(['sword_charge','sword_crescent']);
  }finally{h.dispose()}
 });
 it('PadHeavy 启动，键盘 I 真已共同按住，设备断连后保持满蓄；只在 I 真松才花气力出一刀',()=>{
  const h=apparatus();try{
   h.tick();h.pad.buttons[8].pressed=h.pad.buttons[2].pressed=true;for(let i=0;i<25;i++)h.tick();
   h.i.setKey('KeyI',true);for(let i=0;i<8;i++)h.tick();
   const before=h.s.player.action?.elapsed;expect(before).toBeGreaterThan(.49);
   const stamina=h.s.player.stamina;h.status.attached=false;h.disconnect();
   expect(h.tick()).toMatchObject({heavy:true,heavyPressed:false,heavyReleased:false,padLost:[{epoch:1,heavy:'continued'}]});
   expect(h.s.player.action?.id).toBe('sword_charge');expect(h.s.player.action?.elapsed).toBeGreaterThan(before!);expect(h.s.player.stamina).toBe(stamina);
   for(let i=0;i<8;i++)h.tick();expect(h.s.player.action?.id).toBe('sword_charge');
   h.i.setKey('KeyI',false);expect(h.tick()).toMatchObject({heavy:false,heavyReleased:true,events:[{kind:'heavy-release',x:0,y:0,slot:null}]});
   expect(h.s.player.stamina).toBe(stamina-9);expect(starts(h.s)).toEqual(['sword_charge','sword_crescent']);
  }finally{h.dispose()}
 });
 it('键盘原先发起但先松掉、手柄最后持有的重击，真断连仍不出假技能',()=>{
  const h=apparatus();try{
   h.tick();h.i.setKey('KeyI',true);h.tick();h.pad.buttons[8].pressed=h.pad.buttons[2].pressed=true;h.tick();
   h.i.setKey('KeyI',false);expect(h.tick().heavyReleased).toBe(false);for(let i=0;i<31;i++)h.tick();
   h.status.attached=false;expect(h.tick()).toMatchObject({heavy:false,heavyReleased:false,padLost:[{epoch:1,heavy:'lost'}]});
   expect(starts(h.s)).toEqual(['sword_charge']);expect(h.s.player.action).toBeFalsy();
  }finally{h.dispose()}
 });
 it('断连后才按 I 的同采样新手不能继承旧蓄力，再开始新时钟',()=>{
  const h=apparatus();try{
   h.tick();h.pad.buttons[8].pressed=h.pad.buttons[2].pressed=true;for(let i=0;i<32;i++)h.tick();
   h.status.attached=false;h.disconnect();h.i.setKey('KeyI',true);
   expect(h.tick()).toMatchObject({heavy:true,heavyPressed:true,heavyReleased:false,padLost:[{epoch:1,heavy:'lost'}]});
   expect(h.s.player.action?.id).toBe('sword_charge');expect(h.s.player.action?.elapsed).toBeLessThan(.04);
   expect(h.s.drainEvents().filter(e=>e.type==='action').map(e=>[e.moveId,e.phase])).toEqual([
    ['sword_charge','start'],['sword_charge','interrupted'],['sword_charge','start']]);
  }finally{h.dispose()}
 });
 it('同设备已实见抬键的边即使还没进战斗也是真的，随后断连不应吞掉它',()=>{
  const h=apparatus();try{
   h.tick();h.pad.buttons[8].pressed=h.pad.buttons[2].pressed=true;for(let i=0;i<32;i++)h.tick();
   h.pad.buttons[2].pressed=false;h.i.pollGamepad();h.status.attached=false;h.disconnect();
   expect(h.tick()).toMatchObject({heavy:false,heavyReleased:true,padLost:[{epoch:1,heavy:'none'}]});
   expect(starts(h.s)).toEqual(['sword_charge','sword_crescent']);
  }finally{h.dispose()}
 });
});
