import {expect,it} from 'vitest';
import {restoreCampaign} from '../../src/save/migrate';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {sampleSword} from '../../src/game/animation/weaponGeometry';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {cameraPush,foeCoverAlpha,ImpactCamera} from '../../src/game/feel/impactPresentation';
import type {CombatEvent} from '../../src/shared/types';

const dt=1/60;
const tap=(input:InputController,k='KeyJ')=>{input.setKey(k,true);input.setKey(k,false);};

function drill(dy=0,kind:'ashbone'|'rootguard'='ashbone',move=false,distance=80){
  const campaign=Campaign.create('swordsman','standard',null);
  const authored=content.enemies[kind];
  const game=new CombatSystem({player:campaign.getLoadout(),width:1280,difficulty:'standard',spawn:{x:400,y:405},enemies:[{
    id:'foe',x:400+distance,y:405+dy,pack:0,definition:{...authored,speed:0,block:0,hp:1800,poise:1800,moves:move?authored.moves:[]},
  }]});
  const input=new InputController(new EventTarget() as Window),foe=game.enemies[0];
  const step=()=>{game.update(dt,input.sample());return game.drainEvents();};
  return {game,foe,input,step,dispose:()=>{input.dispose();game.dispose();}};
}

it('FR2.3 / FR2.6: J1 aligns only a nearby front target, then really hits from the widened lane',()=>{
  for(const [offset,expectedY,hit] of [[60,421,true],[70,405,false]] as const){
    const d=drill(offset);
    try{
      tap(d.input);
      const events:CombatEvent[][]=[];
      for(let i=0;i<15;i++)events.push(d.step());
      expect(d.game.player.y).toBe(expectedY);
      expect(events.flat().some(e=>e.type==='hit'&&e.moveId==='ground_1'&&e.targetId==='foe')).toBe(hit);
      const active=events.findIndex(ev=>ev.some(e=>e.type==='action'&&e.phase==='strike'&&e.moveId==='ground_1'));
      expect(active).toBeGreaterThanOrEqual(2);expect(active).toBeLessThan(6);
    }finally{d.dispose();}
  }
});

it('FR2.1: the same authored prepare frame holds for three steps and contact art arrives on the first live frame',()=>{
  const d=drill();
  try{
    tap(d.input);
    const frames=[];
    for(let n=0;n<5;n++){
      d.step();const a=d.game.player;
      const rig=sampleSword(a,0);
      frames.push([a.action?.phase,rig.index,rig.sheet.contact]);
    }
    expect(frames.slice(0,3)).toEqual(Array(3).fill(frames[0]));
    expect(frames[0][0]).toBe('startup');
    const active=frames.findIndex(f=>f[0]==='active');
    expect(active).toBe(4);
    expect(frames[active][1]).toBe(frames[active][2]);
    expect(frames[active][1]).not.toBe(frames[0][1]);
  }finally{d.dispose();}
});

it('FR1.2: J interrupts an actual ashbone windup but rootguard stays in its committed windup',()=>{
  for(const kind of ['ashbone','rootguard'] as const){
    const d=drill(0,kind,true,72);
    try{
      for(let i=0;i<100&&d.foe.action?.phase!=='startup';i++)d.step();
      expect(d.foe.action?.phase).toBe('startup');const id=d.foe.action!.id;
      tap(d.input);
      let hit:CombatEvent|undefined;
      for(let i=0;i<12&&!hit;i++)hit=d.step().find(e=>e.type==='hit'&&e.actorId==='player'&&e.targetId==='foe');
      expect(hit?.moveId).toBe('ground_1');
      expect(d.foe.action?.id).toBe(kind==='ashbone'?undefined:id);
      expect(d.foe.pose).toBe(kind==='ashbone'?'hurt':'windup');
    }finally{d.dispose();}
  }
});

it('FR1.3: only an unprotected overlapping enemy may fade',()=>{
  expect(foeCoverAlpha(true,{boss:false,statuses:{},action:null})).toBe(.47);
  for(const args of [{boss:true,statuses:{},action:null},{boss:false,statuses:{foregroundRead:.399},action:null},
    {boss:false,statuses:{},action:{phase:'startup'}},{boss:false,statuses:{},action:{phase:'active'}}])
    expect(foeCoverAlpha(true,args)).toBe(1);
  expect(foeCoverAlpha(false,{boss:false,statuses:{},action:null})).toBe(1);
});

it('FR1.4: shove has a physical direction and a 0.3 accessibility scale, with no reduced zoom',()=>{
  expect(cameraPush('up',1,1,5,false)).toEqual({x:0,y:-5});
  expect(cameraPush('hit',-1,1,8,true)).toEqual({x:-2.4,y:0});
  const c=new ImpactCamera();
  const event={id:1,type:'shake',time:0,amount:8,dir:1,data:{feel:'finisher'}} as const;
  c.add(event,true);
  expect(c.step(dt,9*dt,true)).toEqual({x:2.4,y:0,zoom:1});
  c.add(event,false);
  const peak=Array.from({length:8},()=>c.step(dt,dt,false)).at(-1)!;
  expect(peak.zoom).toBeCloseTo(1.04,5);
  for(let i=0;i<20;i++)c.step(dt,0,false);
  expect(c.step(dt,0,false)).toEqual({x:0,y:0,zoom:1});
});

it('FR1.1: actual J1 pauses four frames and recoils 14 px',()=>{
  const d=drill();
  try{
    tap(d.input);let paused=0,x:number|undefined;
    for(let i=0;i<110;i++){
      if(d.step().some(e=>e.type==='hit'&&e.moveId==='ground_1'))x=d.foe.x;
      if(x!==undefined&&d.game.snapshot.hitstop>0)paused++;
    }
    expect(x).toBe(480);
    expect(paused).toBe(4);
    expect(d.foe.x-x!).toBeCloseTo(14,2);
  }finally{d.dispose();}
});

it('FR1.1: J6 actually knocks the bone soldier down for 70 px, then slows only after the 9 paused frames',()=>{
  const d=drill();
  try{
    d.input.setKey('KeyJ',true);
    const hits=[];let contact=-1,startX=0,lastStopped=-1;
    const ticks:number[]=[];
    for(let i=0;i<210;i++){
      const step=d.step();
      for(const e of step)if(e.type==='hit'&&e.actorId==='player'){
        hits.push(e.moveId);
        if(e.moveId==='ground_6'){
          contact=i;startX=d.foe.x;
          d.input.setKey('KeyJ',false);
          expect(d.foe.pose).toBe('knockdown');
        }
      }
      if(contact>=0&&d.game.snapshot.hitstop>0)lastStopped=i;
      if(contact>=0)ticks.push(d.game.snapshot.time);
    }
    expect(hits).toEqual(['ground_1','ground_2','ground_3','ground_4','ground_5','ground_6']);
    expect(lastStopped-contact+1).toBe(9);
    expect(ticks[9]).toBe(ticks[8]);expect(ticks[10]).toBe(ticks[8]);
    expect(ticks[12]-ticks[8]).toBeCloseTo(dt,8);
    expect(d.foe.x-startX).toBeCloseTo(70,1);
  }finally{d.dispose();}
});

it('FR1.1: J during hitstop survives; one 200ms before real contact expires',()=>{
  const positive=drill();
  try{
    const starts:number[]=[];let hitAt=-1;
    tap(positive.input);
    for(let n=0;n<45;n++){
      if(hitAt>=0&&n===hitAt+2)tap(positive.input);
      for(const e of positive.step()){
        if(e.type==='action'&&e.phase==='start'&&e.moveId==='ground_2')starts.push(n);
        if(e.type==='hit'&&e.moveId==='ground_1'&&e.targetId==='foe')hitAt=n;
      }
    }
    expect(hitAt).toBeGreaterThanOrEqual(0);expect(starts).toHaveLength(1);
    expect(starts[0]).toBeGreaterThan(hitAt+4);
  }finally{positive.dispose();}
  const negative=drill(0,'ashbone',false,145);
  try{
    tap(negative.input,'KeyI');
    const log:{n:number;e:CombatEvent}[]=[];
    for(let n=0;n<65;n++){
      if(n===2)tap(negative.input);
      log.push(...negative.step().map(e=>({n,e})));
    }
    const n=log.find(({e})=>e.type==='hit'&&e.moveId==='sword_heavy'&&e.targetId==='foe')?.n;
    expect(n! - 2).toBe(12);
    expect(log.filter(({e})=>e.type==='action'&&e.phase==='start'&&e.moveId==='ground_1')).toEqual([]);
  }finally{negative.dispose();}
});


it('FR1.6: the damage-number toggle survives reload without changing the rest of a save',()=>{
  const original=Campaign.create('swordsman','standard',null).state;
  const off={...original,settings:{...original.settings,damageNumbers:false}};
  const next=restoreCampaign(off,null)!;
  expect(next.settings).toEqual(off.settings);
  expect(next.books).toEqual(original.books);
  expect(next.run).toEqual(original.run);
  expect(next.runes).toBe(original.runes);
});
