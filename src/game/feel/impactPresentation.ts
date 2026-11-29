import type {CombatEvent} from '../../shared/types';
import {hitFeel,hitFeelRules,type HitFeelLevel} from './hitFeel';

export function feelOf(event:CombatEvent){
  const value=event.data?.feel;
  return typeof value==='string'&&Object.hasOwn(hitFeel,value)?hitFeel[value as HitFeelLevel]:undefined;
}

export function cameraPush(direction:string,side:number,toward:number,amount:number,reduced:boolean){
  const px=amount*(reduced?hitFeelRules.reducedCameraScale:1);
  if(direction==='up')return {x:0,y:-px};
  if(direction==='down')return {x:0,y:px};
  if(direction==='none')return {x:0,y:0};
  return {x:(direction==='toward-player'?toward:side)*px,y:0};
}

const cap=(v:number)=>Math.min(1,Math.max(0,v));
export class ImpactCamera{
  private impulse?:{x:number;y:number;ms:number;age:number};
  private lens?:{amount:number;rise:number;release:number;thaw:boolean};
  add(e:CombatEvent,reduced:boolean){
    const feel=feelOf(e),amount=e.amount??0;
    const axis=cameraPush(feel?.cameraDirection??'hit',e.dir??1,Number(e.data?.cameraToward??-(e.dir??1)),amount,false);
    const size=Math.hypot(axis.x,axis.y);
    if(size&&(!this.impulse||size>=Math.hypot(this.impulse.x,this.impulse.y)*.72))
      this.impulse={...axis,ms:Math.max(16,1000*(e.duration??.12)),age:0};
    if(!reduced&&feel&&feel.zoom>1&&(!this.lens||feel.zoom>=this.lens.amount)){
      this.lens={amount:feel.zoom,rise:0,release:0,thaw:false};
    }
  }
  step(dt:number,hitstop:number,reduced:boolean){
    let x=0,y=0,zoom=1;
    const imp=this.impulse,lens=this.lens;
    if(imp){
      const u=cap(imp.age/imp.ms), damping=(1+6*u)*Math.exp(-6*u)*(1-u)*(1-u);
      const scale=damping*(reduced?hitFeelRules.reducedCameraScale:1);
      x=imp.x*scale;y=imp.y*scale;imp.age+=dt*1000;
      if(imp.age>=imp.ms)this.impulse=undefined;
    }
    if(reduced)this.lens=undefined;
    else if(lens){
      lens.rise=Math.min(hitFeelRules.zoomInMs,lens.rise+dt*1000);
      if(hitstop<=0&&lens.rise>=hitFeelRules.zoomInMs)lens.thaw=true;
      const u=cap(lens.rise/Math.max(1,hitFeelRules.zoomInMs));
      const v=cap(lens.release/Math.max(1,hitFeelRules.zoomOutMs));
      zoom=1+(lens.amount-1)*(1-(1-u)**2)*(1-v*v*(3-2*v));
      if(lens.thaw)lens.release+=dt*1000;
      if(v>=1)this.lens=undefined;
    }
    return {x,y,zoom};
  }
}

export function foeCoverAlpha(covered:boolean,actor:{boss:boolean;statuses:{foregroundRead?:number};action:{phase:string}|null}){
  return !covered||actor.boss||(actor.statuses.foregroundRead??0)>0||
    actor.action?.phase==='startup'||actor.action?.phase==='active'?1:.47;
}

/** Accessibility is evaluated before creating any fullscreen flash. */
export function impactScreenFlash(e:CombatEvent,reduced:boolean){
  const feel=feelOf(e);
  if(!feel||!(e.type==='hit'||e.type==='parry'||e.type==='shake'&&e.data?.feel==='ultimate'))return;
  const edge=feel.flashMode==='edge-red';
  if(!edge&&(feel.flashMode!=='fullscreen'||reduced))return;
  return {age:0,life:edge?.17:feel.flashFrames/60,
    opacity:edge?.46:Math.min(e.data?.feel==='ultimate'?.69:.35,feel.flashOpacity),edge};
}
