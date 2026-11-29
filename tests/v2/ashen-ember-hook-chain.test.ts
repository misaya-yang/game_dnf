import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,Vec3} from '../../src/shared/types';

function pull(side:1|-1,condition:'hit'|'off-lane'|'boss'='hit'){
  const save=freshState('swordsman'),book=save.books.swordsman;
  book.skills.ember_hook=1;book.equipped[4]='ember_hook';
  const target={...content.enemies.ashbone,hp:800,speed:0,moves:[],block:0,poise:999};
  const p={x:900,y:445},e={x:p.x+side*245,y:p.y+(condition==='off-lane'?120:0)};
  const sim=new CombatSystem({player:currentLoadout(save),width:1800,spawn:p,enemies:[{id:'foe',...e,pack:0,definition:target}],
    seed:20,difficulty:'standard'});
  sim.player.dir=side;
  const a=sim.enemies[0];if(condition==='boss')a.boss=true;
  const input=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
  const samples:Array<{t:number;p:Vec3;endpoint:Vec3}>=[];
  try {
    input.setKey('KeyC',true);input.setKey('KeyC',false);
    for(let i=0;i<90;i++){
      sim.update(1/60,input.sample());events.push(...sim.drainEvents());
      const z=sim.snapshot.zones.find(z=>z.kind==='tether');
      if(z?.tetherEnd)samples.push({t:sim.snapshot.time,p:{x:a.x,y:a.y,z:a.z},endpoint:{...z.tetherEnd}});
    }
    return {events,samples,initial:{...e,z:0}};
  }finally{input.dispose();sim.dispose();}
}
describe('牵烬索活动链只画真实射弹和已成功拉拽的接触点',()=>{
  it.each([1,-1] as const)('%s 命中后链点按原接触偏移随原怪身体回收',side=>{
    const {events,samples,initial}=pull(side);
    const strike=events.find(e=>e.type==='hit'&&e.moveId==='ember_hook')!;
    expect(strike).toBeDefined();expect(samples.length).toBeGreaterThan(6);
    const before=samples[0];
    // Effects applies the first ease increment during the same fixed tick.
    expect(before.endpoint.x-(before.p.x-initial.x)).toBeCloseTo(strike.x!,7);
    expect(before.endpoint.y-(before.p.y-initial.y)).toBeCloseTo(strike.y!,7);
    expect(before.endpoint.z-(before.p.z-initial.z)).toBeCloseTo(strike.z!,7);
    for(const q of samples){
      expect(q.endpoint.x-q.p.x).toBeCloseTo(before.endpoint.x-before.p.x,7);
      expect(q.endpoint.y-q.p.y).toBeCloseTo(before.endpoint.y-before.p.y,7);
      expect(q.endpoint.z-q.p.z).toBeCloseTo(before.endpoint.z-before.p.z,7);
    }
    expect((before.p.x-samples.at(-1)!.p.x)*side).toBeGreaterThan(110);
    expect(events.filter(e=>e.type==='hit'&&e.moveId==='ember_hook')).toHaveLength(1);
  });
  it('错线空钩和命中不被拖的首领均没有回收链',()=>{
    for(const condition of ['off-lane','boss'] as const){
      const {events,samples}=pull(1,condition);
      expect(events.some(e=>e.type==='projectile'&&e.kind==='hook'&&e.phase==='release')).toBe(true);
      expect(events.some(e=>e.type==='hit'&&e.moveId==='ember_hook')).toBe(condition==='boss');
      expect(samples).toHaveLength(0);
    }
  });
});
