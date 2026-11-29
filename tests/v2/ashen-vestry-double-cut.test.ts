import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Campaign} from '../../src/domain/Campaign';
import {SAVE_KEY} from '../../src/save/storage';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeModel,foeClip,monsterId} from '../../src/game/animation/foeRig';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/vestry-first-mage-double-cut.raw.json',import.meta.url),'utf8');
const expectedSha='69860e114198663d80272bd33065ee17b2d23a2d29b12dc4e3eb67c0e96a84f7';
const foe='vestry/mob0',move='bellsentinel-1';
type Arm='stand'|'stay'|'slip'|'guard'|'mash'|'interrupt';
function replay(arm:Arm){
  const state=new Map([[SAVE_KEY,raw]]),c=Campaign.load({getItem:k=>state.get(k)??null,setItem:(k,v)=>{state.set(k,v);}})!;
  const room=c.currentRoom()!;
  expect([c.state.classId,c.state.difficulty,room.key,c.state.runCounter+17]).toEqual(['mage','standard','vestry',19]);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  sim.restore(c.checkpoint()!);
  expect(sim.enemies.map(a=>[a.uid,a.definitionId,a.hp])).toEqual([[foe,'bellsentinel',330],['vestry/mob1','moth',105]]);
  const input=new InputController(new EventTarget() as Window),held=new Set<string>();
  const events:Array<CombatEvent&{tick:number}>=[],frames:Array<{t:number;age:number;live:boolean|null;frame:number;open:number;lane:number[]|null}>=[];
  for(let t=0;t<=152;t++){
    const next=new Set<string>();if(t<41)next.add('KeyD');
    if(arm!=='stand'){
      if(t>=52&&t<63)next.add('KeyW');if(t>=104&&t<108)next.add('KeyS');
      if(arm==='slip'){
        if(t>=108&&t<115)next.add('KeyW');if(t>=120&&t<127)next.add('KeyS');if(t===128)next.add('KeyJ');
      }
      if(arm==='guard'){if(t===109)next.add('KeyL');if(t===116)next.add('KeyJ');}
      if(arm==='mash'&&t===105||arm==='interrupt'&&t===97)next.add('KeyJ');
    }
    for(const k of held)if(!next.has(k)){input.setKey(k,false);held.delete(k);}
    for(const k of next)if(!held.has(k)){input.setKey(k,true);held.add(k);}
    sim.update(1/60,input.sample());
    for(const e of sim.drainEvents())events.push({...e,tick:t});
    const enemy=sim.enemies[0],a=enemy.action;
    if(a?.id===move){
      const w=sim.snapshot.zones.filter(z=>z.kind==='tell-combo'&&z.owner===enemy.uid);
      expect(w.length).toBeLessThanOrEqual(1);
      const warn=w[0];
      frames.push({t,age:a.elapsed-a.startup,live:warn?warn.active:null,open:enemy.statuses.opening||0,
        frame:foeModel(enemy,foeClip(enemy,monsterId(enemy)),0).frame,
        lane:warn?[warn.x,warn.y,warn.width,warn.depth,warn.dir]:null});
    }
  }
  input.dispose();sim.dispose();return {events,frames};
}
describe('铅封衣室 · 镰柄反撩先扫、收柄、再撩',()=>{
  it('真触屏中途档冷读；双挥、危险地线与收柄动作同一拍，收柄不是反击加成',()=>{
    expect(createHash('sha256').update(raw).digest('hex')).toBe(expectedSha);
    const {events,frames}=replay('slip');
    expect(events.filter(e=>e.moveId===move&&e.phase==='strike').map(e=>e.tick)).toEqual([94,112]);
    expect(events.filter(e=>e.moveId===move&&e.type==='zone'&&e.phase==='pulse').map(e=>e.tick)).toEqual([94,112]);
    const lit=frames.filter(f=>f.live),dull=frames.filter(f=>f.age>=.15&&f.age<.29);
    expect(lit.map(f=>f.t)).toEqual([...Array.from({length:9},(_,i)=>94+i),...Array.from({length:9},(_,i)=>112+i)]);
    expect(dull.length).toBe(9);expect(dull.every(f=>f.live===false&&!f.open)).toBe(true);
    expect(new Set(frames.filter(f=>f.lane).map(f=>JSON.stringify(f.lane))).size).toBe(1);
    expect(dull[0].frame-dull.at(-1)!.frame).toBeGreaterThanOrEqual(3);
    expect(lit[9].frame).toBeGreaterThan(dull.at(-1)!.frame);
    expect(frames.find(f=>f.t===120)).toMatchObject({live:true,open:0});expect(frames.find(f=>f.t===121)).toMatchObject({live:null});
    const gapJ=replay('mash').events.find(e=>e.type==='hit'&&e.targetId===foe)!;
    expect(gapJ).toMatchObject({moveId:'mage_spark',data:{opening:false}});
    expect(events.filter(e=>e.type==='hit'&&e.targetId==='player')).toEqual([]);
    expect(events.find(e=>e.moveId===move&&e.phase==='opening')?.tick).toBe(121);
    expect(events.find(e=>e.type==='hit'&&e.targetId===foe)).toMatchObject({tick:135,moveId:'mage_spark',amount:34,data:{opening:true}});
  });
  it('第一刀站桩、第二刀踩回，各扣原23；读第二挥再按L→J才能真正格反',()=>{
    for(const [arm,t] of [['stand',94],['stay',112]] as const){
      const {events}=replay(arm);expect(events.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount])).toEqual([[t,move,23]]);
      expect(events.some(e=>e.moveId===move&&e.phase==='opening')).toBe(false);
    }
    // A real hit in the draw-back can interrupt; the second zone/sound must die with it.
    const cut=replay('interrupt').events;
    expect(cut.find(e=>e.type==='hit'&&e.targetId===foe)).toMatchObject({tick:104,moveId:'mage_spark',data:{opening:false}});
    expect(cut.filter(e=>e.moveId===move&&e.phase==='strike').map(e=>e.tick)).toEqual([94]);
    expect(cut.filter(e=>e.moveId===move&&e.type==='zone'&&e.phase==='pulse').map(e=>e.tick)).toEqual([94]);
    expect(cut.some(e=>e.moveId===move&&e.phase==='opening')).toBe(false);
    const {events}=replay('guard');
    expect(events.filter(e=>e.type==='hit'&&e.targetId==='player')).toEqual([]);
    expect(events.find(e=>e.type==='parry')).toMatchObject({tick:112,targetId:foe,moveId:move});
    expect(events.find(e=>e.type==='hit'&&e.targetId===foe)).toMatchObject({tick:122,moveId:'mage_riposte',amount:151,data:{opening:true}});
  });
});
