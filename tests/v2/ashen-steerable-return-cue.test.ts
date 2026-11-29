import {describe,expect,it,vi} from 'vitest';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {Effects as EffectSystem} from '../../src/game/combat/Effects';
import {content} from '../../src/data/content';
import type {ActorViewState,ProjectileViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));

const wave:ProjectileViewState={id:1,owner:'player',team:'player',kind:'wave',element:'sword',x:490,y:510,z:50,
 radius:13,life:.54,duration:.8,dir:1,color:'#83e6df',vx:620,vy:0,returning:false,steerableReturn:true};
function render(shot:ProjectileViewState,effects:boolean,player:{x:number;y:number;z:number}){
 let color=0; const lines:number[][]=[],sprite:Array<[string,unknown[]]>=[],styles:number[][]=[];
 const im=new Proxy({},{get:(_,key)=>(...args:unknown[])=>{sprite.push([String(key),args]);return im;}});
 const rec=new Proxy({},{get:(_,key)=>{
  if(key==='lineStyle')return (width:number,c:number,alpha:number)=>{color=c;styles.push([width,c,alpha]);return rec;};
  if(key==='moveTo'||key==='lineTo')return (x:number,y:number)=>{lines.push([color,x,y]);return rec;};
  return ()=>rec;
 }});
 const f=Object.assign(Object.create(CombatEffects.prototype),{ink:rec,trail:rec,latest:{player},settings:{effects,reducedFlash:true},shots:new Map(),returnBodies:new Map(),scene:{add:{graphics:()=>rec}},image:()=>im});
 const ids=new Set<number>();f.drawShot(shot,ids,0);return {ids,lines,sprite,styles};
}
const pts=(lines:number[][],c:number)=>lines.filter(p=>p[0]===c).map(p=>p.slice(1));
describe('雁回川的活剑气能提醒去程、折返与换纵深',()=>{
 it('低友效描出实际飞体且可区分折返；角色换纵深转向而非画虚线预报',()=>{
   const up={x:230,y:440,z:0},down={x:230,y:560,z:0};
   const out=render(wave,false,up);
   expect(out.ids.size).toBe(0);
   expect(pts(out.lines,0x8bc8c2)).toEqual([[486,452],[493,460],[486,468]]);
   const shot={...wave,returning:true}; // on reversal frame velocity is still outward
   const on=pts(render(shot,false,up).lines,0xcebcf3),off=pts(render(shot,false,down).lines,0xcebcf3);
   expect(on).toHaveLength(6);expect(off).toHaveLength(6);
   expect(on[4][0]).toBeLessThan(490);
   expect(on[4][1]).toBeLessThan(off[4][1]);
   const full=render(wave,true,up);expect(full.ids.has(1)).toBe(true);
   expect(full.sprite).toContainEqual(['setPosition',[490,460]]);
   const size=full.sprite.find(q=>q[0]==='setDisplaySize')![1] as number[];
   expect(size[0]).toBeCloseTo(27.56,10);expect(size[1]).toBeCloseTo(36.14,10);
   expect(pts(full.lines,0xdaeee2)).toHaveLength(7);
   const straight=render({...wave,steerableReturn:undefined},false,up);
   expect(pts(straight.lines,0x8bc8c2)).toEqual([]);
   expect(pts(straight.lines,0xcebcf3)).toEqual([]);
   expect(pts(straight.lines,0xa4ded5)).toHaveLength(6);
 });
 it('向游戏画面只标识雁回川，不把同色直线剑气或回收护身误标为可搬路',()=>{
   const p={uid:'player',team:'player',x:150,y:445,z:0,dead:false} as ActorViewState;
   const arena={player:p,enemies:[],width:1280,emit:()=>{}} as unknown as ConstructorParameters<typeof EffectSystem>[0];
   const fx=new EffectSystem(arena);
   for(const [move,returning,kind] of [['returning_wave',true,'wave'],['reed_wave',false,'wave'],['swallow_blades',true,'blades']] as const)
    fx.shoot({kind,origin:{x:150,y:445,z:50},face:1,speed:620,range:480,radius:14,returning,
     hit:{attacker:p,move,amount:70,poise:26,dir:1,element:'sword'}});
   expect(fx.projectiles.map(p=>p.steerableReturn)).toEqual([true,undefined,undefined]);
   expect(content.skills.returning_wave.description).toContain('看见剑气回头再换纵深');
 });
});

describe('低友效仍显示正在通过该纵深的非往返剑波',()=>{
 it('忠于已有合法一线潮的实际高度、方向和存续，不追加地面信号',()=>{
   // Archived standard run-2 input, not a forecast cursor or an effect event.
   const p={x:176,y:521.620666666666,z:0};
   const low:ProjectileViewState={...wave,id:3,x:361.50493827160494,y:p.y,z:52.990498866213144,
     vx:690,vy:0,radius:17,steerableReturn:undefined,rotation:0};
   const sampled=render(low,false,p);
   expect(sampled.ids.size).toBe(0);
   expect(sampled.sprite).toEqual([]);
   expect(sampled.styles).toEqual([[4.6,0x1a272c,.90],[2.3,0xa4ded5,.77]]);
   const projected=low.y-low.z,xy=pts(sampled.lines,0xa4ded5);
   expect(xy[0][1]).toBeCloseTo(projected-17);
   expect(xy[5][1]).toBeCloseTo(projected+17);
   expect(Math.max(...xy.map(p=>p[0]))).toBeCloseTo(low.x+17*.35);
   const left=pts(render({...low,vx:-690,dir:-1,rotation:Math.PI},false,p).lines,0xa4ded5);
   expect(left[3][0]).toBeLessThan(low.x);expect(left[0][1]).toBeCloseTo(projected+17);
   // Full effects keep their original stock wave, depth, projection and rotation.
   const on=render(low,true,p);
   expect(on.lines).toEqual([]);expect(on.ids.has(3)).toBe(true);
   expect(on.sprite).toContainEqual(['setPosition',[low.x,projected]]);
   expect(on.sprite).toContainEqual(['setDepth',[1000+low.y+.3]]);
   expect(on.sprite).toContainEqual(['setVisible',[true]]);
   const enemy=render({...low,team:'enemy'},false,p);
   expect(enemy.lines).toEqual([]);expect(enemy.ids.has(3)).toBe(true);
   expect(enemy.sprite).toContainEqual(['setVisible',[true]]);
   expect(render({...low,element:'arcane'},false,p).lines).toEqual([]);
 });
});
