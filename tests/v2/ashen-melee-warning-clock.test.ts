import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CampaignState} from '../../src/domain/types';

describe('负薪亡卒真最后有效斩击与地面预警同一拍',()=>{
 it('原生小径北侧让出纵深，真实晚回仍受原伤，但碰撞帧不再消失预警',()=>{
  function play(comeBack:boolean){
   const d=1/60,raw:CampaignState=JSON.parse(readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url),'utf8'));
   const c=new Campaign(raw,null);
   const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},difficulty:raw.difficulty,seed:raw.runCounter+17});
   s.restore(raw.run!.checkpoint!);
   const keys=new InputController(new EventTarget() as Window);
   const guard=s.enemies[0],states:Array<[number,string|undefined,boolean|undefined]>=[],hits:Array<[number,number,boolean|undefined]>=[];
   const zone=()=>s.snapshot.zones.find(z=>z.owner===guard.uid&&z.kind==='tell-melee');
   let wind=-1,firstActive=-1,lastActive=-1;
   try{
    for(let t=0;t<=214;t++){
     if(t===146)keys.setKey('KeyW',true);if(t===157)keys.setKey('KeyW',false);
     if(t===209&&comeBack)keys.setKey('KeyS',true);
     s.update(d,keys.sample());
     if(t>=145)states.push([t,guard.action?.phase,zone()?.active]);
     if(guard.action?.phase==='active'){if(firstActive<0)firstActive=t;lastActive=t;}
     for(const e of s.drainEvents()){
      if(e.actorId!==guard.uid||e.moveId!=='ashbone-0')continue;
      if(e.type==='action'&&e.phase==='windup')wind=t;
      if(e.type==='hit'&&e.targetId==='player')hits.push([t,e.amount!,zone()?.active]);
     }
    }
    expect(wind).toBe(145);expect(firstActive).toBe(201);expect(lastActive).toBe(comeBack?212:209); // Contact holds the already active snapshot through three stop calls.
    expect(states.every(([,phase,active])=>phase==='active'?active===true:phase==='startup'?active===false:active===undefined)).toBe(true);
    return hits;
   }finally{keys.dispose();s.dispose();}
  }
  expect(play(true)).toEqual([[209,14,true]]);
  expect(play(false)).toEqual([]);
 });
});
