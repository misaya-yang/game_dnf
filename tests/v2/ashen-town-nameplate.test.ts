import {expect,it} from 'vitest';
import {townNameplate} from '../../src/game/scenes/townLabels';

it('white raven name is above his art instead of over the player walking in front',()=>{
 const near={x:1210,y:517,z:0},raven={x:1220,y:392};
 const label=townNameplate(raven,126,112,22,near);
 const old= raven.y+16;
 expect(old).toBeGreaterThan(near.y-124);
 expect(old).toBeLessThan(near.y-64);
 expect(label).toEqual({x:1220,y:258,width:112,height:22});
 expect(label.y+label.height).toBeLessThan(near.y-124);
});

it('crossing in the rear lane or jumping lifts a colliding badge, without chasing a distant player',()=>{
 const npc={x:1220,y:455};
 const behind={x:1221,y:439,z:0};
 let label=townNameplate(npc,126,112,22,behind);
 expect(label.y+label.height).toBeLessThan(behind.y-124);
 const jump={x:1221,y:480,z:30};label=townNameplate(npc,126,112,22,jump);
 expect(label.y+label.height).toBeLessThan(jump.y-jump.z-124);
 expect(townNameplate(npc,126,112,22,{x:1500,y:439,z:0}).y).toBe(321);
});
