import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {tideDirectionReadout} from '../../src/ui/bossReadout';
import type {ActorViewState,CombatEvent,ZoneViewState} from '../../src/shared/types';
import earned from './fixtures/earned-mage-tidalwell-chief.raw.json';

const rite='tidalwidow-rite';
type Edge=readonly [number,string,boolean];
const tap=(t:number,k:string):Edge[]=>[[t,k,true],[t,k,false]];
// Real normal loadout; this pulse sequence gets interrupted by a phase shift.
const interrupt:Edge[]=[[0,'KeyD',true],[90,'KeyJ',true],[169,'KeyD',false],...tap(170,'KeyV'),[199,'KeyD',true],[200,'KeyD',false],
 ...tap(255,'KeyR'),[304,'KeyA',true],[322,'KeyA',false],...tap(340,'KeyQ'),...tap(425,'KeyE'),[472,'KeyD',true],
 [495,'KeyD',false],...tap(510,'KeyV'),[511,'KeyD',true],[512,'KeyD',false]];
function live(mode:'read'|'rim'|'stay'|'miss'|'cancel'){
 const c=new Campaign(structuredClone(earned) as unknown as ConstructorParameters<typeof Campaign>[0],null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width!,difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 sim.restore(c.checkpoint()!);
 const controls=new InputController(new EventTarget() as Window);
 const events:CombatEvent[]=[],feet:Array<[number,number,number]>=[];let eye:ZoneViewState|undefined,lead=0,surge=0,held=new Set<string>();
 try {
  for(let i=0;i<720;i++){
   const p=sim.player,keys=new Set<string>(),foe=sim.enemies.find(e=>!e.dead&&e.definitionId==='tidalwidow');
   const moveToward=(x:number,y:number,dx:number,dy:number)=>{
    if(Math.abs(x-p.x)>dx)keys.add(x>p.x?'KeyD':'KeyA');
    if(Math.abs(y-p.y)>dy)keys.add(y>p.y?'KeyS':'KeyW');
   };
   if(mode==='cancel'){
    for(const [t,key,on] of interrupt)if(t===i)controls.setKey(key,on);
   }else if(foe&&surge){
    moveToward(foe.x,foe.y,305,6);
    if(Math.abs(foe.x-p.x)>6&&Math.sign(foe.x-p.x)!==p.dir)keys.add(foe.x>p.x?'KeyD':'KeyA');
    keys.add('KeyJ');
   }else if(eye){
    const offset=mode==='rim'?105:!lead&&(mode==='read'||mode==='miss')?145:mode==='miss'?103:0;
    moveToward(eye.x+offset,eye.y+(mode==='miss'&&lead?42:0),3,3);
   }
   for(const k of held)if(!keys.has(k))controls.setKey(k,false);
   for(const k of keys)if(!held.has(k))controls.setKey(k,true);
   held=keys;sim.update(1/60,controls.sample());const s=sim.snapshot;
   eye??=s.zones.find(z=>z.tideCue==='eye');
   const current=sim.drainEvents();events.push(...current);
   for(const e of current){
    if(e.moveId===rite&&e.type==='zone'&&e.kind==='ritual-circle'&&e.phase==='pulse'){
     if(!lead)lead=e.time;else surge=e.time;
     feet.push([s.player.x-eye!.x,s.player.y-eye!.y,s.player.z]);
    }
   }
   if(surge&&s.time-surge>1.65)break;
  }
  return {lead,surge,feet,changedPhase:events.some(e=>e.type==='phase'&&e.phase==='2'),opens:events.filter(e=>e.moveId===rite&&e.phase==='opening'),hits:events.filter(e=>e.moveId===rite&&e.type==='hit'&&e.targetId==='player').map(e=>e.amount),follow:events.filter(e=>e.time>surge&&e.type==='hit'&&e.actorId==='player'&&e.targetId==='chief/chief').map(e=>[e.time,e.amount,e.data?.opening===true])};
 }finally{controls.dispose();sim.dispose();}
}

it('a true exit and return creates a usable counter; merely surviving does not',()=>{
 const read=live('read'),rim=live('rim'),stay=live('stay'),miss=live('miss');

 for(const v of [read,rim,stay,miss])expect(v.feet).toHaveLength(2);
 expect(read.feet[0][0]).toBeGreaterThan(114);
 expect(Math.abs(read.feet[1][0])).toBeLessThan(8);
 expect([read.hits,rim.hits,stay.hits,miss.hits]).toEqual([[],[],[28],[37]]);
 expect(read.opens).toHaveLength(1);
 expect(read.opens[0].time).toBe(read.surge);
 expect(read.follow.some(([t,n,b])=>Number(t)>read.surge&&Number(n)>0&&b)).toBe(true);
 for(const v of [rim,stay,miss])expect(v.opens).toEqual([]);
});

it('a real phase transition after the first pulse cannot turn a forecast into an opening',()=>{
 const stopped=live('cancel');
 expect(stopped.changedPhase).toBe(true);
 expect(stopped.lead).toBeGreaterThan(0);
 expect(stopped.surge).toBe(0);
 expect(stopped.opens).toEqual([]);
});

it('reads only its own visible pending phases and never claims an opening early',()=>{
 const boss={definitionId:'tidalwidow',uid:'chief/chief',dead:false,stagger:0,statuses:{}} as ActorViewState;
 const make=(tideCue:ZoneViewState['tideCue'],delay:number)=>({owner:boss.uid,life:2,tideCue,delay}) as ZoneViewState;
 const eye=make('eye',1.1);
 expect(tideDirectionReadout(boss,[make('lead',.3),eye])).toBe('潮印 · 先离开红圈');
 expect(tideDirectionReadout(boss,[make('lead',0),eye])).toBeNull(); // actual red splash still drawn
 expect(tideDirectionReadout(boss,[eye])).toBe('回到青眼中心 · 争取反击');
 expect(tideDirectionReadout(boss,[{...eye,owner:'summon'}])).toBeNull();
 expect(tideDirectionReadout(boss,[make('eye',0)])).toBeNull();
 expect(tideDirectionReadout({...boss,statuses:{...boss.statuses,opening:1}},[eye])).toBeNull();
});
