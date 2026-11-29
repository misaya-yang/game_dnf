import type {ActorViewState} from '../../shared/types';
import {painted,type FrameModel} from './frameModel';
import {rigSheets} from './rigSheets';
import {SWORD_HEIGHT} from './weaponGeometry';

const recover=rigSheets.hero_sword.recover;
const contact=[320,317,306,295];
const planted=301; // centre of the leading boot in the last drawn rush frame
const brakeFrames=[0,1,2,3].map(index=>{
  const frame=painted({sheet:recover,index,physicalZ:false},SWORD_HEIGHT);
  // Registered original front boot centres (source pixels, not physics).
  // The loaded foot stays still during compression and only comes free on
  // the last, unweighted frame. Hands and steel come from these same pixels.
  if(index<3)frame.origin=[frame.origin[0]+contact[index]-planted,frame.origin[1]];
  return frame;
});

/** Rendering only. Called with the live, not terminal-interpolated, actor. */
export class SwordAshStepSettlement {
  private lastAge=-1;
  private from={x:0,y:0};
  private sawGroundedSweep=false;
  private airborne=false;
  private skip=false;

  sample(a:ActorViewState):FrameModel|undefined{
    const act=a.action;
    if(act?.id!=='ashen_step'||a.dead||(a.pose!=='attack'&&a.pose!=='cast')){
      this.lastAge=-1;
      return;
    }
    if(this.lastAge<0||act.elapsed<this.lastAge){
      this.from={x:a.x,y:a.y};this.sawGroundedSweep=false;this.airborne=false;this.skip=false;
    }
    this.lastAge=act.elapsed;
    if(a.z>0.5)this.airborne=true;
    if(act.phase==='active'&&!this.airborne)this.sawGroundedSweep=true;
    // Never race the last cutting window (including its final blade key).
    if(act.phase!=='recovery'||act.elapsed<act.startup+act.active||this.airborne||!this.sawGroundedSweep||this.skip)return;
    const travel=Math.hypot(a.x-this.from.x,a.y-this.from.y);
    const moving=Math.hypot(a.x-a.previous.x,a.y-a.previous.y);
    if(travel<48||moving>1.1){this.skip=true;return;} // wall stop or actually stepping out
    const t=(act.elapsed-act.startup-act.active)/Math.max(.001,act.recovery);
    // Soft knee -> brief weight catch -> loosen the rear leg -> low ready.
    // Never ask a hit/FX flag for a pose: even an empty real dash needs to brake.
    return brakeFrames[t<.18?1:t<.44?0:t<.65?1:t<.84?2:3];
  }
}
