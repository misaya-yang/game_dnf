import type {BossDefinition} from '../../src/data/content';
import {describe,expect,it} from 'vitest';
import {CombatSystem,InputController} from '../../src/game/combat';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {EMPTY_INPUT,type ClassId,type CombatEvent,type EnemyDefinition,type EnemySpawn,type InputFrame,type PlayerLoadout} from '../../src/shared/types';
import {ritualTimeline} from '../../src/game/ai/rituals';
import {body} from '../../src/game/combat/collision';

// Fixtures only. Final game progression and browser evidence use the normal new-game path.
const step=1/60;
function loadout(id:ClassId,slots:string[]=[]):PlayerLoadout{
  const book=currentLoadout(freshState(id,'standard'),true);
  return {...book,equipped:[...slots,...Array<string|null>(6-slots.length).fill(null)]};
}
function dummy(id:string,x:number,y=445,hp=10000):EnemySpawn{
  return {id,x,y,pack:0,definition:{...content.enemies.ashbone,id:'fixture',hp,poise:999,speed:0,block:0,moves:[]}};
}
function setup(id:ClassId,targets:EnemySpawn[]=[dummy('front',335)],slots:string[]=[]){
  return new CombatSystem({player:loadout(id,slots),enemies:targets,width:1400,spawn:{x:250,y:445},difficulty:'standard',seed:16});
}
function run(sim:CombatSystem,frames:number,initial:Partial<InputFrame>={},hold:Partial<InputFrame>={}):CombatEvent[]{
  const events:CombatEvent[]=[];for(let i=0;i<frames;i++){
    sim.update(step,{...EMPTY_INPUT,...hold,...(i===0?initial:{})});events.push(...sim.drainEvents());
  }return events;
}
const hits=(events:CombatEvent[],id?:string)=>events.filter(e=>e.type==='hit'&&(!id||e.moveId===id));
const starts=(events:CombatEvent[])=>events.filter(e=>e.type==='action'&&e.phase==='start'&&e.actorId==='player');
function strike(sim:CombatSystem,heavy=false){
  return sim.hit(sim.player,{attacker:sim.enemies[0],move:'fixture-hit',amount:50,poise:15,dir:-1,element:'physical',knock:0,heavy});
}
describe('输入与动作时序',()=>{
  it('I 的按下、按住、松开分离，W/S+J 不会触发突刺/挑空，数字槽和 UI 命令互不抢键',()=>{
    const commands:string[]=[],target=new EventTarget(),input=new InputController(target as Window,c=>commands.push(c));
    input.setKey('KeyW',true);input.setKey('KeyJ',true);input.setKey('KeyI',true);
    expect(input.sample()).toMatchObject({x:0,y:-1,light:true,lightPressed:true,heavy:true,heavyPressed:true,skill:null});
    expect(input.sample()).toMatchObject({heavy:true,heavyPressed:false,lightPressed:false});
    input.setKey('KeyI',false);input.setKey('KeyQ',true);input.setKey('KeyN',true);
    expect(input.sample()).toMatchObject({heavy:false,heavyReleased:true,skill:0});expect(commands).toEqual(['skills']);
    input.setKey('KeyA',true);input.setKey('KeyA',false);expect(input.sample().x).toBe(-1);expect(input.sample().x).toBe(0);
    input.clear();expect(input.sample()).toEqual(EMPTY_INPUT);input.dispose();
    for(const y of [-1,1]){const sim=setup('swordsman',[]);expect(starts(run(sim,1,{y,lightPressed:true}))[0].moveId).toBe('ground_1');}
  });
  it('六段轻击不消耗气力；首次命中在有效帧，横向刀尖不能碰到异纵深/高空敌人',()=>{
    const sim=setup('swordsman',[dummy('front',343),dummy('side',338,515),dummy('high',341)]);
    const cp=sim.checkpoint();cp.player.stamina=0;sim.restore(cp);sim.enemies[2].z=240;sim.enemies[2].vz=190;
    const events=run(sim,26,{lightPressed:true});
    expect(starts(events)[0].moveId).toBe('ground_1');const contact=hits(events,'ground_1');
    expect(contact.map(e=>e.targetId)).toEqual(['front']);
    expect(contact[0].time-starts(events)[0].time).toBeGreaterThanOrEqual(.050-1e-8);expect(contact[0].time).toBeLessThan(.135);
    expect(contact[0].x).toBeGreaterThan(300);expect(contact[0].z).toBeGreaterThan(0);
    const empty=setup('swordsman',[]),seq=starts(run(empty,140,{lightPressed:true},{light:true})).map(e=>e.moveId);
    expect(seq.slice(0,6)).toEqual(['ground_1','ground_2','ground_3','ground_4','ground_5','ground_6']);
    expect(empty.player.stamina).toBe(empty.player.maxStamina);
  });
  it('第三段中立贯步不自动穿过近身，主动贯穿与空旷、错层目标仍保留原位移',()=>{
    type Course='solid'|'direction'|'empty'|'side'|'air'|'behind'|'corpse'|'far';
    function third(course:Course,face:1|-1,near=29){
      const sx=640,sy=445;
      const player=currentLoadout(freshState('swordsman'));
      // Isolated geometric obstacle, not a claimed story combat or boss route.
      const rel=course==='behind'?-29:course==='far'?144:near;
      const foe:EnemySpawn={id:'third-step-obstacle',x:sx+face*(rel+player.stats.speed/60),y:sy+(course==='side'?31:0),pack:0,
        definition:{...(course==='air'?content.enemies.drownedglider:content.enemies.ashbone),speed:0,moves:[],
          poise:2000,hp:course==='corpse'?1:4000,...(course==='air'?{altitude:171}:{})}};
      const sim=new CombatSystem({player,enemies:course==='empty'?[]:[foe],spawn:{x:sx,y:sy},width:1280,difficulty:'standard',seed:18});
      const input=new InputController(new EventTarget() as Window);
      const direction=face===1?'KeyD':'KeyA';
      const tick=()=>{sim.update(step,input.sample());return sim.drainEvents();};
      try{
        input.setKey(direction,true);tick();input.setKey(direction,false);
        input.setKey('KeyJ',true);
        let start=-1,startX=0,drove=false,contact=-1,damage=0;
        for(let t=0;t<100;t++){
          if(course==='direction'&&!drove&&sim.player.action?.id==='ground_2'&&sim.player.action.elapsed>.08){
            input.setKey(direction,true);drove=true;
          }
          const events=tick(),next=starts(events);
          if(next.some(e=>e.moveId==='ground_3')){start=t;startX=sim.player.x;}
          const h=hits(events,'ground_3')[0];
          if(h){contact=t-start;damage=h.amount??0;}
          if(start>=0&&next.some(e=>e.moveId==='ground_4')){
            const enemy=sim.enemies[0];
            return {root:(sim.player.x-startX)*face,gap:enemy?(enemy.x-sim.player.x)*face:null,contact,damage,
              dead:enemy?.dead??false,above:(enemy?.z??0)>22};
          }
        }
        throw Error('did not reach the first J4 after real J3 input');
      }finally{input.dispose();sim.dispose();}
    }
    for(const face of [-1,1] as const){
      // Stronger J1/J2 push means the obstacle must start closer to exercise
      // the whole-body cross without an incidental J3 hit.
      const solid=third('solid',face,15);
      expect(solid.gap).toBeGreaterThanOrEqual(8-1e-6);
      expect(solid.root).toBeLessThan(35);
      expect(solid.contact).toBe(6);expect(solid.damage).toBe(30);
      const drive=third('direction',face,15);
      expect(drive.gap).toBeLessThan(-25);
      expect(drive.root).toBeGreaterThan(43);expect(drive.contact).toBe(-1);
      // At the original start distance the driven blade really touches before
      // crossing; neutral still stays on its near side.
      expect(third('solid',face)).toMatchObject({gap:expect.closeTo(11.95706,5),contact:6,damage:30});
      expect(third('direction',face)).toMatchObject({gap:expect.closeTo(-6.97375,5),contact:6,damage:30});
      for(const c of ['empty','side','air','behind','corpse'] as const){
        const open=third(c,face);
        expect(open.root).toBeCloseTo(43,5);expect(open.contact).toBe(-1);
        if(c==='air')expect(open.above).toBe(true);
        if(c==='corpse')expect(open.dead).toBe(true);
      }
      const far=third('far',face);
      expect(far.root).toBeGreaterThan(40);expect(far.gap).toBeGreaterThan(75);
      expect(far.contact).toBe(7);expect(far.damage).toBe(30);
    }
  });
  it('实测旧缺陷的转向顺序：轻击剑尖向右、有效帧短按A后松开、E在取消窗向左射中背后目标',()=>{
    const sim=setup('swordsman',[dummy('right',330),dummy('left',131)],['cinder_slash','reed_wave']);
    let log=run(sim,7,{lightPressed:true});expect(sim.player.action?.dir).toBe(1);
    log=log.concat(run(sim,2,{}, {x:-1}),run(sim,2),run(sim,70,{skill:1}));
    expect(hits(log,'ground_1').map(e=>e.targetId)).toEqual(['right']);
    expect(starts(log).find(e=>e.moveId==='reed_wave')?.dir).toBe(-1);
    expect(hits(log,'reed_wave').map(e=>e.targetId)).toEqual(['left']);
  });
  it('帧率30/60/120时攻击首次接触时间、坐标和伤害相等；命中停顿期间弹体和模拟时钟不动',()=>{
    const track=(fps:number)=>{const sim=setup('swordsman');const events:CombatEvent[]=[];
      for(let i=0;i<fps;i++){sim.update(1/fps,{...EMPTY_INPUT,lightPressed:i===0});events.push(...sim.drainEvents());}
      return hits(events).map(e=>[e.time,e.x,e.y,e.z,e.amount]);};
    expect(track(30)).toEqual(track(60));expect(track(120)).toEqual(track(60));
    const sim=setup('swordsman');run(sim,1,{lightPressed:true});
    while(!sim.snapshot.hitstop)run(sim,1);
    const clock=sim.snapshot.time,root=sim.player.x;run(sim,1);
    expect(sim.snapshot.time).toBe(clock);expect(sim.player.x).toBe(root);
  });
  it('重斩/满蓄能波/斜向突刺分别提交；穿透飞行不自动追踪异道怪',()=>{
    const tap=setup('swordsman');run(tap,3,{heavyPressed:true},{heavy:true});
    expect(starts(run(tap,54,{heavyReleased:true})).map(e=>e.moveId)).toContain('sword_heavy');
    const sim=setup('swordsman',[dummy('near',437),dummy('far',702),dummy('side',515,514)]);
    const chargeStart=run(sim,52,{heavyPressed:true},{heavy:true});expect(hits(chargeStart)).toHaveLength(0);expect(sim.player.charge).toBe(1);
    const fired=run(sim,100,{heavyReleased:true});const shot=fired.find(e=>e.type==='projectile'&&e.phase==='release')!;
    expect(shot.moveId).toBe('sword_crescent');const contact=hits(fired,'sword_crescent');expect(contact.map(e=>e.targetId)).toEqual(['near','far']);
    // A charge wave now leaves the drawn tip. Its leading edge reaches the
    // near hull at 710px/s; birth also takes the first simulation flight step.
    const expectedFlight=(437-body(sim.enemies[0]).x-17-shot.x!)/710;
    const flight=contact[0].time-shot.time;
    expect(expectedFlight).toBeGreaterThan(2*step);
    expect(flight).toBeGreaterThanOrEqual(expectedFlight-step-.00001);
    expect(flight).toBeLessThanOrEqual(expectedFlight+.00001);
    expect(contact[1].time).toBeGreaterThan(contact[0].time);
    const lunge=setup('swordsman',[]);expect(starts(run(lunge,1,{x:1,heavy:true,heavyPressed:true}))[0].moveId).toBe('sword_lunge');
  });
  it('挑空命中后可以追跳，空中J真实击中，S+I在触地前不结算下劈',()=>{
    const sim=setup('swordsman');const a=run(sim,12,{y:-1,heavy:true,heavyPressed:true});expect(hits(a,'sword_rise')).toHaveLength(1);
    const chase=run(sim,4,{jump:true});expect(chase.some(e=>e.phase==='chase')).toBe(true);expect(sim.player.z).toBeGreaterThan(0);
    const air=run(sim,15,{lightPressed:true});expect(starts(air)[0].moveId).toBe('air_1');
    expect(hits(air,'air_1').length).toBeGreaterThan(0);
    const drop=run(sim,70,{y:1,heavyPressed:true,heavy:true});expect(starts(drop).map(e=>e.moveId)).toContain('air_3');
    const landed=drop.find(e=>e.type==='land'&&e.actorId==='player'),strike=drop.find(e=>e.moveId==='air_3'&&e.phase==='strike');
    expect(landed).toBeDefined();expect(strike?.time).toBeGreaterThanOrEqual(landed!.time);expect(strike?.z).toBe(0);
  });
  it('中断喝药不扣瓶；合法恢复窗内的 H 缓冲到动作实际提交，结算一次且冷却后不能在满血状态扣瓶',()=>{
    const sim=setup('swordsman');const cp=sim.checkpoint();cp.player.hp=80;sim.restore(cp);
    run(sim,5,{heal:true});expect(sim.player.action?.id).toBe('drink');expect(sim.player.flasks).toBe(cp.player.flasks);
    strike(sim);expect(sim.player.flasks).toBe(cp.player.flasks);expect(run(sim,31).filter(e=>e.type==='heal')).toHaveLength(0);
    run(sim,7,{lightPressed:true});const logs=run(sim,60,{heal:true});expect(logs.filter(e=>e.type==='heal')).toHaveLength(1);
    expect(sim.player.flasks).toBe(cp.player.flasks-1);expect(sim.player.hp).toBeGreaterThan(80);
    const max=sim.checkpoint();max.player.hp=sim.player.maxHp;sim.restore(max);run(sim,50,{heal:true});expect(sim.player.flasks).toBe(max.player.flasks);
    const protect=setup('swordsman'),low=protect.checkpoint();low.player.hp=5;protect.restore(low);
    run(protect,16,{heal:true});expect(protect.player.flasks).toBe(low.player.flasks-1);expect(strike(protect)).toBe(false);
    run(protect,11,{heal:true});expect(strike(protect)).toBe(true);expect(protect.player.flasks).toBe(low.player.flasks-1);
  });
  it('药与技能在面板清输入后不会补发；回档清临时状态并保留耗药/冷却；刷新装备不打断在途弹',()=>{
    const sim=setup('swordsman',[dummy('far',690)],['reed_wave']);run(sim,8,{skill:0});const id=sim.snapshot.projectiles[0].id;
    const stage=sim.player.action?.id,cp=sim.checkpoint(),next=loadout('swordsman',['reed_wave']);next.stats={...next.stats,maxHp:next.stats.maxHp+22};
    sim.applyLoadout(next);expect(sim.player.hp).toBe(cp.player.hp);expect(sim.player.action?.id).toBe(stage);expect(sim.snapshot.projectiles[0].id).toBe(id);
    sim.restore(cp);expect(sim.player.cooldowns.reed_wave).toBe(cp.player.cooldowns.reed_wave);expect(sim.snapshot.projectiles).toHaveLength(0);
    run(sim,4,{heavyPressed:true},{heavy:true});sim.clearInput();const log=run(sim,90);expect(starts(log)).toEqual([]);expect(sim.player.charge).toBe(0);
  });
  it('喝药以外的库存恢复仅在安全房/城镇生效，按实际增量提交',()=>{
    const sim=setup('mage',[]);expect(sim.useConsumable('heal',.45)).toBe(false);
    const cp=sim.checkpoint();cp.player.hp-=42;cp.player.mana=3;sim.restore(cp);
    expect(sim.useConsumable('heal',.45)).toBe(true);expect(sim.player.hp).toBe(sim.player.maxHp);
    expect(sim.useConsumable('mana',1)).toBe(true);expect(sim.player.mana).toBe(sim.player.maxMana);
    const danger=setup('mage'),r=danger.checkpoint();r.player.hp=8;danger.restore(r);expect(danger.useConsumable('heal',1)).toBe(false);
  });
  it('首领与普通怪击杀事件保留 spawn.id；不重复发奖；一次死亡有且仅有一个结果',()=>{
    const sim=setup('swordsman',[dummy('path/door-1',325,445,5)]);const events=run(sim,80,{lightPressed:true},{light:true});
    expect(events.filter(e=>e.type==='kill').map(e=>e.targetId)).toEqual(['path/door-1']);expect(sim.snapshot.complete).toBe(true);
    expect(sim.snapshot.enemies[0].definitionId).toBe('fixture');expect(sim.snapshot.objects).toBe(1);
    const hostile=setup('mage');const cp=hostile.checkpoint();cp.player.hp=3;hostile.restore(cp);
    strike(hostile);strike(hostile);expect(hostile.drainEvents().filter(e=>e.type==='player-death')).toHaveLength(1);
  });
});
describe('职业机制与六槽',()=>{
  it('掠火步在其三次出刃扫过的整条路上可打中单独近敌，落到身后的旧位置不会产生延迟假命中',()=>{
    for(const distance of [29,55,82,115,147,196,248]){
      const sim=setup('swordsman',[dummy('only',250+distance)],['ashen_step']);
      const log=run(sim,60,{skill:0});const h=hits(log,'ashen_step');
      expect(h.length,'single target at '+distance).toBeGreaterThan(0);
      expect(h[0].time).toBeGreaterThanOrEqual(.06);expect(h.at(-1)!.time).toBeLessThan(.34);
      for(const event of h){
        const shape=event.bladeSweep;
        expect(shape).toBeTruthy();
        const {hand,tip}=shape!.contact,dx=tip.x-hand.x,dz=tip.z-hand.z;
        const along=((event.x!-hand.x)*dx+(event.z!-hand.z)*dz)/(dx*dx+dz*dz);
        expect(along).toBeGreaterThanOrEqual(-1e-7);expect(along).toBeLessThanOrEqual(1+1e-7);
        expect(event.y).toBe(hand.y);expect(event.x).toBeCloseTo(hand.x+along*dx,7);expect(event.z).toBeCloseTo(hand.z+along*dz,7);
      }
    }
  });
  it('法师可移动施法，冰的减速在雷链接触后消耗并延迟霜裂，电弧逐跳抵达邻近目标',()=>{
    const sim=setup('mage',[dummy('first',456),dummy('second',556,478),dummy('third',656,516)],['rime_bolt','spark_chain']);
    const cold=run(sim,56,{skill:0},{x:0,y:0});expect(hits(cold,'rime_bolt').map(e=>e.targetId)).toContain('first');
    expect(sim.enemies[0].statuses.slow).toBeGreaterThan(0);const x=sim.player.x;
    const arc=run(sim,62,{skill:1},{x:1});expect(sim.player.x).toBeGreaterThan(x+70);
    const hops=arc.filter(e=>e.type==='projectile'&&e.phase==='arc');expect(hops.map(e=>e.targetId)).toEqual(['first','second','third']);
    expect(hops[1].time-hops[0].time).toBeGreaterThan(.11);
    expect(arc.some(e=>e.type==='zone'&&e.kind==='shatter'&&e.phase==='pulse')).toBe(true);
    expect(sim.enemies[0].statuses.slow).toBe(0);
  });
  it('冻潮棱的落点先挑空，之后冰爆向外传播，中心与外缘的受击时刻不同',()=>{
    const sim=setup('mage',[dummy('center',460),dummy('rim',578)],['ice_spire']);
    const out=run(sim,115,{skill:0}),log=hits(out,'ice_spire');
    const center=log.find(h=>h.targetId==='center')!,rim=log.find(h=>h.targetId==='rim')!;
    expect(rim.time-center.time).toBeGreaterThan(.13);expect(out.some(e=>e.type==='zone'&&e.kind==='ice-burst')).toBe(true);
  });
  it('剑波折返跨过敌人第二次受击；飞剑向活目标偏转，收剑能从背后把普通敌人向剑士牵回',()=>{
    const sim=setup('swordsman',[dummy('front',433)],['returning_wave','sword_recall']);
    const back=run(sim,160,{skill:0});expect(back.some(e=>e.type==='projectile'&&e.phase==='return')).toBe(true);
    expect(hits(back,'returning_wave').map(e=>e.dir)).toEqual([1,-1]);
    const e=sim.enemies[0],x=e.x;const search=run(sim,150,{skill:1});
    expect(hits(search,'sword_recall').length).toBeGreaterThan(0);expect(hits(search,'sword_recall').some(h=>h.dir===-1)).toBe(true);
    expect(e.x).toBeLessThan(x+5);
  });
  it('大招五段飞剑、局部终结、传播冲击与余韵都有独立时间，超出阵地的敌人不受伤',()=>{
    const sim=setup('swordsman',[dummy('front',510),dummy('away',1020,551)],['oath_wake']);
    const log=run(sim,180,{skill:0}),s=log.filter(e=>e.type==='action'&&e.moveId==='oath_wake').map(e=>e.phase);
    expect(s.filter(t=>t==='volley')).toHaveLength(5);expect(s).toContain('formation');expect(s).toContain('finisher');expect(s).toContain('shockwave');expect(s).toContain('afterglow');
    expect(hits(log,'oath_wake').every(e=>e.targetId==='front')).toBe(true);
  });
  it('短蓄与满蓄法杖分别有一段/三段实体光束，普攻击中恢复星辉',()=>{
    for(const [frames,count] of [[3,1],[56,3]]){
      const sim=setup('mage',[dummy('same',501),dummy('side',499,536)]);
      run(sim,frames,{heavyPressed:true},{heavy:true});const out=run(sim,70,{heavyReleased:true});
      expect(hits(out,'mage_prism').map(e=>e.targetId)).toEqual(Array(count).fill('same'));
    }
    const sim=setup('mage'),c=sim.checkpoint();c.player.mana=1;sim.restore(c);
    const out=run(sim,19,{lightPressed:true});expect(hits(out,'mage_spark')).toHaveLength(1);expect(sim.player.mana).toBeGreaterThanOrEqual(8);
  });
  for(const spell of Object.values(content.skills).filter(s=>s.kind==='active')){
    it(spell.classId+' '+spell.id+'：已学习、实际占槽、扣资源、提交并产生接触或防护',()=>{
      const dash=spell.effect==='blink',tx=dash?250+(spell.distance??180):335;
      const sim=setup(spell.classId,[dummy('front',tx),dummy('mid',tx+50,459),dummy('far',tx+130)], []);
      const book=loadout(spell.classId);const slot=(Object.keys(content.skills).indexOf(spell.id)%6);
      book.equipped[slot]=spell.id;sim.applyLoadout(book);
      const c=sim.checkpoint();c.player.hp=70;sim.restore(c);
      const resource=spell.classId==='mage'?'mana':'stamina',before=sim.player[resource];let log=run(sim,1,{skill:slot});
      expect(starts(log).map(e=>e.moveId)).toContain(spell.id);expect(sim.player[resource]).toBeLessThan(before);expect(sim.player.cooldowns[spell.id]).toBeGreaterThan(0);
      log=log.concat(run(sim,15));
      if(spell.effect==='counter')strike(sim);
      log=log.concat(run(sim,270));
      if(spell.effect==='heal')expect(log.some(e=>e.type==='heal'&&e.moveId===spell.id)).toBe(true);
      else if(spell.effect==='ward')expect(log.some(e=>e.kind==='ward'&&e.phase==='mark')).toBe(true);
      else expect(hits(log,spell.id).length).toBeGreaterThan(0);
    });
  }
});

/** Only the opening filler attack is a fixture. The tested ritual is selected by the real director and uses its catalog geometry. */
function rite(id:string,playerX:number,playerY:number,bossX=650,bossY=445){
  const original=content.bosses[id],spell=original.moves.find(m=>m.kind==='ritual')!;
  const def:BossDefinition={...original,graph:undefined,speed:0,moves:[{id:'fixture-feint',kind:'beam',name:'试探',damage:1,windup:.2,
    range:1900,depth:1,active:.1,recovery:.20,cooldown:.27},spell]};
  const sim=new CombatSystem({player:loadout('swordsman',['reed_wave']),width:1400,spawn:{x:playerX,y:playerY},difficulty:'standard',
    enemies:[{id:'chief',pack:0,definition:def,x:bossX,y:bossY}],seed:12});
  const cp=sim.checkpoint();cp.enemies[0].hp=Math.round(def.hp*.83);sim.restore(cp);
  for(let i=0;i<950;i++){
    const log=run(sim,1);
    if(log.some(e=>e.type==='action'&&e.phase==='windup'&&e.moveId===spell.id))return {sim,spell,log};
  }
  throw new Error(id+' failed to commit ritual');
}
describe('六首领预警、实体机关与反击窗口',()=>{
  it('根结不动会回补首领生命；近身击破根结可取消待发的伤害和回血',()=>{
    const standing=rite('rootwarden',465,445);
    const boss=standing.sim.enemies[0],hp=boss.hp,log=run(standing.sim,345);
    expect(log.some(e=>e.type==='heal'&&e.actorId===boss.uid)).toBe(true);expect(boss.hp).toBeGreaterThan(hp);
    const active=rite('rootwarden',465,445);
    expect(active.sim.enemies.some(e=>e.statuses.anchor)).toBe(true);
    const result=run(active.sim,345,{lightPressed:true},{light:true});
    expect(result.some(e=>e.type==='message'&&e.text?.includes('誓结破裂'))).toBe(true);
    expect(result.some(e=>e.type==='heal'&&e.actorId==='chief')).toBe(false);
    expect(active.sim.enemies.every(e=>!e.statuses.temporary)).toBe(true);
  });
  it('内外钟按踞位分别命中；第二誓相比第一誓相多一声',()=>{
    const inner=rite('bellsaint',654,447),outer=rite('bellsaint',955,446);
    const a=hits(run(inner.sim,335),inner.spell.id),b=hits(run(outer.sim,335),outer.spell.id);
    expect(a).toHaveLength(1);expect(b).toHaveLength(1);expect(a[0].time-b[0].time).toBeGreaterThan(.9);
    expect(ritualTimeline('bells',{x:650,y:445},{x:630,y:445},1400,-1,[],2)).toHaveLength(3);
  });
  it('潮眼固定在旧脚点；离开红印再回青色内圈可躲避第二击',()=>{
    const stay=rite('tidalwidow',430,445);const first=hits(run(stay.sim,260),stay.spell.id);expect(first).toHaveLength(1);
    const away=rite('tidalwidow',430,445);
    const off=run(away.sim,130,{}, {x:-1}),out=run(away.sim,130);
    const second=hits([...off,...out],away.spell.id);expect(second).toHaveLength(1);
    expect(second[0].time-first[0].time).toBeGreaterThan(1);
    const evade=rite('tidalwidow',430,445),ev=[...run(evade.sim,34,{}, {y:1}),...run(evade.sim,51),...run(evade.sim,34,{}, {y:-1}),...run(evade.sim,125)];
    expect(hits(ev,evade.spell.id)).toHaveLength(0);
  });
  it('军阵两轮交换安全纵深；实测站在第一青色通道不会被同轮红道误击',()=>{
    const test=rite('frostking',430,445),s=test.sim;
    const safe=s.snapshot.zones.filter(z=>z.kind==='ritual-safe').sort((a,b)=>a.delay-b.delay);expect(safe).toHaveLength(2);
    expect(safe[0].y).not.toBe(safe[1].y);const dir=Math.sign(safe[0].y-s.player.y);
    const frames=Math.ceil(Math.abs(safe[0].y-s.player.y)/(263*.76)*60);
    const events=[...run(s,frames,{}, {y:dir}),...run(s,220)];
    expect(hits(events,test.spell.id)).toHaveLength(1);
  });
  it('炉光穿过炉扣时只打断首领，错误引线会真实受伤',()=>{
    const yes=rite('sunbeast',456,479);
    const log=run(yes.sim,215);
    expect(log.some(e=>e.type==='message'&&e.text?.includes('炉扣断裂'))).toBe(true);expect(hits(log,yes.spell.id)).toHaveLength(0);
    const no=rite('sunbeast',452,370),miss=run(no.sim,225);
    expect(miss.some(e=>e.type==='message'&&e.text?.includes('炉扣断裂'))).toBe(false);expect(hits(miss,no.spell.id)).toHaveLength(1);
  });
  it('末誓记录实际脚点，留在首领身边诱使两道倒影击中自身会造成反噬',()=>{
    const trap=rite('ringless',672,447);
    const marks=trap.sim.snapshot.zones.filter(z=>z.kind==='ritual-circle');expect(marks).toHaveLength(3);
    expect(marks.every(z=>Math.abs(z.x-672)<3&&Math.abs(z.y-447)<3)).toBe(true);
    const log=run(trap.sim,245);expect(log.some(e=>e.type==='message'&&e.text?.includes('倒影反噬'))).toBe(true);
    expect(ritualTimeline('echoes',{x:650,y:445},{x:580,y:390},1400,-1,[{x:360,y:400},{x:463,y:470},{x:580,y:390}]).map(v=>v.x)).toEqual([580,463,360]);
  });
});

describe('反击、被动成长及输入设备生命周期',()=>{
  it('招架面对来袭方向，破势可接一次处决；架势恢复保护阻止同一次处决无限刷新',()=>{
    const sim=setup('swordsman');run(sim,4,{parry:true});const hp=sim.player.hp;strike(sim);
    expect(sim.player.hp).toBe(hp);expect(sim.drainEvents().some(e=>e.type==='parry')).toBe(true);
    const log=run(sim,60,{lightPressed:true});expect(hits(log,'riposte')).toHaveLength(1);
    const rear=setup('swordsman',[dummy('back',129)]);run(rear,4,{parry:true});strike(rear);expect(rear.player.hp).toBeLessThan(rear.player.maxHp);
    const thin=dummy('weak-poise',335);thin.definition.poise=10;
    const sim2=setup('swordsman',[thin]);const seq=run(sim2,74,{lightPressed:true},{light:true});
    expect(seq.filter(e=>e.type==='message'&&e.text==='架势崩解')).toHaveLength(1);
    expect(hits(seq,'riposte')).toHaveLength(1);
  });
  it('重创会依次倒地、起身、恢复控制；成功侧滚的短保护结束后有可受击的收招',()=>{
    const sim=setup('swordsman');strike(sim,true);const poses=new Set<string>();
    for(let i=0;i<65;i++){run(sim,1);poses.add(sim.player.pose);}
    expect(poses.has('knockdown')).toBe(true);expect(poses.has('rise')).toBe(true);expect(sim.player.pose).toBe('idle');
    const a=setup('swordsman');run(a,1,{dodge:true});expect(strike(a)).toBe(false);
    run(a,14);expect(a.player.action?.phase).toBe('recovery');expect(strike(a)).toBe(true);
  });
  it('六个剑士被动分别改变血量、气力、回气、架势、吸血、剑波与命中取消收益',()=>{
    const normal=freshState('swordsman'),advanced=freshState('swordsman');
    for(const s of Object.values(content.skills))if(s.classId==='swordsman'&&s.kind==='passive')advanced.books.swordsman.skills[s.id]=2;
    const before=currentLoadout(normal),after=currentLoadout(advanced);
    expect(after.stats.maxHp-before.stats.maxHp).toBe(70);expect(after.stats.maxStamina-before.stats.maxStamina).toBe(30);
    expect(after.stats.staminaRegen).toBeGreaterThan(before.stats.staminaRegen);expect(after.stats.poise-before.stats.poise).toBeCloseTo(.24);
    const measure=(book:PlayerLoadout)=>{
      const sim=setup('swordsman');book.equipped[0]='reed_wave';book.skills.reed_wave=1;sim.applyLoadout(book);
      const save=sim.checkpoint();save.player.hp=100;save.player.stamina=60;sim.restore(save);
      const left=sim.enemies[0].poise;run(sim,8,{lightPressed:true});const poise=left-sim.enemies[0].poise;
      const cast=run(sim,28,{skill:0});
      return {hp:sim.player.hp,st:sim.player.stamina,poise,amount:hits(cast,'reed_wave')[0].amount!};
    };
    const a=measure(before),b=measure(after);expect(b.hp).toBeGreaterThan(a.hp);expect(b.poise).toBeGreaterThan(a.poise);
    expect(b.st-a.st).toBeGreaterThan(7);expect(b.amount/a.amount).toBeCloseTo(1.2,1);
  });
  it('法师六个被动分别改变法力上限、法杖回蓝、炎系强度、护盾、闪现冷却和起手时间',()=>{
    const normal=freshState('mage'),advanced=freshState('mage');
    for(const s of Object.values(content.skills))if(s.classId==='mage'&&s.kind==='passive')advanced.books.mage.skills[s.id]=2;
    const a=currentLoadout(normal),b=currentLoadout(advanced);expect(b.stats.maxMana-a.stats.maxMana).toBe(28);
    const measure=(book:PlayerLoadout,move:string)=>{
      const sim=setup('mage');book.equipped[0]=move;book.skills[move]=1;sim.applyLoadout(book);
      const cp=sim.checkpoint();cp.player.mana=60;sim.restore(cp);
      const data=run(sim,36,move==='mage_spark'?{lightPressed:true}:{skill:0});
      return {hit:hits(data,move)[0]?.amount??0,mp:sim.player.mana,shield:sim.player.statuses.ward||0,
        cd:sim.player.cooldowns[move]||0,startup:Number(starts(data)[0].data!.startup)};
    };
    expect(measure(b,'mage_spark').mp-measure(a,'mage_spark').mp).toBeCloseTo(4,2);
    expect(measure(b,'cinder_bolt').hit).toBeGreaterThan(measure(a,'cinder_bolt').hit);
    expect(measure(b,'ice_mirror').shield/measure(a,'ice_mirror').shield).toBeCloseTo(1.32);
    expect(measure(b,'rime_step').cd).toBeLessThan(measure(a,'rime_step').cd);
    expect(measure(b,'meridian').startup/measure(a,'meridian').startup).toBeCloseTo(.86);
  });
  it('手柄修饰键锁定于压下当帧，松开释放重击；断开/失焦不会补发，模型覆盖指针与UI焦点',()=>{
    const target=new EventTarget(),commands:string[]=[],buttons=Array.from({length:17},()=>({pressed:false}));
    let connected=true;Object.defineProperty(target,'navigator',{value:{getGamepads:()=>connected?[{connected,mapping:'standard',buttons,axes:[0,0]}]:[]}});
    const input=new InputController(target as Window,c=>commands.push(c));
    buttons[8].pressed=buttons[2].pressed=true;expect(input.sample()).toMatchObject({heavy:true,heavyPressed:true,light:false});
    buttons[8].pressed=false;expect(input.sample().heavy).toBe(true);buttons[2].pressed=false;expect(input.sample().heavyReleased).toBe(true);
    buttons[8].pressed=buttons[7].pressed=true;expect(input.sample().skill).toBe(5);
    connected=false;const {padLost,...neutral}=input.sample();expect(neutral).toEqual(EMPTY_INPUT);expect(padLost).toEqual([{epoch:1,heavy:'none'}]);
    const fire=(type:string,fields:object)=>{const e=new Event(type,{cancelable:true});for(const [key,value] of Object.entries(fields))Object.defineProperty(e,key,{value});target.dispatchEvent(e);return e;};
    fire('pointerdown',{target:{tagName:'DIV'},pointerType:'mouse',button:0});expect(input.sample().light).toBe(false);
    fire('pointerdown',{target:{tagName:'CANVAS'},pointerType:'mouse',button:2});expect(input.sample().heavyPressed).toBe(true);
    fire('pointerup',{pointerType:'mouse',button:2});expect(input.sample().heavyReleased).toBe(true);
    const tab=fire('keydown',{target:{closest:()=>({})},code:'Tab'});expect(tab.defaultPrevented).toBe(false);expect(commands).toEqual([]);
    input.dispose();
  });
});
