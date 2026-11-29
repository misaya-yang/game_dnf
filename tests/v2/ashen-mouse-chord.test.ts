import {describe,expect,it} from 'vitest';
import {InputController} from '../../src/game/combat/bindings';

function mouse(w:EventTarget,type:string,button:number,buttons:number,tagName='CANVAS',pointerType='mouse'){
 const e=new Event(type,{cancelable:true});
 Object.defineProperties(e,Object.fromEntries(Object.entries({button,buttons,pointerType,target:{tagName}}).map(([k,v])=>[k,{value:v}])));
 w.dispatchEvent(e);
}
function setup(){const w=new EventTarget(),i=new InputController(w as Window);return {w,i,edges:()=>i.sample().events?.map(e=>e.kind)??[]};}

describe('native mouse chord continuity',()=>{
 it('starts a distinct left input under held right, and releases right before left',()=>{
  const {w,i,edges}=setup();
  mouse(w,'pointerdown',2,2);expect(edges()).toEqual(['heavy']);
  mouse(w,'pointermove',0,3);expect(edges()).toEqual(['light']);
  mouse(w,'pointermove',-1,3);expect(edges()).toEqual([]);
  mouse(w,'pointermove',2,1,'DIV');
  const f=i.sample();expect(f.events?.map(e=>e.kind)).toEqual(['heavy-release']);expect(f.heavy).toBe(false);expect(f.light).toBe(true);
  mouse(w,'pointerup',0,0,'DIV');expect(i.sample()).toMatchObject({heavy:false,light:false});
  mouse(w,'pointerdown',2,2);expect(edges()).toEqual(['heavy']);i.dispose();
 });
 it('preserves pressed/released heavy in a left-held packet',()=>{
  const {w,i,edges}=setup();
  mouse(w,'pointerdown',0,1);mouse(w,'pointermove',2,3);mouse(w,'pointermove',2,1);
  expect(edges()).toEqual(['light','heavy','heavy-release']);
  mouse(w,'pointerup',0,0);expect(i.sample()).toMatchObject({heavy:false,light:false});i.dispose();
 });
 it('never starts from ordinary dragging, other UI, or a touch pointer, and cancels inferred loss only',()=>{
  const {w,i,edges}=setup();
  mouse(w,'pointerdown',2,2,'BUTTON');
  mouse(w,'pointermove',-1,2);
  mouse(w,'pointermove',0,3,'BUTTON');
  mouse(w,'pointermove',0,3,'CANVAS','touch');
  expect(edges()).toEqual([]);
  mouse(w,'pointerdown',2,2);
  expect(edges()).toEqual(['heavy']);
  mouse(w,'pointermove',-1,0);
  expect(edges()).toEqual(['heavy-cancel']);
  i.dispose();
 });
 it('mixed keyboard ownership survives both genuine mouse release and pointer cancellation',()=>{
  for(const event of ['pointermove','pointercancel']){
   const {w,i,edges}=setup();
   mouse(w,'pointerdown',2,2);expect(edges()).toEqual(['heavy']);
   i.setKey('KeyI',true);mouse(w,event,2,1);
   const f=i.sample();expect(f.events).toBeUndefined();expect(f.heavy).toBe(true);
   i.setKey('KeyI',false);expect(edges()).toEqual(['heavy-release']);i.dispose();
  }
 });
});
