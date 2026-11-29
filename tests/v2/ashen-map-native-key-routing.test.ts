import {describe,expect,it} from 'vitest';
import {InputController} from '../../src/game/combat/bindings';

function rig(){
 const target=new EventTarget(),mode={map:false},commands:string[]=[];
 Object.defineProperty(target,'navigator',{value:{}});
 Object.defineProperty(target,'document',{value:{querySelector:(s:string)=>s==='.world-screen'&&mode.map?{}:null}});
 const inputs=new InputController(target as Window,c=>commands.push(c));
 function event(code:string,shift=false,nativeHandled=false){
  const e=new Event('keydown',{cancelable:true});
  Object.defineProperties(e,{code:{value:code},shiftKey:{value:shift},repeat:{value:false}});
  if(nativeHandled)e.preventDefault();target.dispatchEvent(e);
  const release=new Event('keyup');Object.defineProperty(release,'code',{value:code});
  target.dispatchEvent(release);return e.defaultPrevented;
 }
 return {target,mode,commands,inputs,event};
}
describe('舆图由Tab打开，浏览时保留浏览器的键盘路径',()=>{
 it('从游戏打开、正逆浏览、原生Escape边界，回到战斗才处理空格/J',()=>{
  const h=rig();try{
   expect(h.event('Tab')).toBe(true);expect(h.commands).toEqual(['map']);
   h.mode.map=true;
   for(const [key,shift] of [['Tab',false],['Tab',true],['ShiftLeft',true],['Space',false],['ArrowDown',false],['KeyJ',false]] as const)
    expect(h.event(key,shift)).toBe(false);
   expect(h.inputs.sample()).toMatchObject({x:0,y:0,jump:false,dodge:false,light:false,lightPressed:false});
   expect(h.commands).toEqual(['map']);
   expect(h.event('Escape',false,true)).toBe(true);expect(h.commands).toEqual(['map']);
   expect(h.event('Escape')).toBe(false);expect(h.commands).toEqual(['map','pause']);
   h.mode.map=false;
   expect(h.event('Space')).toBe(true);h.event('KeyJ');
   expect(h.inputs.sample().events?.map(q=>q.kind)).toEqual(['jump','light']);
  }finally{h.inputs.dispose();}
 });
});
