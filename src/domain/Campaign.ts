import {acceptsSkill,migrateSkillSlots} from './skillSlots';
import {content,type ChapterLine,type DungeonDefinition,type QuestDefinition} from '../data/content';
import type {ClassId,Difficulty,CombatCheckpoint,EnemySpawn,VisualSettings} from '../shared/types';
import type {CampaignState,Expedition,ForgeKind,MissionStatus,ResultReason,RootImprintId,RootImprintOption,RunResult} from './types';
import {classIds,creditItem,creditRunes,creditSP,creditXP,currentLoadout,earnedRootImprint,freshState,initialBook,ROOT_IMPRINTS,selectedRootImprint,xpNeeded} from './progression';
import {browserStorage,readRaw,writeSave,SAVE_KEY,LEGACY_KEY,type SaveStorage} from '../save/storage';
import {restoreCampaign} from '../save/migrate';

const lampQuest='q1',lampDungeon='rootcourt',lampRoom='hollow';
const rootTrialRoom='path',rootTrialMark='root_imprint_trial_closed',rootTrialUse='root_imprint_trial_used';
const lampObject='seventh_lamp_rescue',lampHomeFlag='seventhLampHome';
const bellQuest='q2',bellDungeon='belltower',bellRoom='vestry';
const bellObject='bell_roll_note',bellProof='bell_roll_original',bellClaim='proof:belltower:original';
const tideQuest='q3',tideDungeon='tidalwell',tideRoom='jetty';
const tideLamp='tide_ferry_lamp',tideFerryHome='tideFerryHome';
export interface ExpeditionBrief { readonly title:string; readonly detail:string }

export class Campaign {
  private listeners=new Set<()=>void>();
  private loadedRecord?:CampaignState;
  constructor(public state:CampaignState=freshState(),private storage:SaveStorage|null=browserStorage()){}
  static create(classId:ClassId='swordsman',difficulty:Difficulty='standard',storage:SaveStorage|null=browserStorage()){return Campaign.newGame(classId,difficulty,storage);}
  static newGame(classId:ClassId='swordsman',difficulty:Difficulty='standard',storage:SaveStorage|null=browserStorage()):Campaign{
    const g=new Campaign(freshState(classId,difficulty),storage);g.save();return g;
  }
  static load(storage:SaveStorage|null=browserStorage()):Campaign|null{
    const data=readRaw(storage,SAVE_KEY),current=restoreCampaign(data,null),state=current||restoreCampaign(null,readRaw(storage,LEGACY_KEY));
    if(!state)return null;
    if(storage&&!current){
      try{const broken=storage.getItem(SAVE_KEY);if(broken){let h=0;for(const ch of broken)h=(Math.imul(h,31)+ch.charCodeAt(0))>>>0;storage.setItem(SAVE_KEY+'_recovery_'+h.toString(16),broken);}}
      catch{return new Campaign(state,null);}
    }
    const g=new Campaign(state,storage);
    // Reading valid v2 data is not a save action. Migrate its view in memory;
    // only the next real checkpoint writes the new 4+1 layout.
    if(current)g.loadedRecord=data as CampaignState;
    else g.save();
    return g;
  }
  static hasSave(storage:SaveStorage|null=browserStorage()):boolean{return !!restoreCampaign(readRaw(storage,SAVE_KEY),readRaw(storage,LEGACY_KEY));}
  snapshot=():CampaignState=>this.state;
  subscribe=(listener:()=>void):(()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  save():boolean{
    const saved=writeSave(this.state,this.storage);
    if(saved)this.loadedRecord=undefined;
    return saved;
  }
  private commit(){this.state={...this.state,revision:this.state.revision+1};this.save();for(const fn of this.listeners)fn();}
  getLoadout(training=false){return currentLoadout(this.state,training);}
  nextLevelXP(){return xpNeeded(this.state.level);}
  currentTown(){return content.towns[this.state.town];}
  townNews():string{
    const town=this.currentTown(),here=Object.values(content.quests).filter(q=>q.town===town.id);
    const paid=here.filter(q=>this.missionStatus(q.id)==='complete');
    const after=paid.map(q=>content.contractAftermath[q.id]||this.questText(q.id));
    if(town.id==='sanctuary'&&this.seventhLampHome()&&!paid.some(q=>q.id===lampQuest))
      after.push('小禾已经回到第七扇窗边，窗灯重新亮了。');
    if(town.id==='greyharbor'&&this.missionStatus(bellQuest)==='ready')after.push(this.questText(bellQuest));
    else if(town.id==='greyharbor'&&this.bellRollRecovered()&&!paid.some(q=>q.id===bellQuest))
      after.push('第十三响的原页在你的行囊里。拿到声誓印，弦生就能把封港的事逐一说清。');
    if(town.id==='moonquay'&&this.state.flags[tideFerryHome]===true&&this.missionStatus(tideQuest)==='ready')after.push(this.questText(tideQuest));
    const localChapter=town.id==='sanctuary'?lampDungeon:town.id==='greyharbor'?bellDungeon:town.id==='moonquay'?tideDungeon:null;
    const localChange=localChapter===lampDungeon?this.seventhLampHome():localChapter===bellDungeon?this.bellRollRecovered():false;
    if(localChapter&&(this.state.clears[localChapter]||localChange)){
      const brief=this.expeditionBrief(localChapter);if(brief)after.push(brief.detail);
    }
    for(const chapter of content.chronicles){
      const choice=this.state.flags['chronicle_'+chapter.id];
      if(typeof choice==='string'&&here.some(q=>content.dungeons[q.dungeon].region===chapter.region)){
        const telling=content.chronicleAftermath[chapter.id]?.[choice];if(telling)after.push(telling);
      }
    }
    return after.length?after.join(' '):town.rumor;
  }
  currentDungeon(){return this.state.run?content.dungeons[this.state.run.dungeon]:null;}
  bellRollRecovered():boolean{return this.state.claims[bellClaim]===true;}
  seventhLampHome():boolean{return this.state.flags[lampHomeFlag]===true;}
  seventhLampRescuedInRun():boolean{
    const r=this.state.run;return r?.dungeon===lampDungeon&&!!r.events[lampObject]&&!!r.events.escorted;
  }
  currentRoom(){
    const d=this.currentDungeon(),r=d?.rooms.find(room=>room.key===this.state.run?.room);
    if(!r)return null;
    if(d?.id===lampDungeon&&r.key==='path'&&this.rootImprint()){
      // Same enemies and payouts, a paired formation where either imprint has a use.
      return {...r,waves:false,rewardScale:undefined,name:'拾炭小径 · 回响试印',feature:'荆犬与亡卒一同拦路',
        foes:[{type:'ashbone',x:704,y:435,pack:0},{type:'thornhound',x:773,y:473,pack:0}]};
    }
    if(d?.id===lampDungeon&&r.key===lampRoom&&this.seventhLampHome()){
      // This is a return trip to an evacuated room, not a respawned hostage.
      return {...r,waves:false,rewardScale:undefined,name:'藏灯树洞 · 余响',feature:'留下的白布与伏兵',objects:undefined,escort:undefined,
        foes:[{type:'rootguard',x:755,y:472,pack:0},{type:'cinderbow',x:953,y:397,pack:1}]};
    }
    if(d?.id===bellDungeon&&r.key===bellRoom&&this.bellRollRecovered()&&!this.state.run?.events[bellObject]){
      // Once retrieved, retain the same encounter and room ID without resetting the evidence.
      return {...r,objects:undefined,feature:'已经开启的铅匣'};
    }
    if(r.reinforcements&&this.state.run?.chapterWaves){
      const foes=[...r.foes.map(foe=>({...foe,pack:0})),...r.reinforcements];
      const scale=(stat:'xp'|'reward')=>{
        const sum=(members:typeof foes)=>members.reduce((n,member)=>n+content.enemies[member.type][stat],0);
        return sum(r.foes)/Math.max(1,sum(foes));
      };
      return {...r,foes,waves:true,rewardScale:{xp:scale('xp'),runes:scale('reward')}};
    }
    return r.legacyFoes&&!this.state.run?.chapterOneWaves?{...r,foes:r.legacyFoes,waves:false,rewardScale:undefined}:r;
  }
  currentBook(){return this.state.books[this.state.classId];}
  missionStatus(id:string):MissionStatus{
    const q=content.quests[id];if(!q)return 'locked';
    return this.state.quests[id]||(!q.requires||this.state.quests[q.requires]==='complete'?'available':'locked');
  }
  questText(id:string):string{
    const q=content.quests[id];if(!q)return '';
    const status=this.missionStatus(id);
    if(id===bellQuest){
      const recovered=this.bellRollRecovered();
      if(status==='ready')return recovered
        ?'声誓印已经取下，第十三响原页上还留着二十九个名字。把两样带回灰港交给弦生。'
        :'交声誓印可解封水路；想让弦生同时抄录东岸名单，请先到铅封衣室取原页。交完仍可回访取回原页，但这次抄录不会补做。';
      if(status==='complete'){
        const reason='弦生说：西桥还在过人，东桥却已经塌了。埃瑟让伊瑟尔扣住第十三响，免得人群折向东桥。';
        const consequence=this.state.flags.bellRollFiled===true
          ?'弦生照着原页，把东岸二十九人的名字抄到了另一张纸上。封港链已解，船可以驶向沉月水都。'
          :recovered?'封港链已解。第十三响原页也已找回，东岸二十九人的名字留在你的行囊里。':q.report;
        return reason+consequence;
      }
      if(status==='active'&&recovered)return '第十三响的原页已经找回。穿过无字唱席，把声誓印从伊瑟尔手中取回。';
    }
    if(id==='lantern_book'){
      if(status==='ready')return '你护着阿满到了登船栈桥，也打退了盐灯看守。回灯船市集找织沫交付。';
      if(status==='complete'){
        const st=this.state,scarf=st.inventory.salt_scarf>0&&st.equipment.charm!=='salt_scarf'
          ?' 渡水短巾已入行囊，可按 B 换装。':'';
        const shard=st.claims['quest:lantern_book']&&q.reward.shards?' 这趟报酬另有 '+q.reward.shards+' 枚余铁碎片。':'';
        const price=st.flags.merchantFriend===true?' 行商·九枚按老朋友的价钱收，货品九折。':'';
        return q.report+scarf+shard+price;
      }
    }
    if(id===tideQuest&&this.state.flags[tideFerryHome]===true){
      if(status==='ready')return '无名小码头的灯已经亮起，灯舟直通退潮庭。带着忆誓印回灯船市集，向织沫报告。';
      if(status==='complete')return q.report+' 无名小码头的灯还亮着。织沫从此多留一只空灯舟，等还记得回岸路的人。';
    }
    if(status!=='ready'&&status!=='complete')return q.brief;
    if(status==='ready'&&q.returnObjective)return q.returnObjective;
    if(id!==lampQuest)return q.report;
    if(this.seventhLampHome())return status==='ready'
      ?'小禾沿着白布回到守火庭，第七盏窗灯又亮了。把根誓印带给璃灯。'
      :'第七盏窗灯重新亮起。小禾在窗下替夜归的人系白布，灰港的船也能离岸了。';
    return status==='ready'
      ?'拦路的根断了。可第七扇窗还黑着。把根誓印带给璃灯，也可以回藏灯树洞寻小禾。'
      :'灰港的船已经通行。第七扇窗还黑着，无碍你的行程，但藏灯树洞仍可回访。';
  }
  expeditionBrief(id:string):ExpeditionBrief|null{
    if((id!==lampDungeon&&id!==bellDungeon&&id!==tideDungeon)||!this.canEnter(id))return null;
    if(id===tideDungeon)return {
      title:this.state.flags[tideFerryHome]===true?'无名小码头 · 灯舟已归':'盐闸下门 · 可搭灯舟',
      detail:'上门走碎月水镜，迎两只溺灵和一名飞叉手。下门只有深潮咏者；击败它后走近点亮引渡灯，再走码头下门即可直渡退潮庭。每趟远征都要重新点灯。'
    };
    if(id===lampDungeon){
      if(this.seventhLampHome())return {title:'第七盏灯已点亮',detail:'小禾已回家，不再护送。炭窑上门直达赫尔；下门多打一房，藏灯树洞清场得 2 枚余烬铜扣。'};
      return this.state.clears[id]
        ?{title:'还可找回小禾',detail:'再到废弃炭窑时选下门。清场后打开囚笼、护送小禾，并击败赫尔，她才能回家。'}
        :{title:'炭窑下门 · 可选救援',detail:'上门直达赫尔。下门进藏灯树洞，清场后打开囚笼，护送小禾一程。'};
    }
    if(this.bellRollRecovered())return {
      title:this.state.flags.bellRollFiled===true?'证词已由弦生抄录':'第十三响原页已找回',
      detail:'匣子已经开启。墓市上门回廊清场得 1 枚碎钟片；下门铅封衣室有精英，清场得 2 枚。两路都通无字唱席。'
    };
    return this.state.clears[id]
      ?{title:'还可找回原页',detail:'回到封蜡墓市时选下门。铅封衣室清场后，靠近案台取回原页。'}
      :{title:'墓市下门 · 可取证词',detail:'上门经抄钟回廊。下门进铅封衣室，清场后靠近案台取回原页。'};
  }
  nextMainQuest(){return Object.values(content.quests).find(q=>!q.side&&this.missionStatus(q.id)!=='complete')||null;}
  chapterDialogue(host:string){
    const current=this.nextMainQuest();
    const local=(q:QuestDefinition)=>q.host===host&&q.town===this.state.town;
    const previous=current?.requires?content.quests[current.requires]:undefined;
    const status=current&&this.missionStatus(current.id);
    let line:ChapterLine|undefined;
    let destination:QuestDefinition|undefined;
    if(current&&local(current)&&current.conversation){
      if(status==='available')line=current.conversation.arrive;
      else if(status==='active'||status==='ready')line=current.conversation[status];
    }else if(current&&status==='available'&&previous&&local(previous)&&previous.conversation?.depart){
      line=previous.conversation.depart;
      if(this.atQuestDesk(previous,true,host)&&this.townUnlocked(current.town))destination=current;
    }else{
      const last=Object.values(content.quests).filter(q=>!q.side&&local(q)&&this.missionStatus(q.id)==='complete').at(-1);
      line=last?.id==='q6'&&this.state.ending?content.endings[this.state.ending]?.keeper:last?.conversation?.settled;
    }
    let greeting=typeof line==='string'?line:line?.text;
    if(line&&typeof line!=='string'){
      const recorded='claim' in line?this.state.claims[line.claim]:this.state.flags[line.flag];
      if(recorded===true)greeting=line.whenTrue;
    }
    return {greeting,destination};
  }
  trackedMission(){const q=content.quests[this.state.trackedQuest||''];return q&&!['locked','complete'].includes(this.missionStatus(q.id))?q:this.nextMainQuest();}
  setTownPosition(x:number,y:number,persist=false):void{
    if(this.state.route!=='town'||!Number.isFinite(x+y))return;
    this.state.townPosition={x:Math.min(this.currentTown().width-55,Math.max(55,x)),y:Math.min(536,Math.max(354,y))};if(persist)this.save();
  }
  townUnlocked(id:string){const t=content.towns[id];return !!t&&(!t.requires||this.missionStatus(t.requires)==='complete');}
  travelTown(id:string):boolean{
    if(this.state.route!=='town'||!this.townUnlocked(id))return false;
    this.state.town=id;this.state.townPosition={...content.towns[id].spawn};
    if(!this.state.visitedTowns.includes(id))this.state.visitedTowns.push(id);this.commit();return true;
  }
  atQuestDesk(q:QuestDefinition,delivery=false,host?:string):boolean{
    if(this.state.route!=='town'||this.state.town!==q.town)return false;
    const t=this.currentTown(),p=this.state.townPosition,nearly=(v:{x:number;y:number}|undefined)=>!!v&&Math.hypot(p.x-v.x,(p.y-v.y)*1.35)<125;
    return (host==null||host===q.host)&&nearly(t.peoplePositions[q.host])||!delivery&&q.side&&(host==null||host==='board')&&nearly(t.board);
  }
  acceptQuest(id:string,host?:string):boolean{
    const q=content.quests[id];if(!q||this.missionStatus(id)!=='available'||!this.atQuestDesk(q,false,host))return false;
    // At Chisui's one desk, adding the flag commission isn't permission to
    // replace an already tracked main departure. Explicit tracking still wins.
    const keepMain=id==='banner_hem'&&this.state.trackedQuest==='q4'&&['active','ready'].includes(this.missionStatus('q4'));
    this.state.quests[id]='active';if(!keepMain)this.state.trackedQuest=id;this.mark('interact');this.commit();return true;
  }
  rootImprint(){return selectedRootImprint(this.state);}
  rootImprintOptions():readonly RootImprintOption[]{
    const st=this.state;
    if(!earnedRootImprint(st)||this.rootImprint())return [];
    if(st.route==='results'&&st.result?.dungeon===lampDungeon&&st.result.reason==='victory'&&st.result.first)
      return ROOT_IMPRINTS;
    return this.atQuestDesk(content.quests[lampQuest],true,'keeper')?ROOT_IMPRINTS:[];
  }
  chooseRootImprint(id:string):boolean{
    const option=this.rootImprintOptions().find(candidate=>candidate.id===id);
    if(!option)return false;
    this.state.flags.rootImprint=option.id;
    this.commit();return true;
  }
  reportQuest(id:string,host?:string):boolean{
    const q=content.quests[id],st=this.state,key='quest:'+id;
    if(!q||this.missionStatus(id)!=='ready'||!this.atQuestDesk(q,true,host)||st.claims[key])return false;
    st.claims[key]=true;st.quests[id]='complete';creditXP(st,q.reward.xp);creditRunes(st,q.reward.runes);creditSP(st,q.reward.skillPoints);
    if(q.reward.item)creditItem(st,q.reward.item);if(q.reward.shards)creditItem(st,'forge_shard',q.reward.shards);
    if(id==='lantern_book')st.flags.merchantFriend=true;
    if(id===bellQuest&&this.bellRollRecovered())st.flags.bellRollFiled=true;
    // Filing this quest only redirects the player if their tracked destination is no longer valid.
    st.trackedQuest=this.trackedMission()?.id||null;this.commit();return true;
  }
  trackQuest(id:string):boolean{if(['locked','complete'].includes(this.missionStatus(id)))return false;this.state.trackedQuest=id;this.commit();return true;}
  canEnter(id:string):boolean{const d=content.dungeons[id];return !!d&&this.townUnlocked(d.town)&&['active','ready','complete'].includes(this.missionStatus(d.mission));}
  enterDungeon(id:string,difficulty:Difficulty=this.state.difficulty):boolean{
    if(this.state.route!=='town'||!this.canEnter(id)||!content.difficulties[difficulty])return false;
    return this.startExpedition(content.dungeons[id],difficulty);
  }
  private startExpedition(d:DungeonDefinition,difficulty:Difficulty):boolean{
    const st=this.state,room=d.rooms[0].key;
    st.difficulty=difficulty;st.runCounter++;st.result=null;st.route='dungeon';st.run={id:'run-'+st.runCounter,dungeon:d.id,room,origin:d.town,difficulty,
      ...(d.chapter===1?{chapterOneWaves:true as const}:{chapterWaves:true as const}),entryLevel:st.level,path:[room],visited:[room],slain:{},roomEnemies:{},events:{},escortX:null,checkpoint:null,earned:{xp:0,runes:0,sp:0,drops:{}},maxCombo:0,damageTaken:0,seconds:0};
    this.mark('map');this.commit();return true;
  }
  private allSpawns():EnemySpawn[]{
    const d=this.currentDungeon(),r=this.currentRoom();if(!d||!r)return [];
    const list:EnemySpawn[]=r.foes.map((foe,i)=>({id:r.key+'/mob'+i,definition:content.enemies[foe.type],x:foe.x,y:foe.y,pack:foe.pack,...(r.waves?{wave:true as const}:{}),...(r.reinforcements&&r.waves&&foe.pack===0?{authoredMoves:true as const}:{})}));
    if(r.chief){
      const source=content.enemies[d.boss||d.elite||''];
      // A saved expedition keeps its original encounter contract until the next departure.
      const definition=d.chapter>1&&d.boss&&!this.state.run?.chapterWaves?{...source,graph:undefined}:source;
      list.push({id:r.key+'/chief',definition,x:d.boss?925:792,y:448,pack:0,chief:true});
    }
    return list;
  }
  spawns():EnemySpawn[]{
    const run=this.state.run;if(!run)return [];
    const slain=run.slain[run.room]||[];return this.allSpawns().filter(s=>!slain.includes(s.id));
  }
  recordKill(uid:string,definitionId?:string):boolean{
    const st=this.state,run=st.run,d=this.currentDungeon(),r=this.currentRoom();
    if(!run||!d||!r||st.route!=='dungeon')return false;
    const spawns=this.allSpawns(),spawn=spawns.find(s=>s.id===uid);if(!spawn||definitionId&&spawn.definition.id!==definitionId)return false;
    const slain=run.slain[r.key]||(run.slain[r.key]=[]);if(slain.includes(uid))return false;
    if(r.waves&&spawns.some(s=>s.pack<spawn.pack&&!slain.includes(s.id)))return false;
    slain.push(uid);st.kills++;const e=spawn.definition,bounty=e.boss?d.bossXP:e.xp;
    const difficulty=run.difficulty==='challenge'?1.12:1;
    // Allocate integer rewards by cumulative boundaries so rounding each
    // small payout cannot alter the room's total or depend on kill order.
    const cumulative=(kind:'xp'|'reward',factor:number)=>{
      let prior=0;for(const member of spawns){if(member===spawn)break;prior+=member.definition[kind];}
      return Math.round((prior+e[kind])*factor)-Math.round(prior*factor);
    };
    creditXP(st,r.rewardScale?cumulative('xp',r.rewardScale.xp*difficulty):Math.max(1,Math.floor(bounty*difficulty)),run.earned);
    creditRunes(st,r.rewardScale?cumulative('reward',r.rewardScale.runes):e.reward,run.earned);
    const eliteDrop=e.elite||spawn.chief,secondDrop=slain.length===2;
    if(r.rewardScale&&!r.reinforcements){
      if(slain.length===Math.min(2,spawns.length))creditItem(st,d.salvage,1,run.earned);
      this.commit();return true;
    }
    const reinforcement=r.waves&&r.reinforcements&&spawn.pack>0;
    if(!reinforcement&&(eliteDrop||secondDrop)){
      // The vestment room and rescued Echo have a distinct elite and room
      // drop. Keep both if that elite happens to be the second kill.
      const splitsLoot=(d.id===bellDungeon&&r.key===bellRoom)||(d.id===lampDungeon&&r.key===lampRoom&&this.seventhLampHome());
      const combined=splitsLoot&&eliteDrop&&secondDrop;
      creditItem(st,d.salvage,combined?2:1,run.earned);
    }
    if(r.chief&&!this.spawns().length)this.settle('victory');
    this.commit();return true;
  }
  roomClear():boolean{
    const run=this.state.run,r=this.currentRoom();return !!(run&&r&&!this.spawns().length&&!(r.objects||[]).some(o=>!o.optional&&!run.events[o.id])&&(!r.escort||run.events.escorted));
  }
  doorOpen(key:string):boolean{
    const d=this.currentDungeon(),r=this.currentRoom(),run=this.state.run;
    return !!(d&&r&&run&&this.state.route==='dungeon'&&r.exits.includes(key)&&this.roomClear()&&
      (key!=='chief'||((d.requirements||[]).every(k=>run.events[k])&&
        (d.id!==tideDungeon||r.key!==tideRoom||run.events[tideLamp]===true))));
  }
  enterRoom(key:string,checkpoint?:CombatCheckpoint,back=false):boolean{
    const run=this.state.run,d=this.currentDungeon(),st=this.state;if(!run||!d||st.route!=='dungeon')return false;
    if(back){if(run.path.length<2||run.path.at(-2)!==key)return false;run.path.pop();}
    else {if(!this.doorOpen(key))return false;run.path.push(key);}
    if(!run.visited.includes(key))run.visited.push(key);
    const prior=checkpoint||run.checkpoint;
    if(prior)run.roomEnemies[run.room]=structuredClone(prior.enemies);
    run.room=key;
    const width=d.rooms.find(r=>r.key===key)?.width||1280;
    const shell=prior?.ward;
    const ward=prior&&shell&&prior.player.hp>0&&Number.isFinite(shell.amount)&&Number.isFinite(shell.remaining)&&
      shell.amount>0&&shell.remaining>0?{ward:{amount:shell.amount,remaining:shell.remaining}}:{};
    // Doors change the encounter, not a paid personal shell. Only the exact
    // unspent pool and duration cross; no action, guard timing or room zones.
    run.checkpoint=prior?{...ward,time:0,player:{...prior.player,x:back?width-245:176,y:445,cooldowns:{...prior.player.cooldowns}},enemies:structuredClone(run.roomEnemies[key]||[])}:null;
    this.commit();return true;
  }
  inspectObject(id:string,position?:{x:number;y:number}):boolean{
    const run=this.state.run,o=this.currentRoom()?.objects?.find(v=>v.id===id);
    if(!run||this.state.route!=='dungeon'||!o||run.events[id]||this.spawns().length||position&&Math.hypot(o.x-position.x,(o.y-position.y)*1.5)>115)return false;
    // The ferry requires the actual on-site interaction after clearing the priest.
    if(id===tideLamp&&(!position||!Number.isFinite(position.x)||!Number.isFinite(position.y)))return false;
    if(id===bellObject&&run.dungeon===bellDungeon&&run.room===bellRoom){
      if(this.bellRollRecovered())return false;
      this.state.claims[bellClaim]=true;
      creditItem(this.state,bellProof,1,run.earned);
      creditItem(this.state,'bell_chip',2,run.earned);
    }
    run.events[id]=true;this.commit();return true;
  }
  advanceEscort(dt:number,x:number,y:number,nearbyDanger:boolean):boolean{
    const run=this.state.run,e=this.currentRoom()?.escort;if(!run||!e||this.state.route!=='dungeon'||run.events.escorted)return false;
    if(run.dungeon===lampDungeon&&run.room===lampRoom&&!run.events[lampObject])return false;
    const now=run.escortX??e.start;
    if(nearbyDanger||x<now-65||Math.abs(x-now)>245||Math.abs(y-e.y)>160)return false;
    run.escortX=Math.min(e.end,now+Math.max(0,Math.min(dt,.12))*107);
    if(run.escortX===e.end){run.events.escorted=true;this.commit();}return true;
  }
  updateMetrics(seconds:number,combo:number,damageTaken=0){
    const run=this.state.run;if(!run||this.state.route!=='dungeon')return;
    run.seconds+=Math.max(0,seconds);run.maxCombo=Math.max(run.maxCombo,combo);run.damageTaken+=Math.max(0,damageTaken);this.state.playtime+=Math.max(0,seconds);
  }
  saveCheckpoint(checkpoint:CombatCheckpoint){
    if(this.state.route!=='dungeon'||!this.state.run)return false;
    this.state.run.checkpoint=structuredClone(checkpoint);return this.save();
  }
  checkpoint():CombatCheckpoint|null{return this.state.run?.checkpoint||null;}
  rootImprintTrialChoice():RootImprintId|null{
    const s=this.state,r=s.run;
    return r&&r.dungeon===lampDungeon&&s.runCounter>=2&&r.id==='run-'+s.runCounter&&r.room===rootTrialRoom&&
      r.path.length===1&&r.path[0]===rootTrialRoom&&r.visited.length===1&&r.visited[0]===rootTrialRoom?this.rootImprint():null;
  }
  rootImprintTrialUsed():boolean{
    return !!this.rootImprintTrialChoice()&&this.state.run!.events[rootTrialUse]===true;
  }
  noteRootImprintTrialUse(id:RootImprintId):void{
    if(this.state.route!=='dungeon'||this.rootImprintTrialChoice()!==id||this.rootImprintTrialUsed())return;
    // The next normal checkpoint/kill/retreat saves this with that same run.
    // No separate save or reward for each activation.
    this.state.run!.events[rootTrialUse]=true;
  }
  canFinishRootImprintTrial():boolean{
    return this.state.route==='dungeon'&&!!this.rootImprintTrialChoice()&&this.roomClear();
  }
  finishRootImprintTrial():RunResult|null{
    if(!this.canFinishRootImprintTrial())return null;
    // A receipt detail on the existing run, not an additional victory or payout.
    this.state.run!.events[rootTrialMark]=true;
    return this.finishRun('retreat');
  }
  isRootImprintTrialReceipt():boolean{
    const {route,run,result}=this.state;
    return route==='results'&&result?.reason==='retreat'&&result.runId===run?.id&&
      !!run.events[rootTrialMark]&&!!this.rootImprintTrialChoice();
  }
  private settle(reason:ResultReason):RunResult|null{
    const st=this.state,r=st.run,d=this.currentDungeon();if(!r||!d)return null;
    if(st.route==='results')return st.result;
    if(reason==='victory'&&(!this.currentRoom()?.chief||!this.roomClear()))return null;
    const victory=reason==='victory',first=!!(victory&&!st.claims['first:'+d.id]),bonusXP=victory?(first?d.firstXP:Math.round(d.firstXP*.30)):0,
      bonusRunes=victory?Math.round(d.firstXP*(first?.65:.33)):0;
    if(victory){
      if(st.claims['settled:'+r.id])return st.result;
      st.claims['settled:'+r.id]=true;st.clears[d.id]=(st.clears[d.id]||0)+1;
      creditXP(st,bonusXP,r.earned);creditRunes(st,bonusRunes,r.earned);
      if(first){st.claims['first:'+d.id]=true;creditItem(st,d.firstItem,1,r.earned);}
      if(this.seventhLampRescuedInRun())st.flags[lampHomeFlag]=true;
      // A lit lamp followed by walking back through the mirror isn't a
      // ferry victory. Match the actual last door, not visits or loot.
      if(d.id===tideDungeon&&r.events[tideLamp]===true&&r.path.at(-2)===tideRoom)st.flags[tideFerryHome]=true;
      if(d.boss&&!st.defeated.includes(d.boss)){st.defeated.push(d.boss);creditSP(st,2,r.earned);const relic=content.bosses[d.boss].relic;if(relic)creditItem(st,relic,1,r.earned);}
      // A newly earned turn-in can guide the player; a replay must not replace their tracked expedition.
      if(this.missionStatus(d.mission)==='active'){
        st.quests[d.mission]='ready';st.trackedQuest=d.mission;
      }
      this.mark('result');
    }else if(reason==='death')st.deaths++;
    const grade=!victory?(reason==='death'?'败退':'撤离'):r.damageTaken<=this.getLoadout().stats.maxHp*.35&&r.visited.length>=d.rooms.length-1?'S':r.damageTaken<this.getLoadout().stats.maxHp?'A':'B';
    st.result={...r.earned,drops:{...r.earned.drops},runId:r.id,dungeon:d.id,town:r.origin,reason,grade,first,bonusXP,bonusRunes,
      entryLevel:r.entryLevel,level:st.level,visited:r.visited.length,totalRooms:d.rooms.length,maxCombo:r.maxCombo,damageTaken:r.damageTaken,seconds:r.seconds,mission:d.mission};
    st.route='results';r.checkpoint=null;return st.result;
  }
  finishRun(reason:ResultReason='victory'):RunResult|null{if(this.state.route==='results')return this.state.result;const result=this.settle(reason);if(result)this.commit();return result;}
  private arriveAtExpeditionOrigin(r:Expedition){
    const st=this.state,d=content.dungeons[r.dungeon],town=content.towns[r.origin],pos=town.peoplePositions[content.quests[d.mission].host]||town.spawn;
    st.town=r.origin;st.townPosition={x:pos.x-48,y:pos.y};
    if(!st.visitedTowns.includes(st.town))st.visitedTowns.push(st.town);
  }
  returnTown():boolean{
    const st=this.state,r=st.run;if(st.route!=='results'||!r)return false;
    this.arriveAtExpeditionOrigin(r);st.route='town';st.run=null;st.result=null;this.commit();return true;
  }
  retryRun():boolean{
    const run=this.state.run;
    if(!run||this.state.route!=='results'||!this.canEnter(run.dungeon)||!content.difficulties[run.difficulty])return false;
    // Preserve the last expedition's difficulty. Validate before clearing its result, and save only the new run.
    this.arriveAtExpeditionOrigin(run);
    return this.startExpedition(content.dungeons[run.dungeon],run.difficulty);
  }
  canLearn(id:string):boolean{
    const s=content.skills[id],st=this.state,b=this.currentBook(),rank=b.skills[id]||0;
    return !!(s&&s.classId===st.classId&&rank<s.maxRank&&b.points>=s.cost&&(rank>0||st.level>=s.level&&(!s.requiresBoss||st.defeated.includes(s.requiresBoss))&&(s.prerequisites||[]).every(k=>b.skills[k]>0)));
  }
  learn(id:string,requestedOpenSlot?:number):boolean{
    if(!this.canLearn(id))return false;const s=content.skills[id],b=this.currentBook(),rank=b.skills[id]||0;
    // An explicitly requested slot is part of the deal. If it was filled
    // elsewhere, don't spend a point, replace the occupant or choose another key.
    if(requestedOpenSlot!==undefined&&(!Number.isInteger(requestedOpenSlot)||requestedOpenSlot<0||
      requestedOpenSlot>=b.equipped.length||b.equipped[requestedOpenSlot]!==null||rank>0||!acceptsSkill(requestedOpenSlot,id)))return false;
    b.points-=s.cost;b.skills[id]=rank+1;
    // Normal first learning still fills the first open slot. Rank-ups never move a skill.
    const slot=requestedOpenSlot??b.equipped.findIndex((equipped,i)=>equipped===null&&acceptsSkill(i,id));
    if(rank===0&&s.kind==='active'&&slot>=0&&!b.equipped.includes(id))b.equipped[slot]=id;this.commit();return true;
  }
  equipSkill(id:string|null,slot:number):boolean{
    const b=this.currentBook();if(!acceptsSkill(slot,id)||id!==null&&!b.skills[id])return false;
    const from=id?b.equipped.indexOf(id):-1;if(from>=0&&from!==slot)b.equipped[from]=b.equipped[slot];b.equipped[slot]=id;this.commit();return true;
  }
  saveBuild(slot:number):boolean{return this.build(slot,true);}
  loadBuild(slot:number):boolean{return this.build(slot,false);}
  private build(slot:number,save:boolean):boolean{
    if(!Number.isInteger(slot)||slot<0||slot>2)return false;const b=this.currentBook();
    if(save)b.builds[slot]=[...b.equipped];else{const saved=b.builds[slot];if(!saved)return false;b.equipped=migrateSkillSlots(saved,b.skills);}
    this.commit();return true;
  }
  bookResetRefund():number{
    const b=this.currentBook(),fresh=initialBook(this.state.classId);
    return Object.entries(b.skills).reduce((n,[id,rank])=>n+Math.max(0,rank-(fresh.skills[id]||0))*(content.skills[id]?.cost||1),0);
  }
  canResetBook(retryRunId?:string):boolean{
    const {route,run,result,clears}=this.state;
    if(retryRunId===undefined)return route==='town';
    // This is the unresolved first Q2, with a real retryable loss receipt.
    // Opening a normal skill book, a later replay, or a live room never qualifies.
    return route==='results'&&run?.id===retryRunId&&result?.runId===retryRunId&&
      run.dungeon===bellDungeon&&result.dungeon===bellDungeon&&result.reason!=='victory'&&
      !clears[bellDungeon]&&this.missionStatus(bellQuest)==='active'&&this.canEnter(bellDungeon);
  }
  resetBook(retryRunId?:string):boolean{
    if(!this.canResetBook(retryRunId))return false;
    const b=this.currentBook(),fresh=initialBook(this.state.classId),points=b.points+this.bookResetRefund();
    Object.assign(b,{skills:fresh.skills,equipped:fresh.equipped,points,builds:[null,null,null]});this.commit();return true;
  }
  switchClass(id:ClassId):boolean{if(this.state.route!=='town'||!classIds.includes(id))return false;this.state.classId=id;this.commit();return true;}
  equipItem(id:string|null):boolean{
    const st=this.state,b=this.currentBook();if(id==null){st.equipment.charm=null;this.commit();return true;}
    const item=content.items[id];if(!item||!st.inventory[id]||item.classId&&item.classId!==st.classId)return false;
    if(item.kind==='weapon')b.weapon=id;else if(item.kind==='armor')st.equipment.armor=id;else if(item.kind==='talisman')st.equipment.charm=id;else return false;
    this.commit();return true;
  }
  price(id:string,vendor='merchant'){const item=content.items[id];return item?Math.floor((item.price||0)*(vendor==='merchant'&&this.state.flags.merchantFriend===true ? .9 : 1)):0;}
  buy(id:string,vendor='merchant'):boolean{
    const st=this.state,item=content.items[id],npc=content.npcs[vendor],price=this.price(id,vendor);
    if(st.route!=='town'||!this.currentTown().people.includes(vendor)||!npc?.shop?.includes(id)||!item||!price||st.runes<price||item.requiresBoss&&!st.defeated.includes(item.requiresBoss)||item.effect==='flask'&&st.maxFlasks>=7)return false;
    if(!creditItem(st,id))return false;creditRunes(st,-price);if(item.effect==='flask')st.maxFlasks++;this.commit();return true;
  }
  sell(id:string):boolean{
    const item=content.items[id],st=this.state;if(st.route!=='town'||!item?.sell||!st.inventory[id])return false;
    st.inventory[id]--;creditRunes(st,item.sell);this.commit();return true;
  }
  useItem(id:string,apply?:(effect:string,power:number)=>boolean):boolean{
    const item=content.items[id],st=this.state;if(item?.kind!=='consumable'||!st.inventory[id])return false;
    if(item.effect==='runes')creditRunes(st,item.power||0);else if(!apply?.(item.effect||'',item.power||0))return false;
    st.inventory[id]--;this.commit();return true;
  }
  forgeCost(kind:ForgeKind):number{return Math.floor(({weapon:200,armor:180,flask:250}[kind])*Math.pow(({weapon:1.5,armor:1.45,flask:1.58}[kind]),this.state.forge[kind]));}
  upgrade(kind:ForgeKind):boolean{const st=this.state,cost=this.forgeCost(kind);if(st.route!=='town'||st.forge[kind]>=({weapon:12,armor:10,flask:8}[kind])||!creditRunes(st,-cost))return false;st.forge[kind]++;this.commit();return true;}
  craft(id:string):boolean{
    const st=this.state,r=content.recipes[id];if(st.route!=='town'||!r||st.claims['craft:'+id]||st.inventory[r.output]||!st.defeated.includes(r.requiresBoss)||(st.inventory.forge_shard||0)<r.shards||st.runes<r.runes)return false;
    creditRunes(st,-r.runes);st.inventory.forge_shard-=r.shards;creditItem(st,r.output);st.claims['craft:'+id]=true;this.commit();return true;
  }
  resolveChronicle(id:string,choice:string):boolean{
    const c=content.chronicles.find(v=>v.id===id),st=this.state,key='chronicle_'+id;
    if(!c||c.requiresBoss&&!st.defeated.includes(c.requiresBoss)||st.flags[key]||!c.choices.some(v=>v.id===choice))return false;
    st.flags[key]=choice;this.commit();return true;
  }
  replyToNPC(id:string,choice:string):boolean{
    const n=content.npcs[id],st=this.state,b=n?.branches?.find(v=>v.id===choice);if(st.route!=='town'||!this.currentTown().people.includes(id)||!b||st.flags['choice_'+id]||b.requiresBoss&&!st.defeated.includes(b.requiresBoss))return false;
    st.flags['choice_'+id]=choice;st.flags[b.flag]=true;this.commit();return true;
  }
  claimNames():boolean{
    const st=this.state,q=content.npcs.wanderer.sideQuest;if(!q||st.route!=='town'||!this.currentTown().people.includes('wanderer')||st.claims['names']||!q.requires.every(id=>st.defeated.includes(id)))return false;
    st.claims.names=true;creditRunes(st,q.reward.runes);creditSP(st,q.reward.skillPoints);creditXP(st,560);this.commit();return true;
  }
  epilogue():string[]{
    const st=this.state,ending=content.endings[st.ending||''];if(!ending)return [];
    const lines=[...ending.text];
    for(const c of content.chronicles){const choice=st.flags['chronicle_'+c.id];if(typeof choice==='string'&&content.chronicleAftermath[c.id]?.[choice])lines.push(content.chronicleAftermath[c.id][choice]);}
    for(const [id,line] of Object.entries(content.contractAftermath))if(this.missionStatus(id)==='complete')lines.push(line);
    return lines;
  }
  chooseEnding(id:string):boolean{
    if(this.state.ending||!content.endings[id]||this.missionStatus('q6')!=='complete'||this.state.town!=='sanctuary'||this.state.route!=='town')return false;
    // An ending choice writes only the ending and revision on an untouched old save.
    // Its hotbar is already migrated in memory and will persist at the next checkpoint.
    const original=this.loadedRecord;
    if(original&&original.revision===this.state.revision&&this.storage){
      const latest=readRaw(this.storage,SAVE_KEY);
      if(JSON.stringify(latest)!==JSON.stringify(original))return false;
      const revision=this.state.revision+1;
      if(!writeSave({...original,ending:id,revision},this.storage))return false;
      this.state={...this.state,ending:id,revision};this.loadedRecord=undefined;
      for(const fn of this.listeners)fn();
    }else{this.state.ending=id;this.commit();}
    return true;
  }
  setSettings(settings:Partial<VisualSettings>){this.state.settings={...this.state.settings,...settings};this.commit();}
  private mark(id:string){if(!this.state.tutorial.includes(id))this.state.tutorial.push(id);}
  markTutorial(id:string){if(!content.tutorial.some(t=>t.id===id)||this.state.tutorial.includes(id))return;this.mark(id);this.commit();}
}
