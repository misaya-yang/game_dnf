import {describe,expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {SAVE_KEY} from '../../src/save/storage';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {boltGroundClip,boltGroundPolygon,clipBoltPolygon} from '../../src/game/vfx/boltWarning';
import type {CombatEvent,ZoneViewState} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/tidalwell-steps-first-earned-harpoon.raw.json',import.meta.url),'utf8');
const sha='81c3139b52e421df6726a357403e4e788aa3e0b3bfeb3a4e57e2c5feb04d3769';
const move='harpooner-0',floater='drownedglider-1',owner='steps/mob0';
type P={x:number;y:number};
function cross(p:P,w:ZoneViewState){
  const x=w.targetX!-w.x,y=(w.targetY!-w.y)*1.45;
  return (x*(p.y-w.y)*1.45-y*(p.x-w.x))/Math.hypot(x,y);
}
function contains(p:P,poly:P[]){
  return poly.length>=3&&poly.every((a,i)=>{const b=poly[(i+1)%poly.length];return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)>=-1e-7;});
}
// Mirrors warningZone's old 10u projected lane; corrected snapshots take
// the exact same shared clipped convex hull as the real renderer.
function paintedFootprint(z:ZoneViewState,width:number){
  const end={x:z.targetX!,y:z.targetY!};
  if(z.boltFootprint)return clipBoltPolygon(boltGroundPolygon(z,end,z.boltFootprint),boltGroundClip(width));
  const dx=end.x-z.x,dy=(end.y-z.y)*1.45,len=Math.hypot(dx,dy),nx=-dy/len*10,ny=dx/len*10/1.45;
  return [{x:z.x-nx,y:z.y-ny},{x:end.x-nx,y:end.y-ny},{x:end.x+nx,y:end.y+ny},{x:z.x+nx,y:z.y+ny}];
}
function replay(steps:number){
  const state=new Map([[SAVE_KEY,raw]]);
  const c=Campaign.load({getItem:k=>state.get(k)??null,setItem:(k,v)=>{state.set(k,v);}})!;
  const room=c.currentRoom()!;
  expect([c.state.classId,c.state.difficulty,room.key,c.state.runCounter+17]).toEqual(['mage','standard','steps',20]);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  const cp=c.checkpoint();if(cp)sim.restore(cp);
  expect(sim.enemies.map(a=>[a.uid,a.definitionId,a.hp])).toEqual([[owner,'harpooner',170],['steps/mob1','drownedglider',140],['steps/mob2','brineknight',270]]);
  const input=new InputController(new EventTarget() as Window);
  const events:Array<CombatEvent&{tick:number}>=[],p=sim.player,tells=new Map<number,ZoneViewState>(),feet=new Map<number,P>();
  const bolts:number[][]=[];let first:ZoneViewState|undefined;
  for(let t=0;t<191;t++){
    if(t===0)input.setKey('KeyD',true);if(t===39)input.setKey('KeyD',false);
    if(t===77)input.setKey('KeyW',true);if(t===77+steps)input.setKey('KeyW',false);
    sim.update(1/60,input.sample());feet.set(t,{x:p.x,y:p.y});
    const frames=sim.snapshot,z=frames.zones.find(z=>z.owner===owner&&z.kind==='tell-bolt');
    if(z)tells.set(t,{...z});
    const bolt=frames.projectiles.find(v=>v.owner===owner);if(bolt)bolts.push([bolt.x,bolt.y,bolt.z,bolt.vx,bolt.vy]);
    for(const e of sim.drainEvents()){
      events.push({...e,tick:t});
      if(e.moveId===move&&e.phase==='windup'&&!first)first={...z!};
    }
  }
  const hp=p.hp,width=sim.width;sim.dispose();input.dispose();
  return {events,first:first!,tells,feet,bolts,hp,width};
}
describe('退水井阶：飞叉脚点包络不是细中线，照着双威胁走确实无伤',()=>{
  it('同一个真首入存档：预警先锁、投出才亮、真实着弹离旧中线33.5但在新边里',()=>{
    expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
    const a=replay(7),w=a.first;
    expect(a.events.find(e=>e.moveId===move&&e.phase==='windup')?.tick).toBe(38);
    const release=a.events.find(e=>e.moveId===move&&e.type==='projectile')!;
    expect(release.tick).toBe(81);
    expect(a.tells.get(release.tick)?.active).toBe(true);
    expect([release.x,release.y,release.z]).toEqual([w.x,w.y,w.originZ]);
    expect(a.bolts.length).toBeGreaterThan(70);
    for(const [x,y,z,vx] of a.bolts){expect(vx).toBe(-310);expect(Math.abs(cross({x,y},w))).toBeLessThan(1e-7);expect(z).toBeGreaterThanOrEqual(50);}
    const hits=a.events.filter(e=>e.type==='hit'&&e.targetId==='player');
    expect(hits).toHaveLength(1);expect(hits[0]).toMatchObject({tick:158,moveId:move,amount:26});
    const foot={x:hits[0].targetX!,y:hits[0].targetY!};
    expect(Math.abs(cross(foot,w))).toBeCloseTo(33.529,2);
    expect(contains(foot,paintedFootprint(w,a.width))).toBe(true);
    expect(w.boltFootprint).toEqual({x:31,y:20.6});

    expect(a.events.find(e=>e.moveId===floater&&e.phase==='strike')?.tick).toBe(134);
  });
  it('第80帧仍是预警；只有第81帧真放出飞叉时同拍亮',()=>{
    const x=replay(7),release=x.events.find(e=>e.moveId===move&&e.type==='projectile')!;
    expect(x.tells.get(release.tick-1)?.active).toBe(false);
    expect(x.tells.get(release.tick)?.active).toBe(true);
  });
  it('同锁定、同起跑：错半步吃另一怪的环，跨出两处真危险线才零伤',()=>{
    const ring=replay(5),lead=replay(8),safe=replay(14),w=safe.first;
    expect(ring.first).toEqual(lead.first);expect(lead.first).toEqual(w);
    expect(ring.events.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount])).toEqual([[157,floater,18]]);
    expect(lead.events.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount])).toEqual([[160,floater,18]]);
    expect(safe.events.filter(e=>e.type==='hit'&&e.targetId==='player')).toEqual([]);
    expect(safe.hp).toBe(364);
    const outside=[lead.feet.get(158)!,safe.feet.get(158)!];
    for(const p of outside)expect(contains(p,paintedFootprint(w,safe.width))).toBe(false);
    expect(safe.events.filter(e=>e.phase==='strike').slice(0,2).map(e=>[e.tick,e.moveId])).toEqual([[81,move],[134,floater]]);
  });
});
