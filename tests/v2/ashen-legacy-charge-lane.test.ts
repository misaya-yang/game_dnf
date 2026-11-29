import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {creditXP,currentLoadout,freshState} from '../../src/domain/progression';
import {clampLegacyWarningToRoomWall} from '../../src/game/ai/charges';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {EMPTY_INPUT,type ZoneViewState} from '../../src/shared/types';

type Foe='ashbone'|'rootguard';
const room=1280,dt=1/60;
const near=(p:number)=>Math.abs(p)>3?Math.sign(p):0;
function probe(id:Foe,mirror:boolean,mode:'inside'|'beyond'|'edge'){
  const state=freshState('swordsman');creditXP(state,100);
  const left=(x:number)=>mirror?room-x:x,edge=mode==='edge';
  const author=content.enemies[id],spec=author.moves.find(v=>v.kind==='charge')!;
  // Only the audited original charge; selection still runs through EnemyDirector.
  const sim=new CombatSystem({player:currentLoadout(state),width:room,difficulty:'standard',seed:43,
    spawn:{x:left(edge?38:599),y:445},
    enemies:[{id:'foe',definition:{...author,moves:[spec]},x:left(edge?250:829),y:edge?445:438,pack:0}]});
  let mark:ZoneViewState|undefined,at=-1,damage=0,opened=0,badPhase=0,finishX=0;
  const p=sim.player,e=sim.enemies[0],path:number[][]=[];
  for(let j=0;j<300;j++){
    const k={...EMPTY_INPUT},t=sim.snapshot.time;
    if(mark&&!edge){
      const f=mirror?1:-1;
      k.x=near(mark.targetX!+f*(mode==='beyond'?51:-22)-p.x);k.y=near(mark.targetY!-p.y);
    }
    sim.update(dt,k);
    const line=sim.snapshot.zones.find(z=>z.kind==='tell-charge'&&z.owner===e.uid);
    if(line&&!mark)mark={...line};
    if(t!==sim.snapshot.time&&e.action?.id===spec.id){
      if(e.action.phase==='startup'&&(!line||line.active))badPhase++;
      if(e.action.phase==='active'){
        if(!line?.active)badPhase++;
        path.push([e.action.elapsed,e.x,e.y]);
      }
      if(e.action.phase==='recovery'&&line)badPhase++;
    }
    for(const ev of sim.drainEvents()){
      if(ev.moveId!==spec.id)continue;
      if(ev.type==='action'&&ev.phase==='windup')at=ev.time;
      if(ev.type==='action'&&ev.phase==='opening')opened++;
      if(ev.type==='hit'&&ev.targetId===p.uid)damage+=ev.amount??0;
    }
    if(e.action?.phase==='recovery'){finishX=e.x;break;}
  }
  const out={mark,at,damage,opened,badPhase,finishX,path};sim.dispose();return out;
}
describe('首章两种旧冲锋，端头与左右真墙',()=>{
 it('只在旧横向裁边时原射线延到合法墙，已抵达的纵边不能出界',()=>{
   expect(clampLegacyWarningToRoomWall({x:200,y:435},{x:40,y:445},room)).toEqual({x:38,y:445.125});
   expect(clampLegacyWarningToRoomWall({x:1080,y:435},{x:1240,y:445},room)).toEqual({x:1242,y:445.125});
   expect(clampLegacyWarningToRoomWall({x:200,y:410},{x:40,y:332},room)).toEqual({x:40,y:332});
 });
 it.each([['ashbone',false,12],['ashbone',true,12],['rootguard',false,18],['rootguard',true,18]] as const)(
   '%s 镜像=%s：不改变身体轨迹，线外不命中，墙线可读且不留免伤缝',(id,mirror,expected)=>{
     const inner=probe(id,mirror,'inside'),outside=probe(id,mirror,'beyond'),wall=probe(id,mirror,'edge');
     expect(inner.mark).toBeDefined();expect(inner.mark).toEqual(outside.mark);
     expect(inner.at).toBe(outside.at);expect(inner.path).toEqual(outside.path);
     expect(inner).toMatchObject({damage:expected,opened:0,badPhase:0});
     expect(outside).toMatchObject({damage:0,opened:1,badPhase:0});
     expect(wall).toMatchObject({damage:expected,opened:0,badPhase:0,finishX:mirror?1240:40});
     expect(wall.mark?.targetX).toBe(mirror?1242:38);
   });
});
