import {describe,expect,it} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {content} from '../../src/data/content';
import {shotEntry} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

function cast(side:1|-1,targets:[string,number,number,number?][]){
  const d=freshState('swordsman');d.books.swordsman.equipped[4]='reed_wave';
  const r=new CombatSystem({width:1800,difficulty:'standard',seed:2,spawn:{x:900,y:445},player:currentLoadout(d),
    enemies:targets.map(([id,dx,dy])=>({id,x:900+dx*side,y:445+dy,pack:0,
      definition:{...content.enemies.ashbone,hp:5000,speed:0,moves:[],block:0,poise:900}}))});
  r.enemies.forEach((a,i)=>a.z=targets[i][3]??0);
  r.player.dir=side;
  const input=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
  input.setKey('KeyC',true);input.setKey('KeyC',false);
  let boxes;
  for(let i=0;i<92;i++){
    r.update(1/60,input.sample());const batch=r.drainEvents();events.push(...batch);
    if(batch.some(e=>e.phase==='release'&&e.moveId==='reed_wave'))boxes=r.enemies.map(e=>({...e,statuses:{...e.statuses}}));
  }
  input.dispose();r.dispose();
  return {hits:events.filter(e=>e.type==='hit'&&e.moveId==='reed_wave'),
    release:events.find(e=>e.type==='projectile'&&e.phase==='release'&&e.moveId==='reed_wave')!,boxes:boxes!};
}
describe('一线潮近处只认释放帧向前的刀身，剑波仍从同剑尖出发',()=>{
  it.each([1,-1] as const)('%s：真刀段轻切一次，远敌仍是整道剑气',side=>{
    const duo=cast(side,[['near',42,0],['mid',180,0],['far',390,0]]);
    const solo=cast(side,[['mid',180,0],['far',390,0]]);
    expect(duo.hits.map(h=>h.targetId)).toEqual(['near','mid','far']);
    const [near,...wave]=duo.hits;
    expect(near.amount).toBeLessThan(wave[0].amount!);
    expect(near.time).toEqual(duo.release.time);
    expect(near.bladeSweep).toBeDefined();
    const edge=near.bladeSweep!.contact;
    expect(shotEntry(edge.hand,edge.tip,duo.boxes[0],3)).toBeLessThan(1);
    expect(wave.map(h=>[h.amount,h.x,h.y,h.z])).toEqual(solo.hits.map(h=>[h.amount,h.x,h.y,h.z]));
    expect([duo.release.x,duo.release.y,duo.release.z,duo.release.targetX]).toEqual([solo.release.x,solo.release.y,solo.release.z,solo.release.targetX]);
  });
  it('实际已有整波命中的距离不改成轻切；侧线、过近、背后及空挥不造命中',()=>{
    const exact=cast(1,[['full',70,0],['off',42,22],['close',14,0],['back',-31,0]]);
    expect(exact.hits.map(h=>h.targetId)).toEqual(['full']);
    expect(exact.hits[0].bladeSweep).toBeUndefined();
    expect(cast(1,[['off',42,22]]).hits).toHaveLength(0);
  });
});
