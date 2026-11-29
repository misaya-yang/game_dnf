import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {hookPullProgress,sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {localSocket} from '../../src/game/animation/rigSheets';
import type {CombatEvent} from '../../src/shared/types';

const Hand=vi.hoisted(()=>({current:undefined as {x:number;y:number;tipX:number;tipY:number}|undefined}));
vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:(_scene:unknown,id:string)=>id==='player'?Hand.current:undefined,actorGeometry:()=>undefined}));
const raw=readFileSync(new URL('./fixtures/first-sword-bell-choir-standard.raw.json',import.meta.url));
const stroke=0xe9c298;
const r=(n:number)=>+n.toFixed(5);
function pens(effects:boolean){
 const all:Array<{lines:number[][];color:number}>=[];
 const obj=(graph=false)=>{
  const o={lines:[] as number[][],color:0};
  if(graph)all.push(o);
  const p=new Proxy(o,{get:(t,k)=>k in t?Reflect.get(t,k):(...a:number[])=>{
   if(k==='clear')o.lines.length=0;
   if(k==='lineStyle')o.color=a[1];
   if(k==='lineBetween'&&o.color===stroke)o.lines.push(a);
   return p;
  }});
  return p;
 };
 const scene={add:{graphics:()=>obj(true),particles:()=>obj(),image:()=>obj()},registry:{set(){}},
  sys:{updateList:{remove(){}},game:{renderer:{type:1}}},cameras:{main:{worldView:{left:0,right:1280,top:0,bottom:720}}}} as unknown as Phaser.Scene;
 const renderer=new CombatEffects(scene,{effects,reducedFlash:true,reducedShake:true,muted:true});
 return {renderer,steel:()=>all.flatMap(p=>p.lines).map(v=>v.map(r))};
}
interface Arm {walk:number;y:number;cast:number;defend?:number;key?:'KeyK'|'KeyL';side?:-1|1;follow?:number;extend?:boolean}
const plain:Arm={walk:46,y:-12,cast:74};
type R=CombatEvent&{tick:number};
function play(q:Arm){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('062761b8744f8fc99e0e84a586f7841f37df8f1fa536f5bd10f558377732b8d8');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.level,c.currentRoom()?.key]).toEqual(['swordsman','standard',5,'choir']);
 const points=c.currentBook().points;
 expect(c.learn('ember_hook',5)).toBe(true);
 expect(c.currentBook().points).toBe(points-1);expect(c.currentBook().equipped[5]).toBe('ember_hook');
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
  difficulty:'standard',seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);const input=new InputController(new EventTarget() as Window),p=s.player,dir=q.y<0?'KeyW':'KeyS';
 const tap=(k:string)=>{input.setKey(k,true);input.setKey(k,false);},quiet=pens(false),full=pens(true),events:R[]=[],frames=[];
 try{for(let tick=0;tick<=q.cast+77;tick++){
  if(tick===0){input.setKey('KeyD',true);if(q.y)input.setKey(dir,true);}
  if(tick===q.walk)input.setKey('KeyD',false);
  if(tick===Math.abs(q.y))input.setKey(dir,false);
  if(tick===q.cast){if(q.side)input.setKey(q.side===-1?'KeyW':'KeyS',true);tap('KeyV');if(q.side)input.setKey(q.side===-1?'KeyW':'KeyS',false);}
  if(q.key&&tick===q.defend){
   const chord=q.key==='KeyK'?'KeyW':'KeyD';input.setKey(chord,true);tap(q.key);input.setKey(chord,false);
  }
  if(tick===q.follow)tap('KeyE');
  s.update(1/60,input.sample());const snap=s.snapshot,batch=s.drainEvents();events.push(...batch.map(e=>({...e,tick})));
  const z=snap.zones.find(e=>e.kind==='tether'&&e.owner==='player'),b=snap.projectiles.find(z=>z.kind==='hook'&&z.owner==='player');
  const qbody=sampleSword(p,0,hookPullProgress(p,snap.zones)),facing=p.action?.dir??p.dir;
  const h=localSocket(qbody,'hand',SWORD_HEIGHT),t=localSocket(qbody,'tip',SWORD_HEIGHT);
  Hand.current={x:p.x+facing*h.x,y:p.y-p.z-h.z,tipX:p.x+facing*t.x,tipY:p.y-p.z-t.z};
  for(const view of [quiet,full]){view.renderer.consume(batch);view.renderer.sync(snap,1/60);}
  const end=z?.tetherEnd??b,lines=quiet.steel(),source=full.steel();
  expect(source).toEqual(lines);
  expect(lines).toEqual(end?[[Hand.current.x,Hand.current.y,end.x,end.y-end.z].map(r)]:[]);
  frames.push({p:[p.x,p.y,p.z,p.hp,p.stamina,p.stagger,p.cooldowns.ember_hook||0].map(r),line:lines,
   z:!!z,rope:!!b,foes:snap.enemies.map(f=>[f.x,f.y,f.z,f.hp].map(r))});
 }}finally{quiet.renderer.destroy();full.renderer.destroy();input.dispose();s.dispose();Hand.current=undefined;}
 return {frames,events,hit:events.filter(e=>e.actorId==='player'&&e.type==='hit').map(e=>[e.tick,e.moveId,e.targetId,e.amount]),
  hurt:events.filter(e=>e.targetId==='player'&&e.type==='hit').map(e=>[e.tick,e.moveId,e.amount])};
}

it('真初访唱席的同一付费 V：被打断的同一拍停位清线，真换步避刺则持续原拖',()=>{
 const a=play(plain),evade=play({...plain,key:'KeyK',defend:109});
 expect(a.frames.slice(0,109)).toEqual(evade.frames.slice(0,109));
 expect(a.frames[73].p[4]-a.frames[74].p[4]).toBe(15);
 expect(a.frames[74].p[6]).toBe(5);
 expect(a.hit).toEqual([[105,'ember_hook','choir/mob2',23]]);expect(evade.hit).toEqual(a.hit);
 expect(a.frames[111]).toMatchObject({z:true,foes:[expect.anything(),expect.anything(),[645.41967,408.22518,0,152]]});
 expect(a.hurt).toEqual([[112,'censer-0',25]]);
 expect(a.frames[112]).toMatchObject({z:false,line:[],foes:[expect.anything(),expect.anything(),[645.41967,408.22518,0,152]]});
 expect(a.frames[112].p[5]).toBe(.25);expect(a.frames[116].foes[2]).toEqual(a.frames[112].foes[2]);
 expect(evade.hurt).toEqual([]);
 expect(evade.events.find(e=>e.tick===112&&e.phase==='evade')).toMatchObject({moveId:'dodge',targetId:'choir/mob1'});
 expect(evade.frames[112].line).toHaveLength(1);
 expect(evade.frames[116]).toMatchObject({z:false,line:[],foes:[expect.anything(),expect.anything(),[430.22715,416.7327,0,152]]});
});

it('真接 L 不算跌势，原钩司祭51拉满；现实付费定身射也还可E真挑62',()=>{
 const ward=play({walk:18,y:23,cast:106,key:'KeyL',defend:141});
 expect(ward.hit).toEqual([[136,'ember_hook','choir/mob1',51]]);
 expect(ward.hurt).toEqual([]);
 expect(ward.events.find(e=>e.tick===142&&e.type==='parry')).toMatchObject({moveId:'moth-0',targetId:'choir/mob0'});
 expect(ward.frames[142].line).toHaveLength(1);
 expect(ward.frames[152].line).toHaveLength(1);
 expect(ward.frames[153].foes[1]).toEqual([299.79073,504.05762,0,74]);
 const straight=play({walk:60,y:-9,cast:211,follow:243});
 expect(straight.hit).toEqual([[230,'ember_hook','choir/mob2',23],[250,'sky_break','choir/mob2',62]]);
 expect(straight.events.some(e=>e.phase==='chase'&&e.targetId==='choir/mob2')).toBe(true);
});

it('远处飞钩仍可在本人受伤之后真实击中，却不能新生牵拉、再画空中绳',()=>{
 const a=play({walk:46,y:-20,cast:54});
 expect(a.events.find(e=>e.moveId==='ember_hook'&&e.type==='projectile'&&e.phase==='release')?.tick).toBe(61);
 expect(a.hurt[0]).toEqual([80,'moth-1',16]);
 expect(a.frames[89].rope).toBe(true);expect(a.frames[89].line).toHaveLength(1);
 expect(a.hit).toEqual([[90,'ember_hook','choir/mob2',23]]);
 expect(a.frames[90].p[5]).toBeGreaterThan(0);
 expect(a.frames[90]).toMatchObject({z:false,line:[],rope:false});
 expect(a.events.some(e=>e.moveId==='ember_hook'&&e.kind==='tether')).toBe(false);
});
