import {describe,expect,it} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {EMPTY_INPUT,type ClassId} from '../../src/shared/types';

const play=(cfg:{dir?:-1|0|1;side?:number;lane?:number;high?:number;held?:boolean;immune?:boolean;killed?:boolean;broken?:boolean;mirror?:boolean;cls?:ClassId})=>{
 const sim=new CombatSystem({player:currentLoadout(freshState(cfg.cls??'mage')),enemies:[
   {id:'warded',definition:{...content.enemies.ashbone,hp:1000,speed:0,moves:[]},x:377,y:445,pack:0},
   {id:'unrelated',definition:{...content.enemies.ashbone,hp:1000,speed:0,moves:[]},x:465,y:445,pack:1}],
   width:1280,difficulty:'standard',spawn:{x:400,y:445}});
 const e=sim.enemies[0],p=sim.player;
 if(cfg.mirror){p.dir=-1;e.x=p.x+23;}
 if(cfg.broken){
   sim.hit(e,{attacker:p,move:'fixture-break',amount:1,poise:200,dir:cfg.mirror?1:-1,element:'fire'});
 }else{
   sim.update(1/60,{...EMPTY_INPUT,parry:true});
   sim.hit(p,{attacker:e,move:'fixture-parry',amount:30,poise:18,dir:1,element:'physical'});
   expect(sim.drainEvents().some(x=>x.type==='parry'&&x.targetId==='warded')).toBe(true);
 }
 e.x=p.x+(cfg.side??-23)*(cfg.mirror?-1:1);
 e.y+=cfg.lane??0;
 e.z=cfg.high??0;
 if(cfg.immune)e.invulnerable=.9;
 if(cfg.killed){e.dead=true;e.hp=0;}
 const tick=(lightPressed=false)=>sim.update(1/60,{...EMPTY_INPUT,x:cfg.dir??0,light:!!cfg.held||lightPressed,lightPressed});
 tick(!cfg.held);
 for(let i=0;i<15;i++)tick();
 const xs=sim.drainEvents();
 return {first:xs.find(x=>x.actorId==='player'&&x.type==='action'&&x.phase==='start'),
   contacts:xs.filter(x=>x.type==='hit'&&x.moveId==='mage_riposte').map(x=>x.targetId)};
};
describe('鲜按无方向的折镜反击只补旧判定的小缺口',()=>{
 it('锁真实招来源，显式向左也仍可打同一只；向右绝不代改',()=>{
   for(const cfg of [{},{dir:-1 as const},{side:-48}]){
     const r=play(cfg);expect(r.first).toMatchObject({moveId:'mage_riposte',dir:-1});expect(r.contacts).toEqual(['warded']);
   }
   expect(play({dir:1}).first).toMatchObject({moveId:'mage_spark',dir:1});
   const mirrored=play({mirror:true});expect(mirrored.first).toMatchObject({moveId:'mage_riposte',dir:1});expect(mirrored.contacts).toEqual(['warded']);
 });
 it.each([{side:-49},{lane:52},{high:108},{held:true},{immune:true},{killed:true},{broken:true},{cls:'swordsman' as const}])('不扩资格 %j',cfg=>{
   const r=play(cfg);expect(r.first?.moveId).not.toBe('mage_riposte');expect(r.contacts).toEqual([]);
 });
});
