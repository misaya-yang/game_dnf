import type {ActorViewState,ProjectileViewState} from '../../shared/types';
import type {ActorGeometry} from '../animation/ActorView';
import {paintedFrameCovers} from '../animation/occlusion';
import {rigSheets,type Point} from '../animation/rigSheets';
import type {EnemyTellViewport} from './enemyTellPresentation';

type XY={x:number;y:number};
export type PreparedCinderBow={paths:XY[][];ink:number;width:number;alpha:number};
const sheet='actor:ranged:attack';
// Original anonymous archer atlas, not an aim preview. Frame 0 holds the
// curved wooden limb; only frame 1 has the taut actual drawn cord.
const held:readonly (readonly Point[])[]=[[[369,191],[376,206],[381,224],[384,241]]];
const drawn:readonly (readonly Point[])[]=[[[350,167],[339,180],[329,190],[320,201]],[[345,328],[353,338],[361,349],[365,356]]];

export const needsCinderBowPrep=(a:ActorViewState|undefined)=>!!a&&a.team==='enemy'&&!a.dead&&!a.boss&&!a.elite&&
  a.definitionId==='cinderbow'&&a.action?.id==='cinderbow-0'&&a.action.kind==='bolt'&&a.action.phase==='startup';

function behindBlocker(p:XY,a:ActorViewState,g:Readonly<ActorGeometry>|undefined):boolean {
  const fy=a.y-a.z,dx=p.x-a.x,dy=p.y-fy;
  if(Math.abs(dx)>180||dy>30||dy< -250)return false;
  const [,role,clip]=g?.texture.split(':')??[],art=rigSheets[role]?.[clip];
  if(g&&art){
    const cx=p.x-g.footX,cy=p.y-g.footY,rot='rotation' in g&&typeof g.rotation==='number'?g.rotation:0,c=Math.cos(rot),s=Math.sin(rot);
    const x=g.footX+cx*c+cy*s,y=g.footY-cx*s+cy*c;
    const known=paintedFrameCovers({atlas:g.texture,frame:g.frame,layout:art.layout,
      originX:g.originX,originY:g.originY,scale:g.scale,x:g.footX,y:g.footY,dir:g.dir*art.facing},x,y);
    if(known!==undefined)return known;
  }
  // A missing transient frame never convinces the renderer a nearby body is clear.
  return Math.abs(dx)<42&&dy<8&&dy> -154;
}

/** This is a weapon-attached silhouette cue. If its original paint isn't
 * available or its path is covered, retain the existing spatial fallback. */
export function cinderBowPrep(a:ActorViewState,g:Readonly<ActorGeometry>|undefined,
  blockers:readonly ActorViewState[],geometry:(id:string)=>Readonly<ActorGeometry>|undefined,viewport:EnemyTellViewport|undefined,
  reduced:boolean):PreparedCinderBow|undefined {
  if(!needsCinderBowPrep(a)||!g||g.texture!==sheet||!viewport||g.scale<=0)return;
  const isDrawn=g.frame===1,local=g.frame===0?held:isDrawn?drawn:undefined;
  if(!local)return;
  // Art is source-facing right; the painted sprite mirrors exactly once.
  const paths=local.map(path=>path.map(([x,y])=>({x:g.footX+(x-g.originX)*g.scale*g.dir,y:g.footY+(y-g.originY)*g.scale})));
  const front=blockers.filter(b=>b.uid!==a.uid&&!b.dead&&b.y>=a.y);
  for(const path of paths)for(let i=1;i<path.length;i++){
    const [from,to]=[path[i-1],path[i]];
    for(const v of [0,.5,1]){
      const p={x:from.x+(to.x-from.x)*v,y:from.y+(to.y-from.y)*v};
      if(p.x<viewport.left+2||p.x>viewport.right-2||p.y<viewport.top+2||p.y>viewport.bottom-2||
        front.some(b=>behindBlocker(p,b,geometry(b.uid))))return;
    }
  }
  const progress=Math.max(0,Math.min(1,a.action!.elapsed/Math.max(.001,a.action!.startup)));
  return {paths,ink:isDrawn?0xf1d39a:0xd9bb92,width:isDrawn?1.23:1.40,
    alpha:(isDrawn?.57+.25*progress:.48+.32*progress)*(reduced?.84:1)};
}

const arrowPoint=(b:ProjectileViewState,view:EnemyTellViewport|undefined):XY|undefined=>{
  if(!view||b.kind!=='enemy-bolt'||b.team!=='enemy'||b.life<=0)return;
  const x=b.x,y=b.y-b.z;
  if(x>=view.left+4&&x<=view.right-4&&y>=view.top+4&&y<=view.bottom-4)return {x,y};
};
const arrowCovered=(b:ProjectileViewState,p:XY,blockers:readonly ActorViewState[],
  geometry:(id:string)=>Readonly<ActorGeometry>|undefined)=>
  blockers.some(a=>!a.dead&&a.y>=b.y+.3&&behindBlocker(p,a,geometry(a.uid)));

/** A genuinely fired arrow uses its live sprite, not the old prelaunch
 * paint that can outlast its release. Fall back if that body is hidden. */
export function cinderArrowInView(b:ProjectileViewState,blockers:readonly ActorViewState[],
  geometry:(id:string)=>Readonly<ActorGeometry>|undefined,view:EnemyTellViewport|undefined):boolean {
  const p=arrowPoint(b,view);
  return !!p&&!arrowCovered(b,p,blockers,geometry);
}

/** Keep just the hidden, live arrowhead readable over a nearer body. This
 * is mounted on the actual projectile, never its intended or future path. */
export function occludedKilnArrow(b:ProjectileViewState,blockers:readonly ActorViewState[],
  geometry:(id:string)=>Readonly<ActorGeometry>|undefined,view:EnemyTellViewport|undefined):readonly XY[][]|undefined {
  if(b.owner!=='kiln/mob1')return;
  const p=arrowPoint(b,view);
  if(!p||!arrowCovered(b,p,blockers,geometry))return;
  const angle=b.rotation??Math.atan2(b.vy,b.vx),u=Math.cos(angle),v=Math.sin(angle);
  const at=(along:number,across=0)=>({x:p.x+u*along-v*across,y:p.y+v*along+u*across});
  return [[at(-8),at(8)],[at(3,-2.7),at(8),at(3,2.7)]];
}

const bashLimbs:readonly (readonly (readonly Point[])[])[]=[
  [held[0],[[383,290],[381,303],[378,316],[371,331]]],
  [[[384,201],[393,216],[399,236]],[[403,291],[401,309],[394,328],[386,340]]],
  [[[394,205],[401,221],[405,240],[405,253]],[[405,291],[403,311],[398,328],[388,342]]],
  [[[362,188],[369,203],[374,219],[376,237]],[[368,290],[367,304],[362,318],[354,329]]],
];
export const needsCinderBowBash=(a:ActorViewState|undefined)=>!!a&&a.team==='enemy'&&!a.dead&&!a.boss&&!a.elite&&
  a.uid==='kiln/mob1'&&a.definitionId==='cinderbow'&&a.action?.id==='cinderbow-1'&&a.action.kind==='melee'&&
  (a.action.phase==='startup'||a.action.phase==='active');

/** The short melee attack strikes with the painted wood, not the arrow.
 * Either independently visible limb can carry it; never draw behind a body,
 * and keep the spatial fallback if both pieces actually leave the view. */
export function cinderBowBash(a:ActorViewState,g:Readonly<ActorGeometry>|undefined,
  blockers:readonly ActorViewState[],geometry:(id:string)=>Readonly<ActorGeometry>|undefined,viewport:EnemyTellViewport|undefined,
  reduced:boolean):PreparedCinderBow|undefined {
  if(!needsCinderBowBash(a)||!g||g.texture!==sheet||!viewport||g.scale<=0)return;
  const local=bashLimbs[g.frame];if(!local)return;
  const front=blockers.filter(b=>b.uid!==a.uid&&!b.dead&&b.y>=a.y);
  const clear=(p:XY)=>p.x>=viewport.left+2&&p.x<=viewport.right-2&&p.y>=viewport.top+2&&p.y<=viewport.bottom-2&&
    !front.some(b=>behindBlocker(p,b,geometry(b.uid)));
  const paths=local.map(path=>path.map(([x,y])=>({x:g.footX+(x-g.originX)*g.scale*g.dir,y:g.footY+(y-g.originY)*g.scale})))
    .filter(path=>path.every((to,i)=>clear(to)&&(!i||clear({x:(path[i-1].x+to.x)/2,y:(path[i-1].y+to.y)/2}))));
  if(!paths.length)return;
  const act=a.action!,active=act.phase==='active';
  const t=Math.max(0,Math.min(1,active?(act.elapsed-act.startup)/Math.max(.001,act.active):act.elapsed/Math.max(.001,act.startup)));
  return {paths,ink:0xe8bf8f,width:active?1.85:1.42,
    alpha:(active?.85-.29*t:.49+.28*t)*(reduced?.84:1)};
}
