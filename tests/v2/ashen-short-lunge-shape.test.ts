import {describe,expect,it} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {forms,groundChain,activeEnd,rootAt,canCancel} from '../../src/game/combat/motions';
import {skillMotion} from '../../src/game/combat/Arts';
import {sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {localSocket} from '../../src/game/animation/rigSheets';
import {shotEntry} from '../../src/game/combat/collision';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import type {CombatEvent,Direction} from '../../src/shared/types';

const dt=1/60,base=currentLoadout(freshState('swordsman'));
type Options={dir?:Direction;x?:number;y?:number;dx?:number;dy?:number;wrong?:boolean;stagger?:boolean;follow?:boolean};
function run(o:Options={}){
 const dir=o.dir??1,face=o.wrong?-dir:dir,spawn={x:o.x??450,y:o.y??445};
 const sim=new CombatSystem({player:base,width:1280,difficulty:'standard',spawn,
    enemies:[{id:'wood',definition:{...content.enemies.rootguard,speed:0,moves:[]},x:spawn.x+dir*(o.dx??50),y:spawn.y+(o.dy??0),pack:0}]});
 const p=sim.player,e=sim.enemies[0],k=new InputController(new EventTarget() as Window),seen:CombatEvent[]=[],capture:any[]=[];
 p.dir=dir;e.dir=dir===1?-1:1;
 const step=()=>{
   sim.update(dt,k.sample());const ev=sim.drainEvents();seen.push(...ev);
   const h=ev.find(z=>z.type==='hit'&&z.targetId==='wood'&&z.moveId==='sword_lunge');
   const draw=sampleSword(p,0),toWorld=({x,z}:{x:number;z:number})=>({x:p.x+p.dir*x,y:p.y,z:p.z+z});
   const a=toWorld(localSocket(draw,'hand',SWORD_HEIGHT)),b=toWorld(localSocket(draw,'tip',SWORD_HEIGHT));
   capture.push({t:sim.snapshot.time,x:p.x,dx:(e.x-p.x)*face,y:p.y,st:p.stamina,inv:p.invulnerable,h,action:p.action,
     painted:!!h&&Number.isFinite(shotEntry(a,b,e,3)),frame:draw.index,clip:draw.sheet.id});
 };
 const chord=(axis:Direction,key:string)=>{
  const a=axis>0?'KeyD':'KeyA';
  k.setKey(a,true);k.setKey(key,true);k.setKey(key,false);k.setKey(a,false);
 };
 chord(face as Direction,'KeyI');step();
 if(o.stagger){
  for(let j=0;j<2;j++)step();
  sim.hit(p,{attacker:e,move:'shield-interrupt',amount:26,poise:18,dir:e.dir,element:'physical',parryable:true});
 }
 let followed=false;
 for(let i=0;i<54;i++){
   if(o.follow&&!followed&&sim.snapshot.time>.26){followed=true;chord(e.x>p.x?1:-1,'KeyJ');}
   step();
 }
 const start=seen.find(z=>z.actorId==='player'&&z.phase==='start')!;
 const hits=seen.filter(z=>z.type==='hit'&&z.targetId==='wood'&&z.moveId==='sword_lunge');
 const ret={x:p.x,y:p.y,h:p.hp,baseX:capture[0].x,first:capture[0],capture,hits,seen,start};
 k.dispose();sim.dispose();return ret;
}
describe('踏云穿短突刺的画与位置同相，原盾规则仍在',()=>{
 it.each([1,-1] as const)('先见同侧刀接盾，再穿到背面，方向%s',dir=>{
  const q=run({dir});
  expect(q.start).toMatchObject({moveId:'sword_lunge',dir,data:{startup:.086,active:.09,recovery:.16}});
  expect(q.first.st).toBe(base.stats.maxStamina-6);
  expect(q.hits).toHaveLength(1);expect(q.hits[0].data).toMatchObject({blocked:true,opening:false,impact:'guard'});
  expect(q.hits[0].time-q.start.time).toBeCloseTo(.1,8);
  const paint=q.capture.find(x=>x.h);
  expect(paint).toMatchObject({painted:true,clip:'attack_03',frame:1});
  expect(q.capture.every(x=>x.inv===0)).toBe(true);
  expect((q.x-q.baseX)*dir).toBeCloseTo(90,7);
  expect(q.capture.at(-1)?.dx).toBeLessThan(-20);
 });
 it('远端仍有真实接触、侧偏和背面不触及',()=>{
  const f=run({dx:171});expect(f.hits).toHaveLength(1);
  expect(f.hits[0].data?.blocked).toBe(true);
  expect(run({dx:50,dy:48}).hits).toHaveLength(0);
  expect(run({dx:50,wrong:true}).hits).toHaveLength(0);
 });
 it('未中途被打断时自由走完90，双角依法裁足点而不借刀伤',()=>{
  for(const [dir,x,y,end] of [[1,1220,332,1242],[-1,60,566,38]] as const) {
   const air=run({dir,x,y,dx:-76});
   expect(air.x).toBeCloseTo(end,8);expect(air.y).toBe(y);expect(air.hits).toHaveLength(0);
  }
  const pass=run({dx:380});expect(pass.x-pass.baseX).toBeCloseTo(90,8);expect(pass.hits).toHaveLength(0);
 });
 it('前摇被敌招打断时仍支付6，不出偷跑的刀；晚取消仍交由手动反向',()=>{
  const h=run({stagger:true});
  expect(h.first.st).toBe(base.stats.maxStamina-6);expect(h.hits).toHaveLength(0);
  expect(h.seen.some(q=>q.actorId==='player'&&q.moveId==='sword_lunge'&&q.phase==='interrupted')).toBe(true);
  const turn=run({follow:true});
  expect(turn.seen.some(q=>q.moveId==='sword_lunge'&&q.phase==='cancel')).toBe(true);
  expect(turn.seen.find(q=>q.actorId==='player'&&q.type==='action'&&q.phase==='start'&&q.moveId!=='sword_lunge')?.dir).toBe(-1);
 });
 it('三段J、空中重刺、技能踏星穿月的源位移及短刺取消阈值不受影响',()=>{
  const moon=skillMotion(content.skills.moon_thrust,base,false);
  for(const [m,press] of [[groundChain[2],.82],[forms.aerial,.82],[moon,.08]] as const){
    expect(rootAt(m,m.startup)).toBeCloseTo(m.travel*press,9);
    expect(rootAt(m,activeEnd(m))).toBeCloseTo(m.travel,9);
  }
  const m=forms.lunge;
  expect(rootAt(m,m.startup)).toBeCloseTo(90*.32,9);
  expect(rootAt(m,activeEnd(m))).toBeCloseTo(90,9);
  expect(canCancel(m,m.startup+.065,true,'light',false)).toBe(false);
  expect(canCancel(m,m.startup+.070,true,'light',false)).toBe(true);
  expect(canCancel(m,m.startup+.139,false,'light',false)).toBe(false);
  expect(canCancel(m,m.startup+.144,false,'light',false)).toBe(true);
 });
});
