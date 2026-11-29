import type Phaser from 'phaser';
import type {ProjectileViewState,VisualSettings} from '../../shared/types';

type Ink=Phaser.GameObjects.Graphics;
const bead=0xe8b981;
const wick=0xf29d51;

/** The stock fire sprite made a paid Cinder and a normal spark identical.
 * Keep the normal a small bead; the paid default bolt carries a notched flame
 * and pale wick. Both follow only the actual shot's projected tangent and
 * vanish with it. The deliberate depth dart keeps its own authored outline. */
export function drawStarterMageBolt(g:Ink,b:ProjectileViewState,settings:Pick<VisualSettings,'effects'|'reducedFlash'>):boolean{
  if(!b.starterFire||b.manualLane||b.team!=='player'||b.kind!=='bolt'||b.element!=='fire'||b.returning)return false;
  const x=b.x,y=b.y-b.z,r=b.radius;
  if(b.life<=0||r<=0||![x,y,r].every(Number.isFinite))return true;
  if(b.starterFire==='spark'){
    const dot=r*.60;
    g.fillStyle(0x231b1b,.93).fillCircle(x,y,dot);
    g.fillStyle(bead,settings.reducedFlash?.81:.92).fillCircle(x,y,dot*.65);
    return true;
  }
  const angle=Number.isFinite(b.rotation)?b.rotation!:Math.atan2(b.vy,b.vx),c=Math.cos(angle),s=Math.sin(angle);
  const fade=settings.reducedFlash?.80:.95;
  const from=(u:number,v:number)=>[x+r*(u*c-v*s),y+r*(u*s+v*c)] as const;
  const path=(pairs:readonly (readonly [number,number])[])=>{
    g.beginPath().moveTo(...from(...pairs[0]));
    for(let i=1;i<pairs.length;i++)g.lineTo(...from(...pairs[i]));
  };
  // Two curled tips and a dark notch trail the warm chamber; shape alone
  // distinguishes this from a plain spark even without colour or bloom.
  g.lineStyle(1.65,0x33201d,.94).fillStyle(wick,fade*.90);
  path([[1.12,0],[.79,-.37],[.27,-.66],[-.27,-.72],[-.88,-.52],[-1.39,-.69],
    [-1.15,-.30],[-.64,-.07],[-1.34,.53],[-.77,.44],[-.36,.65],[.30,.56],[.83,.30]]);
  g.closePath().fillPath().strokePath();
  g.fillStyle(0xffdda4,fade*.83);
  path([[-.36,.16],[.13,-.20],[.89,0],[.25,.28]]);g.closePath().fillPath();
  if(settings.effects){
    g.lineStyle(1.15,0xd96636,fade*.66);
    path([[-1.05,-.53],[-.60,-.40],[-.23,-.43],[.25,-.44]]);g.strokePath();
  }
  return true;
}
