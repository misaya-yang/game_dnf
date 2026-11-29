import {expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {ActorView,actorGeometry} from '../../src/game/animation/ActorView';
import {flowsIntoSwordLead,sampleSword} from '../../src/game/animation/weaponGeometry';
import type {ActorViewState,CombatEvent} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{TintModes:{MULTIPLY:0,FILL:1}}}));
vi.mock('../../src/game/animation/swordTrimRaster',()=>({bindSwordTrimRaster(){},swordTrimRasterStatus:()=>null}));
const raw=readFileSync(new URL('./fixtures/first-herl-neutral-confirm.raw.json',import.meta.url),'utf8');
function paint(a:ActorViewState){
 const part=(key='',frame:string|number=0)=>{
  const o={texture:{key},frame:{name:frame,sourceIndex:0},setTexture(key:string,name:string|number){this.texture.key=key;this.frame.name=name;return g;},
   setFrame(name:string|number){this.frame.name=name;return g;}};
  const g=new Proxy(o,{get:(o,k,r)=>Reflect.has(o,k)?Reflect.get(o,k,r):()=>g});
  return g;
 };
 const scene={game:{renderer:null},sys:{settings:{key:'Dungeon'}},add:{sprite:(_x:number,_y:number,k:string,f:string|number)=>part(k,f),ellipse:()=>part()},
  registry:{get:()=>true}} as unknown as Phaser.Scene;
 const view=new ActorView(scene,a);
 return (p:ActorViewState)=>{
  view.sync(p,1/60);
  const g=actorGeometry(scene,p.uid)!;
  const f=sampleSword(p,0),part=g.texture.split(':').at(-1)!+'/'+g.frame;
  return {part,immediate:f.sheet.id+'/'+f.index,socket:[g.hand.x-p.x,g.hand.y-p.y+p.z,g.tip.x-p.x,g.tip.y-p.y+p.z],
   foot:[g.footX,g.footY],base:[p.x,p.y-p.z],action:p.action&&{...p.action}};
 };
}
function fight(pause=false){
 const c=new Campaign(JSON.parse(raw),null),s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 expect([c.state.classId,c.state.difficulty,c.state.run?.room]).toEqual(['swordsman','standard','chief']);
 s.restore(c.checkpoint()!);
 const input=new InputController(new EventTarget() as Window),view=paint(s.player);
 const frames:Array<ReturnType<typeof view>>=[],hits:Array<CombatEvent&{t:number}>=[];
 const tap=()=>{input.setKey('KeyJ',true);input.setKey('KeyJ',false);};let next=133,last=0;
 try{for(let t=0;t<=232;t++){
  if(t===0){input.setKey('KeyD',true);input.setKey('KeyW',true);}
  if(t===16)input.setKey('KeyW',false);
  if(t===133)input.setKey('KeyD',false);
  if(t===next)tap();
  s.update(1/60,input.sample());frames.push(view(s.player));
  for(const e of s.drainEvents()){
   if(e.type!=='hit'||e.actorId!=='player'||e.targetId!=='chief/chief'||!e.moveId?.startsWith('ground_'))continue;
   const n=Number(e.moveId.at(-1));hits.push({...e,t});
   if(n<6&&n!==last){last=n;next=t+(pause&&n===1?24:1);}
  }
 }}finally{input.dispose();s.dispose();}
 return {frames,hits};
}
it('真实赫尔六刀：直接命中接刀时收腕往下一刀，不倒放到脑后；六击及真正有效帧原样',()=>{
 const {frames,hits}=fight();
 expect(hits.map(e=>[e.t,e.moveId,e.amount])).toEqual([[137,'ground_1',30],[148,'ground_2',34],[159,'ground_3',38],
  [174,'ground_4',35],[187,'ground_5',34],[205,'ground_6',44]]);
 expect(frames.every(f=>f.foot.every((x,i)=>x===f.base[i]))).toBe(true);
 expect(frames.filter(x=>x.action?.phase==='active').every(x=>x.part===x.immediate)).toBe(true);
 for(const [start,active,before,want,cap] of [
  [143,147,'attack_02/0','attack_01/1',63],[167,174,'attack_04/0','step_thrust_03_v22/1',50],[182,187,'attack_05/0','attack_04/2',29]
 ] as const){
  expect(frames[start].immediate).toBe(before);expect(frames[start].part).toBe(want);
  for(let t=start;t<=active;t++){
   const [,,x,y]=frames[t].socket,[,,px,py]=frames[t-1].socket;
   expect(Math.hypot(x-px,y-py)).toBeLessThan(cap);
  }
  expect(frames[active].part).toBe(frames[active].immediate);
 }
});
it('等待一拍段落的独立回刃、不确认、变方向，以及中断均保留其原起势',()=>{
 const {frames,hits}=fight(true),p=frames[142].action!,q=frames[161].action!;
 expect(hits[1]).toMatchObject({t:166,moveId:'ground_2',amount:34});
 expect(frames[160].action).toBeNull();
 expect(frames[161].part).toBe('attack_02/0');
 expect(flowsIntoSwordLead(p,q)).toBe(true);
 expect(flowsIntoSwordLead({...p,hit:false},q)).toBe(false);
 expect(flowsIntoSwordLead(p,{...q,dir:-1})).toBe(false);
 expect(flowsIntoSwordLead(p,null)).toBe(false);
});
