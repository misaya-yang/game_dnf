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
type Plan={pitch?:'KeyS'|'KeyW';stayGround?:boolean;diag?:boolean;mirror?:boolean};
function route(plan:Plan={}){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.town,c.state.quests.q1]).toEqual(['mage',4,'greyharbor','complete']);
  expect(c.learn('storm_lance',5)).toBe(true);
  const host=c.currentTown().peoplePositions.scribe;c.setTownPosition(host.x,host.y);
  expect(c.acceptQuest('q2','scribe')).toBe(true);
  expect(c.enterDungeon('belltower','standard')).toBe(true);
  const room=c.currentRoom()!;expect(room.key).toBe('market');
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,
    difficulty:'standard',seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  const io=new InputController(new EventTarget() as Window),tape:{t:number;e:CombatEvent}[]=[],frames=[];
  const tap=(...keys:string[])=>{for(const k of keys)io.setKey(k,true);for(const k of keys.reverse())io.setKey(k,false);};
  const key=plan.mirror?'KeyA':'KeyD',costs=[];
  try{
    if(!plan.mirror){io.setKey(key,true);io.setKey('KeyS',true);}
    for(let t=0;t<176;t++){
      if(t===15)io.setKey('KeyS',false);if(t===92){io.setKey(key,false);if(!plan.stayGround)tap('Space');}
      if(t===109){
        const side=plan.pitch??'KeyS';
        if(plan.mirror||plan.diag)io.setKey(key,true);
        if(plan.pitch)io.setKey(side,true);
        tap('KeyV');
        // Make both arms sample the same head/feet movement; only the
        // direction stored on the V edge is early enough to name a lane.
        if(!plan.pitch)io.setKey(side,true);
        io.setKey(side,false);
        if(plan.mirror||plan.diag)io.setKey(key,false);
      }
      const mp=s.player.mana;
      s.update(1/60,io.sample());const p=s.player,events=s.drainEvents();
      tape.push(...events.map(e=>({t,e})));costs.push(mp-p.mana);
      const r=samplePaintedMage(p,mageClip(p),0),o=localSocket(r,'emit',MAGE_HEIGHT);
      frames.push({id:p.action?.id,phase:p.action?.phase,variant:p.action?.variant,aged:p.action?.elapsed,
        hp:p.hp,mp:p.mana,inv:p.invulnerable,foot:[p.x,p.y,p.z],dir:p.action?.dir??p.dir,
        tag:r.sheet.id+'/'+r.index,clip:mageClip(p),anchor:poseOrigin(r),emit:[p.x+(p.action?.dir??p.dir)*o.x,p.y,p.z+o.z]});
    }
  }finally{s.dispose();io.dispose();}
  return {frames,costs,shot:tape.find(x=>x.e.type==='projectile'&&x.e.moveId==='storm_lance'&&x.e.phase==='release'),
    pitch:tape.find(x=>x.e.type==='action'&&x.e.moveId==='storm_lance'&&x.e.phase==='lance-down'),
    hits:tape.filter(x=>x.e.type==='hit'&&x.e.actorId==='player'&&x.e.moveId==='storm_lance').map(x=>[x.t,x.e.targetId,x.e.amount])};
}
it('同一真墓市起跳出梭：低飞先照常从杖头出手，只有实际低发后才压肩；旧发射点逐位不变',()=>{
  const old=localSocket({sheet:rigSheets.mage.chain,index:1,physicalZ:false},'emit',MAGE_HEIGHT);
  expect(mageReleaseSocket('storm_lance')).toEqual(old);
  const high=route(),low=route({pitch:'KeyS'}),t=low.shot!.t;
  expect(low.frames.slice(0,t)).toEqual(high.frames.slice(0,t));
  expect([t,high.shot!.t,low.pitch!.t]).toEqual([116,116,116]);
  expect(low.costs[109]).toBe(15);expect(high.costs[109]).toBe(15);
  expect(low.frames[109].tag).toBe('beam/0');expect(low.frames[115].tag).toBe('meteor/0');
  for(const x of [low,high]){
    const {x:ex,y,z}=x.shot!.e;
    expect(x.frames[t]).toMatchObject({clip:'storm-lance',tag:'meteor/2',anchor:[256,448],emit:[ex,y,z],inv:0});
    expect(x.frames[t+1].tag).toBe('meteor/2');
  }
  expect(low.frames[t].variant).toBe('storm-lance-down');expect(high.frames[t].variant).toBeUndefined();
  expect(low.frames[t+2].tag).toBe('field/1');expect(high.frames[t+2].tag).toBe('meteor/2');
  expect(low.frames[t+2].foot).toEqual(high.frames[t+2].foot);
  expect(low.hits).toEqual([[134,'market/mob2',78]]);expect(high.hits).toEqual([]);
});
it('不能借方向假画压梭：地面、斜向、上键仍原平射；反向端的实际发射亦出于画杖',()=>{
  for(const k of [{stayGround:true,pitch:'KeyS' as const},{pitch:'KeyW' as const},{diag:true,pitch:'KeyS' as const}]){
    const a=route(k);expect(a.pitch).toBeUndefined();expect(a.shot).toBeDefined();
    expect(a.frames.filter(f=>f.id==='storm_lance').some(f=>f.variant||f.tag.startsWith('field/'))).toBe(false);
  }
  const left=route({mirror:true}),t=left.shot!.t,{x,y,z}=left.shot!.e;
  expect(left.frames[t]).toMatchObject({tag:'meteor/2',dir:-1,emit:[x,y,z]});
});
