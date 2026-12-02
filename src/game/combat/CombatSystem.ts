import {hitFeel,hitFeelRules,impactLevel,knockbackVelocity,type HitFeel} from '../feel/hitFeel';
import {GUARD_REACTION} from '../animation/guardReaction';
import type {ActorViewState,ActorPose,BladeContactSweep,CombatCheckpoint,CombatConfig,CombatEvent,CombatPort,CombatSnapshot,Direction,
  InputFrame,PlayerLoadout,SkillDefinition,Vec3} from '../../shared/types';
import {EMPTY_INPUT} from '../../shared/types';
import {activeEnd,airChain,canCancel,castMotion,CHARGE_SECONDS,clamp,forms,groundChain,lengthOf,rootAt,type Intent,type Motion} from './motions';
import {actorBase,direction,foot,pose,type Action,type Arena,type Hit} from './model';
import {between,body,meleeContact,downstrokeCommit} from './collision';
import {Effects} from './Effects';
import {Foes} from './Foes';
import {skillCost} from './skillCost';
import {ashStepLane,passive,releaseArt,showWardShell,skillHit,skillMotion} from './Arts';

const STEP=1/60,BUFFER=.15,FROST_DURATION=1.65;
const fullCut=[{start:0,end:1}];
const dashCuts=[{start:.005/.245-.00001,end:.24},{start:.095/.245-.00001,end:.65},{start:.20/.245-.00001,end:1}];
interface FrostState {layers:Map<number,number>;skillMark:number}
interface Command {kind:Intent;x:number;y:number;slot:number|null;left:number;padEpoch?:number;released?:boolean;pressed?:boolean;afterMirrorCatch?:Action;afterRearGuard?:ActorViewState}
const temporaryTimers=['opening','cleanStep','burn','down','stand','guard','guardCatch','riposte','dodgeDraw','launchGuard','wardTime','staminaDelay','manaDelay','chase','turn','land','armor','breakGuard','guardRecoil','heavyRecoil','parryImprint','frontalBreak','skyLift','foregroundRead','bossCollapse'];
function makeArt(id:string,name:string,effect:string,element:string,details:Partial<SkillDefinition>):SkillDefinition{
  return {id,name,effect,element,classId:'mage',kind:'active',description:'',branch:'基础',level:1,cost:0,maxRank:1,...details};
}
const mageNormals=[
  makeArt('mage_spark','点星','bolt','fire',{range:540,speed:800,power:.76,poiseDamage:7}),
  makeArt('mage_twin','双弦冰矢','fan','frost',{range:555,speed:760,hits:2,spread:.065,power:.86,slow:.18,poiseDamage:9}),
  makeArt('mage_orb','鸣雷星核','orb','lightning',{range:585,speed:500,splash:83,power:1.13,poiseDamage:13})
];
export class CombatSystem implements CombatPort,Arena {
  readonly player:ActorViewState;readonly enemies:ActorViewState[]=[];readonly width:number;
  private book:PlayerLoadout;private library=new Map<string,SkillDefinition>();private fx:Effects;private foes:Foes;
  private events:CombatEvent[]=[];private serial=0;private time=0;private accumulator=0;private stopped=false;
  private current:Action|null=null;private pending:Command[]=[];private intent:InputFrame={...EMPTY_INPUT};
  private turn:Direction|0=0;private turnAge=0;private lastInputX=0;private facingBefore:Direction=1;
  private chain=0;private aerial=0;private chainTime=0;private combo=0;private comboDamage=0;private comboTime=0;
  private lightHold?:{air:boolean;eligible?:number};
  private heldCharge?:Action;
  private awakening?:{action:Action;tick:number;beat:number};
  private freezeFrames=0;private slowMs=0;private slowScale=1;private slowCredit=0;private complete=false;
  private readonly impactBeats=new WeakMap<Action,number>();private chaseTarget?:ActorViewState;private riposteTarget?:ActorViewState;private riposteFromMageWard=false;private riposteRearCatch=false;private riposteFromIceCharge=false;private evadeTarget?:ActorViewState;
  private readonly groundedChaseActions=new WeakSet<Action>();
  private readonly finisherLoad=new WeakMap<Action,number>();
  private readonly lampSteps=new WeakMap<Action,{dx:number;dy:number;target:string}>();
  private readonly groundedConfirmActions=new WeakSet<Action>();
  private readonly caughtMirrorCasts=new WeakSet<Action>();
  private parryImprintSource?:{target:ActorViewState;action?:Action};
  private riposteRecoil?:{target:ActorViewState;velocity:number;distance:number};
  private marks=new Set<string>();private reservedMarks=new WeakMap<Action,string[]>();
  private frost=new WeakMap<ActorViewState,FrostState>();
  private burns=new Map<string,{hit:Hit;next:number}>();
  constructor(private config:CombatConfig){
    if(config.waves===undefined&&config.enemies.some(member=>member.wave))this.config=config={...config,waves:true};
    this.width=Math.max(160,config.width);this.book=config.player;
    this.player=actorBase('player',config.spawn?.x??125,config.spawn?.y??453);
    Object.assign(this.player,{team:'player',classId:this.book.classId,name:this.book.classId==='mage'?'星契法师':'巡烬剑士',
      visualId:this.book.classId,definitionId:this.book.classId,color:'#cbb383'});
    this.applyLoadout(this.book);const p=this.player;p.hp=p.maxHp;p.stamina=p.maxStamina;p.mana=p.maxMana;p.flasks=this.book.maxFlasks;
    this.fx=new Effects(this);this.foes=new Foes(this,this.fx,config);
  }
  get snapshot():CombatSnapshot{
    const projectiles=this.fx.projectiles,zones=this.fx.zones;
    const terminalEnemyRings=this.player.dead||this.complete?undefined:this.fx.terminalEnemyRings;
    const mirrorCounter=this.presentMirrorCounter(),groundLesson=this.presentGroundLesson();
    const awakening=this.awakening;
    return {time:this.time,width:this.width,player:this.player,enemies:this.enemies,projectiles,zones,combo:this.combo,comboDamage:this.comboDamage,
      ...(awakening?{awakening:{id:awakening.action.motion.id,name:awakening.action.motion.name,age:awakening.tick*STEP}}:{}),
      ...(terminalEnemyRings?{terminalEnemyRings}:{}),...(mirrorCounter?{mirrorCounter}:{}),
      ...(groundLesson?{groundLesson}:{}),
      hitstop:this.freezeFrames*STEP,complete:this.complete,training:!!this.config.training,objects:1+this.enemies.filter(e=>!e.dead).length+projectiles.length+zones.length};
  }
  emit(type:CombatEvent['type'],data:Omit<CombatEvent,'type'|'id'|'time'>){this.events.push({...data,type,id:++this.serial,time:this.time});}
  drainEvents(){const result=this.events;this.events=[];return result;}
  clearInput(){
    this.intent={...EMPTY_INPUT};this.pending=[];this.lightHold=undefined;this.heldCharge=undefined;this.turn=0;this.turnAge=0;this.lastInputX=0;this.facingBefore=this.player.dir;
    if(this.current?.motion.family==='charge')this.end('interrupted');
  }
  useConsumable(effect:string,power:number):boolean{
    const p=this.player;
    if(this.stopped||p.dead||this.current||p.stagger>0||p.z>0||this.enemies.some(e=>!e.dead)||!Number.isFinite(power)||power<=0)return false;
    const resource=effect==='heal'?'hp':effect==='stamina'?'stamina':effect==='mana'?'mana':null;
    if(!resource)return false;
    const cap=resource==='hp'?p.maxHp:resource==='stamina'?p.maxStamina:p.maxMana;
    const gain=Math.min(cap-p[resource],cap*Math.min(power,1));if(gain<=0)return false;
    p[resource]+=gain;
    this.emit(resource==='hp'?'heal':'message',{...foot(p),actorId:p.uid,moveId:'item-'+effect,kind:resource,
      amount:gain,text:(resource==='hp'?'生命':resource==='stamina'?'气力':'星辉')+' +'+Math.round(gain)});return true;
  }
  applyLoadout(book:PlayerLoadout){
    // Swapping gear or skill builds must not act as a renewable flask.
    // Only a real oath-level increase grants the newly earned capacity immediately.
    const leveled=book.level>this.book.level&&book.classId===this.book.classId;
    this.book=book;this.library=new Map(book.skillDefinitions.map(s=>[s.id,s]));
    const p=this.player,stats=book.stats;
    const gain=(next:number,previous:number)=>leveled?Math.max(0,next-previous):0;
    const hpGain=gain(stats.maxHp,p.maxHp),stGain=gain(stats.maxStamina,p.maxStamina),mpGain=gain(stats.maxMana,p.maxMana);
    p.maxHp=stats.maxHp;p.maxStamina=stats.maxStamina;p.maxMana=stats.maxMana;p.hp=p.dead?0:clamp(p.hp+hpGain,0,p.maxHp);
    p.stamina=clamp(p.stamina+stGain,0,p.maxStamina);p.mana=clamp(p.mana+mpGain,0,p.maxMana);p.flasks=Math.min(p.flasks,book.maxFlasks);
  }
  update(dt:number,frame:InputFrame){
    if(this.stopped||!Number.isFinite(dt)||dt<=0)return;
    this.capture(frame);
    this.accumulator+=Math.min(dt,.20);
    while(this.accumulator+.0000001>=STEP){
      this.accumulator-=STEP;
      if(this.awakening){
        const intro=this.advanceAwakening();
        if(intro&&this.awakening&&this.awakening.tick%5!==0)continue;
      }
      if(this.freezeFrames>0){this.freezeFrames--;continue;}
      if(this.player.dead)continue;
      if(this.slowMs>0){
        this.slowMs=Math.max(0,this.slowMs-STEP*1000);
        this.slowCredit+=this.slowScale;
        if(this.slowCredit<1)continue;
        this.slowCredit-=1;
      }
      this.step(STEP);
    }
  }
  private advanceAwakening():boolean{
    const cast=this.awakening!,action=cast.action,p=this.player;
    cast.tick++;
    const clock=[30,41,52,63,72];
    if(cast.tick>=96){
      this.awakening=undefined;
      if(this.current===action)this.end();
      this.emit('action',{...foot(p),actorId:p.uid,moveId:action.motion.id,kind:'awakening',phase:'dissolve'});
      return false;
    }
    p.invulnerable=Math.max(p.invulnerable,STEP*2);
    if(cast.beat<clock.length&&cast.tick>=clock[cast.beat]){
      const final=cast.beat===clock.length-1,mage=this.book.classId==='mage',id=action.motion.id;
      const cx=clamp(action.start.x+action.direction*132,38,this.width-38),cy=action.start.y;
      const radius=414,bounds={left:cx-radius,right:cx+radius};
      this.emit('action',{x:cx,y:cy,z:0,actorId:p.uid,moveId:id,kind:'awakening',phase:final?'finisher':'volley',
        radius,dir:action.direction,element:mage?'fire':'sword',data:{beat:cast.beat,wallTick:cast.tick}});
      const hit=skillHit(this,action,this.book);
      let landed=false;
      for(const target of this.enemies)if(!target.dead&&target.x>=bounds.left&&target.x<=bounds.right&&Math.abs(target.y-cy)<=151&&target.z<=270){
        const directionFromCenter=direction(target.x-cx,action.direction);
        landed=this.hit(target,{...hit,dir:directionFromCenter,move:final?'ultimate_final':id,amount:hit.amount*(final?.42:.145),
          poise:hit.poise*(final?.42:.14),heavy:final,secondary:!final,piercesGuard:true})||landed;
      }
      if(final){
        this.freezeFrames=Math.max(this.freezeFrames,16); // This update consumes the first FROZEN tick.
        if(!landed)this.emit('shake',{x:cx,y:cy,actorId:p.uid,dir:action.direction,duration:.215,amount:9,data:{feel:'ultimate'}});
      }
      cast.beat++;
    }
    return cast.tick<30;
  }
  private afterImpactSlow(feel:HitFeel){
    if(feel.slowMs<=0||feel.timeScale>=1)return;
    this.slowMs=Math.max(this.slowMs,feel.slowMs);
    this.slowScale=Math.max(.05,feel.timeScale);
    this.slowCredit=0;
  }
  private slottedSkill(slot:number|null):SkillDefinition|undefined{
    const id=slot===null?null:this.book.equipped[slot],s=id?this.library.get(id):undefined;
    return s?.kind==='active'&&s.classId===this.book.classId&&this.book.skills[s.id]>0?s:undefined;
  }
  private capture(f:InputFrame){
    if(!f.light){
      this.lightHold=undefined;
      if(this.heldCharge===this.current&&this.heldCharge){
        if(f.lightCancelled)this.end('interrupted');
        else this.heldCharge.releaseRequested=true;
      }
      this.heldCharge=undefined;
    }
    const p=this.player;
    this.intent=f;
    const rearGuard=this.riposteRearCatch&&this.riposteTarget?.definitionId==='ringless'&&p.statuses.riposte>0?this.riposteTarget:undefined;
    if(f.padLost)for(const loss of f.padLost){
      this.pending=this.pending.filter(c=>{
        if(c.padEpoch!==loss.epoch)return true;
        // Aggregate Heavy stayed held exactly through disconnection. Its sole
        // press remains live if a keyboard/mouse/touch source now carries it.
        if(loss.heavy==='continued'&&c.kind==='heavy'&&!c.released){delete c.padEpoch;return true;}
        return false;
      });
      if(loss.heavy==='lost'&&this.current?.motion.family==='charge'&&!this.current.releaseRequested)this.end('interrupted');
    }
    if(f.x&&f.x!==this.lastInputX){this.facingBefore=p.dir;this.turn=direction(f.x);this.turnAge=.43;}
    this.lastInputX=f.x;
    if(f.events){
      for(const e of f.events){
        if(e.kind==='heavy-cancel'){
          // Discard the preceding uncommitted press, not real releases or
          // unrelated buffered commands. Paid actions already in flight stay real.
          for(let i=this.pending.length-1;i>=0;i--){
            const c=this.pending[i];
            if(c.kind==='heavy'&&!c.released){this.pending.splice(i,1);break;}
          }
          if(this.current?.motion.family==='charge'&&!this.current.releaseRequested)this.end('interrupted');
          continue;
        }
        if(e.kind==='heavy-release'){
          // A release belongs to the newest still-pending press, not an earlier charged attack.
          const queued=[...this.pending].reverse().find(c=>c.kind==='heavy'&&!c.released);
          if(queued)queued.released=true;
          else if(this.current?.motion.family==='charge'){
            if(this.book.classId==='mage'&&e.x)this.player.dir=this.current.direction=direction(e.x,this.current.direction);
            this.current.releaseRequested=true;
          }
          continue;
        }
        // An empty slot is not a pending attack. It must not claim this
        // sample or a place ahead of a real follow-up in the buffer.
        if(e.kind==='skill'&&!this.slottedSkill(e.slot))continue;
        if(e.kind==='dodge'||e.kind==='parry'){
          // Defensive intent explicitly interrupts stale offensive buffer.
          this.pending=[];
        }
        if(this.pending.length<12){
          const c:Command={kind:e.kind==='heal'?'drink':e.kind,x:e.x,y:e.kind==='light'||e.kind==='heavy'||e.kind==='skill'?0:e.y,slot:e.slot,left:BUFFER,pressed:true};
          if(e.padEpoch!==undefined)c.padEpoch=e.padEpoch;
          if(c.kind==='light'&&rearGuard)c.afterRearGuard=rearGuard;
          const a=this.current;
          // Recall the catch at the key edge, not an enemy hit we have not
          // seen yet. A buffered early Needle must never sell the shell.
          if(c.kind==='skill'&&this.mirrorDirection(c.x,c.y)&&a&&this.caughtMirrorCasts.has(a))c.afterMirrorCatch=a;
          this.pending.push(c);
        }
      }
      return;
    }
    const escape=f.dodge?'dodge':f.parry?'parry':null;
    if(escape)this.pending=[];
    // A tap can start and end entirely inside one rendered frame. Retain the
    // chord in action order (e.g. rising heavy then chase jump), including
    // edges that share the same fixed sample.
    const edges:Intent[]=[];
    if(escape)edges.push(escape);
    if(f.heal)edges.push('drink');
    if(this.slottedSkill(f.skill))edges.push('skill');
    if(f.heavyPressed)edges.push('heavy');
    if(f.jump)edges.push('jump');
    if(f.lightPressed)edges.push('light');
    if(edges.length){
      const rest=this.pending.filter(c=>!edges.includes(c.kind));
      const heldEscape=rest.filter(c=>c.kind==='dodge'||c.kind==='parry');
      const a=this.current,catchRead=this.mirrorDirection(f.x,0)&&a&&this.caughtMirrorCasts.has(a)?a:undefined;
      const next=edges.map(kind=>({kind,x:f.x,y:kind==='light'||kind==='heavy'||kind==='skill'?0:f.y,slot:f.skill,left:BUFFER,released:f.heavyReleased,pressed:true,
        ...(kind==='light'&&rearGuard?{afterRearGuard:rearGuard}:{}),
        ...(kind==='skill'&&catchRead?{afterMirrorCatch:catchRead}:{})}));
      // An ordinary light tap cannot erase a buffered skill or escape.
      this.pending=[...heldEscape,...next.filter(c=>c.kind!=='light'),...rest.filter(c=>!heldEscape.includes(c)),...next.filter(c=>c.kind==='light')].slice(0,2);
    }
    if(f.heavyReleased){
      if(this.current?.motion.family==='charge'){
        if(this.book.classId==='mage'&&f.x)this.player.dir=this.current.direction=direction(f.x,this.current.direction);
        this.current.releaseRequested=true;
      }
      const heavy=this.pending.find(c=>c.kind==='heavy');if(heavy)heavy.released=true;
    }
  }
  private step(dt:number){
    this.time+=dt;const p=this.player;
    for(const a of [p,...this.enemies]){
      a.previous=foot(a);a.poseTime+=dt;
      if(!a.dead)this.vitals(a,dt);
      else if(a.statuses.deathDrift>0){
        // A killing blow still transfers momentum to the falling body. Dead
        // targets are excluded from every combat query throughout the recoil.
        a.statuses.deathDrift=Math.max(0,a.statuses.deathDrift-dt);
        a.x=clamp(a.x+a.vx*dt,38,this.width-38);a.vx*=Math.exp(-7*dt);
        if(a.z>0||a.vz>0){a.vz-=1220*dt;a.z=Math.max(0,a.z+a.vz*dt);if(!a.z)a.vz=0;}
        if(!a.statuses.deathDrift){a.vx=0;a.vz=0;a.z=0;}
      }
    }
    this.turnAge=Math.max(0,this.turnAge-dt);if(!this.turnAge)this.turn=0;
    this.comboTime=Math.max(0,this.comboTime-dt);if(!this.comboTime){this.combo=0;this.comboDamage=0;}
    this.chainTime=Math.max(0,this.chainTime-dt);if(!this.chainTime)this.chain=0;
    // A cooldown beyond this request's remaining buffer can't resolve.
    // Drop only that impossible edge so it can't swallow a later legal one.
    // A skill or defense that can be ready in time keeps its queue priority.
    let waitingForCooldown=false;
    while(this.pending.length){
      const queued=this.pending[0];
      const skill=queued.kind==='skill'?this.slottedSkill(queued.slot):undefined;
      if(queued.kind==='skill'&&!skill){this.pending.shift();continue;}
      // A ready but unaffordable mage spell still reports the shortfall.
      // It doesn't spend the very beat of an explicitly pressed, legal J.
      const fallback=this.pending[1];
      if(skill?.classId==='mage'&&!p.cooldowns[skill.id]&&fallback?.kind==='light'&&fallback.pressed&&
        this.allowed('skill',queued)&&this.allowed('light',fallback)&&p.mana<skillCost(skill).amount){
        this.resourceTip('mana');this.pending.shift();continue;
      }
      // If the drink is ready to be interpreted but cannot start, don't make
      // a nonexistent animation consume the next independently legal edge.
      if(queued.kind==='drink'&&this.allowed('drink')&&!this.canDrink()){
        this.pending.shift();continue;
      }
      const cooldown=queued.kind==='dodge'?p.cooldowns.dodge:
        queued.kind==='parry'?p.cooldowns.parry:skill?p.cooldowns[skill.id]:0;
      if(!cooldown)break;
      // Only reserve priority if this cooldown can really reach zero on a
      // remaining fixed step. Timer subtraction can leave a tiny positive
      // residual on the nominal boundary; do not stall a ready next key.
      if(cooldown<=queued.left+.00001){
        if(!skill)break; // Dodge/parry already defer at their original readiness gate.
        let residual=cooldown;
        for(let ticks=Math.round(queued.left/STEP);ticks>0&&residual>0;ticks--)residual-=STEP;
        if(residual<=0){waitingForCooldown=true;break;}
      }
      this.pending.shift();
    }
    const cmd=this.pending[0];
    if(cmd){
      if(!waitingForCooldown&&this.allowed(cmd.kind,cmd)){this.pending.shift();this.command(cmd);}
      for(const queued of this.pending)queued.left-=dt;
      this.pending=this.pending.filter(queued=>queued.left>=-.00001);
    }else this.advanceHeldLight();
    this.playerStep(dt);this.foes.update(dt,this.time);this.fx.update(dt);
    for(const a of this.enemies){
      if(a.dead)continue;
      const burning=this.burns.get(a.uid);
      if(burning&&a.statuses.burn<=0)this.burns.delete(a.uid);
      else if(burning&&this.time>=burning.next){burning.next+=.52;this.hit(a,burning.hit);}
    }
    for(let i=this.enemies.length-1;i>=0;i--){const e=this.enemies[i];if(e.dead&&e.statuses.temporary&&e.poseTime>.72){this.foes.forget(e.uid);this.enemies.splice(i,1);}}
    const incoming=this.foes.nextWave();
    if(incoming!==undefined)this.emit('message',{actorId:p.uid,kind:'encounter-wave',amount:incoming+1,text:'第 '+(incoming+1)+' 波'});
    if(!this.complete&&this.config.enemies.length&&!this.foes.pendingWaves&&this.enemies.every(e=>e.dead||!!e.statuses.temporary)){
      this.complete=true;for(const e of this.enemies)if(e.statuses.temporary){e.dead=true;e.hp=0;pose(e,'dead');}
      this.fx.clear();this.emit('clear',{actorId:p.uid,kind:'room_clear'});
    }
  }
  private advanceHeldLight(){
    const hold=this.lightHold,p=this.player;
    if(!hold||!this.intent.light)return;
    if(p.stagger>0||p.dead||p.statuses.down>0){this.lightHold=undefined;return;}
    if(hold.eligible===undefined){
      if(!this.allowed('light'))return;
      hold.eligible=this.time;
    }
    if(this.time-hold.eligible+1e-6<(hold.air?.20:.30))return;
    this.lightHold=undefined;
    if(hold.air&&this.book.classId==='swordsman'){
      if(p.z>1){this.begin(airChain[2],p.dir);this.dive();}
      return;
    }
    this.startCharge(p.dir,true);
  }
  private startCharge(dir:Direction,fromLight=false,released=false){
    const p=this.player,mage=this.book.classId==='mage';
    if(mage&&p.mana<6){this.resourceTip('mana');return;}
    if(!mage&&p.stamina<9){this.resourceTip('stamina');return;}
    const m=castMotion(mage?'mage_charge':'sword_charge',mage?'合棱凝光':'抱锋',0,1.15,.03);m.family='charge';
    const a=this.begin(m,dir);a.releaseRequested=released;
    if(fromLight)this.heldCharge=a;
  }
  private vitals(a:ActorViewState,dt:number){
    for(const k of temporaryTimers)if(a.statuses[k]>0)a.statuses[k]=Math.max(0,a.statuses[k]-dt);
    if(a.boss&&a.poise<=0&&!a.dead&&!(a.statuses.bossCollapse>0))a.poise=a.maxPoise;
    if(a.statuses.slow>0)this.updateFrost(a,dt);
    for(const k of Object.keys(a.cooldowns))a.cooldowns[k]=Math.max(0,a.cooldowns[k]-dt);
    a.invulnerable=Math.max(0,a.invulnerable-dt);a.hitFlash=Math.max(0,a.hitFlash-dt);a.stagger=Math.max(0,a.stagger-dt);
    if(!a.statuses.wardTime)a.statuses.ward=0;
    if(!a.statuses.guard)a.statuses.counter=0;
    if(a.team==='player'){
      if(!a.statuses.parryImprint)this.parryImprintSource=undefined;
      if(!(a.statuses.staminaDelay>0))a.stamina=Math.min(a.maxStamina,a.stamina+this.book.stats.staminaRegen*dt);
      if(!(a.statuses.manaDelay>0))a.mana=Math.min(a.maxMana,a.mana+this.book.stats.manaRegen*dt);
    }
    const beforeX=a.x,recoil=this.riposteRecoil;
    a.x=clamp(a.x+a.vx*dt,38,this.width-38);a.y=clamp(a.y+a.vy*dt,332,566);
    const followsParry=recoil?.target===a&&a.vx===recoil.velocity;
    if(followsParry)recoil.distance+=a.x-beforeX;
    a.vx*=Math.exp(-8*dt);a.vy*=Math.exp(-8*dt);
    if(followsParry)recoil.velocity=a.vx;
    if(a.z>0||a.vz>0){
      a.vz-=(a.team==='player'?1270:1180)*dt;a.z+=a.vz*dt;
      if(a.z<=0){
        a.z=0;a.vz=0;a.statuses.land=.105;
        if(a.team==='player'){this.aerial=0;a.statuses.chase=0;this.emit('land',{...foot(a),actorId:a.uid});}
        else if(a.statuses.juggles){if(a.statuses.juggles>=3||a.statuses.slam){a.statuses.launchGuard=.64;a.statuses.down=.20;a.statuses.stand=.39;}a.statuses.juggles=0;a.statuses.slam=0;}
      }
    }
  }
  private presentGroundLesson():CombatSnapshot['groundLesson']{
    const a=this.current,p=this.player;
    if(!a||p.dead||this.complete||p.z>1||!groundChain.includes(a.motion)||p.stagger>0||p.statuses.down>0||p.statuses.stand>0)return undefined;
    if(a.motion===groundChain[3]&&this.groundedChaseActions.has(a)&&this.chaseTarget&&!this.chaseTarget.dead&&
      !this.pending.length&&this.allowed('jump'))return 'chase';
    if(a.motion!==groundChain[5]&&this.groundedConfirmActions.has(a))return 'link';
    // Startup is not a miss, and anything that actually touched (including a
    // guard) should not tell the player to aim again.
    if(a.released&&!a.hit&&a.age>=activeEnd(a.motion)&&!this.allowed('light'))return 'miss';
    return undefined;
  }
  private presentMirrorCounter():CombatSnapshot['mirrorCounter']{
    const a=this.current,p=this.player;
    if(a?.motion.id!=='ice_mirror'||p.dead||this.complete||p.stagger>0||p.statuses.down>0||p.statuses.stand>0||
      canCancel(a.motion,a.age,a.hit,'skill',false))return undefined;
    const needle=this.slottedSkill(this.book.equipped.indexOf('rime_bolt'));
    if(!needle||p.cooldowns[needle.id]>STEP||p.mana<skillCost(needle).amount)return undefined;
    // From the actual paid windup, teach the choice before the short contact.
    // Only a true bound, fully absorbed hit may turn that advice into "ready".
    if(!a.released)return 'prepare';
    if(!(p.statuses.ward>0&&p.statuses.wardTime>STEP))return undefined;
    // An earlier buffered action still owns the next decision; don't offer a paid branch it would block.
    return this.caughtMirrorCasts.has(a)?this.pending.length?undefined:'ready':'prepare';
  }
  private mirrorCanPlant(){return this.player.z===0&&this.current?.start.z===0;}
  private mirrorDirection(x:number,y:number):boolean{
    return !!(x&&!y||y&&!x&&this.mirrorCanPlant());
  }
  private mirrorColdBranch(c:Command):boolean{
    const a=this.current,p=this.player;
    // Spend real remaining ward only on an intentional option after this
    // mirror's own catch: one axis names either the existing level needle
    // or, on ground, the existing planted fence. Before the hit, after the
    // recovery gate, and diagonally the normal protected shot still wins.
    return !!(a&&c.afterMirrorCatch===a&&p.statuses.ward>0&&p.statuses.wardTime>0&&
      c.kind==='skill'&&this.mirrorDirection(c.x,c.y)&&this.slottedSkill(c.slot)?.id==='rime_bolt'&&
      !canCancel(a.motion,a.age,a.hit,'skill',false));
  }
  private allowed(k:Intent,cmd?:Command){
    if(this.awakening)return false;
    const p=this.player,m=this.current;if(p.stagger>0||p.statuses.down>0||p.statuses.stand>0)return false;
    if(k==='skill'&&this.slottedSkill(cmd?.slot??null)?.ultimate)return true;
    if((k==='jump'&&p.z>0)||(k==='dodge'&&p.cooldowns.dodge>0)||(k==='parry'&&p.cooldowns.parry>0))return false;
    if(m&&p.statuses.cleanStep>0&&['dodge','mage_blink'].includes(m.motion.id)&&m.age>=.15&&(k==='light'||k==='skill'))return true;
    if(k==='light'&&m&&this.book.classId==='mage'&&m.motion.family==='light'){
      const recover=m.motion.id==='mage_orb'?.215:m.motion.id==='mage_twin'?.165:.133;
      if(m.age<m.motion.startup+recover)return false;
    }
    if(m&&(k==='dodge'||k==='parry')&&m.motion.family==='charge')return true;
    if(m&&k==='dodge'&&m.released&&m.age>=m.motion.startup)return true;
    if(m&&k==='skill'){
      if(m.motion.family==='light'&&m.released)return true;
      if(m.spell&&this.library.has(m.spell.id))return !m.spell.ultimate&&m.released&&m.age+1e-6>=m.motion.startup+STEP;
    }
    return (cmd&&this.mirrorColdBranch(cmd))||!m||canCancel(m.motion,m.age,m.hit,k,!!this.chaseTarget&&!this.chaseTarget.dead&&p.statuses.chase>0);
  }
  private begin(m:Motion,dir:Direction,spell?:SkillDefinition,aimSide=false):Action{
    if(m.family!=='light')this.lightHold=undefined;
    if(this.current){
      const old=this.current;
      this.emit('action',{actorId:'player',moveId:old.motion.id,phase:'cancel',kind:m.id});
      this.dropPaidGuard();
      if(old.hit&&['cast','defense','heavy'].includes(m.family)&&!(this.player.cooldowns.breath>0)){
        this.player.stamina=clamp(this.player.stamina+passive(this.book,'cancelRegen'),0,this.player.maxStamina);this.player.cooldowns.breath=.65;
      }
    }
    const p=this.player;p.dir=dir;p.poseTime=0;this.turn=0;
    if(p.classId==='swordsman'&&p.z<=1&&groundChain.some(v=>v.id===m.id)){
      let nearest:ActorViewState|undefined,best=Infinity;
      for(const foe of this.enemies){
        if(foe.dead||foe.statuses.anchor||Math.abs(foe.z-p.z)>48)continue;
        const x=(foe.x-p.x)*dir,y=foe.y-p.y;
        if(x<=0||x>120||Math.abs(y)>64)continue;
        const score=x*x+y*y;
        if(score<best){nearest=foe;best=score;}
      }
      if(nearest){
        p.dir=dir=direction(nearest.x-p.x,dir);
        p.y=clamp(p.y+clamp(nearest.y-p.y,-16,16),332,566);
        // The snap happens before the blade exists. Don't sweep the space
        // the preparatory alignment just skipped.
        p.previous.y=p.y;
      }
    }
    const reach=spell?.range??m.reach,depth=spell?.effect==='chain'?150:95;
    // A direction held on the pillar's cast edge lets the caster deliberately
    // place it ahead, not under a foe they just passed. Neutral casts and an
    // empty chosen side keep the existing close-contact lock.
    const front=aimSide&&spell?.id==='hearth_pillar'?
      this.fx.nearest(p,reach,depth,p,dir,e=>(e.x-p.x)*dir>=0):undefined;
    const target=front??this.fx.nearest(p,reach,depth);
    const a:Action={motion:m,age:0,startedAt:this.time,direction:dir,start:foot(p),target:target?foot(target):{x:clamp(p.x+dir*Math.min(spell?.range??m.reach,240),38,this.width-38),y:p.y,z:0},
      hit:false,released:false,beat:0,hitIds:new Set(),previousSweep:-1,charge:0,releaseRequested:false,spell,rank:spell?this.book.skills[spell.id]||1:1,
      power:1,poise:m.poise,chargeX:0,chargeY:0};
    this.current=a;
    this.emit('action',{...foot(p),actorId:p.uid,moveId:m.id,kind:m.family,phase:'start',dir,text:m.name,duration:lengthOf(m),
      targetX:a.target.x,targetY:a.target.y,element:spell?.element??'sword',data:{startup:m.startup,active:m.active,recovery:m.recovery}});
    return a;
  }
  private command(c:Command){
    const p=this.player,mage=this.book.classId==='mage';let face=direction(c.x||this.turn||p.dir,p.dir);
    if(c.kind==='light'){
      if(this.current?.motion.family==='charge')return;
      const vulnerable=p.z<1&&this.enemies.find(e=>e.boss&&!e.dead&&e.statuses.bossCollapse>.22&&Math.hypot(e.x-p.x,(e.y-p.y)*1.6)<=144);
      if(vulnerable){
        const move=castMotion('boss_execute','破誓处决',.17,.13,.42);move.family='heavy';
        const action=this.begin(move,direction(vulnerable.x-p.x,p.dir));
        action.targetUid=vulnerable.uid;
        vulnerable.stagger=Math.max(vulnerable.stagger,.7);p.invulnerable=Math.max(p.invulnerable,.57);
        return;
      }
      this.lightHold=this.intent.light?{air:p.z>1}:undefined;

      const evade=this.evadeTarget;
      let lamp:{dx:number;dy:number;target:string}|undefined;
      const beforePursuit=p.dir;
      if(p.z<2&&p.statuses.cleanStep>0&&this.book.passives.rootImprintPursuit&&evade&&!evade.dead){
        const dx=evade.x-p.x,dy=evade.y-p.y;
        // Pursuit assists a neutral or agreed horizontal input. Never turn
        // a deliberate opposing strike into a lunge at the dodged attacker.
        if(Math.hypot(dx,dy*1.65)<=260&&(!c.x||dx*c.x>=0)){
          const from=foot(p);face=direction(dx,face);
          // Do not cross the attacker or steer a second follow-up on a held key.
          const x=clamp(p.x+face*clamp(Math.abs(dx)-(mage?145:64),0,66),38,this.width-38),
            y=clamp(p.y+clamp(dy,-34,34),332,566);
          if(!mage&&p.z===0&&p.statuses.dodgeDraw>0&&!p.statuses.riposte&&Math.hypot(x-from.x,y-from.y)>.5)
            lamp={dx:x-from.x,dy:y-from.y,target:evade.uid};
          else{
            p.x=x;p.y=y;
            if(Math.hypot(x-from.x,y-from.y)>.5)
              this.emit('action',{...from,actorId:p.uid,targetId:evade.uid,targetX:x,targetY:y,phase:'imprint-pursuit',moveId:'pursuit',dir:face});
          }
        }
        this.evadeTarget=undefined;
      }
      // Ground-only. Airborne J belongs to the player's launcher follow-up.
      if(p.statuses.riposte>0&&p.z<=1){
        const target=this.riposteTarget,reach=mage?370:160;
        // The parry's own push doesn't revoke its near-side facing permission.
        // Real geometry below always uses live feet, not the caught position.
        const recoil=this.riposteRecoil;
        const pushed=recoil&&recoil.target===target?recoil.distance:0;
        const m={...forms.heavy,id:mage?'mage_riposte':'riposte',name:'誓隙处决',power:3.6,poise:105,startup:.08};
        if(target&&mage&&this.riposteFromMageWard&&c.pressed&&!c.x&&!target.dead&&target.invulnerable<=0){
          const rear=(target.x-p.x-pushed)*p.dir;
          // A fresh, directionless response only turns within the overlap
          // between the existing parry tolerance and old response tolerance.
          if(rear>=-48&&rear<-20&&Math.abs(target.y-p.y)<=50&&Math.abs(target.z-p.z)<=100)face=direction(target.x-p.x,face);
        }
        // A real L catch can admit shoulder overlap just past the facing.
        // Keep the true attacker on a fresh neutral response, but never
        // turn a deliberate move or let an old stagger buy a new window.
        const ringlessCatch=target?.definitionId==='ringless';
        if(target&&!mage&&this.riposteRearCatch&&c.pressed&&!c.x&&!this.intent.x&&!target.dead&&target.invulnerable<=0&&
          (!ringlessCatch||c.afterRearGuard===target&&target.statuses.opening>m.startup+STEP)){
          const rear=(target.x-p.x-pushed)*face;
          if(rear>=-48&&rear<-20&&Math.abs(target.y-p.y)<=m.lane+(ringlessCatch?12:0)){
            const toward=direction(target.x-p.x,face),feet=foot(p);
            // Use the original painted heavy arc at the current foot. This
            // never guarantees contact later or adds any reach/y/z padding.
            if(meleeContact(m,toward,target,feet,feet,0,1))face=toward;
          }
        }
        const iceCatch=!!(target&&!mage&&this.riposteFromIceCharge&&p.z===0&&target.z===0);
        const lane=target?target.y-p.y:0;
        const step=iceCatch&&c.pressed&&!c.x&&c.y*lane>0&&Math.abs(lane)>14
          ?clamp(p.y+Math.sign(lane)*Math.min(26,Math.abs(lane)-12),332,566)-p.y:0;
        // The guard can catch the shoulder farther across depth than the
        // blade can reach. Keep J ordinary there unless the player opts to
        // step in; the side cut gives up the original forward travel.
        const onLine=iceCatch?Math.abs(lane)<=50&&Math.abs(lane-step)<=m.lane:Math.abs(lane)<=50;
        if(target&&!target.dead&&(!target.boss||c.pressed)&&(target.x-p.x)*face>=-20&&(target.x-p.x)*face<=reach&&onLine){
          p.statuses.riposte=0;this.riposteTarget=undefined;this.riposteRecoil=undefined;this.riposteFromMageWard=false;
          this.riposteRearCatch=false;this.riposteFromIceCharge=false;
          const a=this.begin(step?{...m,name:'横踏反刃',travel:20}:m,face),imprint=this.parryImprintSource;
          if(step)a.chargeY=step;
          // A nearby enemy's ordinary poise break may own this J instead.
          if(imprint?.target===target&&!imprint.action&&p.statuses.parryImprint>0)imprint.action=a;
          if(mage){a.motion={...m,blade:undefined,travel:0};a.targetUid=target.uid;a.target=foot(target);a.spell=makeArt('mage_riposte','星锁裁决','beam','lightning',{range:420,width:49,power:3.4});}return;}
      }
      if(mage){
        const i=this.chain%3,s=mageNormals[i],m=castMotion(s.id,s.name,[.067,.084,.10][i],.076,[.135,.15,.17][i]);m.family='light';
        const a=this.begin(m,face,s);
        if(p.statuses.cleanStep>0){a.power=1.22;p.statuses.cleanStep=0;}
        this.chain=i+1;this.chainTime=.70;return;
      }
      const air=p.z>1;let m:Motion;
      if(air){
        const chased=this.chaseTarget;
        if(this.aerial===0&&c.pressed&&chased&&!chased.dead&&p.statuses.chase>0&&(
          c.x&&c.x===this.intent.x&&(chased.x-p.x)*c.x< -12||
          !c.x&&p.statuses.skyLift>0&&c.y&&c.y===this.intent.y&&(chased.y-p.y)*c.y< -12)){
          // The paid launcher can be left with a deliberate sideways first
          // cut. The original reverse-X escape keeps its broader scope.
          p.statuses.chase=0;this.chaseTarget=undefined;
        }
        m=airChain[Math.min(2,this.aerial++)];
      }
      else if(p.statuses.dodgeDraw>0){m=forms.draw;p.statuses.dodgeDraw=0;}
      else if(!mage&&this.intent.running&&c.x){m=forms.lunge;this.chain=0;}
      else if(c.x&&this.turnAge>0&&c.x!==this.facingBefore){m=forms.pivot;this.turnAge=0;}
      else {m=groundChain[this.chain%groundChain.length];this.chain=(this.chain+1)%groundChain.length;}
      const a=this.begin(m,face);this.chainTime=.70;
      if(m===groundChain[5]&&c.pressed&&!c.x&&!c.y){
        // A deliberate neutral sixth tap loads the rear heel. Repeating J
        // or asking for a direction keeps the original pressure step.
        // Read available room once, so backing against a wall can't mint reach.
        const backSpace=face===1?p.x-38:this.width-38-p.x;
        this.finisherLoad.set(a,Math.max(0,Math.min(22,backSpace-3)));
      }
      if(m===forms.draw&&lamp){
        this.lampSteps.set(a,lamp);
        a.variant=beforePursuit===face?'lamp-pursuit':'lamp-pursuit-turn';
      }
      if(m===forms.draw&&p.statuses.cleanStep>0){a.power=1.24;p.statuses.cleanStep=0;}
      if(m.landing)this.dive();return;
    }
    if(c.kind==='heavy'){
      this.lightHold=undefined;
      this.startCharge(face,false,!!c.released||!this.intent.heavy);
      return;
    }
    if(c.kind==='skill'){
      const s=this.slottedSkill(c.slot);
      if(!s||p.cooldowns[s.id]>0)return;
      const confirm=s.id==='cinder_slash'&&!!this.current&&this.groundedConfirmActions.has(this.current);
      const cost=skillCost(s,confirm);
      const previous=this.current?.spell;
      const penalty=previous&&this.library.has(previous.id)&&!previous.ultimate&&!s.ultimate?(mage?p.maxMana:p.maxStamina)*.10:0;
      if(!this.pay(cost.kind,cost.amount+penalty))return;
      this.lightHold=undefined;
      if(this.mirrorColdBranch(c)){
        // Only spend the remainder once the normal Needle cost was paid.
        const remainder=p.statuses.ward;p.statuses.ward=0;p.statuses.wardTime=0;
        this.emit('action',{...foot(p),actorId:p.uid,moveId:s.id,phase:'mirror-counter',kind:'ward-spent',amount:remainder,dir:face,
          data:{mirrorBranch:c.y?'fence':'needle'}});
      }
      const cutLane=ashStepLane(s.id,p.z,c.x,c.y),m=skillMotion(s,this.book,p.z>1,cutLane);
      if(s.id==='moon_thrust'&&p.z<=1&&c.y>0&&!c.x){
        // A lowered heel keeps this paid thrust on the near side. It spends
        // the same stroke, but gives up the old cross-through distance.
        m.travel=106;m.name='驻月刺';
      }
      const a=this.begin(m,face,s,!!c.x),rank=this.book.skills[s.id];
      if(s.ultimate){
        this.awakening={action:a,tick:0,beat:0};p.invulnerable=Math.max(p.invulnerable,STEP*2);
        this.emit('action',{...foot(p),actorId:p.uid,moveId:s.id,kind:'awakening',phase:'formation',dir:face,duration:1.6});
      }
      a.chargeX=c.x;a.chargeY=c.y;if(cutLane)a.variant='ash-step-depth';
      if(confirm){
        a.motion={...m,heavyContact:true,travel:m.travel+12,knock:146};
        this.emit('action',{...foot(p),actorId:p.uid,moveId:s.id,phase:'confirm',dir:face});
      }
      if(mage&&!['blink','ward'].includes(s.effect)&&this.marks.size>=3){
        a.power=1.35;this.reservedMarks.set(a,[...this.marks]);this.marks.clear();p.statuses.marks=0;
      }
      if(s.effect==='dash')p.invulnerable=Math.max(p.invulnerable,Math.min(.18,s.invulnerable??.16));
      if(s.superArmor)p.statuses.armor=s.superArmor;
      if(m.landing){a.power*=1+(s.airBonus??.40);this.dive();}
      p.cooldowns[s.id]=s.ultimate?30:Math.max(3,(s.cooldown??4)*(1-(s.rankCooldown??.06)*(rank-1))*(s.effect==='blink'?1-clamp(passive(this.book,'blinkHaste'),0,.48):1));
      this.chain=0;return;
    }
    if(c.kind==='jump'){
      const target=this.chaseTarget,a=this.current;
      const canFollow=target&&p.statuses.chase>0&&!target.dead;
      // A real lift from J4 or W+Heavy earns the immediate jump, not control of its direction.
      // Explicit retreat uses that same opening without the target tether.
      const retreat=canFollow&&!mage&&a&&(a.motion.id==='ground_4'||a.motion.id==='sword_rise')&&this.groundedChaseActions.has(a)&&
        !!c.x&&(target.x-p.x)*c.x<0;
      const follow=canFollow&&!retreat;
      this.end('jump');p.vz=follow?502:534;p.z=1;this.aerial=0;this.chain=0;p.statuses.chase=follow?.28:0;
      if(follow)p.dir=direction(target.x-p.x,face);
      else if(retreat)p.dir=face;
      pose(p,'jump');this.emit('action',{...foot(p),actorId:p.uid,moveId:'jump',phase:follow?'chase':'start',dir:p.dir});return;
    }
    if(c.kind==='dodge'){
      if(!this.pay('stamina',17))return;
      this.foes.notePlayer('dodge',this.time);
      const m=castMotion(mage?'mage_blink':'dodge',mage?'折光步':'侧步翻滚',.016,.19,.135);m.family='defense';
      const a=this.begin(m,face);a.chargeX=c.x||(!c.y?face:0);a.chargeY=c.y;
      p.invulnerable=.197;p.cooldowns.dodge=mage?.65:.52;if(!mage)p.statuses.dodgeDraw=.57;return;
    }
    if(c.kind==='parry'){
      if(!this.pay('stamina',10))return;
      const m=castMotion(mage?'mage_ward':'parry',mage?'折镜':'架锋',.018,.175,.16);m.family='defense';
      this.begin(m,face);p.statuses.guard=.193;p.cooldowns.parry=.62;return;
    }
    if(this.canDrink()){const m=castMotion('drink','饮下圣露',.235,.035,.23);m.family='drink';this.begin(m,p.dir);}
  }
  private canDrink(){const p=this.player;return p.flasks>0&&p.hp<p.maxHp-.5&&!p.cooldowns.heal;}
  private resourceTip(kind:'mana'|'stamina'){
    this.emit('message',{text:kind==='mana'?'星辉不足 · 轻击命中可回星辉':'气力不足'});
  }
  private pay(kind:'mana'|'stamina',cost:number){
    const p=this.player;if(p[kind]<cost){this.resourceTip(kind);return false;}
    p[kind]-=cost;p.statuses[kind==='mana'?'manaDelay':'staminaDelay']=kind==='mana'?.48:.29;return true;
  }
  private dive(){
    const p=this.player;p.vz=Math.min(p.vz,-720);p.statuses.chase=0;
  }
  private dropPaidGuard(){
    // The paid guard belongs to the drawn stance, not another action's pose.
    // An actual catch reads the counter amount before ending its stance.
    if(this.current?.motion.id!=='bell_counter')return;
    this.player.statuses.guard=0;this.player.statuses.counter=0;
  }
  private end(reason='end'){
    const action=this.current,p=this.player;
    if(action){
      // Paying for a windup still spends mana and cooldown. Only the
      // elemental charge returns if an enemy stopped it before emission.
      const marks=this.reservedMarks.get(action);
      if(marks&&reason==='interrupted'&&!action.released&&p.hp>0){
        for(const mark of marks)this.marks.add(mark);
        p.statuses.marks=this.marks.size;
      }
      this.reservedMarks.delete(action);
      this.emit('action',{...foot(p),actorId:'player',moveId:action.motion.id,phase:reason});
    }
    this.dropPaidGuard();this.current=null;this.player.action=null;this.player.charge=0;
  }
  private playerStep(dt:number){
    const p=this.player,frame=this.intent;let a=this.current;
    if(p.statuses.down>0||p.statuses.stand>0||p.stagger>0){
      if(a)this.end('interrupted');
      pose(p,p.statuses.down>0?'knockdown':p.statuses.stand>0?'rise':'hurt');
      return;
    }
    if(p.statuses.chase>0&&p.z>1&&this.chaseTarget&&!this.chaseTarget.dead){
      p.x+=clamp(this.chaseTarget.x-p.dir*59-p.x,-205*dt,205*dt);p.y+=clamp(this.chaseTarget.y-p.y,-105*dt,105*dt);
    }
    const mx=frame.x,my=frame.y,norm=Math.hypot(mx,my)||1;
    let speed=this.book.stats.speed*(frame.running?1.42:1);
    if(a){
      const m=a.motion,before=a.age;if(a.startedAt!==this.time)a.age+=dt;const end=activeEnd(m);
      const committedDive=m.id==='grave_dive'&&m.landing&&a.start.z>=45&&!!a.chargeX&&!a.chargeY&&p.previous.z>0;
      if(committedDive&&a.startedAt!==this.time){
        // Aerial horizontal intent commits to a landing side. Tie the
        // approach to real descent: never move twice while hitstop holds or
        // grant extra reach to the actual footprint when touching ground.
        const descended=Math.max(0,Math.min(a.start.z,p.previous.z)-p.z);
        p.x=clamp(p.x+a.direction*72*descended/a.start.z,38,this.width-38);
      }
      if(m.landing&&p.z>0)a.age=Math.min(a.age,Math.max(0,m.startup-.0001));
      const load=this.finisherLoad.get(a);
      let advance=rootAt(m,a.age,load)-rootAt(m,before,load);
      // Neutral third light step should not pass a solid target's center.
      // Real horizontal input still commits to a drive-through, as do all other thrusts.
      const checkedStep=m.id==='ground_3'&&(!mx||a.chargeY!==0);
      const plantedMoon=m.id==='moon_thrust'&&a.start.z<=1&&a.chargeY>0&&!a.chargeX;
      if(advance>0&&p.z<1&&m.blade&&(m.blade!=='thrust'||checkedStep||plantedMoon)&&m.id!=='sword_draw'){
        // A planted cut finishes at the near side of a solid body. A lunge,
        // dodge, deliberate walk or lane change can still cross through it.
        for(const e of this.enemies){
          const gap=(e.x-p.x)*a.direction;
          if(!e.dead&&e.z<22&&gap>=0&&Math.abs(p.y-e.y)<24)
            advance=Math.min(advance,Math.max(0,gap-(checkedStep?8:e.boss?55:e.elite?39:29)));
        }
      }
      p.x=clamp(p.x+a.direction*advance,38,this.width-38);
      const cutLane=a.variant==='ash-step-depth'?Math.sign(a.chargeY):0;
      if(cutLane&&m.travel>0){
        // Share the original dash clock. The player is actually in this lane
        // before sampling the blade: no wider hitbox or destination strike.
        const depth=Math.min(84,cutLane>0?566-a.start.y:a.start.y-332);
        const stride=(rootAt(m,a.age)-rootAt(m,before))/m.travel;
        p.y=clamp(p.y+cutLane*depth*stride,332,566);
      }
      if(m===groundChain[1]&&p.z===0&&a.age>end&&!mx&&!my&&!frame.light&&!this.pending.length&&this.groundedConfirmActions.has(a)){
        // A real, unlinked backcut gathers back into its stance. Holding
        // J, walking through, or committing another key never borrows its recovery.
        const settle=(age:number)=>{const u=clamp((age-end)/.105,0,1);return u*(2-u);};
        p.x=clamp(p.x-a.direction*17*(settle(a.age)-settle(before)),38,this.width-38);
      }
      if(m.id==='riposte'&&a.chargeY){
        const plant=(age:number)=>{const u=clamp(age/m.startup,0,1);return u*u*(3-2*u);};
        p.y=clamp(p.y+a.chargeY*(plant(a.age)-plant(before)),332,566);
      }
      if(m.id==='ground_3'&&a.chargeY){
        // Trade forward reach for a chosen lane. The committed foot passes
        // through the original blade sampler, not an enlarged hit box.
        const turn=(age:number)=>{const u=clamp(age/m.startup,0,1);return u*u*(3-2*u);};
        p.y=clamp(p.y+a.chargeY*34*(turn(a.age)-turn(before)),332,566);
      }
      if(m.id==='sky_break'&&a.start.z<=1&&a.chargeY&&!a.chargeX){
        // The paid launcher can step into a chosen depth before the blade
        // arrives. Move the player's own feet, never add reach or a fake lift.
        const step=(age:number)=>{const u=clamp(age/m.startup,0,1);return u*u*(3-2*u);};
        p.y=clamp(p.y+Math.sign(a.chargeY)*42*(step(a.age)-step(before)),332,566);
      }
      if(a.age>=end&&this.turn&&this.turn!==p.dir){p.dir=this.turn;p.statuses.turn=.09;this.turn=0;}
      speed*=m.family==='charge'?(this.book.classId==='mage'?.42:.21):m.blade?(a.age<end?.19:.47):
        m.family==='defense'||m.family==='drink'?.10:m.id==='meridian'||m.id==='sun_needle'||m.id==='falling_sun'?.18:this.book.classId==='mage'?.64:.38;
      if(m.id==='dodge'){
        const dx=a.chargeX,dy=a.chargeY,n=Math.hypot(dx,dy)||1;
        const portion=Math.max(0,Math.min(a.age,.255)-Math.min(before,.255));
        p.x+=dx/n*650*portion;p.y+=dy/n*405*portion;
      }
      if(m.family==='charge'){
        if(this.book.classId==='mage'&&mx&&!a.releaseRequested)
          p.dir=a.direction=direction(mx,a.direction);
        const cap=this.book.classId==='mage'?clamp((p.mana-6)/8,0,1):1;
        a.charge=clamp(a.age/CHARGE_SECONDS,0,cap);p.charge=a.charge;
        if(a.releaseRequested||a.age>=1.10){this.unleash(a);return;}
      }
      if(this.awakening)speed=0;
      // Movement for this fixed step must precede sockets, melee sweeps and releases.
      // The actor displayed during hitstop is now at the same foot point as the hit.
      p.x=clamp(p.x+(committedDive?0:mx/norm)*speed*dt,38,this.width-38);
      // This paid angled route is locked; the steering key is not a second step.
      p.y=clamp(p.y+(cutLane?0:my/norm)*speed*.76*dt,332,566);speed=0;
      const lamp=this.lampSteps.get(a);
      if(lamp){
        // Pay the existing advance through the prep and settle before the
        // first blade sample. Do not teleport, track, or extend the strike.
        const settle=Math.max(STEP,m.startup-STEP),amount=clamp(a.age/settle,0,1),prev=clamp(before/settle,0,1);
        p.x=clamp(p.x+lamp.dx*(amount-prev),38,this.width-38);
        p.y=clamp(p.y+lamp.dy*(amount-prev),332,566);
        if(amount===1){
          this.lampSteps.delete(a);
          this.emit('action',{...a.start,actorId:p.uid,targetId:lamp.target,targetX:p.x,targetY:p.y,
            phase:'imprint-pursuit',moveId:'pursuit',dir:a.direction});
        }
      }
      // The chain now paints contact on its first active frame. The separate
      // neutral heavy still has its own overhead commitment key.
      const strikeAge=m.startup+m.active*downstrokeCommit(m.id);
      const due=a.age+.000001>=strikeAge&&(!m.landing||p.z<=0);
      if(due&&!a.released&&m.family!=='charge'){
        a.released=true;this.emit('action',{...foot(p),actorId:p.uid,moveId:m.id,phase:'strike',kind:a.spell?.effect??m.blade??m.family,
          dir:a.direction,targetX:a.target.x,targetY:a.target.y,element:a.spell?.element??'sword',heavy:m.family==='heavy'||m.heavyContact});
        if(m.family==='drink'){
          if(p.flasks>0&&p.hp<p.maxHp){this.foes.notePlayer('heal',this.time);p.flasks--;const gain=Math.min(p.maxHp-p.hp,p.maxHp*(.60+(this.book.passives.flaskBonus||0)));p.hp+=gain;p.cooldowns.heal=.82;
            p.invulnerable=Math.max(p.invulnerable,.15);
            this.emit('heal',{...foot(p),actorId:p.uid,moveId:'drink',amount:Math.round(gain)});}
        }else if(m.id==='boss_execute'){
          const foe=this.enemies.find(e=>e.uid===a.targetUid&&!e.dead&&e.statuses.bossCollapse>0);
          if(foe){
            foe.statuses.bossCollapse=0;foe.poise=foe.maxPoise;
            this.hit(foe,{attacker:p,move:m.id,amount:Math.max(this.book.stats.attack*3.9,foe.maxHp*.14),poise:0,
              dir:a.direction,element:this.book.classId==='mage'?'arcane':'sword',heavy:true,piercesGuard:true,sourceAction:a});
          }
        }else if(m.id==='mage_blink'){
          const n=Math.hypot(a.chargeX,a.chargeY)||1;
          p.x=clamp(p.x+a.chargeX/n*167,38,this.width-38);p.y=clamp(p.y+a.chargeY/n*108,332,566);
          this.emit('action',{...a.start,actorId:p.uid,moveId:m.id,phase:'blink',targetX:p.x,targetY:p.y});
        }else if(a.spell&&!a.spell.ultimate)releaseArt(this,this.fx,a,this.book);
      }
      if(a.released&&(m.blade||a.spell?.effect==='dash')&&a.previousSweep<1){
        const progress=clamp((a.age-m.startup)/Math.max(.001,m.active),0,1);
        const previous=Math.max(0,a.previousSweep),delta=a.age-before;
        const footAt=(fraction:number)=>between(p.previous,p,delta>0?clamp((m.startup+fraction*m.active-before)/delta,0,1):1);
        const hit=skillHit(this,a,this.book),dash=a.spell?.effect==='dash';
        if(m.id==='heel_break')hit.element='physical';
        const windows=dash?dashCuts:fullCut;
        for(const [beat,window] of windows.entries()){
          const lo=Math.max(previous,window.start),hi=Math.min(progress,window.end);
          if(lo>hi)continue;
          if(dash&&a.beat<=beat){
            a.beat=beat+1;
            this.emit('action',{...foot(p),actorId:p.uid,moveId:m.id,phase:'volley',kind:'dash',dir:a.direction,data:{beat:a.beat}});
          }
          const from=footAt(lo),to=footAt(hi),last=beat===2;
          for(const e of this.enemies){
            const key=dash?beat+'/'+e.uid:e.uid;
            if(e.dead||a.hitIds.has(key))continue;
            let bladeSweep:BladeContactSweep|undefined;
            const contact=meleeContact(m,a.direction,e,from,to,lo,hi,dash?s=>{bladeSweep=s;}:undefined);
            if(!contact)continue;
            const liftsBefore=e.statuses.juggles||0;
            const touched=this.hit(e,dash?{...hit,point:contact,bladeSweep,amount:hit.amount*(last?.43:.31),poise:hit.poise*(last?.44:.28),
              knock:last?112:24,heavy:last}:{...hit,point:contact});
            if(!touched)continue;
            a.hitIds.add(key);
            // Existing rise (and a fatal hit's cosmetic corpse drift) are not a new launch.
            if(m.launch&&!e.dead&&(e.statuses.juggles||0)>liftsBefore){
              // Open a new chase only at this ground action's first real lift.
              // Later contacts by this same attack still choose the nearer body;
              // aerial re-lifts keep their existing follow-through choice.
              const freshGroundLift=a.start.z<=1&&!this.groundedChaseActions.has(a);
              if(freshGroundLift)this.groundedChaseActions.add(a);
              if(freshGroundLift||!this.chaseTarget||this.chaseTarget.dead||Math.abs(e.x-p.x)<Math.abs(this.chaseTarget.x-p.x))this.chaseTarget=e;
              p.statuses.chase=.47;
              if(a.spell?.effect==='launch'&&p.z<1){
                p.z=1;p.vz=448;this.aerial=0;
                if(m.id==='sky_break')p.statuses.skyLift=.45;
                this.emit('action',{...foot(p),actorId:p.uid,targetId:e.uid,moveId:m.id,phase:'chase',dir:a.direction});
              }
            }
            if(p.z>0&&!m.slam&&m.family==='light')p.vz=Math.max(p.vz,102);
          }
        }
        a.previousSweep=progress;
      }
      const phase=a.age<strikeAge?'startup':a.age<end?'active':'recovery',duration=lengthOf(m);
      // Only the already-paid grounded confirmation upgrades this Q to heavy contact.
      // Expose that choice to the pose sampler; it doesn't add any contact or action.
      const variant=m.id==='cinder_slash'&&m.heavyContact?'cinder-confirm':a.variant;
      p.action={id:m.id,name:m.name,kind:a.spell?.effect??m.family,phase,...(m.landing?{landsFromAir:true as const}:{}),...(variant?{variant}:{}),elapsed:a.age,duration,startup:m.startup,active:m.active,recovery:m.recovery,dir:a.direction,hit:a.hit,progress:clamp(a.age/duration,0,1)};
      const actionPose:ActorPose=m.family==='charge'?'charge':m.family==='heavy'?'heavy':m.id==='dodge'||m.id==='mage_blink'?'dodge':
        m.family==='defense'||a.spell?.effect==='ward'||a.spell?.effect==='counter'?'guard':
        this.book.classId==='mage'||m.family==='drink'?'cast':m.family==='cast'&&!m.blade?'cast':'attack';
      pose(p,actionPose);
      if(a.age>=duration&&(!m.landing||a.released))this.end();
    }else{
      if(mx){const dir=direction(mx);if(dir!==p.dir)p.statuses.turn=.095;p.dir=dir;}
      pose(p,p.z>1?(p.vz>230?'jump':'air'):p.statuses.land>0?'land':p.statuses.turn>0?'turn':Math.abs(mx)+Math.abs(my)>0?'run':'idle');
    }
    p.x=clamp(p.x+mx/norm*speed*dt,38,this.width-38);p.y=clamp(p.y+my/norm*speed*.76*dt,332,566);
  }
  private unleash(gather:Action){
    const p=this.player,mage=this.book.classId==='mage',amount=mage?Math.min(gather.charge,clamp((p.mana-6)/8,0,1)):gather.charge;
    const charged=gather.age+1e-6>=.82&&(!mage||amount>=1-1e-6);
    if(this.book.classId==='mage'){
      if(!this.pay('mana',6+Math.floor(amount*8))){this.end();return;}
      const s=makeArt('mage_prism',charged?'星棱贯日':'棱光','beam','lightning',{range:335+amount*410,width:charged?52:28,power:1.05+amount*1.96,poiseDamage:23+amount*38,hits:charged?3:1});
      const a=this.begin(castMotion(s.id,s.name,charged?.112:.080,charged?.17:.075,charged?.20:.15),gather.direction,s);a.charge=amount;return;
    }
    if(!this.pay('stamina',9)){this.end();return;}
    if(!charged){const a=this.begin(forms.heavy,gather.direction);a.power=1+amount*.36;return;}
    const qi=p.statuses.swordQi||0;p.statuses.swordQi=0;
    const s=makeArt('sword_crescent','叠潮出鞘','wave','sword',{classId:'swordsman',range:460+amount*250+qi*30,speed:710,
      pierce:2+qi,power:1.42+amount*.85+qi*.18,poiseDamage:36+amount*18,color:'#8addca'});
    const m=castMotion(s.id,s.name,.105,.09,.20);m.family='heavy';m.travel=16;
    const a=this.begin(m,gather.direction,s);a.charge=amount;
  }
  private applyFrost(target:ActorViewState,strength:number,skill:boolean){
    let frost=this.frost.get(target);
    if(!frost){frost={layers:new Map(),skillMark:0};this.frost.set(target,frost);}
    // Only a skill can refresh the relay mark. Even at equal slow strength
    // (boss cap), a basic frost hit refreshes slow, not skill provenance.
    if(skill)frost.skillMark=FROST_DURATION;
    // A new, stronger hit covers any older, weaker entries for its entire
    // lifetime. A lighter hit may only extend its own, weaker tail.
    for(const old of frost.layers.keys())if(old<strength)frost.layers.delete(old);
    frost.layers.set(strength,FROST_DURATION);this.updateFrost(target,0);
  }
  private updateFrost(target:ActorViewState,dt:number){
    const frost=this.frost.get(target);if(!frost)return;
    let strongest=0,remaining=0;
    for(const [strength,duration] of frost.layers){
      const left=Math.max(0,duration-dt);
      if(!left){frost.layers.delete(strength);continue;}
      frost.layers.set(strength,left);
      strongest=Math.max(strongest,strength);remaining=Math.max(remaining,left);
    }
    frost.skillMark=Math.max(0,frost.skillMark-dt);
    target.statuses.slow=remaining;
    if(target.statuses.fanWingFrost>0&&!frost.layers.has(target.statuses.fanWingFrost))target.statuses.fanWingFrost=0;
    target.statuses.skillFrost=strongest>0&&frost.skillMark>0?1:0;
    // Observe the real paid mark for presentation; slow has its own tail.
    target.statuses.skillFrostTime=target.statuses.skillFrost?frost.skillMark:0;
    if(strongest>0)target.statuses.slowPower=strongest;
    else this.frost.delete(target);
  }
  private ashStepPastLockedShield(target:ActorViewState,h:Hit):boolean{
    // A committed shield bash still faces its locked side. A light beat of
    // Ashen Step can touch the exposed back using a blade swept behind the
    // player; the dash's travel direction is not the side of that contact.
    const blade=h.bladeSweep?.contact,point=h.point,action=target.action;
    const locked=target.definitionId==='rootguard'?'rootguard-0':target.definitionId==='bellpilgrim'?'bellpilgrim-1':null;
    if(h.move!=='ashen_step'||h.heavy||h.secondary||h.attacker!==this.player||!blade||!point
      ||target.z!==0||h.attacker.z!==0||!locked||action?.id!==locked||action.phase!=='active'||action.dir!==target.dir
      ||target.statuses.opening>0||target.statuses.frontalBreak>0)return false;
    const back=-body(target).x,side=(x:number)=>(x-target.x)*target.dir;
    return side(h.attacker.x)<back&&side(blade.hand.x)<back&&side(point.x)<=back;
  }
  hit(target:ActorViewState,h:Hit):boolean{
    if(target.dead||target===this.player&&this.awakening)return false;
    const p=this.player,enemy=target.team==='enemy';
    if(target.invulnerable>0){
      const dodge=this.current;
      if(!enemy&&!h.secondary&&dodge&&['dodge','mage_blink'].includes(dodge.motion.id)&&dodge.age<=.13&&!dodge.hit){
        dodge.hit=true;this.evadeTarget=h.attacker;p.statuses.cleanStep=.54;p.stamina=Math.min(p.maxStamina,p.stamina+6);
        this.emit('action',{...foot(p),actorId:p.uid,targetId:h.attacker.uid,moveId:dodge.motion.id,phase:'evade',dir:p.dir});
      }
      return false;
    }
    if(!enemy&&p.statuses.guard>0&&h.parryable!==false&&(h.attacker.x-p.x)*p.dir>=-48){
      const counter=p.statuses.counter||0;p.statuses.guard=0;p.statuses.counter=0;p.invulnerable=.21;p.statuses.riposte=1.35;this.riposteTarget=h.attacker;this.riposteRecoil=undefined;
      this.riposteFromMageWard=this.current?.motion.id==='mage_ward';
      this.riposteRearCatch=this.current?.motion.id==='parry'&&(
        h.move==='thornhound-0'&&h.attacker.definitionId==='thornhound'||
        (h.move==='ringless-0'||h.move==='ringless-6')&&h.attacker.definitionId==='ringless');
      this.riposteFromIceCharge=this.current?.motion.id==='parry'&&h.move==='icecharger-0'&&h.attacker.definitionId==='icecharger';
      if(this.riposteFromMageWard||this.current?.motion.id==='parry')p.statuses.guardCatch=.0834;
      p.statuses.parryImprint=this.book.passives.rootImprintCounter?1.35:0;
      this.parryImprintSource=undefined;
      this.end('parry');this.foes.interrupt(h.attacker);h.attacker.stagger=h.attacker.boss?.76:1.0;h.attacker.statuses.opening=h.attacker.stagger;
      if(h.move==='rootwarden-0'&&h.attacker.uid==='chief/chief'&&!this.config.training){
        // Author the body on the contact sample, before fixed-step hitstop.
        // Start with the visible recoil, not the hurt sheet's idle-like lead.
        pose(h.attacker,'hurt');h.attacker.poseTime=.05;
      }
      p.stamina=clamp(p.stamina+12,0,p.maxStamina);this.emit('parry',{...foot(p),actorId:p.uid,targetId:h.attacker.uid,moveId:h.move,dir:p.dir,data:{feel:'parry'}});
      const feel=hitFeel.parry;
      this.freezeFrames=Math.max(this.freezeFrames,feel.stopFrames);
      this.emit('shake',{...foot(p),actorId:p.uid,dir:p.dir,amount:feel.cameraPx,duration:feel.cameraRecoveryMs/1000,data:{feel:'parry'}});
      if(p.classId==='swordsman')this.afterImpactSlow(feel);
      if(counter)this.hit(h.attacker,{attacker:p,move:'bell_counter',amount:counter,poise:72,knock:142,dir:p.dir,element:'sword',piercesGuard:true});
      if(!h.attacker.boss&&!h.attacker.statuses.anchor&&!h.attacker.dead){
        const away=direction(h.attacker.x-p.x,p.dir);
        const velocity=away*knockbackVelocity(feel.knockbackPx??0,STEP,!!h.attacker.elite);
        h.attacker.vx=velocity;
        if(this.riposteTarget===h.attacker)this.riposteRecoil={target:h.attacker,velocity,distance:0};
      }
      // Paid counter's own synchronous follow-up is part of this catch.
      if(p.statuses.parryImprint>0)this.parryImprintSource={target:h.attacker};
      return true;
    }
    const basicMagic=mageNormals.some(s=>s.id===h.move);
    let damage=h.amount,poiseDamage=h.poise,blocked=false;const def=enemy?this.foes.defs.get(target.uid):undefined;
    const treeGuard=def?.phaseGuard||0;
    const guardedRoot=target.statuses.rootBound>0||target.phase===2&&target.action?.phase==='startup';
    if(treeGuard&&guardedRoot&&target.stagger<=0&&!h.piercesGuard&&h.dir===-target.dir){
      damage*=1-treeGuard;poiseDamage*=.25;blocked=true;
      if(!target.statuses.armorShown){target.statuses.armorShown=1;this.emit('message',{...foot(target),targetId:target.uid,text:'根甲护身'});}
    }else if(enemy&&def?.block&&!h.piercesGuard&&h.dir===-target.dir&&target.stagger<=0&&target.action?.phase!=='recovery'
      &&!this.ashStepPastLockedShield(target,h)){
      damage*=1-def.block;poiseDamage*=h.move==='sword_heavy'?1.20:.67;blocked=!h.heavy;
    }
    const opening=enemy&&target.statuses.opening>0;
    if(opening){damage*=1.25;poiseDamage*=1.48;}
    else if(enemy&&target.action?.phase==='recovery'){damage*=1.14;poiseDamage*=1.21;}
    if(!enemy){
      damage*=this.config.difficulty==='explore'?.68:this.config.difficulty==='challenge'?1.13:.88;
      damage*=1-clamp(this.book.stats.defense,0,.70);
      const ward=target.statuses.ward||0;
      if(ward){
        const n=Math.min(ward,damage);target.statuses.ward-=n;damage-=n;
        if(damage<=0){
          const a=this.current;
          if(a?.motion.id==='ice_mirror'&&a.released&&p.statuses.ward>0)this.caughtMirrorCasts.add(a);
          p.invulnerable=.10;
          // The paid shell has protected the current cast. It didn't open an L
          // riposte or perform the evade tutorial, even when the attack itself
          // could have been parried by a separate, timed input.
          // Ice Mirror is the mage's only paid ward. Keep the existing shell
          // position for its renderer; add the swept point only for a real shot.
          const bolt=this.book.classId==='mage'&&h.enemyBolt&&h.point
            ?{enemyBolt:h.enemyBolt,contactX:h.point.x,contactY:h.point.y,contactZ:h.point.z}:undefined;
          this.emit('action',{...foot(p),actorId:p.uid,targetId:h.attacker.uid,moveId:'ward',phase:'ward-absorb',
            kind:'ward',element:'frost',amount:n,data:{sourceMove:h.move,...bolt}});
          return true;
        }
      }
    }
    const swordBody=enemy&&h.attacker===p&&p.classId==='swordsman'&&!h.secondary;
    if(enemy&&h.attacker===p)target.statuses.foregroundRead=.40;
    // Several impacts can resolve before the next AI tick. A graph boss must
    // still perform its committed phase change if a burst would end phase one.
    const floor=def?.graph&&target.phase===1?1:0;
    const actual=Math.min(target.hp-floor,Math.max(1,Math.round(damage)));
    if(actual<=0)return false;
    target.hp-=actual;
    const physicalImpact=h.slam?'slam':h.launch&&enemy&&!target.boss&&!(target.statuses.launchGuard>0)?'launch':h.heavy?'heavy':'tap';
    const exhausted=enemy&&poiseDamage>0&&poiseDamage>=target.poise&&!target.statuses.breakGuard;
    const impact=blocked?'guard':exhausted?'break':physicalImpact;
    target.hitFlash=blocked?.018:h.heavy?.080:.048;
    // Keep the base strike eligible when F10 shortens the break pause. The
    // gameplay event classification does not depend on these tuning values.
    const base=impactLevel(h.move,blocked?'guard':physicalImpact,enemy);
    const broke=exhausted&&(!blocked||target.hp>0);
    const feelKey=broke&&hitFeel.break.stopFrames>=hitFeel[base].stopFrames?'break':base;
    const feel=hitFeel[feelKey];
    const finisherDown=swordBody&&!target.elite&&!target.boss&&h.move==='ground_6';
    const kick=h.dir*knockbackVelocity(finisherDown?(hitFeel.finisher.knockbackPx??0):(feel.knockbackPx??0),STEP,!!target.elite);
    const point=h.point??{x:target.x,y:target.y,z:target.z+57};
    const contact:NonNullable<CombatEvent['data']>={secondary:!!h.secondary,targetVisual:target.visualId,opening,blocked,impact,feel:feelKey,material:def?.material??'flesh'};
    this.emit('hit',{...point,actorId:h.attacker.uid,targetId:target.uid,moveId:h.move,element:h.element,amount:actual,dir:h.dir,heavy:h.heavy,
      targetX:target.x,targetY:target.y,...(h.bladeSweep?{bladeSweep:h.bladeSweep}:{}),data:contact});
    h.onHit?.(target,point);
    if(enemy&&!target.statuses.anchor&&!h.secondary){
      if(blocked)target.statuses.guardRecoil=.075;
      if(impact==='break'||impact==='heavy'||impact==='slam')target.statuses.heavyRecoil=.22;
    }
    if(enemy){
      let brokePoise=false;
      if(target.hp<=0){
        target.dead=true;target.hp=0;this.foes.interrupt(target);pose(target,'dead');
        if(!target.boss&&!target.statuses.anchor){
          target.statuses.deathDrift=.36;
          target.vx=target.tier==='grunt'?h.dir*Math.max(275,Math.abs(kick)):kick;
          if(h.slam){target.z=0;target.vz=0;}
          else if(h.launch||h.heavy||target.tier==='grunt'){
            const previous=target.vz;
            target.vz=Math.max(target.vz,h.launch?178:110);
            if(h.launch&&h.move==='sky_break'&&target.vz>previous)contact.launched=true;
          }
        }
        if(h.attacker===p&&!h.secondary&&h.move==='ground_3')this.foes.noteGroundThrustKill(target);
        if(!target.statuses.temporary)this.emit('kill',{...point,actorId:p.uid,targetId:target.uid,moveId:h.move,kind:target.tier,dir:h.dir,element:h.element,
          data:{definitionId:target.definitionId,xp:def?.xp??0,runes:def?.reward??0,boss:target.boss,elite:target.elite}});
      }else{
        if(!(target.statuses.breakGuard>0))target.poise-=poiseDamage;
        const broken=target.poise<=0;
        if(broken){
          brokePoise=true;const execute=this.foes.executeWindow(target);
          target.poise=execute>0?0:target.maxPoise;target.stagger=execute|| (target.boss?1.53:1.02);
          if(execute>0){
            target.statuses.bossCollapse=execute;target.statuses.opening=execute;
            this.emit('action',{...point,actorId:target.uid,kind:'boss-collapse',phase:'start',duration:execute});
          }
          target.statuses.breakGuard=target.stagger+.27;
          // Preserve reduced damage/guard contact, but expose the actual new
          // opening to feedback. No cue is added to a shield that held or died.
          if(blocked)contact.earnedBreak=true;
          if(target.definitionId==='rootguard'&&h.heavy&&h.dir===-target.dir&&target.z<6){
            target.statuses.frontalBreak=GUARD_REACTION;target.poseTime=0;
          }
          // A new ordinary opening replaces the pending parry invitation,
          // even on the same enemy. Don't revoke an already executing J if
          // its fan happens to break a side enemy before the intended hit.
          const imprint=this.parryImprintSource;
          if(imprint&&(!imprint.action||imprint.action!==this.current))this.parryImprintSource=undefined;
          this.foes.interrupt(target);p.statuses.riposte=target.stagger;this.riposteTarget=target;this.riposteRecoil=undefined;this.riposteFromMageWard=false;this.riposteRearCatch=false;this.riposteFromIceCharge=false;
          this.emit('message',{...point,targetId:target.uid,text:'架势崩解'});}
        const phase=target.action?.phase;
        const armoured=swordBody&&(target.tier==='elite'||target.elite)&&(phase==='startup'||phase==='active')&&!broken&&
          (!this.config.waves||!h.heavy&&h.move.startsWith('ground_')&&h.dir===-target.dir);
        if(!target.boss&&!h.secondary&&!target.statuses.anchor&&!armoured&&(!blocked||broken)&&
          (!(target.statuses.stand>0&&!h.heavy)||(swordBody&&!target.elite))){
          const wind=phase==='startup';
          if(broken||!wind||swordBody&&!target.elite||poiseDamage>=(target.elite?52:25)){
            target.stagger=Math.max(target.stagger,h.heavy?.20:.105);this.foes.interrupt(target);
            if(swordBody&&!target.elite)pose(target,'hurt');
          }
          if(!wind||broken||target.stagger>0)target.vx=kick;
          if(finisherDown){
            target.statuses.down=.27;target.statuses.stand=.43;pose(target,'knockdown');
            if(target.z>0){target.vz=-630;target.statuses.slam=1;}
          }else if(h.slam&&target.z>0){target.vz=-630;target.statuses.slam=1;}
          else if(h.launch&&!(target.statuses.launchGuard>0)&&(target.statuses.juggles||0)<3){
            target.statuses.juggles=(target.statuses.juggles||0)+1;
            const previousZ=target.z,previousVz=target.vz;
            target.z=Math.max(1,target.z);target.vz=Math.max(target.vz,h.launch*(target.statuses.juggles>1?.78:1));
            if(h.move==='sky_break'&&(target.z>previousZ||target.vz>previousVz))contact.launched=true;
            target.stagger=Math.max(target.stagger,Math.min(.64,.15+h.launch/950));
          }
        }
        if(blocked&&!broken&&!target.boss&&!target.statuses.anchor&&!h.secondary&&!armoured)target.vx=kick;
        if(h.burn&&!h.secondary){
          target.statuses.burn=h.burn;const old=this.burns.get(target.uid);
          const {attacker,move,dir,element,piercesGuard}=h;
          // A burn lives on the target, not in the original collision. Reuse
          // its source and guard direction, but no contact point or launcher.
          this.burns.set(target.uid,{next:old?.next??this.time+.52,
            hit:{attacker,move,dir,element,piercesGuard,amount:this.book.stats.attack*.12,poise:0,knock:0,secondary:true,heavy:false}});
        }
        if(h.slow&&!h.secondary){
          this.applyFrost(target,Math.min(target.boss?.15:.62,h.slow),!basicMagic);
        }
      }
      if(!blocked&&h.element==='lightning'&&target.statuses.slow>0&&(!basicMagic||target.statuses.skillFrost)&&!h.secondary){
        this.frost.delete(target);target.statuses.slow=0;target.statuses.skillFrost=0;target.statuses.skillFrostTime=0;
        if(target.statuses.fanWingFrost>0)target.statuses.fanWingFrost=0;
        const center=foot(target);
        this.fx.zone({owner:p,kind:'shatter',move:h.move,element:'frost',dir:h.dir,x:center.x,y:center.y,radius:88,depth:53,delay:.075,duration:.23,
          pulse:()=>this.fx.radial(center.x,center.y,88,center.z+130,{...h,element:'frost',amount:this.book.stats.attack*.56,poise:13,knock:22,secondary:true,onHit:undefined})});
      }
      this.combo=this.comboTime>0?this.combo+1:1;this.comboDamage+=actual;this.comboTime=1.4;
      p.hp=Math.min(p.maxHp,p.hp+actual*passive(this.book,'leech'));
      if(!h.secondary){
        if(basicMagic&&!(p.cooldowns['focus-'+h.move]>0)){
          p.cooldowns['focus-'+h.move]=.27;p.mana=Math.min(p.maxMana,p.mana+5+passive(this.book,'focus'));
          this.marks.add(h.element);p.statuses.marks=this.marks.size;
        }
        const action=this.current;
        // Guard contact keeps its chip, tempo and sword Qi. Only a real hit
        // or a newly broken guard earns this action's special Q follow-up.
        if(action&&h.attacker===p&&action.motion.id===h.move&&h.move.startsWith('ground_')&&(!blocked||brokePoise))
          this.groundedConfirmActions.add(action);
        if(action&&action.motion.id===h.move&&action.motion.blade&&this.book.classId==='swordsman'&&action.hitIds.size===0)p.statuses.swordQi=Math.min(3,(p.statuses.swordQi||0)+1);
      }
    }else{
      p.invulnerable=this.config.difficulty==='explore'?.58:.43;this.chain=0;this.pending=[];
      if(!(p.statuses.armor>0)||h.heavy||p.hp<=0){
        this.end('interrupted');p.vx=kick;p.stagger=h.heavy?.25:.18;
        if(h.heavy){p.statuses.down=.21;p.statuses.stand=.34;pose(p,'knockdown');}else pose(p,'hurt');
      }
      if(p.hp<=0){p.dead=true;p.hp=0;pose(p,'dead');this.emit('player-death',{...foot(p),actorId:p.uid,targetId:h.attacker.uid});}
    }
    const imprint=this.parryImprintSource;
    // The real fan may contact a neighbor first. Only a direct hit of the
    // enemy caught by the parry, on its own J response, spends this imprint.
    if(enemy&&!h.secondary&&h.attacker===p&&p.statuses.parryImprint>0&&imprint?.target===target
      &&imprint.action&&imprint.action===this.current&&imprint.action.motion.id===h.move){
      this.parryImprintSource=undefined;p.statuses.parryImprint=0;
      const other=this.enemies.filter(e=>e!==target&&!e.dead&&Math.hypot(e.x-target.x,(e.y-target.y)*1.65)<=122
        &&Math.abs(e.z-target.z)<=70).sort((a,b)=>Math.abs(a.x-target.x)-Math.abs(b.x-target.x))[0];
      if(other){
        const from={x:target.x,y:target.y,z:target.z+43},hitAt={x:other.x,y:other.y,z:other.z+43};
        if(this.hit(other,{...h,move:'counter',point:hitAt,dir:direction(other.x-target.x,h.dir),amount:h.amount*.36,
          poise:Math.min(22,h.poise*.35),knock:38,launch:undefined,slam:false,heavy:false,secondary:true,onHit:undefined}))
          this.emit('projectile',{...from,actorId:p.uid,targetId:other.uid,targetX:hitAt.x,targetY:hitAt.y,phase:'arc',
            kind:'imprint-counter',moveId:'counter',element:h.element,color:'#eac28c',data:{targetZ:hitAt.z}});
      }
    }
    if(!h.secondary){
      const action=h.sourceAction??(this.current?.motion.id===h.move&&h.attacker===p?this.current:null);
      let repeats=false;
      if(action){
        // Contacts on the same simulation beat share one pause (an area slash).
        // A subsequent beat of this action is short even when it hits a new foe.
        const first=this.impactBeats.get(action);
        if(first===undefined)this.impactBeats.set(action,this.time);
        else repeats=first!==this.time;
      }
      this.freezeFrames=Math.max(this.freezeFrames,repeats?hitFeelRules.repeatStopFrames:feel.stopFrames);
      if(!repeats&&swordBody)this.afterImpactSlow(feel);
      this.emit('shake',{...point,actorId:h.attacker.uid,dir:h.dir,amount:feel.cameraPx,duration:feel.cameraRecoveryMs/1000,
        data:{feel:feelKey,cameraToward:p.x>=point.x?1:-1}});
    }
    return true;
  }
  checkpoint():CombatCheckpoint{
    const p=this.player,amount=p.statuses.ward,remaining=p.statuses.wardTime;
    const ward=amount>0&&remaining>0?{ward:{amount,remaining}}:{};
    return {...ward,time:this.time,player:{x:p.x,y:p.y,hp:p.hp,stamina:p.stamina,mana:p.mana,flasks:p.flasks,cooldowns:{...p.cooldowns}},
      enemies:this.enemies.filter(e=>!e.statuses.temporary).map(e=>({uid:e.uid,hp:e.hp,x:e.x,y:e.y,phase:e.phase,dead:e.dead}))};
  }
  restore(c:CombatCheckpoint){
    if(!c?.player||!Array.isArray(c.enemies))return;
    this.awakening=undefined;this.foes.reset();this.fx.clear();this.burns.clear();this.end();this.clearInput();this.events=[];this.freezeFrames=0;this.slowMs=0;this.slowScale=1;this.slowCredit=0;this.accumulator=0;
    this.combo=0;this.comboDamage=0;this.comboTime=0;this.chain=0;this.aerial=0;this.chainTime=0;
    this.chaseTarget=undefined;this.riposteTarget=undefined;this.riposteRecoil=undefined;this.riposteFromMageWard=false;this.riposteRearCatch=false;this.riposteFromIceCharge=false;this.evadeTarget=undefined;this.parryImprintSource=undefined;this.marks.clear();this.frost=new WeakMap();
    for(let i=this.enemies.length-1;i>=0;i--)if(this.enemies[i].statuses.temporary){this.foes.forget(this.enemies[i].uid);this.enemies.splice(i,1);}
    this.time=Math.max(0,c.time||0);const p=this.player,r=c.player;
    Object.assign(p,{x:clamp(r.x,38,this.width-38),y:clamp(r.y,332,566),z:0,vx:0,vy:0,vz:0,hp:clamp(r.hp,0,p.maxHp),
      stamina:clamp(r.stamina,0,p.maxStamina),mana:clamp(r.mana,0,p.maxMana),flasks:clamp(Math.floor(r.flasks),0,this.book.maxFlasks),
      cooldowns:{...r.cooldowns},statuses:{},invulnerable:0,stagger:0,poseTime:0,hitFlash:0,dead:r.hp<=0});
    p.previous=foot(p);pose(p,p.dead?'dead':'idle');
    const ward=c.ward,source=ward&&this.book.skillDefinitions.find(s=>s.effect==='ward'&&this.book.skills[s.id]>0);
    if(source&&ward&&!p.dead&&Number.isFinite(ward.amount)&&Number.isFinite(ward.remaining)&&ward.amount>0&&ward.remaining>0){
      p.statuses.ward=Math.min(ward.amount,p.maxHp);p.statuses.wardTime=Math.min(ward.remaining,source.duration??3.5);
      showWardShell(this.fx,p,source);
      this.events=[]; // Rebuild the shell's representation, not a new cast/receipt.
    }
    for(const e of this.enemies){const s=c.enemies.find(v=>v.uid===e.uid);if(!s)continue;
      Object.assign(e,{hp:clamp(s.hp,0,e.maxHp),x:clamp(s.x,38,this.width-38),y:clamp(s.y,332,566),phase:s.phase===2?2:1,
        dead:!!s.dead||s.hp<=0,z:this.foes.defs.get(e.uid)?.altitude||0,vx:0,vy:0,vz:0,action:null,stagger:0,poseTime:0,
        poise:e.maxPoise,cooldowns:{},statuses:{pack:e.statuses.pack||0},invulnerable:0,hitFlash:0});e.previous=foot(e);pose(e,e.dead?'dead':'idle');}
    this.foes.nextWave();
    this.complete=this.config.enemies.length>0&&!this.foes.pendingWaves&&this.enemies.every(e=>e.dead||!!e.statuses.temporary);
  }
  dispose(){this.stopped=true;this.fx.clear();this.foes.reset();this.enemies.length=0;this.current=null;this.riposteRecoil=undefined;this.parryImprintSource=undefined;this.pending=[];this.burns.clear();this.events=[];}
}
