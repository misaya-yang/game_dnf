import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const receipts={
  herl:['first-herl-neutral-confirm.raw.json','74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2','chief'],
  shield:['first-rootcourt-hollow-entry.raw.json','ae363990d50b9b8ba624735fbac6299deb33ddd3aa01f4f6451121f7d357dc5d','hollow']
} as const;
const low:VisualSettings={effects:false,muted:false,reducedFlash:true,reducedShake:true};
type Edge=readonly [number,string,boolean];
const tap=(t:number,k='KeyJ'):Edge[]=>[[t,k,true],[t,k,false]];
const approach:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[9,'KeyW',false],[15,'KeyW',true],[16,'KeyW',false],[161,'KeyD',false]];
const press=[161,165,176,188,203,216];
const before6=[...approach,...press.slice(0,5).flatMap(n=>tap(n))];
const chain=[...before6,...tap(216)];
const scratch3=[...approach,...tap(161),...tap(165),...tap(176,'KeyA'),...tap(177)];
const lateSix=(hold:number):Edge[]=>[...before6,[216,'KeyA',true],[216+hold,'KeyA',false],...tap(252)];
type Rustle=readonly [from:number,to:number,seconds:number,volume:number,quality?:number];
function run(name:keyof typeof receipts,keys:readonly Edge[],settings=low,cap=258){
  const [file,sha,room]=receipts[name],raw=readFileSync(new URL('./fixtures/'+file,import.meta.url));
  expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.state.run?.room]).toEqual(['swordsman','standard',room]);
  const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},
    difficulty:c.state.difficulty,seed:c.state.runCounter+17});game.restore(c.checkpoint()!);
  const input=new InputController(new EventTarget() as Window), sound=new Soundscape({} as never);
  const mixer=sound as unknown as {ready():boolean;note(...x:[number,number,number,number,string?,number?]):void;rustle(...x:Rustle):void};
  const ready=vi.spyOn(mixer,'ready').mockReturnValue(true),note=vi.spyOn(mixer,'note').mockImplementation(()=>{}),
    rustle=vi.spyOn(mixer,'rustle').mockImplementation(()=>{});
  const frames=new Map<number,{tone:number[];noise:Rustle[]}>(),events:Array<CombatEvent&{t:number}>=[];
  try{
    for(let t=0;t<=cap;t++){
      for(const [n,k,on]of keys)if(n===t)input.setKey(k,on);
      game.update(1/60,input.sample());
      const batch=game.drainEvents();events.push(...batch.map(e=>({...e,t})));
      note.mockClear();rustle.mockClear();sound.consume(batch,settings);
      if(note.mock.calls.length||rustle.mock.calls.length)frames.set(t,{tone:note.mock.calls.map(c=>c[0]),noise:rustle.mock.calls.slice()});
    }
    return {frames,events,ready:ready.mock.calls.length,ground:events.filter(e=>e.actorId==='player'&&/^ground_[1-6]$/.test(e.moveId??'')),
      at:(t:number)=>frames.get(t)??{tone:[],noise:[]}};
  }finally{sound.destroy();input.dispose();game.dispose();}
}

describe('巡烬剑士六段普通攻击：先听到实际钢刃，碰到才有命中声',()=>{
  it('赫尔首访室真输入打满：六段声型不靠加音量，贯步和断誓各有不同的接触与时序',()=>{
    const s=run('herl',chain),hits=s.ground.filter(e=>e.type==='hit'),strikes=s.ground.filter(e=>e.phase==='strike');
    expect(hits.map(e=>[e.moveId,e.amount])).toEqual([30,30,34,31,34,44].map((v,i)=>['ground_'+(i+1),v]));
    expect(hits.map(e=>e.targetId)).toEqual(Array(6).fill('chief/chief'));
    expect(s.events.filter(e=>e.type==='hit'&&e.targetId==='player')).toEqual([]);
    const strokes=strikes.map(e=>s.at(e.t).noise[0]);
    expect(strokes.map(([a,b])=>[a,b])).toEqual([[2940,1400],[1920,2860],[3120,5460],[1640,3900],[3880,730],[2240,335]]);
    expect(strokes[2][2]).toBeLessThan(strokes[1][2]);expect(strokes[4][3]).toBeLessThan(strokes[0][3]);
    expect(s.at(181)).toEqual({tone:[],noise:[[1060,1530,.044,.043]]});
    expect(s.at(187).tone).toContain(705);expect(s.at(187).tone).not.toContain(156);
    expect(s.at(222)).toEqual({tone:[],noise:[[575,1130,.120,.058]]});
    expect(s.at(232).tone).toEqual([223,87,117]);expect(s.at(232).tone).not.toContain(114);
    expect(s.ground.find(e=>e.moveId==='ground_6'&&e.phase==='end')?.t).toBe(258);
    expect(s.at(258)).toEqual({tone:[],noise:[[1025,500,.060,.044]]});
  });
  it('同档真反向空刺、真空断誓和赫尔在前摇撞断：不偷播伤害、收刀或攻击',()=>{
    const s=run('herl',chain),miss3=run('herl',scratch3),miss6=run('herl',lateSix(34),low,284),
      broken=run('herl',lateSix(12),low,284);
    expect(miss3.events.filter(e=>e.t<=175)).toEqual(s.events.filter(e=>e.t<=175));
    expect(miss3.ground.filter(e=>e.moveId==='ground_3').map(e=>[e.t,e.phase,e.dir])).toEqual([[181,'start',-1],[187,'strike',-1],[203,'end',undefined]]);
    expect(miss3.at(181)).toEqual(s.at(181));expect(miss3.at(187)).toEqual({tone:[],noise:[[3120,5460,.048,.108,1.8]]});
    expect(miss6.events.filter(e=>e.t<=215)).toEqual(broken.events.filter(e=>e.t<=215));
    expect(miss6.ground.filter(e=>e.moveId==='ground_6').map(e=>[e.t,e.phase])).toEqual([[252,'start'],[262,'strike'],[284,'end']]);
    expect(miss6.at(262)).toEqual({tone:[],noise:[[2240,335,.168,.135]]});
    expect(miss6.at(284)).toEqual(s.at(258));
    expect(broken.ground.filter(e=>e.moveId==='ground_6').map(e=>[e.t,e.phase])).toEqual([[252,'start'],[260,'interrupted']]);
    expect(broken.events.find(e=>e.type==='hit'&&e.targetId==='player'&&e.t===260)).toMatchObject({moveId:'rootwarden-2',amount:26});
    expect(broken.at(252)).toEqual(miss6.at(252));
    expect([...broken.frames].filter(([t])=>t>=252).flatMap(([,v])=>v.noise.map(a=>a[0])).filter(n=>[2240,1025].includes(n))).toEqual([]);
  });
  it('首访树洞盾声与破势优先；开关友效不换声音，静音没有调度',()=>{
    const prep:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[11,'KeyW',false],
      ...[16,21,27,32,37,43,48,54,59,65,70,76].flatMap((t):Edge[]=>[[t,'KeyW',true],[t+1,'KeyW',false]]),
      [81,'KeyD',false],[81,'KeyW',true],[82,'KeyW',false]];
    const shield=run('shield',[...prep,...[82,86,97,109,124,138].flatMap(n=>tap(n))],low,159);
    const guarded=shield.ground.find(e=>e.moveId==='ground_3'&&e.type==='hit')!,crack=shield.ground.find(e=>e.moveId==='ground_6'&&e.type==='hit')!;
    expect(guarded.data).toMatchObject({blocked:true,impact:'guard'});expect(shield.at(guarded.t).tone).toContain(1390);
    expect(shield.at(guarded.t).tone).not.toContain(705);
    expect(crack).toMatchObject({t:154,amount:15,data:{impact:'break'}});expect(shield.at(crack.t).tone).toContain(142);
    expect(shield.at(crack.t).tone).not.toContain(117);
    const quiet=run('herl',chain),full=run('herl',chain,{...low,effects:true}),silent=run('herl',chain,{...low,muted:true});
    expect(full.frames).toEqual(quiet.frames);expect(silent.events).toEqual(quiet.events);
    expect(silent.frames.size).toBe(0);expect(silent.ready).toBe(0);
  });
});
