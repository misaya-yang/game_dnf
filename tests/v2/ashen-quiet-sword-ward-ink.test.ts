import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>undefined,actorGeometry:()=>undefined}));

const file=(name:string)=>new URL('./fixtures/'+name+'.raw.json',import.meta.url);
const sword='first-sword-bell-script-guard',mage='first-mage-greyharbor-mirror-choice';
const proof={
 [sword]:'c58dd78fafbaae7044b568cf4ed064bbfc6156d17ef459ebf5dc0a7fe8c70266',
 [mage]:'e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591',
};
const silver=0xd4e1cc;
function pens(effects:boolean,reducedFlash=true){
 type Draw={k:string;color:number;a:number[]};
 const all:Array<{d:number;draw:Draw[]}>=[],images:Array<{texture:string;frame:number;visible:boolean}>=[];
 const obj=(graph=false,texture='',frame=0)=>{
  const o={d:0,draw:[] as Draw[],color:0,fill:0,texture,frame,visible:true};
  if(graph)all.push(o);if(texture)images.push(o);
  const pen=new Proxy(o,{get:(target,k)=>k in target?Reflect.get(target,k):(...a:number[])=>{
   if(k==='setDepth')o.d=a[0];
   if(k==='setVisible')o.visible=!!a[0];
   if(k==='clear')o.draw.length=0;
   if(k==='lineStyle')o.color=a[1];
   if(k==='fillStyle')o.fill=a[0];
   if(['lineBetween','strokeEllipse','fillPath','strokePath'].includes(String(k)))o.draw.push({k:String(k),color:k==='fillPath'?o.fill:o.color,a});
   return pen;
  }});
  return pen;
 };
 const scene={add:{graphics:()=>obj(true),particles:()=>obj(),image:(_x:number,_y:number,k:string,f:number)=>obj(false,k,f)},
  registry:{set(){}},sys:{updateList:{remove(){}},game:{renderer:{type:1}}},cameras:{main:{worldView:{left:0,right:1280,top:0,bottom:720}}}} as unknown as Phaser.Scene;
 const renderer=new CombatEffects(scene,{effects,reducedFlash,reducedShake:true,muted:true});
 return {renderer,all,images};
}
function simFor(c:Campaign){
 const sim=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width||1280,
  enemies:c.spawns(),difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const cp=c.checkpoint();if(cp)sim.restore(cp);
 return sim;
}
function run(mode:'break'|'expiry'|'air'|'empty'|'ordinary'|'mage',effects=false,soft=true){
 const id=mode==='mage'?mage:sword,raw=readFileSync(file(id),'utf8');
 expect(createHash('sha256').update(raw).digest('hex')).toBe(proof[id]);
 const c=new Campaign(JSON.parse(raw),null);
 if(mode==='mage'){
  expect(c.learn('ice_mirror',4)&&c.acceptQuest('q2','scribe')&&c.enterDungeon('belltower','standard')).toBe(true);
  expect(c.currentRoom()?.key).toBe('market');
 }else{
  expect([c.state.classId,c.currentRoom()?.key,c.state.difficulty]).toEqual(['swordsman','script','standard']);
  expect(c.learn('orbit_ward')&&c.equipSkill('orbit_ward',5)).toBe(true);
 }
 const sim=simFor(c),io=new InputController(new EventTarget() as Window),f=pens(effects,soft),p=sim.player;
 const tap=(k:string)=>{io.setKey(k,true);io.setKey(k,false);};
 const drive=mode==='mage'?13:mode==='expiry'||mode==='air'?0:75;
 const cast=mode==='mage'?105:mode==='break'?78:mode==='expiry'||mode==='air'?0:-1;
 const frames=[],events:Array<CombatEvent&{t:number}>=[];
 let cost=0;
 let coldRestored:{lines:number;events:CombatEvent[];ward:number;remaining:number}|undefined;
 try{
  for(let t=0;t<320;t++){
   if(t===0&&drive)io.setKey('KeyD',true);
   if(t===drive&&drive)io.setKey('KeyD',false);
   if(mode==='mage'&&t===0)io.setKey('KeyS',true);
   if(mode==='mage'&&t===18)io.setKey('KeyS',false);
   if(t===42&&mode==='air')tap('Space');
   if(mode==='ordinary'&&t===78)tap('KeyL');
   if(mode==='ordinary'&&t===98)tap('KeyR');
   const initial=p.stamina;
   if(t===cast)tap(mode==='mage'?'KeyC':'KeyV');
   sim.update(1/60,io.sample());
   if(t===cast)cost=initial-p.stamina;
   const frame=sim.snapshot,list=sim.drainEvents();events.push(...list.map(e=>({...e,t})));
   f.renderer.consume(list);f.renderer.sync(frame,1/60);
   const field=frame.zones.find(q=>q.kind==='ward'&&q.owner===p.uid);
   const lines=f.all.flatMap(g=>g.draw.filter(q=>q.k==='lineBetween'&&q.color===silver).map(q=>({...q,d:g.d})));
   const shell=f.all[0].draw.filter(q=>q.k==='fillPath'&&q.color===0x72bfcf).length;
   const legacyOrbit=f.images.filter(im=>im.texture==='spell:ink'&&im.frame===2&&im.visible).length;
   const ring=f.all[0].draw.find(q=>q.k==='strokeEllipse'&&q.color===0xb4edd1);
   const real=mode!=='mage'&&!!field?.active&&field.life>0&&!p.dead&&p.statuses.ward>0&&p.statuses.wardTime>0;
   expect(lines.length).toBe(!effects&&real?2:0);
   const anchors=lines.map(q=>{
    expect(q.d).toBe(750);let [ax,ay,bx,by]=q.a;return [ax-p.x,ay-(p.y-p.z),bx-p.x,by-(p.y-p.z)].map(n=>Math.round(n*1000)/1000);
   });
   if(lines.length){expect(anchors).toEqual([[-40,-33,-28,-13],[35,-22,26,-5]]);expect(ring).toBeUndefined();}
   if(mode==='break'&&t===113){
    const active=sim.checkpoint();c.saveCheckpoint(active);
    const again=simFor(c),restored=pens(false);
    try{
     restored.renderer.sync(again.snapshot,1/60);
     coldRestored={lines:restored.all[0].draw.filter(q=>q.k==='lineBetween'&&q.color===silver).length,
       events:again.drainEvents(),ward:again.player.statuses.ward,remaining:again.player.statuses.wardTime};
    }finally{restored.renderer.destroy();again.dispose();}
   }
   frames.push({t,anchors,shell,ring,legacyOrbit,ward:p.statuses.ward??0,remaining:p.statuses.wardTime??0,z:p.z,hp:p.hp});
  }
 }finally{f.renderer.destroy();io.dispose();sim.dispose();}
 return {frames,events,cost,coldRestored};
}
it('抄钟回廊真付费 V：释放而非按键给两刃，实吸收仍只有同两刃，剩时但池清空的一拍马上不画',()=>{
 const {frames:f,events:e,cost,coldRestored}=run('break');
 expect(cost).toBe(19);expect(f[82].anchors).toEqual([]);
 expect(f[83]).toMatchObject({ward:expect.closeTo(56.88,8),remaining:3.6,anchors:expect.any(Array)});
 expect(e.filter(q=>q.phase==='ward-absorb')).toMatchObject([{t:112,amount:21.12},{t:225,amount:21.12}]);
 expect(f[111].anchors).toEqual(f[112].anchors);
 expect(coldRestored).toEqual({lines:2,events:[],ward:f[113].ward,remaining:f[113].remaining});
 expect(f[291]).toMatchObject({ward:expect.closeTo(14.64,8),hp:316});
 expect(f[292]).toMatchObject({ward:0,remaining:expect.closeTo(.116666667,6),anchors:[],hp:306});
 expect(e.find(q=>q.t===292&&q.type==='hit'&&q.targetId==='player')).toMatchObject({moveId:'censer-0',amount:10});
});
it('自然到期仍可留余池直到末拍；真跳时唯二刃随本人的脚投影，全效果原剑环不改',()=>{
 const quiet=run('expiry'),air=run('air',false,false),full=run('expiry',true);
 expect(quiet.frames[220]).toMatchObject({ward:expect.closeTo(14.64,8),anchors:expect.any(Array)});
 expect(quiet.frames[220].anchors).toHaveLength(2);
 expect(quiet.frames[221].remaining).toBeLessThan(1e-12); // numeric residue, already no zone
 expect(quiet.frames[221].anchors).toEqual([]);
 expect(quiet.frames[222]).toMatchObject({ward:0,remaining:0,anchors:[]});
 const j=air.frames.find(f=>f.z>30)!;expect(j.anchors).toHaveLength(2);
 expect(full.frames[50]).toMatchObject({legacyOrbit:4,ring:{a:[176,445,122,68]},anchors:[]});
});
it('未放盾、真 L/R、法师已放真实霜镜等负控不误画剑刃',()=>{
 const empty=run('empty'),normal=run('ordinary'),m=run('mage');
 expect(empty.frames.every(f=>f.anchors.length===0&&f.ward===0)).toBe(true);
 expect(normal.events.some(e=>e.moveId==='ashen_step'&&e.phase==='start')).toBe(true);
 expect(normal.frames.every(f=>f.anchors.length===0&&f.ward===0)).toBe(true);
 expect(m.frames[110]).toMatchObject({shell:2,anchors:[]});
 expect(m.events.some(e=>e.t===112&&e.phase==='ward-absorb'&&e.amount===17.6)).toBe(true);
});
