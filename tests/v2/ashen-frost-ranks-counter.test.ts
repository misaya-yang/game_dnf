import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent,CombatSnapshot,ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));
const raw=readFileSync(new URL('./fixtures/earned-mage-bonepass-chief.raw.json',import.meta.url));
const rite='frostking-rite';
type Arm='follow'|'gap'|'late'|'stay'|'jump';
function painted(z:ZoneViewState,frame:CombatSnapshot){
 let ink=false;const g=new Proxy({},{get:(_,k)=>()=>{if(k==='moveTo'||k==='fillRect')ink=true;return g;}});
 const fx=Object.assign(Object.create(CombatEffects.prototype),{warning:g,latest:frame,settings:{effects:false,reducedFlash:true}});
 fx.warningZone(z);return ink;
}
function replay(arm:Arm){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('38018e06f518b7039ca850e11a18cfa4cbaf9a2dba973ab16beedabc05120e76');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width!,difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 sim.restore(c.checkpoint()!);
 const keys=new InputController(new EventTarget() as Window),all:CombatEvent[]=[],landings:Array<{t:number;y:number;z:number;flag:number}>=[],overlap:Array<readonly [number,boolean,boolean]>=[],onlySecond:boolean[]=[];
 let held=new Set<string>(), first=0, second=0, pressed=false, flagIds:number[]=[],secondIds:number[]=[];
 try{
  for(let t=0;t<860;t++){
   const p=sim.player,now=sim.snapshot,zs=now.zones;
   if(!flagIds.length){
    const found=zs.filter(z=>z.kind==='ritual-safe'&&z.owner==='chief/chief').sort((a,b)=>a.delay-b.delay);
    if(found.length===2){
     flagIds=found.map(z=>z.id);
     secondIds=zs.filter(z=>z.owner==='chief/chief'&&z.kind.startsWith('ritual-')&&z.delay===found[1].delay).map(z=>z.id);
    }
   }
   const flags=flagIds.map(id=>zs.find(z=>z.id===id));
   const want=new Set<string>();
   if(t<52)want.add('KeyA');
   if(flags[0]||flags[1]){
    const index=first?1:0,flag=flags[index];
    const target=arm==='gap'?412:arm==='stay'||arm==='late'&&!first?445:flag?.y;
    if(target!==undefined&&Math.abs(p.y-target)>3.3)want.add(p.y<target?'KeyS':'KeyW');
    if(arm==='jump'&&first&&!second&&!pressed&&flag&&flag.delay>0&&flag.delay<.16){want.add('Space');pressed=true;}
    if(flags[0]&&flags[1]&&flags[0].active&&flags[1].delay<=1.65)
     for(const q of zs.filter(q=>secondIds.includes(q.id)))overlap.push([t,painted(flags[0],now),painted(q,now)]);
    if(!flags[0]&&flags[1]&&flags[1].delay<=1.65)
     for(const q of zs.filter(q=>secondIds.includes(q.id)))onlySecond.push(painted(q,now));
   }
   for(const k of held)if(!want.has(k))keys.setKey(k,false);
   for(const k of want)if(!held.has(k))keys.setKey(k,true);
   held=want;
   sim.update(1/60,keys.sample());
   const e=sim.drainEvents();all.push(...e);
   for(const q of e.filter(e=>e.type==='zone'&&e.moveId===rite&&e.kind==='ritual-safe'&&e.phase==='pulse')){
    landings.push({t,y:sim.player.y,z:sim.player.z,flag:q.y!});
    if(!first)first=t;else second=t;
   }
   if(second&&t-second>12)break;
  }
  return {landings,overlap,onlySecond,opens:all.filter(e=>e.type==='action'&&e.moveId===rite&&e.phase==='opening'),hits:all.filter(e=>e.moveId===rite&&e.type==='hit'&&e.targetId==='player').map(e=>e.amount),open:sim.enemies[0].statuses.opening};
 }finally{keys.dispose();sim.dispose();}
}
it('only actual grounded footfalls under both successive flags buy one real opening',()=>{
 const yes=replay('follow'),gap=replay('gap'),late=replay('late'),stay=replay('stay'),jump=replay('jump');
 for(const r of [yes,gap,late,stay,jump]){expect(r.landings.map(l=>l.flag)).toEqual([509,380]);expect(r.landings[0].t).toBe(539);expect(r.landings[1].t).toBeGreaterThanOrEqual(641);}
 for(const l of yes.landings){expect(Math.abs(l.y-l.flag)).toBeLessThan(4);expect(l.z).toBe(0);}
 expect(yes.hits).toEqual([]);expect(gap.hits).toEqual([]);
 expect(late.hits).toHaveLength(1);expect(stay.hits).toHaveLength(2);expect(jump.landings[1].z).toBeGreaterThan(20);
 expect(yes.opens).toHaveLength(1);expect(yes.opens[0].duration).toBe(1.35);expect(yes.open).toBeGreaterThan(1);
 for(const r of [gap,late,stay,jump])expect(r.opens).toEqual([]);
});
it('draws only the presently active ranks in reduced effects; once spent the new three are visible',()=>{
 const r=replay('follow');
 expect(r.overlap.length).toBeGreaterThan(5);
 expect(r.overlap.every(([,first,second])=>first&&!second)).toBe(true);
 expect(r.onlySecond.length).toBeGreaterThan(3);
 expect(r.onlySecond.every(Boolean)).toBe(true);
});
