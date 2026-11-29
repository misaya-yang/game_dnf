import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Phaser from 'phaser';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {frostStepLanding} from '../../src/game/animation/mageRig';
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
type Arm='left-hit'|'right-empty'|'depth'|'wall'|'air'|'k';
function play(arm:Arm,withoutReceipt=false){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
  const c=new Campaign(JSON.parse(raw.toString()),null),room=c.currentRoom()!;
  expect([c.state.classId,c.state.level,c.state.difficulty,room.key,c.state.runCounter,c.currentBook().equipped[3]])
    .toEqual(['mage',1,'standard','path',1,'rime_step']);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:'standard',width:room.width||1280,
    seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  sim.restore(c.checkpoint()!);
  const k=new InputController(new EventTarget() as Window),tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
  const probe=renderProbe(),view=new ActorView(probe.scene,sim.player),cast=arm==='wall'?44:arm==='left-hit'?173:arm==='right-empty'?34:12;
  const track:Array<{t:number;e:CombatEvent}>=[],rows=[];
  try{
    for(let t=0;t<cast+30;t++){
      if(t===0&&arm==='left-hit'){k.setKey('KeyD',true);k.setKey('KeyW',true);}
      if(t===18&&arm==='left-hit')k.setKey('KeyW',false);
      if(t===98&&arm==='left-hit')k.setKey('KeyD',false);
      if(t===178&&arm==='left-hit')k.setKey('KeyA',false);
      if(t===0&&(arm==='wall'||arm==='right-empty'))k.setKey('KeyA',true);
      if(t===cast+5&&arm==='wall')k.setKey('KeyA',false);
      if(t===cast+5&&arm==='right-empty')k.setKey('KeyD',false);
      if(t===0&&arm==='air')tap('Space');
      if(t===cast){
        if(arm==='right-empty'){k.setKey('KeyA',false);k.setKey('KeyD',true);}
        if(arm==='left-hit')k.setKey('KeyA',true);
        if(arm==='depth'||arm==='k')k.setKey('KeyW',true);
        tap(arm==='k'?'KeyK':'KeyF');
        if(arm==='depth'||arm==='k')k.setKey('KeyW',false);
      }
      sim.update(1/60,k.sample());const p=sim.player,events=sim.drainEvents();
      track.push(...events.map(e=>({t,e})));
      view.sync(p,1/60,p,0,undefined,withoutReceipt?[]:events);
      const g=actorGeometry(probe.scene,p.uid)!;
      expect(probe.s.x).toBe(p.x);expect(probe.s.y).toBe(p.y-p.z);expect(probe.s.depth).toBe(1000+p.y);
      expect(g.footX).toBe(probe.s.x);expect(g.footY).toBe(probe.s.y);
      expect(g.gpuTexture).toBe(g.texture);expect(g.gpuFrame).toBe(String(g.frame));
      expect(probe.s.flip).toBe(g.dir===-1);
      expect(probe.s.originX).toBe(g.dir===-1?1-g.originX/512:g.originX/512);
      expect(probe.s.originY).toBe(g.originY/512);
      rows.push({t,time:sim.snapshot.time,x:p.x,y:p.y,z:p.z,phase:p.action?.phase,action:p.action?.id,
        mp:p.mana,inv:p.invulnerable,cd:p.cooldowns.rime_step||0,
        atlas:g.gpuTexture.split(':').at(-1),frame:g.frame,origin:[g.originX,g.originY],
        footX:g.footX,footY:g.footY});
    }
    expect(probe.count()).toBe(1);
  }finally{view.destroy();k.dispose();sim.dispose();}
  const frames=rows.filter(r=>r.action===(arm==='k'?'mage_blink':'rime_step'));
  const blink=track.filter(e=>e.e.phase==='blink'&&e.e.moveId===(arm==='k'?'mage_blink':'rime_step'));
  return {frames,blink,track};
}
const tags=(a:ReturnType<typeof play>)=>Array.from(new Set(a.frames.map(f=>f.phase+':'+f.atlas+'/'+f.frame)));
it.each([
  ['left-hit','stride',[-200,0],['land',1,259,445],['land',2,337,444]],
  ['right-empty','stride',[200,0],['land',1,259,445],['land',2,337,444]],
  ['depth','depth',[0,-111],['land',1,259,445],['field',2,292,444]],
  ['wall','short',[4,0],['field',1,286,442],['field',2,292,444]],
] as const)('标准首房同拍实测：%s 用真实落脚与画格，不画第二身体',(arm,style,delta,contact,follow)=>{
  const a=play(arm),blind=play(arm,true);
  expect(a.track).toEqual(blind.track);
  expect(a.frames.map(({atlas,frame,origin,...physics})=>physics))
    .toEqual(blind.frames.map(({atlas,frame,origin,...physics})=>physics));
  expect(a.blink).toHaveLength(1);const {t,e}=a.blink[0];
  expect(frostStepLanding([e],'player')?.style).toBe(style);
  expect(frostStepLanding([{...e,phase:'mirror-cross'}],'player')).toBeUndefined();
  const landed=a.frames.find(r=>r.t===t)!;
  const pre=a.frames.filter(r=>r.t<t),after=a.frames.find(r=>r.phase==='recovery')!;
  expect(pre.map(r=>r.atlas)).toEqual(['charge','charge','charge']);
  expect(pre.map(r=>r.frame)).toEqual([0,1,1]);
  expect(landed.phase).toBe('active');
  expect(landed.footX).toBe(e.targetX);expect(landed.footY).toBe(e.targetY);
  expect([Math.round(e.targetX!-e.x!),Math.round(e.targetY!-e.y!)]).toEqual(delta);
  expect([landed.atlas,landed.frame,...landed.origin]).toEqual(contact);
  expect([after.atlas,after.frame,...after.origin]).toEqual(follow);
  expect(a.frames.at(-1)).toMatchObject({atlas:'land',frame:3,origin:[256,448]});
  expect(landed.mp).toBeCloseTo(86,7);expect(landed.inv).toBeCloseTo(.22,7);
  expect(a.frames[0].cd).toBe(6);
  expect(a.track.filter(({e})=>e.type==='hit'&&e.moveId==='rime_step').map(({e})=>[e.targetId,e.amount]))
    .toEqual(arm==='left-hit'?[['path/mob1',30]]:[]);
  expect(a.track.filter(({e})=>e.phase==='mirror-cross')).toHaveLength(arm==='left-hit'?1:0);
  if(style==='short')expect(tags(a)).not.toContain('recovery:land/2');
});
it('标准首房的 F 在空中不脚刹；K 保持原无蓝闪避画格、不获得落霜动作',()=>{
  const a=play('air'),k=play('k');
  expect(a.blink).toHaveLength(1);const {t,e}=a.blink[0],f=a.frames.find(r=>r.t===t)!;
  expect(frostStepLanding([e],'player')?.style).toBe('air');
  expect(e.z).toBeGreaterThan(55);expect(f.footY).toBe(e.targetY!-Number(e.data?.targetZ));
  expect(f).toMatchObject({atlas:'jump',frame:1,phase:'active'});
  expect(k.blink).toHaveLength(1);
  expect(frostStepLanding([k.blink[0].e],'player')).toBeUndefined();
  expect(k.frames.every(r=>r.atlas==='dodge'&&r.mp===100)).toBe(true);
});
