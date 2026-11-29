import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const marks={
 chief:['first-mage-bell-chief-audio','f360ca59a2814e47d47428bb0dac08b4858f1e268f99b03233abe4944aaea893'],
 market:['first-mage-greyharbor-mirror-choice','e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591'],
} as const;
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const crack=3805,shell=1045;
type Atom={v:number;at:number};
class Param{
 value=0;start?:Atom;end?:Atom;peak=0;
 setValueAtTime(v:number,at:number){this.start={v,at};this.peak=Math.max(this.peak,v);}
 exponentialRampToValueAtTime(v:number,at:number){this.end={v,at};this.peak=Math.max(this.peak,v);}
 setTargetAtTime(v:number){this.value=v;}
}
type NodeKind='noise'|'tone'|'bandpass'|'gain'|'panner'|'master'|'output';
class ProbeNode{
 gain=new Param();frequency=new Param();pan=new Param();Q={value:0};
 next?:ProbeNode;onended?:()=>void;end=Infinity;type='';disconnected=false;
 constructor(readonly kind:NodeKind,private record:(s:ProbeNode,at:number)=>void){}
 connect(n:ProbeNode){this.next=n;return n;}
 disconnect(){this.next=undefined;this.disconnected=true;}
 start(at:number){this.record(this,at);}
 stop(at=0){this.end=at;}
}
type Voice={t:number;at:number;freq:number;to:number;duration:number;gain:number;pan:number|null;path:NodeKind[]};
function render(canPan=true){
 const voices:Voice[]=[],sources:ProbeNode[]=[],panners:ProbeNode[]=[];
 let t=0,gains=0;
 const node=(kind:NodeKind)=>new ProbeNode(kind,(s,at)=>{
  sources.push(s);
  const path:ProbeNode[]=[];
  for(let n:ProbeNode|undefined=s;n;n=n.next)path.push(n);
  const f=path.find(n=>n.frequency.start)?.frequency;
  voices.push({t,at,freq:f!.start!.v,to:f!.end!.v,duration:f!.end!.at-at,
   gain:path.find(n=>n.kind==='gain')!.gain.peak,pan:path.find(n=>n.kind==='panner')?.pan.start?.v??null,path:path.map(n=>n.kind)});
 });
 const destination=node('output');
 const context={state:'running',sampleRate:48000,get currentTime(){return t/60;},destination,
  createGain:()=>node(gains++===0?'master':'gain'),createBuffer:(_c:number,n:number)=>({getChannelData:()=>new Float32Array(n)}),
  createBufferSource:()=>node('noise'),createOscillator:()=>node('tone'),createBiquadFilter:()=>node('bandpass'),
  ...(canPan?{createStereoPanner:()=>{const n=node('panner');panners.push(n);return n;}}:{})};
 return {voices,panners,sound:new Soundscape({sound:{context,destination}} as never),
  time(n:number){t=n;for(const s of sources)if(!s.disconnected&&s.end<=t/60)s.onended?.();}};
}
type Arm='catch'|'bare'|'late'|'offlane'|'parry'|'body';
function run(arm:Arm,settings=low,canPan=true){
 const room=arm==='body'?'market':'chief',sig=marks[room],
  raw=readFileSync(new URL(`./fixtures/${sig[0]}.raw.json`,import.meta.url),'utf8');
 expect(createHash('sha256').update(raw).digest('hex')).toBe(sig[1]);
 const c=new Campaign(JSON.parse(raw),null);
 const sp=c.currentBook().points;
 expect(c.learn('ice_mirror',4)).toBe(true);
 expect([c.state.classId,c.state.difficulty,c.currentBook().equipped[4],c.currentBook().points]).toEqual(['mage','standard','ice_mirror',sp-1]);
 if(room==='market'){
  const at=c.currentTown().peoplePositions.scribe;c.setTownPosition(at.x,at.y);
  expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower','standard')).toBe(true);
 }
 expect([c.state.run?.dungeon,c.state.run?.room,c.state.clears.belltower||0]).toEqual(['belltower',room,0]);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:'standard',seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 if(room==='chief')s.restore(c.checkpoint()!);
 const i=new InputController(new EventTarget() as Window),a=render(canPan);
 const frames=[],events:(CombatEvent&{t:number})[]=[],tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
 const state=()=>{
  const f=s.snapshot,p=f.player;
  return {x:p.x,y:p.y,z:p.z,hp:p.hp,mana:p.mana,ward:p.statuses.ward||0,riposte:p.statuses.riposte||0,
   bolts:f.projectiles.filter(q=>q.kind==='enemy-bolt').map(q=>({...q}))};
 };
 try{
  i.setKey('KeyD',true);if(room==='market')i.setKey('KeyS',true);
  for(let t=0;t<174;t++){
   if(t===(room==='market'?13:17))i.setKey('KeyD',false);
   if(room==='market'&&t===18)i.setKey('KeyS',false);
   if(arm==='offlane'&&t===120)i.setKey('KeyS',true);if(arm==='offlane'&&t===150)i.setKey('KeyS',false);
   if((arm==='catch'||arm==='offlane')&&t===140||arm==='late'&&t===160||arm==='body'&&t===105)tap('KeyC');
   if(arm==='parry'&&t===151)tap('KeyL');
   const pre=state();s.update(1/60,i.sample());const post=state(),batch=s.drainEvents();
   frames.push({pre,post});events.push(...batch.map(e=>({...e,t})));
   a.time(t);a.sound.consume(batch,settings,s.snapshot.player);
  }
  a.time(294);
  expect(a.sound.activeVoices).toBe(0);expect(a.panners.every(p=>p.disconnected)).toBe(true);
  const at=(t:number)=>a.voices.filter(v=>v.t===t);
  return {events,frames,voices:a.voices,at,cracks:a.voices.filter(v=>v.freq===crack),
   catches:events.filter(e=>e.type==='action'&&e.phase==='ward-absorb'),
   hits:events.filter(e=>e.type==='hit'&&e.targetId==='player'),releases:events.filter(e=>e.moveId==='bellsaint-1'&&e.type==='projectile'),
   counters:events.filter(e=>e.type==='parry')};
 }finally{a.sound.destroy();i.dispose();s.dispose();}
}

it('首访钟室的同一飞箭确实由已付费霜镜吃掉；只在真接点一声，双侧箭照旧掠过',()=>{
 const a=run('catch'),bare=run('bare'),receipt=a.catches[0],tick=154;
 const hot=a.frames[tick],arrow=hot.pre.bolts.find(q=>q.id===5)!;
 expect(a.frames.slice(0,140)).toEqual(bare.frames.slice(0,140));
 expect(a.releases).toEqual(bare.releases);expect(a.releases.map(e=>[e.t,e.actorId,e.kind])).toEqual(Array(3).fill([89,'chief/chief','enemy-bolt']));
 expect(a.frames[140].pre.mana-a.frames[140].post.mana).toBe(16);
 expect(a.catches).toHaveLength(1);
 expect(receipt).toMatchObject({t:tick,actorId:'player',targetId:'chief/chief',moveId:'ward',kind:'ward',element:'frost',
  amount:23.76,x:hot.post.x,y:hot.post.y,z:0,data:{sourceMove:'bellsaint-1',enemyBolt:5}});
 expect(hot.pre.bolts.map(q=>q.id)).toEqual([4,5,6]);expect(hot.post.bolts.map(q=>q.id)).toEqual([4,6]);
 expect(arrow).toMatchObject({id:5,owner:'chief/chief',kind:'enemy-bolt',team:'enemy'});
 const injury=bare.hits[0];
 expect(injury).toMatchObject({t:tick,actorId:'chief/chief',moveId:'bellsaint-1',amount:24});
 expect([receipt.data?.contactX,receipt.data?.contactY,receipt.data?.contactZ]).toEqual([injury.x,injury.y,injury.z]);
 expect(receipt.data?.contactZ).toBeCloseTo(67.991883,5);
 expect(injury.x!-arrow.x).toBeLessThan(0);expect(injury.x!-arrow.x).toBeGreaterThan(arrow.vx/60);
 expect(hot.post.ward).toBeCloseTo(hot.pre.ward-23.76,8);expect(hot.pre.hp).toBe(hot.post.hp);
 expect(hot.post.riposte).toBe(0);expect(a.hits).toEqual([]);expect(a.counters).toEqual([]);
 const pan=(injury.x!-hot.post.x)/190;
 expect(a.cracks.map(v=>v.t)).toEqual([tick]);expect(a.at(tick).map(v=>v.freq)).toEqual([crack,shell]);
 const [snare,resonance]=a.at(tick);
 expect(snare).toMatchObject({at:tick/60,to:1140,gain:.142,pan,path:['noise','bandpass','gain','panner','master','output']});
 expect(resonance).toMatchObject({at:tick/60,to:335,gain:.078,pan:pan*.55});
 expect(snare.duration).toBeCloseTo(.064,9);expect(resonance.duration).toBeCloseTo(.119,9);
 expect(a.at(89)).toEqual(bare.at(89));
 expect(bare.cracks).toEqual([]);expect(bare.at(tick).map(v=>v.freq)).toEqual([447,1100,114]);
});

it('晚按、偏线、真正的折镜招架、墓市体冲和静音不发护壳箭裂；友效及单声道不影响实际声源',()=>{
 const a=run('catch'),late=run('late'),off=run('offlane'),parry=run('parry'),body=run('body');
 for(const r of [late,off,parry]){
  expect(r.releases).toEqual(a.releases);expect(r.catches).toEqual([]);expect(r.cracks).toEqual([]);
 }
 expect(late.hits.map(e=>[e.t,e.amount])).toEqual([[154,24]]);
 expect(off.frames[140].pre.mana-off.frames[140].post.mana).toBe(16);expect(off.hits).toEqual([]);
 expect(parry.counters.map(e=>[e.t,e.moveId])).toEqual([[154,'bellsaint-1']]);
 expect(parry.at(154).map(v=>v.freq)).toEqual([995,1550,4900]);expect(parry.hits).toEqual([]);
 expect(body.catches.map(e=>[e.t,e.data])).toEqual([[112,{sourceMove:'bellpilgrim-1'}]]);
 expect(body.cracks).toEqual([]);expect(body.at(112).map(v=>v.freq)).toEqual([1650,510]);
 const full=run('catch',{...low,effects:true,reducedFlash:false,reducedShake:false}),muted=run('catch',{...low,muted:true}),
  mono=run('catch',low,false);
 expect(full.events).toEqual(a.events);expect(full.voices).toEqual(a.voices);
 expect(muted.events).toEqual(a.events);expect(muted.voices).toEqual([]);
 expect(mono.cracks[0]).toMatchObject({t:154,pan:null,path:['noise','bandpass','gain','master','output']});
 expect(mono.cracks[0].gain).toBe(a.cracks[0].gain);
});

it('同一真收据的重放与不完整来源数据不会重复或误响箭裂',()=>{
 const {catches:[actual]}=run('catch'),a=render();
 try{
  const p={x:actual.x!,y:actual.y!};a.time(154);a.sound.consume([actual,actual],low,p);
  expect(a.voices.map(v=>v.freq)).toEqual([crack,shell]);
  for(const [n,e] of [
   {...actual,amount:0},{...actual,targetId:'player'},{...actual,phase:'strike'},
   {...actual,data:{...actual.data,enemyBolt:0}},{...actual,data:{...actual.data,contactZ:NaN}},
  ].entries()){
   const t=180+n*10;a.time(t);a.sound.consume([{...e,time:t/60,id:actual.id+n+1}],low,p);
  }
  expect(a.voices.filter(v=>v.freq===crack).map(v=>v.t)).toEqual([154]);
 }finally{a.sound.destroy();}
});

if(process.env.ASHEN_WARD_ARROW_AUDIO_DUMP)it('export normalized A/B playback receipts',()=>{
 const fname=process.env.ASHEN_WARD_ARROW_AUDIO_DUMP!;
 writeFileSync(fname,JSON.stringify(Object.fromEntries((['catch','bare','late','offlane','parry','body']as const).map(k=>{
  const a=run(k);return [k,{events:a.events,frames:a.frames,voices:a.voices}];
 })))+'\n');
});
