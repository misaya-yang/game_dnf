import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {currentLoadout} from '../../src/domain/progression';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const DT=1/60,fxOff:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const absorb=(e:CombatEvent)=>e.type==='action'&&e.moveId==='ward'&&e.phase==='ward-absorb';
function fixture(){
  const campaign=Campaign.newGame('mage','standard',null);
  // This controlled unit supplies exact simulated collision tests. The report
  // separately compares real lawfully obtained room saves, not this setup.
  const load=currentLoadout(campaign.state,true);
  load.equipped[4]='ice_mirror';load.equipped[5]='hearth_pillar';
  const sim=new CombatSystem({player:load,width:1280,spawn:{x:240,y:445},difficulty:'standard',
    enemies:[{id:'glider',definition:{...content.enemies.drownedglider,speed:0,moves:[],hp:700},x:355,y:445,pack:0}]});
  const key=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
  const p=sim.player,e=sim.enemies[0];runtime.training=false;runtime.campaign=campaign;runtime.bindCombat(sim);
  const drain=()=>{const s=sim.drainEvents();events.push(...s);runtime.handleCombat(s,0,0,sim.snapshot);return s;};
  return {sim,p,e,campaign,events,drain,tap(k:string){key.setKey(k,true);key.setKey(k,false);},steps(n:number){for(let i=0;i<n;i++){sim.update(DT,key.sample());drain();}},
    actualHit(parryable:boolean,amount=28){sim.hit(p,{attacker:e,move:parryable?'drownedglider-0':'drownedglider-1',amount,poise:15,dir:-1,element:'physical',parryable});return drain();},
    close(){runtime.campaign=null;runtime.bindCombat(null);runtime.combatLog.length=0;sim.dispose();key.dispose();}};
}

describe('霜镜衣吸收和折镜招架是不同反馈，不伪造反制或教学',()=>{
  it('不可招架的真足迹冲击被既有护壳吸收，正在念咒不被中断，不学会闪避/招架',()=>{
    const t=fixture();
    try{
      t.tap('KeyC');t.steps(24); const shield=t.p.statuses.ward;
      expect(shield).toBeGreaterThan(30);
      expect(t.events.filter(absorb)).toHaveLength(0);
      t.tap('KeyV');t.steps(1);const full=t.p.hp;
      expect(t.p.action?.id).toBe('hearth_pillar');
      const a=t.actualHit(false).find(absorb)!;
      expect(a).toMatchObject({actorId:'player',targetId:'glider',kind:'ward',element:'frost',data:{sourceMove:'drownedglider-1'}});
      expect(a.amount).toBeCloseTo(28*.88);expect(t.p.invulnerable).toBe(.10);
      expect(t.p.statuses.ward).toBeCloseTo(shield-28*.88);
      expect(t.p.statuses.riposte||0).toBe(0);expect(t.p.hp).toBe(full);expect(t.p.action?.id).toBe('hearth_pillar');
      expect(t.campaign.state.tutorial).not.toContain('evade');
      expect(t.events.some(e=>e.type==='parry')).toBe(false);
      t.steps(8);expect(t.events.some(e=>e.type==='action'&&e.phase==='strike'&&e.moveId==='hearth_pillar')).toBe(true);
    }finally{t.close();}
  });
  it('真实折镜仍能抓住同一爪击、完成手札并给鲜J反制；无护壳吸收标签',()=>{
    const t=fixture();
    try{
      t.tap('KeyL');t.steps(3);const p=t.actualHit(true);
      expect(p).toContainEqual(expect.objectContaining({type:'parry',targetId:'glider',moveId:'drownedglider-0'}));
      expect(p.some(absorb)).toBe(false);
      expect(t.campaign.state.tutorial).toContain('evade');expect(t.p.statuses.riposte).toBeGreaterThan(1);
      t.tap('KeyJ');t.steps(20);
      expect(t.events.some(e=>e.type==='hit'&&e.moveId==='mage_riposte'&&e.targetId==='glider')).toBe(true);
    }finally{t.close();}
  });
  it('不足时仍按实际穿盾余量掉血；到期照样不能替L，也不假出吸收反馈',()=>{
    const partial=fixture(),expired=fixture();
    // Runtime is a singleton; use one combat session's real consumer at a time.
    try{
      runtime.campaign=partial.campaign;runtime.bindCombat(partial.sim);
      partial.tap('KeyC');partial.steps(14);
      const shield=partial.p.statuses.ward,cap=partial.p.hp;
      expect(shield).toBeGreaterThan(0);
      const result=partial.actualHit(false,100);
      expect(result.some(absorb)).toBe(false);
      expect(partial.p.statuses.ward).toBe(0);
      expect(partial.p.hp).toBe(cap-Math.round(100*.88-shield));
      expect(partial.campaign.state.tutorial).not.toContain('evade');
      runtime.campaign=expired.campaign;runtime.bindCombat(expired.sim);
      expired.tap('KeyC');expired.steps(250);
      expect(expired.p.statuses.ward||0).toBe(0);
      expect(expired.actualHit(true).some(absorb)).toBe(false);
      expect(expired.campaign.state.tutorial).not.toContain('evade');
    }finally{partial.close();expired.close();}
  });
  it('低友效时物理吸收有一次低闷声；真正招架保留原两音，空技能、假事件、静音不响',()=>{
    const sound=new Soundscape({} as never);
    const x=sound as unknown as {ready():boolean;note(...a:unknown[]):void;rustle(...a:unknown[]):void};
    vi.spyOn(x,'ready').mockReturnValue(true);
    const note=vi.spyOn(x,'note').mockImplementation(()=>{}),rustle=vi.spyOn(x,'rustle').mockImplementation(()=>{});
    const good:CombatEvent={id:1,type:'action',time:1,actorId:'player',targetId:'glider',moveId:'ward',phase:'ward-absorb',element:'frost',kind:'ward',amount:18.48};
    sound.consume([{...good,time:0,phase:'start'},{...good,time:0,actorId:'glider'}],fxOff);
    expect(note).not.toHaveBeenCalled();expect(rustle).not.toHaveBeenCalled();
    sound.consume([good],fxOff);expect(note).toHaveBeenCalledExactlyOnceWith(510,295,.102,.068,'triangle');
    expect(rustle).toHaveBeenCalledExactlyOnceWith(1650,550,.086,.15);
    sound.consume([{...good,id:2,time:2,type:'parry',moveId:'drownedglider-0',phase:undefined}],fxOff);
    expect(note.mock.calls.map(a=>a[0])).toEqual([510,995,1550]);
    sound.consume([{...good,id:3,time:3}],{...fxOff,muted:true});expect(note).toHaveBeenCalledTimes(3);
  });
});
