import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {quietFrostEdges,quietFrostReceipt} from '../../src/game/vfx/quietFrostStep';

function act(x:number){
 const c=Campaign.newGame('mage','standard',null),sim=new CombatSystem({player:c.getLoadout(),width:1280,
  enemies:[],difficulty:'standard',spawn:{x,y:445}});
 const keys=new InputController(new EventTarget() as Window),ev=[];
 try{
  keys.setKey('KeyF',true);keys.setKey('KeyF',false);
  for(let t=0;t<32;t++){sim.update(1/60,keys.sample());ev.push(...sim.drainEvents());}
  return ev;
 }finally{keys.dispose();sim.dispose();}
}
it('the simplified F marker uses only the actual blink endpoints and expires, including a wall-clamped cast',()=>{
 const open=act(270),wall=act(1240);
 for(const seq of [open,wall]){
  const e=seq.find(v=>v.phase==='blink')!,m=quietFrostReceipt(e)!;
  expect(m.source.x).toBe(e.x);expect(m.landing.x).toBe(e.targetX);
  expect(m.landing.x).toBeLessThan(1280);
  expect(quietFrostEdges(m,e.time+.05)!.edges.some(g=>g.some(p=>p.x===m.landing.x))).toBe(true);
  expect(quietFrostEdges(m,e.time+.8)).toBeUndefined();
  expect(seq.some(v=>v.type==='hit')).toBe(false);
  expect(seq.filter(v=>v.phase!=='blink').every(v=>!quietFrostReceipt(v))).toBe(true);
 }
 const e=wall.find(v=>v.phase==='blink')!,m=quietFrostReceipt(e)!;
 expect(m.landing.x-m.source.x).toBeLessThan(18);
 expect(quietFrostEdges(m,e.time+.05)?.edges.length).toBe(1);
 expect(quietFrostEdges({...m,source:{x:m.landing.x+4,y:m.landing.y}},e.time+.05)?.edges.length).toBe(1);
});
