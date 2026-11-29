import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import type {CombatEvent} from '../../src/shared/types';

const raw=(room:'path'|'steps'='path')=>readFileSync(new URL(room==='path'
  ?'./fixtures/first-mage-path-explicit-aim.raw.json':'./fixtures/steps-legally-equipped-ward.raw.json',import.meta.url),'utf8');
function fixture(start=raw(),prepare?:(c:Campaign)=>void){
  let persisted=start,wrote=0;
  const store={getItem:(k:string)=>k==='ashen_oath_v2'?persisted:null,
    setItem:(k:string,v:string)=>{if(k==='ashen_oath_v2'){persisted=v;wrote++;}}};
  const c=Campaign.load(store)!;prepare?.(c);
  const sim=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},enemies:c.spawns(),
    difficulty:c.state.difficulty,seed:c.state.runCounter+17});
  if(c.state.run?.checkpoint)sim.restore(c.state.run.checkpoint);
  const ui=new InputController(new EventTarget() as Window),log:CombatEvent[]=[];
  runtime.training=false;runtime.campaign=c;runtime.bindCombat(sim);
  const p=sim.player;
  const unsubscribe=c.subscribe(()=>sim.applyLoadout(c.getLoadout()));
  return {p,c,sim,log,cold:()=>Campaign.load({getItem:store.getItem,setItem:()=>{}})!.state.tutorial,stored:()=>persisted,writes:()=>wrote,
    tick(code?:string){
      if(code){ui.setKey(code,true);ui.setKey(code,false);}
      sim.update(1/60,ui.sample());
      const e=sim.drainEvents();
      runtime.handleCombat(e,1/60,0,sim.snapshot);
      log.push(...e);
      return e;
    },
    wait(n:number){for(let i=0;i<n;i++)this.tick();},
    close(){unsubscribe();runtime.campaign=null;runtime.bindCombat(null);runtime.combatLog.length=0;ui.dispose();sim.dispose();}
  };
}
const phase=(e:CombatEvent,id:string,p:string)=>e.type==='action'&&e.actorId==='player'&&e.moveId===id&&e.phase===p;

describe('避开预警手札：付费步法只认实际落点，不认被打断的起手',()=>{
  it('真首访小径，晚 F 正常扣星辉又被亡卒斩断，不凭未发生位移写教程',()=>{
    const t=fixture();
    try{
      t.wait(196);
      expect(t.cold()).not.toContain('evade');
      const before={x:t.p.x,y:t.p.y,hp:t.p.hp,mana:t.p.mana};
      expect(t.tick('KeyF').some(e=>phase(e,'rime_step','start'))).toBe(true);
      expect(t.p.mana).toBe(before.mana-14);
      expect(t.p.cooldowns.rime_step).toBe(6);
      expect(t.cold()).toContain('skill');
      expect(t.cold()).not.toContain('evade');
      const contact=t.tick();
      expect(contact).toContainEqual(expect.objectContaining({type:'hit',moveId:'ashbone-0',targetId:'player',amount:14}));
      expect(contact.some(e=>phase(e,'rime_step','interrupted'))).toBe(true);
      expect([t.p.x,t.p.y,t.p.hp]).toEqual([before.x,before.y,before.hp-14]);
      t.wait(16);
      expect(t.log.some(e=>phase(e,'rime_step','blink'))).toBe(false);
      expect(t.cold()).not.toContain('evade');
    }finally{t.close();}
  });
  it('同一真房提前 F，三拍后真实落点，再写一次；重复回执不会再写',()=>{
    const t=fixture();
    try{
      t.wait(189);
      const x=t.p.x;
      expect(t.tick('KeyF').some(e=>phase(e,'rime_step','start'))).toBe(true);
      t.wait(2);
      expect(t.cold()).not.toContain('evade');
      expect(t.p.x).toBe(x);
      const before=t.writes(),landing=t.tick().find(e=>phase(e,'rime_step','blink'))!;
      expect(landing).toMatchObject({x,targetX:x+200,targetY:t.p.y});
      expect(t.p.x).toBe(x+200);
      expect(t.cold().filter(x=>x==='evade')).toHaveLength(1);
      expect(t.writes()).toBe(before+1);
      runtime.handleCombat([landing,landing],0,0,t.sim.snapshot);
      expect(t.writes()).toBe(before+1);
      t.wait(18);
      expect(t.log.some(e=>e.type==='hit'&&e.targetId==='player')).toBe(false);
    }finally{t.close();}
  });
  it('初始折光步仍在保护开始的同拍记，已有合法存档不被后来失败的 F 清除',()=>{
    const t=fixture();let old:string;
    try{
      t.wait(24);
      const ev=t.tick('KeyK');
      expect(ev.some(e=>phase(e,'mage_blink','start'))).toBe(true);
      expect(ev.some(e=>phase(e,'mage_blink','evade'))).toBe(false);
      expect(t.p.invulnerable).toBeGreaterThan(0);
      expect(t.cold().filter(x=>x==='evade')).toHaveLength(1);
      old=t.stored();
    }finally{t.close();}
    const restored=fixture(old!);
    try{
      restored.wait(196);
      expect(restored.tick('KeyF').some(e=>phase(e,'rime_step','start'))).toBe(true);
      expect(restored.tick().some(e=>phase(e,'rime_step','interrupted'))).toBe(true);
      expect(restored.log.some(e=>phase(e,'rime_step','blink'))).toBe(false);
      expect(restored.cold().filter(x=>x==='evade')).toHaveLength(1);
    }finally{restored.close();}
  });
  it('旧真折镜 L 招架保留，不把敌动作当成玩家步法',()=>{
    const t=fixture();
    try{
      t.wait(196);
      t.tick('KeyL');
      expect(t.cold()).not.toContain('evade');
      runtime.handleCombat([{id:901,time:t.sim.snapshot.time,actorId:'path/mob0',type:'action',phase:'blink',moveId:'rime_step'}],0,0,t.sim.snapshot);
      expect(t.cold()).not.toContain('evade');
      expect(t.tick()).toContainEqual(expect.objectContaining({type:'parry',targetId:'path/mob0',moveId:'ashbone-0'}));
      expect(t.cold().filter(x=>x==='evade')).toHaveLength(1);
    }finally{t.close();}
  });
  it('真Lv7退水井阶，依法领悟装配追电步，原扣星辉、实步后也才留手札',()=>{
    const t=fixture(raw('steps'),c=>{
      expect(c.learn('storm_step')).toBe(true);
      expect(c.equipSkill('storm_step',3)).toBe(true);
    });
    try{
      const before=t.p.mana;
      expect(t.tick('KeyF').some(e=>phase(e,'storm_step','start'))).toBe(true);
      expect(t.p.mana).toBeCloseTo(before-21);
      expect(t.cold()).not.toContain('evade');
      t.wait(2);
      expect(t.cold()).not.toContain('evade');
      expect(t.tick().some(e=>phase(e,'storm_step','blink'))).toBe(true);
      expect(t.cold().filter(x=>x==='evade')).toHaveLength(1);
    }finally{t.close();}
  });
});
