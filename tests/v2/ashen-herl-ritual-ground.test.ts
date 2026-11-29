import {readFileSync} from 'node:fs';
import type Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {herlPulseReceipt,herlRupturedRoots} from '../../src/game/vfx/herlRitualGround';
import type {CombatEvent,ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>undefined}));
const raw=readFileSync(new URL('./fixtures/first-rootcourt-chief-thorn.raw.json',import.meta.url),'utf8');
const border=0xe9a175,green=0x7ce2c6,gold=0xd4a762,wood=0x3c2720;
type Key=[number,string,boolean];
const start:Key[]=[
 [0,'KeyD',true],[135,'KeyJ',true],[160,'KeyD',false],[171,'KeyJ',false],[279,'KeyA',true],[290,'KeyA',false],
 ...[347,351,355,359,363].flatMap((i):Key[]=>[[i,'KeyA',true],[i+1,'KeyA',false]]),
 [365,'KeyD',true],[365,'KeyS',true],[401,'KeyS',false],
 [403,'KeyD',false],[403,'KeyJ',true],[403,'KeyA',true],[404,'KeyA',false],[419,'KeyJ',false],
];
type Point={x:number;y:number};
const within=(p:Point,z:ZoneViewState)=>Math.hypot((p.x-z.x)/z.radius,(p.y-z.y)/z.depth);
function play(mode:'green'|'inside'|'outside'|'break',effects:boolean){
 const c=new Campaign(JSON.parse(raw),null);
 expect(c.currentDungeon()?.id).toBe('rootcourt');expect(c.currentRoom()?.key).toBe('chief');expect(c.state.difficulty).toBe('standard');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 sim.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),held=new Set<string>(),frames=[];
 const strokes:Array<Array<[string,...unknown[]]>>=[];
 const pen=(record=false)=>{const buf:Array<[string,...unknown[]]>=[];if(record)strokes.push(buf);
  const proxy=new Proxy({},{get:(_target,n)=>n==='clear'?()=>{buf.length=0;return proxy;}: (...args:unknown[])=>{if(record)buf.push([String(n),...args]);return proxy;}});
  return proxy;
 };
 const scene={add:{graphics:()=>pen(true),particles:()=>pen(),image:()=>pen()},registry:{set(){}},
  sys:{updateList:{remove(){}},game:{renderer:{type:1}}},cameras:{main:{worldView:{left:0,top:0,right:1280,bottom:720},shake(){}}}} as unknown as Phaser.Scene;
 const fx=new CombatEffects(scene,{effects,reducedFlash:true,reducedShake:true,muted:true});
 let anchor:ZoneViewState|undefined;
 try{
  for(let t=0;t<665;t++){
   for(const [i,key,on] of start)if(i===t)k.setKey(key,on);
   if(mode==='break'&&t===637){k.setKey('KeyJ',true);k.setKey('KeyJ',false);}
   if(mode!=='break'&&t>=520&&t<646){
    const f=sim.snapshot,node=f.enemies.find(e=>e.statuses.anchor===1&&!e.dead),area=f.zones.find(z=>z.kind==='ritual-circle'&&z.radius===218);
    const want=new Set<string>();
    if(area&&node){
     const south=area.y+area.depth*Math.sqrt(Math.max(0,1-((node.x-area.x)/area.radius)**2));
     const aim=mode==='green'?node.y:mode==='inside'?south-4:south+4,p=f.player;
     if(node.x-p.x>3.6)want.add('KeyD');else if(p.x-node.x>3.6)want.add('KeyA');
     if(aim-p.y>1.9)want.add('KeyS');else if(p.y-aim>1.9)want.add('KeyW');
    }
    for(const old of held)if(!want.has(old)){held.delete(old);k.setKey(old,false);}
    for(const key of want)if(!held.has(key)){held.add(key);k.setKey(key,true);}
   }
   sim.update(1/60,k.sample());const frame=sim.snapshot,e=sim.drainEvents();
   fx.consume(e);fx.sync(frame,1/60);
   const field=frame.zones.find(z=>z.kind==='ritual-circle'&&z.radius===218);
   const fake=frame.zones.find(z=>z.kind==='ritual-anchor');
   if(fake)anchor=structuredClone(fake);
   const W=strokes[3],G=strokes[0],I=strokes[2],f=frame.player;
   frames.push({t,e,foot:{x:f.x,y:f.y},field:structuredClone(field),fake:!!fake,anchor,clock:frame.time,
    fullEdge:W.filter(s=>s[0]==='strokeEllipse'),warn:W.some(s=>s[0]==='lineStyle'&&s[2]===border),
    planted:G.filter(s=>s[0]==='fillStyle'&&s[1]===wood).length,
    trueGold:I.some(s=>s[0]==='lineStyle'&&s[2]===gold),
    falseGreen:W.some(s=>s[0]==='lineStyle'&&s[2]===green)});
  }
 }finally{fx.destroy();k.dispose();sim.dispose();}
 return frames;
}

it('赫尔真门：旧假绿圈内侧仍中22，真椭圆界外9u不伤；绿圈消而真金结始终存在到实际消耗',()=>{
 for(const effects of [false,true]){
  const f=play('green',effects),before=f[636],at=f[640],field=at.field!,anchor=at.anchor!;
  expect(before).toMatchObject({fake:true,warn:true,trueGold:true,falseGreen:false,planted:0});
  expect(anchor.safe).toBe(false);
  expect(at).toMatchObject({fake:false,trueGold:false,warn:true,planted:7});
  expect(within(at.foot,anchor)).toBeLessThan(.03);
  expect(within(at.foot,field)).toBeLessThan(1);
  expect(at.e.find(e=>e.type==='hit'&&e.moveId==='rootwarden-rite')).toMatchObject({amount:22,targetId:'player'});
  expect(at.fullEdge).toContainEqual(['strokeEllipse',field.x,field.y,436,190]);
  const actual=at.e.find(e=>e.kind==='ritual-circle'&&e.phase==='pulse')!,event=herlPulseReceipt(actual);
  expect(herlRupturedRoots(field,event,at.clock)?.roots.every(r=>within(r.foot,field)<1)).toBe(true);
  expect(herlPulseReceipt({...actual,kind:'ritual-anchor'})).toBeUndefined();
  expect(herlPulseReceipt({...actual,moveId:'rootwarden-thorn'})).toBeUndefined();
  expect(f.every(v=>!v.falseGreen)).toBe(true);
 }
 for(const [mode,hit] of [['inside',true],['outside',false]] as const){
  const at=play(mode,false)[640];
  expect(within(at.foot,at.anchor!)).toBeLessThan(.5);
  expect(within(at.foot,at.field!)<1).toBe(hit);
  expect(at.e.some(e=>e.type==='hit'&&e.moveId==='rootwarden-rite')).toBe(hit);
  expect(at.e.find(e=>e.type==='heal'&&e.moveId==='rootwarden-rite')?.amount).toBe(80);
 }
});
it('按键真破坏：中断同拍撤圈，无假破土、假回血或锁地',()=>{
 const f=play('break',true),all=f.flatMap(r=>r.e);
 expect(all.some(e=>e.text==='誓结破裂 · 反击')).toBe(true);
 expect(f[639].trueGold).toBe(true);
 expect(f[640]).toMatchObject({trueGold:false,warn:false,planted:0,falseGreen:false});
 expect(all.filter((e:CombatEvent)=>e.type==='heal'&&e.moveId==='rootwarden-rite')).toEqual([]);
 expect(f.every(v=>v.planted===0)).toBe(true);
});
