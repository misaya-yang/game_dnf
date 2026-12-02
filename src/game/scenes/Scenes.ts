import Phaser from 'phaser';
import {townNameplate} from './townLabels';
import {FirstRoomThreshold} from './firstRoomThreshold';
import {LightChainPractice,lightChainSpawns} from './lightChainPractice';
import {runtime,type Interaction} from '../Runtime';
import {CombatSystem} from '../combat';
import {ActorView,Backdrop,preloadVisuals,preloadCombatActors,releaseActorTextures,releaseRoomPaintings,registerClips} from '../animation';
import {foregroundImageCoversPlayer} from '../animation/ActorView';
import {hookPullProgress} from '../animation/weaponGeometry';
import {revealCaptive,revealStoryForeground,isVestryThreatDesk,isLiveMothAttack} from '../animation/roomPaintings';
import {CombatEffects} from '../vfx/CombatEffects';
import {Soundscape} from '../audio/Soundscape';
import {CollisionDebug} from '../debug/CollisionDebug';
import {content,type RoomDefinition} from '../../data/content';
import type {Campaign} from '../../domain/Campaign';
import type {CombatEvent,CombatSnapshot,EnemySpawn} from '../../shared/types';

const textStyle={fontFamily:'"Noto Sans SC", "Microsoft YaHei", sans-serif',fontSize:'15px',color:'#f0dfb9',stroke:'#111820',strokeThickness:4};
const practiceSpawns=():EnemySpawn[]=>runtime.practiceLightChain?lightChainSpawns():runtime.practiceDrill?[
 {id:'drill-center',definition:{...content.enemies.ashbone,hp:480,moves:[],speed:0},x:421,y:445,pack:0},
 {id:'drill-near',definition:{...content.enemies.ashbone,hp:480,moves:[],speed:0},x:490,y:472,pack:0},
 {id:'drill-far',definition:{...content.enemies.ashbone,hp:480,moves:[],speed:0},x:575,y:433,pack:0}
]:[
 {id:'practice-front',definition:content.enemies.ashbone,x:610,y:446,pack:0},
 {id:'practice-rear',definition:content.enemies.rootguard,x:920,y:457,pack:1},
 {id:'practice-range',definition:content.enemies.cinderbow,x:1180,y:410,pack:1}
];
export class Boot extends Phaser.Scene{
 constructor(){super('Boot');}
 preload(){runtime.attachScene('Boot',key=>this.scene.start(key));runtime.setScreen('loading');this.load.on('progress',(v:number)=>runtime.setLoading(v));this.load.on('loaderror',(file:Phaser.Loader.File)=>runtime.fail('无法读取资源：'+file.src+'。请检查项目资源是否完整。'));preloadVisuals(this);}
 create(){registerClips(this);runtime.setLoading(1);this.scene.start('Title');}
}
export class Title extends Phaser.Scene{
 private back?:Backdrop;
 constructor(){super('Title');}
 create(){releaseActorTextures(this);this.back=new Backdrop(this,'sanctuary',1280);this.add.rectangle(0,0,1280,720,0x08111a,.32).setOrigin(0);runtime.bindCombat(null);runtime.attachScene('Title',key=>this.scene.start(key));runtime.setScreen('title');this.events.once(Phaser.Scenes.Events.SHUTDOWN,()=>this.back?.destroy());}
}
export class WorldMapScene extends Phaser.Scene{
 constructor(){super('WorldMap');}
 create(){releaseActorTextures(this);this.cameras.main.setBackgroundColor('#09111b');runtime.bindCombat(null);runtime.attachScene('WorldMap',key=>this.scene.start(key));runtime.setScreen('map');}
}
export class Results extends Phaser.Scene{
 constructor(){super('Results');}
 create(){releaseActorTextures(this);this.cameras.main.setBackgroundColor('#09111b');runtime.bindCombat(null);runtime.attachScene('Results',key=>this.scene.start(key));runtime.setScreen('results');}
}
interface Mark {interaction:Interaction;image?:Phaser.GameObjects.Image;ring?:Phaser.GameObjects.Ellipse;label:Phaser.GameObjects.Text;foreground?:boolean;glow?:Phaser.GameObjects.Graphics;firstThreshold?:FirstRoomThreshold}
abstract class ExpeditionScene extends Phaser.Scene{
 protected campaign!:Campaign;protected sim!:CombatSystem;protected actors=new Map<string,ActorView>();
 protected back!:Backdrop;protected effects!:CombatEffects;protected audio!:Soundscape;
 protected mode:'town'|'dungeon'|'training';protected room:RoomDefinition|null=null;protected roomKey='';protected runId='';protected townId='';
 protected marks:Mark[]=[];protected accumulator=0;protected sinceSave=0;protected age=0;protected changed=false;protected escort?:Phaser.GameObjects.Image;protected escortLabel?:Phaser.GameObjects.Text;
 private musicSettings='';private settlementAge=0;
 private scrollBase=0;private impactOffset={x:0,y:0,zoom:1};
 private lightTrace?:LightChainPractice;private lightTracePlate?:Phaser.GameObjects.Text;
 private debug!:CollisionDebug;
 private actorClass='';
 constructor(key:string,mode:'town'|'dungeon'|'training'){super(key);this.mode=mode;}
 preload(){
  const campaign=runtime.campaign;if(!campaign)return;
  this.actorClass=campaign.state.classId;
  const enemies=this.mode==='training'?practiceSpawns():this.mode==='dungeon'?campaign.spawns():[];
  preloadCombatActors(this,campaign.state.classId,enemies.map(spawn=>spawn.definition),this.mode==='dungeon'?campaign.currentRoom()?.sceneId:undefined);
 }
 create(){
  this.campaign=runtime.campaign!;if(!this.campaign){this.scene.start('Title');return;}
  registerClips(this);
  const c=this.campaign,run=c.state.run;this.townId=c.state.town;this.runId=run?.id||'';this.roomKey=run?.room||'';this.room=this.mode==='dungeon'?c.currentRoom():null;
  this.accumulator=0;this.sinceSave=0;this.age=0;this.changed=false;this.settlementAge=0;this.marks=[];this.actors=new Map();
  this.lightTrace=undefined;this.lightTracePlate=undefined;
  const town=this.mode==='town',training=this.mode==='training',d=c.currentDungeon(),width=town?c.currentTown().width:training?1520:this.room?.width||1280;
  const enemies:EnemySpawn[]=training?practiceSpawns():town?[]:c.spawns();
  this.sim=new CombatSystem({player:c.getLoadout(training),enemies,width,difficulty:c.state.difficulty,spawn:town?c.state.townPosition:{x:176,y:445},training,waves:this.room?.waves,seed:c.state.runCounter+17});
  if(this.mode==='dungeon'&&c.checkpoint())this.sim.restore(c.checkpoint()!);
  this.back=new Backdrop(this,town?c.currentTown().art:training?'sanctuary':d?.region||'ashwood',width,town?c.state.town:undefined,this.room?.sceneId);
  this.effects=new CombatEffects(this,c.state.settings);this.audio=new Soundscape(this);this.audio.setRegion(town?c.state.town:training?'sanctuary':d?.region||'ashwood',!!this.room?.chief);
  this.debug=new CollisionDebug(this);
  this.scrollBase=Math.max(0,Math.min(width-1280,this.sim.player.x-420));
  this.impactOffset={x:0,y:0,zoom:1};this.cameras.main.setBounds(0,0,width,720).setScroll(this.scrollBase,0).setZoom(1);
  if(town)this.townMarks();else if(!training)this.roomMarks();
  else if(runtime.practiceLightChain){
   this.lightTrace=new LightChainPractice();
   this.lightTracePlate=this.add.text(760,205,this.lightTrace.text(),{...textStyle,fontSize:'18px',align:'center',lineSpacing:5})
    .setOrigin(.5,0).setName('training:light-chain');
  }else this.add.text(760,285,'演武场 · Esc 装配连段练习 · T 复位',{...textStyle,fontSize:'18px'}).setOrigin(.5);
  runtime.bindCombat(this.sim);runtime.attachScene(this.sys.settings.key,key=>this.scene.start(key),{interact:()=>this.interact(),checkpoint:()=>this.checkpoint(),reset:()=>this.reset(),refresh:()=>this.refresh(),
   bellLesson:()=>{
    const instrument=new Soundscape(this);
    return {ring:tone=>{instrument.configure(c.state.settings);instrument.ringBell(tone);},stop:()=>instrument.destroy()};
   }});runtime.setScreen('play');
  this.registry.set('ash:inCombat',!town&&enemies.length>0);
  this.syncActors(0);this.updateMarks();
  if(this.room?.chief){const boss=content.bosses[d?.boss||''];if(boss)runtime.toast(boss.name+'：'+(boss.tell||boss.intro||'看清起势，找到破绽。'));}
  this.events.once(Phaser.Scenes.Events.SHUTDOWN,()=>this.release());
 }
 protected townMarks(){
  const town=this.campaign.currentTown();
  if(town.id==='sanctuary'){
   const home=this.campaign.seventhLampHome(),keeper=town.peoplePositions.keeper;
   if(keeper){
    const x=keeper.x-106,y=keeper.y-128,g=this.add.graphics().setDepth(1080);
    for(let i=0;i<7;i++){
     const xx=x+i*18,on=i<6||home;
     g.fillStyle(0x222026,.88).fillRoundedRect(xx-5,y-9,10,21,2);
     if(on){
      g.fillStyle(0xffbb68,.14).fillEllipse(xx,y,20,30);
      g.fillStyle(0xffce83,.82).fillRect(xx-2,y-5,4,13);
     }else g.fillStyle(0x33414e,.78).fillRect(xx-2,y-5,4,13);
    }
    this.add.text(x+54,y-24,home?'七盏窗灯都亮了':'第七盏窗灯未亮',{...textStyle,fontSize:'12px',color:home?'#ffd8a6':'#becad3'})
      .setOrigin(.5,1).setDepth(1081);
   }
  }
  const bodies:Record<string,string>={scribe:'keeper',pilot:'wanderer',standard:'knight'};
  for(const id of town.people){const pos=town.peoplePositions[id],npc=content.npcs[id],body=bodies[id]||id;
   const image=this.add.image(pos.x,pos.y,'npc:'+body).setOrigin(.5,1);image.setScale(126/image.height).setDepth(1000+pos.y);
   const label=this.add.text(pos.x,pos.y-134,npc.name,{...textStyle,fontSize:'14px'}).setName('npc-label:'+id).setOrigin(.5,0).setDepth(2000);
   const ring=this.add.ellipse(pos.x,pos.y+2,46,11,0xd3bd81,.12).setDepth(900+pos.y);
   this.marks.push({interaction:{kind:'npc',id,name:npc.name,...pos},image,label,ring});
  }
  for(const [kind,id,pos,name] of [['board','board',town.board,town.guild],['inn','inn',town.innSpot,town.inn],['gate','gate',town.gateSpot,town.gate]] as const){
   const image=this.add.image(pos.x,pos.y,kind==='gate'?'prop:column':'prop:grace').setOrigin(.5,1);image.setScale((kind==='gate'?170:95)/image.height).setDepth(1000+pos.y);
   const ring=this.add.ellipse(pos.x,pos.y,kind==='gate'?100:60,kind==='gate'?28:16,0xb8d4d1,.18).setDepth(950+pos.y);
   const label=this.add.text(pos.x,pos.y-image.displayHeight-8,name,textStyle).setName('npc-label:'+id).setOrigin(.5,0).setDepth(2100);this.marks.push({interaction:{kind,id,name,...pos},image,ring,label});
  }
 }
 protected roomMarks(){
  const room=this.room!,run=this.campaign.state.run!,d=this.campaign.currentDungeon()!,width=this.sim.width;
  for(const [i,key] of room.exits.entries()){
   const target=d.rooms.find(v=>v.key===key)!,x=width-103,y=room.exits.length===1?449:i===0?381:519;
   const label=this.add.text(x,y-66,(target.optional?'支路 · ':'')+target.name,{...textStyle,fontSize:'14px',align:'center'}).setOrigin(.5).setDepth(2100);
   const glow=this.add.graphics().setDepth(920+y);
   const firstThreshold=room.sceneId==='d_rootcourt_path'&&key==='kiln'?new FirstRoomThreshold():undefined;
   this.marks.push({interaction:{kind:'door',id:key,name:target.name,x,y,open:false},glow,label,firstThreshold});
  }
  if(run.path.length>1){const key=run.path.at(-2)!;const label=this.add.text(90,402,'返回 · '+d.rooms.find(r=>r.key===key)?.name,{...textStyle,fontSize:'13px'}).setOrigin(.5).setDepth(2000);this.marks.push({interaction:{kind:'back',id:key,name:'返回上一房间',x:90,y:445,open:true},label,glow:this.add.graphics().setDepth(1300)});}
  for(const obj of room.objects||[]){
   const prop=this.textures.exists('prop:'+obj.prop)?'prop:'+obj.prop:'prop:grace';const image=this.add.image(obj.x,obj.y,prop).setOrigin(.5,1);image.setScale(85/image.height).setDepth(1000+obj.y);
   const label=this.add.text(obj.x,obj.y+22,obj.name,textStyle).setOrigin(.5).setDepth(2100);this.marks.push({interaction:{kind:'object',id:obj.id,name:obj.name,x:obj.x,y:obj.y},label,image,foreground:revealStoryForeground(room.sceneId,obj.id)});
  }
  if(room.escort){this.escort=this.add.image(run.escortX??room.escort.start,room.escort.y,'npc:wanderer').setOrigin(.5,1);this.escort.setScale(119/this.escort.height).setDepth(1000+room.escort.y);this.escortLabel=this.add.text(this.escort.x,this.escort.y-137,room.escort.name,{...textStyle,fontSize:'13px'}).setName('npc-label:escort').setOrigin(.5).setDepth(2100);}
 }
 update(_time:number,delta:number){
  if(!this.sim)return;const begun=performance.now();
  if(runtime.paused){runtime.input?.pollGamepad();this.accumulator=0;this.audio.update(0,true);return;}
  if(this.mode==='dungeon'&&this.campaign.state.route==='results'){
   runtime.input?.clear();const dt=Math.min(delta/1000,.05);this.settlementAge+=dt;const visual=this.sim.snapshot;this.syncActors(dt,this.settlementAge,visual);this.effects.sync(visual,0);runtime.interaction(null);
   if(this.settlementAge>=.78){runtime.setScreen('results');runtime.navigate('Results');}else runtime.publishFrame(performance.now());return;
  }
  this.accumulator+=Math.min(delta/1000,.1);let steps=0;
  while(this.accumulator>=1/60&&steps++<5&&!runtime.transitioning){
   this.accumulator-=1/60;const frame=runtime.input!.sample();if(runtime.paused)break;
   const beforeX=this.sim.player.x,beforeY=this.sim.player.y;this.sim.update(1/60,frame);this.age+=1/60;this.sinceSave+=1/60;
   // A hitstop tick leaves actor.previous unchanged. Measure this actual update.
   const intendedTravel=(this.sim.player.x-beforeX)*frame.x+(this.sim.player.y-beforeY)*frame.y;
   if(this.mode==='town'){const p=this.sim.player;this.campaign.setTownPosition(p.x,p.y);}
   const events=this.sim.drainEvents();
   if(this.lightTrace?.consume(events))this.lightTracePlate?.setText(this.lightTrace.text());
   // Sample the new pose before presentation consumes a release/hit. A socket
   // from the preceding fixed tick visibly detaches short sword and spell cues.
   this.settlementAge=this.mode==='training'&&this.sim.player.dead?Math.min(.78,this.settlementAge+1/60):0;
   // The combat step is complete. Rendering, debug and event bookkeeping read
   // the same arrays; avoid allocating snapshot arrays for each consumer/actor.
   const visual=this.sim.snapshot;
   const fighting=this.mode!=='town'&&!visual.player.dead&&!visual.complete&&visual.enemies.some(a=>!a.dead);
   this.registry.set('ash:inCombat',fighting);this.back.setCombat(fighting,1/60,!!visual.awakening&&visual.awakening.age<.5);
   this.syncActors(1/60,this.settlementAge,visual,events);this.effects.consume(events);this.debug.consume(events);this.audio.consume(events,this.campaign.state.settings,visual.player);runtime.handleCombat(events,1/60,intendedTravel,visual);
   for(const event of events)if(event.type==='message'&&event.text)runtime.toast(event.text);
   if(this.mode==='dungeon'&&!runtime.transitioning){const p=visual.player;this.campaign.advanceEscort(1/60,p.x,p.y,visual.enemies.some(e=>!e.dead&&Math.abs(e.x-p.x)<380));}
   this.effects.sync(visual,1/60);
   this.impactOffset=this.effects.impactCamera.step(1/60,visual.hitstop,this.campaign.state.settings.reducedShake);this.debug.sync(visual);this.audio.update(1/60,false);
   if(this.mode==='dungeon'&&this.campaign.state.route==='results')break;
  }
  if(steps>=5)this.accumulator=0;
  if(runtime.transitioning)return;
  const player=this.sim.player,camera=this.cameras.main,target=Math.max(0,Math.min(this.sim.width-1280,player.x-490));this.scrollBase+=(target-this.scrollBase)*Math.min(1,delta/110);
  camera.setZoom(this.impactOffset.zoom).setScroll(this.scrollBase+this.impactOffset.x,this.impactOffset.y);this.back.sync(this.scrollBase);
  if(this.escort&&this.room?.escort){this.escort.x=this.campaign.state.run?.escortX??this.room.escort.start;this.escortLabel?.setX(this.escort.x);this.escort.setTint(this.campaign.state.run?.events.escorted?0xc6e5d3:0xffffff);}
  this.updateMarks(Math.min(delta/1000,.05));
  if(this.sinceSave>4){this.checkpoint();this.sinceSave=0;}
  const settings=JSON.stringify(this.campaign.state.settings);if(settings!==this.musicSettings){this.effects.configure(this.campaign.state.settings);this.audio.configure(this.campaign.state.settings);this.musicSettings=settings;}
  runtime.publishFrame(performance.now());runtime.metric(this.game.loop.rawDelta,performance.now()-begun,this.children.length);
 }
 protected syncActors(dt:number,presentationAge=0,visual:CombatSnapshot=this.sim.snapshot,events?:readonly CombatEvent[]){const {player,enemies,zones}=visual,states=[player,...enemies],pull=hookPullProgress(player,zones);const ids=new Set(states.map(a=>a.uid));for(const a of states){if(a.dead&&a.poseTime+presentationAge>1.8){this.actors.get(a.uid)?.destroy();this.actors.delete(a.uid);continue;}let view=this.actors.get(a.uid);if(!view){view=new ActorView(this,a);this.actors.set(a.uid,view);}view.sync(a,dt,player,presentationAge,a===player?pull:undefined,events);}this.actors.get(player.uid)?.revealHero(enemies.some(a=>this.actors.get(a.uid)?.obscuresHero===true));for(const [id,view] of this.actors)if(!ids.has(id)){view.destroy();this.actors.delete(id);}}
 private revealBehind(image:Phaser.GameObjects.Image,goal:number,dt:number,threatDesk=false){
  const covered=foregroundImageCoversPlayer(this,image,this.sim.player)||
   (threatDesk&&this.sim.enemies.some(e=>isLiveMothAttack(e)&&this.actors.get(e.uid)?.obscuredByDesk(image)));
  const target=covered?Math.min(.42,goal):goal;
  const alpha=image.alpha+(target-image.alpha)*(1-Math.exp(-dt/(covered?.043:.065)));
  image.setAlpha(Math.abs(alpha-target)<.004?target:alpha);
 }
 protected updateMarks(dt=0){
  const p=this.sim.player;let nearest:Interaction|null=null,distance=116;
  if(this.escort&&revealCaptive(this.room?.sceneId))this.revealBehind(this.escort,1,dt);
  for(const mark of this.marks){
   const i=mark.interaction;let visible=true;
   if(i.kind==='door')i.open=this.campaign.doorOpen(i.id);
   let openedDesk=false;
   if(i.kind==='object'){
    visible=!this.campaign.state.run?.events[i.id];
    if(i.id==='bell_roll_note'){
     mark.label.setText(visible?i.name:'原页已取');
     // Same mark and art dimensions; taking the page changes the seal, not the footprint.
     const open='prop:lead-seal-desk-open';
     openedDesk=!visible&&this.textures.exists(open);
     if(openedDesk&&mark.image&&mark.image.texture.key!==open)mark.image.setTexture(open);
    }
   }
   const goal=visible||openedDesk?1:.45;
   if(mark.image){if(mark.foreground)this.revealBehind(mark.image,goal,dt,isVestryThreatDesk(this.room?.sceneId,i.id));else mark.image.setAlpha(goal);}
   mark.label.setAlpha(visible?1:.38);
   const dist=Math.hypot(p.x-i.x,(p.y-i.y)*1.32);
   if(mark.firstThreshold)i.entryRequiresUse=mark.firstThreshold.sample(!!i.open,dist<43)||undefined;
   if(visible&&dist<distance){nearest=i;distance=dist;}
   if(mark.glow&&i.kind==='back'&&this.sim.enemies.some(e=>!e.dead)){
    mark.glow.clear().lineStyle(1.6,0x839bad,.50).lineBetween(i.x-18,i.y-3,i.x-18,i.y+10)
      .lineBetween(i.x+18,i.y-3,i.x+18,i.y+10).lineBetween(i.x-18,i.y+10,i.x+18,i.y+10);
   }else if(mark.glow){const g=mark.glow.clear(),open=!!i.open;g.lineStyle(2,open?0xd8bf75:0x778086,open?.9:.5);g.strokeEllipse(i.x,i.y,93,28);g.fillStyle(open?0xc0b77c:0x7b858b,open?.13:.04);g.fillEllipse(i.x,i.y,105,30);g.lineStyle(2,open?0xb4eee0:0x778086,open?.65:.25);g.beginPath();g.arc(i.x,i.y-10,39,Math.PI,0);g.strokePath();if(open){
    // Return anchors are on the left; the exit chevron points out of the current room.
    const direction=i.kind==='back'?-1:1;
    g.lineStyle(3,0xf0e1a6,.8);g.beginPath();g.moveTo(i.x-10*direction,i.y-6);g.lineTo(i.x+4*direction,i.y);g.lineTo(i.x-10*direction,i.y+6);g.strokePath();
   }}
   if(mark.ring)mark.ring.setAlpha(dist<110?.8:.2);
   if(i.kind==='npc'){
    const q=Object.values(content.quests).find(q=>q.host===i.id&&q.town===this.townId&&['available','ready'].includes(this.campaign.missionStatus(q.id)));
    const title=(q?(this.campaign.missionStatus(q.id)==='ready'?'✓ ':'! '):'')+i.name;
    if(mark.label.text!==title)mark.label.setText(title);
   }
   if(this.mode==='town'&&(i.kind==='npc'||i.kind==='board'||i.kind==='inn'||i.kind==='gate')){
    const place=townNameplate(i,mark.image?.displayHeight||126,mark.label.width,mark.label.height,p);
    mark.label.setPosition(place.x,place.y);
   }
   if(i.kind==='door'&&i.open&&!i.entryRequiresUse&&this.age>.6&&dist<43&&p.z<7&&!p.dead){this.enterDoor(i);return;}
  }
  runtime.interaction(nearest);
 }
 protected enterDoor(i:Interaction){if(this.changed||runtime.transitioning)return;const cp=this.sim.checkpoint();if(this.campaign.enterRoom(i.id,cp,i.kind==='back')){this.changed=true;runtime.navigate('Dungeon',true);}}
 interact(){
  if(runtime.paused)return;const i=runtime.getSnapshot().interaction;if(!i)return;
  if(i.kind==='npc'||i.kind==='board'||i.kind==='inn')runtime.openPanel('dialogue',i.id);
  else if(i.kind==='gate')runtime.openMap();
  else if(i.kind==='door'||i.kind==='back'){if(i.open)this.enterDoor(i);else runtime.toast('先清理敌人并完成房间目标，门才会亮起。');}
  else if(i.kind==='object'){if(this.campaign.inspectObject(i.id,this.sim.player)){runtime.toast(this.room?.objects?.find(o=>o.id===i.id)?.message||'已经记下。');this.updateMarks();}else runtime.toast('先确保附近没有敌人。');}
 }
 checkpoint(){
  if(this.campaign!==runtime.campaign||this.mode==='training'||!this.sim)return;
  if(this.mode==='town'&&this.campaign.state.route==='town'&&this.campaign.state.town===this.townId){const p=this.sim.player;this.campaign.setTownPosition(p.x,p.y,true);}
  else if(this.mode==='dungeon'&&this.campaign.state.route==='dungeon'&&this.campaign.state.run?.id===this.runId&&this.campaign.state.run?.room===this.roomKey)this.campaign.saveCheckpoint(this.sim.checkpoint());
 }
 reset(){if(this.mode==='training')runtime.navigate('Training');}
 refresh(){
  if(this.actorClass!==this.campaign.state.classId){runtime.navigate(this.sys.settings.key);return;}
  this.effects?.configure(this.campaign.state.settings);this.audio?.configure(this.campaign.state.settings);this.updateMarks();
 }
 protected release(){this.checkpoint();for(const a of this.actors.values())a.destroy();this.actors.clear();this.effects?.destroy();this.debug?.destroy();this.audio?.destroy();this.back?.destroy();releaseRoomPaintings(this);this.sim?.dispose();if(runtime.combat===this.sim)runtime.bindCombat(null);this.marks=[];this.escort=undefined;this.escortLabel=undefined;this.lightTrace=undefined;this.lightTracePlate=undefined;}
}
export class Town extends ExpeditionScene{constructor(){super('Town','town');}}
export class Dungeon extends ExpeditionScene{constructor(){super('Dungeon','dungeon');}}
export class Training extends ExpeditionScene{constructor(){super('Training','training');}}
