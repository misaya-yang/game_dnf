import type {ActorViewState,Direction,ProjectileViewState,Vec3,ZoneViewState} from '../../shared/types';
import {body,shotEntry} from './collision';
import {laneDistance,radialContactRadius} from './groundGeometry';
import {clamp} from './motions';
import {direction,foot,palettes,type Arena,type Hit} from './model';
import {flightPoint,lanceArrowContact,type FlightSlice} from './lanceClash';

export interface ShotOptions {
  kind:string; origin:Vec3; face:Direction; speed:number; range:number; radius:number; pierce?:number;
  target?:ActorViewState; aim?:Vec3; cruiseZ?:number; spread?:number; homing?:boolean; returning?:boolean; recallOnly?:boolean; returnOnly?:boolean;
  splash?:number; color?:string; manualLane?:true; hit:Hit; alreadyHit?:string;
  cover?:{targets:()=>ActorViewState[]; entry:(e:ActorViewState,from:Vec3,to:Vec3,r:number)=>number; contact:(e:ActorViewState,point:Vec3)=>void};
}
export function shotVelocity(s:ShotOptions){
  const focus=s.aim??(s.target?{x:s.target.x,y:s.target.y,z:s.target.z+52}:undefined);
  const flight=Math.max(.09,Math.abs((focus?.x??s.origin.x+s.range*s.face)-s.origin.x)/s.speed);
  return {x:s.face*s.speed,y:(focus?clamp((focus.y-s.origin.y)/flight,-355,355):0)+(s.spread||0),
    z:focus?clamp((focus.z-s.origin.z)/flight,-425,425):s.cruiseZ!==undefined?(s.cruiseZ-s.origin.z)*s.speed/98:0};
}
interface Shot {view:ProjectileViewState; spec:ShotOptions; vz:number; seen:Set<string>; left:number; back:boolean; cutArrow?:true}
interface FieldOptions {
  kind:string; owner:ActorViewState; x:number; y:number; radius:number; depth:number; element:string; dir:Direction;
  delay:number; duration:number; count?:number; interval?:number; color?:string; safe?:boolean;
  width?:number; originZ?:number; endX?:number; endY?:number; move:string; boltFootprint?:ZoneViewState['boltFootprint']; beamRear?:number;
  pulse?:(beat:number)=>void; every?:(dt:number,progress:number)=>void; cancel?:()=>boolean;
}
interface Field {view:ZoneViewState; spec:FieldOptions; age:number; next:number; beat:number}
export class Effects {
  private serial=0;
  private shots:Shot[]=[];private fields:Field[]=[];
  private terminalRings:ZoneViewState[]|undefined;
  constructor(private arena:Arena){}
  get projectiles(){return this.shots.map(s=>s.view);}
  get zones(){return this.fields.map(s=>s.view);}
  get terminalEnemyRings(){return this.terminalRings;}
  nearest(owner:ActorViewState,range:number,depth:number,origin:Vec3=owner,face:Direction=owner.dir,accept?:(target:ActorViewState)=>boolean):ActorViewState|undefined{
    let result:ActorViewState|undefined,best=Infinity;
    for(const e of owner.team==='enemy'?[this.arena.player]:this.arena.enemies){
      const dx=(e.x-origin.x)*face,dy=Math.abs(e.y-origin.y);
      if(e.dead||dx< -22||dx>range+18||dy>depth||accept&&!accept(e))continue;
      const score=Math.max(dx,0)+dy*1.6;if(score<best){best=score;result=e;}
    }
    return result;
  }
  radial(x:number,y:number,radius:number,height:number,hit:Hit,exclude?:ActorViewState){
    const targets=hit.attacker.team==='player'?this.arena.enemies:[this.arena.player];
    for(const e of targets){
      if(e===exclude||e.dead||e.z>height||laneDistance(e,{x,y})>radialContactRadius(radius,e.boss))continue;
      this.arena.hit(e,{...hit,dir:direction(e.x-x,hit.dir),point:{x:e.x,y:e.y,z:e.z+44}});
    }
  }
  beam(origin:Vec3,dir:Direction,range:number,depth:number,hit:Hit,height=72){
    const targets=hit.attacker.team==='player'?this.arena.enemies:[this.arena.player];
    for(const e of targets){
      const dx=(e.x-origin.x)*dir,z=origin.z+height,hull=body(e);
      if(e.dead||dx< -hull.x||dx>range+hull.x||Math.abs(e.y-origin.y)>depth+(e.boss?10:0)||z<e.z-10||z>e.z+hull.height+10)continue;
      this.arena.hit(e,{...hit,point:{x:origin.x+dir*clamp(dx-hull.x,0,range),y:clamp(e.y,origin.y-depth,origin.y+depth),z}});
    }
  }
  shoot(s:ShotOptions){
    const point=s.origin,travel=s.range/s.speed,target=s.target,v=shotVelocity(s);
    const view:ProjectileViewState={...point,id:++this.serial,owner:s.hit.attacker.uid,team:s.hit.attacker.team,
      kind:s.kind,element:s.hit.element,vx:v.x,vy:v.y,radius:s.radius,life:travel,duration:travel,dir:s.face,
      color:s.color||palettes[s.hit.element]||palettes.arcane,targetId:target?.uid,returning:false,
      ...(s.manualLane?{manualLane:true}:{}),
      ...(s.returnOnly?{committedReturn:true}:{}),
      ...(s.hit.move==='mage_spark'?{starterFire:'spark'}:s.hit.move==='cinder_bolt'?{starterFire:'cinder'}:{}),
      ...(s.hit.move==='rime_bolt'?{starterRimeNeedle:true}:{}),
      ...(s.hit.move==='reed_wave'?{starterReedWave:true}:{}),
      ...(s.hit.move==='returning_wave'&&s.returning&&s.kind==='wave'?{steerableReturn:true}:{}),};
    this.shots.push({view,spec:s,vz:v.z,seen:new Set(s.alreadyHit===undefined?undefined:[s.alreadyHit]),left:s.pierce??1,back:false});
    // The fan at the staff mouth reads the shot that actually left, not
    // the nominal target (which may have been abandoned or velocity-clamped).
    const cinderSlope=s.hit.move==='cinder_bolt'?(v.y-v.z)/Math.abs(v.x):undefined;
    const data=s.manualLane||s.returnOnly||cinderSlope!==undefined
      ?{...(s.manualLane?{manualLane:true}:{}),...(s.returnOnly?{committedReturn:true}:{}),
        ...(cinderSlope!==undefined?{projectedSlope:cinderSlope}:{})}:undefined;
    this.arena.emit('projectile',{...point,kind:s.kind,moveId:s.hit.move,actorId:view.owner,dir:s.face,element:s.hit.element,phase:'release',
      targetX:s.aim?.x??target?.x??point.x+s.face*s.range,targetY:s.aim?.y??target?.y??point.y,color:view.color,...(data?{data}:{})});
  }
  zone(s:FieldOptions){
    const view:ZoneViewState={id:++this.serial,owner:s.owner.uid,team:s.owner.team,kind:s.kind,element:s.element,x:s.x,y:s.y,
      radius:s.radius,width:s.width??s.radius*2,depth:s.depth,originZ:s.originZ,dir:s.dir,life:s.duration,duration:s.duration,delay:s.delay,
      progress:0,active:s.delay<=0,safe:s.safe,...(s.boltFootprint?{boltFootprint:s.boltFootprint}:{}),...(s.beamRear!==undefined?{beamRear:s.beamRear}:{}),color:s.color||palettes[s.element]||palettes.physical,targetX:s.endX,targetY:s.endY};
    this.fields.push({view,spec:s,age:0,next:s.delay,beat:0});
    this.arena.emit('zone',{x:s.x,y:s.y,z:s.originZ,moveId:s.move,actorId:s.owner.uid,kind:s.kind,phase:'mark',radius:s.radius,
      targetX:s.endX??s.x,targetY:s.endY??s.y,color:view.color,element:s.element,duration:s.duration});
    return view;
  }
  private slice(shot:Shot,dt:number):FlightSlice{
    const b=shot.view,full=Math.min(dt,b.life),floor=shot.spec.cruiseZ;
    let vz=shot.vz;
    if(floor!==undefined&&(floor-b.z)*(floor-b.z-vz*full)<=0)vz=(floor-b.z)/full;
    const wall=b.vx>0?(this.arena.width-18-b.x)/b.vx:(18-b.x)/b.vx;
    return {from:foot(b),velocity:{x:b.vx,y:b.vy,z:vz},seconds:Math.max(0,Math.min(full,wall))};
  }
  private clashLance(dt:number){
    const lances=this.shots.filter(l=>l.view.life>0&&l.left>0&&!l.cutArrow&&l.spec.hit.move==='ember_lance'&&l.view.team==='player');
    if(!lances.length)return;
    const arrows=this.shots.filter(a=>a.view.life>0&&a.view.kind==='enemy-bolt'&&a.spec.hit.move==='cinderbow-0');
    if(!arrows.length)return;
    const candidates=[];
    for(const lance of lances)for(const arrow of arrows){
      const l=this.slice(lance,dt),a=this.slice(arrow,dt);
      const time=lanceArrowContact(l,a,lance.view.radius+arrow.view.radius);
      if(!Number.isFinite(time))continue;
      const lpos=flightPoint(l,time),apos=flightPoint(a,time);
      candidates.push({time,lance,arrow,l,a,lpos,apos});
    }
    // Check both physical routes before consuming anything. A body or an
    // authored cleaver can be first this beat and keeps that precedence.
    for(const {lance,arrow,l,a,lpos,apos} of candidates.sort((a,b)=>a.time-b.time||a.arrow.view.id-b.arrow.view.id||a.lance.view.id-b.lance.view.id)){
      if(lance.cutArrow||lance.view.life<=0||arrow.view.life<=0)continue;
      if(this.arena.enemies.some(e=>!e.dead&&!lance.seen.has(e.uid)&&Number.isFinite(shotEntry(l.from,lpos,e,lance.view.radius))))continue;
      const cover=arrow.spec.cover,hero=this.arena.player;
      if(!hero.dead&&!arrow.seen.has(hero.uid)&&Number.isFinite(shotEntry(a.from,apos,hero,arrow.view.radius))
        ||cover?.targets().some(e=>!e.dead&&Number.isFinite(cover.entry(e,a.from,apos,arrow.view.radius))))continue;
      lance.cutArrow=true;arrow.view.life=0;
      if(--lance.left<=0)lance.view.life=0;
      const point={x:(lpos.x+apos.x)/2,y:(lpos.y+apos.y)/2,z:(lpos.z+apos.z)/2};
      this.arena.emit('action',{...point,actorId:lance.view.owner,targetId:arrow.view.owner,moveId:'ember_lance',
        phase:'intercept',kind:'lance-clash',element:'sword',dir:lance.view.dir,
        data:{arrow:arrow.view.id,lance:lance.view.id,remainingPierce:lance.left}});
    }
  }
  /** A live arrow must physically be on the visible, already established
   * three-dimensional wire. Called after flight/body checks, never backdated. */
  takeFrostWireArrow(from:Vec3,to:Vec3):ProjectileViewState|undefined{
    const lane=1.65,dx=to.x-from.x,dy=(to.y-from.y)*lane,dz=to.z-from.z;
    const length=dx*dx+dy*dy+dz*dz;
    if(length<1)return;
    let first:Shot|undefined,best=Infinity;
    for(const shot of this.shots){
      const b=shot.view;
      if(b.life<=0||b.team!=='enemy'||b.kind!=='enemy-bolt'||shot.spec.hit.move!=='cinderbow-0')continue;
      const x=b.x-from.x,y=(b.y-from.y)*lane,z=b.z-from.z;
      const t=(x*dx+y*dy+z*dz)/length;
      // Leave bodies at either end to the existing target/hit logic.
      if(t<.12||t>.88||t>=best||Math.hypot(x-dx*t,y-dy*t,z-dz*t)>b.radius)continue;
      first=shot;best=t;
    }
    if(!first)return;
    this.shots=this.shots.filter(shot=>shot!==first);
    return first.view;
  }
  update(dt:number){
    this.terminalRings=undefined;
    this.clashLance(dt);
    for(const shot of this.shots){
      if(shot.view.life<=0)continue;
      const s=shot.spec,b=shot.view,from=foot(b);
      const target=shot.back?s.hit.attacker:(s.homing?(s.target&&!s.target.dead?s.target:this.nearest(s.hit.attacker,s.range,160,b,b.dir)):undefined);
      if(target){
        const dx=target.x-b.x,dy=target.y-b.y,dz=target.z+(shot.back?68:52)-b.z,dist=Math.hypot(dx,dy,dz)||1;
        b.vx=dx/dist*s.speed;b.vy=dy/dist*s.speed;shot.vz=dz/dist*s.speed;b.dir=direction(dx,b.dir);
        if(shot.back&&dist<=s.speed*dt+4)b.life=Math.min(b.life,dist/s.speed);
      }
      const flight=Math.max(0,Math.min(dt,b.life));b.x+=b.vx*flight;b.y+=b.vy*flight;b.z+=shot.vz*flight;b.life-=dt;
      if(!target&&!shot.back&&s.cruiseZ!==undefined&&(s.cruiseZ-from.z)*(s.cruiseZ-b.z)<=0){b.z=s.cruiseZ;shot.vz=0;}
      b.rotation=Math.atan2(b.vy-(flight>0?(b.z-from.z)/flight:0),b.vx);
      if(b.starterReedWave&&!shot.back)for(const e of this.arena.enemies){
        if(e.dead||e.boss||e.tier==='elite'||e.elite||e.z>86)continue;
        const rel=(e.x-b.x)*b.dir,dy=b.y-e.y;
        if(rel>=-34&&rel<=142&&Math.abs(dy)<=108)e.vy=clamp(e.vy*.62+dy*8,-430,430);
      }
      const candidates=s.hit.attacker.team==='player'?this.arena.enemies:[this.arena.player,...(s.cover?.targets()??[])];
      // A deliberate recall has no outbound hit; ordinary Swallow has no return hit.
      if(shot.back?!s.recallOnly:!s.returnOnly){
        const contacts=candidates.filter(e=>!e.dead&&!shot.seen.has(e.uid)).map(e=>({e,t:s.cover&&e.team===s.hit.attacker.team?s.cover.entry(e,from,b,b.radius):shotEntry(from,b,e,b.radius)}))
          .filter(v=>Number.isFinite(v.t)).sort((a,c)=>a.t-c.t);
        for(const {e,t} of contacts){
          const point={x:from.x+(b.x-from.x)*t,y:from.y+(b.y-from.y)*t,z:from.z+(b.z-from.z)*t};
          // A projectile can carry an authored cover rule. Its same swept
          // contact order still decides whether the fighter or the cover is hit first.
          if(s.cover&&e.team===s.hit.attacker.team){s.cover.contact(e,point);Object.assign(b,point);b.life=0;break;}
          const enemyBolt=b.team==='enemy'&&b.kind==='enemy-bolt'?b.id:undefined;
          const landed=this.arena.hit(e,{...s.hit,point,dir:b.dir,amount:s.hit.amount*(shot.back?.78:1),
            ...(enemyBolt===undefined?{}:{enemyBolt})});
          if(!landed)continue;
          shot.seen.add(e.uid);
          if(s.splash){this.arena.emit('zone',{...point,moveId:s.hit.move,actorId:b.owner,phase:'burst',element:s.hit.element,radius:s.splash,kind:'burst'});this.radial(e.x,e.y,s.splash,e.z+125,{...s.hit,amount:s.hit.amount*.67},e);}
          if(--shot.left<=0){Object.assign(b,point);b.life=0;break;}
        }
      }
      if(b.x<18||b.x>this.arena.width-18)b.life=0;
      if(b.life<=0&&s.returning&&!shot.back&&!s.hit.attacker.dead){
        shot.back=true;shot.seen.clear();shot.left=s.pierce??1;b.returning=true;b.life=b.duration=Math.max(.42,Math.hypot(s.hit.attacker.x-b.x,s.hit.attacker.y-b.y)/s.speed+.48);
        this.arena.emit('projectile',{...foot(b),moveId:s.hit.move,actorId:b.owner,phase:'return',kind:b.kind,element:b.element,
          ...(s.returnOnly?{data:{committedReturn:true}}:{})});
      }
    }
    this.shots=this.shots.filter(s=>s.view.life>0);
    for(const f of this.fields){
      const v=f.view,s=f.spec;if(s.cancel?.()){v.life=0;continue;}
      f.age+=dt;v.life=Math.max(0,s.duration-f.age);v.delay=Math.max(0,s.delay-f.age);
      v.active=f.age>=s.delay;v.progress=clamp((f.age-s.delay)/Math.max(.001,s.duration-s.delay),0,1);
      if(v.active)s.every?.(dt,v.progress);
      while(f.beat<(s.count??1)&&f.age+.000001>=f.next){
        f.beat++;f.next+=s.interval??s.duration;
        this.arena.emit('zone',{x:v.x,y:v.y,z:v.originZ,moveId:s.move,actorId:v.owner,phase:'pulse',kind:s.kind,
          radius:s.radius,element:s.element,color:v.color,data:{beat:f.beat}});
        s.pulse?.(f.beat);
        if(s.move==='bellsaint-rite'&&['ritual-ring','ritual-circle'].includes(s.kind)&&f.beat===(s.count??1))
          v.bellSounded=true;
      }
      // every() has just tested this final front. Keep its exact sample for
      // this tick's picture, but never leave it in the live field collection.
      if(v.team==='enemy'&&v.kind==='ring'&&v.active&&v.life===0&&f.age>=s.duration)
        (this.terminalRings??=[]).push({...v});
    }
    // A later field can break a foe after its earlier windup field has already
    // stepped. Reap that canceled warning now, before hitstop can display it.
    // Released attacks, armed hazards and the separate safe marks keep their
    // own lifetime; a live warning is never cleared just because a hit landed.
    this.fields=this.fields.filter(f=>f.view.life>0&&!(f.view.team==='enemy'&&
      f.view.kind.startsWith('tell-')&&f.view.delay>0&&f.spec.cancel?.()));
  }
  clear(){this.shots=[];this.fields=[];this.terminalRings=undefined;}
}
