import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

type Edge=readonly [worldTick:number,key:string,down:0|1];
type Receipt=CombatEvent&{tick:number;world:number};
const raw=readFileSync(new URL('./fixtures/first-mage-herl-hound-earned.raw.json',import.meta.url),'utf8');
const shade='chief/chief-shade-3',bite='thornhound-1',pounce='thornhound-0';
// Trusted keys in the standard new-mage chapter acceptance route. The
// actual first-entry archive was earned through both rooms (Lv2, seed18).
// Key timestamps are in simulation ticks, not wall ticks lost to hitstop.
const prefix:Edge[]=[
 [15,"KeyD",1], [86,"KeyD",0], [87,"KeyK",1], [88,"KeyK",0],
 [93,"KeyJ",1], [94,"KeyE",1], [96,"KeyE",0], [109,"KeyQ",1],
 [110,"KeyQ",0], [132,"KeyE",1], [134,"KeyE",0], [151,"KeyR",1],
 [152,"KeyR",0], [193,"KeyJ",0], [195,"KeyS",1], [228,"KeyS",0],
 [296,"KeyA",1], [298,"KeyW",1], [304,"KeyA",0], [321,"KeyJ",1],
 [322,"KeyQ",1], [324,"KeyQ",0], [337,"KeyW",0], [341,"KeyE",1],
 [343,"KeyE",0], [429,"KeyR",1], [431,"KeyR",0], [503,"KeyQ",1],
 [504,"KeyQ",0], [551,"KeyE",1], [553,"KeyE",0], [558,"KeyJ",0],
 [560,"KeyS",1], [595,"KeyS",0], [649,"KeyD",1], [651,"KeyW",1],
 [665,"KeyD",0], [681,"KeyJ",1], [682,"KeyE",1], [684,"KeyE",0],
 [690,"KeyW",0], [697,"KeyQ",1], [699,"KeyQ",0], [721,"KeyR",1],
 [723,"KeyR",0], [892,"KeyQ",1], [894,"KeyQ",0], [911,"KeyE",1],
 [912,"KeyE",0], [942,"KeyJ",0], [944,"KeyA",1], [950,"KeyA",0],
 [959,"KeyJ",1], [974,"KeyJ",0], [976,"KeyD",1], [993,"KeyD",0],
 [995,"KeyJ",1], [1002,"KeyJ",0], [1004,"KeyS",1], [1045,"KeyS",0],
 [1097,"KeyW",1], [1110,"KeyA",1], [1127,"KeyA",0], [1128,"KeyW",0],
 [1130,"KeyJ",1], [1132,"KeyE",1], [1133,"KeyE",0], [1143,"KeyJ",0],
 [1145,"KeyD",1], [1146,"KeyS",1], [1153,"KeyD",0], [1154,"KeyJ",1],
 [1156,"KeyQ",1], [1158,"KeyQ",0], [1166,"KeyS",0], [1175,"KeyE",1],
 [1177,"KeyE",0], [1193,"KeyJ",0], [1195,"KeyA",1], [1197,"KeyW",1],
 [1205,"KeyA",0], [1218,"KeyW",0], [1220,"KeyD",1], [1234,"KeyD",0],
 [1236,"KeyJ",1], [1237,"KeyS",1], [1239,"KeyQ",1], [1241,"KeyQ",0],
 [1254,"KeyJ",0], [1255,"KeyA",1], [1264,"KeyS",0], [1266,"KeyW",1],
 [1274,"KeyA",0], [1276,"KeyD",1], [1285,"KeyD",0], [1286,"KeyW",0],
 [1288,"KeyJ",1], [1290,"KeyQ",1], [1291,"KeyQ",0], [1299,"KeyS",1],
];
const f=(n:number)=>+n.toFixed(5);
const down=(at:number,key:string,span=1):Edge[]=>[[at,key,1],[at+span,key,0]];
function trial(cut:number,limit:number,branch:Edge[]=[]){
 const c=new Campaign(JSON.parse(raw),null),room=c.currentRoom()!;
 expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.dungeon,room.key,c.state.runCounter])
   .toEqual(['mage',2,'standard','rootcourt','chief',1]);
 expect(c.state.run?.slain).toMatchObject({path:['path/mob0','path/mob1'],kiln:['kiln/mob0','kiln/mob1','kiln/mob2']});
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,
   spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const keys=new InputController(new EventTarget() as Window),p=s.player;
 const tape=prefix.filter(v=>v[0]<cut).concat([[cut,'KeyJ',0],[cut,'KeyS',0]],branch);
 const receipts:Receipt[]=[],frames=new Map<number, {
   foot:number[];lastZ:number;beforeInv:number;hp:number;h:number[];hTop:number;
 }>();
 let idx=0;
 try{
  for(let tick=0;tick<1600&&s.snapshot.time*60<limit-.001;tick++){
   const w=Math.round(s.snapshot.time*60);
   while(idx<tape.length&&tape[idx][0]<=w){const [_,key,on]=tape[idx++];keys.setKey(key,!!on);}
   const beforeInv=p.invulnerable;
   s.update(1/60,keys.sample());
   const world=Math.round(s.snapshot.time*60),a=s.enemies.find(x=>x.uid===shade);
   if(a&&world>w)frames.set(world,{foot:[f(p.x),f(p.y),f(p.z)],lastZ:f(p.previous.z),
    beforeInv,hp:p.hp,h:[f(a.x),f(a.y),f(a.z)],hTop:a.z+body(a).height});
   for(const e of s.drainEvents())receipts.push({...e,tick,world});
  }
 }finally{keys.dispose();s.dispose();}
 return {frames,receipts,cues:(move:string,phase:string)=>receipts.filter(e=>e.moveId===move&&e.phase===phase),
   hurts:(move:string)=>receipts.filter(e=>e.type==='hit'&&e.targetId==='player'&&e.moveId===move)};
}

it('真赫尔右犬回头咬不到普通高跳，但原收势仍能实打',()=>{
 const r=trial(1307,1384,[...down(1310,'Space'),...down(1361,'KeyR',2)]);
 expect(r.cues('rootwarden-4','strike')[0]).toMatchObject({world:851,actorId:'chief/chief'});
 expect(r.receipts.find(e=>e.type==='phase'&&e.actorId==='chief/chief')).toMatchObject({world:715,phase:'2'});
 expect(r.cues(bite,'windup')).toHaveLength(1);
 expect(r.cues(bite,'windup')[0]).toMatchObject({world:1292,actorId:shade});
 expect(r.cues(bite,'strike')[0]).toMatchObject({world:1329,actorId:shade});
 expect(r.frames.get(1329)).toMatchObject({foot:[619.24446,535.76315,100.875],lastZ:98.325,beforeInv:0,hp:172,
   h:[682.67747,535.39605,0],hTop:76});
 expect(r.hurts(bite)).toHaveLength(0);
 expect(r.cues(bite,'opening')).toEqual([expect.objectContaining({world:1338,actorId:shade,duration:.83})]);
 expect(r.receipts.find(v=>v.type==='hit'&&v.actorId==='player'&&v.moveId==='spark_chain'&&v.targetId===shade))
  .toMatchObject({world:1371,amount:38,data:{opening:true}});
});

it('同脚同预备的落地和迟跳仍吃14，没有量化削弱或假开窗',()=>{
 for(const [branch,z] of [[[],0],[down(1321,'Space'),53.42222]] as const){
  const r=trial(1307,1384,[...branch]);
  expect(r.cues(bite,'strike')[0]).toMatchObject({world:1329,actorId:shade});
  expect(r.frames.get(1329)).toMatchObject({foot:[619.24446,535.76315,z],beforeInv:0,hp:158,
   h:[682.67747,535.39605,0],hTop:76});
  expect(r.hurts(bite)).toEqual([expect.objectContaining({world:1329,actorId:shade,amount:14})]);
  expect(r.cues(bite,'opening')).toHaveLength(0);
  expect(r.hurts(pounce).map(x=>[x.world,x.amount])).toEqual([[941,18],[982,18],[1103,18],[1211,18]]);
 }
});

it('双犬已经各自锁定后仍可同走法步出两道实扑，不依赖无敌或回咬修正',()=>{
 const r=trial(918,1001,down(918,'KeyW',20));
 expect(r.cues(pounce,'windup').map(e=>[e.world,e.actorId])).toEqual([[876,'chief/chief-shade-2'],[914,shade]]);
 expect(r.cues(pounce,'strike').map(e=>[e.world,e.actorId])).toEqual([[936,'chief/chief-shade-2'],[974,shade]]);
 expect(r.cues(pounce,'opening').map(e=>[e.world,e.actorId])).toEqual([[953,'chief/chief-shade-2'],[997,shade]]);
 expect(r.hurts(pounce)).toHaveLength(0);
 expect(r.frames.get(974)).toMatchObject({foot:[679.01254,388.56010,0],beforeInv:0,hp:244});
});
