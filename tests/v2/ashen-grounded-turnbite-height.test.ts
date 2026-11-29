import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import {foeClip,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import {enemyBodyTell,showEnemyAimReticle,showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import type {CombatEvent} from '../../src/shared/types';

type Edge=readonly [tick:number,key:string,pressed:boolean];
const archive=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url),'utf8');
const pounce='thornhound-0',bite='thornhound-1',dogId='path/mob1';
const view={left:0,right:1280,top:0,bottom:720};
const rnd=(n:number)=>+n.toFixed(4);
const jump=(t:number):Edge[]=>[[t,'Space',true],[t+1,'Space',false]];
const counter:Edge[]=[[303,'KeyA',true],[306,'KeyA',false],[308,'KeyJ',true],[309,'KeyJ',false]];

function run(walk:number,extra:Edge[]=[],stop=335){
 const c=new Campaign(JSON.parse(archive),null);
 expect([c.state.classId,c.state.level,c.state.difficulty,c.currentRoom()?.key]).toEqual(['swordsman',1,'standard','path']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);
 const i=new InputController(new EventTarget() as Window),p=s.player,d=s.enemies.find(a=>a.uid===dogId)!;
 const tape:Edge[]=[[0,'KeyD',true],[walk,'KeyD',false],...extra],events:Array<CombatEvent&{tick:number}>=[],frames=[];
 try{
  for(let t=0;t<stop;t++){
   for(const [n,key,on] of tape)if(n===t)i.setKey(key,on);
   s.update(1/60,i.sample());
   events.push(...s.drainEvents().map(e=>({...e,tick:t})));
   const a=d.action,dir=a?.dir??d.dir,m=foePresentationModel(d,foeClip(d,nativeFoe(d)!),0),
    z=s.snapshot.zones.find(q=>q.owner===d.uid&&q.kind==='tell-melee');
   const px=(x:number)=>d.x+(x-m.origin[0])*m.scale*dir*m.facing,py=(y:number)=>d.y-d.z+(y-m.origin[1])*m.scale;
   const w={x:px(m.hand[0]),y:py(m.hand[1]),tipX:px(m.tip[0]),tipY:py(m.tip[1])};
   frames.push({t,p:[rnd(p.x),rnd(p.y),rnd(p.z),p.hp],dog:[rnd(d.x),rnd(d.y),rnd(d.z),d.hp,dir],
    heroPose:p.pose,inv:p.invulnerable,top:d.z+body(d).height,move:a?.id,phase:a?.phase,active:a?.active,
    mouth:rnd(d.y-w.tipY),front:rnd((p.x-d.x)*dir),depth:rnd(Math.abs(p.y-d.y)),opening:d.statuses.opening||0,
    body:!!enemyBodyTell(d,w,true,view),floor:z&&showEnemyFloorTell(z,d,w,view),reticle:showEnemyAimReticle(d)});
  }
 }finally{i.dispose();s.dispose();}
 return {frames,events,
  beat:(phase:string)=>events.find(e=>e.actorId===dogId&&e.moveId===bite&&e.phase===phase),
  hitBy:(move:string)=>events.find(x=>x.actorId===dogId&&x.type==='hit'&&x.moveId===move&&x.targetId==='player')};
}

it('真首房首次回身咬：越过犬顶，原地看清它真的咬空，落地一刀实际抓收势',()=>{
 const a=run(80,[...jump(258),...counter]),idle=run(80);
 expect(a.frames[257]).toEqual(idle.frames[257]);
 expect(a.hitBy(pounce)).toMatchObject({tick:155,amount:18});
 expect(a.beat('windup')).toMatchObject({tick:247});
 expect(a.beat('strike')).toMatchObject({tick:284});
 expect(a.frames[284]).toMatchObject({p:[496.6667,445,108.575,202],
  dog:[454.3658,430.795,0,78,1],move:bite,phase:'active',active:.15,front:42.3008,depth:14.205,
  top:76,mouth:47.1374,heroPose:'air',inv:0,body:true,floor:false,reticle:false});
 expect(a.frames.slice(284,293).every(f=>f.p[2]>f.top&&f.phase==='active')).toBe(true);
 expect(a.hitBy(bite)).toBeUndefined();
 expect(a.beat('opening')).toMatchObject({tick:293,duration:.83});
 expect(a.frames[308].p[2]).toBe(0);
 expect(a.events.find(e=>e.actorId==='player'&&e.moveId==='ground_1'&&e.type==='hit')).toMatchObject({
  tick:311,targetId:dogId,amount:29,data:{opening:true}
 });
});

it('另一方向真钉爪后回咬：玩家脚高108.77而且没有K、无敌或离开真正的前方纵深',()=>{
 const a=run(98,jump(441),482),stable=run(98,[],482);
 expect(a.frames[440]).toEqual(stable.frames[440]);
 expect(a.beat('windup')).toMatchObject({tick:428});
 expect(a.beat('strike')).toMatchObject({tick:465});
 expect(a.frames[465]).toMatchObject({p:[605.5881,445,108.7667,158],dog:[651.8934,472.6762,0,78,-1],
  front:46.3054,depth:27.6762,top:76,mouth:47.1374,inv:0,body:true,floor:false,reticle:false});
 expect(a.hitBy(bite)).toBeUndefined();
 expect(a.beat('opening')).toMatchObject({tick:474,duration:.83});
 expect(stable.hitBy(bite)).toMatchObject({tick:465,amount:14});
});

it('站地、过早落地、小跳未越过低犬，都照原样被正面的真咬扣14',()=>{
 for(const [t,z] of [[0,0],[238,29.0472],[277,53.4222]]){
  const a=run(80,t?jump(t):[]);
  expect(a.frames[284]).toMatchObject({front:42.3008,depth:14.205,top:76});
  expect(a.frames[284].p[2]).toBe(z);
  expect(a.beat('strike')).toMatchObject({tick:284});
  expect(a.hitBy(bite)).toMatchObject({tick:284,amount:14});
  expect(a.beat('opening')).toBeUndefined();
 }
});

it('过早的跳跃即使越过起口，落回同一仍活跃的咬击时依旧真中，不送整窗免伤',()=>{
 const a=run(80,jump(253));
 expect(a.frames[284]).toMatchObject({p:[496.6667,445,101.9222,202],top:76,phase:'active',inv:0});
 expect(a.frames[291].p[2]).toBeGreaterThan(a.frames[291].top);
 expect(a.frames[292]).toMatchObject({p:[496.6667,445,72.9333,188],top:76,phase:'active'});
 expect(a.hitBy(bite)).toMatchObject({tick:292,amount:14});
 expect(a.beat('opening')).toBeUndefined();
});
