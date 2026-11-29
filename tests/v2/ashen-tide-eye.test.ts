import {describe,it,expect,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatSnapshot,ZoneViewState} from '../../src/shared/types';
import earned from './fixtures/earned-mage-tidalwell-chief.raw.json';

vi.mock('phaser',()=>({default:{}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));

const step=1/60,rec=(s:CombatSnapshot|null)=>{
 const calls:Array<[string,...number[]]>=[];
 const graphics=new Proxy({},{get:(_,method)=>(...v:number[])=>{calls.push([String(method),...v]);return graphics;}});
 const f=Object.assign(Object.create(CombatEffects.prototype),{warning:graphics,latest:s}) as {warningZone(v:ZoneViewState):void};
 return (z:ZoneViewState)=>{calls.length=0;f.warningZone(z);return calls.filter(([k])=>k.startsWith('stroke'));};
};
function walk(x:number,y:number,escapeFirst=false){
 // Real standard third chapter entry, originally reached via the normal campaign.
 const c=new Campaign(structuredClone(earned) as unknown as ConstructorParameters<typeof Campaign>[0],null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width!,difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 sim.restore(c.checkpoint()!);
 const controls=new InputController(new EventTarget() as Window);let held=new Set<string>();
 let mark:ZoneViewState|undefined,first=0,second=0;
 const notes:Array<{t:number;shape:string[];d:number[];firstAlive:boolean}>=[];
 const hits:Array<{t:number;amount:number;foot:number[]}>=[];
 try {
  for(let i=0;i<620;i++){
   const p=sim.player,next=new Set<string>();
   if(mark){
    const tx=mark.x+(escapeFirst&&!first?145:x),ty=mark.y+y;
    if(Math.abs(tx-p.x)>3)next.add(p.x<tx?'KeyD':'KeyA');
    if(Math.abs(ty-p.y)>3)next.add(p.y<ty?'KeyS':'KeyW');
   }
   for(const k of held)if(!next.has(k))controls.setKey(k,false);for(const k of next)if(!held.has(k))controls.setKey(k,true);held=next;
   sim.update(step,controls.sample());const s=sim.snapshot,eye=s.zones.find(z=>z.tideCue==='eye');
   if(eye){
    mark??=eye;const R=rec(s),lead=s.zones.find(z=>z.tideCue==='lead'),surge=s.zones.find(z=>z.tideCue==='surge');
    if(lead)expect(R(lead).some(k=>k[0]==='strokeEllipse')).toBe(true);
    if(lead&&surge)expect(R(surge)).toEqual([]);
    const drawn=R(eye);
    if(lead)expect(drawn).toEqual([]);
    else if(eye.delay<=1.65){expect(drawn).toEqual([['strokeEllipse',eye.x,eye.y,2*eye.radius,2*eye.depth]]);expect(surge&&R(surge).length>0).toBe(true);}
    notes.push({t:s.time,shape:drawn.map(v=>v[0]),d:[eye.radius,eye.depth],firstAlive:!!lead});
   }
   for(const e of sim.drainEvents()){
    if(e.moveId==='tidalwidow-rite'&&e.type==='zone'&&e.kind==='ritual-circle'&&e.phase==='pulse'){
     if(!first)first=e.time;else second=e.time;
    }
    if(e.moveId==='tidalwidow-rite'&&e.type==='hit'&&e.targetId==='player'&&mark)
     hits.push({t:e.time,amount:e.amount!,foot:[(e.targetX!-mark.x)/mark.radius,(e.targetY!-mark.y)/mark.depth]});
   }
   if(second&&s.time-second>.25)break;
  }
  return{notes,hits,first,second};
 } finally{controls.dispose();sim.dispose();}
}
describe('退潮验名按首红、实际椭圆潮眼、末浪接序',()=>{
 it('绿矩形旧角确实挨末浪；当前只画同判定椭圆',()=>{
  const r=walk(103,42);
  expect(r.hits).toHaveLength(1);expect(r.hits[0]).toMatchObject({t:r.second,amount:37});
  expect(r.hits[0].foot.every(x=>Math.abs(x)<1)).toBe(true);
  expect(Math.hypot(...r.hits[0].foot)).toBeGreaterThan(1.07);
  expect(r.notes.find(v=>v.shape.length)?.t).toBeGreaterThan(r.first+.15);
  expect(r.notes.find(v=>v.shape.length)?.t).toBeLessThan(r.second-.9);
 });
 it('真实青区和离开再回读法不损血；早留中心仍只吃首次红爆',()=>{
  const lateral=walk(105,0),awayBack=walk(0,0,true),centre=walk(0,0);
  expect(lateral.hits).toEqual([]);expect(awayBack.hits).toEqual([]);
  expect(centre.hits.map(h=>[h.t,h.amount])).toEqual([[centre.first,28]]);
  expect(centre.notes.some(v=>v.firstAlive&&v.shape.length>0)).toBe(false);
 });
 it('其他安全带仍使用原矩形，不继承第三章首领的潮眼规约',()=>{
  const ordinary={kind:'ritual-safe',safe:true,x:300,y:445,radius:140,depth:30,delay:0,active:true,duration:.5} as ZoneViewState;
  expect(rec(null)(ordinary)).toEqual([['strokeRect',160,415,280,60]]);
 });
});
