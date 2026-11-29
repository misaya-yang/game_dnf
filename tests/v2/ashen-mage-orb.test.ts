import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {Campaign} from '../../src/domain/Campaign';
import {creditXP,xpNeeded} from '../../src/domain/progression';
import {mageClip,samplePaintedMage} from '../../src/game/animation/mageRig';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {laneDistance} from '../../src/game/combat/collision';
import type {CombatEvent,EnemySpawn} from '../../src/shared/types';

const dt=1/60;
const bead=content.skills.ember_orb;
const ash=(id:string,x:number,y:number,extra:Partial<EnemySpawn['definition']>={}):EnemySpawn=>({
  id,x,y,pack:0,definition:{...content.enemies.ashbone,speed:0,moves:[],block:0,poise:999,hp:900,...extra}});
function arena(enemies:EnemySpawn[]){
  const c=Campaign.newGame('mage','standard',null);
  // Skill binding is normal progression. Experience is seeded in this isolated test.
  creditXP(c.state,xpNeeded(1)+xpNeeded(2));
  expect(c.learn('ember_orb')).toBe(true);expect(c.equipSkill('ember_orb',5)).toBe(true);
  const sim=new CombatSystem({player:c.getLoadout(),width:1430,difficulty:'standard',seed:13,
    enemies,spawn:{x:310,y:445}});
  const input=new InputController(new EventTarget() as Window),log:CombatEvent[]=[];
  return {sim,log,set:(k:string,v:boolean)=>input.setKey(k,v),tap(...codes:string[]){
    for(const code of codes)input.setKey(code,true);
    for(const code of codes.slice().reverse())input.setKey(code,false);
  },run(n:number){for(let i=0;i<n;i++){sim.update(dt,input.sample());log.push(...sim.drainEvents());}},
  dispose(){input.dispose();sim.dispose();}};
}
const orb=(e:CombatEvent)=>e.moveId==='ember_orb';
const primary=(log:CombatEvent[])=>log.filter(e=>orb(e)&&e.type==='hit'&&!e.data?.secondary);
const mark=(log:CombatEvent[])=>log.find(e=>orb(e)&&e.kind==='ember-trap'&&e.phase==='mark');
const bursts=(log:CombatEvent[])=>log.filter(e=>orb(e)&&e.kind==='ember-trap'&&e.phase==='burst');

describe('走火珠：选择送珠或预埋，实际投射物与落点不会混在一起',()=>{
  it('同一角色的散按槽、斜向槽仍发送旧火珠；纯纵深组合锁落点，展示独立埋珠姿态和延迟',()=>{
    const normal=arena([ash('straight',426,445)]),diagonal=arena([ash('straight',426,445)]),trap=arena([ash('pinned',426,481)]);
    try{
      normal.tap('KeyV');diagonal.tap('KeyD','KeyS','KeyV');trap.tap('KeyS','KeyV');
      normal.run(75);diagonal.run(75);trap.run(9);
      for(const g of [normal,diagonal]){
        expect(g.log.some(e=>orb(e)&&e.type==='projectile'&&e.phase==='release')).toBe(true);
        expect(mark(g.log)).toBeUndefined();
      }
      expect(primary(normal.log)).toHaveLength(1);
      const clue=mark(trap.log)!;expect(clue.kind).toBe('ember-trap');
      expect(clue.radius).toBeCloseTo(60.5,8);expect(clue.duration).toBeCloseTo(1.45,8);
      expect(trap.log.some(e=>orb(e)&&e.type==='projectile')).toBe(false);
      const p=trap.sim.player,f=samplePaintedMage(p,mageClip(p),0);
      expect(p.action?.variant).toBe('ember-trap');expect(f).toMatchObject({sheet:{id:'field'},index:1});
      expect(clue.x).toBeCloseTo(p.x+116);expect(clue.y).toBeCloseTo(p.y+36);
      const visible=trap.sim.snapshot.zones.find(z=>z.kind==='ember-trap')!;
      expect(visible.active).toBe(false);expect(visible.depth).toBeCloseTo(60.5/1.65);
      expect(p.mana).toBeCloseTo(p.maxMana-bead.mana!,7);
      trap.run(16);
      expect(primary(trap.log)).toHaveLength(0);
      trap.run(85);
      const blast=bursts(trap.log);expect(blast).toHaveLength(1);
      expect(blast[0].time-clue.time).toBeGreaterThanOrEqual(.40-dt-1e-7);
      expect(blast[0]).toMatchObject({x:clue.x,y:clue.y,radius:bead.splash});
      expect(primary(trap.log)[0].amount).toBe(primary(normal.log)[0].amount);
      expect(trap.sim.snapshot.zones.some(z=>z.kind==='ember-trap')).toBe(false);
    }finally{normal.dispose();diagonal.dispose();trap.dispose();}
  });
  it('武装后才接受真实跑入足迹的一只追兵；施法者可以先远离，余敌只分摊一次旧溅伤',()=>{
    const g=arena([
      ash('chasing',569,481,{speed:122}),
      ash('splash-only',430,539),
    ]);
    try{
      g.tap('KeyS','KeyV');g.run(9);
      const planted=mark(g.log)!;
      expect(laneDistance(g.sim.enemies[0],{x:planted.x!,y:planted.y!})).toBeGreaterThan(61);
      g.set('KeyS',true);g.run(11);g.set('KeyS',false);
      g.set('KeyA',true);g.run(51);g.set('KeyA',false);g.run(65);
      expect(g.sim.player.x).toBeLessThan(240);
      expect(bursts(g.log)).toHaveLength(1);
      const real=primary(g.log),main=real.find(e=>e.targetId==='chasing')!,splash=real.find(e=>e.targetId==='splash-only')!;
      expect(real.map(e=>e.targetId).sort()).toEqual(['chasing','splash-only'].sort());
      expect(splash.time).toBe(main.time);expect(splash.amount!/main.amount!).toBeCloseTo(.67,1);
      expect(bursts(g.log)[0]).toMatchObject({x:planted.x,y:planted.y});
    }finally{g.dispose();}
  });
  it('只有外圈里的敌人、脚不着地的敌人或一直拒绝命中的目标，走火珠到期消散而不爆',()=>{
    for(const mode of ['outer','high','immune']){
      const e=mode==='outer'?ash('idle',509,481):mode==='high'?ash('idle',426,481,{altitude:160}):ash('idle',426,481);
      const g=arena([e]);
      try{
        if(mode==='immune')g.sim.enemies[0].invulnerable=2.3;
        g.tap('KeyS','KeyV');g.run(140);
        expect(mark(g.log)).toBeDefined();
        expect(bursts(g.log)).toHaveLength(0);
        expect(primary(g.log)).toHaveLength(0);
        expect(g.sim.snapshot.zones.some(z=>z.kind==='ember-trap')).toBe(false);
      }finally{g.dispose();}
    }
  });
});
