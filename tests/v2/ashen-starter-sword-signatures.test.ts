import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {drawLiveStarterWave,drawStarterSwordSignature,starterSwordSignatureLife} from '../../src/game/vfx/starterSwordSignatures';
import type {CombatEvent,ProjectileViewState} from '../../src/shared/types';

const real=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url),'utf8');
type Ink=Parameters<typeof drawStarterSwordSignature>[0];
class Pen{
  points:number[][]=[]; strokes=0; alpha:number[]=[];
  beginPath(){return this;} closePath(){return this;}
  moveTo(x:number,y:number){this.points.push([x,y]);return this;}
  lineTo(x:number,y:number){this.points.push([x,y]);return this;}
  lineStyle(_w:number,_c:number,a:number){this.alpha.push(a);return this;}
  fillStyle(_c:number,a:number){this.alpha.push(a);return this;}
  fillPath(){this.strokes++;return this;} strokePath(){this.strokes++;return this;}
  ink(){return this as unknown as Ink;}
}
function fromTown(key:string,lane=false,facing:'KeyA'|'KeyD'='KeyD'){
 const c=new Campaign(JSON.parse(real),null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:[],width:c.currentTown().width,
    spawn:c.state.townPosition,difficulty:'standard',seed:c.state.runCounter+17});
 const k=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
 let shot:ProjectileViewState|undefined;
 try{
  k.setKey(facing,true);k.setKey(facing,false);
  if(lane)k.setKey('KeyW',true);
  k.setKey(key,true);k.setKey(key,false);
  if(lane)k.setKey('KeyW',false);
  for(let i=0;i<50;i++){
   sim.update(1/60,k.sample());events.push(...sim.drainEvents());
   if(!shot){const wave=sim.snapshot.projectiles.find(v=>v.kind==='wave'&&v.team==='player');if(wave)shot={...wave};}
  }
  return {events,shot};
 }finally{k.dispose();sim.dispose();}
}
const range=(p:Pen,axis:0|1)=>Math.max(...p.points.map(v=>v[axis]))-Math.min(...p.points.map(v=>v[axis]));

it('real no-enemy Town releases draw different silhouettes; expiry and fake hit/chase cannot supply a cue',()=>{
 const shapes=['KeyQ','KeyE','KeyR','KeyF'].map(key=>{
  const a=fromTown(key);
  expect(a.events.some(e=>e.type==='hit'||e.phase==='chase')).toBe(false);
  const e=a.events.find(e=>starterSwordSignatureLife(e)>0)!;
  const a1=new Pen(),g1=new Pen(),a2=new Pen(),g2=new Pen(),expired=new Pen(),prior=new Pen();
  drawStarterSwordSignature(a1.ink(),g1.ink(),e,.067,false);
  drawStarterSwordSignature(a2.ink(),g2.ink(),e,.067,true);
  expect(a1.strokes).toBeGreaterThan(4);
  expect(a1.points.flat().every(Number.isFinite)).toBe(true);
  expect(Math.max(...a2.alpha)).toBeLessThan(Math.max(...a1.alpha));
  drawStarterSwordSignature(expired.ink(),g1.ink(),e,starterSwordSignatureLife(e),false);
  drawStarterSwordSignature(prior.ink(),g1.ink(),e,-.1,true);
  expect([expired.strokes,prior.strokes]).toEqual([0,0]);
  expect(starterSwordSignatureLife({...e,type:'hit'})).toBe(0);
  expect(starterSwordSignatureLife({...e,phase:'start'})).toBe(0);
  return {w:range(a1,0),h:range(a1,1),e};
 });
 expect(shapes.map(f=>f.e.moveId)).toEqual(['cinder_slash','sky_break','ashen_step','reed_wave']);
 expect(shapes[0].w).toBeGreaterThan(130);expect(shapes[1].h).toBeGreaterThan(shapes[1].w*1.45);
 expect(shapes[2].w).toBeGreaterThan(shapes[2].h*2.4);expect(shapes[3].e.type).toBe('projectile');
});

it('F can use its actual manually aimed live wave without reanimating a disappeared wave, and Q can mirror from the real cast side',()=>{
 const f=fromTown('KeyF',true);
 const released=f.events.find(e=>starterSwordSignatureLife(e)>0)!;
 expect(released.data?.manualLane).toBe(true);
 expect(f.shot?.vy).toBeLessThan(0);
 const hit=new Pen(),gone=new Pen();
 drawLiveStarterWave(hit.ink(),f.shot!,true);
 drawLiveStarterWave(gone.ink(),{...f.shot!,life:0},true);
 expect(hit.strokes).toBeGreaterThan(2);expect(gone.strokes).toBe(0);
 const half=(direction:'KeyA'|'KeyD')=>{
  const e=fromTown('KeyQ',false,direction).events.find(e=>starterSwordSignatureLife(e)>0)!;
  const p=new Pen(),g=new Pen();drawStarterSwordSignature(p.ink(),g.ink(),e,.067,false);
  const x=p.points.map(v=>v[0]);return [(Math.min(...x)+Math.max(...x))/2-e.x!,e.dir] as const;
 };
 const a=half('KeyA'),b=half('KeyD');
 expect([a[1],b[1]]).toEqual([-1,1]);expect(a[0]+b[0]).toBeCloseTo(0,7);
});
