import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url));
type Arrow='KeyW'|'KeyS';
interface Arm {step?:Arrow;at?:number;j?:number;approach?:number;cast?:number;lean?:number;stop?:number}
type Timed=CombatEvent&{tick:number};
const round=(n:number)=>+n.toFixed(5);
function fight({step,at=157,j,approach=56,cast=146,lean=0,stop=245}:Arm={}){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.level,c.currentRoom()?.key,c.missionStatus('q1')])
  .toEqual(['swordsman','standard',1,'path','active']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),p=s.player,[ash,dog]=s.enemies;
 const edge=(k:string)=>{input.setKey(k,true);input.setKey(k,false);};
 const frames=[],journal:Timed[]=[];
 try{for(let tick=0;tick<=stop;tick++){
  if(tick===0&&approach)input.setKey('KeyD',true);
  if(tick===0&&lean)input.setKey(lean<0?'KeyW':'KeyS',true);
  if(tick===Math.abs(lean)&&lean)input.setKey(lean<0?'KeyW':'KeyS',false);
  if(tick===approach)input.setKey('KeyD',false);
  if(tick===cast)edge('KeyQ');
  if(step&&tick===at)input.setKey(step,true);
  if(step&&tick===at+1)input.setKey(step,false);
  if(tick===j)edge('KeyJ');
  s.update(1/60,input.sample());journal.push(...s.drainEvents().map(e=>({...e,tick})));
  frames.push({p:[p.x,p.y,p.z,p.hp,p.stamina,p.invulnerable,p.cooldowns.cinder_slash||0].map(round),
   ash:[ash.x,ash.y,ash.hp].map(round),dog:[dog.x,dog.y,dog.hp].map(round),variant:p.action?.variant,phase:p.action?.phase});
 }}finally{input.dispose();s.dispose();}
 return {frames,journal,damage:journal.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount]),
  attack:journal.filter(e=>e.type==='hit'&&e.actorId==='player').map(e=>[e.tick,e.moveId,e.targetId,e.amount]),
  lash:journal.find(e=>e.actorId==='path/mob1'&&e.moveId==='thornhound-0'&&e.phase==='strike'),
  step:journal.find(e=>e.moveId==='cinder_slash'&&e.phase==='cinder-return')};
}

it('真首访已读到棘犬锁线后，Q同刀53，单拍S选收刀换深，真扑仍放但不再命中',()=>{
 const set=fight({step:'KeyS'}),plain=fight(),north=fight({step:'KeyW'});
 expect(set.frames.slice(0,162)).toEqual(plain.frames.slice(0,162));
 expect(set.frames[145]).toMatchObject({p:[409.46339,445,0,206,110,0,0],ash:[414.96351,444.01466,100],dog:[600.77193,512.43772,78]});
 expect(set.attack).toEqual([[156,'cinder_slash','path/mob0',53]]);
 expect(plain.attack).toEqual(set.attack);
 expect(set.step).toMatchObject({tick:162,phase:'cinder-return',data:{depth:1}});
 expect(north.step).toMatchObject({tick:162,phase:'cinder-return',data:{depth:-1}});
 expect(set.frames[162].variant).toBe('cinder-side-settle');
 expect(plain.frames[162].variant).toBeUndefined();
 expect(set.frames[173].p.slice(0,6)).toEqual([409.45055,485,0,206,99.2,0]);
 expect(north.frames[173].p.slice(0,6)).toEqual([409.45055,405,0,206,99.2,0]);
 expect(plain.frames[173].p.slice(0,6)).toEqual([409.45055,445,0,206,99.2,0]);
 expect(set.frames[173].p[6]).toBe(plain.frames[173].p[6]); // Same cooldown and cost.
 expect(set.lash).toMatchObject({tick:194,phase:'strike'});
 expect(set.lash&&plain.lash).toBeDefined();
 // Only the event serial changes because the honest step adds one receipt.
 const {id:_, ...steppedStrike}=set.lash!,{id:__,...plainStrike}=plain.lash!;
 expect(steppedStrike).toEqual(plainStrike);
 expect(plain.damage).toEqual([[91,'ashbone-0',14],[215,'thornhound-0',18]]);
 expect(set.damage).toEqual([[91,'ashbone-0',14]]);
 expect(set.frames[214].dog).toEqual(plain.frames[214].dog);
 expect(set.frames[214].p[5]).toBe(0);
});
it('同一真局留在兵刃线能抢杀47，换深必须收满；同时按鲜攻仍选择原攻击',()=>{
 const offense=fight({j:160}),step=fight({step:'KeyS',j:160}),chord=fight({step:'KeyS',j:157});
 expect(offense.frames.slice(0,157)).toEqual(step.frames.slice(0,157));
 expect(offense.attack).toEqual([[156,'cinder_slash','path/mob0',53],[170,'riposte','path/mob0',47]]);
 expect(offense.frames[173].ash[2]).toBe(0);
 expect(offense.damage).toEqual([[91,'ashbone-0',14],[216,'thornhound-0',18]]);
 expect(step.attack).toEqual([[156,'cinder_slash','path/mob0',53]]);
 expect(step.frames[173].ash[2]).toBe(47);
 expect(step.damage).toEqual([[91,'ashbone-0',14]]);
 expect(chord.attack).toEqual(offense.attack);
 expect(chord.step).toBeUndefined();
});
it('斩前预按、收势末段才按、空处和原中立Q都不生产假收步',()=>{
 const early=fight({step:'KeyS',at:150}),late=fight({step:'KeyS',at:173}),plain=fight(),
  empty=fight({approach:0,cast:0,step:'KeyS',at:9});
 for(const arm of [early,late,plain,empty])expect(arm.step).toBeUndefined();
 expect(early.attack).toEqual(plain.attack);expect(late.attack).toEqual(plain.attack);
 expect(empty.journal.some(e=>e.phase==='strike'&&e.moveId==='cinder_slash')).toBe(true);
 expect(empty.attack.filter(([,move])=>move==='cinder_slash')).toEqual([]);
});


it('一拍踩错方向可扑到刃后，正确方向只靠脚位避开同一口真咬',()=>{
 const pre:Arm={approach:96,lean:-20,cast:296,at:305,stop:354};
 const south=fight({...pre,step:'KeyS'}),north=fight({...pre,step:'KeyW'}),still=fight(pre);
 expect(south.frames.slice(0,312)).toEqual(north.frames.slice(0,312));
 expect(south.frames.slice(0,312)).toEqual(still.frames.slice(0,312));
 expect(south.attack).toEqual([[304,'cinder_slash','path/mob0',60]]);
 expect(south.attack).toEqual(still.attack);expect(south.attack).toEqual(north.attack);
 expect(south.step).toMatchObject({tick:312,data:{depth:1}});
 expect(north.step).toMatchObject({tick:312,data:{depth:-1}});
 for(const a of [south,north,still]){
  const jaw=a.journal.find(e=>e.actorId==='path/mob1'&&e.moveId==='thornhound-1'&&e.phase==='strike');
  expect(jaw).toMatchObject({tick:316,x:484.20770829928034,y:372.033020057088});
  expect(a.frames[315].p[5]).toBe(0);
 }
 expect(south.damage).toEqual([[161,'thornhound-0',18],[246,'ashbone-1',12]]);
 expect(north.damage).toEqual([...south.damage,[316,'thornhound-1',14]]);
 expect(still.damage).toEqual(north.damage);
 expect([south.frames[316].p[1],north.frames[316].p[1],still.frames[316].p[1]]).toEqual([428.43248,367.34319,397.88783]);
});
