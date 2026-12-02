import type {BellTone} from '../data/bellScore';
import {migrateSkillSlots} from '../domain/skillSlots';
import { Campaign } from '../domain/Campaign';
import { content } from '../data/content';
import type { CampaignState } from '../domain/types';
import type { ClassId, CombatEvent, CombatPort, CombatSnapshot, Difficulty } from '../shared/types';
import { InputController, type UiCommand, BINDINGS } from './combat/bindings';

export type PanelKind = 'pause'|'skills'|'inventory'|'dialogue'|'journal'|'shop'|'help'|'lore'|'ending'|'route'|'classes'|'confirm-new';
export interface Panel {id:number;kind:PanelKind;subject?:string}
export interface Interaction {kind:'npc'|'board'|'inn'|'gate'|'object'|'door'|'back';id:string;name:string;x:number;y:number;open?:boolean;entryRequiresUse?:true}
export type ImprintCue={id:'pursuit'|'counter';until:number};
export interface UiState {
 revision:number;screen:'loading'|'title'|'play'|'map'|'results';campaign:CampaignState|null;mapFocus?:string;
 combat:CombatSnapshot|null;panels:Panel[];interaction:Interaction|null;training:boolean;
 imprintCue:ImprintCue|null;wardAbsorbUntil:number;mirrorSpentUntil?:number;mirrorSpentBranch?:'needle'|'fence';groundLesson?:CombatSnapshot['groundLesson'];loading:number;focused:boolean;message:string|null;toast:string|null;scene:string;hasSave:boolean;
}
export interface SceneBridge {interact():void;checkpoint():void;reset?():void;refresh?():void;
 bellLesson?():{ring(tone:BellTone):void;stop():void}
}
export class PauseReasons {
 private reasons=new Map<string,number>();
 add(reason:string){this.reasons.set(reason,(this.reasons.get(reason)||0)+1);}
 remove(reason:string){const n=this.reasons.get(reason)||0;if(n<=1)this.reasons.delete(reason);else this.reasons.set(reason,n-1);}
 clear(){this.reasons.clear();}
 get paused(){return this.reasons.size>0;}
 get keys(){return [...this.reasons.keys()];}
}
class Runtime {
 campaign:Campaign|null=null;
 input:InputController|null=null;
 combat:CombatPort|null=null;
 readonly pause=new PauseReasons();
 sceneBridge:SceneBridge|null=null;
 sceneName='Boot';training=false;practiceDrill=false;practiceLightChain=false;transitioning=false;
 private returnCampaign:Campaign|null=null;
 private practiceReturnPanel:{campaign:Campaign;skillId:string}|null=null;
 private unsubscribeCampaign:(()=>void)|null=null;
 private crossingRoom=false;
 private navigation:((key:string)=>void)|null=null;
 private listeners=new Set<()=>void>();
 private serial=0;private panelSerial=0;private publishTime=0;private toastTimer:ReturnType<typeof setTimeout>|null=null;
 private view:UiState={revision:0,screen:'loading',campaign:null,combat:null,panels:[],interaction:null,training:false,imprintCue:null,wardAbsorbUntil:0,loading:0,focused:true,message:null,toast:null,scene:'Boot',hasSave:false};
 readonly timings:{frame:number[];update:number[];objects:number;peakObjects:number;transitions:number}={frame:[],update:[],objects:0,peakObjects:0,transitions:0};
 readonly combatLog:CombatEvent[]=[];
 initialize(){if(this.input)return;this.input=new InputController(window,this.command,()=>this.combat?.clearInput?.(),()=>this.combat?.snapshot.player.action?.id==='sword_charge');window.addEventListener('blur',this.onBlur);window.addEventListener('focus',this.onFocus);document.addEventListener('visibilitychange',this.onVisibility);this.view.hasSave=Campaign.hasSave();}
 dispose(){this.input?.dispose();this.input=null;window.removeEventListener('blur',this.onBlur);window.removeEventListener('focus',this.onFocus);document.removeEventListener('visibilitychange',this.onVisibility);this.unsubscribeCampaign?.();if(this.toastTimer)clearTimeout(this.toastTimer);}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 getSnapshot=()=>this.view;
 get paused(){return this.pause.paused||this.transitioning;}
 private onBlur=()=>{if(!this.view.focused)return;this.view.focused=false;this.clearWardCues();this.pause.add('focus');this.input?.clear();this.sceneBridge?.checkpoint();this.publish();};
 private onFocus=()=>{if(this.view.focused)return;this.view.focused=true;this.pause.remove('focus');this.input?.clear();this.publish();};
 private onVisibility=()=>{if(document.hidden)this.onBlur();else this.onFocus();};
 attachScene(name:string,navigation:(key:string)=>void,bridge:SceneBridge|null=null){
  this.sceneName=name;this.navigation=navigation;this.sceneBridge=bridge;this.transitioning=false;this.pause.remove('transition');
  if(this.crossingRoom&&name==='Dungeon')this.input?.clearRoomActions();else this.input?.clear();
  this.crossingRoom=false;
  const request=this.practiceReturnPanel;this.practiceReturnPanel=null;
  if(name==='Town'&&!this.training&&this.view.screen==='play'&&request&&request.campaign===this.campaign&&
   content.skills[request.skillId]?.classId===this.campaign.state.classId&&!this.view.panels.length){
   this.presentPanel('skills',request.skillId);return;
  }
  this.publish();
 }
 bindCombat(combat:CombatPort|null){this.combat=combat;this.view.imprintCue=null;this.clearWardCues();this.publish();}
 setScreen(screen:UiState['screen']){this.view.screen=screen;if(screen!=='play')this.clearWardCues();this.publish();}
 private clearWardCues(){this.view.wardAbsorbUntil=0;this.view.mirrorSpentUntil=0;this.view.mirrorSpentBranch=undefined;}
 setLoading(value:number){this.view.loading=value;this.publish();}
 fail(message:string){this.view.message=message;this.publish();}
 private firstGroundLesson(){
  const s=this.campaign?.state;
  return this.sceneName==='Dungeon'&&this.view.screen==='play'&&this.view.focused&&!this.view.panels.length&&!this.training&&
   s?.route==='dungeon'&&s.classId==='swordsman'&&s.run?.dungeon==='rootcourt'&&s.run.room==='path'&&s.quests.q1==='active'&&!s.clears.rootcourt;
 }
 publish(){
  const combat=this.combat?.snapshot||null;
  const groundLesson=this.firstGroundLesson()?combat?.groundLesson:undefined;
  this.view={...this.view,revision:++this.serial,campaign:this.campaign?.state||null,combat,training:this.training,scene:this.sceneName,panels:[...this.view.panels],groundLesson};
  for(const fn of this.listeners)fn();
 }
 publishFrame(now:number){if(now-this.publishTime>90){this.publishTime=now;this.publish();}}
 toast(text:string){if(this.toastTimer)clearTimeout(this.toastTimer);this.view.toast=text;this.publish();this.toastTimer=setTimeout(()=>{this.view.toast=null;this.publish();},4200);}
 interaction(value:Interaction|null){
  const old=this.view.interaction;
  if(value?.id===old?.id&&value?.name===old?.name&&value?.open===old?.open&&value?.entryRequiresUse===old?.entryRequiresUse)return;
  // The scene mutates its marks every frame. Publish an independent value so
  // a genuine locked/open change is compared against the previous display.
  this.view={...this.view,interaction:value?{...value}:null};this.publish();
 }
 private useCampaign(campaign:Campaign){this.unsubscribeCampaign?.();this.campaign=campaign;this.unsubscribeCampaign=campaign.subscribe(()=>{this.combat?.applyLoadout(campaign.getLoadout(this.training));this.publish();});this.publish();}
 start(classId:ClassId,difficulty:Difficulty){this.training=false;this.returnCampaign=null;this.useCampaign(Campaign.newGame(classId,difficulty));this.clearPanels();this.view.screen='play';this.navigate('Town');}
 continue(){const saved=Campaign.load();if(!saved){this.toast('没有可继续的旅程。');return;}this.training=false;this.useCampaign(saved);this.clearPanels();this.route();}
 route(){if(!this.campaign)return;const route=this.campaign.state.route;this.view.screen=route==='results'?'results':'play';this.navigate(route==='town'?'Town':route==='results'?'Results':'Dungeon');}
 navigate(key:string,throughDoor=false){
  if(this.transitioning)return;
  this.crossingRoom=throughDoor;
  this.sceneBridge?.checkpoint();
  if(key!=='WorldMap')this.view.mapFocus=undefined;
  this.transitioning=true;this.pause.add('transition');this.view.interaction=null;
  this.clearPanels(throughDoor);this.timings.transitions++;this.navigation?.(key);this.publish();
 }
 quit(){this.sceneBridge?.checkpoint();if(this.training){if(this.returnCampaign)this.useCampaign(this.returnCampaign);else{this.unsubscribeCampaign?.();this.unsubscribeCampaign=null;this.campaign=null;}this.returnCampaign=null;this.training=false;this.practiceLightChain=false;}this.campaign?.save();this.clearPanels();this.view.hasSave=Campaign.hasSave();this.view.screen='title';this.navigate('Title');}
 openMap(dungeon?:string){
  if(this.transitioning)return;
  if(this.training){this.toast('演武场没有远征门。');return;}
  if(this.campaign?.state.route==='town'){
   if(dungeon&&!this.campaign.canEnter(dungeon))return;
   // The quest card picks this map view only. A run still needs embark and
   // closing the map leaves the tracked mission untouched.
   this.view.mapFocus=dungeon;this.view.screen='map';this.navigate('WorldMap');
  }else if(!dungeon)this.openPanel('route');
 }
 // WorldMap can paint before Phaser attaches. Wait before committing travel or a new run.
 private canLeaveWorldMap(){return !this.transitioning&&this.sceneName==='WorldMap'&&this.view.screen==='map';}
 closeMap(){if(!this.canLeaveWorldMap())return;this.view.screen='play';this.navigate('Town');}
 enterDungeon(id:string,difficulty:Difficulty){if(!this.canLeaveWorldMap())return;if(this.campaign?.enterDungeon(id,difficulty)){this.view.screen='play';this.navigate('Dungeon');}else this.toast('请先向委托人接取这项任务。');}
 travel(id:string){if(this.canLeaveWorldMap()&&this.campaign?.travelTown(id)){this.view.screen='play';this.navigate('Town');}}
 followChapter(questId:string){
  const c=this.campaign,panel=this.view.panels.at(-1);
  if(!c||this.training||this.transitioning||this.sceneName!=='Town'||this.view.screen!=='play'||panel?.kind!=='dialogue'||!panel.subject)return;
  const next=c.chapterDialogue(panel.subject).destination;
  if(next?.id===questId&&c.travelTown(next.town))this.navigate('Town');
 }
 // The results overlay can render while Phaser still has its scene start queued. Do
 // not consume a real receipt until we can also queue its destination.
 private canLeaveResults(){return !this.transitioning&&this.sceneName==='Results'&&this.view.screen==='results';}
 prepareRetrySkills(){
  const c=this.campaign,r=c?.state.result;
  if(!this.canLeaveResults()||this.view.panels.length||!c||!r||c.state.route!=='results'||
   c.state.run?.id!==r.runId||c.state.run.dungeon!==r.dungeon||!c.canEnter(r.dungeon))return false;
  this.openPanel('skills','retry-prep');return true;
 }
 returnTown(){if(this.canLeaveResults()&&this.campaign?.returnTown()){this.view.screen='play';this.navigate('Town');}}
 retry(){if(this.canLeaveResults()&&this.campaign?.retryRun()){this.view.screen='play';this.navigate('Dungeon');}}
 canFinishRootImprintTrial(){
  const panel=this.view.panels.at(-1);
  return this.sceneName==='Dungeon'&&this.view.screen==='play'&&!this.transitioning&&!this.training&&this.view.focused&&
   !this.view.message&&(!panel||panel.kind==='pause')&&!!this.campaign?.canFinishRootImprintTrial()&&
   !!this.combat&&!this.combat.snapshot.player.dead;
 }
 retreat(kind?:'root-imprint-trial'){
  if(kind&&!this.canFinishRootImprintTrial())return;
  const result=kind?this.campaign?.finishRootImprintTrial():this.campaign?.finishRun('retreat');
  if(result){this.view.screen='results';this.navigate('Results');}
 }
 openPanel(kind:PanelKind,subject?:string){this.sceneBridge?.checkpoint();this.presentPanel(kind,subject);}
 private presentPanel(kind:PanelKind,subject?:string){this.clearWardCues();const panel={id:++this.panelSerial,kind,subject};this.view.panels.push(panel);this.pause.add('panel:'+panel.id);this.input?.clear();this.publish();}
 closePanel(){const old=this.view.panels.pop();if(old)this.pause.remove('panel:'+old.id);this.input?.clear();this.publish();}
 clearPanels(throughDoor=false){
  for(const panel of this.view.panels)this.pause.remove('panel:'+panel.id);
  this.view.panels=[];
  if(throughDoor)this.input?.clearRoomActions();else this.input?.clear();
 }
 act(operation:()=>boolean|void,success?:string){const result=operation();if(result===false){this.toast('条件尚未满足，请查看所需等级、物品或任务。');return false;}this.combat?.applyLoadout(this.campaign!.getLoadout(this.training));this.sceneBridge?.refresh?.();if(success)this.toast(success);this.publish();return true;}
 cast(slot:number){if(slot>=0&&slot<5)this.input?.trigger(('slot'+slot) as 'slot0');}
 heal(){this.input?.trigger('heal');}
 startTraining(classId:ClassId,lightChain=false){
  this.sceneBridge?.checkpoint();this.returnCampaign=this.view.screen==='title'?null:this.campaign;
  const from=this.returnCampaign?.state.route==='town'&&this.returnCampaign.state.classId===classId?this.returnCampaign.currentBook():null;
  const practice=Campaign.newGame(classId,'standard',null),book=practice.currentBook();
  // Practice is a real rehearsal of the current presentation, not a forced
  // graphics/audio reset. The scalar copy remains independent of the save.
  if(this.returnCampaign)practice.state.settings={...this.returnCampaign.state.settings};
  const catalog=Object.values(content.skills).filter(s=>s.classId===classId);
  // Keep the formal ranks of learned skills; all other arts are still available to try here.
  for(const s of catalog)book.skills[s.id]=from?.skills[s.id]||1;
  book.points=0;
  if(from){
   // Copy only the current bindings, not equipment, progression, or preset references.
   book.equipped=from.equipped.map(id=>id&&from.skills[id]>0&&content.skills[id]?.classId===classId&&content.skills[id]?.kind==='active'?id:null);
  }else{
   book.equipped=classId==='swordsman'?['reed_wave','returning_wave','ashen_step','swallow_blades','star_cage','oath_wake']:['hearth_pillar','ice_spire','spark_chain','winter_well','meridian','falling_sun'];
   const effects=classId==='swordsman'?['wave','wave','dash','blades','field','awakening']:['pillar','nova','chain','field','beam','meteor'];
   book.equipped=migrateSkillSlots(book.equipped.map((id,i)=>id&&content.skills[id]?.classId===classId?id:catalog.find(s=>s.kind==='active'&&s.effect===effects[i])?.id||content.classes[classId].initialSkills[i%4]||null),book.skills);
  }
  this.training=true;this.practiceDrill=false;this.practiceLightChain=lightChain&&classId==='swordsman';this.useCampaign(practice);this.clearPanels();this.view.screen='play';this.navigate('Training');
 }
 startLightChainPractice():boolean{
  const c=this.campaign;
  if(this.transitioning||c?.state.classId!=='swordsman'||c.state.route!=='town')return false;
  if(!this.training&&this.sceneName==='Town'){this.startTraining('swordsman',true);return true;}
  if(!this.training||this.sceneName!=='Training'||!this.sceneBridge?.reset)return false;
  this.practiceDrill=false;this.practiceLightChain=true;this.sceneBridge.reset();return true;
 }
 equipPracticeDrill(){
  const c=this.campaign;if(!this.training||!c)return false;
  const book=c.currentBook(),moves=c.state.classId==='swordsman'
    ?['cinder_slash','sky_break','grave_dive','reed_wave','ashen_step','oath_wake']
    :['cinder_bolt','rime_bolt','spark_chain','winter_well','meridian','falling_sun'];
  if(!moves.every(id=>content.skills[id]?.classId===c.state.classId&&book.skills[id]>0))return false;
  this.practiceDrill=true;this.practiceLightChain=false;book.equipped=migrateSkillSlots(moves,book.skills);this.combat?.applyLoadout(c.getLoadout(true));
  this.sceneBridge?.reset?.();this.closePanel();
  this.toast(c.state.classId==='swordsman'?'练习：J 命中接 U；第四刀挑飞后用 K 追跳，空中按住 J 下劈。':'练习：I 凝霜针控制，O 引雷；对准怪群所在的纵深。');
  return true;
 }
 private practiceOrigin(skillId:string):Campaign|null{
  const origin=this.training?this.returnCampaign:null,skill=content.skills[skillId];
  return origin?.state.route==='town'&&skill&&skill.classId===origin.state.classId&&skill.classId===this.campaign?.state.classId?origin:null;
 }
 practiceFormalSkill(skillId:string){
  const origin=this.practiceOrigin(skillId);if(!origin)return null;
  const skill=content.skills[skillId],book=origin.currentBook(),state=origin.state,rank=book.skills[skillId]||0;
  const missing:string[]=[];
  if(!rank){
   if(state.level<skill.level)missing.push('誓阶 '+skill.level);
   if(skill.requiresBoss&&!state.defeated.includes(skill.requiresBoss))missing.push('击败 '+content.bosses[skill.requiresBoss].name);
   for(const id of skill.prerequisites||[])if(!book.skills[id])missing.push('先领悟 '+content.skills[id].name);
   if(book.points<skill.cost)missing.push(skill.cost+' 悟点');
  }
  return {rank,slot:book.equipped.indexOf(skillId),learnable:origin.canLearn(skillId),missing};
 }
 leaveTraining(skillId?:string){
  const origin=this.returnCampaign;
  if(skillId&&(!this.practiceOrigin(skillId)||this.transitioning))return false;
  // An explicit skill-view request is one-use; opening a freshly attached Town
  // panel does not checkpoint or touch either book.
  this.practiceReturnPanel=origin&&skillId?{campaign:origin,skillId}:null;
  this.training=false;this.practiceDrill=false;this.practiceLightChain=false;this.clearPanels();
  if(origin){this.useCampaign(origin);this.returnCampaign=null;this.route();}
  else{this.unsubscribeCampaign?.();this.unsubscribeCampaign=null;this.campaign=null;this.quit();}
  return true;
 }
 handleCombat(events:CombatEvent[],dt:number,intendedTravel:number,frame?:CombatSnapshot){
  this.combatLog.push(...events.map(e=>({...e})));if(this.combatLog.length>512)this.combatLog.splice(0,this.combatLog.length-512);
  const c=this.campaign,sim=this.combat;if(!c||!sim)return;
  const battle=frame??sim.snapshot,{player,enemies,combo}=battle;
  let mirrorChanged=this.view.combat?.mirrorCounter!==battle.mirrorCounter||
   this.view.combat?.mirrorFenceChoice!==battle.mirrorFenceChoice;
  const groundLesson=this.firstGroundLesson()?battle.groundLesson:undefined;
  if(c.state.classId==='mage'&&!player.dead){
   const absorb=events.find(e=>e.actorId===player.uid&&e.type==='action'&&e.phase==='ward-absorb'&&e.kind==='ward'&&e.moveId==='ward'&&(e.amount??0)>0);
   // This is a view receipt, not a parry or an action. Keep the same live
   // message for the whole beat instead of restarting it on repeated hits.
   if(absorb&&this.view.wardAbsorbUntil<=absorb.time)this.view.wardAbsorbUntil=absorb.time+.95;
   const spent=events.find(e=>e.actorId===player.uid&&e.type==='action'&&e.moveId==='rime_bolt'&&e.phase==='mirror-counter'&&e.kind==='ward-spent'&&(e.amount??0)>0);
   if(spent){
    this.view.wardAbsorbUntil=0;this.view.mirrorSpentUntil=spent.time+.95;
    this.view.mirrorSpentBranch=spent.data?.mirrorBranch==='fence'?'fence':'needle';mirrorChanged=true;
   }
  }
  if(this.training){if(mirrorChanged)this.publish();return;}
  // Moving casts keep their cast pose. Count intended travel, not a pose name,
  // a key held against a wall, or an involuntary knockback.
  if(!player.dead&&player.stagger<=0&&!player.statuses.down&&!player.statuses.stand&&intendedTravel>.01)c.markTutorial('move');
  for(const event of events){
   if(event.actorId!==player.uid)continue;
   const move=event.moveId||'';
   const imprint=event.type==='action'&&event.phase==='imprint-pursuit'&&move==='pursuit'?'pursuit':
    event.type==='projectile'&&event.kind==='imprint-counter'&&event.phase==='arc'&&move==='counter'?'counter':null;
   if(imprint&&event.targetId){
    this.view.imprintCue={id:imprint,until:event.time+1.0};
    c.noteRootImprintTrialUse(imprint);
   }
   if(event.type==='action'&&event.phase==='strike'&&(/^(ground_|air_|sword_|mage_)/.test(move)||move==='heel_break'||move==='stance_draw')&&!['mage_blink','mage_ward'].includes(move))c.markTutorial('attack');
   // Dodge is protective on start; paid steps can still be interrupted during
   // a spent windup. Count those steps only when the blink actually resolves.
   if(event.type==='parry'||event.type==='action'&&(
    event.phase==='start'&&['dodge','mage_blink'].includes(move)||
    event.phase==='blink'&&['rime_step','storm_step'].includes(move)))c.markTutorial('evade');
   if(event.type==='action'&&event.phase==='start'&&content.skills[move]?.kind==='active')c.markTutorial('skill');
  }
  const before=c.state.level,taken=events.reduce((sum,event)=>sum+(event.type==='hit'&&event.targetId===sim.snapshot.player.uid?event.amount||0:0),0);
  c.updateMetrics(dt,combo,taken);
  for(const event of events){
   if(event.type==='kill'&&event.targetId){const actor=enemies.find(e=>e.uid===event.targetId);c.recordKill(event.targetId,actor?.definitionId);}
   if(event.type==='player-death')c.finishRun('death');
  }
  if(c.state.level>before){sim.applyLoadout(c.getLoadout());this.toast('誓阶 '+before+' → '+c.state.level+' · 获得 '+(c.state.level-before)+' 悟点，按 N 学习新传承');}
  if(mirrorChanged||this.view.groundLesson!==groundLesson)this.publish(); // Read branches on their real beat, not the 90ms HUD throttle.
  // The Scene keeps the final hit and authored fall visible before changing view.
 }
 metric(frame:number,cost:number,objects:number){for(const [key,value] of [['frame',frame],['update',cost]] as const){this.timings[key].push(value);if(this.timings[key].length>3600)this.timings[key].shift();}this.timings.objects=objects;this.timings.peakObjects=Math.max(this.timings.peakObjects,objects);}
 private command=(command:UiCommand)=>{
  if(this.view.screen==='loading'||this.view.screen==='title')return;
  if(command==='pause'){
   if(this.view.panels.length)this.closePanel();else if(this.view.screen==='map')this.closeMap();else this.openPanel('pause');return;
  }
  if(this.view.panels.length){if(command==='inventory'&&this.view.panels.at(-1)?.kind==='inventory'||command==='skills'&&this.view.panels.at(-1)?.kind==='skills'||command==='map'&&this.view.panels.at(-1)?.kind==='route')this.closePanel();return;}
  if(command==='interact')this.sceneBridge?.interact();
  else if(command==='inventory')this.openPanel('inventory');else if(command==='skills')this.openPanel('skills');
  else if(command==='map'){if(this.view.screen==='map')this.closeMap();else this.openMap();}
  else if(command==='reset'&&this.training)this.sceneBridge?.reset?.();
 };
}
export const runtime=new Runtime();
