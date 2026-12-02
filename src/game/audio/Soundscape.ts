import type {BellTone} from '../../data/bellScore';
import {ImpactSamples} from './ImpactSamples';
import Phaser from 'phaser';
import type { ActorViewState, CombatEvent, Vec3, VisualSettings } from '../../shared/types';

const themes:Record<string,[number,number,number[]]>={
 sanctuary:[146.83,.74,[0,7,10,12,7,3]],greyharbor:[130.81,.58,[0,3,7,10,14,7]],moonquay:[164.81,.69,[0,2,7,11,9,7]],
 frostwatch:[110,.64,[0,5,7,10,7,2]],ashwood:[110,.58,[0,3,7,5,10,3]],bellcrypt:[138.59,.70,[0,1,7,8,5,1]],
 drowned:[146.83,.65,[0,2,5,9,7,2]],frostpeak:[123.47,.74,[0,2,7,9,14,7]],sunforge:[82.41,.45,[0,1,7,6,3,1]],throne:[92.5,.65,[0,1,7,8,13,7]]
};
// Cut, back, thrust, lift, wheel and finish share one blade, not six volume
// steps. Each entry is air alone; it still plays on a real miss.
const groundCuts:Record<string,readonly [number,number,number,number,number?]>={
  ground_1:[2940,1400,.064,.108],ground_2:[1920,2860,.082,.104],ground_3:[3120,5460,.048,.108,1.8],
  ground_4:[1640,3900,.093,.102],ground_5:[3880,730,.130,.100],ground_6:[2240,335,.168,.135]
};
// Replace the common wound layer on direct body contact, not the dry swing
// or the target's armor/body response. Shape the transient and the tail
// instead of increasing loudness along the chain.
const groundCatch:Record<string,{
  scrape:readonly [number,number,number,number,number?];
  body:readonly [number,number,number,number,OscillatorType?,number?];
}>={
  ground_1:{scrape:[1805,715,.048,.184,1.45],body:[187,91,.063,.101,'triangle']},
  ground_2:{scrape:[790,1660,.102,.165,1.1],body:[286,121,.046,.083,'triangle',.019]},
  ground_4:{scrape:[1045,2580,.076,.157,1.52],body:[236,118,.071,.075,'triangle']},
  ground_5:{scrape:[1570,344,.136,.184,.67],body:[93,47,.156,.110,'sine',.022]}
};
const widowShadeRing=(e:CombatEvent)=>e.moveId==='drownedglider-1'&&e.actorId?.startsWith('chief/chief-shade-')===true;
const shadeRingBeat=(e:CombatEvent)=>widowShadeRing(e)&&(e.type==='action'&&e.kind==='ring'&&e.phase==='windup'
  ||e.type==='zone'&&e.kind==='ring'&&e.phase==='pulse');
const tidalRite=(e:CombatEvent)=>e.moveId==='tidalwidow-rite'&&!!e.actorId&&e.actorId!=='player';
const tideEye=(e:CombatEvent)=>e.type==='zone'&&e.kind==='ritual-safe'&&tidalRite(e);
const tideBeat=(e:CombatEvent)=>e.time+':'+e.actorId;
const frostRanks=(e:CombatEvent)=>e.actorId==='chief/chief'&&e.moveId==='frostking-rite';
const frostRankOpening=(e:CombatEvent)=>frostRanks(e)&&e.type==='action'&&e.kind==='ritual'&&e.phase==='opening'
  &&typeof e.duration==='number'&&Number.isFinite(e.duration)&&e.duration>0&&Number.isFinite(e.x)&&Number.isFinite(e.y);
const frostRankLine=(e:CombatEvent)=>frostRanks(e)&&e.type==='zone'&&e.kind==='ritual-line'&&e.phase==='pulse';
const ringlessEcho=(e:CombatEvent)=>e.actorId==='chief/chief'&&e.moveId==='ringless-rite';
const echoDescent=(e:CombatEvent)=>ringlessEcho(e)&&e.type==='zone'&&e.kind==='ritual-circle'&&e.phase==='pulse';
const herlRite=(e:CombatEvent)=>e.actorId==='chief/chief'&&e.moveId==='rootwarden-rite';
const herlKnotBirth=(e:CombatEvent)=>herlRite(e)&&e.type==='zone'&&e.kind==='ritual-anchor'&&e.phase==='mark';
const herlGroundSurge=(e:CombatEvent)=>herlRite(e)&&e.type==='zone'&&e.kind==='ritual-circle'&&e.phase==='pulse';
const shortSwordHeavy=(e:CombatEvent)=>e.actorId==='player'&&e.moveId==='sword_heavy'&&e.element==='sword';
const shortHeavyContact=(e:CombatEvent)=>shortSwordHeavy(e)&&e.type==='hit'&&!!e.targetId&&e.targetId!=='player'
  &&typeof e.amount==='number'&&e.amount>0&&Number.isFinite(e.amount)&&!e.data?.secondary;
const committedSwallow=(e:CombatEvent)=>e.type==='projectile'&&e.actorId==='player'
  &&e.moveId==='swallow_blades'&&e.kind==='blades'&&e.data?.committedReturn===true;
const starterEmber=(e:CombatEvent)=>e.actorId==='player'&&e.element==='fire'&&e.kind==='bolt'
  &&(e.moveId==='cinder_bolt'||e.moveId==='mage_spark');
const paidRime=(e:CombatEvent)=>e.actorId==='player'&&e.moveId==='rime_bolt'&&(e.element==='frost'||e.element==='ice');
const skyTakeoff=(e:CombatEvent)=>e.type==='action'&&e.actorId==='player'&&e.moveId==='sky_break'
  &&e.phase==='chase'&&!!e.targetId&&(e.z??0)>0;
const routineTell=(e:CombatEvent)=>!!e.actorId&&e.actorId!=='player'&&
  ((e.moveId==='ashbone-0'||(e.actorId==='kiln/mob1'&&e.moveId==='cinderbow-1'))&&(e.kind==='melee'||e.kind==='tell-melee')
   ||(e.moveId==='thornhound-0'||e.moveId==='ashbone-1')&&(e.kind==='charge'||e.kind==='tell-charge'));
const routineBeat=(e:CombatEvent)=>e.type==='action'&&routineTell(e)&&(e.phase==='windup'||e.phase==='strike');
const censerPrayer=(e:CombatEvent)=>e.moveId==='censer-0'&&!!e.actorId&&e.actorId!=='player';
const censerPrayerBeat=(e:CombatEvent)=>censerPrayer(e)&&e.type==='action'&&e.kind==='slam'
  &&(e.phase==='windup'||e.phase==='strike');
const frozenStar=(e:CombatEvent)=>e.moveId==='frostseer-0'&&!!e.actorId&&e.actorId!=='player';
const frozenStarBeat=(e:CombatEvent)=>frozenStar(e)&&e.type==='action'&&e.kind==='slam'
  &&(e.phase==='windup'||e.phase==='strike');
const kilnBow=(e:CombatEvent)=>e.actorId==='kiln/mob1'&&e.moveId==='cinderbow-0';
const kilnArrow=(e:CombatEvent)=>kilnBow(e)&&e.type==='projectile'&&e.kind==='enemy-bolt'&&e.phase==='release';
const playerSparkChain=(e:CombatEvent)=>e.actorId==='player'&&e.moveId==='spark_chain';
const realSparkArc=(e:CombatEvent)=>playerSparkChain(e)&&e.type==='projectile'&&e.kind==='chain'
  &&e.phase==='arc'&&e.element==='lightning'&&!!e.targetId&&e.targetId!==e.actorId
  &&[e.x,e.y,e.z,e.targetX,e.targetY,e.data?.targetZ].every(Number.isFinite);
const wireArrowContact=(e:CombatEvent)=>e.type==='action'&&e.phase==='intercept'&&e.kind==='frost-relay-arrow'
  &&e.actorId==='player'&&e.moveId==='spark_chain'&&e.element==='lightning'&&!!e.targetId&&e.targetId!=='player'
  &&typeof e.data?.arrow==='number'&&Number.isSafeInteger(e.data.arrow)&&e.data.arrow>0
  &&Number.isFinite(e.x)&&Number.isFinite(e.y)&&Number.isFinite(e.z);
type ListenerFoot=Readonly<Pick<Vec3,'x'|'y'>&Partial<Pick<ActorViewState,'z'|'action'>>>;
function fromListener(e:Readonly<Partial<Vec3>>,listener?:ListenerFoot):readonly [pan:number,level:number]{
  if(!listener||e.x===undefined||e.y===undefined)return [0,1];
  const dx=e.x-listener.x,dy=e.y-listener.y;
  if(!Number.isFinite(dx)||!Number.isFinite(dy))return [0,1];
  const range=Math.hypot(dx,dy*1.6);
  return [Math.max(-.82,Math.min(.82,dx/190)),Math.max(.42,1/(1+Math.max(0,range-38)/220))];
}
export class Soundscape{
  private samples?:ImpactSamples;
  private ctx:AudioContext|undefined;private bus:GainNode|undefined;private noise:AudioBuffer|undefined;
  private region='sanctuary';private boss=false;private step=0;private remaining=.2;private muted=false;private paused=false;
  private last=new Map<string,number>();
  private voices=new Set<AudioScheduledSourceNode>();
  private skyAirborne=false;
  private ashFoot?:{x:number;y:number;lastX:number;lastY:number;driven:boolean};
  constructor(private readonly scene:Phaser.Scene){}
  setRegion(id:string,boss=false):void{if(this.region!==id){this.region=id;this.step=0;this.remaining=.15;}this.boss=boss;}
  private ready():boolean{
    if(this.ctx)return this.ctx.state==='running';
    const manager=this.scene.sound as Phaser.Sound.WebAudioSoundManager;
    const ctx=manager?.context as AudioContext|undefined;
    if(!ctx||ctx.state!=='running')return false;
    this.ctx=ctx;this.bus=ctx.createGain();this.bus.gain.value=this.muted||this.paused?0:.34;
    this.bus.connect(manager.destination||ctx.destination);
    this.samples=new ImpactSamples(ctx,this.bus);
    this.noise=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.40),ctx.sampleRate);
    const out=this.noise.getChannelData(0);let seed=12345;
    for(let i=0;i<out.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;out[i]=seed/2147483648-1;}
    return true;
  }
  private note(freq:number,to:number,seconds:number,gain:number,wave:OscillatorType='triangle',delay=0):void{
    const ctx=this.ctx;if(!ctx||!this.bus)return;
    const at=ctx.currentTime+delay,osc=ctx.createOscillator(),amp=ctx.createGain();
    osc.type=wave;osc.frequency.setValueAtTime(freq,at);osc.frequency.exponentialRampToValueAtTime(Math.max(18,to),at+seconds);
    amp.gain.setValueAtTime(.0001,at);amp.gain.exponentialRampToValueAtTime(gain,at+Math.min(.017,seconds*.12));
    amp.gain.exponentialRampToValueAtTime(.0001,at+seconds);osc.connect(amp);amp.connect(this.bus);
    this.voices.add(osc);osc.start(at);osc.stop(at+seconds+.012);osc.onended=()=>{this.voices.delete(osc);osc.disconnect();amp.disconnect();};
  }
  ringBell(tone:BellTone):void{
    if(this.muted||!this.ready())return;
    if(tone==='low'){
      this.note(186,183,.39,.13,'sine');this.note(478,463,.23,.056,'sine');
    }else{
      this.note(421,413,.21,.11,'triangle');this.note(1136,1106,.115,.046,'sine');
    }
  }
  private rustle(freq:number,to:number,length:number,volume:number,quality=.68,pan=0):void{
    const ctx=this.ctx;if(!ctx||!this.bus||!this.noise)return;
    const at=ctx.currentTime,src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),amp=ctx.createGain();
    src.buffer=this.noise;filter.type='bandpass';filter.Q.value=quality;filter.frequency.setValueAtTime(freq,at);
    filter.frequency.exponentialRampToValueAtTime(Math.max(32,to),at+length);amp.gain.setValueAtTime(volume,at);
    amp.gain.exponentialRampToValueAtTime(.0001,at+length);src.connect(filter);filter.connect(amp);
    const stereo=pan!==0&&typeof ctx.createStereoPanner==='function'?ctx.createStereoPanner():undefined;
    if(stereo){stereo.pan.setValueAtTime(pan,at);amp.connect(stereo);stereo.connect(this.bus);}
    else amp.connect(this.bus);
    this.voices.add(src);src.start(at);src.stop(at+length);src.onended=()=>{
      this.voices.delete(src);src.disconnect();filter.disconnect();amp.disconnect();stereo?.disconnect();
    };
  }
  private ashSettle(events:readonly CombatEvent[],listener?:ListenerFoot):void{
    const a=listener?.action;
    if(listener?.z!==0||a?.id!=='ashen_step'){this.ashFoot=undefined;return;}
    const {x,y}=listener;
    if(a.phase==='startup'){
      const start=events.find(e=>e.type==='action'&&e.actorId==='player'&&e.moveId==='ashen_step'&&e.phase==='start'&&e.z===0);
      if(start)this.ashFoot={x:start.x??x,y:start.y??y,lastX:x,lastY:y,driven:false};
      return;
    }
    const track=this.ashFoot;
    if(!track)return;
    if(a.phase==='active'){track.driven=true;track.lastX=x;track.lastY=y;return;}
    // The authored dash has actually slowed into recovery while grounded.
    // A brake at a stationary wall, continuous walk, or missed phase has no sole.
    this.ashFoot=undefined;
    if(a.phase==='recovery'&&track.driven&&Math.hypot(x-track.x,(y-track.y)*1.6)>=48
      &&Math.hypot(x-track.lastX,(y-track.lastY)*1.6)<=1.1){
      this.rustle(1145,332,.110,.103,1.1);
    }
  }
  configure(settings:VisualSettings):void{
    if(this.muted===settings.muted)return;
    this.muted=settings.muted;
    if(this.muted){this.skyAirborne=false;this.ashFoot=undefined;}
    this.fade();
  }
  private fade():void{if(this.ctx&&this.bus)this.bus.gain.setTargetAtTime(this.muted||this.paused?0:.34,this.ctx.currentTime,.025);}
  consume(events:readonly CombatEvent[],settings:VisualSettings,listener?:ListenerFoot):void{
    this.configure(settings);if(this.muted||!this.ready()){this.skyAirborne=false;this.ashFoot=undefined;return;}
    // One mixed-contact sound per player/element is intentional, but the
    // order of enemy simulation must not hide a genuine guard break.
    const sameHit=(e:CombatEvent)=>e.time+':'+(e.phase||'')+':'+(e.element||'');
    let playerBreaks:Map<string,CombatEvent>|undefined,tideFinals:Set<string>|undefined,swallowOutbound:Set<number>|undefined;
    let routineOwners:Map<number,Set<string>>|undefined,playerContact:Set<number>|undefined;
    for(const e of events){
      if(routineBeat(e)||kilnArrow(e)||frozenStarBeat(e)||censerPrayerBeat(e)||shadeRingBeat(e)||echoDescent(e)||herlKnotBirth(e)||herlGroundSurge(e)){
        routineOwners??=new Map();let owners=routineOwners.get(e.time);
        if(!owners){owners=new Set();routineOwners.set(e.time,owners);}
        owners.add(e.actorId!);
      }else if(e.type==='hit'&&e.targetId&&(e.actorId==='player'||e.targetId==='player')){
        playerContact??=new Set();playerContact.add(e.time);
      }
      // The eye and room-wide wave pulse in the same simulation batch.
      // Pair by owner and step, not array order, radius or a precomputed delay.
      if(tideEye(e)&&e.phase==='pulse'){
        tideFinals??=new Set();tideFinals.add(tideBeat(e));
      }else if(committedSwallow(e)&&e.phase==='release'){
        swallowOutbound??=new Set();swallowOutbound.add(e.time);
      }else if(e.type==='hit'&&e.actorId==='player'&&(e.data?.impact==='break'||e.data?.earnedBreak===true)){
        const key=sameHit(e);playerBreaks??=new Map();if(!playerBreaks.has(key))playerBreaks.set(key,e);
      }
    }
    const threatGain=(time:number)=>(playerContact?.has(time)?.30:1)*((routineOwners?.get(time)?.size??0)>1?.76:1);
    for(const event of events){
      // The harmless eye must not consume the owner's same-tick pulse slot.
      if(tideEye(event))continue;
      // Committing the echo sequence does not put the blade in its first
      // remembered footprint yet. Its actual ground pulse owns that sound.
      if(ringlessEcho(event)&&event.type==='action'&&event.kind==='ritual'&&event.phase==='strike')continue;
      // Neither the knot field's activation nor lifetime cleanup is a
      // physical strike. The cast pose likewise does not split the ground.
      if(herlRite(event)&&(event.type==='action'&&event.kind==='ritual'&&event.phase==='strike'
        ||event.type==='zone'&&event.phase==='pulse'&&(event.kind==='ritual-anchor'||event.kind==='anchor-life')))continue;
      // The shade starts one moving ring. Neither the warning's last tick
      // nor the raise-wing pose is a second ring release.
      if(widowShadeRing(event)&&(event.type==='zone'&&event.kind==='tell-ring'
        ||event.type==='action'&&event.kind==='ring'&&event.phase==='strike'))continue;
      // These held poses already have a real strike edge: the floor outline
      // must not add a second, indistinguishable swing.
      if(event.type==='zone'&&routineTell(event))continue;
      // Spark's field ticks ask for a target; they can also tick after an
      // empty cast or after the last jump was spent. Only an actual arc speaks.
      if(playerSparkChain(event)&&event.kind==='chain'&&(event.type==='zone'&&event.phase==='pulse'
        ||event.type==='projectile'&&!realSparkArc(event)))continue;
      // A prayer's warning may light a step before the coal actually falls.
      if(event.type==='zone'&&event.kind==='tell-slam'&&censerPrayer(event))continue;
      // A painted star may pulse one tick before the real frozen floor. The
      // caster's committed strike, not the warning zone, owns the crack.
      if(event.type==='zone'&&event.kind==='tell-slam'&&frozenStar(event))continue;
      // This bow's safety strip can light up one step before the actual
      // arrow. An outline pulse and an attack pose are not two string snaps.
      if(kilnBow(event)&&(event.type==='zone'&&event.kind==='tell-bolt'
        ||event.type==='action'&&event.kind==='bolt'&&event.phase==='strike'))continue;
      // Starter fire/ice has a release or formation receipt on this step.
      // Don't add a sword swish from the generic action-strike branch.
      if(event.type==='action'&&event.phase==='strike'&&
        (starterEmber(event)||paidRime(event)&&event.kind==='bolt'))continue;
      // The emitter's pulse is not a second cut. Preserve the ordinary hunt,
      // but let the committed blade flight alone describe its harmless exit.
      if(swallowOutbound?.has(event.time)&&event.type==='zone'&&event.phase==='pulse'
        &&event.actorId==='player'&&event.moveId==='swallow_blades'&&event.kind==='blades')continue;
      const e=event.type==='hit'&&event.actorId==='player'?(playerBreaks?.get(sameHit(event))??event):event;
      const wireArrow=wireArrowContact(e);
      const key=e.type+':'+(e.phase||'')+':'+(e.element||'')+':'+(e.actorId||'')+(wireArrow?':arrow-wire':'');
      if(e.time-(this.last.get(key)??-9)<.033)continue;
      this.last.set(key,e.time);
      const authoredSword=e.actorId==='player'&&!!e.moveId&&(/^ground_[1-6]$/.test(e.moveId)||e.moveId==='sword_heavy');
      if(authoredSword&&e.type==='action'&&e.phase==='strike'){
        if(this.samples?.play('swing',.43,0))continue;
      }
      if(e.type==='hit'){
        if(authoredSword&&e.data?.secondary!==true){
          const [pan,level]=fromListener(e,listener);
          const material=e.data?.blocked?'metal':String(e.data?.material??'flesh');
          const weight=e.data?.feel==='break'||e.data?.feel==='finisher'||e.data?.earnedBreak===true;
          if(this.samples?.strike(material,weight,pan,level))continue;
        }
        const visual=String(e.data?.targetVisual??'').replace(/^(enemy|boss)[:-]/,'');
        if(['shield','bellsaint','frostking','swordsman'].includes(visual)){
          this.note(984,912,.18,.058,'sine');this.note(1623,1520,.11,.031,'sine');
        }else if(visual==='rootwarden'){
          this.rustle(980,420,.15,.22);this.note(223,112,.10,.085,'triangle');
        }else if(['flier','caster','charger','tidalwidow','sunbeast'].includes(visual))this.rustle(390,176,.083,.17);
        else if(visual)this.note(447,163,.061,.042,'triangle');
        const impact=e.data?.earnedBreak===true?'break':e.data?.impact;
        if(impact==='guard'){this.note(1390,1790,.11,.07,'sine');continue;}
        if(impact==='break'){this.rustle(3650,510,.145,.22);this.note(142,44,.195,.14,'triangle');}
        else if(impact==='launch')this.note(322,581,.12,.067,'triangle');
        else if(impact==='slam')this.note(87,33,.24,.145);
        const bodyBlade=e.actorId==='player'&&e.element==='sword'&&!!e.targetId&&!e.data?.secondary&&impact!=='break';
        const catchVoice=bodyBlade&&e.moveId&&Object.hasOwn(groundCatch,e.moveId)?groundCatch[e.moveId]:undefined;
        if(catchVoice){
          this.rustle(...catchVoice.scrape);this.note(...catchVoice.body);
        }else if(bodyBlade&&e.moveId==='ground_3'){
          // Tip pops, close and dry. No such contact on air or a held shield.
          this.rustle(2190,875,.065,.19);this.note(705,312,.074,.092,'triangle');
        }else if(bodyBlade&&e.moveId==='ground_6'){
          this.rustle(1200,206,.205,.255);this.note(117,38,.185,.126,'triangle');
        }else if(shortHeavyContact(e)){
          // The planted single cut bites close and settles quickly. Keep the
          // target's armor and breakthrough already mixed above it.
          const [pan,level]=fromListener(e,listener);
          this.rustle(1185,461,.082,.171*level,1.12,pan);
          this.note(228,69,.116,.101,'triangle',.009);
        }else{
          const heavy=e.heavy?.19:.115;this.rustle(e.heavy?1100:1730,e.heavy?190:470,heavy,e.heavy?.32:.23);
          this.note(e.heavy?114:156,e.heavy?35:61,heavy,.14);
        }
        if(e.element==='frost'||e.element==='ice')this.note(1800,1420,.12,.036,'sine');
        else if(e.element==='lightning')this.note(910,204,.08,.046,'sawtooth');
      }else if(e.type==='parry'){this.note(995,976,.40,.15,'sine');this.note(1550,1535,.31,.07,'sine',.018);this.rustle(4900,1900,.085,.23);}
      else if(e.type==='action'&&e.actorId==='player'&&e.phase==='ward-absorb'&&e.kind==='ward'&&e.moveId==='ward'
        &&e.targetId&&e.targetId!=='player'&&typeof e.amount==='number'&&Number.isFinite(e.amount)&&e.amount>0){
        const {enemyBolt,contactX:x,contactY:y,contactZ:z}=e.data??{};
        if(typeof enemyBolt==='number'&&Number.isSafeInteger(enemyBolt)&&enemyBolt>0
          &&typeof x==='number'&&typeof y==='number'&&typeof z==='number'
          &&Number.isFinite(x)&&Number.isFinite(y)&&Number.isFinite(z)){
          // A dry ice snap and short shell resonance from the point that
          // actually stopped the arrow. This isn't a hit on flesh or a parry.
          const [pan,level]=fromListener({...e,x,y,z},listener);
          this.rustle(3805,1140,.064,.142*level,1.65,pan);
          this.rustle(1045,335,.119,.078*level,.96,pan*.55);
        }else{
          // Body/area contact stays a softer thump, not the high two-note L.
          this.rustle(1650,550,.086,.15);this.note(510,295,.102,.068,'triangle');
        }
      }
      else if(e.type==='kill'||e.type==='player-death'){
        if(e.type==='player-death')this.skyAirborne=false;
        this.note(e.type==='kill'?130:212,31,e.type==='kill'?.20:.7,.08);
      }
      else if(e.type==='action'&&e.phase==='intercept'&&e.kind==='bolt-cover'){
        // The arrow has actually hit a cleaver: short wooden snap followed by steel.
        this.rustle(2870,1160,.078,.125);this.note(752,502,.10,.062,'triangle');
      }
      else if(e.type==='action'&&e.phase==='intercept'&&e.kind==='lance-clash'){
        this.rustle(4400,2100,.061,.128);this.note(985,677,.12,.071,'triangle');
      }
      else if(wireArrow){
        // A pinched, local crack at the caught arrow, not another arc
        // or a prediction from the lit wire or the archer at its far end.
        const [pan,level]=fromListener(e,listener);
        this.rustle(5685,2760,.049,.077*level,1.90,pan);
      }
      else if(e.type==='action'&&e.phase==='intercept'&&e.kind==='bow-cut'){
        // An interrupted bow makes a dry, local string crack, not another thunder burst.
        this.rustle(3150,850,.066,.105);this.note(530,158,.08,.046,'triangle');
      }
      else if(kilnArrow(e)){
        const [pan,level]=fromListener(e,listener);
        // Dry string releasing at the live arrow socket. Not an impact: the
        // cleaver or the player's body may be several dozen steps away.
        this.rustle(4115,1545,.061,.109*level*threatGain(e.time),1.64,pan);
      }
      else if(frozenStarBeat(e)){
        const origin=e.phase==='windup'?e:{x:e.targetX,y:e.targetY};
        if(origin.x!==undefined&&origin.y!==undefined&&Number.isFinite(origin.x)&&Number.isFinite(origin.y)){
          const [pan,level]=fromListener(origin,listener),gain=level*threatGain(e.time);
          // Ice strains in the staff first, then fractures at the locked
          // floor point. The fracture still exists when you step clear.
          if(e.phase==='windup')this.rustle(740,2615,.158,.105*gain,1.22,pan);
          else{
            this.rustle(2770,770,.111,.136*gain,.89,pan);
            this.rustle(465,117,.133,.103*gain,.73,pan*.82);
          }
        }
      }
      else if(e.type==='action'&&routineTell(e)){
        if(routineBeat(e)){
          const [pan,level]=fromListener(e,listener);
          // Distinct attackers can speak together. The player's real contact
          // owns the foreground, regardless of event order. Do not pan it.
          const gain=level*threatGain(e.time);
          const cleaver=e.moveId==='ashbone-0';
          if(e.moveId==='ashbone-1'){
            // Steel caught in the grit, then the boot actually driving off.
            // The painted lane pulse is not impact; real damage is mixed above.
            if(e.phase==='windup')this.rustle(1070,3060,.214,.098*gain,1.18,pan);
            else this.rustle(505,1315,.110,.121*gain,.81,pan);
          }else if(e.moveId==='cinderbow-1'){
            // Leather sliding over a braced bow, then the stock cutting air.
            // Only the actual sweep has weight; a canceled draw does not.
            if(e.phase==='windup')this.rustle(835,355,.083,.054*gain,.79,pan);
            else this.rustle(1935,455,.107,.116*gain,.95,pan);
          }else if(e.phase==='windup'){
            // Lifted steel versus claws raking grit; no oscillator warning.
            if(cleaver)this.rustle(2120,685,.106,.072*gain,1.5,pan);
            else this.rustle(655,245,.116,.085*gain,1.02,pan);
          }else{
            if(cleaver)this.rustle(2920,920,.090,.121*gain,1.15,pan);
            else this.rustle(1285,300,.112,.121*gain,1.05,pan);
          }
        }
      }
      else if(skyTakeoff(e)){
        // This is the player's boot driving off the floor and a longer lift
        // through air, not an extra hit. The enemy's contact is mixed above.
        this.skyAirborne=true;
        this.rustle(565,140,.064,.17);this.rustle(1320,4550,.17,.124,1.25);
      }
      else if(e.type==='action'&&e.actorId==='player'&&e.moveId==='sky_break'&&e.kind==='launch'&&e.phase==='strike'){
        // When lift and swing share a step, that larger gesture already
        // contains the air. A swing without player lift is only a dry cut.
        if(!events.some(v=>v.time===e.time&&skyTakeoff(v)))this.rustle(2060,4410,.080,.102,1.25);
      }
      else if(e.type==='action'&&e.actorId==='player'&&e.moveId==='jump'&&(e.phase==='start'||e.phase==='chase')){
        this.skyAirborne=false;
      }
      else if(e.type==='action'&&e.actorId==='player'&&e.phase==='evade'&&(e.moveId==='dodge'||e.moveId==='mage_blink')){
        this.rustle(1270,2460,.073,.068);
        this.note(670,925,.080,.036,'triangle',.008);
      }
      else if(e.type==='action'&&e.actorId==='player'&&e.moveId==='cinder_slash'&&e.phase==='confirm'){
        // The compact blade click tells a grounded J->Q link from a plain Q.
        // A normal hit, guard, dodge, or merely pressing Q never plays this cue.
        this.note(1246,1010,.073,.042,'triangle');
        this.rustle(2290,1430,.051,.046);
      }
      else if(e.type==='action'&&e.phase==='stance-draw'){
        this.rustle(930,2300,.063,.065);
      }
      else if(e.type==='action'&&e.actorId==='player'&&e.moveId==='rime_step'){
        // Ignore the generic strike on this same step. Only the blink receipt
        // tells us where the player emerged, and whether a sole is on the floor.
        if(e.phase==='blink'&&e.kind==='frost-step'&&e.x!==undefined&&e.y!==undefined
          &&e.targetX!==undefined&&e.targetY!==undefined){
          const travel=Math.hypot(e.targetX-e.x,(e.targetY-e.y)*1.6);
          if(Number.isFinite(travel)&&travel>6){
            const [pan]=fromListener(e,listener);
            this.rustle(2415,3690,.062,.064,1.4,pan*.78);
            if(e.data?.targetZ===0)this.rustle(1685,432,.093,.124,1.42);
          }else if(Number.isFinite(travel)){
            // Wall-clamped, local frost without the fiction of a full footfall.
            this.rustle(2235,1040,.048,.047,1.28);
          }
        }
      }
      else if(e.moveId==='ember_hook'&&e.type==='projectile'&&e.kind==='hook'&&e.phase==='release'){
        // Short metal slips, not the continuous air sound of a sword wave.
        this.rustle(2830,1470,.095,.10);
        this.note(1040,710,.046,.039,'triangle');
        this.note(1530,1090,.037,.027,'sine',.046);
      }
      else if(e.moveId==='ember_hook'&&e.type==='zone'&&e.kind==='tether'&&e.phase==='mark'){
        // A second, lower catch cue only follows a real pull.
        this.rustle(2170,930,.070,.085);
        this.note(550,280,.077,.046,'triangle');
      }
      else if(censerPrayerBeat(e)){
        if(e.phase==='windup'&&Number.isFinite(e.x)&&Number.isFinite(e.y)){
          const [pan,level]=fromListener(e,listener);
          // Iron drawn through a hand, at the priest, before any ground impact.
          this.rustle(1065,685,.123,.116*level*threatGain(e.time),1.54,pan);
        }else if(e.phase==='strike'&&Number.isFinite(e.targetX)&&Number.isFinite(e.targetY)){
          // The committed coal falls at the locked foot point, even on a miss.
          // A short clay edge and dry coal tail leave the actual wound distinct.
          const [pan,level]=fromListener({x:e.targetX,y:e.targetY},listener),gain=level*threatGain(e.time);
          this.rustle(2375,423,.074,.157*gain,.94,pan);
          this.rustle(285,92,.155,.097*gain,.80,pan*.72);
        }
      }
      else if(e.moveId==='bellpilgrim-1'&&e.actorId&&e.actorId!=='player'&&(
        (e.type==='action'&&e.kind==='charge')||(e.type==='zone'&&e.kind==='tell-charge'))){
        // The planted board and the opposing moth's dive can wind up in the same
        // lane. Strap, sliding wood and the board coming to rest are three distinct
        // actions. Don't layer the old generic pulse from its warning on the rush.
        if(e.type!=='action')continue;
        if(e.phase==='windup'){
          this.rustle(795,340,.124,.108);this.note(313,185,.115,.074,'triangle',.021);
        }else if(e.phase==='strike'){
          this.rustle(1510,480,.155,.156);this.note(126,52,.153,.102,'triangle');
        }else if(e.phase==='opening'){
          this.rustle(495,115,.07,.112);this.note(267,142,.071,.076,'triangle');
        }
      }
      else if(shadeRingBeat(e)){
        if(Number.isFinite(e.x)&&Number.isFinite(e.y)){
          const [pan,level]=fromListener(e,listener),gain=level*threatGain(e.time);
          // Thin wing membrane tightening from this shade, not the Widow's
          // bass surf. Breathe out once from the live ring's own center.
          if(e.type==='action')this.rustle(3245,1995,.116,.087*gain,1.75,pan);
          else this.rustle(1280,2440,.157,.128*gain,.91,pan);
        }
      }
      else if(tidalRite(e)&&((e.type==='action'&&e.kind==='ritual')||(e.type==='zone'&&e.kind==='ritual-circle'))){
        // Pull, the short local splash, then the wide undertow. The visible
        // wave is not an audible impact until its damaging field really pulses.
        if(e.type==='action'&&e.phase==='windup')this.rustle(490,1380,.20,.104);
        else if(e.type==='zone'&&e.phase==='pulse'){
          if(tideFinals?.has(tideBeat(e))){
            this.rustle(970,175,.34,.23);this.note(83,38,.26,.115,'triangle');
          }else{
            this.rustle(3060,1290,.102,.145);this.note(343,189,.13,.073,'sine');
          }
        }
      }
      else if(herlKnotBirth(e)||herlGroundSurge(e)){
        if(e.x!==undefined&&e.y!==undefined&&Number.isFinite(e.x)&&Number.isFinite(e.y)){
          const [pan,level]=fromListener(e,listener),gain=level*threatGain(e.time);
          if(herlKnotBirth(e)){
            // Wood sprouting at the actual hittable knot, not a warning at
            // the boss and not a promise that the later attack will happen.
            if(events.some(w=>herlRite(w)&&w.time===e.time&&w.type==='action'
              &&w.kind==='ritual'&&w.phase==='windup'))this.rustle(875,232,.142,.107*gain,1.29,pan);
          }else{
            // The real rupture tears dirt at the ritual center. Healing from
            // the root and any actual wound retain their separate old mix.
            this.rustle(2865,815,.115,.134*gain,.86,pan);
            this.rustle(510,118,.185,.095*gain,.68,pan*.78);
          }
        }
      }
      else if(echoDescent(e)){
        if(e.x!==undefined&&e.y!==undefined&&Number.isFinite(e.x)&&Number.isFinite(e.y)){
          const [pan,level]=fromListener(e,listener),gain=level*threatGain(e.time);
          // Spectral steel bites stone at the replayed mark, not at the
          // King's feet. The cut still lands here when nobody is on it.
          this.rustle(4325,780,.082,.163*gain,1.72,pan);
          this.rustle(680,158,.137,.082*gain,.97,pan*.78);
        }
      }
      else if(frostRankOpening(e)&&events.some(p=>p.time===e.time&&p.actorId===e.actorId&&frostRankLine(p))){
        // The laid-down standard rattles at the King, not along the marching
        // lane. The actual final formation and earned opening share a step.
        // A safe gap, dodge or an interrupted second pass never settles it.
        const [pan,level]=fromListener(e,listener);
        this.rustle(1085,220,.102,.145*level,1.32,pan);
      }
      else if(e.moveId==='bellsaint-rite'&&e.actorId&&e.actorId!=='player'&&(
        (e.type==='action'&&e.kind==='ritual')||
        (e.type==='zone'&&(e.kind==='ritual-ring'||e.kind==='ritual-circle')))){
        // The score is not a timer. Pull the rope on commitment; ring the actual
        // bronze only when the damage field pulses. A cast strike or map mark is silent.
        if(e.type==='action'&&e.phase==='windup')this.rustle(710,1490,.15,.135);
        else if(e.type==='zone'&&e.phase==='pulse'){
          this.ringBell(e.kind==='ritual-ring'?'low':'high');
        }else if(e.type==='action'&&e.phase==='opening'){
          // A short, dead clack after the last bell: the clapper has caught.
          // Simply surviving its pulse is not the counter window.
          this.rustle(1270,310,.079,.13);this.note(249,129,.10,.069,'triangle',.065);
        }
      }
      else if(e.type==='heal'&&e.moveId==='rootwarden-rite'&&e.actorId!=='player'){
        // The enemy succeeds in draining the root. Audible even with friend FX
        // off, and never share the player's rising healing chime.
        this.rustle(550,180,.24,.13);
        this.note(208,103,.22,.078,'triangle');
        this.note(147,68,.28,.056,'sine',.046);
      }
      else if(e.type==='heal'){[392,494,588].forEach((f,i)=>this.note(f,f*1.01,.23,.044,'sine',i*.063));}
      else if(e.phase==='finisher'||e.type==='phase'){this.note(96,28,.38,.20,'sine');this.rustle(2600,260,.28,.28);}
      else if(committedSwallow(e)&&(e.phase==='release'||e.phase==='return')){
        if(e.phase==='release')this.rustle(1850,3180,.057,.052,1.25);
        // The returning steel is now armed, not confirmed to hit. An empty
        // return still swishes; contact itself retains its original sound.
        else this.rustle(2620,930,.098,.145,1.1);
      }
      else if(e.type==='projectile'&&e.phase==='release'&&e.actorId==='player'&&e.data?.manualLane===true&&e.moveId==='reed_wave'){
        // A brief dry cut, not the longer breath used by the through-line wave.
        this.rustle(2450,1320,.10,.13);this.note(973,552,.10,.052,'triangle');
      }else if(e.type==='projectile'&&e.phase==='release'&&e.kind==='bolt'&&paidRime(e)){
        // One narrow shard cutting air; not the twin J frost chime or a hit.
        this.rustle(4525,1915,.068,.089,1.92);
      }else if(e.type==='zone'&&e.kind==='ice-fence'&&paidRime(e)){
        const [pan,level]=fromListener(e,listener);
        // The new object is freezing into the floor. It is not yet armed.
        if(e.phase==='mark')this.rustle(1015,475,.137,.096*level,.89,pan);
        // Its opponent really crossed and the same step accepted that hit.
        // An empty expiry, a paint mark, or a bare needle hit never cracks.
        else if(e.phase==='shatter'&&e.targetId&&events.some(h=>h.type==='hit'&&paidRime(h)
          &&h.time===e.time&&h.targetId===e.targetId&&!h.data?.secondary)){
          this.rustle(3485,930,.092,.090*level,1.30,pan);
        }
      }else if(e.type==='projectile'&&e.phase==='release'&&starterEmber(e)){
        if(e.moveId==='mage_spark'){
          // The normal fingertip light is a dry fleck, not a furnace.
          this.rustle(3645,2020,.043,.085,1.42);
        }else{
          // A compact low pressure front under a longer, softer plume.
          // The hand gives the same push on a miss; only a hit confirms damage.
          this.rustle(585,182,.074,.094,.86);
          if(e.data?.manualLane===true)this.rustle(2535,865,.126,.106,1.15);
          else this.rustle(1840,420,.193,.123,.82);
        }
      }
      else if(playerSparkChain(e)&&e.type==='action'&&e.phase==='strike'&&e.kind==='chain'){
        // An empty but paid cast still moves the staff, without indicating
        // lightning touched anything. A real first arc needs no extra swish.
        if(!events.some(a=>a.time===e.time&&a.id>e.id&&realSparkArc(a)))this.rustle(940,355,.057,.067,1.19);
      }
      else if(e.type==='projectile'||e.type==='zone'&&e.phase==='pulse'){
        if(e.kind==='chain'||e.element==='lightning'){this.rustle(5200,1600,.095,.22);this.note(640,149,.14,.05,'sawtooth');}
        else if(e.element==='frost'||e.element==='ice'){this.note(1340,1110,.19,.09,'sine');this.note(2370,1750,.12,.04,'sine',.025);}
        else if(e.element==='fire'){this.rustle(1700,240,.24,.28);this.note(173,45,.19,.10);}
        else if(e.kind==='vortex'){this.note(148,51,.32,.10,'sine');}
        else{this.rustle(4300,e.phase==='return'?3150:1270,.15,.16);this.note(e.phase==='return'?460:790,e.phase==='return'?890:411,.20,.045,'sine');}
      }else if(e.type==='action'&&e.actorId==='player'&&e.moveId&&Object.hasOwn(groundCuts,e.moveId)){
        const move=e.moveId;
        if(e.phase==='strike')this.rustle(...groundCuts[move]);
        else if(e.phase==='start'&&e.kind==='light'){
          if(move==='ground_3')this.rustle(1060,1530,.044,.043);
          else if(move==='ground_6')this.rustle(575,1130,.120,.058);
        }else if(move==='ground_5'&&e.phase==='withdraw'){
          // The player actually steps out of the wheel here, but its
          // offense still recovers. A short sole scuff, not a ready chime.
          this.rustle(845,296,.072,.080,1.23);
        }else if(move==='ground_6'&&e.phase==='end'){
          // Let the edge settle only after natural completion, not if staggered
          // or canceled. This quiet return is not an impact or an opening.
          this.rustle(1025,500,.060,.044);
        }
      }else if(shortSwordHeavy(e)&&e.type==='action'&&e.phase==='strike'&&e.kind==='heavy'&&e.heavy){
        // Only the actual descending blade speaks. When the edge also finds a
        // body this step, leave space for the honest contact, not a second blow.
        const caught=events.some(h=>h.time===e.time&&shortHeavyContact(h)&&h.data?.impact!=='guard');
        this.rustle(1665,548,.111,caught?.079:.129,1.48);
      }else if(e.type==='action'&&e.moveId!=='ember_hook'&&['active','release','strike'].includes(e.phase||'')){
        const finish=e.heavy;
        this.rustle(finish?1900:3400,finish?440:1110,finish?.19:.10,finish?.15:.10);
      }else if(e.type==='sound'&&e.kind==='enemy-danger'){
        const [,level]=fromListener(e,listener);
        this.note(204,103,.14,.11*level,'sawtooth',0);
        this.note(806,481,.075,.056*level,'triangle',.028);
      }else if(e.type==='action'&&e.phase==='windup'&&e.actorId&&e.actorId!=='player'&&e.moveId){
        // Authored voiceprints above take precedence. For the remainder, derive a
        // stable pitch/noise pair from the move, not the owner or frame number.
        let voice=1;for(const ch of e.moveId)voice=(Math.imul(voice,31)+ch.charCodeAt(0))>>>0;
        const [pan,level]=fromListener(e,listener),gain=level*threatGain(e.time);
        const note=165+voice%390;
        this.rustle(460+voice%1950,245+voice%490,.10,.068*gain,.86,pan);
        this.note(note,note*.76,.103,.044*gain,'triangle',.015);
      }else if(e.type==='action'&&e.phase==='start'&&e.heavy){
        // Short cloth/metal preparation is distinct from the actual contact.
        this.rustle(650,900,.08,.045);
      }else if(e.type==='action'&&e.phase==='formation'){[147,220,330].forEach((f,i)=>this.note(f,f*1.48,.36,.055,'sine',i*.04));}
      else if(e.type==='land'){
        if(e.actorId==='player'&&this.skyAirborne){
          this.skyAirborne=false;this.rustle(825,215,.093,.118);
        }else this.rustle(670,170,.10,.12);
      }
    }
    this.ashSettle(events,listener);
  }
  update(dt:number,paused=false):void{
    if(paused!==this.paused){this.paused=paused;this.fade();}
    if(paused||dt<=0||this.muted||!this.ready())return;
    this.remaining-=dt;if(this.remaining>0)return;
    const [root,beat,scale]=themes[this.region]||themes.sanctuary;
    this.remaining=beat*(this.boss?.75:1);const i=this.step++,f=root*Math.pow(2,scale[i%scale.length]/12);
    if(i%4===0){this.note(root*.5,root*.5,beat*2.4,.058,'sine');this.note(root*.75,root*.75,beat*2,.019,'sine');}
    this.note(f*2,f*1.997,beat*.84,.037,'sine');
    if(this.boss&&i%2===0)this.note(74,32,.15,.095,'sine');
  }
  get activeVoices():number{return this.voices.size;}
  destroy():void{
    for(const voice of this.voices){try{voice.stop();}catch{/* It may have ended in the same audio quantum. */}voice.disconnect();}
    this.samples?.destroy();this.samples=undefined;
    this.voices.clear();this.bus?.disconnect();this.bus=undefined;this.noise=undefined;this.ctx=undefined;this.last.clear();this.skyAirborne=false;this.ashFoot=undefined;
  }
}
