import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url));
type Tap=readonly [number,string];
function drive(again:number,more:Tap[]=[],face=0){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:'standard',seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),events:{t:number;v:CombatEvent}[]=[],frames=[];
  const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
  try{
    for(let t=0;t<246;t++){
      if(t===0){i.setKey('KeyD',true);i.setKey('KeyW',true);tap('KeyE');}
      if(t===19)i.setKey('KeyW',false);if(t===91)i.setKey('KeyD',false);
      if(t===again){if(face<0)i.setKey('KeyA',true);tap('KeyE');if(face<0)i.setKey('KeyA',false);}
      for(const [tick,key]of more)if(t===tick)tap(key);
      const p=s.player,q={t,cd:p.cooldowns.rime_bolt||0,x:p.x,y:p.y,hp:p.hp,action:p.action?.id,mp:p.mana};
      s.update(1/60,i.sample());
      frames.push({...q,afterMP:p.mana});events.push(...s.drainEvents().map(v=>({t,v})));
    }
  }finally{i.dispose();s.dispose();}
  const starts=(id:string)=>events.filter(({v})=>v.phase==='start'&&v.moveId===id&&v.actorId==='player').map(x=>x.t);
  const hits=events.filter(({v,t})=>t>190&&v.type==='hit').map(({t,v})=>[t,v.moveId,v.targetId,v.amount]);
  return{events,frames,starts,hits};
}

it('首访小径：空闲时提前六拍点一次凝霜针，和真正就绪拍施放完全一致；过早、晚按或反向都不保命',()=>{
  const early=drive(199),onTime=drive(205),tooEarly=drive(194),none=drive(-1),late=drive(221),away=drive(199,[],-1);
  expect(early.frames[199].cd).toBeCloseTo(.10,8);expect(early.frames[199].action).toBeUndefined();
  expect(early.frames[199].hp).toBe(220);expect(early.frames[199].x).toBeCloseTo(502.233397,5);
  expect(early.events).toEqual(onTime.events);expect(early.frames).toEqual(onTime.frames);
  expect(early.starts('rime_bolt')).toEqual([0,205]);expect(early.frames[204].afterMP).toBe(100);expect(early.frames[205].afterMP).toBe(89);
  expect(early.hits).toEqual([[211,'rime_bolt','path/mob1',36]]);
  expect(tooEarly.events).toEqual(none.events);expect(tooEarly.hits).toEqual([[221,'thornhound-0','player',18]]);
  expect(late.starts('rime_bolt')).toEqual([0,221]);expect(late.hits).toEqual([[221,'thornhound-0','player',18]]);
  expect(away.hits).toEqual([[210,'rime_bolt','path/mob0',36],[225,'thornhound-0','player',18]]);
});
it('到期边界不会扣两次，过期边不能压住同拍的雷；后按闪避可以撤销待发的冰针',()=>{
  const expire=drive(195,[[195,'KeyR']]),lightning=drive(-1,[[195,'KeyR']]),last=drive(196),clear=drive(205);
  expect(expire.events).toEqual(lightning.events);expect(expire.starts('spark_chain')).toEqual([195]);
  expect(last.events).toEqual(clear.events);
  const spam=drive(199,[[199,'KeyE'],[201,'KeyE']]),evade=drive(199,[[201,'KeyK']]),dodge=drive(-1,[[201,'KeyK']]);
  expect(spam.events).toEqual(clear.events);expect(spam.frames).toEqual(clear.frames);
  expect(evade.events).toEqual(dodge.events);expect(evade.starts('mage_blink')).toEqual([201]);
  expect(evade.starts('rime_bolt')).toEqual([0]);
});
