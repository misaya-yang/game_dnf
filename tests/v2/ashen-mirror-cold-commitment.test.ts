import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-greyharbor-mirror-choice.raw.json',import.meta.url));
type Plan={walk:number;row:number;cast:number;follow:number;end:number;diagonal?:true;trail?:'KeyR'|'KeyV';bind?:true};
const line:Plan={walk:13,row:18,cast:105,follow:113,end:257};
const pressure:Plan={walk:136,row:-45,cast:305,follow:313,end:442};
function play(k:Plan,explicit:boolean){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.route,c.state.town,c.state.quests.q1]).toEqual(['mage',4,'town','greyharbor','complete']);
  expect(c.learn('ice_mirror',4)).toBe(true);
  if(k.bind)expect(c.equipSkill('rime_bolt',5)).toBe(true);
  const scribe=c.currentTown().peoplePositions.scribe;
  c.setTownPosition(scribe.x,scribe.y);expect(c.acceptQuest('q2','scribe')).toBe(true);
  expect(c.enterDungeon('belltower','standard')).toBe(true);
  expect(c.currentRoom()?.key).toBe('market');
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:'standard',seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  const i=new InputController(new EventTarget() as Window),events:{t:number;e:CombatEvent}[]=[],frames=[];
  const tap=(key:string)=>{i.setKey(key,true);i.setKey(key,false);};
  const movement=k.row>0?'KeyS':'KeyW';
  const pos=()=>{
    const p=s.player;
    return {x:p.x,y:p.y,z:p.z,mp:p.mana,hp:p.hp,stamina:p.stamina,ward:p.statuses.ward||0,life:p.statuses.wardTime||0,
      inv:p.invulnerable,action:p.action?.id,age:p.action?.elapsed,riposte:p.statuses.riposte||0,
      mirror:p.cooldowns.ice_mirror||0,rime:p.cooldowns.rime_bolt||0,
      shell:s.snapshot.zones.some(z=>z.kind==='ward'&&z.owner==='player'),
      foes:s.enemies.map(e=>({x:e.x,y:e.y,z:e.z,hp:e.hp,action:e.action?.id}))};
  };
  try{
    if(k.walk)i.setKey('KeyD',true);if(k.row)i.setKey(movement,true);
    for(let t=0;t<k.end;t++){
      if(t===k.walk)i.setKey('KeyD',false);if(t===Math.abs(k.row))i.setKey(movement,false);
      if(t===k.cast)tap('KeyC');
      if(t===k.follow){
        // Keep the neutral control neutral on the spell edge. Holding only
        // S during the edge now genuinely asks for a planted ice fence.
        if(k.diagonal&&explicit)i.setKey('KeyS',true);
        if(explicit)i.setKey('KeyD',true);tap(k.trail||'KeyE');
        if(!explicit){i.setKey('KeyD',true);if(k.diagonal)i.setKey('KeyS',true);}
        i.setKey('KeyD',false);if(k.diagonal)i.setKey('KeyS',false);
      }
      const pre=pos();s.update(1/60,i.sample());const post=pos();
      frames.push({pre,post});events.push(...s.drainEvents().map(e=>({t,e})));
    }
  }finally{i.dispose();s.dispose();}
  const of=(f:(e:CombatEvent)=>boolean)=>events.filter(({e})=>f(e));
  const start=(id:string)=>of(e=>e.type==='action'&&e.actorId==='player'&&e.moveId===id&&e.phase==='start').map(x=>x.t);
  const absorb=of(e=>e.type==='action'&&e.moveId==='ward'&&e.phase==='ward-absorb').map(({t,e})=>[t,e.data?.sourceMove,e.amount]);
  const sold=of(e=>e.phase==='mirror-counter').map(({t,e})=>[t,e.moveId,Math.round(100*e.amount!)/100]);
  const needle=of(e=>e.type==='hit'&&e.moveId==='rime_bolt').map(({t,e})=>[t,e.targetId,e.amount,!!e.data?.blocked]);
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(x=>x.t>=k.cast).map(({t,e})=>[t,e.moveId,e.amount]);
  return{events,frames,start,absorb,sold,needle,hurt};
}

it('真二章墓市：可舍唯一剩余的盾换七拍真空档，贯穿三敌；普通出针保盾但只有远司祭命中',()=>{
  const wait=play(line,false),step=play(line,true);
  expect(step.frames.slice(0,113)).toEqual(wait.frames.slice(0,113));
  expect(step.frames[113].pre).toEqual(wait.frames[113].pre);
  expect(wait.absorb).toEqual([[112,'bellpilgrim-1',17.6]]);expect(step.absorb).toEqual(wait.absorb);
  expect(step.start('ice_mirror')).toEqual([105]);expect(wait.start('ice_mirror')).toEqual([105]);
  expect(step.frames[105].pre.mp-step.frames[105].post.mp).toBe(16);
  expect(step.start('rime_bolt')).toEqual([113]);expect(wait.start('rime_bolt')).toEqual([120]);
  expect(step.frames[113].pre.ward).toBeCloseTo(40.8,8);expect(wait.frames[120].post.ward).toBeCloseTo(40.8,8);
  expect(step.frames[113].post).toMatchObject({ward:0,life:0,shell:false,rime:3.3,riposte:0});
  expect(step.frames[113].post.inv).toBe(wait.frames[113].post.inv);
  expect(step.frames[113].pre.mp-step.frames[113].post.mp).toBe(11);
  expect(wait.frames[120].pre.mp-wait.frames[120].post.mp).toBe(11);
  expect(step.sold).toEqual([[113,'rime_bolt',40.8]]);
  expect(step.needle).toEqual([[118,'market/mob0',23,true],[143,'market/mob1',50,false],[169,'market/mob2',50,false]]);
  expect(wait.needle).toEqual([[170,'market/mob2',50,false]]);
  expect(step.events.some(({e})=>e.type==='parry'||e.phase==='evade')).toBe(false);
});
it('两个后续威胁都在时，保盾能挡实际司祭震击；盲目折盾同样空挥并吃原伤',()=>{
  const wait=play(pressure,false),step=play(pressure,true);
  expect(step.frames.slice(0,313)).toEqual(wait.frames.slice(0,313));
  expect(step.sold).toEqual([[313,'rime_bolt',42.56]]);expect(step.needle).toEqual([]);expect(wait.needle).toEqual([]);
  expect(wait.absorb).toEqual([[312,'moth-1',15.84],[381,'censer-0',24.64]]);
  expect(step.absorb).toEqual([[312,'moth-1',15.84]]);
  expect(wait.hurt).toEqual([[424,'moth-0',2]]);
  expect(step.hurt).toEqual([[381,'censer-0',25],[432,'moth-0',20]]);
});
it('预输入、太晚、盾已离手、斜向和别的法术都不误卖；跟随的是真正技能而非E按键',()=>{
  for(const k of [{...line,follow:112},{...line,cast:109},{...line,cast:88},{...line,follow:120},{...line,diagonal:true as const},{...line,trail:'KeyR' as const}]){
    const plain=play(k,false),manual=play(k,true);
    expect(manual.sold).toEqual([]);expect(manual.events).toEqual(plain.events);expect(manual.frames).toEqual(plain.frames);
    if(k.cast===109)expect(manual.hurt).toEqual([[112,'bellpilgrim-1',18]]);
    if(k.follow===112)expect(manual.start('rime_bolt')).toEqual([120]);
  }
  const v=play({...line,bind:true,trail:'KeyV'},true),empty=play({...line,bind:true},true);
  expect(v.sold).toEqual([[113,'rime_bolt',40.8]]);expect(v.needle).toEqual(play(line,true).needle);
  expect(empty.start('rime_bolt')).toEqual([]);expect(empty.frames[113].post.ward).toBeCloseTo(40.8,8);
});
