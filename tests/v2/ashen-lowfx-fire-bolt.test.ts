import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatSnapshot,ProjectileViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));
const dt=1/60,config=(effects:boolean)=>({effects,reducedFlash:true,reducedShake:true,muted:true});
function graphics(){
  const ops:Array<[string,...unknown[]]>=[];
  const g=new Proxy({},{
    get(_target,method){
      if(method==='clear')return ()=>{ops.length=0;};
      return (...args:unknown[])=>{ops.push([String(method),...args]);return g;};
    },
  });
  return {g,ops,circles:()=>ops.filter(x=>x[0]==='fillCircle')};
}
function setup(){
  const ink=graphics(),ground=graphics(),trail=graphics(),warning=graphics(),images=new Map<object,boolean>();
  const image=()=>{
    const im={setTexture(){return im;},setActive(v:boolean){if(!v)images.delete(im);return im;},setVisible(v:boolean){images.set(im,v);return im;},
      setPosition(){return im;},setDisplaySize(){return im;},setRotation(){return im;},setOrigin(){return im;},setFlip(){return im;},
      setTint(){return im;},setBlendMode(){return im;},setDepth(){return im;},setAlpha(){return im;}};
    return im;
  };
  const explode=vi.fn();
  const renderer=Object.assign(Object.create(CombatEffects.prototype),{
    ink:ink.g,ground:ground.g,trail:trail.g,warning:warning.g,shots:new Map(),fields:new Map(),free:[],arcs:[],stamps:[],
    trapBursts:[],dashContacts:[],settings:config(false),image,emit:{preUpdate(){},killAll(){},explode},
    scene:{registry:{set(){}}}
  }) as CombatEffects;
  return {renderer,ink,ground,trail,warning,images,explode};
}
function play(){
  const raw=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url),'utf8');
  const c=new Campaign(JSON.parse(raw),null),s=c.state;
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,difficulty:s.difficulty,
    spawn:{x:176,y:445},seed:s.runCounter+17});
  sim.restore(s.run!.checkpoint!);
  return sim;
}
const circles=(b:ProjectileViewState)=>{
  const p=[b.x,b.y-b.z],r=b.radius*.6;
  return [['fillCircle',...p,r],['fillCircle',...p,r*.65]];
};

describe('关闭友方技能特效后，仅点星和灯芯火保留真实弹头',()=>{
  it.each([['KeyQ',false,'cinder_bolt',12,38],['KeyQ',true,'cinder_bolt',8,0],['KeyJ',false,'mage_spark',10,19]] as const)
  ('真实首房 %s 左侧 %s：只按实际飞行投影画，命中或落空同一拍清掉',(key,left,move,count,amount)=>{
    const s=setup(),sim=play(),keys=new InputController(new EventTarget() as Window);
    let drawn=0,last=0;const damage:number[]=[],endTicks:number[]=[];
    try{
      for(let i=0;i<70;i++){
        if(i===24){
          if(left)keys.setKey('KeyA',true);
          keys.setKey(key,true);keys.setKey(key,false);
          if(left)keys.setKey('KeyA',false);
        }
        sim.update(dt,keys.sample());const events=sim.drainEvents(),snap=sim.snapshot;
        s.renderer.consume(events);s.renderer.sync(snap,dt);
        const shots=snap.projectiles.filter(b=>b.team==='player'&&b.kind==='bolt'&&b.element==='fire');
        expect(s.ink.circles()).toEqual(shots.flatMap(circles));
        expect(s.images.size).toBe(0);
        expect(s.trail.ops).toEqual([]);
        expect(s.explode).not.toHaveBeenCalled();
        if(shots.length){drawn++;last=i;}
        if(events.some(e=>e.type==='hit'&&e.moveId===move&&!e.data?.secondary)){
          expect(shots).toHaveLength(0);
          expect(s.ink.circles()).toEqual([]);
          endTicks.push(i);
          damage.push(...events.filter(e=>e.type==='hit'&&e.moveId===move&&!e.data?.secondary).map(e=>e.amount!));
        }
      }
      expect(drawn).toBe(count);
      expect(damage).toEqual(amount?[amount]:[]);
      expect(endTicks).toEqual(amount?[last+1]:[]);
    }finally{sim.dispose();keys.dispose();}
  });
  it('中途切回全效不重画低效头；关闭时原敌弹保持可见、霜针/火珠仍隐，剑波不产生火弹圆头',()=>{
    const s=setup(),sim=play();
    const snap=structuredClone(sim.snapshot),t=snap.time;
    sim.dispose();
    const shot:ProjectileViewState={id:24,team:'player',owner:'player',element:'fire',kind:'bolt',
      x:330,y:440,z:59,vx:660,vy:0,radius:10,life:.5,duration:1,dir:1,color:'#ffad72'};
    const all=(frame:number,shots:ProjectileViewState[]):CombatSnapshot=>({...snap,time:t+dt*frame,projectiles:shots});
    const control=[{...shot,id:25,kind:'enemy-bolt',owner:'foe',team:'enemy' as const},
      {...shot,id:26,element:'frost' as const},{...shot,id:27,kind:'wave',element:'sword' as const},
      {...shot,id:28,kind:'orb'}];
    s.renderer.sync(all(1,[shot,...control]),dt);
    expect(s.ink.circles()).toEqual(circles(shot));
    expect([...s.images.values()]).toEqual([true,false,false]);
    s.renderer.configure(config(true));
    s.renderer.sync(all(2,[shot,...control]),dt);
    expect(s.ink.circles()).toEqual([]);
    expect([...s.images.values()]).toEqual([true,true,true,true,true]);
    s.renderer.configure(config(false));
    s.renderer.sync(all(3,[shot,...control]),dt);
    expect(s.ink.circles()).toEqual(circles(shot));
    expect([...s.images.values()]).toEqual([true,false,false]);
    s.renderer.sync(all(4,control),dt);
    expect(s.ink.circles()).toEqual([]);
    expect(s.trail.ops).toEqual([]);
  });
});
