import {BELL_SCYTHE_ID,bellScytheFrame} from '../ai/bellChain';
import {isReapingDouble,REAP_SWEEP} from '../ai/reapingBeat';
import {guardReaction} from './guardReaction';
import type {ActorViewState} from '../../shared/types';
import data from './motion-data.json';
import {firstExpedition,rigSheets,type Point} from './rigSheets';
import {phasedIndex,phaseUnit,reactionUnit} from './mageRig';
import {painted,type FrameModel} from './frameModel';

const motions:Readonly<Record<string,{layout:number[];grips:number[][];tips:number[][]}>>=data;
const clamp=(v:number,min=0,max=1)=>Math.max(min,Math.min(max,v));
export function monsterId(a: ActorViewState): string {
  const raw=a.visualId.replace(/^(enemy|boss)[:-]/,'');
  return motions[raw]?raw:motions[a.definitionId]?a.definitionId:'melee';
}
export function nativeFoe(a:ActorViewState):string|undefined {
  const id=firstExpedition[a.definitionId];
  return id&&rigSheets[id]?.idle ? id : undefined;
}
function foeHeight(a:ActorViewState,id:string):number {
  if(a.definitionId==='ritual_anchor'&&rigSheets.rootnode)return 70;
  return (a.boss?(id==='frostking'?244:id==='sunbeast'?214:229):id==='charger'?100:id==='flier'?99:id==='caster'?134:123)*clamp(a.scale||1,.65,1.28);
}
export function foeClip(a:ActorViewState,palette:string):string{
  if(palette==='rootnode')return a.dead?'down':a.pose==='idle'&&a.poseTime<.30?'cast':'idle';
  if(a.dead||a.pose==='knockdown'||a.pose==='rise'||a.statuses.bossCollapse>0)return 'down';
  if(a.statuses.bossTransition>0)return 'cast';
  // Don't play a grounded collapse merely because a launcher grants long stun.
  if(a.z>6&&a.stagger>0)return 'hurt';
  const guard=palette==='shield'?guardReaction(a.statuses.frontalBreak||0):null;
  if(guard&&rigSheets.shield.guard_crumple_v22)
    return guard.phase==='rise'&&rigSheets.shield.guard_getup_v22?'guard_getup_v22':'guard_crumple_v22';
  if(a.pose==='hurt')return a.statuses.breakGuard>0&&a.stagger>.48?'down':'hurt';
  if(a.statuses.guardRecoil>0&&!a.action)return 'hurt';
  if(a.action){
    const {kind,id}=a.action;
    if(palette==='ranged' && kind==='bolt')return id==='cinderbow-0'?'attack':'cast';
    if(palette==='rootwarden'){
      if(kind==='charge')return 'charge';
      if(kind==='slam')return 'slam';
      if(kind==='ring'||id.includes('crown'))return 'nova';
    }
    return ['bolt','beam','ring','ritual','summon','slam'].includes(kind)?'cast':'attack';
  }
  return a.pose==='run'||Math.hypot(a.vx,a.vy)>3||palette==='flier'?'walk':'idle';
}
const foeFrames:Readonly<Record<string,[number,number]>>={idle:[0,4],walk:[4,8],attack:[12,13],cast:[25,13],hurt:[38,6],down:[44,5]};
export function foeModel(a:ActorViewState,clip:string,stride:number):FrameModel {
  const id=monsterId(a),role=nativeFoe(a),sheet=role?rigSheets[role][clip]:undefined,height=foeHeight(a,id);
  if(role&&!sheet)throw new Error('缺少角色动作图集：'+role+'/'+clip);
  let t:number;
  if(role==='rootnode'&&clip==='cast')t=clamp(a.poseTime/.30);
  else if(sheet&&(clip==='guard_crumple_v22'||clip==='guard_getup_v22')){
    const reaction=guardReaction(a.statuses.frontalBreak||0);
    const index=clip==='guard_getup_v22'?Math.min(sheet.frames.length-1,Math.floor((reaction?.progress??1)*sheet.frames.length))
      :reaction?.phase==='rise'?Math.min(3,Math.max(0,3-reaction.frame)):reaction?.frame??3;
    return painted({sheet,index,physicalZ:false},height);
  }
  else if(clip==='down')t=a.pose==='rise'?1-reactionUnit(a,'getup'):reactionUnit(a,'down');
  else if(clip==='hurt'){
    if(a.statuses.guardRecoil>0&&a.stagger<=0)t=.03;
    else if(a.z>6)t=a.vz>85?.45:a.vz< -75?.99:.72;
    else t=clamp(a.poseTime/(a.statuses.heavyRecoil>0?.16:.105),.02,.99);
  }
  else if(a.action){
    const f=phaseUnit(a.action);
    if(sheet){
      const repeat=a.action.phase==='active'?a.action.repeatInterval:undefined;
      const playback=repeat?clamp(((a.action.elapsed-a.action.startup)%repeat)/.13):f;
      return painted({sheet,index:phasedIndex(sheet,a.action.phase,playback),physicalZ:false},height);
    }
    if(isReapingDouble(a.action.id)&&a.action.phase==='active'){
      const age=a.action.elapsed-a.action.startup,interval=a.action.active-REAP_SWEEP;
      // Swung out, handle drawn back to the wind-up silhouette, then return cut.
      // Use the existing hand-painted poses so low-FX and muted play remain legible.
      t=age<REAP_SWEEP?.55+.17*clamp(age/REAP_SWEEP):age<interval?
        .72-.34*clamp((age-REAP_SWEEP)/Math.max(.001,interval-REAP_SWEEP)):
        .55+.17*clamp((age-interval)/REAP_SWEEP);
    }else t=a.action.phase==='startup'?.42*f:a.action.phase==='active'?.55+.17*f:.72+.28*f;
  }else if(clip==='walk')t=(id==='flier'?a.poseTime*1.7:stride)%1;
  else t=(a.poseTime*(sheet?sheet.fps/sheet.frames.length:.45))%1;
  const loop=clip==='walk'||clip==='idle';
  if(sheet){
    const n=sheet.frames.length,i=clamp(loop?Math.floor(n*t):Math.round((n-1)*t),0,n-1);
    return painted({sheet,index:i,physicalZ:false},height);
  }
  const [start,n]=foeFrames[clip],frame=start+clamp(loop?Math.floor(n*t):Math.round((n-1)*t),0,n-1);
  return motionFrame(id,frame,height);
}
function motionFrame(id:string,frame:number,height:number):FrameModel {
  const source=motions[id],l=source.layout,g=source.grips[frame],tip=source.tips[frame];
  const hand:Point=[l[2]+g[0],l[3]+g[1]],end:Point=[l[2]+tip[0],l[3]+tip[1]];
  return {key:'motion:'+id,frame,layout:l,origin:[l[2],l[3]],scale:height/l[4],facing:1,hand,tip:end,emit:end};
}

// Lower the original scythe into the tide instead of the reused overhead cast.
const tideGather=[25,24,23,22,21,20] as const,tideLift=[22,24,29,32] as const,tideSettle=[33,34,35,36,37] as const;

// The Widow's own bowed frames, held after the actual read, then easing
// back to high guard across the final .375s. No cover/depth/footstep moves.
const yieldedTide=[40,44,45,46,47,48] as const;
export function foePresentationModel(a:ActorViewState,clip:string,stride:number):FrameModel {
  if(!a.dead&&clip==='attack'&&a.definitionId==='bellsaint'&&a.action?.id===BELL_SCYTHE_ID&&a.action.phase==='active')
    return motionFrame('bellsaint',bellScytheFrame(a.action.elapsed-a.action.startup),foeHeight(a,'bellsaint'));
  const role=a.definitionId==='ashbone'?'melee':a.definitionId==='thornhound'?'charger':null;
  if(role&&!a.dead&&a.pose==='hurt'&&!a.action&&a.z<1&&a.stagger>0&&!a.statuses.guardRecoil){
    const recoil=a.statuses.heavyRecoil||0,body=rigSheets[role];
    const age=Math.max(0,.22-recoil);
    // The same simulation friction damps actual knockback. Only a strong
    // front hit should lead with the painted backward fold, then sink onto
    // the existing knee if the simulation really broke the stance.
    if(recoil>0&&age<.14&&a.vx*a.dir*Math.exp(8*age)<-150){
      const fold=age<.083;
      const low=!fold&&clip==='down';
      return painted({sheet:low?body.down:body.hurt,index:low?0:fold?(role==='charger'?0:1):2,physicalZ:false},foeHeight(a,role));
    }
    if(clip==='hurt'&&!recoil&&Math.abs(a.vx)>2){
      // Use authored heavy/guard classification, not the legacy velocity cap.
      // FR1.1 pushes light contacts farther without turning them into heavy folds.
      return painted({sheet:body.hurt,index:a.poseTime<.05?(role==='charger'?1:0):2,physicalZ:false},foeHeight(a,role));
    }
  }
  // The traveling cut loads the blade behind the planted feet. Its fixed
  // companion uses the overhead frame; never change release/contact sockets.
  if(clip==='attack'&&a.definitionId==='ashbone'&&a.action?.id==='ashbone-1'&&a.action.phase==='startup')
    return painted({sheet:rigSheets.melee.cast,index:0,physicalZ:false},foeHeight(a,'melee'));
  if(!a.dead&&a.stagger<=0&&clip==='cast'&&a.definitionId==='tidalwidow'&&a.action?.id==='tidalwidow-5'&&a.action.kind==='summon'){
    const phase=a.action.phase,frames=phase==='startup'?tideGather:phase==='active'?tideLift:tideSettle;
    const beat=Math.min(frames.length-1,Math.floor(phaseUnit(a.action)*frames.length));
    return motionFrame('tidalwidow',frames[beat],foeHeight(a,'tidalwidow'));
  }
  if(!a.dead&&a.stagger<=0&&a.definitionId==='tidalwidow'&&a.pose==='ritual'&&clip==='cast'&&
    a.action?.id==='tidalwidow-rite'&&a.action.phase==='active'&&a.statuses.opening>0){
    const i=Math.min(yieldedTide.length-1,Math.floor(a.statuses.opening/.075));
    return motionFrame('tidalwidow',yieldedTide[i],foeHeight(a,'tidalwidow'));
  }
  return foeModel(a,clip,stride);
}

/** Predicted/fired arrows sample the same release pose as the sprite. The caller mirrors its physical direction once. */
export function foeReleaseSocket(actor:ActorViewState,moveId=actor.action?.id??'',kind=actor.action?.kind??'bolt'):{x:number;z:number}{
  const state={...actor,dead:false,stagger:0,hitFlash:0,pose:'attack' as const,action:{
    id:moveId,kind,name:'',phase:'active' as const,elapsed:0,duration:1,startup:0,active:1,recovery:0,dir:actor.dir,hit:false,progress:0
  }};
  const clip=foeClip(state,nativeFoe(state)??monsterId(state)),model=foeModel(state,clip,0);
  return {x:(model.emit[0]-model.origin[0])*model.scale*model.facing,z:(model.origin[1]-model.emit[1])*model.scale};
}
