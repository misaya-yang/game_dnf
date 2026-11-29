import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foePresentationModel,monsterId,nativeFoe} from '../../src/game/animation/foeRig';
import {enemyBodyTell,showEnemyAimReticle,showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import type {ActorViewState,CombatEvent,ZoneViewState} from '../../src/shared/types';

type Edge=readonly [tick:number,key:string,down:boolean];
const archive=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url),'utf8');
const ash='path/mob0',dog='path/mob1',cleave='ashbone-0',bite='thornhound-1';
const entered:Edge[]=[[0,'KeyD',true],[98,'KeyD',false],[98,'KeyW',true],[128,'KeyW',false]];
const draw:Edge[]=[[402,'KeyW',true],[402,'KeyK',true],[403,'KeyK',false],
 [420,'KeyJ',true],[421,'KeyJ',false],[421,'KeyW',false]];
const reverse:Edge[]=[[402,'KeyA',true],[402,'KeyL',true],[403,'KeyL',false],[413,'KeyA',false],
 [420,'KeyJ',true],[421,'KeyJ',false]];
const forward:Edge[]=[[402,'KeyL',true],[403,'KeyL',false],[420,'KeyJ',true],[421,'KeyJ',false]];
const round=(n:number)=>+n.toFixed(4);

function worldBody(a:ActorViewState,zones:ZoneViewState[]){
 const m=foePresentationModel(a,foeClip(a,nativeFoe(a)??monsterId(a)),0),dir=(a.action?.dir??a.dir)*m.facing;
 const px=(v:number)=>a.x+(v-m.origin[0])*m.scale*dir,py=(v:number)=>a.y-a.z+(v-m.origin[1])*m.scale;
 const w={x:px(m.hand[0]),y:py(m.hand[1]),tipX:px(m.tip[0]),tipY:py(m.tip[1])};
 return {x:round(a.x),y:round(a.y),hp:a.hp,pose:a.pose,move:a.action?.id,phase:a.action?.phase,
  body:!!enemyBodyTell(a,w,true),reticle:showEnemyAimReticle(a),
  zones:zones.filter(z=>z.owner===a.uid).map(z=>[z.kind,showEnemyFloorTell(z,a,w)])};
}

function play(suffix:Edge[]){
 const c=new Campaign(JSON.parse(archive),null);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);
 const key=new InputController(new EventTarget() as Window),p=s.player,[a,b]=s.enemies;
 const journal:Array<CombatEvent&{tick:number}>=[],samples=[];
 try{
  for(let t=0;t<560;t++){
   for(const [at,k,on] of entered.concat(suffix))if(t===at)key.setKey(k,on);
   s.update(1/60,key.sample());
   journal.push(...s.drainEvents().map(e=>({...e,tick:t})));
   const z=s.snapshot.zones;
   samples.push({p:[round(p.x),round(p.y),round(p.z),p.hp,p.dir],a:worldBody(a,z),b:worldBody(b,z)});
  }
 }finally{key.dispose();s.dispose();}
 return {samples,journal,
  hurt:journal.filter(e=>e.tick>=402&&e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount]),
  bats:(id:string,move:string,phase:string)=>journal.filter(e=>e.tick>=402&&e.actorId===id&&e.moveId===move&&e.type==='action'&&e.phase===phase).map(e=>e.tick)};
}

it('标准首房：正面真斩与背后的真咬分开起势；不加地红框，不把两种真威胁删掉',()=>{
 const a=play([]);
 expect(a.samples[401].p).toEqual([660.305,345.06,0,190,1]);
 const cut=a.samples[409];
 expect(cut.a).toMatchObject({move:cleave,phase:'active',body:true,reticle:false,zones:[['tell-melee',false]]});
 expect(cut.b).toMatchObject({x:605.7576,y:340.2167,pose:'run',body:false,reticle:false,zones:[]});
 expect(cut.b.move).toBeUndefined();
 expect(a.bats(ash,cleave,'strike')[0]).toBe(409);
 const reply=a.samples[421];
 expect(reply.a).toMatchObject({phase:'recovery',body:false});
 expect(reply.b).toMatchObject({x:593.384,y:349.0764,move:bite,phase:'startup',body:true,reticle:false,
   zones:[['tell-melee',false]]});
 expect(a.bats(dog,bite,'windup')[0]).toBe(421);
 expect(a.bats(dog,bite,'strike')[0]).toBe(458);
 expect(a.hurt.slice(0,2)).toEqual([[409,cleave,14],[458,bite,14]]);
});

it('相同落脚读刀后可横闪拔刀真抓收势；跟来的犬咬实际发出，却够不着',()=>{
 const a=play([]),b=play(draw);
 expect(b.samples[401]).toEqual(a.samples[401]);
 expect(b.bats(ash,cleave,'strike')[0]).toBe(409);
 expect(b.bats(ash,cleave,'opening')[0]).toBe(418);
 expect(b.bats(dog,bite,'windup')[0]).toBe(418);
 expect(b.journal.find(e=>e.tick>=402&&e.moveId==='sword_draw'&&e.type==='hit')).toMatchObject({
  tick:424,targetId:ash,amount:58,data:{opening:true}
 });
 expect(b.bats(dog,bite,'strike')[0]).toBe(459);
 expect(b.bats(dog,bite,'opening')[0]).toBe(468);
 expect(b.samples[459].p[0]-b.samples[459].b.x).toBeGreaterThan(108);
 expect(b.hurt.filter(([t])=>Number(t)<=468)).toEqual([]);
 expect(b.samples[468].a.hp).toBe(42);
 expect(b.samples[468].b.hp).toBe(78);
});

it('同脚站定格正面、再调刀截背犬也能进攻；光顾正面会被剩下的一只真咬',()=>{
 const a=play(reverse),b=play(forward),idle=play([]);
 expect(a.samples[401]).toEqual(idle.samples[401]);
 expect(b.samples[401]).toEqual(idle.samples[401]);
 for(const v of [a,b]){
   expect(v.journal.find(e=>e.tick>=402&&e.type==='parry')).toMatchObject({tick:409,moveId:cleave,targetId:ash});
   // A true interrupt already freed the blade. Don't wait on a stale clock.
   expect(v.bats(dog,bite,'windup')[0]).toBe(409);
 }
 expect(a.journal.find(e=>e.tick>=402&&e.type==='hit'&&e.moveId==='riposte')).toMatchObject({tick:427,targetId:dog,amount:78});
 expect(a.bats(ash,cleave,'windup')[0]).toBe(478);
 expect(a.hurt.filter(([t])=>Number(t)<=468)).toEqual([]);
 expect(b.journal.find(e=>e.tick>=402&&e.type==='hit'&&e.moveId==='riposte')).toMatchObject({tick:427,targetId:ash,amount:100});
 expect(b.hurt[0]).toEqual([454,bite,14]);
});
