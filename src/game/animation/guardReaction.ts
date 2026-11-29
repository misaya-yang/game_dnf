/** One timer for fall frames, grounded hurt volume, and rising recovery. */
export const GUARD_FALL=.37, GUARD_FLOOR=.31, GUARD_RISE=.34;
export const GUARD_REACTION=GUARD_FALL+GUARD_FLOOR+GUARD_RISE;
const clamp01=(n:number)=>Math.max(0,Math.min(1,n));
export function guardReaction(remaining:number){
 const age=GUARD_REACTION-remaining;
 if(!(remaining>0))return null;
 if(age<GUARD_FALL){
  const progress=clamp01(age/GUARD_FALL);
  // Head/torso silhouette from the four real pose frames; equipment is not hurt volume.
  const f=Math.min(3,Math.floor(progress*4));return {phase:'fall' as const,progress,frame:f,height:[112,99,73,53][f]};
 }
 if(age<GUARD_FALL+GUARD_FLOOR)return {phase:'floor' as const,progress:1,frame:3,height:53};
 const progress=clamp01((age-GUARD_FALL-GUARD_FLOOR)/GUARD_RISE);
 const frame=Math.min(3,Math.floor(progress*4));
 // Calibrate to each real upper-torso contact, not the shield, hair or mace.
 return {phase:'rise' as const,progress,frame,height:[61,95,112,113][frame]};
}
