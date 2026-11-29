import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {describe,it,expect,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {SAVE_KEY} from '../../src/save/storage';
import type {ZoneViewState,CombatEvent} from '../../src/shared/types';
import keys from './fixtures/wax-bailiff-chief-earned-keys.json';

vi.mock('phaser',()=>({default:{}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));
const raw=readFileSync(new URL('./fixtures/wax-bailiff-chief-earned.raw.json',import.meta.url),'utf8');
const move='mute_bailiff-1';
function draw(z:ZoneViewState){
  const outlines:number[][][]=[],strokes:number[][][]=[],current:number[][]=[];
  const graphics={
    fillStyle(){return this;},lineStyle(){return this;},beginPath(){current.length=0;return this;},
    moveTo(x:number,y:number){current.push([x,y]);return this;},lineTo(x:number,y:number){current.push([x,y]);return this;},
    closePath(){return this;},fillPath(){outlines.push(current.map(p=>p.slice()));return this;},
    strokePath(){strokes.push(current.map(p=>p.slice()));return this;},
  };
  const pass=Object.assign(Object.create(CombatEffects.prototype),{warning:graphics,latest:{zones:[z]}}) as {warningZone(z:ZoneViewState):void};
  pass.warningZone(z);return {path:outlines[0],strokes};
}
function replay(arm:keyof typeof keys){
  const mem=new Map([[SAVE_KEY,raw]]),c=Campaign.load({getItem:k=>mem.get(k)??null,setItem:(k,v)=>{mem.set(k,v);}})!;
  const room=c.currentRoom()!,seed=c.state.runCounter+17;
  expect([room.key,c.state.run?.dungeon,c.state.classId,c.state.difficulty,seed,c.state.run?.events.deposition]).toEqual(['chief','waxarchive','mage','standard',21,true]);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,spawn:{x:176,y:445},difficulty:c.state.difficulty,seed});
  sim.restore(c.checkpoint()!);expect(sim.enemies.map(e=>[e.definitionId,e.hp])).toEqual([['mute_bailiff',470]]);
  const input=new InputController(new EventTarget() as Window),trace=new Map<number,ZoneViewState>(),events:Array<CombatEvent&{tick:number}>=[];
  let lastPhase:string|undefined,signed:number|undefined,dy:number|undefined,first:ZoneViewState|undefined;
  for(let t=0;t<=500;t++){
    for(const [n,key,value] of keys[arm])if(n===t)input.setKey(key as string,!!value);
    sim.update(1/60,input.sample());const z=sim.snapshot.zones.find(z=>z.owner==='chief/chief'&&z.kind==='tell-beam');
    for(const e of sim.drainEvents())events.push({...e,tick:t});
    if(z){first??={...z};trace.set(t,{...z});}
    if(t===480)lastPhase=sim.enemies[0].action?.phase;
    if(t===481){signed=(sim.player.x-first!.x)*first!.dir;dy=sim.player.y-first!.y;}
  }
  input.dispose();sim.dispose();
  return {arm,trace,events,first:first!,lastPhase,signed:signed!,dy:dy!,
    incoming:events.filter(e=>e.type==='hit'&&e.targetId==='player'),
    strike:events.filter(e=>e.moveId===move&&e.phase==='strike')};
}
describe('朱封审室 · 真实销名线的近身尾部和亮起一拍',()=>{
  it('同一个真冷档、两次绕章：旧尾外仍实际挨24，用绘制凸区域区分真可躲边',()=>{
    expect(createHash('sha256').update(raw).digest('hex')).toBe('d03575ffa7ecfd0dd03222f270e684458f8bd9b23e3cb1fa505b9ed7bbdc1553');
    const front=replay('toward'),tail=replay('buried'),away=replay('outside'),outsideDepth=replay('parallel');
    for(const r of [front,tail,away,outsideDepth]){
      expect(r.first).toEqual(front.first);
      expect(r.events.filter(e=>e.actorId==='chief/chief'&&e.phase==='windup').map(e=>[e.tick,e.moveId]).slice(0,3))
        .toEqual([[30,'mute_bailiff-0'],[235,'mute_bailiff-0'],[398,move]]);
      expect(r.strike).toHaveLength(1);expect(r.strike[0]).toMatchObject({tick:481,moveId:move,dir:-1});
    }
    expect(tail.signed).toBeCloseTo(-17.172085,4);expect(tail.dy).toBeCloseTo(.246293,4);
    expect(front.signed).toBeCloseTo(44.19458,4);expect(away.signed).toBeCloseTo(-25.938752,4);
    expect(outsideDepth.dy).toBeGreaterThan(front.first.depth*.52);
    for(const r of [front,tail])expect(r.incoming.map(h=>[h.tick,h.amount,h.moveId])).toEqual([[481,24,move]]);
    for(const r of [away,outsideDepth])expect(r.incoming).toEqual([]);
    const z=tail.first,points=draw(z).path,signed=points.map(([x])=>(x-z.x)*z.dir);
    expect(Math.min(...signed)).toBeCloseTo(-19,8);expect(Math.max(...signed)).toBeCloseTo(660,8);
    expect(tail.signed).toBeGreaterThan(Math.min(...signed));expect(away.signed).toBeLessThan(Math.min(...signed));
    expect(Math.max(...points.map(q=>Math.abs(q[1]-z.y)))).toBeCloseTo(48*.52,8);
    expect(Math.min(...draw({...z,dir:1}).path.map(q=>q[0]-z.x))).toBeCloseTo(-19,8);
    expect(Math.min(...draw({...z,beamRear:undefined}).path.map(q=>(q[0]-z.x)*z.dir))).toBeCloseTo(-14,8);
    expect(away.events.find(e=>e.type==='hit'&&e.actorId==='player'&&e.targetId==='chief/chief'))
      .toMatchObject({tick:493,amount:56,data:{opening:false},moveId:'mage_spark'});
  });
  it('真实最后前摇不能画已放起的亮枪，真打所在拍仍绘梁；保持回血、伤害和出招均未新设',()=>{
    const r=replay('buried');expect(r.lastPhase).toBe('startup');
    const prev=r.trace.get(480)!,now=r.trace.get(481)!;
    expect(draw(prev).strokes).toHaveLength(1);expect(prev.active).toBe(false);
    expect(draw(now).strokes).toHaveLength(3);expect(now.active).toBe(true);
    expect(r.trace.get(488)?.active).toBe(true);expect(r.trace.get(495)).toBeUndefined();
    expect(r.events.filter(e=>e.actorId==='chief/chief'&&e.moveId===move&&e.phase==='opening')).toEqual([]);
  });
});
