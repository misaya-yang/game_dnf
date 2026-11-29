import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-sword-bell-choir-standard.raw.json',import.meta.url)),
 board='bellpilgrim-1',guard='choir/mob2',moth='choir/mob0';
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
type Edge=readonly [number,string,0|1];
const approach:Edge[]=[[0,'KeyD',1],[0,'KeyS',1],[25,'KeyS',0],[106,'KeyW',1],[110,'KeyW',0]];
const branches={walk:[],stop:[[155,'KeyD',0]],cut:[[136,'KeyJ',1],[156,'KeyD',0],[163,'KeyD',1],[163,'KeyW',1],[183,'KeyD',0]]} satisfies Record<string,Edge[]>;
function trial(arm:keyof typeof branches,settings=low){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('062761b8744f8fc99e0e84a586f7841f37df8f1fa536f5bd10f558377732b8d8');
  // Reuse the real earned first-visit checkpoint, not a custom enemy or position.
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.dungeon,c.state.run?.path]).toEqual([
    'swordsman',5,'standard','belltower',['market','script','choir']]);
  const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},
    difficulty:c.state.difficulty,seed:c.state.runCounter+17});game.restore(c.checkpoint()!);
  const input=new InputController(new EventTarget() as Window),sound=new Soundscape({} as never);
  const mixer=sound as unknown as {ready():boolean;note(...a:unknown[]):void;rustle(...a:unknown[]):void};
  const ready=vi.spyOn(mixer,'ready').mockReturnValue(true);
  const tone=vi.spyOn(mixer,'note').mockImplementation(()=>{}),wood=vi.spyOn(mixer,'rustle').mockImplementation(()=>{});
  const held=[...approach,...branches[arm]],journal:Array<CombatEvent&{tick:number}>=[];
  const cues=new Map<number,{tone:unknown[];wood:unknown[]}>();
  let locked:unknown;
  try{
    for(let tick=0;tick<=242;tick++){
      for(const [at,key,on]of held)if(at===tick)input.setKey(key,!!on);
      game.update(1/60,input.sample());
      const events=game.drainEvents();journal.push(...events.map(e=>({...e,tick})));
      if(events.some(e=>e.actorId===guard&&e.moveId===board&&e.phase==='windup')){
        const at=game.snapshot;
        locked={tells:at.zones.filter(z=>z.kind==='tell-charge').map(z=>[z.owner,z.dir,z.active]),
          x:[at.enemies.find(e=>e.uid===moth)!.x,at.player.x,at.enemies.find(e=>e.uid===guard)!.x]};
      }
      tone.mockClear();wood.mockClear();sound.consume(events,settings);
      if(tone.mock.calls.length||wood.mock.calls.length)cues.set(tick,{tone:tone.mock.calls.map(a=>a[0]),wood:wood.mock.calls.map(a=>a[0])});
    }
  }finally{input.dispose();sound.destroy();game.dispose();}
  const actions=journal.filter(e=>e.type==='action'&&e.actorId===guard&&e.moveId===board),
    incoming=journal.filter(e=>e.type==='hit'&&e.targetId==='player'&&e.moveId===board);
  const boardCues=[...cues].flatMap(([t,c])=>c.tone.filter(p=>[313,126,267].includes(Number(p))).map(p=>[t,p]));
  return {journal,actions,incoming,cues,locked,boardCues,attemptedAudio:ready.mock.calls.length};
}

describe('二章无字唱席 · 告解板冲锋能从反向蛾扑里听出来',()=>{
  it('同一次锁线：木带拉紧，真冲时板拖地，走开才有收板；站在原线上挨18就没有收板窗口',()=>{
    const walk=trial('walk'),stop=trial('stop');
    expect(walk.locked).toEqual(stop.locked);expect(walk.actions.slice(0,2)).toEqual(stop.actions.slice(0,2));
    expect(walk.locked).toMatchObject({tells:[[moth,1,false],[guard,-1,false]]});
    const {x}=walk.locked as {x:number[]};expect(x[0]).toBeLessThan(x[1]);expect(x[1]).toBeLessThan(x[2]);
    expect(walk.journal.find(e=>e.actorId===moth&&e.moveId==='moth-0'&&e.phase==='strike')).toMatchObject({tick:138,dir:1});
    expect(walk.actions.map(e=>[e.tick,e.phase])).toEqual([[133,'windup'],[197,'strike'],[233,'opening']]);
    expect(walk.boardCues).toEqual([[133,313],[197,126],[233,267]]);
    expect(walk.cues.get(133)).toEqual({tone:[313],wood:[795]});
    expect(walk.cues.get(138)).toEqual({tone:[790],wood:[3400,4300]});
    expect(walk.cues.get(197)).toEqual({tone:[126],wood:[1510]});
    expect(walk.incoming).toEqual([]);expect(walk.actions.at(-1)?.duration).toBe(1.05);
    expect(stop.incoming.map(e=>[e.tick,e.amount])).toEqual([[197,18]]);
    expect(stop.actions.map(e=>e.phase)).toEqual(['windup','strike']);
    expect(stop.boardCues).toEqual([[133,313],[197,126]]);
  });
  it('同一锁线被真倒炉拦在前摇，只有准备声；关闭友效不影响它，静音则两种路线都保持沉默',()=>{
    const cut=trial('cut'),walk=trial('walk'),full=trial('walk',{...low,effects:true});
    expect(cut.actions[0]).toEqual(walk.actions[0]);
    expect(cut.journal.find(e=>e.type==='action'&&e.kind==='fallen-censer'&&e.phase==='shield-open'))
      .toMatchObject({tick:169,actorId:'choir/mob1',targetId:guard,duration:.52});
    expect(cut.actions.map(e=>e.phase)).toEqual(['windup']);expect(cut.incoming).toEqual([]);
    expect(cut.boardCues).toEqual([[133,313]]);
    expect(full.cues).toEqual(walk.cues);
    for(const [arm,unmuted]of [['walk',walk],['cut',cut]]as const){
      const muted=trial(arm,{...low,muted:true});
      expect(muted.journal).toEqual(unmuted.journal);
      expect(muted.cues.size).toBe(0);expect(muted.attemptedAudio).toBe(0);
    }
  });
});
