import { localSocket, poseOrigin, rigSheets, type RigPose } from './rigSheets';
import { CHARGED_RATIO } from '../combat/motions';
import type { ActionView, ActorViewState, CombatEvent } from '../../shared/types';

export const MAGE_HEIGHT = 143;
export const mageMoveClips: Readonly<Record<string,string>> = {
  mage_charge:'charge',mage_prism:'beam',mage_spark:'firebolt',mage_twin:'frost',mage_orb:'pillar',
  mage_fallstar:'fallstar',mage_riposte:'chain',mage_ward:'guard',mage_blink:'dodge',
  cinder_bolt:'cinder-cast',kiln_fan:'firebolt',ember_orb:'nova',hearth_pillar:'pillar',ash_carpet:'field',
  furnace_bloom:'pillar',sun_needle:'beam',falling_sun:'meteor',rime_bolt:'beam',rime_step:'frost-step',
  ice_mirror:'ward',glacier_fan:'frost',winter_well:'field',ice_spire:'iceburst',glass_orbit:'ward',
  stillwinter:'field',spark_chain:'chain',storm_lance:'chain',arc_gate:'field',thunder_ring:'nova',
  storm_step:'dodge',sky_pin:'iceburst',meridian:'beam',ninefold_sky:'meteor'
};
const poseClips:Record<string,string>={guard:'guard',dodge:'dodge',idle:'idle',run:'run',turn:'turn',jump:'jump',air:'air',land:'land',charge:'charge'};
const direct=(v:number)=>Math.max(0,Math.min(1,v));
export function mageClip(a:ActorViewState):string{
  if(a.dead||a.pose==='knockdown')return 'down';
  if(a.pose==='hurt')return 'hurt';
  if(a.pose==='rise')return 'getup';
  if(a.action?.id==='drink')return 'drink';
  if(a.action?.id==='rime_bolt'&&a.action.variant==='rime-fence')return 'rime-fence';
  if(a.action?.id==='ice_mirror')return 'mirror-shell';
  if(a.action?.id==='storm_lance')return 'storm-lance';
  if(a.action?.id==='ember_orb')return a.action.variant==='ember-trap'?'ember-bank':'ember-lob';
  if(a.action)return mageMoveClips[a.action.id]??poseClips[a.pose]??'bolt';
  if(a.statuses.guardCatch>0&&(a.pose==='idle'||a.pose==='guard'))return 'guard';
  return a.z>3&&a.pose!=='jump'?'air':poseClips[a.pose]??'idle';
}
export function phaseUnit(a:ActionView):number{
  if(a.phase==='startup')return direct(a.elapsed/Math.max(.001,a.startup));
  if(a.phase==='active')return direct((a.elapsed-a.startup)/Math.max(.001,a.active));
  return direct((a.elapsed-a.startup-a.active)/Math.max(.001,a.recovery));
}
export function reactionUnit(a:ActorViewState, clip:'down'|'getup'):number{
  const remaining=a.statuses[clip==='down'?'down':'stand'];
  if(!a.dead&&Number.isFinite(remaining)){
    return direct(a.poseTime/Math.max(.001,a.poseTime+Math.max(0,remaining)));
  }
  return direct(a.poseTime/(clip==='down'?.25:.30));
}
export function poseUnit(clip:string,a:ActorViewState,stride:number):number {
  if(clip==='run'||clip==='walk')return stride%1;
  if(clip==='idle')return a.poseTime*.52%1;
  if(clip==='air')return a.poseTime*1.15%1;
  if(clip==='charge')return direct(a.charge??a.poseTime/.82);
  if(clip==='down'||clip==='getup')return reactionUnit(a,clip);
  const act=a.action;
  if(act){
    const t=phaseUnit(act);
    return act.phase==='startup'?.32*t:act.phase==='active'?.32+.43*t:.75+.25*t;
  }
  return direct(a.poseTime/({jump:.17,land:.15,hurt:.22,getup:.32,turn:.15,dodge:.32,guard:.12,down:.25,drink:.46}[clip]??.3));
}
const mageAliases:Readonly<Record<string,string>>={air:'jump',fallstar:'meteor',bolt:'firebolt',nova:'pillar','frost-step':'land','cinder-cast':'firebolt','rime-fence':'beam','mirror-shell':'ward','storm-lance':'chain','ember-lob':'pillar','ember-bank':'field'};
function mageSheet(id:string){
  const role=rigSheets.mage, sheet=role[id]??role[mageAliases[id]];
  if(!sheet)throw new Error('缺少星契法师动作图集：'+id);
  return sheet;
}
/** Select an actual painted frame. Strike/release uses the first active frame on the simulation's release tick. */
export function phasedIndex(s:RigPose['sheet'],phase:ActionView['phase'],t:number):number{
  const n=s.frames.length,contact=Math.min(n-1,s.contact);
  const ids=s.frames.map((f,i)=>f.phase===phase?i:-1).filter(i=>i>=0);
  if(phase==='active'){
    if(!ids.length){ids.push(contact);if(contact<n-1)ids.push(contact+1);}
    else if(ids.length===1&&ids[0]<n-1)ids.push(ids[0]+1);
  }
  if(ids.length)return ids[Math.min(ids.length-1,Math.floor(direct(t)*ids.length))];
  if(phase==='startup')return Math.min(Math.max(0,contact-1),Math.floor(direct(t)*contact));
  return Math.min(n-1,contact+1+Math.floor(direct(t)*Math.max(0,n-contact-1)));
}
function lowPalmContact():RigPose{
  const sheet=mageSheet('charge');
  return {sheet,index:phasedIndex(sheet,'active',0),physicalZ:false};
}
function compactSparkPose(phase:ActionView['phase'],t:number):RigPose{
  // The painted low palm/staff pose is used for the whole short release, not
  // just as a hidden offset on the usual high firebolt drawing.
  if(phase==='active')return lowPalmContact();
  const settle=phase==='recovery'&&t<.48,sheet=mageSheet(settle?'charge':'firebolt');
  return {sheet,index:settle?0:phasedIndex(sheet,phase,t),physicalZ:false};
}
// The ordinary movement step and the blink have independent collision bounds.
// This cue is only the accepted warp receipt, not an intention or a visual path.
export interface FrostStepLanding {style:'stride'|'depth'|'short'|'air'}
export function frostStepLanding(events:readonly CombatEvent[],actorId:string):FrostStepLanding|undefined{
  const blink=events.find(e=>e.type==='action'&&e.actorId===actorId&&e.moveId==='rime_step'&&e.phase==='blink'&&e.kind==='frost-step');
  if(!blink||![blink.x,blink.y,blink.z,blink.targetX,blink.targetY,blink.data?.targetZ].every(Number.isFinite))return;
  if(Number(blink.data?.targetZ)>0)return {style:'air'};
  const dx=Math.abs(blink.targetX!-blink.x!),dy=Math.abs(blink.targetY!-blink.y!)*1.4;
  return {style:Math.hypot(dx,dy)<68?'short':dx>=dy?'stride':'depth'};
}
// Hand-read lead boot contact on these existing painted cells. The pack's
// generic lowest point can be a trailing hem or the tip of the staff.
// Align that *boot*, not the moving hem, with the real simulation point.
function soleSheet(id:string,soles:Readonly<Record<number,readonly [number,number]>>):RigPose['sheet']{
  const sheet=mageSheet(id);
  return {...sheet,frames:sheet.frames.map((f,i)=>{
    const sole=soles[i];
    return sole?{...f,motionX:sole[0]-sheet.layout[2],motionY:sole[1]-sheet.layout[3]}:f;
  })};
}
const frostLand=soleSheet('land',{1:[259,445],2:[337,444]});
const frostBrace=soleSheet('field',{1:[286,442],2:[292,444]});
function frostStepPose(a:ActorViewState,landing?:FrostStepLanding):RigPose{
  const act=a.action!,phase=act.phase,t=phaseUnit(act);
  if(a.z>0){
    const sheet=mageSheet('jump');
    return {sheet,index:phase==='startup'?0:phase==='active'?1:2,physicalZ:true};
  }
  // Wind a visible horizontal staff at departure. Only the real active
  // tick swaps to the landing pose; never leave a body mid-warp.
  if(phase==='startup')return {sheet:mageSheet('charge'),index:t<.24?0:1,physicalZ:false};
  const style=landing?.style;
  if(style==='air'){
    // A blink in the air isn't a footfall; once physics lands, keep its
    // ordinary animation rather than retroactively bracing at the warp.
    return {sheet:mageSheet('land'),index:3,physicalZ:true};
  }
  if(phase==='active')return {sheet:style==='stride'||style==='depth'?frostLand:frostBrace,index:1,physicalZ:false};
  // Sideways the cape sweeps behind the braced heel; into the depth lane
  // the staff does the catching. A wall-clipped cast only compresses in
  // place, with no exaggerated stride it never actually made.
  if(t<.60)return {sheet:style==='stride'?frostLand:frostBrace,index:2,physicalZ:false};
  return {sheet:frostLand,index:3,physicalZ:false};
}
// The paid lightning spell alone winds its staff over the shoulder. At
// discharge use the original free-hand socket in world space: changing the
// start of the conduit would also change which enemy qualifies for it.
const sparkWind=mageSheet('iceburst'),sparkStaff=mageSheet('meteor'),sparkOld=mageSheet('chain');
const sparkOldContact={sheet:sparkOld,index:phasedIndex(sparkOld,'active',0),physicalZ:false};
const [sx,sy]=poseOrigin(sparkOldContact),sparkOpen=sparkOld.frames[sparkOldContact.index].emit;
const sparkStaffContact:RigPose={
  sheet:{...sparkStaff,frames:sparkStaff.frames.map((f,i)=>i!==1?f:{
    ...f,motionX:(f.emit[0]-(sparkOpen[0]-sx))-sparkStaff.layout[2],
    motionY:(f.emit[1]-(sparkOpen[1]-sy))-sparkStaff.layout[3],
  })},index:1,physicalZ:false,
};
export function sparkChainLinked(events:readonly CombatEvent[],actorId:string):boolean|undefined{
  const isPaid=(e:CombatEvent)=>e.actorId===actorId&&e.moveId==='spark_chain';
  const strike=events.find(e=>isPaid(e)&&e.type==='action'&&e.phase==='strike'&&e.kind==='chain');
  if(!strike)return;
  // Only the initial conduit belongs to the held staff pose. Independent
  // relays, enemy arcs or a failed prepayment never hold the arm open.
  return events.some(e=>isPaid(e)&&e.type==='projectile'&&e.phase==='arc'&&e.kind==='chain'&&e.time===strike.time&&e.id>strike.id&&
    !!e.targetId&&e.targetId!==actorId&&[e.x,e.y,e.z,e.targetX,e.targetY,e.data?.targetZ].every(Number.isFinite));
}
function sparkedPose(a:ActionView,linked:boolean):RigPose{
  const phase=a.phase,t=phaseUnit(a);
  if(phase==='startup')return {sheet:t<.48?sparkWind:sparkStaff,index:0,physicalZ:false};
  if(phase==='active'){
    // Empty ground still pays and discharges on schedule, but the hand
    // closes promptly when the spell does not establish a world conduit.
    return linked||a.elapsed-a.startup<.030?sparkStaffContact:{sheet:sparkStaff,index:0,physicalZ:false};
  }
  if(t<.52)return {sheet:linked?sparkStaff:sparkWind,index:2,physicalZ:false};
  return {sheet:sparkOld,index:2,physicalZ:false};
}
// For paid fire, turn the shoulder into the palm strike instead of copying J's
// stationary firebolt cel. Use the visible index finger on the authored ward
// cel: x366 is opaque at both rows bordering the original emitter height.
const cinderOld=mageSheet('firebolt'),cinderOldContact=phasedIndex(cinderOld,'active',0);
const cinderOldEmit=cinderOld.frames[cinderOldContact].emit;
const cinderTipX=366, cinderFloor=448;
const cinderOldPose={sheet:cinderOld,index:cinderOldContact,physicalZ:false};
const cinderAnchor=cinderTipX-(cinderOldEmit[0]-poseOrigin(cinderOldPose)[0]);
// Adjust only horizontal stance here; the painted floor stays on the physical
// y plane in every cel. The casting hand is calibrated without moving the bolt.
const cinderWard=soleSheet('ward',{0:[238,cinderFloor],1:[cinderAnchor,cinderFloor],2:[226,cinderFloor]});
cinderWard.frames[1]={...cinderWard.frames[1],emit:[cinderTipX,cinderOldEmit[1]]};
const cinderLoad=soleSheet('chain',{0:[211.5,cinderFloor]});
const cinderGather=soleSheet('guard',{2:[236,cinderFloor]});
const cinderContact:RigPose={sheet:cinderWard,index:1,physicalZ:false};
function cinderPose(a:ActionView):RigPose{
  const phase=a.phase,t=phaseUnit(a);
  if(phase==='startup')return {sheet:t<.42?cinderWard:cinderLoad,index:0,physicalZ:false};
  if(phase==='active')return cinderContact;
  return t<.56?{sheet:cinderWard,index:2,physicalZ:false}:{sheet:cinderGather,index:2,physicalZ:false};
}
const cinderAir=soleSheet('jump',{1:[256,448],2:[254,448]});
function airborneCinderPose(a:ActionView):RigPose{
  // Draw the knees up on the jump cell, unfold for the same paid palm
  // socket, then gather the body for the actual landing. The baked lift
  // on the tucked cell is removed against physical Z, not added to it.
  if(a.phase==='startup'&&a.elapsed+.000001<a.startup)return {sheet:cinderAir,index:1,physicalZ:true};
  if(a.phase!=='recovery')return cinderContact;
  return {sheet:cinderAir,index:2,physicalZ:true};
}
// Two applications of E share a low, ready staff. At release the real
// needle is a forward level thrust, while the existing fence rides a
// two-handed vertical brace. Similar heel placement on these cells lets
// the staff change axis without pulling the planted feet to a new lane.
const needleWind=soleSheet('beam',{0:[248,448]});
const needleBeam=mageSheet('beam');
const needleContact:RigPose={sheet:needleBeam,index:1,physicalZ:false};
const fenceBrace=soleSheet('guard',{1:[260,448]});
const fenceRecover=soleSheet('field',{0:[254.5,448]});
function rimeBoltPose(a:ActionView):RigPose{
  if(a.phase==='startup')return {sheet:needleWind,index:0,physicalZ:false};
  if(a.variant==='rime-fence'){
    // Direction is not enough. The simulation stamps this variant only
    // on an actual ground placement, never on a warded/air needle.
    if(a.phase==='active'||phaseUnit(a)<.50)return {sheet:fenceBrace,index:1,physicalZ:false};
    return {sheet:fenceRecover,index:0,physicalZ:false};
  }
  return a.phase==='active'?needleContact:{sheet:needleBeam,index:2,physicalZ:false};
}
// Mirror is a planted staff and a body yielding to the real blow, not
// the open casting hand used by Cinder. Keep the midpoint of the two
// visible boots at the physical foot when the body folds and rebounds.
const mirrorDraw=soleSheet('iceburst',{0:[265,448]});
const mirrorBoard=soleSheet('guard',{0:[270,448],1:[258,448],2:[268,448]});
const mirrorCushion=soleSheet('charge',{1:[247,448]});
type MirrorBeat='draw'|'plant'|'cushion'|'rebound'|'settle';
export class IceMirrorBody {
  private opened=false;
  private age=-1;
  private catchAge=-1;
  private catchId=-1;
  private reset(){
    this.opened=false;this.age=-1;this.catchAge=-1;this.catchId=-1;
  }
  sample(a:ActorViewState,events:readonly CombatEvent[]=[]):MirrorBeat|undefined{
    const act=a.action;
    if(act?.id!=='ice_mirror'||a.z>0||a.dead||
      a.pose==='hurt'||a.pose==='knockdown'||a.pose==='rise'){
      this.reset();
      return;
    }
    if(act.phase==='startup'){this.reset();return 'draw';}
    if(act.elapsed<this.age-1e-6)this.reset();
    this.age=act.elapsed;
    const own=(e:CombatEvent)=>e.actorId===a.uid;
    if(!this.opened)this.opened=events.some(e=>own(e)&&e.moveId===act.id&&
      e.type==='zone'&&e.kind==='ward'&&e.phase==='mark');
    if(!this.opened)return;
    const taken=events.find(e=>own(e)&&e.id>this.catchId&&e.moveId==='ward'&&e.kind==='ward'&&
      e.type==='action'&&e.phase==='ward-absorb'&&(e.amount??0)>0&&!!e.targetId);
    if(taken){this.catchAge=act.elapsed;this.catchId=taken.id;}
    if(this.catchAge>=0){
      const recoil=act.elapsed-this.catchAge;
      if(recoil<.067)return 'cushion';
      if(recoil<.115)return 'rebound';
    }
    return act.phase==='active'?'plant':'settle';
  }
}
function iceMirrorPose(a:ActionView,beat:MirrorBeat):RigPose{
  if(beat==='draw')return phaseUnit(a)<.51?{sheet:mirrorDraw,index:0,physicalZ:false}:{sheet:mirrorBoard,index:0,physicalZ:false};
  if(beat==='cushion')return {sheet:mirrorCushion,index:1,physicalZ:false};
  return {sheet:mirrorBoard,index:beat==='settle'?2:1,physicalZ:false};
}
// This paid bolt goes out through the collar beneath the crystal of a
// raised staff, not the bare-hand thrust used by the arcane J riposte.
// The painted gold collar covers this existing emit point; keep its
// exact world registration rather than bending the flight to new art.
const lanceLegacySheet=mageSheet('chain'),lanceOriginal=lanceLegacySheet.frames[phasedIndex(lanceLegacySheet,'active',0)];
const lanceMeteor=mageSheet('meteor');
const lanceCast:RigPose={sheet:{...lanceMeteor,frames:lanceMeteor.frames.map((f,i)=>
  i===2?{...f,emit:lanceOriginal.emit}:f)},index:2,physicalZ:false};
const lanceWind=soleSheet('beam',{0:[254,448]});
const lanceGather=soleSheet('meteor',{0:[261,448]});
const lanceDown=soleSheet('field',{1:[259,448],2:[256,448]});
const lanceRelax=soleSheet('charge',{0:[256,448]});
function stormLancePose(a:ActionView):RigPose{
  const t=phaseUnit(a),low=a.variant==='storm-lance-down';
  if(a.phase==='startup')return {sheet:t<.48?lanceWind:lanceGather,index:0,physicalZ:false};
  if(a.phase==='active'){
    // Both branches leave the same painted socket on the same beat. Only
    // after that bolt is airborne does a true plunge drive the hand down.
    return low&&a.elapsed-a.startup>=.036?{sheet:lanceDown,index:1,physicalZ:false}:lanceCast;
  }
  if(low&&t<.68)return {sheet:lanceDown,index:t<.30?1:2,physicalZ:false};
  return {sheet:lanceRelax,index:0,physicalZ:false};
}
// A learned Ember Bead is not the tiny third J from the top of a
// vertical staff. Wind it low; the charged bead leaves the cupped palm.
const emberWind=soleSheet('charge',{0:[256,448],1:[247,448]});
const emberPalm=soleSheet('frost',{0:[246,448],1:[266,448],2:[266,448]});
const emberOld=mageSheet('pillar');
const normalOrbContact:RigPose={sheet:emberOld,index:phasedIndex(emberOld,'active',0),physicalZ:false};
const emberOldEmit=emberOld.frames[normalOrbContact.index].emit;
// Keep the exact old world socket. Ten source pixels to the left on this
// cel land on the actual opaque palm, with the same foot height.
emberPalm.frames[0]={...emberPalm.frames[0],emit:[emberOldEmit[0]-10,emberOldEmit[1]]};
const emberLob:RigPose={sheet:emberPalm,index:0,physicalZ:false};
const emberBank=soleSheet('field',{1:[259,448],2:[256,448]});
function emberBeadPose(a:ActionView,z:number):RigPose{
  const t=phaseUnit(a);
  if(a.phase==='startup')return {sheet:emberWind,index:t<.47?0:1,physicalZ:false};
  // Only the real placed bead may bend the caster down. In the air it
  // is a hand drop, not a knee that appears to be braced on empty space.
  if(a.variant==='ember-trap'){
    if(z>0)return {sheet:emberPalm,index:a.phase==='active'?1:2,physicalZ:false};
    return {sheet:emberBank,index:a.phase==='active'||t<.30?1:2,physicalZ:false};
  }
  if(a.phase==='active'&&t<.48)return emberLob;
  return {sheet:emberPalm,index:a.phase==='active'||t<.45?1:2,physicalZ:false};
}
export function samplePaintedMage(a:ActorViewState,clip:string,stride:number,landing?:FrostStepLanding,sparkLinked=false,mirrorBeat?:MirrorBeat):RigPose{
  if(clip==='mirror-shell'&&a.action?.id==='ice_mirror'&&mirrorBeat)return iceMirrorPose(a.action,mirrorBeat);
  if(clip==='storm-lance'&&a.action?.id==='storm_lance')return stormLancePose(a.action);
  if((clip==='ember-lob'||clip==='ember-bank')&&a.action?.id==='ember_orb')return emberBeadPose(a.action,a.z);
  // This untimed orb can release at .09999999999999999 against .1.
  // Use the same epsilon as its authoritative release test. Otherwise
  // hitstop can hold the *wrong* staff socket for several shown frames.
  const ordinary=a.action;
  if(clip==='pillar'&&ordinary?.id==='mage_orb'&&ordinary.phase==='startup'&&ordinary.elapsed+.000001>=ordinary.startup)
    return normalOrbContact;
  if(a.action?.id==='rime_bolt'&&(clip==='beam'||clip==='rime-fence')&&a.z===0)return rimeBoltPose(a.action);
  if(clip==='cinder-cast'&&a.action)return a.z>0?airborneCinderPose(a.action):cinderPose(a.action);
  if(clip==='chain'&&a.action?.id==='spark_chain'&&a.z===0)return sparkedPose(a.action,sparkLinked);
  if(a.action?.id==='mage_spark'&&a.action.variant==='compact'&&clip==='firebolt')
    return compactSparkPose(a.action.phase,phaseUnit(a.action));
  if(a.action?.id==='mage_riposte'&&a.action.variant==='compact'&&a.action.phase==='active'&&phaseUnit(a.action)<.5)
    return lowPalmContact();
  if(clip==='frost-step'&&a.action)
    return frostStepPose(a,landing);
  const s=mageSheet(clip);
  let i:number;
  if(clip==='guard'&&!a.action&&a.statuses.guardCatch>0)i=phasedIndex(s,'active',0);
  else if(clip==='air')i=Math.min(s.frames.length-1,1);
  else if(clip==='jump')i=a.z>2?Math.min(s.frames.length-1,1):0;
  else if(clip==='charge'){
    // The raised-staff frame means the three-beat release is available, not
    // that a separate cosmetic progress bar happened to finish.
    const held=direct(a.charge??0),ready=s.frames.length-1;
    i=held>=CHARGED_RATIO||!ready?ready:Math.min(ready-1,Math.floor(held*ready/CHARGED_RATIO));
  }
  else if(a.action&&clip!=='hurt'&&clip!=='getup'&&clip!=='down')i=phasedIndex(s,a.action.phase,phaseUnit(a.action));
  else if(clip==='idle')i=Math.floor(a.poseTime*s.fps)%s.frames.length;
  else i=Math.min(s.frames.length-1,Math.floor(poseUnit(clip,a,stride)*s.frames.length));
  return {sheet:s,index:i,physicalZ:clip==='jump'||clip==='air'||clip==='land'};
}
export function mageReleaseSocket(moveId:string,variant?:ActionView['variant']):{x:number;z:number}{
  if(moveId==='cinder_bolt')return localSocket(cinderContact,'emit',MAGE_HEIGHT);
  if(moveId==='spark_chain')return localSocket(sparkStaffContact,'emit',MAGE_HEIGHT);
  if(moveId==='storm_lance')return localSocket(lanceCast,'emit',MAGE_HEIGHT);
  if(moveId==='ember_orb')return localSocket(emberLob,'emit',MAGE_HEIGHT);
  if((moveId==='mage_spark'||moveId==='mage_riposte')&&variant==='compact')return localSocket(lowPalmContact(),'emit',MAGE_HEIGHT);
  const sheet=mageSheet(mageMoveClips[moveId]);
  return localSocket({sheet,index:phasedIndex(sheet,'active',0),physicalZ:false},'emit',MAGE_HEIGHT);
}
