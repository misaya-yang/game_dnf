import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {Campaign} from '../../src/domain/Campaign';
import type {CampaignState} from '../../src/domain/types';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {ActorViewState,CombatEvent,EnemySpawn} from '../../src/shared/types';

const step=1/60;
const find=(events:CombatEvent[],move:string,phase:string)=>events.find(e=>e.actorId==='player'&&e.moveId===move&&e.phase===phase);
const contacts=(events:CombatEvent[],move:string)=>events.filter(e=>e.actorId==='player'&&e.moveId===move&&e.type==='hit');
const chaseTarget=(g:CombatSystem)=>(g as unknown as {chaseTarget?:ActorViewState}).chaseTarget?.uid;
function control(sim:CombatSystem,use:(edge:(key:string,pressed:boolean)=>void,tap:(...keys:string[])=>void,tick:()=>CombatEvent[])=>void){
 const input=new InputController(new EventTarget() as Window);
 const edge=(k:string,p:boolean)=>input.setKey(k,p);
 const tap=(...ks:string[])=>{ks.forEach(k=>edge(k,true));ks.slice().reverse().forEach(k=>edge(k,false));};
 const tick=()=>{sim.update(step,input.sample());return sim.drainEvents();};
 try{use(edge,tap,tick);}finally{input.dispose();sim.dispose();}
}
function natural(){
 const b=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url));
 expect(createHash('sha256').update(b).digest('hex')).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
 const c=new Campaign(JSON.parse(b.toString()) as CampaignState,null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
  spawn:{x:176,y:445},seed:c.state.runCounter+17,difficulty:c.state.difficulty});
 sim.restore(c.checkpoint()!);return sim;
}
function tiny(...enemies:EnemySpawn[]){
 const c=Campaign.create('swordsman','standard',null);
 return new CombatSystem({player:c.getLoadout(),enemies,width:1280,spawn:{x:300,y:445},seed:18,difficulty:'standard'});
}
function hull(id:string,x:number,y:number,changes:Partial<EnemySpawn['definition']>={}):EnemySpawn{
 return {id,x:300+x,y:445+y,pack:0,definition:{...content.enemies.ashbone,id:'fixture',speed:0,moves:[],hp:1000,poise:3000,...changes}};
}

describe('真实新挑空限定追跳对象',()=>{
 it.each([false,true])('首访双挑：第二个确实受挑才换跟随（第二挑空挥=%s）',whiff=>{
  const sim=natural(),[old,next]=sim.enemies;
  expect([old.uid,next.uid]).toEqual(['path/mob0','path/mob1']);
  control(sim,(edge,tap,tick)=>{
   const log:CombatEvent[][]=[];
   for(let t=0;t<=224;t++){
    if(t===0)edge('KeyD',true);
    if(t===39){edge('KeyD',false);tap('KeyW','KeyI');}
    if(t===140){edge('KeyD',true);edge('KeyS',true);}
    if(t===167)edge('KeyS',false);
    if(t===176){edge('KeyD',false);if(whiff)tap('KeyA','KeyW','KeyI');else tap('KeyW','KeyI');}
    if(t===182){expect(old.hp).toBe(71);expect(old.z).toBe(0);expect(old.statuses.juggles||0).toBe(0);}
    if(t===183)tap('Space');
    if(!whiff&&[191,200,211].includes(t))tap('KeyJ');
    log.push(tick());
    if(t===45){expect(contacts(log[t],'sword_rise').map(e=>e.targetId)).toEqual([old.uid]);expect(chaseTarget(sim)).toBe(old.uid);}
    if(t===182){
     expect(contacts(log[t],'sword_rise').map(e=>e.targetId)).toEqual(whiff?[]:[next.uid]);
     expect(chaseTarget(sim)).toBe(whiff?old.uid:next.uid);
     expect(sim.player.statuses.chase||0).toBe(whiff?0:.47);
    }
   }
   if(whiff){
    expect(log.flat().filter(e=>e.moveId==='jump'&&e.phase==='chase')).toHaveLength(0);
   }else{
    expect(find(log[195],'jump','chase')).toMatchObject({dir:1,z:1});
    expect(log[217].find(e=>e.actorId==='player'&&e.type==='hit'&&e.moveId==='air_2')).toMatchObject({targetId:next.uid,amount:29});
   }
  });
 });

 it.each([false,true])('同一刀挑起两条原接触仍选较近（交换枚举顺序=%s）',reverse=>{
  const enemies=[hull('far',55,7),hull('near',44,-17)];
  const s=tiny(...(reverse?enemies.reverse():enemies));
  control(s,(_edge,tap,tick)=>{
   tap('KeyW','KeyI');const log:CombatEvent[]=[];
   for(let t=0;t<27;t++){if(t===13)tap('Space');log.push(...tick());}
   expect(new Set(contacts(log,'sword_rise').map(e=>e.targetId))).toEqual(new Set(['far','near']));
   expect(log.find(e=>e.moveId==='jump'&&e.phase==='chase')).toBeDefined();
   expect(chaseTarget(s)).toBe('near');
  });
 });

 it.each(['guarded','fatal'] as const)('%s 接触不能伪造追跳',kind=>{
  const s=tiny(kind==='fatal'?hull('fatal',64,0,{hp:1}):hull('guarded',72,0,{...content.enemies.rootguard,speed:0,moves:[],hp:1000,poise:3000}));
  control(s,(_edge,tap,tick)=>{
   tap('KeyW','KeyI');const log:CombatEvent[]=[];
   for(let t=0;t<25;t++){if(t===7)tap('Space');log.push(...tick());}
   const h=contacts(log,'sword_rise');expect(h).toHaveLength(1);
   if(kind==='fatal')expect(s.enemies[0].dead).toBe(true);else expect(h[0].data?.blocked).toBe(true);
   expect(chaseTarget(s)).toBeUndefined();
   expect(find(log,'jump','chase')).toBeUndefined();
  });
 });
 it('空中动作首次真命中新敌仍保留既有空连选择，不当作又一次地面挑空',()=>{
  const s=tiny(hull('old',57,0),hull('new',68,73));
  control(s,(edge,tap,tick)=>{
   const log:CombatEvent[][]=[];
   for(let t=0;t<67;t++){
    if(t===0)tap('KeyW','KeyI');
    if(t===7)tap('Space');
    if(t===10)edge('KeyS',true);
    if(t===51)tap('KeyJ');
    if(t===58)edge('KeyS',false);
    log.push(tick());
    if(t===51)expect(find(log[t],'air_1','start')?.z).toBeGreaterThan(50);
    if(t===59){
     expect(contacts(log[t],'air_1').map(e=>e.targetId)).toEqual(['new']);
     expect(s.enemies[1].statuses.juggles).toBe(1);
     expect(chaseTarget(s)).toBe('old');
    }
   }
   expect(contacts(log.flat(),'sword_rise').map(e=>e.targetId)).toEqual(['old']);
   expect(contacts(log.flat(),'air_1').map(e=>e.targetId)).toEqual(['new']);
  });
 });
});
