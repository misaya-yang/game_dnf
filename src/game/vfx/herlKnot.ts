import type {CombatSnapshot} from '../../shared/types';

type Point={x:number;y:number};
type Knot={stem:Point[];bud:Point;terminal?:{point:Point;remaining:number;fraction:number}};
const warningLead=.50;

/** The live breakable transfer, never a floor hazard. The tether vanishes on
 * the very frame the real knot is destroyed, consumed, or interrupted. */
export function herlKnot(frame: Pick<CombatSnapshot,'enemies'|'zones'>):Knot|undefined{
  const boss=frame.enemies.find(e=>e.definitionId==='rootwarden'&&!e.dead&&e.statuses.rootBound>0&&e.action?.kind==='ritual');
  if(!boss)return;
  const clock=frame.zones.find(z=>z.kind==='anchor-life'&&z.owner===boss.uid&&z.life>0&&z.delay>0);
  if(!clock)return;
  const node=frame.enemies.find(e=>e.definitionId==='ritual_anchor'&&e.uid.startsWith(boss.uid+'-anchor-')
    &&!e.dead&&!e.statuses.expired&&Math.abs(e.x-clock.x)<.5&&Math.abs(e.y-clock.y)<.5);
  if(!node)return;
  // Upper-body ends follow the real moving/struck actors, not a locked floor mark.
  const from={x:boss.x+boss.dir*9,y:boss.y-boss.z-76},bud={x:node.x,y:node.y-node.z-33};
  const dx=bud.x-from.x,dy=bud.y-from.y,bow=Math.min(19,4+Math.abs(dx)*.08);
  const point=(u:number)=>({x:from.x+u*dx,y:from.y+u*dy+Math.sin(Math.PI*u)*bow});
  const stem=Array.from({length:9},(_,i)=>point(i/8));
  // The anchor-life timing is cleanup, not the actual transfer. A single
  // carrier now traverses the rope once, driven by the live damage/heal beat.
  const pulse=frame.zones.find(z=>z.kind==='ritual-circle'&&z.owner===boss.uid&&z.life>0&&z.delay>0);
  const remaining=pulse?.delay;
  if(remaining===undefined||remaining>warningLead)return {stem,bud};
  const fraction=1-remaining/warningLead;
  return {stem,bud,terminal:{point:point(1-fraction),remaining,fraction}};
}
