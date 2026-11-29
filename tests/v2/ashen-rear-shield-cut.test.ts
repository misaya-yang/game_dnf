import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import type {CampaignState} from '../../src/domain/types';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-rootcourt-hollow-entry.raw.json',import.meta.url));
type Arm='primary'|'front'|'recovery';
const tapes:Record<Arm,readonly [number,string,boolean][]>={
 primary: [[0,"KeyW",true],[31,"KeyW",false],[31,"KeyD",true],[149,"KeyD",false],[149,"KeyA",true],[149,"KeyS",true],[167,"KeyS",false],[173,"KeyA",false],[187,"KeyD",true],[187,"KeyR",true],[187,"KeyR",false],[187,"KeyD",false]],
 front: [[0,"KeyD",true],[0,"KeyW",true],[9,"KeyW",false],[15,"KeyW",true],[16,"KeyW",false],[21,"KeyW",true],[22,"KeyW",false],[28,"KeyW",true],[29,"KeyW",false],[34,"KeyW",true],[35,"KeyW",false],[41,"KeyW",true],[42,"KeyW",false],[48,"KeyW",true],[49,"KeyW",false],[54,"KeyW",true],[55,"KeyW",false],[60,"KeyW",true],[61,"KeyW",false],[67,"KeyW",true],[68,"KeyW",false],[70,"KeyD",false],[73,"KeyW",true],[74,"KeyW",false],[82,"KeyW",true],[83,"KeyW",false],[89,"KeyA",true],[90,"KeyA",false],[90,"KeyW",true],[91,"KeyW",false],[217,"KeyD",true],[218,"KeyD",false],[222,"KeyW",true],[223,"KeyW",false],[223,"KeyD",true],[224,"KeyD",false],[238,"KeyR",true],[238,"KeyR",false]],
 recovery: [[0,"KeyW",true],[31,"KeyW",false],[31,"KeyD",true],[156,"KeyD",false],[156,"KeyA",true],[156,"KeyS",true],[165,"KeyS",false],[177,"KeyA",false],[191,"KeyR",true],[191,"KeyR",false]],
};
function run(mode:Arm,ambiguity?:'hand'|'contact'){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('ae363990d50b9b8ba624735fbac6299deb33ddd3aa01f4f6451121f7d357dc5d');
 const c=new Campaign(JSON.parse(raw.toString()) as CampaignState,null);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);
 const i=new InputController(new EventTarget() as Window),p=s.player,d=s.enemies[0],tape=tapes[mode];
 let t=0;const events:CombatEvent[]=[],held:{t:number,phase:string|null,dir:number,lock:number|null,stagger:number,
  body:number,side:number[],hp:number,opening:number,burn:number,slow:number,guard:number,inv:number,impulse:(number|undefined)[]}[]=[];
 const realHit=s.hit.bind(s);
 s.hit=(target,h)=>{
  if(target!==d||h.move!=='ashen_step'||!h.point||!h.bladeSweep)return realHit(target,h);
  const sign=(x:number)=>(x-d.x)*d.dir,steel=h.bladeSweep;
  if(ambiguity){
   // Explicit synthetic negative only: preserve real first-active guard
   // state but replace the projected contact or hand witness with overlap.
   const overlap=d.x-d.dir*12;
   const contact=ambiguity==='hand'?{...steel.contact,hand:{...steel.contact.hand,x:overlap}}:steel.contact;
   h={...h,point:{...h.point,x:overlap},bladeSweep:{...steel,contact}};
  }
  held.push({t,phase:d.action?.phase??null,dir:d.dir,lock:d.action?.dir??null,stagger:d.stagger,body:body(d).x,
   side:[sign(p.x),sign(h.bladeSweep!.contact.hand.x),sign(h.point!.x)],hp:d.hp,opening:d.statuses.opening||0,
   burn:d.statuses.burn||0,slow:d.statuses.slow||0,guard:d.statuses.frontalBreak||0,inv:d.invulnerable,impulse:[h.dir,h.knock]});
  return realHit(target,h);
 };
 try{
  for(t=0;t<300;t++){
   for(const [at,k,pressed] of tape)if(at===t)i.setKey(k,pressed);
   s.update(1/60,i.sample());events.push(...s.drainEvents());
  }
  return {held,events,bladeHits:events.filter(e=>e.actorId==='player'&&e.type==='hit'&&e.moveId==='ashen_step')};
 }finally{i.dispose();s.dispose();}
}
describe('掠火到底从哪一侧碰到根卫',()=>{
 it('自然首次树洞，锁定盾击的实体背刃以同一实际接触结算',()=>{
  const z=run('primary'),g=z.held[0],h=z.bladeHits[0];
  expect(z.held).toHaveLength(1);
  expect(g).toMatchObject({t:191,phase:'active',dir:-1,lock:-1,opening:0,stagger:0,burn:0,slow:0,guard:0,inv:0,impulse:[1,24]});
  expect(g.body).toBe(26);
  expect(g.side[0]).toBeCloseTo(-79.7927474);expect(g.side[1]).toBeCloseTo(-66.54977315);expect(g.side[2]).toBeCloseTo(-29);
  expect(h).toMatchObject({targetId:'hollow/mob0',amount:18,dir:1,heavy:false,data:{blocked:false,opening:false}});
  expect(h.time).toBeCloseTo(3.28333333333);
  expect(z.events.find(e=>e.actorId==='hollow/mob0'&&e.moveId==='rootguard-0'&&e.phase==='windup')).toMatchObject({dir:-1});
 });
 it('真实正面的第一刀照样被挡，既有背后破绽仍兑现',()=>{
  const a=run('front'),b=run('recovery');
  expect(a.held).toHaveLength(1);expect(a.held[0].side.every(v=>v>a.held[0].body)).toBe(true);
  expect(a.bladeHits[0]).toMatchObject({amount:6,data:{blocked:true,opening:false}});
  expect(b.held).toHaveLength(1);expect(b.held[0].phase).toBe('recovery');expect(b.held[0].opening).toBeGreaterThan(0);
  expect(b.bladeHits[0]).toMatchObject({amount:22,data:{blocked:false,opening:true}});
 });
 it.each(['contact','hand'] as const)('撞到中心或挥动跨域的模糊证据不移除原盾（%s 合成）',part=>{
  const r=run('primary',part);
  expect(r.held[0].phase).toBe('active');expect(r.held[0].side[part==='hand'?1:2]).toBeCloseTo(-12);
  expect(r.bladeHits[0]).toMatchObject({amount:6,dir:1,data:{blocked:true,opening:false}});
 });
});
