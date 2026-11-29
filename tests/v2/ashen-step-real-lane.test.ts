import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const receipts={
 first:['first-rootcourt-path-entry','c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26','path'],
 kiln:['first-sword-kiln-rise-retreat','eadbc9641aa9d4816de9c9f3e0d57d4a1e517e6f44db35042dcb3a43b08e2a9e','kiln'],
} as const;
type Route={room:keyof typeof receipts;walk:number;lean:number;at:number};
type Arm={depth?:-1|1;x?:boolean;air?:boolean;key?:'KeyR'|'KeyE'|'KeyF';held?:boolean};
type Trace={tick:number;e:CombatEvent};
const rnd=(n:number)=>Math.round(n*1e5)/1e5;
function play(q:Route,arm:Arm={}){
 const [fixture,sha,room]=receipts[q.room],raw=readFileSync(new URL('./fixtures/'+fixture+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.room]).toEqual(['swordsman','standard',1,room]);
 expect(c.state.books.swordsman.equipped.slice(0,4)).toEqual(['cinder_slash','sky_break','ashen_step','reed_wave']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
   spawn:{x:176,y:445},difficulty:'standard',seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const keys=new InputController(new EventTarget() as Window),p=s.player,events:Trace[]=[];
 const axis=q.lean<0?'KeyW':'KeyS',d=arm.depth===-1?'KeyW':'KeyS';
 const at=()=>[p.x,p.y,p.z,p.hp,p.stamina,p.invulnerable,p.cooldowns.ashen_step??0].map(rnd);
 const view=()=>({t:rnd(s.snapshot.time),p:at(),action:p.action?.id,phase:p.action?.phase,variant:p.action?.variant,
  enemies:s.enemies.map(e=>[e.uid,rnd(e.x),rnd(e.y),rnd(e.z),e.hp,e.action?.id,e.action?.phase])});
 const frames:ReturnType<typeof view>[]=[];
 const tap=(key:string)=>{keys.setKey(key,true);keys.setKey(key,false);};
 try{
  for(let i=0;i<q.at+45;i++){
   if(!i){if(q.walk)keys.setKey('KeyD',true);if(q.lean)keys.setKey(axis,true);}
   if(i===q.walk&&q.walk)keys.setKey('KeyD',false);
   if(q.lean&&i===Math.abs(q.lean))keys.setKey(axis,false);
   if(arm.air&&i===q.at-8)tap('Space');
   if(i===q.at){
    if(arm.depth)keys.setKey(d,true);if(arm.x)keys.setKey('KeyD',true);
    tap(arm.key??'KeyR');
    if(arm.depth&&!arm.held)keys.setKey(d,false);if(arm.x)keys.setKey('KeyD',false);
   }
   if(arm.held&&i===q.at+12)keys.setKey(d,false);
   s.update(1/60,keys.sample());frames.push(view());
   events.push(...s.drainEvents().map(e=>({tick:i,e})));
  }
 }finally{keys.dispose();s.dispose();}
 const move=arm.key==='KeyE'?'sky_break':arm.key==='KeyF'?'reed_wave':'ashen_step';
 const mine=events.filter(({e})=>e.actorId==='player'&&e.moveId===move);
 const touches=mine.filter(({e})=>e.type==='hit');
 const of=(phase:string)=>mine.find(({e})=>e.type==='action'&&e.phase===phase)!;
 const spent=frames[of('start').tick].p;
 const settle=frames.find(f=>f.action===move&&f.phase==='recovery')!;
 return {frames,events,move,touches,of,spent,settle,hits:touches.map(({e})=>[e.targetId,e.amount,rnd(e.time)]),
  harm:events.filter(({e})=>e.type==='hit'&&e.targetId==='player')};
}
function sameR(q:Route,a:ReturnType<typeof play>,b:ReturnType<typeof play>){
 expect(b.frames.slice(0,q.at)).toEqual(a.frames.slice(0,q.at));
 expect(a.of('start').tick).toBe(q.at);expect(b.of('start').tick).toBe(q.at);
 expect(a.frames[q.at-1].p[4]-a.spent[4]).toBe(18);expect(b.spent.slice(4,7)).toEqual(a.spent.slice(4,7));
 expect(a.spent.slice(5,7)).toEqual([.18,5.5]);
 expect(a.of('strike').e.time).toBe(b.of('strike').e.time);
 expect(a.of('start').e.data).toEqual(b.of('start').e.data);
 const old=new Map(a.frames.map(f=>[f.t,f.p[5]]));
 for(const f of b.frames.filter(f=>f.action==='ashen_step'&&old.has(f.t)))expect(f.p[5]).toBe(old.get(f.t));
}
it('真Lv1首访，短斜掠在三个实际接触点打进邻线，处在旧线或反向仍空',()=>{
 const q:Route={room:'first',walk:18,lean:-31,at:37};
 const normal=play(q),down=play(q,{depth:1}),up=play(q,{depth:-1}),hold=play(q,{depth:1,held:true});
 for(const a of [down,up,hold])sameR(q,normal,a);
 expect(normal.frames[q.at-1].p.slice(0,3)).toEqual([231.79073,359.29172,0]);
 expect(normal.hits).toEqual([]);expect(up.hits).toEqual([]);expect(down.hits).toEqual([
  ['path/mob0',16,.75],['path/mob0',16,.81667],['path/mob0',22,.91667]
 ]);
 expect(down.hits).toEqual(hold.hits);
 expect([normal,down,up,hold].map(a=>a.of('start').e.text)).toEqual(['掠火步','斜掠步','斜掠步','斜掠步']);
 expect(normal.settle.p.slice(0,3)).toEqual([506.79073,359.29172,0]);
 expect(down.settle.p.slice(0,3)).toEqual([423.79073,443.29172,0]);
 expect(hold.settle.p.slice(0,3)).toEqual(down.settle.p.slice(0,3));
 expect(normal.settle.variant).toBeUndefined();expect(down.settle.variant).toBe('ash-step-depth');
 expect(up.settle.p.slice(0,3)).toEqual([423.79073,332,0]);
 for(const {e,tick} of down.touches){
  const sample=down.frames[tick],prior=down.frames[tick-1],w=e.bladeSweep?.contact;
  expect(w).toBeDefined();expect(w!.hand.y).toBeCloseTo(e.y!,5);
  expect(e.y!).toBeGreaterThanOrEqual(Math.min(sample.p[1],prior.p[1])-.00002);
  expect(e.y!).toBeLessThanOrEqual(Math.max(sample.p[1],prior.p[1])+.00002);
  expect(sample.p[2]).toBe(0);
 }
 const launched=play(q,{depth:1,key:'KeyE'}),sent=play(q,{depth:1,key:'KeyF'});
 expect(launched.frames.slice(0,q.at)).toEqual(down.frames.slice(0,q.at));
 expect(sent.frames.slice(0,q.at)).toEqual(down.frames.slice(0,q.at));
 expect(launched.hits).toEqual([]);expect(sent.hits).toEqual([['path/mob0',35,.86667]]);
 expect(launched.settle.p[0]).toBe(249.79073);expect(sent.settle.p[0]).toBe(231.79073);
});
it('同一首访，直线穿得更远；另一真实窑窟可在远弓、邻线近兵和空切之间选择',()=>{
 const along:Route={room:'first',walk:30,lean:0,at:54};
 const normal=play(along),down=play(along,{depth:1}),up=play(along,{depth:-1});
 expect(normal.hits).toEqual([['path/mob0',16,1],['path/mob1',22,1.23333]]);
 expect(down.hits).toEqual([['path/mob0',16,1]]);expect(up.hits).toEqual(down.hits);
 const kiln:Route={room:'kiln',walk:43,lean:-17,at:143};
 const archer=play(kiln),cleaver=play(kiln,{depth:1}),wrong=play(kiln,{depth:-1}),both=play(kiln,{depth:1,x:true});
 sameR(kiln,archer,cleaver);sameR(kiln,archer,wrong);
 expect(archer.hits).toEqual([['kiln/mob1',22,2.75]]);
 expect(cleaver.hits).toEqual([['kiln/mob0',19,2.55]]);expect(wrong.hits).toEqual([]);
 expect(both.settle.variant).toBeUndefined();expect(both.of('start').e.text).toBe('掠火步');expect(both.hits).toEqual(archer.hits);
 const brink=play({...kiln,lean:31},{depth:1}),above=play(along,{depth:1,air:true});
 expect(brink.settle.p[1]).toBe(566);expect(brink.hits).toEqual([]);
 expect(above.of('start').e.z).toBeGreaterThan(1);expect(above.of('start').e.text).toBe('掠火步');
});
