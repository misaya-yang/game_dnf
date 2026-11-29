import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {creditXP,currentLoadout,freshState} from '../../src/domain/progression';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {EMPTY_INPUT,type CombatEvent,type Difficulty} from '../../src/shared/types';

const dt=1/60,settle=.68,margin=1e-7;
const bossId='chief/chief',firstTwo=['rootwarden','bellsaint'] as const;
type EarlyBoss=typeof firstTwo[number];
const step=(v:number,m:number)=>Math.abs(v)>m?Math.sign(v):0;

function stockFight(id:EarlyBoss,difficulty:Difficulty,seed:number,legacyGuard=false){
  const st=freshState('swordsman',difficulty);creditXP(st,id==='rootwarden'?100:1029);
  const game=new CombatSystem({player:currentLoadout(st),width:1420,difficulty,seed,spawn:{x:176,y:445},
    enemies:[{id:bossId,definition:content.bosses[id],x:925,y:448,pack:0,chief:true}]});
  const player=game.player,boss=game.enemies[0],events:CombatEvent[]=[],prefix:CombatEvent[]=[];
  let flip:CombatEvent|undefined,armorAtFlip=-1,firstWound:CombatEvent|undefined;
  for(let i=0;i<3600;i++){
    const target=game.enemies.find(e=>!e.dead&&e.statuses.anchor)||boss;
    const dx=target.x-player.x,dy=target.y-player.y,face=Math.sign(dx);
    const keys={...EMPTY_INPUT,x:step(dx,72)||(Math.abs(dx)>10&&player.dir!==face?face:0),y:step(dy,11),
      light:Math.abs(dx)<120&&Math.abs(dy)<30&&player.dir===face};
    // Explore has forgiving tells: deliberately let a real first attack land,
    // rather than forcing a damage event or mistaking an undamaged run for recovery.
    if(difficulty==='explore'&&!firstWound)keys.light=false;
    game.update(dt,keys);
    for(const e of game.drainEvents()){
      events.push(e);if(!flip)prefix.push(e);
      if(e.type==='hit'&&e.targetId==='player')firstWound??=e;
      if(e.type==='phase'&&e.actorId===bossId&&e.phase==='2'&&!flip){
        flip=e;armorAtFlip=boss.invulnerable;
        // The sole changed timer, restored here to create a paired counterfactual.
        // Full baseline orders and old browser bundles are measured separately.
        if(legacyGuard)boss.invulnerable=.44;
      }
    }
    if(game.snapshot.complete||player.dead)break;
  }
  const t=flip?.time??Infinity;
  const directHit=(e:CombatEvent)=>e.type==='hit'&&e.actorId==='player'&&e.targetId===bossId;
  const atFlip=events.filter(e=>directHit(e)&&e.time>t+margin&&e.time<t+.44);
  const afterWound=events.find(e=>directHit(e)&&firstWound&&e.time>firstWound.time);
  const result={t,armorAtFlip,phaseHP:atFlip.reduce((n,e)=>n+(e.amount??0),0),wound:firstWound,
    resumedAfterWound:afterWound&&firstWound?afterWound.time-firstWound.time:Infinity,prefix,
    firstWind:events.find(e=>e.type==='action'&&e.actorId===bossId&&e.phase==='windup'&&e.time>t)?.time,
    phases:events.filter(e=>e.type==='phase'&&e.phase==='2'&&e.actorId===bossId).length,
    kills:events.filter(e=>e.type==='kill'&&e.targetId===bossId).length,cleared:game.snapshot.complete,flasks:player.flasks};
  game.dispose();return result;
}

describe('前两王换相不吞刀但继续保留原停攻',()=>{
  it.each(firstTwo.flatMap(boss=>[18,23,37].map(seed=>[boss,seed] as const)))(
    '%s 标准种子 %s：相同前缀，换相期间有效攻击继续扣血，既有停攻和判定只走一次',(boss,seed)=>{
      const current=stockFight(boss,'standard',seed),guarded=stockFight(boss,'standard',seed,true);
      expect(current.prefix).toEqual(guarded.prefix);
      expect(current.armorAtFlip).toBe(0);expect(current.phaseHP).toBeGreaterThan(25);expect(guarded.phaseHP).toBe(0);
      expect(current.firstWind!+margin).toBeGreaterThanOrEqual(current.t+settle);
      expect(current).toMatchObject({phases:1,kills:1,cleared:true,flasks:3});
      expect(guarded).toMatchObject({phases:1,kills:1,cleared:true,flasks:3});
      expect(current.wound?.amount).toBeGreaterThan(0);
      expect(current.resumedAfterWound).toBeLessThan(1.3);
    });
  it.each(firstTwo)('%s 探索：正常挨一击后仍可恢复命中并通关，不要求药或额外控制',boss=>{
    const current=stockFight(boss,'explore',19);
    expect(current.armorAtFlip).toBe(0);
    expect(current.firstWind!+margin).toBeGreaterThanOrEqual(current.t+settle);
    expect(current.wound?.amount).toBeGreaterThan(0);
    expect(current.resumedAfterWound).toBeLessThan(1.3);
    expect(current).toMatchObject({phases:1,kills:1,cleared:true,flasks:3});
  });
  it.each(firstTwo)('%s 同一刀过半血又断架势，已赚的1.53秒硬直不能被.68秒演出覆盖',id=>{
    const game=new CombatSystem({player:currentLoadout(freshState('swordsman')),width:1420,seed:18,
      difficulty:'standard',spawn:{x:365,y:445},enemies:[{id:bossId,definition:content.bosses[id],x:425,y:445,pack:0,chief:true}]});
    // Intentionally set up the exact boundary instead of waiting to happen on a full run.
    // The crossing hit itself is the normal painted J blade through CombatSystem.
    const boss=game.enemies[0];boss.hp=boss.maxHp*.5+15;boss.poise=1;
    const events:CombatEvent[]=[];let settleFrame=0;
    for(let i=0;i<60;i++){
      game.update(dt,{...EMPTY_INPUT,light:true});
      const turn=game.drainEvents();events.push(...turn);
      if(turn.some(e=>e.type==='phase'&&e.phase==='2')){settleFrame=boss.stagger;break;}
    }
    const changed=events.find(e=>e.type==='phase'&&e.phase==='2');
    expect(changed).toBeDefined();
    expect(events.some(e=>e.time===changed?.time&&e.type==='hit'&&e.data?.impact==='break')).toBe(true);
    expect(events.some(e=>e.time===changed?.time&&e.type==='message'&&e.text==='架势崩解')).toBe(true);
    expect(settleFrame).toBeCloseTo(1.53,8);expect(boss.invulnerable).toBe(0);
    game.dispose();
  });
  it.each(firstTwo)('%s 擦过半血时正在兑现的旧破绽不挤掉，真实首招不早于旧窗口结束',id=>{
    const game=new CombatSystem({player:currentLoadout(freshState('swordsman')),width:1420,seed:18,
      difficulty:'standard',spawn:{x:365,y:445},enemies:[{id:bossId,definition:content.bosses[id],x:425,y:445,pack:0,chief:true}]});
    // Exercise a precise authored opening already in progress, not the shape
    // or damage of the specific earlier enemy move that legitimately earned it.
    const boss=game.enemies[0];boss.hp=boss.maxHp*.5+15;boss.statuses.opening=1.35;
    let conversion:CombatEvent|undefined,remaining=0,newTell:CombatEvent|undefined;
    for(let i=0;i<165;i++){
      game.update(dt,{...EMPTY_INPUT,light:!conversion});
      for(const event of game.drainEvents()){
        if(event.type==='phase'&&event.phase==='2'&&!conversion){
          conversion=event;remaining=boss.statuses.opening;
          expect(boss.stagger).toBeCloseTo(remaining,8);
        }
        if(conversion&&event.time>conversion.time&&event.type==='action'&&event.phase==='windup'&&event.actorId===bossId)newTell??=event;
      }
      if(newTell)break;
    }
    expect(remaining).toBeGreaterThan(.90);expect(newTell).toBeDefined();
    expect(newTell!.time+margin).toBeGreaterThanOrEqual(conversion!.time+remaining);
    game.dispose();
  });
});
