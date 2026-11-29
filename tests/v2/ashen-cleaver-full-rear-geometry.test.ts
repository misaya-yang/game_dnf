import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {insideMarkedGroundLane} from '../../src/game/ai/charges';
import {body} from '../../src/game/combat/collision';
import {foeClip,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import {enemyBodyTell,showEnemyAimReticle,showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import {content} from '../../src/data/content';
import type {CombatEvent} from '../../src/shared/types';

type Edge=readonly [sample:number,key:string,pressed:boolean];
const archive=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url),'utf8');
const stem:Edge[]=[[0,'KeyD',true],[38,'KeyD',false],[44,'KeyA',true],[56,'KeyA',false]];
const skirt:Edge[]=[[180,'KeyW',true],[197,'KeyW',false],[207,'KeyD',true],[222,'KeyD',false]];
const returnAt=(s:number):Edge[]=>[...skirt,[s,'KeyS',true],[s+22,'KeyS',false],[242,'KeyA',true],
 [250,'KeyJ',true],[251,'KeyA',false],[251,'KeyJ',false]].sort((a,b)=>Number(a[0])-Number(b[0])) as Edge[];
const ash='path/mob0',chase='ashbone-1',dog='thornhound-0';
const spec=content.enemies.ashbone.moves.find(m=>m.id===chase)!;
const view={left:0,right:1280,top:0,bottom:720},r=(x:number)=>+x.toFixed(4);

function run(extra:Edge[]){
 const c=new Campaign(JSON.parse(archive),null);
 expect([c.state.classId,c.state.level,c.state.difficulty,c.currentRoom()?.key]).toEqual(['swordsman',1,'standard','path']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);
 const keys=new InputController(new EventTarget() as Window),p=s.player,a=s.enemies[0];
 const events:Array<CombatEvent&{tick:number}>=[],frames=[],tape=stem.concat(extra);
 try{
  for(let t=0;t<319;t++){
   for(const [at,key,on] of tape)if(at===t)keys.setKey(key,on);
   s.update(1/60,keys.sample());
   events.push(...s.drainEvents().map(e=>({...e,tick:t})));
   const zone=s.snapshot.zones.find(q=>q.owner===ash&&q.kind==='tell-charge');
   const m=foePresentationModel(a,foeClip(a,nativeFoe(a)!),0),dir=a.action?.dir??a.dir;
   const world=([x,y]:readonly [number,number])=>({x:a.x+(x-m.origin[0])*m.scale*dir*m.facing,
    y:a.y-a.z+(y-m.origin[1])*m.scale});
   const h=world(m.hand),v=world(m.tip),art={...h,tipX:v.x,tipY:v.y};
   const inCap=!!zone&&insideMarkedGroundLane(zone,{x:zone.targetX!,y:zone.targetY!},p,spec.depth);
   frames.push({p:[r(p.x),r(p.y),r(p.z),p.hp,p.dir],a:[r(a.x),r(a.y),r(a.z),a.hp,dir],phase:a.action?.phase,move:a.action?.id,
    pose:p.pose,inv:p.invulnerable,opening:a.statuses.opening||0,
    bodyX:body(p).x,front:r((p.x-a.x)*dir),priorFront:r((p.previous.x-a.previous.x)*dir),depth:r(Math.abs(p.y-a.y)),
    art:{key:m.key,cell:m.frame,front:[r((h.x-a.x)*dir),r((v.x-a.x)*dir)],body:!!enemyBodyTell(a,art,true,view),
      reticle:showEnemyAimReticle(a),floor:zone&&showEnemyFloorTell(zone,a,art,view),clipped:zone&&showEnemyFloorTell(zone,a,art,{...view,right:20})},
    inCap});
  }
 }finally{keys.dispose();s.dispose();}
 return {events,frames,
  hits:events.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount]),
  beat:(phase:string)=>events.find(e=>e.actorId===ash&&e.moveId===chase&&e.type==='action'&&e.phase===phase)?.tick,
  riposte:events.filter(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId==='sword_pivot')};
}

it('真小径追割：等整个身体过去再回线，刀仍按原速跑，已经到身后的玩家才不被尾框刮伤',()=>{
 const a=run(returnAt(234));
 expect(a.beat('windup')).toBe(169);
 expect(a.frames[169].art).toMatchObject({key:'actor:melee:cast',cell:0,body:true,floor:false,clipped:true,reticle:false});
 expect(a.beat('strike')).toBe(224);
 const f=a.frames[239];
 expect(f).toMatchObject({p:[355.7167,408.3553,0,220,1],a:[328.0792,443.3524,0,100,-1],
  move:chase,phase:'active',pose:'run',inv:0,front:-27.6375,priorFront:-22.0674,bodyX:19,depth:34.9971,inCap:true,
  art:{key:'actor:melee:attack',cell:1,front:[51.3601,113.0803],body:true,floor:false,clipped:true}});
 expect(a.beat('opening')).toBe(255);
 expect(a.frames[255]).toMatchObject({a:[239.0882,447.1995,0,100,-1],phase:'recovery',opening:1.05});
 expect(a.riposte).toHaveLength(1);
 expect(a.riposte[0]).toMatchObject({tick:256,targetId:ash,amount:38,data:{opening:true}});
 expect(a.events.find(e=>e.moveId===dog&&e.phase==='strike')).toMatchObject({tick:285,actorId:'path/mob1'});
 expect(a.hits).toEqual([]);
});

it('同脚提前返线仍真吃12，半身重叠与正面追割也不被放过',()=>{
 const good=run(returnAt(234)),early=run(returnAt(228)),shoulder=run(returnAt(232)),direct=run([]);
 expect(good.frames[227]).toEqual(early.frames[227]);
 expect(good.frames[227]).toEqual(shoulder.frames[227]);
 for(const s of [early,shoulder,direct]){
   expect(s.beat('windup')).toBe(169);
   expect(s.beat('strike')).toBe(224);
   expect(s.beat('opening')).toBeUndefined();
 }
 expect(early.frames[233]).toMatchObject({front:5.7827,p:[355.7167,408.3553,0,208,1]});
 expect(early.hits).toEqual([[233,chase,12],[299,dog,18]]);
 expect(early.riposte[0]).toMatchObject({tick:255,targetId:ash,amount:30,data:{opening:false}});
 expect(shoulder.frames[237]).toMatchObject({front:-16.4974,bodyX:19});
 expect(shoulder.hits).toEqual([[237,chase,12],[295,dog,18]]);
 expect(direct.hits).toEqual([[232,chase,12],[292,dog,18]]);
});
