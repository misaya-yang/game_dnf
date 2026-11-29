import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const receipts={
 kiln:['first-sword-kiln-rise-retreat','eadbc9641aa9d4816de9c9f3e0d57d4a1e517e6f44db35042dcb3a43b08e2a9e'],
 chief:['first-herl-neutral-confirm','74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2'],
} as const;
type Room=keyof typeof receipts;
type Play='step'|'plain'|'other'|'late'|'held'|'spam'|'staggered'|'diagonal';
interface Route {room:Room; walk:number; wait:number; lean:number; depth:string; keep?:number; follow?:boolean}
const kiln:Route={room:'kiln',walk:40,wait:48,lean:-10,depth:'KeyS'};
const recovery:Route={room:'chief',walk:136,wait:0,lean:19,depth:'KeyW',follow:true};
const straight:Route={room:'chief',walk:126,wait:42,lean:-4,depth:'KeyW'};
const round=(n:number)=>Math.round(n*1e5)/1e5;
function run(q:Route,arm:Play){
 const [name,sha]=receipts[q.room],raw=readFileSync(new URL('./fixtures/'+name+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(raw.toString()),null),isKiln=q.room==='kiln';
 expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.room]).toEqual(['swordsman','standard',isKiln?1:2,q.room]);
 expect(c.state.run?.slain.path.length).toBe(2);
 if(!isKiln)expect(c.state.run?.slain.kiln.length).toBe(3);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
    difficulty:'standard',seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),p=s.player,enemy=s.enemies[0];
 const tap=(code:string)=>{k.setKey(code,true);k.setKey(code,false);};
 const feet=()=>[round(p.x),round(p.y),p.z,p.hp,p.stamina,p.invulnerable];
 const played:CombatEvent[]=[],incoming:CombatEvent[]=[],afterTwo:CombatEvent[]=[];
 const branch=arm==='other'?(q.depth==='KeyW'?'KeyS':'KeyW'):q.depth;
 let next=q.walk+q.wait,beat=1,after=-1,follow=-1;
 let fork:undefined|{tick:number;time:number;foot:ReturnType<typeof feet>;foe:(string|number|undefined)[];prefix:CombatEvent[]};
 let strikeFoot:undefined|ReturnType<typeof feet>;
 try{
  for(let i=0;i<260&&(after<0||i<=after+48);i++){
   if(i===0){k.setKey('KeyD',true);k.setKey(q.lean<0?'KeyW':'KeyS',true);}
   if(i===Math.abs(q.lean))k.setKey(q.lean<0?'KeyW':'KeyS',false);
   if(i===q.walk)k.setKey('KeyD',false);
   if(i===next&&beat<=2){
    if(arm==='spam'){if(beat===1)k.setKey('KeyJ',true);}
    else tap('KeyJ');
    if(arm==='held'&&beat===2)k.setKey(branch,true);
   }
   if(after>=0){
    const delay=arm==='staggered'?4:1,d=after+delay;
    if(arm==='staggered'&&i===d-2)k.setKey(branch,true);
    if(i===d){
     if(['step','other','diagonal','spam'].includes(arm))k.setKey(branch,true);
     if(arm==='diagonal')k.setKey('KeyD',true);
     if(arm!=='spam')tap('KeyJ');
    }
    if(i===d+(q.keep??1)){
     if(['step','other','diagonal','staggered','spam'].includes(arm))k.setKey(branch,false);
     if(arm==='diagonal')k.setKey('KeyD',false);
     if(arm==='spam')k.setKey('KeyJ',false);
    }
    if(arm==='late'&&i===d+10)k.setKey(branch,true);
   }
   if(q.follow&&i===follow)tap('KeyJ');
   s.update(1/60,k.sample());
   for(const e of s.drainEvents()){
    if(e.type==='action'&&e.actorId==='player'&&e.moveId==='ground_3'){
     afterTwo.push(e);
     if(e.phase==='strike')strikeFoot=feet();
    }
    if(e.type!=='hit')continue;
    if(e.targetId==='player')incoming.push(e);
    if(e.actorId!=='player')continue;
    played.push(e);
    if(e.moveId==='ground_3'&&follow<0)follow=i+1;
    if(after>=0||e.moveId!=='ground_'+beat)continue;
    if(beat===1){next=i+1;beat++;}
    else{
     after=i;
     fork={tick:i,time:round(e.time),foot:feet(),foe:[round(enemy.x),round(enemy.y),enemy.action?.id,enemy.action?.phase],prefix:[...played]};
    }
   }
  }
  expect(fork).toBeDefined();expect(strikeFoot).toBeDefined();
  const start=afterTwo.find(e=>e.phase==='start')!,strike=afterTwo.find(e=>e.phase==='strike')!;
  return {fork:fork!,strikeFoot: strikeFoot!,start,strike,
    out:played.filter(e=>e.moveId==='ground_3'||e.moveId==='ground_4').map(e=>[e.moveId,e.targetId,e.amount,round(e.time)]),
    incoming:incoming.map(e=>[e.moveId,e.amount,round(e.time)])};
 }finally{k.dispose();s.dispose();}
}
it('moves the exact same sword out of the real kiln arrow line and into the advancing Ashbone after a true J2',()=>{
 const plain=run(kiln,'plain'),side=run(kiln,'step'),wrong=run(kiln,'other'),late=run(kiln,'late');
 expect([plain,wrong,late].map(x=>x.fork)).toEqual(Array(3).fill(side.fork));
 expect(side.fork.foot).toEqual([361.831,421.44392,0,220,110,0]);
 expect(side.fork.foe).toEqual([425.10404,449.61952,'ashbone-0','startup']);
 expect(side.start.data).toEqual(plain.start.data);
 expect([side.start.text,plain.start.text]).toEqual(['斜贯步','贯步']);
 expect([round(side.strike.time),side.strikeFoot,plain.strikeFoot]).toEqual([1.93333,
   [382.35273,455.44392,0,220,110,0],[399.05259,421.44392,0,220,110,0]]);
 expect(side.out).toEqual([['ground_3','kiln/mob0',30,1.93333]]);expect(side.incoming).toEqual([]);
 expect(plain.out).toEqual([]);expect(plain.incoming).toEqual([['cinderbow-0',15,2.33333]]);
 expect(wrong.out).toEqual([]);expect(wrong.strikeFoot[1]).toBe(387.44392);
 expect(late.out).toEqual([]);expect(late.incoming).toEqual([['ashbone-0',14,2.38333]]);
});
it('the true Herl lane and the true long straight thrust have opposite winners, with no artificial contact',()=>{
 const turn=run(recovery,'step'),normal=run(recovery,'plain'),short=run(straight,'step'),long=run(straight,'plain');
 expect(turn.fork).toEqual(normal.fork);expect(long.fork).toEqual(short.fork);
 expect(turn.fork.foe.slice(2)).toEqual(['rootwarden-thorn','recovery']);
 expect(turn.out).toEqual([['ground_3','chief/chief',38,2.8],['ground_4','chief/chief',35,3.01667]]);
 expect(normal.out).toEqual([]);expect(short.out).toEqual([]);
 expect(long.out).toEqual([['ground_3','chief/chief',34,3.33333]]);
 expect([turn,normal,short,long].map(x=>x.incoming)).toEqual([[],[],[],[]]);
});
it('accepts ordinary staggered key order but keeps held strafing, held autofire and both-axis attacks on the regular thrust',()=>{
 const held=run({...kiln,keep:18},'held'),spam=run({...kiln,keep:18},'spam'),diagonal=run(kiln,'diagonal');
 expect([held,spam,diagonal].map(v=>v.start.text)).toEqual(['贯步','贯步','贯步']);
 expect([held,spam].map(v=>v.out)).toEqual(Array(2).fill([['ground_3','kiln/mob0',30,1.93333]]));
 expect(diagonal.incoming).toEqual([['cinderbow-0',15,2.33333]]);
 const staggered=run(kiln,'staggered');
 expect(staggered.out).toEqual([['ground_3','kiln/mob0',30,1.93333]]);expect(staggered.incoming).toEqual([]);
 expect(staggered.start.text).toBe('斜贯步');
});
