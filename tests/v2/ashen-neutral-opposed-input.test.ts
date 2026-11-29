import {describe,expect,it} from 'vitest';
import {InputController} from '../../src/game/combat/bindings';

describe('方向对冲只取消仍同时按住的一轴，不吞真实短点或有序出招',()=>{
 it.each([['KeyA','KeyD','x'],['KeyS','KeyW','y']] as const)('双触点 %s 与 %s 从首拍中和，松任一立即有仍按方向',(negative,positive,axis)=>{
  const other=axis==='x'?'y':'x';
  const input=new InputController(new EventTarget() as Window);
  if(axis==='x')input.setKey('KeyW',true);
  else input.setKey('KeyA',true);
  input.setKey(negative,true);input.setKey(positive,true);
  expect(input.sample()).toMatchObject({[axis]:0,[other]:-1});
  expect(input.sample()[axis]).toBe(0);
  input.setKey(negative,false);
  expect(input.sample()[axis]).toBe(axis==='x'?1:-1);
  input.setKey(positive,false);
  expect(input.sample()[axis]).toBe(0);
  input.dispose();
 });
 it('完成的单键短点仍只多一拍，且按键间出招保留当时的方向',()=>{
  const input=new InputController(new EventTarget() as Window);
  input.setKey('KeyA',true);input.setKey('KeyA',false);
  expect(input.sample().x).toBe(-1);expect(input.sample().x).toBe(0);
  input.setKey('KeyA',true);input.setKey('KeyQ',true);input.setKey('KeyQ',false);
  input.setKey('KeyD',true);input.setKey('KeyL',true);input.setKey('KeyL',false);
  const slice=input.sample();
  expect(slice.x).toBe(0);
  expect(slice.events).toEqual([{kind:'skill',slot:0,x:-1,y:0},{kind:'parry',slot:null,x:0,y:0}]);
  input.dispose();
 });
});
