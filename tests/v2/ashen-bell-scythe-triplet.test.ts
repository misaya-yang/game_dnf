import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {content} from '../../src/data/content';
import {foeClip,foePresentationModel,nativeFoe,monsterId} from '../../src/game/animation/foeRig';
import type {CombatEvent} from '../../src/shared/types';

const f=readFileSync(new URL('./fixtures/sword-bell-chief-before-hook.raw.json',import.meta.url));
const move='bellsaint-4';
type Mode='stay'|'step'|'guard'|'gap'|'linger';
function run(mode:Mode){
 expect(createHash('sha256').update(f).digest('hex')).toBe('ed750c120cf1a051dc2fa936a78bf2f701a707bb28ab84c090c85659bd1b785a');
 const c=new Campaign(JSON.parse(f.toString()),null),room=c.currentRoom()!;
 expect([c.state.classId,c.state.difficulty,room.key]).toEqual(['swordsman','standard','chief']);
 const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,
   spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 g.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),p=g.player,b=g.enemies[0],
  depth=content.enemies.bellsaint.moves.find(x=>x.id===move)!.depth;
 const tape:Array<{n:number;e:CombatEvent}>=[],frames=[];let held=new Set<string>(),last=-100,entered=-1,reply=-1,poked=false;
 const aim=(w:Set<string>)=>{for(const h of held)if(!w.has(h))k.setKey(h,false);for(const h of w)if(!held.has(h))k.setKey(h,true);held=w;};
 const tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 try{
  for(let n=0;n<1900&&!p.dead&&!b.dead;n++){
   const x=b.x-p.x,y=b.y-p.y,dir=x>0?1:-1,w=new Set<string>(),a=b.action;
   if(a?.id===move){
    if(entered<0)entered=n;
    const age=a.elapsed-a.startup;
    if(mode==='step'&&a.phase==='startup'&&n-entered<40)w.add('KeyW');
    if(mode==='guard'&&reply<0&&a.phase==='startup'&&-age<.115){w.add(dir===1?'KeyD':'KeyA');aim(w);tap('KeyL');reply=n;}
    if(mode==='gap'||mode==='linger'){
     if(a.phase==='startup'&&p.y>b.y-depth-1)w.add('KeyW');
     const edge=mode==='gap'?.17:.145;
     if(a.phase==='active'&&age>=edge&&age<.20)w.add('KeyS');
     if(a.phase==='active'&&age>=.20&&age<.48)w.add('KeyW');
     if(a.phase==='active'&&age>=.192&&age<.209&&!poked){tap('KeyJ');poked=true;}
     if(mode==='gap'&&a.phase==='recovery'){
      if(Math.abs(y)>14)w.add(y>0?'KeyS':'KeyW');
      if(dir!==p.dir)w.add(dir>0?'KeyD':'KeyA');
      if(Math.abs(y)<33&&dir===p.dir)w.add('KeyJ');
     }
    }
   }else if(entered<0){
    if(Math.abs(x)>52||dir!==p.dir)w.add(dir===1?'KeyD':'KeyA');
    if(Math.abs(y)>9)w.add(y>0?'KeyS':'KeyW');
    if(Math.abs(x)<=103&&Math.abs(y)<38&&p.dir===dir){
     w.add('KeyJ');
     if(n-last>94){
      const book=c.currentBook().equipped,I=[0,1,3,2].find(j=>book[j]&&(p.cooldowns[book[j]!]??0)<.001&&p.stamina>22);
      if(I!==undefined)tap(['KeyQ','KeyE','KeyR','KeyF'][I]);last=n;
     }
    }
    if(p.hp<.72*p.maxHp&&p.flasks>0&&n%13===0)tap('KeyH');
    // Survive the real phase-two nova without changing the boss or the shared prefix.
    if(a?.id==='bellsaint-3'&&a.phase==='startup'){w.clear();w.add(dir>0?'KeyA':'KeyD');}
   }
   aim(w);g.update(1/60,k.sample());
   for(const e of g.drainEvents())tape.push({n,e});
   const role=nativeFoe(b)||monsterId(b),view=foePresentationModel(b,foeClip(b,role),0);
   frames.push({frame:view.frame,key:view.key,time:g.snapshot.time,body:[p.x,p.y,b.x,b.y],stop:g.snapshot.hitstop,phase:b.action?.phase});
   if(entered>=0&&n>=entered+132)break;
  }
 }finally{k.dispose();g.dispose();}
 const taken=tape.filter(v=>v.e.type==='hit'&&v.e.moveId===move&&v.e.targetId==='player');
 return {taken,tape,frames,entered};
}
it('三镰各有真接触和收镰再举；站满仍吃旧伤，早格能中且不虚画后续挥',()=>{
 const a=run('stay'),g=run('guard'),s=run('step');
 expect(a.entered).toBe(558);
 expect(a.taken.map(x=>[x.n,x.e.amount])).toEqual([[607,23],[648,23]]);
 expect(a.frames[607]).toMatchObject({key:'motion:bellsaint',frame:19,phase:'active'});
 expect(a.frames[648]).toMatchObject({key:'motion:bellsaint',frame:19,phase:'active'});
 expect(g.taken).toEqual([]);expect(g.tape.some(x=>x.n===607&&x.e.type==='parry'&&x.e.moveId===move)).toBe(true);
 expect(g.frames[607].stop).toBeCloseTo(10/60,9);expect(g.frames[608].phase).toBeUndefined();
 expect(s.taken).toEqual([]);
});
it('同一真前缀：收镰中窄进出无伤，三拍空完可追刀，跨进真正后刃仍吃伤',()=>{
 const a=run('gap'),b=run('linger');
 expect(a.frames[606].frame).toBe(17);
 expect(a.frames[607].frame).toBe(19);
 expect(a.frames.slice(619,626).map(x=>x.frame)).toEqual([23,24,14,16,16,17,19]);
 expect(a.taken).toEqual([]);
 expect(a.tape.find(x=>x.e.moveId===move&&x.e.phase==='opening')).toMatchObject({n:661,e:{duration:.83}});
 expect(a.tape.find(x=>x.n===676&&x.e.moveId==='ground_1'&&x.e.type==='hit')).toMatchObject({e:{amount:49,data:{opening:true}}});
 expect(b.taken.map(x=>[x.n,x.e.amount])).toEqual([[625,23]]);
});
