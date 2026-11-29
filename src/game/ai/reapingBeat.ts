import type {EnemyAttackSpec} from '../../shared/types';

/** The executioner's two strokes share a locked lane, not a single lingering hit box.
 * Only the nine displayed contact frames of each stroke are live at 60 Hz. */
export const REAP_SWEEP = .15;
export const isReapingDouble = (id:string)=>id==='bellsentinel-1';
export function reapBeat(age:number, interval:number):0|1|2 {
  if(age>=0&&age<REAP_SWEEP)return 1;
  return age>=interval&&age<interval+REAP_SWEEP?2:0;
}

/** Schedule the original threat first. Reshape only the chosen enemy's animation and
 * contact/recovery; neither the next actor in the pack nor this actor starts earlier. */
export function committedReap(s:EnemyAttackSpec):EnemyAttackSpec {
  if(!isReapingDouble(s.id))return s;
  const active=(s.interval??.29)+REAP_SWEEP;
  return {...s,active,recovery:s.recovery+(s.active-active)};
}
