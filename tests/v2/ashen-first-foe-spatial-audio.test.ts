import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const enemies=['ashbone-0','thornhound-0'];
const cloth=[2120,2920,655,1285];
type Edge=readonly [number,string,boolean];
const walk=(until:number):Edge[]=>[[0,'KeyD',true],[until,'KeyD',false]];
const tap=(at:number,key:string):Edge[]=>[[at,key,true],[at,key,false]];
const cue=(e:CombatEvent)=>e.type==='action'&&enemies.includes(e.moveId??'')&&(e.phase==='windup'||e.phase==='strike');

// Build the production graph through the WebAudio adapter, instead of
// replacing private Soundscape methods. The node ends on its scheduled tail.
class Param{
  value=0; peak=0; first?:{v:number;t:number};
  setValueAtTime(v:number,t:number){this.first??={v,t};this.value=v;this.peak=Math.max(this.peak,v);return this;}
  exponentialRampToValueAtTime(v:number){this.value=v;this.peak=Math.max(this.peak,v);return this;}
  setTargetAtTime(v:number){this.value=v;return this;}
}
type Kind='noise'|'osc'|'bandpass'|'gain'|'stereo'|'master'|'output';
class AudioNodeSpy{
  gain=new Param();frequency=new Param();pan=new Param();Q={value:0};
  next:AudioNodeSpy|null=null;stops=Infinity;ended=false;onended?:()=>void;disconnected=false;
  constructor(readonly kind:Kind,private readonly record:(node:AudioNodeSpy,t:number)=>void){}
  connect(n:AudioNodeSpy){this.next=n;return n;}
  disconnect(){this.next=null;this.disconnected=true;}
  start(t:number){this.record(this,t);}
  stop(t=0){this.stops=t;}
}
interface Voice{tick:number;freq:number;gain:number;pan:number|null;at:number;graph:Kind[]}
function fakeContext(canPan=true){
  const records:Voice[]=[],sources:AudioNodeSpy[]=[],stereos:AudioNodeSpy[]=[];
  let tick=0,clock=0,gains=0;
  const node=(kind:Kind)=>new AudioNodeSpy(kind,(a,t)=>{
    sources.push(a);const chain:AudioNodeSpy[]=[];
    for(let n:AudioNodeSpy|null=a;n;n=n.next)chain.push(n);
    records.push({tick,freq:chain.find(n=>n.frequency.first)?.frequency.first!.v??0,
      gain:chain.find(n=>n.kind==='gain')?.gain.peak??0,
      pan:chain.find(n=>n.kind==='stereo')?.pan.first?.v??null,at:t,graph:chain.map(v=>v.kind)});
  });
  const destination=node('output');
  const context={
    state:'running',sampleRate:48000,get currentTime(){return clock;},destination,
    createGain:()=>node(gains++===0?'master':'gain'),
    createBuffer:(_channels:number,samples:number)=>({getChannelData:()=>new Float32Array(samples)}),
    createBufferSource:()=>node('noise'),createOscillator:()=>node('osc'),createBiquadFilter:()=>node('bandpass'),
    ...(canPan?{createStereoPanner:()=>{const n=node('stereo');stereos.push(n);return n;}}:{})
  };
  return {records,stereos,scene:{sound:{context,destination}},
    advance(t:number){tick=t;clock=t/60;for(const n of sources)if(!n.ended&&n.stops<=clock){n.ended=true;n.onended?.();}}};
}
function run(keys:Edge[],cap:number,settings=low,canPan=true){
  const c=Campaign.create('swordsman','standard',null);
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
  expect([c.state.level,c.state.run?.room,c.state.runCounter]).toEqual([1,'path',1]);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  const input=new InputController(new EventTarget() as Window),a=fakeContext(canPan),audio=new Soundscape(a.scene as never);
  const eventLog:Array<CombatEvent&{tick:number}>=[],steps=new Map<number,{
    events:CombatEvent[];listener:{x:number;y:number;dir:number}
  }>();
  let clearedBeforeDisposal=false;
  try{
    for(let tick=0;tick<=cap;tick++){
      for(const [n,k,on] of keys)if(n===tick)input.setKey(k,on);
      s.update(1/60,input.sample());const events=s.drainEvents(),{x,y,dir}=s.snapshot.player,listener={x,y,dir};
      if(events.length){steps.set(tick,{events,listener});eventLog.push(...events.map(e=>({...e,tick})));}
      a.advance(tick);audio.consume(events,settings,listener);
    }
    a.advance(cap+120);clearedBeforeDisposal=audio.activeVoices===0&&a.stereos.every(n=>n.disconnected);
    return {eventLog,steps,voices:a.records,clearedBeforeDisposal,
      at:(t:number)=>a.records.filter(v=>v.tick===t)};
  }finally{audio.destroy();input.dispose();s.dispose();}
}
const spatial=(v:Voice)=>v.graph.join('/')==='noise/bandpass/gain/stereo/master/output';
const rangeGain=(e:CombatEvent,p:{x:number;y:number})=>
  Math.max(.42,1/(1+Math.max(0,Math.hypot(e.x!-p.x,(e.y!-p.y)*1.6)-38)/220));

describe('首房柴刀和扑击直接从真脚点进声道，不把玩家中刀听成敌人警报',()=>{
  it('新档走进两敌之间：同刻左边挥刀、右边起爪；两者都朝左，声音仍按各自来源',()=>{
    const a=run(walk(70),165);
    const before=a.steps.get(35)!,together=a.steps.get(91)!;
    const n=before.events.find(cue)!,[bone,dog]=together.events.filter(cue);
    expect([n.moveId,n.phase,n.dir]).toEqual(['ashbone-0','windup',-1]);
    expect([bone.moveId,bone.phase,bone.dir,dog.moveId,dog.phase,dog.dir]).toEqual(['ashbone-0','strike',-1,'thornhound-0','windup',-1]);
    expect(together.listener.dir).toBe(1);
    expect([Math.round(bone.x!-together.listener.x),Math.round(dog.x!-together.listener.x)]).toEqual([-66,197]);
    expect(dog.targetX).toBeLessThan(together.listener.x); // old aim is actually on the wrong side
    expect(together.events.some(e=>e.type==='hit')).toBe(false);
    const [drag]=a.at(35),[cut,grit]=a.at(91);
    expect([drag.freq,cut.freq,grit.freq]).toEqual([2120,2920,655]);
    expect(a.at(91)).toHaveLength(2);expect([drag,cut,grit].every(spatial)).toBe(true);
    expect(drag.pan).toBeGreaterThan(.4);expect(cut.pan).toBeLessThan(-.3);expect(grit.pan).toBe(.82);
    expect(cut.gain).toBeCloseTo(.121*.76*rangeGain(bone,together.listener),8);
    expect(grit.gain).toBeCloseTo(.085*.76*rangeGain(dog,together.listener),8);
    expect(grit.gain/.085).toBeLessThan(cut.gain/.121);
    expect(a.at(151).map(v=>v.freq)).toEqual([1285]);
    expect(a.clearedBeforeDisposal).toBe(true);
  });
  it('同一双敌拍里 J 实际打中23，左右声都给中刀让位；反转事件不动混音',()=>{
    const approach:Edge[]=[...walk(71),[75,'KeyA',true],[76,'KeyA',false]];
    const base=run(approach,100),a=run([...approach,...tap(88,'KeyJ')],100);
    expect(a.eventLog.filter(e=>e.tick<88)).toEqual(base.eventLog.filter(e=>e.tick<88));
    const packet=a.steps.get(91)!,[bone,hound]=packet.events.filter(cue);
    expect(bone).toMatchObject({actorId:'path/mob0',moveId:'ashbone-0',phase:'strike'});
    expect(hound).toMatchObject({actorId:'path/mob1',moveId:'thornhound-0',phase:'windup'});
    expect(packet.events.find(e=>e.type==='hit'&&e.actorId==='player')).toMatchObject({moveId:'ground_1',amount:23,targetId:'path/mob0'});
    const mixed=(f:number)=>a.at(91).find(v=>v.freq===f)!,cut=mixed(2920),grit=mixed(655);
    expect(cut.pan).toBeLessThan(-.29);expect(grit.pan).toBe(.82);
    expect(cut.gain).toBeCloseTo(.121*.76*.30*rangeGain(bone,packet.listener),8);
    expect(grit.gain).toBeCloseTo(.085*.76*.30*rangeGain(hound,packet.listener),8);
    for(const v of [cut,grit])expect(v.gain).toBeLessThan(base.at(91).find(o=>o.freq===v.freq)!.gain*.34);
    expect(cut.gain+grit.gain).toBeLessThan(mixed(1805).gain*.22);
    expect(a.at(91).filter(v=>v.freq===1805||v.freq===187).map(v=>[v.freq,v.pan,v.gain]))
      .toEqual([[1805,null,.184],[187,null,.101]]);
    const alt=fakeContext(),sound=new Soundscape(alt.scene as never);
    try{
      alt.advance(91);sound.consume([...packet.events].reverse(),low,packet.listener);
      expect(alt.records.map(v=>[v.freq,v.gain,v.pan]).sort()).toEqual(a.at(91).map(v=>[v.freq,v.gain,v.pan]).sort());
    }finally{sound.destroy();}
  });
  it('禁立体声、友效开关、静音和真实中断都不伪造新拍',()=>{
    const a=run(walk(70),165),mono=run(walk(70),165,low,false);
    expect(mono.eventLog).toEqual(a.eventLog);
    expect(mono.voices.map(v=>[v.tick,v.freq,v.gain])).toEqual(a.voices.map(v=>[v.tick,v.freq,v.gain]));
    expect(mono.voices.every(v=>v.pan===null&&v.graph.at(-1)==='output')).toBe(true);
    expect(run(walk(70),165,{...low,effects:true}).voices).toEqual(a.voices);
    const muted=run(walk(70),165,{...low,muted:true});
    expect(muted.eventLog).toEqual(a.eventLog);expect(muted.voices).toEqual([]);
    const interrupted=run(tap(155,'KeyE'),209);
    expect(interrupted.eventLog.find(e=>e.type==='hit'&&e.targetId==='path/mob0')).toMatchObject({tick:162,moveId:'sky_break',amount:40});
    expect(interrupted.voices.filter(v=>cloth.includes(v.freq)).map(v=>[v.tick,v.freq])).toEqual([[146,2120]]);
  });
});
