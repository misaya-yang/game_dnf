import{describe,expect,it}from'vitest';
import{Campaign}from'../../src/domain/Campaign';
import{CombatSystem}from'../../src/game/combat/CombatSystem';
import{InputController}from'../../src/game/combat/bindings';
import type{CombatEvent}from'../../src/shared/types';
import sword from './fixtures/first-sword-kiln-rise-retreat.raw.json';
import mage from './fixtures/first-mage-kiln-frost-mark.raw.json';

const ash='kiln/mob0',bow='kiln/mob1',arrow='cinderbow-0';
function play(hero:'sword'|'mage',arm:'bait'|'closer'|'bypass'){
 // Both exact game-written saves used only legal movement keys after entering
 // the live room. The phase, enemy geometry and contact order are production.
 const c=new Campaign(structuredClone(hero==='sword'?sword:mage) as unknown as ConstructorParameters<typeof Campaign>[0],null);
 const sim=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width||1280,enemies:c.spawns(),
   difficulty:c.state.difficulty,seed:c.state.runCounter+17}),input=new InputController(new EventTarget() as Window);
 sim.restore(c.checkpoint()!);const held=new Set<string>(),journal:Array<CombatEvent&{tick:number}>=[];let lock=-1;
 let contact:{hp:number;poise:number;stagger:number;action:unknown;x:number;y:number}|undefined;
 const a=sim.enemies.find(e=>e.uid===ash)!;
 try{for(let n=0;n<190;n++){
  const keys=new Set<string>();if(n<42)keys.add('KeyD');if(n<34)keys.add('KeyS');
  if(lock>=0&&n>=lock+15){
   if(n<lock+15+(arm==='bypass'?31:8))keys.add('KeyW');
   if(arm==='closer'&&n<lock+22)keys.add('KeyD');
  }
  for(const k of held)if(!keys.has(k)){held.delete(k);input.setKey(k,false);}
  for(const k of keys)if(!held.has(k)){held.add(k);input.setKey(k,true);}
  sim.update(1/60,input.sample());for(const e of sim.drainEvents()){
   if(e.moveId===arrow&&e.actorId===bow&&e.phase==='windup'&&lock<0)lock=n;
   if(e.moveId===arrow&&e.phase==='intercept'&&e.kind==='bolt-cover')
    contact={hp:a.hp,poise:a.poise,stagger:a.stagger,action:a.action,x:a.x,y:a.y};
   journal.push({...e,tick:n});
  }
 }}finally{sim.dispose();input.dispose();}
 return {lock,release:journal.find(e=>e.moveId===arrow&&e.phase==='release'),contact,
  interception:journal.find(e=>e.moveId===arrow&&e.phase==='intercept'),cue:journal.find(e=>e.text==='柴刀挡箭 · 亡卒失势'),
  took:journal.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount]),
  accidental:journal.filter(e=>e.type==='hit'&&e.targetId===ash||e.type==='kill')};
}

describe('炭窑原弓箭打到正在挥的柴刀才会被截，不把闲站敌人当万能掩体',()=>{
 it.each([['sword',40,102,160,151,163],['mage',31,93,150,142,154]]as const)('实进炭窑 %s：同锁线选身位，真刀挡住或正常吃15', (hero,lock,release,parry,other,lose)=>{
  const bait=play(hero,'bait'),closer=play(hero,'closer'),around=play(hero,'bypass');
  for(const r of [bait,closer,around]){
   expect(r.lock).toBe(lock);
   expect(r.release?.tick).toBe(release);
   const {id:_r,...bolt}=r.release!,{id:_b,...baitBolt}=bait.release!;
   expect(bolt).toEqual(baitBolt);
   expect(r.accidental).toEqual([]);
  }
  expect(bait.took).toEqual([[other,'ashbone-0',14]]);
  expect(bait.interception).toMatchObject({tick:parry,targetId:ash,kind:'bolt-cover'});
  expect(bait.contact).toMatchObject({hp:100,poise:35,stagger:.43,action:null});
  expect(bait.cue?.tick).toBe(parry);
  expect(closer.interception).toBeUndefined();
  expect(closer.took.at(-1)).toEqual([lose,'cinderbow-0',15]);
  expect(around.interception).toBeUndefined();
  expect(around.took).toEqual([]);
 });
});
