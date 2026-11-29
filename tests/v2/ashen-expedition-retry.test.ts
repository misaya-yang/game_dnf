/** Campaign boundary tests: map and inn copy derives from saved play; retry never publishes an intermediate town. */
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {SAVE_KEY} from '../../src/save/storage';

function fixture(){
 const data=new Map<string,string>();
 const storage={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,v:string)=>{data.set(key,v);}};
 const c=Campaign.newGame('swordsman','standard',storage);
 return {c,storage};
}
function clear(c:Campaign){
 for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);
}
function march(c:Campaign,...ids:string[]){
 for(const id of ids){clear(c);expect(c.enterRoom(id)).toBe(true);}
 clear(c);
}

describe('前两章出发简报与快速重试',()=>{
 it('同一本同难度重试只保存、通知一次，首通物资亦不重复',()=>{
  const {c,storage}=fixture();
  expect(c.expeditionBrief('rootcourt')).toBeNull();
  expect(c.acceptQuest('q1','keeper')).toBe(true);
  expect(c.expeditionBrief('rootcourt')?.title).toContain('可选救援');
  expect(c.enterDungeon('rootcourt','challenge')).toBe(true);
  march(c,'kiln','chief');
  expect(c.state.result?.first).toBe(true);
  expect(c.expeditionBrief('rootcourt')?.title).toBe('还可找回小禾');
  const revisions:number[]=[],routes:string[]=[],writes:string[]=[];
  c.subscribe(()=>{revisions.push(c.state.revision);routes.push(c.state.route);writes.push(JSON.parse(storage.getItem(SAVE_KEY)!).route);});
  const before=c.state.revision;
  expect(c.retryRun()).toBe(true);
  expect(revisions).toEqual([before+1]);expect(routes).toEqual(['dungeon']);expect(writes).toEqual(['dungeon']);
  expect(c.state.run).toMatchObject({id:'run-2',room:'path',dungeon:'rootcourt',difficulty:'challenge'});
  expect(c.state.result).toBeNull();
  expect(Campaign.load(storage)?.state.run?.id).toBe('run-2');
  march(c,'kiln','chief');
  expect(c.state.result?.first).toBe(false);expect(c.state.result?.drops.camp_clasp).toBeUndefined();expect(c.state.inventory.camp_clasp).toBe(1);
  expect(c.returnTown()).toBe(true);
  expect(c.townNews()).toContain('再到废弃炭窑时选下门');
  expect(c.reportQuest('q1','keeper')).toBe(true);
  expect(c.townNews()).toContain('再到废弃炭窑时选下门');
 });
 it('旧结果若缺入场资格，拒绝再开但保留结算和原存档，不悄悄回城清空',()=>{
  const {c,storage}=fixture();
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt','explore')).toBe(true);
  march(c,'kiln','chief');
  const raw=JSON.parse(storage.getItem(SAVE_KEY)!);delete raw.quests.q1;storage.setItem(SAVE_KEY,JSON.stringify(raw));
  const resumed=Campaign.load(storage)!;
  expect(resumed.state.route).toBe('results');expect(resumed.state.result?.reason).toBe('victory');
  expect(resumed.canEnter('rootcourt')).toBe(false);
  const stored=storage.getItem(SAVE_KEY),snapshot=structuredClone(resumed.state),notices:string[]=[];
  resumed.subscribe(()=>notices.push(resumed.state.route));
  expect(resumed.retryRun()).toBe(false);
  expect(resumed.state).toEqual(snapshot);expect(storage.getItem(SAVE_KEY)).toBe(stored);expect(notices).toEqual([]);
  expect(resumed.returnTown()).toBe(true);
  expect(resumed.acceptQuest('q1','keeper')).toBe(true);
  expect(resumed.enterDungeon('rootcourt','explore')).toBe(true);
 });
 it('灰港遇到支路已清、原页未归档和已归档，地图和旅店不邀请重复开匣',()=>{
  const {c,storage}=fixture();
  expect(c.expeditionBrief('belltower')).toBeNull();
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
  march(c,'kiln','chief');
  expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);expect(c.travelTown('greyharbor')).toBe(true);
  expect(c.expeditionBrief('belltower')).toBeNull();
  expect(c.acceptQuest('q2','scribe')).toBe(true);
  expect(c.expeditionBrief('belltower')?.title).toContain('可取证词');
  expect(c.enterDungeon('belltower')).toBe(true);march(c,'script','choir','chief');
  expect(c.returnTown()).toBe(true);expect(c.expeditionBrief('belltower')?.title).toBe('还可找回原页');
  expect(c.townNews()).toContain('清场后，靠近案台按 G 取回原页');
  expect(c.enterDungeon('belltower')).toBe(true);
  march(c,'vestry');
  const o=c.currentRoom()!.objects![0];
  expect(c.inspectObject(o.id,o)).toBe(true);expect(c.expeditionBrief('belltower')?.title).toBe('第十三响原页已找回');
  march(c,'choir','chief');
  expect(c.returnTown()).toBe(true);expect(c.townNews()).toContain('声誓印已经取下');
  expect(c.townNews()).not.toContain('拿到声誓印');
  expect(c.reportQuest('q2','scribe')).toBe(true);
  const resumed=Campaign.load(storage)!;
  expect(resumed.expeditionBrief('belltower')?.title).toBe('证词已由弦生抄录');
  expect(resumed.townNews()).toContain('匣子已经开启');expect(resumed.townNews()).not.toContain('按 G 取回原页');
  expect(resumed.enterDungeon('belltower')).toBe(true);
  march(resumed,'vestry');
  expect(resumed.inspectObject(o.id,o)).toBe(false);expect(resumed.doorOpen('choir')).toBe(true);
  expect(resumed.state.inventory.bell_roll_original).toBe(1);
 });
});
