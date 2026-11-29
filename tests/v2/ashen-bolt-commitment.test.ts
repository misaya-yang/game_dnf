import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {creditXP,currentLoadout,freshState} from '../../src/domain/progression';
import {foeClip,foeModel,monsterId,nativeFoe} from '../../src/game/animation/foeRig';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {EMPTY_INPUT,type CombatEvent,type Vec3,type ZoneViewState} from '../../src/shared/types';

type Ranged='cinderbow'|'bellsaint';
const dt=1/60,stage=1420;
const moveToward=(v:number)=>Math.abs(v)>1.8?Math.sign(v):0;
function cross(z:ZoneViewState,p:{x:number;y:number}){
  const x=z.targetX!-z.x,y=(z.targetY!-z.y)*1.45,l=Math.hypot(x,y);
  return (x*(p.y-z.y)*1.45-y*(p.x-z.x))/l;
}
const lineY=(z:ZoneViewState,x:number)=>z.y+(z.targetY!-z.y)*(x-z.x)/(z.targetX!-z.x);
function trace(id:Ranged,mirror:boolean,diagonal:boolean,safe:boolean){
  const def=content.enemies[id],move=def.moves.find(m=>m.kind==='bolt')!;
  const x=(pos:number)=>mirror?stage-pos:pos;
  const book=freshState('swordsman');if(id==='bellsaint')creditXP(book,1029);
  const sim=new CombatSystem({player:currentLoadout(book),width:stage,seed:19,
    difficulty:'standard',spawn:{x:x(513),y:diagonal?490:445},
    enemies:[{id:'foe',x:x(822),y:diagonal?400:445,pack:0,chief:!!def.boss,definition:{...def,moves:[move]}}]});
  const p=sim.player,actor=sim.enemies[0],velocities=new Map<number,string>(),releases:CombatEvent[]=[],contacts:CombatEvent[]=[];
  let lanes:ZoneViewState[]=[],emitter:Vec3|undefined,targetY:number|undefined,tracking=0,changedCue=0,drift=0,samples=0;
  for(let n=0;n<400;n++){
    const keys={...EMPTY_INPUT};
    if(targetY!==undefined)keys.y=moveToward(targetY-p.y);
    sim.update(dt,keys);
    const frame=sim.snapshot,points=frame.zones.filter(z=>z.owner===actor.uid&&z.kind==='tell-bolt');
    if(points.length&&!lanes.length){
      lanes=points.map(z=>({...z}));
      const centre=lanes[(lanes.length-1)/2];
      const ux=Math.abs(centre.targetX!-centre.x)/Math.hypot(centre.targetX!-centre.x,(centre.targetY!-centre.y)*1.45);
      const rows=lanes.map(z=>lineY(z,p.x));
      const lower=Math.min(...rows)-53,upper=Math.max(...rows)+53;
      targetY=safe?(upper<=561?upper:lower):lineY(centre,p.x)+22/(1.45*ux);
    }
    for(const point of points){
      const marked=lanes.find(z=>z.id===point.id);
      if(marked&&[point.x,point.y,point.originZ,point.targetX,point.targetY].join()!==
          [marked.x,marked.y,marked.originZ,marked.targetX,marked.targetY].join())changedCue++;
    }
    for(const shot of frame.projectiles.filter(v=>v.owner===actor.uid)){
      const velocity=[shot.vx,shot.vy].join(),before=velocities.get(shot.id);samples++;
      if(before&&velocity!==before)tracking++;
      velocities.set(shot.id,velocity);
      drift=Math.max(drift,Math.min(...lanes.map(z=>Math.abs(cross(z,shot)))));
    }
    for(const e of sim.drainEvents()){
      if(e.moveId!==move.id||e.actorId!==actor.uid)continue;
      if(e.type==='projectile'&&e.phase==='release'){
        releases.push(e);
        if(!emitter){
          const art=foeModel(actor,foeClip(actor,nativeFoe(actor)??monsterId(actor)),0);
          emitter={x:actor.x+(art.emit[0]-art.origin[0])*art.scale*actor.dir*art.facing,
            y:actor.y,z:actor.z+(art.origin[1]-art.emit[1])*art.scale};
        }
      }
      if(e.type==='hit'&&e.targetId===p.uid)contacts.push(e);
    }
    if(releases.length&&frame.time>releases[0].time+1.73)break;
  }
  const r={lanes,emitter,releases,contacts,tracking,changedCue,drift,samples,velocities};
  sim.dispose();return r;
}

describe('枯弦箭和钟圣三箭：预告中心、画中发射口、实际固定射速同源',()=>{
  it.each([['cinderbow',false,false,15],['cinderbow',true,true,15],['bellsaint',false,false,24],['bellsaint',true,true,24]] as const)(
    '%s 镜像=%s 斜线=%s：射击不追踪，贴外沿与完全出包络的结果不同',(id,mirror,diagonal,damage)=>{
      const near=trace(id,mirror,diagonal,false),safe=trace(id,mirror,diagonal,true),count=id==='bellsaint'?3:1;
      expect(near.lanes).toEqual(safe.lanes);expect(near.lanes).toHaveLength(count);
      for(const r of [near,safe]){
        expect(r.releases).toHaveLength(count);expect(r.velocities.size).toBe(count);expect(r.samples).toBeGreaterThan(30);
        expect(r.tracking).toBe(0);expect(r.changedCue).toBe(0);expect(r.drift).toBeLessThan(1e-7);
        for(const launch of r.releases){
          expect([launch.x,launch.y,launch.z]).toEqual([r.lanes[0].x,r.lanes[0].y,r.lanes[0].originZ]);
          expect([launch.x,launch.y,launch.z]).toEqual([r.emitter?.x,r.emitter?.y,r.emitter?.z]);
        }
      }
      expect(near.contacts).toHaveLength(1);expect(near.contacts[0].amount).toBe(damage);
      const hit=near.contacts[0],foot={x:hit.targetX!,y:hit.targetY!};
      // Landing-foot distance is not the arrow center. The actual hit point
      // must stay on one locked ray; the old narrow visual cannot define damage.
      expect(Math.min(...near.lanes.map(z=>Math.abs(cross(z,foot))))).toBeGreaterThan(11);
      expect(Math.min(...near.lanes.map(z=>Math.abs(cross(z,{x:hit.x!,y:hit.y!}))))).toBeLessThan(1e-7);
      expect(safe.contacts).toHaveLength(0);
    });
});
