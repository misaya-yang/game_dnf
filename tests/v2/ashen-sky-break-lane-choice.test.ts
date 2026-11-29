import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

type Mode='side-E'|'plain-E'|'direction-E'|'W+I'|'W+I-chase';
type Case={drive:number,slide:number,at:number,side?:1|-1,room?:'kiln'|'chief',air?:boolean};
function play(q:Case,mode:Mode){
 const room=q.room??'kiln',arch=room==='chief'?'first-herl-neutral-confirm':'first-sword-kiln-rise-retreat';
 const raw=readFileSync(new URL('./fixtures/'+arch+'.raw.json',import.meta.url)),digest=createHash('sha256').update(raw).digest('hex');
 expect(digest).toBe(room==='chief'?'74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2':'eadbc9641aa9d4816de9c9f3e0d57d4a1e517e6f44db35042dcb3a43b08e2a9e');
 const c=new Campaign(JSON.parse(raw.toString()),null);expect([c.state.run?.room,c.state.difficulty,c.state.classId,c.currentBook().equipped[1]]).toEqual([room,'standard','swordsman','sky_break']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},difficulty:'standard',seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);const p=s.player,k=new InputController(new EventTarget() as Window);
 const tap=(code:string)=>{k.setKey(code,true);k.setKey(code,false);};
 const useE=mode.endsWith('E'),move=useE?'sky_break':'sword_rise',lane=useE&&q.side===1?'KeyS':'KeyW',slide=q.slide<0?'KeyW':'KeyS';
 let prej:undefined|number[],maxZ=0,paid:number|undefined,cooldown:number|undefined,follow=-1,jump=-1;
 const journal:CombatEvent[]=[],path:number[][]=[];
 try{
  for(let i=0;i<=q.at+100;i++){
   if(i===0){if(q.drive)k.setKey('KeyD',true);if(q.slide)k.setKey(slide,true);}
   if(i===q.drive&&q.drive)k.setKey('KeyD',false);
   if(i===Math.abs(q.slide)&&q.slide)k.setKey(slide,false);
   if(q.air&&i===q.at-12)tap('Space');
   if(i===q.at){
    prej=[p.x,p.y,p.z,p.hp,p.stamina,s.snapshot.time];
    if(mode==='direction-E')k.setKey('KeyD',true);
    if(mode==='plain-E'){tap('KeyE');tap(lane);}
    else{k.setKey(lane,true);tap(useE?'KeyE':'KeyI');k.setKey(lane,false);}
    if(mode==='direction-E')k.setKey('KeyD',false);
   }
   if(i===jump)tap('Space');
   if(i===follow)tap('KeyJ');
   const before=p.stamina;
   s.update(1/60,k.sample());maxZ=Math.max(maxZ,p.z);
   if(i>=q.at&&i<q.at+8)path.push([i,p.x,p.y,p.z,p.invulnerable]);
   for(const e of s.drainEvents()){
    journal.push(e);if(e.actorId!=='player')continue;
    if(e.moveId===move&&e.phase==='start'){paid=before-p.stamina;cooldown=p.cooldowns.sky_break||0;}
    if(e.moveId===move&&e.type==='hit'&&e.data?.impact==='launch'&&mode==='W+I-chase'&&jump<0)jump=i+1;
    if(e.moveId===move&&e.phase==='chase'&&useE||e.moveId==='jump'&&e.phase==='chase'&&mode==='W+I-chase')follow=i+7;
   }
  }
  const e=(phase:string)=>journal.find(x=>x.actorId==='player'&&x.moveId===move&&x.phase===phase);
  const hits=journal.filter(x=>x.actorId==='player'&&x.type==='hit'&&(x.moveId===move||x.moveId==='air_1')).map(x=>[x.moveId,x.targetId,x.amount,x.data?.impact]);
  const hurts=journal.filter(x=>x.targetId==='player'&&x.type==='hit').map(x=>[x.moveId,x.amount]);
  return {prej,paid,cooldown,path,maxZ,hits,hurts,start:e('start')!,strike:e('strike')!,chase:e('chase')};
 }finally{s.dispose();k.dispose();}
}
const archer={drive:101,slide:6,at:105} as const;
it('首趟炭窑只因踏到枯弦所在纵深才真挑起来，同拍刀、气、冷却不偷增',()=>{
 const step=play(archer,'side-E'),plain=play(archer,'plain-E'),light=play(archer,'W+I-chase');
 expect(step.prej).toEqual(plain.prej);expect(step.prej).toEqual(light.prej);expect(step.start).toEqual(plain.start);
 expect(step.strike.x).toBe(plain.strike.x);expect(step.strike.z).toBe(0);expect(step.strike.y!-plain.strike.y!).toBeCloseTo(-42,7);
 expect(step.path.at(3)![2]-plain.path.at(3)![2]).toBeLessThan(-10);
 expect(step.path.slice(0,7).every(v=>v[4]===0)).toBe(true);
 expect(step.paid).toBe(16);expect(step.cooldown).toBe(4.5);expect(plain.paid).toBe(16);expect(plain.cooldown).toBe(4.5);expect(light.paid).toBe(6);
 expect(step.hits).toEqual([['sky_break','kiln/mob1',46,'break'],['air_1','kiln/mob1',26,'launch']]);
 expect(step.chase?.targetId).toBe('kiln/mob1');expect(plain.hits).toEqual([]);expect(light.hits).toEqual([]);
 expect(step.hurts).toEqual([]);expect(plain.hurts).toEqual([]);expect(light.hurts).toEqual([]);
});
it('同一关另一脚位：乱跨出线吃15；便宜揽月挑可留在线上再主动接空击',()=>{
 const place={drive:46,slide:18,at:50} as const;
 const wrong=play(place,'side-E'),light=play(place,'W+I-chase'),plain=play(place,'plain-E');
 expect(wrong.prej).toEqual(light.prej);expect(wrong.paid).toBe(16);expect(wrong.cooldown).toBe(4.5);
 expect(wrong.hits).toEqual([]);expect(wrong.chase).toBeUndefined();expect(wrong.maxZ).toBe(0);expect(wrong.hurts).toEqual([['cinderbow-0',15]]);
 expect(light.paid).toBe(6);expect(light.hits).toEqual([['sword_rise','kiln/mob0',29,'launch'],['air_1','kiln/mob0',26,'break']]);expect(light.hurts).toEqual([]);
 expect(plain.hits.map(h=>h[2])).toEqual([40,26]);expect(plain.hurts).toEqual([]);
});
it('原线有已锁箭危险时，揽月挑可留下地面，挑月式的自动空追可能吃15',()=>{
 const time={drive:58,slide:28,at:58} as const;
 const a=play(time,'plain-E'),b=play(time,'W+I');
 expect(a.prej).toEqual(b.prej);expect(b.hits).toEqual([['sword_rise','kiln/mob0',29,'launch']]);expect(b.maxZ).toBe(0);expect(b.hurts).toEqual([]);
 expect(a.chase).toBeDefined();expect(a.hits.map(h=>h[2])).toEqual([40,26]);expect(a.hurts).toEqual([['cinderbow-0',15]]);
});
it('另一纵深方向确为镜像步，横向指定与已在空中保持原机制',()=>{
 const down=play({...archer,side:1},'side-E'),onGround=play({...archer,side:1},'plain-E');
 expect(down.strike.y!-onGround.strike.y!).toBeCloseTo(42,7);expect(down.chase).toBeUndefined();
 const angled=play(archer,'direction-E'),straight=play(archer,'plain-E');expect(Math.abs(angled.strike.y!-straight.strike.y!)).toBeLessThan(2);
 const jumping={drive:0,slide:0,at:39,air:true} as const;
 const airA=play(jumping,'side-E'),airB=play(jumping,'plain-E');
 expect(airA.prej![2]).toBeGreaterThan(70);expect(airA.strike.y).toBe(airB.strike.y);expect(airA.strike.z).toBe(airB.strike.z);
});
it('赫尔是真出刃接触，不可浮空的首领接触后依然零起升',()=>{
 const q={room:'chief',drive:156,slide:8,at:161} as const;
 const side=play(q,'side-E'),line=play(q,'plain-E');
 expect(side.prej).toEqual(line.prej);expect(side.strike.y!-line.strike.y!).toBeCloseTo(-42,7);
 for(const r of [side,line]){
  expect(r.hits).toEqual([['sky_break','chief/chief',52,'tap']]);expect(r.chase).toBeUndefined();expect(r.maxZ).toBe(0);
  expect(r.hurts).toEqual([['rootwarden-2',26]]);expect(r.paid).toBe(16);
 }
});
