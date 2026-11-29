import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {mageReleaseSocket,MAGE_HEIGHT,phasedIndex} from '../../src/game/animation/mageRig';
import {localSocket,rigSheets} from '../../src/game/animation/rigSheets';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{TintModes:{MULTIPLY:1,FILL:2}}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({
  swordTrimRasterStatus:()=>({mode:'not-needed'}),bindSwordTrimRaster:()=>{},
}));

const raw=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url));
function renderProbe(){
  const s={x:0,y:0,depth:0,originX:0,originY:0,scale:0,flip:false,texture:{key:''},
    frame:{name:'',sourceIndex:0},setName(){return s;},setTexture(key:string,f:string|number){s.texture.key=key;return s.setFrame(f);},
    setFrame(f:string|number){s.frame.name=String(f);return s;},setOrigin(x:number,y:number){s.originX=x;s.originY=y;return s;},
    setScale(scale:number){s.scale=scale;return s;},setFlipX(flip:boolean){s.flip=flip;return s;},
    setPosition(x:number,y:number){s.x=x;s.y=y;return s;},setDepth(depth:number){s.depth=depth;return s;},
    setAlpha(){return s;},setTint(){return s;},setTintMode(){return s;},clearTint(){return s;},destroy(){}};
  const shadow={setName(){return shadow;},setDepth(){return shadow;},setPosition(){return shadow;},
    setScale(){return shadow;},setAlpha(){return shadow;},destroy(){}};
  let sprites=0;
  const scene={add:{sprite(x:number,y:number,key:string,f:string|number){sprites++;return s.setPosition(x,y).setTexture(key,f);},
    ellipse:()=>shadow},registry:{get:()=>true},sys:{settings:{key:'Dungeon'}}} as unknown as Phaser.Scene;
  return {scene,s,count:()=>sprites};
}
type Arm='right'|'left'|'manual'|'empty'|'air'|'cut'|'j';
const tick:Record<Arm,number>={right:0,left:120,manual:78,empty:0,air:12,cut:153,j:0};
function play(arm:Arm){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
  const c=new Campaign(JSON.parse(raw.toString()),null),room=c.currentRoom()!;
  expect([c.state.classId,c.state.level,c.state.difficulty,room.key,c.state.runCounter,c.currentBook().equipped[0]])
    .toEqual(['mage',1,'standard','path',1,'cinder_bolt']);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:'standard',width:room.width||1280,
    seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  sim.restore(c.checkpoint()!);
  const k=new InputController(new EventTarget() as Window),tap=(...keys:string[])=>{
    for(const key of keys)k.setKey(key,true);for(const key of keys.reverse())k.setKey(key,false);
  };
  const cast=tick[arm],move=arm==='j'?'mage_spark':'cinder_bolt';
  const art=renderProbe(),view=new ActorView(art.scene,sim.player);
  const tape:{t:number;e:CombatEvent}[]=[],shots=[],draw=[];
  const walk=arm==='manual'||arm==='left'||arm==='cut';
  try{
    for(let t=0;t<cast+74;t++){
      if(t===0&&walk){k.setKey('KeyD',true);k.setKey('KeyW',true);}
      if(t===(arm==='manual'?30:18)&&walk)k.setKey('KeyW',false);
      if(t===(arm==='manual'?48:arm==='left'?120:98)&&walk)k.setKey('KeyD',false);
      if(t===0&&arm==='air')tap('Space');
      if(t===cast)tap(...(arm==='j'?['KeyJ']:arm==='manual'?['KeyS','KeyQ']:arm==='left'||arm==='empty'?['KeyA','KeyQ']:['KeyQ']));
      const mp=sim.player.mana;
      sim.update(1/60,k.sample());const p=sim.player,events=sim.drainEvents();
      tape.push(...events.map(e=>({t,e})));
      const bolt=sim.snapshot.projectiles.find(s=>s.owner===p.uid&&s.kind==='bolt'&&s.element==='fire');
      if(bolt)shots.push({t,...bolt});
      view.sync(p,1/60,p,0,undefined,events);
      if(p.action?.id===move){
        const g=actorGeometry(art.scene,p.uid)!;
        expect(art.s.x).toBe(p.x);expect(art.s.y).toBe(p.y-p.z);
        expect(art.s.flip).toBe(g.dir===-1);
        expect(art.s.originY*512).toBe(g.originY);
        expect(g.gpuTexture).toBe(g.texture);expect(g.gpuFrame).toBe(String(g.frame));
        draw.push({t,time:sim.snapshot.time,x:p.x,y:p.y,z:p.z,dir:g.dir,phase:p.action.phase,id:move,
          mp:p.mana,newlyPaid:mp-p.mana,inv:p.invulnerable,cd:p.cooldowns[move]||0,
          clip:g.clip,atlas:g.gpuTexture.split(':').at(-1),frame:g.frame,origin:[g.originX,g.originY],emit:g.emit,tip:g.tip});
      }
    }
    expect(art.count()).toBe(1);
  }finally{view.destroy();k.dispose();sim.dispose();}
  const chosen=tape.filter(({e})=>e.actorId==='player'&&e.moveId===move);
  return {draw,tape,shots,cast:chosen.find(({e})=>e.phase==='strike'),release:chosen.find(({e})=>e.type==='projectile'&&e.phase==='release'),
    hits:chosen.filter(({e})=>e.type==='hit').map(({e})=>[e.targetId,e.amount,e.dir,!!e.data?.secondary]),
    interrupted:chosen.find(({e})=>e.phase==='interrupted')};
}
const labels=(r:ReturnType<typeof play>['draw'])=>Array.from(new Set(r.map(a=>a.phase+':'+a.atlas+'/'+a.frame)));
it('Q keyframe finger keeps the original bolt origin bit for bit',()=>{
  const before=rigSheets.mage.firebolt;
  expect(mageReleaseSocket('cinder_bolt')).toEqual(localSocket({sheet:before,index:phasedIndex(before,'active',0),physicalZ:false},'emit',MAGE_HEIGHT));
});
it.each([
  ['right',1,[['path/mob0',38,1,false],['path/mob0',3,1,true]]],
  ['left',-1,[['path/mob0',47,-1,false],['path/mob0',3,-1,true]]],
  ['manual',1,[['path/mob1',38,1,false],['path/mob1',3,1,true]]],
  ['empty',-1,[]],
] as const)('标准首房配对 %s：真实张掌时才同拍出弹，画脚和实际弹道都钉在原位',(arm,dir,hits)=>{
  const a=play(arm),cast=a.cast!,shot=a.release!,f=a.draw.find(f=>f.t===cast.t)!;
  expect(shot.t).toBe(cast.t);
  expect(f.dir).toBe(dir);
  expect(a.draw[0].newlyPaid).toBeCloseTo(10,8);
  expect(a.draw[0].cd).toBeCloseTo(2.7,8);
  expect(f).toMatchObject({phase:'active',clip:'cinder-cast',atlas:'ward',frame:1,origin:[229.95,448]});
  expect(f.emit.x).toBeCloseTo(shot.e.x!,11);
  expect(f.emit.y).toBeCloseTo(shot.e.y!-shot.e.z!,11);
  expect(a.draw.every(d=>d.origin[1]===448&&d.z===0)).toBe(true);
  expect(labels(a.draw)).toEqual(['startup:ward/0','startup:chain/0','active:ward/1','recovery:ward/2','recovery:guard/2']);
  expect(a.shots.length).toBeGreaterThan(0);
  expect(a.shots.every(s=>!!s.manualLane===(arm==='manual'))).toBe(true);
  expect(a.hits).toEqual(hits);
});
it('真实受击打断已付费 Q 时只看到预备；没有实际放弹或主动火姿',()=>{
  const a=play('cut');
  expect(a.draw[0].newlyPaid).toBeCloseTo(10,8);
  expect(a.interrupted).toBeDefined();
  expect(a.release).toBeUndefined();
  expect(a.cast).toBeUndefined();
  expect(a.shots).toEqual([]);
  expect(a.draw.every(f=>f.phase==='startup'||f.atlas==='hurt')).toBe(true);
  expect(a.tape.some(({e})=>e.type==='hit'&&e.moveId==='thornhound-0'&&e.targetId==='player'&&e.amount===18)).toBe(true);
});
it('真实空中 Q 收腿→张掌→收腿，普通J仍保留旧身体，空中弹口仍在实际高度',()=>{
  const air=play('air'),j=play('j');
  const f=air.draw.find(f=>f.t===air.cast!.t)!;
  expect(f.z).toBeGreaterThan(55);
  expect(f).toMatchObject({phase:'active',clip:'cinder-cast',atlas:'ward',frame:1,origin:[229.95,448]});
  expect(labels(air.draw)).toEqual(['startup:jump/1','active:ward/1','recovery:jump/2']);
  expect(air.draw.every(frame=>frame.origin[1]===(frame.phase==='startup'?379.35:448))).toBe(true);
  expect(f.emit.x).toBeCloseTo(air.release!.e.x!,11);expect(f.emit.y).toBeCloseTo(air.release!.e.y!-air.release!.e.z!,11);
  const first=j.draw.find(f=>f.t===j.cast!.t)!;
  expect(first).toMatchObject({atlas:'firebolt',frame:1,clip:'firebolt'});
  expect(j.draw.every(f=>f.atlas==='firebolt')).toBe(true);
  expect(j.hits).toEqual([['path/mob0',19,1,false]]);
});
