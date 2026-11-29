import {describe,expect,it} from 'vitest';
import {ENEMY_NOVA_HALF_BAND,expandingNovaWarningAxes,laneDistance} from '../../src/game/combat/groundGeometry';
import {content} from '../../src/data/content';

describe('提灯司祭回响的脚位预警',()=>{
  const r=content.enemies.censer.moves.find(a=>a.id==='censer-1')!.radius!;
  it('预警边界是真正可扫到的最后一个脚点，不标假的内圈安全',()=>{
    const p=expandingNovaWarningAxes(r);
    expect(r).toBe(142);expect(p.outer.x).toBe(172);expect(p.outer.y).toBeCloseTo(172/1.65,10);
    expect(p.inner).toBeNull();
    expect(161.645253).toBeGreaterThan(r+11);
    expect(161.645253).toBeLessThan(p.outer.x);
    expect(183.553003).toBeGreaterThan(p.outer.x);
  });
  it.each([0,.11,.42,.94,1])('扩张环进度 %d 的外内边都与伤害相同',u=>{
    const m={x:875,y:463},band=expandingNovaWarningAxes(r,u),front=r*u;
    for(const [x,y] of [[band.outer.x,0],[-band.outer.x,0],[0,band.outer.y],[0,-band.outer.y],
      [.6*band.outer.x,.8*band.outer.y]]){
      expect(laneDistance(m,{x:m.x+x,y:m.y+y})-front).toBeCloseTo(ENEMY_NOVA_HALF_BAND,9);
    }
    if(!band.inner)expect(front).toBeLessThanOrEqual(ENEMY_NOVA_HALF_BAND);
    else expect(front-laneDistance(m,{x:m.x,y:m.y-band.inner.y})).toBeCloseTo(ENEMY_NOVA_HALF_BAND,9);
  });
});
