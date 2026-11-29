import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

// Standard Lv2 first Herl entry after the two actual trail and three kiln kills.
// All positions, damage and warnings below are reached using normal input.
const fixture=readFileSync(new URL('./fixtures/first-herl-neutral-confirm.raw.json',import.meta.url));
const digest='74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2';
const round=(n:number)=>Math.round(n*1e5)/1e5;
type Arm='leave'|'finish'|'stop'|'roll'|'wrong'|'late'|'attack'|'hold'|'quick'|'queued';
type Play={walk:number;wait:number;lean:number;axis:1|-1;delay:number};
const charge:Play={walk:130,wait:48,lean:-16,axis:1,delay:1};
const safe:Play={walk:130,wait:0,lean:-5,axis:-1,delay:1};
const opposite:Play={walk:130,wait:57,lean:-5,axis:-1,delay:1};
function run(q:Play,arm:Arm){
  expect(createHash('sha256').update(fixture).digest('hex')).toBe(digest);
  const c=new Campaign(JSON.parse(fixture.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.room]).toEqual(['swordsman','standard',2,'chief']);
  expect([c.state.run?.slain.path.length,c.state.run?.slain.kiln.length]).toEqual([2,3]);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
    difficulty:'standard',seed:c.state.runCounter+17});
  s.restore(c.checkpoint()!);
  const input=new InputController(new EventTarget() as Window),p=s.player,boss=s.enemies[0];
  const tap=(code:string)=>{input.setKey(code,true);input.setKey(code,false);};
  const axis=(q.axis<0)!==(arm==='wrong')?'KeyW':'KeyS';
  const foot=()=>[round(p.x),round(p.y),p.z,p.hp,round(p.stamina),p.invulnerable,p.pose];
  let next=q.walk+q.wait,beat=1,at=-1;
  let fork:undefined|{tick:number; player:ReturnType<typeof foot>; wind:(string|number|undefined)[]; prefix:CombatEvent[]};
  const hits:CombatEvent[]=[],taken:CombatEvent[]=[],branches:CombatEvent[]=[],starts:CombatEvent[]=[];
  let paid=0,release:undefined|{tick:number;player:ReturnType<typeof foot>};
  try{
    for(let i=0;i<330&&(at<0||i<=at+39);i++){
      if(i===0){input.setKey('KeyD',true);if(q.lean)input.setKey(q.lean<0?'KeyW':'KeyS',true);}
      if(i===Math.abs(q.lean)&&q.lean)input.setKey(q.lean<0?'KeyW':'KeyS',false);
      if(i===q.walk)input.setKey('KeyD',false);
      if(i===next&&beat<=5)tap('KeyJ');
      if(at>=0){
        const delay=arm==='late'?15:arm==='quick'?1:q.delay;
        if(i===at+delay){
          if(arm==='finish')tap('KeyJ');
          if(arm!=='finish'&&arm!=='stop')input.setKey(axis,true);
          if(arm==='roll')tap('KeyK');
          if(arm==='hold')input.setKey('KeyJ',true);
        }
        if(arm==='quick'&&i===at+delay+1)input.setKey(axis,false);
        if(arm==='attack'&&i===at+delay+12){input.setKey(axis,false);tap('KeyJ');}
        if(arm==='queued'&&i===at+delay+7)tap('KeyL');
      }
      const before=p.stamina;
      s.update(1/60,input.sample());
      for(const e of s.drainEvents()){
        if(e.type==='action'&&e.actorId==='player'){
          if(e.phase==='start'){starts.push(e);if(e.moveId==='dodge')paid+=before-p.stamina;}
          if(e.phase==='withdraw'){branches.push(e);release={tick:i,player:foot()};}
        }
        if(e.type!=='hit')continue;
        if(e.targetId==='player')taken.push(e);
        if(e.actorId!=='player'||e.targetId!==boss.uid)continue;
        hits.push(e);
        if(at>=0||e.moveId!=='ground_'+beat)continue;
        if(beat===5){
          at=i;
          fork={tick:i,player:foot(),wind:[boss.action?.id,boss.action?.phase,round(boss.action?.elapsed??0)],prefix:[...hits]};
        }
        else{beat++;next=i+1;}
      }
    }
    expect(fork).toBeDefined();
    return {fork:fork!,hits,taken,branches,starts,paid,release,final:foot()};
  }finally{input.dispose();s.dispose();}
}
const damage=(hits:CombatEvent[])=>hits.reduce((n,h)=>n+(h.amount??0),0);
const extra=(out:ReturnType<typeof run>)=>out.hits.slice(out.fork.prefix.length).map(h=>[h.moveId,h.amount]);

it('grounded fifth cut can leave the lock-on lane on ordinary feet without iframes, after the same five real hits',()=>{
  const leave=run(charge,'leave'),finish=run(charge,'finish'),roll=run(charge,'roll'),stop=run(charge,'stop'),late=run(charge,'late');
  expect(leave.fork).toEqual(finish.fork);expect(leave.fork).toEqual(roll.fork);
  expect(leave.fork).toEqual(stop.fork);expect(leave.fork).toEqual(late.fork);
  expect(leave.fork.player.slice(0,3)).toEqual([824.63608,407.31027,0]);
  expect(leave.fork.wind).toEqual(['rootwarden-2','startup',.65]);
  expect(damage(leave.fork.prefix)).toBe(156);
  expect(leave.release).toEqual({tick:243,player:[831.80704,418.50355,0,244,112,0,'run']});
  expect(leave.branches.map(e=>[e.moveId,round(e.time)])).toEqual([['ground_5',4.05]]);
  expect(extra(leave)).toEqual([]);expect(damage(leave.taken)).toBe(0);expect(leave.paid).toBe(0);
  expect(extra(finish)).toEqual([['ground_6',44]]);
  for(const bad of [finish,stop,late]){
    expect(bad.taken.map(e=>[e.moveId,e.amount])).toEqual([['rootwarden-2',26]]);
  }
  expect(roll.paid).toBeCloseTo(17,3);expect(damage(roll.taken)).toBe(0);
  expect(roll.branches).toEqual([]);
});

it('the full six cuts still pay off in the early opening; holding J or queuing defense is not withdrawal',()=>{
  const leave=run(safe,'leave'),finish=run(safe,'finish'),hold=run(safe,'hold'),queued=run(safe,'queued'),quick=run(safe,'quick');
  expect([finish.fork,hold.fork,queued.fork,quick.fork]).toEqual(Array(4).fill(leave.fork));
  expect(leave.branches).toHaveLength(1);expect(damage(leave.hits)).toBe(171);
  expect(damage(finish.hits)).toBe(215);expect(extra(finish)).toEqual([['ground_6',44]]);
  expect([leave,finish].map(x=>damage(x.taken))).toEqual([0,0]);
  expect([finish,hold,queued,quick].map(x=>x.branches.length)).toEqual([0,0,0,0]);
  expect(hold.starts.some(e=>e.moveId==='ground_6')).toBe(true);
  expect(queued.starts.some(e=>e.moveId==='parry')).toBe(true);
});

it('withdrawing into Herl can still take the genuine charge, and recommitting waits out recovery and starts at the first cut',()=>{
  const right=run(opposite,'leave'),wrong=run(opposite,'wrong');
  expect(wrong.fork).toEqual(right.fork);
  expect(right.branches).toHaveLength(1);expect(wrong.branches).toHaveLength(1);
  expect(damage(right.taken)).toBe(0);expect(wrong.taken.map(e=>[e.moveId,e.amount])).toEqual([['rootwarden-2',26]]);
  const attack=run(safe,'attack'),noAttack=run(safe,'leave');
  expect(attack.fork).toEqual(noAttack.fork);
  expect(attack.release).toEqual(noAttack.release);
  expect(attack.starts.slice(5).map(e=>[e.moveId,round(e.time)])).toEqual([['ground_1',3.38333]]);
  expect(attack.branches.map(e=>round(e.time))).toEqual([3.25]);
});
