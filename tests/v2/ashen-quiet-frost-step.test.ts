import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {mirrorCrossEdges,mirrorCrossInk,quietFrostEdges,quietFrostReceipt} from '../../src/game/vfx/quietFrostStep';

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

it('a recorded mirror interception marks the real cross point briefly and does not move either endpoint',()=>{
 const cross={type:'action' as const,id:11,moveId:'rime_step',phase:'mirror-cross',kind:'frost-step',
  actorId:'player',targetId:'path/mob1',time:3,z:23,x:350,y:449,dir:1 as const};
 const c=mirrorCrossInk(cross)!;
 expect(c.point).toEqual({x:350,y:426});
 expect(mirrorCrossInk({...cross,phase:'blink'})).toBeUndefined();
 expect(mirrorCrossInk({...cross,targetId:undefined})).toBeUndefined();
 expect(mirrorCrossInk({...cross,z:NaN})).toBeUndefined();
 expect(mirrorCrossEdges(c,2.9)).toBeUndefined();
 const lines=mirrorCrossEdges(c,3.04)!.edges;
 expect(lines).toHaveLength(3);
 expect(lines.flat().every(p=>Math.hypot(p.x-c.point.x,p.y-c.point.y)<28)).toBe(true);
 expect(mirrorCrossEdges(c,3.181)).toBeUndefined();
});
