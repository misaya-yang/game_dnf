import {bellPeriod, bellScore} from '../../data/bellScore';

/** Times are seconds after the committed cast; all positions are in the ground plane. */
export interface RitualBeat {
  at:number;kind:'circle'|'ring'|'line'|'safe'|'anchor';x:number;y:number;radius:number;depth:number;
  duration:number;damageScale:number;restBefore?:number;text?:string;endX?:number;endY?:number;
}
type Point={x:number;y:number};
const clamp=(n:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,n));
const mark=(at:number,kind:RitualBeat['kind'],p:Point,radius:number,depth:number,duration:number,damageScale:number,text:string):RitualBeat=>({at,kind,...p,radius,depth,duration,damageScale,text});
function lineDistance(p:Point,a:Point,b:Point){
  const dx=b.x-a.x,dy=(b.y-a.y)*1.8,t=clamp(((p.x-a.x)*dx+(p.y-a.y)*1.8*dy)/Math.max(1,dx*dx+dy*dy),0,1);
  return Math.hypot(p.x-a.x-dx*t,(p.y-a.y)*1.8-dy*t);
}
/** The forecast, lock and eventual hit all use this construction. The latch
 * never follows the player; only the ray can aim before the cast locks. */
export function chainRitualRay(origin:Point,target:Point,latch:Point,width:number,dir:-1|1){
  const dy=target.y-origin.y,dx=target.x-origin.x||(!dy?dir:0);
  const edgeX=dx>0?width-38:38,edgeY=dy>0?566:332;
  const span=Math.min(dx?(edgeX-origin.x)/dx:Infinity,dy?(edgeY-origin.y)/dy:Infinity);
  const end={x:origin.x+dx*span,y:origin.y+dy*span};
  return {end,broken:lineDistance(latch,origin,end)<=39};
}
export function ritualTimeline(mechanic:string,origin:Point,target:Point,width:number,dir:-1|1,footsteps:readonly Point[]=[],phase=1):RitualBeat[]{
  const x=(v:number)=>clamp(v,100,width-100),y=(v:number)=>clamp(v,365,525),middle={x:width/2,y:445};
  if(mechanic==='root'){
    const separation=Math.abs(target.x-origin.x),close=separation<155;
    // A fighter already at the Warden's feet must choose between the knot and
    // the raised frontal bark. A distant approach can intercept the nearer knot.
    const knot={x:x(origin.x+dir*clamp(separation*.55,close?126:105,245)),
      y:y(target.y+(target.y>445?-1:1)*(close?66:24))};
    return [mark(0,'anchor',knot,49,39,3.25,0,'击碎寄命根结'),mark(3.3,'circle',origin,218,95,.18,.95,'根脉回涌')];
  }
  if(mechanic==='bells'){
    const phrase=phase>=2?bellScore:bellScore.slice(0,2);
    return phrase.flatMap((beat,i)=>{
      const at=.05+i*bellPeriod;
      switch(beat){
        case 'outer': return [mark(at,'ring',origin,305,89,.28,1,'外钟响，贴身避开钟环')];
        case 'inner': return [mark(at,'circle',origin,149,78,.24,1.03,'内钟响，离开钟心')];
        case 'rest': return [];
        case 'tail': return [{...mark(at,'ring',origin,275,82,.28,.9,'尾钟回响'),restBefore:bellPeriod}];
      }
    });
  }
  if(mechanic==='tide')return [
    mark(.1,'circle',target,95,54,.22,.86,'先离开脚下的潮印'),
    mark(1.48,'safe',target,114,64,.45,0,'回到青色潮眼'),mark(1.48,'circle',middle,width,245,.32,1.16,'退潮验名')
  ];
  if(mechanic==='ranks'){
    const lanes=[380,445,509],nearest=lanes.reduce((best,n,i)=>Math.abs(n-target.y)<Math.abs(lanes[best]-target.y)?i:best,0),beats:RitualBeat[]=[];
    for(let pulse=0;pulse<2;pulse++){
      const safe=(nearest+1+pulse)%3,at=.12+pulse*1.7;
      lanes.forEach((cy,i)=>{
        if(i===safe)beats.push(mark(at,'safe',{x:width/2,y:cy},width,29,.35,0,'白旗缺口'));
        else beats.push({...mark(at,'line',{x:55,y:cy},width,27,.3,1,'亡军行列'),endX:width-55,endY:cy});
      });
    }return beats;
  }
  if(mechanic==='chain'){
    const latch={x:x(origin.x+dir*180),y:origin.y>445?413:477};
    const {end,broken}=chainRitualRay(origin,target,latch,width,dir);
    return [mark(0,'safe',latch,41,30,2.1,0,'冷铆炉扣'),
      {...mark(.94,'line',origin,width,27,.35,broken?0:1.28,broken?'炉扣断裂':'炉光定向，移出射线'),endX:end.x,endY:end.y}];
  }
  if(mechanic==='echoes'){
    const samples=footsteps.length>=3?[footsteps[0],footsteps[Math.floor(footsteps.length/2)],footsteps[footsteps.length-1]]:
      [{x:x(target.x-dir*141),y:y(target.y-43)},target,{x:x(target.x+dir*128),y:y(target.y+47)}];
    return samples.slice().reverse().map((p,i)=>mark(.2+i*.84,'circle',{x:x(p.x),y:y(p.y)},90,49,.26,1.05,'旧脚印逆序 '+(i+1)));
  }
  return [];
}

/** The center hit belongs to the committed slam. These delayed marks flank it and leave a lane to escape. */
export function aftershockTimeline(moveId:string,center:Point,width:number):RitualBeat[]{
  const split=['tidepriest-0','mute_bailiff-0','toll_sawyer-1','unwritten_shadow-1'].includes(moveId);
  if(!split)return [];
  const distance=moveId==='unwritten_shadow-1'?96:78;
  return [-1,1].map((side,i)=>mark(.30+.27*i,'circle',{x:clamp(center.x+side*distance,35,width-35),y:center.y},
    61,36,.18,.63,'余纹将在此落下'));
}
