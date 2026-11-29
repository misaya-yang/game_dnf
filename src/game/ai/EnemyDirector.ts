import {content} from '../../data/content';
import {isLaneRush,laneRushETA,planLaneRush} from './charges';
import {isReapingDouble,REAP_SWEEP} from './reapingBeat';
import type {AIIntent,AIObservation,Direction,EnemyAttackSpec,EnemyDefinition} from '../../shared/types';

type Point={x:number;y:number};
interface Tactics {
  seed:number; watched:Point; posture:'free'|'casting'|'guarding'|'air'; lookedAt:number; nextLook:number; stillTime:number; decideAt:number;
  ready:Record<string,number>; recent:string[]; side:Direction; lane:Direction; flank:boolean;
  phase:number; rushShownThisPhase:boolean; nextRite:number; attacks:number; retreatUntil:number; direction:Direction; turnAt:number; turning?:Direction; vestryDiveShown?:true; saltScreen?:number;
}
interface Commitment {impact:number;until:number;tail?:number}
const bound=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
const sign=(v:number):Direction=>v>=0?1:-1;
const hash=(s:string)=>{let n=2166136261;for(const c of s)n=Math.imul(n^c.charCodeAt(0),16777619);return n>>>0;};
function random(t:Tactics){let n=t.seed+=0x6d2b79f5;n=Math.imul(n^(n>>>15),n|1);n^=n+Math.imul(n^(n>>>7),n|61);return ((n^(n>>>14))>>>0)/4294967296;}
const stop=(state:string):AIIntent=>({x:0,y:0,state});
const lessons=new Set(['ashbone','thornhound','cinderbow','rootguard']);
const contractElites=new Set(['toll_sawyer','mute_bailiff','salt_lamplighter','white_flag','chain_custodian','unwritten_shadow']);
const livePose=new Set(['idle','run','turn','land','air']);
const backline=(d:EnemyDefinition)=>d.kind==='ranged'||d.kind==='caster';
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,(a.y-b.y)*1.6);

export class EnemyDirector {
  private memory=new Map<string,Tactics>();
  private committed=new Map<string,Commitment>();
  private lastAttack=-5;
  constructor(private readonly seed=1){}
  reset(){this.memory.clear();this.committed.clear();this.lastAttack=-5;}
  forget(uid:string){this.memory.delete(uid);this.committed.delete(uid);}
  interrupt(uid:string){
    this.committed.delete(uid);
    const t=this.memory.get(uid);
    if(t){t.decideAt=0;t.retreatUntil=0;}
  }
  /** Perception advances during a commitment, but cannot retarget an announced move. */
  observe(o:AIObservation):Tactics{
    const {self,player,time}=o;
    let t=this.memory.get(self.uid);
    if(!t){
      const index=this.memory.size;
      t={seed:this.seed^hash(self.uid+':'+self.definitionId),watched:{x:player.x,y:player.y},posture:'free',lookedAt:time,nextLook:time,stillTime:0,
        decideAt:time+.28+(index%3)*.12,ready:{},recent:[],side:sign(self.x-player.x),lane:self.y===player.y?(index%2?1:-1):sign(self.y-player.y),
        flank:false,phase:self.phase,rushShownThisPhase:false,nextRite:time+4,attacks:0,retreatUntil:0,direction:self.dir,turnAt:0};
      this.memory.set(self.uid,t);
    }
    if(self.phase!==t.phase){
      t.phase=self.phase;t.rushShownThisPhase=false;t.nextRite=time+.18;t.decideAt=time+.18;t.attacks=2;t.recent=[];t.retreatUntil=0;
    }
    if(time>=t.nextLook){
      t.stillTime=distance(player,t.watched)<8?t.stillTime+time-t.lookedAt:0;
      t.posture=player.z>43?'air':player.pose==='guard'?'guarding':
        player.pose==='charge'||player.pose==='cast'?'casting':'free';
      t.watched={x:player.x,y:player.y};t.lookedAt=time;t.nextLook=time+.15+random(t)*.11;
    }
    return t;
  }
  private flankSlot(o:AIObservation,d:EnemyDefinition,t:Tactics){
    const {self,allies,width}=o,p=t.watched;
    if(d.boss||d.kind==='shield'||backline(d)){t.side=sign(self.x-p.x);return;}
    const side=sign(self.x-p.x);
    const front=allies.find(e=>e!==self&&!e.dead&&!e.statuses?.anchor&&e.visualId!=='ranged'&&e.visualId!=='caster'&&
      sign(e.x-p.x)===side&&distance(e,p)+36<distance(self,p)&&Math.abs(e.x-p.x)<232);
    const space=side>0?p.x-40:width-40-p.x;
    if(!t.flank&&front&&space>132&&Math.abs(self.x-p.x)<390){
      t.flank=true;t.side=sign(-side);
      t.lane=p.y<390?1:p.y>509?-1:t.lane;
    }else if(t.flank&&(space<85&&side!==t.side||!allies.some(e=>e!==self&&!e.dead&&!e.statuses?.anchor))){
      t.flank=false;t.side=side;
    }else if(!t.flank)t.side=side;
  }
  decide(o:AIObservation,d:EnemyDefinition):AIIntent{
    const {self,player,allies,time}=o,t=this.observe(o);
    if(self.dead||player.dead||self.stagger>0){this.committed.delete(self.uid);return stop(self.dead?'倒下':'受击');}
    if(!livePose.has(self.pose)||self.action)return stop('收势');
    for(const [uid,c] of this.committed)if(c.until<=time||!allies.some(a=>a.uid===uid&&!a.dead))this.committed.delete(uid);
    // The Steps salt guard covers a nearby rear thrower when one
    // actually commits to the same front. It plants the *present* shield side
    // through that toss; it never interrupts an attack now in flight.
    if(d.id==='brineknight'&&self.uid.startsWith('steps/')){
      const spear=o.threats.find(z=>z.kind==='tell-bolt'&&z.delay>0&&!z.active&&allies.some(a=>
        a.uid===z.owner&&!a.dead&&a.definitionId==='harpooner'&&a.action?.id==='harpooner-0'&&a.action.phase==='startup'));
      if(spear){
        const advance=(self.x-spear.x)*spear.dir;
        const onFront=t.direction===spear.dir&&self.dir===spear.dir&&advance>=44&&advance<=172&&Math.abs(self.y-spear.y)<=91;
        if(t.saltScreen===spear.id||(spear.delay>=.36&&onFront)){
          t.saltScreen=spear.id;t.turning=undefined;
          return {x:0,y:0,face:spear.dir,state:'挡在叉手前'};
        }
      }
      t.saltScreen=undefined;
    }
    const dx=t.watched.x-self.x,dy=t.watched.y-self.y,ax=Math.abs(dx),ay=Math.abs(dy),dist=distance(self,t.watched),face=sign(dx);
    if(ax>15&&face!==t.direction){
      if(t.turning!==face){
        // A shield has to move its weight before following an enemy to its back.
        // The old facing is authoritative during this visible planted beat.
        t.turning=face;t.turnAt=time+(d.id==='rootguard'?.34:.13);
      }
      if(time>=t.turnAt){t.direction=face;t.turning=undefined;}
    }else t.turning=undefined;
    const tempo=content.difficulties[o.difficulty];
    const active=[...this.committed.values()];
    // In the opening pair, a rear bite shouldn't make its first visible cue
    // on top of the front cleaver's contact. The hound keeps circling a real
    // threatened foot lane until the blade clears, then makes its own attack.
    const behindCleaver=o.difficulty==='standard'&&self.uid==='path/mob1'&&d.id==='thornhound'&&
      o.threats.some(z=>{
        if(z.owner!=='path/mob0'||z.kind!=='tell-melee')return false;
        const bone=allies.find(a=>a.uid===z.owner&&!a.dead),a=bone?.action;
        if(!a||a.id!=='ashbone-0'||a.phase==='recovery')return false;
        const reach=(t.watched.x-z.x)*z.dir,rear=(self.x-t.watched.x)*z.dir;
        return reach>=-12&&reach<=z.width&&rear>=8&&rear<=96&&
          Math.abs(t.watched.y-z.y)<=z.depth&&ay<=34;
      });
    const tier=d.tier;
    const sameTier=(tier==='grunt'||tier==='elite')?allies.filter(e=>e!==self&&!e.dead&&e.tier===tier&&
      (e.action?.phase==='startup'||e.action?.phase==='active')).length:0;
    const atTierCap=tier==='grunt'?sameTier>=2:tier==='elite'?sameTier>=1:false;
    const waiting=behindCleaver||atTierCap||active.length>=tempo.attackLimit||time-this.lastAttack<tempo.spacing;
    const follow=d.moves[1]?.id,contract=contractElites.has(d.id),ranged=backline(d);
    const screened=ranged&&allies.some(a=>a!==self&&!a.dead&&!a.statuses?.anchor&&(a.x-self.x)*face>8&&
      (a.x-self.x)*face<Math.min(ax,165)&&Math.abs(a.y-(self.y+dy*(a.x-self.x)/(dx||1)))<21);
    // A companion about to cross an announced rush yields along its normal,
    // before the two silhouettes meet. The attacker keeps its marked route.
    if(!self.boss){
      for(const z of o.threats){
        if(z.owner===self.uid||z.kind!=='tell-charge'||z.targetX===undefined||z.targetY===undefined)continue;
        const ex=z.targetX-z.x,ey=(z.targetY-z.y)*1.6,span=Math.hypot(ex,ey);
        if(span<12)continue;
        const ux=ex/span,uy=ey/span,px=self.x-z.x,py=(self.y-z.y)*1.6;
        const along=px*ux+py*uy,across=-px*uy+py*ux;
        if(along<12||along>span+18||Math.abs(across)>65)continue;
        let side=Math.abs(across)>4?sign(across):t.lane;
        if(self.y+side*ux*37<335||self.y+side*ux*37>563)side=sign(-side);
        return {x:-uy*side,y:ux*side,face:t.direction,state:'让出冲锋线'};
      }
    }
    // First mixed pack: the bone soldier does not add a fresh swing behind
    // a nearby hound's already committed line. Keep prior commitments intact.
    // The player can interrupt the bone first, or step off the rush and chase.
    const houndHasBeat=d.id==='ashbone'&&o.threats.some(z=>z.kind==='tell-charge'&&Math.abs(z.x-self.x)<360&&
      allies.some(a=>a.uid===z.owner&&!a.dead&&a.definitionId==='thornhound'));
    // A board-bearer will brace rather than add another tell during the last
    // beat of a nearby censer's mark. They only plant if already on the mark;
    // a player who misplaces it gets no free guard break.
    const brace=d.id==='bellpilgrim'&&o.threats.some(z=>z.kind==='tell-slam'&&z.delay>0&&z.delay<=.62&&
      Math.hypot(self.x-z.x,(self.y-z.y)*1.65)<=z.radius&&
      allies.some(a=>a.uid===z.owner&&!a.dead&&a.definitionId==='censer'));
    if(brace)return {x:0,y:0,face:t.direction,state:'告解板稳势'};
    const choices=d.moves.filter(m=>{
      // A real two-pellet wing hold blocks a new dive, not its ground claw.
      // Already committed actions are stepped before this decision point.
      if(m.id==='moth-0'&&self.statuses.fanWingFrost>0)return false;
      if(houndHasBeat)return false;
      if((m.minPhase||1)>self.phase||(t.ready[m.id]||0)>time)return false;
      if(m.id===follow&&(contract&&t.attacks<2||lessons.has(d.id)&&!t.attacks))return false;
      if(m.kind==='charge'&&!self.boss&&['melee','shield'].includes(d.kind)&&ax<118)return false;
      if((m.kind==='beam'||m.kind==='bolt')&&screened)return false;
      if(m.kind==='beam'&&!self.boss&&ay>m.depth+14)return false;
      if(m.kind==='ritual')return self.boss&&t.attacks>=2&&time>=t.nextRite;
      if(m.kind==='summon')return allies.filter(a=>a!==self&&!a.dead&&!a.statuses?.anchor).length<2;
      if(m.kind==='melee'||m.kind==='combo')return ax<m.range+12&&ay<m.depth+9;
      if(m.kind==='ring')return dist<(m.radius||m.range)+48;
      return dist<m.range+(m.kind==='slam'?32:10);
    });
    // Keep a gap between actual arrivals. A bow released far away may land on
    // the same beat as a much later sword tell.
    if(choices.length&&!waiting&&!t.turning&&time>=t.decideAt&&(!self.boss||!active.length)){
      const gap=o.difficulty==='challenge'?.22:.37;
      const vestry=self.uid.startsWith('vestry/')&&(d.id==='moth'||d.id==='bellsentinel');
      const weighted=choices.map(raw=>{
        const baseWindup=raw.windup*tempo.windup*(self.phase===2?.94:1),bounds=raw.windupBounds;
        const m={...raw,windup:bounds?bound(baseWindup,bounds[0],bounds[1]):Math.max(.43,baseWindup),recovery:raw.recovery*tempo.recovery};
        if(m.kind==='ritual'&&m.mechanic==='root'){m.active=3.56;m.recovery=.94*tempo.recovery;}
        const speed=m.speed??520;
        const rush=m.kind==='charge'&&isLaneRush(m.id)?planLaneRush(self,t.watched,o.width,face,m):undefined;
        if(m.kind==='charge')m.active=rush?.duration??bound((Math.min(dist+51,m.range+48))/speed,.22,1.12);
        const impact=time+m.windup+(m.kind==='bolt'?ax/(m.speed??410):rush?laneRushETA(rush,t.watched):
          m.kind==='charge'?Math.min(m.active,Math.max(0,dist-55)/speed):0);
        let w=1;
        if(m.kind==='charge')w=ax>155?3.3:.68;
        if(m.kind==='bolt'||m.kind==='beam')w=ax>205?3.1:.9;
        if(m.kind==='slam')w=t.stillTime>.85?4:ay>30?2.5:1.3;
        if(m.kind==='melee'||m.kind==='combo')w=ax<145?3.8:.8;
        if(m.kind==='ring')w=ax<215?2.8:.7;
        if(m.kind==='summon')w=self.phase===2?1.55:.6;
        if(t.posture==='casting'&&(m.kind==='charge'||m.kind==='bolt'))w*=1.32;
        if(t.posture==='guarding'&&m.kind==='slam')w*=1.35;
        if(t.posture==='air'&&(m.kind==='ring'||m.kind==='slam'))w*=.66;
        if(m.minPhase===2&&self.phase===2)w*=1.5;
        if(t.recent.includes(m.id))w*=t.recent.at(-1)===m.id?.10:.54;
        return {m,w,impact,rush};
      }).filter(v=>(!v.rush||v.rush.span>=36)&&active.every(c=>Math.abs(c.impact-v.impact)>gap&&
        // Keep the first, teachable moth dive intact. Only repeat support
        // dives wait for the full live tail of an already committed cleaver.
        (!vestry||!t.vestryDiveShown||v.m.id!=='moth-0'||c.tail===undefined||
          v.impact<c.tail-gap||v.impact>c.tail+REAP_SWEEP+gap)));
      if(weighted.length){
        let pick=random(t)*weighted.reduce((n,v)=>n+v.w,0);
        const pressure=self.definitionId==='rootwarden'&&t.stillTime>1.05&&ax>204
          ?weighted.find(v=>v.m.kind==='charge'&&!t.recent.includes(v.m.id))||
           weighted.find(v=>v.m.id==='rootwarden-thorn'&&t.recent.at(-1)!==v.m.id):undefined;
        // Give the opening room a visible, reliable rush. In the chief room,
        // cover close stationary attacks at intervals, not every decision.
        // Both require an available move, readable space and an attack token.
        const lessonRush=d.id==='thornhound'&&!t.attacks?weighted.find(v=>v.m.id==='thornhound-0'):
          d.id==='rootwarden'&&ax>=58&&ay<44&&(!t.attacks||(!t.recent.includes('rootwarden-2')&&t.stillTime>.55))
            ?weighted.find(v=>v.m.id==='rootwarden-2'&&v.rush&&v.rush.span>=ax+24):undefined;
        // Once per phase, expose the timing of Herl's rush at the first genuinely
        // viable lane. This is a committed teaching beat, not a player input
        // read: it keeps the same tell, impact budget, and cooldown as a normal rush.
        const firstHerlRush=d.id==='rootwarden'&&!t.rushShownThisPhase&&ax>=12&&ay<80
          ?weighted.find(v=>v.m.id==='rootwarden-2'&&v.rush&&v.rush.span>=Math.hypot(ax,1.45*ay)-.01):undefined;
        const chosen=firstHerlRush||weighted.find(v=>v.m.kind==='ritual')||(contract&&t.attacks>=2?weighted.find(v=>v.m.id===follow):undefined)
          ||lessonRush||pressure||weighted.find(v=>(pick-=v.w)<=0)||weighted[0];
        const m=chosen.m,end=time+m.windup+m.active;
        const tail=vestry&&isReapingDouble(m.id)?chosen.impact+(m.interval??.29):undefined;
        this.committed.set(self.uid,{impact:chosen.impact,until:Math.max(end,chosen.impact+.13),tail});
        if(vestry&&m.id==='moth-0')t.vestryDiveShown=true;
        this.lastAttack=time;t.direction=face;t.ready[m.id]=time+m.cooldown;
        t.decideAt=end+m.recovery+.11+random(t)*.20;t.retreatUntil=end+m.recovery+(ranged?.46:.18);
        if(m.id==='rootwarden-2')t.rushShownThisPhase=true;
        t.recent=[...t.recent.slice(-2),m.id];
        if(m.kind==='ritual'){t.nextRite=time+(self.phase===2?9:11);t.attacks=0;}
        else if(contract&&m.id===follow)t.attacks=0;else t.attacks++;
        const target=m.kind==='slam'&&m.targeted===false?{x:self.x+face*m.range*.66,y:self.y}:{...t.watched};
        return {x:0,y:0,face,state:'攻击承诺',attack:m,target};
      }
    }

    if(d.id==='rootguard'&&t.turning)return {x:0,y:0,face:t.direction,state:'转盾'};
    // After passing a close target on the opening path, plant the paws
    // before turning to bite instead of drifting out of the lane. Only the
    // existing turn lock holds the stance; it adds no new attack timer.
    if(self.uid==='path/mob1'&&d.id==='thornhound'&&t.turning&&t.recent.at(-1)==='thornhound-0'&&ax<108&&ay<40)
      return {x:0,y:0,face:t.direction,state:'观察'};
    this.flankSlot(o,d,t);
    const crossing=t.flank&&sign(self.x-t.watched.x)!==t.side;
    const retreat=time<t.retreatUntil&&!self.boss;
    let state=ranged?'换射位':waiting?'侧翼换位':'接近';
    const preferred=ranged?Math.min(306,d.range*.69):d.kind==='charger'?137:self.boss?107:d.kind==='shield'?73:68;
    let aimX=bound(t.watched.x+t.side*preferred,51,o.width-51);
    const hound=d.id==='thornhound';
    let offset=crossing?68:waiting&&!self.boss?(hound?56:43):screened?54:ranged?20:0;
    if(crossing){state='绕向侧翼';if(ay<39&&ax<159)aimX=bound(t.watched.x+sign(self.x-t.watched.x)*117,51,o.width-51);}
    if((ranged&&ax<138)||retreat){
      state=hound?'回侧道':'撤步';aimX=bound(self.x-face*(ranged?84:hound?50:28),51,o.width-51);
      offset=ranged?43:hound?48:24;
    }
    const lane=t.watched.y<385?1:t.watched.y>513?-1:t.lane;
    const aimY=bound(t.watched.y+lane*offset,338,560);
    // Ease into a formation slot and walk tangentially around a committed ally.
    let vx=bound((aimX-self.x)/28,-1,1),vy=bound((aimY-self.y)/23,-1,1);
    for(const a of allies){
      if(a===self||a.dead||a.statuses?.anchor||Math.abs(a.z-self.z)>72)continue;
      const rx=self.x-a.x,ry=(self.y-a.y)*1.6,n=Math.hypot(rx,ry),radius=a.boss||self.boss?93:74;
      if(n>=radius)continue;
      const weight=1-n/radius;
      vx+=(n?rx/n:0)*weight*.92;vy+=(n?ry/n:t.lane)*weight;
      if((aimX-self.x)*rx<0&&Math.abs(ry)<25)vy+=lane*weight*.63;
    }
    const length=Math.max(1,Math.hypot(vx,vy));vx/=length;vy/=length;
    return {x:vx,y:vy,face:t.direction,state:Math.hypot(vx,vy)<.12?'观察':state};
  }
}
