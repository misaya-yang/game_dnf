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
  expect(c.state.books.swordsman.equipped.slice(0,4)).toEqual(['cinder_slash','sky_break','ashen_step','reed_wave']);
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
it('无字唱席：香炉同拍压身时，仍冷2.82秒的F不得吞掉已就绪的掠火步R',()=>{
  const either=drive([...setup,[112,'KeyF','tap'],[112,'KeyR','tap']]),only=drive([...setup,[112,'KeyR','tap']]);
  expect(either.starts('reed_wave')).toEqual([56]);expect(either.hits('reed_wave')[0]).toMatchObject({t:96,v:{targetId:'choir/mob2'}});
  expect(either.trace[112].f).toBeCloseTo(2.8166666667,7);expect(either.trace[112].r).toBe(0);
  expect(either.trace.slice(0,112)).toEqual(only.trace.slice(0,112));
  expect(either.starts('ashen_step')).toEqual([112]);expect(either.incoming).toEqual([]);
  expect(either.hits('ashen_step')[0]).toMatchObject({t:116,v:{targetId:'choir/mob0',amount:24}});
  expect(either.e).toEqual(only.e);
});
it('慢一拍才按R仍然吃真实伤害：没有白给闪避或扩展窗口',()=>{
  const late=drive([...setup,[112,'KeyF','tap'],[113,'KeyR','tap']]);
  expect(late.starts('ashen_step')).toEqual([]);
  expect(late.incoming).toEqual([expect.objectContaining({t:112,v:expect.objectContaining({moveId:'censer-0',amount:25})})]);
});
it('自然原档的R只差8个固定步：K恢复中提前按，原顺位等待就绪仍然交付',()=>{
  const x=drive([[14,'KeyK','tap'],[28,'KeyR','tap']],92);
  expect(x.trace[28]).toMatchObject({act:'dodge',hitstop:0});expect(x.trace[28].r).toBeCloseTo(.1333333,6);
  expect(x.starts('dodge')).toEqual([14]);expect(x.starts('ashen_step')).toEqual([36]);expect(x.hp).toBe(219);
});
it('真实掠火命中停顿内进队的键不令钟或冷却流动，弃长冷却后原合法E出招',()=>{
  const x=drive([[0,'KeyD','down'],[96,'KeyD','up'],[96,'KeyR','tap'],[103,'KeyR','tap'],[103,'KeyE','tap']],175);
  expect(x.hits('ashen_step')[0]?.t).toBe(102);
  expect(x.trace[103].hitstop).toBeGreaterThan(.0166);
  expect(x.trace[103].r).toBeCloseTo(5.40,6);
  expect(x.trace[103].time).toBe(x.trace[103].after);
  expect(x.trace[104].r).toBe(x.trace[103].r);
  expect(x.starts('sky_break')).toEqual([109]);
  expect(x.incoming).toEqual([]);
});
