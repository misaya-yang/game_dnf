import {readFileSync} from 'node:fs';
import type Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {cinderBowBash,needsCinderBowBash} from '../../src/game/vfx/cinderBowPrep';
import type {CombatEvent,CombatSnapshot,ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{TintModes:{MULTIPLY:0,FILL:1},BlendModes:{NORMAL:0,ADD:1}}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({bindSwordTrimRaster(){},swordTrimRasterStatus:()=>null}));
const raw=readFileSync(new URL('./fixtures/first-sword-kiln-rise-retreat.raw.json',import.meta.url),'utf8');
const viewport={left:0,top:0,right:1280,bottom:720};
type Edge=[number,string,boolean];
const heldRush:Edge[]=[[5,'KeyD',true],[6,'KeyW',true],[17,'KeyW',false],[45,'KeyD',false],
  [133,'KeyJ',true],[149,'KeyR',true],[151,'KeyR',false],[185,'KeyJ',false]];
const standing:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[20,'KeyW',false],[126,'KeyD',false]];
function replay(edges:Edge[]){
  const c=new Campaign(JSON.parse(raw),null);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  sim.restore(c.checkpoint()!);expect([c.state.level,c.currentRoom()?.key]).toEqual([1,'kiln']);
  const i=new InputController(new EventTarget() as Window),actors=new Map<string,ActorView>(),samples=[],events:Array<CombatEvent&{tick:number}>=[];
  const create=(key='',frame:string|number=0)=>{
    const o={texture:{key},frame:{name:frame,sourceIndex:0},setTexture(k:string,f:string|number){o.texture.key=k;o.frame.name=f;return g;},
      setFrame(f:string|number){o.frame.name=f;return g;}};
    const g=new Proxy(o,{get:(value,k)=>k in value?Reflect.get(value,k):()=>g});return g;
  };
  const main={worldView:{...viewport}},scene={game:{renderer:null},sys:{settings:{key:'Dungeon'}},registry:{get:()=>true},
    cameras:{main},add:{sprite:(_x:number,_y:number,tex:string,n:number)=>create(tex,n),ellipse:()=>create(),graphics:()=>create()}} as unknown as Phaser.Scene;
  const pen:string[]=[];const w=new Proxy({}, {get:(_obj,method)=>()=>{pen.push(String(method));return w;}});
  const tested=Object.assign(Object.create(CombatEffects.prototype),{warning:w,scene,settings:{effects:false,reducedFlash:true}}) as
    {latest:CombatSnapshot;warningZone(z:ZoneViewState):void};
  try{
    for(let t=0;t<231;t++){
      for(const [n,k,down] of edges)if(n===t)i.setKey(k,down);
      sim.update(1/60,i.sample());const f=sim.snapshot,now=sim.drainEvents(),a=f.enemies.find(e=>e.uid==='kiln/mob1')!,bodies=[f.player,...f.enemies];
      events.push(...now.map(e=>({...e,tick:t})));
      for(const body of bodies){
        if(!actors.has(body.uid))actors.set(body.uid,new ActorView(scene,body));
        actors.get(body.uid)!.sync(body,1/60,f.player,0,undefined,body===f.player?now:undefined);
      }
      const loc=(id:string)=>actorGeometry(scene,id),art=loc(a.uid)!,glyph=cinderBowBash(a,art,bodies,loc,viewport,true);
      const floor=f.zones.find(z=>z.owner===a.uid&&z.kind==='tell-melee');tested.latest=f;
      pen.length=0;if(floor)tested.warningZone(floor);const on=pen.length;
      main.worldView.right=art.footX-73;pen.length=0;if(floor)tested.warningZone(floor);const off=pen.length;
      main.worldView.right=1280;
      samples.push({t,a:structuredClone(a),art,glyph,on,off});
    }
  }finally{sim.dispose();i.dispose();}
  return {samples,events};
}
it('炭窑实 J→R 第三刀仍打22；同拍可见弓臂替代近战老红盒，离屏原盒保留',()=>{
  const r=replay(heldRush),f=r.samples[168];
  expect(r.events.find(e=>e.moveId==='cinderbow-1'&&e.phase==='windup')?.tick).toBe(167);
  expect(r.events.find(e=>e.moveId==='ashen_step'&&e.type==='hit'&&e.targetId==='kiln/mob1')).toMatchObject({tick:168,amount:22});
  expect(f.a.action?.phase).toBe('startup');expect(f.art.frame).toBe(0);
  expect(f.glyph?.paths.length).toBeGreaterThanOrEqual(1);
  expect(f.on).toBe(0);expect(f.off).toBeGreaterThan(0);
});
it('真实接触被遮挡时保留原退路，提前一步撤出即可读有效弓臂；上下层随原画镜射',()=>{
  const near=replay(standing),out=replay([...standing,[204,'KeyA',true],[207,'KeyA',false]]);
  const visible=out.samples[206],hidden=near.samples[206];
  expect(visible.art.frame).toBe(2);expect(visible.glyph?.paths).toHaveLength(2);
  expect(visible.on).toBe(0);expect(visible.off).toBeGreaterThan(0);
  expect(hidden.glyph).toBeUndefined();expect(hidden.on).toBeGreaterThan(0);
  expect(near.events.find(e=>e.moveId==='cinderbow-1'&&e.type==='hit')).toMatchObject({tick:206,amount:11});
  expect(out.events.some(e=>e.moveId==='cinderbow-1'&&e.type==='hit')).toBe(false);
  expect(out.samples.some(r=>r.art.frame===3&&r.a.action?.phase==='active'&&r.glyph)).toBe(true);
  expect(out.samples.filter(r=>r.a.action?.phase==='recovery').every(r=>r.glyph===undefined)).toBe(true);
  for(const t of [168,206]){
    const {a,art}=out.samples[t];expect(needsCinderBowBash(a)).toBe(true);
    expect(needsCinderBowBash({...a,uid:'other-room/mob1'})).toBe(false);
    const l=cinderBowBash(a,art,[],()=>undefined,viewport,false)!;
    const r=cinderBowBash(a,{...art,dir:1},[],()=>undefined,viewport,false)!;
    for(let j=0;j<l.paths.length;j++)for(let k=0;k<l.paths[j].length;k++){
      expect(l.paths[j][k].x+r.paths[j][k].x).toBeCloseTo(2*art.footX,8);
      expect(l.paths[j][k].y).toEqual(r.paths[j][k].y);
    }
  }
  expect(out.samples.slice(0,163).every(r=>!r.glyph)).toBe(true);
});
