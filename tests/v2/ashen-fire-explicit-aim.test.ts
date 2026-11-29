import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {Campaign} from '../../src/domain/Campaign';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {releaseSocket} from '../../src/game/animation/weaponGeometry';
import type {CombatEvent,Direction,EnemySpawn} from '../../src/shared/types';

function drive(sim:CombatSystem,steps:number,control:(i:number,keys:InputController)=>void){
  const keys=new InputController(new EventTarget() as Window);
  const log:CombatEvent[]=[];
  let id:string|undefined,spent=0;
  try{
    for(let i=0;i<steps;i++){
      control(i,keys);
      const mp=sim.player.mana;
      sim.update(1/60,keys.sample());
      const events=sim.drainEvents();
      if(events.some(e=>e.actorId==='player'&&e.moveId==='cinder_bolt'&&e.phase==='start'))spent=mp-sim.player.mana;
      id??=sim.snapshot.projectiles.find(p=>p.owner==='player'&&p.element==='fire')?.targetId;
      log.push(...events);
    }
    const q=log.filter(e=>e.actorId==='player'&&e.moveId==='cinder_bolt');
    return {q,id,spent,contacts:q.filter(e=>e.type==='hit'&&!e.data?.secondary),
      release:q.find(e=>e.phase==='release'),damage:log.filter(e=>e.targetId==='player'&&e.type==='hit')};
  }finally{keys.dispose();}
}
function pressQ(keys:InputController,dir?:Direction){
  const k=dir===1?'KeyD':dir===-1?'KeyA':null;
  if(k)keys.setKey(k,true);
  keys.setKey('KeyQ',true);keys.setKey('KeyQ',false);
  if(k)keys.setKey(k,false);
}
describe('灯芯火：明确转身不被物理不可达的背后敌人拐走',()=>{
  it('真实新档首访拾炭小径：切左后从原杖口、原耗星辉打到脚下同线亡卒',()=>{
    const raw=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url),'utf8');
    expect(createHash('sha256').update(raw).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
    const c=new Campaign(JSON.parse(raw),null),state=c.state,room=c.currentRoom()!;
    expect([state.classId,state.level,state.run?.dungeon,state.run?.room]).toEqual(['mage',1,'rootcourt','path']);
    const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,spawn:{x:176,y:445},
      difficulty:state.difficulty,seed:state.runCounter+17});
    sim.restore(state.run!.checkpoint!);
    try{
      const g=drive(sim,195,(t,k)=>{
        if(t===0){k.setKey('KeyD',true);k.setKey('KeyW',true);}
        if(t===18)k.setKey('KeyW',false);
        if(t===120){k.setKey('KeyD',false);pressQ(k,-1);}
      });
      expect(g.id).toBe('path/mob0');
      expect(g.spent).toBe(10);
      expect(g.q.filter(e=>e.phase==='release')).toHaveLength(1);
      const strike=g.q.find(e=>e.phase==='strike')!;
      const socket=releaseSocket('cinder_bolt');
      expect(g.release?.x).toBeCloseTo(strike.x!-socket.x);
      expect(g.release?.y).toBeCloseTo(strike.y!);
      expect(g.release?.z).toBeCloseTo(strike.z!+socket.z);
      expect(g.contacts.map(e=>[e.targetId,e.amount,e.dir])).toEqual([['path/mob0',47,-1]]);
      expect(g.q.filter(e=>e.type==='hit'&&e.data?.secondary).map(e=>e.amount)).toEqual([3]);
      expect(g.damage).toHaveLength(0);
    }finally{sim.dispose();}
  });
  function pair(face:Direction,scenario:'rear'|'offlane'|'near'|'two-front',explicit=true){
    const x=700,y=444;
    const add=(id:string,dx:number,dy:number):EnemySpawn=>({id,x:x+face*dx,y:y+dy,pack:0,
      definition:{...content.enemies.ashbone,speed:0,moves:[],block:0,hp:900,poise:999}});
    const enemies=scenario==='near'?[add('near',68,0),add('far',244,0)]:
      scenario==='two-front'?[add('near',150,30),add('far',255,0)]:
      [add('rear',-12,34),add('line',255,scenario==='offlane'?56:0)];
    const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1400,spawn:{x,y},
      difficulty:'standard',enemies,seed:18});
    try{
      if(!explicit)sim.player.dir=face; // symmetric static geometry control, separate from earned room above
      return drive(sim,80,(i,k)=>{if(!i)pressQ(k,explicit?face:undefined);});
    }finally{sim.dispose();}
  }
  it.each([-1,1] as const)('方向 %s：只排除整只位于杖口后的背侧干扰，不修改中立Q原软瞄',face=>{
    const ready=pair(face,'rear'),neutral=pair(face,'rear',false);
    expect(ready.id).toBe('line');
    expect(ready.contacts.map(e=>[e.targetId,e.dir])).toEqual([['line',face]]);
    expect(ready.spent).toBe(10);
    expect(neutral.id).toBe('rear');
    expect(neutral.contacts).toHaveLength(0);
  });
  it.each([-1,1] as const)('方向 %s：无同线候选、近身能命中、前方竞争时，保留原弹道和原软瞄',face=>{
    const off=pair(face,'offlane');
    expect(off.id).toBe('rear');
    expect(off.contacts.map(e=>e.targetId)).toEqual(['line']); // original incidental off-lane contact is not removed
    const near=pair(face,'near'),choice=pair(face,'two-front');
    expect(near.id).toBe('near');
    expect(near.contacts.map(e=>[e.targetId,e.dir])).toEqual([['near',face]]);
    expect(choice.id).toBe('near');
    expect(choice.contacts.map(e=>[e.targetId,e.dir])).toEqual([['near',face]]);
  });
});
