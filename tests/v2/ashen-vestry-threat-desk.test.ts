import {afterEach,describe,expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {coversPlayer,type BodySample} from '../../src/game/animation/occlusion';
import {isVestryThreatDesk,isLiveMothAttack} from '../../src/game/animation/roomPaintings';

// Original closed prop's occupied 24x24 cells (alpha >99); asset SHA 752c83be0f76.
// These uint8 masks are decoded only by the Node test, not shipped or substituted in the game.
const bits=Uint8Array.from(Buffer.from('AAAAwP8DwP8DwP8DwP8DwP8DwP8D4P8D/P8//v9//v9//////////////v9/PAA8HgA8HAA8/P8//P8//AM+HAA4DAA4DAA4','base64'));
function prop():BodySample {
 const rgba=new Uint8ClampedArray(24*24*4);
 for(let i=0;i<24*24;i++)if(bits[i>>3]&(1<<(i&7)))rgba[i*4+3]=255;
 vi.stubGlobal('document',{createElement:()=>({getContext:()=>({clearRect(){},drawImage(){},getImageData:()=>({data:rgba})})})});
 const frame={source:{image:{}},cutX:0,cutY:0,cutWidth:636,cutHeight:282} as Phaser.Textures.Frame;
 return {atlas:'prop:lead-seal-desk',frame:0,layout:[636,282],originX:318,originY:282,scale:85/282,x:890,y:466,dir:1,textureFrame:frame};
}
const moth=(x:number,y:number,frame:number):BodySample=>({atlas:'motion:flier',frame,layout:[219,188,109.5,165,134],originX:109.5,originY:165,scale:.5541044776119403,x,y,dir:1});
afterEach(()=>vi.unstubAllGlobals());
describe('二章衣室桌后食音蛾的攻击姿态',()=>{
 it('实录俯冲、扫灯起手的躯干被桌体遮住时命中；擦翅或离桌不触发',()=>{
  const desk=prop();
  expect(coversPlayer(moth(906.0951996844055,439.9464564776248,20),desk,.38)).toBe(true);
  expect(coversPlayer(moth(849.9101012061496,441.9326999494366,15),desk,.38)).toBe(true);
  expect(coversPlayer(moth(860.7740557398536,421.64147871757456,20),desk,.38)).toBe(false);
  expect(coversPlayer(moth(740,440,20),desk,.38)).toBe(false);
  // Taken from the same second archived frame: the original hero-only check cannot reveal this attack.
  const hero:BodySample={atlas:'actor:hero_sword:idle',frame:3,layout:[512,512,256,448,324],originX:256,originY:448,scale:.4567901234567901,x:911.9216598310559,y:414.9486573633227,dir:1};
  expect(coversPlayer(hero,desk)).toBe(false);
 });
 it('只针对真衣室原桌与活蛾的起手/生效，不改变墓市、其他物件、其他敌人或恢复动作',()=>{
  expect(isVestryThreatDesk('d_belltower_vestry','bell_roll_note')).toBe(true);
  expect(isVestryThreatDesk('d_belltower_market','bell_roll_note')).toBe(false);
  expect(isVestryThreatDesk('d_belltower_vestry','unrelated')).toBe(false);
  expect(isVestryThreatDesk('d_rootcourt_hollow','seventh_lamp_rescue')).toBe(false);
  expect(isLiveMothAttack({definitionId:'moth',dead:false,action:{phase:'active'}})).toBe(true);
  expect(isLiveMothAttack({definitionId:'moth',dead:false,action:{phase:'startup'}})).toBe(true);
  expect(isLiveMothAttack({definitionId:'moth',dead:false,action:{phase:'recovery'}})).toBe(false);
  expect(isLiveMothAttack({definitionId:'moth',dead:false,action:null})).toBe(false);
  expect(isLiveMothAttack({definitionId:'moth',dead:true,action:{phase:'active'}})).toBe(false);
  expect(isLiveMothAttack({definitionId:'bellsentinel',dead:false,action:{phase:'startup'}})).toBe(false);
 });
});
