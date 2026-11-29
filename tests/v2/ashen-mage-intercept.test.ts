import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {foeClip,foeModel} from '../../src/game/animation/foeRig';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {laneDistance} from '../../src/game/combat/collision';
import type {CombatEvent,EnemySpawn} from '../../src/shared/types';

const step=1/60;
type Case='read'|'early'|'nock'|'late'|'away'|'side'|'range'|'primed'|'double';
function audition(mode:Case){
  const original=content.enemies.cinderbow,arrow=original.moves.find(v=>v.kind==='bolt')!;
  const bow:EnemySpawn={id:'archer',x:mode==='away'?110:mode==='range'?918:mode==='primed'?740:695,y:mode==='primed'?476:445,pack:0,
    definition:{...original,speed:0,hp:240,moves:[mode==='range'?{...arrow,range:660}:arrow]}};
  const near:EnemySpawn={id:'near',x:495,y:445,pack:0,
    definition:{...content.enemies.ashbone,speed:0,moves:[],block:0,hp:950,poise:999}};
  const wing:EnemySpawn={id:'wing',x:837,y:526,pack:1,definition:{...original,speed:0,hp:140,moves:[{...arrow,range:560,speed:185}]}};
  const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1400,spawn:{x:400,y:445},difficulty:'standard',enemies:mode==='double'?[near,bow,wing]:[near,bow],seed:12});
  const input=new InputController(new EventTarget() as Window),log:CombatEvent[]=[];
  let offered=false,leftTell=false,walking=false,visibleFrame:number|undefined,markGap:number|undefined;
  let warningsOnArc:string[]|undefined, boltsOnKey:number[]=[],boltsOnArc:number[]|undefined;
  const tap=(key:string)=>{input.setKey(key,true);input.setKey(key,false);};
  try{
    if(mode==='primed')tap('KeyE');
    for(let i=0;i<157;i++){
      const candidate=sim.enemies[1],p=sim.player,a=candidate.action;
      const sight=sim.snapshot.zones.find(z=>z.owner==='archer'&&z.kind==='tell-bolt'&&z.delay>0);
      if(mode==='side'){
        if(sight&&!walking&&!leftTell){input.setKey('KeyW',true);walking=true;}
        if(walking&&p.y<=399){input.setKey('KeyW',false);walking=false;leftTell=true;}
      }
      const show=a?.phase==='startup'&&a.elapsed>=a.startup*.57;
      const ready=mode==='early'?i===0:
        mode==='nock'?sight&&a?.phase==='startup'&&a.elapsed>=a.startup*.21&&a.elapsed<a.startup*.42:
        mode==='late'?log.some(e=>e.actorId==='archer'&&e.type==='projectile'&&e.phase==='release'):
        show&&sight&&(mode!=='side'||leftTell)&&(mode!=='double'||sim.snapshot.zones.some(z=>z.owner==='wing'&&z.kind==='tell-bolt'&&z.delay>0));
      if(!offered&&ready){
        if(a?.phase==='startup'&&sight){
          visibleFrame=foeModel(candidate,foeClip(candidate,'ranged'),0).frame;
          const u=(p.x-sight.x)/(sight.targetX!-sight.x);
          markGap=Math.abs(p.y-(sight.y+(sight.targetY!-sight.y)*u));
        }
        boltsOnKey=sim.snapshot.projectiles.filter(x=>x.owner==='archer').map(x=>x.id);
        tap('KeyR');offered=true;
      }
      sim.update(step,input.sample());
      const tick=sim.drainEvents();
      if(warningsOnArc===undefined&&tick.some(e=>e.moveId==='spark_chain'&&e.phase==='arc')){
        warningsOnArc=sim.snapshot.zones.filter(z=>z.kind==='tell-bolt').map(z=>z.owner);
        boltsOnArc=sim.snapshot.projectiles.filter(x=>x.owner==='archer').map(x=>x.id);
      }
      log.push(...tick);
    }
    const cut=log.filter(e=>e.moveId==='spark_chain'&&e.phase==='intercept');
    const arcs=log.filter(e=>e.moveId==='spark_chain'&&e.phase==='arc');
    const wind=log.filter(e=>e.actorId==='archer'&&e.phase==='windup'&&e.moveId===arrow.id);
    const arrows=log.filter(e=>e.actorId==='archer'&&e.type==='projectile'&&e.phase==='release');
    const first=log.find(e=>e.moveId==='spark_chain'&&e.type==='hit'&&!e.data?.secondary);
    const wingArrows=log.filter(e=>e.actorId==='wing'&&e.type==='projectile'&&e.phase==='release');
    return {arcs,wind,arrows,cut,first,markGap,visibleFrame,warningsOnArc,wingArrows,boltsOnKey,boltsOnArc};
  }finally{input.dispose();sim.dispose();}
}
describe('叩星电反击只兑现已看见的弦线，不改变常规伤害/转向/传导',()=>{
  it('等敌弓绘制进入拉满拍并确实站在预警线上时，原范围内 R 改选弓手并用原架势值中断',()=>{
    const read=audition('read'),early=audition('early');
    expect(read.visibleFrame).toBe(1);expect(read.markGap).toBeCloseTo(0,7);
    expect(read.arcs.map(e=>e.targetId)).toEqual(['archer']);
    expect(read.cut).toHaveLength(1);
    expect(read.cut[0]).toMatchObject({targetId:'archer',kind:'bow-cut'});
    expect(read.arrows).toHaveLength(0);
    expect(read.first?.amount).toBe(27);expect(read.first?.amount).toBe(early.first?.amount);
    const arc=read.arcs[0];
    expect(laneDistance({x:arc.x!,y:arc.y!},{x:arc.targetX!,y:arc.targetY!})).toBeLessThanOrEqual(content.skills.spark_chain.range!);
  });
  it('截弦与伤害同一 tick 收起被截箭线，不抹掉仍准备射箭的另一位弓手警示',()=>{
    const double=audition('double');
    expect(double.cut).toHaveLength(1);
    expect(double.arrows).toHaveLength(0);
    expect(double.warningsOnArc).toEqual(['wing']);
    expect(double.wingArrows.length).toBeGreaterThan(0);
  });
  it('已经离弦才按键不会删除在飞的投射器',()=>{
    const late=audition('late');
    expect(late.boltsOnKey.length).toBeGreaterThan(0);
    expect(late.boltsOnArc).toEqual(late.boltsOnKey);
  });
  it.each(['early','nock','late','away','side','range'] as const)('%s 条件下不隔空抢弓或销已射出去的箭',mode=>{
    const r=audition(mode);
    expect(r.arcs[0]?.targetId).toBe('near');
    if(['away','side','range'].includes(mode))expect(r.visibleFrame).toBe(1);
    if(mode==='nock')expect(r.visibleFrame).toBe(0);
    if(mode==='side')expect(r.markGap).toBeGreaterThan(34);
    expect(r.cut).toHaveLength(0);
    expect(r.wind.length).toBeGreaterThan(0);
    expect(r.arrows.length).toBeGreaterThan(0);
  });
  it('实中凝霜针后已经安排好的霜标仍压过截弦选择，不改变原本的先手控制承诺',()=>{
    const r=audition('primed');
    expect(r.visibleFrame).toBe(1);
    expect(r.arcs[0]).toMatchObject({targetId:'near',data:{primed:true}});
    expect(r.cut).toHaveLength(0);
    expect(r.arrows.length).toBeGreaterThan(0);
  });
});
