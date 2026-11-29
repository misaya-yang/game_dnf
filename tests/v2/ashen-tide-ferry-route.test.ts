import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {SAVE_KEY} from '../../src/save/storage';
import {type CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/tidalwell-sluice-mage-real-entry.raw.json',import.meta.url),'utf8');
const sig='4fba9d866fad0dde966bcdc52d15f8eb12f2da3b0adc99514d2693e9d2395324';
const lamp='tide_ferry_lamp',receipt='tideFerryHome',step=1/60;
const doors:Record<string,Record<string,number>>={
  steps:{sluice:449},sluice:{mirror:381,jetty:519},jetty:{mirror:381,chief:519},mirror:{chief:449},
};
const keys=['KeyQ','KeyE','KeyR','KeyF','KeyC','KeyV'];
function fresh(){
  expect(createHash('sha256').update(raw).digest('hex')).toBe(sig);
  const disk=new Map([[SAVE_KEY,raw]]);
  const store={getItem:(k:string)=>disk.get(k)??null,setItem:(k:string,v:string)=>{disk.set(k,v);}};
  const load=()=>Campaign.load(store)!;
  const c=load();
  expect([c.state.classId,c.state.difficulty,c.state.level,c.currentDungeon()?.id,c.state.run?.path])
    .toEqual(['mage','standard',9,'tidalwell',['steps','sluice']]);
  expect(c.missionStatus('q3')).toBe('active');
  return {c,load};
}
function fighter(c:Campaign){
  const room=c.currentRoom()!;
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  const cp=c.checkpoint();if(cp)sim.restore(cp);
  const p=sim.player,held=new Set<string>();let n=0,damage=0,interacted=false;
  const io=new InputController(new EventTarget() as Window,command=>{
    if(command==='interact')interacted=c.inspectObject(lamp,p);
  });
  const light=()=>{interacted=false;io.setKey('KeyG',true);io.setKey('KeyG',false);return interacted;};
  const e:CombatEvent[]=[];
  function sample(down:Set<string>,tap?:string){
    for(const k of held)if(!down.has(k)){io.setKey(k,false);held.delete(k);}
    for(const k of down)if(!held.has(k)){io.setKey(k,true);held.add(k);}
    if(tap){io.setKey(tap,true);io.setKey(tap,false);}
    sim.update(step,io.sample());n++;const delta=sim.drainEvents();e.push(...delta);
    const received=delta.filter(v=>v.type==='hit'&&v.targetId==='player').reduce((sum,v)=>sum+(v.amount||0),0);
    damage+=received;
    c.updateMetrics(step,sim.snapshot.combo,received);
    const before=c.state.level;
    for(const v of delta){
      if(v.type==='kill'&&v.targetId)c.recordKill(v.targetId,sim.enemies.find(x=>x.uid===v.targetId)?.definitionId);
      if(v.type==='player-death')c.finishRun('death');
    }
    if(c.state.level>before)sim.applyLoadout(c.getLoadout());
  }
  function fight(limit=6000){
    let lastHeal=-60,lastSpell=-60;
    for(let i=0;i<limit&&!p.dead&&sim.enemies.some(a=>!a.dead&&!a.statuses.temporary);i++){
      const a=sim.enemies.filter(a=>!a.dead).sort((a,b)=>Math.abs(a.x-p.x)+1.8*Math.abs(a.y-p.y)-Math.abs(b.x-p.x)-1.8*Math.abs(b.y-p.y))[0];
      const dx=a.x-p.x,dy=a.y-p.y,face=dx<0?-1:1;const pressed=new Set<string>();
      if(Math.abs(dx)>(room.key==='chief'?190:286)||Math.abs(dx)>6&&p.dir!==face)pressed.add(dx<0?'KeyA':'KeyD');
      if(Math.abs(dy)>12)pressed.add(dy<0?'KeyW':'KeyS');
      const aligned=Math.abs(dx)<405&&Math.abs(dy)<33&&p.dir===face;
      if(aligned)pressed.add('KeyJ');
      let tap:string|undefined;
      if(p.hp<p.maxHp*.53&&p.flasks&&i-lastHeal>60){tap='KeyH';lastHeal=i;}
      else if(aligned&&p.mana>=17&&i-lastSpell>15){
        const equipped=c.currentBook().equipped;
        const k=[2,0,1,5,4].find(j=>equipped[j]&&!(p.cooldowns[equipped[j]!]>.0001));
        if(k!==undefined){tap=keys[k];lastSpell=i;}
      }
      sample(pressed,tap);
    }
    return {seconds:n*step,damage,kills:e.filter(v=>v.type==='kill').map(v=>v.targetId),hp:p.hp};
  }
  function walk(x:number,y:number){
    for(let i=0;i<500&&Math.hypot(p.x-x,(p.y-y)*1.32)>17;i++){
      const want=new Set<string>();
      if(Math.abs(p.x-x)>8)want.add(p.x<x?'KeyD':'KeyA');
      if(Math.abs(p.y-y)>8)want.add(p.y<y?'KeyS':'KeyW');
      sample(want);
    }
    expect(Math.hypot(p.x-x,(p.y-y)*1.32)).toBeLessThanOrEqual(17);
    sample(new Set());
  }
  function go(to:string){
    expect(c.doorOpen(to)).toBe(true);
    walk(sim.width-103,doors[room.key][to]);
    expect(c.enterRoom(to,sim.checkpoint())).toBe(true);
  }
  function dispose(){io.dispose();sim.dispose();}
  return {p,sim,e,fight,walk,go,light,sample,dispose};
}
function arm(route:'direct'|'ferry'|'walk-back'|'boat-back'|'no-light'|'death'){
  const {c,load}=fresh(),pre=fighter(c);
  const baseline=pre.fight();expect(baseline.kills).toHaveLength(3);
  expect(c.inspectObject(lamp,pre.p)).toBe(false);
  expect(c.doorOpen('mirror')).toBe(true);expect(c.doorOpen('jetty')).toBe(true);
  pre.go(route==='direct'?'mirror':'jetty');pre.dispose();
  const fork=fighter(c),o=c.currentRoom()?.objects?.find(o=>o.id===lamp);
  if(route!=='direct'){
    expect(o?.prop).toBe('grace');
    expect(c.inspectObject(lamp,o)).toBe(false);
    expect(c.doorOpen('chief')).toBe(false);
  }
  const stats=fork.fight();let navSeconds=0;
  expect(stats.kills).toHaveLength(route==='direct'?3:1);
  expect(c.state.flags[receipt]).toBeUndefined();
  if(route==='direct'){fork.go('chief');fork.dispose();}
  else{
    expect(c.roomClear()).toBe(true);
    expect(c.doorOpen('mirror')).toBe(true);
    expect(c.doorOpen('chief')).toBe(false);
    fork.walk(fork.sim.width-103,519);
    expect(c.enterRoom('chief',fork.sim.checkpoint())).toBe(false); // being at the lower door doesn't board
    expect(fork.light()).toBe(false);
    expect(c.inspectObject(lamp)).toBe(false);
    expect(c.inspectObject(lamp,{x:NaN,y:501})).toBe(false);
    if(route!=='no-light'){
      const earned=structuredClone(c.state.run?.earned),inventory=structuredClone(c.state.inventory);
      fork.walk(o!.x,o!.y);
      expect(fork.light()).toBe(true);
      expect(fork.light()).toBe(false);
      expect(c.state.run?.earned).toEqual(earned);
      expect(c.state.inventory).toEqual(inventory);
      expect(c.state.flags[receipt]).toBeUndefined();
      c.saveCheckpoint(fork.sim.checkpoint());
      const cold=load();
      expect(cold.state.run?.events[lamp]).toBe(true);
      expect(cold.doorOpen('mirror')).toBe(true);
      expect(cold.doorOpen('chief')).toBe(true);
      expect(cold.state.flags[receipt]).toBeUndefined();
    }
    fork.go(route==='ferry'||route==='death'||route==='boat-back'?'chief':'mirror');
    navSeconds=fork.sim.snapshot.time-stats.seconds;fork.dispose();
    if(route==='boat-back'){
      const board=fighter(c);
      board.walk(90,445);
      expect(c.enterRoom('jetty',board.sim.checkpoint(),true)).toBe(true);
      board.dispose();
      const back=fighter(c);expect(back.sim.enemies).toHaveLength(0);back.go('mirror');back.dispose();
    }
    if(route==='walk-back'||route==='no-light'||route==='boat-back'){
      const mirror=fighter(c);expect(mirror.fight().kills).toHaveLength(3);mirror.go('chief');mirror.dispose();
    }
  }
  const boss=fighter(c);
  if(route==='death'){
    for(let i=0;i<10000&&!boss.p.dead;i++)boss.sample(new Set());
    expect(c.state.result?.reason).toBe('death');
  }else{
    const bossStats=boss.fight();
    expect(bossStats.kills).toContain('chief/chief');
    expect(c.state.result?.reason).toBe('victory');
  }
  boss.dispose();
  return {c,load,baseline,stats,navSeconds};
}

it('盐闸同一真档：三敌水镜与一精英灯舟都可首通；只有真搭船才留故事，不加奖励',()=>{
  const a=arm('direct'),b=arm('ferry'),ar=a.c.state.result!,br=b.c.state.result!;
  expect(a.baseline).toEqual(b.baseline);
  expect(a.c.state.run?.path).toEqual(['steps','sluice','mirror','chief']);
  expect(b.c.state.run?.path).toEqual(['steps','sluice','jetty','chief']);
  expect(a.stats.kills).toEqual(expect.arrayContaining(['mirror/mob0','mirror/mob1','mirror/mob2']));
  expect(b.stats.kills).toEqual(['jetty/mob0']);
  expect([ar.xp-br.xp,ar.runes-br.runes]).toEqual([12,12]);
  for(const result of [ar,br]){
    expect([result.first,result.visited,result.bonusXP,result.bonusRunes]).toEqual([true,4,380,247]);
    expect(result.drops).toMatchObject({ebb_mesh:1,tideseal:1});
  }
  for(const arm of [a,b]){
    const {c}=arm;expect(c.missionStatus('q3')).toBe('ready');
    expect(c.townUnlocked('frostwatch')).toBe(false);
    expect(c.returnTown()).toBe(true);expect(c.reportQuest('q3','pilot')).toBe(true);
    expect(c.reportQuest('q3','pilot')).toBe(false);expect(c.townUnlocked('frostwatch')).toBe(true);
    const restored=arm.load();expect(restored.state.clears.tidalwell).toBe(1);
    expect(restored.missionStatus('q3')).toBe('complete');
    expect(restored.townNews().includes('多留一只空灯舟')).toBe(arm===b);
    expect(restored.state.flags[receipt]).toBe(arm===b?true:undefined);
    expect(restored.expeditionBrief('tidalwell')?.detail).toContain('每趟远征都要重新点灯');
  }
});

it.each(['walk-back','boat-back','no-light'] as const)('点灯或拜访不能冒领搭船结果；原水镜门永远保留 (%s)',route=>{
  const {c,load}=arm(route);
  expect(c.state.run?.path).toEqual(['steps','sluice','jetty','mirror','chief']);
  expect(Boolean(c.state.run?.events[lamp])).toBe(route!=='no-light');
  expect(load().state.flags[receipt]).toBeUndefined();
  expect(c.questText('q3')).not.toContain('灯已经亮起');
});

it('实际败给潮后后重跑：旧灯标不带入，不送首通，不改任务；新的房内难度与战利品照旧',()=>{
  const {c,load}=arm('death');
  expect(c.state.run?.events[lamp]).toBe(true);
  expect(c.state.result?.first).toBe(false);
  expect(c.state.flags[receipt]).toBeUndefined();
  expect(c.state.inventory.tideseal).toBeUndefined();
  expect(c.missionStatus('q3')).toBe('active');
  const old=c.state.runCounter,failed=load();
  expect(failed.retryRun()).toBe(true);
  expect(failed.state.runCounter).toBe(old+1);
  expect(failed.state.run?.path).toEqual(['steps']);
  expect(failed.state.run?.events).toEqual({});
  expect(failed.state.run?.difficulty).toBe('standard');
  expect(failed.state.run?.earned).toEqual({xp:0,runes:0,sp:0,drops:{}});
  expect(failed.missionStatus('q3')).toBe('active');
  expect(failed.townUnlocked('frostwatch')).toBe(false);
});

it('已交委托可正常重跑灯舟，永久故事不代替该轮灯，首通、印和交付都不重复',()=>{
  const {c,load}=arm('ferry');
  expect(c.returnTown()).toBe(true);expect(c.reportQuest('q3','pilot')).toBe(true);
  const proof=c.state.inventory.tideseal,armor=c.state.inventory.ebb_mesh;
  expect([proof,armor]).toEqual([1,1]);
  const replay=load();expect(replay.enterDungeon('tidalwell')).toBe(true);
  expect(replay.state.run?.events).toEqual({});
  for(const next of ['sluice','jetty']){
    const sim=fighter(replay);
    expect(sim.fight().kills).toHaveLength(3);sim.go(next);sim.dispose();
  }
  const jetty=fighter(replay);
  expect(jetty.fight().kills).toEqual(['jetty/mob0']);
  expect(replay.state.flags[receipt]).toBe(true);
  expect(replay.doorOpen('chief')).toBe(false);
  const mark=replay.currentRoom()!.objects![0];jetty.walk(mark.x,mark.y);
  expect(jetty.light()).toBe(true);jetty.go('chief');jetty.dispose();
  const boss=fighter(replay);expect(boss.fight().kills).toContain('chief/chief');boss.dispose();
  expect(replay.state.result).toMatchObject({reason:'victory',first:false,bonusXP:114,bonusRunes:125});
  expect(replay.state.result?.drops.ebb_mesh).toBeUndefined();
  expect(replay.state.result?.drops.tideseal).toBeUndefined();
  expect([replay.state.inventory.tideseal,replay.state.inventory.ebb_mesh]).toEqual([proof,armor]);
  expect(replay.state.clears.tidalwell).toBe(2);
  expect(replay.state.trackedQuest).toBe('q4');
  expect(replay.returnTown()).toBe(true);
  expect(replay.reportQuest('q3','pilot')).toBe(false);
});
