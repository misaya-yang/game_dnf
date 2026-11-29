import type {ActorViewState,CombatSnapshot,ZoneViewState} from '../../shared/types';

const ready=.000001,forecastTime=1.65,tau=Math.PI*2;
type Point={x:number;y:number};
type Cue={zone:ZoneViewState;role:'forecast'|'next'|'impact';coincident:number};
export function isRinglessEcho(z:ZoneViewState,a:ActorViewState|undefined):boolean{
  return !!a&&z.kind==='ritual-circle'&&z.team==='enemy'&&z.owner===a.uid&&a.definitionId==='ringless';
}
export function ringlessEchoInk(frame:CombatSnapshot):Cue[]{
  const ink:Cue[]=[];
  for(const a of frame.enemies){
    if(a.definitionId!=='ringless')continue;
    const live=frame.zones.filter(z=>z.life>0&&isRinglessEcho(z,a));
    // A beaten or interrupted caster does not retain future threats. Still
    // allow the exact just-landed echo that knocked him out on this tick.
    const pending=a.action?.id==='ringless-rite'&&!a.dead
      ?live.filter(z=>z.delay>ready&&z.delay<=forecastTime).sort((a,b)=>a.delay-b.delay||a.id-b.id):[];
    const next=pending.shift(),same=(x:ZoneViewState,y:ZoneViewState)=>
      x.radius===y.radius&&x.depth===y.depth&&Math.hypot(x.x-y.x,x.y-y.y)<2.5;
    // A near-coincident future ring's outline cannot be made legible by
    // overpainting another dash; put short queue notches on the existing ring.
    let coincident=0;
    for(const z of pending){
      if(next&&same(next,z))coincident++;
      // Close but distinct circles still receive their actual outline.
      if(!next||z.x!==next.x||z.y!==next.y||z.radius!==next.radius||z.depth!==next.depth)
        ink.push({zone:z,role:'forecast',coincident:0});
    }
    if(next)ink.push({zone:next,role:'next',coincident});
    for(const z of live)if(z.delay<=ready&&z.progress<=.26)
      ink.push({zone:z,role:'impact',coincident:0});
  }
  return ink;
}

export function ringlessEchoArc(z:ZoneViewState,from:number,until:number,steps:number,inset=0):Point[]{
  return Array.from({length:steps+1},(_,i)=>{
    const t=tau*(from+(until-from)*i/steps);
    return {x:z.x+(z.radius-inset)*Math.cos(t),y:z.y+(z.depth-inset)*Math.sin(t)};
  });
}
