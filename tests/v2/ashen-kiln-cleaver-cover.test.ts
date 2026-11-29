import{describe,expect,it,vi}from'vitest';
import{Campaign}from'../../src/domain/Campaign';
import{CombatSystem}from'../../src/game/combat/CombatSystem';
import{InputController}from'../../src/game/combat/bindings';
import{Soundscape}from'../../src/game/audio/Soundscape';
import type{CombatEvent,VisualSettings}from'../../src/shared/types';
import sword from './fixtures/first-sword-kiln-rise-retreat.raw.json';
import mage from './fixtures/first-mage-kiln-frost-mark.raw.json';

const ash='kiln/mob0',bow='kiln/mob1',arrow='cinderbow-0';
const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
type Edge=readonly [tick:number,key:string,down:boolean];
const tap=(t:number,k:string):Edge[]=>[[t,k,true],[t,k,false]];
type Noise=readonly [from:number,to:number,duration:number,gain:number,q?:number,pan?:number];
type Note=readonly [from:number,to:number,duration:number,gain:number,w?:OscillatorType,delay?:number];
function play(hero:'sword'|'mage',arm:'bait'|'closer'|'bypass',settings=low,inputs?:Edge[]){
 // Both exact game-written saves used only legal movement keys after entering
 // the live room. The phase, enemy geometry and contact order are production.
 const c=new Campaign(structuredClone(hero==='sword'?sword:mage) as unknown as ConstructorParameters<typeof Campaign>[0],null);
 const sim=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width||1280,enemies:c.spawns(),
   difficulty:c.state.difficulty,seed:c.state.runCounter+17}),input=new InputController(new EventTarget() as Window);
 sim.restore(c.checkpoint()!);
 const sound=new Soundscape({} as never),m=sound as unknown as {ready():boolean;rustle(...v:Noise):void;note(...v:Note):void};
 const ready=vi.spyOn(m,'ready').mockReturnValue(true),noise=vi.spyOn(m,'rustle').mockImplementation(()=>{}),tone=vi.spyOn(m,'note').mockImplementation(()=>{});
 const audio=new Map<number,{f:Noise[];n:Note[]}>(),feet:Array<readonly [number,number]>=[];
 const held=new Set<string>(),journal:Array<CombatEvent&{tick:number}>=[];let lock=-1;
 let contact:{hp:number;poise:number;stagger:number;action:unknown;x:number;y:number}|undefined;
 const a=sim.enemies.find(e=>e.uid===ash)!;
 try{for(let n=0;n<190;n++){
  if(inputs){for(const [n0,k,d] of inputs)if(n===n0)input.setKey(k,d);}
  else{
   const keys=new Set<string>();if(n<42)keys.add('KeyD');if(n<34)keys.add('KeyS');
   if(lock>=0&&n>=lock+15){
    if(n<lock+15+(arm==='bypass'?31:8))keys.add('KeyW');
    if(arm==='closer'&&n<lock+22)keys.add('KeyD');
   }
   for(const k of held)if(!keys.has(k)){held.delete(k);input.setKey(k,false);}
   for(const k of keys)if(!held.has(k)){held.add(k);input.setKey(k,true);}
  }
  sim.update(1/60,input.sample());const batch=sim.drainEvents(),p=sim.snapshot.player;
  feet.push([p.x,p.y]);noise.mockClear();tone.mockClear();sound.consume(batch,settings,p);
  if(noise.mock.calls.length||tone.mock.calls.length)audio.set(n,{f:noise.mock.calls.slice(),n:tone.mock.calls.slice()});
  for(const e of batch){
   if(e.moveId===arrow&&e.actorId===bow&&e.phase==='windup'&&lock<0)lock=n;
   if(e.moveId===arrow&&e.phase==='intercept'&&e.kind==='bolt-cover')
    contact={hp:a.hp,poise:a.poise,stagger:a.stagger,action:a.action,x:a.x,y:a.y};
   journal.push({...e,tick:n});
  }
 }}finally{sim.dispose();input.dispose();sound.destroy();}
 return {lock,feet,audio,journal,ready:ready.mock.calls.length,
  at:(t:number)=>audio.get(t)??{f:[],n:[]},release:journal.find(e=>e.moveId===arrow&&e.phase==='release'),contact,
  interception:journal.find(e=>e.moveId===arrow&&e.phase==='intercept'),cue:journal.find(e=>e.text==='柴刀挡箭 · 亡卒失势'),
  took:journal.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount]),
  accidental:journal.filter(e=>e.type==='hit'&&e.targetId===ash||e.type==='kill')};
}

describe('炭窑原弓箭打到正在挥的柴刀才会被截，不把闲站敌人当万能掩体',()=>{
 it.each([['sword',40,102,162,151,169],['mage',31,93,152,142,160]]as const)('实进炭窑 %s：同锁线选身位，真刀挡住或正常吃15', (hero,lock,release,parry,other,lose)=>{
  const bait=play(hero,'bait'),closer=play(hero,'closer'),around=play(hero,'bypass');
  for(const r of [bait,closer,around]){
   expect(r.lock).toBe(lock);
   expect(r.release?.tick).toBe(release);
   const {id:_r,...bolt}=r.release!,{id:_b,...baitBolt}=bait.release!;
   expect(bolt).toEqual(baitBolt);
   expect(r.accidental).toEqual([]);
  }
  expect(bait.took).toEqual([[other,'ashbone-0',14]]);
  expect(bait.interception).toMatchObject({tick:parry,targetId:ash,kind:'bolt-cover'});
  expect(bait.contact).toMatchObject({hp:100,poise:35,stagger:.43,action:null});
  expect(bait.cue?.tick).toBe(parry);
  expect(closer.interception).toBeUndefined();
  expect(closer.took.at(-1)).toEqual([lose,'cinderbow-0',15]);
  expect(around.interception).toBeUndefined();
  expect(around.took).toEqual([]);
 });
});

const stringTail=4115;
const snaps=(r:ReturnType<typeof play>)=>[...r.audio].flatMap(([t,a])=>a.f.filter(f=>f[0]===stringTail).map(f=>[t,f] as const));
function sourceGain(r:ReturnType<typeof play>,at:number,e:CombatEvent){
 const dx=e.x!-r.feet[at][0],dy=(e.y!-r.feet[at][1])*1.6;
 return {pan:Math.max(-.82,Math.min(.82,dx/190)),level:Math.max(.42,1/(1+Math.max(0,Math.hypot(dx,dy)-38)/220))};
}
it.each([['sword',102,162,169],['mage',93,152,160]] as const)
('真炭窑 %s：旧线先亮但不先响，箭离弦只一次；刀挡、躲空、挨箭三种结局有各自的真声',
 (hero,fire,coverAt,hurtAt)=>{
 const cover=play(hero,'bait'),open=play(hero,'closer'),empty=play(hero,'bypass');
 for(const arm of [cover,open,empty]){
  expect(arm.release).toMatchObject({tick:fire,kind:'enemy-bolt',actorId:bow,type:'projectile',dir:-1});
  const earlier=arm.journal.find(e=>e.actorId===bow&&e.moveId===arrow&&e.type==='zone'&&e.phase==='pulse')!;
  expect(earlier.tick).toBe(fire-1);
  expect(arm.at(fire-1).f.map(a=>a[0]).filter(f=>[4300,4115].includes(f))).toEqual([]);
  expect(arm.at(fire-1).n.map(a=>a[0])).not.toContain(790);
  const p=sourceGain(arm,fire,arm.release!),[v]=snaps(arm);
  expect(v[0]).toBe(fire);expect(v[1]).toEqual([4115,1545,.061,.109*p.level,1.64,p.pan]);
  expect(v[1][5]).toBeGreaterThan(0); // enemy faces left, but its true socket remains to the right
  expect(arm.at(fire).f.map(a=>a[0])).toEqual([4115]);expect(arm.at(fire).n).toEqual([]);
 }
 expect(cover.at(coverAt)).toEqual({f:[[2870,1160,.078,.125]],n:[[752,502,.10,.062,'triangle']]});
 expect(cover.journal.some(e=>e.type==='hit'&&e.moveId===arrow)).toBe(false);
 expect(open.took.at(-1)).toEqual([hurtAt,arrow,15]);expect(open.at(hurtAt).n.map(x=>x[0])).toContain(156);
 expect(empty.took).toEqual([]);expect(empty.at(coverAt).f.map(x=>x[0])).not.toContain(2870);
 expect(empty.at(hurtAt).n.map(x=>x[0])).not.toContain(156);
});
const kilnApproach:Edge[]=[[0,'KeyD',true],[0,'KeyS',true],[34,'KeyS',false],[42,'KeyD',false]];
it('真实炭窑雷术破弓前摇，只有真破架原声，没有离弦',()=>{
 const route:Edge[]=[...kilnApproach,[43,'KeyD',true],[55,'KeyD',false],[54,'KeyW',true],[69,'KeyW',false]],
   cast=play('mage','bait',low,[...route,...tap(65,'KeyR')]),idle=play('mage','bait',low,route);
 expect(cast.journal.filter(e=>e.tick<65)).toEqual(idle.journal.filter(e=>e.tick<65));
 expect(cast.lock).toBe(31);expect(idle.release?.tick).toBe(93);
 expect(cast.journal.find(e=>e.type==='hit'&&e.targetId===bow)).toMatchObject({
   tick:74,amount:27,moveId:'spark_chain',data:{impact:'break'}
 });
 expect(cast.at(74).n.map(n=>n[0])).toContain(142);
 expect(cast.release).toBeUndefined();expect(snaps(cast)).toEqual([]);
});
it('真同时出箭/柴刀起势/我方灯芯火命中，两个敌方来源都让开原命中，不借静音滑坡',()=>{
 const route:Edge[]=[...kilnApproach,[31,'KeyW',true],[39,'KeyW',false]],shot=[...route,...tap(85,'KeyQ')];
 const two=play('mage','bait',low,route),three=play('mage','bait',low,shot),t=93;
 expect(three.journal.filter(e=>e.tick<85)).toEqual(two.journal.filter(e=>e.tick<85));
 for(const arm of [two,three]){
  expect(arm.release?.tick).toBe(t);
  const cleaver=arm.journal.find(e=>e.tick===t&&e.moveId==='ashbone-0'&&e.phase==='windup'&&e.actorId===ash)!;
  expect(cleaver).toBeDefined();
  const mix=(arm===two?1:.30)*.76,d=sourceGain(arm,t,arm.release!),p=sourceGain(arm,t,cleaver);
  expect(arm.at(t).f).toContainEqual([4115,1545,.061,.109*d.level*mix,1.64,d.pan]);
  expect(arm.at(t).f).toContainEqual([2120,685,.106,.072*p.level*mix,1.5,p.pan]);
 }
 expect(two.at(t).n).toEqual([]);
 expect(three.journal.find(e=>e.tick===t&&e.actorId==='player'&&e.type==='hit')).toMatchObject({targetId:ash,moveId:'cinder_bolt',amount:38});
 expect(three.at(t).n.map(n=>n[0])).toEqual([447,156]);
 expect(three.at(t).f).toContainEqual([1730,470,.115,.23]);
 const full=play('mage','bait',{...low,effects:true,reducedFlash:false,reducedShake:false},shot),
   mute=play('mage','bait',{...low,muted:true},shot);
 expect(full.journal).toEqual(three.journal);expect(full.audio).toEqual(three.audio);
 expect(mute.journal).toEqual(three.journal);expect(mute.audio.size).toBe(0);expect(mute.ready).toBe(0);
});
