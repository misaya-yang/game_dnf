import type {ActorViewState} from '../../shared/types';
import type {ActorGeometry} from '../animation/ActorView';
import {paintedFrameCovers} from '../animation/occlusion';
import {rigSheets} from '../animation/rigSheets';
import motion from '../animation/motion-data.json';
import type {EnemyTellViewport} from './enemyTellPresentation';

type Point={x:number;y:number};
type Geometry=Readonly<ActorGeometry>&{rotation?:number};
const table:Readonly<Record<string,{layout:number[]}>>=motion;
const mix=(a:Point,b:Point,u:number):Point=>({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u});

function cover(g:Geometry|undefined,p:Point):boolean|undefined{
  if(!g)return;
  const [kind,role,clip]=g.texture.split(':'),sheet=rigSheets[role]?.[clip];
  const layout=kind==='motion'?table[role]?.layout:sheet?.layout;
  if(!layout)return;
  const dx=p.x-g.footX,dy=p.y-g.footY,c=Math.cos(g.rotation??0),s=Math.sin(g.rotation??0);
  return paintedFrameCovers({atlas:g.texture,layout,frame:g.frame,originX:g.originX,originY:g.originY,
    dir:g.dir*(sheet?.facing??1),scale:g.scale,x:g.footX,y:g.footY},
    g.footX+dx*c+dy*s,g.footY-dx*s+dy*c);
}

/** An actor-local grip glint, not a substitute for the actual travel warning.
 * Both arm accents use existing painted coordinates. No outline through
 * another character and no placement at a predicted player position. */
export function frostCampGrip(a:ActorViewState,actors:readonly ActorViewState[],
  geometry:(uid:string)=>Geometry|undefined,view:EnemyTellViewport|undefined,reduced:boolean):
    {points:Point[];edge:number;alpha:number;wrist:boolean}|undefined{
  const act=a.action;
  if(a.dead||a.team!=='enemy'||a.definitionId!=='frostdead'||!a.uid.startsWith('camp/')||
     act?.id!=='frostdead-1'||act.phase!=='startup'||!view||act.elapsed<.09)return;
  const own=geometry(a.uid);
  if(!own||own.texture!=='motion:melee'||own.frame<12||own.frame>17)return;
  const front=actors.filter(b=>b.uid!==a.uid&&!b.dead&&b.y>=a.y&&Math.abs(b.x-a.x)<190);
  const blocked=(p:Point)=>front.some(b=>{
    const known=cover(geometry(b.uid),p);
    return known??(Math.abs(p.x-b.x)<39&&p.y<b.y-b.z+4&&p.y>b.y-b.z-141);
  });
  const {hand,tip,dir,scale,footX,footY}=own,[,,bx,by]=motion.melee.grips[own.frame];
  // The clear silhouette is already expressive. Only aid attribution when
  // several points along the painted blade project into an actual foreground.
  if([.43,.55,.67,.79,.91].filter(u=>blocked(mix(hand,tip,u))).length<3)return;
  const visible=(p:Point)=>p.x>=view.left+2&&p.x<=view.right-2&&p.y>=view.top+2&&p.y<=view.bottom-2&&
    cover(own,p)===true&&!blocked(p);
  // Prefer the short support just in front of the hilt. If a body covers
  // it, the planted rear glove can carry the same readiness signal without
  // an x-ray actor outline.
  const wrist={x:footX+dir*bx*scale,y:footY+by*scale};
  const candidates=[
    [mix(hand,tip,.17),mix(hand,tip,.31),mix(hand,tip,.43)],
    [mix(hand,tip,.55),mix(hand,tip,.65),mix(hand,tip,.75)],
    [wrist,{x:wrist.x+dir*3*scale,y:wrist.y-7*scale},{x:wrist.x+dir*9*scale,y:wrist.y-12*scale}],
  ];
  for(const [i,path] of candidates.entries()){
    if(!path.every((p,n)=>visible(p)&&(!n||visible(mix(path[n-1],p,.5)))))continue;
    const strength=Math.min(1,act.elapsed/Math.max(.001,act.startup));
    return {points:path,edge:i===2?0xa9dbe4:0xf0d5ae,alpha:(.42+.39*strength)*(reduced?.84:1),wrist:i===2};
  }
}
