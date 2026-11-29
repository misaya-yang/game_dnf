import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {shotVelocity} from '../../src/game/combat/Effects';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-greyharbor-mirror-choice.raw.json',import.meta.url));
type Plan={walk:number;row:number;jump:number;cast:number;end:number;diag?:true;up?:true};
const censer:Plan={walk:92,row:15,jump:92,cast:109,end:249};
const moth:Plan={walk:0,row:32,jump:304,cast:335,end:430};
function play(plan:Plan,pitch:boolean){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.route,c.state.town,c.state.quests.q1]).toEqual(['mage',4,'town','greyharbor','complete']);
  expect(c.learn('storm_lance',5)).toBe(true);
  const scribe=c.currentTown().peoplePositions.scribe;c.setTownPosition(scribe.x,scribe.y);
  expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower','standard')).toBe(true);
  expect(c.currentRoom()?.key).toBe('market');
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:'standard',seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  const i=new InputController(new EventTarget() as Window),events:{t:number;e:CombatEvent}[]=[],frames=[];
  const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
  const read=()=>({
    p:[s.player.x,s.player.y,s.player.z,s.player.hp,s.player.mana,s.player.stamina,s.player.invulnerable],
    foes:s.enemies.map(e=>({p:[e.x,e.y,e.z,e.hp],id:e.uid,action:e.action?.id,phase:e.action?.phase})),
    cd:s.player.cooldowns.storm_lance||0,t:s.snapshot.time
  });
  type Observe={fx:{shoot:(s:Parameters<typeof shotVelocity>[0])=>void}};
  const fx=(s as unknown as Observe).fx,shoot=fx.shoot.bind(fx);
  const shots:{time:number;origin:number[];mobility:ReturnType<typeof read>;velocity:number[];range:number;spec:number[]}[]=[];
  fx.shoot=spec=>{
    if(spec.hit.move==='storm_lance')shots.push({time:s.snapshot.time,origin:[spec.origin.x,spec.origin.y,spec.origin.z],
      mobility:read(),velocity:Object.values(shotVelocity(spec)),range:spec.range,
      spec:[spec.hit.amount,spec.hit.poise,spec.radius,spec.pierce??1]
    });
    shoot(spec);
  };
  try{
    if(plan.walk)i.setKey('KeyD',true);if(plan.row)i.setKey('KeyS',true);
    for(let t=0;t<plan.end;t++){
      if(t===plan.walk)i.setKey('KeyD',false);if(t===plan.row)i.setKey('KeyS',false);
      if(t===plan.jump)tap('Space');
      if(t===plan.cast){
        const direction=plan.up?'KeyW':'KeyS';
        if(plan.diag)i.setKey('KeyD',true);
        // Match movement exactly: the same sampled tap is before or after
        // the stored spell chord; neither arm steps to a different lane.
        if(pitch)i.setKey(direction,true);tap('KeyV');if(!pitch)i.setKey(direction,true);
        i.setKey(direction,false);if(plan.diag)i.setKey('KeyD',false);
      }
      const pre=read();s.update(1/60,i.sample());const post=read();
      frames.push({pre,post});events.push(...s.drainEvents().map(e=>({t,e})));
    }
  }finally{i.dispose();s.dispose();}
  const of=(f:(e:CombatEvent)=>boolean)=>events.filter(({e})=>f(e));
  const lance=of(e=>e.type==='hit'&&e.moveId==='storm_lance'&&e.actorId==='player').map(({t,e})=>[t,e.targetId,e.amount]);
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(x=>x.t>=plan.cast).map(({t,e})=>[t,e.moveId,e.amount]);
  const strike=(move:string)=>of(e=>e.type==='action'&&e.phase==='strike'&&e.moveId===move).map(x=>x.t);
  const down=of(e=>e.type==='action'&&e.phase==='lance-down'&&e.moveId==='storm_lance').map(({t,e})=>[t,e.data?.range]);
  return{events,frames,shots,lance,hurt,strike,down};
}
function valid(p:Plan,air:ReturnType<typeof play>,ground:ReturnType<typeof play>){
  expect(air.frames.slice(0,p.cast+1)).toEqual(ground.frames.slice(0,p.cast+1));
  expect(air.shots).toHaveLength(1);expect(ground.shots).toHaveLength(1);
  const a=air.shots[0],g=ground.shots[0],t=air.frames[p.cast];
  expect(a.mobility).toEqual(g.mobility);expect(a.origin).toEqual(g.origin);expect(a.time).toBe(g.time);
  expect(t.pre.p[4]-t.post.p[4]).toBe(15);expect(t.post.cd).toBe(4.9);expect(t.post.p[6]).toBe(0);
  expect(a.spec).toEqual(g.spec);expect(a.velocity[0]).toBe(g.velocity[0]);expect(g.velocity[0]).toBe(980);
  expect([a.range,g.range]).toEqual([780,410]);expect(air.down).toEqual([]);expect(ground.down).toEqual([[p.cast+7,410]]);
}
it('二章墓市：空中压低同一雷梭能截断真实地面砸地，但无法顺手避掉另一只蛾的攻击',()=>{
  const high=play(censer,false),low=play(censer,true);
  valid(censer,high,low);
  expect(high.frames[109].pre.foes[2]).toMatchObject({id:'market/mob2',action:'censer-0',phase:'startup'});
  expect(high.lance).toEqual([]);expect(low.lance).toEqual([[134,'market/mob2',78]]);
  expect(high.strike('censer-0')).toEqual([152]);expect(low.strike('censer-0')).toEqual([]);
  expect(high.hurt).toEqual([[152,'censer-0',25],[189,'moth-0',20]]);
  expect(low.hurt).toEqual([[196,'moth-0',20]]);
});
it('同一幕威胁是已经起手的飞蛾时高梭才正确；盲压地空挥，方向、费用和准备仍相同',()=>{
  const high=play(moth,false),low=play(moth,true);
  valid(moth,high,low);
  expect(high.frames[335].pre.foes[1]).toMatchObject({id:'market/mob1',action:'moth-0',phase:'startup'});
  expect(high.lance).toEqual([[347,'market/mob1',78]]);expect(low.lance).toEqual([]);
  expect(high.hurt).toEqual([]);expect(low.hurt).toEqual([[381,'moth-0',20]]);
  expect(high.strike('moth-0')).not.toContain(370);expect(low.strike('moth-0')).toContain(370);
});
it('地面下降键、空中上键或斜向不暗换已学技能的原射法',()=>{
  for(const p of [{...censer,jump:-1},{...censer,up:true as const},{...censer,diag:true as const}]){
    const manual=play(p,true),plain=play(p,false);
    expect(manual.events).toEqual(plain.events);expect(manual.frames).toEqual(plain.frames);expect(manual.shots).toEqual(plain.shots);
    expect(manual.down).toEqual([]);expect(manual.shots[0].range).toBe(780);
  }
});
