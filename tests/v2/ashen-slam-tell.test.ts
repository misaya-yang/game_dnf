import {describe,it,expect} from 'vitest';
import {laneDistance,radialContactRadius,slamWarningAxes} from '../../src/game/combat/groundGeometry';

describe('地印预警边缘与角色脚点碰撞一致',()=>{
  it.each([86,85,95])('原半径 %s，横深和斜线画出的边都是真危险范围',radius=>{
    const axes=slamWarningAxes(radius),center={x:483,y:450},limit=radialContactRadius(radius);
    for(const angle of [0,.31,.72,1.4,Math.PI/2,Math.PI]){
      for(const pct of [.99,1.01]){
        const point={x:center.x+Math.cos(angle)*axes.x*pct,y:center.y+Math.sin(angle)*axes.y*pct};
        expect(laneDistance(center,point)<=limit).toBe(pct<1);
      }
    }
    expect(axes.x-radius).toBe(8);
    expect(radialContactRadius(radius,true)).toBe(radius+26);
  });
});
