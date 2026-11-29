import {describe,expect,it,vi} from 'vitest';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {currentBellDanger} from '../../src/game/vfx/bellWarning';
import {ritualTimeline} from '../../src/game/ai/rituals';
import {content} from '../../src/data/content';
import type {ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));
const x=910,y=440;
const p=(kind:'ritual-ring'|'ritual-circle',delay:number,id=8):ZoneViewState=>({
  id,owner:'chief/chief',team:'enemy',kind,element:'arcane',x,y,radius:kind==='ritual-ring'?275:149,depth:kind==='ritual-ring'?82:78,
  width:550,dir:-1,life:delay+.26,delay,duration:delay+.26,progress:0,active:delay<=0,color:'#e68080',
  bellRead:{x,y,radius:149*.82,depth:78*.82,eligible:true}
});
function cv(z:ZoneViewState,flash=true){
 const screen:Array<[string,...number[]]>=[];
 const ctx=new Proxy({}, {get(_,n){return (...v:number[])=>{screen.push([String(n),...v]);return ctx}}});
 const fx=Object.assign(Object.create(CombatEffects.prototype),{warning:ctx,settings:{effects:false,reducedFlash:flash}});
 fx.drawBellRead(z);
 return screen;
}
describe('钟圣外钟的青色虚边标得是真反击资格，而不是外环整片安全区',()=>{
 it('只画小钟心真实边界，尺寸和两外圈红色警告分开',()=>{
  const z=p('ritual-ring',.6);
  const rendered=cv(z);
  const strokes=rendered.filter(k=>k[0]==='lineStyle');
  expect(strokes).toHaveLength(10);
  expect(strokes.every(k=>k[1]===1.85&&k[2]===0x8ccfc5&&k[3]===.58)).toBe(true);
  const pts=rendered.filter(k=>['moveTo','lineTo'].includes(k[0]));
  expect(pts).toHaveLength(60);
  for(const [_,cx,cy] of pts)expect(Math.hypot((cx-x)/(149*.82),(cy-y)/(78*.82))).toBeCloseTo(1);
  const phases=ritualTimeline('bells',{x,y},{x,y},1280,1,[],2);
  for(const b of phases.filter(b=>b.kind==='ring')){
   expect(Math.max((149*.82)/b.radius,(78*.82)/b.depth)).toBeLessThan(.88);
  }
 });
 it('内钟、已敲击、读错前拍或太远未来都不叠反击线',()=>{
  const z=p('ritual-ring',.6);
  expect(cv(p('ritual-circle',.4))).toEqual([]);
  expect(cv(p('ritual-ring',0))).toEqual([]);
  expect(cv(p('ritual-ring',1.35))).toEqual([]);
  expect(cv({...z,bellRead:{...z.bellRead!,eligible:false}})).toEqual([]);
  expect(cv({...z,bellRead:undefined})).toEqual([]);
  expect(currentBellDanger([z,p('ritual-circle',.4,9)],'chief/chief')).toBe(9);
  expect(content.bosses.bellsaint.counter).toContain('青色虚线');
 });
});
