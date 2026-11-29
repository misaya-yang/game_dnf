import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {localSocket} from '../../src/game/animation/rigSheets';
import type {CombatEvent} from '../../src/shared/types';

const receipts={
 path:['first-rootcourt-path-entry','c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26',1],
 chief:['first-herl-neutral-confirm','74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2',2],
} as const;
type Edge=readonly [number,string,boolean];
type Room=keyof typeof receipts;
type Timed=CombatEvent&{tick:number};
const tap=(n:number,key='KeyI'):Edge[]=>[[n,key,true],[n,key,false]];
const approach:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[1,'KeyW',false],[37,'KeyD',false]];
const chief=(n:number):Edge[]=>[[0,'KeyD',true],[0,'KeyW',true],[9,'KeyW',false],[15,'KeyW',true],[16,'KeyW',false],[n,'KeyD',false],...tap(n)];
const afar:Edge[]=[[0,'KeyD',true],[4,'KeyD',false]];
const r=(x:number)=>+x.toFixed(5);
function play(room:Room,keys:Edge[],max=210){
 const [file,hash,lv]=receipts[room],raw=readFileSync(new URL('./fixtures/'+file+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(hash);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.level,c.currentRoom()?.key]).toEqual(['swordsman','standard',lv,room]);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
  difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),p=s.player,foe=s.enemies[0],journal:Timed[]=[],frames=[];
 try{for(let tick=0;tick<=max;tick++){
  for(const [at,key,on] of keys)if(tick===at)input.setKey(key,on);
  s.update(1/60,input.sample());
  journal.push(...s.drainEvents().map(e=>({...e,tick})));
  const a=p.action,art=sampleSword(p,0),dir=a?.dir??p.dir;
  const point=(k:'hand'|'tip')=>{const v=localSocket(art,k,SWORD_HEIGHT);return [p.x+v.x*dir,p.y,p.z+v.z].map(r);};
  frames.push({p:[p.x,p.y,p.z,p.hp,p.stamina].map(r),target:[foe.x,foe.y,foe.hp,foe.action?.phase],
   id:a?.id,phase:a?.phase,frame:art.index,atlas:art.sheet.key,stop:r(s.snapshot.hitstop),hand:point('hand'),tip:point('tip')});
 }}finally{s.dispose();input.dispose();}
 const own=journal.filter(e=>e.actorId==='player');
 return {frames,own,
  starts:own.filter(e=>e.phase==='start').map(e=>[e.tick,e.moveId]),
  strikes:own.filter(e=>e.phase==='strike').map(e=>[e.tick,e.moveId]),
  hits:own.filter(e=>e.type==='hit').map(e=>[e.tick,e.moveId,e.targetId,e.amount]),
  heavy:own.filter(e=>e.moveId==='sword_heavy')};
}

it('标准初访亡卒的轻点I仍真打47，起落足时钟不动，第二帧真刀之前不报挥刀',()=>{
 const a=play('path',[...approach,...tap(48)],92);
 expect(a.starts.slice(0,2)).toEqual([[48,'sword_charge'],[48,'sword_heavy']]);
 expect(a.frames[57]).toMatchObject({phase:'startup',frame:1,atlas:'actor:hero_sword:heavy',stop:0});
 expect(a.frames[58]).toMatchObject({phase:'startup',frame:1,stop:0});
 expect(a.strikes).toEqual([[59,'sword_heavy']]);
 expect(a.hits).toEqual([[59,'sword_heavy','path/mob0',47]]);
 const hit=a.heavy.find(e=>e.type==='hit')!,f=a.frames[59];
 expect(f).toMatchObject({p:[366.59307,442.64439,0,220,101],frame:2,phase:'active',stop:.2,
  hand:[407.02356,442.64439,63.24716],tip:[449.06652,442.64439,19.58259]});
 expect([hit.x!,hit.y!,hit.z!].map(r)).toEqual([403.66345,442.64439,63.24716]);
 expect(a.heavy.find(e=>e.phase==='end')?.tick).toBe(89);
 expect(a.frames.slice(59,72).map(v=>v.frame)).toEqual(Array(13).fill(2));
 expect(a.frames[71].stop).toBe(0);
});

it('真赫尔近身：早撼仍利用实际恢复61，晚一固定拍不再用举刀偷到恢复倍率',()=>{
 const a=play('chief',chief(160)),b=play('chief',chief(161));
 expect(a.strikes).toEqual([[171,'sword_heavy']]);expect(b.strikes).toEqual([[172,'sword_heavy']]);
 expect(a.hits).toEqual([[171,'sword_heavy','chief/chief',61]]);expect(b.hits).toEqual([[172,'sword_heavy','chief/chief',53]]);
 for(const [s,k] of [[a,171],[b,172]] as const){
  expect(s.frames[k-1]).toMatchObject({frame:1,phase:'startup',stop:0});
  expect(s.frames[k]).toMatchObject({frame:2,phase:'active',stop:.13333});
  const hit=s.heavy.find(e=>e.type==='hit')!;
  expect([hit.x!,hit.y!,hit.z!].map(r)).toEqual(s.frames[k].hand);
 }
});

it('真实新档方向I、抱锋快拔与蓄波绝不借用中立重刀延时，远处短I仍空',()=>{
 for(const [d,move,frame,damage] of [['KeyD','sword_lunge',54,32],['KeyW','sword_rise',54,29],['KeyS','heel_break',56,25]] as const){
  const s=play('path',[...approach,[48,d,true],...tap(48),[49,d,false]],100);
  expect(s.starts).toEqual([[48,move]]);expect(s.hits).toEqual([[frame,move,'path/mob0',damage]]);
  expect(s.strikes).toEqual([[frame,move]]);
 }
 const cut=play('path',[...approach,[48,'KeyI',true],...tap(56,'KeyJ'),[62,'KeyI',false]],100);
 expect(cut.starts).toEqual([[48,'sword_charge'],[56,'stance_draw']]);
 expect(cut.hits).toEqual([[60,'stance_draw','path/mob0',29]]);
 const wave=play('path',[...afar,[16,'KeyI',true],[45,'KeyI',false]],160);
 expect(wave.starts).toEqual([[16,'sword_charge'],[45,'sword_crescent']]);
 expect(wave.strikes).toEqual([[52,'sword_crescent']]);
 expect(wave.hits).toEqual([[56,'sword_crescent','path/mob0',48],[91,'sword_crescent','path/mob1',48]]);
 expect(play('path',[...afar,...tap(16)],142).hits).toEqual([]);
});

it('跨过真亡卒不再用向前下挥砸身后；先主动回向再点中立I仍真打47',()=>{
 const each:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[15,'KeyW',false],[58,'KeyD',false]];
 const wrong=play('path',[...each,...tap(60)],105),turned=play('path',[...each,[58,'KeyA',true],[59,'KeyA',false],...tap(60)],105);
 expect(wrong.frames.slice(0,58)).toEqual(turned.frames.slice(0,58));
 expect(wrong.strikes).toEqual([[71,'sword_heavy']]);expect(turned.strikes).toEqual(wrong.strikes);
 const w=wrong.frames[71];
 expect(w).toMatchObject({frame:2,p:[440.66919,409.66587,0,220,101],hand:[481.09968,409.66587,63.24716],stop:0});
 expect(Number(w.target[0])).toBeLessThan(w.p[0]-30);
 expect(wrong.hits).toEqual([]);expect(w.target[2]).toBe(100);
 expect(turned.hits).toEqual([[71,'sword_heavy','path/mob0',47]]);
 expect(turned.heavy.find(e=>e.type==='hit')?.dir).toBe(-1);
});

it('真实柴刀在前摇打断，原价原伤仍有，不再冒出一次未落下的I出刀',()=>{
 const s=play('path',[[0,'KeyD',true],[28,'KeyD',false],...tap(105)],120);
 expect(s.heavy.map(e=>[e.tick,e.phase])).toEqual([[105,'start'],[114,'interrupted']]);
 expect(s.hits).toEqual([]);expect(s.frames[113].p[3]).toBe(220);
 expect(s.frames[114].p[3]).toBe(206);
});
