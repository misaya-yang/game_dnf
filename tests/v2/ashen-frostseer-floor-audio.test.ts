import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/mi7-mage-post-q3.raw.json',import.meta.url));
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const move='frostseer-0',owner='trench/mob2',strain=740,splinter=2770,slab=465;
const wanted=[strain,splinter,slab];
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
type Arm='stand'|'cross'|'cut';
function route(arm:Arm,settings=low){
 // Native-earned Q3 report/cold save from MI7feutP; Q4 is newly and
 // normally accepted here. No positions, hitbox, health or cooldown edited.
 expect(createHash('sha256').update(raw).digest('hex')).toBe('dcd2772636657bb6ac6175f235d4e197448f96cc40823ee267fc3385c3008915');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.level,c.state.difficulty,c.state.town,c.state.quests.q3,c.state.clears.tidalwell])
  .toEqual(['mage',10,'standard','moonquay','complete',1]);
 expect(c.travelTown('frostwatch')).toBe(true);
 const desk=c.currentTown().peoplePositions.standard;c.setTownPosition(desk.x,desk.y);
 expect(c.acceptQuest('q4','standard')).toBe(true);expect(c.enterDungeon('bonepass','standard')).toBe(true);
 expect([c.state.run?.id,c.currentRoom()?.key,c.state.clears.bonepass||0]).toEqual(['run-4','trench',0]);
 const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:'standard',spawn:{x:176,y:445},seed:c.state.runCounter+17});
 const input=new InputController(new EventTarget() as Window),a=adapter();
 const journal:(CombatEvent&{t:number})[]=[],frames=[];
 const tap=(k:string)=>{input.setKey(k,true);input.setKey(k,false);};
 try{
  input.setKey('KeyD',true);
  for(let t=0;t<=220;t++){
   if(t===130)input.setKey('KeyD',false);
   if(arm==='cross'&&t===136)input.setKey('KeyS',true);
   if(arm==='cross'&&t===171)input.setKey('KeyS',false);
   if(arm==='cut'&&t===152)tap('KeyO');
   game.update(1/60,input.sample());
   const batch=game.drainEvents(),f=game.snapshot;
   journal.push(...batch.map(e=>({...e,t})));
   frames.push({p:{x:f.player.x,y:f.player.y,z:f.player.z,hp:f.player.hp,mana:f.player.mana},
     foes:f.enemies.map(e=>[e.uid,e.x,e.y,e.z,e.hp,e.action?.id,e.action?.phase]),
     stars:f.zones.filter(z=>z.owner===owner).map(({id,x,y,kind,active,life})=>({id,x,y,kind,active,life}))});
   a.advance(t);a.sound.consume(batch,settings,f.player);
  }
  a.advance(352);expect(a.sound.activeVoices).toBe(0);expect(a.panners.every(p=>p.disconnected)).toBe(true);
 }finally{input.dispose();game.dispose();a.sound.destroy();}
 const find=(type:string,phase?:string)=>journal.find(e=>e.moveId===move&&e.actorId===owner&&e.type===type&&e.phase===phase);
 const at=(t:number)=>a.voices.filter(v=>v.t===t);
 return {journal,frames,voices:a.voices,at,wind:find('action','windup'),strike:find('action','strike'),premature:find('zone','pulse'),hit:find('hit'),
  signs:a.voices.filter(v=>wanted.includes(v.freq))};
}

it('真埋旗雪沟：杖结冰与锁点裂冰分声源，预警地圈先亮一拍但不先炸',()=>{
 const a=route('stand'),b=route('cross'),wind=a.wind!,release=a.strike!,pulse=a.premature!;
 expect(a.frames.slice(0,136)).toEqual(b.frames.slice(0,136));expect(a.wind).toEqual(b.wind);
 expect(wind).toMatchObject({t:124,kind:'slam',targetY:445});expect(wind.x).toBeGreaterThan(wind.targetX!+220);
 expect(pulse).toMatchObject({t:192,kind:'tell-slam',x:wind.targetX,y:wind.targetY});
 expect(b.premature).toEqual(pulse);expect(release).toMatchObject({t:193,kind:'slam',targetX:wind.targetX,targetY:wind.targetY});
 expect(b.strike).toEqual(release);
 expect(a.at(192)).toEqual([]);expect(b.at(192)).toEqual([]);
 expect(a.signs.map(v=>[v.t,v.freq])).toEqual([[124,strain],[193,splinter],[193,slab]]);
 expect(a.signs[0]).toMatchObject({freq:strain,to:2615,pan:.82,chain:['noise','filter','gain','panner','bus','output']});
 expect(a.signs[0].span).toBeCloseTo(.158,8);
 expect(b.signs).toHaveLength(3);
 const [,dust,rock]=b.signs,foot=b.frames[193].p,pan=(release.targetX!-foot.x)/190;
 const dist=Math.hypot(release.targetX!-foot.x,(release.targetY!-foot.y)*1.6),gain=Math.max(.42,1/(1+(dist-38)/220));
 expect(pan).toBeLessThan(-.30);expect(dust).toMatchObject({freq:splinter,to:770,pan});
 expect(dust.gain).toBeCloseTo(.136*gain,10);
 expect(rock).toMatchObject({freq:slab,to:117,pan:pan*.82});expect(rock.span).toBeCloseTo(.133,9);
});

it('走开仍真裂地，不冒充中招；还在原线吃33时，裂地让位原受伤声',()=>{
 const a=route('stand'),b=route('cross');
 expect(a.hit).toMatchObject({t:193,targetId:'player',amount:33});
 expect(a.frames[192].p.hp-a.frames[193].p.hp).toBe(33);
 expect(a.at(193).map(v=>v.freq)).toEqual([splinter,slab,447,1100,114]);
 expect(a.at(193).find(v=>v.freq===1100)?.gain).toBe(.32);
 expect(a.signs[1].gain).toBeLessThan(b.signs[1].gain*.55);
 expect(b.hit).toBeUndefined();expect(b.frames[193].p.hp).toBe(b.frames[192].p.hp);
 expect(b.at(193).map(v=>v.freq)).toEqual([splinter,slab]);
});

it('真 O 打断锁点只听见结冰；减闪切换不掉信号，静音不混入',()=>{
 const a=route('stand'),cut=route('cut');
 expect(cut.wind).toEqual(a.wind);expect(cut.premature).toBeUndefined();expect(cut.strike).toBeUndefined();expect(cut.hit).toBeUndefined();
 expect(cut.journal.find(e=>e.type==='hit'&&e.targetId===owner)).toMatchObject({t:161,actorId:'player',moveId:'spark_chain',amount:61,data:{impact:'tap'}});
 const action=(t:number)=>cut.frames[t].foes.find(e=>e[0]===owner)?.slice(5);
 expect(action(160)).toEqual([move,'startup']);expect(action(161)).toEqual([undefined,undefined]);
 expect(cut.signs.map(v=>[v.t,v.freq])).toEqual([[124,strain]]);
 const full=route('stand',{...low,effects:true,reducedFlash:false,reducedShake:false}),mute=route('stand',{...low,muted:true});
 expect(full.journal).toEqual(a.journal);expect(full.voices).toEqual(a.voices);
 expect(mute.journal).toEqual(a.journal);expect(mute.voices).toEqual([]);
});
