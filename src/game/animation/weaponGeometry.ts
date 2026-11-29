import type { ActionView, ActorViewState, ZoneViewState } from '../../shared/types';
import { localSocket, rigSheets, type RigPose } from './rigSheets';
import { mageReleaseSocket, mageMoveClips, reactionUnit } from './mageRig';
import {CHARGE_BRANCH_SECONDS, CHARGE_SECONDS, CHARGED_RATIO} from '../combat/motions';

export const SWORD_HEIGHT = 148;
const unit = (value:number) => Math.min(1,Math.max(0,value));
export const swordMoveClips: Readonly<Record<string,string>> = {
  ground_1:'attack_01',ground_2:'attack_02',ground_3:'step_thrust_03_v22',ground_4:'attack_04',ground_5:'attack_05',ground_6:'attack_06',
  stance_draw:'draw',heel_break:'heel_kick_v22',sword_lunge:'attack_03',sword_pivot:'draw',sword_draw:'draw',sword_rise:'attack_04',sword_heavy:'heavy',riposte:'heavy',
  air_1:'air_01',air_2:'air_02',air_3:'plunge',sword_crosswind:'air_01',
  sword_charge:'charge',sword_wave:'skill_wave',sword_crescent:'skill_wave',sword_return:'skill_return',
  dodge:'dash',parry:'guard',drink:'drink',heal:'drink',
  cinder_slash:'attack_02',sky_break:'attack_04',ashen_step:'skill_rush',ember_hook:'skill_wave',grave_dive:'plunge',
  ember_lance:'attack_03',root_shatter:'skill_field',bell_counter:'guard',silent_wheel:'attack_05',
  moon_tide:'cast',frost_storm:'skill_field',sun_fall:'heavy',oath_wake:'skill_awaken',
  reed_wave:'skill_wave',swallow_blades:'skill_blades',orbit_ward:'skill_blades',returning_wave:'skill_return',moon_thrust:'attack_03',
  needle_rain:'skill_blades',star_cage:'skill_field',shore_break:'skill_wave',sword_recall:'skill_blades',sword_comet:'plunge',sword_altar:'skill_field'
};

const physicalHeight = new Set(['jump','air_01','air_02','plunge']);
const sheets = rigSheets.hero_sword;
function pose(id: string, index: number, physicalZ = physicalHeight.has(id)): RigPose {
  const sheet = sheets[id];
  if (!sheet) throw new Error('缺少女剑士动作图集：' + id);
  return {sheet, index: Math.max(0, Math.min(sheet.frames.length - 1, index)), physicalZ};
}
function at(id:string, progress:number, physicalZ = physicalHeight.has(id)):RigPose {
  const count=sheets[id].frames.length;
  return pose(id,Math.min(count-1,Math.floor(unit(progress)*count)),physicalZ);
}
interface Key { t:number; art:RigPose }
interface Timeline {startup:Key[];active:Key[];recovery:Key[]}
function keys(frames:RigPose[]):Key[]{return frames.map((art,i)=>({t:i/frames.length,art}));}
function section(track:Key[],t:number):RigPose {
  for(let i=track.length-1;i>0;i--) if(t>=track[i].t)return track[i].art;
  return track[0].art;
}
const cache=new Map<string,Timeline>();
const releases=new Set(['skill_wave','skill_return','skill_blades','skill_field','skill_awaken','cast','drink','guard']);
function motion(id:string):Timeline {
  const existing=cache.get(id);if(existing)return existing;
  let timeline:Timeline;
  if(id==='skill_rush'){
    // The three contacts coincide with actual skill hit beats on the .245-second active interval.
    // The short re-arm between cuts two and three belongs to the same six-pose drawing.
    timeline={startup:keys([pose(id,0)]),active:[
      {t:0,art:pose(id,0)},{t:.005/.245,art:pose(id,1)},
      {t:.095/.245,art:pose(id,2)},{t:.61,art:pose(id,3)},
      {t:.20/.245,art:pose(id,4)},{t:.95,art:pose(id,5)}
    ],recovery:keys([pose(id,5),pose('recover',2),pose('recover',3)])};
  }else{
    const s=sheets[id]; if(!s) throw new Error('缺少女剑士动作图集：'+id);
    const n=s.frames.length,c=Math.max(0,Math.min(n-1,s.contact)),start:RigPose[]=[],active:RigPose[]=[],end:RigPose[]=[];
    for(let i=0;i<c;i++)start.push(pose(id,i));
    const authoredActive=s.frames.map((f,i)=>f.phase==='active'?i:-1).filter(i=>i>=0);
    let lastActive=authoredActive.length?authoredActive[authoredActive.length-1]:Math.min(n-1,c+1);
    if(lastActive===c&&lastActive<n-1)lastActive++;
    // The approach pose remains hittable, then the contact and outgoing pose both pass through the active window.
    // Releases spawn on entry, so their first active sample already shows the emitting pose.
    if(!releases.has(id)&&c>0)active.push(pose(id,c-1));
    for(let i=c;i<=lastActive;i++)active.push(pose(id,i));
    for(let i=Math.max(lastActive,c);i<n;i++)end.push(pose(id,i));
    // Four-pose originals contain a single drawn exit. Finish that exit into the matching low/ready recovery.
    if(n<=4&&id.startsWith('attack_'))end.push(pose('recover',2),pose('recover',3));
    timeline={startup:keys(start.length?start:[pose(id,0)]),active:keys(active),recovery:keys(end.length?end:[pose(id,n-1)])};
    if(active.length===3&&!releases.has(id)){timeline.active[1].t=.20;timeline.active[2].t=.74;}
  }
  cache.set(id,timeline);return timeline;
}

// Each entry is an authored sequence, not a playback-speed variant of J.
// Contacts remain the painted blade frames: renderer and collision query the same track.
const specials: Partial<Record<string,Timeline>>={
  ground_3:{
    startup:[{t:0,art:pose('step_thrust_03_v22',0)},{t:.40,art:pose('step_thrust_03_v22',1)}],
    active:[{t:0,art:pose('step_thrust_03_v22',1)},{t:.20,art:pose('step_thrust_03_v22',2)}],
    recovery:[{t:0,art:pose('step_thrust_03_v22',3)},{t:.90,art:pose('recover',3)}],
  },
  sword_pivot:{
    // Only this directional J shows a shoulder turn before the old blade arrives.
    startup:[{t:0,art:pose('turn',0)},{t:.48,art:pose('turn',1)}],
    active:motion('draw').active,
    recovery:motion('draw').recovery,
  },
  stance_draw:{
    startup:[{t:0,art:pose('stance_draw_pre_v22',0)},{t:.44,art:pose('stance_draw_pre_v22',1)}],
    active:motion('draw').active,
    // The horizontal frame is the exit from the old thrust, not its strike.
    // Keep the original raised pose through the first part of commitment.
    recovery:[{t:0,art:pose('draw',3)},{t:.40,art:pose('attack_03',3)},{t:.85,art:pose('recover',2)}],
  },
  heel_break:{
    startup:keys([pose('heel_kick_v22',0)]),
    active:keys([pose('heel_kick_v22',1)]),
    recovery:[{t:0,art:pose('heel_kick_v22',2)},{t:.46,art:pose('heel_kick_v22',3)}],
  },
  ember_hook:{
    startup:[{t:0,art:pose('cast',1)},{t:.44,art:pose('cast',2)}],
    active:motion('skill_wave').active,
    // The empty hand settles with no opposing weight. A genuine load uses
    // its live tether clock rather than this unconditional return.
    recovery:[{t:0,art:pose('recover',0)},{t:.50,art:pose('recover',1)},{t:.72,art:pose('recover',3)}],
  },
  cinder_slash:{
    startup:[{t:0,art:pose('charge',1)},{t:.57,art:pose('attack_02',1)}],
    active:motion('attack_02').active,
    recovery:[{t:0,art:pose('attack_02',3)},{t:.48,art:pose('recover',0)},{t:.83,art:pose('recover',2)}],
  },
  sky_break:{
    startup:[{t:0,art:pose('sky_break_coil_v22',0)},{t:.62,art:pose('attack_04',1)}],
    active:motion('attack_04').active,
    recovery:[{t:0,art:pose('attack_04',3)}],
  },
  ground_6:{
    startup:[{t:0,art:pose('attack_06',0)},{t:.32,art:pose('attack_06',1)}],
    active:motion('attack_06').active,
    recovery:[{t:0,art:pose('attack_06',3)},{t:.71,art:pose('recover',0)},{t:.90,art:pose('recover',2)}],
  },
  air_3:{
    // The actual drop and contact are frozen. Unfold only after the planted impact.
    startup:motion('plunge').startup,
    active:motion('plunge').active,
    recovery:[{t:0,art:pose('plunge',3)},{t:.40,art:pose('recover',0)},{t:.77,art:pose('recover',2)}],
  },
  grave_dive:{
    startup:[{t:0,art:pose('plunge',0)},{t:.43,art:pose('plunge',1)}],
    active:[{t:0,art:pose('plunge',3)}],
    recovery:[{t:0,art:pose('plunge',3)},{t:.66,art:pose('recover',0)},{t:.89,art:pose('recover',2)}],
  },
};
const groundStage=(move:string)=>/^ground_[1-6]$/.test(move);
const groundTimelines=new Map<string,Timeline>();
const moveTimeline=(move:string)=>{
  const clip=swordMoveClips[move]??'cast',original=specials[move]??motion(clip);
  if(!groundStage(move))return original;
  const cached=groundTimelines.get(move);if(cached)return cached;
  const contact=pose(clip,sheets[clip].contact);
  const phase={startup:[{t:0,art:original.startup.at(-1)!.art}],
    active:[{t:0,art:contact}, ...original.active.filter(k=>k.art.index>contact.index)],
    recovery:[{t:0,art:original.recovery[0].art}]};
  groundTimelines.set(move,phase);return phase;
};
const cinderConfirm:Timeline={
  // The follow-up takes a low backswing into a planted finish; plain Q
  // stays upright. Keep the original last prep and every active socket.
  startup:[{t:0,art:pose('skill_wave',1)},{t:.57,art:pose('attack_02',1)}],
  active:moveTimeline('cinder_slash').active,
  recovery:[{t:0,art:pose('attack_06',3)},{t:.48,art:pose('recover',0)},{t:.83,art:pose('recover',2)}],
};

export function swordClip(a:ActorViewState):string {
  if(a.dead||a.pose==='knockdown')return 'down';
  if(a.pose==='hurt')return 'hurt';
  if(a.pose==='rise')return 'getup';
  if(a.action)return swordMoveClips[a.action.id]??'cast';
  if(a.statuses.guardCatch>0&&(a.pose==='idle'||a.pose==='guard'))return 'guard';
  if(a.z>0.5)return a.vz>230?'jump':'air';
  return ({idle:'idle',run:'run',turn:'turn',jump:'jump',air:'air',land:'land',guard:'guard',dodge:'dash',charge:'charge'} as Record<string,string>)[a.pose]??'idle';
}
/** Presentation-only: a hit that creates no live tether cannot put weight on the arm. */
export function hookPullProgress(a:ActorViewState,zones:readonly ZoneViewState[]):number|undefined{
  // A now-idle arm can keep the load for the last live tether samples.
  // Running, interruption, and a new action keep their own pose.
  if(a.dead||a.action?.id!=='ember_hook'&&(a.action||swordClip(a)!=='idle'||a.z>.5))return;
  return zones.find(z=>z.owner===a.uid&&z.team==='player'&&z.kind==='tether'
    &&z.active&&z.life>0&&z.tetherEnd)?.progress;
}
// A contact that truly flowed into the next stroke can lift or retract the
// previous edge directly. Do not rewind it into the independent wind-up.
// These tracks are render-only: active blade samples and keys stay authored.
const linkedPreps:Readonly<Record<string,{from:string;track:Key[]}>>={
  ground_2:{from:'ground_1',track:[{t:0,art:pose('attack_01',1)},{t:.57,art:pose('attack_04',1)}]},
  ground_4:{from:'ground_3',track:[{t:0,art:pose('step_thrust_03_v22',1)},{t:.52,art:pose('attack_04',1)}]},
  ground_5:{from:'ground_4',track:[{t:0,art:pose('attack_04',2)},{t:.57,art:pose('attack_05',1)}]},
};
export function flowsIntoSwordLead(before:ActionView|null,after:ActionView|null):boolean {
  if(!before||!after||!before.hit||before.phase==='startup'||after.phase!=='startup'||before.dir!==after.dir)return false;
  return linkedPreps[after.id]?.from===before.id;
}
export function sampleSword(a:ActorViewState,stride:number,hookProgress?:number,linked=false):RigPose {
  const id=swordClip(a),act=a.action;
  if(id==='down'||id==='getup')return at(id,reactionUnit(a,id));
  if(id==='hurt')return at(id,a.poseTime/.19);
  if(id==='guard'&&!act&&a.statuses.guardCatch>0)return pose('guard',2);
  if(act){
    if(act.id==='sword_charge'){
      // One authored, held silhouette per decision. The upward set is the
      // first drawable J branch; the fully laid-back blade means max wave reach.
      const power=unit(a.charge??act.elapsed/CHARGE_SECONDS);
      const drawn=power>=1?3:power>=CHARGED_RATIO?2:act.elapsed>=CHARGE_BRANCH_SECONDS&&a.stamina>=8?1:0;
      return pose('charge',drawn);
    }
    const track=act.id==='cinder_slash'&&act.variant==='cinder-confirm'?cinderConfirm:moveTimeline(act.id),phase=act.phase;
    const t=phase==='startup'?act.elapsed/Math.max(.001,act.startup):phase==='active'?(act.elapsed-act.startup)/Math.max(.001,act.active):
      (act.elapsed-act.startup-act.active)/Math.max(.001,act.recovery);
    // A real paid imprint step carries the rolling shoulder through the
    // preparation. The draw returns to the exact shared live blade track.
    if(act.id==='sword_draw'&&phase==='startup'&&a.z===0&&t<.54){
      if(act.variant==='lamp-pursuit')return pose('dash',3);
      if(act.variant==='lamp-pursuit-turn')return pose('turn',1);
    }
    const lead=linked&&phase==='startup'&&a.z<=.5?linkedPreps[act.id]:undefined;
    if(lead)return groundStage(act.id)?lead.track[0].art:section(lead.track,unit(t));
    if(act.id==='sky_break'&&phase==='recovery'&&a.z>8&&act.hit){
      // Preserve the full sampled blade until its actual sweep ends.
      // From a real self-launch, keep the last upswing high on tucked
      // knees, then relax into the aerial body as the upward drive subsides.
      if(a.statuses.skyLift>0)return a.vz>240?pose('air_01',1,true):pose('jump',2,true);
      return pose('air_01',t<.65?0:1,true);
    }
    if(act.id==='ember_hook'&&hookProgress!==undefined&&
       (phase==='recovery'||phase==='active'&&act.elapsed-act.startup>1/60+1e-6)){
      // Leave the first launch sample on its authored emitter, even for a
      // point-blank latch. Bear against the contact, then draw with the elbow
      // only while the same live endpoint is still being pulled.
      return pose(hookProgress<.29?'skill_wave':'skill_return',2);
    }
    if(act.id==='grave_dive'&&phase==='startup'){
      // A dive pressed in the air stays a dive after physical touchdown.
      // Keep its planted downstroke ready until the original strike tick.
      if(!act.landsFromAir)return pose('heavy',t<.68?0:1);
      if(a.z<=.5)return pose('plunge',2);
    }
    return section(track[phase],unit(t));
  }
  if(id==='idle')return hookProgress===undefined?pose(id,Math.floor(a.poseTime*sheets[id].fps)%sheets[id].frames.length):pose('skill_return',2);
  if(id==='run')return at(id,stride%1);
  if(id==='jump')return pose('jump',a.z>1?1:0,true);
  if(id==='air')return pose('jump',a.z<24&&a.vz<0?1:2,true);
  if(id==='land')return a.poseTime<.065?pose('jump',3,true):at('recover',(a.poseTime-.065)/.095);
  return at(id,a.poseTime/(id==='turn'?.095:.22));
}
export function bladeSample(moveId:string, activeProgress:number) {
  const f=section(moveTimeline(moveId).active,unit(activeProgress));
  const kick=moveId==='heel_break',h=localSocket(f,kick?'contactStart':'hand',SWORD_HEIGHT),t=localSocket(f,kick?'contactEnd':'tip',SWORD_HEIGHT);
  return {handX:h.x,handZ:h.z,tipX:t.x,tipZ:t.z};
}
export function bladeKeys(moveId:string):readonly number[]{
  return [...moveTimeline(moveId).active.map(k=>k.t),1];
}
export function releaseSocket(moveId:string):{x:number;z:number}{
  if(moveId in mageMoveClips)return mageReleaseSocket(moveId);
  const f=section(moveTimeline(moveId).active,0);
  return localSocket(f,'emit',SWORD_HEIGHT);
}
