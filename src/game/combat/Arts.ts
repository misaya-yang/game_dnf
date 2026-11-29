import type {ActorViewState,PlayerLoadout,SkillDefinition,Vec3,ZoneViewState} from '../../shared/types';
import {shotVelocity,type Effects} from './Effects';
import {mageReleaseSocket} from '../animation/mageRig';
import {bladeSample,releaseSocket} from '../animation/weaponGeometry';
import {between,body,laneDistance,shotEntry,shotGroundExtents} from './collision';
import {activeEnd,castMotion,clamp,forms,rootAt,type Motion} from './motions';
import {direction,foot,palettes,type Action,type Arena,type Hit} from './model';

const ashFuel=new WeakMap<ZoneViewState,{left:number;spent:boolean}>();

export function passive(book:PlayerLoadout,effect:string):number{
  if(book.passives[effect]!=null)return book.passives[effect];
  const s=book.skillDefinitions.find(v=>v.kind==='passive'&&v.effect===effect);
  return s?(book.skills[s.id]||0)*(s.bonus??s.power??0):0;
}
// The opening dash locks one real lane on its paid edge, not a target lock.
export const ashStepLane=(id:string,z:number,x:number,y:number)=>id==='ashen_step'&&z===0&&!x?Math.sign(y):0;
export function skillMotion(s:SkillDefinition,book:PlayerLoadout,air:boolean,cutLane=0):Motion{
  const effect=s.effect,id=s.id,haste=1-clamp(passive(book,'castHaste'),0,.40);
  const heavy=['meteor','beam','ultimate','plunge'].includes(effect)||s.style==='meteor';
  const m=castMotion(id,s.name,effect==='blink'?.046:effect==='ward'?.07:heavy?.20:.102,.086,heavy?.25:.17);
  m.reach=s.range??170;m.lane=s.width??35;m.poise=s.poiseDamage??34;m.power=s.power??1;
  if(effect==='slash'||effect==='launch'||effect==='thrust'){
    m.blade=effect==='launch'?'rise':effect==='thrust'?'thrust':'cut';m.travel=s.distance??(effect==='launch'?18:26);
    if(effect==='thrust'){m.reach=122;m.active=.25;}
    m.launch=s.launch;m.knock=58;
  }
  if(effect==='dash'){
    m.startup=.06;m.active=.245;m.recovery=.13;m.travel=s.distance??252;
    if(cutLane&&id==='ashen_step'){m.travel=Math.min(m.travel,192);m.name='斜掠步';}
  }
  if(effect==='spin'){m.startup=.08;m.active=(s.duration??.85)-m.startup;m.recovery=.12;}
  if(effect==='counter'){m.startup=.045;m.active=s.duration??.9;m.recovery=.17;}
  if(effect==='beam'){m.startup=.30;m.active=.16;}
  // The conductor is a quick, committed lane shot. Reading the primed target
  // before paying for chain lightning is a separate, slightly slower accent.
  if(id==='rime_bolt'){m.startup=.075;m.active=.075;m.recovery=.16;}
  if(id==='spark_chain'){m.startup=.145;m.active=.105;m.recovery=.145;}
  if(s.style==='dive'||effect==='plunge')m.landing=air;
  m.startup*=haste;m.recovery*=haste;
  return m;
}
export function skillHit(arena:Arena,a:Action,book:PlayerLoadout):Hit{
  const s=a.spell,rank=Math.max(0,a.rank-1),id=a.motion.id;
  const power=(s?.power??a.motion.power)*(1+(s?.rankPower??.22)*rank);
  const element=s?.element??(book.classId==='mage'?'arcane':'sword');
  const wave=s?.effect==='wave'||id==='sword_crescent';
  const p=arena.player,bonus=element==='fire'?passive(book,'elementPower'):0;
  return {attacker:p,move:id,element,amount:book.stats.attack*power*(1+bonus)*(wave?1+passive(book,'wavePower'):1)*a.power,
    dir:a.direction,poise:(s?.poiseDamage??a.motion.poise??28)*(1+.12*rank)*book.stats.poise,
    knock:a.motion.knock||36,launch:s?.launch??a.motion.launch,slam:a.motion.slam,
    heavy:a.motion.family==='heavy'||a.motion.heavyContact||s?.effect==='ultimate'||s?.effect==='meteor'||s?.style==='rupture'||s?.style==='meteor',burn:s?.burn,slow:s?.slow,
    piercesGuard:id===forms.heavy.id||s?.effect==='thrust'||s?.style==='rupture',onHit:()=>{a.hit=true;}};
}
export function showWardShell(fx:Effects,p:ActorViewState,s:SkillDefinition,dir=p.dir){
  const element=s.element??(s.classId==='mage'?'arcane':'sword');
  const zone=fx.zone({owner:p,dir,element,color:s.color||palettes[element],move:s.id,kind:'ward',x:p.x,y:p.y,radius:61,depth:34,delay:0,
    duration:p.statuses.wardTime,every:()=>{zone.x=p.x;zone.y=p.y;},cancel:()=>!(p.statuses.ward>0)});
}
export function releaseArt(arena:Arena,fx:Effects,a:Action,book:PlayerLoadout):void{
  const p=arena.player,s=a.spell;if(!s)return;
  const effect=s.effect,dir=a.direction,rankScale=1+.22*Math.max(0,a.rank-1),hit=skillHit(arena,a,book);
  const range=s.range??400,r=s.radius??115,n=s.hits??1,element=hit.element,color=s.color||palettes[element];
  const pos=foot(p),x=a.target.x,y=a.target.y,stamp={owner:p,dir,element,color,move:s.id};
  const toWorld=(p:{x:number;z:number})=>({x:pos.x+dir*p.x,y:pos.y,z:pos.z+p.z});
  const emitter=()=>toWorld(releaseSocket(s.id));
  if(s.id==='mage_riposte'){
    // A real parry opening binds the retaliation to its attacker. A forward
    // beam from the extended hand could skip a body already inside that hand.
    const foe=arena.enemies.find(e=>e.uid===a.targetUid&&!e.dead);
    if(!foe)return;
    const dx=(foe.x-pos.x)*dir;
    if(dx < -20||dx>370||Math.abs(foe.y-pos.y)>50||Math.abs(foe.z-pos.z)>100)return;
    let origin=emitter();
    const focus={x:foe.x,y:foe.y,z:foe.z+body(foe).height*.54};
    let entry=shotEntry(origin,focus,foe,0);
    if(!Number.isFinite(entry))return;
    if(dx>=0&&(origin.x-foe.x)*dir>0&&!Number.isFinite(shotEntry(origin,origin,foe,0))){
      // Only shorten an already valid response when the long palm has
      // passed the foe's center and the painted low palm actually touches it.
      const palm=toWorld(mageReleaseSocket(s.id,'compact'));
      if(Number.isFinite(shotEntry(palm,palm,foe,0))
        &&!arena.enemies.some(other=>other!==foe&&!other.dead&&Number.isFinite(shotEntry(palm,focus,other,0)))){
        a.variant='compact';origin=palm;entry=0;
      }
    }
    const point=between(origin,focus,entry);
    arena.emit('projectile',{...origin,actorId:p.uid,targetId:foe.uid,moveId:s.id,phase:'arc',kind:'riposte',
      targetX:focus.x,targetY:focus.y,element,color,data:{targetZ:focus.z}});
    arena.hit(foe,{...hit,point,knock:42,dir:direction(foe.x-pos.x,dir)});
    return;
  }
  if(a.motion.blade)return; // A launcher moves the player only after actual blade contact.
  if(effect==='dash')return;
  if(effect==='heal'){const amount=p.maxHp*((s.healFraction??.28)+(a.rank-1)*.04);p.hp=Math.min(p.maxHp,p.hp+amount);p.invulnerable=Math.max(p.invulnerable,.17);
    arena.emit('heal',{actorId:p.uid,moveId:s.id,amount,x:p.x,y:p.y});return;}
  if(effect==='ward'){p.statuses.ward=Math.max(p.statuses.ward||0,p.maxHp*(s.wardFraction??.18)*rankScale*(1+passive(book,'wardPower')));
    p.statuses.wardTime=s.duration??3.5;showWardShell(fx,p,s,dir);return;}
  if(effect==='counter'){p.statuses.guard=s.duration??.9;p.statuses.counter=hit.amount;return;}
  if(effect==='blink'){
    const dy=a.chargeY,dx=a.chargeX||(!dy?dir:0),norm=Math.hypot(dx,dy)||1,dist=s.distance??200;
    p.x=clamp(p.x+dist*dx/norm,42,arena.width-42);p.y=clamp(p.y+dist*.72*dy/norm,332,566);
    p.invulnerable=Math.max(p.invulnerable,s.invulnerable??.20);
    arena.emit('action',{...pos,actorId:p.uid,moveId:s.id,phase:'blink',targetX:p.x,targetY:p.y,element,
      ...(s.id==='rime_step'?{kind:'frost-step',radius:r,duration:.26,dir,data:{targetZ:p.z}}:{})});
    if(s.id==='rime_step'&&a.chargeX&&!a.chargeY&&a.start.z===0&&pos.z===0&&
      Math.abs(p.x-pos.x)>=70&&(pos.x-a.start.x)*a.chargeX>=6){
      // Actually walk into the blink through its windup to stake the frost
      // on a charge in flight. Sideways and taps keep the landing circle.
      // No extra pulse, draw-stage hit, or match from outside the path.
      const from={...pos,z:23},to={...foot(p),z:23};
      const crossed=arena.enemies.filter(e=>!e.dead&&!e.boss&&!e.elite&&!e.statuses.anchor&&e.z<=32&&
        e.action?.kind==='charge'&&e.action.phase==='active'&&laneDistance(e,p)>r+8)
        .map(e=>({e,t:shotEntry(from,to,e,0)}))
        .filter(q=>q.t>.12&&q.t<.89).sort((a,b)=>a.t-b.t);
      for(const {e,t} of crossed){
        const point=between(from,to,t),rush=e.action!;
        const stillOwed=Math.max(0,rush.duration-rush.elapsed);
        if(!arena.hit(e,{...hit,point,dir:direction(e.x-pos.x,dir)}))continue;
        // A real contact spends the crossing even when the shield holds.
        // Keep its guarded hit instead of also bursting at the landing. Only
        // an interrupted charge can earn the separate frost-cut receipt.
        if(!e.dead&&e.action===rush)return;
        // A stopped charge still owes its own recovery, not another stun.
        if(!e.dead)e.stagger=Math.max(e.stagger,stillOwed);
        arena.emit('action',{...point,actorId:p.uid,targetId:e.uid,moveId:s.id,phase:'mirror-cross',kind:'frost-step',dir,element});
        return;
      }
    }
    fx.radial(p.x,p.y,r,145,hit);return;
  }
  if(s.id==='ember_orb'&&a.chargeY&&!a.chargeX){
    // A pure lane chord plants the bead instead of launching a traveling orb.
    // Locks at release, never follows the caster or aims at a moving enemy.
    a.variant='ember-trap';
    const center={x:clamp(pos.x+dir*116,42,arena.width-42),y:clamp(pos.y+Math.sign(a.chargeY)*36,332,566)};
    const blast=s.splash??r,trigger=Math.min(62,blast*.55),delay=.40,duration=delay+1.05;
    let spent=false;
    const bead=fx.zone({...stamp,...center,kind:'ember-trap',radius:trigger,depth:trigger/1.65,width:2*blast,delay,duration,count:0,
      cancel:()=>spent||p.dead,every:()=>{
        if(spent||bead.life<=0)return; // Expiration alone is not a trigger.
        const contacts=arena.enemies.filter(e=>!e.dead&&e.z<=64&&laneDistance(center,e)<=trigger)
          .sort((a,b)=>laneDistance(center,a)-laneDistance(center,b));
        for(const e of contacts){
          const point={x:e.x,y:e.y,z:e.z+36};
          if(!arena.hit(e,{...hit,point,dir:direction(e.x-center.x,dir)}))continue;
          spent=true;bead.life=0;
          arena.emit('zone',{...center,actorId:p.uid,moveId:s.id,kind:'ember-trap',phase:'burst',element,color,radius:blast});
          fx.radial(center.x,center.y,blast,125,{...hit,amount:hit.amount*.67},e);
          return;
        }
      }});
    return;
  }
  // An already active mirror keeps its needle line, including its existing
  // protected diagonal read and timed straight follow-through.
  if(s.id==='rime_bolt'&&a.chargeY&&!a.chargeX&&a.start.z===0&&pos.z===0&&!a.variant&&!(p.statuses.wardTime>0)){
    a.variant='rime-fence'; // This body branch exists only once the real fence was accepted.
    // Put the ice into the ground, not a second projectile. The barricade
    // breaks on the first real low foot crossing after it has formed.
    const center={x:clamp(pos.x+dir*86,42,arena.width-42),y:clamp(pos.y+Math.sign(a.chargeY)*42,332,566)};
    const depth=55,delay=.10,life=1.18;
    let spent=false;
    const wall=fx.zone({...stamp,...center,kind:'ice-fence',radius:9,width:18,depth,delay,duration:life,count:0,
      cancel:()=>spent||p.dead,every:()=>{
        if(spent||wall.life<=0)return;
        const cuts=arena.enemies.filter(e=>!e.dead&&e.z<=34&&e.previous.x!==e.x)
          .map(e=>({e,f:(wall.x-e.previous.x)/(e.x-e.previous.x)}))
          .filter(({f})=>f>0&&f<=1).sort((a,b)=>a.f-b.f);
        for(const {e,f} of cuts){
          const y=e.previous.y+(e.y-e.previous.y)*f;
          if(Math.abs(y-wall.y)>wall.depth)continue;
          const point={x:wall.x,y,z:e.z+27};
          if(!arena.hit(e,{...hit,point,dir:direction(e.previous.x-center.x,dir)}))continue;
          spent=true;wall.life=0;
          arena.emit('zone',{...center,...point,actorId:p.uid,targetId:e.uid,moveId:s.id,kind:'ice-fence',phase:'shatter',dir,element});
          return;
        }
      }});
    return;
  }
  if(s.id==='cinder_bolt'&&a.chargeY&&!a.chargeX){
    // Explicit depth is a committed line, not a stronger soft-lock. Use
    // the same bolt and staff socket, with no target to steer the shot.
    const origin=emitter(),dropX=98,cruiseZ=pos.z+60;
    const aim={x:origin.x+dir*dropX,y:origin.y+Math.sign(a.chargeY)*dropX*.28,z:cruiseZ};
    fx.shoot({kind:effect,origin,face:dir,speed:s.speed??760,range,radius:10,pierce:Number(s.pierce??1),aim,cruiseZ,color,manualLane:true,hit});
    return;
  }
  if(s.id==='storm_lance'&&a.chargeY>0&&!a.chargeX&&a.start.z>=36&&pos.z>=36){
    // Plant a short, downward lance from the painted airborne staff. The
    // longer shot still levels off in the air, useful for fliers and range.
    a.variant='storm-lance-down'; // Only an actual release owns the follow-through.
    const origin=emitter(),speed=s.speed??980,cruiseZ=52;
    const drop=Math.max(98,(origin.z-cruiseZ)*speed/425);
    const aim={x:origin.x+dir*drop,y:origin.y,z:cruiseZ},pitchRange=Math.min(410,range);
    fx.shoot({kind:effect,origin,face:dir,speed,range:pitchRange,radius:10,
      pierce:Number(s.pierce??1),aim,cruiseZ,color,hit});
    arena.emit('action',{...origin,actorId:p.uid,moveId:s.id,phase:'lance-down',kind:'air-lance',dir,element,data:{range:pitchRange}});
    return;
  }
  if(['projectile','wave','bolt','fan','orb'].includes(effect)){
    const aimed=effect==='orb'||s.id==='cinder_bolt'||s.id.startsWith('mage_');
    let target=aimed?fx.nearest(p,range,74):undefined,origin=emitter(),projectileRange=range;
    const speed=s.speed??760,radius=effect==='orb'?20:effect==='wave'?17:10;
    if(s.id==='reed_wave'&&a.chargeY&&!a.chargeX){
      // A deliberate depth chord bends this one cut toward the next lane,
      // not toward a selected enemy. The long straight art keeps pierce,
      // power and the shallow contact of its painted blade.
      const slope=Math.sign(a.chargeY)*.44;
      const runway=Math.min(315,dir>0?arena.width-18-origin.x:origin.x-18,
        (slope>0?566-origin.y:origin.y-332)/Math.abs(slope));
      if(runway<=0)return;
      // Keep the same yaw near a clipped edge without reporting a destination
      // outside the arena. The cut does not follow a target after release.
      const flight=Math.max(.09,runway/speed);
      const aim={x:origin.x+dir*runway,y:origin.y+slope*runway,z:pos.z+50};
      fx.shoot({kind:'wave',origin,face:dir,speed,range:runway,radius:13,pierce:1,aim,
        spread:slope*(speed-runway/flight),color:'#afdde6',manualLane:true,hit:{...hit,amount:hit.amount*.83,knock:26}});
      return;
    }
    if(s.id==='cinder_bolt'&&a.chargeX===dir&&target&&(target.x-pos.x)*dir<0
      &&(target.x-origin.x)*dir+shotGroundExtents(target,radius).x<0){
      // Explicit turn + Q already names this direction. A rear body entirely
      // behind the painted muzzle cannot bend that forward shot off its lane
      // when another legal target actually occupies the lane.
      const sameLane=fx.nearest(p,range,74,pos,dir,e=>{
        const hull=shotGroundExtents(e,radius),dx=(e.x-origin.x)*dir;
        if((e.x-pos.x)*dir<0||dx+hull.x<0||Math.abs(e.y-origin.y)>hull.y)return false;
        const v=shotVelocity({kind:effect,origin,face:dir,speed,range,radius,target:e,hit});
        const flight=clamp(dir>0?arena.width-18-origin.x:origin.x-18,0,range)/speed;
        const end={x:origin.x+v.x*flight,y:origin.y+v.y*flight,z:origin.z+v.z*flight};
        return Number.isFinite(shotEntry(origin,end,e,radius));
      });
      if(sameLane)target=sameLane;
    }
    if(s.id==='mage_orb'&&target&&!target.boss&&!target.elite&&target.z<=32&&
      (target.x-pos.x)*dir>0&&laneDistance(target,pos)<=112&&a.start.z===0&&pos.z===0&&
      laneDistance(a.start,pos)<4&&!a.motion.travel){
      // Bracing a point-blank third spark gives it a grounded kick. The
      // same shot leaves from these exact feet before the recoil starts.
      // Throwing at range, moving or casting in air keeps the normal root.
      const distance=Math.min(38,dir>0?pos.x-38:arena.width-38-pos.x);
      const remaining=1-rootAt({...a.motion,travel:1},a.age);
      if(distance>0&&remaining>.12){
        a.motion={...a.motion,travel:-distance/remaining};
        arena.emit('action',{...pos,actorId:p.uid,moveId:s.id,phase:'orb-recoil',kind:'root-recoil',dir,amount:distance});
      }
    }
    if(s.id==='mage_spark'){
      const compact=toWorld(mageReleaseSocket(s.id,'compact'));
      let close:ActorViewState|undefined,best=Infinity;
      for(const e of arena.enemies){
        const dx=(e.x-pos.x)*dir,dy=Math.abs(e.y-pos.y);
        if(e.dead||dx<0||dx>55||dy>22||Math.abs(e.z-pos.z)>40)continue;
        // Check the same ordinary bolt flight and hull, with the same radius.
        // Nothing turns after launch or applies damage merely for being near.
        const v=shotVelocity({kind:effect,origin:compact,face:dir,speed,range,radius,target:e,hit});
        const ahead={x:compact.x+v.x*.09,y:compact.y+v.y*.09,z:compact.z+v.z*.09};
        const cost=laneDistance(pos,e);
        if(cost<best&&Number.isFinite(shotEntry(compact,ahead,e,radius))){best=cost;close=e;}
      }
      if(close){
        a.variant='compact';target=close;
        projectileRange+=(origin.x-compact.x)*dir; // keep the same world-space end, not a longer spell
        origin=compact;
      }
    }
    let edgeContact:string|undefined;
    if(s.id==='reed_wave'||s.id==='sword_crescent'){
      // The detached wave still spawns at the original painted sword tip.
      // A foe already behind that emitter can only take a shallow blade cut
      // if the forward steel on this exact pose physically reaches its body.
      const blade=bladeSample(s.id,0);
      const h=toWorld({x:blade.handX,z:blade.handZ}),tip=toWorld({x:blade.tipX,z:blade.tipZ});
      const guard=between(h,tip,.22);
      const near=arena.enemies
        .filter(e=>!e.dead&&(e.x-pos.x)*dir>=0&&(origin.x-e.x)*dir>body(e).x+radius)
        .map(e=>({e,t:shotEntry(guard,tip,e,3)}))
        .filter(q=>Number.isFinite(q.t)).sort((l,r)=>l.t-r.t);
      for(const {e,t} of near){
        const steel={hand:guard,tip};
        if(arena.hit(e,{...hit,point:between(guard,tip,t),bladeSweep:{from:steel,contact:steel,to:steel},
          amount:hit.amount*.60,poise:hit.poise*.65,knock:18})){
          edgeContact=e.uid;
          break;
        }
      }
    }
    const wingContacts=s.id==='glacier_fan'?new WeakMap<ActorViewState,number>():undefined;
    for(let i=0;i<n;i++){
      const col=i-(n-1)/2;
      const shotHit={...hit,amount:hit.amount/n,poise:hit.poise/n};
      if(wingContacts)shotHit.onHit=(e,point)=>{
        a.hit=true;
        if(e.definitionId!=='moth'||e.boss||e.elite||e.hp<=0)return;
        const first=wingContacts.get(e);
        // Space determines overlap. A wing first reached during a committed
        // attack can't be tagged as free by the second pellet after a recoil.
        if(first===undefined){wingContacts.set(e,!e.action&&e.z>24?i:-1);return;}
        if(first<0||first===i||e.action||e.z<=24)return;
        wingContacts.set(e,-1);
        // The old frost layer is the hold's lifetime. Do not change height,
        // ordinary recoil, close attacks, or any already released dive.
        e.statuses.fanWingFrost=hit.slow??0;
        arena.emit('action',{...point,actorId:p.uid,targetId:e.uid,moveId:s.id,phase:'wing-catch',kind:'ice-wing',element,dir});
      };
      if(s.style==='hook')shotHit.onHit=(e,point)=>{
        // Steel still hits if its owner was interrupted during flight, but
        // only a standing owner can hold a loaded Ember Hook. A successful
        // guard/evade or an ordinary follow-up is not forced loss of footing.
        const lostAnchor=()=>s.id==='ember_hook'&&(p.dead||p.stagger>0||p.statuses.down>0||p.statuses.stand>0);
        a.hit=true;if(e.boss||e.dead||lostAnchor())return;
        const old=foot(e),anchorY=p.y;
        const lean=Math.sign(a.chargeY),ledge=lean>0?566-p.y:p.y-332;
        const canPlant=!p.dead&&(!p.action||p.action.id===s.id)&&p.stagger<=0&&p.z===0;
        const side=s.id==='ember_hook'&&e.definitionId==='bellpilgrim'&&a.start.z===0&&lean&&!a.chargeX&&canPlant&&ledge>=18
          ?lean*Math.min(36,ledge):0;
        // A planted side pull keeps the shield farther out. It does not
        // lengthen the shot, move on a miss, or make the player invulnerable.
        const reach=side?clamp((old.x-p.x)*dir,68,117):68;
        const anchorX=clamp(p.x+dir*reach,44,arena.width-44);
        let planted=!!side,traveled=0,last=0;
        // Only a real hook pull on the two early physical shield foes
        // holds the existing visible off-balance response long enough to follow.
        const shieldTug=e.definitionId==='rootguard'||e.definitionId==='bellpilgrim';
        e.stagger=Math.max(e.stagger,shieldTug?.42:.22);
        const end={...point};
        const link=fx.zone({...stamp,kind:'tether',x:old.x,y:old.y,radius:0,depth:0,delay:0,duration:.16,
          every:(_dt,t)=>{
            const u=t*t*(3-2*t);
            if(planted){
              if(p.stagger>0||p.dead||p.z!==0||p.action&&p.action.id!==s.id)planted=false;
              else{
                const prev=p.y;p.y=clamp(p.y+side*(u-last),332,566);traveled+=p.y-prev;
              }
              last=u;
            }
            e.x=old.x+(anchorX-old.x)*u;e.y=old.y+(anchorY+traveled-old.y)*u;
            end.x=point.x+(e.x-old.x);end.y=point.y+(e.y-old.y);end.z=point.z+(e.z-old.z);
          },cancel:()=>e.dead||lostAnchor()});
        link.tetherEnd=end;
      };
      fx.shoot({kind:s.style==='hook'?'hook':s.id==='ember_lance'?'lance':effect,origin,face:dir,speed,range:projectileRange,
        radius,pierce:Number(s.pierce??1),target,
        cruiseZ:target?undefined:pos.z+(effect==='wave'?50:60),spread:Math.tan(col*(s.spread??.15))*speed,
        splash:s.splash,returning:s.returning,color,hit:shotHit,alreadyHit:edgeContact});
    }return;
  }
  if(effect==='blades'){
    const source=emitter(),interval=s.interval??.15,recallRoute=s.id==='swallow_blades'&&a.chargeY<0&&!a.chargeX;
    fx.zone({...stamp,kind:'blades',x:pos.x,y:pos.y,radius:74,depth:40,delay:.04,duration:.08+interval*(n-1),count:n,interval,
      pulse:beat=>{
        const valid=arena.enemies.filter(e=>!e.dead&&Math.abs(e.x-pos.x)<range&&Math.abs(e.y-pos.y)<140&&((e.x-pos.x)*dir> -55));
        const target=valid[(beat-1)%Math.max(1,valid.length)];let from=source;
        let face=dir;
        if(target&&s.id==='needle_rain')from={x:target.x+(beat%3-1)*48,y:target.y+14,z:target.z+209};
        if(target&&s.id==='sword_recall'){from={x:target.x+dir*102,y:target.y+15,z:target.z+86};face=direction(-dir);}
        fx.shoot({kind:'blades',origin:from,face,speed:s.speed??690,range:recallRoute?306:range+100,radius:10,target:recallRoute?undefined:target,homing:!recallRoute,
          returning:s.id!=='needle_rain',recallOnly:s.id==='swallow_blades'&&!recallRoute,...(recallRoute?{returnOnly:true}:{}),hit:{...hit,amount:hit.amount/n*(s.id==='sword_recall'?.64:1),
            poise:hit.poise/n,onHit:e=>{a.hit=true;if(!e.boss&&s.pull)e.vx=clamp((p.x+dir*58-e.x)*3,-240,240);}}});
      }});return;
  }
  if(effect==='chain'){
    const source=emitter();
    const isSpark=s.id==='spark_chain';
    const isPrimed=(e:ActorViewState)=>isSpark&&e.statuses.slow>0&&e.statuses.skillFrost>0;
    const aimedAtCaster=(e:ActorViewState)=>{
      const draw=e.action;
      // Only the drawn-bow keyframe the player could have read before casting.
      // Actual ranged tells are locked at windup; do not invent a retargeting line.
      if(!isSpark||e.visualId!=='ranged'||e.boss||e.elite||e.invulnerable>0||!draw||draw.kind!=='bolt'||draw.phase!=='startup'
        ||draw.elapsed-a.age<draw.startup*.50||(e.x-pos.x)*dir<0||Math.abs(e.y-pos.y)>64||Math.abs(e.z-pos.z)>55)return false;
      return fx.zones.some(z=>{
        if(z.kind!=='tell-bolt'||z.owner!==e.uid||z.delay<=0||z.life<=0||z.targetX===undefined||z.targetY===undefined)return false;
        const dx=z.targetX-z.x;if(Math.abs(dx)<1)return false;
        const t=(pos.x-z.x)/dx;
        return t>=0&&t<=1&&Math.abs(pos.y-(z.y+(z.targetY-z.y)*t))<=body(p).y+z.radius*.55;
      });
    };
    let previous:ActorViewState|undefined,chargedRelay=false,finished=false,rayFacing=dir;
    const groundWire=isSpark&&a.start.z===0&&pos.z===0;
    let wire:{from:Vec3;to:Vec3}|undefined;
    const spendWire=()=>{
      if(!wire||!previous)return;
      const radius=r*(chargedRelay?1.30:1);
      // No free shield if the last relay has no live reachable recipient to spend.
      if(!arena.enemies.some(e=>!e.dead&&e!==previous&&laneDistance(previous!,e)<=radius))return;
      const arrow=fx.takeFrostWireArrow(wire.from,wire.to);
      if(!arrow)return;
      // A real arrow crossing a conducting arc drains the charge. Keep the
      // two real hits already made and give up the unused final relay.
      wire=undefined;finished=true;
      arena.emit('action',{...foot(arrow),actorId:p.uid,targetId:arrow.owner,moveId:s.id,
        phase:'intercept',kind:'frost-relay-arrow',element,color,dir,data:{arrow:arrow.id}});
    };
    const visited=new Set<string>(),interval=s.interval??.14;
    fx.zone({...stamp,kind:'chain',x,y,radius:r,depth:r*.55,delay:.016,duration:interval*n+.04,count:n,interval,
      every:groundWire?spendWire:undefined,pulse:beat=>{
      if(finished)return;
      wire=undefined; // No hidden field after the next real beat.
      const origin=previous?{x:previous.x,y:previous.y,z:previous.z+54}:source;
      const relay=!!previous&&chargedRelay,limit=previous?r*(relay?1.30:1):range;
      // When a valid drawn arrow and a conductor compete for the same opening
      // arc, a deliberate horizontal chord chooses the interruption. Neutral R
      // still spends the frost first. No aim or priority change on relay arcs.
      const bowFirst=beat===1&&isSpark&&a.chargeX===dir&&!a.chargeY;
      const nodes=arena.enemies.filter(e=>!e.dead&&e!==previous&&(previous||(e.x-pos.x)*dir>=-14)&&laneDistance(origin,e)<=limit)
        .map(e=>({e,primed:isPrimed(e),reacting:beat===1&&aimedAtCaster(e),dist:laneDistance(origin,e)}))
        .sort((a,b)=>Number(visited.has(a.e.uid))-Number(visited.has(b.e.uid))
          ||Number(bowFirst&&b.reacting&&!b.primed)-Number(bowFirst&&a.reacting&&!a.primed)
          ||Number(b.primed)-Number(a.primed)||Number(b.reacting)-Number(a.reacting)||a.dist-b.dist);
      // A pure depth chord asks for the opening arc in that lane, not
      // a different spell range. Lock the reference to the paid step so
      // walking during windup cannot turn a chosen side into the other one.
      const depth=beat===1&&groundWire&&!a.chargeX?Math.sign(a.chargeY):0;
      const side=depth?nodes.find(n=>n.e.invulnerable<=0&&(n.e.y-a.start.y)*depth>body(p).y+8):undefined;
      const node=side??nodes[0];if(!node){finished=isSpark;return;}
      const {e,primed,reacting}=node,intercept=!primed&&reacting?e.action?.id:undefined;
      const point={x:e.x,y:e.y,z:e.z+54};
      arena.emit('projectile',{...origin,targetX:point.x,targetY:point.y,actorId:p.uid,targetId:e.uid,moveId:s.id,phase:'arc',kind:'chain',element,color,
        data:{targetZ:point.z,primed,conducted:relay}});
      // The hand sets only the opening strike. A Spark relay arrives from
      // its actual previous node. A nearly vertical segment has no stable
      // horizontal side: retain the last readable tangent of this same arc.
      const dx=point.x-origin.x;
      if(isSpark&&Math.abs(dx)>1)rayFacing=direction(dx,rayFacing);
      const incoming=isSpark&&previous?rayFacing:hit.dir;
      const landed=arena.hit(e,{...hit,point,dir:incoming,amount:hit.amount*(n===1?1:beat===1?.55:.45/(n-1)),knock:12});
      if(intercept&&landed&&e.action?.id!==intercept){
        // Older fields have already updated this tick. Remove just this
        // canceled draw's still-pending tell before the impact frame freezes.
        for(const tell of fx.zones)
          if(tell.owner===e.uid&&tell.kind==='tell-bolt'&&tell.delay>0)tell.life=0;
        arena.emit('action',{...point,actorId:p.uid,targetId:e.uid,moveId:s.id,phase:'intercept',kind:'bow-cut',element,dir});
      }
      // Neither a basic attack's weak chill nor a rejected contact buys range.
      // This is one additional span, not an increased number of arcs or extra damage.
      chargedRelay=landed&&primed&&!isPrimed(e);
      if(isSpark&&!landed){finished=true;return;}
      previous=e;visited.add(e.uid);
      if(groundWire&&beat===2&&relay&&landed&&beat<n){
        wire={from:origin,to:point};
        spendWire();
      }
    }});return;
  }
  if(effect==='ultimate'){
    const times=[.14,.28,.43,.58,.75,.99,1.22],offsets=[-52,48,-30,32,0,0,0];
    arena.emit('action',{...pos,actorId:p.uid,moveId:s.id,phase:'formation',targetX:x,targetY:y,element});
    p.invulnerable=Math.max(p.invulnerable,.17);
    for(let i=0;i<times.length;i++){
      const final=i===5,wave=i===6,rad=wave?245:final?163:120,stage=wave?'shockwave':final?'finisher':'volley',cx=x+offsets[i]*dir;
      const struck=new Set<string>(),part={...hit,amount:hit.amount*(wave?.17:final?.305:.105),poise:hit.poise*(final?.40:.10),knock:wave?188:final?75:12};
      fx.zone({...stamp,kind:'awakening-'+stage,x:cx,y,radius:rad,depth:rad*.60,delay:times[i],duration:times[i]+(wave?.26:.14),
        pulse:()=>{arena.emit('action',{actorId:p.uid,moveId:s.id,phase:stage,x:cx,y,z:0,radius:rad,element});if(!wave)fx.radial(cx,y,rad,final?300:209,part);},
        every:wave?((_dt,t)=>{const reach=rad*t;for(const e of arena.enemies)if(!e.dead&&!struck.has(e.uid)&&e.z<135&&Math.abs(laneDistance(e,{x:cx,y})-reach)<40){struck.add(e.uid);arena.hit(e,part);}}):undefined});
    }
    fx.zone({...stamp,kind:'afterglow',x,y,radius:176,depth:93,delay:1.49,duration:1.68,pulse:()=>arena.emit('action',{actorId:p.uid,moveId:s.id,phase:'afterglow',x,y})});return;
  }
  if(effect==='beam'){
    const start=emitter(),count=Math.max(n,1),interval=.07;
    const endX=clamp(start.x+dir*range,18,arena.width-18),length=Math.abs(endX-start.x),depth=(s.width??40)*.62;
    fx.zone({...stamp,kind:'beam',x:start.x,y:start.y,originZ:start.z,radius:length,width:length,depth,endX,endY:start.y,
      delay:0,duration:interval*count+.05,count,interval,pulse:()=>fx.beam(start,dir,length,depth,{...hit,amount:hit.amount/count,poise:hit.poise/count},0)});return;
  }
  if(s.id==='grave_dive'){
    const outer=a.motion.landing?r:Math.round(r*.66),core=Math.round(outer*.39),spent=new Set<string>();
    const apply=(e:ActorViewState,amount:number,knock:number)=>{
      if(arena.hit(e,{...hit,amount:hit.amount*amount,poise:hit.poise*amount,knock,slam:a.motion.landing,heavy:true,
        dir:direction(e.x-pos.x,dir),point:{x:e.x,y:e.y,z:e.z+34}}))spent.add(e.uid);
    };
    // The central impact is immediate; a second front travels outward. One hit per target.
    for(const e of arena.enemies)
      if(!e.dead&&e.z<=108&&laneDistance(e,pos)<=core)apply(e,1,207);
    fx.zone({...stamp,kind:'plunge',x:pos.x,y:pos.y,radius:outer,depth:outer*.62,delay:0,duration:.185,
      every:(_dt,t)=>{
        const front=core+(outer-core)*t;
        for(const e of arena.enemies)
          if(!e.dead&&e.z<=72&&!spent.has(e.uid)&&laneDistance(e,pos)<=front)apply(e,.67,137);
      }});
    return;
  }
  if(s.id==='ice_spire'){
    const delay=s.delay??.28,struck=new Set<string>();
    fx.zone({...stamp,kind:'pillar',x,y,radius:r*.74,depth:r*.45,delay,duration:delay+.20,
      pulse:()=>fx.radial(x,y,r*.74,265,{...hit,amount:hit.amount*.68,poise:hit.poise*.64})});
    fx.zone({...stamp,kind:'ice-burst',x,y,radius:r,depth:r/1.65,delay:delay+.085,duration:delay+.36,
      every:(_dt,t)=>{
        const front=22+(r-22)*t;
        for(const e of arena.enemies)if(!e.dead&&!struck.has(e.uid)&&e.z<190&&Math.abs(laneDistance(e,{x,y})-front)<=29){
          if(arena.hit(e,{...hit,amount:hit.amount*.32,poise:hit.poise*.36,launch:undefined,knock:68,dir:direction(e.x-x,dir)}))struck.add(e.uid);
        }
      }});return;
  }
  const spin=effect==='spin',vortex=effect==='vortex'||effect==='storm',meteor=effect==='meteor'||s.style==='meteor';
  const self=spin||effect==='nova'||effect==='plunge'||s.style==='dive'||s.style==='rupture';
  // A sidestep out of a surrounding pack can leave the same well at
  // the ground just surrendered, but only if the forward well is empty
  // and the caster is actually walking into clear depth. Never steal a
  // valid ranged catch or draw enemies across the caster's escape line.
  // A loose opponent in the spell's reach can still flank the retreat;
  // only leave the well when it can collect the whole local pack.
  let leaveWell=false;
  if(s.id==='winter_well'&&a.start.z===0&&pos.z===0&&
    Math.abs(pos.y-a.start.y)>=8&&Math.abs(pos.y-y)-Math.abs(a.start.y-y)>=8){
    const side=Math.sign(pos.y-a.start.y),edge=r+12; // same live pull boundary
    let close=0,local=0,empty=true,clear=true;
    for(const foe of arena.enemies){
      if(foe.dead||foe.z>155)continue;
      if(laneDistance(foe,{x,y})<=edge)empty=false;
      if(foe.boss||foe.statuses.anchor)continue;
      const distance=laneDistance(foe,a.start);
      if(distance<=range)local++;
      if(distance>edge)continue;
      close++;
      if((foe.y-a.start.y)*side>8)clear=false;
    }
    leaveWell=empty&&clear&&close>=2&&close===local;
  }
  const center=self?pos:leaveWell?a.start:{x,y,z:0};
  let delay=s.delay??(meteor?.55:effect==='pillar'?.20:.018);
  if(s.id==='hearth_pillar'&&a.start.z===0&&pos.z===0){
    // Pressing into the living fire can trade its remaining area control for
    // the same column arriving sooner. No fuel from expired or remote fire.
    for(const field of fx.zones){
      const fuel=ashFuel.get(field);
      if(!fuel||fuel.spent||fuel.left<2||field.owner!==p.uid||!field.active||field.life<=0||
        [a.start,pos,center].some(q=>laneDistance(q,field)>field.radius)||
        laneDistance(a.start,field)-laneDistance(pos,field)<9)continue;
      fuel.spent=true;field.life=0;delay=Math.min(delay,.08);
      arena.emit('message',{...center,actorId:p.uid,moveId:s.id,phase:'burn-transfer',text:'借燎原火 · 火柱提前'});
      break;
    }
  }
  const fuel=s.id==='ash_carpet'?{left:n,spent:false}:undefined;
  const duration=Math.max(delay+.14,s.duration??delay+.20),interval=s.interval??(n>1?(duration-delay-.075)/(n-1):duration);
  const areaKind=s.style==='dive'?'plunge':s.style==='rupture'?'rupture':meteor?'meteor':effect;
  const zone=fx.zone({...stamp,kind:areaKind,x:center.x,y:center.y,radius:r,depth:r*.60,delay,duration,count:n,interval,
    cancel:spin?()=>p.action?.id!==s.id:fuel?()=>fuel.spent:undefined,
    every:dt=>{
      if(spin){zone.x=p.x;zone.y=p.y;}
      if(vortex){const pull=(s.pull??92)*dt;for(const e of arena.enemies){if(e.dead||e.boss||laneDistance(e,zone)>r+12)continue;
        e.x+=clamp(zone.x-e.x,-pull,pull);e.y+=clamp(zone.y-e.y,-pull*.70,pull*.70);}}
    },
    pulse:beat=>{
      if(fuel)fuel.left=n-beat;
      fx.radial(zone.x,zone.y,r,meteor||effect==='pillar'?285:155,{...hit,amount:hit.amount/n,
        poise:hit.poise/n,launch:s.launch||(s.style==='rupture'?115:0),slam:a.motion.landing,knock:vortex?0:spin&&beat<n?8:spin?175:95});
    }});
  if(fuel)ashFuel.set(zone,fuel);
}
