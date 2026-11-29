import {expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {tideDirectionReadout} from '../../src/ui/bossReadout';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {foeClip,foeModel,monsterId} from '../../src/game/animation/foeRig';
import type {ActorViewState,CombatEvent,VisualSettings,ZoneViewState} from '../../src/shared/types';
import earned from './fixtures/earned-mage-tidalwell-chief.raw.json';

vi.mock('phaser',()=>({default:{TintModes:{MULTIPLY:0,FILL:1}}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({bindSwordTrimRaster(){},swordTrimRasterStatus:()=>null}));
function paintWidow(a:ActorViewState,settings:VisualSettings){
 const part=(key='',frame:string|number=0)=>{
  const o={texture:{key},frame:{name:frame,sourceIndex:0},setTexture(key:string,name:string|number){this.texture.key=key;this.frame.name=name;return g;},
  setFrame(name:string|number){this.frame.name=name;return g;}};
  const g=new Proxy(o,{get(target,key,receiver){return Reflect.has(target,key)?Reflect.get(target,key,receiver):()=>g;}});
  return g;
 };
 const scene={add:{sprite:(_x:number,_y:number,k:string,f:string|number)=>part(k,f),ellipse:()=>part()},
  registry:{get:(key:string)=>key==='ash:reducedFlash'&&settings.reducedFlash}} as unknown as Phaser.Scene;
 const sprite=new ActorView(scene,a);
 return (a:ActorViewState,time:number)=>{
  sprite.sync(a,1/60);const g=actorGeometry(scene,a.uid)!;
  const m=foeModel(a,foeClip(a,monsterId(a)),0);
  return {time,phase:a.action?.phase,cast:a.action?.id,dead:a.dead,pose:a.pose,opening:a.statuses.opening??0,stagger:a.stagger,
   drawn:g.frame,submitted:Number(sprite.sprite.frame.name),model:m.frame,p: [a.x,a.y-a.z],foot:[g.footX,g.footY],
   tipBelowOriginal:g.tip.y-(g.footY+(m.tip[1]-m.origin[1])*m.scale),texture:g.gpuTexture};
 };
}
const rite='tidalwidow-rite';
type Edge=readonly [number,string,boolean];
const tap=(t:number,k:string):Edge[]=>[[t,k,true],[t,k,false]];
// Real normal loadout; this pulse sequence gets interrupted by a phase shift.
const interrupt:Edge[]=[[0,'KeyD',true],[90,'KeyJ',true],[169,'KeyD',false],...tap(170,'KeyV'),[199,'KeyD',true],[200,'KeyD',false],
 ...tap(255,'KeyR'),[304,'KeyA',true],[322,'KeyA',false],...tap(340,'KeyQ'),...tap(425,'KeyE'),[472,'KeyD',true],
 [495,'KeyD',false],...tap(510,'KeyV'),[511,'KeyD',true],[512,'KeyD',false]];
function live(mode:'read'|'rim'|'stay'|'miss'|'cancel',inspect=false){
 const c=new Campaign(structuredClone(earned) as unknown as ConstructorParameters<typeof Campaign>[0],null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width!,difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 sim.restore(c.checkpoint()!);
 const controls=new InputController(new EventTarget() as Window);
 const frames:Array<ReturnType<ReturnType<typeof paintWidow>>>=[];
 if(inspect)c.setSettings({effects:false,reducedFlash:true});
 const sample=inspect?paintWidow(sim.enemies[0],c.state.settings):undefined;
 const events:CombatEvent[]=[],feet:Array<[number,number,number]>=[];let eye:ZoneViewState|undefined,lead=0,surge=0,held=new Set<string>();
 try {
  for(let i=0;i<720;i++){
   const p=sim.player,keys=new Set<string>(),foe=sim.enemies.find(e=>!e.dead&&e.definitionId==='tidalwidow');
   const moveToward=(x:number,y:number,dx:number,dy:number)=>{
    if(Math.abs(x-p.x)>dx)keys.add(x>p.x?'KeyD':'KeyA');
    if(Math.abs(y-p.y)>dy)keys.add(y>p.y?'KeyS':'KeyW');
   };
   if(mode==='cancel'){
    for(const [t,key,on] of interrupt)if(t===i)controls.setKey(key,on);
   }else if(foe&&surge){
    moveToward(foe.x,foe.y,305,6);
    if(Math.abs(foe.x-p.x)>6&&Math.sign(foe.x-p.x)!==p.dir)keys.add(foe.x>p.x?'KeyD':'KeyA');
    keys.add('KeyJ');
   }else if(eye){
    const offset=mode==='rim'?105:!lead&&(mode==='read'||mode==='miss')?145:mode==='miss'?103:0;
    moveToward(eye.x+offset,eye.y+(mode==='miss'&&lead?42:0),3,3);
   }
   for(const k of held)if(!keys.has(k))controls.setKey(k,false);
   for(const k of keys)if(!held.has(k))controls.setKey(k,true);
   held=keys;sim.update(1/60,controls.sample());const s=sim.snapshot;
   eye??=s.zones.find(z=>z.tideCue==='eye');
   const current=sim.drainEvents();events.push(...current);
   if(sample)frames.push(sample(sim.enemies[0],s.time));
   for(const e of current){
    if(e.moveId===rite&&e.type==='zone'&&e.kind==='ritual-circle'&&e.phase==='pulse'){
     if(!lead)lead=e.time;else surge=e.time;
     feet.push([s.player.x-eye!.x,s.player.y-eye!.y,s.player.z]);
    }
   }
   if(surge&&s.time-surge>1.65)break;
  }
  return {lead,surge,feet,frames,changedPhase:events.some(e=>e.type==='phase'&&e.phase==='2'),opens:events.filter(e=>e.moveId===rite&&e.phase==='opening'),hits:events.filter(e=>e.moveId===rite&&e.type==='hit'&&e.targetId==='player').map(e=>e.amount),follow:events.filter(e=>e.time>surge&&e.type==='hit'&&e.actorId==='player'&&e.targetId==='chief/chief').map(e=>[e.time,e.amount,e.data?.opening===true])};
 }finally{controls.dispose();sim.dispose();}
}

it('a true exit and return creates a usable counter; merely surviving does not',()=>{
 const read=live('read'),rim=live('rim'),stay=live('stay'),miss=live('miss');

 for(const v of [read,rim,stay,miss])expect(v.feet).toHaveLength(2);
 expect(read.feet[0][0]).toBeGreaterThan(114);
 expect(Math.abs(read.feet[1][0])).toBeLessThan(8);
 expect([read.hits,rim.hits,stay.hits,miss.hits]).toEqual([[],[],[28],[37]]);
 expect(read.opens).toHaveLength(1);
 expect(read.opens[0].time).toBe(read.surge);
 expect(read.follow.some(([t,n,b])=>Number(t)>read.surge&&Number(n)>0&&b)).toBe(true);
 for(const v of [rim,stay,miss])expect(v.opens).toEqual([]);
});

it('a real phase transition after the first pulse cannot turn a forecast into an opening',()=>{
 const stopped=live('cancel');
 expect(stopped.changedPhase).toBe(true);
 expect(stopped.lead).toBeGreaterThan(0);
 expect(stopped.surge).toBe(0);
 expect(stopped.opens).toEqual([]);
});

it('reads only its own visible pending phases and never claims an opening early',()=>{
 const boss={definitionId:'tidalwidow',uid:'chief/chief',dead:false,stagger:0,statuses:{}} as ActorViewState;
 const make=(tideCue:ZoneViewState['tideCue'],delay:number)=>({owner:boss.uid,life:2,tideCue,delay}) as ZoneViewState;
 const eye=make('eye',1.1);
 expect(tideDirectionReadout(boss,[make('lead',.3),eye])).toBe('潮印 · 先离开红圈');
 expect(tideDirectionReadout(boss,[make('lead',0),eye])).toBeNull(); // actual red splash still drawn
 expect(tideDirectionReadout(boss,[eye])).toBe('回到青眼中心 · 争取反击');
 expect(tideDirectionReadout(boss,[{...eye,owner:'summon'}])).toBeNull();
 expect(tideDirectionReadout(boss,[make('eye',0)])).toBeNull();
 expect(tideDirectionReadout({...boss,statuses:{...boss.statuses,opening:1}},[eye])).toBeNull();
});


it('低特效真反击：末浪同拍孀后收镰俯冠，外沿无伤但不借反击姿势，绘制连贯回高位',()=>{
 const r=live('read',true),rim=live('rim',true),cancel=live('cancel',true);
 expect(r.surge).toBeCloseTo(rim.surge,9);
 const first=r.frames.find(v=>v.time===r.surge)!,old=rim.frames.find(v=>v.time===rim.surge)!;
 expect(first).toMatchObject({drawn:48,submitted:48,texture:'motion:tidalwidow',cast:rite,phase:'active',pose:'ritual',opening:1.5,stagger:0,dead:false});
 expect(first.model).toBe(old.model);expect(old.drawn).toBe(old.model);
 expect(first.tipBelowOriginal).toBeGreaterThan(75);expect(first.foot).toEqual(first.p);
 expect(r.frames.filter(v=>v.time<r.surge&&v.cast===rite).every(v=>v.drawn===v.model)).toBe(true);
 // The actual ActorView submits every return pose but not beyond the
 // existing opening clock. Foot anchors never dip, slide, or gain Z.
 const opened=r.frames.filter(v=>v.opening>0&&v.cast===rite&&v.stagger<=0);
 expect([...new Set(opened.map(v=>v.drawn))]).toEqual([48,47,46,45,44,40]);
 expect(opened.every(v=>v.submitted===v.drawn&&v.p.every((n,i)=>n===v.foot[i]))).toBe(true);
 expect(r.frames.filter(v=>v.time>r.surge&&v.opening===0&&v.cast===rite).length).toBeGreaterThan(0);
 expect(r.frames.filter(v=>v.time>r.surge&&v.opening===0&&v.cast===rite).every(v=>v.drawn===v.model)).toBe(true);
 expect(rim.frames.filter(v=>v.cast===rite).every(v=>v.drawn===v.model)).toBe(true);
 expect(cancel.changedPhase).toBe(true);expect(cancel.frames.filter(v=>v.cast===rite).every(v=>v.drawn===v.model)).toBe(true);
 expect(r.follow.filter(v=>v[2]).length).toBeGreaterThan(0);
});
