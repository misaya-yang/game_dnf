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

const first=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url));
const r5Sole=301,toe=[320,317,306,295]; // visibly measured original front boot centers, in source pixels
const eps=(x:number)=>Math.round(x*1e5)/1e5;
function watch(initial:ActorViewState,key:string){
 const object=(k='',f:string|number=0)=>{
  const obj={texture:{key:k},frame:{name:f,sourceIndex:0},
   setTexture(key:string,frame:string|number){this.texture.key=key;this.frame.name=frame;return proxy;},
   setFrame(frame:string|number){this.frame.name=frame;return proxy;}};
  const proxy=new Proxy(obj,{get:(o,k,r)=>Reflect.has(o,k)?Reflect.get(o,k,r):()=>proxy});
  return proxy;
 };
 const scene={game:{renderer:null},sys:{settings:{key}},registry:{get:()=>true},
  add:{sprite:(_x:number,_y:number,k:string,f:string|number)=>object(k,f),ellipse:()=>object()}} as unknown as Phaser.Scene;
 const view=new ActorView(scene,initial);
 return (a:ActorViewState)=>{
   view.sync(a,1/60);
   const g=actorGeometry(scene,a.uid)!;
   return {sheet:g.texture.split(':').at(-1)!,frame:g.frame,origin:[g.originX,g.originY],scale:g.scale,
      foot:[eps(g.footX),eps(g.footY)],hand:[g.hand.x,g.hand.y],tip:[g.tip.x,g.tip.y]};
 };
}
type Route='diagonal'|'straight-miss'|'air'|'keep-walking'|'wall';
function play(route:Route){
 const town=route==='wall';
 const h=town?Campaign.newGame('swordsman','standard',null):new Campaign(JSON.parse(first.toString()),null);
 if(!town){
  expect(createHash('sha256').update(first).digest('hex')).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
  expect([h.state.classId,h.state.difficulty,h.state.level,h.state.route,h.state.run?.room]).toEqual(['swordsman','standard',1,'dungeon','path']);
 }
 const w=(town?h.currentTown()!.width:h.currentRoom()!.width)||1280;
 const s=new CombatSystem({player:h.getLoadout(),enemies:town?[]:h.spawns(),width:w,
    spawn:town?h.state.townPosition:{x:176,y:445},difficulty:'standard',seed:h.state.runCounter+17});
 if(!town)s.restore(h.checkpoint()!);
 const p=s.player,k=new InputController(new EventTarget() as Window),view=watch(p,town?'Town':'Dungeon'),events:CombatEvent[]=[];
 const tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 const rows=[];
 try{for(let step=0;step<(town?445:100);step++){
  if(step===0){k.setKey('KeyD',true);if(!town)k.setKey('KeyW',true);}
  if(step===(town?402:18))k.setKey('KeyD',false);
  if(step===31&&!town)k.setKey('KeyW',false);
  if(step===29&&route==='air')tap('Space');
  if(step===(town?403:37)){
   if(route==='diagonal')k.setKey('KeyS',true);
   tap('KeyR');
   if(route==='diagonal')k.setKey('KeyS',false);
  }
  if(step===44&&route==='keep-walking')k.setKey('KeyD',true);
  s.update(1/60,k.sample());events.push(...s.drainEvents());
  const g=view(p),b=painted(sampleSword(p,0),SWORD_HEIGHT);
  rows.push({step,t:eps(s.snapshot.time),p:[p.x,p.y,p.z,p.hp,p.stamina,p.invulnerable].map(eps),phase:p.action?.phase,
    move:p.action?.id,age:eps(p.action?.elapsed??0),g,base:{sheet:b.key.split(':').at(-1)!,frame:b.frame,origin:b.origin},
    moved:eps(Math.hypot(p.x-p.previous.x,p.y-p.previous.y))});
 }}finally{k.dispose();s.dispose();}
 const moveRows=rows.filter(r=>r.move==='ashen_step');
 return {w,moveRows,rows,
  recovery:moveRows.filter(r=>r.phase==='recovery'),
  swings:events.filter(e=>e.actorId==='player'&&e.moveId==='ashen_step'),
  hits:events.filter(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId==='ashen_step')};
}
it('first-room real R from all three sweeps to a grounded catch, not another collision',()=>{
 for(const route of ['diagonal','straight-miss'] as const){
  const m=play(route),r=m.recovery,active=m.moveRows.filter(r=>r.phase==='active');
  expect(m.swings.filter(e=>e.phase==='volley').map(e=>e.data?.beat)).toEqual([1,2,3]);
  expect(active.map(x=>x.g.frame)).toContain(5);
  expect(m.moveRows.filter(r=>r.phase!=='recovery').every(r=>r.g.sheet===r.base.sheet&&r.g.frame===r.base.frame)).toBe(true);
  expect(m.moveRows.every(r=>r.g.foot[0]===r.p[0]&&r.g.foot[1]===r.p[1])).toBe(true);
  const haveFirst=r[0],lastReal=active.at(-1)!;
  expect(lastReal.g.sheet).toBe('skill_rush');expect(lastReal.g.frame).toBe(5);
  expect(haveFirst.base).toMatchObject({sheet:'skill_rush',frame:5});
  expect(haveFirst.g).toMatchObject({sheet:'recover',frame:1,origin:[272,448]});
  const phaseFrames=m.recovery.filter((row,i,all)=>i===0||row.g.frame!==all[i-1].g.frame).map(x=>x.g.frame);
  expect(phaseFrames).toEqual([1,0,1,2,3]);
  expect(haveFirst.p.slice(0,3)).toEqual(route==='diagonal'?[423.79073,443.29172,0]:[506.79073,359.29172,0]);
  const toeAtEnd=lastReal.g.foot[0]+(r5Sole-lastReal.g.origin[0])*lastReal.g.scale;
  const supported=r.filter(q=>q.g.frame<3);
  expect(supported.every(q=>q.g.sheet==='recover'&&q.moved<=1.1)).toBe(true);
  for(const {g} of supported)expect(Math.abs(g.foot[0]+(toe[g.frame]-g.origin[0])*g.scale-toeAtEnd)).toBeLessThan(.2);
  expect(m.hits.map(e=>[e.amount,eps(e.time)])).toEqual(route==='diagonal'?[[16,.75],[16,.81667],[22,.91667]]:[]);
  expect(haveFirst.p.slice(3,6)).toEqual([220,93.06667,0]); // real fee/timer unchanged, no second invulnerability
 }
});
it('a real airborne R, continued walk and a town wall stop do not fake a planted brake',()=>{
 for(const route of ['air','keep-walking','wall'] as const){
  const m=play(route),r=m.recovery;
  expect(r.length).toBeGreaterThan(3);
  expect(r.every(x=>x.g.sheet===x.base.sheet&&x.g.frame===x.base.frame&&JSON.stringify(x.g.origin)===JSON.stringify(x.base.origin))).toBe(true);
  if(route==='air')expect(m.moveRows.some(row=>row.p[2]>10)).toBe(true);
  if(route==='keep-walking')expect(r[0].moved).toBeGreaterThan(1.1);
  if(route==='wall')expect(m.moveRows.every(row=>row.p[0]===m.w-38&&row.moved===0)).toBe(true);
 }
});
