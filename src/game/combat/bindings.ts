import {dialogTabStops} from '../../shared/dialogFocus';
import { EMPTY_INPUT, type InputFrame, type CombatInputEdge, type PadInputLoss } from '../../shared/types';

export type UiCommand='interact'|'inventory'|'skills'|'map'|'pause'|'reset';
export const BINDINGS={
  left:['KeyA','ArrowLeft','PadLeft','TouchLeft'],right:['KeyD','ArrowRight','PadRight','TouchRight'],up:['KeyW','ArrowUp','PadUp','TouchUp'],down:['KeyS','ArrowDown','PadDown','TouchDown'],
  light:['KeyJ','MouseLight','PadLight','PadStanceLight','TouchLight'],heavy:['KeyI','MouseHeavy','PadHeavy','TouchHeavy'],jump:['Space','PadJump','TouchJump'],dodge:['KeyK','ShiftLeft','ShiftRight','PadDodge','TouchDodge'],parry:['KeyL','PadParry','TouchParry'],heal:['KeyH','PadHeal'],
  slot0:['KeyQ','PadSlot0'],slot1:['KeyE','PadSlot1'],slot2:['KeyR','PadSlot2'],slot3:['KeyF','PadSlot3'],slot4:['KeyC','PadSlot4'],slot5:['KeyV','PadSlot5'],
  interact:['KeyG','PadInteract','TouchInteract'],inventory:['KeyB'],skills:['KeyN'],map:['Tab'],pause:['Escape','PadPause'],reset:['KeyT']
} as const;
type Control=keyof typeof BINDINGS;
const reverse=new Map<string,Control>();
for(const [control,codes] of Object.entries(BINDINGS))for(const code of codes)reverse.set(code,control as Control);
const ui=new Set<Control>(['interact','inventory','skills','map','pause','reset']);

export class InputController {
  private readonly held=new Set<string>();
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
  constructor(private target:Window,private onCommand?:(command:UiCommand)=>void,private onClear?:()=>void,private swordPadStance?:()=>boolean){
    target.addEventListener('keydown',this.down);target.addEventListener('keyup',this.up);
    target.addEventListener('pointerdown',this.pointerDown);target.addEventListener('pointerup',this.pointerUp);
    target.addEventListener('pointermove',this.pointerMove);
    target.addEventListener('pointercancel',this.pointerUp);target.addEventListener('contextmenu',this.contextMenu);
    target.addEventListener('blur',this.clear);target.addEventListener('gamepaddisconnected',this.disconnected);
  }
  private down=(event:KeyboardEvent)=>{
    const control=reverse.get(event.code);if(!control||event.metaKey||event.altKey||event.ctrlKey)return;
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
    if(!(e.buttons&1))this.setKey('MouseLight',false);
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
  private active(c:Control){return BINDINGS[c].some(k=>this.held.has(k));}
  private remember(kind:CombatInputEdge['kind'],slot:number|null){
    if(kind==='light')this.edges.lightPressed=true;
    else if(kind==='heavy')this.edges.heavyPressed=true;
    else if(kind==='heavy-release')this.edges.heavyReleased=true;
    else if(kind==='skill')this.edges.skill=slot;
    else if(kind!=='heavy-cancel')this.edges[kind]=true;
  }
  private record(kind:CombatInputEdge['kind'],code:string,slot:number|null=null){
    const x=Number(this.active('right'))-Number(this.active('left'));
    const y=Number(this.active('down'))-Number(this.active('up'));
    const padEpoch=code.startsWith('Pad')?this.padIdentity?.epoch:undefined;
    this.remember(kind,slot);
    if(this.events.length<64)this.events.push({kind,x,y,slot,...(padEpoch===undefined?{}:{padEpoch})});
  }
  setKey(code:string,pressed:boolean){
    const control=reverse.get(code);if(!control)return;
    if(!pressed){
      if(this.held.delete(code)&&control==='heavy'&&!this.active('heavy'))this.record('heavy-release',code);
      return;
    }
    if(this.held.has(code))return;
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
    const heldHeavy=this.held.has('PadHeavy');
    for(const code of this.held)if(code.startsWith('Pad'))this.held.delete(code);
    this.padLost.push({epoch:old.epoch,heavy:!heldHeavy?'none':this.active('heavy')?'continued':'lost'});
    this.padButtons.clear();this.waitPadRelease=this.padSwapPending=true;
    this.tapX=this.nonPadTapX;this.tapY=this.nonPadTapY;
    // Keep an observed release, never manufacture one by deleting ownership.
    // All other unsampled old-pad commands expire with the device.
    this.events=this.events.filter(e=>e.padEpoch!==old.epoch||e.kind==='heavy-release');
    this.edges={...EMPTY_INPUT};for(const e of this.events)this.remember(e.kind,e.slot);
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
    for(const [code,v] of [['PadLeft',x<-.26||pressed(14)],['PadRight',x>.26||pressed(15)],['PadUp',y<-.26||pressed(12)],['PadDown',y>.26||pressed(13)]] as const)this.setKey(code,v);
    const shifted=pressed(8);
    // X is already physically held for heavy. RB acts as the fresh light edge
    // only for this sword chord; otherwise its original two slot mappings remain.
    const stanceLight=pressed(2)&&this.padButtons.get(2)==='PadHeavy'&&this.swordPadStance?.();
    const codes:Record<number,string>={0:'PadJump',1:'PadDodge',2:shifted?'PadHeavy':'PadLight',3:'PadInteract',4:'PadParry',
      5:stanceLight?'PadStanceLight':shifted?'PadSlot4':'PadSlot0',6:'PadHeal',7:shifted?'PadSlot5':'PadSlot1',9:'PadPause',10:'PadSlot2',11:'PadSlot3'};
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
      y:axis(down,up,this.tapY),light:this.active('light'),heavy:this.active('heavy')};
    this.edges={...EMPTY_INPUT};this.events=[];this.padLost=[];this.tapX=this.tapY=this.nonPadTapX=this.nonPadTapY=0;return frame;
  }
  clear=()=>{this.held.clear();this.edges={...EMPTY_INPUT};this.events=[];this.padLost=[];this.tapX=this.tapY=this.nonPadTapX=this.nonPadTapY=0;this.padButtons.clear();this.waitPadRelease=true;this.onClear?.();};
  dispose(){this.clear();this.target.removeEventListener('keydown',this.down);this.target.removeEventListener('keyup',this.up);this.target.removeEventListener('blur',this.clear);this.target.removeEventListener('gamepaddisconnected',this.disconnected);
    this.target.removeEventListener('pointerdown',this.pointerDown);this.target.removeEventListener('pointerup',this.pointerUp);
    this.target.removeEventListener('pointermove',this.pointerMove);this.target.removeEventListener('pointercancel',this.pointerUp);this.target.removeEventListener('contextmenu',this.contextMenu);}
}
