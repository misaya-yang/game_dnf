/** Replay economy and persistence, not a browser or player time claim. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {SAVE_KEY,type SaveStorage} from '../../src/save/storage';
const ELITE='hollow/mob0',ARCHER='hollow/mob1',LOOT='soot_token';
function memory():SaveStorage{
 const m=new Map<string,string>();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>{m.set(k,v);}};
}
function clear(c:Campaign){for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);}
function march(c:Campaign,...rooms:string[]){for(const target of rooms){clear(c);expect(c.enterRoom(target)).toBe(true);}clear(c);}
function first(){
 const store=memory(),c=Campaign.newGame('swordsman','standard',store);
 expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
 march(c,'kiln');return {c,store};
}
function count(c:Campaign){return c.state.inventory[LOOT]||0;}
function escort(c:Campaign){
 const r=c.currentRoom()!,obj=r.objects![0],child=r.escort!;
 expect(c.inspectObject(obj.id,obj)).toBe(true);
 for(let i=0;i<50&&!c.seventhLampRescuedInRun();i++)c.advanceEscort(.1,(c.state.run!.escortX??child.start)+55,child.y,false);
 expect(c.seventhLampRescuedInRun()).toBe(true);
}
describe('已救出小禾的树洞余响才叠两类铜扣；首通和其他房维持',()=>{
 it.each([[ELITE,ARCHER],[ARCHER,ELITE]] as const)('%s 后 %s，清一次固定带回2枚，无冷读/重入重复',(...order)=>{
  let {c,store}=first();expect(c.enterRoom('hollow')).toBe(true);clear(c);escort(c);
  march(c,'chief');expect(c.state.result?.first).toBe(true);expect(c.seventhLampHome()).toBe(true);
  expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
  expect(c.expeditionBrief('rootcourt')?.detail).toContain('上门直达赫尔');
  expect(c.expeditionBrief('rootcourt')?.detail).toContain('多打一房');
  expect(c.expeditionBrief('rootcourt')?.detail).toContain('清场得 2 枚余烬铜扣');
  expect(c.enterDungeon('rootcourt')).toBe(true);march(c,'kiln');expect(c.enterRoom('hollow')).toBe(true);
  expect(c.currentRoom()?.escort).toBeUndefined();expect(c.currentRoom()?.objects).toBeUndefined();
  const before=count(c),coins=c.state.runes;
  expect(c.recordKill(order[0])).toBe(true);expect(count(c)-before).toBe(order[0]===ELITE?1:0);
  c=Campaign.load(store)!;expect(c.recordKill(order[0])).toBe(false);
  expect(c.recordKill(order[1])).toBe(true);
  expect(count(c)-before).toBe(2);expect(c.state.runes-coins).toBe(155);
  expect(c.enterRoom('kiln',undefined,true)).toBe(true);expect(c.enterRoom('hollow')).toBe(true);
  c=Campaign.load(store)!;expect(c.spawns()).toEqual([]);expect(c.recordKill(order[1])).toBe(false);
  expect(count(c)-before).toBe(2);
  expect(c.finishRun('retreat')?.drops).toEqual({[LOOT]:4}); // co-located route charges do not affect run-wide uniqueness
  expect(c.returnTown()).toBe(true);c=Campaign.load(store)!;
  expect(c.state.inventory.camp_clasp).toBe(1);expect(c.state.inventory.rootseal).toBe(1);expect(c.state.clears.rootcourt).toBe(1);
  expect(c.enterDungeon('rootcourt')).toBe(true);march(c,'kiln','chief');
  expect(c.state.result?.drops).toEqual({[LOOT]:3});expect(c.state.result?.first).toBe(false);
  expect(c.state.flags.seventhLampHome).toBe(true);
 });
 it('第一次树洞精英只掉1；撤退不作归家，也不补发',()=>{
  let {c,store}=first();expect(c.enterRoom('hollow')).toBe(true);
  const before=count(c);expect(c.spawns().map(e=>e.id)).toEqual([ELITE]);clear(c);
  expect(count(c)-before).toBe(1);escort(c);
  expect(c.finishRun('retreat')?.drops).toEqual({[LOOT]:3});c=Campaign.load(store)!;expect(c.seventhLampHome()).toBe(false);
  expect(c.state.inventory.camp_clasp).toBeUndefined();expect(c.returnTown()).toBe(true);
  expect(c.enterDungeon('rootcourt')).toBe(true);march(c,'kiln');expect(c.enterRoom('hollow')).toBe(true);
  expect(c.spawns().map(e=>e.id)).toEqual([ELITE]);expect(c.currentRoom()?.escort).toBeDefined();
 });
 it.skipIf(!process.env.ASHEN_ROOT_ECHO_OLD_RESULT)('真旧二刷收据不改写或追补',()=>{
  const raw=readFileSync(process.env.ASHEN_ROOT_ECHO_OLD_RESULT!,'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe('229a46d9943e85800dfdfa68367e1f3e62af403f737c5e3525f829d46d60cfd9');
  const store=memory();store.setItem(SAVE_KEY,raw);let c=Campaign.load(store)!;
  expect(c.state.run?.slain.hollow).toEqual([ARCHER,ELITE]);expect(c.state.result?.drops).toEqual({[LOOT]:4});expect(count(c)).toBe(8);
  expect(c.returnTown()).toBe(true);c=Campaign.load(store)!;expect(count(c)).toBe(8);expect(c.state.inventory.camp_clasp).toBe(1);expect(c.state.inventory.rootseal).toBe(1);
 });
});
