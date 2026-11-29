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
type Note=readonly [from:number,to:number,seconds:number,volume:number,kind?:OscillatorType,delay?:number];
function run(name:keyof typeof receipts|'fresh',keys:readonly Edge[],settings=low,cap=258){
  let c:Campaign;
  if(name==='fresh'){
    c=Campaign.create('swordsman','standard',null);
    expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
    expect([c.state.level,c.state.run?.room,c.state.runCounter]).toEqual([1,'path',1]);
  }else{
    const [file,sha,room]=receipts[name],raw=readFileSync(new URL('./fixtures/'+file,import.meta.url));
    expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
    c=new Campaign(JSON.parse(raw.toString()),null);
    expect([c.state.classId,c.state.difficulty,c.state.run?.room]).toEqual(['swordsman','standard',room]);
  }
  const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},
    difficulty:c.state.difficulty,seed:c.state.runCounter+17});
  if(name!=='fresh')game.restore(c.checkpoint()!);
  const input=new InputController(new EventTarget() as Window), sound=new Soundscape({} as never);
  const mixer=sound as unknown as {ready():boolean;note(...x:Note):void;rustle(...x:Rustle):void};
  const ready=vi.spyOn(mixer,'ready').mockReturnValue(true),note=vi.spyOn(mixer,'note').mockImplementation(()=>{}),
    rustle=vi.spyOn(mixer,'rustle').mockImplementation(()=>{});
  const frames=new Map<number,{tone:number[];noise:Rustle[];body:Note[]}>(),events:Array<CombatEvent&{t:number}>=[];
  try{
    for(let t=0;t<=cap;t++){
      for(const [n,k,on]of keys)if(n===t)input.setKey(k,on);
      game.update(1/60,input.sample());
      const batch=game.drainEvents();events.push(...batch.map(e=>({...e,t})));
      note.mockClear();rustle.mockClear();sound.consume(batch,settings);
      if(note.mock.calls.length||rustle.mock.calls.length)frames.set(t,{tone:note.mock.calls.map(c=>c[0]),noise:rustle.mock.calls.slice(),body:note.mock.calls.slice()});
    }
    return {frames,events,ready:ready.mock.calls.length,ground:events.filter(e=>e.actorId==='player'&&/^ground_[1-6]$/.test(e.moveId??'')),
      at:(t:number)=>{const v=frames.get(t);return v?{tone:v.tone,noise:v.noise}:{tone:[],noise:[]};},
      bodyAt:(t:number)=>frames.get(t)?.body??[]};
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
    expect(hits.map(e=>s.at(e.t).noise.at(-1))).toEqual([
      [1805,715,.048,.184,1.45],[790,1660,.102,.165,1.1],[2190,875,.065,.19],
      [1045,2580,.076,.157,1.52],[1570,344,.136,.184,.67],[1200,206,.205,.255]
    ]);
    expect(hits.map(e=>s.bodyAt(e.t).at(-1))).toEqual([
      [187,91,.063,.101,'triangle'],[286,121,.046,.083,'triangle',.019],[705,312,.074,.092,'triangle'],
      [236,118,.071,.075,'triangle'],[93,47,.156,.110,'sine',.022],[117,38,.185,.126,'triangle']
    ]);
    expect(s.at(181)).toEqual({tone:[],noise:[[1060,1530,.044,.043]]});
    expect(s.at(187).tone).toContain(705);expect(s.at(187).tone).not.toContain(156);
    expect(s.at(222)).toEqual({tone:[],noise:[[575,1130,.120,.058]]});
    expect(s.at(232)).toEqual({tone:[],noise:[]});
    expect(s.at(233).tone).toEqual([223,87,117]);expect(s.at(233).tone).not.toContain(114);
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
    expect(miss6.ground.filter(e=>e.moveId==='ground_6').map(e=>[e.t,e.phase])).toEqual([[252,'start'],[263,'strike'],[284,'end']]);
    expect(miss6.at(262)).toEqual({tone:[],noise:[]});
    expect(miss6.at(263)).toEqual({tone:[],noise:[[2240,335,.168,.135]]});
    expect(miss6.at(284)).toEqual(s.at(258));
    expect(broken.ground.filter(e=>e.moveId==='ground_6').map(e=>[e.t,e.phase])).toEqual([[252,'start'],[260,'interrupted']]);
    expect(broken.events.find(e=>e.type==='hit'&&e.targetId==='player'&&e.t===260)).toMatchObject({moveId:'rootwarden-2',amount:26});
    expect(broken.at(252)).toEqual(miss6.at(252));
    expect([...broken.frames].filter(([t])=>t>=252).flatMap(([,v])=>v.noise.map(a=>a[0])).filter(n=>[2240,1025].includes(n))).toEqual([]);
  });
  it('新档首房探锋与回刃：空挥同一刃声，不动或空挥都不叠中刀声',()=>{
    const aim:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[21,'KeyW',false],[50,'KeyD',false]];
    const hit=run('fresh',[...aim,[34,'KeyJ',true],[53,'KeyJ',false]],low,60),
      air=run('fresh',[[34,'KeyJ',true],[54,'KeyJ',false]],low,75),
      idle=run('fresh',aim,low,60);
    expect(hit.events.filter(e=>e.t<34)).toEqual(idle.events.filter(e=>e.t<34));
    expect(idle.ground).toEqual([]);
    expect(air.ground.filter(e=>e.type==='hit')).toEqual([]);
    for(const [move,t,dmg,noise] of [['ground_1',39,23,1805],['ground_2',49,26,790]] as const){
      expect(hit.ground.find(e=>e.type==='hit'&&e.moveId===move))
        .toMatchObject({t,targetId:'path/mob0',amount:dmg,data:{impact:'tap'}});
      const on=hit.ground.find(e=>e.phase==='strike'&&e.moveId===move)!,off=air.ground.find(e=>e.phase==='strike'&&e.moveId===move)!;
      expect(hit.at(on.t)).toEqual(air.at(off.t));
      expect(hit.at(on.t).tone).toEqual([]);
      expect(hit.at(t).noise.map(v=>v[0])).toEqual([noise]);
      expect([air,idle].flatMap(a=>[...a.frames.values()].flatMap(v=>v.noise.map(p=>p[0])))).not.toContain(noise);
    }
  });
  it('回环真退步只擦一下地面；停手、接断誓都不响，也没有提早刷新进攻',()=>{
    const stop=run('herl',before6),finish=run('herl',chain),
      exit=run('herl',[...before6,[216,'KeyW',true],...tap(227)]);
    const prefix=(s:ReturnType<typeof run>)=>s.events.filter(e=>e.t<=215);
    expect(prefix(exit)).toEqual(prefix(stop));expect(prefix(exit)).toEqual(prefix(finish));
    expect(exit.ground.find(e=>e.moveId==='ground_5'&&e.type==='hit')).toMatchObject({t:215,amount:34});
    expect(exit.ground.filter(e=>e.t>215&&e.t<234).map(e=>[e.t,e.moveId,e.phase])).toEqual([[226,'ground_5','withdraw']]);
    expect(exit.at(226)).toEqual({tone:[],noise:[[845,296,.072,.080,1.23]]});
    expect(stop.ground.find(e=>e.moveId==='ground_5'&&e.phase==='end')?.t).toBe(233);
    expect(finish.ground.find(e=>e.moveId==='ground_6'&&e.type==='hit')?.t).toBe(233);
    for(const route of [stop,finish])expect([...route.frames.values()].flatMap(v=>v.noise.map(p=>p[0]))).not.toContain(845);
    expect(exit.ground.find(e=>e.t>226&&e.phase==='start')).toMatchObject({t:234,moveId:'ground_1'});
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
