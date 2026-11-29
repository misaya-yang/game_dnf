import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import {showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import {body} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

type Edge=readonly [tick:number,key:string,down:boolean];
const raw=readFileSync(new URL('./fixtures/first-sword-kiln-rise-retreat.raw.json',import.meta.url),'utf8');
const bow='kiln/mob1',sweep='cinderbow-1',arrow='cinderbow-0';
const base:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[20,'KeyW',false],[126,'KeyD',false]];
const backing:Edge[]=[[181,'KeyA',true],[189,'KeyA',false],[215,'KeyD',true],[227,'KeyD',false],
 [227,'KeyJ',true],[228,'KeyJ',false]];
const after=(at:number):Edge[]=>[[at,'KeyA',true],[at+3,'KeyA',false]];
const f=(n:number)=>+n.toFixed(4);

function walk(extra:Edge[],limit=380){
 const c=new Campaign(JSON.parse(raw),null);
 expect([c.state.level,c.state.classId,c.state.difficulty,c.currentRoom()?.key]).toEqual([1,'swordsman','standard','kiln']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const p=s.player,b=s.enemies.find(a=>a.uid===bow)!,keys=new InputController(new EventTarget() as Window);
 const log:Array<CombatEvent&{tick:number}>=[],frames=[],tape=base.concat(extra);
 try{
  for(let t=0;t<limit;t++){
   for(const [n,key,on] of tape)if(n===t)keys.setKey(key,on);
   s.update(1/60,keys.sample());log.push(...s.drainEvents().map(e=>({...e,tick:t})));
   const z=s.snapshot.zones.find(z=>z.owner===bow&&z.kind==='tell-melee');
   const a=b.action,dir=a?.dir??b.dir,m=foePresentationModel(b,foeClip(b,nativeFoe(b)!),0);
   const local=(x:number)=>(x-m.origin[0])*m.scale*m.facing;
   const w={x:b.x+local(m.hand[0])*dir,y:b.y-b.z+(m.hand[1]-m.origin[1])*m.scale,
    tipX:b.x+local(m.tip[0])*dir,tipY:b.y-b.z+(m.tip[1]-m.origin[1])*m.scale};
   frames.push({p:[f(p.x),f(p.y),f(p.z),p.hp],bow:[f(b.x),f(b.y),f(b.z),b.hp,dir],
    center:f((p.x-b.x)*dir),previous:f((p.previous.x-b.previous.x)*dir),bodyX:body(p).x,depth:f(Math.abs(p.y-b.y)),
    active:a?.phase==='active',phase:a?.phase,bowEnd:f(Math.max(local(m.hand[0]),local(m.tip[0]))),
    front:z&&z.width+17,cropped:z&&showEnemyFloorTell(z,b,w,{left:0,right:20,top:0,bottom:720}),
    startup:a?.startup,age:a?.elapsed,inv:p.invulnerable});
  }
 }finally{keys.dispose();s.dispose();}
 return {frames,log,cues:(move:string,phase:string)=>log.filter(e=>e.actorId===bow&&e.moveId===move&&e.phase===phase),
  hits:log.filter(e=>e.actorId===bow&&e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount])};
}

it('真炭窑同一次锁定横持：后退离开弓身就真打空，回身只在原收势中实打一刀',()=>{
 const standing=walk([]),back=walk(backing);
 expect(back.frames[180]).toEqual(standing.frames[180]);
 expect(back.cues(sweep,'windup')[0]).toEqual(standing.cues(sweep,'windup')[0]);
 expect(back.cues(sweep,'windup')[0]).toMatchObject({tick:163,duration:.7020000000000001});
 expect(back.cues(sweep,'strike')[0]).toEqual(standing.cues(sweep,'strike')[0]);
 expect(back.cues(sweep,'strike')[0]).toMatchObject({tick:206});
 const f=back.frames[206];
 expect(f).toMatchObject({p:[598.5564,397.8878,0,205],bow:[707.48,389.7403,0,75,-1],
  center:108.9236,bodyX:19,depth:8.1475,phase:'active',inv:0,front:83,cropped:true});
 expect(f.bowEnd).toBeLessThan(64.01);
 expect(f.center-f.bodyX-f.bowEnd).toBeGreaterThan(25);
 expect(back.cues(sweep,'opening')[0]).toMatchObject({tick:215,duration:.83});
 expect(back.log.find(e=>e.type==='hit'&&e.actorId==='player'&&e.targetId===bow)).toMatchObject({
  tick:230,moveId:'ground_1',amount:29,data:{opening:true}
 });
});

it('连续动作的第一步只在横持已生效时才判接触：提前一步退出和真实重叠有不同结果',()=>{
 const before=walk(after(204),300),tooLate=walk(after(205),300);
 expect(tooLate.frames[203]).toEqual(before.frames[203]);
 expect(before.frames[205]).toMatchObject({center:82.6236,phase:'startup'});
 expect(before.frames[206]).toMatchObject({center:87.0069,previous:82.6236,phase:'active',front:83,inv:0});
 const b=before.frames[206],last=before.frames[205];
 const cutoff=b.previous+(b.center-b.previous)*(b.startup!-last.age!)/(b.age!-last.age!);
 expect(cutoff).toBeGreaterThan(83);
 expect(before.hits.filter(([,m])=>m===sweep)).toEqual([]);
 expect(tooLate.frames[206]).toMatchObject({center:82.6236,phase:'active',front:83});
 expect(tooLate.hits.filter(([,m])=>m===sweep)).toEqual([[206,sweep,11]]);
 expect(tooLate.cues(sweep,'opening')).toEqual([]);
});

it('留下真实近身和远程压力：贴在弓端实扣11，两边先前仍实收同一发箭',()=>{
 const a=walk([]),b=walk(backing);
 expect(a.frames[206]).toMatchObject({center:73.8569,depth:8.1475,bodyX:19});
 expect(a.hits).toEqual([[97,arrow,15],[206,sweep,11]]);
 expect(b.cues(arrow,'release')[0]).toEqual(a.cues(arrow,'release')[0]);
 expect(b.cues(arrow,'release')[0]).toMatchObject({actorId:bow,tick:92,type:'projectile'});
 const liveArrows=b.hits.filter(([,move])=>move===arrow);
 expect(liveArrows).toHaveLength(2);
 expect(liveArrows[0]).toEqual([97,arrow,15]);
 const next=b.cues(arrow,'release')[1];
 // Earlier hitstop can move the later arrival, not remove the real arrow.
 expect(next).toMatchObject({actorId:bow,type:'projectile'});
 expect(liveArrows[1]).toEqual([next.tick,arrow,15]);
});
