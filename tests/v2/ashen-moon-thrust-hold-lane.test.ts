import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,ZoneViewState} from '../../src/shared/types';

const fixtures={
 chief:'bf91f387a530b8270eda96188ad0c2425eb1a0b5a184efb5ed71d6f58a7b62c3',
 steps:'268ca10bebde05409f1c2f0fa6e89b13d06ecc13bbe91b48bbeb9f3b4c9cdc9f',
} as const;
type Room=keyof typeof fixtures;
type Arm='plant'|'drive'|'directed'|'lunge'|'light';
type Route={room:Room;x?:number;y?:number;walk:number;lean?:number;wait?:number;rim?:boolean;turnLate?:boolean};
const close:Route={room:'chief',x:635,y:360,walk:135};
const far:Route={room:'chief',x:330,y:360,walk:70};
const shank:Route={room:'steps',walk:119,lean:20,wait:0};
const round=(n:number)=>Math.round(n*1e5)/1e5;
const shot='tidalwidow-rite';

function run(q:Route,mode:Arm){
 // Standard first trip from a real Lv7 sword Q2 clear. A legal learn in
 // Moonquay installs C; the chief receipt follows nine actual room kills.
 const boat=readFileSync(new URL('./fixtures/earned-sword-tidalwell-'+q.room+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(boat).digest('hex')).toBe(fixtures[q.room]);
 const c=new Campaign(JSON.parse(boat.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.run?.dungeon,c.state.run?.room,c.state.run?.entryLevel]).toEqual(['swordsman','standard','tidalwell',q.room,7]);
 expect(c.missionStatus('q2')).toBe('complete');expect(c.missionStatus('q3')).toBe('active');
 expect(c.state.clears.tidalwell??0).toBe(0);expect(c.getLoadout().equipped[4]).toBe('moon_thrust');
 if(q.room==='chief')expect(Object.values(c.state.run!.slain).map(v=>v.length)).toEqual([3,3,3]);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
     difficulty:'standard',seed:c.state.runCounter+17});
 const resume=c.checkpoint();if(resume)s.restore(resume);
 const i=new InputController(new EventTarget() as Window),p=s.player,boss=s.enemies[0];
 const hits:CombatEvent[]=[],taken:CombatEvent[]=[],starts:CombatEvent[]=[],opens:CombatEvent[]=[];
 let eye:ZoneViewState|undefined,lead=0,surge=0,held=new Set<string>(),at=-1,follow=-1,paid=0,cooldown=0;
 const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
 const key=(x:number)=>x>=0?'KeyD':'KeyA';
 const foot=(e= p)=>[round(e.x),round(e.y),round(e.z),e.hp,e.stamina,round(e.invulnerable)];
 const times:{t:number;rel:number[]}[]=[];
 let fork:{t:number;p:number[];e:number[]}|undefined;
 try{
  for(let t=0;t<760&&!p.dead;t++){
   const now=new Set<string>();
   const move=(x:number,y:number)=>{
    if(Math.abs(x-p.x)>3)now.add(key(x-p.x));
    if(Math.abs(y-p.y)>3)now.add(y>p.y?'KeyS':'KeyW');
   };
   if(q.room==='chief'){
    if(at<0){
     if(eye)move(eye.x+(q.rim?107:lead?65:-145),eye.y);
     else if(t<q.walk)move(q.x!,q.y!);
    }
   }else{
    if(t<q.walk)now.add('KeyD');
    if(t<Math.abs(q.lean||0))now.add(q.lean!<0?'KeyW':'KeyS');
    if(t===q.walk+(q.wait||0)){at=t;fork={t:round(s.snapshot.time),p:foot(),e:foot(boss)};}
   }
   for(const k of held)if(!now.has(k))i.setKey(k,false);
   for(const k of now)if(!held.has(k))i.setKey(k,true);
   held=now;
   if(t===at){
    const face=key(boss.x-p.x);
    if((boss.x>=p.x?1:-1)!==p.dir)tap(face);
    if(mode==='lunge'){i.setKey(face,true);tap('KeyI');i.setKey(face,false);}
    else if(mode==='light'){tap('KeyJ');follow=t+18;}
    else{
     if(mode==='directed')i.setKey(face,true);
     if(mode!=='drive')i.setKey('KeyS',true);
     tap('KeyC');
     if(mode==='drive')i.setKey('KeyS',true); // same sampled step, ordinary skill edge
     i.setKey('KeyS',false);
     if(mode==='directed')i.setKey(face,false);
    }
   }
   if(t===follow){
    const turn=q.turnLate&&Math.sign(boss.x-p.x)!==p.dir?key(boss.x-p.x):null;
    if(turn)i.setKey(turn,true);tap('KeyJ');if(turn)i.setKey(turn,false);
   }
   const before=p.stamina;s.update(1/60,i.sample());
   eye??=s.snapshot.zones.find(z=>z.tideCue==='eye');
   for(const e of s.drainEvents()){
    if(e.type==='zone'&&e.moveId===shot&&e.phase==='pulse'&&round(e.time)!==times.at(-1)?.t){
     times.push({t:round(e.time),rel:[round(p.x-eye!.x),round(p.y-eye!.y),p.z]});
     if(!lead)lead=e.time;
     else if(!surge){surge=e.time;at=t+1;fork={t:round(s.snapshot.time),p:foot(),e:foot(boss)};}
    }
    if(e.phase==='opening'&&e.moveId===shot)opens.push(e);
    if(at<0)continue;
    if(e.actorId==='player'&&e.type==='action'&&e.phase==='start'){
     starts.push(e);
     if(e.moveId==='moon_thrust'){paid=before-p.stamina;cooldown=p.cooldowns.moon_thrust;}
    }
    if(e.type==='hit'&&e.targetId==='player')taken.push(e);
    if(e.type==='hit'&&e.actorId==='player'){
     hits.push(e);
     if(e.moveId==='moon_thrust'&&follow<0)follow=t+(q.turnLate?10:1);
    }
   }
   if(fork&&s.snapshot.time-fork.t>1.25)break;
  }
  expect(fork).toBeDefined();
  return {fork,foot:foot(),foe:foot(boss),times,charged:starts.find(e=>e.moveId==='moon_thrust'),paid,cooldown,
    opens:opens.map(e=>[round(e.time),e.duration]),hits:hits.map(e=>[e.moveId,e.amount,e.data?.opening,round(e.time)]),taken};
 }finally{i.dispose();s.dispose();}
}
function sameCost(a:ReturnType<typeof run>,b:ReturnType<typeof run>){
 expect(a.fork).toEqual(b.fork);expect(a.times).toEqual(b.times);
 expect([a.paid,b.paid,a.cooldown,b.cooldown]).toEqual([20,20,6.2,6.2]);
 expect([a.charged?.text,b.charged?.text]).toEqual(['驻月刺','踏星穿月']);
 expect(a.charged?.data).toEqual(b.charged?.data);
 expect(a.charged?.time).toEqual(b.charged?.time);
}

it('true out/back into the tide eye leaves a same-side J at the paid blade, not from multiplied damage',()=>{
 const plant=run(close,'plant'),drive=run(close,'drive'),lunge=run(close,'lunge'),light=run(close,'light');
 sameCost(plant,drive);
 expect(plant.times).toEqual([{t:7.43333,rel:[-144.65021,0,0]},{t:8.81667,rel:[65.74979,0,0]}]);
 expect(plant.opens).toEqual([[8.81667,1.5]]);expect(drive.opens).toEqual(plant.opens);
 expect(plant.fork?.p).toEqual([670.89863,362.55371,0,300,126,0]);
 expect(plant.hits).toEqual([['moon_thrust',182,true,8.96667],['ground_1',62,true,9.1]]);
 expect(drive.hits).toEqual([['moon_thrust',182,true,8.95]]);
 expect(plant.foot[0]).toBeLessThan(plant.foe[0]);expect(drive.foot[0]).toBeGreaterThan(drive.foe[0]);
 expect([plant,lunge,light,drive].map(v=>v.taken)).toEqual([[],[],[],[]]);
 expect(lunge.hits).toEqual([['sword_lunge',85,true,8.93333]]);
 expect(light.hits.map(e=>e.slice(0,3))).toEqual([['ground_1',62,true],['ground_2',69,true]]);
});

it('a real far tide read needs to travel; paying for the short thrust does not grant a hit or cheeky opening',()=>{
 const plant=run(far,'plant'),drive=run(far,'drive'),rim=run({...close,rim:true},'plant'),turn=run({...close,turnLate:true},'drive');
 sameCost(plant,drive);
 expect(plant.opens).toEqual([[8.48333,1.5]]);expect(plant.hits).toEqual([]);
 expect(drive.hits).toEqual([['moon_thrust',182,true,8.8],['ground_1',62,true,8.88333]]);
 expect(rim.opens).toEqual([]);
 expect(rim.hits).toEqual([['moon_thrust',146,false,8.95],['ground_1',49,false,9.1]]);
 // Crossing and deliberately turning back can pay more, at a later time and from the other side.
 expect(turn.hits).toEqual([['moon_thrust',182,true,8.95],['sword_pivot',80,true,9.13333]]);
 expect(turn.foot[0]).toBeGreaterThan(turn.foe[0]);
 const beyond=run({...far,x:310},'drive');
 expect(beyond.opens).toEqual([[8.53333,1.5]]);
 expect(beyond.fork!.e[0]-beyond.fork!.p[0]).toBeGreaterThan(drive.fork!.e[0]-drive.fork!.p[0]);
 expect(beyond.hits).toEqual([]);
});

it('at the actual first brine knight the plain thrust and the committed near-side thrust still share cost and damage',()=>{
 const plant=run(shank,'plant'),drive=run(shank,'drive'),lunge=run(shank,'lunge'),directed=run(shank,'directed');
 sameCost(plant,drive);
 expect(plant.hits).toEqual([['moon_thrust',127,false,2.16667],['ground_1',43,false,2.26667]]);
 expect(drive.hits).toEqual([['moon_thrust',127,false,2.13333]]);
 expect(lunge.taken.map(e=>[e.moveId,e.amount])).toEqual([['brineknight-1',26]]);
 expect(directed.charged?.text).toBe('踏星穿月');
});

it('keep the real long route for two bodies or for crossing an incoming harpoon',()=>{
 const group:Route={room:'steps',walk:146,lean:20,wait:55};
 const plant=run(group,'plant'),drive=run(group,'drive');
 sameCost(plant,drive);
 expect(plant.hits.map(x=>x.slice(0,3))).toEqual([['moon_thrust',127,false],['ground_1',43,false]]);
 expect(drive.hits.map(x=>x.slice(0,3))).toEqual([['moon_thrust',127,false],['moon_thrust',127,false],['riposte',13,false]]);
 const exposed:Route={room:'steps',walk:35,lean:0,wait:55};
 const short=run(exposed,'plant'),through=run(exposed,'drive');
 sameCost(short,through);
 expect(short.taken.map(e=>[e.moveId,e.amount])).toContainEqual(['harpooner-0',26]);
 expect(through.taken.map(e=>[e.moveId,e.amount])).not.toContainEqual(['harpooner-0',26]);
});
