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

function watch(initial:ActorViewState,key:string){
 const sprite=(texture='',frame:string|number=0)=>{
  const raw={texture:{key:texture},frame:{name:frame,sourceIndex:0},
   setTexture(k:string,f:string|number){this.texture.key=k;this.frame.name=f;return proxy;},
   setFrame(f:string|number){this.frame.name=f;return proxy;}};
  const proxy=new Proxy(raw,{get:(o,p,r)=>Reflect.has(o,p)?Reflect.get(o,p,r):()=>proxy});
  return proxy;
 };
 const scene={game:{renderer:null},sys:{settings:{key}},registry:{get:()=>true},
  add:{sprite:(_x:number,_y:number,k:string,f:string|number)=>sprite(k,f),ellipse:()=>sprite()}} as unknown as Phaser.Scene;
 const view=new ActorView(scene,initial);
 return (a:ActorViewState)=>{
   view.sync(a,1/60);
   const g=actorGeometry(scene,a.uid)!;
   return {key:g.texture.split(':').at(-1)+'/'+g.frame,origin:[g.originX,g.originY],scale:g.scale,
     foot:[g.footX,g.footY],hand:[g.hand.x,g.hand.y],tip:[g.tip.x,g.tip.y]};
 };
}
type Route='plain'|'town'|'air'|'confirm'|'lift'|'guard';
const rd=(x:number)=>Math.round(x*1e5)/1e5;
function proof(route:Route){
 const town=route==='town',lift=route==='lift',guard=route==='guard',room=guard?'hollow':'path',move=lift?'sky_break':'cinder_slash';
 const raw=readFileSync(new URL('./fixtures/first-rootcourt-'+room+'-entry.raw.json',import.meta.url));
 const receipt=guard?'ae363990d50b9b8ba624735fbac6299deb33ddd3aa01f4f6451121f7d357dc5d':'c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26';
 expect(createHash('sha256').update(raw).digest('hex')).toBe(receipt);
 const c=town?Campaign.newGame('swordsman','standard',null):new Campaign(JSON.parse(raw.toString()),null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:town?[]:c.spawns(),width:(town?c.currentTown()?.width:c.currentRoom()?.width)||1280,
  difficulty:'standard',seed:c.state.runCounter+17,spawn:town?c.state.townPosition:{x:176,y:445}});
 if(!town)sim.restore(c.checkpoint()!);
 const p=sim.player,input=new InputController(new EventTarget() as Window),draw=watch(p,town?'Town':'Dungeon'),rows=[],events:CombatEvent[]=[];
 const tap=(key:string)=>{input.setKey(key,true);input.setKey(key,false);};
 const castAt=town?0:route==='confirm'?41:lift?38:guard?76:48;
 try{for(let tick=0;tick<126;tick++){
  if(!tick&&!town){input.setKey('KeyD',true);if(!guard)input.setKey('KeyW',true);}
  if(tick===(lift?12:1)&&!guard)input.setKey('KeyW',false);
  if(tick===(lift?34:guard?70:37))input.setKey('KeyD',false);
  if(route==='air'&&tick===40)tap('Space');
  if(route==='confirm'&&tick===37||guard&&tick===70)tap('KeyJ');
  if(tick===castAt)tap(lift?'KeyE':'KeyQ');
  sim.update(1/60,input.sample());
  events.push(...sim.drainEvents());
  const g=draw(p),pose=sampleSword(p,0),b=painted(pose,SWORD_HEIGHT);
  const dir=p.action?.dir??p.dir,mirror=dir*b.facing;
  const world=(x:number,y:number)=>[p.x+mirror*(x-b.origin[0])*b.scale,p.y-p.z+(y-b.origin[1])*b.scale];
  rows.push({tick,t:rd(sim.snapshot.time),g,p:[p.x,p.y,p.z,p.vz,p.hp,p.stamina,p.invulnerable].map(rd),phase:p.action?.phase,
   id:p.action?.id,age:rd(p.action?.elapsed??0),variant:p.action?.variant,hit:p.action?.hit,
   b:{key:pose.sheet.id+'/'+pose.index,origin:b.origin,hand:world(...b.hand),tip:world(...b.tip)},
   enemies:sim.enemies.map(e=>[e.uid,e.x,e.y,e.z,e.vx,e.vz,e.hp,e.action?.id,e.action?.phase].map(v=>typeof v==='number'?rd(v):v))});
 }}finally{input.dispose();sim.dispose();}
 const path=rows.filter(r=>r.id===move),matched=events.filter(e=>e.moveId===move&&e.actorId==='player');
 return {rows,events,path,cast:matched.find(e=>e.phase==='start'),confirmed:matched.some(e=>e.phase==='confirm'),
  hits:matched.filter(e=>e.type==='hit'),lift:matched.filter(e=>e.phase==='chase')};
}
const keys=(s:ReturnType<typeof proof>['path'])=>s.filter((v,i,a)=>i===0||a[i-1].g.key!==v.g.key).map(v=>v.g.key);
const fittedLiveE=(r:ReturnType<typeof proof>['path'][number])=>
 r.id==='sky_break'&&r.phase==='active'&&r.hit&&r.p[2]>8&&r.b.key==='attack_04/3'&&r.g.key==='air_01/1';
function sameSteel(arm:ReturnType<typeof proof>){
 const live=arm.path.filter(r=>r.phase==='active');
 expect(live.length).toBeGreaterThan(0);
 expect(live.every(r=>(r.g.key===r.b.key||fittedLiveE(r))&&JSON.stringify(r.g.hand)===JSON.stringify(r.b.hand)&&JSON.stringify(r.g.tip)===JSON.stringify(r.b.tip))).toBe(true);
}
it('独立余烬斩真第一房：肩后横蓄、原刃实中、刀下前膝承重并收肘；空镇不假承重',()=>{
 const q=proof('plain'),empty=proof('town');
 expect(q.hits.map(e=>[e.targetId,e.amount,rd(e.time)])).toEqual([['path/mob0',53,.96667]]);
 expect(q.confirmed).toBe(false);
 expect(keys(q.path.filter(r=>r.phase==='startup'))).toEqual(['charge/3','charge/2','attack_02/1']);
 expect(q.path[0].g.tip[0]).toBeLessThan(q.path[0].p[0]-60);
 expect(q.path[0].g.tip[1]-q.path[0].g.hand[1]).toBeLessThan(3);
 const last=q.path.filter(r=>r.phase==='active').at(-1)!;
 expect(last.g.key).toBe('attack_02/3');
 const after=q.path.filter(r=>r.phase==='recovery');
 expect(after[0].b.key).toBe('attack_02/3');
 expect(keys(after)).toEqual(['recover/0','recover/1','recover/2','recover/3']);
 expect(after[0].g.hand[0]).toBeLessThan(last.g.hand[0]-10);
 expect(after[0].g.tip[0]).toBeLessThan(last.g.tip[0]-10);
 expect(after[0].g.tip[1]).toBeGreaterThan(last.g.tip[1]+8);
 const foot=last.g.foot[0]+(297-last.g.origin[0])*last.g.scale;
 for(const r of after.filter(r=>r.g.key==='recover/0'||r.g.key==='recover/1')){
  const toe=r.g.key==='recover/0'?320.5:317.5;
  expect(Math.abs(r.g.foot[0]+(toe-r.g.origin[0])*r.g.scale-foot)).toBeLessThan(.22);
 }
 expect(q.path.every(r=>r.p[2]===0&&rd(r.g.foot[0])===r.p[0]&&rd(r.g.foot[1])===r.p[1])).toBe(true);
 expect(empty.hits).toEqual([]);expect(empty.path[0].g.key).toBe('charge/3');
 expect(keys(empty.path.filter(r=>r.phase==='recovery'))).toEqual(['attack_02/3','recover/1','recover/2','recover/3']);
 sameSteel(q);sameSteel(empty);
});
it('实际离地E、空中Q、已有真实J接Q，不借这套地面姿势；根盾擦火照样真挡',()=>{
 const e=proof('lift'),air=proof('air'),link=proof('confirm'),guard=proof('guard');
 expect(e.hits.map(h=>[h.targetId,h.amount,rd(h.time)])).toEqual([['path/mob0',40,.8]]);
 expect(e.lift.map(h=>[h.targetId,h.z])).toEqual([['path/mob0',1]]);
 expect(e.path[0].g.key).toBe('sky_break_coil_v22/0');
 expect(e.path.find(r=>r.phase==='recovery')?.g.key).toBe('air_01/1');
 expect(air.path[0].p[2]).toBeGreaterThan(10);
 expect(link.confirmed).toBe(true);expect(link.hits[0]).toMatchObject({amount:53,heavy:true});
 expect(link.path[0].g.key).toBe('skill_wave/1');
 expect(guard.confirmed).toBe(false);expect(guard.hits[0]).toMatchObject({amount:21,data:{blocked:true}});
 for(const control of [air,link])expect(control.path.every(r=>r.g.key===r.b.key)).toBe(true);
 expect(e.path.some(fittedLiveE)).toBe(true);
 expect(e.path.every(r=>r.g.key===r.b.key||fittedLiveE(r))).toBe(true);
 for(const arm of [e,air,link,guard])sameSteel(arm);
});
