import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const rite='frostking-rite',king='chief/chief',settle=1085;
const proof={
 mage:'38018e06f518b7039ca850e11a18cfa4cbaf9a2dba973ab16beedabc05120e76',
 sword:'418182ef92d495d1dffacac43e751503d4b468a3c7edb44175505d4063764ff2',
};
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
type Arm='read'|'gap'|'late'|'jump'|'cut'|'uncut'|'near';
type Op=readonly [number,readonly string[]|string];
// First scoring pass from the runtime input record for the above native
// sword chief. Time column is the exact 1/60 simulation count.
const nativeCut:readonly Op[]=[
 [4,['KeyD']],[172,['KeyD','KeyJ']],[172,'KeyQ'],[180,['KeyJ']],[189,'KeyE'],[204,'KeyF'],[220,'KeyR'],
 [228,['KeyA','KeyJ']],[231,['KeyA']],[271,['KeyA','KeyJ']],[277,['KeyJ']],[293,['KeyD','KeyJ']],[305,['KeyA','KeyD']],
 [319,['KeyA']],[325,['KeyD','KeyJ']],[334,['KeyA']],[343,['KeyJ']],[415,'KeyQ'],
];
const nativeRead:readonly Op[]=[
 [4,['KeyD']],[171,['KeyD','KeyJ']],[171,'KeyQ'],
 [182,['KeyJ']],[189,'KeyE'],[205,'KeyF'],
 [222,'KeyR'],[238,['KeyA','KeyD']],[248,['KeyA']],
 [284,['KeyA','KeyJ']],[290,['KeyJ']],[309,['KeyD','KeyJ']],
 [319,['KeyA','KeyD']],[325,['KeyD','KeyS']],[342,['KeyS']],
 [349,['KeyA','KeyS']],[356,[]],[363,['KeyW']],
 [370,['KeyS']],[379,[]],[386,['KeyW']],
 [393,['KeyS']],[401,[]],[409,['KeyW']],
 [416,[]],[423,['KeyW']],[462,[]],
 [469,['KeyS']],[476,[]],[483,['KeyW']],
 [491,['KeyS']],[500,[]],[507,['KeyW']],
 [514,['KeyS']],[522,[]],[529,['KeyA','KeyS']],
 [537,['KeyS']],[543,['KeyJ','KeyS']],[543,'KeyQ'],
 [560,'KeyE'],[566,['KeyJ']],[573,['KeyJ','KeyW']],
 [578,['KeyD','KeyW']],
];
function run(arm:Arm,settings=low){
 const sword=arm==='cut'||arm==='uncut'||arm==='near',ops=arm==='near'?nativeRead:nativeCut;
 const cls=sword?'sword':'mage',raw=readFileSync(new URL(`./fixtures/earned-${cls}-bonepass-chief.raw.json`,import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(proof[cls]);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.difficulty,c.state.route,c.state.town,c.state.run?.dungeon,c.state.run?.room,c.state.clears.bonepass||0])
  .toEqual(['standard','dungeon','frostwatch','bonepass','chief',0]);
 const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width!,difficulty:c.state.difficulty,
   seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 game.restore(c.checkpoint()!);
 const i=new InputController(new EventTarget() as Window),a=adapter();
 const journal:(CombatEvent&{t:number})[]=[],frames=[],passes:{t:number;y:number;z:number;flag:number}[]=[];
 let held=new Set<string>(),ids:number[]=[],jumped=false,next=0;
 const set=(keys:Iterable<string>)=>{
  const want=new Set(keys);
  for(const k of held)if(!want.has(k))i.setKey(k,false);
  for(const k of want)if(!held.has(k))i.setKey(k,true);
  held=want;
 };
 const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
 try{
  for(let t=0;t<860;t++){
   const f=game.snapshot,p=f.player;
   if(sword){
    const n=Math.round(f.time*60);
    while(next<ops.length&&ops[next][0]<=n){
     const [stamp,arg]=ops[next++];if(typeof arg==='string'){if(arm!=='uncut'||stamp!==415)tap(arg);}else set(arg);
    }
    // Counterfactual control: once the identical first pass has actually
    // landed, release J and don't issue the Q. It is not an earned opening.
    if(arm==='uncut'&&n>=404&&held.size)set([]);
   }else{
    if(!ids.length){
     const found=f.zones.filter(z=>z.kind==='ritual-safe'&&z.owner===king).sort((l,r)=>l.delay-r.delay);
     if(found.length===2)ids=found.map(z=>z.id);
    }
    const flag=ids[passes.length]&&f.zones.find(z=>z.id===ids[passes.length]),want=new Set<string>();
    if(t<52)want.add('KeyA');
    if(flag){
     const y=arm==='gap'?412:arm==='late'&&!passes.length?445:flag.y;
     if(Math.abs(p.y-y)>3.3)want.add(p.y<y?'KeyS':'KeyW');
     if(arm==='jump'&&passes.length===1&&!jumped&&flag.delay>0&&flag.delay<.16){want.add('Space');jumped=true;}
    }
    set(want);
   }
   game.update(1/60,i.sample());
   const batch=game.drainEvents(),state=game.snapshot,boss=state.enemies[0],foot=state.player;
   journal.push(...batch.map(e=>({...e,t})));
   for(const e of batch.filter(v=>v.moveId===rite&&v.kind==='ritual-safe'&&v.phase==='pulse')){
    passes.push({t,y:foot.y,z:foot.z,flag:e.y!});
   }
   frames.push({time:state.time,x:foot.x,y:foot.y,z:foot.z,hp:foot.hp,bossX:boss.x,bossY:boss.y,bossHP:boss.hp,bossAct:boss.action?.id,opening:boss.statuses.opening||0});
   a.advance(t);a.sound.consume(batch,settings,foot);
   if(!sword&&passes.length>1&&t-passes[1].t>15||sword&&state.time>=(arm==='near'?9.71:8.62))break;
  }
  a.advance(1000);expect(a.sound.activeVoices).toBe(0);expect(a.panners.every(n=>n.disconnected)).toBe(true);
 }finally{i.dispose();game.dispose();a.sound.destroy();}
 return {journal,frames,passes,voices:a.voices,settles:a.voices.filter(v=>v.freq===settle),
  opens:journal.filter(e=>e.type==='action'&&e.moveId===rite&&e.phase==='opening'),
  danger:journal.filter(e=>e.type==='zone'&&e.moveId===rite&&e.kind==='ritual-line'&&e.phase==='pulse'),
  hits:journal.filter(e=>e.type==='hit'&&e.moveId===rite&&e.targetId==='player')};
}

const at=(q:ReturnType<typeof run>,t:number)=>q.voices.filter(v=>v.t===t).map(v=>v.freq);
it('两份真王门档：两次落地踩旗才有单声，判定听位在霜王而不是旗的横轴',()=>{
 for(const [arm,t,panSense] of [['read',641,1],['near',526,-1]] as const){
  const a=run(arm),receipt=a.opens[0],p=a.frames[t];
  expect(a.opens.map(e=>[e.t,e.duration,e.actorId,e.kind])).toEqual([[t,1.35,king,'ritual']]);
  expect(a.passes.map(v=>[v.flag,v.z])).toEqual([[509,0],[380,0]]);
  expect(a.passes.every(v=>Math.abs(v.y-v.flag)<29)).toBe(true);
  expect(a.hits).toEqual([]);expect(p.opening).toBe(1.35);
  expect(a.danger.filter(e=>e.time===receipt.time)).toHaveLength(2);
  expect(at(a,a.passes[0].t)).toEqual([4300,790]);expect(at(a,t)).toEqual([4300,790,settle]);
  expect(a.settles).toHaveLength(1);
  const dx=receipt.x!-p.x,dy=(receipt.y!-p.y)*1.6,pan=Math.max(-.82,Math.min(.82,dx/190));
  expect(pan*panSense).toBeGreaterThan(.35);
  expect(a.settles[0]).toMatchObject({t,freq:settle,to:220,pan,chain:['noise','filter','gain','panner','bus','output']});
  const g=Math.max(.42,1/(1+Math.max(0,Math.hypot(dx,dy)-38)/220));
  expect(a.settles[0].gain).toBeCloseTo(.145*g,10);expect(a.settles[0].span).toBeCloseTo(.102,9);
  if(arm==='near'){
   expect(receipt.time).toBeCloseTo(8.4333333333,9);
   const landed=a.journal.filter(e=>e.t>t&&e.targetId===king&&e.type==='hit'&&e.data?.opening);
   expect(landed.map(e=>[e.moveId,e.amount])).toEqual([['ground_1',70],['cinder_slash',158]]);
  }
 }
});

it('无伤缝隙、腾空、迟到都没有开窗声；两次真实行列本身依旧响',()=>{
 const a=run('read');
 for(const arm of ['gap','jump','late'] as const){
  const r=run(arm);
  expect(r.danger.map(e=>[e.time,e.y])).toEqual(a.danger.map(e=>[e.time,e.y]));
  expect(r.opens).toEqual([]);expect(r.settles).toEqual([]);
  expect(r.passes.map(p=>p.flag)).toEqual([509,380]);
  expect(at(r,r.passes[1].t)).toEqual([4300,790]);
  expect(r.hits.map(e=>e.amount)).toEqual(arm==='late'?[37]:[]);
  if(arm==='jump')expect(r.passes[1].z).toBeGreaterThan(50);
 }
});

it('原生同剑档的真撞断第二列无声；不打断实有第二拍、挨刀也没有追击声',()=>{
 const cut=run('cut'),held=run('uncut'),first=cut.passes[0];
 expect(cut.frames.slice(0,first.t+1)).toEqual(held.frames.slice(0,first.t+1));
 expect(cut.danger).toEqual(held.danger.slice(0,2));expect(held.danger).toHaveLength(4);
 const breakHit=cut.journal.find(e=>e.type==='hit'&&e.targetId===king&&e.data?.impact==='break')!;
 expect(breakHit).toMatchObject({t:465,actorId:'player',moveId:'cinder_slash',amount:126});
 expect(breakHit.time).toBeCloseTo(7.2,9);
 expect(cut.frames[464].bossAct).toBe(rite);expect(cut.frames[465].bossAct).not.toBe(rite);
 expect(cut.hits.map(e=>e.amount)).toEqual([39]);expect(held.hits.map(e=>e.amount)).toEqual([39,39]);
 expect(at(cut,first.t)).toEqual(at(held,first.t));expect(at(cut,first.t)).toContain(4300);
 const second=at(held,held.passes[1].t);expect(second).toContain(4300);expect(second).toContain(1100);
 for(const r of [cut,held]){expect(r.opens).toEqual([]);expect(r.settles).toEqual([]);}
});

it('开窗只认同真线拍：不认预告、绿色模拟脉冲、异主/异拍，重复收据只排一次',()=>{
 const x=run('near'),open=x.opens[0],line=x.danger.find(e=>e.time===open.time)!;
 const safe=x.journal.find(e=>e.kind==='ritual-safe'&&e.phase==='pulse'&&e.time===open.time)!;
 const a=adapter(),foot=x.frames[open.t];
 try{
  for(const [j,rows] of [[open],[safe,open],[{...line,time:line.time-.07},open],
   [{...line,actorId:'other'},open],[line,{...open,duration:0}],[line,{...open,x:NaN}],[line,{...open,phase:'strike'}]].entries()){
   const t=40+j*35;a.advance(t);
   a.sound.consume(rows.map(e=>({...e,time:e.time-open.time+t/60})),low,foot);
  }
  expect(a.voices.filter(v=>v.freq===settle)).toEqual([]);
  a.advance(331);a.sound.consume([open,line,open].map(e=>({...e,time:331/60})),low,foot);
  expect(a.voices.filter(v=>v.freq===settle).map(v=>v.t)).toEqual([331]);
 }finally{a.sound.destroy();}
 const full=run('near',{...low,effects:true,reducedFlash:false,reducedShake:false}),muted=run('near',{...low,muted:true});
 expect(full.journal).toEqual(x.journal);expect(full.voices).toEqual(x.voices);
 expect(muted.journal).toEqual(x.journal);expect(muted.voices).toEqual([]);
});
