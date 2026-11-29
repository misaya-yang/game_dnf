import {feelOf,foeCoverAlpha} from '../feel/impactPresentation';
import {hitFeelRules,type HitFeel} from '../feel/hitFeel';
import Phaser from 'phaser';
import type { ActionView, ActorViewState, CombatEvent, Direction } from '../../shared/types';
import { coversPlayer, type BodySample } from './occlusion';
import { curatedPose,curatedProgressPose,rigSheets,type Point } from './rigSheets';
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
  private fightEdge?:Phaser.GameObjects.Sprite[];
  readonly hand={x:0,y:0,tipX:0,tipY:0};
  private readonly shadow:Phaser.GameObjects.Ellipse;
  private readonly health?:Phaser.GameObjects.Graphics;
  private readonly body:BodySample={atlas:'',frame:0,layout:[],originX:0,originY:0,scale:1,x:0,y:0,dir:1};
  private readonly uid:string;
  private stride=0;
  private previousX:number;
  private previousY:number;
  private foregroundAlpha=1;
  private hit?:{age:number;dir:number;feel:HitFeel};
  private silhouette?:Phaser.GameObjects.Sprite;
  private outline?:Phaser.GameObjects.Sprite[];
  private dashGhosts: {sprite:Phaser.GameObjects.Sprite;age:number}[]=[];
  private dashMotion?:{id:string;elapsed:number;lastX:number;lastY:number;emitted:number};
  obscuresHero=false;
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
    for(const e of events??[]){
      if(e.type!=='hit'||e.targetId!==a.uid||e.data?.secondary===true)continue;
      const feel=feelOf(e);if(feel)this.hit={age:0,dir:e.dir??1,feel};
    }
    const impact=this.hit,impactAge=impact?.age??Infinity;
    const contact=!!impact&&impactAge<2/60;
    if(impact)impact.age+=Math.max(0,dt);
    if(impact&&impact.age>.14)this.hit=undefined;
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
        const v3=(a.dead||a.pose==='knockdown')&&a.poseTime>=.28?
          curatedProgressPose('hero_sword','knockdown',(a.poseTime-.28)/.18,a.z>0):
          a.pose==='hurt'?curatedProgressPose('hero_sword',a.statuses.heavyRecoil>0?'hurt_high':'hurt_low',a.poseTime/.24,a.z>0):
          a.action?.id==='sword_charge'?curatedProgressPose('hero_sword','sword_charge',a.action.elapsed/1.10,a.z>0):
          a.action&&a.stagger<=0?curatedPose('hero_sword',a.action,a.z>0):undefined;
        const selected=v3&&this.scene.textures.exists(v3.sheet.key)?v3:undefined;
        m=handoff??landing??painted(town?.pose??selected??sampleSword(a,this.stride,hookProgress,this.linkedSwordLead),SWORD_HEIGHT);
        if(selected&&!town&&!handoff&&!landing)this.clip='v3_'+selected.sheet.id;
        const fit=presentationAge<=0?skyBreakAirBody(source,m):undefined;
        if(fit){m=fit.model;pitch=fit.pitch;bladeLock=fit.lock;}
      }
    }else{
      this.clip=foeClip(a,nativeFoe(a)??monsterId(a));
      const v3=a.visualId!=='rootwarden'||a.dead?undefined:
        a.statuses.bossTransition>0?curatedProgressPose('rootwarden','phase_roar',1-a.statuses.bossTransition/1.5):
        a.statuses.bossCollapse>0?curatedProgressPose('rootwarden','break',a.poseTime/.45):
        a.pose==='hurt'?curatedProgressPose('rootwarden','hurt',a.poseTime/.28):
        a.action&&a.stagger<=0?curatedPose('rootwarden',a.action):undefined;
      const original=foePresentationModel(a,this.clip,this.stride);
      if(v3&&this.scene.textures.exists(v3.sheet.key)){
        this.clip='v3_'+v3.sheet.id;m=painted(v3,original.layout[4]*original.scale);
      }else m=original;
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
    this.obscuresHero=false;
    if(a.team==='player')playerBodies.set(this.scene,this.body);
    else if(player&&!player.dead&&!a.dead){
      const hero=playerBodies.get(this.scene),covered=!!hero&&a.y>=player.y&&coversPlayer(hero,this.body);
      const goal=foeCoverAlpha(covered,a);
      this.obscuresHero=covered&&goal===1;
      if(goal===1)this.foregroundAlpha=1;
      else this.foregroundAlpha+=(goal-this.foregroundAlpha)*(1-Math.exp(-Math.max(0,dt)/.043));
      if(Math.abs(this.foregroundAlpha-goal)<.004)this.foregroundAlpha=goal;
    }else this.foregroundAlpha=1;
    this.sprite.setAlpha(a.dead?Math.max(a.tier==='grunt'?0:.12,1-a.poseTime*(a.tier==='grunt'?1.38:.76)):this.foregroundAlpha);
    const weak=this.scene.registry.get('ash:reducedFlash')===true;
    let sx=1,sy=1,turn=0,jiggle=0;
    if(!a.dead&&a.team==='player'&&a.classId==='swordsman'&&a.action&&/^ground_[1-6]$/.test(a.action.id)){
      if(a.action.phase==='startup')turn=-.105*a.action.dir;
      if(a.action.phase==='active'){sx=1.06;sy=.94;turn=.052*a.action.dir;}
      if(a.action.phase==='recovery'){
        const t=clamp((a.action.elapsed-a.action.startup-a.action.active)/.12);
        turn=-.047*(1-t)*a.action.dir;
      }
    }
    if(!a.dead&&a.action?.graphPose&&!this.clip.startsWith('v3_')){
    const view=a.action,shape=view.graphPose??'';
    const hold=view.phase==='startup'?Math.min(1,(view.elapsed/view.startup)*1.8):view.phase==='active'?-1:.20;
    const bias:Record<string,[number,number]>={sweep:[-.08,1],return:[.13,.97],lift:[.22,.98],overhead:[-.28,1.04],
      lunge:[.13,.87],brace:[-.13,.82],'root-cast':[-.02,1.03],snare:[.20,.95],crown:[-.015,1.07]};
    const [offset,height]=bias[shape]??[0,1];
    turn=offset*hold*view.dir;sy=1+(height-1)*Math.abs(hold);sx=1+(1-sy)*.48;
  }else if(a.statuses.bossTransition>0){
    const wave=Math.sin(a.poseTime*13)*.015;
    sx=1+wave;sy=1-wave+.035;
  }
  if(impact&&!a.dead){
      const amount=impact.feel.targetShakePx*(a.boss?hitFeelRules.bossTargetShakeScale:1);
      jiggle=amount*impact.dir*Math.cos(impactAge*155)*Math.max(0,1-impactAge/.085);
      if(contact&&a.team==='enemy'&&!a.elite&&!a.boss&&a.pose==='hurt'){
        sx=.92;sy=1.06;turn=impact.dir*(impactAge===0?.15:.108);
      }
    }
    this.sprite.setPosition(x+jiggle,y).setScale(k*sx,k*sy);
    const visualTurn=rotation+turn;
    if(this.spriteRotation!==visualTurn){this.sprite.setRotation(visualTurn);this.spriteRotation=visualTurn;}
    const shouldFlash=!!impact&&impactAge<impact.feel.flashFrames/60&&impact.feel.flashMode==='target'&&!a.dead;
    if(shouldFlash&&!weak)this.sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    else if(!impact&&!a.dead&&a.hitFlash>0&&!events)this.sprite.setTint(0xf9dec6).setTintMode(Phaser.TintModes.FILL);
    else this.sprite.clearTint();
    this.whiteOutline(shouldFlash&&weak);
    const armour=a.team==='enemy'&&a.tier==='elite'&&!a.boss&&a.stagger<=0&&!(a.statuses.breakGuard>0)
      &&(a.action?.phase==='startup'||a.action?.phase==='active');
    const fighting=this.scene.registry.get('ash:inCombat')===true;
    this.combatOutline(!a.dead&&fighting,armour);
    this.sampleGhosts(a,dt);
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
  private matchSprite(copy:Phaser.GameObjects.Sprite,dx=0,dy=0){
    const s=this.sprite;
    copy.setTexture(s.texture.key,s.frame.name).setOrigin(s.originX,s.originY).setFlipX(s.flipX)
      .setScale(s.scaleX,s.scaleY).setRotation(s.rotation).setPosition(s.x+dx,s.y+dy);
  }
  private sampleGhosts(a:ActorViewState,dt:number){
    if(a.team!=='player'||a.classId!=='swordsman')return;
    const allowed=this.scene.registry.get('ash:combatEffects')!==false;
    for(const item of this.dashGhosts){
      item.age+=dt;item.sprite.setVisible(allowed&&item.age<.16);
      if(item.age<.16)item.sprite.setAlpha(.33*(1-item.age/.16));
    }
    const move=a.action;
    if(!allowed||a.dead||!move||!['dodge','ashen_step','sword_lunge'].includes(move.id)){this.dashMotion=undefined;return;}
    let trace=this.dashMotion;
    if(!trace||trace.id!==move.id||move.elapsed<trace.elapsed)
      trace=this.dashMotion={id:move.id,elapsed:move.elapsed,lastX:a.x,lastY:a.y,emitted:0};
    trace.elapsed=move.elapsed;
    if(trace.emitted>=3||Math.hypot(a.x-trace.lastX,a.y-trace.lastY)<9)return;
    trace.lastX=a.x;trace.lastY=a.y;trace.emitted++;
    let slot=this.dashGhosts.find(v=>v.age>=.16);
    if(!slot){
      if(this.dashGhosts.length>=3)slot=this.dashGhosts.reduce((p,q)=>p.age>q.age?p:q);
      else{
        slot={sprite:this.scene.add.sprite(0,0,this.sprite.texture.key,this.sprite.frame.name)
          .setTint(0x85c4c0).setTintMode(Phaser.TintModes.FILL).setName('impact:afterimage'),age:0};
        this.dashGhosts.push(slot);
      }
    }
    slot.age=0;this.matchSprite(slot.sprite);
    slot.sprite.setDepth(this.sprite.depth-.3).setVisible(true).setAlpha(.33);
  }
  private combatOutline(visible:boolean,gold:boolean){
    if(visible&&!this.fightEdge)this.fightEdge=Array.from({length:4},()=>this.scene.add.sprite(0,0,this.sprite.texture.key,this.sprite.frame.name)
      .setTintMode(Phaser.TintModes.FILL).setName('actor:combat-edge'));
    for(const [i,edge] of (this.fightEdge??[]).entries()){
      edge.setVisible(visible);
      if(!visible)continue;
      const d=gold?2:1,offs=[[d,0],[-d,0],[0,d],[0,-d]][i];
      this.matchSprite(edge,offs[0],offs[1]);
      edge.setTint(gold?0x98723a:0x201b20).setAlpha(gold?.84:.74*this.sprite.alpha).setDepth(this.sprite.depth-.13);
    }
  }
  private whiteOutline(visible:boolean){
    if(visible&&!this.outline){
      this.outline=Array.from({length:4},()=>this.scene.add.sprite(0,0,this.sprite.texture.key,this.sprite.frame.name)
        .setTint(0xffffff).setTintMode(Phaser.TintModes.FILL).setAlpha(hitFeelRules.reducedFlashOpacity));
    }
    this.outline?.forEach((s,i)=>{
      s.setVisible(visible);
      if(visible){const d=[[2,0],[-2,0],[0,2],[0,-2]][i];this.matchSprite(s,d[0],d[1]);s.setDepth(this.sprite.depth-.15);}
    });
  }
  revealHero(visible:boolean){
    if(visible&&!this.silhouette){
      this.silhouette=this.scene.add.sprite(0,0,this.sprite.texture.key,this.sprite.frame.name)
        .setTint(0xe6e9fa).setTintMode(Phaser.TintModes.FILL).setAlpha(.24).setDepth(1710);
    }
    this.silhouette?.setVisible(visible);
    if(visible&&this.silhouette)this.matchSprite(this.silhouette);
  }
  /** Interactables are created before actors: tied depth already draws the actor in front. */
  obscuredByDesk(image:Phaser.GameObjects.Image):boolean{
    return image.depth>this.sprite.depth&&imageCoversBody(image,this.body,.38);
  }
  get currentClip():string{return this.clip;}
  destroy():void{
    if(playerBodies.get(this.scene)===this.body)playerBodies.delete(this.scene);
    poses.get(this.scene)?.delete(this.uid);
    this.sprite.destroy();this.shadow.destroy();this.health?.destroy();this.silhouette?.destroy();for(const s of this.outline??[])s.destroy();for(const s of this.fightEdge??[])s.destroy();for(const item of this.dashGhosts)item.sprite.destroy();
  }
}
