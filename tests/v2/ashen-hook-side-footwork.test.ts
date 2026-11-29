import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const seeds={
 choir:['first-sword-bell-choir-standard','062761b8744f8fc99e0e84a586f7841f37df8f1fa536f5bd10f558377732b8d8'],
 market:['equip-growth-sword-greyharbor','b117679cfc921a95d14c76b5f59e26e5dddede283111b47bbc52cc45dbc53f95'],
 boss:['sword-bell-chief-before-hook','ed750c120cf1a051dc2fa936a78bf2f701a707bb28ab84c090c85659bd1b785a'],
 path:['learned-hook-first-path','b425c89df9ff790c22ae305c7a3c705cae366bd138c507f1fbe73e60676a9203'],
} as const;
const hook='ember_hook',shield='choir/mob2',moth='choir/mob0';
const rnd=(v:number)=>Math.round(v*1e5)/1e5;
type Route={room:keyof typeof seeds;walk:number;lean?:number;cast:number};
type Arm={side?:-1|1;follow?:'KeyJ'|'KeyE';delay?:number;wrong?:boolean};
function fight(q:Route,arm:Arm={}){
 const [name,sha]=seeds[q.room],bytes=readFileSync(new URL('./fixtures/'+name+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(bytes.toString()),null);
 expect([c.state.classId,c.state.difficulty]).toEqual(['swordsman','standard']);
 if(q.room!=='path'){
  const before=c.currentBook().points;
  expect(c.learn(hook,4)).toBe(true);expect(c.currentBook().points).toBe(before-1);
 }
 expect(c.currentBook().equipped[4]).toBe(hook);
 if(q.room==='market'){expect(c.acceptQuest('q2')).toBe(true);expect(c.enterDungeon('belltower','standard')).toBe(true);}
 if(q.room==='choir')expect([c.state.level,c.state.run?.room,c.state.clears.belltower||0]).toEqual([5,'choir',0]);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},
  difficulty:'standard',seed:c.state.runCounter+17});
 if(c.checkpoint())s.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 const p=s.player,aim=arm.side===-1?'KeyW':'KeyS',lean=q.lean&&q.lean<0?'KeyW':'KeyS';
 const log:{n:number;e:CombatEvent}[]=[],world=[];let hitAt=-1,settle=-1;
 try{for(let n=0;n<q.cast+72;n++){
  if(n===0){if(q.walk)k.setKey('KeyD',true);if(q.lean)k.setKey(lean,true);}
  if(n===q.walk)k.setKey('KeyD',false);if(q.lean&&n===Math.abs(q.lean))k.setKey(lean,false);
  if(n===q.cast){if(arm.wrong)k.setKey('KeyA',true);if(arm.side)k.setKey(aim,true);tap('KeyC');
   if(arm.side)k.setKey(aim,false);if(arm.wrong)k.setKey('KeyA',false);}
  if(hitAt>=0&&n===hitAt+(arm.delay??13))tap(arm.follow??'KeyJ');
  s.update(1/60,k.sample());const e=s.drainEvents();log.push(...e.map(e=>({n,e})));
  if(e.some(a=>a.actorId==='player'&&a.moveId===hook&&a.type==='hit'))hitAt=n;
  const t=s.snapshot.zones.find(a=>a.kind==='tether'&&a.owner==='player');
  if(!t&&hitAt>=0&&settle<0)settle=n;
  world.push({foot:[p.x,p.y,p.z].map(rnd),ifr:rnd(p.invulnerable),st:rnd(p.stamina),cd:rnd(p.cooldowns[hook]??0),
   phase:p.action?.phase,action:p.action?.id,t:t?.progress,chain:t?.tetherEnd&&{...t.tetherEnd},
   targets:s.enemies.map(v=>[v.uid,rnd(v.x),rnd(v.y),v.hp,rnd(v.stagger)]),e});
 }}finally{k.dispose();s.dispose();}
 const entries=log.filter(({e,n})=>n>=q.cast&&e.actorId==='player');
 const hits=entries.filter(({e})=>e.type==='hit').map(({n,e})=>[n,e.moveId,e.targetId,e.amount,!!e.data?.blocked]);
 const hurt=log.filter(({e,n})=>n>=q.cast&&e.type==='hit'&&e.targetId==='player').map(({n,e})=>[n,e.actorId,e.amount]);
 const shot=entries.find(({e})=>e.moveId===hook&&e.type==='projectile'&&e.phase==='release');
 return {world,log,entries,hits,hurt,shot,hitAt,settle,tail:world[settle]};
}
const room={room:'choir',walk:60,lean:-9,cast:211} as const;

it('真唱席三怪同场：侧踏避蛾但把盾留远，原地强牵仍能挑飞；C同付费、同实体盾面命中',()=>{
 const straight=fight(room,{follow:'KeyE'}),step=fight(room,{side:-1,follow:'KeyE'}), opposite=fight(room,{side:1});
 expect(step.world.slice(0,211)).toEqual(straight.world.slice(0,211));
 for(const v of [straight,step,opposite]){
  expect(v.world[210].st-v.world[211].st).toBe(15);expect(v.world[211].cd).toBe(5);
  expect(v.shot?.n).toBe(218);expect(v.hitAt).toBe(230);expect(v.hits[0]).toEqual([230,hook,shield,23,true]);
  expect(v.settle).toBe(241);expect(v.world.slice(v.hitAt,v.settle).every(f=>f.ifr===0&&f.chain&&f.foot[2]===0)).toBe(true);
 }
 expect(straight.tail.foot).toEqual([439.46202,423.79952,0]);
 expect(straight.tail.targets[2]).toEqual([shield,507.46202,423.79952,152,.27]);
 expect(step.tail.foot).toEqual([439.46202,386.53362,0]);
 expect(step.tail.targets[2]).toEqual([shield,556.46202,386.53362,152,.27]);
 const path=step.world.slice(229,242).map(f=>f.foot[1]);
 expect(path.at(0)!-path.at(-1)!).toBe(36);expect(path.every((y,j)=>j===0||y<=path[j-1])).toBe(true);
 expect(path.every((y,j)=>j===0||path[j-1]-y<6)).toBe(true); // no post-hit teleport
 expect(straight.hits.slice(1)).toEqual([[250,'sky_break',shield,62,false]]);
 expect(straight.entries.some(({e})=>e.moveId==='sky_break'&&e.phase==='chase'&&e.targetId===shield)).toBe(true);
 expect(straight.hurt).toEqual([[272,moth,16]]);
 expect(step.hits.slice(1)).toEqual([]);expect(step.hurt).toEqual([]);
 expect(opposite.hurt).toEqual([[270,moth,16]]);
});

it('仍需读真实炮火方位：同战往错侧踏真挨16，及时切E停止脚步，不拖在空中',()=>{
 const q={room:'choir',walk:70,cast:211} as const;
 const normal=fight(q),avoid=fight(q,{side:-1}),expose=fight(q,{side:1});
 for(const v of [avoid,expose])expect(v.world.slice(0,211)).toEqual(normal.world.slice(0,211));
 expect(normal.hurt).toEqual([]);expect(avoid.hurt).toEqual([]);expect(expose.hurt).toEqual([[272,moth,16]]);
 expect(normal.hits).toEqual([[229,hook,shield,23,true],[245,'ground_1',shield,36,false]]);
 expect(avoid.hits).toEqual([[229,hook,shield,23,true],[246,'ground_1',shield,36,false]]);
 const early=fight(room,{side:-1,follow:'KeyE',delay:4});
 expect(early.world[234]).toMatchObject({foot:[439.46202,418.49716,0],phase:'startup',action:'sky_break'});
 const firstFoot=early.world[234].foot[1];
 expect(early.world.slice(234,242).every(f=>f.foot[1]===firstFoot)).toBe(true);
 expect(early.world[241].foot[2]).toBe(1);expect(early.hits[1]).toEqual([241,'sky_break',moth,62,false]);
});

it('真墓市盾也能侧踏；小径非盾、钟圣和反向空钩不冒出侧步',()=>{
 const market=fight({room:'market',walk:20,cast:35},{side:-1});
 expect(market.hits[0]).toEqual([46,hook,'market/mob0',21,true]);
 expect(market.world[45].foot[1]-market.tail.foot[1]).toBe(36);
 const base=fight({room:'path',walk:0,cast:4},{side:-1}),boss=fight({room:'boss',walk:102,cast:102},{side:-1}),miss=fight(room,{side:-1,wrong:true});
 expect(base.hits[0]).toEqual([19,hook,'path/mob0',46,false]);expect(base.tail.foot[1]).toBe(base.world[18].foot[1]);
 expect(boss.hits[0]).toEqual([116,hook,'chief/chief',63,false]);
 expect(miss.shot?.e.dir).toBe(-1);expect(miss.hitAt).toBe(-1);
 for(const v of [boss,miss])expect(v.world.every(f=>!f.chain)).toBe(true);
});
