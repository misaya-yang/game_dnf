import {readFileSync} from 'node:fs';
import type Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},TintModes:{MULTIPLY:0,FILL:1},WEBGL:2}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({bindSwordTrimRaster:()=>{}}));
const runs=[
 ['first-rootcourt-path-entry','path',85,91,0xf4d693,'riposte',14],
 ['first-sword-kiln-rise-retreat','kiln',96,98,0xf4d693,'riposte',15],
 ['first-mage-path-explicit-aim','path',85,91,0xa9e5ee,'mage_riposte',14],
 ['first-mage-kiln-frost-mark','kiln',94,97,0xa9e5ee,'mage_riposte',15],
] as const;
function play([file,room,guard,fire,color]:typeof runs[number],effects:boolean,mode:'catch'|'early'|'late'|'riposte'){
 const raw=readFileSync(new URL('./fixtures/'+file+'.raw.json',import.meta.url),'utf8');
 const c=new Campaign(JSON.parse(raw),null);
 expect(c.state.level).toBe(1);expect(c.currentRoom()?.key).toBe(room);expect(c.state.difficulty).toBe('standard');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,difficulty:c.state.difficulty,
  seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 sim.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),views=new Map<string,ActorView>();
 const pens:Array<Array<[string,...unknown[]]>>=[],images:Array<{frame:{name:number};visible:boolean;depth:number}>=[];
 function make(kind:string,key='',id=0){
  const log:Array<[string,...unknown[]]>=[];if(kind==='brush')pens.push(log);
  const body={texture:{key},frame:{name:id,sourceIndex:0},depth:0,visible:true,
   setTexture(key:string,f:number){this.texture.key=key;this.frame.name=f;return proxy;},
   setFrame(i:number){this.frame.name=i;return proxy;},
   setDepth(i:number){this.depth=i;return proxy;},
   setVisible(v:boolean){this.visible=v;return proxy;},
   clear(){log.length=0;return proxy;}};
  if(kind==='image')images.push(body);
  const proxy=new Proxy(body,{get:(o,key)=>key in o?o[key as keyof typeof o]:(...args:unknown[])=>{
    if(kind==='brush')log.push([String(key),...args]);return proxy;
  }});
  return proxy;
 }
 const scene={game:{renderer:null},add:{graphics:()=>make('brush'),particles:()=>make('particles'),
  image:(_x:number,_y:number,k:string,i:number)=>make('image',k,i),
  sprite:(_x:number,_y:number,k:string,i:number)=>make('sprite',k,i),ellipse:()=>make('shadow')},
  sys:{settings:{key:'Dungeon'},updateList:{remove(){}},game:{renderer:{type:1}}},registry:{set(){},get:()=>true},
  cameras:{main:{worldView:{left:0,top:0,right:1280,bottom:720},shake(){}}}} as unknown as Phaser.Scene;
 const fx=new CombatEffects(scene,{effects,reducedFlash:true,reducedShake:true,muted:true}),frames=[];
 const tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 try{
  k.setKey('KeyD',true);if(room==='kiln')k.setKey('KeyW',true);
  for(let t=0;t<130;t++){
   if(t===(room==='path'?38:95))k.setKey('KeyD',false);
   if(t===14&&room==='kiln')k.setKey('KeyW',false);
   if(t===(mode==='early'?guard-20:mode==='late'?fire+2:guard))tap('KeyL');
   if(mode==='riposte'&&t===fire+1)tap('KeyJ');
   sim.update(1/60,k.sample());const f=sim.snapshot,events=sim.drainEvents();
   for(const a of [f.player,...f.enemies]){
    let v=views.get(a.uid);if(!v){v=new ActorView(scene,a);views.set(a.uid,v);}
    v.sync(a,1/60,f.player,0,undefined,a===f.player?events:undefined);
   }
   fx.consume(events);fx.sync(f,1/60);
   const hand=actorGeometry(scene,'player')!,ink=pens[2],current:number[][]=[];
   let hot=false;
   for(const v of ink){
    if(v[0]==='lineStyle')hot=v[2]===color;
    if(hot&&(v[0]==='moveTo'||v[0]==='lineTo'))current.push([v[1] as number,v[2] as number]);
   }
   frames.push({t,events,hand,ink:current,stamp:images.some(s=>s.depth===1831&&s.frame.name===11&&s.visible),hp:f.player.hp});
  }
 }finally{fx.destroy();k.dispose();sim.dispose();}
 return frames;
}
it.each(runs)('%s 真L只在挡中那拍给原画剑/杖窄边，低/全见，假L和先接J没有伪延时',(...args)=>{
 // Tuple array is passed through by vitest, preserving the actual scene/deadline fixture.
 const run=args as unknown as typeof runs[number],[_file,_room,_guard,fire,_color,riposte,damage]=run;
 for(const effects of [false,true]){
  const r=play(run,effects,'catch'),win=r[fire];
  expect(win.events.some(e=>e.type==='parry')).toBe(true);
  expect(win.hp).toBe(220);expect(win.stamp).toBe(false);expect(win.ink.length).toBeGreaterThan(3);
  expect(win.hand.clip).toBe('guard');expect(win.ink.every(([,y])=>y<win.hand.footY-44)).toBe(true);
  const [s,e]=win.ink,dx=win.hand.tip.x-win.hand.hand.x,dy=win.hand.tip.y-win.hand.hand.y;
  expect(Math.abs((e[0]-s[0])*dy-(e[1]-s[1])*dx)).toBeLessThan(1e-6);
  expect(r.slice(0,fire).every(v=>!v.ink.length)).toBe(true);
  // Keep the same six simulation frames of ink, after the ten-tick stop.
  expect(r[fire+15].ink.length).toBeGreaterThan(0);
  expect(r[fire+16].ink).toEqual([]);
 }
 for(const when of ['early','late'] as const){
  const bad=play(run,false,when);
  expect(bad.every(v=>v.ink.length===0)).toBe(true);
  expect(bad.flatMap(v=>v.events).some(e=>e.type==='parry')).toBe(false);
  expect(bad.flatMap(v=>v.events).some(e=>e.type==='hit'&&e.targetId==='player'&&e.amount===damage)).toBe(true);
 }
 const j=play(run,false,'riposte'),start=j.find(x=>x.events.some(e=>e.phase==='start'&&e.moveId===riposte))!;
 expect(start.t).toBe(fire+11);expect(start.ink).toEqual([]);
 expect(j[fire].ink.length).toBeGreaterThan(0);
});
