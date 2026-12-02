import {BELL_SCYTHE_ID,bellScytheBeat} from '../ai/bellChain';
import {committedReap,isReapingDouble,reapBeat,REAP_SWEEP} from '../ai/reapingBeat';
import type {ActorPose,ActorViewState,CombatConfig,Direction,EnemyAttackSpec,EnemyDefinition,EnemySpawn,Vec3,ZoneViewState} from '../../shared/types';
import {content,type BossDefinition} from '../../data/content';
import {EnemyDirector} from '../ai/EnemyDirector';
import {attackForBeat,BossGraphBrain,nextGraphBeat,type BeatRead,type GraphBeat,type GraphMove} from '../ai/BossMoveGraph';
import {capsLegacyFirstChapterCharge,clampLegacyWarningToRoomWall,insideMarkedGroundLane,isLaneRush,laneRushContact,planLaneRush,type LaneRush} from '../ai/charges';
import {aftershockTimeline,chainRitualRay,ritualTimeline} from '../ai/rituals';
import {Effects,shotVelocity,type ShotOptions} from './Effects';
import {foeClip,foeModel,foeReleaseSocket,monsterId,nativeFoe} from '../animation/foeRig';
import {body,laneDistance,shotGroundExtents,shotGroundLeg} from './collision';
import {ENEMY_NOVA_HALF_BAND,slamWarningAxes} from './groundGeometry';
import {actorBase,direction,foot,pose,type Arena,type Hit} from './model';
import {clamp} from './motions';

interface GraphActive {move:GraphMove;beat:GraphBeat;read:BeatRead;wall?:boolean}
interface GraphFight {brain:BossGraphBrain;readyAt:number;transitionUntil?:number;queued?:GraphActive}
interface Attack {graph?:GraphActive;spec:EnemyAttackSpec; age:number; start:Vec3; target:Vec3; dir:Direction; fired:boolean; contacts:Set<number>; active:boolean; landed:boolean; opening:boolean;rush?:LaneRush;laneEnd?:Pick<Vec3,'x'|'y'>;bolts?:ShotOptions[];trackRitualAim?:()=>void}
const DEFAULT_SLAM_RADIUS=95;
/** The painted axe interrupts an arrow, not an invisible inflated body box. */
function cleaverArrowEntry(e:ActorViewState,from:Vec3,to:Vec3,r:number){
  const m=foeModel(e,foeClip(e,nativeFoe(e)??monsterId(e)),0),dir=(e.action?.dir??e.dir)*m.facing,
    [hx,hz]=[e.x+(m.hand[0]-m.origin[0])*m.scale*dir,e.z+(m.origin[1]-m.hand[1])*m.scale],
    dx=(m.tip[0]-m.hand[0])*m.scale*dir,dz=(m.hand[1]-m.tip[1])*m.scale,len=dx*dx+dz*dz;
  const n=Math.max(1,Math.ceil(Math.hypot(to.x-from.x,(to.y-from.y)*1.65,to.z-from.z)/2));
  for(let i=0;i<=n;i++){
    const f=i/n,x=from.x+(to.x-from.x)*f-hx,y=(from.y+(to.y-from.y)*f-e.y)*1.65,z=from.z+(to.z-from.z)*f-hz;
    const u=clamp((x*dx+z*dz)/Math.max(.001,len),0,1);
    if(Math.hypot(x-u*dx,y,z-u*dz)<=r)return f;
  }
  return Infinity;
}

// The summoned diver's live strip shares the renderer's 1.45 depth
// projection and 30-unit half width. No hit before the start, past the
// drawn end, or in an unpainted flank; the old local contact must still hit.
function withinTideDiveTell(from:{x:number;y:number},to:{x:number;y:number},p:{x:number;y:number}){
  const dx=to.x-from.x,dy=(to.y-from.y)*1.45,L=Math.hypot(dx,dy);
  if(L<.001)return false;
  const x=p.x-from.x,y=(p.y-from.y)*1.45,along=(x*dx+y*dy)/L,across=(y*dx-x*dy)/L;
  return along>=-1e-6&&along<=L+1e-6&&Math.abs(across)<=30+1e-6;
}
const parryable=(s:EnemyAttackSpec)=>!s.unparryable&&['melee','charge','combo','bolt'].includes(s.kind);
export class Foes {
  readonly defs=new Map<string,BossDefinition>();private attacks=new Map<string,Attack>();
  private director:EnemyDirector;private serial=0;private nextFootstep=0;private time=0;
  private waiting:EnemySpawn[]=[];
  private graphFights=new Map<string,GraphFight>();
  private footsteps:Array<{x:number;y:number}>=[];
  private fallenCensers=new Set<ActorViewState>();
  constructor(private arena:Arena,private fx:Effects,private config:CombatConfig){
    this.director=new EnemyDirector(config.seed??1);
    if(config.waves){this.waiting=[...config.enemies].sort((a,b)=>a.pack-b.pack);this.nextWave();}
    else for(const spawn of config.enemies)this.spawn(spawn);
  }
  nextWave():number|undefined{
    const pack=this.waiting[0]?.pack;
    if(pack===undefined||this.arena.enemies.some(e=>!e.dead&&!e.statuses.temporary))return;
    while(this.waiting[0]?.pack===pack)this.spawn(this.waiting.shift()!);
    return pack;
  }
  get pendingWaves(){return this.waiting.length>0;}
  private spawn(s:EnemySpawn,temp=false){
    const a=actorBase(s.id,s.x,s.y),source=s.definition;
    const adapt=this.config.waves&&!s.authoredMoves;
    const d=adapt&&source.tier==='grunt'?{...source,poise:Math.min(20,source.poise),
      moves:source.moves.slice(0,1).map(m=>({...m,windupBounds:[.4,.6] as const}))}:
      adapt&&source.tier==='elite'?{...source,moves:source.moves.map((m,i)=>!i&&m.kind==='melee'?
        {...m,kind:'combo' as const,hits:2,interval:.39,active:.55,recovery:.79}:m)}:source;
    Object.assign(a,{name:d.name,definitionId:d.id,visualId:d.visualId,hp:d.hp,maxHp:d.hp,poise:d.poise,maxPoise:d.poise,
      boss:!!d.boss,elite:!!d.elite||!!s.chief,tier:d.tier,color:d.color,scale:d.scale||1,dir:-1,z:d.altitude||0});
    a.previous=foot(a);a.statuses.pack=s.pack;if(temp)a.statuses.temporary=1;
    this.defs.set(a.uid,d);this.arena.enemies.push(a);
    if(source.boss&&(source as BossDefinition).graph)this.createGraph(a.uid,(source as BossDefinition).graph!);
    return a;
  }
  private createGraph(uid:string,graph:NonNullable<BossDefinition['graph']>){
    const salt=Array.from(uid).reduce((n,c)=>Math.imul(n,31)+c.charCodeAt(0),1);
    this.graphFights.set(uid,{brain:new BossGraphBrain(graph,(this.config.seed??1)^salt),readyAt:.28});
  }
  notePlayer(signal:'dodge'|'heal',time:number){for(const fight of this.graphFights.values())fight.brain.note(signal,time);}
  executeWindow(a:ActorViewState):number{return this.defs.get(a.uid)?.graph?.executeTime??0;}
  private keepsHollowShieldRecovery(a:ActorViewState,m:Attack):boolean{
    return m.spec.id==='rootguard-0'&&m.opening&&!m.landed&&!a.dead&&
      a.uid.startsWith('hollow/')&&!this.config.training;
  }
  interrupt(a:ActorViewState,completed=false){
    const attack=this.attacks.get(a.uid);
    // The ordinary hit reaction doesn't make an already missed shield swing
    // reset its pose and suddenly re-block inside its announced opening.
    if(attack&&!completed&&this.keepsHollowShieldRecovery(a,attack))return;
    if(attack){attack.active=false;this.attacks.delete(a.uid);if(!completed)this.director.interrupt(a.uid);}
    if(!completed){const g=this.graphFights.get(a.uid);if(g)g.queued=undefined;}
    a.statuses.rootBound=0;a.action=null;
  }
  forget(uid:string){this.graphFights.delete(uid);this.defs.delete(uid);this.attacks.delete(uid);this.director.forget(uid);}
  reset(){for(const a of this.attacks.values())a.active=false;this.attacks.clear();this.director.reset();this.footsteps=[];this.nextFootstep=0;this.fallenCensers.clear();this.graphFights.clear();
    for(const [id,d] of this.defs)if(d.graph)this.createGraph(id,d.graph); }
  noteGroundThrustKill(a:ActorViewState){
    if(!this.config.training&&a.definitionId==='censer'&&a.uid.startsWith('choir/'))
      this.fallenCensers.add(a);
  }
  private resolveFallenCensers(){
    for(const a of this.fallenCensers){
      if(!a.dead||!(a.statuses.deathDrift>0)){this.fallenCensers.delete(a);continue;}
      if(a.x===a.previous.x||a.z>30)continue;
      const shell=body(a);
      for(const g of this.arena.enemies){
        if(g.dead||g.z>6||g.stagger>0||g.definitionId!=='bellpilgrim'||!g.uid.startsWith('choir/')||
          g.action?.id!=='bellpilgrim-1'||g.action.phase!=='startup')continue;
        const facing=g.action.dir,hull=body(g),x=(a.x-g.x)*facing,previous=(a.previous.x-g.x)*facing,
          edge=hull.x+shell.x;
        // Only the thrust's existing moving corpse may reach the planted
        // front edge. Mere adjacency, depth misses and late recoveries don't.
        if(previous<=edge||x>edge||x<0||Math.abs(a.y-g.y)>hull.y+shell.y)continue;
        this.fallenCensers.delete(a);
        this.interrupt(g);g.stagger=.52;g.statuses.opening=.52;pose(g,'hurt');
        const point={x:g.x+facing*hull.x,y:clamp(a.y,g.y-hull.y,g.y+hull.y),z:a.z+36};
        this.arena.emit('action',{...point,actorId:a.uid,targetId:g.uid,moveId:'ground_3',kind:'fallen-censer',phase:'shield-open',duration:.52,dir:facing});
        this.arena.emit('message',{...foot(g),actorId:g.uid,moveId:'ground_3',text:'倒炉撞盾 · 进身续斩'});
        break;
      }
    }
  }

  update(dt:number,time:number){
    this.time=time;this.resolveFallenCensers();
    if(time>=this.nextFootstep){
      const player=this.arena.player;this.footsteps.push({x:player.x,y:player.y});
      if(this.footsteps.length>7)this.footsteps.shift();
      this.nextFootstep=time+.33;
    }
    const threats=this.fx.zones;
    for(const a of this.arena.enemies.slice()){
      if(a.dead||a.statuses.anchor)continue;
      const def=this.defs.get(a.uid);if(!def)continue;
      const graph=this.graphFights.get(a.uid);
      const observation={time,dt,self:a,player:this.arena.player,allies:this.arena.enemies,width:this.arena.width,
        difficulty:this.config.difficulty,threats};
      this.director.observe(observation);
      if(def.boss&&a.phase===1&&(!(a.statuses.bossCollapse>0)||a.hp<=1)&&a.hp/a.maxHp<(def.phaseAt??.5)){
        if(graph&&def.graph){
          a.phase=2;this.interrupt(a);a.poise=a.maxPoise;
          graph.transitionUntil=time+def.graph.transition;graph.readyAt=graph.transitionUntil;
          a.invulnerable=Math.max(a.invulnerable,def.graph.transition);a.statuses.bossTransition=def.graph.transition;
          pose(a,'ritual');this.arena.emit('phase',{...foot(a),actorId:a.uid,phase:'2',kind:'boss-transition',
            duration:def.graph.transition,text:def.phaseName??'誓相更迭'});continue;
        }
        const keepRhythm=def.id==='rootwarden'||def.id==='bellsaint';
        // The early chapters' visible transformation is a pause in boss attacks,
        // not a hidden immunity gate. Preserve any already earned break or opening.
        a.phase=2;this.interrupt(a);a.stagger=keepRhythm?Math.max(a.stagger,a.statuses.opening||0,.68):.68;
        a.invulnerable=keepRhythm?0:.44;a.poise=a.maxPoise;
        pose(a,'ritual');this.arena.emit('phase',{...foot(a),actorId:a.uid,phase:'2',text:def.phaseName??'誓相更迭'});continue;
      }
      if(graph?.transitionUntil!==undefined){
        const remain=graph.transitionUntil-time;
        a.statuses.bossTransition=Math.max(0,remain);
        if(remain>1e-6){pose(a,'ritual');continue;}
        graph.transitionUntil=undefined;a.statuses.bossTransition=0;pose(a,'idle');
      }
      const m=this.attacks.get(a.uid);
      const reaction=a.statuses.down>0?'knockdown':a.stagger>0?'hurt':a.statuses.stand>0?'rise':undefined;
      if(reaction&&(!m||!this.keepsHollowShieldRecovery(a,m))){
        if(reaction!=='rise')this.interrupt(a);
        pose(a,reaction);continue;
      }
      // Show the real recoil while the original recovery clock keeps moving.
      if(m){this.actionStep(a,m,dt,reaction);continue;}
      const player=this.arena.player,distance=Math.hypot(player.x-a.x,(player.y-a.y)*1.6);
      const plan=graph&&time>=graph.readyAt?(graph.queued??graph.brain.choose(time,a.phase,distance)):undefined;
      if(graph){
        if(plan){
          graph.queued=undefined;this.startGraphBeat(a,plan,dt);continue;
        }
        // Approach when there is no viable node; the graph owns every commitment.
        const dx=player.x-a.x,dy=player.y-a.y;
        a.dir=direction(dx,a.dir);
        const moving=distance>114&&time>=graph.readyAt;
        if(moving){
          a.x=clamp(a.x+dx/(distance||1)*def.speed*dt,38,this.arena.width-38);
          a.y=clamp(a.y+dy/(distance||1)*def.speed*dt,332,566);
        }
        pose(a,moving?'run':'idle');continue;
      }
      const choice=this.director.decide(observation,def);
      a.aiState=choice.state;if(choice.face)a.dir=choice.face;
      if(choice.attack){
        const target=choice.target??this.arena.player,spec=committedReap(choice.attack);
        const aim={x:clamp(target.x,30,this.arena.width-30),y:clamp(target.y,332,566),z:0};
        a.dir=direction(aim.x-a.x,a.dir);
        const rush=spec.kind==='charge'&&isLaneRush(spec.id)?planLaneRush(a,aim,this.arena.width,a.dir,spec):undefined;
        if(rush){
          aim.x=rush.to.x;aim.y=rush.to.y;
        }else if(spec.kind==='charge'){
          const dx=aim.x-a.x,dy=aim.y-a.y,d=Math.hypot(dx,dy*1.6)||1;
          const travel=(spec.speed??520)*spec.active;
          aim.x=clamp(a.x+(dx||(!dy?a.dir:0))/d*travel,40,this.arena.width-40);
          aim.y=clamp(a.y+dy/d*travel,332,566);
        }
        a.target={x:aim.x,y:aim.y};
        const start=foot(a),bounded=spec.kind==='charge'&&
          (capsLegacyFirstChapterCharge(spec.id)||spec.id==='brineknight-1');
        // The trench and rib-bridge ice beasts keep their original travel
        // and the exact endpoints players see, without hits outside the tell.
        const namedIceLane=a.uid==='trench/mob1'||a.uid==='ribs/mob1';
        const iceLane=spec.id==='icecharger-0'&&namedIceLane&&!this.config.training;
        const laneEnd=iceLane?aim:bounded?clampLegacyWarningToRoomWall(start,aim,this.arena.width):undefined;
        const m:Attack={spec:rush?{...spec,active:rush.duration}:spec,age:0,start,target:aim,dir:a.dir,
          fired:false,contacts:new Set(),active:true,landed:false,opening:false,rush,laneEnd};
        this.attacks.set(a.uid,m);a.vx=0;a.vy=0;a.statuses.armorShown=0;a.statuses.opening=0;a.cooldowns[spec.id]=spec.cooldown;
        this.mark(a,m,dt);this.actionStep(a,m,0);continue;
      }
      const speed=def.speed*(a.statuses.slow>0?1-(a.statuses.slowPower||.28):1);
      a.x=clamp(a.x+choice.x*speed*dt,38,this.arena.width-38);a.y=clamp(a.y+choice.y*speed*.73*dt,332,566);
      if(def.altitude&&a.vz<=0){
        const hover=def.altitude+Math.sin(time*2.7+a.x*.013)*4;
        // Allow a moth to visibly lift off again instead of popping back to its hover height.
        if(def.id==='moth'&&a.z<=def.altitude+4){a.z=Math.min(hover,a.z+dt*240);a.vz=0;}
        else if(a.z<=def.altitude){a.z=hover;a.vz=0;}
      }
      pose(a,Math.abs(choice.x)+Math.abs(choice.y)>.1?'run':'idle');
    }
    this.separateCrowd(dt);
  }
  private startGraphBeat(a:ActorViewState,plan:GraphActive,dt:number){
    const p=this.arena.player,spec=attackForBeat(plan.move,plan.beat),start=foot(a);
    a.dir=direction(p.x-a.x,a.dir);
    const aim={x:p.x,y:p.y,z:0};
    if(plan.beat.move){
      const dx=p.x-a.x,dy=(p.y-a.y)*1.6,length=Math.hypot(dx,dy)||1;
      const dxUnit=dx||dy?dx/length:a.dir;
      const uncapped=a.x+dxUnit*plan.beat.move;
      aim.x=clamp(uncapped,40,this.arena.width-40);aim.y=clamp(a.y+dy/length*plan.beat.move/1.6,332,566);
      plan={...plan,wall:Math.abs(uncapped-aim.x)>.1};
    }
    const m:Attack={graph:plan,spec,age:0,start,target:aim,dir:a.dir,fired:false,contacts:new Set(),active:true,landed:false,opening:false};
    a.target={x:aim.x,y:aim.y};a.vx=0;a.vy=0;a.statuses.opening=0;
    this.attacks.set(a.uid,m);this.mark(a,m,dt);this.actionStep(a,m,0);
  }
  private separateCrowd(dt:number){
    const live=this.arena.enemies.filter(e=>!e.dead&&!e.statuses.anchor);
    for(let i=0;i<live.length;i++)for(let j=i+1;j<live.length;j++){
      const a=live[i],b=live[j];if(Math.abs(a.z-b.z)>72)continue;
      const dx=b.x-a.x,dy=(b.y-a.y)*1.6,distance=Math.hypot(dx,dy);
      const radius=a.boss||b.boss?82:54;if(distance>=radius)continue;
      const moveA=!a.boss&&!a.action,moveB=!b.boss&&!b.action;if(!moveA&&!moveB)continue;
      const push=Math.min((radius-distance)/(moveA&&moveB?2:1),dt*108);
      const ux=distance>0?dx/distance:0,uy=distance>0?dy/distance:(a.uid<b.uid?1:-1);
      if(moveA){a.x=clamp(a.x-ux*push,38,this.arena.width-38);a.y=clamp(a.y-uy*push/1.6,332,566);}
      if(moveB){b.x=clamp(b.x+ux*push,38,this.arena.width-38);b.y=clamp(b.y+uy*push/1.6,332,566);}
    }
    // Preserve the player's chosen foot point. The free enemy makes room, while a
    // committed attacker, flying target, or stationary practice fixture holds its mark.
    const p=this.arena.player;
    for(const e of live){
      if(e.action||e.stagger||e.statuses.down||e.boss||!this.defs.get(e.uid)?.speed||Math.abs(e.z-p.z)>48)continue;
      const dx=e.x-p.x,dy=(e.y-p.y)*1.6,dist=Math.hypot(dx,dy),space=e.elite?43:35;
      if(dist>=space)continue;
      const push=Math.min(space-dist,dt*112);
      e.x=clamp(e.x+(dist?dx/dist:-e.dir)*push,38,this.arena.width-38);
      e.y=clamp(e.y+(dist?dy/dist:0)*push/1.6,332,566);
    }
  }
  private markReap(a:ActorViewState,m:Attack,untilStrike:number,tick:number){
    const s=m.spec,delay=Math.max(0,untilStrike)+tick;
    this.fx.zone({kind:'tell-combo',owner:a,x:m.start.x,y:m.start.y,radius:Math.min(s.range,150),
      width:s.range,depth:s.depth,dir:m.dir,element:'physical',move:s.id,delay,duration:delay+REAP_SWEEP,
      endX:m.target.x,endY:m.target.y,color:s.color||'#df8258',cancel:()=>a.dead||!m.active});
  }
  private kilnBowFront(a:ActorViewState,s:EnemyAttackSpec):number|undefined{
    // A held bow is not a long sword. The authored active edge is inside
    // 64 world units; a receiver can still overlap it with its actual body.
    if(s.id==='cinderbow-1'&&a.uid==='kiln/mob1'&&!this.config.training)return 64+body(this.arena.player).x;
    return undefined;
  }
  private mark(a:ActorViewState,m:Attack,tick:number){
    const s=m.spec;
    this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,kind:s.kind,phase:'windup',text:s.name,
      duration:s.windup,targetX:m.target.x,targetY:m.target.y,dir:m.dir,element:'physical',color:s.color||a.color});
    if(s.id==='rootwarden-3')this.arena.emit('message',{...foot(a),actorId:a.uid,moveId:s.id,text:'棘环将至 · 向内闪过可反击'});
    if(s.kind==='ritual'){this.ritual(a,m);return;}
    if(m.graph?.beat.footprint==='tracking-cracks')return;
    if(isReapingDouble(s.id)){this.markReap(a,m,s.windup,tick);return;}
    const markedEnd=m.laneEnd??m.target,bowFront=this.kilnBowFront(a,s);
    // The graphics clock consumes this birth step; the attached attack is
    // still at zero age. Don't erase the final live melee contact one step
    // early, nor paint the active warning before the attack is active.
    const bailiffBeam=s.id==='mute_bailiff-1';
    const marketBoard=s.id==='bellpilgrim-1'&&a.uid==='market/mob0'&&!this.config.training;
    // A still-interruptible Starseer must not flash or sound its locked impact.
    const gateStarfall=s.id==='starseer-0'&&a.uid==='namegate/mob1'&&!this.config.training;
    // Herl's normal ground thrust follows the impact frame, not the
    // earlier mark clock. His distant thorn and separate rite keep theirs.
    const herlSlam=s.id==='rootwarden-1'&&a.uid==='chief/chief'&&!this.config.training;
    const birthBeat=m.rush||m.laneEnd||s.kind==='melee'||s.kind==='combo'||bailiffBeam||marketBoard||gateStarfall||herlSlam?tick:0;
    const aimed=s.kind==='slam',rad=s.radius??(aimed?DEFAULT_SLAM_RADIUS:s.kind==='ring'?s.range:Math.min(s.range,150));
    if(s.kind==='bolt'){
      const socket=foeReleaseSocket(a,s.id,s.kind),origin={x:a.x+m.dir*socket.x,y:a.y,z:a.z+socket.z};
      const aim={...m.target,z:58},speed=s.speed??410,count=s.projectiles??1,range=s.range+180;
      // The kiln's heavy ashbone cleaver can get in the way of an already
      // committed shot. Idle bodies are not portable shields in every room.
      const kilnCover=s.id==='cinderbow-0'&&a.uid==='kiln/mob1'&&!this.config.training?{
        targets:()=>this.arena.enemies.filter(e=>!e.dead&&e.uid.startsWith('kiln/')&&e.definitionId==='ashbone'
          &&e.action?.id==='ashbone-0'&&e.action.phase==='active'),
        entry:cleaverArrowEntry,
        contact:(e:ActorViewState,point:Vec3)=>{
          this.interrupt(e);e.stagger=Math.max(e.stagger,.43);e.hitFlash=.075;
          this.arena.emit('action',{...point,actorId:a.uid,targetId:e.uid,moveId:s.id,phase:'intercept',kind:'bolt-cover',element:'physical',dir:m.dir});
          this.arena.emit('message',{...foot(e),actorId:e.uid,moveId:s.id,text:'柴刀挡箭 · 亡卒失势'});
        },
      }:undefined;

      m.bolts=Array.from({length:count},(_,i)=>({
        kind:'enemy-bolt',origin,aim,face:m.dir,speed,range,radius:12,
        spread:(i-(count-1)/2)*(s.spread??.15)*speed,color:a.color,hit:this.enemyHit(a,m),cover:kilnCover
      }));
      const harpoon=s.id==='harpooner-0',boltBirth=harpoon?tick:0;
      for(const shot of m.bolts){
        const endX=clamp(origin.x+m.dir*range,18,this.arena.width-18),velocity=shotVelocity(shot);
        const flight=Math.abs(endX-origin.x)/speed,widow=s.id==='tidalwidow-1',p=this.arena.player;
        let boltFootprint:ZoneViewState['boltFootprint'];
        if(harpoon||s.id==='cinderbow-0'||s.id==='bellsaint-1'||widow)boltFootprint=shotGroundExtents(p,shot.radius);
        if(widow&&boltFootprint){
          // The high volley does not threaten grounded feet until the
          // projectiles descend. Collisions on the last wall-crossing step
          // are tested before the shot is removed; still respect its lifetime.
          const wallSeconds=Math.max(0,((m.dir<0?18:this.arena.width-18)-origin.x)/velocity.x);
          const last=Math.min(range/speed,tick*(Math.floor(wallSeconds/tick)+1));
          boltFootprint.floorLeg=shotGroundLeg(origin,velocity,last,p,shot.radius);
        }
        this.fx.zone({kind:'tell-bolt',owner:a,x:origin.x,y:origin.y,originZ:origin.z,radius:12,width:range,depth:12,
          endX,endY:origin.y+velocity.y*flight,dir:m.dir,element:'physical',move:s.id,
          // A field advances on its birth tick; the harpoon animation doesn't.
          // Paint the whole threatened foot slab and brighten on actual release.
          delay:s.windup+boltBirth,duration:s.windup+s.active+boltBirth,
          boltFootprint,
          color:s.color||a.color,cancel:()=>a.dead||!m.active});
      }
    }else this.fx.zone({kind:'tell-'+s.kind,owner:a,x:aimed?m.target.x:a.x,y:aimed?m.target.y:a.y,radius:rad,
      // Ordinary melee fallback adds 17 at the front. Keep its edge aligned
      // when the visible bow no longer uses the borrowed long-sword reach.
      width:m.rush?.span??(bowFront===undefined?s.range:bowFront-17),depth:m.rush?.halfWidth??(aimed||s.kind==='ring'?rad/1.65:s.kind==='charge'?s.depth*1.45:s.depth),
      dir:m.dir,element:'physical',move:s.id,
      // The beam may catch a grounded body just behind its source.
      ...(bailiffBeam?{beamRear:body(this.arena.player).x}:{}),
      // Effects advances on the spawn tick while the attack remains at age zero.
      // Charge warning and strike must gain and lose danger on the same ticks.
      delay:s.windup+birthBeat,duration:s.windup+s.active+birthBeat,
      endX:markedEnd.x,endY:markedEnd.y,color:s.color||'#df8258',cancel:()=>a.dead||!m.active});
    if(s.id==='rootwarden-thorn'){
      // The distant thorn stays at the observed foot point. The raised roots
      // pulse twice; walking a lane during the long tell avoids all three hits.
      const first=s.windup+.68,hit=this.enemyHit(a,m),radius=76;
      const pulse=this.fx.zone({owner:a,kind:'ritual-circle',move:s.id,dir:m.dir,element:'physical',color:s.color,x:m.target.x,y:m.target.y,
        radius,depth:46,delay:first,duration:first+.79,count:2,interval:.72,cancel:()=>a.dead||!m.active&&!m.fired,
        pulse:()=>this.fx.radial(m.target.x,m.target.y,radius,61,{...hit,amount:hit.amount*.53,heavy:false,knock:12,parryable:false})});
      // Like the opening slam, these two radial pulses hit padded ground,
      // unlike a scripted ritual ellipse. Leave the original pulse clock alone.
      pulse.groundContactAxes=slamWarningAxes(radius);
    }
    if(aimed)for(const beat of aftershockTimeline(s.id,m.target,this.arena.width)){
      const delay=s.windup+beat.at,hit=this.enemyHit(a,m);
      this.fx.zone({owner:a,kind:'ritual-circle',move:s.id,dir:m.dir,element:'physical',color:s.color||a.color,x:beat.x,y:beat.y,
        radius:beat.radius,depth:beat.depth,delay,duration:delay+beat.duration,cancel:()=>a.dead||!m.active&&!m.fired,
        pulse:()=>this.fx.radial(beat.x,beat.y,beat.radius,96,{...hit,amount:hit.amount*beat.damageScale,parryable:false})});
    }
  }
  private enemyHit(a:ActorViewState,m:Attack):Hit{
    const s=m.spec;return {attacker:a,move:s.id,dir:m.dir,element:'physical',amount:s.damage,
      poise:15,knock:s.kind==='charge'?205:90,heavy:a.boss||s.kind==='slam',parryable:parryable(s)};
  }
  private actionStep(a:ActorViewState,m:Attack,dt:number,reaction?:ActorPose){
    const s=m.spec,before=m.age;m.age+=dt;
    // The final windup tick commits the breath. Afterwards the player can
    // step off without dragging the line away from the clasp.
    if(m.trackRitualAim){
      m.trackRitualAim();
      if(m.age+1e-6>=s.windup)m.trackRitualAim=undefined;
    }
    const phase=m.age<s.windup?'startup':m.age<s.windup+s.active?'active':'recovery';
    const recovery=phase==='recovery'&&m.graph?(m.graph.wall&&m.graph.beat.wallRecovery?
      m.graph.beat.wallRecovery:!m.landed&&m.graph.beat.missRecovery?m.graph.beat.missRecovery:s.recovery):
      s.recovery+(phase==='recovery'&&!m.landed&&s.id==='rootwarden-2'?.24:0);
    const total=s.windup+s.active+recovery;
    const dive=s.id==='moth-0';
    if(s.kind==='charge'&&m.age>=s.windup){
      const u=clamp((m.age-s.windup)/s.active,0,1);
      a.x=m.start.x+(m.target.x-m.start.x)*u;a.y=m.start.y+(m.target.y-m.start.y)*u;
      if(dive){a.z=m.start.z*(1-u);a.vz=0;}
    }else if(dive){
      // Only this committed animation overrides gravity. A real interrupt still drops the moth.
      a.z=m.start.z;a.vz=0;
    }
    if(dive&&phase==='recovery'&&before<s.windup+s.active&&m.start.z>8)
      this.arena.emit('land',{...foot(a),actorId:a.uid,moveId:s.id});
    const danger=!parryable(s)&&s.kind!=='summon'&&s.kind!=='ritual';
    const dangerCue=s.windup-.15;
    if(danger&&before<dangerCue&&m.age>=dangerCue)
      this.arena.emit('sound',{...foot(a),actorId:a.uid,moveId:s.id,kind:'enemy-danger',phase:'prepare'});
    a.action={id:s.id,name:s.name,kind:s.kind,phase,elapsed:m.age,duration:total,startup:s.windup,active:s.active,
      ...(danger?{unparryable:true as const}:{}),...(m.graph?{graphPose:m.graph.beat.pose}:{}),
      ...(this.config.waves&&a.tier==='elite'&&s.kind==='combo'?{repeatInterval:s.interval??.39}:{}),
      recovery,dir:m.dir,hit:m.contacts.size>0,progress:clamp(m.age/total,0,1)};
    a.aiState=phase==='startup'?'windup':phase==='active'?'attack':'recover';pose(a,reaction??(phase==='startup'?'windup':phase==='recovery'?'recover':s.kind==='ritual'?'ritual':'attack'));
    if(m.graph?.beat.footprint==='tracking-cracks')this.trackGraphCracks(a,m);
    if(m.age>=s.windup&&!m.fired){m.fired=true;this.release(a,m);}
    if(this.config.waves&&a.tier==='elite'&&s.kind==='combo'&&before<s.windup+(s.interval??.39)&&m.age>=s.windup+(s.interval??.39))
      this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,kind:'combo',phase:'strike',dir:m.dir,data:{beat:2}});
    const reap=isReapingDouble(s.id),interval=s.interval??.29;
    if(reap&&before<s.windup+REAP_SWEEP&&m.age>=s.windup+REAP_SWEEP)
      this.markReap(a,m,s.windup+interval-m.age,dt);
    if(reap&&before<s.windup+interval&&m.age>=s.windup+interval)
      this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,kind:s.kind,phase:'strike',
        targetX:m.target.x,targetY:m.target.y,dir:m.dir,data:{beat:2}});
    const scythe=s.id===BELL_SCYTHE_ID?bellScytheBeat(m.age-s.windup,interval,s.hits??3):undefined;
    if(phase==='active'&&(!reap||reapBeat(m.age-s.windup,interval)!==0)&&(!scythe||scythe.live)){
      const hit=this.enemyHit(a,m),p=this.arena.player;
      if(['melee','combo','charge'].includes(s.kind)){
        const beat=scythe?.beat??(s.kind==='combo'?Math.min(s.hits??2,Math.floor((m.age-s.windup)/(s.interval??.23))+1):1);
        const dx=(p.x-a.x)*m.dir,reach=s.kind==='charge'?61:s.range;
        const bowFront=this.kilnBowFront(a,s);
        let frontOverlap=true;
        if(bowFront!==undefined){
          const last=(p.previous.x-a.previous.x)*m.dir;
          const start=clamp((s.windup-before)/(m.age-before),0,1);
          // Consider only the active portion of this step's overlap. A
          // frame crossing the deadline doesn't get old startup reach.
          frontOverlap=Math.min(dx,last+(dx-last)*start)<=bowFront;
        }
        const contact=m.rush?laneRushContact(m.rush,p,before-s.windup,m.age-s.windup):
          dx>=-28&&dx<=reach+17&&frontOverlap&&Math.abs(p.y-a.y)<=s.depth;
        // Keep the legacy travelling body, but don't hit beyond the announced cap.
        const cap=m.laneEnd??(s.id==='bellpilgrim-1'?m.target:undefined);
        const summonedTideDive=s.id==='drownedglider-0'&&!this.config.training&&
          !!a.statuses.temporary&&a.uid.startsWith('chief/chief-shade-')&&
          this.defs.get('chief/chief')?.id==='tidalwidow';
        const visible=(!cap||insideMarkedGroundLane(m.start,cap,p,s.depth))&&
          (!summonedTideDive||withinTideDiveTell(m.start,m.target,p));
        // Herl summons the same low hound silhouette as the path. Its
        // planted bite must not reach through a foot above the dog body.
        const lowHound=s.id==='thornhound-0'||s.id==='thornhound-1'&&!this.config.training&&(
          a.uid==='path/mob1'||a.statuses.temporary&&a.uid.startsWith('chief/chief-shade-')&&
          this.defs.get('chief/chief')?.id==='rootwarden');
        const top=lowHound?a.z+body(a).height:115;
        // A descending moth doesn't leave an invisible upper hitbox behind.
        // Require full separation throughout the step; a crossing can hit.
        const overScriptDive=dive&&a.uid==='script/mob2'&&!this.config.training&&
          Math.min(p.previous.z,p.z)>Math.max(a.previous.z,a.z)+body(a).height;
        // The path's planted chop and these dragged cuts only swing forward.
        // Keep shoulder overlap and crossings, not the wholly trailing box.
        const forwardCleaver=a.uid==='path/mob0'&&(s.id==='ashbone-0'||s.id==='ashbone-1')||
          a.uid==='kiln/mob0'&&s.id==='ashbone-1';
        const behindCleaver=forwardCleaver&&!this.config.training&&
          Math.max(dx,(p.previous.x-a.previous.x)*m.dir)<-body(p).x;
        if(!m.contacts.has(beat)&&contact&&visible&&!behindCleaver&&!overScriptDive&&p.z<top){
          m.contacts.add(beat);
          const landed=this.arena.hit(p,hit);m.landed=landed||m.landed;
          if(landed&&!p.dead&&m.graph?.beat.footprint==='throw'){p.vx=m.dir*680;p.vz=230;}

        }
      }
    }
    if(!m.active)return;
    if(phase==='recovery'&&!m.opening){
      m.opening=true;
      if((m.graph?.wall&&m.graph.beat.wallRecovery)||(!m.landed&&(m.graph?!!m.graph.beat.missRecovery:s.kind==='charge'||s.kind==='melee'||s.kind==='combo'))){
        a.statuses.opening=recovery;
        this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,phase:'opening',kind:s.kind,dir:a.dir,duration:recovery});
        if(s.id==='rootwarden-2')this.arena.emit('message',{...foot(a),actorId:a.uid,moveId:s.id,text:'赫尔冲锋落空 · 追击破绽'});
      }
    }
    if(m.age>=total){
      this.interrupt(a,true);a.aiState='observe';pose(a,reaction??'idle');
      const graph=this.graphFights.get(a.uid),active=m.graph;
      if(graph&&active){
        const p=this.arena.player,now=this.time;
        const read=graph.brain.read(now,Math.hypot(p.x-a.x,(p.y-a.y)*1.6),m.landed);
        read.dodged||=active.read.dodged;read.healed||=active.read.healed;
        const next=nextGraphBeat(active.move,active.beat,read);
        if(next)graph.queued={move:active.move,beat:next,read};
        graph.readyAt=now+(next?0:.12);
      }
    }
  }
  private trackGraphCracks(a:ActorViewState,m:Attack){
    const s=m.spec, p=this.arena.player, hit=this.enemyHit(a,m),r=s.radius??104;
    for(const [i,at] of [0,.28,.56].entries()){
      if(m.age+1e-6<at||m.contacts.has(i))continue;
      m.contacts.add(i);
      const x=p.x,y=p.y,lag=.8;
      this.fx.zone({kind:'graph-crack',owner:a,x,y,radius:r,depth:r/1.65,dir:m.dir,element:'physical',move:s.id,
        delay:lag,duration:lag+.23,color:s.color??a.color,cancel:()=>a.dead||!m.active,
        pulse:()=>this.fx.radial(x,y,r,68,hit)});
    }
  }
  private release(a:ActorViewState,m:Attack){
    const s=m.spec,hit=this.enemyHit(a,m),p=this.arena.player;
    this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,kind:s.kind,phase:'strike',targetX:m.target.x,targetY:m.target.y,dir:m.dir});
    if(m.graph?.beat.footprint==='tracking-cracks')return;
    if(s.kind==='bolt'){
      for(const shot of m.bolts??[])this.fx.shoot(shot);
    }else if(s.kind==='beam')this.fx.beam(m.start,m.dir,s.range,s.depth*.52,hit);
    else if(s.kind==='slam'){
      const radius=s.radius??DEFAULT_SLAM_RADIUS;
      this.fx.radial(m.target.x,m.target.y,radius,88,hit);
      if(s.id==='censer-0'){
        // The same pulse can shake a confession board but never takes an
        // enemy's health or steals the player's kill. Test the painted ellipse.
        const duration=.86*content.difficulties[this.config.difficulty].recovery;
        for(const guard of this.arena.enemies){
          if(guard.definitionId!=='bellpilgrim'||guard.dead||guard.z>88||guard.stagger>0||
             guard.statuses.down>0||guard.statuses.stand>0||laneDistance(guard,m.target)>radius)continue;
          this.interrupt(guard);guard.stagger=duration;guard.statuses.opening=Math.max(guard.statuses.opening||0,duration);
          pose(guard,'hurt');
          this.arena.emit('action',{...foot(guard),actorId:a.uid,targetId:guard.uid,moveId:s.id,phase:'shield-open',kind:'slam',duration});
          this.arena.emit('message',{...foot(guard),actorId:guard.uid,moveId:s.id,text:'香炉震开告解板 · 趁隙追斩'});
        }
      }
    }
    else if(s.kind==='ring'){
      let touched=false,crossed=false,won=false,previousFront=0;const radius=s.radius??s.range;
      // The tell, the expanding ring and its damage share the committed origin.
      // A Winter Well can pull the caster between those beats without moving the strike.
      const gap=m.graph?.beat.footprint==='crown-gaps'?Math.atan2(m.target.y-m.start.y,(m.target.x-m.start.x)*.62)+.56:undefined;
      const ring=this.fx.zone({owner:a,kind:gap===undefined?'ring':'graph-crown',move:s.id,x:m.start.x,y:m.start.y,radius,depth:radius*.61,dir:m.dir,element:'physical',color:a.color,
        delay:0,duration:gap===undefined?.55:s.active,every:(_dt,t)=>{
          const footDistance=laneDistance(p,m.start),front=t*radius,edge=footDistance-front;
          const angle=Math.atan2((p.y-m.start.y)/.61,p.x-m.start.x);
          const sheltered=gap!==undefined&&Math.abs(Math.sin(angle-gap))<Math.sin(.29);
          if(!touched&&!sheltered&&p.z<43&&Math.abs(edge)<ENEMY_NOVA_HALF_BAND)touched=this.arena.hit(p,hit);
          if(s.id==='rootwarden-3'&&m.active&&!a.dead&&!p.dead&&!touched&&!won){
            const priorDistance=laneDistance(p.previous,m.start),evading=p.invulnerable>0&&
              (p.action?.id==='dodge'||p.action?.id==='mage_blink');
            // Advance through the live front, not just wait for it to travel through
            // your feet. A blink may cross between frame endpoints, just like a roll.
            if(edge>0)crossed=false;
            else if(priorDistance-previousFront>0&&priorDistance-footDistance>1&&(evading||p.z>=43))crossed=true;
            if(crossed&&edge<=-ENEMY_NOVA_HALF_BAND&&a.action?.phase==='recovery'){
              const opening=Math.min(.70,s.windup+s.active+s.recovery-m.age);
              if(opening>.16){
                won=true;a.statuses.opening=Math.max(a.statuses.opening||0,opening);
                this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,phase:'opening',kind:s.kind,dir:a.dir,duration:opening});
                this.arena.emit('message',{...foot(a),actorId:a.uid,moveId:s.id,text:'迎棘入圈 · 王冠露出破绽'});
              }
            }
          }
          previousFront=front;
        }});
      if(gap!==undefined)ring.crownGapHeading=gap;
    }else if(s.kind==='summon'){
      const type=s.summon?content.enemies[s.summon]:undefined;if(!type)return;
      const living=this.arena.enemies.filter(v=>v.statuses.temporary&&!v.dead&&!v.statuses.anchor).length;
      for(let i=0;i<Math.max(0,Math.min(s.count??1,2-living));i++)this.spawn({id:a.uid+'-shade-'+(++this.serial),
        definition:type,pack:0,x:clamp(a.x+(i?1:-1)*125,45,this.arena.width-45),y:clamp(a.y+(i?39:-39),335,560)},true);
    }
  }
  private ritual(a:ActorViewState,m:Attack){
    const s=m.spec,p=this.arena.player,pattern=ritualTimeline(s.mechanic??'root',m.start,m.target,this.arena.width,m.dir,this.footsteps,a.phase);
    let anchor:ActorViewState|undefined,echoHits=0;
    const bellCore=s.mechanic==='bells'?pattern.find(v=>v.kind==='circle'):undefined;
    const tideLead=s.mechanic==='tide'?pattern[0]:undefined;
    const chainLatch=s.mechanic==='chain'?pattern.find(v=>v.kind==='safe'):undefined;
    let readBell=!!bellCore,leftTideMark=false,readFirstRank=false;
    const rankFlags=s.mechanic==='ranks'?pattern.filter(v=>v.kind==='safe'):[];
    const rankTails=rankFlags.map(flag=>pattern.filter(v=>v.at===flag.at&&v.kind==='line').at(-1));
    // A paid transfer consumes the knot. Only a player break before that
    // pulse (including a hit resolved earlier on the same tick) earns the opening.
    const expireKnot=(knot:ActorViewState)=>{if(!knot.dead){knot.statuses.expired=1;knot.dead=true;knot.hp=0;pose(knot,'dead');}};
    const innerScale=.82;
    const bellRead=bellCore?{x:bellCore.x,y:bellCore.y,radius:innerScale*bellCore.radius,depth:innerScale*bellCore.depth,eligible:true}:undefined;
    const hit=this.enemyHit(a,m);
    for(const beat of pattern){
      const at=s.windup+beat.at;
      const rank=rankFlags.findIndex(v=>v.at===beat.at);
      if(beat.kind==='anchor'){
        const id=a.uid+'-anchor-'+(++this.serial);
        const def:EnemyDefinition={...this.defs.get(a.uid)!,id:'ritual_anchor',visualId:'caster',kind:'caster',name:beat.text||'誓结',
          hp:Math.max(30,this.config.player.stats.attack*2.5),boss:false,elite:false,poise:999,xp:0,reward:0,scale:.69,moves:[]};
        anchor=this.spawn({id,definition:def,pack:0,x:beat.x,y:beat.y},true);anchor.statuses.anchor=1;a.statuses.rootBound=1;
      }
      const danger=beat.kind!=='safe'&&beat.kind!=='anchor';
      const canceled=()=>{if(anchor?.dead&&!anchor.statuses.expired&&m.active&&!a.dead){
      this.interrupt(a);a.stagger=1.35;a.statuses.opening=1.35;
      if(this.executeWindow(a)>0){a.poise=0;a.statuses.bossCollapse=1.35;}this.arena.emit('message',{actorId:a.uid,text:'誓结破裂 · 反击'});}return !m.active||a.dead;};
      const view=this.fx.zone({owner:a,kind:'ritual-'+beat.kind,move:s.id,dir:m.dir,element:'arcane',x:beat.x,y:beat.y,radius:beat.radius,
        width:beat.radius*2,depth:beat.depth,safe:beat.kind==='safe',endX:beat.endX,endY:beat.endY,color:beat.kind==='safe'?'#6ed8b1':'#e68080',
        delay:at,duration:at+Math.max(.14,beat.duration),cancel:canceled,pulse:()=>{
          if(!danger||canceled())return;
          if(beat.kind==='line'&&s.mechanic==='chain'&&beat.damageScale===0){
            this.interrupt(a);a.stagger=1.4;this.arena.emit('message',{actorId:a.uid,text:'炉扣断裂 · 反击'});return;
          }
          if(beat.damageScale<=0)return;
          if(s.mechanic==='root'&&anchor&&!anchor.dead){a.statuses.rootBound=0;expireKnot(anchor);const amount=Math.min(a.maxHp-a.hp,Math.round(a.maxHp*.055));a.hp+=amount;
            if(amount>0)this.arena.emit('heal',{...foot(a),actorId:a.uid,moveId:s.id,amount,text:'根脉回涌'});}
          const safe=pattern.some(v=>v.kind==='safe'&&Math.abs(v.at-beat.at)<=v.duration+.08&&
            (s.mechanic==='ranks'?(Math.abs(p.x-v.x)<=v.radius&&Math.abs(p.y-v.y)<=v.depth):Math.hypot((p.x-v.x)/v.radius,(p.y-v.y)/v.depth)<=1));
          const dx=p.x-beat.x,dy=p.y-beat.y;
          const ellipse=Math.hypot(dx/Math.max(1,beat.radius),dy/Math.max(1,beat.depth));
          let inside=ellipse<1;
          if(s.mechanic==='echoes'&&beat.kind==='circle'&&Math.hypot((a.x-beat.x)/beat.radius,(a.y-beat.y)/beat.depth)<1){
            echoHits++;
            if(echoHits===2){
              this.interrupt(a);
              const duration=1.7;
              a.stagger=duration;a.statuses.opening=Math.max(a.statuses.opening||0,duration);
              this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,phase:'opening',kind:'ritual',dir:a.dir,duration});
              this.arena.emit('message',{...foot(a),actorId:a.uid,moveId:s.id,text:'倒影反噬 · 反击'});
            }
          }
          if(beat.kind==='ring')inside=Math.abs(ellipse-1)<=.12;
          if(beat.kind==='line'){
            const ex=(beat.endX??(beat.x+m.dir*beat.radius))-beat.x,ey=(beat.endY??beat.y)-beat.y;
            const u=clamp((dx*ex+dy*ey)/(ex*ex+ey*ey||1),0,1);inside=Math.hypot(dx-ex*u,(dy-ey*u)*1.45)<=beat.depth;
          }
          if(bellCore){
            // Outer notes ask the player to stand near the bell; the inner note
            // asks them to leave. Standing safely between concentric marks still
            // avoids damage but cannot claim a two-direction counter window.
            const fromCore=Math.hypot((p.x-bellCore.x)/bellCore.radius,(p.y-bellCore.y)/bellCore.depth);
            readBell=readBell&&(beat.kind==='ring'?ellipse<.88&&fromCore<=innerScale:fromCore>1);
            if(bellRead)bellRead.eligible=readBell;
            if(beat===pattern.at(-1)&&readBell&&!p.dead){
              const duration=1.5*content.difficulties[this.config.difficulty].recovery;
              a.statuses.opening=Math.max(a.statuses.opening||0,duration);
              this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,phase:'opening',kind:'ritual',dir:a.dir,duration});
              this.arena.emit('message',{...foot(a),actorId:a.uid,moveId:s.id,text:'错拍已过 · 追击钟圣'});
            }
          }
          if(tideLead){
            // Staying in the thin safe rim can avoid both hits. To earn an
            // opening, leave the visible red mark at impact and genuinely
            // return to that same core once the big wave reaches the eye.
            const core=Math.hypot((p.x-tideLead.x)/tideLead.radius,(p.y-tideLead.y)/tideLead.depth);
            if(beat===tideLead)leftTideMark=p.z<=.01&&!inside;
            else if(beat===pattern.at(-1)&&leftTideMark&&safe&&core<1&&p.z<=.01&&!p.dead){
              const duration=1.5*content.difficulties[this.config.difficulty].recovery;
              a.statuses.opening=Math.max(a.statuses.opening||0,duration);
              this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,phase:'opening',kind:'ritual',dir:a.dir,duration});
              this.arena.emit('message',{...foot(a),actorId:a.uid,moveId:s.id,text:'回潮眼读准 · 追击弥娅'});
            }
          }
          if(beat===rankTails[rank]){
            // Simply living through the order (gaps, invulnerability or a
            // missed first lane) isn't the same as following both flags.
            const read=safe&&p.z<=.01&&!p.dead;
            if(rank===0)readFirstRank=read;
            else if(rank===1&&readFirstRank&&read){
              const duration=1.35*content.difficulties[this.config.difficulty].recovery;
              a.statuses.opening=Math.max(a.statuses.opening||0,duration);
              this.arena.emit('action',{...foot(a),actorId:a.uid,moveId:s.id,phase:'opening',kind:'ritual',dir:a.dir,duration});
              this.arena.emit('message',{...foot(a),actorId:a.uid,moveId:s.id,text:'两列军令读准 · 追击霜王'});
            }
          }
          if(inside&&!safe&&p.z<(beat.kind==='ring'?53:180))this.arena.hit(p,{...hit,amount:hit.amount*beat.damageScale,parryable:false});
        }});
      if(s.mechanic==='tide')view.tideCue=beat.kind==='safe'?'eye':beat===pattern[0]?'lead':'surge';
      if(bellRead&&danger)view.bellRead=bellRead;
      if(beat.restBefore)view.bellRestBefore=beat.restBefore;
      if(rank===0||rank===1)view.ranksCue=rank;
      if(chainLatch&&beat.kind==='line')m.trackRitualAim=()=>{
        const {end,broken}=chainRitualRay(beat,p,chainLatch,this.arena.width,m.dir);
        beat.endX=view.targetX=end.x;beat.endY=view.targetY=end.y;
        beat.damageScale=broken?0:1.28;
      };
    }
    if(anchor){const knot=anchor;this.fx.zone({owner:a,kind:'anchor-life',move:s.id,dir:m.dir,element:'arcane',x:knot.x,y:knot.y,radius:0,depth:0,
      delay:s.windup+s.active-.005,duration:s.windup+s.active+.04,
      pulse:()=>expireKnot(knot),
      cancel:()=>{if(!m.active||a.dead){expireKnot(knot);return true;}return false;}});}
  }
}
