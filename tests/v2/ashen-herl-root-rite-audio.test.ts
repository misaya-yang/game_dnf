import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const rite='rootwarden-rite',king='chief/chief',root=875,tear=2865,dirt=510;
const signatures={
 sword:['first-rootcourt-chief-thorn','74ac707e61b10e19edba1ea1c679110302ae379b0254ff054079e2b0bfe905b2'],
 mage:['first-mage-herl-hound-earned','8862f0020d83c1f962b3123ca6cc09bb9a5745810a6337a16a1f297e437e724f'],
} as const;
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
type Arm='out'|'in'|'cut'|'late'|'mage';
type Key=[number,string,boolean];
const prep:Key[]=[
 [0,'KeyD',true],[135,'KeyJ',true],[160,'KeyD',false],[171,'KeyJ',false],[279,'KeyA',true],[290,'KeyA',false],
 ...[347,351,355,359,363].flatMap((i):Key[]=>[[i,'KeyA',true],[i+1,'KeyA',false]]),
 [365,'KeyD',true],[365,'KeyS',true],[401,'KeyS',false],
 [403,'KeyD',false],[403,'KeyJ',true],[403,'KeyA',true],[404,'KeyA',false],[419,'KeyJ',false],
];
function route(arm:Arm,settings=low){
 const key=arm==='mage'?'mage':'sword',[file,expected]=signatures[key];
 const raw=readFileSync(new URL(`./fixtures/${file}.raw.json`,import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(expected);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.run?.dungeon,c.currentRoom()?.key,c.spawns()[0]?.definition.id])
  .toEqual([arm==='mage'?'mage':'swordsman','standard','rootcourt','chief','rootwarden']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17});s.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),a=adapter(),frames=[],journal:(CombatEvent&{t:number})[]=[];
 const keys=arm==='mage'?[]:prep.slice(),end=arm==='cut'?637:arm==='late'?638:null;
 if(end!==null)keys.push([end,'KeyJ',true],[end+1,'KeyJ',false]);
 let wind=-1,ground:{x:number;y:number}|undefined,held=new Set<string>();
 const walk=(wanted:Set<string>)=>{
  for(const v of held)if(!wanted.has(v))k.setKey(v,false);
  for(const v of wanted)if(!held.has(v))k.setKey(v,true);
  held=wanted;
 };
 try{
  for(let t=0;t<665;t++){
   const p=s.player,b=s.enemies[0];
   for(const [at,key,on] of keys)if(t===at)k.setKey(key,on);
   if(arm==='mage'){
    const dx=b.x-210-p.x,want=new Set<string>();
    if(wind<0&&Math.abs(dx)>4)want.add(dx>0?'KeyD':'KeyA');
    if(wind>=0&&t>=wind+3&&t<wind+43)want.add('KeyS');
    walk(want);
   }else if(arm==='in'&&t>=575&&ground){
    const dx=ground.x+52-p.x,dy=ground.y-p.y,want=new Set<string>();
    if(Math.abs(dx)>3.5)want.add(dx>0?'KeyD':'KeyA');
    if(Math.abs(dy)>3.5)want.add(dy>0?'KeyS':'KeyW');
    walk(want);
   }
   s.update(1/60,k.sample());const batch=s.drainEvents(),f=s.snapshot;
   for(const e of batch){
    if(e.moveId===rite&&e.phase==='windup'&&wind<0)wind=t;
    if(e.moveId===rite&&e.kind==='ritual-circle'&&e.phase==='mark')ground={x:e.x!,y:e.y!};
   }
   frames.push({time:f.time,x:p.x,y:p.y,z:p.z,hp:p.hp,bossHP:b.hp,opening:b.statuses.opening||0,
    nodes:f.enemies.filter(e=>e.statuses.anchor).map(e=>[e.uid,e.x,e.y,e.hp,e.dead]),zones:f.zones.map(z=>[z.id,z.kind,z.x,z.y,z.active,z.life])});
   journal.push(...batch.map(e=>({...e,t})));a.advance(t);a.sound.consume(batch,settings,p);
  }
  a.advance(810);expect(a.sound.activeVoices).toBe(0);expect(a.panners.every(p=>p.disconnected)).toBe(true);
 }finally{k.dispose();s.dispose();a.sound.destroy();}
 const find=(type:string,phase?:string,kind?:string)=>journal.find(e=>e.actorId===king&&e.moveId===rite&&e.type===type&&e.phase===phase&&e.kind===kind);
 const at=(t:number)=>a.voices.filter(v=>v.t===t).map(v=>v.freq);
 return {journal,frames,voices:a.voices,at,mark:find('zone','mark','ritual-anchor')!,wind:find('action','windup','ritual')!,
   stage:find('zone','pulse','ritual-anchor')!,cast:find('action','strike','ritual')!,surge:find('zone','pulse','ritual-circle'),
   cleanup:find('zone','pulse','anchor-life'),heal:find('heal'),wound:find('hit'),
   breakNote:journal.find(e=>e.actorId===king&&e.text==='誓结破裂 · 反击')};
}

it('首王真正结根时木土由右侧结点传来，而非站桩挥砍；4.5秒后只在活脉冲裂地',()=>{
 const a=route('out'),b=route('in'),mark=a.mark,burst=a.surge!;
 expect([mark.t,a.stage.t,a.cast.t,burst.t,a.cleanup?.t]).toEqual([364,442,443,640,655]);
 expect(a.frames.slice(0,575)).toEqual(b.frames.slice(0,575));expect(a.mark).toEqual(b.mark);expect(a.surge).toEqual(b.surge);
 expect(burst.time-mark.time).toBeGreaterThan(4.5);
 expect(a.frames[364].nodes[0]).toEqual(['chief/chief-anchor-1',mark.x,mark.y,expect.any(Number),false]);
 for(const q of [a,b]){
  expect(q.at(q.mark.t)).toEqual([root]);expect(q.at(q.stage.t)).toEqual([]);expect(q.at(q.cast.t)).toEqual([]);
  expect(q.at(q.cleanup!.t)).toEqual([]);expect(q.heal?.amount).toBe(80);
 }
 const p=a.frames[364],voice=a.voices.find(v=>v.t===364&&v.freq===root)!;
 const panned=(x:number)=>Math.max(-.82,Math.min(.82,x/190));
 expect(voice).toMatchObject({pan:panned(mark.x!-p.x),to:232,chain:['noise','filter','gain','panner','bus','output']});
 expect(voice.pan).toBeGreaterThan(.30);expect(voice.span).toBeCloseTo(.142,9);
 expect(a.wound).toBeUndefined();expect(b.wound).toMatchObject({t:640,targetId:'player',amount:22});
 expect(a.at(640)).toEqual([tear,dirt,550,208,147]);
 expect(b.at(640)).toEqual([tear,dirt,550,208,147,984,1623,1100,114]);
 const edge=a.voices.find(v=>v.t===640&&v.freq===tear)!,close=b.voices.find(v=>v.t===640&&v.freq===tear)!;
 expect(edge.pan).toBe(panned(burst.x!-a.frames[640].x));expect(edge.pan).toBe(-.82);
 expect(close.pan).toBeCloseTo(-.2734,3);expect(close.gain).toBeLessThan(edge.gain);
 expect(b.voices.find(v=>v.t===640&&v.freq===1100)?.gain).toBe(.32);
});

it('同一结点及时真打碎没有土裂、迟一固定拍原回血，满血法师绕开无回血仍是真土裂',()=>{
 const win=route('cut'),late=route('late'),mage=route('mage');
 expect(win.mark).toEqual(late.mark);expect(win.frames.slice(0,637)).toEqual(late.frames.slice(0,637));
 expect(win.breakNote).toMatchObject({t:640});expect(win.frames[640].opening).toBe(1.35);
 expect(win.surge).toBeUndefined();expect(win.heal).toBeUndefined();expect(win.cleanup).toBeUndefined();
 expect(win.voices.filter(v=>v.freq===tear||v.freq===dirt)).toEqual([]);
 expect(late.surge).toMatchObject({t:640});expect(late.heal).toMatchObject({t:640,amount:80});
 expect(late.at(640).slice(0,5)).toEqual([tear,dirt,550,208,147]);
 expect(mage.mark.t).toBe(370);expect(mage.surge).toMatchObject({t:642});
 expect(mage.frames[642].bossHP).toBe(1450);expect(mage.heal).toBeUndefined();expect(mage.wound).toBeUndefined();
 expect(mage.at(642)).toEqual([tear,dirt]);expect(mage.at(mage.cleanup!.t)).toEqual([]);
});

it('生根声必须有同拍真起式和实际生根，友效不影响，静音不生成音源',()=>{
 const a=route('out'),full=route('out',{...low,effects:true,reducedFlash:false,reducedShake:false}),mute=route('out',{...low,muted:true});
 expect(full.journal).toEqual(a.journal);expect(full.voices).toEqual(a.voices);
 expect(mute.journal).toEqual(a.journal);expect(mute.voices).toEqual([]);
 const p=a.frames[364],ad=adapter(),{mark,wind}=a;
 try{
  for(const [i,events] of [[mark],[wind],[{...mark,x:NaN},wind],[{...mark,actorId:'player'},wind],[mark,{...wind,time:wind.time-.08}]].entries()){
   const t=50+i*50;ad.advance(t);ad.sound.consume(events.map(e=>({...e,time:e.time-wind.time+t/60})),low,p);
  }
  expect(ad.voices).toEqual([]);
  ad.advance(320);ad.sound.consume([mark,mark,wind].map(e=>({...e,time:320/60})),low,p);
  expect(ad.voices.map(v=>[v.t,v.freq])).toEqual([[320,root]]);
 }finally{ad.sound.destroy();}
});
