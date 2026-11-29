import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,ZoneViewState} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/earned-native-sword-final-chief.raw.json',import.meta.url));
const rite='ringless-rite';
type Foot={x:number;y:number;z?:number};
const inside=(p:Foot,z:ZoneViewState)=>Math.hypot((p.x-z.x)/z.radius,(p.y-z.y)/z.depth)<1;
function drive(distance:number,stay=false){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('5d9720982fcf1ccae195b4bfcbcaa9357cd14fbd783ce2abc298483789ac44da');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.difficulty,c.state.classId,c.state.run?.dungeon,c.state.run?.room]).toEqual(['standard','swordsman','hollowthrone','chief']);
 const checkpoint=c.checkpoint()!;
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width!,difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 s.restore(checkpoint);
 const key=new InputController(new EventTarget() as Window);
 const foe=s.enemies.find(e=>e.definitionId==='ringless')!,events:CombatEvent[]=[];
 let grip=new Set<string>(),waves:ZoneViewState[]|undefined,up:number|undefined,time=0,cracked=0;
 try{
  for(let i=0;i<1050;i++){
   const p=s.player,f=s.snapshot;
   const found=f.zones.filter(z=>z.owner===foe.uid&&z.kind==='ritual-circle'&&z.life>0);
   if(!waves&&found.length===3){
    waves=found.map(z=>({...z}));time=f.time;
    up=[380,510].sort((a,b)=>waves!.filter(z=>!inside({x:p.x,y:b},z)).length-waves!.filter(z=>!inside({x:p.x,y:a},z)).length||Math.abs(p.y-a)-Math.abs(p.y-b))[0];
   }
   const flags=new Set<string>();
   const walk=(x:number,y:number,dx=9,dy=7)=>{
    if(Math.abs(x-p.x)>dx)flags.add(x>p.x?'KeyD':'KeyA');
    if(Math.abs(y-p.y)>dy)flags.add(y>p.y?'KeyS':'KeyW');
   };
   let q=false;
   if(!waves){
    walk(distance<105?foe.x+(foe.x>=p.x?-distance:distance):Math.max(39,foe.x-distance),foe.y,8,7);
    if(p.hp<p.maxHp*.46&&p.flasks&&i%150===100)flags.add('KeyH');
   }else if(!cracked){
    if(!stay)walk(p.x,up!,40,5);
   }else{
    walk(foe.x+(p.x<foe.x?-57:57),foe.y,9,8);
    if(Math.abs(foe.y-p.y)<29&&Math.abs(foe.x-p.x)<105){
     if((foe.x-p.x)*p.dir<0){flags.delete('KeyD');flags.delete('KeyA');flags.add(foe.x>p.x?'KeyD':'KeyA');}
     flags.add('KeyJ');
     q=!events.some(e=>e.actorId==='player'&&e.moveId==='ember_slash');
    }
   }
   for(const k of grip)if(!flags.has(k))key.setKey(k,false);
   for(const k of flags)if(!grip.has(k))key.setKey(k,true);grip=flags;
   if(q){key.setKey('KeyQ',true);key.setKey('KeyQ',false);}
   s.update(1/60,key.sample());
   for(const e of s.drainEvents()){
    events.push(e);
    if(e.type==='message'&&e.text?.includes('倒影反噬'))cracked=e.time;
   }
   if(s.player.dead||waves&&s.snapshot.time-time>4.4)break;
  }
 }finally{key.dispose();s.dispose();}
 return {waves,cracked,pulses:events.filter(e=>e.type==='zone'&&e.moveId===rite&&e.phase==='pulse'),
  openings:events.filter(e=>e.type==='action'&&e.moveId===rite&&e.phase==='opening'),
  hurts:events.filter(e=>e.type==='hit'&&e.targetId==='player'&&e.moveId===rite).map(e=>e.amount),
  contacts:events.filter(e=>e.type==='hit'&&e.actorId==='player'&&e.targetId===foe.uid).map(e=>[e.time,e.amount,e.data?.opening===true])};
}
it('真终战原生门档：贴身留下两道实际倒影，第二道击中王时才有1.7秒真追击，并且第三道停止',()=>{
 const root=drive(34),wide=drive(76);
 expect(root.waves).toHaveLength(3);
 expect(root.hurts).toEqual([]);expect(wide.hurts).toEqual([]);
 expect(root.pulses).toHaveLength(2);expect(wide.pulses).toHaveLength(3);
 expect(root.openings).toHaveLength(1);expect(wide.openings).toEqual([]);
 const open=root.openings[0];expect(open.actorId).toBe('chief/chief');
 expect(open.duration).toBe(1.7);expect(open.time).toBe(root.pulses[1].time);expect(open.time).toBe(root.cracked);
 expect(root.contacts[0]).toEqual([expect.any(Number),123,true]);
 expect(root.contacts.some(e=>e[2]===false)).toBe(true);
});
it('同一贴身双响，没走出真正落点依旧吃伤，反噬不送无敌',()=>{
 const stay=drive(34,true);
 expect(stay.pulses).toHaveLength(2);
 expect(stay.hurts).toEqual([51,51]);
 expect(stay.openings).toHaveLength(1);
});

it('边缘贴近只让第三道真倒影反噬，不提前取消还没取得的惩罚',()=>{
 const edge=drive(44);
 expect(edge.pulses).toHaveLength(3);
 expect(edge.hurts).toEqual([]);
 expect(edge.openings).toHaveLength(1);
 expect(edge.pulses.slice(0,2).every(p=>p.time<edge.cracked)).toBe(true);
 expect(edge.pulses[2].time).toBe(edge.cracked);
 expect(edge.openings[0]).toMatchObject({time:edge.cracked,duration:1.7});
});
