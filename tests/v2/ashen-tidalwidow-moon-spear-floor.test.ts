import {describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {shotEntry} from '../../src/game/combat/collision';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent,CombatSnapshot,Vec3,VisualSettings} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));

type Point=Pick<Vec3,'x'|'y'>;
type Edge=readonly [tick:number,key:string,down:boolean];
const dt=1/60,move='tidalwidow-1',owner='chief/chief';
const raw=readFileSync(new URL('./fixtures/earned-mage-tidalwell-chief.raw.json',import.meta.url),'utf8');
function draw(settings:VisualSettings,frame:CombatSnapshot){
 // Record the real top-pass graphics commands, not another projected diagram.
 const polygons:Point[][]=[];let current:Point[]=[];
 const g=new Proxy({},{get:(_,method)=>(...args:number[])=>{
  if(method==='beginPath')current=[];
  if(method==='moveTo'||method==='lineTo')current.push({x:args[0],y:args[1]});
  if(method==='fillPath')polygons.push(current.slice());
  return g;
 }});
 const bare={clear(){}};const f=Object.assign(Object.create(CombatEffects.prototype),{
  settings,warning:g,ground:bare,ink:bare,trail:bare,fields:new Map(),shots:new Map(),stamps:[],arcs:[],trapBursts:[],dashContacts:[],emit:{preUpdate(){}}
 });
 f.sync(frame,dt);
 return polygons;
}
function contains(p:Point,poly:Point[]){
 const sides=poly.map((a,i)=>{const b=poly[(i+1)%poly.length];return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);});
 return sides.every(v=>v>=-1e-8)||sides.every(v=>v<=1e-8);
}
const held=(key:string,t:number,duration:number):Edge[]=>[[t,'Key'+key,true],[t+duration,'Key'+key,false]];
function play(tape:Edge[]=[]){
 const c=new Campaign(JSON.parse(raw),null);
 expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.dungeon,c.state.run?.room,c.state.runCounter+17])
  .toEqual(['mage','standard',10,'tidalwell','chief',22]);
 // Legal accessibility setting only. The original entry combat is untouched.
 c.setSettings({effects:false,reducedFlash:true});
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width!,difficulty:c.state.difficulty,
  seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);
 expect(s.enemies.map(e=>[e.definitionId,e.hp])).toEqual([['tidalwidow',2750]]);
 const input=new InputController(new EventTarget() as Window),events:Array<CombatEvent&{tick:number}>=[],feet=new Map<number,Vec3>();
 let marked:CombatSnapshot|undefined, fired:CombatSnapshot|undefined;
 try{
  for(let t=0;t<189;t++){
   for(const [n,key,on] of tape)if(n===t)input.setKey(key,on);
   s.update(dt,input.sample());const frame=s.snapshot,now=s.drainEvents().map(e=>({...e,tick:t}));
   events.push(...now);feet.set(t,{x:frame.player.x,y:frame.player.y,z:frame.player.z});
   if(!marked&&frame.zones.some(z=>z.kind==='tell-bolt'&&z.owner===owner))marked=structuredClone(frame);
   if(!fired&&now.some(e=>e.moveId===move&&e.phase==='release'&&e.type==='projectile'))fired=structuredClone(frame);
  }
 }finally{input.dispose();s.dispose();}
 const f=marked!,settings=c.state.settings,tells=f.zones.filter(z=>z.kind==='tell-bolt'&&z.owner===owner);
 return {frame:f,tells,fired:fired!,feet,hits:events.filter(e=>e.type==='hit'&&e.targetId==='player'),
  release:events.filter(e=>e.phase==='release'&&e.type==='projectile'&&e.moveId===move),
  windup:events.find(e=>e.moveId===move&&e.phase==='windup')!,polygons:draw(settings,f),
  old:draw(settings,{...f,zones:f.zones.map(z=>({...z,boltFootprint:undefined}))})};
}
const expected=(r:ReturnType<typeof play>,t:number)=>expect(r.hits).toMatchObject([{moveId:move,tick:t,amount:26}]);
describe('倒月潮井 · 逆流月枪的危险区是落到站姿高度后的真实扫掠，不是从枪口画到墙的细线',()=>{
 it('同一正式入场，横压的旧安全假象、枪口附近的旧红区假象，以及外翼侧步都有对照',()=>{
  expect(createHash('sha256').update(raw).digest('hex')).toBe('2440d0d3da4c37a1cdacb7195eaef6b223aac72ba3c33c7b1f041fe7b540da31');
  const side=play(held('W',35,6)),sideOut=play(held('W',35,7)),front=play(held('D',35,44)),under=play(held('D',35,45)),
   wing=play([...held('D',35,31),...held('W',68,24)]),wingOut=play([...held('D',35,31),...held('W',68,23)]);
  const arms=[side,sideOut,front,under,wing,wingOut];
  for(const r of arms){
   expect(r.windup).toMatchObject({tick:17,targetX:176,targetY:445});
   expect(r.release.map(v=>v.tick)).toEqual([82,82,82,82,82]);
   expect(r.tells).toEqual(side.tells);expect(r.polygons).toEqual(side.polygons);
   expect(r.tells).toHaveLength(5);expect(r.fired.projectiles.filter(s=>s.owner===owner)).toHaveLength(5);
  }
  expected(side,175);expected(front,155);expected(wing,155);
  for(const r of [sideOut,under,wingOut])expect(r.hits).toEqual([]);
  const isInside=(r:typeof side,t:number,old=false)=>(old?r.old:r.polygons).some(poly=>contains(r.feet.get(t)!,poly));
  expect(isInside(side,175,true)).toBe(false);expect(isInside(side,175)).toBe(true);
  expect(isInside(front,155,true)).toBe(true);expect(isInside(front,155)).toBe(true);
  expect(isInside(under,155,true)).toBe(true);expect(isInside(under,155)).toBe(false);
  expect(isInside(wing,155,true)).toBe(false);expect(isInside(wing,155)).toBe(true);
  expect(isInside(sideOut,175)).toBe(false);expect(isInside(wingOut,155)).toBe(false);
 });
 it('关友方特效仍画出与本波五条真实 3D 扫掠逐点同判据的三段脚带，外两翼只在空中越界',()=>{
  const r=play(),f=r.fired,release=r.release[0],shots=f.projectiles.filter(v=>v.owner===owner);
  expect(r.old).toHaveLength(5);expect(r.polygons).toHaveLength(3);
  expect(Math.max(...r.polygons.flatMap(p=>p.map(v=>v.x)))).toBeCloseTo(372.410552525,6);
  // Independent collision oracle: reconstruct each complete straight flight
  // from the *released* socket/first live sample, not the warning's metadata.
  const flights=shots.map(b=>{
   const vz=(b.z-release.z!)/dt,wall=(18-release.x!)/b.vx;
   const seconds=Math.min(b.duration,(Math.floor(wall/dt)+1)*dt);
   return {r:b.radius,a:{x:release.x!,y:release.y!,z:release.z!},b:{x:release.x!+b.vx*seconds,y:release.y!+b.vy*seconds,z:release.z!+vz*seconds}};
  });
  let oldDiff=0,count=0;
  for(let x=38;x<=r.frame.width-38;x+=11)for(let y=332;y<=566;y+=4){
   const foot={...r.frame.player,x,y,z:0},truth=flights.some(s=>Number.isFinite(shotEntry(s.a,s.b,foot,s.r)));
   expect(r.polygons.some(poly=>contains(foot,poly))).toBe(truth);
   if(r.old.some(poly=>contains(foot,poly))!==truth)oldDiff++;
   count++;
  }
  expect(count).toBeGreaterThan(7000);expect(oldDiff).toBeGreaterThan(600);
 });
});
