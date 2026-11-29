import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import baseline from './m3-baseline.json';
import {content,validateContent} from '../../src/data/content';
import {Campaign} from '../../src/domain/Campaign';
import {restoreCampaign} from '../../src/save/migrate';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {actorBase} from '../../src/game/combat/model';
import {enemyBodyTell,enemyGroundCue,showEnemyAimReticle,showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import {EMPTY_INPUT, type EnemySpawn, type ZoneViewState} from '../../src/shared/types';
import archive from '../v2/fixtures/first-rootcourt-path-entry.raw.json';

const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const specifications={
 'rootcourt/path':[6,9,2,0,0],'rootcourt/kiln':[8,12,3,0,1],'rootcourt/hollow':[4,6,2,1,1],
 'sevenbridge/ford':[8,12,3,0,1],'sevenbridge/cages':[4,6,2,0,0]
} as const;

it('FR5.1 explicitly classifies all 30 ordinary enemies and no boss',()=>{
  expect(validateContent()).toEqual([]);
  const common=Object.values(content.enemies).filter(e=>!e.boss);
  expect(common).toHaveLength(30);
  expect(common.filter(e=>['grunt','ranged','elite'].includes(e.tier??''))).toHaveLength(30);
  for(const e of Object.values(content.bosses))expect(e.tier).toBeUndefined();
});

it('FR5.3 changes only the five requested encounters while preserving their legacy compositions',()=>{
  for(const [id,rules] of Object.entries(specifications)){
    const [d,key]=id.split('/'), r=content.dungeons[d].rooms.find(v=>v.key===key)!;
    const [min,max,wave,minElite,maxElite]=rules;
    expect(r.waves).toBe(true);
    expect(r.foes.length).toBeGreaterThanOrEqual(min);
    expect(r.foes.length).toBeLessThanOrEqual(max);
    expect([...new Set(r.foes.map(f=>f.pack))]).toEqual(Array.from({length:wave},(_,i)=>i));
    const elite=r.foes.filter(f=>content.enemies[f.type].tier==='elite');
    expect(elite.length).toBeGreaterThanOrEqual(minElite);
    expect(elite.length).toBeLessThanOrEqual(maxElite);
    if(key==='hollow')expect(elite.map(e=>e.type)).toEqual(['rootguard']);
    expect(sha(r.legacyFoes)).toBe(baseline.rooms[id as keyof typeof baseline.rooms].encounter);
  }
  for(const [id,sum] of Object.entries(baseline.untouched)){
    const [d,key]=id.split('/');
    expect(sha(content.dungeons[d].rooms.find(r=>r.key===key)?.foes),id).toBe(sum);
  }
});

it('FR5.3 each dungeon pays its original total: untouched dungeons have neither modified waves nor adjusted economy',()=>{
  for(const d of Object.values(content.dungeons)){
    let xp=0,runes=0;
    for(const room of d.rooms){
      const foes=room.foes.map(f=>content.enemies[f.type]);
      xp+=Math.round((room.rewardScale?.xp??1)*foes.reduce((s,e)=>s+e.xp,0));
      runes+=Math.round((room.rewardScale?.runes??1)*foes.reduce((s,e)=>s+e.reward,0));
      if(room.chief){const chief=content.enemies[d.boss??d.elite!];xp+=chief.boss?d.bossXP:chief.xp;runes+=chief.reward;}
    }
    expect({xp,runes},d.id).toEqual(baseline.totals[d.id as keyof typeof baseline.totals]);
  }
});

it('FR5.5 no default melee floor, reticle or offscreen fallback; assist is opt-in',()=>{
  for(const id of ['rootguard','rootwarden']){
    const def=content.enemies[id],owner={...actorBase(id,390,445),tier:def.tier,boss:!!def.boss,elite:!!def.elite};
    const tell={kind:'tell-melee',team:'enemy',owner:id,x:390,y:445,radius:130,depth:26} as ZoneViewState;
    expect(showEnemyFloorTell(tell,owner)).toBe(false);
    expect(showEnemyFloorTell(tell,owner,undefined,undefined,true)).toBe(true);
    const act={id:'test',name:'test',kind:'melee',phase:'startup',elapsed:.35,startup:.5,active:.15,recovery:.5,duration:1.15,dir:1,hit:false,progress:.3} as const;
    owner.action=act;
    expect(showEnemyAimReticle(owner)).toBe(false);
    const weapon={x:380,y:382,tipX:432,tipY:389};
    expect(enemyBodyTell(owner,weapon)).toBeDefined();
    owner.action={...act,elapsed:.35+2/60};
    expect(enemyBodyTell(owner,weapon)).toBeUndefined();
    expect(enemyGroundCue({...tell,kind:'tell-slam',x:565},owner)).toBe('world');
    expect(enemyGroundCue({...tell,kind:'tell-slam',x:401},owner)).toBe('none');
  }
  const c=Campaign.create('mage','standard',null);
  expect(!!restoreCampaign(c.state,null)?.settings.dangerAssist).toBe(false);
  c.setSettings({dangerAssist:true});
  expect(restoreCampaign(c.state,null)?.settings.dangerAssist).toBe(true);
});

it('FR5.3: 12 live enemies, 30 s challenge pressure: no more than two grunts or one elite commit',()=>{
  const c=Campaign.create('swordsman','challenge',null), enemies:EnemySpawn[]=[];
  for(let i=0;i<12;i++)enemies.push({id:'crowd/mob'+i,definition:content.enemies[i<8?i%2?'ashbone':'thornhound':i<11?'rootguard':'cinderbow'],
    x:450+i%4*90,y:380+Math.floor(i/4)*59,pack:0});
  const loadout=c.getLoadout();loadout.stats.maxHp=100000;
  const sim=new CombatSystem({player:loadout,width:1280,difficulty:'challenge',enemies,spawn:{x:650,y:445}});
  let sawGrunt=false,sawElite=false;
  try {
    for(let tick=0;tick<2400&&sim.snapshot.time<30;tick++){
      sim.update(1/60,EMPTY_INPUT);sim.drainEvents();
      const active=sim.enemies.filter(e=>e.action?.phase==='startup'||e.action?.phase==='active');
      const grunts=active.filter(e=>e.tier==='grunt').length,elites=active.filter(e=>e.tier==='elite').length;
      expect(grunts).toBeLessThanOrEqual(2);
      expect(elites).toBeLessThanOrEqual(1);
      sawGrunt||=grunts===2;sawElite||=elites===1;
    }
    expect(sawGrunt&&sawElite).toBe(true);expect(sim.snapshot.time).toBeGreaterThan(29.9);
  } finally {sim.dispose();}
});

function start(dungeon:'rootcourt'|'sevenbridge'){
  const c=Campaign.create('swordsman','standard',null),q=content.quests[content.dungeons[dungeon].mission];
  if(q.requires)c.state.quests[q.requires]='complete';
  const point=c.currentTown().peoplePositions[q.host];
  c.setTownPosition(point.x,point.y);
  expect(c.acceptQuest(q.id,q.host)).toBe(true);
  expect(c.enterDungeon(dungeon)).toBe(true);
  return c;
}
function clearRoom(c:Campaign,expectedWaves:number){
  const def=c.currentRoom()!,active=c.spawns(),activeFirst=active.filter(s=>s.pack===0);
  const sim=new CombatSystem({player:c.getLoadout(),width:def.width??1280,difficulty:'standard',enemies:active,waves:def.waves});
  const seen=new Set<number>();let cleared=0;
  const later=active.find(s=>s.pack>0)!;
  expect(c.recordKill(later.id,later.definition.id)).toBe(false);
  expect(sim.enemies.map(e=>e.uid)).toEqual(activeFirst.map(e=>e.id));
  try {
    for(let wave=0;wave<expectedWaves;wave++){
      const targets=sim.enemies.filter(e=>!e.dead);
      expect([...new Set(targets.map(e=>e.statuses.pack))]).toEqual([wave]);seen.add(wave);
      for(const t of targets)sim.hit(t,{amount:1e4,poise:90,attacker:sim.player,move:'test-hit',dir:1,element:'physical',piercesGuard:true});
      for(let i=0;i<24;i++){
        sim.update(1/60,EMPTY_INPUT);
        for(const e of sim.drainEvents()){
          if(e.type==='kill')expect(c.recordKill(e.targetId!,String(e.data?.definitionId))).toBe(true);
          if(e.type==='clear'&&e.kind==='room_clear')cleared++;
        }
        if(sim.enemies.some(e=>!e.dead)||sim.snapshot.complete)break;
      }
    }
    expect(seen.size).toBe(expectedWaves);expect(cleared).toBe(1);
    expect(c.spawns()).toEqual([]);
  } finally {sim.dispose();}
}

it('FR5.7 and protection: actual waves and idempotent rewards preserve the escort and cage objectives',()=>{
  const root=start('rootcourt');
  for(const [room,waves] of [['path',2],['kiln',3],['hollow',2]] as const){
    if(room!=='path')expect(root.enterRoom(room)).toBe(true);
    clearRoom(root,waves);
  }
  expect(root.state.run?.earned).toMatchObject({xp:293,runes:293,drops:{soot_token:3}});
  expect(root.roomClear()).toBe(false);
  expect(root.inspectObject('seventh_lamp_rescue',{x:815,y:459})).toBe(true);
  for(let i=0;i<30;i++)root.advanceEscort(.12,Math.min(1090,865+i*12),459,false);
  expect(root.doorOpen('chief')).toBe(true);
  expect(root.state.run?.events.escorted).toBe(true);
  const bridge=start('sevenbridge');
  clearRoom(bridge,3);expect(bridge.enterRoom('cages')).toBe(true);
  clearRoom(bridge,2);
  expect(bridge.doorOpen('chief')).toBe(false);
  expect(bridge.inspectObject('release',{x:805,y:471})).toBe(true);
  expect(bridge.inspectObject('release',{x:805,y:471})).toBe(false);
  expect(bridge.doorOpen('chief')).toBe(true);
  expect(bridge.state.run?.earned).toMatchObject({xp:110,runes:110,drops:{soot_token:2}});
});

it('keeps live legacy rooms and awarded IDs intact; the new rollout marker survives a real restore',()=>{
  const old=Campaign.create('swordsman','standard',null);
  Object.assign(old.state,restoreCampaign(archive,null)!);
  expect(old.currentRoom()?.waves).toBe(false);
  expect(old.spawns().map(s=>[s.id,s.definition.id])).toEqual([['path/mob0','ashbone'],['path/mob1','thornhound']]);
  const newer=start('rootcourt');
  expect(restoreCampaign(newer.state,null)?.run?.chapterOneWaves).toBe(true);
});

it('new Chapter One elite commits the visible first strike and timed return, while grunt startup stays short',()=>{
  const c=Campaign.create('swordsman','standard',null),book=c.getLoadout();book.stats.maxHp=10000;
  const run=(id:'rootguard'|'ashbone')=>{
    const sim=new CombatSystem({player:book,width:1280,difficulty:'standard',waves:true,seed:18,
      spawn:{x:540,y:445},enemies:[{id:'hollow/mob0',definition:content.enemies[id],x:618,y:447,pack:0}]});
    const out=[];
    try{
      for(let i=0;i<210;i++){sim.update(1/60,EMPTY_INPUT);out.push(...sim.drainEvents());}
      return {out,poise:sim.enemies[0].maxPoise};
    }finally{sim.dispose();}
  };
  const elite=run('rootguard').out.filter(e=>e.actorId==='hollow/mob0'&&e.type==='action'&&e.phase==='strike');
  expect(elite[0].kind).toBe('combo');expect(elite[1].data?.beat).toBe(2);
  expect(elite[1].time-elite[0].time).toBeCloseTo(.39,1);
  const grunt=run('ashbone');
  expect(grunt.poise).toBe(20);
  expect(grunt.out.find(e=>e.actorId==='hollow/mob0'&&e.phase==='windup')?.duration).toBeCloseTo(.6,4);
});
