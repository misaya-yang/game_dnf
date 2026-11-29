import type Phaser from 'phaser';
import type {ProjectileViewState,VisualSettings} from '../../shared/types';

type Ink=Phaser.GameObjects.Graphics;

/** The needle is a single narrow prism on the actual projectile, not a trail
 * or the footprint of a fence. Its leading point is no farther than the
 * live contact radius, and brightening settings don't move its outline. */
export function drawStarterRimeNeedle(g:Ink,b:ProjectileViewState,settings:Pick<VisualSettings,'effects'|'reducedFlash'>):boolean{
  if(!b.starterRimeNeedle||b.team!=='player'||b.kind!=='bolt'||b.element!=='frost'||b.returning)return false;
  const x=b.x,y=b.y-b.z,r=b.radius;
  if(b.life<=0||r<=0||![x,y,r].every(Number.isFinite))return true;
  const angle=Number.isFinite(b.rotation)?b.rotation!:Math.atan2(b.vy,b.vx),c=Math.cos(angle),s=Math.sin(angle);
  const alpha=settings.reducedFlash?.80:.95;
  const q=(u:number,v:number)=>[x+r*(u*c-v*s),y+r*(u*s+v*c)] as const;
  const path=(pts:readonly (readonly [number,number])[])=>{
    g.beginPath().moveTo(...q(...pts[0]));
    for(let i=1;i<pts.length;i++)g.lineTo(...q(...pts[i]));
  };
  // Refracted seam and opposing planes, not a round tinted firebolt.
  g.fillStyle(0x6999bb,alpha*.85).lineStyle(1.6,0x233646,.94);
  path([[.96,0],[.15,-.36],[-.96,-.27],[-1.43,.02],[-.85,.29],[.23,.24]]);
  g.closePath().fillPath().strokePath();
  g.fillStyle(0xc4ebf6,alpha*.94);
  path([[.93,0],[.17,-.30],[-1.22,.03],[-.04,.08]]);g.closePath().fillPath();
  g.lineStyle(1.15,0xe4f8fb,alpha*.91);
  path([[-1.09,.025],[-.04,.05],[.91,0]]);g.strokePath();
  if(settings.effects){
    g.lineStyle(1.05,0xb8d8f0,alpha*.62);
    path([[-.63,.17],[.17,.21],[.65,.09]]);g.strokePath();
  }
  return true;
}
