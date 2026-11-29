import type {Vec3} from '../../shared/types';
import {GROUND_DEPTH_SCALE} from './groundGeometry';

/** A section of the shot's current simulation beat, not a future aim ray. */
export interface FlightSlice {from:Vec3; velocity:Vec3; seconds:number}
export function flightPoint(s:FlightSlice,t:number):Vec3{
  return {x:s.from.x+s.velocity.x*t,y:s.from.y+s.velocity.y*t,z:s.from.z+s.velocity.z*t};
}
export function lanceArrowContact(lance:FlightSlice,arrow:FlightSlice,radius:number):number{
  // Only a frontal collision of two approaching missiles; no contact with
  // a bolt that has already passed behind the point of the spear.
  if(lance.seconds<=0||arrow.seconds<=0||lance.velocity.x*arrow.velocity.x>=0||(arrow.from.x-lance.from.x)*lance.velocity.x<0)return Infinity;
  const dx=lance.from.x-arrow.from.x,dy=(lance.from.y-arrow.from.y)*GROUND_DEPTH_SCALE,dz=lance.from.z-arrow.from.z;
  const vx=lance.velocity.x-arrow.velocity.x,vy=(lance.velocity.y-arrow.velocity.y)*GROUND_DEPTH_SCALE,vz=lance.velocity.z-arrow.velocity.z;
  const speed=vx*vx+vy*vy+vz*vz,forward=dx*vx+dy*vy+dz*vz,d2=dx*dx+dy*dy+dz*dz-radius*radius;
  if(d2<=0)return 0;
  if(forward>=0||speed<=0)return Infinity;
  const det=forward*forward-speed*d2;if(det<0)return Infinity;
  const near=(-forward-Math.sqrt(det))/speed;
  return near>=0&&near<=Math.min(lance.seconds,arrow.seconds)?near:Infinity;
}
