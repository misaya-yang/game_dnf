/** Model-level paired test: real progression transactions and input events, no browser claim. */
import {afterEach,describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {runtime} from '../../src/game/Runtime';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {SAVE_KEY} from '../../src/save/storage';
import type {ClassId} from '../../src/shared/types';

function memory(){
  const mem=new Map<string,string>();
  return {getItem:(key:string)=>mem.get(key)??null,setItem:(key:string,value:string)=>{mem.set(key,value);}};
}
function route(scene:string){runtime.attachScene(scene,route);}
function floor(c:Campaign){for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);}
function reachFirstTownReturn(id:ClassId,store:ReturnType<typeof memory>){
  const c=Campaign.newGame(id,'standard',store);
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
  floor(c);expect(c.enterRoom('kiln')).toBe(true);floor(c);expect(c.enterRoom('chief')).toBe(true);floor(c);
  expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
  expect(c.travelTown('greyharbor')).toBe(true);
  expect(c.state.level).toBeGreaterThanOrEqual(3);
}
function cast(c:Campaign,key:string,training:boolean){
  const sim=new CombatSystem({player:c.getLoadout(training),enemies:[],width:1280,difficulty:'standard',training});
  const ctrl=new InputController(new EventTarget() as Window);
  ctrl.setKey(key,true);sim.update(1/60,ctrl.sample());
  const started=sim.drainEvents().find(e=>e.actorId==='player'&&e.type==='action'&&e.phase==='start');
  ctrl.dispose();sim.dispose();
  return started?.moveId;
}
afterEach(()=>{
  if(runtime.training)runtime.leaveTraining();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const arms=[
  ['swordsman','ember_hook','sky_break','oath_wake','grave_dive'],
  ['mage','ember_orb','rime_bolt','falling_sun','spark_chain']
] as const;

describe('城镇演武先垫正式键位，不把临时配装带回旅途',()=>{
  it.each(arms)('%s 原档 C/E 真招、技能阶与空槽复制，练习可换、返程同字节', (id,newSkill,oldE,showcase,drillR)=>{
    vi.useFakeTimers();const store=memory();vi.stubGlobal('localStorage',store);
    reachFirstTownReturn(id,store);route('Title');runtime.setScreen('title');runtime.continue();
    const formal=runtime.campaign!,book=formal.currentBook();
    expect(formal.learn(newSkill)).toBe(true);expect(formal.learn(newSkill)).toBe(true);
    expect(formal.saveBuild(0)).toBe(true);
    const initialSlots=[...book.equipped],initialBytes=store.getItem(SAVE_KEY)!;
    expect(initialSlots[4]).toBe(newSkill);expect(initialSlots[5]).toBeNull();
    expect([cast(formal,'KeyC',false),cast(formal,'KeyE',false),cast(formal,'KeyV',false)]).toEqual([newSkill,oldE,undefined]);

    runtime.startTraining(id);
    const practice=runtime.campaign!,trial=practice.currentBook();
    expect(runtime.training).toBe(true);expect(runtime.practiceDrill).toBe(false);expect(practice).not.toBe(formal);
    expect(trial.equipped).toEqual(initialSlots);expect(trial.equipped).not.toBe(book.equipped);
    expect(trial.skills).not.toBe(book.skills);
    expect(trial.skills[newSkill]).toBe(2);expect(trial.skills[showcase]).toBe(1);
    expect(practice.state.level).toBe(1);expect(practice.state.quests).toEqual({});expect(trial.points).toBe(0);
    expect([cast(practice,'KeyC',true),cast(practice,'KeyE',true),cast(practice,'KeyV',true)]).toEqual([newSkill,oldE,undefined]);
    expect(store.getItem(SAVE_KEY)).toBe(initialBytes);

    expect(practice.equipSkill(showcase,4)).toBe(true);expect(practice.saveBuild(1)).toBe(true);
    expect(cast(practice,'KeyC',true)).toBe(showcase);
    expect(runtime.equipPracticeDrill()).toBe(true);expect(runtime.practiceDrill).toBe(true);
    expect(cast(practice,'KeyR',true)).toBe(drillR);
    expect(store.getItem(SAVE_KEY)).toBe(initialBytes);
    runtime.leaveTraining();
    expect(runtime.campaign).toBe(formal);expect(runtime.training).toBe(false);
    expect(formal.currentBook().equipped).toEqual(initialSlots);expect(formal.currentBook().builds[1]).toBeNull();
    expect(formal.currentBook().skills[showcase]).toBeUndefined();expect(store.getItem(SAVE_KEY)).toBe(initialBytes);
    const other:ClassId=id==='mage'?'swordsman':'mage';
    expect(formal.switchClass(other)).toBe(true);runtime.route();
    expect(formal.switchClass(id)).toBe(true);runtime.route();
    const prior=JSON.parse(initialBytes),roundTrip=JSON.parse(store.getItem(SAVE_KEY)!);
    expect(roundTrip.revision).toBe(prior.revision+2);
    expect({...roundTrip,revision:prior.revision}).toEqual(prior);
    expect([cast(runtime.campaign!,'KeyC',false),cast(runtime.campaign!,'KeyE',false)]).toEqual([newSkill,oldE]);
  });

  it('无正式档的标题试招仍保留展示选招；显式演武练习不产生进度档',()=>{
    vi.useFakeTimers();const store=memory();vi.stubGlobal('localStorage',store);
    route('Title');runtime.setScreen('title');
    runtime.startTraining('swordsman');
    const trial=runtime.campaign!;
    expect(trial.currentBook().equipped).toEqual(['reed_wave','returning_wave','ashen_step','swallow_blades','star_cage','oath_wake']);
    expect(cast(trial,'KeyC',true)).toBe('star_cage');
    expect(runtime.equipPracticeDrill()).toBe(true);expect(cast(trial,'KeyR',true)).toBe('grave_dive');
    runtime.leaveTraining();expect(runtime.campaign).toBeNull();expect(runtime.getSnapshot().screen).toBe('title');
    expect(store.getItem(SAVE_KEY)).toBeNull();
  });
});
