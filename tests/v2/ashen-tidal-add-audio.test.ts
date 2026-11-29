import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/dxi-sword-tidalwell-chief.raw.json',import.meta.url));
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const owner='chief/chief',summon='tidalwidow-5',move='drownedglider-1',right=owner+'-shade-2',left=owner+'-shade-1',
 wing=3245,release=1280;
const add=(id?:string)=>id===left||id===right;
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
function adapter(Mixer:typeof Soundscape=Soundscape){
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
 return {voices,panners,sound:new Mixer({sound:{context,destination}} as never),
  advance(n:number){t=n;for(const a of sources)if(!a.disconnected&&a.stopAt<=t/60)a.onended?.();}};
}
type Edge=readonly [number,string,boolean];
function route(end:number, fork?:{at:number;edges:readonly Edge[]},settings=low,Mixer:typeof Soundscape=Soundscape){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('8ac4bcf81cb805ba24b455a3f631e74ba75c1e5681cecd184c7b4a354bc020c6');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.dungeon,c.state.run?.room,c.state.clears.tidalwell||0]).toEqual(['swordsman',8,'standard','tidalwell','chief',0]);
 const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,spawn:{x:176,y:445},seed:c.state.runCounter+17});game.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),a=adapter(Mixer),held=new Set<string>(),edges:Edge[]=[],journal:(CombatEvent&{t:number})[]=[],frames=[];
 let lastSkill=-100,spawnAt=-1;const p=game.player;
 const set=(t:number,k:string,down:boolean)=>{input.setKey(k,down);edges.push([t,k,down]);if(down)held.add(k);else held.delete(k);};
 const tap=(t:number,k:string)=>{set(t,k,true);set(t,k,false);};
 const aim=(t:number,wanted:Set<string>)=>{for(const k of held)if(!wanted.has(k))set(t,k,false);for(const k of wanted)if(!held.has(k))set(t,k,true);};
 try{
  for(let t=0;t<=end;t++){
   if(fork&&t>=fork.at){
    if(t===fork.at)aim(t,new Set());
    for(const [at,k,on]of fork.edges)if(at===t)set(t,k,on);
   }else if(spawnAt<0){
    const f=game.snapshot,enemy=f.enemies.find(e=>e.uid===owner)!;
    const dx=enemy.x-p.x,dy=enemy.y-p.y,face=dx<0?-1:1,next=new Set<string>();
    const eye=f.zones.find(z=>z.tideCue==='eye'),lead=f.zones.find(z=>z.tideCue==='lead');
    if(eye&&eye.delay>0){
     const destX=lead&&(lead.delay>0||lead.active)?Math.max(42,Math.min(f.width-42,eye.x+(eye.x>f.width*.54?-135:135))):eye.x;
     if(Math.abs(destX-p.x)>8)next.add(destX<p.x?'KeyA':'KeyD');
     if(Math.abs(eye.y-p.y)>5)next.add(eye.y<p.y?'KeyW':'KeyS');
    }else{
     if(Math.abs(dx)>66||p.dir!==face&&Math.abs(dx)>9)next.add(dx<0?'KeyA':'KeyD');
     if(Math.abs(dy)>11)next.add(dy<0?'KeyW':'KeyS');
     // Match the dive fixture: deliberately allow the live boss to reach its summon.
     if(enemy.hp>750&&Math.abs(dx)<100&&Math.abs(dy)<29&&p.dir===face)next.add('KeyJ');
    }
    aim(t,next);
    if(p.hp<p.maxHp*.64&&p.flasks>0&&!p.action&&t-lastSkill>14){tap(t,'KeyH');lastSkill=t;}
    else if(next.has('KeyJ')&&p.stamina>=18&&t-lastSkill>=22){
     for(const [k,m]of [['KeyQ','cinder_slash'],['KeyE','sky_break'],['KeyR','ashen_step']]as const)if(!(p.cooldowns[m]>0)){
      tap(t,k);lastSkill=t;break;
     }
    }
   }else aim(t,new Set());
   game.update(1/60,input.sample());const delta=game.drainEvents(),f=game.snapshot;
   if(delta.some(e=>e.actorId===owner&&e.moveId===summon&&e.type==='action'&&e.phase==='strike'))spawnAt=t;
   journal.push(...delta.map(e=>({...e,t})));
   frames.push({t,p:[p.x,p.y,p.z,p.hp,p.stamina,p.dir,p.action?.id,p.action?.phase],en:f.enemies.map(e=>[e.uid,e.x,e.y,e.z,e.hp,e.dir,e.action?.id,e.action?.phase]),complete:f.complete});
   a.advance(t);a.sound.consume(delta,settings,f.player);
  }
  a.advance(end+120);expect(a.sound.activeVoices).toBe(0);expect(a.panners.every(p=>p.disconnected)).toBe(true);
 }finally{input.dispose();game.dispose();a.sound.destroy();}
 return {edges,journal,frames,voices:a.voices,spawnAt};
}


const forkOut={at:1236,edges:[[1236,'KeyA',true],[1294,'KeyA',false]]as const};
const forkCut={at:1236,edges:[[1236,'KeyA',true],[1237,'KeyA',false],[1246,'KeyQ',true],[1248,'KeyQ',false]]as const};
const end=1370;
type Track=ReturnType<typeof route>;
const signs=(r:Track)=>r.voices.filter(v=>v.freq===wing||v.freq===release);
const pitch=(r:Track,t:number)=>r.voices.filter(v=>v.t===t).map(v=>v.freq);
const rings=(r:Track)=>r.journal.filter(e=>add(e.actorId)&&e.moveId===move);

it('真到第三誓二相：左右哀潮浮灵各有起势，亮圈先于真实释放；只在各自实际动环起点呼一次，不把受伤提前',()=>{
 const a=route(end);
 expect(a.journal.find(e=>e.type==='phase')).toMatchObject({t:560,actorId:owner,phase:'2'});
 expect(a.spawnAt).toBe(1209);
 expect(a.frames[1208].en.map(e=>e[0])).toEqual([owner]);
 expect(a.frames[1209].en.map(e=>[e[0],e[4]])).toEqual([[owner,702],[left,140],[right,140]]);
 const ledger=rings(a);
 expect(ledger.filter(e=>e.phase==='windup').map(e=>[e.t,e.actorId])).toEqual([[1235,left],[1273,right]]);
 expect(ledger.filter(e=>e.phase==='pulse').map(e=>[e.t,e.actorId,e.kind])).toEqual([
   [1292,left,'tell-ring'],[1293,left,'ring'],[1335,right,'tell-ring'],[1336,right,'ring']]);
 expect(signs(a).map(v=>[v.t,v.freq])).toEqual([[1235,wing],[1273,wing],[1293,release],[1336,release]]);
 for(const v of signs(a)){
  const live=ledger.find(e=>e.t===v.t&&(e.phase==='windup'||e.type==='zone'&&e.kind==='ring'&&e.phase==='pulse'))!;
  expect(v.pan).toBeCloseTo((live.x!-Number(a.frames[v.t].p[0]))/190,9);
  expect(v.chain).toEqual(['noise','filter','gain','panner','bus','output']);
  expect(v.span).toBeCloseTo(v.freq===wing?.116:.157,9);
 }
 expect(signs(a).map(v=>Math.sign(v.pan!))).toEqual([-1,1,-1,1]);
 expect(pitch(a,1292)).toEqual([]);expect(pitch(a,1335)).toEqual([]);
 expect(pitch(a,1293)).toEqual([release]);expect(pitch(a,1336)).toEqual([release]);
 expect(ledger.filter(e=>e.type==='hit').map(e=>[e.t,e.actorId,e.amount])).toEqual([[1302,left,18],[1358,right,18]]);
 for(const t of [1302,1358])expect(pitch(a,t)).toEqual([984,1623,1730,156]);
});

it('同一真左侧起势可走出外圈或打断：空放仍听见一次，真断没有释放声，友效与静音不改玩法',()=>{
 const remain=route(end),out=route(end,forkOut),cut=route(end,forkCut);
 for(const r of [out,cut])expect(r.frames.slice(0,1236)).toEqual(remain.frames.slice(0,1236));
 const waves=(r:Track)=>rings(r).filter(e=>e.type==='zone'&&e.phase==='pulse'&&e.actorId===left)
  .map(({id,...e})=>e);
 expect(waves(out)).toEqual(waves(remain));
 expect(signs(out).filter(v=>v.t<1294).map(v=>[v.t,v.freq,v.pan])).toEqual([[1235,wing,signs(remain)[0].pan],[1293,release,.82]]);
 expect(rings(out).some(e=>e.type==='hit')).toBe(false);expect(out.frames[1302].p[3]).toBe(remain.frames[1235].p[3]);
 expect(cut.journal.find(e=>e.t===1254&&e.type==='hit'&&e.targetId===left))
  .toMatchObject({actorId:'player',moveId:'cinder_slash',amount:104});
 expect(cut.frames[1253].en.find(e=>e[0]===left)?.slice(6)).toEqual([move,'startup']);
 expect(cut.frames[1254].en.find(e=>e[0]===left)?.slice(6)).toEqual([undefined,undefined]);
 expect(rings(cut).filter(e=>e.actorId===left&&e.t<1294).map(e=>[e.t,e.phase])).toEqual([[1235,'windup'],[1235,'mark']]);
 expect(signs(cut)[0]).toEqual(signs(remain)[0]);
 expect(signs(cut).filter(v=>v.t<1294).map(v=>[v.t,v.freq])).toEqual([[1235,wing],[1285,wing]]);
 expect(rings(cut).find(e=>e.t===1285&&e.phase==='windup')?.actorId).toBe(right);
 const full=route(end,undefined,{...low,effects:true,reducedFlash:false,reducedShake:false});
 const mute=route(end,undefined,{...low,muted:true});
 expect(full.journal).toEqual(remain.journal);expect(full.voices).toEqual(remain.voices);
 expect(mute.journal).toEqual(remain.journal);expect(mute.voices).toEqual([]);
});
