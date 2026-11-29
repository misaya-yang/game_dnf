import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {mageClip,mageReleaseSocket,MAGE_HEIGHT,samplePaintedMage} from '../../src/game/animation/mageRig';
import {localSocket,poseOrigin,rigSheets} from '../../src/game/animation/rigSheets';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-greyharbor-mirror-choice.raw.json',import.meta.url));
type Plan='lob'|'trap'|'air'|'diagonal'|'left'|'ordinary';
function play(plan:Plan){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.level,c.state.quests.q1,c.state.classId]).toEqual([4,'complete','mage']);
  expect(c.learn('ember_orb')).toBe(true);expect(c.equipSkill('ember_orb',5)).toBe(true);
  const host=c.currentTown().peoplePositions.scribe;c.setTownPosition(host.x,host.y);
  expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower','standard')).toBe(true);
  const s=new CombatSystem({player:c.getLoadout(),difficulty:'standard',enemies:c.spawns(),
    width:c.currentRoom()!.width||1280,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  const input=new InputController(new EventTarget() as Window),p=s.player,tape:{t:number;e:CombatEvent}[]=[],frames=[];
  const tap=(...keys:string[])=>{for(const k of keys)input.setKey(k,true);for(const k of keys.reverse())input.setKey(k,false);};
  try{
    if(plan==='ordinary')input.setKey('KeyJ',true);
    for(let t=0;t<97;t++){
      const before=[p.x,p.y,p.z,p.mana,p.hp,p.invulnerable];
      if(plan==='ordinary'&&t===88)input.setKey('KeyJ',false);
      if(plan==='air'&&t===0)tap('Space');
      if(plan!=='ordinary'&&t===(plan==='air'?10:0)){
        if(plan==='left')tap('KeyA','KeyV');
        else if(plan==='diagonal')tap('KeyD','KeyS','KeyV');
        else if(plan==='trap'||plan==='air')tap('KeyS','KeyV');
        else{tap('KeyV');tap('KeyS');}
      }
      s.update(1/60,input.sample());
      tape.push(...s.drainEvents().map(e=>({t,e})));
      const clip=mageClip(p),draw=samplePaintedMage(p,clip,0),emit=localSocket(draw,'emit',MAGE_HEIGHT),face=p.action?.dir??p.dir;
      frames.push({before,clip,foot:[p.x,p.y,p.z],tag:draw.sheet.id+'/'+draw.index,anchor:poseOrigin(draw),
        emitter:[p.x+face*emit.x,p.y,p.z+emit.z],id:p.action?.id,variant:p.action?.variant,dir:face,
        mana:p.mana,cool:p.cooldowns.ember_orb||0,inv:p.invulnerable});
    }
  }finally{input.dispose();s.dispose();}
  const pulse=tape.find(({e})=>e.type==='projectile'&&e.moveId==='ember_orb'&&e.phase==='release');
  const bank=tape.find(({e})=>e.kind==='ember-trap'&&e.moveId==='ember_orb'&&e.phase==='mark');
  return {frames,tape,pulse,bank};
}
it('付费火珠先低提、真实捧掌出珠，和真普攻第三杖弹不同；两向旧球路不偏一像素',()=>{
  const old=localSocket({sheet:rigSheets.mage.pillar,index:1,physicalZ:false},'emit',MAGE_HEIGHT);
  expect(mageReleaseSocket('ember_orb')).toEqual(old);
  for(const plan of ['lob','left','diagonal'] as const){
    const x=play(plan),r=x.pulse!;
    expect(x.bank).toBeUndefined();expect(r.t).toBe(7);
    expect(x.frames[0].tag).toBe('charge/0');expect(x.frames[6].tag).toBe('charge/1');
    expect(x.frames[0].before[3]-x.frames[0].mana).toBe(16);
    expect(x.frames[0].cool).toBe(6.2);
    expect(x.frames[7]).toMatchObject({clip:'ember-lob',tag:'frost/0',anchor:[246,448],emitter:[r.e.x,r.e.y,r.e.z],inv:0,dir:plan==='left'?-1:1});
  }
  const j=play('ordinary'),third=j.tape.find(({e})=>e.type==='projectile'&&e.moveId==='mage_orb'&&e.phase==='release');
  expect(third).toBeDefined();
  const contact=third!.e;
  expect(j.frames[third!.t-1].tag).toBe('pillar/0');
  expect(j.frames[third!.t]).toMatchObject({id:'mage_orb',tag:'pillar/1',emitter:[contact.x,contact.y,contact.z]});
});
it('真实落定的珠才做按地动作；空中是真撒落，不撑在半空假地面，也未发出第二颗慢弹',()=>{
  const ground=play('trap'),air=play('air');
  expect(ground.pulse).toBeUndefined();expect(air.pulse).toBeUndefined();
  for(const x of [ground,air]){
    const t=x.bank!.t,bank=x.bank!.e;
    expect(x.frames[t-1].variant).toBeUndefined();expect(x.frames[t-1].clip).toBe('ember-lob');
    expect(x.frames[t]).toMatchObject({clip:'ember-bank',variant:'ember-trap',inv:0,anchor:[x===ground?259:266,448]});
    expect(bank).toMatchObject({radius:60.50000000000001,duration:1.4500000000000002});
  }
  expect(ground.frames[ground.bank!.t].tag).toBe('field/1');
  expect(air.frames[air.bank!.t].tag).toBe('frost/1');
  expect(air.frames[air.bank!.t].foot[2]).toBeGreaterThan(50);
});
