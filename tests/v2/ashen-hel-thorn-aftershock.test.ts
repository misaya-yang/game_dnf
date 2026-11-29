import {describe,it,expect,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {GROUND_DEPTH_SCALE,slamWarningAxes} from '../../src/game/combat/groundGeometry';
import type {ZoneViewState} from '../../src/shared/types';
import earned from './fixtures/first-rootcourt-chief-thorn.raw.json';

vi.mock('phaser',()=>({default:{}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));

const art=(z:ZoneViewState)=>{
 const calls:number[][]=[];
 const g={lineStyle(){return this;},fillStyle(){return this;},fillEllipse(){return this;},strokeEllipse(x:number,y:number,w:number,h:number){calls.push([x,y,w,h]);return this;}};
 const v=Object.assign(Object.create(CombatEffects.prototype),{warning:g}) as {warningZone(w:ZoneViewState):void};
 v.warningZone(z);return calls;
};
function run(presses:number){
 // Unmodified normal standard chief entry from original native combat save.
 const c=new Campaign(structuredClone(earned) as unknown as ConstructorParameters<typeof Campaign>[0],null);
 const width=c.currentRoom()!.width||1280,sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width,difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 sim.restore(c.checkpoint()!);
 const inpt=new InputController(new EventTarget() as Window),a:Array<{phase:string;t:number;distance:number;d:number;dx:number;axes:number[][];red:boolean}>=[];
 let previous='',firstSkipped=false;
 try{
  for(let i=0;i<205;i++){
   const k= i<7||i>=18&&i<42?'KeyD':i>=94&&i<94+presses?'KeyA':'';
   if(k!==previous){if(previous)inpt.setKey(previous,false);if(k)inpt.setKey(k,true);previous=k;}
   sim.update(1/60,inpt.sample());
   const z=sim.snapshot.zones.find(v=>v.kind==='ritual-circle'&&v.owner==='chief/chief');
   for(const e of sim.drainEvents()){
    if(e.type==='action'&&e.phase==='strike'&&e.moveId==='rootwarden-thorn')
     firstSkipped=Math.abs(sim.player.x-e.targetX!)>slamWarningAxes(85).x;
    if(e.type!=='zone'||e.kind!=='ritual-circle'||e.moveId!=='rootwarden-thorn'||e.phase!=='pulse'||!z)continue;
    a.push({phase:String(e.data?.beat),t:sim.snapshot.time,distance:Math.hypot(sim.player.x-z.x,(sim.player.y-z.y)*GROUND_DEPTH_SCALE),
      d:e.data?.beat===1?sim.player.maxHp-sim.player.hp:sim.player.maxHp-sim.player.hp-(a[0]?.d??0),dx:sim.player.x-z.x,axes:art(z),red:!z.safe});
   }
  }
  return {a,firstSkipped};
 }finally{inpt.dispose();sim.dispose();}
}
describe('首章赫尔远根叩地两次真实余震',()=>{
 it('先避开主砸、返回原红边之外仍确实两次受伤；新红边和真接触一致',()=>{
  const {a,firstSkipped}=run(6);expect(firstSkipped).toBe(true);
  expect(a.map(b=>[b.phase,b.d,b.red])).toEqual([['1',12,true],['2',12,true]]);
  const axes=slamWarningAxes(76);
  for(const r of a){
   expect(r.distance).toBeGreaterThan(77.5);expect(r.distance).toBeLessThanOrEqual(axes.x);
   expect(r.axes).toHaveLength(1);expect(r.axes[0].slice(2)).toEqual([2*axes.x,2*axes.y]);
  }
  expect(a[1].t-a[0].t).toBeCloseTo(.7333333,6);
 });
 it('同档停在真实边界之外，两拍不伤；钟圣的原圆仍不套余震公式',()=>{
  const out=run(4);expect(out.firstSkipped).toBe(true);expect(out.a.map(b=>b.d)).toEqual([0,0]);
  expect(out.a.every(b=>b.distance>84)).toBe(true);
  const conventional={x:380,y:430,radius:149,depth:78,kind:'ritual-circle',active:true,duration:.24,delay:0,team:'enemy'} as ZoneViewState;
  expect(art(conventional)).toEqual([[380,430,298,156]]);
 });
});
