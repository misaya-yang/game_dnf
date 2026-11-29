import Phaser from 'phaser';
import type { ActionView, ActorViewState, CombatEvent, Direction } from '../../shared/types';
import { coversPlayer, type BodySample } from './occlusion';
import { rigSheets, type Point } from './rigSheets';
import { painted, type FrameModel } from './frameModel';
import {isSwordTrimPage,resolveDisplayFrame} from './swordTrim';
import {bindSwordTrimRaster} from './swordTrimRaster';
import { foeClip, foePresentationModel, monsterId, nativeFoe } from './foeRig';
import { flowsIntoSwordLead, sampleSword, swordClip, SWORD_HEIGHT } from './weaponGeometry';
import {SwordAshStepSettlement} from './ashStepSettlement';
import {SwordCinderCommitment} from './cinderCommitment';
import {skyBreakAirBody} from './skyBreakBody';
import {SwordSkyBreakLandingLink} from './skyBreakLandingLink';
import { frostStepLanding, IceMirrorBody, mageClip, MAGE_HEIGHT, samplePaintedMage, sparkChainLinked, type FrostStepLanding } from './mageRig';
import { sampleTownSword } from './townSword';

const clamp = (v:number, min=0, max=1) => Math.max(min,Math.min(max,v));
export function heroClip(a: ActorViewState): string {return a.classId === 'mage' ? mageClip(a) : swordClip(a);}
type XY={x:number;y:number};
export interface ActorGeometry{
  /** Logical rig identity, not a claim about the GPU texture. */
  texture:string;frame:number;gpuTexture:string;gpuFrame:string;gpuSourceIndex:number;clip:string;footX:number;footY:number;originX:number;originY:number;scale:number;dir:Direction;
  hand:XY;tip:XY;emit:XY;source:{hand:Point;tip:Point;emit:Point};
}
const playerBodies=new WeakMap<Phaser.Scene,BodySample>();
/** Foreground interactables use their real painted alpha, not their full rectangle. */
export function foregroundImageCoversPlayer(scene:Phaser.Scene,image:Phaser.GameObjects.Image,player:ActorViewState):boolean{
  const hero=playerBodies.get(scene);
  return !!hero&&!player.dead&&image.y>=player.y&&imageCoversBody(image,hero);
}
function imageCoversBody(image:Phaser.GameObjects.Image,body:BodySample,minShare=0):boolean{
  if(!image.frame||image.scaleX<=0)return false;
  const frame=image.frame,w=frame.realWidth,h=frame.realHeight;
  return coversPlayer(body,{atlas:image.texture.key,frame:0,layout:[w,h],originX:image.originX*w,originY:image.originY*h,
    scale:image.scaleX,x:image.x,y:image.y,dir:image.flipX?-1:1,textureFrame:frame},minShare);
}
const poses=new WeakMap<Phaser.Scene,Map<string,ActorGeometry>>();
export const actorGeometry=(scene:Phaser.Scene,id:string|undefined):Readonly<ActorGeometry>|undefined=>id?poses.get(scene)?.get(id):undefined;
export const actorHand=(scene:Phaser.Scene,id:string|undefined)=>{
  const p=actorGeometry(scene,id);
  return p&&{x:p.hand.x,y:p.hand.y,tipX:p.tip.x,tipY:p.tip.y};
};

// After a terminal event the simulation stays frozen while the drawn fall and last recovery finish.
function terminalPose(source:ActorViewState,age:number):ActorViewState{
  if(age<=0)return source;
  if(source.dead)return {...source,action:null,poseTime:source.poseTime+age};
  const act=source.action;
  if(!act)return {...source,poseTime:source.poseTime+age};
  const elapsed=act.elapsed+age;
  if(elapsed>=act.duration)return {...source,action:null,pose:'idle',poseTime:elapsed-act.duration};
  const phase=elapsed<act.startup?'startup':elapsed<act.startup+act.active?'active':'recovery';
  return {...source,poseTime:source.poseTime+age,action:{...act,elapsed,phase,progress:elapsed/act.duration}};
}

/** A scene owns one visible body per actor. The fixed simulation selects the texture and frame directly. */
export class ActorView{
  readonly sprite:Phaser.GameObjects.Sprite;
  readonly hand={x:0,y:0,tipX:0,tipY:0};
  private readonly shadow:Phaser.GameObjects.Ellipse;
  private readonly health?:Phaser.GameObjects.Graphics;
  private readonly body:BodySample={atlas:'',frame:0,layout:[],originX:0,originY:0,scale:1,x:0,y:0,dir:1};
  private readonly uid:string;
  private stride=0;
  private previousX:number;
  private previousY:number;
  private foregroundAlpha=1;
  private clip='';
  private mageLanding?:FrostStepLanding;
  private mageSparkLinked=false;
  private readonly iceMirrorBody=new IceMirrorBody();
  private swordAction:ActionView|null=null;
  private linkedSwordLead=false;
  private readonly swordSettlement=new SwordAshStepSettlement();
  private readonly cinderCommitment=new SwordCinderCommitment();
  private readonly skyLandingLink=new SwordSkyBreakLandingLink();
  private spriteRotation=0;

  constructor(private readonly scene:Phaser.Scene,state:ActorViewState){
    this.uid=state.uid;this.previousX=state.x;this.previousY=state.y;
    const role=state.team==='player'?(state.classId==='mage'?'mage':'hero_sword'):nativeFoe(state);
    const key=role?rigSheets[role].idle.key:'motion:'+monsterId(state);
    const frame=resolveDisplayFrame(scene,key,0);
    this.sprite=scene.add.sprite(state.x,state.y-state.z,frame.key,frame.frame).setName('actor:'+state.uid);
    this.shadow=scene.add.ellipse(state.x,state.y,49,12,0x080d12,.44).setName('shadow:'+state.uid);
    if(state.team==='enemy'&&!state.boss)this.health=scene.add.graphics();
    if(!poses.has(scene))poses.set(scene,new Map());
    this.sync(state,0);
  }
  sync(source:ActorViewState,dt:number,player?:ActorViewState,presentationAge=0,hookProgress?:number,events?:readonly CombatEvent[]):void {
    const a=terminalPose(source,presentationAge);
    const x=a.x,y=a.y-a.z,depth=1000+a.y;
    const step=Math.hypot(x-this.previousX,(a.y-this.previousY)*1.5);
    if(dt>0&&step<=180)this.stride+=step/(a.boss?110:a.team==='player'?102:86);
    this.previousX=x;this.previousY=a.y;
    let m:FrameModel,bladeLock:FrameModel|undefined,pitch=0;
    if(a.team==='player'){
      // This is the actual live town scene, never the battle, practice or
      // preview. No body shift is inferred from pressing into a room edge.
      const town=this.scene.sys?.settings?.key==='Town'?sampleTownSword(a,this.stride,step>.10&&step<=180):undefined;
      this.clip=town?.clip??heroClip(a);
      const sword=a.classId==='swordsman'&&!a.dead?a.action:null,before=this.swordAction;
      if(!sword||before?.id!==sword.id||sword.elapsed<before.elapsed-1e-6)
        this.linkedSwordLead=a.z<=.5&&flowsIntoSwordLead(before,sword);
      this.swordAction=sword;
      if(a.classId==='mage'){
        if(this.clip!=='frost-step'||a.action?.phase==='startup')this.mageLanding=undefined;
        else if(events?.length)this.mageLanding=frostStepLanding(events,this.uid)??this.mageLanding;
        if(this.clip!=='chain'||a.action?.id!=='spark_chain'||a.action.phase==='startup')this.mageSparkLinked=false;
        else if(events?.length)this.mageSparkLinked=sparkChainLinked(events,this.uid)??this.mageSparkLinked;
        m=painted(samplePaintedMage(a,this.clip,this.stride,this.mageLanding,this.mageSparkLinked,
          this.iceMirrorBody.sample(a,events)),MAGE_HEIGHT);
      }else{
        const landing=presentationAge<=0?this.skyLandingLink.sample(source,events):undefined;
        const handoff=presentationAge<=0?(this.swordSettlement.sample(source)??this.cinderCommitment.sample(source)):undefined;
        m=handoff??landing??painted(town?.pose??sampleSword(a,this.stride,hookProgress,this.linkedSwordLead),SWORD_HEIGHT);
        const fit=presentationAge<=0?skyBreakAirBody(source,m):undefined;
        if(fit){m=fit.model;pitch=fit.pitch;bladeLock=fit.lock;}
      }
    }else{
      this.clip=foeClip(a,nativeFoe(a)??monsterId(a));
      m=foePresentationModel(a,this.clip,this.stride);
    }
    const dir=a.action?.dir??a.dir,mirror=dir*m.facing<0,sign=mirror?-1:1;
    const [w,h]=m.layout,[ax,ay]=m.origin,k=m.scale;
    const display=resolveDisplayFrame(this.scene,m.key,m.frame);
    if(this.sprite.texture.key!==display.key)this.sprite.setTexture(display.key,display.frame);
    else if(String(this.sprite.frame.name)!==String(display.frame))this.sprite.setFrame(display.frame);
    if(a.team==='player'&&a.classId==='swordsman')bindSwordTrimRaster(this.sprite,isSwordTrimPage(display.key));
    this.sprite.setOrigin(mirror?1-ax/w:ax/w,ay/h).setScale(k).setFlipX(mirror).setPosition(x,y).setDepth(depth);
    const rotation=pitch?pitch*sign:0;
    if(rotation!==this.spriteRotation){
      this.sprite.setRotation(rotation);
      this.spriteRotation=rotation;
    }
    const cs=rotation?Math.cos(rotation):1,sn=rotation?Math.sin(rotation):0;
    const map=(p:Point):XY=>{
      const lx=sign*(p[0]-ax)*k,ly=(p[1]-ay)*k;
      return rotation?{x:x+lx*cs-ly*sn,y:y+lx*sn+ly*cs}:{x:x+lx,y:y+ly};
    };
    // The fitted pixels project to these exact two authored sockets. Keep
    // their original evaluation order for active effects/collision readers.
    const steel=(p:Point):XY=>({x:x+sign*(p[0]-bladeLock!.origin[0])*bladeLock!.scale,
      y:y+(p[1]-bladeLock!.origin[1])*bladeLock!.scale});
    const hand=bladeLock?steel(bladeLock.hand):map(m.hand),tip=bladeLock?steel(bladeLock.tip):map(m.tip),emit=map(m.emit);
    this.hand.x=hand.x;this.hand.y=hand.y;this.hand.tipX=tip.x;this.hand.tipY=tip.y;
    poses.get(this.scene)!.set(this.uid,{texture:m.key,frame:m.frame,gpuTexture:this.sprite.texture.key,
      gpuFrame:String(this.sprite.frame.name),gpuSourceIndex:this.sprite.frame.sourceIndex,clip:this.clip,
      footX:x,footY:y,originX:ax,originY:ay,scale:k,dir,...(rotation?{rotation}:{}),hand,tip,emit,source:{hand:m.hand,tip:m.tip,emit:m.emit}});
    Object.assign(this.body,{atlas:m.key,frame:m.frame,layout:m.layout,originX:ax,originY:ay,scale:k,x,y,dir:sign,textureFrame:this.sprite.frame});
    if(a.team==='player')playerBodies.set(this.scene,this.body);
    else if(player&&!player.dead&&!a.dead){
      const hero=playerBodies.get(this.scene),covered=!!hero&&a.y>=player.y&&coversPlayer(hero,this.body);
      // Large enemies stay readable when the player crosses in front of their telegraph.
      const occludingOpacity=.47;
      const goal=covered?occludingOpacity:1;
      this.foregroundAlpha+=(goal-this.foregroundAlpha)*(1-Math.exp(-Math.max(0,dt)/(covered?.043:.065)));
      if(Math.abs(this.foregroundAlpha-goal)<.004)this.foregroundAlpha=goal;
    }else this.foregroundAlpha=1;
    this.sprite.setAlpha(a.dead?Math.max(.12,1-a.poseTime*.76):this.foregroundAlpha);
    const weak=this.scene.registry.get('ash:reducedFlash')===true;
    if(!a.dead&&a.hitFlash>0)
      this.sprite.setTint(weak?0xe2cfc2:0xf9dec6).setTintMode(weak?Phaser.TintModes.MULTIPLY:Phaser.TintModes.FILL);
    else this.sprite.clearTint();
    this.shadow.setPosition(x,a.y+2).setDepth(depth-.8).setScale((a.boss?2.3:1)*clamp(1-a.z/470,.30,1),a.boss?1.7:1).setAlpha(a.dead?.16:.43);
    if(this.health){
      const bar=this.health.clear().setDepth(depth+.2);
      if(!a.dead&&(a.hp<a.maxHp||a.elite)){
        const width=a.elite?52:35,by=y-m.layout[4]*k-4;
        bar.fillStyle(0x130f13,.88).fillRoundedRect(x-width/2,by,width,4,2);
        bar.fillStyle(a.elite?0xe3b669:0xc77766,.96).fillRect(x-width/2+1,by+1,(width-2)*clamp(a.hp/a.maxHp),2);
      }
    }
  }
  /** Interactables are created before actors: tied depth already draws the actor in front. */
  obscuredByDesk(image:Phaser.GameObjects.Image):boolean{
    return image.depth>this.sprite.depth&&imageCoversBody(image,this.body,.38);
  }
  get currentClip():string{return this.clip;}
  destroy():void{
    if(playerBodies.get(this.scene)===this.body)playerBodies.delete(this.scene);
    poses.get(this.scene)?.delete(this.uid);
    this.sprite.destroy();this.shadow.destroy();this.health?.destroy();
  }
}
