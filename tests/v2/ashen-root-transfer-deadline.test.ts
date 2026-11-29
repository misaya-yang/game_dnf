import{describe,expect,it}from'vitest';
import{Campaign}from'../../src/domain/Campaign';
import{CombatSystem}from'../../src/game/combat/CombatSystem';
import{InputController}from'../../src/game/combat/bindings';
import{herlKnot}from'../../src/game/vfx/herlKnot';
import earned from'./fixtures/first-rootcourt-chief-thorn.raw.json';

// Real standard first-visit save. All movement, boss damage and early knot
// chips come from ordinary key events. No actor, clock, seed or AI alterations.
function play(lastJ:number|null){
  const c=new Campaign(structuredClone(earned) as unknown as ConstructorParameters<typeof Campaign>[0],null);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17});
  sim.restore(c.checkpoint()!);
  const input=new InputController(new EventTarget() as Window);
  const keys:Array<[number,string,boolean]>=[
    [0,'KeyD',true],[135,'KeyJ',true],[160,'KeyD',false],[171,'KeyJ',false],[279,'KeyA',true],[290,'KeyA',false],
    ...[347,351,355,359,363].flatMap((i):Array<[number,string,boolean]>=>[[i,'KeyA',true],[i+1,'KeyA',false]]),
    [365,'KeyD',true],[365,'KeyS',true],[372,'KeyS',false],[372,'KeyW',true],[398,'KeyW',false],
    [403,'KeyD',false],[414,'KeyJ',true],[414,'KeyA',true],[415,'KeyA',false],[438,'KeyJ',false],
  ];
  if(lastJ!==null)keys.push([lastJ,'KeyJ',true],[lastJ+1,'KeyJ',false]);
  const boss=sim.enemies[0],chips:number[][]=[],heals:number[][]=[],openings:number[][]=[],damage:number[]=[];
  const art:Array<{tick:number;visible:boolean;id?:string;bud?:{x:number;y:number};fraction?:number;remaining?:number;cleanup?:number}> = [];
  let knotOnTransfer:{dead:boolean;expired:boolean}|undefined;
  try{for(let t=0;t<665;t++){
    for(const [frame,key,down]of keys)if(frame===t)input.setKey(key,down);
    sim.update(1/60,input.sample());
    const frame=sim.snapshot,knot=herlKnot(frame),living=frame.enemies.find(a=>a.statuses.anchor===1&&!a.dead);
    if(knot){
      expect(living?.uid).toBe('chief/chief-anchor-1');
      expect(knot.stem).toHaveLength(9);
      expect(knot.stem[0]).toEqual({x:boss.x+boss.dir*9,y:boss.y-boss.z-76});
      expect(knot.bud).toEqual({x:living!.x,y:living!.y-living!.z-33});
      expect(knot.bud).toEqual(knot.stem.at(-1));
    }
    const pulse=frame.zones.find(z=>z.owner===boss.uid&&z.kind==='ritual-circle'&&z.delay>0);
    const cleanup=frame.zones.find(z=>z.owner===boss.uid&&z.kind==='anchor-life');
    if(knot&&pulse&&pulse.delay<=.50){
      expect(knot.terminal?.remaining).toBe(pulse.delay);
      expect(knot.terminal?.fraction).toBeCloseTo(1-pulse.delay/.50,12);
      expect(knot.terminal?.remaining).not.toBe(cleanup?.delay);
    }else expect(knot?.terminal).toBeUndefined();
    art.push({tick:t,visible:!!knot,id:living?.uid,bud:knot?.bud,
      fraction:knot?.terminal?.fraction,remaining:knot?.terminal?.remaining,cleanup:cleanup?.delay});
    for(const e of sim.drainEvents()){
      if(e.type==='hit'&&e.targetId==='chief/chief-anchor-1')chips.push([t,e.amount!]);
      if(e.type==='heal'&&e.moveId==='rootwarden-rite'){
        heals.push([t,e.amount!]);const knot=sim.enemies.find(a=>a.uid==='chief/chief-anchor-1')!;
        knotOnTransfer={dead:knot.dead,expired:!!knot.statuses.expired};
      }
      if(e.type==='message'&&e.text==='誓结破裂 · 反击')openings.push([t,boss.statuses.opening]);
      if(e.type==='hit'&&e.moveId==='rootwarden-rite'&&e.targetId==='player')damage.push(e.amount!);
    }
  }}finally{input.dispose();sim.dispose();}
  return{heals,chips,openings,knotOnTransfer,damage,art};
}

describe('赫尔同根借寿：扣住真正的输血拍',()=>{
  it.each([644,648])('最后一刀及时起手 #%i：实际命中先于脉冲，打断回血并拿反击',press=>{
    const r=play(press);expect(r.chips).toEqual([[417,27],[431,30],[press+3,14.25]]);
    expect(r.art[press-1].visible).toBe(true);
    expect(r.art[press+2].visible).toBe(true);
    expect(r.art.slice(press+3,664).some(a=>a.visible)).toBe(false);
    expect(r.art[0].visible).toBe(false);
    expect(r.heals).toEqual([]);expect(r.openings).toEqual([[press+3,1.35]]);expect(r.damage).toEqual([]);
  });
  it('金珠只走一次，下一拍真输血，不跟全局或清理时钟回绕',()=>{
    const r=play(null),cue=r.art.filter(a=>a.fraction!==undefined);
    expect(cue.length).toBeGreaterThan(12);
    expect(cue.every((a,i)=>i===0||a.fraction!>=cue[i-1].fraction!)).toBe(true);
    expect(cue[0].fraction).toBeLessThan(.06);
    expect(cue.at(-1)!.tick).toBe(650);
    expect(cue.at(-1)!.remaining).toBeLessThan(1/60+.00001);
    expect(r.art[651].fraction).toBeUndefined();
    expect(play(648).art[651].fraction).toBeUndefined();
  });
  it.each([649,652,null])('晚一拍、已经回血才挥或根本不挥（%s）：不能再从枯根索取硬直',press=>{
    const r=play(press);expect(r.heals).toEqual([[651,80]]);expect(r.chips).toEqual([[417,27],[431,30]]);
    expect(r.art[650].visible).toBe(true);
    expect(r.art.slice(651).some(a=>a.visible)).toBe(false);
    expect(r.knotOnTransfer).toEqual({dead:true,expired:true});expect(r.openings).toEqual([]);expect(r.damage).toEqual([]);
  });
});
