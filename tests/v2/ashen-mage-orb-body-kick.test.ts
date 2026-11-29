import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url));
type Plan={walk:number;depth:number;start:number;stop:number;end:number;jump?:number;sidestep?:true};
const planted:Plan={walk:0,depth:20,start:154,stop:210,end:410};
const risk:Plan={walk:42,depth:38,start:85,stop:141,end:270};
function play(o:Plan){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.currentRoom()?.key]).toEqual(['mage',1,'standard','path']);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  if(c.checkpoint())s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),keys=new Set<string>(),tape:{t:number;e:CombatEvent}[]=[],frames=[];
  const foot=()=>({x:s.player.x,y:s.player.y,z:s.player.z,inv:s.player.invulnerable,mp:s.player.mana,st:s.player.stamina,time:s.snapshot.time});
  try{
    for(let t=0;t<o.end&&!s.player.dead;t++){
      const held=new Set<string>();
      if(t<o.walk)held.add('KeyD');
      if(t<o.depth||o.sidestep&&t>=117&&t<124)held.add('KeyS');
      if(t>=o.start&&t<o.stop)held.add('KeyJ');
      for(const b of keys)if(!held.has(b)){i.setKey(b,false);keys.delete(b);}
      for(const b of held)if(!keys.has(b)){i.setKey(b,true);keys.add(b);}
      if(t===o.jump){i.setKey('Space',true);i.setKey('Space',false);}
      const pre=foot();s.update(1/60,i.sample());frames.push({pre,post:foot()});
      for(const e of s.drainEvents()){
        if(e.type==='kill'){
          const enemy=s.enemies.find(a=>a.uid===e.targetId);
          if(enemy)c.recordKill(enemy.uid,enemy.definitionId);
        }
        tape.push({t,e});
      }
    }
  }finally{i.dispose();s.dispose();}
  const of=(f:(e:CombatEvent)=>boolean)=>tape.filter(({e})=>f(e));
  const recoil=of(e=>e.phase==='orb-recoil');
  const start=of(e=>e.actorId==='player'&&e.phase==='start'&&e.moveId?.startsWith('mage_')===true).map(({t,e})=>[t,e.moveId]);
  const shot=of(e=>e.type==='projectile'&&e.actorId==='player'&&e.phase==='release');
  const hit=of(e=>e.type==='hit'&&e.actorId==='player').map(({t,e})=>[t,e.moveId,e.targetId,e.amount]);
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(({t})=>t>=o.start).map(({t,e})=>[t,e.moveId,e.amount]);
  return {recoil,start,shot,hit,hurt,frames,tape};
}
it('真小径站稳的第三拍在原位置释放雷核，身体后坐五步、命中停拍不偷偷推脚',()=>{
  const arm=play(planted);
  expect(arm.start).toEqual([[154,'mage_spark'],[170,'mage_twin'],[188,'mage_orb']]);
  expect(arm.shot.map(({t,e})=>[t,e.moveId])).toEqual([[159,'mage_spark'],[176,'mage_twin'],[176,'mage_twin'],[194,'mage_orb']]);
  expect(arm.recoil).toHaveLength(1);
  expect(arm.recoil[0].t).toBe(194);expect(arm.recoil[0].e).toMatchObject({x:176,amount:38,dir:1,moveId:'mage_orb'});
  expect(arm.hit).toEqual([[160,'mage_spark','path/mob0',19],[176,'mage_twin','path/mob0',11],
    [176,'mage_twin','path/mob0',11],[196,'mage_orb','path/mob0',28]]);
  const trace=arm.frames.slice(194,202).map(r=>Number(r.post.x.toFixed(6)));
  expect(trace).toEqual([176,161.160819,149.976608,149.976608,149.976608,142.447368,138.573099,138]);
  for(const x of arm.frames.slice(194,202))expect(x.post).toMatchObject({z:0,inv:0,mp:100,st:110});
  expect(arm.hurt).toEqual([[345,'thornhound-0',18]]);
});
it('后坐不是必压：本侧后退反而挨灰骨，在同一三连中实际走纵深会压住原线且免该伤',()=>{
  const brace=play(risk),walk=play({...risk,sidestep:true});
  expect(brace.frames.slice(0,117)).toEqual(walk.frames.slice(0,117));
  expect(brace.frames[117].pre).toEqual(walk.frames[117].pre);
  expect(brace.recoil).toHaveLength(1);expect(walk.recoil).toEqual([]);
  expect(brace.shot.find(x=>x.e.moveId==='mage_orb')!.t).toBe(123);
  expect(walk.shot.find(x=>x.e.moveId==='mage_orb')!.t).toBe(123);
  expect(brace.hit).toContainEqual([126,'mage_orb','path/mob0',28]);
  expect(walk.hit).toContainEqual([128,'mage_orb','path/mob0',28]);
  expect(brace.hurt).toEqual([[255,'ashbone-0',14]]);
  expect(walk.hurt).toEqual([]);
});
it('停在第二段、没有贴近出手对象、真的空中第三段都不借用地面后坐',()=>{
  const stop=play({...planted,stop:182}),air=play({...planted,jump:149,end:240});
  const airShot=air.shot.find(x=>x.e.moveId==='mage_orb')!;
  expect(stop.shot.map(x=>x.e.moveId)).toEqual(['mage_spark','mage_twin','mage_twin']);
  expect(airShot.t).toBe(190);expect(air.frames[190].post.z).toBeGreaterThan(60);
  const free=play({walk:110,depth:0,start:110,stop:166,end:295});
  expect(free.shot.some(x=>x.e.moveId==='mage_orb')).toBe(true);expect(free.hit).toEqual([]);
  expect([stop.recoil,air.recoil,free.recoil]).toEqual([[],[],[]]);
});
