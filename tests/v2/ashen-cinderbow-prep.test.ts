import {readFileSync} from 'node:fs';
import type Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {ActorView,actorGeometry,type ActorGeometry} from '../../src/game/animation/ActorView';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {cinderBowPrep,needsCinderBowPrep} from '../../src/game/vfx/cinderBowPrep';
import type {ActorViewState,CombatEvent,CombatSnapshot,ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{TintModes:{MULTIPLY:0,FILL:1},BlendModes:{NORMAL:0,ADD:1}}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({bindSwordTrimRaster(){},swordTrimRasterStatus:()=>null}));
const raw=readFileSync(new URL('./fixtures/first-mage-kiln-frost-mark.raw.json',import.meta.url),'utf8');
const full={left:0,top:0,right:1280,bottom:720};
function play(interrupt=false){
  const c=new Campaign(JSON.parse(raw),null);
  expect([c.state.level,c.currentRoom()?.key]).toEqual([1,'kiln']);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  s.restore(c.checkpoint()!);
  const keys=new InputController(new EventTarget() as Window),actors=new Map<string,ActorView>(),records=[],events:Array<CombatEvent&{tick:number}>=[];
  const make=(key='',frame:string|number=0)=>{
    const o={texture:{key},frame:{name:frame,sourceIndex:0},setFrame(f:string|number){o.frame.name=f;return g;},
      setTexture(k:string,f:string|number){o.texture.key=k;o.frame.name=f;return g;}};
    const g=new Proxy(o,{get:(value,k)=>k in value?Reflect.get(value,k):()=>g});return g;
  };
  const camera={worldView:{...full}},scene={game:{renderer:null},sys:{settings:{key:'Dungeon'}},registry:{get:()=>true},
    cameras:{main:camera},add:{sprite:(_x:number,_y:number,tex:string,n:number)=>make(tex,n),ellipse:()=>make(),graphics:()=>make()}} as unknown as Phaser.Scene;
  const pen:string[]=[];const g=new Proxy({}, {get:(_obj,op)=>()=>{pen.push(String(op));return g;}});
  const view=Object.assign(Object.create(CombatEffects.prototype),{warning:g,scene,settings:{effects:false,reducedFlash:true}}) as
    {latest:CombatSnapshot;warningZone(z:ZoneViewState):void};
  const tap=(key:string)=>{keys.setKey(key,true);keys.setKey(key,false);};
  try{
    keys.setKey('KeyD',true);
    for(let t=0;t<184;t++){
      if(t===23)keys.setKey('KeyD',false);if(t===25)tap('KeyE');
      if(t===66){if(interrupt)keys.setKey('KeyD',true);tap('KeyR');if(interrupt)keys.setKey('KeyD',false);}
      s.update(1/60,keys.sample());const f=s.snapshot,now=s.drainEvents(),b=f.enemies.find(x=>x.uid==='kiln/mob1')!,bodies=[f.player,...f.enemies];
      events.push(...now.map(e=>({...e,tick:t})));
      for(const actor of bodies){
        if(!actors.has(actor.uid))actors.set(actor.uid,new ActorView(scene,actor));
        actors.get(actor.uid)!.sync(actor,1/60,f.player,0,undefined,actor===f.player?now:undefined);
      }
      const lookup=(id:string)=>actorGeometry(scene,id),art=lookup(b.uid)!;
      const p=cinderBowPrep(b,art,bodies,lookup,full,true),z=f.zones.find(z=>z.owner===b.uid&&z.kind==='tell-bolt');
      view.latest=f;pen.length=0;if(z)view.warningZone(z);const commands=pen.length;
      camera.worldView.right=art.footX-65;pen.length=0;if(z)view.warningZone(z);const off=pen.length;
      camera.worldView.right=1280;
      records.push({t,p,art,commands,off,phase:b.action?.phase,target:z?.targetX,bow:structuredClone(b),front:structuredClone(f.player),frontArt:lookup(f.player.uid)});
    }
  }finally{s.dispose();keys.dispose();}
  return {records,events};
}
it('首炭窑弓的实际木臂和已绷弦接管在屏内的打弓提醒；截掉就没有，箭与伤害仍真',()=>{
  const uncut=play(),cut=play(true);const bow=uncut.records.filter(r=>r.p);
  expect(bow[0].t).toBe(26);
  expect(bow.filter(r=>r.art.frame===0)).toHaveLength(35);
  expect(bow.filter(r=>r.art.frame===1)).toHaveLength(43);
  expect(bow.every(r=>r.commands===0&&r.off>0&&r.art.dir===-1)).toBe(true);
  const first=bow[0],loaded=bow.find(r=>r.art.frame===1)!;
  expect(first.p?.paths).toHaveLength(1);expect(loaded.p?.paths).toHaveLength(2);
  expect(first.p?.paths[0][0]).toEqual({x:first.art.footX-(369-first.art.originX)*first.art.scale,
    y:first.art.footY+(191-first.art.originY)*first.art.scale});
  expect(uncut.events.find(e=>e.moveId==='cinderbow-0'&&e.phase==='release')?.tick).toBe(104);
  expect(uncut.events.find(e=>e.moveId==='cinderbow-0'&&e.type==='hit')).toMatchObject({tick:173,amount:15});
  expect(uncut.records[104].p).toBeUndefined();
  expect(uncut.records[104].commands).toBe(0);expect(uncut.records[104].off).toBeGreaterThan(0);
  expect(cut.events.find(e=>e.moveId==='spark_chain'&&e.phase==='intercept')?.tick).toBe(75);
  expect(cut.records[75].p).toBeUndefined();
  expect(cut.events.some(e=>e.moveId==='cinderbow-0'&&e.phase==='release')).toBe(false);
});
it('不存在的画格与遮罩盖住的木臂不抢走落区回退，实际反向仅镜像一次',()=>{
  const a=play().records[40],empty=()=>undefined,arrow=a.bow,art=a.art;
  expect(needsCinderBowPrep(arrow)).toBe(true);
  expect(cinderBowPrep(arrow,{...art,frame:2},[],empty,full,false)).toBeUndefined();
  const pose=cinderBowPrep(arrow,art,[],empty,full,false)!;
  const opposite=cinderBowPrep(arrow,{...art,dir:1},[],empty,full,false)!;
  expect(opposite.paths[0][0].x+pose.paths[0][0].x).toBeCloseTo(art.footX*2,6);
  // Deliberately arranged renderer edge: use the real painting at the same
  // point to cover the original bow with another body, no simulation edits.
  const occluder:ActorViewState={...a.front,uid:'front-layer',x:arrow.x,y:arrow.y+1,z:0};
  const painted:ActorGeometry={...art,footY:art.footY,dir:-1};
  expect(cinderBowPrep(arrow,art,[occluder],()=>painted,full,false)).toBeUndefined();
});
