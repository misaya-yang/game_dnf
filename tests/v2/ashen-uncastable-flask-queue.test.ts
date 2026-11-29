import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

function replay(kiln:boolean,arm:'clean'|'double'|'h-only'|'late'){
 const raw=readFileSync(new URL('./fixtures/'+(kiln?'first-sword-kiln-rise-retreat':'first-sword-bell-choir-standard')+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(kiln?
 'eadbc9641aa9d4816de9c9f3e0d57d4a1e517e6f44db35042dcb3a43b08e2a9e':
 '062761b8744f8fc99e0e84a586f7841f37df8f1fa536f5bd10f558377732b8d8');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},
   difficulty:'standard',seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);const p=s.player,i=new InputController(new EventTarget() as Window);
 const at=kiln?117:112, key=kiln?'KeyE':'KeyR';
 const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
 let before:typeof p|undefined,edges:ReturnType<typeof i.sample>['events'];
 const journal:CombatEvent[]=[];
 try{
  for(let t=0;t<=at+(kiln?60:36);t++){
   if(t===0)i.setKey('KeyD',true);
   if(t===(kiln?48:44))i.setKey('KeyD',false);
   if(!kiln&&t===56)tap('KeyF');
   if(t===at){before=structuredClone(p);if(arm!=='clean')tap('KeyH');if(arm==='clean'||arm==='double')tap(key);}
   if(t===at+1&&arm==='late')tap(key);
   const v=i.sample();if(t===at)edges=v.events;
   s.update(1/60,v);if(t>=at)journal.push(...s.drainEvents());else s.drainEvents();
  }
  return {before:before!,edges,journal,flasks:p.flasks,
   starts:journal.filter(v=>v.type==='action'&&v.phase==='start'&&v.actorId==='player'),
   hit:journal.filter(v=>v.type==='hit').map(v=>[v.moveId,v.targetId,v.amount])};
 }finally{i.dispose();s.dispose();}
}
it('真炭窑，满血空饮不能吃掉同采样挑招；晚一拍仍被柴刀和真飞箭反制',()=>{
 const q=replay(true,'clean'),h=replay(true,'double'),late=replay(true,'late');
 expect(h.before).toEqual(q.before);expect(h.before.hp).toBe(h.before.maxHp);
 expect(h.edges?.map(e=>e.kind)).toEqual(['heal','skill']);
 expect(h.journal).toEqual(q.journal);expect(h.flasks).toBe(3);
 expect(h.starts.map(v=>v.moveId)).toEqual(['sky_break']);expect(h.hit).toEqual([['sky_break','kiln/mob0',40]]);
 expect(late.hit).toEqual([['ashbone-0','player',14],['cinderbow-0','player',15]]);
});
it('唱席真实有伤且有瓶时，先按H仍承诺饮药，不偷取消让后按的R救场',()=>{
 const h=replay(false,'double'),q=replay(false,'clean'),drink=replay(false,'h-only');
 expect(h.before).toEqual(q.before);expect(h.before.hp).toBeLessThan(h.before.maxHp);
 expect(h.starts.map(v=>v.moveId)).toEqual(['drink']);
 expect(h.hit).toEqual([['censer-0','player',25]]);
 expect(h.journal).toEqual(drink.journal);
 expect(q.starts.map(v=>v.moveId)).toEqual(['ashen_step']);expect(q.hit).toEqual([['ashen_step','choir/mob0',24]]);
});
