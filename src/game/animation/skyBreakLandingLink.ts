import type {ActorViewState,CombatEvent,Direction} from '../../shared/types';
import {painted,type FrameModel} from './frameModel';
import {rigSheets} from './rigSheets';
import {SWORD_HEIGHT} from './weaponGeometry';

// The same low boot-and-knee pose already drawn for an ordinary landing.
const plant=painted({sheet:rigSheets.hero_sword.jump,index:3,physicalZ:true},SWORD_HEIGHT);

/** A visual hand-off, not a cancel or buffered input. The combat journal
 * must deliver this sword's real chase and the player's actual landing. */
export class SwordSkyBreakLandingLink {
  private flight?:Direction;
  private landed?:Direction;
  private linking=false;

  private reset(){this.flight=undefined;this.landed=undefined;this.linking=false;}

  sample(a:ActorViewState,events?:readonly CombatEvent[]):FrameModel|undefined{
    if(a.dead||a.pose==='hurt'||a.pose==='knockdown'||a.pose==='rise'){this.reset();return;}
    for(const e of events??[]){
      if(e.type==='hit'&&e.targetId===a.uid){this.reset();continue;}
      if(e.actorId!==a.uid)continue;
      if(e.type==='action'&&e.moveId==='sky_break'&&e.phase==='chase'&&e.z===1&&e.dir){
        this.reset();this.flight=e.dir;continue;
      }
      if(e.type==='land'){
        // An air slash already spanning the landing is still an air slash.
        this.landed=e.z===0&&a.z===0&&(!a.action||a.action.id==='ground_1'&&a.action.elapsed===0)?this.flight:undefined;
        this.flight=undefined;this.linking=false;continue;
      }
      if(e.type==='action'&&e.moveId==='jump'){this.reset();continue;}
      if(e.type==='action'&&e.phase==='start'&&this.landed){
        this.linking=e.moveId==='ground_1'&&e.dir===this.landed;
        this.landed=undefined;
      }
    }
    if(a.z===0)this.flight=undefined;
    // Reuse the stock landing frame's first .065s of the .105s timer.
    if(!(a.statuses.land>.04)){this.landed=undefined;this.linking=false;}
    const act=a.action;
    if(!this.linking||a.z!==0||act?.id!=='ground_1'||act.phase!=='startup'||
       act.elapsed>=Math.min(.026,act.startup*.52))return;
    // Lift the heel only for the original later prep. Active drawn hand
    // and tip never leave the shared steel timeline.
    return plant;
  }
}
