import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-bell-chief-audio.raw.json',import.meta.url));
const id='bellsaint-rite',low={effects:false,reducedFlash:true,reducedShake:true,muted:false};
function setup(){
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect(createHash('sha256').update(raw).digest('hex')).toBe('f360ca59a2814e47d47428bb0dac08b4858f1e268f99b03233abe4944aaea893');
  expect([c.state.classId,c.state.difficulty,c.state.route,c.state.run?.dungeon,c.state.run?.room,c.state.clears.belltower||0]).toEqual(['mage','standard','dungeon','belltower','chief',0]);
  const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,difficulty:'standard',spawn:{x:176,y:445},seed:c.state.runCounter+17});
  game.restore(c.checkpoint()!);
  const input=new InputController(new EventTarget() as Window),sound=new Soundscape({} as never);
  const engine=sound as unknown as {ready():boolean;note(...args:number[]):void;rustle(...args:number[]):void};
  vi.spyOn(engine,'ready').mockReturnValue(true);
  const note=vi.spyOn(engine,'note').mockImplementation(()=>{}),rustle=vi.spyOn(engine,'rustle').mockImplementation(()=>{});
  return {game,input,sound,note,rustle,p:game.player,boss:game.enemies[0],dispose(){input.dispose();game.dispose();sound.destroy();}};
}
function trial(gap:number,muted=false){
  const {game,input,sound,note,rustle,p,boss,dispose}=setup();
  let origin:number|undefined,beats=0,held='',damage=0;
  const rows:{frame:number;time:number;state:string[];tones:number[];noise:number[];x:number;y:number;open:number}[]=[];
  try{
    for(let i=0;i<1200&&beats<2;i++){
      const target=origin===undefined?boss.x-85:origin-(beats?178:gap);
      const dx=target-p.x,key=Math.abs(dx)>3.5?(dx>0?'KeyD':'KeyA'):'';
      if(held!==key){if(held)input.setKey(held,false);if(key)input.setKey(key,true);held=key;}
      game.update(1/60,input.sample());
      const events=game.drainEvents(),bells=events.filter(e=>e.moveId===id);
      note.mockClear();rustle.mockClear();sound.consume(events,{...low,muted});
      if(!bells.length)continue;
      for(const e of bells){
        if(e.type==='action'&&e.phase==='windup')origin=e.x;
        if(e.type==='zone'&&e.phase==='pulse')beats++;
        if(e.type==='hit'&&e.targetId==='player')damage+=e.amount??0;
      }
      rows.push({frame:i,time:bells[0].time,state:bells.map(e=>[e.type,e.phase,e.kind].join('/')),tones:note.mock.calls.map(a=>a[0]),noise:rustle.mock.calls.map(a=>a[0]),x:p.x,y:p.y,open:boss.statuses.opening||0});
    }
    return {rows,damage,position:[boss.x,boss.y]};
  }finally{dispose();}
}
it('同档钟室：绳起、外低、内高；安全但没踩准的人听到同一个钟，没有可追击的扣舌声',()=>{
  const read=trial(80),gap=trial(137);
  if(process.env.BELL_DUMP)console.log(JSON.stringify({read,gap}));
  expect(read.damage).toBe(0);expect(gap.damage).toBe(0);
  expect(read.rows.map(r=>r.time)).toEqual(gap.rows.map(r=>r.time));
  const mark=read.rows.find(r=>r.state.includes('action/windup/ritual'))!;
  const strike=read.rows.find(r=>r.state.includes('action/strike/ritual'))!;
  const rings=read.rows.filter(r=>r.state.some(s=>s.startsWith('zone/pulse'))),near=gap.rows.filter(r=>r.state.some(s=>s.startsWith('zone/pulse')));
  expect(rings).toHaveLength(2);expect(near).toHaveLength(2);
  expect(mark.noise).toEqual([710]);expect(mark.tones).toEqual([]);
  expect(strike.tones).toEqual([]);expect(strike.noise).toEqual([]);
  expect(rings.map(r=>r.tones)).toEqual([[186,478],[421,1136,249]]);
  expect(near.map(r=>r.tones)).toEqual([[186,478],[421,1136]]);
  expect(rings[1].state).toContain('action/opening/ritual');expect(near[1].state).not.toContain('action/opening/ritual');
  expect(rings[1].open).toBeCloseTo(1.5);expect(near[1].open).toBe(0);
});
it('即使同一条真实路线得到了反击窗口，开着静音也不出声',()=>{
 const muted=trial(80,true);
 expect(muted.rows.at(-1)?.open).toBeCloseTo(1.5);
 expect(muted.rows.flatMap(r=>[...r.tones,...r.noise])).toEqual([]);
});
it('同一前摇中多按一次火珠提早打崩架势：未敲的钟绝不预播，敲过的外钟不因稍晚打崩而消失',()=>{
  function branch(extra:boolean){
    const {game,input,sound,note,rustle,p,boss,dispose}=setup();
    const tolls:number[]=[],beats:string[]=[],starts:number[]=[],snap:number[][]=[];
    let held='',breakAt=-1;
    try{
      for(let i=0;i<610;i++){
        // Exactly the same approach and basic string; Q at frame 390 is the only extra edge.
        const dx=boss.x-80-p.x,move=i<350&&Math.abs(dx)>4?(dx>0?'KeyD':'KeyA'):'';
        if(held!==move){if(held)input.setKey(held,false);if(move)input.setKey(move,true);held=move;}
        if(i===60||i===500)input.setKey('KeyJ',i===60);
        const spell=i===126?'KeyE':i===245?'KeyR':i===390&&extra?'KeyQ':null;
        if(spell){input.setKey(spell,true);input.setKey(spell,false);}
        game.update(1/60,input.sample());const events=game.drainEvents();
        note.mockClear();rustle.mockClear();sound.consume(events,low);
        const n=note.mock.calls.map(c=>c[0]);tolls.push(...n.filter(v=>[186,478,421,1136,249].includes(v)));
        const bell=events.filter(e=>e.moveId===id);
        if(bell.some(e=>e.type==='action'&&e.phase==='windup')){starts.push(i);snap.push([p.x,p.y,boss.hp,boss.poise]);expect(rustle.mock.calls.map(c=>c[0])).toContain(710);}
        beats.push(...bell.filter(e=>e.type==='zone'&&e.phase==='pulse').map(e=>e.kind!));
        if(starts.length&&breakAt<0&&events.some(e=>e.type==='hit'&&e.data?.impact==='break'&&e.targetId===boss.uid))breakAt=i;
      }
      return {starts,snap,tolls,beats,breakAt};
    }finally{dispose();}
  }
  const early=branch(true),late=branch(false);
  if(process.env.BELL_DUMP)console.log(JSON.stringify({early,late}));
  expect(early.starts).toEqual([389]);expect(early.starts).toEqual(late.starts);expect(early.snap).toEqual(late.snap);
  expect(early.breakAt).toBe(474);expect(late.breakAt).toBe(500);
  expect(early.beats).toEqual([]);expect(early.tolls).toEqual([]);
  expect(late.beats).toEqual(['ritual-ring']);expect(late.tolls).toEqual([186,478]);
});
