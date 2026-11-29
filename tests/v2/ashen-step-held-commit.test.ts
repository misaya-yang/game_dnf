import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-sword-kiln-rise-retreat.raw.json',import.meta.url));
const rush='ashen_step', cleaver='kiln/mob0', bow='kiln/mob1';
const rnd=(n:number)=>Math.round(n*1e5)/1e5;
type Intent='hold'|'release'|'fresh'|'dodge'|'air'|'wave'|'wave-far';
function play(arm:Intent,lane:-1|0|1=0){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('eadbc9641aa9d4816de9c9f3e0d57d4a1e517e6f44db35042dcb3a43b08e2a9e');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.room]).toEqual(['swordsman',1,'standard','kiln']);
 expect(c.state.books.swordsman.equipped.slice(0,4)).toEqual(['cinder_slash','sky_break',rush,'reed_wave']);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 sim.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 const p=sim.player,step=arm==='wave-far'?220:143,y=lane>0?'KeyS':'KeyW';
 const journal:{n:number;e:CombatEvent}[]=[];
 const frames=[];
 try{for(let n=0;n<step+60;n++){
  if(n===0){k.setKey('KeyD',true);k.setKey(arm==='wave-far'?'KeyS':'KeyW',true);}
  if(n===(arm==='wave-far'?26:17))k.setKey(arm==='wave-far'?'KeyS':'KeyW',false);
  if(n===(arm==='wave-far'?54:43))k.setKey('KeyD',false);
  if(n===step-13&&arm!=='air'&&arm!=='wave'&&arm!=='wave-far')k.setKey('KeyJ',true);
  if(n===step-8&&arm==='air')tap('Space');
  if(n===step){
   if(arm==='fresh'||arm==='release'||arm==='dodge')k.setKey('KeyJ',false);
   if(lane)k.setKey(y,true);
   tap(arm==='wave'||arm==='wave-far'?'KeyF':'KeyR');
   if(arm==='air'||arm==='wave'||arm==='wave-far')k.setKey('KeyJ',true);
   if(lane)k.setKey(y,false);
  }
  if(n===step+9&&arm==='dodge')tap('KeyK');
  if(n===step+10&&arm==='fresh')tap('KeyJ');
  if(n===step+34)k.setKey('KeyJ',false);
  sim.update(1/60,k.sample());
  const now=sim.drainEvents();journal.push(...now.map(e=>({n,e})));
  frames.push({foot:[p.x,p.y,p.z].map(rnd),hp:p.hp,stamina:rnd(p.stamina),iframes:rnd(p.invulnerable),cool:rnd(p.cooldowns[rush]??0),
   action:p.action&&[p.action.id,p.action.phase,rnd(p.action.elapsed)],events:now,
   enemies:sim.enemies.map(e=>[e.uid,rnd(e.x),rnd(e.y),e.hp,e.action?.id,e.action?.phase])});
 }}finally{k.dispose();sim.dispose();}
 const trace=(move:string,phase:string)=>journal.filter(({e,n})=>n>=step&&e.actorId==='player'&&e.moveId===move&&e.phase===phase);
 const beats=trace(rush,'volley').map(({n,e})=>[n,e.data?.beat]);
 const hits=(move?:string)=>journal.filter(({e,n})=>n>=step&&e.type==='hit'&&e.actorId==='player'&&(!move||e.moveId===move))
  .map(({n,e})=>[n,e.targetId,e.amount]);
 const took=journal.filter(({e,n})=>n>=step&&e.type==='hit'&&e.targetId==='player').map(({n,e})=>[n,e.moveId,e.amount]);
 return {step,frames,trace,beats,hits,took};
}

it('炭窑真实J1接地面R：一直按J保第三刀；主动松按仍能比它早收招',()=>{
 const held=play('hold'),released=play('release'),fresh=play('fresh'),dodge=play('dodge');
 for(const a of [released,fresh,dodge])expect(a.frames.slice(0,143)).toEqual(held.frames.slice(0,143));
 expect(held.frames[142]).toMatchObject({foot:[358.65791,404.95466,0],hp:220,stamina:110,action:['ground_1','recovery',.20]});
 for(const a of [held,released,fresh,dodge])expect(a.frames[143]).toMatchObject({iframes:.18,stamina:92,cool:5.5});
 // A held J must exactly match the original R-alone result through the first recovery step.
 expect(held.frames.slice(143,171)).toEqual(released.frames.slice(143,171));
 expect(held.beats).toEqual([[147,1],[153,2],[159,3]]);
 expect(held.hits(rush)).toEqual([[159,bow,22]]);
 expect(held.trace('ground_1','start').map(x=>x.n)).toEqual([171]);
 expect(held.hits('ground_1')).toEqual([[175,bow,23]]);
 expect(fresh.beats).toEqual([[147,1],[153,2]]);
 expect(fresh.trace(rush,'cancel')[0]).toMatchObject({n:157,e:{kind:'ground_1'}});
 expect(fresh.hits(rush)).toEqual([]);expect(fresh.hits('ground_1')).toEqual([[161,bow,23]]);
 expect(dodge.trace('dodge','start')[0]?.n).toBe(156);
});

it('同脚位斜掠命中护卫而非后弓，反错线仍真空；空气连击和可用的剑潮照旧',()=>{
 const toward=play('hold',1),leave=play('release',1),wrong=play('hold',-1),air=play('air',1),wave=play('wave'),far=play('wave-far');
 expect(toward.frames.slice(0,143)).toEqual(wrong.frames.slice(0,143));
 expect(toward.frames.slice(143,167)).toEqual(leave.frames.slice(143,167));
 expect(toward.beats).toEqual([[147,1],[157,2],[163,3]]);
 expect(toward.hits(rush)).toEqual([[147,cleaver,19]]);
 expect(toward.hits()).toEqual([[147,cleaver,19]]);
 expect(toward.trace('ground_1','start')[0]?.n).toBe(167);
 expect(wrong.beats).toEqual([[147,1],[153,2],[159,3]]);
 expect(wrong.hits()).toEqual([]);
 expect(wrong.frames[162].action).toEqual([rush,'recovery',.31667]);
 expect(wrong.trace('ground_1','start')[0]?.n).toBe(163);
 expect(air.frames[143].foot[2]).toBe(59.5);
 expect(air.beats).toEqual([[147,1],[153,2]]);
 expect(air.trace('air_1','start')[0]?.n).toBe(157);
 expect(air.hits('air_2')).toEqual([[177,bow,29]]);
 expect(wave.took[0]).toEqual([148,'cinderbow-0',15]);
 expect(far.hits('reed_wave')).toEqual([[227,cleaver,42]]);
});
