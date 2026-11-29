import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Campaign} from '../../src/domain/Campaign';
import {hookPullProgress,sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {localSocket} from '../../src/game/animation/rigSheets';
import type {CombatEvent} from '../../src/shared/types';

const path=['learned-hook-first-path.raw.json','b425c89df9ff790c22ae305c7a3c705cae366bd138c507f1fbe73e60676a9203'] as const;
const chief=['sword-bell-chief-before-hook.raw.json','ed750c120cf1a051dc2fa936a78bf2f701a707bb28ab84c090c85659bd1b785a'] as const;
function run(mode:'pull'|'empty'|'close'|'boss'|'follow'){
 // Both fixtures are produced through normal campaign play. For the chief,
 // learn into the available fifth slot by the same normal paid transaction.
 const [file,pin]=mode==='boss'?chief:path,raw=readFileSync(new URL('./fixtures/'+file,import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(pin);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 if(mode==='boss'){
  const prev=c.currentBook().points;expect(c.learn('ember_hook',4)).toBe(true);expect(c.currentBook().points).toBe(prev-1);
 }
 expect(c.currentBook().equipped[4]).toBe('ember_hook');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 sim.restore(c.checkpoint()!);const i=new InputController(new EventTarget() as Window);
 const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
 const setup=mode==='close'?26:mode==='boss'?102:0,fire=setup||4;
 const events:(CombatEvent & {t:number})[]=[];const rows=[];
 let next=false,fee=0;
 try{
  if(setup)i.setKey('KeyD',true);
  for(let t=0;t<fire+72;t++){
   if(t===fire){if(setup)i.setKey('KeyD',false);tap('KeyC');}
   if(mode==='empty'&&t===2)tap('KeyA');
   if(next){next=false;tap('KeyE');}
   const before=sim.player.stamina;sim.update(1/60,i.sample());
   const f=sim.snapshot,es=sim.drainEvents().map(e=>({...e,t}));events.push(...es);
   if(es.some(e=>e.moveId==='ember_hook'&&e.phase==='start'))fee=before-f.player.stamina;
   if(mode==='follow'&&es.some(e=>e.moveId==='ember_hook'&&e.kind==='tether'&&e.phase==='mark'))next=true;
   const p=f.player,act=p.action,pull=hookPullProgress(p,f.zones),q=sampleSword(p,0,pull);
   const dir=act?.dir??p.dir,world=(n:'emit'|'hand')=>{const k=localSocket(q,n,SWORD_HEIGHT);return [p.x+dir*k.x,p.y,p.z+k.z];};
   const tether=f.zones.find(z=>z.kind==='tether'),tag=tether?.tetherEnd;
   rows.push({t,act,sheet:q.sheet.id,index:q.index,pull,emit:world('emit'),hand:world('hand'),tag:tag&&{...tag}});
  }
 }finally{i.dispose();sim.dispose();}
 const release=events.find(e=>e.moveId==='ember_hook'&&e.type==='projectile'&&e.phase==='release')!;
 const hit=events.find(e=>e.moveId==='ember_hook'&&e.type==='hit'&&e.actorId==='player');
 return {rows,events,fee,release,hit};
}
it.each(['pull','close'] as const)('真小径 %s：留发射挂点；只有实体连上才先伸臂承力、再拉肘，链清立即退势',mode=>{
 const r=run(mode);expect(r.fee).toBe(15);
 const fire=r.rows[r.release.t],h=r.hit!;
 expect(fire.sheet).toBe('skill_wave');expect(fire.index).toBe(2);
 expect(fire.emit).toEqual([r.release.x,r.release.y,r.release.z]);
 expect(h).toMatchObject({amount:46,targetId:'path/mob0'});
 expect(mode==='close'?r.release.t===h.t:r.release.t<h.t).toBe(true);
 const live=r.rows.filter(r=>r.tag);expect(live[0].t).toBe(h.t);expect(live.length).toBeGreaterThan(7);
 const before=live[0];expect(before).toMatchObject({sheet:'skill_wave',index:2});
 const reel=live.find(r=>r.sheet==='skill_return')!;expect(reel).toBeDefined();
 expect(reel.index).toBe(2);expect(before.hand[0]-reel.hand[0]).toBeGreaterThan(15);
 expect(before.tag!.x-live.at(-1)!.tag!.x).toBeGreaterThan(10);
 expect(r.rows[live.at(-1)!.t+1].pull).toBeUndefined();
 expect(r.rows.some(x=>!x.tag&&x.sheet==='skill_return')).toBe(false);
});
it.each(['empty','boss'] as const)('无真实拉动的 %s 不画假受力；Boss仍真中而不拉',mode=>{
 const r=run(mode);expect(r.fee).toBe(15);
 expect(r.rows[r.release.t].emit).toEqual([r.release.x,r.release.y,r.release.z]);
 expect(r.rows.every(r=>!r.tag&&r.pull===undefined&&r.sheet!=='skill_return')).toBe(true);
 expect(r.rows.find(r=>r.act?.id==='ember_hook'&&r.act.phase==='recovery')).toMatchObject({sheet:'recover',index:0});
 if(mode==='boss')expect(r.hit).toMatchObject({targetId:'chief/chief',amount:63});else expect(r.hit).toBeUndefined();
});
it('真 C→E 不用旧链覆盖下一招画面，也不提前灭还存在的链',()=>{
 const r=run('follow'),same=r.rows.find(r=>r.tag&&r.act?.id==='sky_break')!;
 expect(same).toBeDefined();expect(same.pull).toBeUndefined();expect(same.sheet).toBe('sky_break_coil_v22');
 expect(r.events.some(e=>e.moveId==='sky_break'&&e.type==='hit'&&e.targetId==='path/mob0')).toBe(true);
});
