import type {ActorViewState,ZoneViewState} from '../../shared/types';
import {boltGroundClip,clipBoltPolygon} from './boltWarning';

type Point={x:number;y:number};
// The trench beast's existing marked corridor is a hard contact cap. Its
// moving body can hit only the intersection, not beyond the marked ends.
const yScale=1.45,rear=28,front=61+17;
export function trenchIceCharge(z:ZoneViewState,a:ActorViewState|undefined,width:number):
    {path:Point[];contact:Point[]}|undefined{
  const act=a?.action,tx=z.targetX,ty=z.targetY;
  if(z.team!=='enemy'||z.kind!=='tell-charge'||z.owner!=='trench/mob1'||
     a?.uid!==z.owner||a.definitionId!=='icecharger'||a.dead||act?.id!=='icecharger-0'||
     tx===undefined||ty===undefined)return;
  if(act.phase==='recovery')return {path:[],contact:[]};
  const {x,y,depth}=z,dx=tx-x,dy=(ty-y)*yScale,d=Math.hypot(dx,dy);
  if(d<1e-3)return {path:[],contact:[]};
  const nx=-dy/d*depth,ny=dx/d*depth/yScale;
  const path=clipBoltPolygon([
    {x:x-nx,y:y-ny},{x:tx-nx,y:ty-ny},{x:tx+nx,y:ty+ny},{x:x+nx,y:y+ny}
  ],boltGroundClip(width));
  const h=depth/yScale;
  return {path,contact:act.phase==='active'?clipBoltPolygon(path,{
    left:a.x-(act.dir>0?rear:front),right:a.x+(act.dir>0?front:rear),
    top:a.y-h,bottom:a.y+h
  }):[]};
}
