import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {MAGE_HEIGHT,mageClip,mageMoveClips,samplePaintedMage} from '../../src/game/animation/mageRig';
import {localSocket} from '../../src/game/animation/rigSheets';
import {releaseSocket} from '../../src/game/animation/weaponGeometry';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body,laneDistance} from '../../src/game/combat/collision';
import type {CombatEvent,EnemySpawn} from '../../src/shared/types';

const target=(id:string,x:number,y=445,hp=900):EnemySpawn=>({id,x,y,pack:0,
  definition:{...content.enemies.ashbone,speed:0,moves:[],block:0,hp,poise:999}});
function play(enemies:EnemySpawn[],taps:readonly [number,string][],end=145){
  const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1400,
    spawn:{x:250,y:445},difficulty:'standard',enemies,seed:23});
  const input=new InputController(new EventTarget() as Window),log:CombatEvent[]=[];
  try{
    for(let i=0;i<end;i++){
      for(const [at,key] of taps)if(at===i){input.setKey(key,true);input.setKey(key,false);}
      sim.update(1/60,input.sample());log.push(...sim.drainEvents());
    }
    return log;
  }finally{sim.dispose();input.dispose();}
}
const arcs=(log:CombatEvent[])=>log.filter(e=>e.moveId==='spark_chain'&&e.phase==='arc');
const group=(anchorY=445)=>[target('near-other-lane',350,510),target('rear',565,anchorY),
  target('flank',750,488),target('outside-next-hop',945,488)];
const eThenR:readonly [number,string][]=[[0,'KeyE'],[49,'KeyR']];

describe('新档法师：凝霜针 → 叩星电',()=>{
  it('同一组 E、R，针真正刺中后排才越过较近的敌人；偏一条道还是普通近敌链',()=>{
    const hit=play(group(),eThenR),miss=play(group(480),eThenR);
    expect(hit.filter(e=>e.type==='hit'&&e.moveId==='rime_bolt').map(e=>e.targetId)).toEqual(['rear']);
    expect(miss.some(e=>e.type==='hit'&&e.moveId==='rime_bolt')).toBe(false);
    expect(arcs(hit).map(e=>[e.targetId,e.data?.primed,e.data?.conducted])).toEqual([
      ['rear',true,false],['flank',false,true]]);
    expect(arcs(miss)[0]).toMatchObject({targetId:'near-other-lane',data:{primed:false,conducted:false}});
    const jump=arcs(hit)[1];
    const dist=laneDistance({x:jump.x!,y:jump.y!},{x:jump.targetX!,y:jump.targetY!});
    expect(dist).toBeGreaterThan(175);expect(dist).toBeLessThanOrEqual(227.5);
    expect(arcs(hit).some(e=>e.targetId==='outside-next-hop')).toBe(false);
    expect(hit.filter(e=>e.kind==='shatter'&&e.phase==='pulse')).toHaveLength(1);
  });
  it('霜标过期，或只打到普攻第二拍，雷仍按原距离和邻近顺序走',()=>{
    const expired=play(group(),[[0,'KeyE'],[160,'KeyR']],220);
    expect(expired.some(e=>e.moveId==='rime_bolt'&&e.targetId==='rear')).toBe(true);
    expect(arcs(expired).map(e=>e.targetId)).toEqual(['near-other-lane']);
    expect(expired.some(e=>e.kind==='shatter')).toBe(false);
    const light=play([target('lead',510),target('far',695,493)],[[0,'KeyJ'],[17,'KeyJ'],[74,'KeyR']]);
    expect(light.some(e=>e.moveId==='mage_twin'&&e.type==='hit')).toBe(true);
    expect(arcs(light).map(e=>[e.targetId,e.data?.primed,e.data?.conducted])).toEqual([['lead',false,false]]);
  });
  it('在常规首击距离外不能凭冰标隔屏起链；已染霜的致死命中仍导出下一跳',()=>{
    const distant=play([target('out-of-lock',790)],[[0,'KeyE'],[68,'KeyR']]);
    expect(distant.some(e=>e.type==='hit'&&e.moveId==='rime_bolt')).toBe(true);
    expect(arcs(distant)).toHaveLength(0);
    const pattern=group(); pattern[1]=target('rear',565,445,65);
    const kill=play(pattern,eThenR);
    expect(kill.some(e=>e.type==='kill'&&e.moveId==='spark_chain'&&e.targetId==='rear')).toBe(true);
    expect(arcs(kill)[1]).toMatchObject({targetId:'flank',data:{conducted:true}});
    expect(kill.filter(e=>e.kind==='shatter'&&e.phase==='pulse')).toHaveLength(1);
  });
  it('冰针平刺和举手引雷分别从对应真图挂点发射，不复用同元素普攻的身份姿势',()=>{
    const log=play(group(),eThenR);
    expect(mageMoveClips.rime_bolt).not.toBe(mageMoveClips.mage_twin);
    expect(mageMoveClips.spark_chain).not.toBe(mageMoveClips.mage_orb);
    const needle=log.find(e=>e.moveId==='rime_bolt'&&e.type==='projectile'&&e.phase==='release')!;
    const first=arcs(log)[0],rime=releaseSocket('rime_bolt'),spark=releaseSocket('spark_chain');
    expect(needle.x).toBeCloseTo(250+rime.x);expect(needle.z).toBeCloseTo(rime.z);
    expect(first.x).toBeCloseTo(250+spark.x);expect(first.z).toBeCloseTo(spark.z);
    expect(first.z!-needle.z!).toBeGreaterThan(20);
  });
});

function sparkContact(dx:number,dy=0,z=0,face:-1|1=1){
  const fixture=target('target',550+dx*face,445+dy);
  if(z)fixture.definition={...fixture.definition,altitude:z};
  const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1500,difficulty:'standard',seed:23,
    spawn:{x:550,y:445},enemies:[fixture]});
  const input=new InputController(new EventTarget() as Window),log:CombatEvent[]=[];
  let atRelease:{x:number;y:number;z:number;dir:number;variant?:string;paintedX:number;paintedZ:number;sheet:string;frame:number}|undefined;
  try{
    if(face<0)input.setKey('KeyA',true);
    input.setKey('KeyJ',true);input.setKey('KeyJ',false);
    if(face<0)input.setKey('KeyA',false);
    for(let i=0;i<73;i++){
      sim.update(1/60,input.sample());
      const events=sim.drainEvents();log.push(...events);
      if(events.some(e=>e.moveId==='mage_spark'&&e.type==='projectile'&&e.phase==='release')){
        const p=sim.player,pose=samplePaintedMage(p,mageClip(p),0),emit=localSocket(pose,'emit',MAGE_HEIGHT);
        atRelease={x:p.x,y:p.y,z:p.z,dir:p.dir,variant:p.action?.variant,paintedX:emit.x,paintedZ:emit.z,sheet:pose.sheet.id,frame:pose.index};
      }
    }
  }finally{sim.dispose();input.dispose();}
  const release=log.find(e=>e.moveId==='mage_spark'&&e.type==='projectile'&&e.phase==='release')!;
  return {release,atRelease:atRelease!,hits:log.filter(e=>e.moveId==='mage_spark'&&e.type==='hit')};
}
describe('法师普攻点星：低位近端真弹道',()=>{
  it.each([-1,1] as const)('面向 %s 的贴脸低位点星实际命中，来源是同拍原画的实际手掌，不是加伤或卷一个小圈',face=>{
    for(const dx of [12,28,48]){
      const near=sparkContact(dx,0,0,face),mid=sparkContact(130,0,0,face);
      expect(near.hits).toHaveLength(1);expect(mid.hits).toHaveLength(1);
      expect(near.release.dir).toBe(face);
      expect(near.atRelease).toMatchObject({variant:'compact',sheet:'charge',frame:1});
      expect(near.release.x).toBeCloseTo(near.atRelease.x+face*near.atRelease.paintedX);
      expect(near.release.z).toBeCloseTo(near.atRelease.z+near.atRelease.paintedZ);
      expect(near.release.y).toBeCloseTo(near.atRelease.y);
      expect(near.release.z!-mid.release.z!).toBeLessThan(-35);
      expect(near.hits[0].amount).toBe(mid.hits[0].amount);
      expect(mid.atRelease).toMatchObject({sheet:'firebolt',frame:1});
      expect(mid.atRelease.variant).toBeUndefined();
    }
  });
  it('背面、跨深道和正上方不变成吸附；远处可命中的空中目标和旧范围边界保留',()=>{
    for(const [x,y,z] of [[-16,0,0],[33,68,0],[35,0,182],[637,0,0]]){
      const r=sparkContact(x,y,z);
      expect(r.hits).toHaveLength(0);expect(r.atRelease.variant).toBeUndefined();
    }
    for(const [x,y,z] of [[130,0,140],[620,0,0]]){
      const r=sparkContact(x,y,z);
      expect(r.hits).toHaveLength(1);expect(r.atRelease.variant).toBeUndefined();
    }
  });
});

describe('法师真实招架的目标归属',()=>{
  it('两侧贴脸都用杖尖回接原攻击者，不穿过它去打纵深更近的旁敌',()=>{
    for(const face of [-1,1] as const){
      const p=440,f=content.enemies.ashbone;
      const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1400,spawn:{x:p,y:445},
        difficulty:'standard',seed:17,enemies:[
          {id:'committed',x:p+face*28,y:460,pack:0,definition:{...f,speed:0,block:0,hp:650,poise:999,moves:[f.moves[0]]}},
          target('closer',p+face*23,445),
          target('behind-threat',p+face*158,445)]});
      const input=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
      const tap=(key:string)=>{input.setKey(key,true);input.setKey(key,false);};
      let guarded=false,replied=false;
      try{
        if(face<0){tap('KeyA');sim.update(1/60,input.sample());}
        for(let i=0;i<130;i++){
          const a=sim.enemies[0].action;
          if(!guarded&&a?.phase==='startup'&&a.startup-a.elapsed<.06){tap('KeyL');guarded=true;}
          if(!replied&&events.some(e=>e.type==='parry'&&e.targetId==='committed')){tap('KeyJ');replied=true;}
          sim.update(1/60,input.sample());events.push(...sim.drainEvents());
        }
        expect(events.some(e=>e.type==='parry'&&e.targetId==='committed')).toBe(true);
        const arc=events.find(e=>e.moveId==='mage_riposte'&&e.phase==='arc')!;
        expect(arc).toMatchObject({targetId:'committed',kind:'riposte'});
        const strike=events.find(e=>e.moveId==='mage_riposte'&&e.phase==='strike')!;
        expect(arc.x).toBeCloseTo(strike.x!+face*releaseSocket('mage_riposte').x);
        expect((arc.x!-arc.targetX!)*face).toBeGreaterThan(body(sim.enemies[0]).x);
        expect(events.filter(e=>e.type==='hit'&&e.moveId==='mage_riposte').map(e=>e.targetId)).toEqual(['committed']);
      }finally{sim.dispose();input.dispose();}
    }
  });
});

function prismFixture(maxMana=100){
  const load=currentLoadout(freshState('mage'));
  const player={...load,stats:{...load.stats,maxMana,manaRegen:0}};
  const sim=new CombatSystem({player,width:1400,spawn:{x:550,y:445},difficulty:'standard',seed:23,
    enemies:[target('left',340),target('right',760)]});
  const input=new InputController(new EventTarget() as Window),log:CombatEvent[]=[];
  return {sim,input,log,key:(code:string,down:boolean)=>input.setKey(code,down),tick(frames=1){
    for(let i=0;i<frames;i++){sim.update(1/60,input.sample());log.push(...sim.drainEvents());}
  },dispose(){sim.dispose();input.dispose();}};
}
const prismHits=(log:CombatEvent[])=>log.filter(e=>e.moveId==='mage_prism'&&e.type==='hit');
const painted=(g:ReturnType<typeof prismFixture>)=>samplePaintedMage(g.sim.player,mageClip(g.sim.player),0);
describe('星契法师 I：蓄力换面，释放后不追踪',()=>{
  it.each([-1,1])('I 保持蓄力，向 %s 临场换面，释放后反向侧移不会拖走三段束',face=>{
    const g=prismFixture(),toward=face<0?'KeyA':'KeyD',opposite=face<0?'KeyD':'KeyA';
    try{
      g.key(opposite,true);g.tick();g.key(opposite,false);
      g.key('KeyI',true);g.tick(17);
      expect(g.sim.player.action).toMatchObject({id:'mage_charge',dir:-face});
      const drawn=painted(g);
      expect(drawn.sheet.id).toBe('charge');expect(drawn.index).toBe(drawn.sheet.frames.length-2);
      const earned=g.sim.player.charge!;
      g.key(toward,true);g.tick(9);
      expect(g.sim.player.action).toMatchObject({id:'mage_charge',dir:face});
      expect(g.sim.player.dir).toBe(face);expect(g.sim.player.charge).toBeGreaterThan(earned);
      const ready=painted(g);
      expect(ready.sheet.id).toBe('charge');expect(ready.index).toBe(ready.sheet.frames.length-1);
      g.key('KeyI',false);g.key(toward,false);
      // All three edges happen before the next fixed step, just like a quick retarget.
      g.key(opposite,true);g.tick(16);g.key(opposite,false);g.tick(40);
      const starts=g.log.filter(e=>e.actorId==='player'&&e.phase==='start');
      expect(starts.map(e=>[e.moveId,e.dir])).toEqual([['mage_charge',-face],['mage_prism',face]]);
      const hits=prismHits(g.log);
      expect(hits.map(e=>e.targetId)).toEqual(Array(3).fill(face<0?'left':'right'));
      expect(new Set(hits.map(e=>e.time)).size).toBe(3);
      expect(g.sim.player.mana).toBeLessThan(100);
    }finally{g.dispose();}
  });
  it('星辉只够阈值下方时，长按也不会把窄束错误多算成三段',()=>{
    const g=prismFixture(9.88);
    try{
      g.key('KeyI',true);g.tick(51);
      expect(g.sim.player.charge).toBeCloseTo(.485,7);
      const drawn=painted(g);
      expect(drawn.index).toBe(drawn.sheet.frames.length-2);
      g.key('KeyI',false);g.tick(55);
      expect(g.log.find(e=>e.moveId==='mage_prism'&&e.phase==='start')?.text).toBe('棱光');
      expect(prismHits(g.log).map(e=>e.targetId)).toEqual(['right']);
      expect(g.sim.player.mana).toBeCloseTo(.88);
    }finally{g.dispose();}
  });
  it('受压时 K 能隐去蓄力，后续松开 I 没有幽灵光束；再次点击仍然可用',()=>{
    const g=prismFixture();
    try{
      g.key('KeyI',true);g.tick(20);
      g.key('KeyK',true);g.key('KeyK',false);g.tick(2);g.key('KeyI',false);g.tick(27);
      expect(g.log.some(e=>e.phase==='start'&&e.moveId==='mage_blink')).toBe(true);
      expect(g.log.some(e=>e.moveId==='mage_prism')).toBe(false);
      expect(g.sim.player.mana).toBe(100);
      g.key('KeyA',true);g.key('KeyI',true);g.key('KeyI',false);g.key('KeyA',false);g.tick(35);
      expect(prismHits(g.log).map(e=>e.targetId)).toEqual(['left']);
    }finally{g.dispose();}
  });
  it('新目标换到身后时，一次明确 A+J 把下一拍转过去，不转向已在飞的轻击',()=>{
    const g=prismFixture();
    try{
      g.key('KeyJ',true);g.key('KeyJ',false);g.tick(21);
      g.key('KeyA',true);g.key('KeyJ',true);g.key('KeyJ',false);g.key('KeyA',false);g.tick(47);
      const hit=g.log.filter(e=>e.type==='hit'&&e.moveId?.startsWith('mage_'));
      expect(hit.some(e=>e.moveId==='mage_spark'&&e.targetId==='right')).toBe(true);
      expect(hit.some(e=>e.moveId==='mage_twin'&&e.targetId==='left')).toBe(true);
      expect(hit.some(e=>e.moveId==='mage_spark'&&e.targetId==='left'||e.moveId==='mage_twin'&&e.targetId==='right')).toBe(false);
    }finally{g.dispose();}
  });
});
