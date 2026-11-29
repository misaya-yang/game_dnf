/** Explicit gate, save round trip, and real replay spawn/loadout handoff. */
import { describe, expect, it } from 'vitest';
import { Campaign } from '../../src/domain/Campaign';
import { content } from '../../src/data/content';
import { CombatSystem } from '../../src/game/combat/CombatSystem';
import { EMPTY_INPUT, type ClassId, type CombatEvent, type InputFrame } from '../../src/shared/types';
import type { RootImprintId } from '../../src/domain/types';
import { LEGACY_KEY } from '../../src/save/storage';

function memory(){
  const store=new Map<string,string>();
  return {getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>{store.set(key,value);}};
}
function clear(c:Campaign){
  for(const spawn of c.spawns())expect(c.recordKill(spawn.id,spawn.definition.id)).toBe(true);
}
function enter(c:Campaign){
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
}
function finishRoot(c:Campaign){
  clear(c);expect(c.enterRoom('kiln')).toBe(true);clear(c);expect(c.enterRoom('chief')).toBe(true);clear(c);
  expect(c.state.result?.reason).toBe('victory');expect(c.state.result?.first).toBe(true);
}
describe('赫尔首通刻印',()=>{
  it('必须击败赫尔并明确选一项；立即重刷出现双怪同阵而非重复发奖',()=>{
    const storage=memory(),c=Campaign.newGame('swordsman','standard',storage);
    expect(c.rootImprintOptions()).toEqual([]);expect(c.chooseRootImprint('pursuit')).toBe(false);
    enter(c);expect(c.rootImprintOptions()).toEqual([]);
    const primary=c.spawns().map(s=>[s.definition.id,s.x,s.y,s.pack]);finishRoot(c);
    expect(c.rootImprintOptions().map(o=>o.id)).toEqual(['pursuit','counter']);
    expect(c.chooseRootImprint('unknown')).toBe(false);expect(c.rootImprint()).toBeNull();
    const before={runes:c.state.runes,xp:c.state.xp,stats:c.getLoadout().stats,inventory:{...c.state.inventory}};
    expect(c.chooseRootImprint('pursuit')).toBe(true);expect(c.chooseRootImprint('counter')).toBe(false);
    expect(c.rootImprintOptions()).toEqual([]);expect(c.rootImprint()).toBe('pursuit');
    expect(c.state.runes).toBe(before.runes);expect(c.state.xp).toBe(before.xp);expect(c.state.inventory).toEqual(before.inventory);
    expect(c.getLoadout().stats).toEqual(before.stats);
    expect(c.getLoadout().passives.rootImprintPursuit).toBe(1);
    expect(c.getLoadout(true).passives.rootImprintPursuit).toBeUndefined();
    const resumed=Campaign.load(storage)!;
    expect(resumed.rootImprint()).toBe('pursuit');expect(resumed.retryRun()).toBe(true);
    expect(resumed.currentRoom()?.name).toContain('回响试印');
    expect(resumed.spawns().map(s=>s.definition.id)).toEqual(primary.map(s=>s[0]));
    expect(resumed.spawns().map(s=>s.pack)).toEqual([0,0]);
    expect(resumed.spawns().map(s=>[s.definition.id,s.x,s.y,s.pack])).not.toEqual(primary);
    clear(resumed);expect(resumed.enterRoom('kiln')).toBe(true);clear(resumed);expect(resumed.enterRoom('chief')).toBe(true);clear(resumed);
    expect(resumed.state.result?.first).toBe(false);
    expect(resumed.state.inventory.camp_clasp).toBe(before.inventory.camp_clasp);
    expect(resumed.state.inventory.rootseal).toBe(before.inventory.rootseal);
  });
  it('跳过结算选择后可在璃灯处补选，必须有真实首通记录，切职业仍留同一个选择',()=>{
    const storage=memory(),c=Campaign.newGame('mage','standard',storage);
    enter(c);expect(c.finishRun('retreat')?.reason).toBe('retreat');
    expect(c.chooseRootImprint('counter')).toBe(false);expect(c.retryRun()).toBe(true);
    finishRoot(c);
    expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
    const keeper=c.currentTown().peoplePositions.keeper;
    c.setTownPosition(keeper.x+450,keeper.y);expect(c.chooseRootImprint('counter')).toBe(false);
    c.setTownPosition(keeper.x,keeper.y);expect(c.chooseRootImprint('counter')).toBe(true);
    expect(c.switchClass('swordsman')).toBe(true);
    const resumed=Campaign.load(storage)!;
    expect(resumed.rootImprint()).toBe('counter');expect(resumed.getLoadout().passives.rootImprintCounter).toBe(1);
    expect(resumed.getLoadout().passives.rootImprintPursuit).toBeUndefined();expect(resumed.chooseRootImprint('pursuit')).toBe(false);
  });
  it('迁移真实首领通关记载但没有新刻印字段的旧档，可在守火庭领取且不重复结算',()=>{
    const storage=memory();
    storage.setItem(LEGACY_KEY,JSON.stringify({version:1,classId:'mage',level:4,xp:0,runes:283,defeated:['rootwarden'],flags:{quest_q1:true}}));
    const c=Campaign.load(storage)!;
    expect(c.state.clears.rootcourt).toBe(1);
    expect(c.travelTown('sanctuary')).toBe(true);
    expect(c.rootImprintOptions().map(o=>o.id)).toEqual(['pursuit','counter']);
    expect(c.chooseRootImprint('counter')).toBe(true);expect(c.state.runes).toBe(283);
    expect(Campaign.load(storage)?.rootImprint()).toBe('counter');
  });
});

// Isolated encounters use the catalog's actual ashbone melee and a stationary
// other target. Commands travel through the real combat loop; no hit injection.
function tactic(which:RootImprintId|undefined,defense:'parry'|'dodge'|'early', classId:ClassId='swordsman', neighbor='near'){
  const c=Campaign.newGame(classId,'standard',null);enter(c);finishRoot(c);
  if(which)expect(c.chooseRootImprint(which)).toBe(true);
  const foe=content.enemies.ashbone;
  const sim=new CombatSystem({player:c.getLoadout(),width:1280,difficulty:'standard',seed:17,spawn:{x:440,y:445},enemies:[
    {id:'attacker',definition:{...foe,speed:0,moves:[foe.moves[0]]},x:501,y:445,pack:0},
    {id:'neighbor',definition:{...foe,speed:0,moves:[]},x:neighbor==='far'?705:578,y:499,pack:0}
  ]});
  if(neighbor==='immune')sim.enemies[1].invulnerable=4;
  const events:CombatEvent[]=[];let defended=false,responding=false,firstAfter=-1;
  for(let tick=0;tick<190;tick++){
    const action=sim.enemies[0].action;
    const ready=defense==='early'?tick===0:
      action?.phase==='startup'&&action.startup-action.elapsed<=(classId==='mage'&&defense==='dodge'?1/60+1e-7:.05);
    let frame:InputFrame={...EMPTY_INPUT};
    if(!defended&&ready){
      defended=true;frame=defense==='parry'?{...frame,x:1,parry:true}:{...frame,x:-1,dodge:true};
    }else if(defense==='early'?tick>=26:responding){
      frame={...frame,x:1,light:true,lightPressed:firstAfter===tick};
    }
    sim.update(1/60,frame);
    const step=sim.drainEvents();events.push(...step);
    if(!responding&&step.some(e=>e.type==='parry'||e.phase==='evade')){responding=true;firstAfter=tick+1;}
    if(responding&&tick>firstAfter+43)break;
  }
  sim.dispose();return events;
}
describe('刻印随正式战斗输入触发',()=>{
  it.each(['swordsman','mage'] as ClassId[])('%s 追灯仅精准闪避→J 才追击一次；空翻不触发',id=>{
    const ev=tactic('pursuit','dodge',id);
    expect(ev.some(e=>e.phase==='evade'&&e.targetId==='attacker'),JSON.stringify(ev.filter(e=>e.phase==='evade'||e.phase==='blink'||e.type==='hit').slice(0,10))).toBe(true);
    const step=ev.filter(e=>e.phase==='imprint-pursuit');
    expect(step).toHaveLength(1);
    expect(step[0].targetId).toBe('attacker');
    expect(step[0].targetX!-step[0].x!).toBeGreaterThan(20);
    expect(tactic(undefined,'dodge',id).some(e=>e.phase==='imprint-pursuit')).toBe(false);
    expect(tactic('pursuit','early',id).some(e=>e.phase==='imprint-pursuit')).toBe(false);
  });
  it.each(['swordsman','mage'] as ClassId[])('%s 折枝仅成功招架→J 命中才额外伤及一名近邻，无旁敌时不加伤害',id=>{
    const ev=tactic('counter','parry',id),control=tactic(undefined,'parry',id);
    expect(ev.some(e=>e.type==='parry'&&e.targetId==='attacker')).toBe(true);
    const arc=ev.filter(e=>e.kind==='imprint-counter');
    const secondary=ev.filter(e=>e.type==='hit'&&e.moveId==='counter');
    expect(arc,JSON.stringify(ev.filter(e=>e.type==='parry'||e.moveId?.endsWith('riposte')).slice(0,12))).toHaveLength(1);expect(secondary).toHaveLength(1);
    expect(secondary[0].targetId).toBe('neighbor');expect(secondary[0].data?.secondary).toBe(true);
    expect(secondary[0].amount).toBeGreaterThan(0);
    const primary=(xs:CombatEvent[])=>xs.find(e=>e.type==='hit'&&e.targetId==='attacker'&&e.moveId?.endsWith('riposte'))?.amount;
    expect(primary(ev)).toBeGreaterThan(0);expect(primary(ev)).toBe(primary(control));
    expect(control.some(e=>e.kind==='imprint-counter')).toBe(false);
    const far=tactic('counter','parry',id,'far');
    expect(far.some(e=>e.kind==='imprint-counter')).toBe(false);expect(primary(far)).toBe(primary(control));
    const immune=tactic('counter','parry',id,'immune');
    expect(immune.some(e=>e.kind==='imprint-counter')).toBe(false);
    expect(immune.some(e=>e.type==='hit'&&e.moveId==='counter')).toBe(false);
    expect(primary(immune)).toBe(primary(control));
  });
});
