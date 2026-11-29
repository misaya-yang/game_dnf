import { localSocket, rigSheets, type RigPose } from './rigSheets';
import { CHARGED_RATIO } from '../combat/motions';
import type { ActionView, ActorViewState } from '../../shared/types';

export const MAGE_HEIGHT = 143;
export const mageMoveClips: Readonly<Record<string,string>> = {
  mage_charge:'charge',mage_prism:'beam',mage_spark:'firebolt',mage_twin:'frost',mage_orb:'pillar',
  mage_fallstar:'fallstar',mage_riposte:'chain',mage_ward:'guard',mage_blink:'dodge',
  cinder_bolt:'firebolt',kiln_fan:'firebolt',ember_orb:'nova',hearth_pillar:'pillar',ash_carpet:'field',
  furnace_bloom:'pillar',sun_needle:'beam',falling_sun:'meteor',rime_bolt:'beam',rime_step:'frost-step',
  ice_mirror:'ward',glacier_fan:'frost',winter_well:'field',ice_spire:'iceburst',glass_orbit:'ward',
  stillwinter:'field',spark_chain:'chain',storm_lance:'chain',arc_gate:'field',thunder_ring:'nova',
  storm_step:'dodge',sky_pin:'iceburst',meridian:'beam',ninefold_sky:'meteor'
};
const poseClips:Record<string,string>={guard:'guard',dodge:'dodge',idle:'idle',run:'run',turn:'turn',jump:'jump',air:'air',land:'land',charge:'charge'};
const direct=(v:number)=>Math.max(0,Math.min(1,v));
export function mageClip(a:ActorViewState):string{
  if(a.dead||a.pose==='knockdown')return 'down';
  if(a.pose==='hurt')return 'hurt';
  if(a.pose==='rise')return 'getup';
  if(a.action?.id==='drink')return 'drink';
  if(a.action)return mageMoveClips[a.action.id]??poseClips[a.pose]??'bolt';
  if(a.statuses.guardCatch>0&&(a.pose==='idle'||a.pose==='guard'))return 'guard';
  return a.z>3&&a.pose!=='jump'?'air':poseClips[a.pose]??'idle';
}
export function phaseUnit(a:ActionView):number{
  if(a.phase==='startup')return direct(a.elapsed/Math.max(.001,a.startup));
  if(a.phase==='active')return direct((a.elapsed-a.startup)/Math.max(.001,a.active));
  return direct((a.elapsed-a.startup-a.active)/Math.max(.001,a.recovery));
}
export function reactionUnit(a:ActorViewState, clip:'down'|'getup'):number{
  const remaining=a.statuses[clip==='down'?'down':'stand'];
  if(!a.dead&&Number.isFinite(remaining)){
    return direct(a.poseTime/Math.max(.001,a.poseTime+Math.max(0,remaining)));
  }
  return direct(a.poseTime/(clip==='down'?.25:.30));
}
export function poseUnit(clip:string,a:ActorViewState,stride:number):number {
  if(clip==='run'||clip==='walk')return stride%1;
  if(clip==='idle')return a.poseTime*.52%1;
  if(clip==='air')return a.poseTime*1.15%1;
  if(clip==='charge')return direct(a.charge??a.poseTime/.82);
  if(clip==='down'||clip==='getup')return reactionUnit(a,clip);
  const act=a.action;
  if(act){
    const t=phaseUnit(act);
    return act.phase==='startup'?.32*t:act.phase==='active'?.32+.43*t:.75+.25*t;
  }
  return direct(a.poseTime/({jump:.17,land:.15,hurt:.22,getup:.32,turn:.15,dodge:.32,guard:.12,down:.25,drink:.46}[clip]??.3));
}
const mageAliases:Readonly<Record<string,string>>={air:'jump',fallstar:'meteor',bolt:'firebolt',nova:'pillar','frost-step':'land'};
function mageSheet(id:string){
  const role=rigSheets.mage, sheet=role[id]??role[mageAliases[id]];
  if(!sheet)throw new Error('缺少星契法师动作图集：'+id);
  return sheet;
}
/** Select an actual painted frame. Strike/release uses the first active frame on the simulation's release tick. */
export function phasedIndex(s:RigPose['sheet'],phase:ActionView['phase'],t:number):number{
  const n=s.frames.length,contact=Math.min(n-1,s.contact);
  const ids=s.frames.map((f,i)=>f.phase===phase?i:-1).filter(i=>i>=0);
  if(phase==='active'){
    if(!ids.length){ids.push(contact);if(contact<n-1)ids.push(contact+1);}
    else if(ids.length===1&&ids[0]<n-1)ids.push(ids[0]+1);
  }
  if(ids.length)return ids[Math.min(ids.length-1,Math.floor(direct(t)*ids.length))];
  if(phase==='startup')return Math.min(Math.max(0,contact-1),Math.floor(direct(t)*contact));
  return Math.min(n-1,contact+1+Math.floor(direct(t)*Math.max(0,n-contact-1)));
}
function lowPalmContact():RigPose{
  const sheet=mageSheet('charge');
  return {sheet,index:phasedIndex(sheet,'active',0),physicalZ:false};
}
function compactSparkPose(phase:ActionView['phase'],t:number):RigPose{
  // The painted low palm/staff pose is used for the whole short release, not
  // just as a hidden offset on the usual high firebolt drawing.
  if(phase==='active')return lowPalmContact();
  const settle=phase==='recovery'&&t<.48,sheet=mageSheet(settle?'charge':'firebolt');
  return {sheet,index:settle?0:phasedIndex(sheet,phase,t),physicalZ:false};
}
function frostStepPose(phase:ActionView['phase'],t:number,airborne:boolean):RigPose{
  // The normal K displays a lateral dodge. F plants the staff first and
  // braces at the measured destination, rather than repeating its silhouette.
  const id=airborne?'jump':phase==='startup'?'field':'land';
  const sheet=mageSheet(id);
  const index=airborne?(phase==='startup'?0:phase==='active'?1:2):
    phase==='startup'?(t<.38?0:1):phase==='active'?1:t<.62?2:3;
  return {sheet,index:Math.min(index,sheet.frames.length-1),physicalZ:id!=='field'};
}
export function samplePaintedMage(a:ActorViewState,clip:string,stride:number):RigPose{
  if(a.action?.id==='mage_spark'&&a.action.variant==='compact'&&clip==='firebolt')
    return compactSparkPose(a.action.phase,phaseUnit(a.action));
  if(a.action?.id==='mage_riposte'&&a.action.variant==='compact'&&a.action.phase==='active'&&phaseUnit(a.action)<.5)
    return lowPalmContact();
  if(a.action?.id==='ember_orb'&&a.action.variant==='ember-trap'){
    const sheet=mageSheet('field');
    return {sheet,index:phasedIndex(sheet,a.action.phase,phaseUnit(a.action)),physicalZ:false};
  }
  if(clip==='frost-step'&&a.action)
    return frostStepPose(a.action.phase,phaseUnit(a.action),a.z>16);
  const s=mageSheet(clip);
  let i:number;
  if(clip==='guard'&&!a.action&&a.statuses.guardCatch>0)i=phasedIndex(s,'active',0);
  else if(clip==='air')i=Math.min(s.frames.length-1,1);
  else if(clip==='jump')i=a.z>2?Math.min(s.frames.length-1,1):0;
  else if(clip==='charge'){
    // The raised-staff frame means the three-beat release is available, not
    // that a separate cosmetic progress bar happened to finish.
    const held=direct(a.charge??0),ready=s.frames.length-1;
    i=held>=CHARGED_RATIO||!ready?ready:Math.min(ready-1,Math.floor(held*ready/CHARGED_RATIO));
  }
  else if(a.action&&clip!=='hurt'&&clip!=='getup'&&clip!=='down')i=phasedIndex(s,a.action.phase,phaseUnit(a.action));
  else if(clip==='idle')i=Math.floor(a.poseTime*s.fps)%s.frames.length;
  else i=Math.min(s.frames.length-1,Math.floor(poseUnit(clip,a,stride)*s.frames.length));
  return {sheet:s,index:i,physicalZ:clip==='jump'||clip==='air'||clip==='land'};
}
export function mageReleaseSocket(moveId:string,variant?:ActionView['variant']):{x:number;z:number}{
  if((moveId==='mage_spark'||moveId==='mage_riposte')&&variant==='compact')return localSocket(lowPalmContact(),'emit',MAGE_HEIGHT);
  const sheet=mageSheet(mageMoveClips[moveId]);
  return localSocket({sheet,index:phasedIndex(sheet,'active',0),physicalZ:false},'emit',MAGE_HEIGHT);
}
