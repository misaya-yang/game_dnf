import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url));
type Plan={walk:number;row:number;cast:number;end:number;dir:'KeyA'|'KeyW';hold:number;omit?:true};
const charge:Plan={walk:98,row:-18,cast:173,end:430,dir:'KeyA',hold:5};
const risk:Plan={walk:112,row:0,cast:250,end:427,dir:'KeyA',hold:5};
function play(o:Plan){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.currentRoom()?.key,c.currentBook().equipped[3]]).toEqual(['mage',1,'standard','path','rime_step']);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:c.state.difficulty,
    width:c.currentRoom()!.width||1280,seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  if(c.checkpoint())s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),keys=new Set<string>(),tape:{t:number;e:CombatEvent}[]=[],frames=[];
  const snap=()=>({x:s.player.x,y:s.player.y,z:s.player.z,mp:s.player.mana,cd:s.player.cooldowns.rime_step||0,inv:s.player.invulnerable,
    enemies:s.enemies.map(e=>({x:e.x,y:e.y,z:e.z,hp:e.hp,uid:e.uid,hull:body(e),frost:e.statuses.skillFrost||0,
      action:e.action&&{...e.action},stagger:e.stagger}))});
  try{
    for(let t=0;t<o.end&&!s.player.dead;t++){
      const held=new Set<string>();
      if(t<o.walk)held.add('KeyD');if(t<Math.abs(o.row))held.add(o.row>0?'KeyS':'KeyW');
      if(t>=o.cast&&t<o.cast+o.hold)held.add(o.dir);
      for(const b of keys)if(!held.has(b)){i.setKey(b,false);keys.delete(b);}
      for(const b of held)if(!keys.has(b)){i.setKey(b,true);keys.add(b);}
      if(t===o.cast){
        i.setKey(o.dir,true);
        if(!o.omit){i.setKey('KeyF',true);i.setKey('KeyF',false);}
        if(!keys.has(o.dir))i.setKey(o.dir,false);
      }
      const pre=snap();s.update(1/60,i.sample());frames.push({pre,post:snap()});
      for(const e of s.drainEvents()){
        if(e.type==='kill'){
          const enemy=s.enemies.find(x=>x.uid===e.targetId);
          if(enemy)c.recordKill(enemy.uid,enemy.definitionId);
        }
        tape.push({t,e});
      }
    }
  }finally{i.dispose();s.dispose();}
  const of=(f:(e:CombatEvent)=>boolean)=>tape.filter(({e})=>f(e));
  const cross=of(e=>e.phase==='mirror-cross'&&e.moveId==='rime_step');
  const blink=of(e=>e.phase==='blink'&&e.moveId==='rime_step');
  const hit=of(e=>e.type==='hit'&&e.moveId==='rime_step'&&e.actorId==='player').map(({t,e})=>[t,e.targetId,e.amount]);
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(({t})=>t>=o.cast).map(({t,e})=>[t,e.moveId,e.amount]);
  return {cross,blink,hit,hurt,tape,frames};
}
it('真一章：实际迈向同一闪身轴，单次冰击落在正在冲的犬身体而非落脚灰骨',()=>{
  const a=play(charge),walk=play({...charge,omit:true}),tap=play({...charge,hold:1});
  expect(a.frames.slice(0,173)).toEqual(tap.frames.slice(0,173));expect(a.frames[173].pre).toEqual(tap.frames[173].pre);
  expect(walk.frames[173].post.mp-a.frames[173].post.mp).toBeCloseTo(14,8);
  expect(a.frames[173].post.cd).toBeCloseTo(6,8);
  expect(a.blink).toHaveLength(1);expect(a.blink[0].t).toBe(176);
  const blink=a.blink[0].e;
  expect(blink.x!-blink.targetX!).toBeCloseTo(200,8);
  expect(blink.y).toBe(blink.targetY);
  expect(a.frames[176].post.inv).toBeCloseTo(.22,8);
  expect(a.cross).toHaveLength(1);
  const cut=a.cross[0];expect(cut.t).toBe(176);
  expect(cut.e).toMatchObject({actorId:'player',targetId:'path/mob1',kind:'frost-step',y:blink.y,z:23});
  const before=a.frames[176].pre.enemies[1],after=a.frames[176].post.enemies[1];
  expect(before.action).toMatchObject({id:'thornhound-0',phase:'active',kind:'charge'});
  expect(cut.e.x).toBeCloseTo(before.x+before.hull.x,7);
  expect(after).toMatchObject({action:null,hp:48,frost:1});
  expect(after.stagger).toBeCloseTo(before.action!.duration-before.action!.elapsed,7);
  expect(a.hit).toEqual([[176,'path/mob1',30]]);expect(a.hurt).toEqual([[346,'thornhound-0',18]]);
  expect(tap.cross).toEqual([]);expect(tap.hit).toEqual([[176,'path/mob0',30]]);
  expect(tap.hurt).toEqual([[250,'ashbone-0',14],[329,'thornhound-0',18]]);
});
it('错截灰骨就失去对落点犬的冰击、会挨真伤，改方向不会假造途中冰击',()=>{
  const bad=play(risk),oldChoice=play({...risk,hold:0}),side=play({...charge,dir:'KeyW'});
  expect(bad.frames.slice(0,250)).toEqual(oldChoice.frames.slice(0,250));
  expect(bad.cross[0].e.targetId).toBe('path/mob0');
  expect(bad.hit).toEqual([[253,'path/mob0',30]]);expect(bad.hurt).toEqual([[416,'ashbone-0',14]]);
  expect(oldChoice.cross).toEqual([]);expect(oldChoice.hit).toContainEqual([253,'path/mob1',30]);
  expect(side.cross).toEqual([]);expect(side.blink).toHaveLength(1);
});
