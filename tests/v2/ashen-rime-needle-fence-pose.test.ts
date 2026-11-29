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
type Trial='neutral'|'pairFence'|'hound'|'north'|'air'|'mirror'|'cut';
const pts:Record<Trial,{walk:number;depth?:number;cast:number;aim?:'KeyW'|'KeyS';jump?:number;coat?:number}>={
  neutral:{walk:24,depth:18,cast:205},pairFence:{walk:24,depth:18,cast:205,aim:'KeyS'},
  hound:{walk:94,cast:111,aim:'KeyS'},north:{walk:94,cast:111,aim:'KeyW'},
  air:{walk:94,cast:111,aim:'KeyS',jump:102},mirror:{walk:0,cast:26,aim:'KeyS',coat:0},
  cut:{walk:98,depth:-18,cast:153,aim:'KeyS'},
};
const mirrorRaw=readFileSync(new URL('./fixtures/first-mage-greyharbor-mirror-choice.raw.json',import.meta.url));
function play(trial:Trial){
  const room2=trial==='mirror',fixture=room2?mirrorRaw:raw,plan=pts[trial];
  expect(createHash('sha256').update(fixture).digest('hex')).toBe(room2?
    'e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591':
    'ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
  const c=new Campaign(JSON.parse(fixture.toString()),null);
  if(room2){
    expect([c.state.classId,c.state.level,c.state.route,c.state.quests.q1]).toEqual(['mage',4,'town','complete']);
    expect(c.learn('ice_mirror',4)).toBe(true);
    const s=c.currentTown().peoplePositions.scribe;
    c.setTownPosition(s.x,s.y);expect(c.acceptQuest('q2','scribe')).toBe(true);
    expect(c.enterDungeon('belltower','standard')).toBe(true);
  }
  const room=c.currentRoom()!;
  expect([c.state.classId,c.state.level,c.state.difficulty,room.key,c.currentBook().equipped[1]])
    .toEqual(['mage',room2?4:1,'standard',room2?'market':'path','rime_bolt']);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:'standard',width:room.width||1280,
    seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  if(c.checkpoint())sim.restore(c.checkpoint()!);
  const k=new InputController(new EventTarget() as Window),tap=(...keys:string[])=>{
    for(const key of keys)k.setKey(key,true);for(const key of keys.reverse())k.setKey(key,false);
  };
  const art=renderProbe(),view=new ActorView(art.scene,sim.player),tape:{t:number;e:CombatEvent}[]=[],steps=[],draw=[];
  const depth=plan.depth||0,depthKey=depth>0?'KeyS':'KeyW';
  try{
    if(plan.walk)k.setKey('KeyD',true);
    if(depth)k.setKey(depthKey,true);
    for(let t=0;t<plan.cast+91;t++){
      if(t===plan.walk)k.setKey('KeyD',false);
      if(t===Math.abs(depth))k.setKey(depthKey,false);
      if(t===plan.jump)tap('Space');
      if(t===plan.coat)tap('KeyC');
      if(t===plan.cast)tap(...(plan.aim?[plan.aim,'KeyE']:['KeyE']));
      const before={mp:sim.player.mana,x:sim.player.x,y:sim.player.y,z:sim.player.z};
      sim.update(1/60,k.sample());const p=sim.player,events=sim.drainEvents(),s=sim.snapshot;
      tape.push(...events.map(e=>({t,e})));
      steps.push({t,before,x:p.x,y:p.y,z:p.z,mp:p.mana,cd:p.cooldowns.rime_bolt||0,
        coat:p.statuses.wardTime||0,inv:p.invulnerable,
        shots:s.projectiles.map(b=>({...b})),zones:s.zones.map(z=>({...z})),
        enemies:s.enemies.map(e=>({id:e.uid,x:e.x,y:e.y,z:e.z,hp:e.hp,action:e.action?.id,pose:e.pose,stagger:e.stagger,frost:e.statuses.skillFrost||0}))});
      view.sync(p,1/60,p,0,undefined,events);
      if(p.action?.id==='rime_bolt'){
        const g=actorGeometry(art.scene,p.uid)!;
        expect(art.s.x).toBe(p.x);expect(art.s.y).toBe(p.y-p.z);
        expect(art.s.flip).toBe(g.dir===-1);
        expect(art.s.originY*512).toBe(g.originY);
        expect(g.gpuTexture).toBe(g.texture);expect(g.gpuFrame).toBe(String(g.frame));
        draw.push({t,time:s.time,x:p.x,y:p.y,z:p.z,dir:g.dir,phase:p.action.phase,variant:p.action.variant,coat:p.statuses.wardTime||0,
          mp:p.mana,newlyPaid:before.mp-p.mana,inv:p.invulnerable,cd:p.cooldowns.rime_bolt||0,
          clip:g.clip,atlas:g.gpuTexture.split(':').at(-1),frame:g.frame,origin:[g.originX,g.originY],hand:g.hand,emit:g.emit,tip:g.tip});
      }
    }
    expect(art.count()).toBe(1);
  }finally{view.destroy();k.dispose();sim.dispose();}
  const e=tape.filter(({e})=>e.actorId==='player'&&e.moveId==='rime_bolt');
  const cast=e.find(({e})=>e.phase==='strike'),start=e.find(({e})=>e.phase==='start');
  const shot=e.find(({e})=>e.type==='projectile'&&e.phase==='release');
  const wall=e.find(({e})=>e.type==='zone'&&e.kind==='ice-fence'&&e.phase==='mark');
  const shatter=e.find(({e})=>e.type==='zone'&&e.kind==='ice-fence'&&e.phase==='shatter');
  const hits=e.filter(({e})=>e.type==='hit').map(({t,e})=>[t,e.targetId,e.amount,e.x,e.y,e.z]);
  return {tape,steps,draw,cast,start,shot,wall,shatter,hits,interrupted:e.find(({e})=>e.phase==='interrupted')};
}
const at=(r:ReturnType<typeof play>,t:number)=>r.draw.find(f=>f.t===t)!;
const tags=(r:ReturnType<typeof play>)=>Array.from(new Set(r.draw.map(f=>f.phase+':'+f.atlas+'/'+f.frame)));
const angle=(f:ReturnType<typeof at>)=>{const dx=Math.abs(f.tip.x-f.hand.x),dy=Math.abs(f.tip.y-f.hand.y);return dx/Math.max(.01,dy);};
it('同一真实首房、同足起手：直针明横杖，只有真立冰栏的那拍双手立杖，无第二颗针',()=>{
  const needle=play('neutral'),fence=play('pairFence'),nr=needle.cast!,fr=fence.cast!;
  expect(needle.steps.slice(0,205)).toEqual(fence.steps.slice(0,205));
  expect(needle.steps[205].before).toEqual(fence.steps[205].before);
  expect(needle.draw[0].newlyPaid).toBe(11);expect(fence.draw[0].newlyPaid).toBe(11);
  expect(needle.draw[0].cd).toBe(3.3);expect(fence.draw[0].cd).toBe(3.3);
  const n=at(needle,nr.t),f=at(fence,fr.t);
  expect([needle.shot?.t,fence.wall?.t]).toEqual([210,210]);
  expect(needle.wall).toBeUndefined();expect(fence.shot).toBeUndefined();
  expect(n).toMatchObject({clip:'beam',atlas:'beam',frame:1,origin:[256,448]});
  expect(f).toMatchObject({clip:'rime-fence',variant:'rime-fence',atlas:'guard',frame:1,origin:[260,448]});
  expect(angle(n)).toBeGreaterThan(12);expect(angle(f)).toBeLessThan(.2);
  expect(tags(needle)).toEqual(['startup:beam/0','active:beam/1','recovery:beam/2']);
  expect(tags(fence)).toEqual(['startup:beam/0','active:guard/1','recovery:guard/1','recovery:field/0']);
  expect(n.emit.x).toBeCloseTo(needle.shot!.e.x!,10);
  expect(n.emit.y).toBeCloseTo(needle.shot!.e.y!-needle.shot!.e.z!,10);
  const beam=rigSheets.mage.beam;
  expect(mageReleaseSocket('rime_bolt')).toEqual(localSocket({sheet:beam,index:phasedIndex(beam,'active',0),physicalZ:false},'emit',MAGE_HEIGHT));
  expect(needle.hits.map(h=>h.slice(0,3))).toEqual([[210,'path/mob0',40]]);
  expect(fence.hits.map(h=>h.slice(0,3))).toEqual([[279,'path/mob1',36]]);
});
it('对错两个真冰栏身体相同；只有确实穿过栏脚位才碎，动作不冒充破击',()=>{
  const a=play('hound'),b=play('north');
  for(const r of [a,b]){
    expect(r.wall?.t).toBe(116);expect(r.shot).toBeUndefined();
    const first=r.draw.find(v=>v.variant==='rime-fence');
    expect(first?.t).toBe(r.wall?.t);
    expect(at(r,r.wall!.t)).toMatchObject({atlas:'guard',frame:1,z:0});
    expect(r.draw.every(d=>d.origin[1]===448)).toBe(true);
  }
  expect(b.shatter).toBeUndefined();expect(b.hits).toEqual([]);
  expect(a.shatter?.t).toBe(140);
  expect(a.hits[0]).toEqual([140,'path/mob1',36,a.shatter!.e.x,a.shatter!.e.y,a.shatter!.e.z]);
  expect(a.shatter!.e.x).toBe(a.wall!.e.x);
});
it.each(['air','mirror'] as const)('%s 即使明确按 S 仍是真针，不误画地上立杖',id=>{
  const a=play(id),f=at(a,a.shot!.t);
  expect(a.wall).toBeUndefined();expect(a.shot).toBeTruthy();
  expect(a.draw.every(f=>!f.variant&&f.atlas==='beam')).toBe(true);
  expect(f).toMatchObject({clip:'beam',atlas:'beam',frame:1});
  expect(f.emit.x).toBeCloseTo(a.shot!.e.x!,10);expect(f.emit.y).toBeCloseTo(a.shot!.e.y!-a.shot!.e.z!,10);
  if(id==='air')expect(f.z).toBeGreaterThan(50);
  else {expect(f.z).toBe(0);expect(f.coat).toBeGreaterThan(2);}
});
it('朝冰栏方向已付费却在启动中被真实扑击中断，不压假杖不画栏不偷发针',()=>{
  const a=play('cut');
  expect(a.start?.t).toBe(153);expect(a.interrupted?.t).toBe(157);
  expect(a.shot).toBeUndefined();expect(a.wall).toBeUndefined();
  expect(a.draw.every(row=>row.phase==='startup'&&row.atlas==='beam'&&row.frame===0&&!row.variant)).toBe(true);
  expect(a.tape.some(({e})=>e.type==='hit'&&e.targetId==='player'&&e.moveId==='thornhound-0'&&e.amount===18)).toBe(true);
});
