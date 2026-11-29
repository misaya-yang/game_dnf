import {readFileSync} from 'node:fs';
import type Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {frostCampGrip} from '../../src/game/vfx/frostCampGrip';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},TintModes:{MULTIPLY:0,FILL:1},WEBGL:2}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({bindSwordTrimRaster:()=>{}}));
const save=readFileSync(new URL('./fixtures/earned-native-sword-camp.raw.json',import.meta.url),'utf8');
const viewport={left:0,top:0,right:1280,bottom:720},ice=0xa9dbe4;
function paint(effects:boolean){
 const c=new Campaign(JSON.parse(save),null);expect(c.currentRoom()?.key).toBe('camp');
 expect(c.state.level).toBe(11);expect(c.missionStatus('q4')).toBe('active');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,difficulty:c.state.difficulty,
   seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 sim.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),views=new Map<string,ActorView>();
 const pens:Array<Array<[string,...unknown[]]>>=[];
 function make(kind:string,k='',id=0){
  const log:Array<[string,...unknown[]]>=[];if(kind==='brush')pens.push(log);
  const model={texture:{key:k},frame:{name:id,sourceIndex:0},
   setTexture(key:string,f:number){this.texture.key=key;this.frame.name=f;return proxy;},
   setFrame(f:number){this.frame.name=f;return proxy;},
   clear(){log.length=0;return proxy;}};
  const proxy=new Proxy(model,{get:(obj,key)=>key in obj?obj[key as keyof typeof obj]:(...args:unknown[])=>{
    if(kind==='brush')log.push([String(key),...args]);return proxy;
  }});
  return proxy;
 }
 const scene={game:{renderer:null},add:{graphics:()=>make('brush'),particles:()=>make('particles'),image:()=>make('image'),
  sprite:(_x:number,_y:number,k:string,i:number)=>make('sprite',k,i),ellipse:()=>make('shadow')},
  sys:{settings:{key:'Dungeon'},updateList:{remove(){}},game:{renderer:{type:1}}},registry:{set(){},get:()=>true},
  cameras:{main:{worldView:viewport,shake(){}}}} as unknown as Phaser.Scene;
 const fx=new CombatEffects(scene,{effects,reducedFlash:true,reducedShake:true,muted:true}),frames=[];
 try{
  for(let t=0;t<480;t++){
   if(t===0)input.setKey('KeyD',true);if(t===34)input.setKey('KeyD',false);
   if(t===90)input.setKey('KeyS',true);if(t===110)input.setKey('KeyS',false);
   if(t===167)input.setKey('KeyA',true);if(t===209)input.setKey('KeyA',false);
   sim.update(1/60,input.sample());const f=sim.snapshot,e=sim.drainEvents(),actors=[f.player,...f.enemies];
   for(const a of actors){
    let v=views.get(a.uid);if(!v){v=new ActorView(scene,a);views.set(a.uid,v);}
    v.sync(a,1/60,f.player,0,undefined,a===f.player?e:undefined);
   }
   fx.consume(e);fx.sync(f,1/60);
   const a=f.enemies.find(x=>x.uid==='camp/mob1')!,g=(id:string)=>actorGeometry(scene,id),
    glint=frostCampGrip(a,actors,g,viewport,true),
    culled=frostCampGrip(a,actors,g,{left:500,top:0,right:1280,bottom:720},true),
    clear=frostCampGrip(a,[a],g,viewport,true);
   frames.push({t,glint,culled,clear,ph:a.action?.phase,ink:pens[2].some(q=>q[0]==='lineStyle'&&q[2]===ice),
    warn:pens[3].some(q=>q[0]==='strokePath'||q[0]==='strokeEllipse'),
    damage:e.filter(e=>e.type==='hit'&&e.moveId==='frostdead-1'&&e.targetId==='player').map(x=>x.amount)});
  }
 }finally{fx.destroy();input.dispose();sim.dispose();}
 return frames;
}

it('空饷行营真存档：被挡拖刀的可见后护手才亮，身体与长线警告留着；低和正常绘制相同',()=>{
 for(const v of [paint(false),paint(true)]){
  const crowd=v[372];
  expect(crowd).toMatchObject({ph:'startup',ink:true,warn:true,glint:{wrist:true,edge:ice}});
  expect(crowd.clear).toBeUndefined();expect(crowd.culled).toBeUndefined();
  expect(crowd.glint!.points).toHaveLength(3);
  expect(v[387].ink).toBe(false);
  expect(v[89]).toMatchObject({damage:[27],ink:false});
  expect(v[459]).toMatchObject({damage:[27],ink:false,ph:'active'});
  expect(v.filter(q=>q.ink).map(q=>q.t)).toEqual([372,373,374,375,376,377,378,379,380,381,382,383,384,385,386]);
 }
});
