import {readFileSync} from 'node:fs';
import type Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {trenchIceCharge} from '../../src/game/vfx/iceChargeWarning';
import type {ActorViewState,CombatEvent,ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>undefined}));
const raw=readFileSync(new URL('./fixtures/mi7-mage-post-q3.raw.json',import.meta.url),'utf8');
const terrainInk=0xc6dce6,apertureInk=0xf1c995;
type Pt={x:number;y:number};
const inside=(p:Pt,outline:Pt[])=>outline.length>2&&outline.every((a,i)=>{
 const b=outline[(i+1)%outline.length];return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)>=-1e-8;
});
function route(mode:'edge'|'deeper'|'inside',effects:boolean){
 const c=new Campaign(JSON.parse(raw),null);
 expect(c.state.level).toBe(10);expect(c.missionStatus('q3')).toBe('complete');
 expect(c.travelTown('frostwatch')).toBe(true);expect(c.acceptQuest('q4','standard')).toBe(true);
 expect(c.enterDungeon('bonepass','standard')).toBe(true);expect(c.currentRoom()?.key).toBe('trench');
 const width=c.currentRoom()?.width||1280;
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width,difficulty:c.state.difficulty,
   seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const input=new InputController(new EventTarget() as Window),frames=[],events:Array<CombatEvent&{tick:number}>=[];
 const pens:Array<Array<[string,...number[]]>>=[];
 const make=(g=false)=>{const log:Array<[string,...number[]]>=[];if(g)pens.push(log);
  const pen=new Proxy({},{get:(_target,k)=>k==='clear'?()=>{log.length=0;return pen;}: (...args:number[])=>{if(g)log.push([String(k),...args]);return pen;}});
  return pen;
 };
 const scene={add:{graphics:()=>make(true),particles:()=>make(),image:()=>make()},registry:{set(){}},
  sys:{updateList:{remove(){}},game:{renderer:{type:1}}},cameras:{main:{worldView:{left:0,right:1280,top:0,bottom:720},shake(){}}}} as unknown as Phaser.Scene;
 const renderer=new CombatEffects(scene,{effects,reducedFlash:true,reducedShake:true,muted:true});
 try{
  input.setKey('KeyD',true);
  for(let t=0;t<320;t++){
   if(t===(mode==='inside'?98:80))input.setKey('KeyD',false);
   if(mode!=='inside'&&t===60)input.setKey('KeyW',true);
   if(mode!=='inside'&&t===(mode==='deeper'?94:93))input.setKey('KeyW',false);
   sim.update(1/60,input.sample());
   const f=sim.snapshot,list=sim.drainEvents();events.push(...list.map(e=>({...e,tick:t})));
   renderer.consume(list);renderer.sync(f,1/60);
   const a=f.enemies.find(e=>e.uid==='trench/mob1')!,z=f.zones.find(z=>z.owner===a.uid&&z.kind==='tell-charge');
   const ink=pens[3],styles=ink.filter(q=>q[0]==='lineStyle').map(v=>v[2]);
   frames.push({a:structuredClone(a),z:structuredClone(z),p:{x:f.player.x,y:f.player.y},hp:f.player.hp,
     ice:z&&trenchIceCharge(z,a,width),styles});
  }
 }finally{renderer.destroy();input.dispose();sim.dispose();}
 return {frames,events};
}
it('真雪沟低/全效：窄冰轨的原端盖外无碰撞，轨中实伤与移动接触描边逐拍一致',()=>{
 for(const effects of [false,true]){
  const out=route('edge',effects),safe=route('deeper',effects),hit=route('inside',effects);
  const h=hit.frames[119],o=out.frames[123],s=safe.frames[123],start=out.frames[55];
  expect(hit.events.find(e=>e.moveId==='icecharger-0'&&e.type==='hit')).toMatchObject({tick:119,actorId:'trench/mob1',amount:37});
  for(const r of [out,safe])expect(r.events.some(e=>e.tick<200&&e.moveId==='icecharger-0'&&e.type==='hit')).toBe(false);
  expect(start.styles).toContain(terrainInk);expect(start.styles).not.toContain(apertureInk);
  expect(h.styles).toContain(apertureInk);expect(o.styles).toContain(apertureInk);
  expect(inside(h.p,h.ice!.contact)).toBe(true);
  for(const q of [o,s]){
   expect(inside(q.p,q.ice!.path)).toBe(false);expect(inside(q.p,q.ice!.contact)).toBe(false);
  }
  const both=hit.frames.findIndex(v=>v.a.action?.id==='icecharger-0'&&v.a.action.phase==='active');
  expect(both).toBeGreaterThan(56);expect(hit.frames[both-1].styles).not.toContain(apertureInk);
  expect(hit.frames[both-1].z?.active).toBe(false);expect(hit.frames[both].z?.active).toBe(true);
  const reverse=hit.events.find(e=>e.tick>200&&e.moveId==='icecharger-0'&&e.type==='hit')!;
  expect(reverse.amount).toBe(37);expect(hit.frames[reverse.tick].a.action?.dir).toBe(1);
  expect(inside(hit.frames[reverse.tick].p,hit.frames[reverse.tick].ice!.contact)).toBe(true);
  expect(hit.frames.every(v=>v.styles.includes(apertureInk)===(v.a.action?.id==='icecharger-0'&&v.a.action.phase==='active'))).toBe(true);
  expect(hit.frames.some(v=>v.a.action?.id==='icecharger-1'&&v.styles.includes(terrainInk))).toBe(false);
 }
});
it('仅雪沟这一只奔兽；轮廓端盖、两侧和实际触及都使用既定坐标',()=>{
 const a={team:'enemy',definitionId:'icecharger',uid:'trench/mob1',x:51,y:351,action:{id:'icecharger-0',kind:'charge',dir:-1,phase:'active'}} as ActorViewState;
 const z={team:'enemy',kind:'tell-charge',owner:a.uid,x:280,y:350,targetX:40,targetY:350,depth:73.95,dir:-1} as ZoneViewState;
 const edge=trenchIceCharge(z,a,1280)!;
 expect(Math.min(...edge.path.map(p=>p.x))).toBe(40);
 expect(Math.min(...edge.path.map(p=>p.y))).toBe(332);
 expect(Math.max(...edge.contact.map(p=>p.x))).toBe(79);
 expect(edge.contact.every(p=>inside(p,edge.path))).toBe(true);
 expect(trenchIceCharge(z,{...a,definitionId:'frostdead'},1280)).toBeUndefined();
 expect(trenchIceCharge(z,{...a,uid:'ribs/mob0'},1280)).toBeUndefined();
 expect(trenchIceCharge({...z,kind:'ritual-line'},a,1280)).toBeUndefined();
 const recovered={...a,action:{...a.action!,phase:'recovery' as const}};
 expect(trenchIceCharge(z,recovered,1280)).toEqual({path:[],contact:[]});
});
