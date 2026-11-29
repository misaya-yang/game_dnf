/** Domain/event boundary tests, not recordings of a player or browser. */
import { describe, expect, it } from 'vitest';
import { Campaign } from '../../src/domain/Campaign';

const lamp = 'seventh_lamp_rescue';
function fresh(){
  const values = new Map<string,string>();
  const storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);}};
  const c=Campaign.newGame('swordsman','standard',storage);
  expect(c.acceptQuest('q1','keeper')).toBe(true);
  expect(c.enterDungeon('rootcourt')).toBe(true);
  return { c, storage };
}
function victoryInRoom(c:Campaign){
  for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);
}
function openKiln(c:Campaign){
  victoryInRoom(c); expect(c.enterRoom('kiln')).toBe(true); victoryInRoom(c);
  expect(c.doorOpen('hollow')).toBe(true); expect(c.doorOpen('chief')).toBe(true);
}
function escort(c:Campaign){
  const e=c.currentRoom()!.escort!;
  for(let n=0;n<80&&!c.state.run!.events.escorted;n++){
    expect(c.advanceEscort(.1,(c.state.run!.escortX??e.start)+30,e.y,false)).toBe(true);
  }
  expect(c.state.run!.events.escorted).toBe(true);
}
describe('第七盏窗灯的可选救援',()=>{
  it('战后靠近开笼，再护送；途中存读不丢目标，胜利后永久扣下救援，重刷不重置',()=>{
    const {c,storage}=fresh();openKiln(c);expect(c.enterRoom('hollow')).toBe(true);
    const o=c.currentRoom()!.objects![0],e=c.currentRoom()!.escort!;
    expect(o.id).toBe(lamp);expect(c.inspectObject(lamp,o)).toBe(false);victoryInRoom(c);
    expect(c.inspectObject(lamp,{x:0,y:0})).toBe(false);
    expect(c.advanceEscort(.1,e.start,e.y,false)).toBe(false);
    expect(c.doorOpen('chief')).toBe(false);expect(c.inspectObject(lamp,o)).toBe(true);
    expect(c.inspectObject(lamp,o)).toBe(false);expect(c.doorOpen('chief')).toBe(false);
    const resumed=Campaign.load(storage)!;
    expect(resumed.state.run?.events[lamp]).toBe(true);
    expect(resumed.advanceEscort(.1,e.start,e.y,true)).toBe(false);
    escort(resumed);expect(resumed.seventhLampRescuedInRun()).toBe(true);
    expect(resumed.seventhLampHome()).toBe(false);expect(resumed.enterRoom('chief')).toBe(true);
    victoryInRoom(resumed);expect(resumed.state.result?.reason).toBe('victory');
    expect(resumed.seventhLampHome()).toBe(true);expect(resumed.questText('q1')).toContain('又亮了');
    expect(resumed.returnTown()).toBe(true);expect(resumed.reportQuest('q1','keeper')).toBe(true);
    const restored=Campaign.load(storage)!;
    const copper=restored.state.inventory.camp_clasp;
    expect(restored.townNews()).toContain('重新亮起');expect(restored.enterDungeon('rootcourt')).toBe(true);
    openKiln(restored);expect(restored.enterRoom('hollow')).toBe(true);
    expect(restored.currentRoom()?.escort).toBeUndefined();
    expect(restored.inspectObject(lamp)).toBe(false);
    expect(restored.spawns().map(s=>s.definition.id)).toEqual(['rootguard','cinderbow']);
    expect(restored.seventhLampRescuedInRun()).toBe(false);expect(restored.seventhLampHome()).toBe(true);
    victoryInRoom(restored);expect(restored.enterRoom('chief')).toBe(true);victoryInRoom(restored);
    expect(restored.state.result?.first).toBe(false);expect(restored.state.inventory.camp_clasp).toBe(copper);
    expect(restored.retryRun()).toBe(true);expect(restored.seventhLampHome()).toBe(true);
  });
  it('首刷直奔赫尔仍可进灰港，回访再救；负伤撤离不把小禾算作已到家',()=>{
    const {c}=fresh();openKiln(c);expect(c.enterRoom('chief')).toBe(true);victoryInRoom(c);
    expect(c.seventhLampHome()).toBe(false);expect(c.questText('q1')).toContain('还黑着');
    expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
    expect(c.townUnlocked('greyharbor')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
    openKiln(c);expect(c.enterRoom('hollow')).toBe(true);victoryInRoom(c);
    expect(c.inspectObject(lamp,c.currentRoom()!.objects![0])).toBe(true);escort(c);
    expect(c.seventhLampRescuedInRun()).toBe(true);expect(c.finishRun('retreat')?.reason).toBe('retreat');
    expect(c.seventhLampHome()).toBe(false);expect(c.retryRun()).toBe(true);
    openKiln(c);expect(c.enterRoom('hollow')).toBe(true);expect(c.currentRoom()?.escort).toBeTruthy();
    victoryInRoom(c);expect(c.inspectObject(lamp,c.currentRoom()!.objects![0])).toBe(true);escort(c);
    expect(c.enterRoom('chief')).toBe(true);victoryInRoom(c);
    expect(c.seventhLampHome()).toBe(true);expect(c.state.result?.first).toBe(false);
    expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(false);
    expect(c.townNews()).toContain('重新亮起');
  });
});
