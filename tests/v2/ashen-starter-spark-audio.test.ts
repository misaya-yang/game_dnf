import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url));
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const spark='spark_chain',dry=940,arcNoise=5200,arcTone=640;
class Param{
 value=0;begin=NaN;end=NaN;until=NaN;peak=0;
 setValueAtTime(v:number){this.begin=v;this.peak=Math.max(this.peak,v);}
 exponentialRampToValueAtTime(v:number,at:number){this.end=v;this.until=at;this.peak=Math.max(this.peak,v);}
 setTargetAtTime(v:number){this.value=v;}
}
type Kind='noise'|'note'|'filter'|'gain'|'panner'|'bus'|'output';
class Probe{
 gain=new Param();frequency=new Param();pan=new Param();Q={value:0};
 next?:Probe;onended?:()=>void;stopAt=Infinity;disconnected=false;
 constructor(readonly kind:Kind,private readonly record:(p:Probe,at:number)=>void){}
 connect(n:Probe){this.next=n;return n;}
 disconnect(){this.next=undefined;this.disconnected=true;}
 start(at:number){this.record(this,at);}
 stop(at=0){this.stopAt=at;}
}
function adapter(){
 let t=0,gains=0;
 const voices:{t:number;freq:number;to:number;span:number;gain:number;pan:number|null;chain:Kind[]}[]=[],sources:Probe[]=[],panners:Probe[]=[];
 const node=(kind:Kind)=>new Probe(kind,(source,at)=>{
  sources.push(source);
  const chain:Probe[]=[];for(let n:Probe|undefined=source;n;n=n.next)chain.push(n);
  const f=chain.find(n=>n.kind==='filter'||n.kind==='note')!.frequency;
  voices.push({t,freq:f.begin,to:f.end,span:f.until-at,gain:chain.find(n=>n.kind==='gain')!.gain.peak,
   pan:chain.find(n=>n.kind==='panner')?.pan.begin??null,chain:chain.map(n=>n.kind)});
 });
 const destination=node('output');
 const context={state:'running',sampleRate:48000,get currentTime(){return t/60;},destination,
  createGain:()=>node(gains++===0?'bus':'gain'),createBuffer:(_ch:number,n:number)=>({getChannelData:()=>new Float32Array(n)}),
  createBufferSource:()=>node('noise'),createBiquadFilter:()=>node('filter'),createOscillator:()=>node('note'),
  createStereoPanner:()=>{const a=node('panner');panners.push(a);return a;}};
 return {voices,panners,sound:new Soundscape({sound:{context,destination}} as never),
  advance(n:number){t=n;for(const a of sources)if(!a.disconnected&&a.stopAt<=t/60)a.onended?.();}};
}
type Arm='hit'|'miss'|'deny'|'cooldown'|'air'|'frost'|'idle';
function route(arm:Arm,settings=low){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
 const c=new Campaign(JSON.parse(raw.toString()),null),room=c.currentRoom()!;
 expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.id,room.key,c.currentBook().equipped[2]])
  .toEqual(['mage',1,'standard','run-1','path',spark]);
 const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,difficulty:'standard',
  seed:c.state.runCounter+17,spawn:{x:176,y:445}});game.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),a=adapter(),
  tap=(...keys:string[])=>{for(const v of keys)k.setKey(v,true);for(const v of keys.reverse())k.setKey(v,false);};
 const journal:(CombatEvent&{t:number})[]=[],frames=[];
 try{
  for(let t=0;t<=215;t++){
   if(t===0&&arm==='air')tap('Space');
   if(t===0&&arm==='frost')k.setKey('KeyD',true);if(t===94&&arm==='frost')k.setKey('KeyD',false);
   if(t===111&&arm==='frost')tap('KeyS','KeyE');
   const cast=arm==='deny'?196:arm==='air'?12:arm==='frost'?146:0;
   if(arm!=='idle'&&t===cast)tap(...(arm==='miss'?['KeyA','KeyR']:['KeyR']));
   if(arm==='cooldown'&&t===47)tap('KeyR');
   const before=game.player.mana;game.update(1/60,k.sample());const f=game.snapshot,p=f.player,events=game.drainEvents();
   frames.push({time:f.time,x:p.x,y:p.y,z:p.z,face:p.dir,mp:p.mana,paid:before-p.mana,hp:p.hp,
    cd:p.cooldowns[spark]??0,foes:f.enemies.map(e=>[e.uid,e.hp,e.x,e.y,e.z,e.action?.id])});
   journal.push(...events.map(e=>({...e,t})));a.advance(t);a.sound.consume(events,settings,p);
  }
  a.advance(350);expect(a.sound.activeVoices).toBe(0);expect(a.panners.every(p=>p.disconnected)).toBe(true);
 }finally{k.dispose();game.dispose();a.sound.destroy();}
 const of=(type:string,phase?:string)=>journal.filter(e=>e.type===type&&e.phase===phase&&e.actorId==='player'&&e.moveId===spark);
 const at=(t:number)=>a.voices.filter(v=>v.t===t).map(v=>v.freq);
 return {journal,frames,voices:a.voices,at,start:of('action','start'),cast:of('action','strike'),cut:of('action','interrupted'),
  ticks:of('zone','pulse'),arcs:of('projectile','arc'),hits:of('hit'),
  grip:a.voices.filter(v=>v.freq===dry),electric:a.voices.filter(v=>v.freq===arcNoise||v.freq===arcTone)};
}

it('同真首访：对着柴刀直 R 一跳，背朝空路 R 真付费，只闻拨杖，不会冒充跳雷',()=>{
 const hit=route('hit'),miss=route('miss');
 for(const [r,dir,ticks] of [[hit,1,[9,19,27]],[miss,-1,[9,17,25]]] as const){
  expect(r.start.map(e=>e.t)).toEqual([0]);expect(r.frames[0].paid).toBe(12);
  expect(r.cast).toMatchObject([{t:9,actorId:'player',kind:'chain',dir}]);
  expect(r.ticks.map(e=>e.t)).toEqual(ticks);
  for(const t of ticks.slice(1))expect(r.at(t)).toEqual([]);
 }
 expect(hit.arcs).toMatchObject([{t:9,targetId:'path/mob0',kind:'chain',phase:'arc'}]);
 expect(hit.hits).toMatchObject([{t:9,targetId:'path/mob0',amount:27}]);
 expect(hit.at(9)).toEqual([arcNoise,arcTone,447,1730,156,910]);expect(hit.grip).toEqual([]);
 expect(hit.electric.map(v=>[v.t,v.freq])).toEqual([[9,arcNoise],[9,arcTone]]);
 expect(miss.arcs).toEqual([]);expect(miss.hits).toEqual([]);expect(miss.electric).toEqual([]);
 expect(miss.at(9)).toEqual([dry]);
 expect(miss.grip[0]).toMatchObject({t:9,to:355,gain:.067,pan:null,chain:['noise','filter','gain','bus','output']});
 expect(miss.grip[0].span).toBeCloseTo(.057,9);
});

it('实际腾空和霜首跳仍真响；无实续跳即静，不劫持真实同拍受击',()=>{
 for(const arm of ['air','frost'] as const){
  const a=route(arm);
  expect(a.grip).toEqual([]);expect(a.arcs.length).toBeGreaterThan(0);
  expect(a.electric.map(v=>[v.t,v.freq])).toEqual(a.arcs.flatMap(e=>[[e.t,arcNoise],[e.t,arcTone]]));
  const live=new Set(a.arcs.map(e=>e.t));
  for(const {t} of a.ticks)expect(a.at(t).filter(v=>v===arcNoise||v===arcTone)).toEqual(live.has(t)?[arcNoise,arcTone]:[]);
  expect(a.arcs[0].t).toBe(a.cast[0].t);
  if(arm==='air')expect(a.frames[a.cast[0].t].z).toBeGreaterThan(50);
  else expect(a.arcs[0]).toMatchObject({targetId:'path/mob1',data:{primed:true}});
 }
 const denied=route('deny'),idle=route('idle');
 expect(denied.start.map(e=>e.t)).toEqual([196]);expect(denied.frames[196].paid).toBe(12);
 expect(denied.cut.map(e=>e.t)).toEqual([197]);expect(denied.cast).toEqual([]);
 expect(denied.ticks).toEqual([]);expect(denied.electric).toEqual([]);expect(denied.grip).toEqual([]);
 expect(denied.journal.find(e=>e.t===197&&e.type==='hit'&&e.targetId==='player')).toMatchObject({moveId:'ashbone-0',amount:14});
 expect(denied.at(197)).toEqual(idle.at(197));
});

it('冷却里的第二次按键不生假施法；友效和静音不改真收据',()=>{
 const a=route('hit'),spam=route('cooldown');
 expect(spam.frames[47].cd).toBeGreaterThan(2);expect(spam.frames[47].paid).toBe(a.frames[47].paid);expect(spam.frames[47].paid).toBeLessThanOrEqual(0);
 expect(spam.frames).toEqual(a.frames);expect(spam.journal).toEqual(a.journal);expect(spam.voices).toEqual(a.voices);
 const full=route('hit',{...low,effects:true,reducedFlash:false,reducedShake:false}),muted=route('hit',{...low,muted:true});
 expect(full.journal).toEqual(a.journal);expect(full.voices).toEqual(a.voices);
 expect(muted.journal).toEqual(a.journal);expect(muted.voices).toEqual([]);
});

it('视觉/预约事件不算实弧，真 arc 的目标和空间坐标必须有效',()=>{
 const a=route('hit'),cast=a.cast[0],arc=a.arcs[0],s=adapter();
 try{
  for(const [i,e] of [{...arc,targetId:'player'},{...arc,targetId:undefined},{...arc,data:{targetZ:NaN}},a.ticks[0]].entries()){
   const t=60+i*60;s.advance(t);
   s.sound.consume([{...e,time:t/60},{...cast,time:t/60}],low,a.frames[9]);
  }
  expect(s.voices.map(v=>v.freq)).toEqual([dry,dry,dry,dry]);
  s.advance(400);s.sound.consume([{...arc,time:400/60},{...cast,time:400/60}],low,a.frames[9]);
  expect(s.voices.filter(v=>v.t===400).map(v=>v.freq)).toEqual([arcNoise,arcTone]);
 }finally{s.sound.destroy();}
});
