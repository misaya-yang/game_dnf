import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {SAVE_KEY} from '../../src/save/storage';
import type {CombatCheckpoint,CombatEvent} from '../../src/shared/types';

const file=new URL('./fixtures/paid-ward-moonquay.raw.json',import.meta.url);
const sha='03ba6f3c69d0cb5ff682c6776b85f608faf6c7436b4fc5ba522ce606bee2223c';
const absorbed=(e:CombatEvent)=>e.actorId==='player'&&e.type==='action'&&e.phase==='ward-absorb';
function room(c:Campaign){
 const r=c.currentRoom()!,s=new CombatSystem({player:c.getLoadout(),width:r.width||1280,difficulty:c.state.difficulty,spawn:{x:176,y:445},enemies:c.spawns(),seed:c.state.runCounter+17});
 const checkpoint=c.checkpoint();if(checkpoint)s.restore(checkpoint);return s;
}
function sample(s:CombatSystem,io:InputController){s.update(1/60,io.sample());return s.drainEvents();}
function fixture(cap:number,cast=true){
 // Real same-bundle native two-chapter save; no modified quest, reward, actor, or enemy state.
 let saved=readFileSync(file,'utf8');expect(createHash('sha256').update(saved).digest('hex')).toBe(sha);
 const store={getItem:(k:string)=>k===SAVE_KEY?saved:null,setItem:(k:string,v:string)=>{if(k===SAVE_KEY)saved=v;}};
 const c=Campaign.load(store)!;expect([c.state.classId,c.state.level,c.state.town,c.missionStatus('q2')]).toEqual(['mage',7,'moonquay','complete']);
 const q=content.quests.q3,npc=c.currentTown().peoplePositions[q.host];c.setTownPosition(npc.x,npc.y,true);
 expect(c.acceptQuest(q.id,q.host)).toBe(true);expect(c.learn('ice_mirror')).toBe(true);expect(c.equipSkill('ice_mirror',4)).toBe(true);
 expect(c.enterDungeon('tidalwell','standard')).toBe(true);expect(c.currentRoom()?.key).toBe('steps');
 const s=room(c),io=new InputController(new EventTarget() as Window),p=s.player,events:CombatEvent[]=[];
 let baseMana=0,cost=0,walkSouth=true;
 try{
  io.setKey('KeyD',true);io.setKey('KeyS',true);
  for(let f=0;f<=cap;f++){
   if(f===86)io.setKey('KeyD',false);
   if(walkSouth&&p.y>=472.55){io.setKey('KeyS',false);walkSouth=false;}
   if(cast&&f===101){baseMana=p.mana;io.setKey('KeyC',true);io.setKey('KeyC',false);}
   events.push(...sample(s,io));
   if(cast&&f===101)cost=baseMana-p.mana;
  }
  const checkpoint=s.checkpoint(),authority={pool:p.statuses.ward??0,remaining:p.statuses.wardTime??0,hp:p.hp,cd:p.cooldowns.ice_mirror??0,mp:p.mana};
  expect(c.saveCheckpoint(checkpoint)).toBe(true);
  return {c,store,checkpoint,authority,cost,events,raw:saved};
 }finally{io.dispose();s.dispose();}
}

describe('已付费的护壳续当前房时不作废，不借读档重赠或延长',()=>{
 it('真实已耗霜镜：重启只续54.32/2.9167秒，挡同一26.4矛，双次冷读不回满',()=>{
  const {store,authority,cost,events}=fixture(159);
  expect(cost).toBe(16);
  expect(events.filter(absorbed).map(e=>e.amount)).toEqual([18.48]);
  expect(authority).toMatchObject({pool:expect.closeTo(54.32,7),remaining:expect.closeTo(2.9166667,6),hp:364,cd:expect.closeTo(8.8333333,6)});
  const c=Campaign.load(store)!;expect(c.state.run?.id).toBe('run-3');
  const s=room(c),io=new InputController(new EventTarget() as Window);
  try{
   expect(s.player.statuses.ward).toBe(authority.pool);
   expect(s.player.statuses.wardTime).toBe(authority.remaining);
   expect(s.player.cooldowns.ice_mirror).toBe(authority.cd);
   expect(s.player.mana).toBe(authority.mp);
   expect(s.snapshot.zones.filter(z=>z.kind==='ward')).toHaveLength(1);
   expect(s.drainEvents()).toEqual([]); // no new casting, reward/receipt, or absorb announcement
   const resumed:CombatEvent[]=[];
   for(let f=0;f<=108;f++)resumed.push(...sample(s,io));
   expect(resumed.filter(absorbed)).toMatchObject([{amount:26.4,targetId:'steps/mob0',data:{sourceMove:'harpooner-0'}}]);
   expect(resumed.filter(e=>e.type==='hit'&&e.targetId==='player')).toEqual([]);
   expect(s.player.hp).toBe(364);
   const exactRemaining=s.player.statuses.wardTime,exactPool=s.player.statuses.ward;
   expect(exactPool).toBeCloseTo(27.92,7);expect(exactRemaining).toBeLessThan(authority.remaining);
   expect(c.saveCheckpoint(s.checkpoint())).toBe(true);
   const again=room(Campaign.load(store)!);
   try{
    expect(again.player.statuses.ward).toBe(exactPool);expect(again.player.statuses.wardTime).toBe(exactRemaining);
    expect(again.drainEvents()).toEqual([]);
   }finally{again.dispose();}
   for(let f=109;f<=195;f++)resumed.push(...sample(s,io));
   expect(resumed.filter(absorbed).map(e=>e.amount)).toEqual([26.4,25.52]);
   expect(resumed.filter(e=>e.type==='hit'&&e.targetId==='player')).toMatchObject([{amount:18,moveId:'drownedglider-1'}]);
   expect(s.player.statuses.ward).toBe(0);expect(s.player.statuses.wardTime).toBe(0);
   expect(s.checkpoint().ward).toBeUndefined();expect(c.saveCheckpoint(s.checkpoint())).toBe(true);
   expect(Campaign.load(store)?.checkpoint()?.ward).toBeUndefined();
  }finally{io.dispose();s.dispose();}
 });
 it('付费但未释放、未付费旧档都不能用读档生成护壳',()=>{
  for(const paid of [false,true]){
   const f=fixture(101,paid),c=Campaign.load(f.store)!;
   expect(f.cost).toBe(paid?16:0);expect(c.checkpoint()?.ward).toBeUndefined();
   if(paid)expect(c.checkpoint()?.player.cooldowns.ice_mirror).toBeGreaterThan(9);
   const s=room(c);try{
    expect(s.player.statuses.ward??0).toBe(0);expect(s.snapshot.zones.filter(z=>z.kind==='ward')).toHaveLength(0);
   }finally{s.dispose();}
  }
 });
 it('输入验证：非有限、负值或只剩一种余量的异常 checkpoint 不复活',()=>{
  const f=fixture(159),s=room(f.c);
  try{
   const bad:NonNullable<CombatCheckpoint['ward']>[]=[
    {amount:54,remaining:Infinity},{amount:Infinity,remaining:1},
    {amount:54,remaining:NaN},{amount:0,remaining:1},{amount:54,remaining:0},
    {amount:-5,remaining:1},{amount:54,remaining:-1},
   ];
   for(const ward of bad){
    s.restore({...f.checkpoint,ward});
    expect(s.player.statuses.ward??0).toBe(0);expect(s.snapshot.zones.filter(z=>z.kind==='ward')).toHaveLength(0);
   }
  }finally{s.dispose();}
 });
});
