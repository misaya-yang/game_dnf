import {expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {herlGraph} from '../../src/data/herlMoves';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';

function fight(seed=8,x=620,y=445){
  const c=Campaign.create('swordsman','standard',null),loadout=c.getLoadout();
  loadout.stats.maxHp=1200;
  return new CombatSystem({player:loadout,width:1420,difficulty:'standard',seed,spawn:{x:445,y:445},
    enemies:[{id:'chief/chief',definition:content.bosses.rootwarden,x,y,pack:0,chief:true}]});
}
function drive(sim:CombatSystem,ticks:number,keys:Record<number,readonly string[]>={}){
  const input=new InputController(new EventTarget() as Window),out=[];
  try{
    for(let i=0;i<ticks;i++){
      for(const key of keys[i]??[])input.setKey(key,true);
      sim.update(1/60,input.sample());
      for(const key of keys[i]??[])input.setKey(key,false);
      out.push(...sim.drainEvents());
    }
    return out;
  }finally{input.dispose();}
}
const isBossWindup=(e:{actorId?:string;phase?:string})=>e.actorId==='chief/chief'&&e.phase==='windup';

it('FR5.4: same seed and replay produce identical brain decisions and real beat times',()=>{
  const run=()=>{
    const sim=fight(123);
    try{return drive(sim,1820,{20:['KeyW','KeyL'],61:['KeyS','KeyL'],180:['KeyJ'],250:['KeyU'],401:['KeyA','KeyL']})
      .filter(isBossWindup).map(e=>[e.moveId,e.duration,e.time,e.targetX,e.targetY]);}
    finally{sim.dispose();}
  };
  const a=run();expect(a.length).toBeGreaterThan(7);expect(run()).toEqual(a);
});

it('FR5.4/5.6: each phase owns at least five nodes, two linked 3+ chains and real selection/response data',()=>{
  for(const phase of [1,2] as const){
    const moves=herlGraph.moves.filter(m=>m.phases.includes(phase));
    expect(moves.length).toBeGreaterThanOrEqual(5);
    const maxBeats=(m:typeof moves[number],id=m.starts,visited=new Set<string>()):number=>{
      if(visited.has(id))throw Error('cycle in '+m.id);
      const beat=m.beats.find(b=>b.id===id);expect(beat).toBeDefined();
      const next=new Set([...visited,id]);
      return 1+Math.max(0,...(beat?.next??[]).map(n=>maxBeats(m,n.to,next)));
    };
    expect(moves.filter(m=>maxBeats(m)>=3).length).toBeGreaterThanOrEqual(2);
    expect(moves.some(m=>m.beats.some(b=>b.move&&b.attack==='charge'))).toBe(true);
    expect(moves.some(m=>m.beats.some(b=>b.missRecovery&&b.missRecovery>=.8&&b.missRecovery<=1.2))).toBe(true);
    expect(moves.some(m=>m.beats.some(b=>(b.next?.length??0)>1))).toBe(true);
    expect(moves.some(m=>m.reacts==='dodged-twice'&&m.beats.some(b=>b.windup>=.9))).toBe(true);
  }
  for(const [move,id,t] of [['chop_triple','hold_short',.5],['chop_triple','hold_long',.9],['spike_eruption','cracks',.8]] as const)
    expect(herlGraph.moves.find(m=>m.id===move)?.beats.find(b=>b.id===id)?.windup).toBe(t);
});

it('FR5.4: two actual dodges lead to the delayed cleave, not the short branch',()=>{
  const sim=fight();
  try{
    sim.enemies[0].stagger=1.06;
    const events=drive(sim,280,{1:['KeyW','KeyL'],39:['KeyS','KeyL']});
    expect(events.filter(e=>e.actorId==='player'&&e.moveId==='dodge'&&e.phase==='start')).toHaveLength(2);
    const boss=events.filter(isBossWindup);
    expect(boss.slice(0,3).map(e=>e.moveId)).toEqual(['chop_triple','chop_triple:return','chop_triple:hold_long']);
    expect(boss[2].duration).toBe(.9);
  }finally{sim.dispose();}
});

it('FR5.4: real flask consumption within 400 px prompts the actual 400 px lunge',()=>{
  const sim=fight(8,692,445);
  try{
    sim.enemies[0].stagger=.64;
    sim.player.hp*=.8;
    const events=drive(sim,128,{2:['KeyQ']});
    const heals=events.find(e=>e.type==='heal'&&e.actorId==='player');
    const choice=events.find(isBossWindup);
    expect(heals).toBeDefined();expect(choice?.moveId).toBe('root_lunge');
    expect(choice!.time).toBeGreaterThan(heals!.time);
    expect(Math.abs(choice!.targetX!-choice!.x!)).toBeCloseTo(400,1);
  }finally{sim.dispose();}
});

it('FR5.5 applies the same no-floor default during the new graph’s actual close tell',()=>{
  const sim=fight();
  try{
    sim.enemies[0].stagger=1.06;
    drive(sim,74,{1:['KeyW','KeyL'],39:['KeyS','KeyL']});
    const foe=sim.enemies[0],zone=sim.snapshot.zones.find(z=>z.owner===foe.uid&&z.kind==='tell-melee');
    expect(foe.action?.id).toBe('chop_triple');expect(zone).toBeDefined();
    expect(showEnemyFloorTell(zone!,foe)).toBe(false);
    expect(showEnemyFloorTell(zone!,foe,undefined,undefined,true)).toBe(true);
  }finally{sim.dispose();}
});

it('FR5.4: empty posture leaves a real visible collapse; J can execute with break-grade impact',()=>{
  const sim=fight(8,540,445);
  try{
    const boss=sim.enemies[0];
    sim.hit(boss,{attacker:sim.player,move:'sky_break',dir:1,element:'sword',amount:32,poise:300,heavy:true});
    expect(boss.poise).toBe(0);expect(boss.statuses.bossCollapse).toBeGreaterThan(1);
    drive(sim,16);
    const outcome=drive(sim,80,{1:['KeyJ']});
    const execution=outcome.find(e=>e.type==='hit'&&e.moveId==='boss_execute'&&e.targetId===boss.uid);
    expect(execution?.data?.feel).toBe('break');
    expect(outcome.some(e=>e.type==='shake'&&e.data?.feel==='break')).toBe(true);
    expect(execution?.amount).toBeGreaterThan(170);
    expect(boss.statuses.bossCollapse).toBe(0);
  }finally{sim.dispose();}
});

it('phase two waits 1.5s in simulation and retains the original boss/reward definition',()=>{
  const sim=fight();
  try{
    const boss=sim.enemies[0];boss.hp=600;
    const events=drive(sim,262),change=events.find(e=>e.type==='phase'&&e.actorId===boss.uid),first=events.find(isBossWindup);
    expect(change?.duration).toBe(1.5);expect(first!.time-change!.time).toBeGreaterThanOrEqual(1.5-1e-6);
    expect(herlGraph.moves.find(m=>m.id===first?.moveId)?.phases).toContain(2);
    expect(boss.statuses.bossTransition).toBe(0);
    expect(content.bosses.rootwarden).toMatchObject({boss:true,hp:1450,xp:1250,reward:1250,signature:'root',relic:'rootseal'});
  }finally{sim.dispose();}
});
