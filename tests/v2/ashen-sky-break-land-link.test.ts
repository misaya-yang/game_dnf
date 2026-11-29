import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {painted} from '../../src/game/animation/frameModel';
import {sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Campaign} from '../../src/domain/Campaign';
import type {ActorViewState,CombatEvent} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{TintModes:{MULTIPLY:0,FILL:1}}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({bindSwordTrimRaster(){},swordTrimRasterStatus:()=>null}));
function watch(p:ActorViewState){
 const sprite=(key='',frame:string|number=0)=>{
  const raw={texture:{key},frame:{name:frame,sourceIndex:0},rotation:0,
   setTexture(k:string,f:string|number){this.texture.key=k;this.frame.name=f;return proxy;},
   setFrame(f:string|number){this.frame.name=f;return proxy;},
   setRotation(r:number){this.rotation=r;return proxy;}};
  const proxy=new Proxy(raw,{get:(o,k,r)=>Reflect.has(o,k)?Reflect.get(o,k,r):()=>proxy});
  return proxy;
 };
 const factory={game:{renderer:null},sys:{settings:{key:'Dungeon'}},registry:{get:()=>true},
  add:{sprite:(_x:number,_y:number,k:string,f:string|number)=>sprite(k,f),ellipse:()=>sprite()}};
 const scene=factory as unknown as Phaser.Scene,v=new ActorView(scene,p);
 return (a:ActorViewState,e:readonly CombatEvent[])=>{
  v.sync(a,1/60,undefined,0,undefined,e);
  const g=actorGeometry(scene,a.uid)!;
  return {key:g.texture.split(':').at(-1)+'/'+g.frame,foot:[g.footX,g.footY],rotation:v.sprite.rotation||0,
   origin:[g.originX,g.originY],scale:g.scale,hand:[g.hand.x,g.hand.y],tip:[g.tip.x,g.tip.y]};
 };
}
const raw=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url));
const rr=(x:number)=>Math.round(x*1e5)/1e5;
type Path='lift'|'ordinary'|'whiff';
type Timed=CombatEvent&{tick:number};
function play(path:Path,at:number,back=false){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.room]).toEqual(['swordsman',1,'standard','path']);
 const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
  difficulty:'standard',seed:c.state.runCounter+17});g.restore(c.checkpoint()!);
 const p=g.player,k=new InputController(new EventTarget() as Window),d=watch(p),events:Timed[]=[],rows=[];
 const tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 try{
  for(let i=0;i<134;i++){
   if(!i&&path==='lift'){k.setKey('KeyD',true);k.setKey('KeyW',true);}
   if(i===12)k.setKey('KeyW',false);if(i===34)k.setKey('KeyD',false);
   if(i===(path==='whiff'?0:38))tap(path==='ordinary'?'Space':'KeyE');
   if(i===at){if(back)k.setKey('KeyA',true);tap('KeyJ');if(back)k.setKey('KeyA',false);}
   g.update(1/60,k.sample());
   const e=g.drainEvents();events.push(...e.map(v=>({...v,tick:i})));
   const pose=sampleSword(p,0),b=painted(pose,SWORD_HEIGHT),a=p.action,dir=(a?.dir??p.dir)*b.facing;
   const loc=(q:readonly [number,number])=>[p.x+dir*(q[0]-b.origin[0])*b.scale,p.y-p.z+(q[1]-b.origin[1])*b.scale];
   rows.push({i,t:rr(g.snapshot.time),p:[p.x,p.y,p.z,p.vz,p.hp,p.stamina,p.invulnerable].map(rr),hold:rr(p.statuses.land??0),
    draw:d(p,e),old:{key:pose.sheet.id+'/'+pose.index,hand:loc(b.hand),tip:loc(b.tip)},id:a?.id,phase:a?.phase,age:rr(a?.elapsed??0),
    foes:g.enemies.map(y=>[y.uid,y.x,y.y,y.z,y.hp])});
  }
 }finally{k.dispose();g.dispose();}
 return {rows,events,land:events.find(e=>e.type==='land'&&e.actorId==='player'),
  chase:events.filter(e=>e.moveId==='sky_break'&&e.phase==='chase'),
  hit:events.filter(e=>e.actorId==='player'&&e.type==='hit')};
}
it('real standard path E land and J can share a fixed tick without skipping or delaying the weight of the landing',()=>{
 const n=play('lift',-1),x=play('lift',91);
 expect(n.land).toMatchObject({tick:91,z:0});
 expect(x.chase.map(e=>[e.targetId,rr(e.time)])).toEqual([['path/mob0',.8]]);
 const start=x.events.find(e=>e.phase==='start'&&e.moveId==='ground_1')!;
 expect([start.tick,rr(start.time),x.land!.tick,rr(x.land!.time)]).toEqual([91,1.5,91,1.5]);
 expect(x.land!.id).toBeLessThan(start.id);
 expect(x.rows[91].p.slice(0,3)).toEqual([355.15176,424.43875,0]);
 expect(x.rows.slice(90,95).map(r=>r.draw.key)).toEqual(['jump/1','jump/3','jump/3','attack_01/1','attack_01/1']);
 expect(x.rows.slice(91,93).map(r=>r.old.key)).toEqual(['attack_01/0','attack_01/0']);
 expect(x.rows[91].draw).toEqual(n.rows[91].draw); // actually the same full-body landing footprint/hand
 expect(x.rows.slice(91,94).every(r=>r.draw.rotation===0&&rr(r.draw.foot[1])===r.p[1]&&rr(r.draw.foot[0])===r.p[0])).toBe(true);
 const active=x.rows.filter(r=>r.id==='ground_1'&&r.phase==='active');
 expect(active.length).toBeGreaterThan(2);
 for(const r of active){
  expect(r.draw.key).toBe(r.old.key);expect(r.draw.hand).toEqual(r.old.hand);expect(r.draw.tip).toEqual(r.old.tip);
 }
 expect(x.hit.map(e=>[e.moveId,e.targetId,e.amount,rr(e.time)])).toEqual([
  ['sky_break','path/mob0',40,.8],['ground_1','path/mob0',23,1.55]
 ]);
});
it('ordinary jump, whiff, opposite and late ground inputs or an earlier airborne J cannot borrow the paid landing link',()=>{
 const late=play('lift',95),air=play('lift',90),back=play('lift',91,true),empty=play('whiff',30);
 const when=play('ordinary',-1).land!.tick;
 const space=play('ordinary',when);
 const follow=play('lift',92),edge=play('lift',94);
 expect([follow.rows[92].draw.key,follow.rows[93].draw.key,edge.rows[94].draw.key,edge.rows[95].draw.key])
  .toEqual(['jump/3','jump/3','jump/3','attack_01/0']);
 expect(air.hit.find(e=>e.moveId==='air_1')).toMatchObject({amount:26,tick:94});
 expect(back.rows[91].id).toBe('sword_pivot');
 expect(air.rows[91].id).toBe('air_1');
 for(const [arm,t] of [[late,95],[air,90],[back,91],[empty,30],[space,when]] as const){
  expect(arm.rows[t].draw.key).toBe(arm.rows[t].old.key);
  expect(arm.rows[t+1].draw.key).toBe(arm.rows[t+1].old.key);
 }
 expect(space.chase).toEqual([]);expect(empty.land).toBeUndefined();
});
