import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const fixtures={
 path:['first-rootcourt-path-entry','c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26',1],
 kiln:['first-sword-kiln-rise-retreat','eadbc9641aa9d4816de9c9f3e0d57d4a1e517e6f44db35042dcb3a43b08e2a9e',1],
 chief:['first-herl-neutral-confirm','74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2',2]
} as const;
type Room=keyof typeof fixtures;
type Choice='neutral'|'forward'|'hold'|'wrong'|'whiff'|'stop'|'auto';
type Route={room:Room;walk:number;wait:number;lean:number;beats:2|5;delay:number};
type Timed=CombatEvent&{tick:number};
const round=(x:number)=>Math.round(x*1e5)/1e5;
function play(q:Route,choice:Choice){
 const [file,sha,lvl]=fixtures[q.room],raw=readFileSync(new URL('./fixtures/'+file+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.room]).toEqual(['swordsman','standard',lvl,q.room]);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
   spawn:{x:176,y:445},difficulty:'standard',seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),p=s.player,all:Timed[]=[];
 const feet=()=>[round(p.x),round(p.y),round(p.z),p.hp,round(p.stamina),p.invulnerable];
 const frames:Array<{tick:number;t:number;at:ReturnType<typeof feet>;phase:string|undefined;move:string|undefined}>=[], depth=q.lean<0?'KeyW':'KeyS';
 const tap=(code:string)=>{input.setKey(code,true);input.setKey(code,false);};
 let next=q.walk+q.wait,beat=1,press='',fork:undefined|{tick:number;t:number;at:ReturnType<typeof feet>;dir:number;foe:unknown[];prefix:Timed[]};
 try{
  for(let i=0;i<(fork?fork.tick+(q.beats===2?68:55):q.walk+q.wait+126);i++){
   if(!i){if(q.walk)input.setKey('KeyD',true);if(q.lean)input.setKey(depth,true);}
   if(i===q.walk)input.setKey('KeyD',false);
   if(i===Math.abs(q.lean))input.setKey(depth,false);
   if(i===next&&beat<=q.beats&&choice!=='whiff'){
    if(choice!=='auto')tap('KeyJ');else if(beat===1)input.setKey('KeyJ',true);
   }
   if(choice==='whiff'&&(i===0||i===17))tap('KeyJ');
   if(fork&&i===fork.tick+q.delay){
    if(choice==='forward'||choice==='wrong'){
     press=(fork.dir>0)===(choice==='forward')?'KeyD':'KeyA';
     input.setKey(press,true);
    }
    if(choice==='hold')input.setKey('KeyJ',true);
    if(q.beats===5&&choice!=='stop'&&choice!=='hold'&&choice!=='auto'||q.beats===2&&choice==='wrong')tap('KeyJ');
   }
   if(fork&&press&&i===fork.tick+q.delay+(q.beats===2?18:1))input.setKey(press,false);
   s.update(1/60,input.sample());
   const ev=s.drainEvents().map(e=>({...e,tick:i}));all.push(...ev);
   for(const e of ev){
    if(fork||e.type!=='hit'||e.actorId!==p.uid||e.moveId!=='ground_'+beat)continue;
    if(beat<q.beats){beat++;next=i+1;continue;}
    const f=s.enemies[0];
    fork={tick:i,t:round(e.time),at:feet(),dir:p.dir,
     foe:[f.uid,round(f.x),round(f.y),f.hp,f.action?.id,f.action?.phase,round(f.action?.elapsed??0)],
     prefix:all.filter(v=>v.type==='hit')};
   }
   frames.push({tick:i,t:round(s.snapshot.time),at:feet(),phase:p.action?.phase,move:p.action?.id});
  }
  return {fork,frames,all,
    outgoing:(id:string)=>all.filter(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId===id).map(e=>[e.targetId,e.amount,round(e.time)]),
    harm:all.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.moveId,e.amount,round(e.time)]),
    by:(id:string,phase:string)=>all.find(e=>e.type==='action'&&e.actorId==='player'&&e.moveId===id&&e.phase===phase)!};
 }finally{s.dispose();input.dispose();}
}

it('首访真亡卒：二刀命中回收脚，快速续刺保原拍，主动向前照吃柴刀',()=>{
 const q:Route={room:'path',walk:25,wait:31,lean:-6,beats:2,delay:1};
 const settle=play(q,'neutral'),walk=play(q,'forward'),continueJ=play({...q,delay:1},'hold');
 expect(walk.fork).toEqual(settle.fork);expect(continueJ.fork).toEqual(settle.fork);
 expect(settle.fork?.tick).toBe(71);
 expect(settle.fork?.at).toEqual([301.2164,430.86635,0,220,110,0]);
 expect(settle.outgoing('ground_2')).toEqual([['path/mob0',26,1.18333]]);
 const foot=settle.frames[83];expect(foot.phase).toBe('recovery');
 expect(foot.at).toEqual([285.73837,430.86635,0,220,110,0]);
 expect(settle.harm).toEqual([]);expect(walk.harm).toEqual([['ashbone-0',14,2.25]]);
 expect(settle.outgoing('ground_3')).toEqual([]);
 expect(continueJ.outgoing('ground_3')[0]).toEqual(['path/mob0',30,1.33333]);
 expect(settle.by('ground_2','end').tick).toBe(85);
});

it('空回刃仍原地正常收，窑窟相反情境不允许把收脚当无敌',()=>{
 const whiff=play({room:'path',walk:0,wait:0,lean:0,beats:2,delay:1},'whiff');
 expect(whiff.outgoing('ground_2')).toEqual([]);
 const g=whiff.frames.filter(f=>f.move==='ground_2'&&f.phase==='recovery');
 expect(g.length).toBeGreaterThan(4);expect(new Set(g.map(x=>x.at[0])).size).toBe(1);
 const kiln=play({room:'kiln',walk:34,wait:45,lean:2,beats:2,delay:20},'neutral');
 expect(kiln.fork?.foe[4]).toBe('ashbone-0');
 expect(kiln.harm).toEqual([['cinderbow-0',15,2.61667]]);
});

it('首访赫尔：六段可见卸重但仍真打44；前推和留重分别适用不同实际站位',()=>{
 const safe:Route={room:'chief',walk:130,wait:0,lean:-5,beats:5,delay:1};
 const settled=play(safe,'neutral'),base=play(safe,'forward');
 expect(settled.fork).toEqual(base.fork);
 const t=settled.by('ground_6','start').tick;
 expect(base.by('ground_6','start').tick).toBe(t);
 expect(settled.frames[t+4].at).toEqual([821.83919,433.22196,0,244,112,0]);
 expect(base.frames[t+4].at[0]-settled.frames[t+4].at[0]).toBeGreaterThan(21);
 expect(settled.by('ground_6','strike').data).toEqual(base.by('ground_6','strike').data);
 expect(settled.outgoing('ground_6')).toEqual([['chief/chief',44,3.36667]]);
 expect(base.outgoing('ground_6')).toEqual(settled.outgoing('ground_6'));
 expect([settled.harm,base.harm]).toEqual([[],[]]);
 const auto=play(safe,'auto'),autoStart=auto.by('ground_6','start');
 const wind=auto.frames[autoStart.tick+4];
 expect(wind.move).toBe('ground_6');expect(wind.phase).toBe('startup');
 expect(autoStart.x!-wind.at[0]).toBeLessThan(3);
 const back=q(154,29,-18,16),front=q(138,42,-2,16);
 const a=play(back,'neutral'),b=play(back,'forward'),c=play(front,'neutral'),d=play(front,'forward');
 expect(a.fork).toEqual(b.fork);expect(c.fork).toEqual(d.fork);
 expect([a.outgoing('ground_6'),b.outgoing('ground_6')]).toEqual([[],[['chief/chief',44,4.38333]]]);
 expect([a.harm,b.harm]).toEqual([[['rootwarden-2',26,4.33333]],[]]);
 expect([c.outgoing('ground_6'),d.outgoing('ground_6')]).toEqual([[['chief/chief',44,4.35]],[]]);
 expect([c.harm,d.harm]).toEqual([[['rootwarden-2',26,4.35]],[['rootwarden-2',26,4.33333]]]);
 function q(walk:number,wait:number,lean:number,delay:number):Route{return {room:'chief',walk,wait,lean,beats:5,delay};}
});
