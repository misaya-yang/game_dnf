import {describe,expect,it} from 'vitest';
import {mageClip,mageReleaseSocket,MAGE_HEIGHT,samplePaintedMage} from '../../src/game/animation/mageRig';
import {localSocket} from '../../src/game/animation/rigSheets';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {releaseArt} from '../../src/game/combat/Arts';
import {Effects} from '../../src/game/combat/Effects';
import {body,shotEntry} from '../../src/game/combat/collision';
import {actorBase,foot,type Action,type Arena,type Hit} from '../../src/game/combat/model';
import {forms} from '../../src/game/combat/motions';
import type {CombatEvent,Direction,SkillDefinition} from '../../src/shared/types';

const room=(dir:Direction,dx=25,dy=2,visual='melee',state:'normal'|'gone'|'screened'|'other-lane'|'air'='normal')=>{
  const p={...actorBase('player',350,445),team:'player' as const,classId:'mage' as const,dir};
  const foe={...actorBase('locked',p.x+dir*dx,p.y+dy),visualId:visual,dead:state==='gone',z:state==='air'?105:0};
  const neighbor={...actorBase('unrelated',p.x+dir*(state==='screened'?32:18),p.y+(state==='screened'?2:33)),visualId:'melee'};
  const book=currentLoadout(freshState('mage'));
  const spell:SkillDefinition={...book.skillDefinitions.find(s=>s.id==='cinder_bolt')!,id:'mage_riposte',name:'星锁裁决',effect:'beam',range:420,width:49,
    element:'lightning',power:3.4,burn:undefined,poiseDamage:undefined};
  const motion={...forms.heavy,id:'mage_riposte',startup:.08,travel:0,blade:undefined};
  const a:Action={motion,age:1/12,startedAt:0,direction:dir,start:foot(p),target:foot(foe),hit:false,released:true,targetUid:foe.uid,beat:0,
    hitIds:new Set(),previousSweep:-1,charge:0,releaseRequested:false,spell,rank:1,power:1,poise:105,chargeX:0,chargeY:0};
  const events:Array<Omit<CombatEvent,'id'|'time'>>=[],hits:Array<{who:string;hit:Hit}>=[];
  const arena:Arena={player:p,enemies:[foe,neighbor],width:1280,
    hit(target,hit){hits.push({who:target.uid,hit});hit.onHit?.(target,hit.point??foot(target));return true;},
    emit(type,e){events.push({...e,type});}};
  releaseArt(arena,new Effects(arena),a,book);
  const view={...p,action:{id:motion.id,name:spell.name,kind:spell.effect,phase:'active' as const,elapsed:a.age,startup:motion.startup,active:motion.active,
    recovery:motion.recovery,duration:motion.startup+motion.active+motion.recovery,dir,hit:a.hit,progress:.2,variant:a.variant}};
  const pose=samplePaintedMage(view,mageClip(view),0),socket=localSocket(pose,'emit',MAGE_HEIGHT);
  return {a,hits,events,arc:events.find(e=>e.phase==='arc'),pose,socket,foe,p};
};
describe('星锁裁决的贴身短掌只改展示与实际接触点，不改攻击选择或范围',()=>{
  it.each([[-1,'melee'],[1,'melee'],[-1,'shield'],[1,'shield']] as const)('近敌 %s %s：低掌画格与真实接触点同拍同位', (dir,visual)=>{
    const near=room(dir,25,2,visual),mid=room(dir,70,2,visual);
    expect(near.a.variant).toBe('compact');
    expect(near.pose).toMatchObject({sheet:{id:'charge'},index:1});
    expect(near.arc).toMatchObject({targetId:'locked',x:near.p.x+dir*near.socket.x,z:near.socket.z});
    expect(near.hits.map(h=>h.who)).toEqual(['locked']);
    expect(near.hits[0].hit.amount).toBe(mid.hits[0].hit.amount);
    expect(near.hits[0].hit.poise).toBe(mid.hits[0].hit.poise);
    const contact=near.hits[0].hit.point!;
    expect(contact).toMatchObject({x:near.arc!.x,y:near.arc!.y,z:near.arc!.z});
    expect(shotEntry(contact,contact,near.foe,0)).toBe(0);
    expect(Math.abs(near.arc!.x!-near.foe.x)).toBeLessThan(body(near.foe).x);
    expect(near.arc!.z!).toBeLessThan(mageReleaseSocket('mage_riposte').z-45);
  });
  it('75 以上与相邻但越道的目标保持原长掌；掩住贴身掌点的旁敌不改命中或选位',()=>{
    for(const x of [room(1,80),room(1,25,25),room(1,25,2,'melee','screened')]){
      expect(x.a.variant).toBeUndefined();
      expect(x.pose).toMatchObject({sheet:{id:'chain'},index:1});
      expect(x.arc).toMatchObject({targetId:'locked',x:x.p.x+x.socket.x,z:x.socket.z});
      expect(x.hits.map(h=>h.who)).toEqual(['locked']);
    }
  });
  it('自己的目标死在出手前，旁边还有人也不画假弧或兜底撞旁人',()=>{
    const x=room(1,25,2,'melee','gone');
    expect(x.a.variant).toBeUndefined();expect(x.arc).toBeUndefined();expect(x.hits).toHaveLength(0);
  });
  it('过高、超距和反向的目标保持原本失手边界',()=>{
    for(const x of [room(1,25,2,'melee','air'),room(1,373),room(1,-22)]){expect(x.hits).toHaveLength(0);expect(x.arc).toBeUndefined();}
  });
});
