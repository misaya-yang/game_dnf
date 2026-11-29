import {afterEach,expect,it,vi} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime,type SceneBridge} from '../../src/game/Runtime';
import {LightChainPractice,lightChainGuard,lightChainSpawns} from '../../src/game/scenes/lightChainPractice';
import {Panels} from '../../src/ui/Panels';
import {SAVE_KEY} from '../../src/save/storage';
import type {CombatEvent} from '../../src/shared/types';

function start(id:'swordsman'|'mage'='swordsman'){
 const data=new Map<string,string>(),store={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}};
 vi.stubGlobal('localStorage',store);
 Campaign.newGame(id,'standard',store);
 const queued:string[]=[];
 const nav=(name:string)=>{queued.push(name);};
 const bridge:SceneBridge={checkpoint:()=>{},interact:()=>{},reset:()=>runtime.navigate('Training')};
 const attach=(name:string)=>runtime.attachScene(name,nav,bridge);
 const arrive=(name:string)=>{expect(queued.shift()).toBe(name);attach(name);};
 attach('Title');runtime.setScreen('title');runtime.continue();arrive('Town');
 return {queued,arrive,store,formal:runtime.campaign!};
}
const panel=()=>renderToStaticMarkup(createElement(Panels,{view:runtime.getSnapshot()}));
afterEach(()=>{
 if(runtime.input)runtime.dispose();
 if(runtime.training)runtime.leaveTraining();
 runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.attachScene('Title',()=>{});
 runtime.setScreen('title');vi.unstubAllGlobals();
});

it('剑士城镇一键进本练习，T 从同一真实入口复位；旧演武和正式存档保持独立',()=>{
 const win=new EventTarget(),doc=new EventTarget();
 vi.stubGlobal('window',win);vi.stubGlobal('document',doc);
 runtime.initialize();
 const {queued,arrive,store,formal}=start();
 const raw=store.getItem(SAVE_KEY);
 runtime.openPanel('pause');expect(panel()).toContain('data-light-chain-practice=""');
 expect(runtime.startLightChainPractice()).toBe(true);expect(runtime.startLightChainPractice()).toBe(false);
 arrive('Training');expect(runtime.practiceLightChain).toBe(true);expect(runtime.practiceDrill).toBe(false);
 expect(runtime.campaign).not.toBe(formal);expect(runtime.campaign?.state.classId).toBe('swordsman');
 runtime.input!.setKey('KeyT',true);runtime.input!.setKey('KeyT',false);
 expect(queued).toEqual(['Training']);arrive('Training');expect(runtime.practiceLightChain).toBe(true);
 expect(store.getItem(SAVE_KEY)).toBe(raw);
 runtime.openPanel('pause');
 expect(runtime.equipPracticeDrill()).toBe(true);arrive('Training');
 expect([runtime.practiceLightChain,runtime.practiceDrill]).toEqual([false,true]);
 runtime.openPanel('pause');expect(runtime.startLightChainPractice()).toBe(true);arrive('Training');
 expect([runtime.practiceLightChain,runtime.practiceDrill]).toEqual([true,false]);
 expect(runtime.leaveTraining()).toBe(true);arrive('Town');
 expect([runtime.practiceLightChain,runtime.practiceDrill]).toEqual([false,false]);
 expect(runtime.campaign).toBe(formal);expect(store.getItem(SAVE_KEY)).toBe(raw);
});

it('法师或正式战斗不会看到按钮、不会被偷切演武或新状态',()=>{
 const {formal,arrive,queued}=start('mage');
 runtime.openPanel('pause');expect(panel()).not.toContain('data-light-chain-practice');
 expect(runtime.startLightChainPractice()).toBe(false);
 runtime.closePanel();
 expect(formal.switchClass('swordsman')).toBe(true);expect(formal.acceptQuest('q1','keeper')).toBe(true);
 runtime.openMap();arrive('WorldMap');runtime.enterDungeon('rootcourt','standard');arrive('Dungeon');
 expect(runtime.campaign?.state.route).toBe('dungeon');
 runtime.openPanel('pause');expect(panel()).not.toContain('data-light-chain-practice');
 expect(runtime.startLightChainPractice()).toBe(false);expect(queued).toEqual([]);
});

function play(depth=0,ticks=105,show=true){
 const campaign=Campaign.newGame('swordsman','standard',null),k=new InputController(new EventTarget() as Window);
 const s=new CombatSystem({player:campaign.getLoadout(true),enemies:lightChainSpawns(),width:1520,difficulty:'standard',
   spawn:{x:176,y:445},training:true,seed:campaign.state.runCounter+17});
 const events:Array<CombatEvent&{tick:number}>=[],frames:unknown[]=[],w=new LightChainPractice();
 try{
  k.setKey('KeyD',true);if(depth)k.setKey('KeyS',true);
  for(let t=0;t<ticks;t++){
   if(depth&&t===depth)k.setKey('KeyS',false);
   if(t===26){k.setKey('KeyD',false);k.setKey('KeyJ',true);}
   s.update(1/60,k.sample());const batch=s.drainEvents();
   if(show)w.consume(batch);
   events.push(...batch.map(e=>({...e,tick:t})));
   frames.push([s.snapshot.time,s.player.x,s.player.y,s.player.hp,s.player.stamina,s.enemies.map(e=>[e.x,e.y,e.hp,e.poise])]);
  }
 }finally{k.dispose();s.dispose();}
 return {w,events,frames};
}
const contacts=(x:ReturnType<typeof play>)=>x.events.filter(e=>e.type==='hit'&&e.targetId===lightChainGuard&&e.moveId?.startsWith('ground_'));
const hitsTaken=(x:ReturnType<typeof play>)=>x.events.filter(e=>e.type==='hit'&&e.targetId==='player');

it('普通敌的真实盾挡和第六刀破盾各异；打开读数不改双方任意一拍',()=>{
 expect(lightChainSpawns()).toEqual([{id:lightChainGuard,definition:content.enemies.rootguard,x:416,y:445,pack:0}]);
 expect(lightChainSpawns()[0].definition).toBe(content.enemies.rootguard);
 const a=play(),plain=play(0,105,false);
 expect([a.events,a.frames]).toEqual([plain.events,plain.frames]);
 expect(contacts(a).map(e=>[e.tick,e.moveId,e.amount,e.data?.impact])).toEqual([
   [29,'ground_1',8,'guard'],[42,'ground_2',9,'guard'],[54,'ground_3',10,'guard'],
   [70,'ground_4',10,'guard'],[85,'ground_5',11,'guard'],[103,'ground_6',13,'break'],
 ]);
 expect(hitsTaken(a)).toEqual([]);
 expect(a.w.beats).toEqual(['guard','guard','guard','guard','guard','break']);
 expect(a.w.text()).toContain('探锋 挡　回刃 挡　贯步 挡　挑烬 挡　回环 挡　断誓 破　实伤 61');
 const later=play(0,152);expect(later.w.text()).toContain('上轮　探锋 挡');
 expect(later.w.previous).toContain('断誓 破　实伤 61'); // later riposte is not counted as a seventh beat
});

it('同样六次真出招，错深度仍在结果中留两次挥空、不给虚假破盾',()=>{
 const a=play(20,121),wrong=contacts(a);
 expect(a.events.filter(e=>e.type==='action'&&e.actorId==='player'&&e.phase==='start').map(e=>e.moveId))
  .toEqual(['ground_1','ground_2','ground_3','ground_4','ground_5','ground_6']);
 expect(wrong.map(e=>e.moveId)).toEqual(['ground_2','ground_4','ground_5','ground_6']);
 expect(hitsTaken(a).map(e=>e.amount)).toEqual([23]);
 expect(a.w.beats).toEqual(['miss','guard','miss','guard','guard','hit']);
 expect(a.w.text()).toContain('断誓 中');expect(a.w.text()).not.toContain('断誓 破');
});
