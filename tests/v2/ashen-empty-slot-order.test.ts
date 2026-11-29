import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-sword-bell-choir-standard.raw.json',import.meta.url));
type Pattern=readonly [number,string,'tap'|'down'|'up'];
function drive(keys:Pattern[],cap=140){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('062761b8744f8fc99e0e84a586f7841f37df8f1fa536f5bd10f558377732b8d8');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.path]).toEqual(['swordsman',5,'standard',['market','script','choir']]);
  expect(c.state.books.swordsman.equipped).toEqual(['cinder_slash','sky_break','ashen_step','reed_wave',null,null]);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,difficulty:'standard',seed:c.state.runCounter+17});
  s.restore(c.checkpoint()!);
  const p=s.player,input=new InputController(new EventTarget() as Window),e:{t:number;v:CombatEvent}[]=[],trace=[];
  for(let t=0;t<cap;t++){
    for(const [n,key,kind] of keys)if(t===n){input.setKey(key,kind!=='up');if(kind==='tap')input.setKey(key,false);}
    const pre={t,time:s.snapshot.time,p:[p.x,p.y,p.hp,p.stamina],f:p.cooldowns.reed_wave,r:p.cooldowns.ashen_step,e:p.cooldowns.sky_break,act:p.action?.id,hitstop:s.snapshot.hitstop};
    s.update(1/60,input.sample());trace.push({...pre,after:s.snapshot.time});
    e.push(...s.drainEvents().map(v=>({t,v})));
  }
  const starts=(id:string)=>e.filter(({v})=>v.type==='action'&&v.actorId==='player'&&v.phase==='start'&&v.moveId===id).map(({t})=>t);
  const hits=(id:string)=>e.filter(({v})=>v.type==='hit'&&v.actorId==='player'&&v.moveId===id);
  const incoming=e.filter(({v})=>v.type==='hit'&&v.targetId==='player');const hp=p.hp;input.dispose();s.dispose();return{e,trace,starts,hits,incoming,hp};
}
const setup:Pattern[]=[[0,'KeyD','down'],[44,'KeyD','up'],[56,'KeyF','tap']];
it('真实唱席空槽不吞同拍的合法闪切；晚一拍没有免费保护',()=>{
  const empty=drive([...setup,[113,'KeyC','tap'],[113,'KeyR','tap']]);
  const clean=drive([...setup,[113,'KeyR','tap']]);
  const late=drive([...setup,[113,'KeyC','tap'],[114,'KeyR','tap']]);
  expect(empty.hits('reed_wave')[0]).toMatchObject({t:96,v:{targetId:'choir/mob2'}});
  expect(empty.starts('ashen_step')).toEqual([113]);
  expect(empty.hits('ashen_step')[0]).toMatchObject({t:117,v:{targetId:'choir/mob0',amount:24}});
  expect(empty.incoming).toEqual([]);expect(empty.e).toEqual(clean.e);expect(empty.trace).toEqual(clean.trace);
  expect(late.starts('ashen_step')).toEqual([]);
  expect(late.incoming[0]).toMatchObject({t:113,v:{moveId:'censer-0',amount:25}});
});
it('无效空槽不占有序缓冲容量，也不挤掉快转完的真实付费槽',()=>{
  const rejected=Array.from({length:12},(_,n)=>[112,n%2?'KeyC':'KeyV','tap'] as const);
  const burst=drive([...setup,...rejected,[112,'KeyR','tap']]);
  const clear=drive([...setup,[112,'KeyR','tap']]);
  expect(burst.e).toEqual(clear.e);
  const earlier=drive([[14,'KeyK','tap'],[27,'KeyC','tap'],[28,'KeyR','tap']],92);
  const allowed=drive([[14,'KeyK','tap'],[28,'KeyR','tap']],92);
  expect(earlier.trace[28].r).toBeCloseTo(.1333333,6);
  expect(earlier.starts('ashen_step')).toEqual([36]);expect(earlier.e).toEqual(allowed.e);
});
