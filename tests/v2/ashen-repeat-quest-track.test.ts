import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import {WorldMap} from '../../src/ui/WorldMap';

const storage=(raw:string|null=null)=>{
 let value=raw;
 return {getItem:(key:string)=>key===SAVE_KEY?value:null,setItem:(key:string,next:string)=>{if(key===SAVE_KEY)value=next;}};
};
function acceptAtKeeper(c:Campaign,id:string){
 const p=content.towns.sanctuary.peoplePositions.keeper;c.setTownPosition(p.x,p.y);
 expect(c.acceptQuest(id,'keeper')).toBe(true);
}
function assertPinned(c:Campaign){
 expect(c.missionStatus('bridge_keys')).toBe('active');
 expect(c.state.trackedQuest).toBe('bridge_keys');
 const mission=c.trackedMission()!;expect(mission.dungeon).toBe('sevenbridge');expect(c.canEnter(mission.dungeon)).toBe(true);
}
function replayDomainRoomReceipts(c:Campaign){
 for(const next of ['kiln','chief',null]){
  for(const spawn of c.spawns())expect(c.recordKill(spawn.id,spawn.definition.id)).toBe(true);
  if(next)expect(c.enterRoom(next)).toBe(true);
 }
 expect(c.state.result?.reason).toBe('victory');
}
describe('练配装回刷不能改掉另一张图的委托追踪',()=>{
 it('已交首委托的法师用正常Q击杀二刷赫尔：掉落照发，回城冷启地图仍选七灯渡桥',()=>{
  // Obtained from a real post-Q1 save (sha d5473ace…93919c2): Campaign training/equip and
  // ordinary fixed-step keyboard combat through path / kiln / chief; no edited state.
  const raw=readFileSync(new URL('./fixtures/repeat-rootwarden-bridge-track.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe('3e0c0ac243c230eea76879fbaed04216742f937702ccda92047582949032a6d2');
  const store=storage(raw),c=Campaign.load(store)!;
  expect(c.missionStatus('q1')).toBe('complete');assertPinned(c);
  expect(c.currentBook().skills.kiln_fan).toBe(2);expect(c.getLoadout().equipped[5]).toBe('kiln_fan');
  const room=c.currentRoom()!,sim=new CombatSystem({player:c.getLoadout(),width:room.width||1280,enemies:c.spawns(),difficulty:c.state.difficulty,spawn:{x:176,y:445},seed:c.state.runCounter+17});
  const io=new InputController(new EventTarget() as Window);
  try{
   sim.restore(c.checkpoint()!);expect(sim.enemies[0].hp).toBe(13);
   io.setKey('KeyQ',true);io.setKey('KeyQ',false);const hits:number[]=[];
   for(let f=0;f<45&&!c.state.result;f++){
    if(f===1)io.setKey('KeyJ',true);
    sim.update(1/60,io.sample());
    const events=sim.drainEvents();
    c.updateMetrics(1/60,sim.snapshot.combo,events.filter(e=>e.type==='hit'&&e.targetId==='player').reduce((sum,e)=>sum+(e.amount||0),0));
    for(const e of events){
     if(e.type==='hit'&&e.targetId==='chief/chief'&&e.moveId==='cinder_bolt')hits.push(e.amount!);
     if(e.type==='kill'&&e.targetId){const slain=sim.enemies.find(a=>a.uid===e.targetId)!;expect(slain.dead).toBe(true);expect(c.recordKill(slain.uid,slain.definitionId)).toBe(true);}
    }
   }
   expect(hits).toEqual([13]);expect(c.state.result).toMatchObject({reason:'victory',first:false,drops:{soot_token:3}});
  }finally{io.dispose();sim.dispose();}
  assertPinned(c);expect(c.returnTown()).toBe(true);
  const cold=Campaign.load(store)!;assertPinned(cold);
  expect(cold.state.clears.rootcourt).toBe(2);expect(cold.state.inventory.rootseal).toBe(1);
  expect(cold.state.claims['settled:run-2']).toBe(true);
  const prior=runtime.campaign;
  try{
   runtime.campaign=cold;
   const html=renderToStaticMarkup(createElement(WorldMap,{view:{...runtime.getSnapshot(),campaign:cold.state}}));
   expect(html).toMatch(/data-dungeon="sevenbridge"[^>]*aria-pressed="true"/);
   expect(html.match(/<button[^>]+id="enterDungeon"[^>]*>/)?.[0]).not.toContain('disabled');
  }finally{runtime.campaign=prior;}
  expect(cold.enterDungeon(cold.trackedMission()!.dungeon)).toBe(true);
  expect(cold.currentRoom()?.key).toBe('ford');
 });
 it('第一次令已接的主线可交付时，仍追踪新到手的交付目标',()=>{
  const c=Campaign.create('swordsman','standard',storage());acceptAtKeeper(c,'q1');acceptAtKeeper(c,'bridge_keys');
  assertPinned(c);expect(c.enterDungeon('rootcourt')).toBe(true);replayDomainRoomReceipts(c);
  expect(c.missionStatus('q1')).toBe('ready');expect(c.state.trackedQuest).toBe('q1');
 });
 it('主线已可交付但选择留着以后交，再刷一次也不盖掉手动追踪',()=>{
  const c=Campaign.create('swordsman','standard',storage());acceptAtKeeper(c,'q1');acceptAtKeeper(c,'bridge_keys');
  expect(c.enterDungeon('rootcourt')).toBe(true);replayDomainRoomReceipts(c);
  expect(c.returnTown()).toBe(true);expect(c.trackQuest('bridge_keys')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
  replayDomainRoomReceipts(c);expect(c.missionStatus('q1')).toBe('ready');assertPinned(c);
 });
});
