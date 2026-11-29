import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import type {CombatEvent} from '../../src/shared/types';
import {HUD} from '../../src/ui/HUD';

const raw={
 swordsman:{name:'first-rootcourt-path-entry',sha:'c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26'},
 mage:{name:'first-mage-path-explicit-aim',sha:'ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364'},
};
type Player=keyof typeof raw;
type Edge=readonly [number,string,boolean];
const tap=(t:number,k:string):Edge[]=>[[t,k,true],[t,k,false]];
const state=(job:Player)=>{const {name,sha}=raw[job],file=readFileSync(new URL('./fixtures/'+name+'.raw.json',import.meta.url),'utf8');
 expect(createHash('sha256').update(file).digest('hex')).toBe(sha);return new Campaign(JSON.parse(file),null);};
const hud=(nativeCombat=false)=>renderToStaticMarkup(createElement(HUD,{view:runtime.getSnapshot(),nativeCombat}));
const plate=(html:string)=>html.match(/<span class="opening-read"[\s\S]*?<\/p>/)?.[0]||'';
function setup(c:Campaign,scene:string){
 const sim=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()?.width||1280,difficulty:c.state.difficulty,
  enemies:c.spawns(),seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const cp=c.checkpoint();if(cp)sim.restore(cp);
 runtime.campaign=c;runtime.bindCombat(sim);runtime.attachScene(scene,()=>{});runtime.setScreen('play');
 return sim;
}
function drive(job:Player,edges:Edge[],scene='Dungeon',training=false,campaign=state(job)){
 const c=campaign,sim=setup(c,scene),k=new InputController(new EventTarget() as Window);
 runtime.training=training;runtime.publish();
 const initial=hud(),native=hud(true),events:Array<CombatEvent&{sample:number}>=[],tape:unknown[]=[];
 let danger='',charge='',cost:number|undefined,proof:unknown;
 try{
  for(let i=0;i<275;i++){
   for(const [n,key,b] of edges)if(n===i)k.setKey(key,b);
   const st=sim.player.stamina,f=k.sample();
   sim.update(1/60,f);const fresh=sim.drainEvents();
   if(fresh.some(e=>e.type==='action'&&e.moveId==='cinder_slash'&&e.phase==='start'))cost=st-sim.player.stamina;
   events.push(...fresh.map(e=>({...e,sample:i})));
   const snap=sim.snapshot,p=snap.player;
   const h=snap.enemies.find(e=>e.definitionId==='thornhound');
   // The next normal HUD delivery only reads actor state and must not affect combat.
   runtime.handleCombat(fresh,1/60,0,snap);runtime.publish();
   if(!danger&&h?.action?.id==='thornhound-0'&&h.action.phase==='startup'){danger=hud();proof={sample:i,id:h.action.id,phase:h.action.phase};}
   if(!charge&&p.action?.id==='sword_charge')charge=hud();
   tape.push([p.x,p.y,p.hp,p.stamina,p.mana,p.action?.id,snap.time,snap.enemies.map(e=>[e.uid,e.hp,e.x,e.y,e.dead])]);
  }
  return {initial,native,events,charge,danger,proof,tape,cost};
 }finally{k.dispose();sim.dispose();}
}
afterEach(()=>{runtime.training=false;runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.campaign=null;
 runtime.attachScene('Title',()=>{});runtime.setScreen('title');});
const strike=(r:ReturnType<typeof drive>,id:string)=>r.events.filter(v=>v.type==='hit'&&v.actorId==='player'&&v.moveId===id);
const ready=[[0,'KeyD',true],[0,'KeyW',true],[1,'KeyW',false],[37,'KeyD',false]] as const;

it('剑士真档：F 在近刀外能中，真 J 命中再 Q 少付三气，没有覆盖抱锋和后续近身读数',()=>{
 const ranged=drive('swordsman',tap(0,'KeyF')),hit=drive('swordsman',[...ready,...tap(37,'KeyJ'),...tap(41,'KeyQ')]);
 const plain=drive('swordsman',[...ready,...tap(48,'KeyQ')]);
 expect(plate(ranged.initial)).toContain('开局招式');
 expect(plate(ranged.initial)).toContain('<kbd>F</kbd>一线潮 <small>同线打远</small>');
 expect(plate(ranged.initial)).toContain('<kbd>Q</kbd>余烬斩 <small>轻击中后接</small>');
 expect(plate(ranged.native)).toContain('一线潮 <small>同线打远</small>');
 expect(plate(ranged.native)).not.toContain('<kbd>F</kbd>');
 expect(ranged.events.find(e=>e.moveId==='reed_wave'&&e.phase==='start')).toMatchObject({sample:0,x:176});
 expect(strike(ranged,'reed_wave')[0]).toMatchObject({targetId:'path/mob0'});
 expect(strike(hit,'ground_1')[0]).toMatchObject({sample:40,amount:23});
 expect(strike(hit,'cinder_slash')[0]).toMatchObject({sample:58,amount:53,targetId:'path/mob0'});
 expect([hit.cost,plain.cost]).toEqual([11,14]);
 const charge=drive('swordsman',[[0,'KeyI',true]]);
 expect(charge.charge).toContain('charge-readout');expect(plate(charge.charge)).toBe('');
});

it('法师真档：冰针命中才把霜给雷；真棘犬蓄扑才亮警提示',()=>{
 const primed=drive('mage',[...tap(0,'KeyE'),...tap(38,'KeyR')]),plain=drive('mage',tap(38,'KeyR'));
 expect(plate(primed.initial)).toContain('<kbd>E</kbd>凝霜针 <small>直射留霜 / ↑↓布冰栏</small>');
 expect(plate(primed.initial)).toContain('<kbd>R</kbd>叩星电 <small>接霜电击</small>');
 expect(plate(plain.initial)).not.toContain('data-opening-pounce');
 expect(plain.proof).toMatchObject({id:'thornhound-0',phase:'startup'});
 expect(plate(plain.danger)).toContain('开局招式');
 expect(plate(plain.danger)).not.toContain('data-opening-pounce');
 expect(plate(plain.danger)).not.toContain('走出扑线');
 expect(strike(primed,'rime_bolt')[0]).toMatchObject({targetId:'path/mob0'});
 expect(primed.events.find(e=>e.moveId==='spark_chain'&&e.phase==='arc')?.data?.primed).toBe(true);
 expect(plain.events.find(e=>e.moveId==='spark_chain'&&e.phase==='arc')?.data?.primed).toBe(false);
});

it('不在练习场借用首场指令，且换槽/拆槽只能提示仍存在的技能',()=>{
 const c=state('mage');expect(c.equipSkill('rime_bolt',5)).toBe(true);expect(c.equipSkill(null,2)).toBe(true);
 const changed=drive('mage',[],'Dungeon',false,c);
 expect(plate(changed.initial)).toContain('<kbd>V</kbd>凝霜针');expect(plate(changed.initial)).not.toContain('叩星电');
 expect(plate(drive('mage',[],'Training',true).initial)).toBe('');
});
it('普通初始守火庭只把既有接取提示说清，不凭显示改变任务',()=>{
 const c=Campaign.newGame('swordsman','standard',null),sim=setup(c,'Town');
 try{
  expect(hud()).toContain('走到璃灯身边，按 G 接委托');expect(hud(true)).toContain('点「交互」接委托');
  expect(c.missionStatus('q1')).toBe('available');expect(c.state.run).toBeNull();expect(hud()).not.toContain('data-opening-read');
 }finally{sim.dispose();}
});
