import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {describe,it,expect} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import {SAVE_KEY} from '../../src/save/storage';
import type {CombatEvent,ZoneViewState} from '../../src/shared/types';

const dog='path/mob1',move='thornhound-0';
type Hero='swordsman'|'mage';
type Arm='floor'|'early'|'clear'|'apex'|'late'|'side'|'l'|'roll'|'rollback';
const witnesses={
  swordsman:{raw:'first-rootcourt-path-entry.raw.json',sha:'c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26',first:189},
  mage:{raw:'first-mage-path-explicit-aim.raw.json',sha:'ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364',first:185},
};
function replay(hero:Hero,arm:Arm){
  const w=witnesses[hero],t0=w.first;
  const raw=readFileSync(new URL('./fixtures/'+w.raw,import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe(w.sha);
  const map=new Map([[SAVE_KEY,raw]]),c=Campaign.load({getItem:k=>map.get(k)??null,setItem:(k,v)=>{map.set(k,v);}})!;
  const room=c.currentRoom()!;
  expect([c.state.classId,c.state.difficulty,c.state.runCounter+17,room.key]).toEqual([hero,'standard',18,'path']);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  sim.restore(c.checkpoint()!);
  const p=sim.player,e=sim.enemies[1],io=new InputController(new EventTarget() as Window),held=new Set<string>();
  expect(sim.enemies.map(a=>[a.uid,a.hp])).toEqual([['path/mob0',100],[dog,78]]);
  let warning:ZoneViewState|undefined;
  const events:Array<CombatEvent&{tick:number}>=[];
  const trace:{t:number;x:number;y:number;z:number;houndZ:number;top:number;cd:number;ds:number;clean:number;hp:number}[]=[];
  for(let t=0;t<245;t++){
    const keys=new Set<string>();
    if(t<62)keys.add('KeyD');
    if(arm==='early'&&t===t0-44||arm==='clear'&&t===t0-14||arm==='apex'&&t===t0-23||arm==='late'&&t===t0-6)keys.add('Space');
    if(arm==='side'&&t>=t0-22&&t<t0-8)keys.add('KeyW');
    if(arm==='l'&&t===t0-5)keys.add('KeyL');
    if(arm==='roll'){
      const when=hero==='mage'?t0:t0-2;
      if(t===when)keys.add('KeyK');
      if(t===when+16){keys.add('KeyA');keys.add('KeyJ');}
    }
    if(arm==='rollback'&&hero==='swordsman'){
      if(t===t0-5){keys.add('KeyA');keys.add('KeyK');}
      if(t===t0+11){keys.add('KeyD');keys.add('KeyJ');}
    }
    if(arm==='clear'){if(t>=t0+32&&t<t0+34)keys.add('KeyA');if(t===t0+37)keys.add('KeyJ');}
    for(const k of held)if(!keys.has(k)){io.setKey(k,false);held.delete(k);}
    for(const k of keys)if(!held.has(k)){io.setKey(k,true);held.add(k);}
    sim.update(1/60,io.sample());
    const z=sim.snapshot.zones.find(z=>z.owner===dog&&z.kind==='tell-charge');if(z&&!warning)warning={...z};
    trace.push({t,x:p.x,y:p.y,z:p.z,houndZ:e.z,top:e.z+body(e).height,cd:p.cooldowns.dodge||0,ds:p.statuses.dodgeDraw||0,clean:p.statuses.cleanStep||0,hp:p.hp});
    for(const event of sim.drainEvents())events.push({...event,tick:t});
  }
  const hit=events.find(e=>e.type==='hit'&&e.targetId==='player'&&e.moveId===move),
    open=events.find(e=>e.actorId===dog&&e.moveId===move&&e.phase==='opening'),at=trace[t0];
  const root={warning,events,trace,hit,open,at};
  io.dispose();sim.dispose();return root;
}
describe('拾炭小径 · 低扑没有115u隐形竖墙',()=>{
  it.each(['swordsman','mage'] as const)('%s 首访真原档：同一锁线的小跳、站地仍扣18；身体上方真越过',hero=>{
    const f=replay(hero,'floor'),early=replay(hero,'early'),a=replay(hero,'clear'),peak=replay(hero,'apex'),late=replay(hero,'late'),side=replay(hero,'side');
    for(const r of [early,a,peak,late,side])expect(r.warning).toEqual(f.warning);
    for(const r of [f,early,a,peak,late]){
      expect([r.at.x,r.at.y,r.at.houndZ,r.at.top]).toEqual([f.at.x,f.at.y,0,76]);
      expect(r.events.find(e=>e.moveId===move&&e.phase==='strike')).toMatchObject({time:expect.any(Number)});
    }
    expect(f.at.z).toEqual(0);expect(early.at.z).toBeCloseTo(43.35,2);expect(late.at.z).toBeCloseTo(46.992,2);
    expect(a.at.z).toBeCloseTo(88.558,2);expect(peak.at.z).toBeCloseTo(108.333,2);
    for(const r of [f,early,late]){expect(r.hit).toMatchObject({tick:witnesses[hero].first,moveId:move,amount:18});expect(r.open).toBeUndefined();}
    for(const r of [a,peak,side]){
      expect(r.hit).toBeUndefined();expect(r.at.hp).toBe(220);
      expect(r.open).toMatchObject({actorId:dog,moveId:move,phase:'opening',duration:1.05});
    }
    expect(a.at.cd).toBe(0);expect(a.trace.every(t=>t.clean===0&&t.ds===0)).toBe(true);
    expect(a.events.some(e=>e.phase==='evade'||e.moveId==='sword_draw')).toBe(false);
    const hit=a.events.find(e=>e.type==='hit'&&e.actorId==='player'&&e.targetId===dog);
    expect(hit).toMatchObject({moveId:hero==='mage'?'mage_spark':'ground_1',amount:hero==='mage'?24:29,data:{opening:true}});
  });
  it.each(['swordsman','mage'] as const)('%s 真格和真K不被起跳偷换，窗口与拔刀规则仍走原路径',hero=>{
    const guard=replay(hero,'l'),dodge=replay(hero,'roll');
    expect(guard.events).toContainEqual(expect.objectContaining({type:'parry',moveId:move,targetId:dog}));
    expect(guard.hit).toBeUndefined();
    expect(dodge.events).toContainEqual(expect.objectContaining({type:'action',phase:'evade',moveId:hero==='mage'?'mage_blink':'dodge',targetId:dog}));
    expect(dodge.trace.some(t=>t.clean>0)).toBe(true);
    expect(dodge.events.some(e=>e.actorId==='player'&&e.phase==='start'&&e.moveId===(hero==='mage'?'mage_spark':'sword_draw'))).toBe(true);
    if(hero==='mage')expect(dodge.events).toContainEqual(expect.objectContaining({type:'hit',moveId:'mage_spark',targetId:dog,amount:29,data:expect.objectContaining({opening:true})}));
    else expect(replay(hero,'rollback').events).toContainEqual(expect.objectContaining({type:'hit',moveId:'sword_draw',targetId:dog,amount:47,data:expect.objectContaining({opening:true})}));
  });
});
