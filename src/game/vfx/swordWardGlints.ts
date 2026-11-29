import type Phaser from 'phaser';
import type {ActorViewState,ZoneViewState} from '../../shared/types';

/** The optional full orbit is a visual effect. On quiet settings these two
 * scraps of steel retain only the live, personal ward, not a floor radius. */
export function drawSwordWardGlints(g:Phaser.GameObjects.Graphics,z:ZoneViewState,p:ActorViewState,soft:boolean):void{
  if(z.kind!=='ward'||z.team!=='player'||z.element!=='sword'||z.owner!==p.uid||p.classId!=='swordsman'||
      p.dead||!z.active||!(z.life>0&&p.statuses.ward>0&&p.statuses.wardTime>0))return;
  const x=p.x,y=p.y-p.z,opacity=soft?.68:.83;
  // Two staggered swept sides, on the plane behind the actor. Never a
  // circle, a facing marker, a timer animation, or an absorption flash.
  for(const [ax,ay,bx,by] of [[-40,-33,-28,-13],[35,-22,26,-5]]){
    g.lineStyle(3.1,0x313434,opacity*.82).lineBetween(x+ax,y+ay,x+bx,y+by);
    g.lineStyle(1.45,0xd4e1cc,opacity).lineBetween(x+ax,y+ay,x+bx,y+by);
  }
}
