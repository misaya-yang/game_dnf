import {expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import type {ActorViewState,ClassId} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{TintModes:{MULTIPLY:0,FILL:1}}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({bindSwordTrimRaster(){},swordTrimRasterStatus:()=>null}));

function watch(initial:ActorViewState,key:string){
 const item=(key='',frame:string|number=0)=>{
  const obj={texture:{key},frame:{name:frame,sourceIndex:0},
   setTexture(key:string,frame:string|number){this.texture.key=key;this.frame.name=frame;return proxy;},
   setFrame(frame:string|number){this.frame.name=frame;return proxy;}};
  const proxy=new Proxy(obj,{get:(o,k,r)=>Reflect.has(o,k)?Reflect.get(o,k,r):()=>proxy});
  return proxy;
 };
 const scene={game:{renderer:null},sys:{settings:{key}},registry:{get:()=>true},
  add:{sprite:(_x:number,_y:number,k:string,f:string|number)=>item(k,f),ellipse:()=>item()}} as unknown as Phaser.Scene;
 const view=new ActorView(scene,initial);
 return (a:ActorViewState)=>{
  view.sync(a,1/60);
  const g=actorGeometry(scene,a.uid)!;
  return {pose:g.clip,frame:g.frame,sheet:g.texture.split(':').at(-1)!,socket:[g.hand.x,g.hand.y,g.tip.x,g.tip.y],
   foot:[g.footX,g.footY],dir:g.dir,submitted:[view.sprite.texture.key,view.sprite.frame.name]};
 };
}
const walk=[ [0,'KeyD',true],[84,'KeyD',false],[94,'KeyW',true],[118,'KeyW',false],
 [129,'KeyA',true],[150,'KeyA',false],[158,'KeyJ',true],[159,'KeyJ',false],
 [205,'Space',true],[206,'Space',false],[285,'KeyD',true],[675,'KeyD',false] ] as const;
function replay(classId:ClassId,battle=false){
 const c=Campaign.newGame(classId,'standard',null);expect(c.state.route).toBe('town');
 if(battle){expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);}
 const stage=battle?c.currentRoom()!:c.currentTown(),s=new CombatSystem({player:c.getLoadout(),enemies:battle?c.spawns():[],
  width:stage.width??1280,difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:battle?{x:176,y:445}:c.state.townPosition}),k=new InputController(new EventTarget() as Window);
 const town=watch(s.player,battle?'Dungeon':'Town'),combat=watch(s.player,'Dungeon'),out=[];
 try{for(let t=0;t<(battle?169:692);t++){
  for(const [i,key,on] of walk)if(i===t)k.setKey(key,on);
  const x=s.player.x,y=s.player.y;s.update(1/60,k.sample());const p=s.player;
  if(!battle)c.setTownPosition(p.x,p.y);
  out.push({t,moved:Math.hypot(p.x-x,p.y-y),x:p.x,y:p.y,z:p.z,act:p.action?.id,source:p.pose,render:town(p),combat:combat(p)});
 }}finally{k.dispose();s.dispose();}
 return out;
}
it('守火庭真实走停：双向低步、停/顶墙均直立，不以静帧在地上滑',()=>{
 const a=replay('swordsman'),forward=a.filter(v=>v.t<80),back=a.filter(v=>v.t>=132&&v.t<148);
 const poses=(x:typeof a)=>new Set(x.map(({render:g})=>g.sheet+'/'+g.frame));
 const gait=new Set(['run/0','run/4','recover/2','recover/3']);
 expect(poses(forward)).toEqual(gait);expect(poses(back)).toEqual(gait);
 expect(forward.every(v=>v.moved>0&&v.render.pose==='town_walk'&&v.render.dir===1)).toBe(true);
 expect(back.every(v=>v.moved>0&&v.render.pose==='town_walk'&&v.render.dir===-1)).toBe(true);
 expect(forward.some(v=>v.combat.sheet==='run'&&(v.combat.frame===3||v.combat.frame===7))).toBe(true);
 expect(a[84].moved).toBe(0);expect(a[84].render).toMatchObject({pose:'town_idle',sheet:'idle'});
 const wall=a.find(v=>v.t>300&&v.t<675&&v.x===1842&&v.moved===0)!;
 expect(wall).toMatchObject({source:'run',render:{pose:'town_idle',sheet:'idle'}});
 expect(a.every(v=>v.render.foot[0]===v.x&&v.render.foot[1]===v.y-v.z)).toBe(true);
});
it('真施法/攻击/跳跃、法师与实际首章仍沿完整原动作，不借城镇帧改判定',()=>{
 const town=replay('swordsman'),path=replay('swordsman',true),mage=replay('mage');
 expect(town.some(v=>v.act==='ground_1')).toBe(true);expect(town.some(v=>v.z>0)).toBe(true);
 expect(town.filter(v=>v.act||v.z>.50).every(v=>JSON.stringify(v.render)===JSON.stringify(v.combat))).toBe(true);
 expect(path.some(v=>v.combat.sheet==='run'&&v.combat.frame===7)).toBe(true);
 expect([path,mage].every(a=>a.every(v=>JSON.stringify(v.render)===JSON.stringify(v.combat)))).toBe(true);
});
