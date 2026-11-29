import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {sampleSword} from '../../src/game/animation/weaponGeometry';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const heavy='sword_heavy',air=1665,edge=1185,press=228,own=[air,edge,press];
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
type Arm='hit'|'whiff'|'j'|'j-first'|'i-first'|'charge'|'held-stop'|'paid-stop'|'post-stop'|'idle'|'herl';
function route(arm:Arm,settings=low){
 const room=arm==='herl'?'chief':'path';
 let c:Campaign;
 if(arm==='herl'){
  const raw=readFileSync(new URL('./fixtures/first-herl-neutral-confirm.raw.json',import.meta.url));
  expect(createHash('sha256').update(raw).digest('hex')).toBe('74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2');
  c=new Campaign(JSON.parse(raw.toString()),null);
 }else{
  c=Campaign.create('swordsman','standard',null);expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
 }
 expect([c.state.classId,c.state.level,c.state.difficulty,c.currentRoom()?.key,c.state.run?.id]).toEqual(['swordsman',arm==='herl'?2:1,'standard',room,'run-1']);
 const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:'standard',seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 if(arm==='herl')game.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),audio=adapter(),
  tap=(k:string)=>{input.setKey(k,true);input.setKey(k,false);};
 const journal:(CombatEvent&{t:number})[]=[],frames=[];
 const approach=['hit','whiff','j','j-first','i-first','charge'].includes(arm);
 try{
  for(let t=0;t<=223;t++){
   if(approach){
    if(t===0){input.setKey('KeyD',true);input.setKey('KeyW',true);}
    if(t===1)input.setKey('KeyW',false);if(t===37)input.setKey('KeyD',false);
   }
   if(arm==='whiff'&&t===44)input.setKey('KeyA',true);if(arm==='whiff'&&t===45)input.setKey('KeyA',false);
   if(t===48&&['hit','whiff','j'].includes(arm))tap(arm==='j'?'KeyJ':'KeyI');
   if(t===48&&['j-first','i-first','charge'].includes(arm))input.setKey('KeyI',true);
   if(t===57&&arm==='j-first'){tap('KeyJ');input.setKey('KeyI',false);}
   if(t===57&&arm==='i-first'){input.setKey('KeyI',false);tap('KeyJ');}
   if(t===80&&arm==='charge')input.setKey('KeyI',false);
   if(t===195&&arm==='held-stop')input.setKey('KeyI',true);if(t===207&&arm==='held-stop')input.setKey('KeyI',false);
   if(t===195&&arm==='paid-stop')tap('KeyI');
   if(arm==='post-stop'){
    if(t===155)input.setKey('KeyD',true);if(t===167)input.setKey('KeyD',false);
    if(t===184)input.setKey('KeyA',true);if(t===185)input.setKey('KeyA',false);
    if(t===188)tap('KeyI');
   }
   if(arm==='herl'){
    if(t===0){input.setKey('KeyD',true);input.setKey('KeyW',true);}
    if(t===9)input.setKey('KeyW',false);if(t===15)input.setKey('KeyW',true);if(t===16)input.setKey('KeyW',false);
    if(t===161){input.setKey('KeyD',false);tap('KeyI');}
   }
   const st=game.player.stamina;game.update(1/60,input.sample());const batch=game.drainEvents(),f=game.snapshot,p=f.player,pose=sampleSword(p,0);
   frames.push({time:f.time,x:p.x,y:p.y,z:p.z,hp:p.hp,st:p.stamina,fee:st-p.stamina,
    act:p.action?.id,frame:pose.index,sheet:pose.sheet.id,foes:f.enemies.map(e=>[e.uid,e.hp,e.poise,e.x,e.y,e.z,e.action?.id])});
   journal.push(...batch.map(e=>({...e,t})));audio.advance(t);audio.sound.consume(batch,settings,p);
  }
  audio.advance(395);expect(audio.sound.activeVoices).toBe(0);expect(audio.panners.every(p=>p.disconnected)).toBe(true);
 }finally{input.dispose();game.dispose();audio.sound.destroy();}
 const of=(phase:string)=>journal.filter(e=>e.actorId==='player'&&e.type==='action'&&e.phase===phase);
 const at=(t:number)=>audio.voices.filter(v=>v.t===t).map(v=>v.freq);
 return {frames,journal,voices:audio.voices,at,start:of('start'),strikes:of('strike').filter(e=>e.moveId===heavy),
  cut:of('interrupted'),hits:journal.filter(e=>e.actorId==='player'&&e.type==='hit'&&e.moveId===heavy),
  wound:journal.filter(e=>e.type==='hit'&&e.targetId==='player'),sound:audio.voices.filter(v=>own.includes(v.freq))};
}

it('同首房短 I 向实物与反向空挥：只真刃响，真47破架才给实体层；J1快刀仍原样',()=>{
 const a=route('hit'),b=route('whiff'),j=route('j');
 expect(j.frames.slice(0,48)).toEqual(a.frames.slice(0,48));
 expect(a.frames.slice(0,44)).toEqual(b.frames.slice(0,44));
 for(const q of [a,b]){
  expect(q.start.map(e=>[e.t,e.moveId])).toEqual([[48,'sword_charge'],[48,heavy]]);
  expect(q.frames[48].fee).toBe(9);expect(q.at(48)).toEqual([]);
  expect(q.strikes).toMatchObject([{actorId:'player',moveId:heavy,kind:'heavy',heavy:true,dir:q===a?1:-1}]);
  expect(q.sound.filter(v=>v.freq===air).map(v=>v.t)).toEqual(q.strikes.map(e=>e.t));
  expect(q.sound[0]).toMatchObject({freq:air,to:548,pan:null,chain:['noise','filter','gain','bus','output']});
  expect(q.sound[0].span).toBeCloseTo(.111,9);
 }
 const e=a.hits[0],r=a.strikes[0],body=a.sound.find(v=>v.freq===edge)!;
 expect(e).toMatchObject({t:59,targetId:'path/mob0',amount:47,data:{impact:'break'}});
 expect(e.t-r.t).toBeGreaterThanOrEqual(0);expect(e.t-r.t).toBeLessThanOrEqual(2);
 expect(a.sound.map(v=>[v.t,v.freq])).toEqual([[r.t,air],[e.t,edge],[e.t,press]]);
 expect(a.sound[0].gain).toBe(e.t===r.t?.079:.129);expect(b.sound[0].gain).toBe(.129);
 expect(b.hits).toEqual([]);expect(b.sound.map(v=>v.freq)).toEqual([air]);
 expect(a.at(e.t)).toEqual([...(r.t===e.t?[air]:[]),447,3650,142,edge,press]);
 const dx=e.x!-a.frames[e.t].x,dy=(e.y!-a.frames[e.t].y)*1.6;
 expect(body).toMatchObject({t:e.t,to:461,pan:Math.max(-.82,Math.min(.82,dx/190)),chain:['noise','filter','gain','panner','bus','output']});
 expect(body.gain).toBeCloseTo(.171*Math.max(.42,1/(1+Math.max(0,Math.hypot(dx,dy)-38)/220)),9);
 expect(j.at(51)).toEqual([2940,447,1805,187]);expect(j.sound).toEqual([]);
});

it('重击仍是下松和先按J两条路，架势快拔和真剑潮没有抢短I声',()=>{
 const drawn=route('j-first'),dropped=route('i-first'),charged=route('charge');
 expect(dropped.frames.slice(0,57)).toEqual(drawn.frames.slice(0,57));
 expect(drawn.start.map(e=>[e.t,e.moveId])).toEqual([[48,'sword_charge'],[57,'stance_draw']]);
 expect(drawn.frames[57].fee).toBe(8);expect(drawn.at(57)).toEqual([930]);expect(drawn.sound).toEqual([]);
 expect(dropped.start.map(e=>[e.t,e.moveId])).toEqual([[48,'sword_charge'],[57,heavy]]);
 expect(dropped.frames[57].fee).toBe(9);expect(dropped.at(57)).toEqual([]);
 expect(dropped.hits).toMatchObject([{targetId:'path/mob0',amount:50}]);
 expect(dropped.sound.map(v=>v.freq)).toEqual([air,edge,press]);
 expect(charged.journal.find(e=>e.type==='projectile'&&e.phase==='release'&&e.moveId==='sword_crescent')).toBeDefined();
 expect(charged.sound).toEqual([]);
});

it('架势和已付费前摇真被砍停都无新空挥；真空刃已放再被砍仅保旧伤声，无假接触',()=>{
 const held=route('held-stop'),paid=route('paid-stop'),late=route('post-stop'),idle=route('idle');
 for(const [r,move,cost] of [[held,'sword_charge',0],[paid,heavy,9]] as const){
  expect(r.cut).toMatchObject([{t:202,moveId:move}]);expect(r.frames[195].fee).toBe(cost);
  expect(r.wound).toMatchObject([{t:202,moveId:'ashbone-0',amount:14}]);
  expect(r.strikes).toEqual([]);expect(r.hits).toEqual([]);expect(r.sound).toEqual([]);
  expect(r.at(202)).toEqual(idle.at(202));
 }
 expect(late.cut).toMatchObject([{t:202,moveId:heavy}]);expect(late.wound).toMatchObject([{t:202,moveId:'ashbone-0',amount:14}]);
 expect(late.strikes).toMatchObject([{dir:-1,moveId:heavy}]);expect(late.strikes[0].t).toBeLessThan(202);
 expect(late.hits).toEqual([]);expect(late.sound.map(v=>[v.t,v.freq])).toEqual([[late.strikes[0].t,air]]);
 expect(late.at(202)).toContain(156);
});

it('真首王未破甲的短I仍按真实接触出声、保原材质；友效、静音都不改变动作收据',()=>{
 const r=route('herl'),a=route('hit'),b=route('hit',{...low,effects:true,reducedFlash:false,reducedShake:false}),c=route('hit',{...low,muted:true});
 const h=r.hits[0];expect(h).toMatchObject({targetId:'chief/chief',data:{impact:'heavy',targetVisual:'rootwarden'}});
 expect(h.amount).toBeGreaterThan(45);expect(r.at(h.t)).toContain(980);expect(r.at(h.t)).toContain(223);
 expect(r.sound.filter(v=>v.freq!==air).map(v=>[v.t,v.freq])).toEqual([[h.t,edge],[h.t,press]]);
 expect(b.journal).toEqual(a.journal);expect(b.voices).toEqual(a.voices);
 expect(c.journal).toEqual(a.journal);expect(c.voices).toEqual([]);
});
