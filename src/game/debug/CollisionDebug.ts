import Phaser from 'phaser';
import type {CombatEvent,CombatSnapshot} from '../../shared/types';
import {body} from '../combat/collision';
import {actorGeometry} from '../animation/ActorView';

/** Read-only overlay. F9 or ?debug=1 enables it; it never changes simulation. */
export class CollisionDebug {
 private ink:Phaser.GameObjects.Graphics;
 private enabled=new URLSearchParams(location.search).get('debug')==='1';
 private hits:Array<{x:number;y:number;until:number}>=[];
 private toggle=()=>{this.enabled=!this.enabled;this.ink.clear().setVisible(this.enabled);};
 constructor(private scene:Phaser.Scene){
  this.ink=scene.add.graphics().setDepth(4900).setVisible(this.enabled).setName('debug:collisions');
  scene.input.keyboard?.on('keydown-F9',this.toggle);
 }
 consume(events:readonly CombatEvent[]):void{
  if(!this.enabled)return;
  for(const event of events)if(event.type==='hit')this.hits.push({x:event.x??0,y:(event.y??0)-(event.z??0),until:event.time+.32});
  if(this.hits.length>32)this.hits.splice(0,this.hits.length-32);
 }
 sync(frame:CombatSnapshot):void{
  const g=this.ink.clear();if(!this.enabled)return;
  for(const actor of [frame.player,...frame.enemies]){
   if(actor.dead)continue;
   const h=body(actor),y=actor.y-actor.z,shape=actorGeometry(this.scene,actor.uid);
   g.lineStyle(1,actor.team==='player'?0x79e6d0:0xf79880,.64).strokeRect(actor.x-h.x,y-h.height,h.x*2,h.height);
   g.lineStyle(1,0xc7b393,.65).strokeEllipse(actor.x,actor.y,h.x*2,h.y*2);
   if(!shape)continue;
   g.lineStyle(1.8,0x88fff0,.96).lineBetween(shape.hand.x,shape.hand.y,shape.tip.x,shape.tip.y);
   g.fillStyle(0x79e6d0,1).fillCircle(shape.hand.x,shape.hand.y,2.5);
   g.fillStyle(0xffde88,1).fillCircle(shape.tip.x,shape.tip.y,2.5);
   g.lineStyle(1.2,0xefb5ff,.9).strokeCircle(shape.emit.x,shape.emit.y,4);
   g.lineStyle(1,0xffffff,.8).lineBetween(shape.footX-5,shape.footY,shape.footX+5,shape.footY);
  }
  for(const shot of frame.projectiles)g.lineStyle(1,0x9cbcff,.75).strokeCircle(shot.x,shot.y-shot.z,shot.radius);
  for(const zone of frame.zones){
   if(zone.team!=='player'||zone.kind!=='beam')continue;
   const z=zone.originZ??72;
   g.lineStyle(1,0xe4b3ff,.95).lineBetween(zone.x,zone.y-z,zone.targetX??zone.x+zone.dir*zone.width,(zone.targetY??zone.y)-z);
  }
  this.hits=this.hits.filter(hit=>hit.until>frame.time);
  for(const hit of this.hits)g.lineStyle(1.5,0xffcf73,.9).strokeCircle(hit.x,hit.y,6).lineBetween(hit.x-8,hit.y,hit.x+8,hit.y);
 }
 destroy():void{this.scene.input.keyboard?.off('keydown-F9',this.toggle);this.ink.destroy();this.hits=[];}
}
