import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {localSocket} from '../../src/game/animation/rigSheets';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-herl-neutral-confirm.raw.json',import.meta.url));
type Edge=readonly [number,string,boolean];
type Row=CombatEvent&{tick:number};
const tap=(n:number,key='KeyJ'):Edge[]=>[[n,key,true],[n,key,false]];
const first:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[9,'KeyW',false],[15,'KeyW',true],[16,'KeyW',false],[161,'KeyD',false]];
const five=[...first,...[161,166,180,198,217].flatMap(t=>tap(t))];
const late=(hold:number):Edge[]=>[...five,[227,'KeyA',true],[227+hold,'KeyA',false],...tap(265)];
const r=(x:number)=>+x.toFixed(5);
function play(keys:Edge[]){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.level,c.state.difficulty,c.currentRoom()?.key,c.state.run?.slain.kiln.length]).toEqual([2,'standard','chief',3]);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
  difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),p=s.player,b=s.enemies[0],journal:Row[]=[],samples=[];
 try{for(let tick=0;tick<=300;tick++){
  for(const [at,key,on] of keys)if(tick===at)input.setKey(key,on);
  s.update(1/60,input.sample());journal.push(...s.drainEvents().map(e=>({...e,tick})));
  const a=p.action,art=sampleSword(p,0),dir=a?.dir??p.dir;
  const pos=(k:'hand'|'tip')=>{const v=localSocket(art,k,SWORD_HEIGHT);return [p.x+v.x*dir,p.y,p.z+v.z].map(r);};
  samples.push({p:[p.x,p.y,p.z,p.hp].map(r),b:[b.x,b.y,b.z,b.hp].map(r),phase:a?.phase,id:a?.id,frame:art.index,atlas:art.sheet.key,
   hitstop:r(s.snapshot.hitstop),hand:pos('hand'),tip:pos('tip')});
 }}finally{s.dispose();input.dispose();}
 return {samples,journal,
  j6:journal.filter(e=>e.actorId==='player'&&e.moveId==='ground_6'),
  hits:journal.filter(e=>e.type==='hit'&&e.actorId==='player').map(e=>[e.tick,e.moveId,e.amount,e.targetId])};
}

it('真首王六次鲜J：高举不先击，真实下刀当拍才扣44并冻结相同实物刃',()=>{
 const a=play([...five,...tap(235)]),stop=play(five);
 expect(a.journal.filter(e=>e.tick<=226)).toEqual(stop.journal.filter(e=>e.tick<=226));
 expect(a.hits.slice(0,5)).toEqual([[164,'ground_1',30],[177,'ground_2',30],[191,'ground_3',34],[209,'ground_4',31],[226,'ground_5',34]]
   .map(e=>[...e,'chief/chief']));
 expect(a.samples[246]).toMatchObject({p:[877.81012,421.44392,0,244],id:'ground_6',phase:'startup',frame:1,hitstop:0});
 expect(a.j6.filter(e=>e.tick===246)).toEqual([]);
 expect(a.j6.find(e=>e.phase==='strike')?.tick).toBe(247);
 const hit=a.j6.find(e=>e.type==='hit')!;
 expect(hit).toMatchObject({tick:247,amount:44,targetId:'chief/chief',data:{impact:'slam'}});
 const f=a.samples[247];
 expect(f).toMatchObject({p:[877.81012,421.44392,0,244],atlas:'actor:hero_sword:attack_06',frame:2,phase:'active',hitstop:.15,
   hand:[919.99012,421.44392,70.70654],tip:[962.63148,421.44392,26.44815]});
 expect([hit.x!,hit.y!,hit.z!].map(r)).toEqual(f.hand);
 expect(a.samples.slice(247,256).map(v=>[v.frame,Math.round(v.hitstop*60)])).toEqual(
   [9,8,7,6,5,4,3,2,1].map(frames=>[2,frames]));
 expect(a.samples[256].hitstop).toBe(0);
 expect(a.journal.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount])).toEqual([[283,'rootwarden-2',26]]);
});

it('六段可放空，也会被赫尔真的撞断，倒向和预备不会凭空添接触',()=>{
 const miss=play(late(34)),broken=play(late(12));
 expect(miss.journal.filter(e=>e.tick<=226)).toEqual(broken.journal.filter(e=>e.tick<=226));
 expect(miss.j6.map(e=>[e.tick,e.phase])).toEqual([[265,'start'],[276,'strike'],[297,'end']]);
 expect(miss.samples[276]).toMatchObject({frame:2,phase:'active',hitstop:0});
 expect(broken.j6.map(e=>[e.tick,e.phase])).toEqual([[265,'start'],[274,'interrupted']]);
 expect(broken.journal.find(e=>e.type==='hit'&&e.targetId==='player'&&e.tick===274)).toMatchObject({moveId:'rootwarden-2',amount:26});
});
