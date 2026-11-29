import{createHash}from'node:crypto';
import{readFileSync}from'node:fs';
import{createElement}from'react';
import{renderToStaticMarkup}from'react-dom/server';
import{afterEach,expect,it}from'vitest';
import{Campaign}from'../../src/domain/Campaign';
import{CombatSystem}from'../../src/game/combat/CombatSystem';
import{InputController}from'../../src/game/combat/bindings';
import{runtime}from'../../src/game/Runtime';
import{HUD}from'../../src/ui/HUD';
import type{CombatEvent,CombatSnapshot}from'../../src/shared/types';

const native=readFileSync(new URL('./fixtures/first-mage-greyharbor-mirror-choice.raw.json',import.meta.url));
const sha='e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591';
type Arm='fence'|'needle'|'keep'|'air';
type Readback={t:number;clock:number;uiClock?:number;z:number;phase:CombatSnapshot['mirrorCounter'];desktop:string;touch:string;ward:number};
const hud=(mobile=false)=>renderToStaticMarkup(createElement(HUD,{view:runtime.getSnapshot(),nativeCombat:mobile})).match(/<div class="ward-readout".*?<\/div>/)?.[0]??'';
function load(){
 expect(createHash('sha256').update(native).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(native.toString()),null);
 expect([c.state.classId,c.state.difficulty,c.state.town,c.state.quests.q1]).toEqual(['mage','standard','greyharbor','complete']);
 expect(c.learn('ice_mirror',5)).toBe(true);
 expect(c.currentBook().equipped).toEqual(['cinder_bolt','rime_bolt','spark_chain','rime_step',null,'ice_mirror']);
 const npc=c.currentTown().peoplePositions.scribe;c.setTownPosition(npc.x,npc.y);
 expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower')).toBe(true);expect(c.currentRoom()?.key).toBe('market');
 const spawn=()=>new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,seed:c.state.runCounter+17,
  difficulty:c.state.difficulty,training:false,spawn:{x:176,y:445}});
 return{c,spawn};
}
function play(arm:Arm){
 const {c,spawn}=load(),sim=spawn(),i=new InputController(new EventTarget() as Window),all:{t:number;e:CombatEvent}[]=[],rows:Readback[]=[];
 runtime.campaign=c;runtime.bindCombat(sim);runtime.attachScene('Dungeon',()=>{});runtime.setScreen('play');
 const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};let carried;
 try{
  if(arm!=='air'){i.setKey('KeyD',true);i.setKey('KeyS',true);}
  for(let t=0;t<=247;t++){
   if(t===13)i.setKey('KeyD',false);if(t===18)i.setKey('KeyS',false);
   if(arm==='air'){
    if(t===10)tap('Space');if(t===17)tap('KeyV');
   }else{
    if(t===105)tap('KeyV');
    if(t===113){const axis=arm==='fence'?'KeyW':arm==='needle'?'KeyD':null;
     if(axis)i.setKey(axis,true);tap('KeyE');if(axis)i.setKey(axis,false);
    }
   }
   sim.update(1/60,i.sample());const events=sim.drainEvents(),f=sim.snapshot;
   runtime.handleCombat(events,1/60,0,f);
   all.push(...events.map(e=>({t,e})));
   if(t===112&&arm==='keep')carried=sim.checkpoint(); // Only use the real already-paid shield to prove the view does not invent a catch after rebinding.
   if([17,20,105,112,113,114,118,125,247].includes(t)){
    const c=runtime.getSnapshot().combat;
    rows.push({t,clock:f.time,uiClock:c?.time,z:f.player.z,phase:f.mirrorCounter,desktop:hud(),touch:hud(true),ward:f.player.statuses.ward||0});
   }
  }
 }finally{i.dispose();sim.dispose();}
 return{rows,all,carried,spawn,at:(t:number)=>rows.find(r=>r.t===t)!};
}
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.attachScene('Title',()=>{});runtime.setScreen('title');runtime.campaign=null;});
it('真V全吸收：横向早出针、纵向早布栏，HUD 按真实选项且不声称已击中',()=>{
 const fence=play('fence'),needle=play('needle'),keep=play('keep');
 const e=(r:typeof fence,k:string)=>r.all.filter(({e})=>e.phase===k&&e.actorId==='player');
 for(const a of [fence,needle,keep]){
  expect(a.at(105).desktop).toContain('↑/↓＋E 布栏');
  expect(a.at(112).desktop).toContain('↑/↓＋E 布栏');
  expect(a.at(112).touch).toContain('↑/↓＋凝霜针 布栏');
  expect(a.at(112).desktop).toContain('松方向保盾');
  expect(a.at(112).clock).toBe(a.at(112).uiClock);
  expect(e(a,'ward-absorb')[0]).toMatchObject({t:112,e:{moveId:'ward',amount:17.6}});
 }
 expect(e(fence,'mirror-counter')[0]).toMatchObject({t:113,e:{data:{mirrorBranch:'fence'}}});
 expect(e(needle,'mirror-counter')[0]).toMatchObject({t:113,e:{data:{mirrorBranch:'needle'}}});
 expect(e(keep,'mirror-counter')).toHaveLength(0);
 expect(fence.at(113).desktop).toContain('已舍霜壳 · 选择布栏');
 expect(fence.at(113).clock).toBe(fence.at(113).uiClock);
 expect(fence.at(113).desktop).not.toContain('已立');
 expect(needle.at(113).desktop).toContain('凝霜针抢先');
 expect(fence.at(118).ward).toBe(0);expect(needle.at(118).ward).toBe(0);expect(keep.at(118).ward).toBeCloseTo(40.8,8);
 expect(fence.all.filter(({e})=>e.moveId==='rime_bolt'&&e.type==='projectile')).toEqual([]);
 expect(fence.all.find(({e})=>e.kind==='ice-fence'&&e.phase==='mark')).toMatchObject({t:118});
 expect(needle.all.find(({e})=>e.moveId==='rime_bolt'&&e.type==='projectile')).toMatchObject({t:118});
 expect(keep.all.find(({e})=>e.moveId==='rime_bolt'&&e.type==='projectile')).toMatchObject({t:125});
 // The paid pool can be reattached, not its pending input or the sale/status cue.
 const recover=keep.spawn();recover.restore(keep.carried!);runtime.bindCombat(recover);
 expect(recover.player.statuses.ward).toBeCloseTo(40.8,8);
 expect(recover.snapshot.mirrorCounter).toBeUndefined();
 expect(hud()).not.toContain('data-mirror-counter=');recover.dispose();
});
it('空中才举镜时只显示横针，不把纵向布栏教成可用',()=>{
 const a=play('air');const f=a.at(17);
 expect(f.z).toBeGreaterThan(1);expect(f.phase).toBe('prepare');
 expect(f.desktop).toContain('满挡后 ←/→＋E');
 expect(f.desktop).not.toContain('布栏');expect(f.touch).not.toContain('布栏');
});
