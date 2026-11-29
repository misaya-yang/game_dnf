import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {mageClip,MAGE_HEIGHT,samplePaintedMage} from '../../src/game/animation/mageRig';
import {localSocket,poseOrigin} from '../../src/game/animation/rigSheets';
import type {CombatEvent} from '../../src/shared/types';

type Case={at:number;jump?:number;row?:number;left?:boolean;key?:'KeyQ'|'KeyJ'|'KeyE';stop?:number};
function opening(k:Case){
  // A clean standard adventure: no scripted level, HP, position in combat,
  // enemy action, loadout or training flag.
  const c=Campaign.newGame('mage','standard',null),keeper=c.currentTown().peoplePositions.keeper;
  c.setTownPosition(keeper.x,keeper.y);
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt','standard')).toBe(true);
  expect([c.state.level,c.state.runCounter,c.currentRoom()?.key,c.state.kills]).toEqual([1,1,'path',0]);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    spawn:{x:176,y:445},difficulty:'standard',seed:c.state.runCounter+17});
  const p=s.player,i=new InputController(new EventTarget() as Window),tape:{t:number;e:CombatEvent}[]=[],frames=[];
  const tap=(...ks:string[])=>{for(const x of ks)i.setKey(x,true);for(const x of ks.reverse())i.setKey(x,false);};
  try{
    if(k.row)i.setKey('KeyW',true);
    for(let t=0;t<(k.stop??126);t++){
      if(k.row===t)i.setKey('KeyW',false);
      if(k.jump===t)tap('Space');
      if(k.at===t)tap(...(k.left?['KeyA']:[]),k.key??'KeyQ');
      const before={x:p.x,y:p.y,z:p.z,mana:p.mana,stamina:p.stamina,hp:p.hp,inv:p.invulnerable};
      s.update(1/60,i.sample());
      tape.push(...s.drainEvents().map(e=>({t,e})));
      const clip=mageClip(p),r=samplePaintedMage(p,clip,0),socket=localSocket(r,'emit',MAGE_HEIGHT),face=p.action?.dir??p.dir;
      frames.push({before,x:p.x,y:p.y,z:p.z,hp:p.hp,inv:p.invulnerable,mana:p.mana,phase:p.action?.phase,
        cooldown:p.cooldowns.cinder_bolt||0,tag:r.sheet.id+'/'+r.index,anchor:poseOrigin(r),
        foot:[p.x,p.y-p.z],socket:[p.x+face*socket.x,p.y,p.z+socket.z],physicalZ:r.physicalZ,face});
    }
  }finally{s.dispose();i.dispose();}
  const moveId=k.key==='KeyJ'?'mage_spark':k.key==='KeyE'?'rime_bolt':'cinder_bolt';
  const shot=tape.find(({e})=>e.type==='projectile'&&e.moveId===moveId&&e.phase==='release');
  const hits=tape.filter(({e})=>e.type==='hit'&&e.moveId===moveId&&e.actorId==='player').map(({t,e})=>[t,e.targetId,e.amount]);
  const harm=tape.filter(({e})=>e.type==='hit'&&e.targetId==='player').map(({t,e})=>[t,e.moveId,e.amount]);
  return {frames,tape,shot,hits,harm};
}
it('新档拾炭小径同跳同脚：空中出火铳收膝、实掌放弹、接回脚，普通点星及冰针仍自己的动作',()=>{
  const plan={jump:0,at:34},q=opening(plan),j=opening({...plan,key:'KeyJ'}),e=opening({...plan,key:'KeyE'});
  for(const x of [j,e]){
    expect(x.frames.slice(0,34)).toEqual(q.frames.slice(0,34));expect(x.frames[34].before).toEqual(q.frames[34].before);
  }
  expect(q.frames[34].before.mana-q.frames[34].mana).toBe(10);
  expect(q.frames[34]).toMatchObject({tag:'jump/1',anchor:[256,379.35],physicalZ:true,inv:0});
  expect(q.shot?.t).toBe(41);expect(j.shot?.t).toBe(39);
  expect(j.frames[j.shot!.t].tag).toBe('firebolt/1');expect(e.frames[e.shot!.t].tag).toBe('beam/1');
  const {x,y,z}=q.shot!.e;
  expect(q.frames[41]).toMatchObject({tag:'ward/1',phase:'active',anchor:[229.95,448],socket:[x,y,z],inv:0});
  expect(q.frames[41].foot).toEqual([q.frames[41].x,q.frames[41].y-q.frames[41].z]);
  expect(q.frames[46]).toMatchObject({tag:'jump/2',phase:'recovery',anchor:[254,448],physicalZ:true,inv:0});
  expect(q.frames[50]).toMatchObject({z:0,phase:'recovery',tag:'ward/2'});
  expect(q.hits).toEqual([[52,'path/mob0',38],[88,'path/mob0',3],[119,'path/mob0',3]]);
  expect(j.hits).toEqual([[51,'path/mob0',19]]);expect(q.harm).toEqual([]);expect(j.harm).toEqual([]);
});
it('落地才出手复用旧落地掌；反向真出空弹，受击真截断不造弹或假落地',()=>{
  const land=opening({jump:0,at:46}),empty=opening({jump:0,at:34,left:true}),cut=opening({jump:185,row:17,at:216,stop:312});
  expect(land.frames[49]).toMatchObject({tag:'jump/1',phase:'startup'});
  expect(land.frames[50]).toMatchObject({tag:'chain/0',z:0,phase:'startup'});
  expect(land.shot?.t).toBe(53);expect(land.frames[53]).toMatchObject({tag:'ward/1',z:0,face:1});
  expect(empty.shot?.t).toBe(41);expect(empty.hits).toEqual([]);
  const e=empty.shot!.e;
  expect(empty.frames[41]).toMatchObject({tag:'ward/1',face:-1,socket:[e.x,e.y,e.z]});
  expect(cut.frames[216].tag).toBe('jump/1');expect(cut.shot).toBeUndefined();
  expect(cut.harm).toContainEqual([219,'ashbone-0',14]);
  expect(cut.frames[219].tag.startsWith('hurt/')).toBe(true);
  expect(cut.frames.some(x=>x.tag==='ward/1')).toBe(false);
});
