import type Phaser from 'phaser';
import type {CombatEvent,VisualSettings} from '../../shared/types';
import {drawStarterSwordSignature,starterSwordSignatureLife} from './starterSwordSignatures';

type SwordSocket={x:number;y:number;tipX:number;tipY:number};
const recognized=new Set(['cinder_slash','sky_break','ashen_step','reed_wave']);
export function starterSwordRelease(e:CombatEvent):boolean{
 if(e.actorId!=='player'||!e.moveId||!recognized.has(e.moveId))return false;
 if(e.moveId==='reed_wave')return e.type==='projectile'&&e.phase==='release';
 if(e.type!=='action')return false;
 return e.phase==='strike'||e.moveId==='sky_break'&&e.phase==='chase'||e.moveId==='ashen_step'&&e.phase==='volley';
}
export class StarterSwordPass{
 private readonly active:Array<{e:CombatEvent; socket?:SwordSocket}>=[];
 consume(events:readonly CombatEvent[],hand:()=>SwordSocket|undefined):void{
  for(const e of events)if(starterSwordRelease(e)){
   const s=hand();
   if(this.active.length>=8)this.active.shift();
   this.active.push({e,socket:s?{...s}:undefined});
  }
 }
 draw(ink:Phaser.GameObjects.Graphics,ground:Phaser.GameObjects.Graphics,time:number,settings:VisualSettings):void{
  // Skill identity survives simplified effects. The reduced pass does not
  // revive particles, screen streaks or the generic contact bloom.
  const reduced=settings.reducedFlash||!settings.effects;
  for(let i=this.active.length-1;i>=0;i--){
   const {e,socket}=this.active[i],age=time-e.time;
   if(age>starterSwordSignatureLife(e)){this.active.splice(i,1);continue;}
   if(age>=-1e-6)drawStarterSwordSignature(ink,ground,e,Math.max(0,age),reduced,socket);
  }
 }
 clear():void{this.active.length=0;}
}
