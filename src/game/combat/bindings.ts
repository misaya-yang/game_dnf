import {dialogTabStops} from '../../shared/dialogFocus';
import { EMPTY_INPUT, type InputFrame, type CombatInputEdge, type PadInputLoss } from '../../shared/types';

export type UiCommand='interact'|'inventory'|'skills'|'map'|'pause'|'reset';
export const BINDINGS={
  left:['KeyA','PadLeft','TouchLeft'],right:['KeyD','PadRight','TouchRight'],up:['KeyW','PadUp','TouchUp'],down:['KeyS','PadDown','TouchDown'],
  light:['KeyJ','MouseLight','PadLight','TouchLight'],heavy:['MouseHeavy'],jump:['KeyK','PadJump','TouchJump'],
  dodge:['KeyL','PadDodge','TouchDodge'],parry:['ShiftLeft','PadParry','TouchParry'],heal:['KeyQ','PadHeal','TouchHeal'],
  slot0:['KeyU','PadSlot0','TouchSlot0'],slot1:['KeyI','PadSlot1','TouchSlot1'],slot2:['KeyO','PadSlot2','TouchSlot2'],
  slot3:['KeyP','PadSlot3','TouchSlot3'],slot4:['Space','PadSlot4','TouchSlot4'],
  interact:['KeyE','PadInteract','TouchInteract'],inventory:['KeyB'],skills:['KeyN'],map:['Tab','PadMap'],
  pause:['Escape','PadPause'],reset:['KeyT']
} as const;
export type Control=keyof typeof BINDINGS;
export const remappable=['left','right','up','down','light','jump','dodge','parry','heal','slot0','slot1','slot2','slot3','slot4','interact','inventory','skills','reset'] as const;
export type KeyboardControl=typeof remappable[number];
const storageKey='ashen_oath_controls_v3';
const keyboardCode=(code:string)=>/^(Key[A-Z]|Digit[0-9]|ShiftLeft|ShiftRight|Space|Arrow(Up|Down|Left|Right)|Enter|Backspace)$/.test(code);
type BindingOverride=Partial<Record<KeyboardControl,string>>;
export const keyLabel=(code:string)=>code.startsWith('Key')?code.slice(3):code.startsWith('Digit')?code.slice(5):
  ({Space:'空格',ShiftLeft:'左 Shift',ShiftRight:'右 Shift',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→'} as Record<string,string>)[code]??code;
const ui=new Set<Control>(['interact','inventory','skills','map','pause','reset']);

export class InputController {
  private readonly held=new Set<string>();
  private override:BindingOverride={};
  private readonly reverse=new Map<string,Control>();
  private horizontal:{code:string;at:number}|undefined;
  private keyboardRun:string|undefined;
  private padRunAt:number|undefined;
  private edges:InputFrame={...EMPTY_INPUT};
  private events:CombatInputEdge[]=[];
  private tapX=0;
  private tapY=0;
  private nonPadTapX=0;
  private nonPadTapY=0;
  private padButtons=new Map<number,string>();
  private padIdentity:{index:number;id:string;epoch:number}|null=null;
  private nextPadEpoch=0;
  private padLost:PadInputLoss[]=[];
  private waitPadRelease=false;
  private padSwapPending=false;
  constructor(private target:Window,private onCommand?:(command:UiCommand)=>void,private onClear?:()=>void,_legacyStance?:()=>boolean){
    this.rebind();
    try{
      const saved=JSON.parse(this.target.localStorage?.getItem(storageKey)||'{}');
      const pending=new Set(remappable.filter(c=>typeof saved?.[c]==='string'));
      for(let i=0;i<remappable.length&&pending.size;i++){
        const before=pending.size;
        for(const c of pending)if(this.setKeyboard(c,saved[c],false))pending.delete(c);
        if(before===pending.size)break;
      }
    }catch{}
    target.addEventListener('keydown',this.down);target.addEventListener('keyup',this.up);
    target.addEventListener('pointerdown',this.pointerDown);target.addEventListener('pointerup',this.pointerUp);
    target.addEventListener('pointermove',this.pointerMove);
    target.addEventListener('pointercancel',this.pointerUp);target.addEventListener('contextmenu',this.contextMenu);
    target.addEventListener('blur',this.clear);target.addEventListener('gamepaddisconnected',this.disconnected);
  }
  private down=(event:KeyboardEvent)=>{
    const control=this.reverse.get(event.code);if(!control||event.metaKey||event.altKey||event.ctrlKey)return;
    const node=event.target as HTMLElement|null;
    // Tab enters the map from play; after mounting, the map is a native
    // keyboard surface, not a full-screen hotkey that closes on the next Tab.
    if(this.target.document?.querySelector('.world-screen')){
      if(event.code==='Escape'&&!event.repeat&&!event.defaultPrevented)this.setKey(event.code,true);
      return;
    }
    const closeSetting=event.code==='Escape'&&node?.matches?.('input[type="checkbox"]')&&node.closest?.('[role="dialog"]');
    if(!closeSetting&&(node?.isContentEditable||node?.matches?.('input,textarea,select')))return;
    if(event.code==='Tab'){
      const doc=this.target.document;
      const dialogs=doc?.querySelectorAll?.<HTMLElement>('[role="dialog"][aria-modal="true"]');
      const top=dialogs?.item(dialogs.length-1);
      if(top){
        // Some actions disable their own focused button. Chromium can reset
        // focus after the layout effect; Tab must never become the map hotkey
        // while this dialog still owns keyboard navigation.
        if(!event.defaultPrevented&&(!node||!top.contains(node)||node.matches?.(':disabled'))){
          event.preventDefault();
          const stops=dialogTabStops(top);
          (event.shiftKey?stops.at(-1)||top:stops[0]||top).focus({preventScroll:true});
        }
        return;
      }
      if(node?.closest?.('[role="dialog"]')||doc?.querySelector('.title-screen,.results-screen'))return;
    }
    // Space is Jump on the playfield, but is also the native keyboard
    // activation key for focused buttons in menus. Do not cancel that click.
    // Gameplay hotbar focus is deliberately outside these modal screens.
    if(event.code==='Space'&&node?.closest?.('button,[role="button"],summary')
      &&node.closest('[role="dialog"],.title-screen,.results-screen'))return;
    if(event.defaultPrevented)return;
    if(event.code==='Tab'||event.code==='Space'||event.code.startsWith('Arrow'))event.preventDefault();
    if(!event.repeat)this.setKey(event.code,true);
  };
  private up=(event:KeyboardEvent)=>{this.setKey(event.code,false);};
  private onCanvas(target:EventTarget|null){return (target as HTMLElement|null)?.tagName==='CANVAS';}
  private pointerDown=(e:PointerEvent)=>{
    if(e.pointerType!=='mouse'||!this.onCanvas(e.target)||e.button!==0&&e.button!==2)return;
    e.preventDefault();this.setKey(e.button===0?'MouseLight':'MouseHeavy',true);
  };
  private pointerMove=(e:PointerEvent)=>{
    if(e.pointerType!=='mouse')return;
    // During chords, Pointer Events report the intermediate button transitions
    // as pointermove. A movement notification by itself never starts an attack.
    this.reconcileMouseButtons(e);
    if(!this.onCanvas(e.target))return;
    if(e.button===0&&(e.buttons&1))this.setKey('MouseLight',true);
    if(e.button===2&&(e.buttons&2))this.setKey('MouseHeavy',true);
  };
  private reconcileMouseButtons(e:PointerEvent){
    if(!(e.buttons&1)){
      if(e.button===0)this.setKey('MouseLight',false);
      else this.cancelPointerKey('MouseLight');
    }
    if(!(e.buttons&2)){
      if(e.button===2)this.setKey('MouseHeavy',false);
      // Losing ownership outside the page (only observed later via buttons)
      // is not a confirmed release, so do not spend or fire a held attack.
      else this.cancelPointerKey('MouseHeavy');
    }
  }
  private pointerUp=(e:PointerEvent)=>{
    if(e.pointerType!=='mouse')return;
    if(e.type==='pointercancel'){
      this.cancelPointerKey('MouseLight');this.cancelPointerKey('MouseHeavy');return;
    }
    this.reconcileMouseButtons(e);
  };
  private contextMenu=(e:MouseEvent)=>{if(this.onCanvas(e.target))e.preventDefault();};
  private codes(c:Control):readonly string[]{
    const k=this.override[c as KeyboardControl];
    return k?[k,...BINDINGS[c].slice(1)]:BINDINGS[c];
  }
  private rebind(){
    this.reverse.clear();
    for(const c of Object.keys(BINDINGS) as Control[])for(const code of this.codes(c))this.reverse.set(code,c);
  }
  keyboardFor(c:KeyboardControl){return this.codes(c)[0];}
  setKeyboard(c:KeyboardControl,code:string,persist=true):boolean{
    if(!remappable.includes(c)||!keyboardCode(code)||/^(Enter|Backspace)$/.test(code))return false;
    const used=this.reverse.get(code);if(used&&used!==c)return false;
    if(persist)this.clear();
    if(code===BINDINGS[c][0])delete this.override[c];else this.override[c]=code;
    this.rebind();
    if(persist)try{this.target.localStorage?.setItem(storageKey,JSON.stringify(this.override));}catch{}
    return true;
  }
  resetKeyboard(){
    this.clear();this.override={};this.rebind();
    try{this.target.localStorage?.removeItem(storageKey);}catch{}
  }
  trigger(control:Control){
    const code=this.codes(control).find(k=>k.startsWith('Touch'))??this.codes(control)[0];
    this.setKey(code,true);this.setKey(code,false);
  }
  private now(){return this.target.performance?.now()??performance.now();}
  private active(c:Control){return this.codes(c).some(k=>this.held.has(k));}
  private remember(kind:CombatInputEdge['kind'],slot:number|null){
    if(kind==='light')this.edges.lightPressed=true;
    else if(kind==='heavy')this.edges.heavyPressed=true;
    else if(kind==='heavy-release')this.edges.heavyReleased=true;
    else if(kind==='skill')this.edges.skill=slot;
    else if(kind!=='heavy-cancel')this.edges[kind]=true;
  }
  private record(kind:CombatInputEdge['kind'],code:string,slot:number|null=null){
    const x=Number(this.active('right'))-Number(this.active('left'));
    const y=kind==='light'||kind==='heavy'||kind==='skill'?0:Number(this.active('down'))-Number(this.active('up'));
    const padEpoch=code.startsWith('Pad')?this.padIdentity?.epoch:undefined;
    this.remember(kind,slot);
    if(this.events.length<64)this.events.push({kind,x,y,slot,...(padEpoch===undefined?{}:{padEpoch})});
  }
  setKey(code:string,pressed:boolean){
    const control=this.reverse.get(code);if(!control)return;
    if(!pressed){
      if(this.keyboardRun===code)this.keyboardRun=undefined;
      if(this.held.delete(code)&&control==='heavy'&&!this.active('heavy'))this.record('heavy-release',code);
      return;
    }
    if(this.held.has(code))return;
    if((control==='left'||control==='right')&&keyboardCode(code)){
      const at=this.now();
      if(this.horizontal?.code===code&&at-this.horizontal.at<=250)this.keyboardRun=code;
      else if(this.keyboardRun&&this.keyboardRun!==code)this.keyboardRun=undefined;
      this.horizontal={code,at};
    }
    const wasActive=this.active(control),fromPad=code.startsWith('Pad');
    this.held.add(code);
    if(ui.has(control)){if(!wasActive)this.onCommand?.(control as UiCommand);return;}
    if(control==='left'||control==='right'){this.tapX=control==='right'?1:-1;if(!fromPad)this.nonPadTapX=this.tapX;}
    if(control==='up'||control==='down'){this.tapY=control==='down'?1:-1;if(!fromPad)this.nonPadTapY=this.tapY;}
    if(wasActive)return;
    if(control==='light'||control==='heavy'||control==='jump'||control==='dodge'||control==='parry'||control==='heal')this.record(control,code);
    else if(control.startsWith('slot'))this.record('skill',code,Number(control.slice(4)));
  }
  cancelPointerKey(code:string){
    // An involuntary pointer terminal event is not a player release. An
    // independent keyboard/pad/finger holder still owns the aggregate Heavy.
    if(this.reverse.get(code)==='light'){
      if(this.held.delete(code)&&!this.active('light'))this.edges.lightCancelled=true;
      return;
    }
    if(code==='TouchHeavy'||code==='MouseHeavy'){
      if(this.held.delete(code)&&!this.active('heavy'))this.record('heavy-cancel',code);
    }else this.setKey(code,false);
  }
  private disconnected=(event:GamepadEvent)=>{
    const pad=event.gamepad,selected=this.padIdentity;
    // An explicit loss catches a fast reconnect of the very same model in the
    // same slot between two polls. Other devices do not own the selected pad.
    if(selected&&pad&&selected.index===pad.index&&selected.id===pad.id)this.retirePad();
  };
  private retirePad(){
    const old=this.padIdentity;if(!old)return;this.padIdentity=null;
    const heldHeavy=this.held.has('PadHeavy'),heldLight=this.held.has('PadLight');
    for(const code of this.held)if(code.startsWith('Pad'))this.held.delete(code);
    this.padLost.push({epoch:old.epoch,heavy:!heldHeavy?'none':this.active('heavy')?'continued':'lost'});
    this.padButtons.clear();this.padRunAt=undefined;this.waitPadRelease=this.padSwapPending=true;
    this.tapX=this.nonPadTapX;this.tapY=this.nonPadTapY;
    // Keep an observed release, never manufacture one by deleting ownership.
    // All other unsampled old-pad commands expire with the device.
    this.events=this.events.filter(e=>e.padEpoch!==old.epoch||e.kind==='heavy-release');
    this.edges={...EMPTY_INPUT,lightCancelled:heldLight&&!this.active('light')};for(const e of this.events)this.remember(e.kind,e.slot);
  }
  pollGamepad(){
    const api=this.target.navigator?.getGamepads;if(!api)return;
    let pad:Gamepad|undefined,first:Gamepad|undefined,firstIndex=-1;
    try{
      const devices=api.call(this.target.navigator);
      for(let i=0;i<devices.length;i++){
        const p=devices[i];if(!p?.connected||p.mapping!=='standard')continue;
        const index=Number.isInteger(p.index)?p.index:i;
        if(this.padIdentity?.index===index&&this.padIdentity.id===(p.id??'')){pad=p;break;}
        if(!first){first=p;firstIndex=index;}
      }
    }catch{return;}
    if(!pad){
      this.retirePad();
      if(!first){if(!this.padSwapPending)this.waitPadRelease=false;return;}
      pad=first;this.padIdentity={index:firstIndex,id:pad.id??'',epoch:++this.nextPadEpoch};
    }
    const pressed=(i:number)=>!!pad?.buttons[i]?.pressed;
    const x=pad.axes[0]||0,y=pad.axes[1]||0;
    if(this.waitPadRelease){
      if(Math.abs(x)<.26&&Math.abs(y)<.26&&!pad.buttons.some(b=>b.pressed)){
        this.waitPadRelease=false;this.padSwapPending=false;
      }
      return;
    }
    if(Math.abs(x)>=.93)this.padRunAt??=this.now();else this.padRunAt=undefined;
    for(const [code,v] of [['PadLeft',x<-.26],['PadRight',x>.26],['PadUp',y<-.26],['PadDown',y>.26]] as const)this.setKey(code,v);
    const codes:Record<number,string>={0:'PadJump',1:'PadDodge',2:'PadLight',3:'PadSlot0',4:'PadParry',
      5:'PadSlot1',6:'PadSlot3',7:'PadSlot2',8:'PadMap',9:'PadPause',11:'PadSlot4',12:'PadInteract',13:'PadHeal'};
    for(const [key,code] of Object.entries(codes)){
      const i=Number(key),last=this.padButtons.get(i);
      if(pressed(i)&&!last){this.padButtons.set(i,code);this.setKey(code,true);if(this.waitPadRelease)return;}
      if(!pressed(i)&&last){this.padButtons.delete(i);this.setKey(last,false);}
    }
  }
  sample():InputFrame {
    this.pollGamepad();
    const left=this.active('left'),right=this.active('right'),up=this.active('up'),down=this.active('down');
    // The tap latch preserves a quick release between samples, not a direction
    // when both sides are still held. Edge chords keep their own arrival order.
    const axis=(positive:boolean,negative:boolean,tap:number)=>positive||negative?Number(positive)-Number(negative):tap;
    const frame={...this.edges,...(this.events.length?{events:this.events}:{}),...(this.padLost.length?{padLost:this.padLost}:{}),x:axis(right,left,this.tapX),
      y:axis(down,up,this.tapY),running:!!this.keyboardRun||this.padRunAt!==undefined&&this.now()-this.padRunAt>=300,light:this.active('light'),heavy:this.active('heavy')};
    this.edges={...EMPTY_INPUT};this.events=[];this.padLost=[];this.tapX=this.tapY=this.nonPadTapX=this.nonPadTapY=0;return frame;
  }
  private resetInput(throughDoor:boolean){
    if(throughDoor){
      for(const code of this.held){
        const control=this.reverse.get(code);
        if(control!=='up'&&control!=='down'&&control!=='left'&&control!=='right')this.held.delete(code);
      }
      // Keep the pad button latches so a button held across the door cannot fire again.
    }else{
      this.held.clear();this.keyboardRun=undefined;this.padRunAt=undefined;
      this.padButtons.clear();this.waitPadRelease=true;
    }
    this.horizontal=undefined;
    this.edges={...EMPTY_INPUT};this.events=[];this.padLost=[];
    this.tapX=this.tapY=this.nonPadTapX=this.nonPadTapY=0;
    this.onClear?.();
  }
  clearRoomActions(){this.resetInput(true);}
  clear=()=>{this.resetInput(false);};
  dispose(){this.clear();this.target.removeEventListener('keydown',this.down);this.target.removeEventListener('keyup',this.up);this.target.removeEventListener('blur',this.clear);this.target.removeEventListener('gamepaddisconnected',this.disconnected);
    this.target.removeEventListener('pointerdown',this.pointerDown);this.target.removeEventListener('pointerup',this.pointerUp);
    this.target.removeEventListener('pointermove',this.pointerMove);this.target.removeEventListener('pointercancel',this.pointerUp);this.target.removeEventListener('contextmenu',this.contextMenu);}
}
