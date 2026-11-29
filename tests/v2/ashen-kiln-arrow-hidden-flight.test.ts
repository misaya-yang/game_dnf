import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import type Phaser from 'phaser';
import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {cinderArrowInView} from '../../src/game/vfx/cinderBowPrep';
import type {CombatEvent,CombatSnapshot,ProjectileViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{TintModes:{MULTIPLY:0,FILL:1},BlendModes:{NORMAL:0,ADD:1}}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({bindSwordTrimRaster(){},swordTrimRasterStatus:()=>null}));

const sig={
  swordsman:'9dcaa3dc888a458609ad8cf2c412aa74a857f667c1fbeb659561f80a23a1d504',
  mage:'9a00009f28760085a00ff62063a92a5ac01f054fc9705c9dda36b7ba2ba877b4',
};
const bow='kiln/mob1',move='cinderbow-0',dt=1/60,full={left:0,top:0,right:1280,bottom:720};
type Hero=keyof typeof sig;
type Point=[x:number,y:number];
const cloneArrow=(arrow:ProjectileViewState|undefined)=>arrow&&{...arrow};
function trial(hero:Hero,moveAt?:number,cut=false,fx=false){
  const raw=readFileSync(new URL('./fixtures/bmsv-'+hero+'-first-kiln.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe(sig[hero]);
  const c=new Campaign(JSON.parse(raw),null);
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.runCounter,c.missionStatus('q1'),c.currentRoom()?.key])
    .toEqual([hero,'standard',1,1,'active','kiln']);
  const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  g.restore(c.checkpoint()!);
  const keys=new InputController(new EventTarget() as Window);
  const make=(key='',name:string|number=0)=>{
    const obj={texture:{key},frame:{name,sourceIndex:0},setFrame(n:string|number){obj.frame.name=n;return prox;},
      setTexture(k:string,n:string|number){obj.texture.key=k;obj.frame.name=n;return prox;}};
    const prox=new Proxy(obj,{get:(o,p)=>p in o?Reflect.get(o,p):()=>prox});return prox;
  };
  const camera={worldView:{...full}};
  const scene={game:{renderer:null},sys:{settings:{key:'Dungeon'}},registry:{get:()=>true},cameras:{main:camera},
    add:{sprite:(_x:number,_y:number,tex:string,n:number)=>make(tex,n),ellipse:()=>make(),graphics:()=>make()}} as unknown as Phaser.Scene;
  let paths:Point[][]=[],builder:Point[]=[];
  const pens={lineStyle:()=>pens,beginPath:()=>{builder=[];return pens;},
    moveTo:(x:number,y:number)=>{builder.push([x,y]);return pens;},
    lineTo:(x:number,y:number)=>{builder.push([x,y]);return pens;},strokePath:()=>{paths.push(builder);return pens;}};
  const lookup=(id:string)=>actorGeometry(scene,id);
  const view=Object.assign(Object.create(CombatEffects.prototype),{
    scene,ink:pens,trail:make(),shots:new Map(),image:()=>make(),settings:{effects:fx,reducedFlash:true},
  }) as {drawShot(b:ProjectileViewState,live:Set<number>,dt:number):void;latest:CombatSnapshot};
  const actors=new Map<string,ActorView>(),events:Array<CombatEvent&{tick:number}>=[],frames=[];
  try{
    for(let t=0;t<196;t++){
      if(t===0||t===26)keys.setKey('KeyD',t===0);
      if(moveAt!==undefined&&(t===moveAt||t===moveAt+8))keys.setKey('KeyW',t===moveAt);
      g.update(dt,keys.sample());
      const s=g.snapshot,bodies=[s.player,...s.enemies],ev=g.drainEvents();
      for(const a of bodies){
        if(!actors.has(a.uid))actors.set(a.uid,new ActorView(scene,a));
        actors.get(a.uid)!.sync(a,dt,s.player,0,undefined,a===s.player?ev:undefined);
      }
      const arrow=s.projectiles.find(b=>b.owner===bow&&b.kind==='enemy-bolt');
      const tell=s.zones.some(z=>z.owner===bow&&z.kind==='tell-bolt');
      const visible=arrow&&cinderArrowInView(arrow,bodies,lookup,full);
      if(cut&&arrow)camera.worldView.right=arrow.x-10;else camera.worldView.right=full.right;
      view.latest=s;paths=[];
      for(const b of s.projectiles)view.drawShot(b,new Set(),dt);
      frames.push({arrow:cloneArrow(arrow),tell,visible,paths,player:{x:s.player.x,y:s.player.y,z:s.player.z,
        inv:s.player.invulnerable,hp:s.player.hp},action:s.enemies[1].action?.phase});
      events.push(...ev.map(e=>({...e,tick:t})));
    }
  }finally{for(const a of actors.values())a.destroy();g.dispose();keys.dispose();}
  const release=events.find(e=>e.type==='projectile'&&e.phase==='release'&&e.moveId===move&&e.actorId===bow);
  const damage=events.filter(e=>e.type==='hit'&&e.targetId==='player'&&e.moveId===move&&e.actorId===bow)
    .map(e=>[e.tick,e.amount]);
  return {frames,events,release,damage};
}

describe('炭窑柴弓：前景遮到已离弦的真箭时，只补正在飞的箭尖',()=>{
  it.each(['swordsman','mage'] as const)('实赚窑门 %s：无地面线，真实遮挡时箭尖在实弹上、无遮挡就不重复画',p=>{
    const idle=trial(p),f=idle.frames[151];
    expect(idle.release).toMatchObject({tick:92,actorId:bow,type:'projectile',dir:-1});
    expect(idle.damage).toEqual([[159,15]]);
    expect(f.tell).toBe(false);
    expect(f.visible).toBe(false);
    expect(f.arrow).toBeDefined();
    expect(f.action).toBeUndefined();
    expect(f.paths).toHaveLength(4);
    const b=f.arrow!,x=b.x,y=b.y-b.z,alpha=b.rotation!;
    const tip=[x+8*Math.cos(alpha),y+8*Math.sin(alpha)];
    expect(f.paths[1][1][0]).toBeCloseTo(tip[0],7);
    expect(f.paths[1][1][1]).toBeCloseTo(tip[1],7);
    expect(f.paths[3][1]).toEqual(f.paths[1][1]);
    expect(f.paths.flat().every(pt=>Math.hypot(pt[0]-x,pt[1]-y)<9)).toBe(true);
    expect(idle.frames[91]).toMatchObject({arrow:undefined,paths:[]});
    expect(idle.frames[153]).toMatchObject({visible:true,paths:[]});
    expect(idle.frames[159]).toMatchObject({arrow:undefined,paths:[]});
    const clipped=trial(p,undefined,true),fullFx=trial(p,undefined,false,true);
    expect(clipped.frames[151].paths).toEqual([]);
    expect(fullFx.frames[151].paths).toEqual(f.paths);
    expect(clipped.events).toEqual(idle.events);
    expect(fullFx.events).toEqual(idle.events);
  });
  it.each(['swordsman','mage'] as const)('%s 同一实际离弦，只迟一拍换道仍会吃15，不送闪现或免伤',p=>{
    const good=trial(p,152),tooLate=trial(p,153),hold=trial(p);
    expect(good.release).toEqual(hold.release);
    expect(tooLate.release).toEqual(hold.release);
    expect(good.frames[151]).toEqual(tooLate.frames[151]);
    expect(good.frames[159].player).toMatchObject({z:0,inv:0,hp:220});
    expect(good.frames[159].player.y).toBeCloseTo(418.349333,5);
    expect(tooLate.frames[159].player.y).toBeCloseTo(421.680667,5);
    expect(good.damage).toEqual([]);
    expect(tooLate.damage).toEqual([[159,15]]);
    expect(good.events.some(e=>e.phase==='intercept'||e.phase==='evade'||e.type==='parry')).toBe(false);
  });
});
