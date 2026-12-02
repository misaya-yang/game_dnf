import {groundChain} from '../combat/motions';
import {ImpactCamera,feelOf,impactScreenFlash} from '../feel/impactPresentation';
import {BELL_SCYTHE_ID,bellScytheBeat} from '../ai/bellChain';
import Phaser from 'phaser';
import type { ActorViewState, BladeContactSweep, CombatEvent, CombatSnapshot, ProjectileViewState, VisualSettings, ZoneViewState } from '../../shared/types';
import {herlKnot} from './herlKnot';
import {herlPulseReceipt,herlRupturedRoots,isHerlKnotMark,isHerlRitualGround,type HerlPulse} from './herlRitualGround';
import {drawIceMirrorShell,iceMirrorAbsorbTime,isIceMirrorShell} from './iceMirrorShell';
import {drawSwordWardGlints} from './swordWardGlints';
import {drawReturningWaveInk,isLiveReturningWave} from './returningWaveInk';
import {firstGuardCatchEdge,firstGuardReceipt,type FirstGuardReceipt} from './firstGuardCatch';
import {drawLiveStarterWave} from './starterSwordSignatures';
import {StarterSwordPass} from './starterSwordPass';
import {DepthDashTail,starterSwordContact,starterSwordContactStrokes,type StarterSwordContact} from './starterSwordContact';
import {StarterMageSignatures} from './starterMageSignatures';
import {drawStarterMageBolt} from './starterMageProjectiles';
import {drawStarterRimeNeedle} from './starterRimeNeedle';
import {enemyGroundCue,enemyBodyTell} from './enemyTellPresentation';
import {frostCampGrip} from './frostCampGrip';
import {cleanNormalContact,contactRays,normalBladeStrip,type SteelContact} from './normalBladeStyle';
import {mirrorCrossEdges,mirrorCrossInk,quietFrostEdges,quietFrostReceipt,type MirrorCrossInk,type QuietFrostStep} from './quietFrostStep';
import {cinderSettleDust,footworkStrokes,frostSolePrint,SwordBrakePrint,type GroundPrint} from './skillFootwork';
import { actorGeometry,actorHand } from '../animation/ActorView';
import {cinderArrowInView,cinderBowBash,cinderBowPrep,needsCinderBowBash,needsCinderBowPrep,occludedKilnArrow} from './cinderBowPrep';
import { bladeForMove } from '../animation/blades';
import {awaitingBellTail,currentBellDanger,isBellDanger} from './bellWarning';
import {expandingNovaWarningAxes,GROUND_DEPTH_SCALE,slamWarningAxes} from '../combat/groundGeometry';
import {boltGroundClip,boltGroundPolygon,clipBoltCenter,clipBoltPolygon} from './boltWarning';
import {trenchIceCharge} from './iceChargeWarning';
import {isRinglessEcho,ringlessEchoArc,ringlessEchoInk} from './ringlessEchoInk';

const tau=Math.PI*2,cap=(n:number,a=0,b=1)=>Math.max(a,Math.min(b,n));
type Pt={x:number;y:number};
type Stamp={image:Phaser.GameObjects.Image;life:number;age:number;x:number;y:number;w:number;h:number;dx:number;dy:number;growth:number;alpha:number;turn:number;angle:number};
type Arc={from:Pt;to:Pt;life:number;age:number;seed:number;color:number};
type TrapBurst=Pt&{radius:number;age:number};
type BladeRead=Pt&{ax:number;ay:number;time:number;dir:number;move:'sword_draw'|'sword_pivot'};
const bladeReadLife=.067;
const trapBurstLife=.18;
const colors:Record<string,number>={physical:0xd1ad7e,sword:0xa2e3c7,fire:0xf3974a,ice:0x9de8fa,frost:0x9de8fa,lightning:0xc2b2fc,arcane:0xc1a1ec};
const colorOf=(value:string|undefined,fallback:string|undefined)=>value&&/^#[a-f\d]{6}$/i.test(value)?parseInt(value.slice(1),16):colors[fallback||'physical']||0xead7a9;
const light=(g:Phaser.GameObjects.Graphics,pts:Pt[],width:number,col:number,alpha:number)=>{
  if(pts.length<2)return;
  g.lineStyle(width,col,alpha).beginPath().moveTo(pts[0].x,pts[0].y);
  for(let i=1;i<pts.length;i++)g.lineTo(pts[i].x,pts[i].y);
  g.strokePath();
};
function polygon(g:Phaser.GameObjects.Graphics,points:Pt[],outline=false):void{
  if(points.length<3)return;
  g.beginPath().moveTo(points[0].x,points[0].y);
  for(let i=1;i<points.length;i++)g.lineTo(points[i].x,points[i].y);
  g.closePath().fillPath();if(outline)g.strokePath();
}
// Ritual collision projects a foot point onto the unscaled segment before
// testing distance with a 1.45-times y axis. Its cap normals therefore come
// from the unscaled line, not from the generic projected bolt strip.
const ritualLineScale=1.45,capSamples=16;
export function ritualLineOutline(start:Pt,end:Pt,radius:number):Pt[]{
  const dx=end.x-start.x,dy=end.y-start.y;
  const normalAngle=Math.atan2(dx*ritualLineScale,-dy);
  const half=(p:Pt,from:number)=>Array.from({length:capSamples+1},(_,i)=>{
    const t=from-Math.PI*i/capSamples;
    return {x:p.x+radius*Math.cos(t),y:p.y+radius*Math.sin(t)/ritualLineScale};
  });
  return [...half(end,normalAngle),...half(start,normalAngle-Math.PI)];
}
const beamFragment=`precision mediump float;
varying vec2 outTexCoord;
uniform float pulse;
uniform float warm;
uniform float ion;
uniform float intensity;
void main(){
  vec2 uv=outTexCoord;float a=abs(uv.y-.5);
  float tapered=sin(3.14159265*clamp(uv.x,0.0,1.0));
  float braid=abs(uv.y-.5-.17*sin(uv.x*36.0-pulse*14.0)*tapered);
  float strand=exp(-braid*65.0)*.52;
  float core=exp(-a*43.0),plume=exp(-a*10.0)*.36;
  vec3 halo=mix(vec3(.40,.26,.86),vec3(.98,.29,.046),warm);
  vec3 filament=mix(vec3(.42,.78,.98),vec3(1.0,.69,.18),warm);
  float fork=ion*.23*exp(-abs(uv.y-.5+.17*sin(uv.x*59.0+pulse*17.0))*61.0)*tapered;
  vec3 col=halo*plume+filament*(strand+fork)+vec3(1.0,.96,.90)*core;
  gl_FragColor=vec4(col*intensity,clamp(plume+strand+fork+core,0.0,.93)*intensity);
}`;

/** Damage is produced by the combat model. Effects consume actual hits, live projectiles
 * and world-space areas, with a dedicated top pass for enemy warnings. */
export class CombatEffects{
  readonly impactCamera=new ImpactCamera();
  private screenImpact?:{age:number;life:number;opacity:number;edge:boolean};
  private impactOverlay?:Phaser.GameObjects.Graphics;
  private damageText:{label:Phaser.GameObjects.Text;x:number;y:number;age:number;dir:number}[]=[];
  private swordStrokes:{x:number;y:number;dir:number;reach:number;shape:string;age:number}[]=[];
  private hitSparks:{x:number;y:number;age:number;size:number;seed:number;color:number;style:string}[]=[];
  private steelContacts?:SteelContact[];
  private starterContacts?:StarterSwordContact[];
  private depthDash=new DepthDashTail();
  private quietStep?:QuietFrostStep;
  private crossInk?:MirrorCrossInk;
  private swordBrake=new SwordBrakePrint();
  private swordSole?:GroundPrint;
  private frostSole?:GroundPrint;
  private starterSword=new StarterSwordPass();
  private starterMage=new StarterMageSignatures();
  private mirrorCaughtAt?:number;
  private herlPulse?:HerlPulse;
  private firstGuard?:FirstGuardReceipt;
  private ground:Phaser.GameObjects.Graphics;
  private ink:Phaser.GameObjects.Graphics;
  private warning:Phaser.GameObjects.Graphics;
  private trail:Phaser.GameObjects.Graphics;
  private emit:Phaser.GameObjects.Particles.ParticleEmitter;
  private beam:Phaser.GameObjects.Shader|undefined;
  private shaderTime=0;private hot=0;private ion=0;
  private quad:Phaser.Renderer.WebGL.RenderNodes.ShaderQuad|undefined;
  private sampleTime:number|undefined;
  private shots=new Map<number,{im:Phaser.GameObjects.Image;history:Pt[]}>();
  private returnBodies=new Map<number,{edge:Phaser.GameObjects.Graphics;grain:Phaser.GameObjects.Image}>();
  private bladeHistory:{move:string;elapsed:number;points:Array<Pt&{hx:number;hy:number}>}|undefined;
  private fields=new Map<number,Phaser.GameObjects.Image[]>();
  private trapBursts:TrapBurst[]=[];
  private iceBreaks?:Array<Pt&{time:number}>;
  private cleanEvade:{x:number;y:number;age:number;dir:number}|undefined;
  private bladeRead:BladeRead|undefined;
  private arrowClash:{x:number;y:number;age:number;dir:number}|undefined;
  private stamps:Stamp[]=[];private arcs:Arc[]=[];private dashContacts:Array<{shape:BladeContactSweep;age:number}>=[];private free:Phaser.GameObjects.Image[]=[];
  private latest:CombatSnapshot|undefined;
  constructor(private scene:Phaser.Scene,private settings:VisualSettings){
    this.ground=scene.add.graphics().setDepth(750);
    this.trail=scene.add.graphics().setDepth(1750);
    this.ink=scene.add.graphics().setDepth(1830);
    this.warning=scene.add.graphics().setDepth(3900);
    this.emit=scene.add.particles(0,0,'spell:ink',{frame:15,lifespan:{min:105,max:260},emitting:false,
      speed:{min:35,max:125},gravityY:120,scale:{start:.047,end:0},alpha:{start:.82,end:0},
      rotate:{min:0,max:360},angle:{min:0,max:360},blendMode:Phaser.BlendModes.ADD,maxParticles:80});
    scene.sys.updateList.remove(this.emit);this.emit.setDepth(1840);
    this.configure(settings);
  }
  private beamShader():Phaser.GameObjects.Shader|undefined{
    if(!this.beam&&this.scene.sys.game.renderer.type===Phaser.WEBGL){
      this.beam=this.scene.add.shader({name:'AshenLocalBeam',fragmentSource:beamFragment,
        setupUniforms:(set:(name:string,value:number)=>void)=>{
          set('pulse',this.shaderTime);set('warm',this.hot);set('ion',this.ion);set('intensity',this.settings.reducedFlash?.67:1);
        }},0,0,200,64).setDepth(1650).setVisible(false).setBlendMode(Phaser.BlendModes.ADD);
      this.quad=this.beam.renderNode;
    }
    return this.beam;
  }
  configure(settings:VisualSettings):void{
    this.settings=settings;this.scene.registry.set('ash:reducedFlash',settings.reducedFlash);
    this.scene.registry.set('ash:combatEffects',settings.effects);
    if(settings.effects){this.trapBursts.length=0;this.bladeRead=undefined;}
    if(!settings.effects){
      // Turning off friendly effects must also remove effects that already exist.
      // Enemy attack tells retain their own drawing pass.
      for(const {edge,grain} of this.returnBodies?.values()??[]){edge.destroy();this.release(grain);}this.returnBodies?.clear();
      for(const s of this.stamps)this.release(s.image);
      for(const images of this.fields.values())for(const im of images)this.release(im);
      this.stamps=[];this.fields.clear();this.arcs=[];this.dashContacts=[];this.bladeHistory=undefined;
      this.emit.killAll();this.beam?.setVisible(false);
    }
  }
  private image(frame:number):Phaser.GameObjects.Image{
    const im=this.free.pop()||this.scene.add.image(0,0,'spell:ink',frame);
    return im.setTexture('spell:ink',frame).setActive(true).setVisible(true).setOrigin(.5)
      .setRotation(0).setFlip(false,false).setTint(0xffffff).setAlpha(1).setBlendMode(Phaser.BlendModes.NORMAL);
  }
  private release(im:Phaser.GameObjects.Image):void{
    if(this.free.length>=90)im.destroy();else{im.setVisible(false).setActive(false);this.free.push(im);}
  }
  private stamp(frame:number,x:number,y:number,w:number,h:number,life:number,depth:number,opt:Partial<Omit<Stamp,'image'>>={}):void{
    if(!this.settings.effects)return;
    if(this.stamps.length>=50)this.release(this.stamps.shift()!.image);
    const image=this.image(frame).setDepth(depth);
    const f={image,x,y,w,h,life,age:0,dx:0,dy:0,growth:.30,alpha:.88,turn:0,angle:0,...opt};
    image.setPosition(x,y).setDisplaySize(w,h).setRotation(f.angle).setAlpha(f.alpha);this.stamps.push(f);
  }
  consume(events:readonly CombatEvent[]):void{
    this.starterSword?.consume(events,()=>actorHand(this.scene,'player'));
    this.starterMage?.consume(events);
    for(const e of events){
      const x=e.x??0,y=e.y??0,z=e.z??0,py=y-z,dir=e.dir??1,h=e.heavy===true,tag=e.element||'physical',col=colorOf(e.color,tag);
      if(e.type==='shake')this.impactCamera?.add(e,this.settings.reducedShake);
      if(e.actorId==='player'&&e.type==='action'&&this.settings.effects){
        const softness=this.settings.reducedFlash?.63:1;
        if(e.kind==='awakening'&&(e.phase==='volley'||e.phase==='finisher')){
          const final=e.phase==='finisher',mage=e.moveId==='falling_sun',r=e.radius??414,beat=Number(e.data?.beat??0);
          if(mage){
            for(let i=0;i<(final?5:4);i++){
              const x0=x+((i+(beat%3)*.18)/4-.49)*r*1.88;
              this.stamp(8,x0,py-113+(i%2)*25,final?193:145,final?309:251,.35,1730,
                {dx:-41+13*i,dy:75,angle:-.42,alpha:softness*.92,growth:.38});
            }
            this.stamp(15,x,py+4,r*1.94,90,.35,1607,{alpha:softness*.62,growth:.16});
          }else{
            this.stamp(2,x,py-64-(beat%2)*40,r*1.93,final?186:107,.28,1771,
              {angle:final?-.14:(beat%2?.052:-.22)*dir,alpha:softness*.9,dx:dir*35,growth:.27});
            if(final)this.stamp(15,x,py-8,r*1.92,92,.38,1700,{alpha:softness*.78,growth:.32});
          }
        }
        if(e.phase==='strike'){
          const add=(i:number,x0:number,y0:number,w:number,h:number,a=0,dx=0,dy=0)=>
            this.stamp(i,x0,y0,w,h,.23,1737,{growth:.20,angle:a,dx,dy,alpha:softness*.81});
          if(e.moveId==='cinder_slash')add(8,x+dir*88,py-63,239,112,-dir*.27,dir*31,-9);
          else if(e.moveId==='sky_break')add(6,x+dir*67,py-99,111,245,dir*.13,dir*5,-37);
          else if(e.moveId==='ashen_step')add(12,x+dir*124,py-51,299,75,0,dir*50,0);
          else if(e.moveId==='reed_wave')add(13,x+dir*104,py-48,224,164,dir*.12,dir*63,0);
        }
      }
      if(e.type==='kill'&&e.kind==='grunt'&&this.settings.effects){
        for(let i=0;i<3;i++)this.stamp(12,x+i*8*dir,py+i*7,15+i*5,9,.20+i*.04,1802,
          {dx:dir*(30+i*21),dy:-18+i*14,angle:.68*i,turn:dir*(3-i),alpha:this.settings.reducedFlash?.55:.72});
      }
      const impact=feelOf(e);
      const flash=impactScreenFlash(e,this.settings.reducedFlash);
      if(flash)this.screenImpact=flash;
      if(this.settings.damageNumbers!==false&&this.damageText&&e.type==='hit'&&e.actorId==='player'&&(e.amount??0)>0){
        if(this.damageText.length>=18)this.damageText.shift()!.label.destroy();
        const broken=e.data?.impact==='break'||e.data?.earnedBreak===true,precise=e.data?.opening===true;
        const label=this.scene.add.text(x,py-25,String(e.amount),{fontFamily:'Ashen, serif',fontSize:broken?'32px':precise?'26px':'22px',
          color:broken?'#ffd879':precise?'#fff2c1':'#f6ede9',stroke:'#211718',strokeThickness:broken?5:3,fontStyle:broken||precise?'bold':'normal'})
          .setName('impact:damage-number').setOrigin(.5,1).setDepth(2150);
        this.damageText.push({label,x,y:py-25,age:0,dir});
      }
      if(this.settings.effects&&this.swordStrokes&&e.actorId==='player'&&e.type==='action'&&e.phase==='strike'){
        const m=groundChain.find(m=>m.id===e.moveId);
        if(m?.blade){
          if(this.swordStrokes.length>=6)this.swordStrokes.shift();
          this.swordStrokes.push({x,y:py,dir,reach:m.reach,shape:m.blade,age:0});
        }
      }
      if(this.settings.effects&&impact&&impact.sparkPx&&e.data?.secondary!==true&&(e.type==='hit'||e.type==='parry')){
        const sparks=this.hitSparks;
        if(sparks){
          if(sparks.length>=18)sparks.shift();
          const shield=impact.sparkStyle==='shield';
          const color=shield?0xa5bdd4:({flesh:0xffa574,bone:0xffe0a2,wood:0xe5b471,metal:0xc4dcf3,spirit:0xb5eaf9} as Record<string,number>)[String(e.data?.material)]??col;
          sparks.push({x,y:py,age:0,size:impact.sparkPx,seed:e.id,color,style:impact.sparkStyle});
        }
      }
      const rupture=herlPulseReceipt(e);if(rupture)this.herlPulse=rupture;
      const mirrorCatch=iceMirrorAbsorbTime(e,this.latest?.player);
      if(mirrorCatch!==undefined){this.mirrorCaughtAt=mirrorCatch;continue;}
      if(e.type==='parry'&&actorHand(this.scene,e.actorId)){
        const catchEdge=firstGuardReceipt(e,actorGeometry(this.scene,e.actorId));
        if(catchEdge){this.firstGuard=catchEdge;continue;}
      }
      if(e.type==='action'&&e.actorId==='player'&&e.phase==='evade'&&(e.moveId==='dodge'||e.moveId==='mage_blink'))
        this.cleanEvade={x,y,age:0,dir};
      if(e.type==='action'&&e.phase==='intercept'&&(e.kind==='bolt-cover'||e.kind==='lance-clash'))
        this.arrowClash={x,y:py,age:0,dir};
      if(e.type==='zone'&&e.phase==='shatter'&&e.kind==='ice-fence'&&e.moveId==='rime_bolt'){
        const ice=this.iceBreaks??=[];
        if(ice.length>=4)ice.shift();
        ice.push({x,y,time:e.time});
      }
      const steel=typeof e.moveId==='string'&&e.moveId.startsWith('ground_')?
        cleanNormalContact(e,actorHand(this.scene,e.actorId)):undefined;
      if(steel){
        const list=this.steelContacts??=[];
        if(list.length>=9)list.shift();
        list.push(steel);
        continue; // Don't bury an ordinary steel contact under the same skill bloom.
      }
      if(this.settings.effects&&e.type==='hit'&&e.bladeSweep){
        if(this.dashContacts.length>=8)this.dashContacts.shift();
        this.dashContacts.push({shape:e.bladeSweep,age:0});
      }
      const starter=starterSwordContact(e);
      if(starter){
        const list=this.starterContacts??=[];
        // Overlapping multihit receipts on one target update the same small
        // local accent; don't build up several identical particle blooms.
        const prior=list.findIndex(m=>m.targetId===starter.targetId);
        if(prior>=0){
          if(list[prior].kind==='break'&&starter.kind!=='break'&&starter.start-list[prior].start<.12)continue;
          list.splice(prior,1);
        }
        if(list.length>=7)list.shift();
        list.push(starter);
        continue;
      }
      const cross=mirrorCrossInk(e);if(cross)this.crossInk=cross;
      const sole=frostSolePrint(e);if(sole)this.frostSole=sole;
      // The matching primary hit owns the narrow interruption glyph, not a
      // second generic ice bloom on top of it.
      if(e.type==='hit'&&e.actorId==='player'&&e.moveId==='rime_step'&&
        events.some(r=>r.phase==='mirror-cross'&&r.moveId===e.moveId&&r.actorId===e.actorId&&r.time===e.time&&r.targetId===e.targetId))continue;
      if(!this.settings.effects){
        const frost=quietFrostReceipt(e);if(frost)this.quietStep=frost;
        // Two different light branches share the same drawn blade frames.
        // Mark the actual steel contact, not the active phase or a blocked tap.
        if(e.type==='hit'&&e.actorId==='player'&&e.data?.blocked===false&&!e.data.secondary&&(e.amount??0)>0
          &&e.x!==undefined&&e.y!==undefined&&e.z!==undefined&&
          (e.moveId==='sword_draw'||e.moveId==='sword_pivot')){
          const hand=actorHand(this.scene,e.actorId);
          const dx=hand?hand.tipX-hand.x:0,dy=hand?hand.tipY-hand.y:0,length=Math.hypot(dx,dy);
          if(length>1)this.bladeRead={x,y:py,ax:dx/length,ay:dy/length,time:e.time,dir:e.dir??(dx<0?-1:1),move:e.moveId};
        }
        // Preserve only the tactical result of this truly triggered trap, not
        // the optional stock burst art. An expired/failed trap emits nothing.
        if(e.type==='zone'&&e.phase==='burst'&&e.kind==='ember-trap'&&e.moveId==='ember_orb'&&e.radius&&e.radius>0){
          if(this.trapBursts.length>=4)this.trapBursts.shift();
          this.trapBursts.push({x,y,radius:e.radius,age:0});
        }
        continue;
      }
      if(e.type==='hit'||e.type==='parry'){
        const impact=e.data?.impact;
        const frost=tag==='ice'||tag==='frost',frame=e.type==='parry'||impact==='guard'?11:impact==='launch'?2:frost?5:tag==='lightning'?6:tag==='fire'?4:15;
        if(impact==='break'||impact==='slam'||e.data?.earnedBreak===true)
          this.stamp(12,x,y-5,impact==='slam'?106:66,25,.18,1250,{growth:.85,alpha:this.settings.reducedFlash?.25:.55});
        this.stamp(frame,x,py,h?68:42,h?56:37,h?.23:.16,1831,{dx:dir*9,dy:-4,alpha:this.settings.reducedFlash?.48:.88,angle:tag==='fire'?-.68:0});
        this.emit.explode(this.settings.reducedFlash?2:h?7:4,x,py);
      }else if(e.type==='projectile'&&e.phase==='arc'){
        // The starter chain already draws precisely these actual endpoints.
        // Use the old renderer as a fallback for older/incomplete events.
        if(this.starterMage&&e.actorId==='player'&&e.moveId==='spark_chain'&&e.targetId&&
          Number.isFinite(e.targetX)&&Number.isFinite(e.targetY)&&Number.isFinite(e.data?.targetZ))continue;
        this.arcs.push({from:{x,y:py},to:{x:e.targetX??x,y:(e.targetY??y)-Number(e.data?.targetZ??((this.latest?.enemies.find(a=>a.uid===e.targetId)?.z??0)+62))},seed:e.id,color:col,age:0,life:.20});
        if(this.arcs.length>14)this.arcs.shift();
      }else if(e.type==='projectile'&&e.phase==='release'){
        // The paid fire and frost starters already ink their real muzzle.
        // Leave the old thumb-sized puff to a light spark and other spells.
        const signedMuzzle=this.starterMage&&e.actorId==='player'&&(e.moveId==='cinder_bolt'||e.moveId==='rime_bolt')&&
          Number.isFinite(e.x)&&Number.isFinite(e.y);
        if(tag!=='sword'&&!signedMuzzle){
          const f=tag==='fire'?4:tag==='frost'||tag==='ice'?9:tag==='lightning'?6:10;
          this.stamp(f,x,py,29,23,.105,1720,{angle:dir===1?0:Math.PI,alpha:.70,growth:-.23});
        }
      }else if(e.type==='projectile'&&e.phase==='return'){
        if(e.actorId==='player'&&e.moveId==='returning_wave'&&e.kind==='wave')continue;
        this.stamp(3,x,py,39,36,.20,1801,{angle:-.32,turn:.28,alpha:.62});
      }else if(e.type==='zone'&&e.phase==='burst'){
        this.stamp(tag==='ice'||tag==='frost'?5:tag==='fire'?8:10,x,py-8,72,68,.27,1700,{growth:.62,dy:-9});
      }else if(e.type==='action'){
        const cx=e.targetX??x,cy=e.targetY??y;
        if(e.actorId==='player'&&e.phase==='ward-absorb'&&e.kind==='ward'&&e.moveId==='ward')
          this.stamp(5,x,py-48,51,49,.14,1831,{growth:.18,alpha:this.settings.reducedFlash?.29:.52});
        else if(e.phase==='formation')this.stamp(1,cx,cy-122,195,156,.50,1030,{growth:.25,dy:-13,alpha:.77});
        else if(e.phase==='volley'&&e.kind!=='dash')this.stamp(2,x,py-67,136,59,.20,1700,{angle:e.id%2?1.0:2.05,dx:dir*18,dy:38,growth:.07});
        else if(e.phase==='finisher'){
          this.stamp(2,x-51*dir,y-102,245,90,.36,1710,{angle:dir===1?1.07:2.07,dx:dir*39,dy:71,growth:.22});
          this.stamp(15,x,y-10,112,54,.31,1050,{growth:1.03});
        }else if(e.phase==='shockwave')this.stamp(12,x,y-8,197,63,.35,1030,{growth:1.1,alpha:.73});
        else if(e.phase==='afterglow')this.stamp(11,x,y-6,124,33,.30,1000,{growth:.22,alpha:.48});
        else if(e.phase==='imprint-pursuit'){
          this.stamp(14,x,y-49,32,58,.17,1150,{growth:-.36,alpha:.46});
          this.stamp(15,cx,cy-3,58,14,.16,1050,{growth:.48,alpha:.48});
        }
        else if(e.phase==='blink'&&e.kind==='frost-step'){
          const alpha=this.settings.reducedFlash?.42:.68,landZ=Number(e.data?.targetZ??0),life=e.duration??.26;
          // Blink is discontinuous. The landing has its own physical heel;
          // only airborne casts keep a suspended endpoint glyph. Never paint
          // three fictional intermediate steps or a duplicated wall heel.
          if(Math.hypot(cx-x,cy-y)>6)
            this.stamp(13,x,py-2,32,10,life*.65,1090,{growth:.36,alpha:alpha*.55});
          if(!sole)this.stamp(13,cx,cy-landZ-2,38,13,life*.72,1090,{growth:.24,alpha});
        }
        else if(e.phase==='blink'){
          this.stamp(14,x,y-61,58,104,.27,1150,{growth:-.26});
          this.stamp(14,cx,cy-61,58,104,.27,1150,{growth:.16});
        }
      }else if(e.type==='zone'&&e.phase==='pulse'){
        const r=e.radius??72,kind=e.kind||'';
        if(kind==='shatter'){
          this.stamp(5,x,y-29,94,86,.25,1670,{growth:.42,dy:-8});
          this.stamp(13,x,y-9,95,37,.25,1260,{growth:.35,alpha:.60});
        }else if(['pillar','meteor','plunge','rupture'].includes(kind)){
          const frame=tag==='fire'?8:tag==='ice'||tag==='frost'?5:tag==='lightning'?6:15;
          this.stamp(frame,x,y-46,cap(r*1.1,67,170),kind==='pillar'?153:117,.35,1600,{dy:-16,growth:.22});
        }else if(kind==='nova')this.stamp(tag==='fire'?8:tag==='ice'||tag==='frost'?5:10,x,y-39,r*.85,87,.29,1600,{growth:.72});
      }else if(e.type==='land')this.stamp(15,x,y-1,49,11,.18,1011,{growth:.60,alpha:.34});
    }
  }
  private drawHook(owner:string,end:Pt,headDir?:{x:number;y:number},alpha=1):void{
    const hand=actorHand(this.scene,owner);
    if(!hand)return;
    const dx=end.x-hand.x,dy=end.y-hand.y,len=Math.hypot(dx,dy);
    if(len<1)return;
    const g=this.ink,ux=dx/len,uy=dy/len,contrast=alpha*(this.settings.reducedFlash?.68:.86);
    // The forged chain is an object, not a bloom: leave the actual line and
    // hook visible on low effects, remove only the extra link highlights.
    g.lineStyle(3,0x372d22,contrast).lineBetween(hand.x,hand.y,end.x,end.y);
    g.lineStyle(1.15,0xe9c298,contrast).lineBetween(hand.x,hand.y,end.x,end.y);
    if(this.settings.effects&&len>28){
      const stride=Math.max(13,len/18);
      g.lineStyle(1.15,0x9f7755,contrast);
      for(let d=8;d<len-7;d+=stride){
        const x=hand.x+ux*d,y=hand.y+uy*d;
        g.lineBetween(x-ux*2+uy*1.8,y-uy*2-ux*1.8,x+ux*2-uy*1.8,y+uy*2+ux*1.8);
      }
    }
    if(headDir){
      const l=Math.hypot(headDir.x,headDir.y)||1,fx=headDir.x/l,fy=headDir.y/l;
      const hook=[{x:end.x-fx*9,y:end.y-fy*9},{x:end.x,y:end.y},
        {x:end.x-fy*5-fx*3,y:end.y+fx*5-fy*3},{x:end.x-fy*6-fx*8,y:end.y+fx*6-fy*8}];
      light(g,hook,3.6,0x413228,contrast);light(g,hook,1.7,0xf0cda2,contrast);
    }
  }
  private drawManualFlight(b:ProjectileViewState,wave:boolean):void{
    const x=b.x,y=b.y-b.z,angle=b.rotation??Math.atan2(b.vy,b.vx),r=b.radius;
    const u=Math.cos(angle),v=Math.sin(angle),g=this.ink;
    const local=([ahead,side]:readonly [number,number])=>({x:x+r*(u*ahead-v*side),y:y+r*(v*ahead+u*side)});
    // A single short blade and a pointed flame are silhouettes, not palette
    // swaps of the straight crescent or the assisted round bolt.
    const edge:readonly (readonly [number,number])[]=wave
      ?[[-.67,-.69],[.13,-.45],[.68,-.08],[.35,.49],[-.55,.69],[-.12,.09]]
      :[[.90,0],[.12,-.32],[-.75,-.19],[-.43,0],[-.75,.19],[.12,.32]];
    const core:readonly (readonly [number,number])[]=wave
      ?[[-.35,-.38],[.08,-.24],[.49,-.08],[.26,.25]]
      :[[-.47,0],[-.03,0],[.62,0]];
    const alpha=this.settings.reducedFlash?.78:.94;
    g.lineStyle(2,wave?0x1a2a32:0x302018,.95);
    g.fillStyle(wave?0x94c9d6:0xe6a359,alpha);
    polygon(g,edge.map(local),true);
    light(g,core.map(local),1.35,wave?0xe2f0e9:0xffe5af,alpha);
  }
  private drawShot(b:ProjectileViewState,live:Set<number>,dt:number):void{
    if(b.committedReturn&&b.team==='player'){
      const a=b.rotation??Math.atan2(b.vy,b.vx),c=Math.cos(a),s=Math.sin(a),g=this.ink;
      const at=(x:number,y:number)=>({x:b.x+x*c-y*s,y:b.y-b.z+x*s+y*c});
      // A dim open blade is only leaving. The filled edge is the actual
      // harmful body now coming back, never a predicted trace.
      const edge=[at(-8,0),at(-2,-3),at(9,0),at(-2,3)];
      if(b.returning){
        g.fillStyle(0xc4eced,this.settings.reducedFlash?.82:.96).lineStyle(1.6,0x2a4750,.94);
        polygon(g,edge,true);light(g,[at(-2,0),at(8,0)],1.25,0xeafff4,.88);
      }else light(g,[...edge,edge[0]],1.2,0x83a8ab,.72);
      return;
    }
    if(b.manualLane&&b.team==='player'&&!b.returning){
      // Keep just the current physical shot, pointed along its projected
      // flight. No forecast, no turn-back trail, no mark left after a hit.
      if(b.kind==='wave'&&b.element==='sword'){this.drawManualFlight(b,true);return;}
      if(b.kind==='bolt'&&b.element==='fire'){this.drawManualFlight(b,false);return;}
    }
    if(b.kind==='hook'&&b.team==='player'){
      const angle=b.rotation??Math.atan2(b.vy,b.vx);
      this.drawHook(b.owner,{x:b.x,y:b.y-b.z},{x:Math.cos(angle),y:Math.sin(angle)});
      return;
    }
    if(b.kind==='lance'&&b.team==='player'){
      // Show the live spear itself even with friendly FX disabled. This
      // is the active collision center and direction, not an aiming guide.
      const a=b.rotation??Math.atan2(b.vy,b.vx),c=Math.cos(a),s=Math.sin(a),g=this.ink;
      const pt=(x:number,y:number)=>({x:b.x+x*c-y*s,y:b.y-b.z+x*s+y*c});
      const shell=this.settings.reducedFlash?.83:1;
      const shaft=[pt(-27,0),pt(-5,0)];
      light(g,shaft,3.6,0x29212a,.94);light(g,shaft,1.6,0xc0a57c,shell);
      g.lineStyle(1.6,0x382b30,.95).fillStyle(0xffde96,shell);
      polygon(g,[pt(-10,-4),pt(8,0),pt(-10,4),pt(-5,0)],true);
      light(g,[pt(-6,0),pt(6,0)],1.05,0xfff0c1,shell);
      return;
    }
    if(this.settings.effects&&isLiveReturningWave(b)){
      live.add(b.id);
      const bodies=this.returnBodies??=new Map();
      let body=bodies.get(b.id);
      if(!body){body={edge:this.scene.add.graphics(),grain:this.image(0)};bodies.set(b.id,body);}
      const d=1000+b.y+.3,r=cap(b.radius,12,18),a=b.rotation??Math.atan2(b.vy,b.vx);
      body.edge.clear().setDepth(d);
      drawReturningWaveInk(body.edge,b,this.settings.reducedFlash);
      // Preserve a little of the existing hand-painted steel grain, but only
      // on the body of this shot, not the old broad rim or any forecast path.
      body.grain.setPosition(b.x,b.y-b.z).setDisplaySize(r*2.12,r*2.78).setRotation(a-.10)
        .setDepth(d+.01).setTint(b.returning?0xc5b8eb:0xd1e8d2).setAlpha(this.settings.reducedFlash?.29:.38);
      return;
    }
    // The returning sword is still steerable with decorative effects off.
    // Mark only the live projectile: no predicted path, tail, or extra flash.
    if(!this.settings.effects&&b.team==='player'&&b.steerableReturn){
      const x=b.x,y=b.y-b.z,p=this.latest?.player;
      const angle=b.returning&&p?Math.atan2(p.y-p.z-68-y,p.x-x):(b.rotation??Math.atan2(b.vy,b.vx));
      const u=Math.cos(angle),v=Math.sin(angle),g=this.ink;
      const chevron=(offset:number,span:number)=>[
        {x:x+u*(offset-4)+v*span,y:y+v*(offset-4)-u*span},
        {x:x+u*(offset+3),y:y+v*(offset+3)},
        {x:x+u*(offset-4)-v*span,y:y+v*(offset-4)+u*span}];
      const alpha=this.settings.reducedFlash?.71:.83,c=b.returning?0xcebcf3:0x8bc8c2;
      const heads=b.returning?[chevron(-5,6),chevron(3,6)]:[chevron(0,8)];
      for(const head of heads){light(g,head,3.5,0x332635,alpha);light(g,head,1.5,c,alpha);}
      return;
    }
    // The live cuts still carry lane/spacing information with decorative
    // effects off. Use a short edge on the projectile itself, not the return
    // cue's steering chevron, a warning line, or the trail of a missed shot.
    if(!this.settings.effects&&b.team==='player'&&b.kind==='wave'&&b.element==='sword'){
      const x=b.x,y=b.y-b.z,angle=b.rotation??Math.atan2(b.vy,b.vx);
      const u=Math.cos(angle),v=Math.sin(angle),r=cap(b.radius,12,20);
      const edge=[[-.38,-1],[.07,-.72],[.31,-.30],[.35,.12],[.17,.56],[-.37,1]].map(([ax,ay])=>({
        x:x+r*(u*ax-v*ay),y:y+r*(v*ax+u*ay),
      }));
      const alpha=this.settings.reducedFlash?.77:.92;
      light(this.ink,edge,4.6,0x1a272c,.90);
      light(this.ink,edge,2.3,0xa4ded5,alpha);
      return;
    }
    if(drawStarterRimeNeedle(this.ink,b,this.settings))return;
    if(drawStarterMageBolt(this.ink,b,this.settings))return;
    // Compatibility locator for an untagged physical fire bolt. No flight
    // history or prediction, and never classify its art by its palette.
    if(!this.settings.effects&&b.team==='player'&&b.kind==='bolt'&&b.element==='fire'){
      const x=b.x,y=b.y-b.z,r=b.radius*.60;
      this.ink.fillStyle(0x231b1b,.93).fillCircle(x,y,r);
      this.ink.fillStyle(0xe8b981,this.settings.reducedFlash?.81:.92).fillCircle(x,y,r*.65);
      return;
    }
    live.add(b.id);
    const enemy=b.team==='enemy',wave=['wave','return'].includes(b.kind),blade=b.kind==='blades',orb=b.kind==='orb';
    const mat=wave?0:blade?2:orb?(b.element==='fire'?4:10):b.element==='ice'||b.element==='frost'?9:b.element==='fire'?4:b.element==='lightning'?6:2;
    let item=this.shots.get(b.id);if(!item){item={im:this.image(mat),history:[]};this.shots.set(b.id,item);}
    const angle=b.rotation??Math.atan2(b.vy,b.vx),size=enemy?45:wave?83:blade?71:orb?57:49,x=b.x,y=b.y-b.z;
    item.im.setPosition(x,y).setDisplaySize(size,wave?size*1.30:blade?size*.53:orb?size:size*.71)
      .setRotation(angle+(mat===4?-.76:wave?-.10:0)).setDepth(1000+b.y+.3).setVisible(enemy||this.settings.effects).setAlpha(1);
    if(enemy)item.im.setTint(0xffb69f);
    const frame=this.latest;
    if(enemy&&b.owner==='kiln/mob1'&&frame&&!frame.training&&
       !frame.zones.some(z=>z.owner===b.owner&&z.kind==='tell-bolt'&&z.active)){
      // After the short bow tell ends the projectile can still be in flight
      // behind a closer silhouette. Keep its tiny moving steel edge, even in
      // low FX, not a line on the floor or a duplicate uncovered arrow.
      const edge=occludedKilnArrow(b,[frame.player,...frame.enemies],id=>actorGeometry(this.scene,id),
        this.scene?.cameras?.main?.worldView);
      if(edge)for(const path of edge){
        light(this.ink,path,2.7,0x422f24,.91);
        light(this.ink,path,1.40,0xf3d29c,this.settings.reducedFlash?.79:.91);
      }
    }
    if(!this.settings.effects)return;
    const point={x,y};if(dt>0&&(!item.history.length||Math.hypot(x-item.history.at(-1)!.x,y-item.history.at(-1)!.y)>5)){
      item.history.push(point);if(item.history.length>7)item.history.shift();
    }
    const col=b.returning?0xbca7fa:colorOf(b.color,b.element);
    for(let i=1;i<item.history.length;i++){
      const p=i/item.history.length;light(this.trail,[item.history[i-1],item.history[i]],(wave?6:3)*p,col,p*.64);
    }
  }
  private motifs(z:ZoneViewState,frames:number[]):Phaser.GameObjects.Image[]{
    let list=this.fields.get(z.id);if(!list){list=frames.map(f=>this.image(f));this.fields.set(z.id,list);}
    return list;
  }
  private cinderBowCue(a:ActorViewState){
    // Only known live archer frames get the physical string/limb cue.
    // No art/scene lookup in fixtures without a drawn actor.
    if(!actorHand(this.scene,a.uid)||!this.latest)return;
    const get=(id:string)=>actorGeometry(this.scene,id);
    const cue=needsCinderBowBash(a)?cinderBowBash:cinderBowPrep;
    return cue(a,get(a.uid),[this.latest.player,...this.latest.enemies],get,
      this.scene?.cameras?.main?.worldView,this.settings.reducedFlash);
  }
  private warningZone(z:ZoneViewState):void{
    const kind=z.kind,owner=this.latest?.enemies?.find(e=>e.uid===z.owner);
    const frame=this.latest,view=this.scene?.cameras?.main?.worldView;
    if(kind==='graph-crack'){
      const u=cap(1-z.delay/.8),g=this.warning;
      for(let i=0;i<7;i++){
        const a=(i+.2)*Math.PI*2/7,part=[.08,.32,.56,.86];
        const pts=part.map((f,n)=>({x:z.x+Math.cos(a)*z.radius*f+Math.sin(a)*(n%2?8:-3),
          y:z.y+Math.sin(a)*z.depth*f+Math.cos(a)*(n%2?-2:3)}));
        light(g,pts,z.active?6:3.6,0x2f1c1b,.75);
        light(g,pts,z.active?3:1.6,z.active?0xffc384:0xc17956,.57+.35*u);
      }
      return;
    }
    if(kind==='graph-crown'&&z.crownGapHeading!==undefined){
      const r=z.radius*z.progress,g=this.warning,gap=z.crownGapHeading;
      for(let i=0;i<48;i++){
        const a=i*Math.PI/24;if(Math.abs(Math.sin(a-gap))<Math.sin(.29))continue;
        const x=z.x+Math.cos(a)*r,y=z.y+Math.sin(a)*r*.61;
        const pts=[{x:x-7,y:y+4},{x:x-4+9*Math.cos(a),y:y-17-(i%3)*4},{x:x+6,y:y+2}];
        g.fillStyle(0x644031,.93).lineStyle(1.4,0xc89056,.86);polygon(g,pts,true);
      }
      return;
    }
    if(kind.startsWith('tell-')){
      const cue=enemyGroundCue(z,owner,this.settings.dangerAssist===true);
      if(cue==='none')return;
      const g=this.warning,x=z.x,y=z.y;
      if(cue==='outline'){
        const c=0xe3ae80;
        g.lineStyle(1.4,c,.63);
        if(kind==='tell-melee'||kind==='tell-combo'||kind==='tell-beam'||kind==='tell-charge'||kind==='tell-bolt'){
          const ex=z.targetX??x+z.dir*z.width,ey=z.targetY??y,w=Math.max(8,z.depth),
            angle=Math.atan2((ey-y)*1.45,ex-x),nx=-Math.sin(angle)*w,ny=Math.cos(angle)*w/1.45;
          const pts=[{x:x+nx,y:y+ny},{x:ex+nx,y:ey+ny},{x:ex-nx,y:ey-ny},{x:x-nx,y:y-ny}];
          light(g,[...pts,pts[0]],1.4,c,.63);
        }else g.strokeEllipse(x,y,z.radius*2,z.depth*2);
        return;
      }
      // Remote impact is read as the material about to break, not a HUD circle.
      const colors=[0x331e1a,0xba7754],r=z.radius,depth=z.depth||r*.62;
      for(let n=0;n<6;n++){
        const angle=(n+.23)*Math.PI/3,at=[.18,.45,.58,.88];
        const vein=at.map((f,i)=>({x:x+Math.cos(angle)*r*f+Math.sin(angle)*(i%2?-8:4),
          y:y+Math.sin(angle)*depth*f+Math.cos(angle)*(i%2?4:-3)}));
        light(g,vein,4,colors[0],.81);light(g,vein,1.25,colors[1],.77);
      }
      return;
    }
    if(isRinglessEcho(z,owner))return;
    if(isHerlKnotMark(z,owner))return;
    if(kind==='tell-combo'&&owner?.action?.id===BELL_SCYTHE_ID&&owner.action.phase==='active'&&
       !bellScytheBeat(owner.action.elapsed-owner.action.startup).live)return;
    if(isHerlRitualGround(z,owner)){
      if(z.life<=0||z.delay>1.65)return;
      const g=this.warning,due=cap(1-z.delay/1.65),soil=frame&&herlRupturedRoots(z,this.herlPulse,frame.time);
      // One simultaneous ground break, not a second advancing danger band.
      // Give it the exact outer ellipse at every warning distance.
      const opacity=soil?(.48+.38*soil.alpha):.62+.28*due;
      g.lineStyle(4.3,0x382720,.88*opacity).strokeEllipse(z.x,z.y,z.radius*2,z.depth*2);
      g.lineStyle(1.9+due*.30,0xe9a175,opacity).strokeEllipse(z.x,z.y,z.radius*2,z.depth*2);
      if(soil){
        const soft=(this.settings.reducedFlash||!this.settings.effects)?.77:1;
        for(const root of soil.roots){
          this.ground.fillStyle(0x3c2720,.88*soil.alpha*soft);
          polygon(this.ground,root.shape);
          light(this.ground,root.vein,1.4,0xc98259,.92*soil.alpha*soft);
        }
      }
      return;
    }
    if(frame&&kind==='tell-bolt'&&owner?.action?.id==='cinderbow-0'&&owner.action.phase==='active'&&
      frame.projectiles.some(b=>b.owner===owner.uid&&cinderArrowInView(b,[frame.player,...frame.enemies],
        id=>actorHand(this.scene,id)?actorGeometry(this.scene,id):undefined,view)))return;
    const ice=frame&&!frame.training?trenchIceCharge(z,owner,frame.width):undefined;
    if(ice){
      const rails=(shape:Pt[],edge:number,opacity:number)=>{
        if(shape.length<3)return;
        const outline=[...shape,shape[0]];
        light(this.warning,outline,3.4,0x243544,opacity);
        light(this.warning,outline,1.35,edge,opacity);
      };
      // Snow needs a dark keyline; a restrained warm contour identifies the
      // part the moving beast can touch now, not a second damage area.
      rails(ice.path,0xc6dce6,ice.contact.length?.56:.80);
      rails(ice.contact,0xf1c995,this.settings.reducedFlash?.75:.90);
      return;
    }
    if(kind==='anchor-life'||(kind.startsWith('ritual-')&&z.delay>1.65))return;
    // The return eye belongs to the next hit, not the still live red splash.
    if(z.ranksCue===1&&this.latest?.zones.some(v=>v.owner===z.owner&&v.ranksCue===0&&v.life>0))return;
    if(z.tideCue&&z.tideCue!=='lead'&&this.latest?.zones.some(v=>v.owner===z.owner&&v.tideCue==='lead'&&v.life>0))return;
    const g=this.warning,x=z.x,y=z.y,calm=z.safe||kind==='ritual-anchor',c=calm?0x7ce2c6:0xf4997c;
    const progress=cap(1-z.delay/Math.max(.20,Math.min(1.65,z.duration)));
    const alpha=z.active?.90:.51+.42*progress;
    g.fillStyle(c,calm?.095:.07).lineStyle(z.active?2.8:2.1,c,alpha);
    const lane=(sx:number,sy:number,ex:number,ey:number,half:number)=>{
      const dx=ex-sx,dy=(ey-sy)*1.45,length=Math.hypot(dx,dy)||1;
      const nx=-dy/length*half,ny=dx/length*half/1.45;
      polygon(g,[{x:sx+nx,y:sy+ny},{x:ex+nx,y:ey+ny},{x:ex-nx,y:ey-ny},{x:sx-nx,y:sy-ny}],true);
    };
    if(kind==='tell-melee'||kind==='tell-combo'||kind==='tell-beam'){
      const beam=kind==='tell-beam',half=Math.max(3,z.depth*(beam?.52:1));
      const left=x-z.dir*(beam?(z.beamRear??14):28),right=x+z.dir*(z.width+(beam?0:17));
      lane(left,y,right,y,half*1.45);
      if(beam&&z.active){light(g,[{x:left,y:y-71},{x:right,y:y-71}],5,c,.53);light(g,[{x:left,y:y-71},{x:right,y:y-71}],1.3,0xffdbc0,.92);}
    }else if(kind==='ritual-line'){
      // The last few steps at the arena wall may still be in the troop's
      // actual endpoint contact. Draw that reach and clip only to walkable ground.
      const footprint=ritualLineOutline({x,y},{x:z.targetX??x+z.dir*z.radius,y:z.targetY??y},z.depth);
      polygon(g,clipBoltPolygon(footprint,boltGroundClip(this.latest?.width??1280)),true);
    }else if(kind==='tell-charge'||kind==='tell-bolt'){
      const bolt=kind==='tell-bolt',sx=x,ex=z.targetX??x+z.dir*z.width,ey=z.targetY??y;
      if(bolt&&z.boltFootprint){
        const leg=z.boltFootprint.floorLeg;
        if(leg===null)return;
        const [start,end]=leg??[{x:sx,y},{x:ex,y:ey}],bounds=boltGroundClip(this.latest?.width??1280);
        const points=clipBoltPolygon(boltGroundPolygon(start,end,z.boltFootprint),bounds);
        g.fillStyle(c,.055).lineStyle(z.active?2.3:1.75,c,alpha*.88);
        polygon(g,points,true);
        light(g,clipBoltCenter(start,end,bounds),1,c,alpha*.56);
      }else{
        lane(sx,y,ex,ey,bolt?10:Math.max(6,z.depth));
        if(bolt)light(g,[{x:sx,y},{x:ex,y:ey}],1,c,alpha*.70);
      }
    }else if(kind==='ritual-safe'){
      const r=Math.max(3,z.radius),h=Math.max(3,z.depth);
      if(z.tideCue==='eye')g.fillEllipse(x,y,r*2,h*2).strokeEllipse(x,y,r*2,h*2);
      else g.fillRect(x-r,y-h,r*2,h*2).strokeRect(x-r,y-h,r*2,h*2);
      g.lineStyle(1.5,0xcbf8da,alpha*.8).lineBetween(x-7,y,x-2,y+3).lineBetween(x-2,y+3,x+8,y-5);
    }else if(kind==='ritual-ring'){
      // The danger uses |hypot(dx/radius,dy/depth)-1|<=.12.
      // Both displayed edges use those exact axis scales; no inflated y radius.
      const r=z.radius,h=z.depth;
      g.lineStyle(2.4,c,alpha).strokeEllipse(x,y,2*r*1.12,2*h*1.12);
      g.lineStyle(1.75,c,alpha*.84).strokeEllipse(x,y,2*r*.88,2*h*.88);
    }else if(kind==='tell-ring'||kind==='ring'){
      // Ordinary hostile waves sweep every foot point through their shared
      // half-band. Preview the last possible contact, then draw the live band.
      // One caster's live wave must not hide a different caster's pending tell.
      if(kind==='tell-ring'&&this.latest?.zones.some(v=>v.owner===z.owner&&v.kind==='ring'))return;
      const {outer,inner}=expandingNovaWarningAxes(z.radius,kind==='ring'?z.progress:undefined);
      g.strokeEllipse(x,y,2*outer.x,2*outer.y);
      if(inner)g.lineStyle(1.5,c,alpha*.8).strokeEllipse(x,y,2*inner.x,2*inner.y);
    }else{
      const ground=kind==='tell-slam'?slamWarningAxes(z.radius):z.groundContactAxes;
      const r=ground?.x??Math.max(9,z.radius),h=ground?.y??Math.max(7,z.depth||r*.60);
      g.fillEllipse(x,y,r*2,h*2).strokeEllipse(x,y,r*2,h*2);
      if(!z.active)g.lineStyle(1.5,c,alpha*.63).strokeEllipse(x,y,r*2*progress,h*2*progress);
    }
  }
  /** A dashed invitation to stand closer, not another warning circle. It
   * belongs only to the presently shown outer note and only while earnable. */
  private drawBellRead(z:ZoneViewState):void{
    const target=z.bellRead;
    if(!target?.eligible||z.kind!=='ritual-ring'||z.delay<=0||z.delay>1.25||z.life<=0)return;
    const {x,y,radius,depth}=target,g=this.warning,color=0x8ccfc5,alpha=this.settings.reducedFlash?.58:.74;
    // For both actual outer notes the advertised portion of the core must
    // be wholly inside the harmless inside edge of the red outer ring.
    if(radius>=.88*z.radius||depth>=.88*z.depth)return;
    for(let i=0;i<10;i++){
      const a=i*tau/10,pts:Pt[]=[];
      for(let j=0;j<=5;j++){const t=a+j*.07;pts.push({x:x+radius*Math.cos(t),y:y+depth*Math.sin(t)});}
      light(g,pts,1.85,color,alpha);
    }
  }
  private drawField(z:ZoneViewState,frame:CombatSnapshot,live:Set<number>):void{
    live.add(z.id);if(z.team==='enemy'){this.warningZone(z);return;}
    const g=this.ground,x=z.x,y=z.y,r=Math.max(9,z.radius),t=frame.time,c=colorOf(z.color,z.element),kind=z.kind;
    if(isIceMirrorShell(z,frame.player)){
      drawIceMirrorShell(g,z,frame.player,t,this.mirrorCaughtAt,this.settings);return;
    }
    if(kind==='ice-fence'){
      // The pale line is the actual fixed crossing wall, even on low
      // effects. The facets grow upwards from it, never across its ends.
      const top=y-z.depth,bottom=y+z.depth,flash=this.settings.reducedFlash?.79:1;
      const alpha=(z.active?.84:.54)*flash;
      g.lineStyle(3.3,0x183c4c,alpha).lineBetween(x,top,x,bottom);
      g.lineStyle(z.active?1.7:1.2,0xc5f1fa,alpha).lineBetween(x,top,x,bottom)
        .lineBetween(x-4,top,x+4,top).lineBetween(x-4,bottom,x+4,bottom);
      const h=z.active?cap((z.duration-z.life)/.20,.4,1):.18;
      for(let n=0;n<5;n++){
        const foot=top+(bottom-top)*(n+.5)/5,side=n%2===0?-1:1,tip=x+side*(6+n%3);
        const base=z.width*.43,height=h*(27+7*(n%3));
        g.fillStyle(0x87cce2,alpha*.52).lineStyle(1.35,0xd6f6fd,alpha*.93);
        polygon(g,[{x:x-base,y:foot},{x:tip,y:foot-height},{x:x+base,y:foot-7*h},{x,y:foot+2}],true);
        if(z.active)light(g,[{x:tip,y:foot-height},{x,y:foot+1}],1,0xe5faff,alpha*.55);
      }
      return;
    }
    // A committed ground trap is tactical information, not optional particles.
    if(kind==='ember-trap'){
      const armed=z.active,oc=this.settings.reducedFlash?.38:.65;
      g.fillStyle(0x8e582d,armed?.22:.11).fillEllipse(x,y,25,11);
      g.lineStyle(1.4,armed?0xffc48e:0xbd895c,oc).strokeEllipse(x,y,31,12);
      g.fillStyle(armed?0xf9bb7d:0x997b66,oc)
        .fillTriangle(x-3,y-1,x+4,y-2,x,y-14);
      if(armed)g.lineStyle(1.2,0xffb98c,oc*.50).strokeEllipse(x,y,z.radius*2,z.depth*2);
      return;
    }
    if(kind==='tether'){
      const end=z.tetherEnd;
      if(end)this.drawHook(z.owner,{x:end.x,y:end.y-end.z},undefined,.62+.35*cap(z.life/.10));
      return;
    }
    if(!this.settings.effects){
      if(kind==='ward')drawSwordWardGlints(g,z,frame.player,this.settings.reducedFlash);
      return;
    }
    const grown=cap((z.duration-z.life)/.16,.10,1),fade=cap(z.life/.20,.18,1),alpha=grown*fade;
    if(kind==='beam'){
      // The combat event freezes the actual release socket. The beam is not
      // re-aimed by a caster who has moved or cancelled into another action.
      const height=z.originZ??72,ex=z.targetX??x+z.dir*z.width,ey=(z.targetY??y)-height,sx=x,sy=y-height;
      const beam=this.beamShader();this.hot=z.element==='fire'?1:0;this.ion=z.element==='lightning'?1:0;
      if(beam){this.shaderTime=t;beam.setVisible(true).setPosition((sx+ex)/2,(sy+ey)/2).setDisplaySize(Math.max(1,Math.hypot(ex-sx,ey-sy)),39).setRotation(Math.atan2(ey-sy,ex-sx));}
      else{light(this.ink,[{x:sx,y:sy},{x:ex,y:ey}],11,c,.39);light(this.ink,[{x:sx,y:sy},{x:ex,y:ey}],3,0xfff0d4,.93);}
      return;
    }
    if(kind==='plunge'){
      const front=r*(.39+.61*z.progress),a=(1-z.progress)*(this.settings.reducedFlash?.52:.85);
      g.lineStyle(4,0x9b6545,a*.55).strokeEllipse(x,y,front*2,front*2/1.65);
      g.lineStyle(1.35,0xffda9d,a).strokeEllipse(x,y,front*2,front*2/1.65);
      // Six short ground fissures, fixed in world coordinates: no screen flash.
      for(let i=0;i<6;i++){
        const angle=(i+.31)*tau/6,dx=Math.cos(angle),dy=Math.sin(angle)/1.65;
        light(g,[{x:x+dx*front*.30,y:y+dy*front*.30},{x:x+dx*front*.54-dy*5,y:y+dy*front*.54+dx*3},
          {x:x+dx*front*.89,y:y+dy*front*.89}],1.3,0xffce9b,a*.72);
      }
      return;
    }
    if(kind==='ice-burst'){
      if(!z.active)return;
      const current=22+(r-22)*z.progress;
      g.lineStyle(4,0x8cd7ec,alpha*.62).strokeEllipse(x,y,2*current,2*current/1.65);
      g.lineStyle(1.3,0xe5fbff,alpha).strokeEllipse(x,y,2*current+7,2*current/1.65+4);
      const shards=this.motifs(z,[9,9,9,9,9,9,9,9]);
      shards.forEach((im,i)=>{const a=i*tau/8,dx=Math.cos(a),dy=Math.sin(a);
        im.setPosition(x+dx*current,y+dy*current/1.65-9).setDisplaySize(39,18)
          .setRotation(Math.atan2(dy/1.65-.19,dx)).setAlpha(alpha*.9).setDepth(1000+y+dy*current/1.65);});
      return;
    }
    if(kind.startsWith('awakening-')||kind==='afterglow'||kind==='chain')return;
    if(kind==='meteor'){
      const prep=cap(1-z.delay/Math.max(z.duration-.14,.10));
      const [im]=this.motifs(z,[z.element==='fire'?4:z.element==='lightning'?6:9]);
      im.setPosition(x-105*z.dir*(1-prep),y-12-237*(1-prep)).setDisplaySize(88,100).setRotation(z.dir>0?.04:1.53).setAlpha(z.active?0:alpha*.96).setDepth(1650);
    }else if(z.element==='sword'&&['field','ward','vortex','blades','storm'].includes(kind)){
      const list=this.motifs(z,Array(kind==='ward'?4:6).fill(2));
      list.forEach((im,i)=>{
        const a=i*tau/list.length+t*(kind==='ward'?2.1:.32),rad=kind==='blades'?r*.70:r*.80;
        const dx=Math.cos(a)*rad*grown,dy=Math.sin(a)*rad*.31,scale=kind==='blades'?57:kind==='field'?78:63;
        im.setPosition(x+dx,y+dy-(kind==='blades'?103:50)).setDisplaySize(scale*grown,scale*.50*grown)
          .setRotation(kind==='ward'?a*.66:kind==='blades'?-.28*z.dir:1.48+Math.cos(a)*.22)
          .setDepth(1000+y+dy).setAlpha(alpha*.92);
      });
    }else if(['field','storm','vortex','ward','pillar','nova'].includes(kind)){
      const mat=kind==='vortex'?7:kind==='ward'?11:z.element==='frost'||z.element==='ice'?13:z.element==='fire'?8:10;
      const [im]=this.motifs(z,[mat]);im.setPosition(x,y-(kind==='ward'?64:kind==='pillar'?38:13))
        .setDisplaySize((kind==='ward'?112:Math.min(245,r*1.7))*grown,(kind==='pillar'?111:kind==='ward'?119:Math.min(134,r*.91))*grown)
        .setAlpha(alpha*(z.active?.78:.40)).setDepth(kind==='pillar'?1300:930).setRotation(kind==='ward'?t*.09:0);
    }
    if(kind!=='blades')g.lineStyle(1.5,c,alpha*.66).strokeEllipse(x,y,2*r*grown,Math.max(8,z.depth*2)*grown);
  }
  private drawTrapBursts(dt:number):void{
    const g=this.ground;
    for(let i=this.trapBursts.length-1;i>=0;i--){
      const b=this.trapBursts[i],u=b.age/trapBurstLife;
      if(u>=1){this.trapBursts.splice(i,1);continue;}
      // The golden broken pulse grows to the actual event radius, never the
      // filled enemy warning geometry. Actor-size contact padding is not a
      // second painted boundary. No area remains after this short afterbeat.
      const reach=b.radius*(.55+.45*cap(u/.55)),fade=(1-u)*(this.settings.reducedFlash?.70:.86);
      const point=(r:number,t:number)=>({x:b.x+Math.cos(t)*r,y:b.y+Math.sin(t)*r/GROUND_DEPTH_SCALE});
      for(let k=0;k<6;k++){
        const a=(k+.42)*tau/6;
        light(g,[point(reach,a-.14),point(reach,a),point(reach,a+.14)],1.7,0xffda9d,fade);
      }
      for(let k=0;k<4;k++){
        const a=(k+.48)*tau/4;
        light(g,[point(5+u*7,a),point(15+u*10,a)],1.6,0xfff0d4,fade*.85);
      }
      b.age+=dt;
    }
  }
  private drawBlade(a:ActorViewState):void{
    const act=a.action,motion=act&&bladeForMove(act.id),hand=actorHand(this.scene,a.uid);
    if(!act||act.id==='heel_break'||act.phase!=='active'||!motion?.blade||!hand){this.bladeHistory=undefined;return;}
    if(!this.bladeHistory||this.bladeHistory.move!==act.id||act.elapsed<this.bladeHistory.elapsed){
      this.bladeHistory={move:act.id,elapsed:-1,points:[]};
    }
    const history=this.bladeHistory;
    if(act.elapsed>history.elapsed+1e-6){
      // These are the actual image sockets from each simulation tick, including
      // root motion. Rebuilding an old curve at today's root makes dashes detach.
      history.points.push({x:hand.tipX,y:hand.tipY,hx:hand.x,hy:hand.y});
      if(history.points.length>5)history.points.shift();history.elapsed=act.elapsed;
    }
    const regular=normalBladeStrip(act.id,history.points);
    if(regular){
      const {style:q,edge,strip,mark}=regular,g=this.ink,soft=this.settings.reducedFlash?.80:1;
      if(strip.length)g.fillStyle(q.shell,.32*soft);
      if(strip.length)polygon(g,strip);
      light(g,edge,q.width,q.edge,.84*soft);
      light(g,mark,Math.max(1,q.width-.35),q.edge,.68*soft);
      return;
    }
    const outer=history.points,inner=outer.map((p,i)=>{
      const k=.12*Math.sin(Math.PI*(i+.5)/(outer.length+.5));
      return {x:p.x+(p.hx-p.x)*k,y:p.y+(p.hy-p.y)*k};
    });
    this.ink.fillStyle(motion.heavy?0xe2aa6c:0xa9d8d9,.24);polygon(this.ink,[...outer,...inner.reverse()]);
    light(this.ink,outer,1.3,0xffecc6,.80);
  }
  sync(frame:CombatSnapshot,dt:number):void{
    const visualDt=Math.min(.10,dt);
    dt=this.sampleTime===undefined?dt:cap(frame.time-this.sampleTime,0,Math.min(.1,dt));
    this.sampleTime=frame.time;this.latest=frame;this.ground.clear();this.ink.clear();this.trail.clear();this.warning.clear();this.beam?.setVisible(false);
    const shotIds=new Set<number>(),fieldIds=new Set<number>();
    for(const b of frame.projectiles){
      this.drawShot(b,shotIds,dt);
      if(b.starterReedWave&&b.life>0)drawLiveStarterWave(this.ink,b,this.settings.reducedFlash||!this.settings.effects);
    }
    for(const [id,item] of this.shots)if(!shotIds.has(id)){this.release(item.im);this.shots.delete(id);}
    if(this.returnBodies)for(const [id,{edge,grain}] of this.returnBodies)if(!shotIds.has(id)){edge.destroy();this.release(grain);this.returnBodies.delete(id);}
    const bell=frame.enemies.find(v=>v.definitionId==='bellsaint'&&!v.dead),note=bell&&currentBellDanger(frame.zones,bell.uid);
    for(const z of frame.zones){
      if(z.safe||awaitingBellTail(z)||bell&&isBellDanger(z,bell.uid)&&z.id!==note)continue;
      this.drawField(z,frame,fieldIds);
      if(note===z.id)this.drawBellRead(z);
    }
    const knot=herlKnot(frame);
    if(knot){
      const {stem,bud,terminal}=knot,g=this.ink;
      const soft=this.settings.reducedFlash;
      light(g,stem,4.1,0x302418,.85);
      light(g,stem,1.7,0xd4a762,soft?.69:.90);
      if(terminal){
        const {x,y}=terminal.point,r=soft?3.5:4.3;
        g.fillStyle(0x452814,.94).fillCircle(x,y,r+1.65);
        g.fillStyle(0xf9c477,.96).fillCircle(x,y,r);
        g.fillStyle(0xfff0bd,.92).fillCircle(x,y,r*.43);
      }
      const peel=[{x:bud.x-7,y:bud.y},{x:bud.x,y:bud.y-7},
        {x:bud.x+7,y:bud.y},{x:bud.x,y:bud.y+7}];
      g.lineStyle(2,0xecc381,soft?.77:.96).fillStyle(0x684326,.83);
      polygon(g,peel,true);
      g.fillStyle(0xffdf9c,.84).fillCircle(bud.x,bud.y,2.2);
    }
    // The last sampled front can still have hit on this exact simulation
    // tick. It is not a new live danger and never suppresses another tell.
    if(frame.terminalEnemyRings)for(const z of frame.terminalEnemyRings)this.warningZone(z);
    for(const {zone:z,role,coincident} of ringlessEchoInk(frame)){
      const g=this.warning;
      if(role==='forecast'){
        // Broken silver-rose edge is the same footprint one beat later. No
        // opaque fill or fake shrinking/expanding gameplay area.
        for(let i=0;i<8;i++){
          const edge=ringlessEchoArc(z,i/8,(i+.55)/8,5);
          light(g,edge,2.8,0x302331,.70);
          light(g,edge,1.4,0xbe929e,.62);
        }
      }else if(role==='next'){
        const due=cap(1-z.delay/.91);
        g.lineStyle(4.15,0x221c29,.88).strokeEllipse(z.x,z.y,z.radius*2,z.depth*2);
        g.lineStyle(1.85+.30*due,0xf4a590,.67+.24*due).strokeEllipse(z.x,z.y,z.radius*2,z.depth*2);
        for(let i=0;i<coincident;i++){
          const i0=.262+i*.035,notch=ringlessEchoArc(z,i0,i0+.023,3,7);
          light(g,notch,3.6,0x302331,.86);
          light(g,notch,1.7,0xd2a5b0,.80);
        }
      }else{
        // The ground contact actually fired; this very short spent edge
        // retires before the next one flashes. No stacked animated filling.
        const a=(1-z.progress/.26)*(this.settings.reducedFlash?.68:.90);
        g.lineStyle(1.7,0xe9baab,a).strokeEllipse(z.x,z.y,z.radius*2,z.depth*2);
      }
    }
    for(const z of frame.zones)if(z.safe)this.drawField(z,frame,fieldIds);
    this.drawTrapBursts(dt);
    const ice=this.iceBreaks;
    if(ice)for(let i=ice.length-1;i>=0;i--){
      const f=ice[i],u=cap((frame.time-f.time)/.16);
      if(u>=1){ice.splice(i,1);continue;}
      const alpha=(1-u)*(this.settings.reducedFlash?.60:.90);
      for(let j=0;j<6;j++){
        const a=(j+.25)*tau/6,x=f.x+Math.cos(a)*(5+31*u),y=f.y-12-10*Math.sin(u*Math.PI)+Math.sin(a)*(4+21*u);
        light(this.ink,[{x,y},{x:x+Math.cos(a)*6,y:y+Math.sin(a)*6}],1.55,0xcdedf6,alpha);
      }
    }
    const read=this.bladeRead;
    if(read){
      const age=frame.time-read.time;
      if(age>=bladeReadLife||frame.player.dead||frame.player.action?.id!==read.move)this.bladeRead=undefined;
      else if(!this.settings.effects&&age>=-1e-7){
        const local=(a:number,b:number)=>({x:read.x+read.ax*a-read.ay*b*read.dir,y:read.y+read.ay*a+read.ax*b*read.dir});
        // Keep the turn braced at the contact. The sliding draw instead
        // runs through the point along the already painted sword edge.
        const edge=read.move==='sword_pivot'?[local(-7,-4),local(0,0),local(-3,6)]
          :[local(-6,0),local(0,0),local(9,0)];
        const alpha=(1-cap(age/bladeReadLife))*(this.settings.reducedFlash?.76:.88);
        light(this.ink,edge,3.4,0x242825,alpha);
        light(this.ink,edge,1.6,0xf6e3b6,alpha);
      }
    }
    // The opening is earned by the precise overlap of evade and enemy contact.
    // A pair of short foot-level cuts reads as confirmation, never as safe ground.
    const clash=this.arrowClash;
    if(clash){
      const u=clash.age/.13;
      if(u>=1)this.arrowClash=undefined;
      else{
        const {x,y,dir}=clash,r=5+8*u,alpha=(1-u)*(this.settings.reducedFlash?.58:.83);
        this.ink.lineStyle(1.9,0xe9b872,alpha).lineBetween(x,y,x-dir*r,y-r*.56);
        this.ink.lineStyle(1.2,0xf7e1a3,alpha).lineBetween(x+dir*2,y+1,x-dir*r*.65,y+r*.52);
        clash.age+=dt;
      }
    }
    const evade=this.cleanEvade;
    if(evade){
      const u=evade.age/.19;
      if(u>=1||frame.player.dead)this.cleanEvade=undefined;
      else{
        const alpha=(1-u)*(this.settings.reducedFlash?.74:.91);
        for(const n of [-1,1]){
          const x=evade.x+evade.dir*(n*(15+u*8)),y=evade.y;
          const points=[{x:x-5*evade.dir,y:y-6},{x:x+5*evade.dir,y},{x:x-5*evade.dir,y:y+6}];
          light(this.ground,points,3.3,0x233c36,alpha*.60);light(this.ground,points,1.85,0x99e3ca,alpha);
        }
        evade.age+=dt;
      }
    }
    for(const [id,items] of this.fields)if(!fieldIds.has(id)){for(const im of items)this.release(im);this.fields.delete(id);}
    const runner=frame.player,run=runner.action;
    const tail=this.depthDash?.sample(run?.id==='ashen_step'&&run.variant==='ash-step-depth'&&run.phase==='active'&&runner.z<=1
      ? {x:runner.x,y:runner.y,time:frame.time,elapsed:run.elapsed}:undefined);
    if(tail)for(const [i,path] of tail.entries()){
      light(this.ground,path,i===0?4.4:3.6,0x392d51,.62);
      light(this.ground,path,i===0?1.65:1.15,0xcfbdf8,(this.settings.reducedFlash||!this.settings.effects)?.65:.88);
    }
    for(const mark of cinderSettleDust(runner,this.settings.reducedFlash||!this.settings.effects))
      light(this.ground,mark.points,mark.width,mark.color,mark.alpha);
    const shoe=this.swordBrake?.sample(runner,frame.time);if(shoe)this.swordSole=shoe;
    if(this.firstGuard){
      const brace=runner.statuses.guardCatch>0&&firstGuardCatchEdge(this.firstGuard,actorGeometry(this.scene,runner.uid),
        frame.time,this.settings.reducedFlash||!this.settings.effects);
      if(!brace)this.firstGuard=undefined;
      else{
        light(this.ink,brace.plate,4.2,0x252822,brace.alpha*.86);
        light(this.ink,brace.plate,2.2,brace.edge,brace.alpha);
        for(const v of brace.fine)light(this.ink,v,1.35,brace.edge,brace.alpha*.75);
      }
    }
    for(const key of ['swordSole','frostSole'] as const){
      const sole=this[key];if(!sole)continue;
      const traces=footworkStrokes(sole,frame.time,this.settings.reducedFlash||!this.settings.effects);
      if(!traces.length&&frame.time>=sole.time)this[key]=undefined;
      else for(const mark of traces)light(this.ground,mark.points,mark.width,mark.color,mark.alpha);
    }
    this.starterSword?.draw(this.ink,this.ground,frame.time,this.settings,runner);
    this.starterMage?.draw(this.ink,frame,this.settings);
    const starter=this.starterContacts;
    if(starter)for(let i=starter.length-1;i>=0;i--){
      const m=starter[i],strokes=starterSwordContactStrokes(m,frame.time,this.settings.reducedFlash||!this.settings.effects);
      if(!strokes.length&&frame.time>=m.start)starter.splice(i,1);
      else for(const v of strokes)light(this.ink,v.points,v.width,v.color,v.opacity);
    }
    if(this.crossInk){
      const cue=mirrorCrossEdges(this.crossInk,frame.time);
      if(!cue&&frame.time>=this.crossInk.time)this.crossInk=undefined;
      else if(cue){
        const a=cue.alpha*((this.settings.reducedFlash||!this.settings.effects)?.77:1);
        for(const edge of cue.edges){
          light(this.ink,edge,3.6,0x245363,a*.80);
          light(this.ink,edge,1.65,0xc2f5f3,a);
        }
      }
    }
    // Keep attached weapon preparations visible over the friendly ink.
    // This does not revive the removed ordinary red floor warning.
    for(const a of frame.enemies){
      if(needsCinderBowPrep(a)||needsCinderBowBash(a)){
        const bow=this.cinderBowCue(a);
        if(bow)for(const path of bow.paths){
          light(this.ink,path,bow.width+1,0x2d2724,bow.alpha*.67);
          light(this.ink,path,bow.width,bow.ink,bow.alpha);
        }
        continue;
      }
      const frost=a.action?.id==='frostdead-1'?frostCampGrip(a,[frame.player,...frame.enemies],id=>actorGeometry(this.scene,id),
        this.scene?.cameras?.main?.worldView,this.settings.reducedFlash):undefined;
      if(frost){
        light(this.ink,frost.points,2.85,0x26353f,frost.alpha*.85);
        light(this.ink,frost.points,1.55,frost.edge,frost.alpha);
      }
      const cue=enemyBodyTell(a,actorHand(this.scene,a.uid),this.settings.reducedFlash,this.scene?.cameras?.main?.worldView);
      if(!cue)continue;
      light(this.ink,cue.points,cue.width+1.8,0x2d2724,cue.alpha*.80);
      light(this.ink,cue.points,cue.width,cue.color,cue.alpha);
    }
    if(this.quietStep){
      const cue=quietFrostEdges(this.quietStep,frame.time);
      if(!cue&&frame.time>=this.quietStep.time)this.quietStep=undefined;
      else if(cue&&!this.settings.effects)
        for(const edge of cue.edges)light(this.ink,edge,1.75,0xa9dbea,cue.alpha*(this.settings.reducedFlash?.84:1));
    }
    const steel=this.steelContacts;
    if(steel)for(let i=steel.length-1;i>=0;i--){
      const m=steel[i],cue=contactRays(m,frame.time);
      if(!cue){if(frame.time>=m.start)steel.splice(i,1);continue;}
      const alpha=cue.alpha*(this.settings.reducedFlash?.84:1)*(this.settings.effects?1:.76);
      for(const ray of cue.rays){
        if(this.settings.effects)light(this.ink,ray,m.style.width+.60,m.style.shell,alpha*.37);
        light(this.ink,ray,Math.max(1,m.style.width-.35),m.style.edge,alpha);
      }
    }
    if(this.settings.effects){
      this.drawBlade(frame.player);
      const project=(p:{x:number;y:number;z:number})=>({x:p.x,y:p.y-p.z});
      for(let i=this.dashContacts.length-1;i>=0;i--){
        const trail=this.dashContacts[i];trail.age+=dt;
        if(trail.age>=.087){this.dashContacts.splice(i,1);continue;}
        const {from,contact,to}=trail.shape,alpha=(1-trail.age/.087)*(this.settings.reducedFlash?.42:.75);
        light(this.ink,[project(from.tip),project(contact.tip),project(to.tip)],1.6,0xe6b98a,alpha*.62);
        const blade=[project(contact.hand),project(contact.tip)];
        if(!this.settings.reducedFlash)light(this.ink,blade,5.0,0xd39159,alpha*.36);
        light(this.ink,blade,2.8,0xffdab6,alpha);
      }
    }
    // A live skill-frost mark is a targeting resource, not a friendly particle.
    // Keep the same enemy-local ink below attack warnings, with no added flash.
    const frostOpacity=!this.settings.effects&&this.settings.reducedFlash?.84:1;
    for(const marked of frame.enemies){
      if(marked.dead||!((marked.statuses.skillFrost||0)>0&&(marked.statuses.slow||0)>0))continue;
      // The quiet diamond fades on its own relay clock, not a newer basic
      // chill that will still be slowing the same enemy after the mark ends.
      const left=this.settings.effects?marked.statuses.slow:(marked.statuses.skillFrostTime??0);
      const x=marked.x,y=marked.y-marked.z-19,a=(.40+.45*cap(left/.4))*frostOpacity;
      this.ink.fillStyle(0x75cce7,a*.42).lineStyle(1.25,0xd4f4ff,a);
      polygon(this.ink,[{x:x-8,y},{x,y:y-8},{x:x+8,y},{x,y:y+5}],true);
      if(marked.statuses.fanWingFrost>0){
        // Fixed frost shoulders, not attack-warning ink: only an actual
        // two-pellet catch keeps these visible, even in quiet effects mode.
        this.ink.lineStyle(1.6,0xddf6ff,a*.94);
        for(const side of [-1,1])
          polygon(this.ink,[{x:x+side*11,y:y-1},{x:x+side*17,y:y-7},{x:x+side*21,y:y-6}],false);
      }
    }
    if(this.settings.effects){
      const p=frame.player,hand=actorHand(this.scene,p.uid);
      if(hand&&p.pose==='charge'){
        const q=cap(p.charge||0),r=(p.classId==='mage'?19:12)-q*5,c=p.classId==='mage'?0xbfa7f6:0xd6bc7b;
        for(let i=0;i<3;i++){
          const a=frame.time*(p.classId==='mage'?5:-4)+i*tau/3;
          this.ink.lineStyle(1.4,c,.42+.43*q).beginPath().arc(hand.x,hand.y,r+i*.8,a,a+.82+q*.68).strokePath();
        }
      }
    }
    for(let i=this.arcs.length-1;i>=0;i--){
      const a=this.arcs[i];a.age+=dt;if(a.age>=a.life){this.arcs.splice(i,1);continue;}
      const dx=a.to.x-a.from.x,dy=a.to.y-a.from.y,len=Math.hypot(dx,dy)||1,pts:Pt[]=[];
      for(let j=0;j<=8;j++){const t=j/8,noise=Math.sin((a.seed+j)*13.37+Math.floor(a.age*23))*Math.sin(t*Math.PI)*13;
        pts.push({x:a.from.x+t*dx-noise*dy/len,y:a.from.y+t*dy+noise*dx/len});}
      const f=1-a.age/a.life;light(this.ink,pts,7,a.color,f*.42);light(this.ink,pts,2.3,0xf5f4ff,f);
    }
    for(let i=this.stamps.length-1;i>=0;i--){
      const s=this.stamps[i];s.age+=dt;const t=cap(s.age/s.life);
      if(t>=1){this.release(s.image);this.stamps.splice(i,1);continue;}
      const k=1+s.growth*t;s.image.setVisible(this.settings.effects).setPosition(s.x+s.dx*t,s.y+s.dy*t)
        .setDisplaySize(s.w*k,s.h*k).setRotation(s.angle+s.turn*t).setAlpha(s.alpha*(1-t*t));
    }
    for(let i=(this.swordStrokes?.length??0)-1;i>=0;i--){
      const s=this.swordStrokes[i],alpha=Math.max(0,1-s.age/(3/60));s.age+=visualDt;
      if(alpha<=0||!this.settings.effects){this.swordStrokes.splice(i,1);continue;}
      const points=Array.from({length:13},(_,j)=>{
        const u=j/12,a=Math.PI*u;
        const dy=s.shape==='thrust'?-66+Math.sin(a)*5:s.shape==='rise'?-28-90*u:
          s.shape==='heavy'?-118+105*u:s.shape==='back'?-55-40*Math.sin(a):
          s.shape==='wheel'?-56-30*Math.sin(a*2):-95+67*u;
        return {x:s.x+s.dir*(u*s.reach),y:s.y+dy};
      });
      light(this.ink,points,13,0xb1e1d4,alpha*.20);
      light(this.ink,points,5,0xe3b66d,alpha*.54);
      light(this.ink,points,1.6,0xfff4dc,alpha*.90);
    }
    for(let i=(this.damageText?.length??0)-1;i>=0;i--){
      const d=this.damageText[i],u=cap(d.age/.54);d.age+=visualDt;
      if(u>=1||this.settings.damageNumbers===false){d.label.destroy();this.damageText.splice(i,1);continue;}
      d.label.setPosition(d.x+d.dir*(9*u),d.y-65*u).setAlpha(1-u*u);
    }
    const overlay=this.impactOverlay;
    overlay?.clear();
    const flash=this.screenImpact;
    if(flash){
      if(flash.age>=flash.life)this.screenImpact=undefined;
      else if(flash.edge||!this.settings.reducedFlash){
        const layer=overlay??(this.impactOverlay=this.scene.add.graphics().setName('impact:screen').setScrollFactor(0).setDepth(4190));
        const a=(1-flash.age/flash.life)*flash.opacity;
        if(flash.edge){
          for(let i=0;i<8;i++)layer.lineStyle(7,0xab302e,a*(1-i/8)*.70).strokeRect(i*7,i*6,1280-i*14,720-i*12);
        }else layer.fillStyle(0xfff4e5,a).fillRect(-90,-70,1460,860);
      }
      flash.age+=visualDt;
    }
    // These short-lived sparks are presentation-only; advancing them here
    // does not age a hazard, attack, afterimage socket, or physical projectile.
    for(let i=(this.hitSparks?.length??0)-1;i>=0;i--){
      const spark=this.hitSparks[i],u=cap(spark.age/.145);
      spark.age+=visualDt;
      if(u>=1||!this.settings.effects){this.hitSparks.splice(i,1);continue;}
      const r=spark.size/2*(.58+u*.42),l=(1-u)**1.7*(this.settings.reducedFlash?.56:1),g=this.ink;
      if(spark.style==='ground-crack'){
        const xs=Array.from({length:7},(_,j)=>({x:spark.x+(j-3)*r/3,y:spark.y+Math.sin(j*5+spark.seed)*r*.09}));
        light(g,xs,3,spark.color,l*.84);
      }
      light(g,[{x:spark.x-r,y:spark.y},{x:spark.x+r,y:spark.y}],2.7,spark.color,l);
      light(g,[{x:spark.x,y:spark.y-r*.57},{x:spark.x,y:spark.y+r*.57}],1.8,0xfff4da,l);
      for(let j=0;j<7;j++){
        const a=j*tau/7+spark.seed*.37,d=r*(.24+.78*u);g.fillStyle(spark.color,l).fillCircle(
          spark.x+Math.cos(a)*d,spark.y+Math.sin(a)*d*.57,Math.max(.7,2.4*(1-u)));
      }
    }
    if(dt>0)this.emit.preUpdate(frame.time*1000,dt*1000);
  }
  destroy():void{
    for(const {edge,grain} of this.returnBodies?.values()??[]){edge.destroy();grain.destroy();}this.returnBodies?.clear();
    this.starterSword?.clear();this.starterMage?.clear();this.depthDash?.clear();this.swordBrake?.clear();this.swordSole=undefined;this.frostSole=undefined;this.steelContacts=undefined;this.starterContacts=undefined;this.mirrorCaughtAt=undefined;this.firstGuard=undefined;this.herlPulse=undefined;this.quietStep=undefined;this.crossInk=undefined;
    for(const item of this.shots.values())item.im.destroy();for(const items of this.fields.values())for(const im of items)im.destroy();
    for(const s of this.stamps)s.image.destroy();for(const im of this.free)im.destroy();
    this.shots.clear();this.fields.clear();this.trapBursts.length=0;this.iceBreaks=undefined;this.cleanEvade=undefined;this.arrowClash=undefined;this.bladeHistory=undefined;this.free=[];this.stamps=[];this.arcs=[];this.latest=undefined;
    if(this.quad){
      // Phaser 4.2 releases the Shader object and keeps this per-quad vertex
      // buffer and VAOs in renderer registries. The compiled program is shared.
      const renderer=this.scene.sys.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
      for(const program of Object.values(this.quad.programManager.programs)){
        const vao=program.vao as Phaser.Renderer.WebGL.Wrappers.WebGLVAOWrapper;
        if(renderer.glVAOWrappers.includes(vao)){Phaser.Utils.Array.Remove(renderer.glVAOWrappers,vao);vao.destroy();}
      }
      const vertex=this.quad.vertexBufferLayout.buffer;
      if(renderer.glBufferWrappers.includes(vertex))renderer.deleteBuffer(vertex);
      this.quad=undefined;
    }
    for(const d of this.damageText??[])d.label.destroy();this.impactOverlay?.destroy();
    this.ground.destroy();this.ink.destroy();this.warning.destroy();this.trail.destroy();this.emit.destroy();this.beam?.destroy();
  }
}
