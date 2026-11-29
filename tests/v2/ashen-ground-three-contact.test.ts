import {describe,expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CampaignState} from '../../src/domain/types';

describe('贯步保住首访赫尔贴身正面的命中确认',()=>{
 it('同一真档近贴中立出刀，六段都打原敌且不靠持续J或转身续上',()=>{
  const raw=readFileSync(new URL('./fixtures/first-herl-neutral-confirm.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe('74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2');
  const state:CampaignState=JSON.parse(raw);
  expect(state.run?.room).toBe('chief');
  const c=new Campaign(state,null),sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},difficulty:state.difficulty,seed:state.runCounter+17});
  sim.restore(state.run!.checkpoint!);
  const keys=new InputController(new EventTarget() as Window);
  let next=161,finishAt:number|undefined;const starts:string[]=[],hits:unknown[]=[],taken:number[]=[],foe=sim.enemies[0],p=sim.player;
  try{
   for(let tick=0;tick<=280;tick++){
    if(tick===0){keys.setKey('KeyD',true);keys.setKey('KeyW',true);}
    if(tick===9||tick===16)keys.setKey('KeyW',false);
    if(tick===15)keys.setKey('KeyW',true);
    if(tick===161)keys.setKey('KeyD',false);
    if(tick===next){keys.setKey('KeyJ',true);keys.setKey('KeyJ',false);}
    sim.update(1/60,keys.sample());
    for(const e of sim.drainEvents()){
     if(e.type==='hit'&&e.targetId===p.uid)taken.push(e.amount??0);
     if(e.actorId!==p.uid||!/^ground_[1-6]$/.test(e.moveId??''))continue;
     if(e.phase==='start'){
      starts.push(e.moveId!);
      if(e.moveId==='ground_4'||e.moveId==='ground_5')expect(foe.x-p.x).toBeGreaterThan(0);
     }
     if(e.type==='hit'&&e.targetId===foe.uid){
      hits.push([e.moveId,e.amount]);
      if(e.moveId!=='ground_6')next=tick+1;
      else finishAt=sim.snapshot.time;
     }
    }
    if(finishAt!==undefined&&sim.snapshot.time>=finishAt+4/60-1e-6)break;
   }
   expect(starts).toEqual(Array.from({length:6},(_,i)=>'ground_'+(i+1)));
   expect(hits).toEqual([30,30,34,31,34,44].map((n,i)=>['ground_'+(i+1),n]));
   expect(taken).toEqual([]);
  }finally{sim.dispose();keys.dispose();}
 });
});
