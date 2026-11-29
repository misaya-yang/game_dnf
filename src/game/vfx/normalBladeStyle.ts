import type {CombatEvent} from '../../shared/types';

export type InkPoint={x:number;y:number};
export type BladeInkSample=InkPoint&{hx:number;hy:number};
const normal={
 ground_1:{kind:'nick',tail:3,band:.095,stem:.16,width:1.35,life:.085,ray:10,count:2,edge:0xf0e2ce,shell:0xd2c2b2},
 ground_2:{kind:'reverse',tail:4,band:.13,stem:.20,width:1.55,life:.102,ray:10,count:3,edge:0xe2f1f4,shell:0xa0bac8},
 ground_3:{kind:'thrust',tail:4,band:.075,stem:.44,width:1.40,life:.102,ray:15,count:2,edge:0xeaf8fd,shell:0xacd1e0},
 ground_4:{kind:'rise',tail:5,band:.16,stem:.28,width:1.80,life:.125,ray:16,count:3,edge:0xf0efe1,shell:0xd6ccad},
 ground_5:{kind:'wheel',tail:5,band:.20,stem:.25,width:1.80,life:.111,ray:13,count:3,edge:0xe6dace,shell:0xbfad9e},
 ground_6:{kind:'heel',tail:5,band:.27,stem:.38,width:2.35,life:.151,ray:20,count:5,edge:0xffe4bf,shell:0xd1a67f},
} as const;
type NormalMove=keyof typeof normal;
type Style=(typeof normal)[NormalMove];
export const normalBladeStyle=(id:string|undefined):Style|undefined=>
 id&&Object.hasOwn(normal,id)?normal[id as NormalMove]:undefined;

export function normalBladeStrip(id:string,samples:readonly BladeInkSample[]){
 const q=normalBladeStyle(id);if(!q||!samples.length)return undefined;
 const raw=samples.slice(-q.tail),fresh=raw.at(-1)!;
 const edge=raw.map(({x,y})=>({x,y}));
 const inward=raw.map((p,i)=>{
  const w=q.band*Math.sin(Math.PI*(i+.54)/(raw.length+.10));
  return {x:p.x+(p.hx-p.x)*w,y:p.y+(p.hy-p.y)*w};
 }).reverse();
 // A stationary stab says "point", not a drawn horizontal attack lane.
 // All segment endpoints stay on the current blade.
 const mark=[{x:fresh.x+(fresh.hx-fresh.x)*q.stem,y:fresh.y+(fresh.hy-fresh.y)*q.stem},
  {x:fresh.x,y:fresh.y}];
 return {strip:edge.length>1?[...edge,...inward]:[],edge,mark,style:q};
}

export type SteelContact={x:number;y:number;ax:number;ay:number;start:number;style:Style;launch:boolean};
export function cleanNormalContact(e:CombatEvent,blade?:{x:number;y:number;tipX:number;tipY:number}):SteelContact|undefined{
 const style=normalBladeStyle(e.moveId);
 if(!style||e.actorId!=='player'||e.type!=='hit'||!e.targetId||e.data?.blocked!==false||e.data.secondary||
  e.data.earnedBreak===true||e.data.impact==='break'||e.data.impact==='slam'||!((e.amount??0)>0)||
  !Number.isFinite(e.x)||!Number.isFinite(e.y)||!Number.isFinite(e.z))return undefined;
 const dx=blade?blade.tipX-blade.x:e.dir??1,dy=blade?blade.tipY-blade.y:0,n=Math.hypot(dx,dy)||1;
 return {x:e.x!,y:e.y!-e.z!,ax:dx/n,ay:dy/n,start:e.time,style,launch:e.data.impact==='launch'};
}
export function contactRays(mark:SteelContact,time:number):{alpha:number;rays:InkPoint[][]}|undefined{
 const {style:s,x,y,ax,ay}=mark,u=(time-mark.start)/s.life;
 if(u<-.0001||u>=1)return undefined;
 const t=Math.max(0,u),scale=.42+.58*Math.sqrt(t),alpha=.77*(1-t)**.78;
 const bias=mark.launch?-.57:0;
 return {alpha,rays:Array.from({length:s.count},(_,i)=>{
  const side=(i-(s.count-1)/2)*(.28+(s.kind==='wheel'?.15:0)),span=s.ray*scale*(1-.17*Math.abs(side));
  const a={x,y},b={x:x+(ax-ay*side)*span,y:y+(ay+ax*side+bias)*span};
  return [a,b];
 })};
}
