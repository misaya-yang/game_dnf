/** Opening archived without free resources or cooked foes. UI receives real
 * 60Hz action results and is inspected by React's server renderer; no browser. */
import {afterAll,afterEach,describe,expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import type {CombatEvent} from '../../src/shared/types';
import {HUD} from '../../src/ui/HUD';
import {TouchControls} from '../../src/ui/TouchControls';

const raw=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url),'utf8');
const hash='c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26';
const before=process.env.ASHEN_FIRST_GROUND_PARENT==='1',traces:unknown[]=[];
type Name='chase'|'hold'|'stop'|'practice'|'no-light';
function drive(name:Name){
 expect(createHash('sha256').update(raw).digest('hex')).toBe(hash);
 const c=new Campaign(JSON.parse(raw),null);
 expect(c.state.classId).toBe('swordsman');expect(c.state.level).toBe(1);expect(c.state.run?.path).toEqual(['path']);
 c.setSettings({effects:false,muted:true});
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width??1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 sim.restore(c.checkpoint()!);
 const io=new InputController(new EventTarget() as Window),events:Array<[number,CombatEvent]>=[],edges:unknown[]=[],world:unknown[]=[],lesson=new Map<number,string>(),parts:Record<number,unknown>={};
 runtime.campaign=c;runtime.training=name==='practice';runtime.bindCombat(sim);runtime.attachScene('Dungeon',()=>{});runtime.setScreen('play');
 const key=(t:number,k:string,b:boolean)=>{io.setKey(k,b);edges.push([t,k,b]);},tap=(t:number,k:string)=>{key(t,k,true);key(t,k,false);};
 const render=(t:number)=>{
  const view=runtime.getSnapshot(),html=renderToStaticMarkup(createElement(HUD,{view})),touch=renderToStaticMarkup(createElement(TouchControls,{view}));
  parts[t]={viewTime:view.combat?.time,sameStep:view.combat?.time===sim.snapshot.time,lesson:view.groundLesson,
   hud:html.match(/<span data-first-light[^<]*<\/span>/)?.[0]??null,
   touch:touch.includes('aria-label="跳追"'),regularJump:touch.includes('aria-label="跳跃"')};
 };
 let choose=-1,follow=-1;
 try{
  key(0,'KeyD',true);key(0,'KeyW',true);
  for(let i=0;i<=125;i++){
   if(i===21)key(i,'KeyW',false);if(i===50)key(i,'KeyD',false);
   if(i===34&&name!=='no-light')key(i,'KeyJ',true);
   if(i===choose&&(name==='chase'||name==='stop')){key(i,'KeyJ',false);if(name==='chase')tap(i,'Space');}
   if(i===follow&&name==='chase')tap(i,'KeyJ');
   sim.update(1/60,io.sample());const f=sim.snapshot;
   const e=sim.drainEvents();events.push(...e.map(v=>[i,v] as [number,CombatEvent]));runtime.handleCombat(e,1/60,0,f);
   if(choose<0&&e.some(v=>v.type==='hit'&&v.moveId==='ground_4'&&v.targetId==='path/mob0')){choose=i+1;render(i);}
   if(follow<0&&e.some(v=>v.type==='action'&&v.moveId==='jump'&&v.phase==='chase')){follow=i+1;render(i);}
   if(f.groundLesson)lesson.set(i,f.groundLesson);
   world.push([i,f.time,f.player.x,f.player.y,f.player.z,f.player.hp,f.player.action?.id,f.enemies.map(a=>[a.uid,a.x,a.y,a.z,a.hp,a.dead])]);
   if([33,34,77,78,82,87,92,119].includes(i)||f.groundLesson==='miss'&&!Object.values(parts).some(v=>(v as {lesson?:string}).lesson==='miss'))render(i);
  }
 }finally{io.dispose();sim.dispose();}
 const arm={name,edges,world,events,lesson:lesson.size?[...lesson]:[],parts};traces.push(arm);return arm;
}
afterEach(()=>{runtime.training=false;runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.attachScene('Title',()=>{});runtime.setScreen('title');runtime.campaign=null;});
const parts=(r:ReturnType<typeof drive>,i:number)=>r.parts[i] as {viewTime:number;sameStep:boolean;lesson?:string;hud:string|null;touch:boolean;regularJump:boolean};
const relevant=(r:ReturnType<typeof drive>,t:number,from:string,type:string)=>r.events.filter(([i,e])=>i>=t&&e.moveId===from&&e.type===type)
 .map(([i,e])=>[i,e.targetId,e.amount,e.phase]);
describe('第一战现场读到真实挑空与出手，而非通用教程',()=>{
 it('同一第四刀实际给出跳追，照做可当场空杀；持J和按兵不动分流',()=>{
  const a=drive('chase'),b=drive('hold'),c=drive('stop');
  expect(a.world.slice(0,82)).toEqual(b.world.slice(0,82));expect(a.world.slice(0,82)).toEqual(c.world.slice(0,82));
  for(const x of [a,b,c])expect(relevant(x,81,'ground_4','hit')[0]).toEqual([81,'path/mob0',27,undefined]);
  expect(relevant(a,82,'jump','action')).toContainEqual([94,undefined,undefined,'chase']);
  expect(relevant(a,82,'air_1','hit')).toEqual([[100,'path/mob0',24,undefined]]);
  expect(relevant(a,82,'air_1','kill')).toEqual([[100,'path/mob0',undefined,undefined]]);
  expect(relevant(b,82,'riposte','hit')).toEqual([[106,'path/mob0',24,undefined]]);
  expect(relevant(b,82,'ground_5','hit')).toEqual([]);expect(relevant(b,82,'ground_6','hit')).toEqual([]);
  expect(c.events.some(([i,e])=>i>81&&e.targetId==='path/mob0'&&e.type==='kill')).toBe(false);
  expect(parts(a,34).lesson).toBeUndefined();expect(parts(a,34).touch).toBe(false);
  expect(parts(a,81).touch).toBe(!before);
  if(!before){
   expect(parts(a,81)).toMatchObject({sameStep:true,lesson:'chase',touch:true,regularJump:false});
   expect(parts(a,81).hud).toContain('空格追，再接 J');
   expect(parts(a,94)).toMatchObject({sameStep:true,touch:false,regularJump:true});
   const miss=Object.values(a.parts).find(v=>(v as {lesson?:string}).lesson==='miss') as {hud:string;sameStep:boolean;touch:boolean};
   expect(miss).toBeDefined();expect(miss.hud).toContain('空挥 · 先对齐再轻击');expect(miss.sameStep).toBe(true);expect(miss.touch).toBe(false);
   expect(a.lesson.some(([n,l])=>n<81&&l==='link')).toBe(true);
  }
 });
 it('只给正式首房。移动和空按不会装成挑空，训练副本虽真挑也不刷教学提示',()=>{
  const no=drive('no-light'),limited=drive('practice');
  expect(no.events.some(([,e])=>e.actorId==='player'&&e.moveId?.startsWith('ground_'))).toBe(false);
  expect(Object.values(no.parts).every(v=>!(v as {touch:boolean}).touch)).toBe(true);
  expect(relevant(limited,81,'ground_4','hit')[0]).toEqual([81,'path/mob0',27,undefined]);
  expect(parts(limited,81).touch).toBe(false);
 });
});
afterAll(()=>{const path=process.env.ASHEN_FIRST_GROUND_TRACE;if(path)writeFileSync(path,JSON.stringify(traces)+'\n');});
