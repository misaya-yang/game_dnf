import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,EnemySpawn} from '../../src/shared/types';

const standard=content.enemies.ashbone;
const dt=1/60;
// Isolated geometry/clock regression. The separate B2 corridor replay was
// earned through regular campaign inputs, not seeded from this practice stage.
function practice(definition:EnemySpawn['definition']=standard){
  const player=currentLoadout(freshState('mage'),true);
  player.equipped[4]='glacier_fan';
  const sim=new CombatSystem({player,width:1420,difficulty:'standard',training:true,seed:23,
    spawn:{x:250,y:445},enemies:[
      {id:'front',x:515,y:445,pack:0,definition:{...definition,speed:0,moves:[],hp:900,poise:900}},
      {id:'aside',x:540,y:545,pack:1,definition:{...standard,speed:0,moves:[],hp:900,poise:900}},
    ]});
  const input=new InputController(new EventTarget() as Window),log:CombatEvent[]=[];
  const tick=()=>{sim.update(dt,input.sample());log.push(...sim.drainEvents());};
  return {sim,log,front:sim.enemies[0],aside:sim.enemies[1],
    tap(code:string){input.setKey(code,true);input.setKey(code,false);},
    waitFor(test:()=>boolean){for(let i=0;i<240&&!test();i++)tick();expect(test()).toBe(true);},
    to(t:number){for(let i=0;i<240&&sim.snapshot.time+1e-8<t;i++)tick();expect(sim.snapshot.time).toBeGreaterThanOrEqual(t-1e-8);},
    hit(move:string){return log.filter(e=>e.targetId==='front'&&e.type==='hit'&&e.moveId===move&&!e.data?.secondary).at(-1);},
    close(){input.dispose();sim.dispose();}};
}
describe('分层霜缓：重霜不被轻霜冲淡，不叠加强度也不续重霜',()=>{
  it('碎镜扇 → 凝霜针，保留原强霜结束时刻，过时只剩针的短尾',()=>{
    const g=practice();
    try{
      g.tap('KeyC');g.waitFor(()=>!!g.hit('glacier_fan'));g.to(.96);
      const strong=g.hit('glacier_fan')!;
      expect(g.front.statuses.slowPower).toBe(.42);
      g.tap('KeyE');g.waitFor(()=>!!g.hit('rime_bolt'));const light=g.hit('rime_bolt')!;
      expect(strong.time).toBeLessThan(light.time);
      expect(light.time).toBeLessThan(strong.time+1.65);
      expect(g.front.statuses.slowPower).toBe(.42);
      expect(g.front.statuses.slow).toBeCloseTo(1.65,9);
      expect(g.aside.statuses.slow||0).toBe(0);
      g.to(strong.time+1.65-dt*2);expect(g.front.statuses.slowPower).toBe(.42);
      g.to(strong.time+1.65+dt*2);expect(g.front.statuses.slowPower).toBe(.33);expect(g.front.statuses.skillFrost).toBe(1);
      g.to(light.time+1.65+dt*2);expect(g.front.statuses.slow).toBe(0);
    }finally{g.close();}
  });
  it('先轻后重不相加，也不会在更晚的重霜结束后让较旧的针复活',()=>{
    const g=practice();
    try{
      g.tap('KeyE');g.waitFor(()=>!!g.hit('rime_bolt'));expect(g.front.statuses.slowPower).toBe(.33);
      g.to(.76);g.tap('KeyC');g.waitFor(()=>!!g.hit('glacier_fan'));expect(g.front.statuses.slowPower).toBe(.42);
      g.to(1.75);
      const latest=g.hit('glacier_fan')!;
      g.to(latest.time+1.65-dt*2);expect(g.front.statuses.slowPower).toBe(.42);
      g.to(latest.time+1.65+dt*2);expect(g.front.statuses.slow).toBe(0);
    }finally{g.close();}
  });
  it('挂着两层时真叩星电清掉全部；不会稍后复燃，也没有重复碎裂',()=>{
    const g=practice();
    try{
      g.tap('KeyC');g.waitFor(()=>!!g.hit('glacier_fan'));g.to(.96);
      g.tap('KeyE');g.waitFor(()=>!!g.hit('rime_bolt'));g.to(1.46);
      expect(g.front.statuses.slowPower).toBe(.42);
      g.tap('KeyR');g.waitFor(()=>!!g.hit('spark_chain'));
      expect(g.log.find(e=>e.moveId==='spark_chain'&&e.phase==='arc')).toMatchObject({data:{primed:true}});
      expect(g.front.statuses.slow).toBe(0);expect(g.front.statuses.skillFrost).toBe(0);
      g.to(3.2);expect(g.front.statuses.slow).toBe(0);expect(g.front.statuses.skillFrost).toBe(0);
      expect(g.log.filter(e=>e.moveId==='spark_chain'&&e.kind==='shatter'&&e.phase==='pulse')).toHaveLength(1);
    }finally{g.close();}
  });
  it('Boss同档仍限原15%，重复同上限只续既有1.65秒，不改变阶段或叠乘',()=>{
    const g=practice({...standard,boss:true});
    try{
      g.tap('KeyC');g.waitFor(()=>!!g.hit('glacier_fan'));g.to(.96);
      const c=g.hit('glacier_fan')!;
      expect(g.front.statuses.slowPower).toBe(.15);
      g.tap('KeyE');g.waitFor(()=>!!g.hit('rime_bolt'));const e=g.hit('rime_bolt')!;
      expect(g.front.statuses.slowPower).toBe(.15);expect(g.front.phase).toBe(1);
      g.to(c.time+1.65+dt*2);expect(g.front.statuses.slowPower).toBe(.15);expect(g.front.statuses.slow).toBeGreaterThan(0);
      g.to(e.time+1.65+dt*2);expect(g.front.statuses.slow).toBe(0);
    }finally{g.close();}
  });
  it('已有强霜时普攻冰矢不把 .42 降到 .18，自己的轻霜也不会延长 .42',()=>{
    const g=practice();
    try{
      g.tap('KeyC');g.waitFor(()=>!!g.hit('glacier_fan'));g.to(.88);
      const strong=g.hit('glacier_fan')!;
      g.tap('KeyJ');g.waitFor(()=>g.log.some(e=>e.moveId==='mage_spark'&&e.phase==='start'));
      g.to(.88+.27);g.tap('KeyJ');g.waitFor(()=>!!g.hit('mage_twin'));g.to(1.73);
      const twin=g.hit('mage_twin')!;
      expect(twin.time).toBeLessThan(strong.time+1.65);
      expect(g.front.statuses.slowPower).toBe(.42);
      g.to(strong.time+1.65+dt*2);expect(g.front.statuses.slowPower).toBe(.18);
      g.to(twin.time+1.65+dt*2);expect(g.front.statuses.slow).toBe(0);
    }finally{g.close();}
  });
  it('盾挡下叩星电不会偷清霜，真实弱霜尾和未挡行为仍分开',()=>{
    const g=practice(content.enemies.rootguard);
    try{
      g.tap('KeyC');g.waitFor(()=>!!g.hit('glacier_fan'));g.to(.96);
      g.tap('KeyE');g.waitFor(()=>!!g.hit('rime_bolt'));g.to(1.46);
      expect(g.front.statuses.slowPower).toBe(.42);
      g.tap('KeyR');g.waitFor(()=>!!g.hit('spark_chain'));
      expect(g.hit('spark_chain')?.data?.blocked).toBe(true);
      expect(g.front.statuses.slowPower).toBe(.42);expect(g.front.statuses.skillFrost).toBe(1);
      expect(g.log.some(e=>e.kind==='shatter')).toBe(false);
    }finally{g.close();}
  });
  it('继续战斗不从旧帧带霜；真实档本来就不写入临时霜',()=>{
    const g=practice();
    try{
      g.tap('KeyC');g.waitFor(()=>!!g.hit('glacier_fan'));expect(g.front.statuses.slow).toBeGreaterThan(0);
      g.sim.restore(g.sim.checkpoint());
      expect(g.front.statuses.slow??0).toBe(0);
      g.to(g.sim.snapshot.time+.5);
      expect(g.front.statuses.slow??0).toBe(0);
    }finally{g.close();}
  });
});
