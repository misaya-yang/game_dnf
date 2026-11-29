import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));
const dt=1/60,front='kiln/mob0',rear='kiln/mob2',bow='kiln/mob1';
const raw=readFileSync(new URL('./fixtures/first-mage-kiln-frost-mark.raw.json',import.meta.url),'utf8');

function view(effects:boolean){
 const outer:number[]=[];
 const trace=new Proxy({},{
   get(_,method){
    if(method==='clear')return ()=>{outer.length=0;};
    if(method==='lineStyle')return (w:number,c:number,a:number)=>{if(w===1.25&&c===0xd4f4ff)outer.push(a);return trace;};
    return ()=>trace;
   }
 });
 const empty=new Proxy({},{get:()=>()=>empty});
 const im=new Proxy({},{get:()=>()=>im});
 const fx=Object.assign(Object.create(CombatEffects.prototype),{
   ink:trace,ground:empty,trail:empty,warning:empty,shots:new Map(),fields:new Map(),free:[],arcs:[],stamps:[],
   trapBursts:[],dashContacts:[],settings:{effects,reducedFlash:true,reducedShake:true,muted:true},image:()=>im,emit:{preUpdate(){}}
 }) as CombatEffects;
 return {fx,outer};
}
function play(p:Record<number,string>,end=170){
 const c=new Campaign(JSON.parse(raw),null),state=c.state;
 const sim=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width||1280,enemies:c.spawns(),
   spawn:{x:176,y:445},difficulty:state.difficulty,seed:state.runCounter+17});
 sim.restore(state.run!.checkpoint!);
 const input=new InputController(new EventTarget() as Window),small=view(false),all=view(true);
 const rows:Array<{low:number[];high:number[];front:{mark:number;left:number;slow:number};rear:number}>=[],events:CombatEvent[]=[];
 try{
   for(let n=0;n<=end;n++){
    const k=p[n];if(k){input.setKey(k,true);input.setKey(k,false);}
    sim.update(dt,input.sample());
    const snap=sim.snapshot,e=snap.enemies.find(x=>x.uid===front)!;
    small.fx.sync(snap,dt);all.fx.sync(snap,dt);
    events.push(...sim.drainEvents());
    rows.push({low:[...small.outer],high:[...all.outer],front:{mark:e.statuses.skillFrost||0,left:e.statuses.skillFrostTime||0,slow:e.statuses.slow||0},
      rear:snap.enemies.find(x=>x.uid===rear)!.statuses.skillFrostTime||0});
   }
 }finally{sim.dispose();input.dispose();}
 return {rows,events};
}
const prefix={0:'KeyE',69:'KeyJ',89:'KeyJ'};
const arc=(es:CombatEvent[])=>es.filter(e=>e.moveId==='spark_chain'&&e.phase==='arc');
describe('低友效青霜钻只随同一目标真实付费霜标褪去',()=>{
 it('真炭窑双弦轻霜刷新了慢没有刷新青钻：一先一后两层真实印仍独立',()=>{
  const v=play(prefix),g=v.rows;
  expect(v.events.filter(e=>e.type==='hit'&&e.moveId==='rime_bolt').map(e=>e.targetId)).toEqual([front,rear]);
  expect(v.events.filter(e=>e.type==='hit'&&e.moveId==='mage_twin').map(e=>e.targetId)).toEqual([front,front]);
  expect(g[107].low[0]).toBeCloseTo(.63525);
  expect(g[108].front).toMatchObject({mark:1,slow:1.65});
  expect(g[108].front.left).toBeCloseTo(.3);
  expect(g[108].low[0]).toBeCloseTo(.61950);
  expect(g[108].high[0]).toBeCloseTo(.85); // preserve the enabled effects pass
  expect(g[128].low[0]).toBeCloseTo(.336);
  expect(g[129].front).toMatchObject({mark:0,left:0});
  expect(g[129].front.slow).toBeGreaterThan(1);
  expect(g[129].low).toHaveLength(1); // rear still has its own paid mark
  expect(g[129].rear).toBeGreaterThan(.5);
  expect(g[129].low[0]).toBeCloseTo(.714);
 });
 it('同一对象迟R在余.0833时呈淡，早R仍真导弓，动作/抵达时机不是新规则',()=>{
  const early=play({...prefix,110:'KeyR'}),late=play({...prefix,124:'KeyR'});
  expect(early.rows[110].low[0]).toBeCloseTo(.61950);
  expect(late.rows[123].front.left).toBeCloseTo(5/60);
  expect(late.rows[123].low[0]).toBeCloseTo(.41475);
  expect(arc(early.events).map(e=>[e.targetId,e.data?.primed,e.data?.conducted])).toEqual([[front,true,false],[bow,false,true]]);
  expect(arc(late.events).map(e=>[e.targetId,e.data?.primed,e.data?.conducted])).toEqual([[front,false,false]]);
  expect(early.rows[120].front.left).toBe(0);
  expect(late.rows[129].low).toHaveLength(1);
 });
 it('普通冻慢不画任何钻，单付费来源以旧透明度褪，不加形状或新色',()=>{
  const onlyBasic=play({69:'KeyJ',89:'KeyJ'}),paid=play({0:'KeyE'});
  expect(onlyBasic.events.some(e=>e.type==='hit'&&e.moveId==='mage_twin')).toBe(true);
  expect(onlyBasic.rows.some(r=>r.low.length)).toBe(false);
  for(const p of paid.rows)expect(p.low).toEqual(p.high.map(q=>q*.84));
 });
});
