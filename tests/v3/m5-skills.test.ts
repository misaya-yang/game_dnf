import {expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {Campaign} from '../../src/domain/Campaign';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {ImpactCamera,impactScreenFlash} from '../../src/game/feel/impactPresentation';

function setup(who:'swordsman'|'mage'){
  const c=Campaign.create(who,'standard',null),b=c.currentBook(),ultimate=who==='mage'?'falling_sun':'oath_wake';
  b.skills[ultimate]=1;b.equipped[4]=ultimate;
  const sim=new CombatSystem({player:c.getLoadout(),width:1280,difficulty:'standard',spawn:{x:285,y:447},
    enemies:[['rootguard',405],['cinderbow',685]].map(([id,x],i)=>({id:String(id),definition:{...content.enemies[String(id)],hp:1800,speed:0,moves:[]},x:Number(x),y:447,pack:i}))});
  return {sim,ultimate};
}
function play(who:'swordsman'|'mage'){
  const {sim,ultimate}=setup(who), input=new InputController(new EventTarget() as Window),events=[];
  const immunity=[],ages=[];
  try{
    for(let tick=0;tick<=103;tick++){
      if(tick===0)input.setKey('Space',true);
      if(tick===1)input.setKey('Space',false);
      sim.update(1/60,input.sample());
      events.push(...sim.drainEvents().map(e=>({...e,tick})));
      ages.push({time:sim.snapshot.time,age:sim.snapshot.awakening?.age,freeze:sim.snapshot.hitstop});
      if([2,28,50,74,94].includes(tick))immunity.push(sim.hit(sim.player,{attacker:sim.enemies[0],move:'probe',amount:17,poise:17,dir:-1,element:'physical'}));
    }
    return {events,ages,immunity,ultimate};
  }finally{input.dispose();sim.dispose();}
}
it('FR3.3: both awakenings actually strike the 120px shield and 400px bow in the same cast',()=>{
  for(const who of ['swordsman','mage'] as const){
    const {events,ultimate,ages}=play(who);
    expect(events.filter(e=>e.phase==='volley'&&e.moveId===ultimate).map(e=>e.tick)).toEqual([30,41,52,63]);
    expect(new Set(events.filter(e=>e.type==='hit'&&e.moveId==='ultimate_final').map(e=>e.targetId))).toEqual(new Set(['rootguard','cinderbow']));
    expect(events.find(e=>e.phase==='finisher'&&e.moveId===ultimate)?.tick).toBe(72);
    expect(ages[72].freeze*60).toBeCloseTo(15,5);
    expect(events.find(e=>e.phase==='dissolve')?.tick).toBe(96);
    expect(ages[25].time-ages[0].time).toBeCloseTo((25/60)*.2,6);
  }
});
it('FR3.3: real incoming contact from either class is rejected throughout the cinematic',()=>{
  for(const who of ['swordsman','mage'] as const)expect(play(who).immunity).toEqual([false,false,false,false,false]);
});
it('FR3.3: actual final shake makes no fullscreen flash under reduce-flash and no zoom under reduce-shake',()=>{
  const {events}=play('swordsman'),blast=events.find(e=>e.type==='shake'&&e.data?.feel==='ultimate')!;
  expect(impactScreenFlash(blast,false)?.opacity).toBe(.69);
  expect(impactScreenFlash(blast,true)).toBeUndefined();
  const camera=new ImpactCamera(),reduced=new ImpactCamera();
  camera.add(blast,false);reduced.add(blast,true);
  for(let tick=0;tick<5;tick++){camera.step(1/60,.2,false);expect(reduced.step(1/60,.2,true).zoom).toBe(1);}
  expect(camera.step(1/60,.2,false).zoom).toBeCloseTo(1.08,4);
});
it('FR3.4: normal active cooldowns are 3–8 s and both awakening clocks are 30 s',()=>{
  for(const skill of Object.values(content.skills)){
    if(skill.kind!=='active')continue;
    if(skill.ultimate)expect(skill.cooldown).toBe(30);
    else{expect(skill.cooldown,skill.id).toBeGreaterThanOrEqual(3);expect(skill.cooldown,skill.id).toBeLessThanOrEqual(8);}
  }
});
