import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {EnemyDirector} from '../../src/game/ai/EnemyDirector';
import {laneRushContact,planLaneRush} from '../../src/game/ai/charges';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {actorBase} from '../../src/game/combat/model';
import {EMPTY_INPUT,type CombatEvent,type Difficulty,type InputFrame,type ZoneViewState} from '../../src/shared/types';

const dt=1/60;
function runRush(id:'rootwarden'|'thornhound',difficulty:Difficulty,leave:boolean){
  const def=content.enemies[id],move=def.moves.find(m=>m.kind==='charge')!;
  // An isolated move fixture, not a new-game or hardware playtest.
  const sim=new CombatSystem({player:currentLoadout(freshState('swordsman',difficulty),true),width:1420,seed:23,difficulty,
    enemies:[{id,definition:{...def,moves:[move]},x:535,y:429,pack:0}],spawn:{x:360,y:445}});
  let tell:ZoneViewState|undefined,opening:CombatEvent|undefined,strike:CombatEvent|undefined;
  const events:CombatEvent[]=[];let wind:CombatEvent|undefined,end={x:0,y:0};
  let sampleMismatch=0;
  for(let i=0;i<270;i++){
    const input:InputFrame={...EMPTY_INPUT,y:leave&&tell?1:0};
    sim.update(dt,input);
    const step=sim.drainEvents();events.push(...step);
    const foe=sim.enemies[0],zone=sim.snapshot.zones.find(z=>z.kind==='tell-charge');
    if(!tell&&zone){
      tell={...zone};wind=step.find(e=>e.type==='action'&&e.phase==='windup');
      expect(foe.target).toEqual({x:tell.targetX,y:tell.targetY});
    }
    if(tell){
      if(zone){expect(zone.targetX).toEqual(tell.targetX);expect(zone.targetY).toEqual(tell.targetY);}
      if(foe.action?.phase==='startup'&&(!zone||zone.active))sampleMismatch++;
      if(foe.action?.phase==='active'&&!zone?.active)sampleMismatch++;
      if(foe.action?.phase==='recovery'&&zone)sampleMismatch++;
    }
    strike??=step.find(e=>e.moveId===move.id&&e.type==='action'&&e.phase==='strike');
    if(foe.action?.phase==='recovery'){
      end={x:foe.x,y:foe.y};
      opening=step.find(e=>e.type==='action'&&e.phase==='opening');break;
    }
  }
  const hp=sim.player.hp,maxHp=sim.player.maxHp;
  sim.dispose();
  return {tell,wind,strike,opening,events,hp,maxHp,end,sampleMismatch};
}
describe('首章冲线、追击破绽与盾兵',()=>{
  it('换道躲过赫尔锁定冲线，终点明显越过旧站位；无伤、可追、预警与动作同拍',()=>{
    const r=runRush('rootwarden','standard',true);
    expect(r.tell?.targetX).toBeLessThan(360-105);
    expect(r.end.x).toBeCloseTo(r.tell!.targetX!,5);expect(r.end.y).toBeCloseTo(r.tell!.targetY!,5);
    expect(r.strike!.time-r.wind!.time).toBeGreaterThanOrEqual(1.08-1e-7);
    expect(r.hp).toBe(r.maxHp);expect(r.opening?.duration).toBeCloseTo(1.29,5);
    expect(r.sampleMismatch).toBe(0);
    expect(r.events.some(e=>e.type==='message'&&e.text?.includes('追击破绽'))).toBe(true);
  });
  it('站在赫尔冲线中仅受一次原有伤害，没有落空追击窗口',()=>{
    const r=runRush('rootwarden','standard',false);
    const hits=r.events.filter(e=>e.type==='hit'&&e.targetId==='player'&&e.moveId==='rootwarden-2');
    expect(hits).toHaveLength(1);expect(hits[0].time).toBeGreaterThanOrEqual(r.strike!.time);
    expect(r.hp).toBeLessThan(r.maxHp);expect(r.opening).toBeUndefined();
    expect(r.sampleMismatch).toBe(0);
  });
  it('探索保留更长的起势与收招，幼犬不能拐弯追着正常换道打',()=>{
    const safe=runRush('thornhound','explore',true),std=runRush('thornhound','standard',true);
    expect(safe.strike!.time-safe.wind!.time).toBeGreaterThan(std.strike!.time-std.wind!.time);
    expect(safe.opening!.duration!).toBeGreaterThan(std.opening!.duration!);
    expect(safe.hp).toBe(safe.maxHp);expect(safe.sampleMismatch).toBe(0);
  });
  it('斜冲只覆盖地面已画出的同一条射线，撞界不会转向或在终点外偷偷命中',()=>{
    const spec=content.enemies.rootwarden.moves.find(m=>m.kind==='charge')!;
    const r=planLaneRush({x:1250,y:415},{x:1340,y:505},1420,1,spec);
    expect(r.to.x).toBeLessThanOrEqual(1382+1e-8);expect(r.to.y).toBeLessThanOrEqual(566+1e-8);
    expect(r.to.y-r.from.y).toBeCloseTo(r.to.x-r.from.x,8);
    const at=(along:number,across:number)=>({x:r.from.x+r.ux*along-r.uy*across,y:r.from.y+(r.uy*along+r.ux*across)/1.45});
    expect(laneRushContact(r,at(r.span*.5,r.halfWidth-.1),0,r.duration)).toBe(true);
    expect(laneRushContact(r,at(r.span*.5,r.halfWidth+.1),0,r.duration)).toBe(false);
    expect(laneRushContact(r,at(r.span+1,0),0,r.duration)).toBe(false);
  });
  it('冲线终点与合法站立边界重合，两侧都没有两像素的站桩免伤夹层',()=>{
    const spec=content.enemies.rootwarden.moves.find(m=>m.kind==='charge')!;
    const width=1420;
    for(const side of [-1,1] as const){
      const edge=side>0?width-38:38,p={x:edge,y:445};
      const r=planLaneRush({x:edge-side*160,y:445},p,width,side,spec);
      expect(r.to.x).toBeCloseTo(edge,8);
      expect(laneRushContact(r,p,0,r.duration)).toBe(true);
      expect(laneRushContact(r,{...p,x:edge+side},0,r.duration)).toBe(false);
    }
  });
  it('赫尔有可读直线时先示范冲线，近身也不跳过原起势且不会重置冷却连放',()=>{
    const director=new EnemyDirector(23),boss=actorBase('chief',500,445),player=actorBase('player',550,445);
    boss.boss=true;boss.definitionId='rootwarden';
    let opening:ReturnType<EnemyDirector['decide']>['attack'],t0=0;
    for(let i=0;i<120;i++){
      const time=i*dt,chosen=director.decide({self:boss,player,allies:[boss],width:1420,time,dt,difficulty:'standard',threats:[]},content.enemies.rootwarden);
      if(chosen.attack){opening=chosen.attack;t0=time;break;}
    }
    expect(opening?.id).toBe('rootwarden-2');
    expect(opening?.windup).toBeCloseTo(1.08,8);
    for(let i=1;i<Math.floor(opening!.cooldown/dt);i++){
      const chosen=director.decide({self:boss,player,allies:[boss],width:1420,time:t0+i*dt,dt,difficulty:'standard',threats:[]},content.enemies.rootwarden);
      expect(chosen.attack?.id).not.toBe('rootwarden-2');
    }
  });
  it.each([11,23,37])('混编前锋 %s：猎犬承诺冲线时骨兵不另起手，换道再回切可兑现破绽',seed=>{
    const exercise=(read:boolean)=>{
      const sim=new CombatSystem({player:currentLoadout(freshState('swordsman','standard')),width:1280,seed,difficulty:'standard',
        enemies:[
          {id:'bone',definition:content.enemies.ashbone,x:484,y:450,pack:0},
          {id:'hound',definition:content.enemies.thornhound,x:580,y:445,pack:1}
        ],spawn:{x:360,y:445}});
      let opened=false,openingHits=0,clash=0,houndHits=0,boneAfter=false,pastRush=false;
      for(let frame=0;frame<300;frame++){
        const p=sim.player,h=sim.enemies[1],b=sim.enemies[0],keys={...EMPTY_INPUT};
        if(read&&sim.snapshot.zones.some(z=>z.kind==='tell-charge'&&z.owner==='hound')&&!opened){
          keys.y=p.y<510?1:0;
        }else if(read&&opened){
          const v=h.dead?b:h,dx=v.x-p.x,dy=v.y-p.y;
          keys.x=Math.abs(dx)>60||p.dir!==Math.sign(dx)&&Math.abs(dx)>9?Math.sign(dx):0;
          keys.y=Math.abs(dy)>10?Math.sign(dy):0;
          keys.light=Math.abs(dx)<100&&Math.abs(dy)<33;
          keys.lightPressed=keys.light&&frame%12===0;
        }
        sim.update(dt,keys);
        const tell=sim.snapshot.zones.some(z=>z.kind==='tell-charge'&&z.owner==='hound');
        for(const e of sim.drainEvents()){
          if(e.type==='action'&&e.phase==='windup'&&e.actorId==='bone'){
            if(tell)clash++;
            else if(pastRush)boneAfter=true;
          }
          if(e.type==='action'&&e.phase==='opening'&&e.actorId==='hound'&&e.moveId==='thornhound-0')opened=true;
          if(e.type==='action'&&e.phase==='strike'&&e.actorId==='hound'&&e.moveId==='thornhound-0')pastRush=true;
          if(e.type==='hit'&&e.targetId==='hound'&&e.data?.opening)openingHits++;
          if(e.type==='hit'&&e.targetId==='player'&&e.moveId==='thornhound-0')houndHits++;
        }
        if(sim.snapshot.complete)break;
      }
      const result={clash,opened,openingHits,houndHits,boneAfter,complete:sim.snapshot.complete,hp:sim.player.hp,maxHp:sim.player.maxHp};
      sim.dispose();return result;
    };
    const staticLine=exercise(false),flank=exercise(true);
    expect(staticLine.clash).toBe(0);
    expect(staticLine.houndHits).toBeGreaterThanOrEqual(1);
    expect(flank.clash).toBe(0);
    expect(flank.houndHits).toBe(0);
    expect(flank.opened&&flank.boneAfter&&flank.complete).toBe(true);
    expect(flank.openingHits).toBeGreaterThanOrEqual(1);
    expect(flank.hp).toBe(flank.maxHp);
  });
  it('缠根骑士被绕背要先原地转盾，不能刚过身就瞬间转向挡刀',()=>{
    const turn=(id:'rootguard'|'ashbone')=>{
      const d=new EnemyDirector(23),self=actorBase('guard',500,445),player=actorBase('player',610,445);
      let seen:number|undefined,flipped:number|undefined;
      for(let i=0;i<110;i++){
        if(i===49)player.x=385;
        const a=d.decide({self,player,allies:[self],width:1420,time:i*dt,dt,difficulty:'standard',threats:[]},
          {...content.enemies[id],moves:[]});
        if(i>=49&&a.state==='转盾'){
          seen??=i*dt;expect([a.x,a.y,a.face]).toEqual([0,0,1]);
        }
        if(a.face===-1){flipped=i*dt;break;}
      }
      return {seen,flipped};
    };
    const shield=turn('rootguard'),ordinary=turn('ashbone');
    expect(shield.seen).toBeDefined();expect(shield.flipped!-shield.seen!).toBeGreaterThanOrEqual(.34);
    expect(shield.flipped!-ordinary.flipped!).toBeGreaterThanOrEqual(.19);
  });
});

describe('第二本 · 第十三钟室的换位反击',()=>{
  it.each([1,2])('誓相 %s：走完内外钟再回切兑现破绽，站在安全间隙不白给',phase=>{
    const stage=(mode:'read'|'stand-core'|'stay-gap')=>{
      const original=content.bosses.bellsaint,rite=original.moves.find(m=>m.mechanic==='bells')!;
      const filler={id:'fixture-feint',kind:'beam' as const,name:'试探',damage:1,windup:.2,
        range:1900,depth:1,active:.1,recovery:.20,cooldown:.27};
      // Fast harmless fillers only bring forward a natural ritual decision.
      // The ritual's recorded timings, hit shapes and controller are unchanged.
      const sim=new CombatSystem({player:currentLoadout(freshState('swordsman','standard')),width:1420,seed:12,difficulty:'standard',
        enemies:[{id:'bell',definition:{...original,speed:0,moves:[filler,rite]},x:650,y:445,pack:0}],
        spawn:{x:mode==='stay-gap'?823:660,y:445}});
      const checkpoint=sim.checkpoint();checkpoint.enemies[0].phase=phase;sim.restore(checkpoint);
      let committed=false,notes=0,taken=0,openings=0,counters=0;
      for(let frame=0;frame<850;frame++){
        const p=sim.player,keys={...EMPTY_INPUT};
        if(mode==='read'&&committed){
          if(notes===1)keys.y=p.y<548?1:0;
          if(notes>=2)keys.y=p.y>447?-1:0;
          if(openings&&p.y<473){keys.x=p.dir===1?-1:0;keys.light=true;keys.lightPressed=frame%12===0;}
        }
        sim.update(dt,keys);
        for(const e of sim.drainEvents()){
          if(e.moveId===rite.id&&e.phase==='windup'){if(committed)throw Error('did not complete the first bell sequence');committed=true;}
          if(e.moveId===rite.id&&e.type==='zone'&&e.phase==='pulse')notes++;
          if(e.moveId===rite.id&&e.type==='hit'&&e.targetId==='player')taken+=e.amount||0;
          if(e.moveId===rite.id&&e.type==='action'&&e.phase==='opening'){openings++;expect(e.duration).toBeCloseTo(1.5,8);}
          if(e.type==='hit'&&e.targetId==='bell'&&e.data?.opening)counters++;
        }
        if(notes===phase+1&&(mode!=='read'||counters))break;
      }
      sim.dispose();return {notes,taken,openings,counters};
    };
    const read=stage('read'),core=stage('stand-core'),gap=stage('stay-gap');
    expect(read).toMatchObject({notes:phase+1,taken:0,openings:1});
    expect(read.counters).toBeGreaterThan(0);
    expect(core.taken).toBeGreaterThan(0);expect(core.openings).toBe(0);
    expect(gap).toMatchObject({notes:phase+1,taken:0,openings:0});
  });
});

describe('第二本 · 地印与告解板',()=>{
  it.each([11,23,37])('种子 %s：诱导地印覆盖盾者，走出危险再回斩，未覆盖不破盾',seed=>{
    const take=(mode:'read'|'stay'|'miss')=>{
      const off=mode==='miss';
      const sim=new CombatSystem({player:currentLoadout(freshState('swordsman','standard')),width:1280,seed,difficulty:'standard',
        enemies:[
          {id:'guard',definition:content.enemies.bellpilgrim,x:off?470:430,y:off?488:477,pack:0},
          {id:'censer',definition:content.enemies.censer,x:711,y:off?412:462,pack:0}
        ],spawn:{x:360,y:445}});
      let mark:ZoneViewState|undefined,cast=0,opened=0,guardHpAtOpen=0,spellDamage=0,allDamage=0,punish=0;
      for(let frame=0;frame<300;frame++){
        const p=sim.player,guard=sim.enemies[0],keys={...EMPTY_INPUT};
        const read=mode!=='stay';
        mark??=sim.snapshot.zones.find(z=>z.kind==='tell-slam'&&z.owner==='censer');
        if(read&&mark&&!cast)keys.y=p.y<516?1:0;
        if(cast===1){
          const dx=guard.x-p.x,dy=guard.y-p.y;
          keys.x=Math.abs(dx)>60||p.dir!==Math.sign(dx)&&Math.abs(dx)>9?Math.sign(dx):0;
          keys.y=read&&Math.abs(dy)>11?Math.sign(dy):0;
          keys.light=Math.abs(dx)<100&&Math.abs(dy)<30;
          keys.lightPressed=keys.light&&frame%12===0;
        }
        sim.update(dt,keys);
        for(const e of sim.drainEvents()){
          if(e.moveId==='censer-0'&&e.phase==='strike')cast++;
          if(e.moveId==='censer-0'&&e.phase==='shield-open'){
            opened++;guardHpAtOpen=guard.hp;
            expect(e.targetId).toBe('guard');
            expect(Math.hypot(guard.x-mark!.x,1.65*(guard.y-mark!.y))).toBeLessThanOrEqual(mark!.radius);
          }
          if(e.type==='hit'&&e.targetId==='player'){
            allDamage+=e.amount||0;
            if(e.moveId==='censer-0')spellDamage+=e.amount||0;
          }
          if(opened&&e.type==='hit'&&e.targetId==='guard'&&e.data?.opening&&!e.data?.blocked)punish++;
        }
        if(cast>1||guard.dead)break;
      }
      const result={opened,guardHpAtOpen,punish,spellDamage,allDamage,maxGuardHp:sim.enemies[0].maxHp,cast};
      sim.dispose();return result;
    };
    const read=take('read'),stay=take('stay'),miss=take('miss');
    expect(read.cast).toBeGreaterThan(0);
    expect(read.opened).toBe(1);expect(read.guardHpAtOpen).toBe(read.maxGuardHp);
    expect(read.punish).toBeGreaterThan(0);expect(read.spellDamage).toBe(0);
    expect(stay.spellDamage).toBeGreaterThan(0);expect(stay.allDamage).toBeGreaterThan(read.allDamage);
    expect(miss.cast).toBeGreaterThan(0);expect(miss.opened).toBe(0);
  });
});
