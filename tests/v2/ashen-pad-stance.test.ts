import {describe,expect,it} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {currentLoadout,freshState} from '../../src/domain/progression';

function apparatus(stance:()=>boolean){
 const target=new EventTarget(),buttons=Array.from({length:17},()=>({pressed:false}));
 Object.defineProperty(target,'navigator',{value:{getGamepads:()=>[{connected:true,mapping:'standard',buttons,axes:[0,0]}]}});
 return {buttons,input:new InputController(target as Window,undefined,undefined,stance)};
}
describe('手柄抱锋：不需要同一个实体键同时成为轻和重',()=>{
 it('剑士手柄在重击保持后接一枚 RB 轻击，松面键不会再补重斩',()=>{
  const sim=new CombatSystem({player:currentLoadout(freshState('swordsman')),enemies:[],width:1280,difficulty:'standard'});
  const {buttons,input}=apparatus(()=>sim.player.action?.id==='sword_charge');
  const tick=()=>sim.update(1/60,input.sample());
  buttons[8].pressed=buttons[2].pressed=true;tick();
  buttons[8].pressed=false;for(let i=0;i<10;i++)tick();
  buttons[5].pressed=true;for(let i=0;i<7;i++)tick();
  buttons[2].pressed=buttons[5].pressed=false;for(let i=0;i<44;i++)tick();
  expect(sim.drainEvents().filter(e=>e.type==='action'&&e.phase==='start').map(e=>e.moveId)).toEqual(['sword_charge','stance_draw']);
  input.dispose();sim.dispose();
 });
 it('没有剑士抱锋时，RB 的两类技能槽不被改；法师重击时亦保持原键',()=>{
  const {buttons,input}=apparatus(()=>true);
  buttons[5].pressed=true;expect(input.sample().skill).toBe(0);
  buttons[5].pressed=false;input.sample();
  buttons[8].pressed=buttons[5].pressed=true;expect(input.sample().skill).toBe(4);
  input.dispose();
  const mage=apparatus(()=>false);
  mage.buttons[8].pressed=mage.buttons[2].pressed=true;mage.input.sample();
  mage.buttons[5].pressed=true;expect(mage.input.sample()).toMatchObject({skill:4,heavy:true,light:false});
  mage.input.dispose();
 });
});
