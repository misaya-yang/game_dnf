import type Phaser from 'phaser';
import type {ProjectileViewState} from '../../shared/types';

type Edge=readonly (readonly [number,number])[];

const outward:Edge=[[-.90,-1.46],[.12,-1.18],[.63,-.64],[.82,0],[.60,.58],[.18,1.07],[-.74,1.43],[-.31,.66],[-.24,.06],[-.36,-.66]];
const returning:Edge=[[-.72,-1.49],[.23,-1.12],[.79,-.61],[.66,-.26],[.19,0],[.66,.26],[.79,.61],[.23,1.12],[-.72,1.49],[-.32,.69],[-.16,0],[-.32,-.69]];
const outBevel:Edge=[[-.50,-1.28],[.26,-.96],[.61,-.47],[.76,0],[.57,.48],[.22,.91],[-.49,1.25]];
const outFacet:Edge=[[-.63,-1.34],[.23,-1.00],[.63,-.47],[.73,-.06],[.52,.44],[.20,.74],[-.25,1.13],[.05,.53],[.20,.02],[-.02,-.45]];
const inFacets:readonly Edge[]=[[[-.53,-1.31],[.24,-.99],[.63,-.62],[.51,-.34],[.15,-.15],[.19,-.53],[-.04,-.83]],
 [[-.48,1.32],[.19,1.01],[.64,.63],[.53,.36],[.14,.15],[.17,.52],[-.05,.85]]];
const inBevel:readonly Edge[]=[[[-.43,-1.31],[.26,-.98],[.66,-.59],[.49,-.32]],[[.49,.32],[.66,.59],[.26,.98],[-.43,1.31]]];

export function isLiveReturningWave(b:ProjectileViewState):boolean{
  return b.team==='player'&&b.kind==='wave'&&b.element==='sword'&&b.steerableReturn===true&&b.life>0;
}

/** Two silhouettes share one hub and one real projectile. The art changes on
 * the latched return phase, while rotation stays the actual sampled flight,
 * including the final outward displacement on the pivot tick. */
export function drawReturningWaveInk(g:Phaser.GameObjects.Graphics,b:ProjectileViewState,soft:boolean):void{
  const a=b.rotation??Math.atan2(b.vy,b.vx),r=Math.min(18,Math.max(12,b.radius)),u=Math.cos(a),v=Math.sin(a);
  const x=b.x,y=b.y-b.z,back=b.returning,alpha=soft?.82:.92;
  const path=(q:Edge,closed=false)=>{
    g.beginPath();
    q.forEach(([ax,ay],i)=>{const X=x+r*(ax*u-ay*v),Y=y+r*(ax*v+ay*u);
      if(i)g.lineTo(X,Y);else g.moveTo(X,Y);});
    if(closed)g.closePath();
  };
  g.fillStyle(back?0x555570:0x3b6e6a,alpha*.77).lineStyle(2.05,0x25333a,.82);
  path(back?returning:outward,true);g.fillPath();g.strokePath();
  g.fillStyle(back?0x9c96bc:0x77b6a0,alpha*.73);
  for(const facet of back?inFacets:[outFacet]){path(facet,true);g.fillPath();}
  for(const bevel of back?inBevel:[outBevel]){
    g.lineStyle(3.75,back?0xb5a7da:0x8de0b6,alpha*.33);path(bevel);g.strokePath();
    g.lineStyle(1.25,back?0xebdeff:0xdaeee2,alpha);path(bevel);g.strokePath();
  }
}
