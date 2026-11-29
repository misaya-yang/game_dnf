import type {ActorViewState} from '../../shared/types';
import {painted,type FrameModel} from './frameModel';
import {rigSheets} from './rigSheets';
import {SWORD_HEIGHT} from './weaponGeometry';

function drawn(id:string,index:number,toeOffset=0):FrameModel{
  const frame=painted({sheet:rigSheets.hero_sword[id],index,physicalZ:false},SWORD_HEIGHT);
  // Match the already painted forward boot. This is sprite registration,
  // not movement: combat still owns the root, collision and all blade keys.
  if(toeOffset)frame.origin=[frame.origin[0]+toeOffset,frame.origin[1]];
  return frame;
}
const heelLoad=drawn('charge',3,326-323.5);
const shoulder=drawn('charge',2,332-323.5);
// Register from the *last* live steel frame (attack_02/3), not its
// earlier downstroke. A deeper pose must not extend the sword past it.
const leanThrough=drawn('recover',0,320.5-297);
const gatherElbow=drawn('recover',1,317.5-297);
const loosen=drawn('recover',1);
const lightReturn=drawn('recover',2);
const ready=drawn('recover',3);

/** Only the live, standalone grounded Q gets this body. The visible steel
 * samples while it can deal damage remain on the original shared timeline. */
export class SwordCinderCommitment {
  private age=-1;
  private grounded=false;

  sample(a:ActorViewState):FrameModel|undefined{
    const act=a.action;
    if(act?.id!=='cinder_slash'||act.variant==='cinder-confirm'||a.dead||a.pose!=='attack'){
      this.age=-1;
      return;
    }
    if(this.age<0||act.elapsed<this.age)this.grounded=act.phase==='startup'&&a.z<=.5;
    this.age=act.elapsed;
    if(a.z>.5)this.grounded=false;
    if(!this.grounded)return;
    if(act.phase==='startup'){
      const t=act.elapsed/Math.max(.001,act.startup);
      // Open the shoulder away from the low, underhand E coil. The last
      // ready pose rejoins the original track before the live edge arrives.
      return t<.38?heelLoad:t<.57?shoulder:undefined;
    }
    if(act.phase!=='recovery'||act.elapsed<act.startup+act.active)return;
    const t=(act.elapsed-act.startup-act.active)/Math.max(.001,act.recovery);
    if(act.hit){
      // A real contact (including steel meeting guard) takes the weight
      // through the planted knee; never dip, rise and dip a second time.
      return t<.36?leanThrough:t<.64?gatherElbow:t<.84?lightReturn:ready;
    }
    // A miss still has normal recovery, but no contact-load crouch.
    return t<.24?undefined:t<.64?loosen:t<.88?lightReturn:ready;
  }
}
