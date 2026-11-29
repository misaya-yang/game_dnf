/** Scenario and save compatibility at the Campaign boundary; no browser claims. */
import { describe, expect, it } from 'vitest';
import { Campaign } from '../../src/domain/Campaign';
import { content } from '../../src/data/content';
import { SAVE_KEY } from '../../src/save/storage';

const desk='bell_roll_note',proof='bell_roll_original';
function memory(){
  const store=new Map<string,string>();
  return {getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>{store.set(k,v);}};
}
function clear(c:Campaign){
  for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);
}
function march(c:Campaign,...rooms:string[]){
  for(const key of rooms){clear(c);expect(c.enterRoom(key)).toBe(true);}
  clear(c);
}
function scheme(){
  const storage=memory(),c=Campaign.create('mage','standard',storage);
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
  march(c,'kiln','chief');
  expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
  expect(c.travelTown('greyharbor')).toBe(true);expect(c.acceptQuest('q2','scribe')).toBe(true);
  expect(c.enterDungeon('belltower')).toBe(true);
  return {c,storage};
}
describe('灰港证词与第十三钟室',()=>{
  it('直走回廊，不取原页也能胜利交付并开通沉月水都',()=>{
    const {c}=scheme();
    march(c,'script','choir','chief');
    expect(c.state.result?.reason).toBe('victory');expect(c.missionStatus('q2')).toBe('ready');
    expect(c.state.run?.visited).toEqual(['market','script','choir','chief']);
    expect(c.bellRollRecovered()).toBe(false);
    const readyText=c.questText('q2');
    expect(readyText).not.toContain('埃瑟让伊瑟尔');
    expect(readyText).toContain('交声誓印可解封水路');
    expect(readyText).toContain('想让弦生同时抄录东岸名单，请先到铅封衣室取原页');
    expect(readyText).toContain('仍可回访取回原页，但这次抄录不会补做');
    expect(c.state.result?.drops.tongue_wrap).toBe(1); // Upper route is not penalized in first-clear gear.
    expect(c.returnTown()).toBe(true);expect(c.questText('q2')).toBe(readyText);
    expect(c.reportQuest('q2','scribe')).toBe(true);
    expect(c.townUnlocked('moonquay')).toBe(true);expect(c.state.inventory[proof]).toBeUndefined();
    expect(c.questText('q2')).toContain('西桥还在过人，东桥却已经塌了');
    expect(c.questText('q2')).toContain('埃瑟让伊瑟尔扣住第十三响');
    expect(c.questText('q2')).not.toContain('二十九');
    expect(c.townNews()).toContain('免得人群折向东桥');
    // A returning player can acquire the evidence after q2, not its payout.
    expect(c.enterDungeon('belltower')).toBe(true);
    clear(c);expect(c.enterRoom('vestry')).toBe(true);clear(c);
    expect(c.inspectObject(desk,c.currentRoom()!.objects![0])).toBe(true);
    march(c,'choir','chief');
    expect(c.state.result?.first).toBe(false);
    expect(c.state.flags.bellRollFiled).toBeUndefined();
    expect(c.questText('q2')).toContain('留在你的行囊');
    expect(c.state.inventory[proof]).toBe(1);expect(c.returnTown()).toBe(true);
    expect(c.reportQuest('q2','scribe')).toBe(false);expect(c.townUnlocked('moonquay')).toBe(true);
  });
  it('选铅封衣室才有开匣行动；战后拾取有即时奖励，转场、刷新及正式交付连贯',()=>{
    const {c,storage}=scheme();
    clear(c);expect(c.doorOpen('script')).toBe(true);expect(c.doorOpen('vestry')).toBe(true);
    expect(c.enterRoom('vestry')).toBe(true);
    const o=c.currentRoom()?.objects?.find(o=>o.id===desk)!;
    expect(o.prop).toBe('lead-seal-desk');expect(c.inspectObject(desk,o)).toBe(false);
    clear(c);expect(c.doorOpen('choir')).toBe(false);
    expect(c.inspectObject(desk,{x:0,y:0})).toBe(false);
    const before=c.state.inventory.bell_chip||0;
    expect(c.inspectObject(desk,o)).toBe(true);
    expect(c.state.inventory[proof]).toBe(1);expect(c.state.inventory.bell_chip).toBe(before+2);
    expect(c.state.run?.earned.drops[proof]).toBe(1);
    expect(c.inspectObject(desk,o)).toBe(false);
    const resumed=Campaign.load(storage)!;
    expect(resumed.state.run?.dungeon).toBe('belltower');expect(resumed.state.run?.room).toBe('vestry');
    expect(resumed.bellRollRecovered()).toBe(true);expect(resumed.currentRoom()?.objects?.[0].id).toBe(desk);
    march(resumed,'choir','chief');
    expect(resumed.state.result?.drops[proof]).toBe(1);
    expect(resumed.questText('q2')).toContain('二十九个名字');
    expect(resumed.returnTown()).toBe(true);expect(resumed.reportQuest('q2','scribe')).toBe(true);
    expect(resumed.state.flags.bellRollFiled).toBe(true);expect(resumed.townUnlocked('moonquay')).toBe(true);
    expect(resumed.townNews()).toContain('把东岸二十九人的名字抄到');
    expect(resumed.townNews()).toContain('免得人群折向东桥');
  });
  it('与更新前相同的房间与敌位读档后仍可通关，撤退后不重发证物或强制交付',()=>{
    const {c,storage}=scheme();clear(c);expect(c.enterRoom('vestry')).toBe(true);clear(c);
    // Old save shape: same room and slain IDs, no new objective/receipt recorded.
    const raw=JSON.parse(storage.getItem(SAVE_KEY)!);
    expect(raw.run.slain.vestry).toEqual(['vestry/mob0','vestry/mob1']);
    expect(Object.hasOwn(raw.run.events,desk)).toBe(false);
    const resumed=Campaign.load(storage)!;
    const o=content.dungeons.belltower.rooms.find(r=>r.key==='vestry')!.objects![0];
    expect(resumed.spawns()).toEqual([]);expect(resumed.inspectObject(desk,o)).toBe(true);
    expect(resumed.finishRun('retreat')?.drops[proof]).toBe(1);expect(resumed.retryRun()).toBe(true);
    clear(resumed);expect(resumed.enterRoom('vestry')).toBe(true);
    expect(resumed.currentRoom()?.objects).toBeUndefined();
    expect(resumed.spawns().map(s=>s.id)).toEqual(['vestry/mob0','vestry/mob1']);clear(resumed);
    expect(resumed.inspectObject(desk,o)).toBe(false);expect(resumed.doorOpen('choir')).toBe(true);
    march(resumed,'choir','chief');
    expect(resumed.state.result?.drops[proof]).toBeUndefined();expect(resumed.state.inventory[proof]).toBe(1);
    expect(resumed.returnTown()).toBe(true);expect(resumed.reportQuest('q2','scribe')).toBe(true);
  });
});
