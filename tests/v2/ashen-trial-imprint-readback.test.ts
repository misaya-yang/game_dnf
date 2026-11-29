/** Source A/B proof uses complete earned quest bytes and actual input/controller/combat.
 * View checks are server-side, not browser or physical device evidence. */
import {afterAll,afterEach,describe,expect,it} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import type {RootImprintId} from '../../src/domain/types';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import type {CombatEvent} from '../../src/shared/types';
import {HUD} from '../../src/ui/HUD';
import {Results} from '../../src/ui/Results';

const pre=process.env.ASHEN_ROOT_TRIAL_OLD==='1';
const proof:unknown[]=[];
const fixtures=[
 {hero:'swordsman',file:'sword',sha:'b117679cfc921a95d14c76b5f59e26e5dddede283111b47bbc52cc45dbc53f95',
  imprint:'pursuit',key:'KeyK',guardFrame:171,jFrame:179,hint:'K → J',cue:'追灯印已追步。',lack:'未记录折枝印连中',skills:['ember_hook','swallow_blades']},
 {hero:'mage',file:'mage',sha:'d5473ace330851ae019f614c38e395e8a6c536cffd914a27d3d31785493919c2',
  imprint:'counter',key:'KeyL',guardFrame:175,jFrame:187,hint:'L → J',cue:'折枝印已连中旁敌。',lack:'未记录追灯印追步',skills:['kiln_fan','ice_mirror']},
] as const;
type Profile=(typeof fixtures)[number];
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
function setup(f:Profile,choice:RootImprintId|null){
 let disk=readFileSync(new URL('./fixtures/equip-growth-'+f.file+'-greyharbor.raw.json',import.meta.url),'utf8');
 expect(sha(disk)).toBe(f.sha);
 const store={getItem:(key:string)=>key===SAVE_KEY?disk:null,setItem:(key:string,v:string)=>{if(key===SAVE_KEY)disk=v;}};
 const c=Campaign.load(store)!;expect(c.state.classId).toBe(f.hero);
 expect(c.missionStatus('q1')).toBe('complete');expect(c.state.clears.rootcourt).toBe(1);
 expect(c.travelTown('sanctuary')).toBe(true);
 const at=c.currentTown().peoplePositions.keeper;c.setTownPosition(at.x,at.y,true);
 if(choice)expect(c.chooseRootImprint(choice)).toBe(true);
 for(const [i,skill] of f.skills.entries()){expect(c.learn(skill)).toBe(true);expect(c.equipSkill(skill,4+i)).toBe(true);}
 expect(c.enterDungeon('rootcourt','standard')).toBe(true);
 return {c,store};
}
function mount(c:Campaign){
 const r=c.currentRoom()!;
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:r.width||1280,difficulty:c.state.difficulty,spawn:{x:176,y:445},seed:c.state.runCounter+17});
 if(c.checkpoint())sim.restore(c.checkpoint()!);
 runtime.campaign=c;runtime.bindCombat(sim);runtime.attachScene('Dungeon',()=>{});runtime.setScreen('play');
 return sim;
}
function hud(){return renderToStaticMarkup(createElement(HUD,{view:runtime.getSnapshot(),nativeCombat:true}));}
function result(c:Campaign){runtime.campaign=c;runtime.publish();return renderToStaticMarkup(createElement(Results,{view:runtime.getSnapshot()}));}
const combatBrief=(e:CombatEvent)=>[e.type,e.moveId,e.targetId,e.amount,e.phase,e.kind];
const stable=(c:Campaign)=>JSON.stringify([c.state.level,c.state.xp,c.state.runes,c.state.inventory,c.state.clears,c.state.claims,c.state.quests,c.state.run?.earned]);
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.attachScene('Title',()=>{});runtime.setScreen('title');runtime.campaign=null;});
describe('真正触发后才给一房试印回执，并把下一次可执行的选择告诉玩家',()=>{
 for(const f of fixtures)for(const use of [true,false])it(f.hero+' '+(use?'实触发':'另一印相同输入不触发'),()=>{
  const other=f.imprint==='pursuit'?'counter':'pursuit',choice=use?f.imprint:other,game=setup(f,choice);
  let c=game.c,sim=mount(c),io=new InputController(new EventTarget() as Window),held=new Set<string>();
  const opening=hud(),trace:unknown[]=[],inputs:Array<[number,string,boolean]>=[],player0=sim.player.hp,known0=stable(c),
   practice=[100,78],markers:unknown[]=[],fatal:number[]=[];
  expect(sim.enemies.map(e=>e.hp)).toEqual(practice);
  if(!pre){expect(opening).toContain('data-root-trial-hint="'+choice+'"');expect(opening).toContain(choice==='pursuit'?'K → J':'L → J');}
  else expect(opening).not.toContain('data-root-trial-hint');
  let t=0;
  function key(k:string,b:boolean){if(held.has(k)===b)return;io.setKey(k,b);if(b)held.add(k);else held.delete(k);inputs.push([t,k,b]);}
  function tap(k:string){key(k,true);key(k,false);}
  function step(){
   sim.update(1/60,io.sample());
   const ev=sim.drainEvents();
   for(const e of ev){
    if(e.type==='hit'||e.type==='kill'||e.type==='parry'||e.phase==='evade'||e.phase==='imprint-pursuit'||e.kind==='imprint-counter')trace.push([t,...combatBrief(e)]);
    if(e.actorId==='player'&&(e.phase==='imprint-pursuit'||e.kind==='imprint-counter'))markers.push([t,e.targetId,e.moveId]);
    if(e.type==='player-death')fatal.push(t);
   }
   runtime.handleCombat(ev,1/60,0,sim.snapshot);
  }
  let warmed='',coldBytes='';
  try{
   key('KeyD',true);
   for(;t<214;t++){
    if(t===52)key('KeyD',false);
    if(t===f.guardFrame)tap(f.key);
    if(t===f.jFrame)tap('KeyJ');
    step();
   }
   expect(markers).toEqual(use?f.imprint==='pursuit'?[[184,'path/mob1','pursuit']]:[[202,'path/mob0','counter']]:[]);
   const frontTrace=[...trace],frontInputs=[...inputs];
   function offensive(rows:unknown[]){return rows.map(x=>x as unknown[]).filter(x=>x[1]==='hit'&&x[3]!=='player').map(x=>[x[0],x[3],x[4]]);}
   expect(offensive(frontTrace)).toEqual(f.hero==='swordsman'?(use?[[185,'path/mob1',66]]:[])
    :use?[[202,'path/mob1',78],[202,'path/mob0',43]]:[[202,'path/mob1',78]]);
   warmed=hud();
   if(!pre&&use)expect(warmed).not.toContain('data-root-trial-hint');
   expect(c.saveCheckpoint(sim.checkpoint())).toBe(true);coldBytes=game.store.getItem(SAVE_KEY)!;
   c=Campaign.load(game.store)!;sim.dispose();io.dispose();io=new InputController(new EventTarget() as Window);held=new Set();
   sim=mount(c);
   if(!pre&&use)expect(hud()).not.toContain('data-root-trial-hint');
   let lastCast=-50;
   for(;t<3600&&!c.roomClear();t++){
    const p=sim.player;const e=sim.enemies.filter(z=>!z.dead).sort((a,b)=>Math.hypot(a.x-p.x,(a.y-p.y)*2)-Math.hypot(b.x-p.x,(b.y-p.y)*2))[0];
    expect(e).toBeDefined();const dx=e.x-p.x,dy=e.y-p.y,d=p.classId==='mage';
    const desired=dx>0?1:-1,close=Math.abs(dx)<(d?385:93)&&Math.abs(dy)<32;
    const moveX=Math.abs(dx)>(d?210:64)||desired!==p.dir&&Math.abs(dx)>7;
    key('KeyD',moveX&&dx>0);key('KeyA',moveX&&dx<0);key('KeyW',dy< -11);key('KeyS',dy>11);
    key('KeyJ',close&&desired===p.dir);
    if(t-lastCast>45&&close&&desired===p.dir){
     const a=content.skills[c.currentBook().equipped[0]!];
     if(a&&!p.cooldowns[a.id]){tap('KeyQ');lastCast=t;}
    }
    step();
   }
   expect(fatal).toEqual([]);expect(c.roomClear()).toBe(true);
   expect(c.state.run?.earned).toMatchObject({xp:70,runes:70,drops:{soot_token:1}});
   expect(c.doorOpen('kiln')).toBe(true);
   const beforeSettle=stable(c),last=c.finishRootImprintTrial()!;
   expect(last).toMatchObject({reason:'retreat',first:false,visited:1,bonusXP:0,bonusRunes:0,xp:70,runes:70,drops:{soot_token:1}});
   expect(stable(c)).toBe(beforeSettle);
   c=Campaign.load(game.store)!;expect(c.isRootImprintTrialReceipt()).toBe(true);
   const html=result(c);
   expect(html).toContain('不计再次通关');expect(html).toContain('试印收尾');
   if(pre)expect(html).not.toContain('data-root-trial-record');
   else{
    expect(html).toContain('data-root-trial-record="'+(use?'used':'unused')+'"');
    expect(html).toContain(use?f.cue:f.lack);
   }
   expect(c.retryRun()).toBe(true);expect(c.state.run?.events).toEqual({});
   proof.push({f,choice,use,t,frontTrace,frontInputs,player0,known0,trace,inputs,markers,coldHash:sha(coldBytes),
    futureHint:opening.match(/<span data-root-trial-hint[^<]*/)?.[0]??null,readback:html.match(/<span data-root-trial-record[^<]*/)?.[0]??null,
    receipt:last,inventory:beforeSettle,newRun:c.state.run?.id});
  }finally{sim.dispose();io.dispose();}
 });
 it('无刻印的正常回访不改地点提示，也不把普通撤离包装成试印',()=>{
  const game=setup(fixtures[0],null),{c}=game,sim=mount(c);
  try{
   expect(c.currentRoom()!.name).toBe('拾炭小径');expect(hud()).not.toContain('data-root-trial-hint');
   expect(c.finishRootImprintTrial()).toBeNull();expect(c.finishRun('retreat')?.reason).toBe('retreat');
   expect(result(Campaign.load(game.store)!)).not.toContain('data-root-trial-record');
  }finally{sim.dispose();}
 });
});
afterAll(()=>{const p=process.env.ASHEN_ROOT_TRIAL_TRACE;if(p)writeFileSync(p,JSON.stringify(proof,null,2)+'\n');});
