import type Phaser from 'phaser';
import type {ActorViewState,CombatEvent,VisualSettings} from '../../shared/types';
import {drawCinderPrimer,drawStarterSwordSignature,starterSwordSignatureLife} from './starterSwordSignatures';
import {SkyLiftTail} from './skyLiftTail';

type SwordSocket={x:number;y:number;tipX:number;tipY:number};
const recognized=new Set(['cinder_slash','sky_break','ashen_step','reed_wave']);
export function starterSwordRelease(e:CombatEvent):boolean{
 if(e.actorId!=='player'||!e.moveId||!recognized.has(e.moveId))return false;
 if(e.moveId==='reed_wave')return e.type==='projectile'&&e.phase==='release';
 if(e.type!=='action')return false;
 return e.phase==='strike'||e.moveId==='sky_break'&&e.phase==='chase'||e.moveId==='ashen_step'&&e.phase==='volley';
}
export class StarterSwordPass{
 private readonly active:Array<{e:CombatEvent; socket?:SwordSocket;earnedRelay:boolean}>=[];
 private cinderLead?:{time:number;socket?:SwordSocket};
 private readonly lift=new SkyLiftTail();
 consume(events:readonly CombatEvent[],hand:()=>SwordSocket|undefined):void{
  for(const e of events){
   const cinder=e.actorId==='player'&&e.type==='action'&&e.moveId==='cinder_slash';
   if(cinder&&e.phase==='confirm'&&Number.isFinite(e.time)){
    const s=hand();this.cinderLead={time:e.time,socket:s?{...s}:undefined};continue;
   }
   if(this.lift.receipt(e))continue;
   if(starterSwordRelease(e)){
    const s=hand(),lead=cinder&&this.cinderLead;
    const earnedRelay=!!lead&&e.time>=lead.time&&e.time-lead.time<.24;
    if(this.active.length>=8)this.active.shift();
    this.active.push({e,socket:s?{...s}:undefined,earnedRelay});
   }
   // An interrupted or replaced cast must not donate the real confirmation
   // to a later plain Q, even if its scheduled strike never occurred.
   if(cinder)this.cinderLead=undefined;
  }
  if(this.cinderLead) {
   const s=hand();this.cinderLead.socket=s?{...s}:undefined;
  }
 }
 draw(ink:Phaser.GameObjects.Graphics,ground:Phaser.GameObjects.Graphics,time:number,settings:VisualSettings,player?:ActorViewState):void{
  // Skill identity survives simplified effects. The reduced pass does not
  // revive particles, screen streaks or the generic contact bloom.
  const reduced=settings.reducedFlash||!settings.effects;
  const lead=this.cinderLead;
  if(lead){
   const age=time-lead.time;
   if(age>.23)this.cinderLead=undefined;
   else if(lead.socket&&age>=0)drawCinderPrimer(ink,lead.socket,age,reduced);
  }
  for(let i=this.active.length-1;i>=0;i--){
   const {e,socket,earnedRelay}=this.active[i],age=time-e.time;
   if(age>starterSwordSignatureLife(e)){this.active.splice(i,1);continue;}
   if(age>=-1e-6)drawStarterSwordSignature(ink,ground,e,Math.max(0,age),reduced,socket,earnedRelay);
  }
  const tail=this.lift.sample(player,time);
  if(tail){
   const alpha=tail.alpha*(reduced?.78:1);
   for(const [i,path] of [tail.near,tail.far].entries()){
    const stroke=(width:number,color:number,a:number)=>{
     ink.lineStyle(width,color,a).beginPath().moveTo(path[0].x,path[0].y);
     for(let k=1;k<path.length;k++)ink.lineTo(path[k].x,path[k].y);
     ink.strokePath();
    };
    stroke(3.7,0x285255,alpha*.81);
    stroke(i?1.25:1.85,i?0x81d1cb:0xc9f9e8,alpha);
   }
  }
 }
 clear():void{this.active.length=0;this.cinderLead=undefined;this.lift.clear();}
}
