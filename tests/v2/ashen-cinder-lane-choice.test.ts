import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {shotVelocity} from '../../src/game/combat/Effects';
import type {CombatEvent} from '../../src/shared/types';

const path='first-mage-path-explicit-aim.raw.json',kiln='first-mage-kiln-frost-mark.raw.json';
const fixtures={
  [path]:'ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364',
  [kiln]:'b853f7325a980426b0673b538dbaaba28fa79b32d9f1886ec45762b562274c41'
};
type Route={file:keyof typeof fixtures;walk:number;row:number;at:number;end:number;side:1|-1};
function play(route:Route,manual:boolean,x:0|1|-1=0){
  const {file,walk,row,at,end,side}=route,raw=readFileSync(new URL('./fixtures/'+file,import.meta.url));
  expect(createHash('sha256').update(raw).digest('hex')).toBe(fixtures[file]);
  const c=new Campaign(JSON.parse(raw.toString()),null);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:'standard',seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),events:{t:number;e:CombatEvent}[]=[],frames=[];
  const key=side>0?'KeyS':'KeyW',routeKey=row>0?'KeyS':'KeyW',turn=x>0?'KeyD':'KeyA';
  const rounded=(n:number)=>Math.round(n*1e6)/1e6;
  const physical=()=>[s.player.x,s.player.y,s.player.z,s.player.hp,s.player.mana,s.player.stamina,s.player.invulnerable,
    ...s.enemies.flatMap(e=>[e.x,e.y,e.z,e.hp])].map(rounded);
  const shots:{time:number;origin:number[];physical:number[];velocity:number[];range:number;radius:number;target:string|null}[]=[];
  // Observe the real projectile only; run the original shoot method unchanged.
  type Observe={fx:{shoot:(s:Parameters<typeof shotVelocity>[0])=>void}};
  const fx=(s as unknown as Observe).fx,shoot=fx.shoot.bind(fx);
  fx.shoot=spec=>{
    if(spec.hit.move==='cinder_bolt')shots.push({
      time:s.snapshot.time,origin:[spec.origin.x,spec.origin.y,spec.origin.z],physical:physical(),
      velocity:Object.values(shotVelocity(spec)),range:spec.range,radius:spec.radius,target:spec.target?.uid??null
    });
    shoot(spec);
  };
  const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
  try{
    if(walk)i.setKey('KeyD',true);if(row)i.setKey(routeKey,true);
    for(let t=0;t<end;t++){
      if(t===walk&&walk)i.setKey('KeyD',false);if(t===Math.abs(row)&&row)i.setKey(routeKey,false);
      if(t===at){
        if(x)i.setKey(turn,true);
        // Both arms move by the exact same sampled tap. Only the stored skill
        // chord differs: press the depth key before vs just after Q.
        if(manual)i.setKey(key,true);tap('KeyQ');if(!manual)i.setKey(key,true);
        i.setKey(key,false);if(x)i.setKey(turn,false);
      }
      const p=s.player,mp=p.mana;s.update(1/60,i.sample());
      frames.push({physical:physical(),net:Math.round(p.mana-mp),cd:p.cooldowns.cinder_bolt||0});
      events.push(...s.drainEvents().map(e=>({t,e})));
    }
  }finally{i.dispose();s.dispose();}
  const select=(fun:(e:CombatEvent)=>boolean)=>events.filter(({e})=>fun(e)).map(({t,e})=>[t,e.moveId,e.targetId,e.amount]);
  const direct=select(e=>e.type==='hit'&&e.moveId==='cinder_bolt'&&!e.data?.secondary);
  const claims=select(e=>e.type==='hit'&&e.moveId==='cinder_bolt'&&!!e.data?.secondary);
  const hurt=select(e=>e.type==='hit'&&e.targetId==='player');
  const releases=events.filter(({e})=>e.type==='projectile'&&e.moveId==='cinder_bolt'&&e.phase==='release');
  return{direct,hurt,shots,claims,events,frames,releases};
}
function sameCast(a:ReturnType<typeof play>,b:ReturnType<typeof play>,t:number){
  expect(a.shots).toHaveLength(1);expect(b.shots).toHaveLength(1);
  expect(a.shots[0].origin).toEqual(b.shots[0].origin);expect(a.shots[0].time).toEqual(b.shots[0].time);
  expect(a.shots[0].physical).toEqual(b.shots[0].physical);
  expect(a.frames.slice(0,t+1)).toEqual(b.frames.slice(0,t+1));
  expect(a.frames[t]).toMatchObject({net:-10,cd:2.7});expect(b.frames[t]).toMatchObject({net:-10,cd:2.7});
  expect(a.releases).toHaveLength(1);expect(b.releases).toHaveLength(1);
  expect(b.shots[0]).toMatchObject({range:a.shots[0].range,radius:a.shots[0].radius,target:null});
  expect(b.shots[0].velocity[0]).toBe(a.shots[0].velocity[0]);
  expect(b.frames[t].physical[6]).toBe(0);
}
it('向下斜射可以不被近处引偏，打中小径另一纵深的真荆犬；箭序不同、脚和施法同拍',()=>{
  const o:Route={file:path,walk:48,row:-30,at:78,end:235,side:1 as const};
  const near=play(o,false),across=play(o,true);
  sameCast(near,across,78);
  expect(near.direct).toEqual([]);expect(near.hurt).toEqual([[230,'thornhound-0','player',18]]);
  expect(across.direct).toEqual([[102,'cinder_bolt','path/mob1',38]]);expect(across.hurt).toEqual([]);
  expect(across.claims).toHaveLength(4);
  const shot=across.shots[0],receipt=across.releases[0].e;
  expect(shot.velocity[1]).toBeCloseTo(.28*665,8);
  expect((receipt.targetY!-shot.origin[1])/(receipt.targetX!-shot.origin[0])).toBeCloseTo(.28,7);
});
it('真荆犬扑向近线时反而要借近敌，硬斜射会空；带横向方向仍为原朝向瞄准',()=>{
  const o:Route={file:path,walk:84,row:-14,at:141,end:219,side:-1 as const};
  const near=play(o,false),miss=play(o,true),normalTurn=play(o,false,1),angledTurn=play(o,true,1);
  sameCast(near,miss,141);
  expect(near.direct).toEqual([[153,'cinder_bolt','path/mob1',38]]);expect(near.hurt).toEqual([]);
  expect(miss.direct).toEqual([]);expect(miss.claims).toEqual([]);
  expect(miss.hurt).toEqual([[162,'thornhound-0','player',18]]);
  expect(miss.shots[0].velocity[1]).toBeCloseTo(-.28*665,8);
  expect(angledTurn).toEqual(normalTurn);
});
it('炭窑同一次施放可选弓手或纵深亡卒，不二次命中、不改法力和冷却',()=>{
  const o:Route={file:kiln,walk:102,row:0,at:102,end:242,side:1 as const};
  const archer=play(o,false),ground=play(o,true);
  sameCast(archer,ground,102);
  expect(archer.direct).toEqual([[111,'cinder_bolt','kiln/mob1',43]]);
  expect(ground.direct).toEqual([[118,'cinder_bolt','kiln/mob2',38]]);
});
