import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,VisualSettings,ZoneViewState} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/earned-mage-tidalwell-chief.raw.json',import.meta.url));
const move='tidalwidow-rite',low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const hazard=(e:CombatEvent)=>e.moveId===move&&e.type==='zone'&&e.phase==='pulse';
function mixer(){
  const s=new Soundscape({} as never),m=s as unknown as {ready():boolean;note(f:number,...rest:unknown[]):void;rustle(f:number,...rest:unknown[]):void};
  const ready=vi.spyOn(m,'ready').mockReturnValue(true),note=vi.spyOn(m,'note').mockImplementation(()=>{}),
    noise=vi.spyOn(m,'rustle').mockImplementation(()=>{});
  return {s,ready,read(events:readonly CombatEvent[],settings:VisualSettings){
    note.mockClear();noise.mockClear();s.consume(events,settings);
    return {note:note.mock.calls.map(a=>a[0]),noise:noise.mock.calls.map(a=>a[0])};
  }};
}
type Arm='return'|'corner'|'stay'|'cancel'|'full';
type Edge=readonly [number,string,boolean];
const tap=(t:number,k:string):Edge[]=>[[t,k,true],[t,k,false]];
// The aligned attack pair differs only by V at #510, well after the first splash.
const fight:Edge[]=[[0,'KeyD',true],[90,'KeyJ',true],[169,'KeyD',false],...tap(170,'KeyV'),[199,'KeyD',true],[200,'KeyD',false],
  ...tap(255,'KeyR'),[304,'KeyA',true],[322,'KeyA',false],...tap(340,'KeyQ'),...tap(425,'KeyE'),[472,'KeyD',true],
  [495,'KeyD',false],[511,'KeyD',true],[512,'KeyD',false]];
function replay(arm:Arm,settings=low){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('2440d0d3da4c37a1cdacb7195eaef6b223aac72ba3c33c7b1f041fe7b540da31');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.state.run?.dungeon,c.state.run?.room,c.state.clears.tidalwell??0]).toEqual(['mage','standard','tidalwell','chief',0]);
  const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},
    difficulty:c.state.difficulty,seed:c.state.runCounter+17});game.restore(c.checkpoint()!);
  const ctl=new InputController(new EventTarget() as Window),p=game.player,probe=mixer();
  const journal:Array<CombatEvent&{tick:number}>=[],sounds=new Map<number,{note:number[];noise:number[]}>();
  const fightArm=arm==='full'||arm==='cancel',tape=arm==='cancel'?[...fight,...tap(510,'KeyV')]:fight;
  let held=new Set<string>(),mark:ZoneViewState|undefined,first=0,circles=0;
  try{
    for(let tick=0;tick<620;tick++){
      if(fightArm){for(const [t,k,on]of tape)if(t===tick)ctl.setKey(k,on);}
      else if(mark){
        const tx=mark.x+(arm==='return'&&!first?145:arm==='corner'?103:0),ty=mark.y+(arm==='corner'?42:0),next=new Set<string>();
        if(Math.abs(p.x-tx)>3)next.add(p.x<tx?'KeyD':'KeyA');
        if(Math.abs(p.y-ty)>3)next.add(p.y<ty?'KeyS':'KeyW');
        for(const k of held)if(!next.has(k))ctl.setKey(k,false);for(const k of next)if(!held.has(k))ctl.setKey(k,true);held=next;
      }
      game.update(1/60,ctl.sample());mark??=game.snapshot.zones.find(z=>z.tideCue==='eye');
      const events=game.drainEvents();journal.push(...events.map(e=>({...e,tick})));
      const a=probe.read(events,settings);if(a.note.length||a.noise.length)sounds.set(tick,a);
      for(const e of events)if(hazard(e)&&e.kind==='ritual-circle'){first||=e.time;circles++;}
      if(!fightArm&&circles===2||fightArm&&tick===577)break;
    }
  }finally{ctl.dispose();game.dispose();probe.s.destroy();}
  const pulses=journal.filter(hazard),hits=journal.filter(e=>e.type==='hit'&&e.moveId===move&&e.targetId==='player');
  return {journal,sounds,pulses,hits,ready:probe.ready.mock.calls.length,at:(t:number)=>sounds.get(t)??{note:[],noise:[]}};
}

describe('倒月潮井 · 首印、潮眼和末浪不共用一记风切',()=>{
  it('真首访：首印只响短溅，末浪才深落；无害青眼自己不响，不能抢掉同拍真实末浪',()=>{
    const read=replay('return'),corner=replay('corner'),stay=replay('stay');
    expect(read.hits).toEqual([]);expect(corner.hits.map(e=>[e.amount,e.time])).toEqual([[37,corner.pulses[2].time]]);
    expect(stay.hits.map(e=>[e.amount,e.time])).toEqual([[28,stay.pulses[0].time]]);
    for(const arm of [read,corner,stay]){
      const start=arm.journal.find(e=>e.moveId===move&&e.phase==='windup')!,strike=arm.journal.find(e=>e.moveId===move&&e.phase==='strike')!;
      expect(start.time).toBeLessThan(strike.time);expect(strike.time).toBeLessThan(arm.pulses[0].time);
      expect(arm.at(start.tick).noise).toEqual([490]);expect(arm.at(strike.tick)).toEqual({note:[],noise:[]});
      expect(arm.pulses.map(e=>[e.kind,e.radius])).toEqual([['ritual-circle',95],['ritual-safe',114],['ritual-circle',1420]]);
      expect(arm.pulses[1].tick).toBe(arm.pulses[2].tick);
      expect(arm.at(arm.pulses[0].tick).note).toContain(343);expect(arm.at(arm.pulses[2].tick).note).toContain(83);
      const audio=mixer();
      const pair=arm.pulses.slice(1);
      try{
        expect(audio.read([pair[0]],low)).toEqual({note:[],noise:[]});
        expect(audio.read(pair,low)).toEqual({note:[83],noise:[970]});
      }finally{audio.s.destroy();}
      const reverse=mixer();try{expect(reverse.read(pair.slice().reverse(),low)).toEqual({note:[83],noise:[970]});}finally{reverse.s.destroy();}
    }
  });
  it('相同的首印已经响，V 雷枪后真转相取消末浪和潮眼，无预播；静音保持、友效关闭照响',()=>{
    const full=replay('full'),cut=replay('cancel'),enabled=replay('full',{...low,effects:true}),muted=replay('full',{...low,muted:true});
    expect(full.journal.filter(e=>e.tick<510)).toEqual(cut.journal.filter(e=>e.tick<510));
    expect(cut.pulses.map(e=>[e.tick,e.kind])).toEqual([[467,'ritual-circle']]);expect(cut.at(467)).toEqual(full.at(467));
    expect(cut.journal.find(e=>e.type==='phase')).toMatchObject({tick:543,phase:'2',actorId:'chief/chief'});
    expect(full.pulses.map(e=>[e.tick,e.kind])).toEqual([[467,'ritual-circle'],[561,'ritual-safe'],[561,'ritual-circle']]);
    expect(full.at(561).note.filter(n=>n===83)).toEqual([83]);expect([...cut.sounds.values()].flatMap(n=>n.note).filter(n=>n===83)).toEqual([]);
    expect(full.sounds).toEqual(enabled.sounds);expect(muted.journal).toEqual(full.journal);
    expect(muted.sounds.size).toBe(0);expect(muted.ready).toBe(0);
  });
});
