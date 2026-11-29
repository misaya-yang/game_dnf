import {expect,it} from 'vitest';
import {Effects} from '../../src/game/combat/Effects';
import {actorBase,type Arena} from '../../src/game/combat/model';
import {currentBellDanger} from '../../src/game/vfx/bellWarning';

it('钟圈只在记真实脉冲后失去预警优先，且不截短伤害或场尾',()=>{
 const bell=actorBase('bell',400,445),arena:Arena={player:actorBase('player',300,445),enemies:[bell],width:1280,
 hit:()=>true,emit:()=>{}};
 const fx=new Effects(arena),base={owner:bell,x:400,y:445,radius:80,depth:48,
   kind:'ritual-ring',move:'bellsaint-rite',element:'arcane' as const,dir:1 as const};
 let actual=0;
 const first=fx.zone({...base,delay:.20,duration:.45,pulse:()=>actual++});
 const next=fx.zone({...base,delay:.6,duration:.85,pulse:()=>actual++});
 fx.update(.19);
 expect(first.bellSounded).toBeUndefined();expect(actual).toBe(0);
 expect(currentBellDanger(fx.zones,'bell')).toBe(first.id);
 fx.update(.02);
 expect(actual).toBe(1);expect(first.bellSounded).toBe(true);expect(first.life).toBeGreaterThan(.2);
 expect(currentBellDanger(fx.zones,'bell')).toBe(next.id);
 fx.update(.40);
 expect(next.bellSounded).toBe(true);expect(actual).toBe(2);
 expect(currentBellDanger(fx.zones,'bell')).toBeUndefined();
});
