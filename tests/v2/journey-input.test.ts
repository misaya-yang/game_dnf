/** Deterministic action-input journeys. Rendering, DOM focus and actual walking through Phaser trigger bodies are tested separately. */
import {describe,expect,it} from 'vitest';
import {existsSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {CampaignState} from '../../src/domain/types';
import {SAVE_KEY} from '../../src/save/storage';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {EMPTY_INPUT,type ActorViewState,type ClassId,type CombatSnapshot,type InputFrame,type PlayerLoadout} from '../../src/shared/types';

const dt=1/60;
const nearestSign=(d:number,margin:number)=>Math.abs(d)>margin?Math.sign(d):0;
const sign=(v:number)=>v<0?-1:1;
function memory(){
  const entries=new Map<string,string>(),folder=process.env.ASHEN_WORLD_RENDER_SAVES;
  // An opt-in observer copies bytes that the real save system has just written.
  // The browser regression uses these unmodified, normally earned checkpoints.
  return {getItem:(key:string)=>entries.get(key)??null,setItem:(key:string,value:string)=>{
    entries.set(key,value);
    if(!folder||key!==SAVE_KEY)return;
    const st=JSON.parse(value) as CampaignState,run=st.run;
    let name:string;
    if(st.route==='town')name='town.'+st.town;
    else if(st.route==='dungeon'&&run){
      const room=content.dungeons[run.dungeon].rooms.find(r=>r.key===run.room)!;
      const dead=run.slain[room.key]?.length??0,total=room.foes.length+Number(!!room.chief);
      if(dead>0&&dead<total)return;
      name=run.dungeon+'.'+room.key+(total>0&&dead===total?'.clear':'.entry');
    }else return;
    const path=join(folder,st.classId+'.'+name+'.json');
    if(!existsSync(path))writeFileSync(path,value,'utf8');
  }};
}

interface Summary {room:string;seconds:number;taken:number;hitsTaken:number;heals:number;hp:number;flasks:number;outcome:string;phase:number;
  strikes:Map<string,number>;hits:Map<string,number>;windups:Map<string,number>;dodges:number}
interface Aim {x:number;y:number;light:boolean}
type PlayStyle='adaptive'|'standing';

/** Reads visible positions/tells every 200–250 ms. Some warning samples are ignored, and the actor must finish/cancel its current action normally. */
class Controller {
  private frame=0;private nextObservation=0;private observation=0;private aim:Aim={x:0,y:0,light:false};
  private lockFeet=false;private skillCursor=0;private untilDodge=0;
  constructor(private readonly seed:number,private readonly style:PlayStyle,private readonly priority:string[]){}
  input(s:CombatSnapshot,book:PlayerLoadout,summary:Summary):InputFrame{
    const frame=this.frame++;
    if(frame<this.nextObservation)return {...EMPTY_INPUT,...this.aim,light:false};
    this.observation++;this.nextObservation=frame+12+(this.seed+this.observation)%4;
    const p=s.player,mage=book.classId==='mage';
    const distance=(e:ActorViewState)=>Math.hypot(e.x-p.x,(e.y-p.y)*1.45);
    const foe=s.enemies.filter(v=>!v.dead).sort((a,b)=>Number(!!b.statuses.anchor)-Number(!!a.statuses.anchor)||distance(a)-distance(b))[0];
    if(!foe){this.aim={x:0,y:0,light:false};return {...EMPTY_INPUT};}
    const dx=foe.x-p.x,dy=foe.y-p.y,ax=Math.abs(dx),ay=Math.abs(dy),reach=mage?347:78;
    if(ax<=reach+15&&ay<=35)this.lockFeet=true;
    if(this.style==='standing'&&this.lockFeet){this.aim={x:0,y:0,light:true};return {...EMPTY_INPUT,...this.aim,lightPressed:true,heal:p.hp<p.maxHp*.45&&p.flasks>0};}

    let x=ax>reach?sign(dx):0,y=nearestSign(dy,11);
    if(!x&&ax>9&&p.dir!==sign(dx))x=sign(dx);
    const light=ax<(mage?445:116)&&ay<55;
    this.aim={x,y,light};
    const direct:InputFrame={...EMPTY_INPUT,...this.aim,lightPressed:light};
    if(p.hp<p.maxHp*.42&&p.flasks>0&&!p.cooldowns.heal){direct.heal=true;return direct;}
    if(this.style==='standing')return direct;

    const danger=s.enemies.find(e=>!e.dead&&e.action?.phase==='startup'&&e.action.elapsed>.22&&
      e.action.startup-e.action.elapsed<.37&&((Math.abs(e.x-p.x)<230&&Math.abs(e.y-p.y)<58)||
      e.action.kind==='slam'||e.action.kind==='bolt'||e.action.kind==='beam'));
    if(danger&&frame>this.untilDodge&&(this.observation+this.seed)%5!==0&&p.stamina>22){
      this.untilDodge=frame+42;direct.x=0;direct.y=p.y>450?-1:1;direct.light=false;direct.lightPressed=false;direct.dodge=true;
      this.aim={x:0,y:direct.y,light:false};return direct;
    }
    if(p.action&&p.action.phase!=='recovery')return direct;
    const order=[...this.priority.filter(id=>!summary.hits.has(id)),
      ...Array.from({length:book.equipped.length},(_,i)=>book.equipped[(i+this.skillCursor)%book.equipped.length])];
    for(const id of order){
      if(!id||p.cooldowns[id]>0)continue;
      const slot=book.equipped.indexOf(id),skill=content.skills[id];
      if(slot<0||!skill||['blink','ward','heal','counter'].includes(skill.effect))continue;
      const resource=mage?p.mana:p.stamina,cost=mage?skill.mana??12:skill.stamina??15;
      if(resource<cost+(mage?3:13))continue;
      const range=(skill.range??150)*(['dash','slash','launch'].includes(skill.effect)?.80:.86);
      if((ax>range||ay>(skill.effect==='blades'?75:40)))continue;
      if(p.dir!==sign(dx))direct.x=sign(dx);
      direct.skill=slot;this.skillCursor=(slot+1)%book.equipped.length;return direct;
    }
    return direct;
  }
}

function newRoom(c:Campaign,seed:number){
  const room=c.currentRoom()!;
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,difficulty:c.state.difficulty,seed,
    spawn:{x:176,y:445}});
  const checkpoint=c.checkpoint();if(checkpoint)sim.restore(checkpoint);
  return sim;
}
function tally(m:Map<string,number>,k:string){m.set(k,(m.get(k)||0)+1);}
function advance(c:Campaign,sim:CombatSystem,keys:InputFrame,rec:Summary){
  sim.update(dt,keys);const s=sim.snapshot;let damage=0;const events=sim.drainEvents();
  for(const ev of events){
    if(ev.type==='hit'&&ev.targetId==='player'){damage+=ev.amount||0;rec.taken+=ev.amount||0;rec.hitsTaken++;}
    if(ev.type==='hit'&&ev.actorId==='player'&&ev.moveId)tally(rec.hits,ev.moveId);
    if(ev.type==='action'&&ev.actorId==='player'&&ev.phase==='strike'&&ev.moveId){
      tally(rec.strikes,ev.moveId);if(['dodge','mage_blink'].includes(ev.moveId))rec.dodges++;
    }
    if(ev.type==='action'&&ev.actorId!=='player'&&ev.phase==='windup'&&ev.moveId)tally(rec.windups,ev.moveId);
    if(ev.type==='heal'&&ev.actorId==='player')rec.heals++;
    if(ev.type==='phase')rec.phase=Math.max(rec.phase,Number(ev.phase)||1);
  }
  c.updateMetrics(dt,s.combo,damage);
  for(const ev of events){
    if(ev.type==='kill'&&ev.targetId&&!s.enemies.find(e=>e.uid===ev.targetId)?.statuses.temporary){
      if(!c.recordKill(ev.targetId,String(ev.data?.definitionId)))throw Error('Unrecognized combat kill '+ev.targetId);
      sim.applyLoadout(c.getLoadout());
    }
    if(ev.type==='player-death')c.finishRun('death');
  }
  rec.seconds+=dt;rec.hp=s.player.hp;rec.flasks=s.player.flasks;
}
function walk(c:Campaign,sim:CombatSystem,rec:Summary,target:{x:number;y:number},tolerance=18){
  for(let n=0;n<900;n++){
    const p=sim.snapshot.player,dx=target.x-p.x,dy=target.y-p.y;
    if(Math.abs(dx)<=tolerance&&Math.abs(dy)<=tolerance)return;
    advance(c,sim,{...EMPTY_INPUT,x:nearestSign(dx,8),y:nearestSign(dy,7)},rec);
  }
  throw Error('Door/object could not be approached in '+rec.room);
}

function fightRoom(c:Campaign,seed:number,style:PlayStyle='adaptive',priority:string[]=[],wanted:readonly string[]=[]):Summary{
  const room=c.currentRoom()!,sim=newRoom(c,seed),controller=new Controller(seed,style,priority);
  let book=c.getLoadout();
  const unsubscribe=c.subscribe(()=>{book=c.getLoadout();});
  const rec:Summary={room:room.key,seconds:0,taken:0,hitsTaken:0,heals:0,hp:0,flasks:0,outcome:'timeout',phase:1,
    strikes:new Map(),hits:new Map(),windups:new Map(),dodges:0};
  for(let tick=0;tick<60*110;tick++){
    advance(c,sim,controller.input(sim.snapshot,book,rec),rec);
    if(c.state.result||sim.snapshot.complete||!sim.snapshot.enemies.some(e=>!e.dead)){rec.outcome=c.state.result?.reason||'clear';break;}
  }
  if(rec.outcome==='clear'){
    for(const item of (room.objects||[]).filter(o=>!c.state.run?.events[o.id])){walk(c,sim,rec,item);expect(c.inspectObject(item.id,sim.snapshot.player)).toBe(true);}
    if(room.escort){
      const escort=room.escort;
      walk(c,sim,rec,{x:escort.start+20,y:escort.y});
      for(let n=0;n<1200&&!c.state.run!.events.escorted;n++){
        const p=sim.snapshot.player,x=c.state.run!.escortX??escort.start;
        advance(c,sim,{...EMPTY_INPUT,x:nearestSign(x+40-p.x,12),y:nearestSign(escort.y-p.y,14)},rec);
        c.advanceEscort(dt,p.x,p.y,sim.snapshot.enemies.some(e=>!e.dead&&Math.abs(e.x-x)<220));
      }
      expect(c.state.run!.events.escorted).toBe(true);
    }
    const exits=room.exits.filter(id=>c.doorOpen(id)),next=exits.find(id=>wanted.includes(id)&&!c.state.run!.visited.includes(id))||exits.find(id=>id!=='chief'&&!c.state.run!.visited.includes(id))||exits.find(id=>id==='chief')||exits[0];
    if(!next)throw Error('No open exit in '+room.key);
    const branch=room.exits.indexOf(next);
    walk(c,sim,rec,{x:sim.width-116,y:room.exits.length>1?(branch?506:395):447},36);
    expect(c.enterRoom(next,sim.checkpoint())).toBe(true);
  }
  unsubscribe();sim.dispose();return rec;
}
function refreshDuringFight(c:Campaign,storage:ReturnType<typeof memory>,seed:number,arts:string[]){
  const sim=newRoom(c,seed),controller=new Controller(seed,'adaptive',arts);
  const rec:Summary={room:c.currentRoom()!.key,seconds:0,taken:0,hitsTaken:0,heals:0,hp:0,flasks:0,outcome:'checkpoint',phase:1,
    strikes:new Map(),hits:new Map(),windups:new Map(),dodges:0};
  let injured:ActorViewState|undefined;
  for(let n=0;n<900&&!injured;n++){
    advance(c,sim,controller.input(sim.snapshot,c.getLoadout(),rec),rec);
    injured=sim.snapshot.enemies.find(e=>!e.dead&&e.hp<e.maxHp);
  }
  expect(injured).toBeTruthy();
  const before=sim.checkpoint();expect(c.saveCheckpoint(before)).toBe(true);sim.dispose();
  const loaded=Campaign.load(storage)!;expect(loaded.checkpoint()).toEqual(before);
  const afterSim=newRoom(loaded,seed),after=afterSim.checkpoint();
  expect(after.player).toEqual(before.player);
  expect(after.enemies.filter(e=>!e.dead)).toEqual(before.enemies.filter(e=>!e.dead));
  afterSim.dispose();return {loaded,rec,resumed:{room:rec.room,enemy:injured!.uid,hp:injured!.hp,maxHp:injured!.maxHp,player:before.player}};
}
function approachQuest(c:Campaign,id:string){
  const q=content.quests[id];if(c.state.town!==q.town)expect(c.travelTown(q.town)).toBe(true);
  const target=content.towns[q.town].peoplePositions[q.host];
  // Town walking is represented by its controller's public position updates at standard travel speed.
  const step=250/30;
  for(let n=0;n<800&&!c.atQuestDesk(q,false,q.host);n++){
    const p=c.state.townPosition,dx=target.x-p.x,dy=target.y-p.y,len=Math.hypot(dx,dy)||1;
    c.setTownPosition(p.x+dx/len*step,p.y+dy/len*step);
  }
  expect(c.acceptQuest(id,q.host)).toBe(true);
}
function firstPrefix(id:ClassId,seed:number){
  const storage=memory(),c=Campaign.create(id,'standard',storage);
  approachQuest(c,'q1');expect(c.enterDungeon('rootcourt')).toBe(true);
  const rooms:Summary[]=[];
  while(c.state.route==='dungeon'&&!c.currentRoom()?.chief){
    const result=fightRoom(c,seed);rooms.push(result);expect(result.outcome,JSON.stringify(extract(result))).toBe('clear');
  }
  expect(c.currentRoom()?.chief).toBe(true);expect(rooms.map(r=>r.room)).toEqual(['path','kiln','hollow']);
  return {c,storage,rooms};
}
function extract(r:Summary){
  return {room:r.room,outcome:r.outcome,secs:Math.round(r.seconds*10)/10,hitsTaken:r.hitsTaken,damageTaken:r.taken,heals:r.heals,
    hp:r.hp,flasks:r.flasks,dodges:r.dodges,phase:r.phase,enemyWindups:Object.fromEntries(r.windups),hits:Object.fromEntries(r.hits)};
}
const nextArts:{[C in ClassId]:string[]}={swordsman:['ember_hook','swallow_blades'],mage:['kiln_fan','storm_lance']};

describe('标准新档的真实输入、结算与二次出征',()=>{
  it.each(['swordsman','mage'] as ClassId[])('%s 走四房首通、交任务、学两项新技能，并在第二本造成命中',id=>{
    const start=firstPrefix(id,23),rooms=start.rooms;let c=start.c;
    const chief=fightRoom(c,23);expect(chief.outcome,JSON.stringify(extract(chief))).toBe('victory');expect(chief.phase).toBe(2);
    const result=c.state.result!;expect(result.visited).toBe(4);expect(result.first).toBe(true);
    expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
    const level=c.state.level;expect(level).toBeGreaterThanOrEqual(3);expect(level).toBeLessThanOrEqual(5);
    const arts=nextArts[id];for(const [i,s] of arts.entries()){expect(c.learn(s)).toBe(true);expect(c.equipSkill(s,2+i)).toBe(true);}
    expect(c.saveBuild(0)).toBe(true);approachQuest(c,'q2');expect(c.enterDungeon('belltower')).toBe(true);
    const resume=refreshDuringFight(c,start.storage,23,arts);c=resume.loaded;
    const next:Summary[]=[resume.rec];
    while(c.state.route==='dungeon'&&next.length<7){const r=fightRoom(c,23,'adaptive',arts);next.push(r);if(r.outcome!=='clear')break;}
    const hits=arts.map(s=>next.reduce((n,r)=>n+(r.hits.get(s)||0),0));expect(hits.every(n=>n>0),JSON.stringify(next.map(extract))).toBe(true);
    expect(c.state.result?.reason,JSON.stringify(next.map(extract))).toBe('victory');
    if(process.env.ASHEN_INPUT_REPORT)console.log(JSON.stringify({type:'journey',id,level,first:result,rooms:[...rooms,chief].map(extract),arts,hits,resumed:resume.resumed,second:c.state.result,secondRooms:next.map(extract)}));
  });
  it('同一法师新档经任务、后勤和真实动作走到全部十二本、六位首领及末章选择',()=>{
    const storage=memory();let c=Campaign.create('mage','standard',storage);
    const receipts:Array<{id:string;level:number;rooms:string[];first:boolean;phase:number;tells:string[];roomTells:Record<string,string[]>}>=[];
    for(const d of Object.values(content.dungeons)){
      approachQuest(c,d.mission);
      if(c.state.level>=4){
        for(const [i,skill] of nextArts.mage.entries()){
          if(!c.currentBook().skills[skill])expect(c.learn(skill)).toBe(true);
          expect(c.equipSkill(skill,2+i)).toBe(true);
        }
        if(c.state.forge.weapon<3&&c.state.runes>=c.forgeCost('weapon')+160)expect(c.upgrade('weapon')).toBe(true);
        if(c.state.forge.armor<2&&c.state.runes>=c.forgeCost('armor')+160)expect(c.upgrade('armor')).toBe(true);
      }
      expect(c.enterDungeon(d.id)).toBe(true);
      const rooms:Summary[]=[];
      while(c.state.route==='dungeon'&&rooms.length<d.rooms.length+1){
        const r=fightRoom(c,37);
        rooms.push(r);
        expect(['clear','victory'],JSON.stringify({d:d.id,r:extract(r)})).toContain(r.outcome);
      }
      const result=c.state.result!;
      expect(result.reason).toBe('victory');
      const last=rooms[rooms.length-1];if(d.boss)expect(last.phase).toBe(2);
      receipts.push({id:d.id,level:c.state.level,rooms:rooms.map(r=>r.room),phase:last.phase,first:result.first,tells:[...last.windups.keys()],roomTells:Object.fromEntries(rooms.map(r=>[r.room,[...r.windups.keys()]]))});
      expect(c.returnTown()).toBe(true);expect(c.reportQuest(d.mission,content.quests[d.mission].host)).toBe(true);
      if(d.boss){
        const witness=content.chronicles.find(v=>v.region===d.region)!;
        expect(c.resolveChronicle(witness.id,witness.choices[0].id)).toBe(true);
        expect(c.townNews()).toContain(content.chronicleAftermath[witness.id][witness.choices[0].id]);
      }
      c=Campaign.load(storage)!;
    }
    expect(Object.keys(c.state.clears)).toHaveLength(12);expect(c.state.defeated).toHaveLength(6);
    expect(c.state.visitedTowns).toHaveLength(4);expect(c.chooseEnding('break')).toBe(true);expect(c.state.ending).toBe('break');
    const firstEnding={level:c.state.level,kills:c.state.kills,ending:c.state.ending,epilogueLines:c.epilogue().length,
      witnessChoices:Object.fromEntries(content.chronicles.map(cn=>[cn.id,c.state.flags['chronicle_'+cn.id]]))};
    expect(c.epilogue()).toContain(content.chronicleAftermath.third_wick.cloth);
    const revisits:Array<{dungeon:string;missed:string[];rooms:string[]}>=[];
    for(const receipt of receipts){
      const d=content.dungeons[receipt.id],missing=d.rooms.map(r=>r.key).filter(k=>!receipt.rooms.includes(k));
      if(!missing.length)continue;
      expect(c.travelTown(d.town)).toBe(true);expect(c.enterDungeon(d.id)).toBe(true);const rooms:string[]=[];
      while(c.state.route==='dungeon'&&rooms.length<=d.rooms.length){
        const room=fightRoom(c,37,'adaptive',[],missing);rooms.push(room.room);expect(['clear','victory']).toContain(room.outcome);
      }
      expect(c.state.result?.reason).toBe('victory');expect(c.state.result?.first).toBe(false);
      expect(new Set([...rooms,...receipt.rooms]).size).toBe(d.rooms.length);expect(c.returnTown()).toBe(true);
      expect(c.reportQuest(d.mission,content.quests[d.mission].host)).toBe(false);
      revisits.push({dungeon:d.id,missed:missing,rooms});
    }
    if(process.env.ASHEN_INPUT_REPORT)console.log(JSON.stringify({type:'world',id:c.state.classId,firstEnding,level:c.state.level,kills:c.state.kills,ending:c.state.ending,receipts,revisits}));
  });
  it('自然击杀后停止攻击，敌人造成真实死亡，再以保留的货币回城重接原路线',()=>{
    const storage=memory(),c=Campaign.create('swordsman','standard',storage);
    approachQuest(c,'q1');expect(c.enterDungeon('rootcourt')).toBe(true);
    const first=fightRoom(c,11);expect(first.outcome).toBe('clear');
    const saved={xp:c.state.xp,money:c.state.runes,kills:c.state.kills};
    const sim=newRoom(c,11),rec={...first,room:c.currentRoom()!.key,hitsTaken:0,seconds:0,taken:0};
    for(let n=0;n<60*150&&!c.state.result;n++)advance(c,sim,{...EMPTY_INPUT},rec);
    expect(sim.snapshot.player.dead).toBe(true);expect(c.state.result?.reason).toBe('death');sim.dispose();
    const loaded=Campaign.load(storage)!;expect(loaded.state.runes).toBe(saved.money);expect(loaded.state.xp).toBe(saved.xp);
    expect(loaded.state.deaths).toBe(1);expect(loaded.returnTown()).toBe(true);
    expect(loaded.missionStatus('q1')).toBe('active');expect(loaded.enterDungeon('rootcourt')).toBe(true);
    expect(loaded.spawns()).toHaveLength(6);expect(loaded.state.kills).toBe(saved.kills);
  });
  it.each(['swordsman','mage'] as ClassId[])('%s 三组同档同首领的有限反应和站桩对照',id=>{
    for(const seed of [11,23,37]){
      const {storage}=firstPrefix(id,seed),adaptive=Campaign.load(storage)!;
      // Both begin with the same earned level, flasks, equipment, room, positions and remaining resources.
      const standing=Campaign.load(storage)!;
      const a=fightRoom(adaptive,seed),b=fightRoom(standing,seed,'standing');
      expect(a.outcome,JSON.stringify(extract(a))).toBe('victory');
      expect(b.hitsTaken+b.heals+b.seconds).toBeGreaterThan(0);
      if(process.env.ASHEN_INPUT_REPORT)console.log(JSON.stringify({type:'paired',id,seed,adaptive:extract(a),standing:extract(b)}));
    }
  });
});
