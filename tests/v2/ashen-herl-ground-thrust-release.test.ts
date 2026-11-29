import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import {laneDistance,slamWarningAxes} from '../../src/game/combat/groundGeometry';
import type {CombatEvent} from '../../src/shared/types';

type Tape=readonly [when:number,kind:'hold',keys:readonly string[]]|readonly [when:number,kind:'tap',key:string];
const route=JSON.parse(readFileSync(new URL('./fixtures/do9-native-herl-chief-inputs.json',import.meta.url),'utf8')) as Tape[];
const boss='chief/chief',move='rootwarden-1',dt=1/60;
function replay(side=0,guard=false) {
  const raw=readFileSync(new URL('./fixtures/do9-native-herl-chief.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe('5869993ebbb372de9d055412b9f34eac6af1807444a5af394472ce5650860b46');
  const c=new Campaign(JSON.parse(raw),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.state.runCounter,c.currentRoom()?.key,c.missionStatus('q1')])
    .toEqual(['swordsman',2,'standard',1,'chief','active']);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    seed:c.state.runCounter+17,difficulty:c.state.difficulty,spawn:{x:176,y:445}});
  sim.restore(c.checkpoint()!);
  const p=sim.player,b=sim.enemies.find(e=>e.uid===boss)!;
  expect([p.hp,b.hp]).toEqual([215,1450]);
  const input=new InputController(new EventTarget() as Window),before=sim.snapshot.time,sample=side?975:1009;
  type Observed=CombatEvent&{tick:number};
  const frames=[],events:Observed[]=[];
  let keys:readonly string[]=[],i=0;
  const set=(k:string,held:boolean)=>input.setKey(k,held);
  const tap=(k:string)=>{set(k,true);set(k,false);};
  try{
    for(let tick=0;tick<1030;tick++){
      if(tick<=sample){
        const elapsed=sim.snapshot.time-before;
        while(i<route.length&&route[i][0]<=elapsed+1e-6){
          const [_,kind,value]=route[i++];
          if(kind==='tap')tap(value);
          else {
            for(const k of keys)if(!value.includes(k))set(k,false);
            for(const k of value)if(!keys.includes(k))set(k,true);
            keys=value;
          }
        }
      }
      if(tick===sample){
        for(const k of keys)set(k,false);
        if(side)set('KeyS',true);
        else if(guard){set('KeyD',true);tap('KeyL');set('KeyD',false);}
      }
      if(side&&tick===sample+side)set('KeyS',false);
      sim.update(dt,input.sample());
      events.push(...sim.drainEvents().map(e=>({...e,tick})));
      const field=sim.snapshot.zones.find(z=>z.owner===boss&&z.kind==='tell-slam'&&z.radius===135);
      const frame=foePresentationModel(b,foeClip(b,nativeFoe(b)!),0);
      frames.push({phase:b.action?.phase,body:[frame.key,frame.frame],foot:{x:p.x,y:p.y,z:p.z},hp:p.hp,inv:p.invulnerable,
        field:field&&{...field}});
    }
  }finally{sim.dispose();input.dispose();}
  const actions=events.filter(e=>e.actorId===boss&&e.type==='action'&&e.moveId===move);
  const pulse=events.filter(e=>e.actorId===boss&&e.type==='zone'&&e.kind==='tell-slam'&&e.moveId===move&&e.phase==='pulse');
  const hit=events.filter(e=>e.actorId===boss&&e.type==='hit'&&e.targetId==='player'&&e.moveId===move);
  return {frames,events,lock:actions.find(e=>e.phase==='windup'),actual:actions.find(e=>e.phase==='strike'),pulse,hit};
}
function checkImpact(a:ReturnType<typeof replay>){
  const [wind,contact]=[a.frames[1012],a.frames[1013]];
  expect(a.lock).toMatchObject({tick:924,targetX:expect.any(Number),targetY:445});
  expect(wind).toMatchObject({phase:'startup',body:['actor:rootwarden:slam',1]});
  expect(wind.field).toMatchObject({active:false,radius:135,y:445,x:a.lock!.targetX});
  expect(wind.field!.delay).toBeCloseTo(.01266667,6);
  expect(contact).toMatchObject({phase:'active',body:['actor:rootwarden:slam',2]});
  expect(contact.field).toMatchObject({active:true,radius:135,y:445,x:a.lock!.targetX});
  expect(a.pulse.map(e=>e.tick)).toEqual([1013]);
  expect(a.actual).toMatchObject({tick:1013,targetY:445,targetX:a.lock!.targetX});
  expect(a.pulse[0].id).toBeGreaterThan(a.actual!.id);
}
describe('赫尔深根突刺 · 只在真正下砸的一帧激活脚下印',()=>{
  it('中心吃实砸28，抡杖仍在起势时不偷亮，再与真实砸格同时',()=>{
    const a=replay();
    expect(a.hit.map(e=>[e.tick,e.amount])).toEqual([[1013,28]]);
    expect(a.frames[1012].hp).toBe(189);
    expect(a.frames[1013].hp).toBe(161);
    checkImpact(a);
  });

  it('同一个锁地圈，再走一步出真边；走空不阻止真实下砸',()=>{
    const inside=replay(29),outside=replay(30);
    const lock={x:inside.lock!.targetX!,y:inside.lock!.targetY!};
    expect(inside.lock).toEqual(outside.lock);
    expect(inside.frames[1003]).toEqual(outside.frames[1003]);
    const pixels=slamWarningAxes(135);
    expect(pixels.x).toBe(143);
    expect(laneDistance(inside.frames[1013].foot,lock)).toBeLessThan(pixels.x);
    expect(laneDistance(outside.frames[1013].foot,lock)).toBeGreaterThan(pixels.x);
    expect(inside.frames[1012].inv).toBe(0);
    expect(outside.frames[1012].inv).toBe(0);
    expect(inside.hit.map(e=>[e.tick,e.amount])).toEqual([[1013,28]]);
    expect(outside.hit).toEqual([]);
    for(const r of [inside,outside])checkImpact(r);
  });

  it('有效空间和非本招保持原样：宽走不伤，正L不可挡，远根与借寿仍实际发生',()=>{
    const edge=replay(34),guard=replay(0,true);
    expect(edge.hit).toEqual([]);
    expect(edge.frames[1013].foot.y).toBeCloseTo(547.6717,4);
    expect(guard.hit.map(e=>[e.tick,e.amount])).toEqual([[1013,28]]);
    expect(guard.events.some(e=>e.type==='parry'&&e.moveId===move)).toBe(false);
    for(const a of [edge,guard]){
      const moves=a.events.filter(e=>e.type==='action'&&e.phase==='strike'&&e.actorId===boss);
      expect(moves).toContainEqual(expect.objectContaining({tick:93,moveId:'rootwarden-thorn'}));
      expect(moves.some(e=>e.moveId==='rootwarden-rite')).toBe(true);
    }
  });
});
