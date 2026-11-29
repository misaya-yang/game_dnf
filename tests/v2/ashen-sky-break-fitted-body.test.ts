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
function watch(p:ActorViewState){
 const sprite=(key='',frame:string|number=0)=>{
  const raw={texture:{key},frame:{name:frame,sourceIndex:0},rotation:0,mirror:false,
   setTexture(k:string,f:string|number){this.texture.key=k;this.frame.name=f;return proxy;},
   setFrame(f:string|number){this.frame.name=f;return proxy;},
   setRotation(r:number){this.rotation=r;return proxy;},
   setFlipX(m:boolean){this.mirror=m;return proxy;}};
  const proxy=new Proxy(raw,{get:(o,k,r)=>Reflect.has(o,k)?Reflect.get(o,k,r):()=>proxy});
  return proxy;
 };
 const obj={game:{renderer:null},sys:{settings:{key:'Dungeon'}},registry:{get:()=>true},
  add:{sprite:(_x:number,_y:number,k:string,f:string|number)=>sprite(k,f),ellipse:()=>sprite()}};
 const scene=obj as unknown as Phaser.Scene,v=new ActorView(scene,p);
 return (a:ActorViewState)=>{
  v.sync(a,1/60);
  const geom=actorGeometry(scene,a.uid)!;
  return {geom,rotation:v.sprite.rotation,spriteFlip:(v.sprite as unknown as {mirror:boolean}).mirror};
 };
}
const fixtures={
 path:['first-rootcourt-path-entry','c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26'],
 chief:['first-herl-neutral-confirm','74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2'],
 group:['real-learned-kiln-replay','0aba832b8b4576e5bec54d84f4704777ed6e178b693ca4614029ae23d1cabb4a'],
} as const;
type Route='first'|'left'|'miss'|'air'|'boss'|'double';
const rd=(n:number)=>Math.round(n*1e5)/1e5;
function proof(route:Route){
 const boss=route==='boss',left=route==='left',double=route==='double',miss=route==='miss',air=route==='air';
 const [file,sha]=fixtures[boss?'chief':double?'group':'path'],raw=readFileSync(new URL('./fixtures/'+file+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
   difficulty:'standard',seed:c.state.runCounter+17});
 g.restore(c.checkpoint()!);
 const p=g.player,k=new InputController(new EventTarget() as Window),draw=watch(p),rows=[],events:CombatEvent[]=[];
 const tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 const depth=boss||double?'KeyS':'KeyW',walk=boss?156:left?58:double?40:miss?0:34,lean=boss||double?8:left?16:miss?0:12;
 const cast=miss?0:boss?161:left?58:double?56:air?65:38;
 let linked=-1;
 try{for(let step=0;step<cast+61;step++){
  if(step===0&&!miss){k.setKey('KeyD',true);k.setKey(depth,true);}
  if(step===walk)k.setKey('KeyD',false);
  if(step===lean)k.setKey(depth,false);
  if(air&&step===cast-12)tap('Space');
  if(step===cast){
   const d=boss?'KeyW':left?'KeyA':null;
   if(d)k.setKey(d,true);tap(double?'KeyC':'KeyE');if(d)k.setKey(d,false);
  }
  if(step===linked)tap('KeyE');
  g.update(1/60,k.sample());
  for(const e of g.drainEvents()){events.push(e);if(double&&linked<0&&e.type==='hit'&&e.moveId==='ember_hook')linked=step+3;}
  const art=draw(p),pose=sampleSword(p,0),f=painted(pose,SWORD_HEIGHT),a=p.action,dir=(a?.dir??p.dir)*f.facing;
  const old=(q:readonly [number,number])=>[p.x+dir*(q[0]-f.origin[0])*f.scale,p.y-p.z+(q[1]-f.origin[1])*f.scale];
  rows.push({step,t:rd(g.snapshot.time),p:[p.x,p.y,p.z,p.vz,p.hp,p.stamina,p.invulnerable],status:p.statuses.skyLift??0,
   art,base:{key:f.key,index:f.frame,origin:f.origin,hand:old(f.hand),tip:old(f.tip)},move:a?.id,phase:a?.phase,dir,
   foes:g.enemies.map(f=>[f.uid,f.x,f.y,f.z,f.vz,f.hp,f.action?.id,f.action?.phase])});
 }}finally{k.dispose();g.dispose();}
 const er=rows.filter(r=>r.move==='sky_break'),hit=events.filter(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId==='sky_break');
 return {route,rows,events,er,hit,chase:events.filter(e=>e.moveId==='sky_break'&&e.phase==='chase')};
}
function lens(r:ReturnType<typeof proof>['rows'][number]){
 const m=r.art.geom,s=r.art.spriteFlip?-1:1,u=r.art.rotation,cs=Math.cos(u),sn=Math.sin(u);
 return (q:readonly [number,number])=>{
   const x=s*(q[0]-m.originX)*m.scale,y=(q[1]-m.originY)*m.scale;
   return [m.footX+x*cs-y*sn,m.footY+x*sn+y*cs];
 };
}

it('real first-room E both facings show the tucked knees during the last live edge without moving either blade endpoint',()=>{
 for(const route of ['first','left'] as const){
  const x=proof(route);
  expect(x.hit.map(e=>[e.targetId,e.amount,rd(e.time)])).toEqual([['path/mob0',40,route==='first'?.8:1.16667]]);
  expect(x.chase).toHaveLength(1);
  const posed=x.er.filter(r=>r.phase==='active'&&r.art.rotation);
  expect(posed.length).toBeGreaterThan(0);
  expect(x.er.filter(r=>r.phase==='active'&&r.base.index!==3).every(r=>r.art.rotation===0)).toBe(true);
  for(const r of posed){
   const a=r.art.geom;
   expect(r.status).toBeGreaterThan(0);expect(r.p[2]).toBeGreaterThan(8);
   expect([r.base.key,r.base.index,a.texture,a.frame]).toEqual(['actor:hero_sword:attack_04',3,'actor:hero_sword:air_01',1]);
   expect([a.hand.x,a.hand.y]).toEqual(r.base.hand);expect([a.tip.x,a.tip.y]).toEqual(r.base.tip);
   const map=lens(r),drawn=map(a.source.hand),tip=map(a.source.tip);
   for(let i=0;i<2;i++){expect(drawn[i]).toBeCloseTo(r.base.hand[i],9);expect(tip[i]).toBeCloseTo(r.base.tip[i],9);}
   expect([a.footX,a.footY]).toEqual([r.p[0],r.p[1]-r.p[2]]);
   expect(r.art.rotation*(route==='left'?-1:1)).toBeCloseTo(-.02569125,6);
  }
  const c=x.er.filter(r=>r.phase==='recovery'&&r.art.rotation);
  expect(c.length).toBeGreaterThan(0);expect(Math.abs(c[0].art.rotation)).toBeLessThan(Math.abs(posed[0].art.rotation));
  expect(x.rows.at(-1)?.art.rotation).toBe(0);
 }
});
it('no borrowed tuck on empty ground, a genuinely airborne cast, or a boss that did not lift; retain the real two-body path',()=>{
 const miss=proof('miss'),boss=proof('boss'),air=proof('air'),pair=proof('double');
 expect(miss.hit).toEqual([]);expect(boss.hit.map(e=>e.amount)).toEqual([52]);
 expect(air.er[0].p[2]).toBeGreaterThan(8);
 for(const arm of [miss,boss,air]){
  expect(arm.chase).toEqual([]);
  expect(arm.er.every(r=>r.art.rotation===0&&r.art.geom.texture===r.base.key&&r.art.geom.frame===r.base.index)).toBe(true);
 }
 expect(pair.hit.map(e=>[e.amount,rd(e.time)])).toEqual([[57,1.65],[54,1.66667]]);
 for(const r of pair.er.filter(r=>r.phase==='active')){
  const {hand,tip}=r.art.geom;
  expect([hand.x,hand.y]).toEqual(r.base.hand);expect([tip.x,tip.y]).toEqual(r.base.tip);
 }
});
