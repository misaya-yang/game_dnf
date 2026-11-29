import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent,ProjectileViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>undefined,actorGeometry:()=>undefined}));

const rooms={
 vestry:['first-sword-bell-vestry-natural-cpu','f0d992f428fd299853fa64938545c700c1ed0e60a585806d9af07ac63afa9c68'],
 script:['first-sword-bell-script-guard','c58dd78fafbaae7044b568cf4ed064bbfc6156d17ef459ebf5dc0a7fe8c70266'],
};
const sfx=(effects:boolean)=>({effects,reducedFlash:true,reducedShake:true,muted:true});
type Shape={what:'strokePath'|'fillPath';c:number;alpha:number;pts:number[][]};
function painter(effects:boolean){
 const graphs:Array<{depth:number;shapes:Shape[];dead:boolean}>=[],sprites:Array<{depth:number;visible:boolean;frame:number;position:number[]}>=[];
 const make=(kind:'graph'|'sprite'|'emitter',initial=0)=>{
  const g={depth:0,shapes:[] as Shape[],dead:false,frame:initial,visible:true,position:[] as number[]};
  if(kind==='graph')graphs.push(g);
  if(kind==='sprite')sprites.push(g);
  let path:number[][]=[],stroke:number[]=[],fill:number[]=[];
  const pen=new Proxy(g,{get:(o,k)=>k in o?Reflect.get(o,k):(...a:number[])=>{
   if(k==='clear')o.shapes.length=0;
   if(k==='beginPath')path=[];
   if(k==='closePath')path.push(path[0]);
   if(k==='moveTo'||k==='lineTo')path.push(a);
   if(k==='lineStyle')stroke=a;
   if(k==='fillStyle')fill=a;
   if(k==='fillPath')o.shapes.push({what:k,c:fill[0],alpha:fill[1],pts:path.slice()});
   if(k==='strokePath')o.shapes.push({what:k,c:stroke[1],alpha:stroke[2],pts:path.slice()});
   if(k==='setDepth')o.depth=a[0];
   if(k==='setVisible')o.visible=!!a[0];
   if(k==='setTexture')o.frame=a[1];
   if(k==='setPosition')o.position=a;
   if(k==='destroy'){o.dead=true;o.visible=false;}
   return pen;
  }});
  return pen;
 };
 const scene={add:{graphics:()=>make('graph'),particles:()=>make('emitter'),image:(_x:number,_y:number,_texture:string,f:number)=>make('sprite',f)},
  registry:{set(){}},sys:{updateList:{remove(){}},game:{renderer:{type:1}}},cameras:{main:{worldView:{left:0,right:1280,top:0,bottom:720}}}} as unknown as Phaser.Scene;
 return {renderer:new CombatEffects(scene,sfx(effects)),graphs,sprites};
}
const signedColors=[0x3b6e6a,0x555570,0x25333a,0xebdeff,0xdaeee2];
function run(room:keyof typeof rooms,key:'C'|'F'|'J',flavor:'right'|'left'|'steer'|'swallow',effects=true,toggle=false){
 const [name,sha]=rooms[room],raw=readFileSync(new URL('./fixtures/'+name+'.raw.json',import.meta.url),'utf8');
 expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(raw),null);
 expect([c.state.classId,c.currentRoom()?.key,c.state.difficulty]).toEqual(['swordsman',room,'standard']);
 if(key==='C'){const skill=flavor==='swallow'?'swallow_blades':'returning_wave';expect(c.learn(skill)&&c.equipSkill(skill,4)).toBe(true);}
 const s=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width||1280,enemies:c.spawns(),
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);
 const io=new InputController(new EventTarget() as Window),a=painter(effects);
 const frames:Array<{t:number;blade?:ProjectileViewState;strokes:Shape[];images:number;oldReturn:number;lo?:number;depth?:number}>=[],events:Array<CombatEvent&{t:number}>=[];
 const drive=flavor==='left'?0:room==='script'?48:25;
 const cast=flavor==='left'?10:room==='vestry'?34:key==='F'?132:62;
 let cost=0,inStep=-1,turnedOff=0;
 const tap=(k:string)=>{io.setKey(k,true);io.setKey(k,false);};
 try{
  for(let t=0;t<=180;t++){
   if(t===0&&drive)io.setKey('KeyD',true);
   if(t===drive&&drive)io.setKey('KeyD',false);
   if(flavor==='left'&&t===cast-1)io.setKey('KeyA',true);
   if(flavor==='left'&&t===cast+1)io.setKey('KeyA',false);
   if(t===inStep)io.setKey('KeyS',true);
   if(t===inStep+21&&inStep>=0)io.setKey('KeyS',false);
   const stamina=s.player.stamina;if(t===cast)tap('Key'+key);
   s.update(1/60,io.sample());
   if(t===cast)cost=stamina-s.player.stamina;
   const f=s.snapshot,list=s.drainEvents();
   if(flavor==='steer'&&list.some(e=>e.type==='projectile'&&e.phase==='return'&&e.moveId==='returning_wave'))inStep=t+1;
   events.push(...list.map(e=>({...e,t})));
   if(toggle&&t===84){a.renderer.configure(sfx(false));turnedOff=a.graphs.filter(g=>g.dead).length;}
   if(toggle&&t===86)a.renderer.configure(sfx(true));
   a.renderer.consume(list);a.renderer.sync(f,1/60);
   const blade=f.projectiles.find(b=>b.steerableReturn),body=a.graphs.find(g=>!g.dead&&g.shapes.some(q=>signedColors.includes(q.c)));
   const strokes=body?.shapes.filter(q=>signedColors.includes(q.c))||[];
   const images=a.sprites.filter(im=>im.visible&&im.frame===0).length;
   const oldReturn=a.sprites.filter(im=>im.visible&&im.depth===1801).length;
   let lo:number|undefined;
   if(blade)lo=a.graphs[2].shapes.filter(q=>q.c===(blade.returning?0xcebcf3:0x8bc8c2)).length;
   frames.push({t,blade:blade&&structuredClone(blade),strokes,images,oldReturn,lo,depth:body?.depth});
  }
 }finally{a.renderer.destroy();io.dispose();s.dispose();}
 return {cost,frames,events,turnedOff,graphsAllDisposed:a.graphs.every(g=>g.dead)&&a.sprites.every(im=>!im.visible)};
}
const touches=(r:ReturnType<typeof run>)=>r.events.filter(e=>e.type==='hit'&&e.moveId==='returning_wave').map(e=>[e.t,e.targetId,e.amount,e.dir,!!e.data?.blocked]);

it('标准铅室真 C 去/回确有两击：只在真正活体折向时换双翎，位置、实际切线和层级仍由活弹决定',()=>{
 const r=run('vestry','C','right'),f=r.frames;
 expect(r.cost).toBe(20);
 expect(touches(r)).toEqual([[53,'vestry/mob0',98,1,false],[72,'vestry/mob1',98,1,false],[102,'vestry/mob1',7,-1,false],[129,'vestry/mob0',76,-1,false]]);
 expect(f[40].strokes).toHaveLength(0);
 expect(f[41].strokes.map(q=>q.c)).toEqual([0x3b6e6a,0x25333a,0xdaeee2]);
 expect(f[92].blade).toMatchObject({returning:false});
 expect(r.events.find(e=>e.type==='projectile'&&e.phase==='return')).toMatchObject({t:93,moveId:'returning_wave'});
 expect(f[93].blade).toMatchObject({returning:true,vx:620,rotation:0}); // latch first, actual reversal on the next physical step
 expect(f[94].blade!.vx).toBeLessThan(0);
 expect(f[93].strokes.map(q=>q.c)).toEqual([0x555570,0x25333a,0xebdeff,0xebdeff]);
 for(const {blade:b,strokes:s,images,oldReturn,depth}of f){
  if(!b){expect(s).toHaveLength(0);expect(images).toBe(0);continue;}
  expect([images,oldReturn]).toEqual([1,0]);expect(depth).toBeCloseTo(1000+b.y+.3,10);
  const rr=Math.min(18,Math.max(12,b.radius)),aa=b.rotation!;
  const [x,y]=s[0].pts[0],u=(b.returning?-.72:-.90)*rr,v=(b.returning?-1.49:-1.46)*rr;
  expect(x).toBeCloseTo(b.x+u*Math.cos(aa)-v*Math.sin(aa),8);
  expect(y).toBeCloseTo(b.y-b.z+u*Math.sin(aa)+v*Math.cos(aa),8);
 }
 expect(r.graphsAllDisposed).toBe(true);
});
it('绕墙折返实空不冒受击，退场无余影；真实改纵深、低效旧提示及换设置也使用同活体',()=>{
 const miss=run('script','C','left'),full=run('vestry','C','steer'),quiet=run('vestry','C','steer',false),toggle=run('vestry','C','right',true,true);
 expect(touches(miss)).toEqual([]);
 expect(miss.frames[17].strokes).toHaveLength(3);
 expect(miss.frames[22].strokes).toHaveLength(4);
 expect(miss.frames[37].strokes).toHaveLength(4);
 expect(miss.frames[38]).toMatchObject({strokes:[],oldReturn:0,images:0});
 expect(full.frames[129].blade!.y).toBeGreaterThan(470);
 expect(full.events).toEqual(quiet.events);
 expect(full.frames.map(q=>q.blade)).toEqual(quiet.frames.map(q=>q.blade));
 expect(quiet.frames.every(q=>q.strokes.length===0)).toBe(true);
 expect([quiet.frames[92].lo,quiet.frames[93].lo]).toEqual([1,2]);
 expect(toggle.turnedOff).toBe(1);
 expect(toggle.frames.slice(83,87).map(q=>q.strokes.length)).toEqual([3,0,0,3]);
 expect(toggle.graphsAllDisposed).toBe(true);
});
it('同标准回廊真 J、F 与三把普通往返飞剑不被着色或误关旧提示',()=>{
 const j=run('script','J','right'),f=run('script','F','right'),swallow=run('script','C','swallow');
 expect(j.events.some(e=>e.type==='hit'&&e.moveId==='ground_1'&&e.amount===16)).toBe(true);
 expect(f.events.some(e=>e.type==='hit'&&e.moveId==='reed_wave'&&e.amount===75)).toBe(true);
 expect(swallow.events.some(e=>e.type==='projectile'&&e.phase==='return'&&e.moveId==='swallow_blades')).toBe(true);
 expect(swallow.frames.some(q=>q.oldReturn>0)).toBe(true);
 for(const r of [j,f,swallow])expect(r.frames.every(q=>q.strokes.length===0)).toBe(true);
});
