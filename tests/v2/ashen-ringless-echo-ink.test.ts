import {readFileSync} from 'node:fs';
import type Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {ringlessEchoInk,ringlessEchoArc} from '../../src/game/vfx/ringlessEchoInk';
import type {CombatSnapshot} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>undefined}));
const raw=readFileSync(new URL('./fixtures/earned-native-sword-final-chief.raw.json',import.meta.url),'utf8');
function route(dodge:boolean,effects:boolean){
 const c=new Campaign(JSON.parse(raw),null);
 expect(c.currentDungeon()?.id).toBe('hollowthrone');expect(c.currentRoom()?.key).toBe('chief');
 expect(c.state.level).toBe(17);expect(c.state.difficulty).toBe('standard');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
  spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 sim.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),frames=[];
 const pens:Array<Array<[string,...unknown[]]>>=[];
 const pen=(record=false)=>{const log:Array<[string,...unknown[]]>=[];if(record)pens.push(log);
  const proxy=new Proxy({},{get:(_target,name)=>name==='clear'?()=>{log.length=0;return proxy;}: (...args:unknown[])=>{if(record)log.push([String(name),...args]);return proxy;}});
  return proxy;
 };
 const scene={add:{graphics:()=>pen(true),particles:()=>pen(),image:()=>pen()},registry:{set(){}},
  sys:{updateList:{remove(){}},game:{renderer:{type:1}}},cameras:{main:{worldView:{left:0,right:1280,top:0,bottom:720},shake(){}}}} as unknown as Phaser.Scene;
 const fx=new CombatEffects(scene,{effects,reducedFlash:true,reducedShake:true,muted:true});
 try{
  k.setKey('KeyD',true);
  for(let t=0;t<545;t++){
   if(t===(dodge?148:145))k.setKey('KeyD',false);
   if(dodge)for(const [at,key,on] of [[235,'KeyW',true],[260,'KeyW',false],[292,'KeyS',true],
      [331,'KeyS',false],[365,'KeyW',true],[420,'KeyW',false]] as const)if(t===at)k.setKey(key,on);
   sim.update(1/60,k.sample());const f=sim.snapshot,e=sim.drainEvents();
   fx.consume(e);fx.sync(f,1/60);
   const w=pens[3],cues=ringlessEchoInk(f),strokes=w.filter(q=>q[0]==='lineStyle').map(v=>v[2]);
   frames.push({t,e:e.filter(e=>e.moveId==='ringless-rite'),cues:structuredClone(cues),strokes,
    snapshot:t===370?structuredClone(f):undefined,ellipses:w.filter(q=>q[0]==='strokeEllipse')});
  }
 }finally{fx.destroy();k.dispose();sim.dispose();}
 return frames;
}
it('真王门近重叠：低/全都只亮即将落下的一圈，后圈真边虚画，旧圈到时熄；不改实际命中',()=>{
 for(const fx of [false,true]){
  const a=route(false,fx);
  const overlapping=a[370];expect(overlapping.cues.map(v=>v.role)).toEqual(['forecast','next']);
  const [later,next]=overlapping.cues;
  expect(Math.abs(later.zone.x-next.zone.x)).toBeLessThan(2);expect(later.zone.id).not.toBe(next.zone.id);
  expect(next.coincident).toBe(1);
  expect(overlapping.strokes).toContain(0xbe929e);expect(overlapping.strokes).toContain(0xf4a590);
  expect(overlapping.ellipses).toEqual(expect.arrayContaining([['strokeEllipse',next.zone.x,next.zone.y,180,98]]));
  const points=ringlessEchoArc(later.zone,0,.25,6);
  expect(points.every(p=>Math.abs(Math.hypot((p.x-later.zone.x)/90,(p.y-later.zone.y)/49)-1)<1e-10)).toBe(true);
  const pulses=a.filter(r=>r.e.some(e=>e.phase==='pulse'&&e.kind==='ritual-circle'));
  expect(pulses).toHaveLength(3);
  for(const r of pulses){
   const fire=r.e.find(e=>e.phase==='pulse'&&e.kind==='ritual-circle')!;
   expect(r.cues.find(v=>v.role==='impact')?.zone).toMatchObject({x:fire.x,y:fire.y,radius:90,depth:49});
   expect(r.strokes).toContain(0xe9baab);
   expect(r.e.find(e=>e.type==='hit'&&e.targetId==='player')?.amount).toBe(51);
  }
  expect(a[415].cues.every(v=>v.role!=='impact')).toBe(true);
 }
});
it('真纵深躲避保三次落点但伤害0；中断后的旧队列不继续显示，误挂其他首领不拦旧提示',()=>{
 const a=route(true,false),s=a[370].snapshot as CombatSnapshot;
 expect(a.filter(q=>q.e.some(e=>e.phase==='pulse'&&e.kind==='ritual-circle'))).toHaveLength(3);
 expect(a.every(q=>q.e.every(e=>e.type!=='hit'))).toBe(true);
 const boss=s.enemies.find(e=>e.definitionId==='ringless')!;
 expect(ringlessEchoInk({...s,enemies:[{...boss,action:null}]})).toEqual([]);
 expect(ringlessEchoInk({...s,enemies:[{...boss,definitionId:'frostking'}]})).toEqual([]);
 const [one,two,three]=s.zones.filter(z=>z.kind==='ritual-circle');
 const exact={...two,x:one.x,y:one.y};
 const same=ringlessEchoInk({...s,zones:[one,exact,three]});
 expect(same.map(x=>[x.zone.id,x.role,x.coincident])).toEqual([[one.id,'next',1]]);
});
