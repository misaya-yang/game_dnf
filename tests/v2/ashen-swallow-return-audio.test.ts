import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-sword-bell-script-guard.raw.json',import.meta.url));
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const move='swallow_blades',outSound=1850,armedSound=2620;
type Arm='thread'|'miss'|'hunt';
function trial(arm:Arm,settings=low){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('c58dd78fafbaae7044b568cf4ed064bbfc6156d17ef459ebf5dc0a7fe8c70266');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.state.run?.dungeon,c.state.run?.room]).toEqual(['swordsman','standard','belltower','script']);
  expect(c.learn(move)).toBe(true);expect(c.equipSkill(move,4)).toBe(true);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},
     difficulty:c.state.difficulty,seed:c.state.runCounter+17});sim.restore(c.checkpoint()!);
  const input=new InputController(new EventTarget() as Window),sound=new Soundscape({} as never);
  const mixer=sound as unknown as {ready():boolean;note(f:number,...a:unknown[]):void;rustle(f:number,...a:unknown[]):void};
  const ready=vi.spyOn(mixer,'ready').mockReturnValue(true),tone=vi.spyOn(mixer,'note').mockImplementation(()=>{}),
    rustle=vi.spyOn(mixer,'rustle').mockImplementation(()=>{});
  const events:Array<CombatEvent&{tick:number}>=[],sample=new Map<number,{note:number[];noise:number[]}>();
  const tap=(k:string)=>{input.setKey(k,true);input.setKey(k,false);};
  let paid:number|undefined,cd:number|undefined,prefix:unknown;
  try{
    input.setKey('KeyS',true);
    for(let tick=0;tick<=285;tick++){
      const stamina=sim.player.stamina;
      if(tick===22)input.setKey('KeyS',false);
      if(tick===119){
        prefix=structuredClone(sim.snapshot);
        if(arm!=='hunt')input.setKey('KeyW',true);tap('KeyC');if(arm!=='hunt')input.setKey('KeyW',false);
      }
      if(arm==='miss'&&tick===159)input.setKey('KeyW',true);
      if(arm==='miss'&&tick===179)input.setKey('KeyW',false);
      sim.update(1/60,input.sample());
      if(tick===119){paid=stamina-sim.player.stamina;cd=sim.player.cooldowns[move];}
      const es=sim.drainEvents();events.push(...es.map(e=>({...e,tick})));
      tone.mockClear();rustle.mockClear();sound.consume(es,settings);
      if(tone.mock.calls.length||rustle.mock.calls.length)
        sample.set(tick,{note:tone.mock.calls.map(a=>a[0]),noise:rustle.mock.calls.map(a=>a[0])});
    }
  }finally{input.dispose();sim.dispose();sound.destroy();}
  return {events,sample,prefix,paid,cd,ready:ready.mock.calls.length,
    blades:events.filter(e=>e.type==='projectile'&&e.moveId===move&&e.actorId==='player'),
    hits:events.filter(e=>e.type==='hit'&&e.moveId===move&&e.actorId==='player').map(e=>[e.tick,e.targetId,e.amount,e.data?.blocked]),
    at:(t:number)=>sample.get(t)??{note:[],noise:[]},
    special:[...sample].flatMap(([t,m])=>m.noise.filter(v=>v===outSound||v===armedSound).map(v=>[t,v]))
  };
}

describe('燕归匣：无伤去程不是切人，真正武装的返刃才有声',()=>{
  it('二章同存档合法学习：回斩独立于起手、区域脉冲、普通飞剑寻敌和原样回收',()=>{
    const recall=trial('thread'),hunt=trial('hunt');
    expect(recall.prefix).toEqual(hunt.prefix);
    expect([recall.paid,recall.cd,hunt.paid,hunt.cd]).toEqual([16,5.1,16,5.1]);
    expect(recall.hits).toEqual([[198,'script/mob1',24,false],[210,'script/mob1',21,false],[226,'script/mob1',27,false]]);
    expect(hunt.hits).toEqual([[140,'script/mob1',12,true],[148,'script/mob1',12,true],[156,'script/mob1',12,true]]);
    expect(recall.special).toEqual([[128,outSound],[137,outSound],[147,outSound],[159,armedSound],[171,armedSound],[181,armedSound]]);
    expect(hunt.special).toEqual([]);
    expect(recall.blades.map(e=>[e.tick,e.phase,e.data?.committedReturn])).toEqual([
      [128,'release',true],[137,'release',true],[147,'release',true],[159,'return',true],[171,'return',true],[181,'return',true]]);
    expect(hunt.blades.filter(e=>e.phase==='return').map(e=>e.tick)).toEqual([140,148,156]);
    expect(hunt.blades.every(e=>e.data?.committedReturn===undefined)).toBe(true);
    for(const tick of [128,137,147]){
      expect(recall.events.some(e=>e.tick===tick&&e.moveId===move&&e.type==='zone'&&e.phase==='pulse')).toBe(true);
      expect(recall.at(tick).note).not.toContain(790);expect(recall.at(tick).noise).not.toContain(4300);
    }
    for(const e of hunt.blades.filter(e=>e.phase==='return'))expect(hunt.at(e.tick).note).toContain(460);
  });
  it('真正折回但三刃都没撞到仍同样武装，不加命中声。友效开关无差，静音连调度都不触',()=>{
    const recall=trial('thread'),miss=trial('miss'),full=trial('thread',{...low,effects:true}),muted=trial('thread',{...low,muted:true});
    expect(recall.events.filter(e=>e.tick<159)).toEqual(miss.events.filter(e=>e.tick<159));
    expect(miss.blades.map(e=>[e.tick,e.phase,e.data?.committedReturn])).toEqual(recall.blades.map(e=>[e.tick,e.phase,e.data?.committedReturn]));
    expect(miss.special).toEqual(recall.special);expect(miss.hits).toEqual([]);
    expect(miss.at(159)).toEqual({note:[],noise:[armedSound]});
    expect(full.sample).toEqual(recall.sample);expect(muted.events).toEqual(recall.events);
    expect(muted.sample.size).toBe(0);expect(muted.ready).toBe(0);
  });
});
