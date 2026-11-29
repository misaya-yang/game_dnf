import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/earned-native-sword-final-chief.raw.json',import.meta.url));
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const rite='ringless-rite',king='chief/chief',edge=4325,stone=680;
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
type Arm='stand'|'side'|'across'|'return';
function route(arm:Arm,settings=low){
 // Native Q6 first visit from actually earned Q5, through namegate/court/axis.
 // Nothing in this checkpoint or in simulation is patched to force a pulse.
 expect(createHash('sha256').update(raw).digest('hex')).toBe('5d9720982fcf1ccae195b4bfcbcaa9357cd14fbd783ce2abc298483789ac44da');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.route,c.currentRoom()?.key,c.state.quests.q6,c.spawns()[0]?.definition.id])
  .toEqual(['swordsman','standard','dungeon','chief','active','ringless']);
 const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width!,
  difficulty:'standard',seed:c.state.runCounter+17,spawn:{x:176,y:445}});game.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),a=adapter();
 const journal:(CombatEvent&{t:number})[]=[],frames=[];
 const distance=arm==='return'?0:140;
 let held=new Set<string>(),first=-1;
 try{
  for(let t=0;t<=548;t++){
   const p=game.player,b=game.enemies[0],want=new Set<string>(),dx=b.x-distance-p.x;
   if(first<0&&Math.abs(dx)>5)want.add(dx>0?'KeyD':'KeyA');
   if(arm!=='stand'&&first>=0&&t>=first+3&&t<first+43){want.add('KeyS');if(arm==='across')want.add('KeyD');}
   for(const k of held)if(!want.has(k))input.setKey(k,false);
   for(const k of want)if(!held.has(k))input.setKey(k,true);
   held=want;game.update(1/60,input.sample());
   const batch=game.drainEvents(),f=game.snapshot;
   if(first<0&&batch.some(e=>e.moveId===rite&&e.phase==='windup'))first=t;
   journal.push(...batch.map(e=>({...e,t})));
   frames.push({time:f.time,x:p.x,y:p.y,z:p.z,hp:p.hp,bossX:b.x,bossY:b.y,hpBoss:b.hp,
    stagger:b.stagger,bossAct:b.action?.id,echoes:f.zones.filter(z=>z.owner===king&&z.kind==='ritual-circle').map(z=>[z.id,z.x,z.y,z.delay,z.life])});
   a.advance(t);a.sound.consume(batch,settings,p);
  }
  a.advance(680);expect(a.sound.activeVoices).toBe(0);expect(a.panners.every(p=>p.disconnected)).toBe(true);
 }finally{input.dispose();game.dispose();a.sound.destroy();}
 const of=(type:string,phase?:string)=>journal.filter(e=>e.actorId===king&&e.moveId===rite&&e.type===type&&e.phase===phase);
 const at=(t:number)=>a.voices.filter(v=>v.t===t).map(v=>v.freq);
 return {journal,frames,voices:a.voices,at,wind:of('action','windup')[0],prep:of('action','strike')[0],
  marks:of('zone','mark'),pulses:of('zone','pulse'),hits:of('hit'),
  echoed:journal.filter(e=>e.actorId===king&&e.type==='message'&&e.text==='倒影反噬 · 反击'),
  sounds:a.voices.filter(v=>v.freq===edge||v.freq===stone)};
}

it('真终王同三旧脚印：提示和挥空不抢音，只有三处实际落地各响一次，跨过脚印左右真翻转',()=>{
 const side=route('side'),cross=route('across'),stand=route('stand');
 for(const r of [side,cross,stand]){
  expect(r.wind).toEqual(side.wind);expect(r.prep).toEqual(side.prep);expect(r.marks).toEqual(side.marks);
  expect(r.wind).toMatchObject({t:322});expect(r.prep).toMatchObject({t:397,kind:'ritual'});
  expect(r.at(322)).toEqual([]);expect(r.at(397)).toEqual([]);
  const places=r.pulses.map(e=>[e.time,e.x,e.y]);
  expect(places).toEqual(side.pulses.map(e=>[e.time,e.x,e.y]));
  expect(r.marks.map(e=>[e.x,e.y])).toEqual(r.pulses.map(e=>[e.x,e.y]));
  expect(r.sounds.map(v=>[v.t,v.freq])).toEqual(r.pulses.flatMap(e=>[[e.t,edge],[e.t,stone]]));
 }
 for(const r of [side,cross]){
  expect(r.hits).toEqual([]);expect(r.pulses.map(e=>e.t)).toEqual([408,458,509]);
  expect(r.sounds.every(v=>v.chain.join('/')==='noise/filter/gain/panner/bus/output')).toBe(true);
  for(const [i,e] of r.pulses.entries()){
   const p=r.frames[e.t],v=r.sounds[2*i],trail=r.sounds[2*i+1],dx=e.x!-p.x,dy=(e.y!-p.y)*1.6;
   expect(v.pan).toBeCloseTo(dx/190,9);expect(trail.pan).toBeCloseTo(v.pan!*.78,9);
   expect(v.pan!*(r===side?1:-1)).toBeGreaterThan(.04);
   expect(trail.span).toBeCloseTo(.137,9);expect(v.span).toBeCloseTo(.082,9);
   const level=Math.max(.42,1/(1+Math.max(0,Math.hypot(dx,dy)-38)/220));
   expect(v.gain).toBeCloseTo(.163*level,9);expect(trail.gain).toBeCloseTo(.082*level,9);
  }
 }
 expect(stand.hits.map(e=>e.amount)).toEqual([51,51,51]);
 for(const e of stand.hits){
  expect(stand.at(e.t)).toEqual([edge,stone,984,1623,1100,114]);
  expect(stand.voices.find(v=>v.t===e.t&&v.freq===1100)?.gain).toBe(.32);
  expect(stand.sounds.find(v=>v.t===e.t&&v.freq===edge)?.gain).toBeLessThan(side.sounds[0].gain);
 }
});

it('贴身引旧脚步反噬，真两圈后取消第三：只排实在的两次，不把反噬提示当落刀',()=>{
 const a=route('return');
 expect(a.hits).toEqual([]);
 expect(a.pulses.map(e=>e.t)).toEqual([408,458]);expect(a.marks).toHaveLength(3);
 expect(a.echoed.map(e=>e.t)).toEqual([458]);expect(a.frames[458].stagger).toBe(1.7);expect(a.frames[458].bossAct).not.toBe(rite);
 for(const e of a.pulses){const p=a.frames[e.t];expect(Math.hypot((e.x!-p.bossX)/90,(e.y!-p.bossY)/49)).toBeLessThan(1);}
 expect(a.sounds.map(v=>[v.t,v.freq])).toEqual([[408,edge],[408,stone],[458,edge],[458,stone]]);
 expect(a.journal.some(e=>e.t===509&&e.moveId===rite&&e.phase==='pulse')).toBe(false);
 const full=route('return',{...low,effects:true,reducedFlash:false,reducedShake:false}),muted=route('return',{...low,muted:true});
 expect(full.journal).toEqual(a.journal);expect(full.voices).toEqual(a.voices);
 expect(muted.journal).toEqual(a.journal);expect(muted.voices).toEqual([]);
});

it('只读真圈脉冲：同拍重放不叠，伪造提前预告或异主圈不会变成这把刃',()=>{
 const a=route('side'),e=a.pulses[0],p=a.frames[e.t],s=adapter();
 try{
  for(const [i,r] of [a.wind,a.prep,a.marks[0],{...e,kind:'ritual-safe'},{...e,actorId:'player'},{...e,x:NaN}].entries()){
   const t=40+i*45;s.advance(t);s.sound.consume([{...r,time:t/60}],low,p);
  }
  expect(s.voices.filter(v=>v.freq===edge||v.freq===stone)).toEqual([]);
  s.advance(400);s.sound.consume([{...e,time:400/60},{...e,time:400/60}],low,p);
  expect(s.voices.filter(v=>v.freq===edge||v.freq===stone).map(v=>v.freq)).toEqual([edge,stone]);
 }finally{s.sound.destroy();}
});
