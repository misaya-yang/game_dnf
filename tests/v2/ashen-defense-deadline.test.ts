import {describe,expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CampaignState} from '../../src/domain/types';

describe('防御缓存的自身期限不能吃掉另一个合法动作边',()=>{
 it('真实小径接荆犬：挡后过早重按L不吞J，临近冷却的L仍保持优先',()=>{
  const bytes=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(bytes).digest('hex')).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
  function trial(kind:'idle'|'single'|'tooSoon'|'onTime'){
   const dt=1/60,tick=(v:number)=>Math.round(v/dt);
   const raw:CampaignState=JSON.parse(bytes);
   const c=new Campaign(raw,null),s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},difficulty:raw.difficulty,seed:raw.runCounter+17});
   s.restore(raw.run!.checkpoint!);
   const keys=new InputController(new EventTarget() as Window),p=s.player;
   let held=new Set<string>(),mark=false,caught=0,pressed=false,guarded=false,readyAt=0;
   const taps=(key:string)=>{keys.setKey(key,true);keys.setKey(key,false)};
   const starts:unknown[]=[],hits:unknown[]=[],hurt:unknown[]=[];
   try{
    for(let n=0;n<270;n++){
     const t=tick(s.snapshot.time), next=new Set<string>();
     if(!mark){
      if(Math.abs(p.x-515)>3.1)next.add(p.x<515?'KeyD':'KeyA');
      if(Math.abs(p.y-505)>3)next.add(p.y<505?'KeyS':'KeyW');
     }else if(!caught){
      if(t>=106&&t<117)next.add('KeyS');
      if(t===106)next.add('KeyD');
      if(t>=170&&t<181)next.add('KeyW');
     }
     for(const k of held)if(!next.has(k))keys.setKey(k,false);
     for(const k of next)if(!held.has(k))keys.setKey(k,true);
     held=next;
     if(mark&&!guarded&&t>=167){taps('KeyL');guarded=true;}
     const cd=p.cooldowns.parry||0;
     if(caught&&!pressed&&(kind==='onTime'?cd>dt&&cd<.105:t>=caught+4)){
      pressed=true;readyAt=t;
      if(kind==='onTime'||kind==='tooSoon')taps('KeyL');
      if(kind!=='idle')taps('KeyJ');
      expect(kind==='onTime'?cd<.15:cd>.15).toBe(true);
     }
     s.update(dt,keys.sample());
     for(const e of s.drainEvents()){
      if(e.type==='action'&&e.phase==='windup'&&e.actorId==='path/mob1'&&e.moveId==='thornhound-0')mark=true;
      if(e.type==='parry'&&e.targetId==='path/mob1'&&e.moveId==='thornhound-0'&&!caught)caught=tick(e.time);
      if(!pressed)continue;
      if(e.type==='action'&&e.actorId===p.uid&&e.phase==='start')starts.push([tick(e.time),e.moveId]);
      if(e.type==='hit'&&e.actorId===p.uid)hits.push([e.targetId,e.amount]);
      if(e.type==='hit'&&e.targetId===p.uid)hurt.push([e.actorId,e.amount]);
     }
     if(pressed&&t>readyAt+20)break;
    }
    expect(caught).toBe(171);expect(pressed).toBe(true);
    return {starts,hits,hurt};
   }finally{keys.dispose();s.dispose();}
  }
  expect(trial('idle')).toEqual({starts:[],hits:[],hurt:[]});
  const answer=trial('single');
  expect(answer).toEqual({starts:[[176,'riposte']],hits:[['path/mob1',78]],hurt:[]});
  expect(trial('tooSoon')).toEqual(answer);
  expect(trial('onTime').starts).toEqual([[206,'parry']]);
 });
});
