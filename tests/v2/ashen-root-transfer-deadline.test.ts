import{describe,expect,it}from'vitest';
import{Campaign}from'../../src/domain/Campaign';
import{CombatSystem}from'../../src/game/combat/CombatSystem';
import{InputController}from'../../src/game/combat/bindings';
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
    [365,'KeyD',true],[365,'KeyS',true],[401,'KeyS',false],
    [403,'KeyD',false],[403,'KeyJ',true],[403,'KeyA',true],[404,'KeyA',false],[419,'KeyJ',false],
  ];
  if(lastJ!==null)keys.push([lastJ,'KeyJ',true],[lastJ+1,'KeyJ',false]);
  const boss=sim.enemies[0],chips:number[][]=[],heals:number[][]=[],openings:number[][]=[],damage:number[]=[];
  let knotOnTransfer:{dead:boolean;expired:boolean}|undefined;
  try{for(let t=0;t<665;t++){
    for(const [frame,key,down]of keys)if(frame===t)input.setKey(key,down);
    sim.update(1/60,input.sample());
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
  return{heals,chips,openings,knotOnTransfer,damage};
}

describe('赫尔同根借寿：扣住真正的输血拍',()=>{
  it.each([633,637])('最后一刀及时起手 #%i：实际命中先于脉冲，打断回血并拿反击',press=>{
    const r=play(press);expect(r.chips).toEqual([[406,27],[418,30],[press+3,14.25]]);
    expect(r.heals).toEqual([]);expect(r.openings).toEqual([[press+3,1.35]]);expect(r.damage).toEqual([]);
  });
  it.each([638,641,null])('晚一拍、已经回血才挥或根本不挥（%s）：不能再从枯根索取硬直',press=>{
    const r=play(press);expect(r.heals).toEqual([[640,80]]);expect(r.chips).toEqual([[406,27],[418,30]]);
    expect(r.knotOnTransfer).toEqual({dead:true,expired:true});expect(r.openings).toEqual([]);expect(r.damage).toEqual([]);
  });
});
