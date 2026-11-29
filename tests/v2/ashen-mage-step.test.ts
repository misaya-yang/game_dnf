import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {frostStepLanding,mageClip,samplePaintedMage} from '../../src/game/animation/mageRig';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,EnemySpawn} from '../../src/shared/types';

const dt=1/60;
function keyboard(sim:CombatSystem){
  const input=new InputController(new EventTarget() as Window);
  return {set:(code:string,down:boolean)=>input.setKey(code,down),tap(...codes:string[]){
    for(const c of codes)input.setKey(c,true);
    for(const c of codes.slice().reverse())input.setKey(c,false);
  },step(){sim.update(dt,input.sample());return sim.drainEvents();},dispose(){sim.dispose();input.dispose();}};
}
const practice=(id:string,x:number,y:number):EnemySpawn=>({id,x,y,pack:0,
  definition:{...content.enemies.ashbone,speed:0,moves:[],block:0,hp:650,poise:999}});
const pSkill=content.skills.rime_step;

describe('折镜步 F：动作与定向换道是同一步',()=>{
  it('W+F 短按锁在纵深，之后按 A 不会改写位移；伤害只在降落，不沿路扫过或从起点造成',()=>{
    const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1420,difficulty:'standard',seed:23,
      enemies:[practice('landing',480,346),practice('path',400,419),practice('departure',455,490)],spawn:{x:400,y:490}});
    const k=keyboard(sim),log:CombatEvent[]=[],draws:Array<{phase:string;sheet:string;frame:number}>=[];
    let landing:ReturnType<typeof frostStepLanding>;
    try{
      k.tap('KeyW','KeyF');
      for(let i=0;i<30;i++){
        if(i===2)k.tap('KeyA'); // Movement before release must not override the chord.
        const events=k.step();log.push(...events);const p=sim.player;
        if(p.action?.id==='rime_step'){
          landing=frostStepLanding(events,p.uid)??landing;
          const pose=samplePaintedMage(p,mageClip(p),0,landing);
          draws.push({phase:p.action.phase,sheet:pose.sheet.id,frame:pose.index});
          if(events.some(e=>e.moveId==='rime_step'&&e.phase==='blink'))expect(p.invulnerable).toBeCloseTo(pSkill.invulnerable!,8);
        }
      }
      const flight=log.find(e=>e.moveId==='rime_step'&&e.phase==='blink')!;
      expect(flight).toMatchObject({kind:'frost-step',element:'frost',radius:pSkill.radius,duration:.26,data:{targetZ:0}});
      expect(flight.targetX).toBe(flight.x);
      expect(flight.targetY!-flight.y!).toBeCloseTo(-pSkill.distance!*.72,7);
      expect(log.filter(e=>e.moveId==='rime_step'&&e.type==='hit').map(e=>e.targetId)).toEqual(['landing']);
      expect(draws).toEqual(expect.arrayContaining([{phase:'startup',sheet:'charge',frame:0},{phase:'startup',sheet:'charge',frame:1},
        {phase:'active',sheet:'land',frame:1},{phase:'recovery',sheet:'field',frame:2},{phase:'recovery',sheet:'land',frame:3}]));
      expect(sim.player.mana).toBeCloseTo(sim.player.maxMana-pSkill.mana!,4);
      expect(sim.player.cooldowns.rime_step).toBeGreaterThan(5.4);
    }finally{k.dispose();}
  });
  it('墙边端点按实际夹值；K 无蓝耗也不假冒霜迹或冰冻命中',()=>{
    const run=(key:string)=>{
      const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1420,difficulty:'standard',seed:23,
        enemies:[practice('still',510,438)],spawn:{x:410,y:362}});
      const input=keyboard(sim),log:CombatEvent[]=[];let landing:ReturnType<typeof frostStepLanding>;let active:{clip:string;sheet:string;z:number}|undefined;
      try{
        input.tap('KeyW',key);
        for(let i=0;i<16;i++){
          const events=input.step();log.push(...events);
          landing=frostStepLanding(events,'player')??landing;
          const a=sim.player;
          if(a.action?.phase==='active'&&['rime_step','mage_blink'].includes(a.action.id)){
            const clip=mageClip(a);active={clip,sheet:samplePaintedMage(a,clip,0,landing).sheet.id,z:a.z};
          }
        }
        return {flight:log.find(e=>e.phase==='blink'),active,mana:sim.player.mana,maximum:sim.player.maxMana};
      }finally{input.dispose();}
    };
    const f=run('KeyF'),k=run('KeyK');
    expect(f.flight).toMatchObject({targetY:332,kind:'frost-step'});
    expect(k.flight).toMatchObject({targetY:332,moveId:'mage_blink'});
    expect(k.flight?.kind).not.toBe('frost-step');
    expect(f.active).toMatchObject({clip:'frost-step',sheet:'field'});expect(k.active).toMatchObject({clip:'dodge',sheet:'dodge'});
    expect(f.mana).toBeCloseTo(f.maximum-pSkill.mana!,4);expect(k.mana).toBe(k.maximum);
  });
  it('空中折镜按真实离地高度画，不能假装踩到冰地面或把玩家拉回地面',()=>{
    const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1420,difficulty:'standard',seed:23,
      enemies:[practice('far',950,490)],spawn:{x:530,y:445}});
    const input=keyboard(sim);
    try{
      input.tap('Space');for(let i=0;i<11;i++)input.step();
      input.tap('KeyD','KeyF');let frame:CombatEvent|undefined;
      for(let i=0;i<8&&!frame;i++)frame=input.step().find(e=>e.moveId==='rime_step'&&e.phase==='blink');
      expect(frame).toBeDefined();
      expect(frame!.z).toBeGreaterThan(50);
      expect(frame!.data?.targetZ).toBe(frame!.z);
      expect(frame!.targetX!-frame!.x!).toBeCloseTo(pSkill.distance!,7);
      const p=sim.player,pose=samplePaintedMage(p,mageClip(p),0);
      expect(pose).toMatchObject({sheet:{id:'jump'},index:1,physicalZ:true});
      expect(p.z).toBeCloseTo(frame!.z!,8);
    }finally{input.dispose();}
  });
});

describe('折镜步只帮助按节拍走出内圈，不凭无敌领钟圣破绽',()=>{
  const audition=(key:'KeyF'|'KeyK',phase:1|2)=>{
    const original=content.bosses.bellsaint,rite=original.moves.find(m=>m.mechanic==='bells')!;
    // Only the irrelevant setup is a fixture. The ritual is the real catalog
    // move, selected by the real director with unmodified clocks/geometry.
    const filler={id:'frost-step-fixture-feint',kind:'beam' as const,name:'试探',damage:1,windup:.20,
      range:1900,depth:1,active:.10,recovery:.20,cooldown:.27};
    const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1420,seed:12,difficulty:'standard',
      enemies:[{id:'bell',definition:{...original,speed:0,moves:[filler,rite]},x:650,y:445,pack:0}],spawn:{x:660,y:397}});
    const checkpoint=sim.checkpoint();checkpoint.enemies[0].phase=phase;sim.restore(checkpoint);
    const input=keyboard(sim),log:CombatEvent[]=[],notes:Array<{kind?:string;y:number}>=[];
    let cast=false,retreating=false,returned=false,countered=false;
    try{
      for(let frame=0;frame<880;frame++){
        const inner=sim.snapshot.zones.find(z=>z.owner==='bell'&&z.kind==='ritual-circle');
        if(notes.length===1&&!cast&&inner&&inner.delay<=.12&&inner.delay>.05){cast=true;input.tap('KeyS',key);}
        if(notes.length>=2&&!returned){
          if(!retreating){retreating=true;input.set('KeyW',true);}
          if(sim.player.y<=448){input.set('KeyW',false);returned=true;}
        }
        if(returned&&!countered&&log.some(e=>e.moveId===rite.id&&e.phase==='opening')){
          input.tap('KeyA','KeyJ');countered=true;
        }
        const events=input.step();log.push(...events);
        for(const e of events)if(e.type==='zone'&&e.phase==='pulse'&&e.moveId===rite.id)notes.push({kind:e.kind,y:sim.player.y});
        if(notes.length===phase+1&&returned&&(key==='KeyK'||log.some(e=>e.moveId==='mage_spark'&&e.type==='hit'&&!!e.data?.opening)))break;
      }
      return {notes,cast,flights:log.filter(e=>e.phase==='blink'),openings:log.filter(e=>e.moveId===rite.id&&e.phase==='opening'),
        bellHits:log.filter(e=>e.moveId===rite.id&&e.type==='hit'&&e.targetId==='player'),
        counters:log.filter(e=>e.moveId==='mage_spark'&&e.type==='hit'&&e.targetId==='bell'&&!!e.data?.opening)};
    }finally{input.dispose();}
  };
  it.each([1,2] as const)('第 %s 相同路线，折镜步从核心边缘穿出内钟，短闪停在里边且不触发反击',phase=>{
    const f=audition('KeyF',phase),k=audition('KeyK',phase);
    expect(f.cast&&k.cast).toBe(true);
    expect(f.notes.map(n=>n.kind)).toEqual(phase===1?['ritual-ring','ritual-circle']:['ritual-ring','ritual-circle','ritual-ring']);
    expect(k.notes.map(n=>n.kind)).toEqual(f.notes.map(n=>n.kind));
    expect(f.notes[0].y).toBeCloseTo(397,6);expect(k.notes[0].y).toBeCloseTo(397,6);
    expect(f.notes[1].y).toBeGreaterThan(523);expect(k.notes[1].y).toBeLessThan(523);
    expect(f.bellHits).toHaveLength(0);expect(k.bellHits).toHaveLength(0); // K i-frames avoided damage, but fail positioning.
    expect(f.openings).toHaveLength(1);expect(k.openings).toHaveLength(0);
    expect(f.counters).toHaveLength(1);expect(k.counters).toHaveLength(0);
  });
});
