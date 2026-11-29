import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {localSocket,poseOrigin} from '../../src/game/animation/rigSheets';
import type {CombatEvent} from '../../src/shared/types';

type Case='real'|'miss'|'four'|'boss';
const path=['first-rootcourt-path-entry','c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26'] as const;
const chief=['first-herl-neutral-confirm','74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2'] as const;
const r=(n:number)=>Math.round(n*1e5)/1e5;
function play(mode:Case){
 const [src,sha]=mode==='boss'?chief:path,raw=readFileSync(new URL('./fixtures/'+src+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.run?.room]).toEqual(['swordsman','standard',mode==='boss'?'chief':'path']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
  difficulty:'standard',seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);const p=s.player,input=new InputController(new EventTarget() as Window);
 const tap=(x:string)=>{input.setKey(x,true);input.setKey(x,false);};
 const frames: Array<{t:number;id?:string;phase?:string;body:string;z:number;vz:number;status:number;slope:number;contactFoot:number}>=[];
 const hits:CombatEvent[]=[],launch:CombatEvent[]=[];
 try{
  for(let t=0;t<215;t++){
   const four=mode==='four',boss=mode==='boss';
   if(t===0&&mode!=='miss'){input.setKey('KeyD',true);input.setKey(boss?'KeyS':'KeyW',true);}
   if(t===(four?21:boss?8:12))input.setKey(boss?'KeyS':'KeyW',false);
   if(t===(four?50:boss?156:34))input.setKey('KeyD',false);
   if(four&&t===34)input.setKey('KeyJ',true);
   if(t===(mode==='miss'?0:boss?161:38)&&!four){
    if(boss)input.setKey('KeyW',true);tap('KeyE');if(boss)input.setKey('KeyW',false);
   }
   s.update(1/60,input.sample());
   for(const e of s.drainEvents()){
    if(e.type==='hit'&&e.actorId==='player'){hits.push(e);if(e.moveId==='ground_4')input.setKey('KeyJ',false);}
    if(e.type==='action'&&e.phase==='chase')launch.push(e);
   }
   const f=sampleSword(p,0),tip=localSocket(f,'tip',SWORD_HEIGHT),hand=localSocket(f,'hand',SWORD_HEIGHT);
   const draw=f.sheet.frames[f.index],org=poseOrigin(f),scale=SWORD_HEIGHT/f.sheet.layout[4];
   frames.push({t:r(s.snapshot.time),id:p.action?.id,phase:p.action?.phase,body:f.sheet.id+'/'+f.index,z:r(p.z),vz:r(p.vz),
    status:r(p.statuses.skyLift||0),slope:r(tip.z-hand.z),contactFoot:r((org[1]-draw.foot[1])*scale)});
  }
  return {frames,hits,launch};
 }finally{input.dispose();s.dispose();}
}
it('first-room paid E keeps the actual painted sweep and only then carries the high blade on tucked knees',()=>{
 const x=play('real');
 expect(x.hits.map(e=>[e.moveId,e.targetId,e.amount,r(e.time)])).toEqual([['sky_break','path/mob0',40,.8]]);
 expect(x.launch.map(e=>[e.moveId,e.targetId,e.z,r(e.time)])).toEqual([['sky_break','path/mob0',1,.8]]);
 const live=x.frames.filter(f=>f.id==='sky_break');
 expect(live.filter(f=>f.phase==='active').every(f=>f.body.startsWith('attack_04/'))).toBe(true);
 const after=live.filter(f=>f.phase==='recovery');
 expect(after[0]).toMatchObject({t:.86667,z:27.33889,body:'air_01/1',contactFoot:0,slope:48.16852});
 expect(after.some(f=>f.body==='jump/2')).toBe(true);
 expect(after.some(f=>f.body==='air_01/0')).toBe(false);
});
it('actual fourth ground cut lifts that enemy, but does not put the sword wielder in the aerial E presentation',()=>{
 const j=play('four'),strikes=j.hits.filter(e=>e.moveId==='ground_4');
 expect(strikes.map(e=>[e.targetId,e.amount])).toEqual([['path/mob0',27]]);
 expect(j.launch).toEqual([]);
 expect(j.frames.some(f=>f.id==='ground_4'&&f.phase==='active'&&f.body.startsWith('attack_04/'))).toBe(true);
 expect(j.frames.filter(f=>f.id==='ground_4').every(f=>!f.status&&!f.z&&!f.body.startsWith('air_01/'))).toBe(true);
});
it('an empty E and a real hit on nonlaunchable Herl cannot fake the aerial pose',()=>{
 const empty=play('miss'),boss=play('boss');
 expect(empty.hits).toEqual([]);expect(boss.hits.map(e=>[e.moveId,e.amount])).toEqual([['sky_break',52]]);
 for(const arm of [empty,boss]){
  expect(arm.launch).toEqual([]);
  expect(arm.frames.filter(f=>f.id==='sky_break').every(f=>!f.status&&!f.z&&!f.body.startsWith('air_01/'))).toBe(true);
 }
});
