/** Actual campaign transactions with independent UI assertions; no browser-clear claims here. */
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {SAVE_KEY} from '../../src/save/storage';
import {resultRoutes} from '../../src/ui/resultRoutes';

function memory(){
 const data=new Map<string,string>();
 return {getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);}};
}
function clear(c:Campaign){for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);}
function descend(c:Campaign,...rooms:string[]){for(const room of rooms){clear(c);expect(c.enterRoom(room)).toBe(true);}clear(c);}
function root(storage:ReturnType<typeof memory>|null=null){
 const c=Campaign.newGame('swordsman','standard',storage);
 expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
 return c;
}
function show(c:Campaign){
 const prev=structuredClone(c.state);
 const guide=resultRoutes(c,c.state.result!);
 expect(c.state).toEqual(prev);return guide;
}
function shelter(c:Campaign){
 descend(c,'kiln','hollow');
 const r=c.currentRoom()!,escort=r.escort!,o=r.objects![0];
 expect(c.inspectObject(o.id,o)).toBe(true);
 for(let i=0;i<35&&!c.seventhLampRescuedInRun();i++)
  expect(c.advanceEscort(.1,(c.state.run!.escortX??escort.start)+70,escort.y,false)).toBe(true);
 expect(c.seventhLampRescuedInRun()).toBe(true);
}
function bells(){
 const c=root();descend(c,'kiln','chief');
 expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
 expect(c.travelTown('greyharbor')).toBe(true);expect(c.acceptQuest('q2','scribe')).toBe(true);
 expect(c.enterDungeon('belltower')).toBe(true);return c;
}
describe('结算决定：交付推进，还是带着不同目标回来',()=>{
 it('Q1 仍可交付且独立补树洞；已刻印并交付后不再让玩家找璃灯重复交',()=>{
  const c=root();descend(c,'kiln','chief');
  const first=show(c);
  expect(first.town).toEqual({title:'推进剧情',detail:'向璃灯交付根誓印，开放去灰港的船。'});
  expect(first.retry).toMatchObject({title:'补救援支路'});
  expect(first.retry.detail).toContain('炭窑下门');
  expect(first.firstTaken).toBe(true);expect(first.retryAllowed).toBe(true);
  expect(c.chooseRootImprint('pursuit')).toBe(true);
  const chosen=show(c);expect(chosen.retry.title).toBe('试追灯印');expect(chosen.retry.detail).toContain('仍可去救');
  expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
  expect(c.enterDungeon('rootcourt')).toBe(true);descend(c,'kiln','chief');
  const repeat=show(c);expect(repeat.town.title).toBe('委托已交付');expect(repeat.retry.title).toBe('试追灯印');
  expect(c.state.result?.first).toBe(false);expect(c.state.result?.drops.camp_clasp).toBeUndefined();
  expect(c.state.inventory.camp_clasp).toBe(1);
 });
 it('小禾未赢不算归家；真胜后显示不再护送，用首通可选刻印说明，不假发奖励',()=>{
  const c=root();shelter(c);expect(c.finishRun('retreat')?.reason).toBe('retreat');
  const retreat=show(c);expect(retreat.town.title).toBe('回城整备');expect(retreat.firstTaken).toBe(false);
  expect(retreat.retry.detail).toContain('还要击败赫尔');
  expect(c.retryRun()).toBe(true);
  shelter(c);descend(c,'chief');expect(c.seventhLampHome()).toBe(true);
  const win=show(c);expect(win.retry.title).toBe('练一轮新打法');expect(win.retry.detail).toContain('先在这里选刻印');
  expect(c.chooseRootImprint('counter')).toBe(true);expect(show(c).retry).toEqual({
   title:'试折枝印',detail:'拾炭小径有双怪同阵；树洞只剩伏兵，不再护送。'
  });
  expect(c.retryRun()).toBe(true);expect(c.finishRun('retreat')).not.toBeNull();
  expect(show(c).town.title).toBe('推进剧情'); // prior valid clear remains deliverable on retreat
 });
 it('Q2 首次上路可直接推进；错过的原页可回补，取过亦无重复发放',()=>{
  const c=bells();descend(c,'script','choir','chief');const first=show(c);
  expect(first.town.detail).toContain('向弦生交付声誓印');expect(first.retry.title).toBe('补取第十三响原页');
  expect(first.retry.detail).toContain('下门');expect(first.retry.detail).toContain('不拿原页也能交主线');
  expect(c.retryRun()).toBe(true);descend(c,'vestry');
  const o=c.currentRoom()!.objects![0];expect(c.inspectObject(o.id,o)).toBe(true);
  expect(c.finishRun('retreat')?.drops.bell_roll_original).toBe(1);
  const saved=show(c);expect(saved.town.title).toBe('推进剧情');expect(saved.retry.detail).toContain('不会重发');
  expect(c.retryRun()).toBe(true);descend(c,'vestry','choir','chief');
  expect(c.state.result?.drops.bell_roll_original).toBeUndefined();expect(c.state.inventory.bell_roll_original).toBe(1);
  expect(show(c).retry.title).toBe('再练钟圣错拍');
 });
 it('只有证物未打首领时，撤退不会假装可交委托；旧结算不能重开时清楚提示',()=>{
  const c=bells();descend(c,'vestry');const o=c.currentRoom()!.objects![0];
  expect(c.inspectObject(o.id,o)).toBe(true);expect(c.finishRun('retreat')).not.toBeNull();
  const partial=show(c);expect(partial.town.title).toBe('回城整备');expect(partial.retry.title).toBe('再去取声誓印');
  expect(partial.firstTaken).toBe(false);expect(partial.retry.detail).toContain('不会重发');
  const storage=memory(),old=root(storage);
  descend(old,'kiln','chief');
  const raw=JSON.parse(storage.getItem(SAVE_KEY)!);delete raw.quests.q1;
  storage.setItem(SAVE_KEY,JSON.stringify(raw));
  const resumed=Campaign.load(storage)!,notice=show(resumed);
  expect(notice.retryAllowed).toBe(false);expect(notice.retry.title).toBe('当前不能重开');
  expect(notice.retry.detail).toContain('璃灯');expect(resumed.state.route).toBe('results');
 });
});
