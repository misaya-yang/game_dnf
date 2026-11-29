import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {shotEntry} from '../../src/game/combat/collision';
import type {ActorViewState,CombatEvent} from '../../src/shared/types';

// Game-written standard Lv5 swordsman checkpoint, untouched: entered via market/script, both cleared.
const raw=readFileSync(new URL('./fixtures/first-sword-bell-choir-standard.raw.json',import.meta.url));
const sig='062761b8744f8fc99e0e84a586f7841f37df8f1fa536f5bd10f558377732b8d8';
type Config={walk:number; lean?:'KeyW'|'KeyS'; leanTicks?:number; wait?:number; branch?:'draw'|'release'|'hold'; qAt?:number};
function play({walk,lean,leanTicks=0,wait=0,branch='hold',qAt=-1}:Config){
  expect(createHash('sha256').update(raw).digest('hex')).toBe(sig);
  const game=new Campaign(JSON.parse(raw.toString()),null);
  expect([game.state.classId,game.state.level,game.state.difficulty,game.state.run?.path]).toEqual(['swordsman',5,'standard',['market','script','choir']]);
  const s=new CombatSystem({player:game.getLoadout(),enemies:game.spawns(),width:game.currentRoom()?.width||1280,difficulty:'standard',seed:game.state.runCounter+17});
  s.restore(game.checkpoint()!);
  const k=new InputController(new EventTarget() as Window),held=new Set<string>(),e:CombatEvent[]=[],edgeBox=new Map<string,ActorViewState>(),pStart=s.player.hp;
  let startSt=0,paid:number|undefined;
  for(let t=0;t<walk+wait+90;t++){
    const n=t-walk-wait,down=new Set<string>();
    if(t<walk){down.add('KeyD');if(lean&&t<leanTicks)down.add(lean);}
    if(n===0)startSt=s.player.stamina;
    if(n>=0&&n<(branch==='hold'?30:branch==='draw'?10:7))down.add('KeyI');
    if(branch==='draw'&&n===7)down.add('KeyJ');
    if(n>=0&&n===qAt)down.add('KeyQ');
    for(const code of held)if(!down.has(code)){k.setKey(code,false);held.delete(code);}
    for(const code of down)if(!held.has(code)){k.setKey(code,true);held.add(code);}
    const prior=s.player.stamina;
    s.update(1/60,k.sample());const delta=s.drainEvents();
    if(n<0)continue;
    e.push(...delta);
    if(delta.some(v=>v.actorId==='player'&&v.type==='projectile'&&v.moveId==='sword_crescent'&&v.phase==='release'))
      s.enemies.forEach(a=>edgeBox.set(a.uid,{...a,statuses:{...a.statuses}}));
    if(delta.some(v=>v.actorId==='player'&&v.type==='action'&&v.moveId==='cinder_slash'&&v.phase==='start'))paid=prior-s.player.stamina;
  }
  const hits=(id:string)=>e.filter(v=>v.actorId==='player'&&v.type==='hit'&&v.moveId===id);
  const release=e.find(v=>v.type==='projectile'&&v.actorId==='player'&&v.moveId==='sword_crescent'&&v.phase==='release');
  const loss=pStart-s.player.hp;k.dispose();s.dispose();return {hits,release,edgeBox,loss,events:e,startSt,paid};
}
it('二章无字唱席：抱锋整蓄出波的当拍，剑尖后只浅切真实刀段覆盖的香炉一次',()=>{
  const p=play({walk:132,lean:'KeyS',leanTicks:12});
  const h=p.hits('sword_crescent');expect(h.map(v=>[v.targetId,v.amount])).toEqual([['choir/mob1',52]]);
  expect(h[0].time).toBe(p.release!.time);const seg=h[0].bladeSweep!.contact;
  const g=p.edgeBox.get('choir/mob1')!;
  expect(shotEntry(seg.hand,seg.tip,g,0)).toBeLessThan(1);
  expect(seg.tip).toEqual({x:p.release!.x,y:p.release!.y,z:p.release!.z});expect(p.loss).toBe(18);
});
it('同档少走十二步仍是整波，不是浅切；错线与过招空挥不做贴身自动吸附',()=>{
  const full=play({walk:120,lean:'KeyS',leanTicks:12}).hits('sword_crescent');
  expect(full.map(h=>[h.targetId,h.amount,h.bladeSweep])).toEqual([['choir/mob1',86,undefined]]);
  const off=play({walk:132,lean:'KeyW',leanTicks:12});
  expect(off.release).toBeDefined();expect(off.hits('sword_crescent')).toHaveLength(0);
});
it('门口远贯穿仍赢；被飞蛾压近时，同一抱锋开头的短拔、松手和续蓄有不同后果',()=>{
  const gate=play({walk:0});expect(gate.hits('sword_crescent').map(v=>[v.targetId,v.amount,v.bladeSweep]))
    .toEqual([['choir/mob0',76,undefined],['choir/mob1',76,undefined]]);
  expect(play({walk:0,branch:'draw'}).hits('stance_draw')).toHaveLength(0);
  const near={walk:24,lean:'KeyS' as const,leanTicks:12,wait:6},q=play({...near,branch:'draw'}),r=play({...near,branch:'release'}),l=play(near);
  expect(q.hits('stance_draw').map(v=>v.amount)).toEqual([46]);expect(q.loss).toBe(0);
  expect(r.hits('sword_heavy')).toHaveLength(0);expect(r.loss).toBe(16);
  expect(l.hits('sword_crescent')).toHaveLength(0);expect(l.loss).toBe(20);
});
it('当拍预读 Q：浅切可接原价焰斩，不给地面普攻专属折扣；同位置错线则仍是空挥硬直',()=>{
  const lane={walk:132,leanTicks:12,qAt:37},cut=play({...lane,lean:'KeyS'}),miss=play({...lane,lean:'KeyW'});
  expect(cut.paid).toBe(14);expect(cut.hits('cinder_slash').map(v=>[v.targetId,v.amount])).toEqual([['choir/mob1',73]]);
  expect(miss.paid).toBeUndefined();
});
