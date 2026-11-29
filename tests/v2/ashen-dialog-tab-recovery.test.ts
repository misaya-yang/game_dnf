import {expect,it,vi} from 'vitest';
import {InputController,type UiCommand} from '../../src/game/combat/bindings';

function rig(mode:'body'|'disabled'|'inside'|'world'|'empty',shift=false){
 const keyTarget=new EventTarget();
 const first={offsetParent:{},matches:()=>false,focus:vi.fn()};
 const hidden={offsetParent:null,matches:()=>false,focus:vi.fn()};
 const last={offsetParent:{},matches:()=>false,focus:vi.fn()};
 const target={matches:(s:string)=>s===':disabled'&&mode==='disabled',
  closest:()=>mode==='inside'||mode==='disabled'?{}:null};
 const older={contains:()=>false,focus:vi.fn()};
 const focusable=mode!=='empty';
 const top={contains:()=>mode==='disabled'||mode==='inside',focus:vi.fn(),querySelectorAll:()=>focusable?[first,hidden,last]:[]};
 const active=mode==='world'?[]:[older,top];
 const doc={querySelector:()=>null,querySelectorAll:()=>({length:active.length,item:(i:number)=>active[i]??null})};
 const w=Object.assign(keyTarget,{document:doc}) as unknown as Window;
 const received:UiCommand[]=[];
 const c=new InputController(w,x=>received.push(x));
 const ev=Object.assign(new Event('keydown',{cancelable:true}),{code:'Tab',shiftKey:shift,repeat:false});
 Object.defineProperty(ev,'target',{value:target});
 try{w.dispatchEvent(ev);}finally{c.dispose();}
 return {received,ev,older,first,hidden,last,top};
}
it('a disappeared or disabled slot button cannot turn the next Tab into a map hotkey',()=>{
 const focus=rig('body'),reverse=rig('disabled',true);
 expect(focus.first.focus).toHaveBeenCalledWith({preventScroll:true});
 expect(reverse.last.focus).toHaveBeenCalledWith({preventScroll:true});
 for(const x of [focus,reverse]){
   expect(x.received).toEqual([]);expect(x.ev.defaultPrevented).toBe(true);
   expect(x.hidden.focus).not.toHaveBeenCalled();expect(x.older.focus).not.toHaveBeenCalled();
 }
});
it('only recovers the actual top dialog and leaves normal within-dialog and world Tab paths distinct',()=>{
 const inside=rig('inside'),world=rig('world'),empty=rig('empty');
 expect(inside.first.focus).not.toHaveBeenCalled();expect(inside.ev.defaultPrevented).toBe(false);
 expect(world.received).toEqual(['map']);expect(world.ev.defaultPrevented).toBe(true);
 expect(empty.top.focus).toHaveBeenCalledWith({preventScroll:true});
});
