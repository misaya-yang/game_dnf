import type {ActorViewState, ZoneViewState} from '../../shared/types';

type Point={x:number;y:number};
export type PaintedEnemyWeapon=Point&{tipX:number;tipY:number};
export interface EnemyTellViewport {left:number;top:number;right:number;bottom:number}
type Routine='melee'|'combo'|'bolt'|'charge';
const unit=(n:number)=>Math.max(0,Math.min(1,n));
const draggingCleaver=(a:ActorViewState)=>a.definitionId==='ashbone'&&a.action?.id==='ashbone-1';
function routine(a:ActorViewState,kind?:string):kind is Routine {
  // Telegraphed foot placement is still a mechanic for elites, bosses, and
  // the harbor thrower: its actual incoming band competes with a ground ring.
  return !a.boss&&!a.elite&&(kind==='melee'||kind==='combo'||kind==='bolt'&&a.definitionId!=='harpooner'||kind==='charge'&&(a.definitionId==='thornhound'||draggingCleaver(a)));
}
function usable(w:PaintedEnemyWeapon|undefined,view?:EnemyTellViewport):w is PaintedEnemyWeapon {
  if(!w)return false;
  const d=Math.hypot(w.tipX-w.x,w.tipY-w.y);
  if(d<5||!Number.isFinite(d))return false;
  if(!view)return true;
  // Keep a spatial fallback when the short physical accent cannot be seen.
  const inside=(x:number,y:number)=>x>=view.left&&x<=view.right&&y>=view.top&&y<=view.bottom;
  return inside(w.x,w.y)&&inside(w.tipX,w.tipY);
}
export function showEnemyFloorTell(z:ZoneViewState,owner:ActorViewState|undefined,
                                   painted?:PaintedEnemyWeapon,view?:EnemyTellViewport):boolean{
  if(z.team!=='enemy'||!owner||owner.uid!==z.owner||!z.kind.startsWith('tell-'))return true;
  // This ritual creates two actors, not damage at the Widow's feet. Their
  // own later lanes/rings are still shown from their actual locations.
  if(owner.definitionId==='tidalwidow'&&z.kind==='tell-summon')return false;
  return !routine(owner,z.kind.slice(5))||!usable(painted,view);
}
export function showEnemyAimReticle(a:ActorViewState):boolean {
  return !a.dead&&a.team==='enemy'&&!!a.target&&a.action?.phase==='startup'&&
    !(a.definitionId==='tidalwidow'&&a.action.id==='tidalwidow-5'&&a.action.kind==='summon')&&!routine(a,a.action.kind);
}
export interface EnemyBodyTell {points:Point[];color:number;alpha:number;width:number}
/** A restrained contact-edge accent for a readable ordinary action, not a
 * projected damage strip. Only existing painted sockets seed the mark. */
export function enemyBodyTell(a:ActorViewState,painted:PaintedEnemyWeapon|undefined,reducedFlash=false,
                              view?:EnemyTellViewport):EnemyBodyTell|undefined{
  const act=a.action;
  if(a.team!=='enemy'||a.dead||!act||!routine(a,act.kind)||!usable(painted,view))return;
  const active=act.phase==='active';
  if(act.phase!=='startup'&&(!active||act.kind==='bolt'))return;
  const {x,y,tipX,tipY}=painted,dx=tipX-x,dy=tipY-y,d=Math.hypot(dx,dy);
  const charge=unit(act.elapsed/Math.max(.001,act.startup));
  const follow=unit((act.elapsed-act.startup)/Math.max(.001,act.active));
  // The traveling cleaver has an actual lowered/dragged pose, not the
  // hound's small paw. Keep its glint on that wider strip of painted metal.
  const drag=act.kind==='charge'&&draggingCleaver(a);
  const feather=!drag&&(a.visualId==='flier'||a.visualId==='charger'||act.kind==='charge');
  const l=Math.min(drag?27:act.kind==='bolt'?15:feather?13:25,d*((drag?.38:.27)+.22*charge)),
    reach=act.kind==='bolt'?.81:feather?.90:.94;
  const from=Math.max(.23,reach-l/d);
  return {
    points:[{x:x+dx*from,y:y+dy*from},{x:x+dx*reach,y:y+dy*reach}],
    color:drag?0xe4ba85:act.kind==='bolt'?0xdcb981:feather?0xd2ba91:0xe3c397,
    alpha:(active?.78-.24*follow:.36+.40*charge)*(reducedFlash?.84:1),
    width:drag?1.95:act.kind==='bolt'?1.35:1.65,
  };
}
