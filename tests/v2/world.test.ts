/** Domain boundary tests replay authoritative combat events. These do not represent playable browser runs. */
import {describe,it,expect} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content,validateContent} from '../../src/data/content';
import {creditXP,freshState,xpNeeded} from '../../src/domain/progression';
import {restoreCampaign} from '../../src/save/migrate';
import {LEGACY_KEY,SAVE_KEY} from '../../src/save/storage';
import {aftershockTimeline,ritualTimeline} from '../../src/game/ai/rituals';
import {EnemyDirector} from '../../src/game/ai/EnemyDirector';
import type {ClassId,CombatCheckpoint,AIObservation,ActorViewState} from '../../src/shared/types';

function memory(){const map=new Map<string,string>();return {getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},map};}
function issue(c:Campaign,id:string){
  const q=content.quests[id],town=content.towns[q.town];if(c.state.town!==q.town)expect(c.travelTown(q.town)).toBe(true);
  const npc=town.peoplePositions[q.host];c.setTownPosition(npc.x-20,npc.y);
  expect(c.acceptQuest(id,q.host)).toBe(true);
  expect(c.acceptQuest(id,q.host)).toBe(false);
}
function run(c:Campaign,id:string){
  const d=content.dungeons[id];expect(c.enterDungeon(id,'standard')).toBe(true);
  const seen=new Set<string>();
  while(c.state.route==='dungeon'&&seen.size<=d.rooms.length){
    const r=c.currentRoom()!;seen.add(r.key);
    for(const foe of c.spawns()){expect(c.recordKill(foe.id,foe.definition.id)).toBe(true);expect(c.recordKill(foe.id,foe.definition.id)).toBe(false);}
    if(c.state.result)break;
    for(const o of r.objects||[]){expect(c.inspectObject(o.id,{x:0,y:0})).toBe(false);expect(c.inspectObject(o.id,o)).toBe(true);}
    if(r.escort){
      const e=r.escort;expect(c.advanceEscort(.1,e.start,e.y,true)).toBe(false);expect(c.advanceEscort(.1,e.start-300,e.y,false)).toBe(false);
      for(let n=0;n<130&&!c.state.run?.events.escorted;n++)c.advanceEscort(.1,(c.state.run?.escortX??e.start)+30,e.y,false);
      expect(c.state.run?.events.escorted).toBe(true);
    }
    const exits=r.exits.filter(k=>c.doorOpen(k));
    const next=exits.find(k=>k!=='chief'&&!seen.has(k))||exits.find(k=>k==='chief')||exits[0];expect(next).toBeTruthy();
    expect(c.enterRoom(next)).toBe(true);
  }
  expect(c.state.route).toBe('results');return c.state.result!;
}
function deliver(c:Campaign,id:string){
  const q=content.quests[id];expect(c.returnTown()).toBe(true);expect(c.reportQuest(id,q.host)).toBe(true);expect(c.reportQuest(id,q.host)).toBe(false);
}
describe('正式内容与领域事务',()=>{
  it('索引60技能、4城6地区12副本48房；每个房间都有图、合法出口和敌人',()=>{
    expect(validateContent()).toEqual([]);expect(Object.keys(content.skills)).toHaveLength(60);expect(Object.keys(content.towns)).toHaveLength(4);
    expect(Object.keys(content.regions)).toHaveLength(6);const ds=Object.values(content.dungeons);expect(ds).toHaveLength(12);expect(ds.flatMap(d=>d.rooms)).toHaveLength(48);
    for(const d of ds){expect(content.towns[d.town].people).toContain(content.quests[d.mission].host);for(const r of d.rooms)expect(r.foes.length||r.objects?.length||r.escort||r.chief).toBeTruthy();}
  });
  it.each(['swordsman','mage'] as ClassId[])('首次通关 %s 获得其自身两项传承，可以替换普通槽和存三套配装',id=>{
    const storage=memory(),c=Campaign.create(id,'standard',storage);
    expect(c.enterDungeon('rootcourt')).toBe(false);issue(c,'q1');
    const first=run(c,'rootcourt');expect(first.first).toBe(true);expect(first.xp).toBeGreaterThan(300);expect(c.missionStatus('q1')).toBe('ready');
    const prior=JSON.stringify(c.state);c.finishRun();expect(JSON.stringify(c.state)).toBe(prior);
    deliver(c,'q1');expect(c.state.level).toBeGreaterThanOrEqual(3);expect(c.state.level).toBeLessThanOrEqual(5);expect(c.townUnlocked('greyharbor')).toBe(true);
    const newSkills=Object.values(content.skills).filter(s=>s.classId===id&&s.kind==='active'&&!c.currentBook().skills[s.id]&&c.canLearn(s.id)).slice(0,2);
    expect(newSkills.length).toBe(2);for(const [i,s] of newSkills.entries()){expect(c.learn(s.id)).toBe(true);expect(c.equipSkill(s.id,2+i)).toBe(true);}
    for(let i=0;i<3;i++)expect(c.saveBuild(i)).toBe(true);
    const loaded=Campaign.load(storage)!;expect(loaded.currentBook().equipped.slice(2,4)).toEqual(newSkills.map(s=>s.id));expect(loaded.loadBuild(2)).toBe(true);
    const repeat=run(loaded,'rootcourt');expect(repeat.first).toBe(false);expect(repeat.bonusXP).toBeLessThan(first.bonusXP);expect(loaded.state.inventory.rootseal).toBe(1);
    expect(loaded.state.inventory.camp_clasp).toBe(1);loaded.returnTown();expect(loaded.reportQuest('q1')).toBe(false);
  });
  it('同档12条任务、12个首通、六位Boss、两类商人和最终选择',()=>{
    const c=Campaign.create('mage','standard',memory());let earned=0;
    for(const d of Object.values(content.dungeons)){
      issue(c,d.mission);const result=run(c,d.id);earned+=result.xp;deliver(c,d.mission);
      const st=c.state,old=st.runes;expect(c.sell(d.salvage)).toBe(true);expect(st.runes).toBe(old+content.items[d.salvage].sell!);
    }
    expect(earned).toBeGreaterThan(7000);expect(c.state.defeated).toHaveLength(6);expect(Object.keys(c.state.clears)).toHaveLength(12);
    expect(Object.values(content.quests).every(q=>c.missionStatus(q.id)==='complete')).toBe(true);
    for(const town of Object.values(content.towns)){
      expect(c.travelTown(town.id)).toBe(true);const old=c.state.runes;expect(c.buy('stamina_leaf','merchant')).toBe(true);expect(c.state.runes).toBeLessThan(old);
      expect(c.upgrade('weapon')).toBe(true);expect(c.switchClass('swordsman')).toBe(true);expect(c.switchClass('mage')).toBe(true);
    }
    expect(c.craft('river_temper')).toBe(true);expect(c.craft('river_temper')).toBe(false);expect(c.craft('first_star')).toBe(true);
    expect(c.equipItem('river_sword')).toBe(false);expect(c.equipItem('star_staff')).toBe(true);expect(c.getLoadout().weaponName).toBe('初星');
    c.travelTown('sanctuary');expect(c.resolveChronicle('third_wick','cloth')).toBe(true);expect(c.resolveChronicle('third_wick','oil')).toBe(false);
    expect(c.chooseEnding('break')).toBe(true);expect(c.chooseEnding('rekindle')).toBe(false);expect(c.epilogue().some(s=>s.includes('白布'))).toBe(true);
  });
  it('死亡、撤退留住货币和XP；结果跨刷新幂等，下一实例可重新刷',()=>{
    const store=memory();let c=Campaign.create('swordsman','standard',store);issue(c,'q1');c.enterDungeon('rootcourt');
    const foe=c.spawns()[0];c.recordKill(foe.id,foe.definition.id);const {runes,xp}=c.state;
    const result=c.finishRun('death')!;expect(result.reason).toBe('death');expect(result.bonusXP).toBe(0);expect(c.state.runes).toBe(runes);expect(c.state.xp).toBe(xp);
    c=Campaign.load(store)!;expect(c.state.route).toBe('results');expect(c.finishRun('death')).toEqual(result);expect(c.state.deaths).toBe(1);
    expect(c.returnTown()).toBe(true);expect(c.state.town).toBe('sanctuary');expect(c.missionStatus('q1')).toBe('active');
    expect(c.enterDungeon('rootcourt')).toBe(true);expect(c.spawns()).toHaveLength(6);c.finishRun('retreat');expect(c.state.runes).toBe(runes);expect(c.retryRun()).toBe(true);
  });
  it('房间检查点保留受伤敌人、玩家药瓶和小数冷却；换房继承资源',()=>{
    const store=memory(),c=Campaign.create('mage','standard',store);issue(c,'q1');c.enterDungeon('rootcourt');
    const foes=c.spawns(),p={x:565,y:452,hp:91,stamina:45.2,mana:36.8,flasks:1,cooldowns:{cinder_bolt:.78}};
    const cp:CombatCheckpoint={time:7.3,player:p,enemies:foes.map(f=>({uid:f.id,hp:23,x:f.x,y:f.y,phase:1,dead:false}))};
    c.saveCheckpoint(cp);const restored=Campaign.load(store)!;expect(restored.checkpoint()).toEqual(cp);expect(restored.doorOpen('kiln')).toBe(false);
    for(const e of restored.spawns())restored.recordKill(e.id);
    expect(restored.enterRoom('kiln',cp)).toBe(true);expect(restored.checkpoint()?.player.hp).toBe(91);expect(restored.checkpoint()?.player.flasks).toBe(1);
    expect(restored.checkpoint()?.player.cooldowns).toEqual({cinder_bolt:.78});expect(restored.checkpoint()?.enemies).toEqual([]);
  });
  it('受伤敌人随实例保存，撤回前房与读档后再进入也保留其血量和站位',()=>{
    const store=memory(),c=Campaign.create('swordsman','standard',store);
    issue(c,'q1');c.enterDungeon('rootcourt');
    for(const foe of c.spawns())c.recordKill(foe.id,foe.definition.id);
    expect(c.enterRoom('kiln')).toBe(true);
    const enemies=c.spawns().map(foe=>({uid:foe.id,hp:19,x:foe.x+18,y:340,phase:1,dead:false}));
    const cp:CombatCheckpoint={time:4.8,player:{x:116,y:339,hp:106,stamina:76,mana:0,flasks:2,cooldowns:{}},enemies};
    expect(c.enterRoom('path',cp,true)).toBe(true);
    const loaded=Campaign.load(store)!;expect(loaded.enterRoom('kiln',loaded.checkpoint()!)).toBe(true);
    expect(loaded.checkpoint()?.enemies).toEqual(enemies);expect(loaded.checkpoint()?.player.hp).toBe(106);
    loaded.saveCheckpoint(cp);expect(Campaign.load(store)!.checkpoint()?.player.y).toBe(339);
  });
  it('统一经验入口保留连续升级后的余量，封顶后两职业SP只增加一次',()=>{
    const st=freshState();expect([1,2,3].map(xpNeeded)).toEqual([100,140,200]);expect(creditXP(st,465)).toBe(3);expect(st.xp).toBe(25);
    expect(st.books.swordsman.points).toBe(5);expect(st.books.mage.points).toBe(5);creditXP(st,1e8);const points=st.books.mage.points;
    expect(st.level).toBe(40);expect(st.xp).toBe(0);creditXP(st,900);expect(st.books.mage.points).toBe(points);
  });
});
describe('旧档迁移（明确构造旧结构的单元夹具）',()=>{
  it('已领取旧任务不会重复发奖，遗烬只归还一次，备份旧档保持原文',()=>{
    const storage=memory(),legacy={version:1,classId:'mage',level:4,xp:411,runes:180,skillPoints:4,defeated:['rootwarden'],region:'ashwood',
      inventory:{camp_clasp:1},equipment:{weapon:'pilgrim_staff',charm:'camp_clasp'},flags:{quest_q1:true},bloodstain:{runes:97}};
    const raw=JSON.stringify(legacy);storage.setItem(LEGACY_KEY,raw);storage.setItem(SAVE_KEY,'broken-save}');
    const migrated=Campaign.load(storage)!;expect(migrated.state.runes).toBe(277);expect(migrated.state.equipment.charm).toBe('camp_clasp');
    expect(migrated.missionStatus('q1')).toBe('complete');expect(migrated.state.clears.rootcourt).toBe(1);expect(migrated.townUnlocked('greyharbor')).toBe(true);
    expect(Campaign.load(storage)!.state.runes).toBe(277);expect(storage.getItem(LEGACY_KEY)).toBe(raw);expect([...storage.map.keys()].some(k=>k.includes('recovery_'))).toBe(true);
  });
  it('上一轮结算中断保持可交任务和余额，正常中途旧房间可保留死亡槽位',()=>{
    const raw={version:1,classId:'swordsman',level:3,xp:51,runes:312,skillPoints:4,defeated:['rootwarden'],flags:{mission_q1:'ready'},journey:{
      schema:1,serial:2,town:'sanctuary',clears:{rootcourt:1},run:{serial:2,dungeon:'rootcourt',room:'chief',origin:'sanctuary',difficulty:'standard',level:1,
        visited:['path','kiln','chief'],path:['path','kiln','chief'],slain:{chief:['chief']},events:{},earned:{xp:200,runes:312,sp:2},settlement:{first:true,bonusXP:98,bonusRunes:64,level:3}}}};
    const st=restoreCampaign(null,raw)!;expect(st.route).toBe('results');expect(st.quests.q1).toBe('ready');expect(st.runes).toBe(312);expect(st.run?.slain.chief).toEqual(['chief/chief']);
  });
});
describe('敌群令牌与六首领仪式',()=>{
  it('同时提交的近战攻击受限，攻击命令携带早于释放的锁定坐标，重复种子重现顺序',()=>{
    const actor=(uid:string,x:number,y:number):ActorViewState=>({uid,definitionId:'ashbone',x,y,z:0,pose:'idle',action:null,dir:-1,dead:false,stagger:0,phase:1,boss:false} as ActorViewState);
    const enemies=[actor('a',680,445),actor('b',795,454),actor('c',770,457)],player=actor('player',740,445);
    const sample=()=>{const director=new EnemyDirector(93);const out:string[]=[];for(let t=0;t<100;t++){
      for(const self of enemies){const o:AIObservation={self,player,allies:enemies,width:1280,time:t/60,dt:1/60,difficulty:'explore',threats:[]};
        const intent=director.decide(o,content.enemies.ashbone);if(intent.attack){out.push(t+' '+self.uid);expect(intent.target).toEqual({x:740,y:445});}}
    }return out;};
    const first=sample();expect(first.length).toBeGreaterThan(0);expect(first).toEqual(sample());
    expect(first.length).toBeLessThanOrEqual(2);
  });
  it('六份战术得到各自实际几何，返潮安全眼、霜旗通道、断链、逆序脚印与可攻根结分立',()=>{
    const a={x:600,y:445},b={x:790,y:462},go=(id:string)=>ritualTimeline(id,a,b,1420,1);
    expect(Object.values(content.enemies).every(e=>e.moves.length>=2)).toBe(true);
    const echoes=aftershockTimeline('tidepriest-0',a,1420);expect(echoes.map(e=>e.x)).toEqual([522,678]);expect(echoes[1].at).toBeGreaterThan(echoes[0].at);
    expect(go('root').some(x=>x.kind==='anchor')).toBe(true);expect(go('bells').map(x=>x.kind)).toEqual(['ring','circle']);
    expect(ritualTimeline('bells',a,b,1420,1,[],2).map(x=>x.kind)).toEqual(['ring','circle','ring']);
    expect(go('tide').filter(x=>x.kind==='safe')).toHaveLength(1);expect(go('ranks').filter(x=>x.kind==='line')).toHaveLength(4);
    const latch=go('chain').find(beat=>beat.kind==='safe')!;
    expect(ritualTimeline('chain',a,latch,1420,1).find(beat=>beat.kind==='line')?.damageScale).toBe(0);
    expect(ritualTimeline('chain',a,{x:680,y:380},1420,1).find(beat=>beat.kind==='line')!.damageScale).toBeGreaterThan(0);
    const tracks=[{x:490,y:390},{x:620,y:440},{x:760,y:485}];
    expect(ritualTimeline('echoes',a,b,1420,1,tracks).map(x=>x.x)).toEqual([760,620,490]);
  });
});
