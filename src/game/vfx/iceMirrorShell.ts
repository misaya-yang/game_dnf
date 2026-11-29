import type Phaser from 'phaser';
import type {ActorViewState,CombatEvent,VisualSettings,ZoneViewState} from '../../shared/types';

type Ink=Phaser.GameObjects.Graphics;
type Local=readonly (readonly [number,number])[];
const clamp=(u:number)=>Math.max(0,Math.min(1,u));

export function isIceMirrorShell(z:ZoneViewState,p:ActorViewState|undefined):boolean{
  return z.kind==='ward'&&p?.classId==='mage'&&z.team==='player'&&z.owner===p.uid&&z.element==='frost';
}
export function iceMirrorAbsorbTime(e:CombatEvent,p:ActorViewState|undefined):number|undefined{
  if(p?.classId==='mage'&&e.actorId===p.uid&&e.type==='action'&&e.moveId==='ward'&&
     e.phase==='ward-absorb'&&e.kind==='ward'&&!!e.targetId&&(e.amount??0)>0&&Number.isFinite(e.time))return e.time;
  return undefined;
}

/** A small back-plane of two beveled wings. The chest and hands are not
 * tinted, and the two-sided shell doesn't imply a directional parry. */
export function drawIceMirrorShell(g:Ink,z:ZoneViewState,p:ActorViewState,time:number,
  caughtAt:number|undefined,settings:Pick<VisualSettings,'effects'|'reducedFlash'>):void{
  if(!isIceMirrorShell(z,p)||p.dead||!z.active||z.life<=0||!(p.statuses.ward>0&&p.statuses.wardTime>0))return;
  const x=p.x,y=p.y-p.z-66;
  const alpha=(.66+.18*clamp((z.duration-z.life)/.12))*(settings.reducedFlash?.81:1);
  const dt=caughtAt===undefined?Infinity:time-caughtAt;
  const pulse=dt>=0&&dt<.16?(1-dt/.16)**1.3*(settings.reducedFlash?.69:.90):0;
  for(const side of [-1,1]){
    const path=(points:Local,closed=false)=>{
      g.beginPath().moveTo(x+side*points[0][0],y+points[0][1]);
      for(let i=1;i<points.length;i++)g.lineTo(x+side*points[i][0],y+points[i][1]);
      if(closed)g.closePath();
    };
    g.fillStyle(0x72bfcf,alpha*.16).lineStyle(3.0,0x223945,alpha*.85);
    path([[12,-42],[32,-49],[46,-32],[48,3],[39,29],[16,39]],true);g.fillPath();
    path([[12,-42],[32,-49],[46,-32],[48,3],[39,29],[16,39]]);g.strokePath();
    g.lineStyle(1.45,0xb1e5e9,alpha*.94);
    path([[16,-41],[32,-46],[43,-31],[45,3],[37,27],[18,36]]);g.strokePath();
    g.lineStyle(1.05,0x7ab8c8,alpha*.65);
    path([[32,-46],[35,-23],[43,-13],[45,3]]);g.strokePath();
    if(settings.effects){
      g.lineStyle(1.0,0x79b9c1,alpha*.50);
      path([[39,29],[28,21],[27,31],[16,39]]);g.strokePath();
    }
    // A true full absorption ripples the glass. No claimed direction or
    // ability to block a second hit before the real state says so.
    if(pulse){
      g.lineStyle(1.5,0xe1fcf2,pulse);
      path([[45,-20],[38,-10],[44,-4],[34,5],[29,17]]);g.strokePath();
    }
  }
}
