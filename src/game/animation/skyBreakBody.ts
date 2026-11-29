import type {ActorViewState} from '../../shared/types';
import {painted,type FrameModel} from './frameModel';
import {rigSheets,type Point} from './rigSheets';
import {SWORD_HEIGHT} from './weaponGeometry';

const sheets=rigSheets.hero_sword;
const airborne=painted({sheet:sheets.air_01,index:1,physicalZ:true},SWORD_HEIGHT);
const lastSteel=painted({sheet:sheets.attack_04,index:3,physicalZ:false},SWORD_HEIGHT);

function lockToSteel(body:FrameModel,steel:FrameModel){
  const ux=body.tip[0]-body.hand[0],uy=body.tip[1]-body.hand[1];
  const vx=steel.tip[0]-steel.hand[0],vy=steel.tip[1]-steel.hand[1];
  const scale=steel.scale*Math.hypot(vx,vy)/Math.hypot(ux,uy);
  const pitch=Math.atan2(vy,vx)-Math.atan2(uy,ux),cs=Math.cos(pitch),sn=Math.sin(pitch);
  const hx=(steel.hand[0]-steel.origin[0])*steel.scale,hy=(steel.hand[1]-steel.origin[1])*steel.scale;
  // Inverse-transform the original hand displacement to place the sprite
  // at the same physical actor root. The angle and scale fix the tip too.
  const origin:Point=[body.hand[0]-(hx*cs+hy*sn)/scale,body.hand[1]-(-hx*sn+hy*cs)/scale];
  return {model:{...body,origin,scale},pitch};
}
const registered=lockToSteel(airborne,lastSteel);

/** Late live E only. An earned lift lifts the *player* and sets skyLift.
 * Matching the two steel endpoints means a still-live second hit sees exactly
 * the old edge while the legs now read as airborne. Ground, gap and other
 * launches keep their authored presentation. */
export function skyBreakAirBody(a:ActorViewState,m:FrameModel):{model:FrameModel;pitch:number;lock?:FrameModel}|undefined{
  const act=a.action;
  if(act?.id!=='sky_break'||!act.hit||!(a.statuses.skyLift>0)||a.z<=8||a.dead||a.pose!=='attack')return;
  if(act.phase==='active'&&m.key===lastSteel.key&&m.frame===3){
    // The preceding pose's air candidate raises the visible boot too far
    // and would make the foot drop on the next *rising* simulation step.
    return {...registered,lock:m};
  }
  if(act.phase==='recovery'&&m.key===airborne.key&&m.frame===1){
    const raw=Math.min(1,Math.max(0,(act.elapsed-act.startup-act.active)/.05));
    const p=1-raw*raw*(3-2*raw);
    if(!p)return;
    const r=registered.model;
    const mix=(x:number,y:number)=>x+(y-x)*p;
    return {model:{...m,scale:mix(m.scale,r.scale),origin:[mix(m.origin[0],r.origin[0]),mix(m.origin[1],r.origin[1])]},
      pitch:registered.pitch*p};
  }
}
