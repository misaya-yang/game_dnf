import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

/** Measured steel from the real enemy arts; test arena spawn points isolate the public input contract. */
function counter(axis:-1|0|1,withPursuit:boolean){
 const book=currentLoadout(freshState('swordsman'));
 if(withPursuit)book.passives.rootImprintPursuit=1;
 const sim=new CombatSystem({player:book,difficulty:'standard',width:1650,seed:19,spawn:{x:632,y:420},
  enemies:[{id:'hollow/mob0',x:755,y:472,pack:0,definition:content.enemies.rootguard},
    {id:'hollow/mob1',x:953,y:397,pack:1,definition:content.enemies.cinderbow}]});
 const input=new InputController(new EventTarget() as Window),rows:CombatEvent[]=[];
 const first=(move:string,phase:string)=>rows.find(e=>e.type==='action'&&e.actorId==='player'&&e.moveId===move&&e.phase===phase);
 const tap=(name:string,axis:number)=>{
  const k=axis===-1?'KeyA':axis===1?'KeyD':undefined;
  if(k)input.setKey(k,true);input.setKey(name,true);input.setKey(name,false);if(k)input.setKey(k,false);
 };
 let rolled=false,light=false;
 const frame=(x:number)=>Math.round(x*60);
 try{
  for(let i=0;i<300;i++){
   const p=sim.player,g=sim.enemies[0];
   const bow=sim.snapshot.projectiles.find(b=>b.owner==='hollow/mob1'&&b.vx<0&&b.x>=p.x-8);
   if(!rolled&&bow&&bow.x-p.x<=42&&g.x-p.x>=18&&g.x-p.x<132){tap('KeyK',1);rolled=true;}
   const roll=first('dodge','start');
   const t=sim.snapshot.time;
   if(roll&&!light&&p.x-g.x>=10&&g.dir===-1&&frame(t)-frame(roll.time)>=7){tap('KeyJ',axis);light=true;}
   sim.update(1/60,input.sample());rows.push(...sim.drainEvents());
   if(roll&&frame(t)>frame(roll.time)+49)break;
  }
  const hits=rows.filter(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId==='sword_draw');
  return {evade:first('dodge','evade'),draw:first('sword_draw','start'),pursuit:rows.filter(e=>e.phase==='imprint-pursuit'),hits};
 }finally{input.dispose();sim.dispose();}
}
describe('追灯协助无方向或同向轻击，不篡改明确选择的反向出刀',()=>{
 it('真躲开右侧飞箭之后，左向轻击仍打左侧盾背',()=>{
  const base=counter(-1,false),mark=counter(-1,true);
  expect(mark.evade?.targetId).toBe('hollow/mob1');
  expect(mark.draw?.dir).toBe(-1);expect(mark.pursuit).toHaveLength(0);
  expect(mark.hits).toEqual(base.hits);
  expect(mark.hits[0]).toMatchObject({targetId:'hollow/mob0',data:{blocked:false}});
 });
 it.each([0,1] as const)('axis %d 保留追弓',axis=>{
  const assisted=counter(axis,true);
  expect(assisted.evade?.targetId).toBe('hollow/mob1');
  expect(assisted.pursuit[0]?.targetId).toBe('hollow/mob1');expect(assisted.pursuit).toHaveLength(1);
  expect(assisted.draw?.dir).toBe(1);
  expect(assisted.hits.some(h=>h.targetId==='hollow/mob1')).toBe(true);
 });
});
