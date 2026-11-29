/** Bell Vault room choice: precise two-order fixed-step audit + domain recovery.
 * The optional fixed-step fixture is byte-exact from a real browser touch run.
 * It never overrides player/foe state beyond the ordinary load/restore path.
 */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {SAVE_KEY,type SaveStorage} from '../../src/save/storage';
import {EMPTY_INPUT,type InputFrame} from '../../src/shared/types';

const CHIP='bell_chip',PAGE='bell_roll_original',ELITE='vestry/mob0',MOTH='vestry/mob1';
const fixtureSha='69860e114198663d80272bd33065ee17b2d23a2d29b12dc4e3eb67c0e96a84f7';
const priorSha='1b34cd442bbc7171d70df7325453cf48bd24397a5e2750c172f643b9769ea199';
const actual=process.env.ASHEN_VESTRY_EARNED,prior=process.env.ASHEN_VESTRY_PRIOR_EARNED;
const stableOrders=[[ELITE,MOTH],[MOTH,ELITE]] as const;
function memory():SaveStorage{
 const values=new Map<string,string>();
 return {getItem:k=>values.get(k)??null,setItem:(k,v)=>{values.set(k,v);}};
}
function loadRaw(path:string,expected:string){
 const store=memory(),raw=readFileSync(path,'utf8');expect(createHash('sha256').update(raw).digest('hex')).toBe(expected);
 store.setItem(SAVE_KEY,raw);return {store,c:Campaign.load(store)!};
}
function clear(c:Campaign){for(const s of c.spawns())expect(c.recordKill(s.id,s.definition.id)).toBe(true);}
function atBranch(){
 const store=memory(),c=Campaign.newGame('swordsman','standard',store);
 expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
 for(const next of ['kiln','chief',null]){clear(c);if(next)expect(c.enterRoom(next)).toBe(true);}
 expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);expect(c.travelTown('greyharbor')).toBe(true);
 const {x,y}=content.towns.greyharbor.peoplePositions.scribe;c.setTownPosition(x,y);
 expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower')).toBe(true);clear(c);
 return {c,store};
}
function chips(c:Campaign){return c.state.inventory[CHIP]||0;}
function battle(c:Campaign,eliteFirst:boolean){
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const cp=c.checkpoint();if(cp)sim.restore(cp);
 const trace:{id:string;definitionId:string;time:number;chipCount:number;tick:number}[]=[];
 const range=235,step=1/60,initial={hp:sim.player.hp,mana:sim.player.mana},wanted=eliteFirst?ELITE:MOTH;
 for(let tick=0;tick<3600&&trace.length<2&&!sim.player.dead;tick++){
  const s=sim.snapshot,p=s.player;
  const target=s.enemies.find(e=>!e.dead&&e.uid===wanted)||s.enemies.find(e=>!e.dead);
  if(!target)break;
  const other=s.enemies.find(e=>!e.dead&&e!==target);
  const dx=target.x-p.x,dy=target.y-p.y,face=dx>0?1:-1;
  const edge:InputFrame={...EMPTY_INPUT};
  edge.x=Math.abs(dx)>range?face:Math.abs(dx)<130?-face:Math.abs(dx)>15&&p.dir!==face?face:0;
  edge.y=Math.abs(dy)>10?Math.sign(dy):0;
  // Aim via ordinary position/facing. Do not send an actor ID to the combat engine.
  const competing=other&&(other.x-p.x)*face>=-22&&Math.abs(other.y-p.y)<74&&
   Math.max(0,(other.x-p.x)*face)+1.6*Math.abs(other.y-p.y)<Math.abs(dx)+Math.abs(dy)*1.6;
  if(!competing&&p.dir===face&&Math.abs(dx)<438&&Math.abs(dy)<35){
   edge.x=0;edge.light=!eliteFirst;edge.lightPressed=!eliteFirst&&tick%6===0;
   if(tick%4===0&&p.mana>=18&&(!p.action||p.action.phase==='recovery')){
    for(const slot of eliteFirst?[0,1,2]:[2,0,1]){
     const id=c.currentBook().equipped[slot];if(id&&!(p.cooldowns[id]>0)){edge.skill=slot;break;}
    }
   }
  }
  if(p.hp<p.maxHp*.47&&p.flasks>0&&tick%21===0)edge.heal=true;
  sim.update(step,edge);
  const events=sim.drainEvents();
  c.updateMetrics(step,s.combo,events.reduce((n,e)=>n+(e.type==='hit'&&e.targetId==='player'?e.amount||0:0),0));
  for(const ev of events){
   if(ev.type==='kill'&&ev.targetId){
    const foe=s.enemies.find(e=>e.uid===ev.targetId)!;
    expect(ev.actorId).toBe('player');expect(c.recordKill(ev.targetId,foe.definitionId)).toBe(true);
    sim.applyLoadout(c.getLoadout());trace.push({id:ev.targetId,definitionId:foe.definitionId,time:ev.time,chipCount:chips(c),tick});
   }
   if(ev.type==='player-death')c.finishRun('death');
  }
 }
 expect(sim.player.dead).toBe(false);expect(c.saveCheckpoint(sim.checkpoint())).toBe(true);
 const summary={initial,trace,end:{hp:sim.player.hp,flasks:sim.player.flasks,room:c.currentRoom()!.key}};
 sim.dispose();return summary;
}

describe('只有下门铅封衣室的精英和清场叠领，原页仍一次',()=>{
 it.each(stableOrders)('同房次序 [%s, %s]，回退重入及冷读不再发',(...order)=>{
  let {c,store}=atBranch();expect(c.enterRoom('vestry')).toBe(true);
  const from=chips(c),runes=c.state.runes;
  for(const id of order)expect(c.recordKill(id)).toBe(true);
  expect(chips(c)-from).toBe(2);expect(c.state.runes-runes).toBe(225);expect(c.state.inventory[PAGE]).toBeUndefined();
  expect(c.enterRoom('market',undefined,true)).toBe(true);expect(c.enterRoom('vestry')).toBe(true);
  c=Campaign.load(store)!;
  expect(c.spawns()).toEqual([]);expect(c.recordKill(order[1])).toBe(false);expect(chips(c)-from).toBe(2);
  const obj=c.currentRoom()!.objects![0];
  expect(c.inspectObject(obj.id,obj)).toBe(true);expect(c.inspectObject(obj.id,obj)).toBe(false);
  expect(c.state.inventory[PAGE]).toBe(1);expect(chips(c)-from).toBe(4);
  const report=c.finishRun('retreat')!;
  expect(report.first).toBe(false);expect(report.drops).toEqual({[CHIP]:5,[PAGE]:1});
  const earned={...c.state.inventory};
  c=Campaign.load(store)!;expect(c.state.result?.drops).toEqual(report.drops);
  expect(c.retryRun()).toBe(true);expect(c.state.inventory).toEqual(earned);
  clear(c);expect(c.enterRoom('vestry')).toBe(true);expect(c.currentRoom()?.objects).toBeUndefined();
  const again=chips(c);for(const id of order)expect(c.recordKill(id)).toBe(true);
  expect(chips(c)-again).toBe(2);expect(c.inspectObject(obj.id,obj)).toBe(false);
  expect(c.state.inventory[PAGE]).toBe(1);
  expect(c.state.run?.earned.drops).toEqual({[CHIP]:3}); // market + 2 in vestry
  expect(c.expeditionBrief('belltower')?.detail).toContain('下门铅封衣室');
 });
 it('上门回廊照旧只有1枚、不附发原页',()=>{
  const {c}=atBranch();
  expect(c.enterRoom('script')).toBe(true);const x=chips(c);clear(c);
  expect(chips(c)-x).toBe(1);expect(c.state.inventory[PAGE]).toBeUndefined();expect(c.doorOpen('choir')).toBe(true);
 });
 it.skipIf(!actual).each([true,false])('真触屏档固定 60 Hz (elite first=%s)：对两名敌人实打实，撤离/冷读不重复',eliteFirst=>{
  let {store,c}=loadRaw(actual!,fixtureSha);
  expect(c.state.classId).toBe('mage');expect(c.state.run?.room).toBe('vestry');
  expect(c.spawns().map(s=>s.definition.id)).toEqual(['bellsentinel','moth']);
  expect(c.state.inventory[PAGE]).toBeUndefined();
  const x=chips(c),claims={...c.state.claims},p=c.state.run!.earned.drops[CHIP],oldRun=c.state.run!.id;
  const witness=battle(c,eliteFirst),ids=witness.trace.map(e=>e.id);
  console.log(JSON.stringify({sourceSHA256:fixtureSha,desiredFirst:eliteFirst?ELITE:MOTH,delta:chips(c)-x,...witness}));
  expect(ids).toEqual(eliteFirst?[ELITE,MOTH]:[MOTH,ELITE]);
  expect(witness.trace[0].time).toBeLessThan(witness.trace[1].time);
  expect(witness.trace[0].chipCount-x).toBe(eliteFirst?1:0);
  expect(chips(c)-x).toBe(2);expect(c.state.run?.earned.drops[CHIP]).toBe(p+2);
  c=Campaign.load(store)!;
  expect(c.state.run?.id).toBe(oldRun);expect(c.recordKill(ids[1])).toBe(false);expect(chips(c)-x).toBe(2);
  expect(c.state.inventory[PAGE]).toBeUndefined();
  expect(c.finishRun('retreat')?.drops).toEqual({[CHIP]:p+2});
  c=Campaign.load(store)!;expect(c.returnTown()).toBe(true);
  expect(c.state.run).toBeNull();expect(c.state.result).toBeNull();expect(c.state.town).toBe('greyharbor');
  expect(c.missionStatus('q2')).toBe('active');expect(c.state.claims).toEqual(claims);
  expect(Campaign.load(store)?.state.inventory[CHIP]).toBe(x+2);
 });
 it.skipIf(!prior)('旧版本合法少领不会在刷新、返回时补造；原页真档保持原数',()=>{
  let {store,c}=loadRaw(prior!,priorSha);const items={...c.state.inventory};
  expect(items[PAGE]).toBe(1);expect(items[CHIP]).toBe(5);
  expect(c.state.run?.slain.vestry).toEqual([MOTH,ELITE]);
  expect(c.finishRun('retreat')?.drops).toEqual({[CHIP]:5,[PAGE]:1});
  c=Campaign.load(store)!;expect(c.returnTown()).toBe(true);c=Campaign.load(store)!;
  expect(c.state.inventory).toEqual(items);expect(c.bellRollRecovered()).toBe(true);
 });
});
