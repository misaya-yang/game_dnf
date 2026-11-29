import {describe,expect,it} from 'vitest';
import {foeClip,foeModel,foePresentationModel} from '../../src/game/animation/foeRig';
import {showEnemyAimReticle,showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import type {ActorViewState,ZoneViewState} from '../../src/shared/types';

const widow=(kind='summon',id='tidalwidow-5',phase:'startup'|'active'|'recovery'='startup'):ActorViewState=>({
 uid:'chief/chief',definitionId:'tidalwidow',visualId:'tidalwidow',boss:true,team:'enemy',phase:2,scale:1.9,dir:1,
 x:759.5547,y:444.99956,z:0,pose:phase==='startup'?'windup':'attack',poseTime:0,stagger:0,statuses:{},target:{x:383.2,y:445},
 action:{id,kind,phase,elapsed:phase==='startup'?1.380:phase==='active'?1.4:1.65,startup:1.4,active:.17,recovery:.9,dir:1}
}as ActorViewState);
const direct=(owner:ActorViewState,kind:string)=>({kind,owner:owner.uid,team:'enemy',radius:150,depth:51} as ZoneViewState);
describe('弥娅招怪是实体姿态，不是虚假红伤害',()=>{
 it('真实未命中召唤不用假脚下圆或玩家准星；真正水葬和浮灵自发警示保留',()=>{
   const w=widow(),slam=widow('slam','tidalwidow-2'),add={...w,uid:'chief/chief-shade-2',definitionId:'drownedglider',boss:false,
    action:{...w.action!,kind:'ring',id:'drownedglider-1'}};
   expect(showEnemyFloorTell(direct(w,'tell-summon'),w)).toBe(false);
   expect(showEnemyAimReticle(w)).toBe(false);
   expect(showEnemyFloorTell(direct(slam,'tell-slam'),slam)).toBe(true);
   expect(showEnemyAimReticle(slam)).toBe(true);
   expect(showEnemyFloorTell(direct(add,'tell-ring'),add)).toBe(true);
   expect(showEnemyAimReticle(add)).toBe(true);
 });
 it('原画最后起手镰刃下放；实际 active 收起，地锚不动，普通水葬姿态沿原逻辑',()=>{
   const w=widow(),active=widow('summon','tidalwidow-5','active'),slam=widow('slam','tidalwidow-2');
   const clip=foeClip(w,'tidalwidow'),old=foeModel(w,clip,0),cast=foePresentationModel(w,clip,0);
   expect(old.frame).toBe(30);expect(cast.frame).toBe(20);expect(cast.tip[1]-old.tip[1]).toBe(125);
   expect(cast.origin).toEqual(old.origin);expect(cast.scale).toEqual(old.scale);
   expect(foePresentationModel(active,'cast',0).frame).toBe(22);
   expect(foePresentationModel(slam,'cast',0)).toEqual(foeModel(slam,'cast',0));
 });
});
