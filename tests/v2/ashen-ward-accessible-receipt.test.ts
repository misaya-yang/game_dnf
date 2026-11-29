import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime,type UiState} from '../../src/game/Runtime';
import {HUD} from '../../src/ui/HUD';
import type {CombatEvent} from '../../src/shared/types';

// Native level-7 Moonquay profile; the steps fixture was created with the actual
// Campaign learning/equipping/Q3 entry gates, not with browser automation.
const fixture=process.env.ASHEN_WARD_PROOF_FIXTURE??fileURLToPath(new URL('./fixtures/steps-legally-equipped-ward.raw.json',import.meta.url));
const SHA='45154ddd3a4f381a035defcf6542429f040459da4dfe0129f4a6663c2b1afc25';
const userHtml=(v:UiState)=>{const s=renderToStaticMarkup(createElement(HUD,{view:v,nativeCombat:true}));return s.slice(s.indexOf('<section class="player-hud '),s.indexOf('<section class="location-hud"'));};
const shell=(e:CombatEvent)=>e.actorId==='player'&&e.type==='action'&&e.moveId==='ward'&&e.phase==='ward-absorb';
function setup(){
 const raw=readFileSync(fixture,'utf8');expect(createHash('sha256').update(raw).digest('hex')).toBe(SHA);
 let value=raw;const store={getItem:(k:string)=>k==='ashen_oath_v2'?value:null,setItem:(k:string,v:string)=>{if(k==='ashen_oath_v2')value=v;}};
 const c=Campaign.load(store)!;expect([c.state.classId,c.currentRoom()?.key]).toEqual(['mage','steps']);
 expect(c.currentBook().equipped.slice(4,6)).toEqual(['ice_mirror','hearth_pillar']);
 // Same campaign-level setting API the normal pause checkboxes call.
 c.setSettings({effects:false,muted:true,reducedFlash:true});
 const createSim=()=>new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},enemies:c.spawns(),difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 const sim=createSim(),io=new InputController(new EventTarget() as Window);runtime.campaign=c;runtime.bindCombat(sim);runtime.training=false;runtime.combatLog.length=0;
 const view=(battle=sim.snapshot,extra:Partial<UiState>={})=>({...runtime.getSnapshot(),campaign:c.state,combat:battle,scene:'Dungeon',screen:'play',training:false,...extra} satisfies UiState);
 const step=()=>{sim.update(1/60,io.sample());const list=sim.drainEvents();runtime.handleCombat(list,1/60,0,sim.snapshot);return list;};
 function close(){runtime.clearPanels();runtime.campaign=null;runtime.bindCombat(null);runtime.combatLog.length=0;io.dispose();sim.dispose();}
 return {c,sim,io,view,step,close,createSim};
}
type Context=ReturnType<typeof setup>;
function play(t:Context,frames:number,goX:number,lane:number,taps:Record<number,string>,inspect:(n:number,before:ReturnType<Context['view']>,events:CombatEvent[])=>boolean|void){
 let travel=true,held=new Set<string>();const targetY=t.sim.player.y+lane;
 try{for(let n=0;n<=frames;n++){
  const newHeld=new Set<string>();if(n<goX)newHeld.add('KeyD');if(travel&&Math.sign(lane)*(targetY-t.sim.player.y)>.45)newHeld.add(lane>0?'KeyS':'KeyW');else travel=false;
  for(const key of held)if(!newHeld.has(key))t.io.setKey(key,false);
  for(const key of newHeld)if(!held.has(key))t.io.setKey(key,true);
  held=newHeld;const edge=taps[n];if(edge){t.io.setKey(edge,true);t.io.setKey(edge,false);}
  const before=t.view(structuredClone(t.sim.snapshot));const event=t.step();if(inspect(n,before,event))return;
 }}finally{for(const key of held)t.io.setKey(key,false);}
}

describe('低友效并静音仍读得出霜镜的实账，无动画、无虚假收据',()=>{
 it('实际施法给余量，首次真完全吸收才给短确认；真实过期收据不反复写',()=>{
  const t=setup(),report:Record<string,unknown>={fixture:SHA,settings:t.c.state.settings,mode:'real Fixed-Step valid Q3 preparation + production Runtime + React SSR, not physical browser/pixels'};
  try{
   expect(userHtml(t.view())).not.toMatch(/data-ward-(?:absorb|pool)/);
   let tHit=0,nHit=0;let receipt:CombatEvent|undefined;
   play(t,176,86,+82,{87:'KeyC',107:'KeyV'},(n,before,events)=>{
    const hit=events.find(shell);if(!hit)return;
    expect(receipt).toBeUndefined();receipt=hit;nHit=n;tHit=hit.time;
    expect(hit).toMatchObject({targetId:'steps/mob1',data:{sourceMove:'drownedglider-1'}});expect(hit.amount).toBeCloseTo(18.48);
    const html0=userHtml(before),html1=userHtml(t.view());
    expect(html0).toContain('霜镜护壳 · 余 72.8');expect(html0).not.toContain('data-ward-absorb');
    expect(html1).toContain('霜镜护壳 · 余 54.3');expect(html1).toContain('role="status" aria-atomic="true" data-ward-absorb="true">霜镜已吸收');
    expect(t.sim.player.hp).toBe(before.combat!.player.hp);expect(t.sim.player.action?.id).toBe('hearth_pillar');
    expect(t.sim.player.statuses.ward).toBeCloseTo(before.combat!.player.statuses.ward-18.48);expect(t.c.state.tutorial).not.toContain('evade');
    expect(runtime.getSnapshot().wardAbsorbUntil-tHit).toBeCloseTo(.95);
    // Duplicate observer delivery of this genuine event must not refresh the
    // lifetime or add a second live region. No second gameplay hit is injected.
    const unchanged=runtime.getSnapshot().wardAbsorbUntil;runtime.handleCombat([hit],0,0,t.sim.snapshot);
    expect(runtime.getSnapshot().wardAbsorbUntil).toBe(unchanged);
    expect((userHtml(t.view()).match(/data-ward-absorb/g)||[]).length).toBe(1);
    expect(userHtml(t.view(t.sim.snapshot,{focused:false}))).not.toMatch(/data-ward-(?:absorb|pool)/);
    report.absorb={heading:'receipt really appeared and uses true pool',n,tHit,events,health:t.sim.player.hp,remaining:t.sim.player.statuses.ward};
    return true;
   });
   expect(nHit).toBe(110);expect(receipt).toBeDefined();
   const actualRepeats:CombatEvent[]=[];
   for(let n=0;n<135&&t.sim.snapshot.time<=tHit+.95;n++){
    const live=t.step().filter(shell);actualRepeats.push(...live);
    expect(runtime.getSnapshot().wardAbsorbUntil).toBeCloseTo(tHit+.95);
   }
   expect(actualRepeats.every(e=>e.time-tHit<.95)).toBe(true);
   report.naturalFurtherAbsorbsBeforeExpiryInThisCase=actualRepeats;
   expect(t.sim.snapshot.time).toBeGreaterThan(tHit+.95);
   expect(userHtml(t.view())).not.toContain('data-ward-absorb');
   const persisted=t.sim.checkpoint(),fresh=t.createSim();
   try{
    fresh.restore(persisted);runtime.bindCombat(fresh);
    expect(runtime.getSnapshot().wardAbsorbUntil).toBe(0);
    expect(fresh.player.statuses.ward).toBe(t.sim.player.statuses.ward);
    expect(fresh.player.statuses.wardTime).toBe(t.sim.player.statuses.wardTime);
    const resumed=userHtml(t.view(fresh.snapshot));
    expect(resumed).toContain('霜镜护壳 · 余 54.3');
    expect(resumed).not.toContain('data-ward-absorb'); // recover the live shell, never replay the past hit's receipt
   }finally{fresh.dispose();}
   report.noOldCheckpointReceipt=true;report.sameLivePoolFromCheckpoint=true;report.realExpiredAt=t.sim.snapshot.time;
   if(process.env.ASHEN_WARD_REPORT)writeFileSync(process.env.ASHEN_WARD_REPORT,JSON.stringify(report,null,2)+'\n');
  }finally{t.close();}
 });
 it('同一窗口实际吸收鱼叉和浮灵环，余量两次减少，状态没有追加或延期',()=>{
  const t=setup();try{
   const hits: Array<{n:number;time:number;amount:number;from?:string;until:number;remaining:number}> = [];
   play(t,174,86,-111,{126:'KeyC',166:'KeyV'},(n,_b,e)=>{
    const h=e.find(shell);if(!h)return;
    hits.push({n,time:h.time,amount:h.amount!,from:h.targetId,until:runtime.getSnapshot().wardAbsorbUntil,remaining:t.sim.player.statuses.ward});
    expect((userHtml(t.view()).match(/data-ward-absorb/g)||[]).length).toBe(1);
   });
   expect(hits.map(e=>e.from)).toEqual(['steps/mob0','steps/mob1']);
   expect(hits[1].time-hits[0].time).toBeGreaterThan(.2);
   expect(hits[1].time-hits[0].time).toBeLessThan(.95);
   expect(hits.map(e=>e.amount)).toEqual([26.4,18.48]);
   expect(hits[0].until-hits[0].time).toBeCloseTo(.95);
   expect(hits[1].until).toBe(hits[0].until);
   expect(hits[0].remaining-hits[1].remaining).toBeCloseTo(18.48);
   if(process.env.ASHEN_WARD_REPORT)writeFileSync(process.env.ASHEN_WARD_REPORT.replace(/\.json$/,'-same-window.json'),JSON.stringify({fixture:SHA,hits},null,2)+'\n');
  }finally{t.close();}
 });
 it('真实 L 与后续 J 依然架住爪击、开反制，不出现霜镜确认',()=>{
  const t=setup();try{
   const events:CombatEvent[]=[];
   play(t,384,0,-111,{346:'KeyL',354:'KeyJ'},(_n,_s,e)=>{events.push(...e);expect(userHtml(t.view())).not.toMatch(/data-ward-(?:absorb|pool)/);});
   expect(events.some(e=>e.type==='parry'&&e.targetId==='steps/mob1'&&e.moveId==='drownedglider-0')).toBe(true);
   expect(events.some(e=>e.type==='hit'&&e.moveId==='mage_riposte'&&e.targetId==='steps/mob1')).toBe(true);
   expect(events.some(shell)).toBe(false);expect(t.c.state.tutorial).toContain('evade');expect(runtime.getSnapshot().wardAbsorbUntil).toBe(0);
  }finally{t.close();}
 });
 it('暂停打开和解绑会清观察性收据，重开只显示仍真实存着的护壳',()=>{
  const t=setup();try{
   play(t,119,86,+82,{87:'KeyC',107:'KeyV'},(_n,_p,e)=>e.some(shell));
   expect(userHtml(t.view())).toContain('data-ward-absorb');
   runtime.openPanel('pause');expect(runtime.getSnapshot().wardAbsorbUntil).toBe(0);
   expect(userHtml(t.view())).not.toMatch(/data-ward-(?:absorb|pool)/);
   runtime.closePanel();expect(userHtml(t.view())).toContain('霜镜护壳 · 余 54.3');expect(userHtml(t.view())).not.toContain('data-ward-absorb');
  }finally{t.close();}
 });
});
