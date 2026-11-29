import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import type {CombatEvent} from '../../src/shared/types';

const STEP=1/60;
type Branch='quick'|'heavy'|'wave';
const move:Record<Branch,string>={quick:'stance_draw',heavy:'sword_heavy',wave:'sword_crescent'};
const chargeTicks=(branch:Branch)=>branch==='wave'?26:8;
function arena(opponent:'ashbone'|'bellpilgrim',distance:number,seed=23){
  const def=content.enemies[opponent],x=360,y=445;
  // Preserve the real shield and its full poise. Freeze only the movement and
  // attacks of the target IN THE spacing/damage fixture; the Ashbone is live.
  const definition=opponent==='ashbone'?def:{...def,speed:0,moves:[]};
  const sim=new CombatSystem({player:currentLoadout(freshState('swordsman','standard')),width:1420,seed,difficulty:'standard',
    enemies:[{id:opponent,definition,x:x+distance,y,pack:0}],spawn:{x,y}});
  const keys=new InputController(new EventTarget() as Window),log:CombatEvent[]=[];
  const tick=()=>{
    sim.update(STEP,keys.sample());const ev=sim.drainEvents();log.push(...ev);return ev;
  };
  const p=sim.player,f=sim.enemies[0];
  const until=(pred:()=>boolean,max=300)=>{
    for(let i=0;i<max;i++){if(pred())return;tick();}
    throw Error('did not reach stance fixture transition');
  };
  const dispose=()=>{keys.dispose();sim.dispose();};
  return {keys,sim,p,f,log,tick,until,dispose};
}
function choose(a:ReturnType<typeof arena>,which:Branch){
  a.keys.setKey('KeyI',true);
  for(let i=0;i<chargeTicks(which);i++)a.tick();
  expect(a.p.action?.id).toBe('sword_charge');
  const choice={time:a.sim.snapshot.time,hp:a.p.hp,x:a.p.x,y:a.p.y,foeX:a.f.x,foeY:a.f.y,window:a.f.statuses.opening||0};
  if(which==='quick'){
    a.keys.setKey('KeyJ',true);a.tick();
    a.keys.setKey('KeyJ',false);a.keys.setKey('KeyI',false);a.tick();
  }else {a.keys.setKey('KeyI',false);a.tick();}
  for(let i=0;i<24;i++){
    if(a.log.some(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId===move[which]))break;
    a.tick();
  }
  const starts=a.log.filter(e=>e.type==='action'&&e.phase==='start'&&e.actorId==='player');
  expect(starts.map(e=>e.moveId)).toEqual(['sword_charge',move[which]]);
  const first=a.log.find(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId===move[which]);
  return {first,choice,delay:first?first.time-starts[1].time:undefined,hp:a.p.hp,poise:a.f.poise,
    hitTaken:a.log.find(e=>e.type==='hit'&&e.targetId==='player')};
}
describe('抱锋三选一，不改敌人或解锁条件',()=>{
  it.each([11,23,37])('种子 %s：骨兵刀已抬到眼前，快拔先中，较慢的两路都被真实攻击打断',seed=>{
    const solve=(branch:Branch)=>{
      const a=arena('ashbone',88,seed);
      a.until(()=>{
        const ask=a.f.action;
        return !!ask&&ask.id==='ashbone-0'&&ask.phase==='startup'&&ask.startup-ask.elapsed<chargeTicks(branch)*STEP+.11+STEP;
      });
      const result=choose(a,branch);a.dispose();
      return result;
    };
    const quick=solve('quick'),heavy=solve('heavy'),wave=solve('wave');
    // The wave needed earlier preparation, but the final input decision is
    // made on the exact same game tick, with the same two actors and live tell.
    expect(quick.choice).toEqual(heavy.choice);expect(quick.choice).toEqual(wave.choice);
    expect(quick.first?.moveId).toBe('stance_draw');expect(quick.delay!).toBeLessThan(.082);
    expect(quick.hp).toBe(quick.choice.hp);
    for(const slow of [heavy,wave]){
      expect(slow.first).toBeUndefined();expect(slow.hitTaken?.moveId).toBe('ashbone-0');expect(slow.hp).toBeLessThan(slow.choice.hp);
    }
  });
  it('同一次骨兵真实挥空后的末段，快拔吃到破绽，普通重斩和剑潮虽可中但已过窗',()=>{
    const late=(branch:Branch)=>{
      const a=arena('ashbone',88);
      a.until(()=>a.f.action?.id==='ashbone-0'&&a.f.action?.phase==='startup');
      a.keys.setKey('KeyS',true);a.until(()=>a.p.y>=498,90);a.keys.setKey('KeyS',false);
      a.until(()=>a.f.statuses.opening>0,160);
      a.keys.setKey('KeyW',true);a.until(()=>a.p.y<=a.f.y+9,100);a.keys.setKey('KeyW',false);
      a.until(()=>a.f.statuses.opening<=.11+chargeTicks(branch)*STEP+STEP);
      const result=choose(a,branch);a.dispose();return result;
    };
    const quick=late('quick'),heavy=late('heavy'),wave=late('wave');
    expect(quick.choice).toEqual(heavy.choice);expect(quick.choice).toEqual(wave.choice);
    expect(quick.choice.window).toBeGreaterThan(.1);expect(quick.choice.window).toBeLessThan(.13);
    expect(quick.first?.data?.opening).toBe(true);
    for(const slow of [heavy,wave]){expect(slow.first?.targetId).toBe('ashbone');expect(slow.first?.data?.opening).toBe(false);}
  });
  it('二章告解板正面有时间该用重斩，远处同一目标则只有蓄好的剑潮命中',()=>{
    const hands=(branch:Branch,distance:number)=>{
      const a=arena('bellpilgrim',distance),result=choose(a,branch);a.dispose();return result;
    };
    const quick=hands('quick',86),heavy=hands('heavy',86),wave=hands('wave',86);
    expect(quick.choice).toEqual(heavy.choice);
    expect(quick.first?.targetId).toBe('bellpilgrim');
    expect(heavy.first!.amount!).toBeGreaterThan(2*quick.first!.amount!);
    expect(heavy.first!.amount!).toBeGreaterThan(wave.first!.amount!);
    expect(heavy.poise).toBeLessThan(quick.poise-18);
    expect(heavy.poise).toBeLessThan(wave.poise-18);
    expect(hands('quick',305).first).toBeUndefined();
    expect(hands('heavy',305).first).toBeUndefined();
    expect(hands('wave',305).first?.targetId).toBe('bellpilgrim');
  });
});
