import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
import {Campaign} from '../../src/domain/Campaign';import {CombatSystem} from '../../src/game/combat/CombatSystem';import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

type Mode='away'|'neutral'|'toward';
function play(mode:Mode,drive:number,slide:number,delay:number,follow=false,miss=false){
 const raw=readFileSync(new URL('./fixtures/first-sword-kiln-rise-retreat.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe('eadbc9641aa9d4816de9c9f3e0d57d4a1e517e6f44db35042dcb3a43b08e2a9e');
 const c=new Campaign(JSON.parse(raw.toString()),null);expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.room]).toEqual(['swordsman',1,'standard','kiln']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},difficulty:'standard',seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);const kb=new InputController(new EventTarget() as Window),p=s.player;
 const tap=(k:string)=>{kb.setKey(k,true);kb.setKey(k,false);};
 const journal:{t:number,v:CombatEvent}[]=[],first:{t:number,x:number,y:number,amount:number}[]=[];
 let edge=miss?drive+8:-1,cost=-1,landing:{x:number,y:number}|undefined;
 for(let t=0;t<drive+115;t++){
  if(t===0){kb.setKey('KeyD',true);if(slide)kb.setKey('KeyS',true);}
  if(t===slide&&slide)kb.setKey('KeyS',false);
  if(t===drive){kb.setKey('KeyD',false);kb.setKey('KeyW',true);tap('KeyI');kb.setKey('KeyW',false);}
  if(edge>=0){
    if(t===edge){if(mode!=='neutral')kb.setKey(mode==='away'?'KeyA':'KeyD',true);tap('Space');}
    if(t===edge+17&&mode!=='neutral')kb.setKey(mode==='away'?'KeyA':'KeyD',false);
    if(follow&&t===edge+12)tap('KeyJ');
  }
  const st=p.stamina;s.update(1/60,kb.sample());for(const v of s.drainEvents()){
   journal.push({t,v});
   if(v.type==='action'&&v.actorId==='player'&&v.moveId==='sword_rise'&&v.phase==='start')cost=st-p.stamina;
   if(v.actorId==='player'&&v.type==='hit'&&v.moveId==='sword_rise'&&v.data?.impact==='launch'&&!first.length){first.push({t,x:p.x,y:p.y,amount:v.amount!});edge=t+1+delay;}
   if(v.actorId==='player'&&v.type==='land'&&!landing)landing={x:p.x,y:p.y};
  }
  if(!miss&&edge>=0&&t>=edge+82)break;
 }
 const jump=journal.find(({v})=>v.actorId==='player'&&v.moveId==='jump'&&['chase','start'].includes(v.phase??''));
 const damage=journal.filter(({v})=>v.targetId==='player'&&v.type==='hit').map(({v})=>[v.moveId,v.amount]);
 const air=journal.filter(({v})=>v.actorId==='player'&&v.moveId==='air_1'&&v.type==='hit').map(({v})=>[v.targetId,v.amount]);
 const arrow=journal.find(({v})=>v.actorId==='kiln/mob1'&&v.moveId==='cinderbow-0'&&v.phase==='release')?.v;
 const finals={first,edge,cost,landing,jump,damage,air,arrow};kb.dispose();s.dispose();return finals;
}
it('真炭窑：揽月挑6气实挑同一敌后，反向跳不被牵进已瞄准的箭线；追击仍可接26',()=>{
 const out=play('away',58,28,0),neutral=play('neutral',58,28,0),toward=play('toward',58,28,0,true),air=play('neutral',58,28,0,true);
 for(const r of [out,neutral,toward,air]){expect(r.first[0]).toMatchObject({t:64,amount:29});expect(r.first).toEqual(out.first);expect(r.cost).toBe(6);expect(r.jump?.t).toBe(68);}
 expect(out.jump?.v).toMatchObject({phase:'start',dir:-1});expect(out.damage).toEqual([]);expect(out.landing!.x).toBeLessThan(350);
 expect(neutral.jump?.v).toMatchObject({phase:'chase',dir:1});expect(neutral.damage).toEqual([['cinderbow-0',15]]);
 expect(neutral.arrow).toEqual(out.arrow);expect(neutral.landing!.y).toBeLessThan(out.landing!.y-12);
 expect(toward.air).toEqual([['kiln/mob0',26]]);expect(air.air).toEqual(toward.air);
});
it('同一房另一条箭线：读错以后撤落在弹道上仍损15；不是免伤按钮',()=>{
 const back=play('away',50,0,14),stay=play('neutral',50,0,14);
 expect(back.first).toEqual(stay.first);expect(back.first[0]).toMatchObject({t:56,amount:29});
 expect(back.jump?.v.phase).toBe('start');expect(back.damage).toEqual([['cinderbow-0',15]]);expect(stay.jump?.v.phase).toBe('chase');expect(stay.damage).toEqual([]);
});
it('空挥之后同样的反向输入不白送活跃帧跳取消',()=>{
 const v=play('away',17,0,0,false,true);expect(v.cost).toBe(6);expect(v.first).toEqual([]);expect(v.jump).toBeUndefined();
});
