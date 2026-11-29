import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Effects} from '../../src/game/combat/Effects';
import {shotEntry} from '../../src/game/combat/collision';
import {lanceArrowContact,type FlightSlice} from '../../src/game/combat/lanceClash';
import {actorBase,type Arena} from '../../src/game/combat/model';
import type {ActorViewState,CombatEvent,ProjectileViewState,Vec3} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/real-learned-kiln-replay.raw.json',import.meta.url));
type Setup={drive:number,slide:number,at?:number,delay?:number,reposition?:number,left?:boolean,follow?:boolean};
function play(q:Setup,mode:'lance'|'hook'){
 // From the shipped first-clear Greyharbor receipt, both points were paid
 // and path enemies genuinely defeated under normal Campaign/InputController.
 expect(createHash('sha256').update(raw).digest('hex')).toBe('0aba832b8b4576e5bec54d84f4704777ed6e178b693ca4614029ae23d1cabb4a');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.run?.id,c.state.run?.room,c.currentBook().equipped.slice(4)]).toEqual(['swordsman','standard','run-2','kiln',['ember_hook','ember_lance']]);
 expect(c.state.run!.slain.path).toEqual(['path/mob0','path/mob1']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
  spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);const p=s.player,io=new InputController(new EventTarget() as Window);
 const move=mode==='lance'?'ember_lance':'ember_hook',key=mode==='lance'?'KeyV':'KeyC',travel=q.slide<0?'KeyW':'KeyS';
 const tap=(k:string)=>{io.setKey(k,true);io.setKey(k,false);};
 let at=q.at??-1,fire=-1,next=-1,cost:number|undefined,debt:number|undefined,initial:number[]|undefined;
 let clash:{event:CombatEvent;before:ProjectileViewState[];after:ProjectileViewState[];invulnerable:number}|undefined;
 const journal:CombatEvent[]=[];
 try{
  for(let i=0;i<=310;i++){
   if(i===0){if(q.drive)io.setKey('KeyD',true);if(q.slide)io.setKey(travel,true);}
   if(i===q.drive&&q.drive)io.setKey('KeyD',false);
   if(i===Math.abs(q.slide)&&q.slide)io.setKey(travel,false);
   if(q.reposition&&fire>=0){
    if(i===fire+1)io.setKey(q.reposition>0?'KeyS':'KeyW',true);
    if(i===fire+1+Math.abs(q.reposition))io.setKey(q.reposition>0?'KeyS':'KeyW',false);
   }
   if(i===at){initial=[p.x,p.y,p.z,p.stamina,p.hp,s.snapshot.time];
    if(q.left)io.setKey('KeyA',true);tap(key);if(q.left)io.setKey('KeyA',false);}
   if(i===next)tap('KeyE');
   const stamina=p.stamina,oldLevel=c.state.level,before=s.snapshot.projectiles.map(v=>({...v}));
   s.update(1/60,io.sample());
   for(const e of s.drainEvents()){
    journal.push(e);
    if(e.type==='kill')expect(c.recordKill(e.targetId!,String(e.data?.definitionId))).toBe(true);
    if(e.moveId===move&&e.phase==='start'){cost=stamina-p.stamina;debt=p.cooldowns[move];}
    if(e.type==='projectile'&&e.moveId==='cinderbow-0'&&e.phase==='release'&&fire<0){fire=i;if(q.delay!=null)at=fire+1+q.delay;}
    if(e.type==='hit'&&e.moveId===move&&q.follow&&next<0)next=i+3;
    if(e.type==='action'&&e.kind==='lance-clash'&&e.phase==='intercept')clash={event:e,before,after:s.snapshot.projectiles.map(v=>({...v})),invulnerable:p.invulnerable};
   }
   if(c.state.level>oldLevel)s.applyLoadout(c.getLoadout());
   if(at>=0&&i>at+130)break;
  }
  const arrows=journal.filter(e=>e.type==='projectile'&&e.moveId==='cinderbow-0'&&e.phase==='release'),
    release=journal.find(e=>e.type==='projectile'&&e.moveId===move&&e.phase==='release')!,
    hits=journal.filter(e=>e.type==='hit'&&e.actorId==='player').map(e=>[e.moveId,e.targetId,e.amount]),
    hurt=journal.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.moveId,e.amount]);
  return {cost,debt,initial,arrows,release,clash,hits,hurt,chase:journal.find(e=>e.moveId==='sky_break'&&e.phase==='chase'),
    hook:journal.find(e=>e.moveId==='ember_hook'&&e.phase==='mark'&&e.kind==='tether')};
 }finally{s.dispose();io.dispose();}
}
const faceBow={drive:0,slide:-19,delay:5} as const;
it('真重刷：箭已飞、同脚正面投枪，实消耗第二次穿透截箭；不退资源也不送无敌',()=>{
 const v=play(faceBow,'lance'),c=play(faceBow,'hook');
 expect(v.initial).toEqual(c.initial);expect(v.arrows[0]).toEqual(c.arrows[0]);expect(v.arrows[0].time).toBeCloseTo(2.7833333333,7);
 expect(v.cost).toBe(18);expect(v.debt).toBe(5.5);expect(c.cost).toBe(15);expect(c.debt).toBe(5);
 expect(v.hurt).toEqual([]);
 expect(v.release.time).toBeCloseTo(3,7);expect(v.release.dir).toBe(1);expect(v.release.kind).toBe('lance');
 const e=v.clash!.event;expect(e.time).toBeCloseTo(3.23333333333,7);
 expect(e).toMatchObject({moveId:'ember_lance',targetId:'kiln/mob1',data:{remainingPierce:1}});
 const arrow=v.clash!.before.find(p=>p.id===e.data!.arrow),spear=v.clash!.before.find(p=>p.id===e.data!.lance);
 expect(arrow?.vx).toBeLessThan(0);expect(spear?.vx).toBeGreaterThan(0);
 expect(v.clash!.after.some(p=>p.id===e.data!.arrow)).toBe(false);expect(v.clash!.after.some(p=>p.id===e.data!.lance)).toBe(true);expect(v.clash!.invulnerable).toBe(0);
 expect(v.hits).toEqual([['ember_lance','kiln/mob0',85],['ember_lance','kiln/mob1',75]]);expect(v.hurt).toEqual([]);
 expect(c.clash).toBeUndefined();expect(c.hits).toEqual([['ember_hook','kiln/mob0',46]]);expect(c.hurt).toEqual([['cinderbow-0',15]]);
});
it('同一真重刷另一处：前排靠近就先钩后挑两只；直投过了口子不中且挨第一刀',()=>{
 const q={drive:40,slide:8,at:56,follow:true} as const,lance=play(q,'lance'),hook=play(q,'hook');
 expect(lance.initial).toEqual(hook.initial);
 expect(lance.hits).toEqual([]);expect(lance.hurt).toEqual([['ashbone-0',14]]);expect(lance.clash).toBeUndefined();
 expect(hook.hits).toEqual([['ember_hook','kiln/mob2',46],['sky_break','kiln/mob0',57],['sky_break','kiln/mob2',54]]);
 expect(hook.hook?.time).toBeCloseTo(1.5166666667,7);expect(hook.chase?.time).toBeCloseTo(1.65,7);expect(hook.hurt).toEqual([]);
});
it('同一支真来箭：错线、转身或晚投都费钱且照样被箭罚，不逆消击中',()=>{
 const late=play({...faceBow,delay:63},'lance'),off=play({...faceBow,delay:14,reposition:-5},'lance'),back=play({...faceBow,left:true},'lance');
 for(const r of [late,off,back]){
  expect(r.cost).toBe(18);expect(r.debt).toBe(5.5);expect(r.clash).toBeUndefined();expect(r.hurt).toEqual([['cinderbow-0',15]]);
 }
 expect(late.release.time).toBeCloseTo(3.9666666667,7);expect(off.initial![1]).toBeLessThan(370);expect(back.release.dir).toBe(-1);
});

const face=(x:number,y:number,z:number,d:number,seconds=1/60):FlightSlice=>({from:{x,y,z},velocity:{x:d,y:0,z:0},seconds});
it('纯几何负控：只在同一分数帧有重叠；错纵深、错高度、越过枪头和寿命不够皆无碰撞',()=>{
 const spear=face(200,445,60,1200),arrow=face(235,445,60,-900);
 expect(lanceArrowContact(spear,arrow,22)).toBeCloseTo(13/2100,9);
 expect(lanceArrowContact(spear,face(235,461,60,-900),22)).toBe(Infinity);
 expect(lanceArrowContact(spear,face(235,445,83,-900),22)).toBe(Infinity);
 expect(lanceArrowContact(spear,face(190,445,60,-900),22)).toBe(Infinity);
 expect(lanceArrowContact(spear,face(235,445,60,-900,.006),22)).toBe(Infinity);
 expect(lanceArrowContact(spear,face(205,445,60,-900,0),22)).toBe(Infinity);
});

function settled(order:'none'|'body'|'cover'|'player'){
 // Narrow interaction unit, not an encounter or a physical-browser claim.
 const hero=actorBase('player',order==='player'?209:75,445);hero.team='player';
 const bow=actorBase('bow',698,445),bow2=actorBase('bow2',735,445),body=actorBase('body',225,445),cover=actorBase('cover',253,445);
 const contacts:string[]=[],eventLog:{type:string;data:Partial<CombatEvent>}[]=[];
 const arena:Arena={player:hero,width:1280,enemies:[bow,bow2,...(order==='body'?[body]:[])],
  hit:(target,h)=>{contacts.push(h.move+':'+target.uid);return true;},emit:(type,data)=>eventLog.push({type,data})};
 const fx=new Effects(arena),arrowPos=(x:number)=>({x,y:445,z:60});
 const fakeCover={targets:()=>[cover],entry:(e:ActorViewState,a:Vec3,b:Vec3,r:number)=>shotEntry(a,b,e,r),contact:()=>{contacts.push('cover');}};
 const hit=(owner:typeof bow,move:string,dir:1|-1)=>({attacker:owner,dir,element:'physical' as const,move,amount:20,poise:1});
 fx.shoot({kind:'enemy-bolt',origin:arrowPos(235),face:-1,speed:900,range:550,radius:12,hit:hit(bow,'cinderbow-0',-1),
  ...(order==='cover'?{cover:fakeCover}:{})});
 if(order==='none')fx.shoot({kind:'enemy-bolt',origin:arrowPos(239),face:-1,speed:900,range:550,radius:12,hit:hit(bow2,'cinderbow-0',-1)});
 fx.shoot({kind:'lance',origin:arrowPos(200),face:1,speed:1200,range:650,radius:10,pierce:order==='body'?1:3,hit:hit(hero,'ember_lance',1)});
 fx.update(1/60);fx.update(1/60);
 return {clash:eventLog.filter(v=>v.data.kind==='lance-clash'),contacts,live:fx.projectiles.map(p=>p.owner)};
}
it('同拍若先碰玩家、柴刀或枪先耗完在实体，不截；多箭重叠也只消耗一次',()=>{
 const one=settled('none');expect(one.clash).toHaveLength(1);expect(one.clash[0].data.targetId).toBe('bow');expect(one.live).toContain('bow2');
 for(const [order,c] of [['player','cinderbow-0:player'],['cover','cover'],['body','ember_lance:body']] as const){
  const a=settled(order);expect(a.clash).toEqual([]);expect(a.contacts).toContain(c);
 }
});
