import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

// Official first-Q1 sword victory and paid Greyharbor save. Q2 accepted via
// the actual domain gate, original market spawns, normal fixed-step keys.
const raw=readFileSync(new URL('./fixtures/equip-growth-sword-greyharbor.raw.json',import.meta.url));
type Edge=readonly [number,string,boolean];
const follow=(time:number):Edge[]=>[[0,'KeyD',true],[20,'KeyD',false],[time,'KeyD',true],
 [time,'KeyR',true],[time,'KeyR',false],[time+19,'KeyD',false]];
function trial(tape:Edge[],cap=146){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('b117679cfc921a95d14c76b5f59e26e5dddede283111b47bbc52cc45dbc53f95');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.town,c.missionStatus('q1')]).toEqual(['swordsman',4,'greyharbor','complete']);
  expect(c.acceptQuest('q2')).toBe(true);expect(c.enterDungeon('belltower','standard')).toBe(true);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
    difficulty:'standard',seed:c.state.runCounter+17});
  const k=new InputController(new EventTarget() as Window),p=s.player,d=s.enemies.find(a=>a.definitionId==='bellpilgrim')!;
  expect(d.uid).toBe('market/mob0');
  let t=0;
  const hits:{t:number;time:number;id:string|null;phase:string|null;dir:number;lock:number|null;side:number[];bound:number;grounded:boolean;priorHp:number;postHp:number;old?:number;stagger:number}[]=[];
  const journal:CombatEvent[]=[];
  const hit=s.hit.bind(s);
  // Observe actual contact from ordinary simulation without changing any argument.
  s.hit=(e,h)=>{
    if(e!==d||h.move!=='ashen_step'||!h.bladeSweep||!h.point)return hit(e,h);
    const from=(x:number)=>(x-e.x)*e.dir;
    const row={t,time:s.snapshot.time,id:e.action?.id??null,phase:e.action?.phase??null,dir:e.dir,lock:e.action?.dir??null,
      side:[from(p.x),from(h.bladeSweep.contact.hand.x),from(h.point.x)],bound:body(e).x,grounded:e.z===0&&p.z===0,priorHp:e.hp,postHp:e.hp,old:e.action?.elapsed,stagger:e.stagger};
    const result=hit(e,h);row.postHp=e.hp;row.stagger=e.stagger;hits.push(row);return result;
  };
  for(t=0;t<cap;t++){
    for(const [at,key,on]of tape)if(at===t)k.setKey(key,on);
    s.update(1/60,k.sample());journal.push(...s.drainEvents());
  }
  const starts=journal.filter(a=>a.type==='action'&&a.actorId==='player'&&a.moveId==='ashen_step'&&a.phase==='start');
  const contacts=journal.filter(a=>a.type==='hit'&&a.actorId==='player'&&a.moveId==='ashen_step'&&a.targetId===d.uid);
  const health=p.hp;k.dispose();s.dispose();return {starts,contacts,hits,health,journal};
}
it('真墓市同一掠火，起势正面挡；锁面冲锋的第二击从实体背外透入',()=>{
  const x=trial(follow(70));expect(x.starts).toHaveLength(1);expect(x.contacts).toHaveLength(2);
  expect(x.hits[0]).toMatchObject({t:76,id:'bellpilgrim-1',phase:'startup',dir:-1,grounded:true,priorHp:175,postHp:165});
  expect(x.hits[0].side.every(v=>v>x.hits[0].bound)).toBe(true);
  expect(x.contacts[0]).toMatchObject({amount:10,heavy:false,data:{blocked:true,impact:'guard'}});
  const back=x.hits[1];expect(back).toMatchObject({t:85,id:'bellpilgrim-1',phase:'active',dir:-1,lock:-1,grounded:true,priorHp:165,postHp:143});
  expect(back.side[0]).toBeCloseTo(-73.4499,3);expect(back.side[1]).toBeCloseTo(-68.2822,3);expect(back.side[2]).toBeCloseTo(-29,5);
  expect(back.side.every(v=>v < -back.bound)).toBe(true);expect(back.stagger).toBeGreaterThan(.10);
  expect(x.contacts[1]).toMatchObject({amount:22,heavy:false,data:{blocked:false,impact:'tap',opening:false}});
  expect(x.journal.filter(e=>e.type==='hit'&&e.targetId==='player')).toEqual([]);
});
it('背侧但对手还没锁到冲锋击发相位，旧挡10不改；反向与错纵深均不造碰撞',()=>{
  const windup=trial(follow(20));
  expect(windup.hits[1]).toMatchObject({t:35,id:'bellpilgrim-1',phase:'startup',dir:-1,grounded:true});
  expect(windup.hits[1].side.every(v=>v < -windup.hits[1].bound)).toBe(true);
  expect(windup.contacts[1]).toMatchObject({amount:10,data:{blocked:true,impact:'guard'}});
  const away=trial([[0,'KeyD',true],[20,'KeyD',false],[70,'KeyA',true],[70,'KeyR',true],[70,'KeyR',false],[71,'KeyA',false]]);
  const outside=trial([...follow(70),[0,'KeyW',true],[20,'KeyW',false]]);
  expect(away.starts[0]?.dir).toBe(-1);expect(away.contacts).toEqual([]);
  expect(outside.starts[0]?.dir).toBe(1);expect(outside.contacts).toEqual([]);
});
it('同一个实战盾手冲锋有效期，真正面仍用原盾挡',()=>{
  const q=trial([[0,'KeyD',true],[14,'KeyD',false],[79,'KeyD',true],[79,'KeyR',true],[79,'KeyR',false],[98,'KeyD',false]]);
  const at=q.hits.findIndex(h=>h.t===85);expect(at).toBeGreaterThanOrEqual(0);
  expect(q.hits[at]).toMatchObject({id:'bellpilgrim-1',phase:'active',dir:-1,lock:-1});
  expect(q.hits[at].side.every(v=>v>q.hits[at].bound)).toBe(true);
  expect(q.contacts[at]).toMatchObject({amount:10,heavy:false,data:{blocked:true,impact:'guard'}});
});
it('真近界姿态已经跨足，但护手和接触还在盾体中；不得假称背刺',()=>{
  const x=trial([[0,'KeyD',true],[0,'KeyW',true],[3,'KeyW',false],[50,'KeyD',false],
    [86,'KeyD',true],[86,'KeyR',true],[86,'KeyR',false],[105,'KeyD',false]]);
  const at=x.hits.findIndex(h=>h.t===99);expect(at).toBeGreaterThanOrEqual(0);
  expect(x.hits[at]).toMatchObject({id:'bellpilgrim-1',phase:'active',dir:-1,lock:-1,grounded:true,bound:26});
  expect(x.hits[at].side[0]).toBeCloseTo(-29.7263,3);expect(x.hits[at].side.slice(1).every(v=>v > -26)).toBe(true);
  expect(x.contacts[at]).toMatchObject({amount:10,heavy:false,data:{blocked:true,impact:'guard'}});
});
