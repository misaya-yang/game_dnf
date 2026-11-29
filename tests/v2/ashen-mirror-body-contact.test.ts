import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import type Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{TintModes:{MULTIPLY:1,FILL:2}}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({
  swordTrimRasterStatus:()=>({mode:'not-needed'}),bindSwordTrimRaster:()=>{},
}));
const raw=readFileSync(new URL('./fixtures/first-mage-greyharbor-mirror-choice.raw.json',import.meta.url));
function probe(){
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
type Plan={right?:number;down?:number;mirror?:number;lance?:number;fire?:number;quick?:number;jump?:number;turn?:number;aim?:boolean;end:number;muteViewEvents?:boolean;duplicateDraw?:boolean};
function run(k:Plan){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.route,c.state.town,c.state.quests.q1]).toEqual(['mage',4,'town','greyharbor','complete']);
  expect(c.learn('ice_mirror',4)).toBe(true);expect(c.learn('storm_lance',5)).toBe(true);
  const scribe=c.currentTown().peoplePositions.scribe;
  c.setTownPosition(scribe.x,scribe.y);expect(c.acceptQuest('q2','scribe')).toBe(true);
  expect(c.enterDungeon('belltower','standard')).toBe(true);expect(c.currentRoom()?.key).toBe('market');
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:'standard',seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  const input=new InputController(new EventTarget() as Window);
  const tap=(...keys:string[])=>{for(const key of keys)input.setKey(key,true);for(const key of keys.reverse())input.setKey(key,false);};
  const art=probe(),v=new ActorView(art.scene,sim.player),tape:{t:number;e:CombatEvent}[]=[],frames=[];
  const draw=()=>{
    const a=sim.player,g=actorGeometry(art.scene,a.uid);
    expect(g!.gpuTexture).toBe(art.s.texture.key);expect(g!.gpuFrame).toBe(art.s.frame.name);
    expect([art.s.x,art.s.y]).toEqual([a.x,a.y-a.z]);
    if(a.action?.id==='ice_mirror'&&a.z===0&&g!.texture!=='actor:mage:ward'){
      expect(g!.originY).toBe(448);expect(art.s.flip).toBe(a.action.dir===-1);
    }
    return {id:a.action?.id,phase:a.action?.phase,elapsed:a.action?.elapsed,dir:g!.dir,
      tag:g!.gpuTexture.split(':').at(-1)+'/'+g!.gpuFrame,clip:g!.clip,foot:[g!.footX,g!.footY],tip:g!.tip,hand:g!.hand,
      world:[a.x,a.y,a.z],hp:a.hp,mp:a.mana,inv:a.invulnerable,ward:a.statuses.ward||0,cd:a.cooldowns.ice_mirror||0};
  };
  try{
    if(k.right)input.setKey('KeyD',true);if(k.down)input.setKey('KeyS',true);
    for(let t=0;t<k.end;t++){
      if(t===k.right)input.setKey('KeyD',false);if(t===k.down)input.setKey('KeyS',false);
      if(t===k.turn){input.setKey('KeyA',true);input.setKey('KeyA',false);}
      if(t===k.jump)tap('Space');
      if(t===k.mirror)tap('KeyC');
      if(t===k.lance)tap(...(k.aim?['KeyS','KeyV']:['KeyV']));
      if(t===k.fire)tap('KeyQ');
      if(t===k.quick)tap('KeyD','KeyE');
      const before={mp:sim.player.mana,hp:sim.player.hp,x:sim.player.x,y:sim.player.y,z:sim.player.z};
      sim.update(1/60,input.sample());
      const events=sim.drainEvents();tape.push(...events.map(e=>({t,e})));
      v.sync(sim.player,1/60,sim.player,0,undefined,k.muteViewEvents?[]:events);
      const a=draw();
      if(k.duplicateDraw){v.sync(sim.player,1/60,sim.player,0,undefined,k.muteViewEvents?[]:events);expect(draw()).toEqual(a);}
      frames.push({t,before,...a});
    }
    expect(art.count()).toBe(1);
  }finally{v.destroy();input.dispose();sim.dispose();}
  const find=(f:(e:CombatEvent)=>boolean)=>tape.find(({e})=>f(e));
  const cast=find(e=>e.actorId==='player'&&e.type==='zone'&&e.kind==='ward'&&e.moveId==='ice_mirror'&&e.phase==='mark');
  const absorb=find(e=>e.actorId==='player'&&e.type==='action'&&e.kind==='ward'&&e.phase==='ward-absorb');
  const hit=find(e=>e.type==='hit'&&e.targetId==='player');
  return {frames,tape,cast,absorb,hit,find};
}
const line={right:13,down:18,mirror:105,end:156};
it('墓市实接：真的打开霜镜才立杖，钟徒完整撞上当拍才沉肩；不改实际事件和判定',()=>{
  const shown=run({...line,duplicateDraw:true}),control=run({...line,muteViewEvents:true});
  expect(shown.tape).toEqual(control.tape);
  expect(shown.frames.map(({tag,clip,tip,hand,...f})=>f)).toEqual(control.frames.map(({tag,clip,tip,hand,...f})=>f));
  expect(shown.cast?.t).toBe(110);expect(shown.absorb?.t).toBe(112);
  expect(shown.absorb?.e.data?.sourceMove).toBe('bellpilgrim-1');
  expect(shown.absorb?.e.amount).toBe(17.6);
  expect(shown.frames[105].before.mp-shown.frames[105].mp).toBe(16);
  expect(shown.frames[105].cd).toBe(9.8);
  expect(shown.frames[109]).toMatchObject({tag:'guard/0',ward:0});
  expect(shown.frames[110].tag).toBe('guard/1');expect(shown.frames[110].ward).toBeCloseTo(58.4,8);
  expect(shown.frames[111].tag).toBe('guard/1');
  expect(shown.frames[112].tag).toBe('charge/1');expect(shown.frames[112].ward).toBeCloseTo(40.8,8);
  expect(shown.frames[112].before.hp).toBe(shown.frames[112].hp);
  expect(shown.frames[112].foot).toEqual(shown.frames[111].foot);
  expect(shown.frames[116].tag).toBe('charge/1');
  expect(shown.frames[117].tag).toBe('guard/1');
  expect(shown.frames[119].tag).toBe('guard/2');
  expect(control.frames[110].tag).toBe('ward/1');expect(control.frames[112].tag).toBe('ward/2');
  const counter=run({...line,quick:113});
  expect(counter.frames[112].tag).toBe('charge/1');
  expect(counter.frames[113]).toMatchObject({id:'rime_bolt',tag:'beam/0',ward:0});
  expect(counter.find(e=>e.phase==='mirror-counter')?.t).toBe(113);
});
it('空施大火不共用镜衣身体，晚施被打断不伪造抵挡，已成余盾碰撞不覆盖另一招',()=>{
  const empty=run({mirror:0,end:55}),fire=run({fire:0,end:30}),late=run({...line,mirror:109});
  expect(empty.cast).toBeDefined();expect(empty.absorb).toBeUndefined();
  expect(empty.frames.filter(f=>f.id==='ice_mirror').map(f=>f.tag)).not.toContain('charge/1');
  expect(empty.frames[empty.cast!.t].tag).toBe('guard/1');
  expect(fire.find(e=>e.actorId==='player'&&e.moveId==='cinder_bolt'&&e.phase==='strike')).toMatchObject({t:7});
  expect(fire.frames[7].tag).toBe('ward/1');
  expect(late.cast).toBeUndefined();expect(late.absorb).toBeUndefined();
  expect(late.hit).toMatchObject({t:112,e:{moveId:'bellpilgrim-1',amount:18}});
  expect(late.frames[112].tag).toMatch(/^hurt\//);
  expect(late.frames.some(f=>f.tag==='charge/1')).toBe(false);
  const other=run({...line,mirror:50,lance:108});
  expect(other.absorb?.t).toBe(112);expect(other.frames[112]).toMatchObject({id:'storm_lance',tag:'meteor/0',clip:'storm-lance'});
  expect(other.frames.slice(108,140).some(f=>f.tag==='charge/1')).toBe(false);
  expect(other.find(e=>e.type==='projectile'&&e.actorId==='player'&&e.moveId==='storm_lance'&&e.phase==='release')).toBeDefined();
});
it('空中保持原身体；方向跟真实翻转，墓市低空雷仍按原几何真截司祭',()=>{
  const air=run({mirror:10,jump:0,end:45}),left=run({turn:0,mirror:2,end:35}),
    low=run({right:92,down:15,jump:92,lance:109,aim:true,end:175});
  expect(air.cast).toBeDefined();
  expect(air.frames.filter(f=>f.id==='ice_mirror'&&f.world[2]>0).every(f=>f.tag.startsWith('ward/'))).toBe(true);
  expect(left.frames[left.cast!.t]).toMatchObject({tag:'guard/1',dir:-1});
  expect(left.frames[left.cast!.t].foot[0]).toBe(left.frames[left.cast!.t].world[0]);
  expect(low.find(e=>e.moveId==='storm_lance'&&e.phase==='lance-down')).toMatchObject({t:116});
  expect(low.frames[116]).toMatchObject({id:'storm_lance',tag:'meteor/2',clip:'storm-lance'});
  expect(low.find(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId==='storm_lance')).toMatchObject({t:134,e:{targetId:'market/mob2',amount:78}});
});
