/** The UI reads formal loadouts, real slot bindings, and actual combat cooldown, not scripted hints. */
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {EMPTY_INPUT} from '../../src/shared/types';
import {boundSkillKey,equipmentImpact,equippedImprintTip,liveSkillCooldown,mageRelayBindings} from '../../src/ui/progressionGuide';

function clear(c:Campaign){for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);}
function march(c:Campaign,...ids:string[]){for(const id of ids){clear(c);expect(c.enterRoom(id)).toBe(true);}clear(c);}
function rootVictory(c:Campaign){expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);march(c,'kiln','chief');}

describe('成长界面反馈与正式数据一致',()=>{
 it('霜雷说明随装槽/套用变化，未装入不会显示默认键',()=>{
  const c=Campaign.newGame('mage','standard',null),b=c.currentBook();
  const keys=()=>mageRelayBindings(c.currentBook()).map(part=>[part.id,part.key,part.learned]);
  expect(keys()).toEqual([['rime_bolt','E',true],['spark_chain','R',true]]);
  expect(c.saveBuild(0)).toBe(true);
  expect(c.equipSkill('rime_bolt',3)).toBe(true);expect(c.equipSkill('spark_chain',4)).toBe(true);
  expect(keys()).toEqual([['rime_bolt','F',true],['spark_chain','C',true]]);
  expect(c.equipSkill(null,3)).toBe(true);
  expect(keys()[0]).toEqual(['rime_bolt',null,true]);
  expect(c.loadBuild(0)).toBe(true);expect(boundSkillKey(b,'rime_bolt')).toBe('E');
  expect(keys()).toEqual([['rime_bolt','E',true],['spark_chain','R',true]]);
 });
 it('护符比较用实际替换后的净收益，不把道具附加值当净收益',()=>{
  const c=Campaign.newGame('swordsman','standard',null);rootVictory(c);
  expect(c.chooseRootImprint('pursuit')).toBe(true);
  expect(equipmentImpact(c.state,'camp_clasp')).toEqual({replaces:null,delta:[{label:'生命上限',value:15,unit:''},{label:'气力上限',value:4,unit:''}]});
  expect(c.equipItem('camp_clasp')).toBe(true);expect(equipmentImpact(c.state,'camp_clasp')).toBeNull();
  expect(equipmentImpact(c.state,'pilgrim_staff')).toBeNull();
  expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);expect(c.travelTown('greyharbor')).toBe(true);
  expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower')).toBe(true);march(c,'script','choir','chief');
  const snapshot=structuredClone(c.state),previous=c.getLoadout().stats;
  expect(equipmentImpact(c.state,'tongue_wrap')).toEqual({replaces:'守灯铜环',delta:[{label:'生命上限',value:-3,unit:''},{label:'气力上限',value:8,unit:''}]});
  expect(c.state).toEqual(snapshot);expect(equippedImprintTip(c.state)?.description).toContain('翻滚（K / Shift）');
  expect(c.returnTown()).toBe(true);expect(c.equipItem('tongue_wrap')).toBe(true);
  const now=c.getLoadout().stats;
  expect(now.maxHp-previous.maxHp).toBe(-3);expect(now.maxStamina-previous.maxStamina).toBe(8);
  expect(c.switchClass('mage')).toBe(true);
  expect(equippedImprintTip(c.state)?.description).toContain('折光步（K / Shift，不是技能折镜步）');
  expect(c.getLoadout().passives.rootImprintPursuit).toBe(1);
 });
 it('传承页的折镜步冷却对照真实技能按键的引擎写值，计算被动和升阶',()=>{
  const c=Campaign.newGame('mage','standard',null),book=c.getLoadout();
  // Isolated combat stat fixture, never used to generate a claimed browser playthrough.
  book.skills.rime_step=2;book.passives.blinkHaste=.18;
  const s=content.skills.rime_step,sim=new CombatSystem({player:book,width:1280,difficulty:'standard',enemies:[]});
  const shown=liveSkillCooldown(s,book.skills.rime_step,book.passives);
  sim.update(1/60,{...EMPTY_INPUT,skill:3});
  expect(sim.player.cooldowns.rime_step).toBeCloseTo(shown!,6);
  expect(shown).toBeCloseTo(4.6248,6);
  expect(liveSkillCooldown(content.skills.slipstream,2,book.passives)).toBeNull();sim.dispose();
 });
 it('折枝说明指向实际的 L 后 J，不把反击或护符混为一件',()=>{
  const c=Campaign.newGame('mage','standard',null);rootVictory(c);expect(c.chooseRootImprint('counter')).toBe(true);
  const tip=equippedImprintTip(c.state)!;
  expect(tip.name).toBe('折枝印');expect(tip.description).toContain('按 L 招架');expect(tip.description).toContain('按 J');
  expect(tip.description).toContain('紧邻目标的一名');
  expect(c.state.equipment.charm).toBeNull();expect(c.getLoadout().passives.rootImprintCounter).toBe(1);
 });
});
