import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foeModel,monsterId,nativeFoe} from '../../src/game/animation/foeRig';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const moves=['ashbone-0','thornhound-0'];
type Arm='wait'|'cut-cleaver'|'cut-pounce';
function run(classId:'swordsman'|'mage',arm:Arm='wait',settings=low){
  const c=Campaign.create(classId,'standard',null);
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
  expect([c.state.level,c.state.run?.room,c.state.runCounter]).toEqual([1,'path',1]);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  const input=new InputController(new EventTarget() as Window),sound=new Soundscape({} as never);
  const audio=sound as unknown as {ready():boolean;note(f:number,...args:unknown[]):void;rustle(f:number,...args:unknown[]):void};
  const ready=vi.spyOn(audio,'ready').mockReturnValue(true),note=vi.spyOn(audio,'note').mockImplementation(()=>{}),
    rustle=vi.spyOn(audio,'rustle').mockImplementation(()=>{});
  const journal:Array<CombatEvent&{tick:number}>=[],samples=new Map<number,{tone:number[];noise:number[]}>();
  const poses:Array<{tick:number;id:string;phase:string;frame:number;clip:string;dy:number}>=[];
  try{
    for(let tick=0;tick<=334;tick++){
      const press=arm==='cut-cleaver'&&tick===155?'KeyE':arm==='cut-pounce'&&tick===252?'KeyR':null;
      if(press){input.setKey(press,true);input.setKey(press,false);}
      sim.update(1/60,input.sample());const batch=sim.drainEvents();journal.push(...batch.map(e=>({...e,tick})));
      for(const e of batch){
        if(e.type!=='action'||!moves.includes(e.moveId??'')||e.phase!=='windup'&&e.phase!=='strike')continue;
        const a=sim.enemies.find(a=>a.uid===e.actorId)!;if(!a.action)continue;
        const clip=foeClip(a,nativeFoe(a)??monsterId(a)),m=foeModel(a,clip,0);
        poses.push({tick,id:a.uid,phase:a.action.phase,frame:m.frame,clip,dy:m.tip[1]-m.hand[1]});
      }
      note.mockClear();rustle.mockClear();sound.consume(batch,settings);
      if(note.mock.calls.length||rustle.mock.calls.length)samples.set(tick,{tone:note.mock.calls.map(a=>a[0]),noise:rustle.mock.calls.map(a=>a[0])});
    }
  }finally{input.dispose();sim.dispose();sound.destroy();}
  return {journal,poses,samples,ready:ready.mock.calls.length,
    at:(tick:number)=>samples.get(tick)??{tone:[],noise:[]},
    beats:journal.filter(e=>e.type==='action'&&moves.includes(e.moveId??'')&&(e.phase==='windup'||e.phase==='strike')).map(e=>[e.tick,e.moveId,e.phase]),
    damage:journal.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount]),
    tells:[...samples].flatMap(([tick,a])=>a.noise.filter(n=>[2120,2920,655,1285].includes(n)).map(n=>[tick,n]))
  };
}
describe('首房两个敌人的动作不用听成同一声地面警告',()=>{
  it('已有攻击动画的真实起势与击发各响自己的材质；受击还是原时刻和原声',()=>{
    const a=run('swordsman');
    expect(a.beats).toEqual([[146,'ashbone-0','windup'],[202,'ashbone-0','strike'],[246,'thornhound-0','windup'],[306,'thornhound-0','strike']]);
    expect(a.poses.map(p=>[p.tick,p.frame,p.clip,p.phase])).toEqual([
      [146,0,'attack','startup'],[202,1,'attack','active'],[246,0,'attack','startup'],[306,1,'attack','active']]);
    expect(a.poses[0].dy).toBeLessThan(-80);expect(a.poses[1].dy).toBeGreaterThan(20);
    expect(a.at(146)).toEqual({tone:[],noise:[2120]});
    expect(a.at(246)).toEqual({tone:[],noise:[655]});
    expect(a.tells).toEqual([[146,2120],[202,2920],[246,655],[306,1285]]);
    expect(a.journal.filter(e=>e.type==='zone'&&e.phase==='pulse'&&moves.includes(e.moveId??'')).map(e=>[e.tick,e.kind]))
      .toEqual([[202,'tell-melee'],[306,'tell-charge']]);
    expect(a.at(202).tone).toContain(156);expect(a.at(202).noise).not.toContain(4300);
    expect(a.at(306)).toEqual({tone:[],noise:[1285]});
    expect(a.damage).toEqual([[202,'ashbone-0',14],[326,'thornhound-0',18]]);
    expect(a.at(326).tone).toContain(156);
  });
  it('新档实际挑月截停柴刀和叩星截停扑击：起势仍真，未出刃/扑不响；友效关开相同，静音不调度',()=>{
    const plain=run('swordsman'),cleaver=run('swordsman','cut-cleaver'),mage=run('mage'),dog=run('mage','cut-pounce');
    expect(cleaver.journal.filter(e=>e.tick<155)).toEqual(plain.journal.filter(e=>e.tick<155));
    expect(dog.journal.filter(e=>e.tick<252)).toEqual(mage.journal.filter(e=>e.tick<252));
    expect(cleaver.journal.find(e=>e.type==='hit'&&e.targetId==='path/mob0')).toMatchObject({tick:162,moveId:'sky_break',amount:40});
    expect(dog.journal.find(e=>e.type==='hit'&&e.targetId==='path/mob1')).toMatchObject({tick:271,moveId:'spark_chain',amount:11});
    expect(cleaver.beats.filter(r=>r[1]==='ashbone-0')).toEqual([[146,'ashbone-0','windup']]);
    expect(dog.beats.filter(r=>r[1]==='thornhound-0')).toEqual([[246,'thornhound-0','windup']]);
    expect(cleaver.tells.filter(r=>r[1]===2120||r[1]===2920)).toEqual([[146,2120]]);
    expect(dog.tells.filter(r=>r[1]===655||r[1]===1285)).toEqual([[246,655]]);
    expect(run('swordsman','wait',{...low,effects:true}).samples).toEqual(plain.samples);
    const muted=run('swordsman','wait',{...low,muted:true});
    expect(muted.journal).toEqual(plain.journal);expect(muted.poses).toEqual(plain.poses);
    expect(muted.samples.size).toBe(0);expect(muted.ready).toBe(0);
  });
});
