/** Real first-clear archive -> lawful Market entry -> actual C/Needle input and
 * actual enemies. Immediate HUD state is checked without waiting 90ms, and
 * markup is server-side (not raster layout or human reaction evidence). */
import {afterAll,afterEach,describe,expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import {HUD} from '../../src/ui/HUD';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-mage-greyharbor-mirror-choice.raw.json',import.meta.url),'utf8');
const SHA='e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591';
const mode=process.env.ASHEN_MIRROR_PARENT==='1',results:unknown[]=[];
type Spec={title:string;walk:number;depth:number;cast:number;answer?:number;button?:'E'|'V';manual?:boolean;place?:'swap'|'empty';noCast?:boolean};
const line={walk:13,depth:18,cast:105},pressure={walk:136,depth:-45,cast:305};
const inputs=({walk,depth,cast,answer,button='E',manual=false,place,noCast=false}:Spec)=>{
 expect(createHash('sha256').update(raw).digest('hex')).toBe(SHA);
 const c=new Campaign(JSON.parse(raw),null);
 expect(c.state.classId==='mage'&&c.state.quests.q1==='complete'&&c.state.level===4).toBe(true);
 expect(c.learn('ice_mirror',4)).toBe(true);
 if(place==='swap')expect(c.equipSkill('rime_bolt',5)).toBe(true);
 if(place==='empty')expect(c.equipSkill(null,1)).toBe(true);
 c.setSettings({effects:false,muted:true});
 const at=c.currentTown().peoplePositions.scribe;c.setTownPosition(at.x,at.y);
 expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower')).toBe(true);
 expect(c.currentRoom()?.key).toBe('market');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:'standard',seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const io=new InputController(new EventTarget() as Window),edges:unknown[]=[],rows=[],events:Array<[number,CombatEvent]>=[],
  phaseByStep:Array<[number,string|null,string|null,string|null,number,number]>=[],rendered:Record<number,string>={};
 runtime.campaign=c;runtime.bindCombat(sim);runtime.attachScene('Dungeon',()=>{});runtime.setScreen('play');
 const depthKey=depth>0?'KeyS':'KeyW';
 const key=(t:number,k:string,b:boolean)=>{io.setKey(k,b);edges.push([t,k,b]);},tap=(t:number,k:string)=>{key(t,k,true);key(t,k,false);};
 const watch=new Set([cast-1,cast,cast+6,cast+7,cast+8,cast+13,cast+15,cast+16,cast+140]);
 try{
  key(0,'KeyD',true);key(0,depthKey,true);
  for(let t=0;t<cast+150;t++){
   if(t===walk)key(t,'KeyD',false);if(t===Math.abs(depth))key(t,depthKey,false);
   if(!noCast&&t===cast)tap(t,'KeyC');
   if(t===answer){if(manual)key(t,'KeyD',true);tap(t,'Key'+button);if(!manual)key(t,'KeyD',true);key(t,'KeyD',false);}
   sim.update(1/60,io.sample());const fresh=sim.drainEvents(),f=sim.snapshot;
   runtime.handleCombat(fresh,1/60,0,f);
   const ui=runtime.getSnapshot(),p=f.player;
   events.push(...fresh.map(e=>[t,e] as [number,CombatEvent]));
   rows.push([t,f.time,p.x,p.y,p.hp,p.mana,p.statuses.ward||0,p.statuses.wardTime||0,p.action?.id,f.enemies.map(e=>[e.uid,e.x,e.y,e.hp])]);
   phaseByStep.push([t,f.mirrorCounter??null,ui.combat?.mirrorCounter??null,ui.mirrorSpentUntil?'spent':null,f.time,ui.combat?.time??0]);
   if(watch.has(t)){
    // Read exactly what the renderer can see on snapshot publication. A
    // plain status timer still uses the normal (explicit) view refresh.
    if(mode||!f.mirrorCounter&&!fresh.some(e=>e.phase==='mirror-counter'))runtime.publish();
    rendered[t]=renderToStaticMarkup(createElement(HUD,{view:runtime.getSnapshot(),nativeCombat:false})).match(/<div class="ward-readout".*?<\/div>/)?.[0]??'';
   }
  }
 }finally{io.dispose();sim.dispose();}
 return {edges,rows,events,phaseByStep,rendered};
};
function record(spec:Spec){const data=inputs(spec);results.push({spec,...data});return data;}
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.attachScene('Title',()=>{});runtime.setScreen('title');runtime.campaign=null;});
describe('真实反击选择能在动作中被读到，消耗和命中仍沿原规则',()=>{
 it('真C才提示，满挡精确该拍变为可选，提前换针才显示舍壳',()=>{
  const s=record({title:'close cast and real follow',...line,answer:113,manual:true});
  const at=(t:number)=>s.phaseByStep[t];
  expect(s.events.filter(([,e])=>e.phase==='ward-absorb').map(([t,e])=>[t,e.amount])).toEqual([[112,17.6]]);
  expect(s.events.filter(([,e])=>e.phase==='mirror-counter').map(([t,e])=>[t,Math.round(100*e.amount!)/100])).toEqual([[113,40.8]]);
  expect(s.events.filter(([,e])=>e.type==='hit'&&e.moveId==='rime_bolt').map(([t,e])=>[t,e.targetId,e.amount]))
   .toEqual([[118,'market/mob0',23],[142,'market/mob1',50],[168,'market/mob2',50]]);
  if(mode){expect(Object.values(s.rendered).every(html=>!html.includes('data-mirror-counter'))).toBe(true);return;}
  expect(at(104)[1]).toBeNull();
  expect(at(105).slice(1,3)).toEqual(['prepare','prepare']);
  expect(at(111).slice(1,3)).toEqual(['prepare','prepare']);
  expect(at(112).slice(1,3)).toEqual(['ready','ready']);
  expect(at(113).slice(1,4)).toEqual([null,null,'spent']);
  for(const t of [105,112,113])expect(at(t)[4]).toBe(at(t)[5]); // immediate, no publishFrame
  expect(s.rendered[105]).toContain('满挡后 ←/→＋E');
  expect(s.rendered[112]).toContain('松方向保盾');
  expect(s.rendered[113]).toContain('已舍霜壳');
  expect(s.rendered[113]).not.toContain('data-ward-pool');
  expect(s.rendered[113]).not.toContain('霜镜已吸收');
  expect(s.rendered[245]).not.toContain('data-mirror-counter');
 });
 it('空放未挡、预输入、未装针不显示可反击；换V映射精确只提示V',()=>{
  const none=record({title:'no paid mirror',...line,noCast:true});
  const pre=record({title:'early key before the catch',...line,answer:112,manual:true});
  const miss=record({title:'interrupted before creation',...line,cast:109});
  const off=record({title:'no mapped Needle',...line,place:'empty'});
  const remap=record({title:'Needle moved to V',...line,place:'swap',button:'V',answer:113,manual:true});
  expect(pre.events.some(([,e])=>e.phase==='mirror-counter')).toBe(false);
  expect(miss.events.some(([,e])=>e.phase==='ward-absorb')).toBe(false);
  expect(off.events.some(([,e])=>e.phase==='ward-absorb')).toBe(true);
  expect(remap.events.some(([,e])=>e.phase==='mirror-counter')).toBe(true);
  if(!mode){
   for(const a of [none,miss,off])expect(a.phaseByStep.every(([,p])=>p!=='ready')).toBe(true);
   expect(off.phaseByStep.every(([,p])=>p===null)).toBe(true);
   expect(remap.rendered[112]).toContain('←/→＋V 抢先');
   expect(pre.phaseByStep[112][1]).toBeNull();
   expect(pre.rendered[120]).toContain('data-ward-pool');
   expect(pre.rendered[120]).not.toContain('data-mirror-counter');
  }
 });
 it('分散伏兵时保持护壳更值，等到普通取消绝不误显示已卖壳',()=>{
  const keep=record({title:'mixed threat keep remaining shield',...pressure,answer:313});
  const sell=record({title:'mixed threat spend and miss',...pressure,answer:313,manual:true});
  const hp=(v:typeof keep)=>v.events.filter(([,e])=>e.type==='hit'&&e.targetId==='player').map(([t,e])=>[t,e.moveId,e.amount]);
  expect(hp(keep)).toEqual([[424,'moth-0',2]]);
  expect(hp(sell)).toEqual([[381,'censer-0',25],[428,'moth-0',20]]);
  if(!mode){
   expect(keep.rendered[312]).toContain('data-mirror-counter="ready"');
   expect(keep.rendered[320]).toContain('data-ward-pool');
   expect(keep.rendered[320]).not.toContain('已舍霜壳');
   expect(sell.rendered[313]).toContain('已舍霜壳');
  }
 });
});
afterAll(()=>{const dir=process.env.ASHEN_MIRROR_TRACE;if(dir)writeFileSync(dir,JSON.stringify(results)+'\n');});
