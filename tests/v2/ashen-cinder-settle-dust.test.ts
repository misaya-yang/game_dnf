import {expect,it} from 'vitest';
import type {ActorViewState} from '../../src/shared/types';
import {cinderSettleDust} from '../../src/game/vfx/skillFootwork';
it('only the physical recovery drift gives a tiny behind-the-feet mark',()=>{
 const mock=(y=449,d:string='cinder-side-settle',phase:string='recovery',z=0)=>({dead:false,z,x:400,y,
    previous:{x:400,y:445,z:0},action:{id:'cinder_slash',phase,variant:d}} as ActorViewState);
 for(const direction of [-1,1]){
   const p=mock(445+direction*4),r=cinderSettleDust(p,true);
   expect(r).toHaveLength(2);
   for(const m of r){
     expect(direction*(m.points[2].y-m.points[0].y)).toBeGreaterThan(0);
     expect(m.points.every(v=>Math.abs(v.x-p.x)<=8&&Math.abs(v.y-448)<=9)).toBe(true);
   }
   expect(cinderSettleDust(p,false)[0].alpha).toBeGreaterThan(r[0].alpha);
 }
 expect(cinderSettleDust(mock(445),false)).toEqual([]);
 expect(cinderSettleDust(mock(449,'cinder-side-settle','active'),false)).toEqual([]);
 expect(cinderSettleDust(mock(449,'miss'),false)).toEqual([]);
 expect(cinderSettleDust(mock(449,'cinder-side-settle','recovery',17),false)).toEqual([]);
});
