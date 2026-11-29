import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {creditXP,currentLoadout,freshState} from '../../src/domain/progression';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {EMPTY_INPUT,type CombatEvent,type Difficulty,type ZoneViewState} from '../../src/shared/types';

const dt=1/60,dive='moth-0';
type Policy='hold'|'read'|'return-early';
const direction=(n:number,margin=0)=>Math.abs(n)>margin?Math.sign(n):0;
const across=(p:{x:number;y:number},z:ZoneViewState)=>{
  const dx=(z.targetX??z.x)-z.x,dy=((z.targetY??z.y)-z.y)*1.45;
  return ((p.y-z.y)*1.45*dx-(p.x-z.x)*dy)/(Math.hypot(dx,dy)||1);
};

function replay(seed:number,difficulty:Difficulty,policy:Policy){
  // Real 铅封衣室 mob IDs, spawn coordinates and stock level-four weapon. Isolated domain replay, not a browser route.
  const room=content.dungeons.belltower.rooms.find(r=>r.key==='vestry')!;
  const state=freshState('swordsman',difficulty);creditXP(state,440);
  const sim=new CombatSystem({player:currentLoadout(state),width:room.width||1280,seed,difficulty,spawn:{x:176,y:445},
    enemies:room.foes.map((b,i)=>({...b,id:room.key+'/mob'+i,definition:content.enemies[b.type]}))});
  const moth=sim.enemies.find(e=>e.definitionId==='moth')!,sentinel=sim.enemies.find(e=>e.definitionId==='bellsentinel')!;
  let warning:ZoneViewState|undefined,wind:CombatEvent|undefined,strike:CombatEvent|undefined,landing:CombatEvent|undefined;
  let opening:CombatEvent|undefined,counter:CombatEvent|undefined,airHit:CombatEvent|undefined,finished=false,stayedOutside=false;
  let lastStartupZ:number|undefined,strikeZ:number|undefined,lock:number[]|undefined,lanes=0,taken=0,diveDamage=0;
  const press=()=>({...EMPTY_INPUT});
  for(let frame=0;frame<1800;frame++){
    const p=sim.player,keys=press(),{time}=sim.snapshot;
    if(!wind||!warning){
      // Same approach up to the actual first orange line for every arm.
      keys.x=p.x<790?1:0;keys.y=p.y<489?1:p.y>497?-1:0;
    }else if(!finished){
      if(policy==='hold'){keys.light=true;}
      else if(policy==='return-early'&&time>wind.time+.37){
        keys.x=direction(lock![0]-p.x,3);keys.y=direction(lock![1]-p.y,3);
      }else if(Math.abs(across(p,warning))<warning.depth+12){
        const dx=warning.targetX!-warning.x,dy=warning.targetY!-warning.y;
        keys.y=1;keys.x=Math.abs(dy)>9?-Math.sign(dx*dy):0;
      }
      if(Math.abs(across(p,warning))>warning.depth)stayedOutside=true;
    }else{
      // Identical light-only follow-through; no custom skill, guard, iframe or potion input.
      const target=moth.dead?sentinel:moth,dx=target.x-p.x,dy=target.y-p.y;
      keys.x=Math.abs(dx)>83||Math.abs(dx)>10&&p.dir!==Math.sign(dx)?Math.sign(dx):0;
      keys.y=direction(dy,7);keys.light=Math.abs(dx)<120&&Math.abs(dy)<26;
    }
    sim.update(dt,keys);
    const tell=sim.snapshot.zones.find(z=>z.owner===moth.uid&&z.kind==='tell-charge'),action=moth.action;
    for(const e of sim.drainEvents()){
      if(e.moveId===dive&&e.type==='action'&&e.phase==='windup'&&!wind){
        wind=e;warning={...tell!};lock=[p.x,p.y,p.hp,moth.x,moth.y,moth.z,moth.hp,sentinel.hp];
      }
      if(!finished&&e.moveId===dive){
        if(e.type==='action'&&e.phase==='strike'){strike=e;strikeZ=moth.z;}
        if(e.type==='land')landing=e;
        if(e.type==='action'&&e.phase==='opening')opening=e;
      }
      if(e.type==='hit'&&e.targetId==='player'){taken+=e.amount??0;if(e.moveId===dive)diveDamage+=e.amount??0;}
      if(e.type==='hit'&&e.targetId===moth.uid&&e.actorId==='player'){
        if(!strike&&moth.z>50)airHit??=e;
        if(opening&&e.data?.opening&&e.time<=opening.time+opening.duration!)counter??=e;
      }
    }
    if(wind&&!finished){
      if(action?.id===dive){
        if(tell&&warning&&[tell.x,tell.y,tell.targetX,tell.targetY,tell.depth].some((v,i)=>
          v!==[warning!.x,warning!.y,warning!.targetX,warning!.targetY,warning!.depth][i]))lanes++;
        if(action.phase==='startup'){
          lastStartupZ=moth.z;
          if(!tell||tell.active)lanes++;
        }
        if(action.phase==='active'&&!tell?.active)lanes++;
        if(action.phase==='recovery'&&tell)lanes++;
      }
      if(action?.phase==='recovery'||action?.id!==dive)finished=true;
    }
    if(sim.snapshot.complete||p.dead)break;
  }
  const r={warning,lock,wind,strike,landing,opening,counter,airHit,taken,diveDamage,lanes,lastStartupZ,strikeZ,stayedOutside,
    complete:sim.snapshot.complete,potions:state.maxFlasks-sim.player.flasks};
  sim.dispose();return r;
}

describe('铅封衣室 · 食音蛾亮线、落地、再回斩',()=>{
  it.each([11,18,20,23,37,43,47])('标准种子 %s：同一条亮线判攻，过早踩回挨打，站桩仍可清',seed=>{
    const read=replay(seed,'standard','read'),hold=replay(seed,'standard','hold'),early=replay(seed,'standard','return-early');
    expect(read.lock).toEqual(hold.lock);expect(read.lock).toEqual(early.lock);
    expect(read.lock?.slice(-2)).toEqual([105,330]);
    expect(hold).toMatchObject({complete:true,lanes:0,potions:0,diveDamage:20});
    expect(early).toMatchObject({complete:true,lanes:0,potions:0,diveDamage:20,stayedOutside:true});
    expect(hold.opening).toBeUndefined();expect(early.opening).toBeUndefined();
    expect(read).toMatchObject({complete:true,lanes:0,taken:0,potions:0,stayedOutside:true});
    expect(read.lastStartupZ).toBeGreaterThan(50);expect(read.strikeZ).toBeGreaterThan(50);
    expect(read.landing).toMatchObject({z:0,type:'land'});
    expect(read.landing!.time-read.strike!.time).toBeGreaterThan(.20);
    expect(read.landing!.x).toBeCloseTo(read.warning!.targetX!,8);
    expect(read.landing!.y).toBeCloseTo(read.warning!.targetY!,8);
    expect(read.opening!.time).toBe(read.landing!.time);
    expect(read.opening!.duration).toBeCloseTo(1.05,8);
    expect(read.counter).toMatchObject({moveId:'ground_1',data:{opening:true}});
  });
  it('空中起势不是无敌：提前抢中仍然是一条合法打法',()=>{
    const hold=replay(3,'standard','hold');
    expect(hold.airHit?.amount).toBeGreaterThan(0);
    expect(hold).toMatchObject({complete:true,diveDamage:0,potions:0});
  });
  it('标准默认二次出征种子 19：过早回线偶尔先撞上执刑人，等落地仍旧零伤',()=>{
    const read=replay(19,'standard','read'),early=replay(19,'standard','return-early');
    expect(read.lock).toEqual(early.lock);
    expect([read.taken,early.taken]).toEqual([0,23]);
    expect(read.counter?.data?.opening).toBe(true);
  });
  it.each([18,19,23,37])('探索种子 %s：不要求精确走位也能清，保留更长回斩窗口',seed=>{
    const read=replay(seed,'explore','read'),hold=replay(seed,'explore','hold'),early=replay(seed,'explore','return-early');
    expect(read.lock).toEqual(hold.lock);expect(read.lock).toEqual(early.lock);
    expect(hold).toMatchObject({complete:true,lanes:0,potions:0,taken:0});
    expect(early).toMatchObject({complete:true,lanes:0,potions:0,diveDamage:16,stayedOutside:true});
    expect(read).toMatchObject({complete:true,lanes:0,taken:0,potions:0});
    expect(read.opening?.duration).toBeGreaterThan(1.30);
    expect(read.counter?.data?.opening).toBe(true);
  });
});
