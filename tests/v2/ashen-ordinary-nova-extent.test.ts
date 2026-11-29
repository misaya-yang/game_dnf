import {describe,expect,it,vi} from 'vitest';
import {content} from '../../src/data/content';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {GROUND_DEPTH_SCALE,ENEMY_NOVA_HALF_BAND} from '../../src/game/combat/groundGeometry';
import type {ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));

function zone(id:number,owner:string,kind:string,radius=131,progress=0):ZoneViewState{
  return {id,owner,team:'enemy',kind,element:'physical',x:517,y:477,radius,width:2*radius,depth:radius*.61,
    dir:-1,life:1,duration:1,delay:kind.startsWith('tell')?.4:0,progress,active:!kind.startsWith('tell'),color:'#92d1ce'};
}
function draw(z:ZoneViewState,live:ZoneViewState[]=[z],casters:Array<{uid:string;definitionId:string}>=[]){
  const strokes:number[][]=[],fills:number[][]=[];
  const graphics={fillStyle(){return this;},lineStyle(){return this;},
    strokeEllipse(...v:number[]){strokes.push(v);return this;},
    fillEllipse(...v:number[]){fills.push(v);return this;}};
  const pass=Object.assign(Object.create(CombatEffects.prototype),{warning:graphics,latest:{zones:live,enemies:casters}}) as {warningZone:(z:ZoneViewState)=>void};
  pass.warningZone(z);return {strokes,fills};
}

describe('扩张环的预警是最后会扫到的真实外沿，不是模型半径的小圆',()=>{
  const r=content.enemies.drownedglider.moves.find(m=>m.id==='drownedglider-1')!.radius!;
  it('普通浮灵与已经正确的司祭一样，从第一条预警就给够最远30单位半带',()=>{
    const flier=zone(1,'float','tell-ring',r);
    expect(draw(flier).strokes).toEqual([[flier.x,flier.y,(r+30)*2,(r+30)*2/GROUND_DEPTH_SCALE]]);
    const priest=zone(2,'priest','tell-ring',142);
    expect(draw(priest,[priest],[{uid:'priest',definitionId:'censer'}]).strokes)
      .toEqual([[priest.x,priest.y,344,344/GROUND_DEPTH_SCALE]]);
  });
  it.each([0,1/33,.25,31/33,1])('在每一可画的扩张拍 %d 只画真实半带',t=>{
    const live=zone(3,'float','ring',r,t),v=draw(live).strokes;
    expect(v[0].slice(0,2)).toEqual([live.x,live.y]);
    expect(v[0][2]/2).toBeCloseTo(r*t+ENEMY_NOVA_HALF_BAND,9);
    expect(v[0][3]/2).toBeCloseTo((r*t+ENEMY_NOVA_HALF_BAND)/GROUND_DEPTH_SCALE,9);
    if(r*t<=ENEMY_NOVA_HALF_BAND)expect(v).toHaveLength(1);
    else{
      expect(v).toHaveLength(2);
      expect(v[1][2]/2).toBeCloseTo(r*t-ENEMY_NOVA_HALF_BAND,9);
      expect(v[1][3]/2).toBeCloseTo((r*t-ENEMY_NOVA_HALF_BAND)/GROUND_DEPTH_SCALE,9);
    }
  });
  it('仅踢掉该施法者已经展开的旧大圈，保留另一位浮灵还未放出来的同类招',()=>{
    const old=zone(4,'float','tell-ring'),other=zone(5,'other','tell-ring'),current=zone(6,'float','ring',131,.71);
    const frame=[old,other,current];
    expect(draw(old,frame).strokes).toEqual([]);
    expect(draw(other,frame).strokes).toHaveLength(1);
    expect(draw(current,frame).strokes).toHaveLength(2);
  });
  it('锤地和仪式是其它判定；不改它们的绘制或内外边',()=>{
    const slam=zone(7,'owner','tell-slam',70),f=draw(slam);
    expect(f.fills[0]).toEqual([slam.x,slam.y,156,156/GROUND_DEPTH_SCALE]);
    expect(f.strokes[0]).toEqual(f.fills[0]);
    const ritual=zone(8,'owner','ritual-ring',100);
    const v=draw(ritual).strokes;
    expect(v).toHaveLength(2);
    expect(v[0][2]).toBeCloseTo(224,9);
    expect(v[1][2]).toBeCloseTo(176,9);
  });
});
