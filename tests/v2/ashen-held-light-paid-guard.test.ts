import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {SAVE_KEY} from '../../src/save/storage';
import type {CombatEvent} from '../../src/shared/types';

const chief='chief/chief', stance='bell_counter';
const fixtures={
  chief:['sword-bell-chief-before-hook','ed750c120cf1a051dc2fa936a78bf2f701a707bb28ab84c090c85659bd1b785a',6],
  script:['first-sword-bell-script-guard','c58dd78fafbaae7044b568cf4ed064bbfc6156d17ef459ebf5dc0a7fe8c70266',5],
  choir:['first-sword-bell-choir-standard','062761b8744f8fc99e0e84a586f7841f37df8f1fa536f5bd10f558377732b8d8',5],
} as const;
type E=CombatEvent&{tick:number};
type Options={room?:keyof typeof fixtures;walk?:number;depth?:number;cast?:number;light?:number;release?:boolean;
  retap?:number;holdUntil?:number;wrong?:boolean;art?:'KeyC'|'KeyL'|null};
function replay({room='chief',walk=115,depth=0,cast=235,light=219,release=false,retap,
  wrong=false,holdUntil,art='KeyC'}:Options={}){
  const [file,sig,level]=fixtures[room],raw=readFileSync(new URL('./fixtures/'+file+'.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe(sig);
  const disk=new Map([[SAVE_KEY,raw]]),c=Campaign.load({getItem:k=>disk.get(k)??null,setItem:(k,v)=>{disk.set(k,v);}})!;
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.dungeon,c.state.run?.room])
    .toEqual(['swordsman','standard',level,'belltower',room]);
  expect(c.state.defeated).toContain('rootwarden');
  const previous=c.currentBook().points,oldRevision=c.state.revision;
  expect(c.currentBook().equipped[4]).toBeNull();
  expect(c.learn(stance,4)).toBe(true);
  expect(c.currentBook().points).toBe(previous-1);
  expect(c.state.revision).toBe(oldRevision+1);
  expect(c.getLoadout().equipped[4]).toBe(stance);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  s.restore(c.checkpoint()!);
  const k=new InputController(new EventTarget() as Window),events:E[]=[],p=s.player, hp=p.hp;
  const frames:Array<{x:number;y:number;z:number;hp:number;guard:number;pose:string;move?:string}>=[];
  const tap=(v:string)=>{k.setKey(v,true);k.setKey(v,false);};
  let pay:number|undefined,cd:number|undefined;
  try{
    for(let t=0;t<cast+87;t++){
      if(t===0){k.setKey('KeyD',true);if(depth)k.setKey('KeyS',true);}
      if(t===walk)k.setKey('KeyD',false);
      if(depth&&t===depth)k.setKey('KeyS',false);
      if(t===light)k.setKey('KeyJ',true);
      if(t===cast&&release)k.setKey('KeyJ',false);
      if(t===cast&&art){
        if(wrong)k.setKey('KeyA',true);
        tap(art);
        if(wrong)k.setKey('KeyA',false);
      }
      if(t===retap){k.setKey('KeyJ',false);tap('KeyJ');}
      if(t===(holdUntil??cast+78))k.setKey('KeyJ',false);
      const previous=p.stamina;
      s.update(1/60,k.sample());
      for(const e of s.drainEvents()){
        if(e.type==='action'&&e.moveId===stance&&e.phase==='start'){pay=previous-p.stamina;cd=p.cooldowns[stance];}
        events.push({...e,tick:t});
      }
      frames.push({x:p.x,y:p.y,z:p.z,hp:p.hp,guard:p.statuses.guard??0,pose:p.pose,move:p.action?.id});
    }
    return {events,frames,hp,end:p.hp,pay,cd};
  }finally{k.dispose();s.dispose();}
}
type Run=ReturnType<typeof replay>;
const contacts=(r:Run,target:string)=>r.events.filter(e=>e.type==='hit'&&e.targetId===target);
const losses=(r:Run,from=0)=>contacts(r,'player').filter(e=>e.tick>=from);
const catches=(r:Run)=>r.events.filter(e=>e.type==='parry').map(e=>[e.tick,e.moveId,e.targetId]);
const replies=(r:Run)=>r.events.filter(e=>e.type==='hit'&&e.moveId===stance).map(e=>[e.tick,e.targetId,e.amount]);
const exits=(r:Run)=>r.events.filter(e=>e.type==='action'&&e.moveId===stance&&['parry','cancel','interrupted','end'].includes(e.phase??''))
  .map(e=>[e.tick,e.phase,e.kind]);
const beat=(r:Run)=>r.events.find(e=>e.type==='action'&&e.moveId===stance&&e.phase==='start')?.tick;

it('二章真钟圣：原长按 J 不会提前收掉已付费的守势，挡击和自动反斩与松 J 相同',()=>{
  const hold=replay(),released=replay({release:true});
  expect([beat(hold),hold.pay,hold.cd]).toEqual([244,17,8.5]);
  expect([beat(released),released.pay,released.cd]).toEqual([244,17,8.5]);
  expect(hold.events.filter(e=>e.tick<=261)).toEqual(released.events.filter(e=>e.tick<=261));
  expect(hold.frames.slice(0,262)).toEqual(released.frames.slice(0,262));
  expect(hold.frames[260]).toMatchObject({guard:expect.any(Number),pose:'guard',move:stance,hp:320});
  expect(hold.frames[260].guard).toBeGreaterThan(.8);
  expect(catches(hold)).toEqual([[261,'bellsaint-0',chief]]);
  expect(replies(hold)).toEqual([[261,chief,186]]);
  expect(exits(hold)).toEqual([[261,'parry',undefined]]);
  expect([hold.frames[261].guard,hold.end,released.end]).toEqual([0,320,320]);
  expect(hold.events.find(e=>e.tick>261&&e.type==='hit'&&e.actorId==='player')?.moveId).toBe('ground_1');
});

it.each([
  [{room:'script',walk:55,cast:65,light:49},74,115,'bellpilgrim-0','script/mob1',157,316],
  [{room:'choir',walk:55,depth:10,cast:99,light:83},109,134,'moth-0','choir/mob0',64,219],
] as const)('非 Boss 原档也能用守势接住真实刀或扑击 (%j)',(o,start,at,move,id,damage,hp)=>{
  const a=replay(o),letGo=replay({...o,release:true});
  expect([beat(a),a.pay,a.cd]).toEqual([start,17,8.5]);
  expect(catches(a)).toEqual([[at,move,id]]);
  expect(replies(a)).toEqual([[at,id,damage]]);
  expect(a.events.filter(e=>e.tick<=at)).toEqual(letGo.events.filter(e=>e.tick<=at));
  expect([a.hp,a.end,letGo.end]).toEqual([hp,hp,hp]);
});

it('二章真钟圣：明确重新点 J 照旧收势，不能边反斩边抢轻击',()=>{
  const a=replay({retap:253}),b=replay({art:null});
  expect([beat(a),a.pay,a.cd]).toEqual([244,17,8.5]);
  expect(exits(a)).toEqual([[257,'cancel','ground_1']]);
  expect(contacts(a,chief).some(e=>e.tick===260&&e.moveId==='ground_1')).toBe(true);
  expect(catches(a)).toEqual([]);
  expect(replies(a)).toEqual([]);
  expect(losses(a).map(e=>[e.tick,e.moveId,e.amount])).toEqual([[265,'bellsaint-0',31]]);
  expect(losses(b).map(e=>[e.tick,e.moveId,e.amount])).toEqual([[266,'bellsaint-0',31]]);
});

it('二章真钟圣：错向或红印仍会中招，架势不能当无敌',()=>{
  const wrong=replay({wrong:true}),red=replay({walk:155,cast:420,light:404});
  expect([beat(wrong),wrong.pay,wrong.frames[260].guard>.8]).toEqual([244,17,true]);
  expect(replies(wrong)).toEqual([]);
  expect(exits(wrong)).toEqual([[261,'interrupted',undefined]]);
  expect(losses(wrong).map(e=>[e.tick,e.moveId,e.amount])).toEqual([[261,'bellsaint-0',31]]);
  expect([beat(red),red.pay,red.frames[482].guard>.2]).toEqual([429,17,true]);
  expect(replies(red)).toEqual([]);
  expect(exits(red)).toEqual([[483,'interrupted',undefined]]);
  expect(losses(red,429).map(e=>[e.tick,e.moveId,e.amount])).toEqual([[483,'bellsaint-rite',29]]);
});

it('二章真钟圣：没接到时只等到原守势归零；松开再点 L 仍是普通架锋',()=>{
  const a=replay({walk:135,cast:145,light:129,holdUntil:229}),b=replay({cast:251,release:true,art:'KeyL'});
  expect([beat(a),a.pay,a.cd]).toEqual([154,17,8.5]);
  expect(a.frames[222].guard).toBeGreaterThan(0);
  expect(a.frames[223].guard).toBe(0);
  expect(exits(a)).toEqual([[223,'cancel','ground_1']]);
  expect(replies(a)).toEqual([]);
  expect(a.end).toBe(a.hp);
  expect([beat(b),b.pay]).toEqual([undefined,undefined]);
  expect(catches(b)).toEqual([[266,'bellsaint-0',chief]]);
  expect(replies(b)).toEqual([]);
  expect(losses(b)).toEqual([]);
});
