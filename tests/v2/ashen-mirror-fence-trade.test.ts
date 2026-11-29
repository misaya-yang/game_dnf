import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/mi7-mage-post-q3.raw.json',import.meta.url));
type Plan={walk:number;row:number;ward:number;needle:number;stop:number;axis:'KeyW'|'KeyS';neutral?:true;diagonal?:true;follow?:'KeyC'|'KeyR';line?:true};
const press:Plan={walk:57,row:16,ward:71,needle:78,stop:234,axis:'KeyW',line:true,follow:'KeyC'};
const late:Plan={walk:0,row:0,ward:104,needle:114,stop:303,axis:'KeyS'};
function play(k:Plan){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('dcd2772636657bb6ac6175f235d4e197448f96cc40823ee267fc3385c3008915');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.town,c.state.quests.q3,c.state.runCounter])
    .toEqual(['mage',10,'moonquay','complete',3]);
  expect(c.travelTown('frostwatch')).toBe(true);
  const host=c.currentTown().peoplePositions.standard;c.setTownPosition(host.x,host.y);
  expect(c.acceptQuest('q4','standard')).toBe(true);
  expect(c.enterDungeon('bonepass','standard')).toBe(true);
  const room=c.currentRoom()!;expect(room.key).toBe('trench');
  expect(c.currentBook().equipped).toEqual(['cinder_bolt','rime_bolt','spark_chain','rime_step','storm_lance','ice_mirror']);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:'standard',
    width:room.width||1280,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  const io=new InputController(new EventTarget() as Window),p=sim.player;
  const tap=(key:string)=>{io.setKey(key,true);io.setKey(key,false);};
  const tape:{t:number;e:CombatEvent}[]=[],frames=[];
  const read=()=>({p:[p.x,p.y,p.z,p.hp,p.mana,p.invulnerable,p.statuses.ward||0,p.statuses.wardTime||0],
    action:p.action?.id,age:p.action?.elapsed,cd:p.cooldowns.rime_bolt||0,
    foes:sim.enemies.map(o=>[o.uid,o.x,o.y,o.hp,o.action?.id,o.action?.phase,o.statuses.skillFrost])});
  try{
    if(k.walk)io.setKey('KeyD',true);if(k.row)io.setKey('KeyS',true);
    for(let t=0;t<k.stop;t++){
      if(t===k.walk)io.setKey('KeyD',false);if(t===k.row)io.setKey('KeyS',false);
      if(t===k.ward)tap('KeyV');
      if(t===k.needle){
        if(k.diagonal)io.setKey('KeyD',true);
        if(!k.neutral)io.setKey(k.axis,true);
        tap('KeyE');
        if(k.neutral)io.setKey(k.axis,true);
        io.setKey(k.axis,false);if(k.diagonal)io.setKey('KeyD',false);
      }
      if(k.line&&t===120)io.setKey('KeyW',true);
      if(k.line&&t===130)io.setKey('KeyW',false);
      if(k.follow&&t===148)tap(k.follow);
      const before=read();sim.update(1/60,io.sample());
      tape.push(...sim.drainEvents().map(e=>({t,e})));
      frames.push({before,after:read()});
    }
  }finally{sim.dispose();io.dispose();}
  const select=(f:(e:CombatEvent)=>boolean)=>tape.filter(({e})=>f(e));
  const paid=select(e=>e.phase==='mirror-counter').map(({t,e})=>[t,e.moveId,e.amount]);
  const absorbed=select(e=>e.phase==='ward-absorb').map(({t,e})=>[t,e.targetId,e.data?.sourceMove,e.amount]);
  const wall=select(e=>e.kind==='ice-fence'&&e.phase==='shatter').map(({t,e})=>[t,e.targetId,e.x,e.y,e.z]);
  const hits=select(e=>e.type==='hit'&&e.actorId==='player'&&!e.data?.secondary).map(({t,e})=>[t,e.moveId,e.targetId,e.amount]);
  const harm=select(e=>e.type==='hit'&&e.targetId==='player').map(({t,e})=>[t,e.moveId,e.amount]);
  return {tape,frames,paid,absorbed,wall,hits,harm,select};
}
it('真实雪沟：用活镜接住亡卒后交余壳给地面冰栏，拦下奔兽留在雷梭能扫到的同侧',()=>{
  const kept=play({...press,neutral:true}),placed=play(press);
  expect(placed.frames.slice(0,78)).toEqual(kept.frames.slice(0,78));
  expect(placed.frames[78].before).toEqual(kept.frames[78].before);
  expect(placed.absorbed).toEqual([[77,'trench/mob0','frostdead-1',27.28]]);
  expect(kept.absorbed).toEqual([...placed.absorbed,[138,'trench/mob1','icecharger-0',36.96]]);
  expect(placed.paid).toEqual([[78,'rime_bolt',59.92]]);expect(kept.paid).toEqual([]);
  expect(placed.frames[78].before.p[4]-placed.frames[78].after.p[4]).toBeCloseTo(11,6);
  expect(placed.frames[78].after.cd).toBe(3.3);
  expect(placed.frames[78].after.p[5]).toBe(kept.frames[78].after.p[5]); // No new protection beyond the same catch.
  expect(placed.frames[78].after.p.slice(6)).toEqual([0,0]);
  expect(placed.frames[136].after.foes[1].slice(4,6)).toEqual(['icecharger-0','active']);
  expect(placed.wall).toEqual([[137,'trench/mob1',491.3084222538829,456.1006584367807,27]]);
  expect(placed.frames[137].after.foes[1][4]).toBeUndefined();
  expect(placed.hits).toContainEqual([137,'rime_bolt','trench/mob1',80]);
  expect(placed.harm).toEqual([]);expect(kept.harm).toEqual([]);
  expect(kept.hits).toEqual([[177,'storm_lance','trench/mob2',124]]);
  expect(placed.hits.filter(x=>x[1]==='storm_lance')).toEqual([
    [158,'storm_lance','trench/mob1',124],[189,'storm_lance','trench/mob2',124],
  ]);
  expect(placed.select(e=>e.type==='kill'&&e.targetId==='trench/mob1')).toHaveLength(1);
  expect(kept.select(e=>e.type==='kill')).toHaveLength(0);
});
it('读错时壳比栏值钱；早按、斜按、结束后均不吞余盾',()=>{
  const kept=play({...late,neutral:true}),placed=play(late);
  expect(placed.frames.slice(0,114)).toEqual(kept.frames.slice(0,114));
  expect(placed.absorbed).toEqual([[113,'trench/mob0','frostdead-1',27.28]]);
  expect(placed.paid).toEqual([[114,'rime_bolt',59.92]]);
  expect(placed.wall).toEqual([]);expect(placed.harm).toEqual([[234,'icecharger-0',37],[273,'frostdead-0',31]]);
  expect(kept.absorbed).toContainEqual([234,'trench/mob1','icecharger-0',36.96]);
  expect(kept.harm).toEqual([[268,'frostdead-0',8]]);
  for(const x of [{...late,needle:113},{...late,needle:131},{...late,diagonal:true as const},{...late,ward:0}]){
    const a=play(x);expect(a.paid).toEqual([]);
    expect(a.tape.some(({e})=>e.kind==='ice-fence'&&e.phase==='mark')).toBe(false);
  }
});
