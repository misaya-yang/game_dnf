import type {ActorViewState} from '../../shared/types';
import {rigSheets,type RigPose} from './rigSheets';

// Existing, character-matched planted cells. The two contact beats use the
// matching left/right stride drawings. Use settled weight transfer and short
// steps between them instead of the combat cycle's knee-up split leaps.
const walk:ReadonlyArray<readonly [string,number]>=[
 ['run',0],['recover',2],['recover',3],
 ['run',4],['recover',2],['recover',3],
];
const calm=new Set(['idle','run','turn']);
export function sampleTownSword(a:ActorViewState,stride:number,moving:boolean):{clip:string;pose:RigPose}|undefined{
 if(a.classId!=='swordsman'||a.dead||a.action||a.z>.5||a.statuses.guardCatch>0||!calm.has(a.pose))return;
 const rig=rigSheets.hero_sword;
 if(!moving){
  const sheet=rig.idle,index=Math.floor(a.poseTime*sheet.fps)%sheet.frames.length;
  return {clip:'town_idle',pose:{sheet,index,physicalZ:false}};
 }
 const [id,index]=walk[Math.floor((stride%1)*walk.length)];
 return {clip:'town_walk',pose:{sheet:rig[id],index,physicalZ:false}};
}
