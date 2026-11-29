import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

// Exact standard QA save earned in CXrpT7LD from the original Q6 route.
// The 140 ordinary input edges take the merged boss from 5650 -> 2719 in one still-live simulation;
// do not cold-load a synthetic phase, insert damage, or skip the boss move.
const read=(s:string)=>readFileSync(new URL('./fixtures/'+s,import.meta.url));
const raw=read('earned-native-sword-final-chief.raw.json'),keyTape=read('earned-ringless-phase2-keys.json');
const edges=JSON.parse(keyTape.toString()) as [number,string,boolean][];
const r=(x:number)=>Math.round(x*1e5)/1e5;
type Reply='normal'|'left'|'right'|'precue'|'late';
function run(reply:Reply='normal',walk=29,guard=233){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('5d9720982fcf1ccae195b4bfcbcaa9357cd14fbd783ce2abc298483789ac44da');
 expect(createHash('sha256').update(keyTape).digest('hex')).toBe('0e5cc4ac58f4c7397080aac186099b6cd22e62594d58bd5e373452ca787af5fd');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.dungeon,c.currentRoom()?.key,c.missionStatus('q6')])
  .toEqual(['swordsman','standard',17,'hollowthrone','chief','active']);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},difficulty:'standard',seed:c.state.runCounter+17});
 sim.restore(c.checkpoint()!);const input=new InputController(new EventTarget() as Window);
 const p=sim.player,e=sim.enemies[0],frames=[],log:{n:number;e:CombatEvent}[]=[];
 const k=(name:string,down:boolean)=>input.setKey(name,down),tap=(name:string)=>{k(name,true);k(name,false);};
 let phase2=-1,caught=-1;
 try{for(let n=0;n<=1115;n++){
   for(const [t,name,down] of edges)if(n===t)k(name,down);
   const turn=n-768;
   if(turn===0){k('KeyD',true);k('KeyW',true);}
   if(turn===22)k('KeyW',false);
   if(turn===walk)k('KeyD',false);
   if(turn===guard){k('KeyD',true);tap('KeyL');k('KeyD',false);}
   if(reply==='precue'&&turn===guard+1)k('KeyJ',true);
   if(caught>=0&&reply==='precue'&&turn===caught+15)k('KeyJ',false);
   if(caught>=0&&reply!=='precue'&&turn===caught+(reply==='late'?47:3)){
    const aim=reply==='left'?'KeyA':reply==='right'?'KeyD':undefined;
    if(aim)k(aim,true);tap('KeyJ');if(aim)k(aim,false);
   }
   sim.update(1/60,input.sample());const es=sim.drainEvents();log.push(...es.map(e=>({n:turn,e})));
   if(e.phase===2&&phase2<0){phase2=n;expect(e.hp).toBe(2719);}
   if(es.some(a=>a.type==='parry'&&a.moveId==='ringless-6'))caught=turn;
   frames.push({p:[p.x,p.y,p.z,p.hp,p.invulnerable].map(r),b:[e.x,e.y,e.z,e.hp,e.statuses.opening||0].map(r),es});
 }}finally{input.dispose();sim.dispose();}
 expect(phase2).toBe(767);
 const parry=log.find(({n,e})=>n>=0&&e.type==='parry');
 const start=log.find(({n,e})=>n>=237&&e.type==='action'&&e.phase==='start'&&e.actorId==='player'&&e.moveId!=='parry');
 const hit=log.find(({n,e})=>n>=237&&e.actorId==='player'&&e.type==='hit');
 return {parry,start,hit,caught,frames,log};
}
it('真终战第二相，肩后重合仍真架；中立鲜J用原反击，不改已经明确回身的物理命中',()=>{
 const auto=run(),turn=run('left'),wrong=run('right');
 expect(auto.frames.slice(0,768+240)).toEqual(turn.frames.slice(0,768+240));
 expect(auto.parry).toEqual(turn.parry);expect(auto.parry).toEqual(wrong.parry);
 expect(auto.parry).toMatchObject({n:237,e:{moveId:'ringless-6',targetId:'chief/chief',dir:1}});
 expect(auto.frames[1005]).toMatchObject({p:[920.90291,421.16124,0,542.4,.21],b:[884.20933,434.82868,0,2719,.76]});
 expect(auto.start).toMatchObject({n:242,e:{moveId:'riposte',dir:-1,data:{startup:.08,active:.10,recovery:.22}}});
 expect(auto.hit).toMatchObject({n:247,e:{moveId:'riposte',targetId:'chief/chief',dir:-1,amount:365,data:{opening:true}}});
 expect(auto.hit).toEqual(turn.hit);
 expect(wrong.hit).toMatchObject({n:249,e:{moveId:'ground_1',dir:1,amount:94}});
});
it('未命中的L、预按旧J、窗口晚了和仍在普通正线的反击，各自保持原路径',()=>{
 for(const a of [run('normal',31),run('normal',29,245)]){
  expect(a.parry).toBeUndefined();expect(a.log.some(({n,e})=>n>=0&&e.moveId==='riposte')).toBe(false);
 }
 expect(run('normal',29,245).log.some(({n,e})=>n===267&&e.type==='hit'&&e.moveId==='ringless-6'&&e.targetId==='player'&&e.amount===31)).toBe(true);
 const pre=run('precue'),late=run('late'),front=run('normal',27);
 expect(pre.parry?.n).toBe(237);expect(pre.hit).toMatchObject({n:249,e:{moveId:'ground_1',amount:94}});
 expect(late.parry?.n).toBe(237);expect(late.hit).toMatchObject({n:291,e:{moveId:'ground_1',amount:75,data:{opening:false}}});
 expect(front.parry?.n).toBe(237);expect(front.hit).toMatchObject({n:247,e:{moveId:'riposte',amount:365,dir:1}});
});
