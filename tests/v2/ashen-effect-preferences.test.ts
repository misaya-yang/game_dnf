import {Children,createElement,isValidElement,type ReactElement,type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import type {CombatEvent} from '../../src/shared/types';
import {Panels} from '../../src/ui/Panels';
import {SkillEffectsSettings} from '../../src/ui/SkillEffectsSettings';

function storage(){
 const m=new Map<string,string>();let n=0;
 return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);n++;},writes:()=>n};
}
type Props={'data-effect-choice'?:'full'|'reduced';onClick?:()=>void;children?:ReactNode};
function button(node:ReactNode,mode:Props['data-effect-choice']):ReactElement<Props>|undefined{
 if(!isValidElement<Props>(node))return undefined;
 if(node.type==='button'&&node.props['data-effect-choice']===mode)return node;
 for(const child of Children.toArray(node.props.children)){const found=button(child,mode);if(found)return found;}
}
function press(campaign:Campaign,mode:Props['data-effect-choice'],preview=false){
 const selected=button(SkillEffectsSettings({campaign,preview}),mode);
 expect(selected).toBeDefined();selected!.props.onClick!();
}
function attach(name:string){runtime.attachScene(name,attach);}
const show=()=>renderToStaticMarkup(createElement(Panels,{view:runtime.getSnapshot()}));
afterEach(()=>{
 if(runtime.training)runtime.leaveTraining();
 runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.attachScene('Title',()=>{});runtime.setScreen('title');
 vi.unstubAllGlobals();
});

it('真实Pause界面两态可见，精简明确择入，不混用减闪，重按当前模式不重复写',()=>{
 const disk=storage();vi.stubGlobal('localStorage',disk);Campaign.newGame('mage','standard',disk);
 runtime.attachScene('Title',attach);runtime.setScreen('title');runtime.continue();runtime.openPanel('pause');
 const c=runtime.campaign!,before=c.state.settings,rev=c.state.revision,w=disk.writes();
 expect(before).toEqual({effects:true,reducedFlash:true,reducedShake:false,muted:false});
 const full=show();
 expect(full).toContain('data-effect-choice="full" aria-pressed="true"');
 expect(full).toContain('data-effect-choice="reduced" aria-pressed="false"');
 expect(full).toContain('data-skill-effects="full"');
 expect(full).toContain('城镇没有目标，可去演武场看命中特效');
 expect(full).toContain('减轻闪光独立设置');
 press(c,'full');
 expect([disk.writes(),c.state.revision]).toEqual([w,rev]);
 press(c,'reduced');
 expect([disk.writes(),c.state.revision]).toEqual([w+1,rev+1]);
 const reduced=show();
 expect(reduced).toContain('data-effect-choice="reduced" aria-pressed="true"');
 expect(reduced).toContain('data-skill-effects="reduced"');
 expect(reduced).toContain('敌招预警仍显示');
 expect(c.state.settings).toEqual({...before,effects:false});
 const saved=Campaign.load(disk)!;
 expect(saved.state.settings).toEqual({...before,effects:false});
 expect(saved.state.quests).toEqual(c.state.quests);expect(saved.state.inventory).toEqual(c.state.inventory);
 press(c,'full');
 expect(Campaign.load(disk)!.state.settings).toEqual(before);
});

it('独立演武可试简化/完整，但不把试验写回正式选择',()=>{
 const disk=storage();vi.stubGlobal('localStorage',disk);Campaign.newGame('swordsman','standard',disk);
 runtime.attachScene('Title',attach);runtime.setScreen('title');runtime.continue();
 const origin=runtime.campaign!,prefs={effects:false,reducedFlash:false,reducedShake:true,muted:true};
 origin.setSettings(prefs);
 const previous=disk.getItem(SAVE_KEY),writes=disk.writes();
 runtime.startTraining('swordsman');runtime.openPanel('pause');
 const practice=runtime.campaign!;
 expect(practice).not.toBe(origin);expect(show()).toContain('演武调整不写入正式档');
 expect(practice.state.settings).toEqual(prefs);expect(practice.state.settings).not.toBe(origin.state.settings);
 expect(show()).toContain('data-effect-choice="reduced" aria-pressed="true"');
 expect(disk.writes()).toBe(writes);
 press(practice,'full',true);
 practice.setSettings({reducedFlash:true,reducedShake:false,muted:false});
 expect(practice.state.settings).toEqual({effects:true,reducedFlash:true,reducedShake:false,muted:false});
 expect(disk.getItem(SAVE_KEY)).toBe(previous);
 runtime.leaveTraining();
 expect(runtime.campaign).toBe(origin);
 expect(origin.state.settings).toEqual(prefs);
 expect(disk.writes()).toBe(writes);
 expect(disk.getItem(SAVE_KEY)).toBe(previous);
});

it('title practice deliberately retains its defaults and does not load or alter a different formal save',()=>{
 const disk=storage();vi.stubGlobal('localStorage',disk);
 Campaign.newGame('mage','standard',disk).setSettings({effects:false,reducedFlash:false,reducedShake:true,muted:true});
 const saved=disk.getItem(SAVE_KEY),writes=disk.writes();
 runtime.campaign=null;runtime.attachScene('Title',attach);runtime.setScreen('title');
 runtime.startTraining('mage');
 expect(runtime.campaign!.state.settings).toEqual({effects:true,reducedFlash:true,reducedShake:false,muted:false});
 expect(runtime.leaveTraining()).toBe(true);expect(runtime.getSnapshot().screen).toBe('title');expect(runtime.campaign).toBeNull();
 expect(disk.getItem(SAVE_KEY)).toBe(saved);expect(disk.writes()).toBe(writes);
});

function lift(room:boolean,mode:'full'|'reduced'){
 const c=Campaign.newGame('swordsman','standard',null);press(c,mode);
 if(room){expect(c.acceptQuest('q1','keeper')&&c.enterDungeon('rootcourt')).toBe(true);}
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room?1280:c.currentTown().width,
  difficulty:c.state.difficulty,spawn:room?{x:176,y:445}:c.state.townPosition,seed:c.state.runCounter+17});
 const p=sim.player,io=new InputController(new EventTarget() as Window);
 const timeline:Array<CombatEvent&{tick:number}>=[],frames:unknown[]=[];
 let cost=0,cool=0;
 try{
  if(room)io.setKey('KeyD',true);
  for(let t=0;t<110;t++){
   if(t===36){io.setKey('KeyD',false);io.setKey('KeyE',true);io.setKey('KeyE',false);}
   const before=p.stamina;sim.update(1/60,io.sample());
   if(t===36){cost=before-p.stamina;cool=p.cooldowns.sky_break;}
   timeline.push(...sim.drainEvents().map(v=>({...v,tick:t})));
   frames.push([p.hp,p.stamina,p.x,p.y,p.z,p.action?.id,sim.enemies.map(e=>[e.x,e.y,e.z,e.hp])]);
  }
 }finally{sim.dispose();io.dispose();}
 return {timeline,frames,cost,cool};
}

it('同一真实E：城镇扣费可挥招，但没目标就无真击中、无追升；进首战两模式同为真40、同行为',()=>{
 const town=lift(false,'full'),full=lift(true,'full'),less=lift(true,'reduced');
 expect([town.cost,town.cool,full.cost,full.cool]).toEqual([16,4.5,16,4.5]);
 expect(town.timeline).toContainEqual(expect.objectContaining({actorId:'player',moveId:'sky_break',phase:'strike'}));
 expect(town.timeline.some(e=>e.type==='hit'||e.phase==='chase')).toBe(false);
 expect(full.timeline.find(e=>e.type==='hit'&&e.moveId==='sky_break')).toMatchObject({tick:43,amount:40,targetId:'path/mob0',data:{impact:'launch'}});
 expect(full.timeline.find(e=>e.type==='action'&&e.phase==='chase')).toMatchObject({tick:43,moveId:'sky_break'});
 expect(less).toEqual(full);
});
