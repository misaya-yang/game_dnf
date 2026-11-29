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
// Normal inputs re-establish the same front/back pinch after longer hitstop.
const entered:Edge[]=[[0,'KeyD',true],[100,'KeyD',false],[100,'KeyW',true],[130,'KeyW',false]];
const draw:Edge[]=[[407,'KeyW',true],[407,'KeyK',true],[408,'KeyK',false],
 [426,'KeyJ',true],[427,'KeyJ',false],[427,'KeyW',false]];
const guard:Edge[]=[[403,'KeyL',true],[404,'KeyL',false]];
const reverse:Edge[]=[...guard,[421,'KeyA',true],[421,'KeyJ',true],[422,'KeyA',false],[422,'KeyJ',false]];
const forward:Edge[]=[...guard,[417,'KeyJ',true],[418,'KeyJ',false]];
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
 expect(a.samples[401].p).toEqual([674.3211,345.06,0,190,1]);
 const cut=a.samples[414];
 expect(cut.a).toMatchObject({move:cleave,phase:'active',body:true,reticle:false,zones:[['tell-melee',false]]});
 expect(cut.b).toMatchObject({x:620.4135,y:336.0241,pose:'run',body:false,reticle:false,zones:[]});
 expect(cut.a.x).toBeGreaterThan(cut.p[0]);
 expect(cut.b.x).toBeLessThan(cut.p[0]);
 expect(cut.b.move).toBeUndefined();
 expect(a.bats(ash,cleave,'strike')[0]).toBe(414);
 const reply=a.samples[428];
 expect(reply.a).toMatchObject({phase:'recovery',body:false});
 expect(reply.b).toMatchObject({x:607.7008,y:344.6211,move:bite,phase:'startup',body:true,reticle:false,
   zones:[['tell-melee',false]]});
 expect(a.bats(dog,bite,'windup')[0]).toBe(428);
 expect(a.bats(dog,bite,'strike')[0]).toBe(465);
 expect(a.hurt.slice(0,2)).toEqual([[414,cleave,14],[465,bite,14]]);
});

it('相同落脚读刀后可横闪拔刀真抓收势；跟来的犬咬实际发出，却够不着',()=>{
 const a=play([]),b=play(draw);
 expect(b.samples[401]).toEqual(a.samples[401]);
 expect(b.bats(ash,cleave,'strike')[0]).toBe(414);
 expect(b.bats(ash,cleave,'opening')[0]).toBe(423);
 expect(b.bats(dog,bite,'windup')[0]).toBe(423);
 expect(b.journal.find(e=>e.tick>=402&&e.moveId==='sword_draw'&&e.type==='hit')).toMatchObject({
  tick:430,targetId:ash,amount:58,data:{opening:true}
 });
 expect(b.bats(dog,bite,'strike')[0]).toBe(472);
 expect(b.bats(dog,bite,'opening')[0]).toBe(481);
 expect(b.samples[472].p[0]-b.samples[472].b.x).toBeGreaterThan(108);
 expect(b.hurt.filter(([t])=>Number(t)<=481)).toEqual([]);
 expect(b.samples[481].a.hp).toBe(42);
 expect(b.samples[481].b.hp).toBe(78);
});

it('同脚站定格正面、再调刀截背犬也能进攻；光顾正面会被剩下的一只真咬',()=>{
 const a=play(reverse),b=play(forward),idle=play([]);
 expect(a.samples[401]).toEqual(idle.samples[401]);
 expect(b.samples[401]).toEqual(idle.samples[401]);
 for(const v of [a,b]){
   expect(v.journal.find(e=>e.tick>=402&&e.type==='parry')).toMatchObject({tick:414,moveId:cleave,targetId:ash});
   // Interrupt the sword on its true contact step, before the hound begins its next windup.
   expect(v.samples[414].a.move).toBeUndefined();
   expect(v.bats(dog,bite,'windup')[0]).toBe(430);
 }
 expect(a.journal.find(e=>e.tick>=402&&e.type==='hit'&&e.moveId==='riposte')).toMatchObject({tick:432,targetId:dog,amount:78});
 expect(a.bats(ash,cleave,'windup')[0]).toBe(507);
 expect(a.hurt.filter(([t])=>Number(t)<=481)).toEqual([]);
 expect(b.journal.find(e=>e.tick>=402&&e.type==='hit'&&e.moveId==='riposte')).toMatchObject({tick:432,targetId:ash,amount:100});
 expect(b.hurt[0]).toEqual([479,bite,14]);
});
