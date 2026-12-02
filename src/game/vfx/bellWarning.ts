import type {ZoneViewState} from '../../shared/types';

export function isBellDanger(z:ZoneViewState,owner:string):boolean{
 return z.owner===owner&&z.team==='enemy'&&!z.safe&&(z.kind==='ritual-ring'||z.kind==='ritual-circle');
}

export function awaitingBellTail(z:ZoneViewState):boolean{
 return z.bellRestBefore!==undefined&&z.delay>z.bellRestBefore;
}

/** A later note must not paint over the current safe destination. */
export function currentBellDanger(zones:readonly ZoneViewState[],owner:string):number|undefined{
 let first:ZoneViewState|undefined;
 for(const z of zones){
  if(!isBellDanger(z,owner)||z.life<=0||z.bellSounded)continue;
  if(!first||(z.active&&!first.active)||(z.active===first.active&&z.delay<first.delay))first=z;
 }
 return first?.id;
}
