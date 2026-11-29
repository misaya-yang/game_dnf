import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {restoreCampaign} from '../../src/save/migrate';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';

it('FR4.4 migrates both old 6-slot loadouts and each preset without losing learned skills or progress',()=>{
  const campaign=Campaign.create('swordsman','standard',null);
  const save=campaign.state;
  save.runes=477;
  const sword=['sky_break','oath_wake','reed_wave','cinder_slash','ashen_step','swallow_blades'];
  const mage=['rime_bolt','spark_chain','falling_sun','cinder_bolt','winter_well','meridian'];
  for(const [who,slots] of [['swordsman',sword],['mage',mage]] as const){
    const b=save.books[who];b.skills={...b.skills,...Object.fromEntries(slots.map(k=>[k,1]))};
    b.equipped=[...slots];b.builds[0]=[...slots];
  }
  const newer=restoreCampaign(save,null)!;
  expect(newer.books.swordsman.equipped).toEqual(['sky_break','reed_wave','cinder_slash','ashen_step','oath_wake']);
  expect(newer.books.mage.equipped).toEqual(['rime_bolt','spark_chain','cinder_bolt','winter_well','falling_sun']);
  for(const who of ['swordsman','mage'] as const){
    expect(newer.books[who].skills).toEqual(save.books[who].skills);
    expect(newer.books[who].builds[0]).toEqual(newer.books[who].equipped);
  }
  expect(newer.runes).toBe(477);
  expect(restoreCampaign(newer,null)).toEqual(newer);
});
it('FR4.4 stays empty in an intentional ordinary gap on a previously saved 4+1 bar',()=>{
  const c=Campaign.create('swordsman','standard',null);
  c.currentBook().skills.oath_wake=1;
  expect(c.equipSkill('oath_wake',1)).toBe(false);
  expect(c.equipSkill('cinder_slash',4)).toBe(false);
  expect(c.equipSkill('oath_wake',4)).toBe(true);
  expect(c.equipSkill(null,1)).toBe(true);
  expect(restoreCampaign(c.state,null)?.books.swordsman.equipped).toEqual(c.currentBook().equipped);
});


it('FR4.1 new keyboard edges dispatch five slots, defense, movement and the new UI commands',()=>{
 const commands:string[]=[];
 const input=new InputController(new EventTarget() as Window,c=>commands.push(c));
 const tap=(code:string)=>{input.setKey(code,true);input.setKey(code,false);};
 try{
  for(const [i,k] of ['KeyU','KeyI','KeyO','KeyP','Space'].entries()){
    tap(k);expect(input.sample().events).toEqual([{kind:'skill',x:0,y:0,slot:i}]);
  }
  for(const [key,kind] of [['KeyJ','light'],['KeyK','jump'],['KeyL','dodge'],['ShiftLeft','parry'],['KeyQ','heal'],['MouseHeavy','heavy']] as const){
    input.setKey(key,true);expect(input.sample().events?.[0].kind).toBe(kind);input.setKey(key,false);input.sample();
  }
  for(const key of ['KeyE','Tab','KeyB','KeyN','Escape','KeyT'])tap(key);
  expect(commands).toEqual(['interact','map','inventory','skills','pause','reset']);
  for(const key of ['KeyH','KeyC','KeyV','KeyG','KeyR','KeyF','ShiftRight'])tap(key);
  expect(input.sample().events).toBeUndefined();
  input.setKey('KeyW',true);tap('KeyJ');const f=input.sample();
  expect(f.y).toBe(-1);expect(f.events?.[0]).toEqual({kind:'light',slot:null,x:0,y:0});
 }finally{input.dispose();}
});

it('FR4.3 remaps persist across new controllers and never write into a campaign save',()=>{
 const memory=new Map<string,string>();
 const window=Object.assign(new EventTarget(),{localStorage:{
   getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,value:string)=>memory.set(k,value),
   removeItem:(k:string)=>memory.delete(k),
 }}) as unknown as Window;
 const a=new InputController(window);
 expect(a.setKeyboard('light','KeyQ')).toBe(false);
 expect(a.setKeyboard('light','KeyZ')).toBe(true);
 a.dispose();
 const b=new InputController(window);
 try{
  b.setKey('KeyZ',true);expect(b.sample().lightPressed).toBe(true);b.setKey('KeyZ',false);
  b.setKey('KeyJ',true);expect(b.sample().lightPressed).toBe(false);
  b.resetKeyboard();expect(b.keyboardFor('light')).toBe('KeyJ');
  expect(memory.size).toBe(0);
  expect(JSON.stringify(Campaign.create('mage','standard',null).state)).not.toMatch(/KeyZ|controls_v3/);
 }finally{b.dispose();}
});

it('FR4.1 D double-tap enters run until its actual release',()=>{
 let ms=0;
 const win=Object.assign(new EventTarget(),{performance:{now:()=>ms}}) as unknown as Window;
 const input=new InputController(win);
 try{
   input.setKey('KeyD',true);expect(input.sample().running).toBe(false);
   input.setKey('KeyD',false);ms=200;input.setKey('KeyD',true);
   expect(input.sample().running).toBe(true);
   input.setKey('KeyD',false);expect(input.sample().running).toBe(false);
 }finally{input.dispose();}
});


function chargeReplay(job:'swordsman'|'mage',source:'KeyJ'|'MouseHeavy',release?:number){
 const c=Campaign.create(job,'standard',null);
 const s=new CombatSystem({player:c.getLoadout(),enemies:[],width:1280,difficulty:'standard',spawn:{x:400,y:445}});
 const input=new InputController(new EventTarget() as Window);
 const moves:{tick:number;move?:string;time:number}[]=[];
 try{
  for(let tick=0;tick<220;tick++){
   if(!tick)input.setKey(source,true);
   if(tick===release)input.setKey(source,false);
   s.update(1/60,input.sample());
   for(const e of s.drainEvents())if(e.actorId==='player'&&e.type==='action'&&e.phase==='start')moves.push({tick,move:e.moveId,time:e.time});
  }
  return moves;
 }finally{input.dispose();s.dispose();}
}
it('FR2.4: held J starts a real light immediately, without auto-spamming, then branches at 0.82s from charge',()=>{
 const short=chargeReplay('swordsman','KeyJ',64);
 const long=chargeReplay('swordsman','KeyJ',90);
 const auto=chargeReplay('swordsman','KeyJ');
 const before=chargeReplay('swordsman','KeyJ',15);
 expect(before.map(e=>e.move)).toEqual(['ground_1']);
 expect(short.map(e=>e.move)).toEqual(['ground_1','sword_charge','sword_heavy']);
 expect(long.map(e=>e.move)).toEqual(['ground_1','sword_charge','sword_crescent']);
 expect(auto.map(e=>e.move)).toEqual(['ground_1','sword_charge','sword_crescent']);
 expect(short[0].tick).toBe(0);
 expect(short[1].tick).toBe(32);
 expect(auto[2].time-auto[1].time).toBeCloseTo(1.1,8);
});
it('FR2.4: right mouse directly charges and the mage still has separate tap and beam',()=>{
 expect(chargeReplay('swordsman','MouseHeavy',30).map(e=>e.move)).toEqual(['sword_charge','sword_heavy']);
 const mage=chargeReplay('mage','KeyJ',95);
 expect(mage.map(e=>e.move)).toEqual(['mage_spark','mage_charge','mage_prism']);
 expect(mage[0].tick).toBe(0);
});

it('FR2.4 six quick J edges select the full chain without charging; a live double D + J lunges',()=>{
 const book=Campaign.create('swordsman','standard',null).getLoadout();
 const sim=()=>new CombatSystem({player:book,enemies:[],width:1280,difficulty:'standard',spawn:{x:400,y:445}});
 const game=sim(),input=new InputController(new EventTarget() as Window);
 const out:string[]=[];
 try{
   for(let n=0;n<145;n++){
    if(n%21===0&&n<=105)input.setKey('KeyJ',true);
    if(n%21===1)input.setKey('KeyJ',false);
    game.update(1/60,input.sample());
    out.push(...game.drainEvents().filter(e=>e.type==='action'&&e.phase==='start').map(e=>e.moveId!));
   }
   expect(out).toEqual(['ground_1','ground_2','ground_3','ground_4','ground_5','ground_6']);
 }finally{input.dispose();game.dispose();}
 const run=sim(),keys=new InputController(new EventTarget() as Window);
 try{
  keys.setKey('KeyD',true);keys.setKey('KeyD',false);run.update(1/60,keys.sample());
  keys.setKey('KeyD',true);keys.setKey('KeyJ',true);
  run.update(1/60,keys.sample());
  expect(run.drainEvents().find(e=>e.type==='action'&&e.phase==='start')?.moveId).toBe('sword_lunge');
 }finally{keys.dispose();run.dispose();}
});

it('FR4.2 six real J contacts are identical while W is held, and W still moves after the chain',()=>{
 const track=(north:boolean)=>{
   const c=Campaign.create('swordsman','standard',null);
   const g=new CombatSystem({player:c.getLoadout(),enemies:[{id:'bone',x:480,y:445,pack:0,
     definition:{...content.enemies.ashbone,speed:0,block:0,hp:1800,poise:1800,moves:[]}}],
     width:1280,difficulty:'standard',spawn:{x:400,y:445}});
   const ctl=new InputController(new EventTarget() as Window);
   const starts:string[]=[],hits:(string|number)[][]=[];
   let next=0,presses=0,after=0;
   try{
    if(north)ctl.setKey('KeyW',true);
    for(let n=0;n<155;n++){
     if(n===next&&presses<6){ctl.setKey('KeyJ',true);ctl.setKey('KeyJ',false);presses++;}
     g.update(1/60,ctl.sample());
     for(const e of g.drainEvents()){
       if(e.actorId!=='player')continue;
       if(e.type==='action'&&e.phase==='start'&&e.moveId)starts.push(e.moveId);
       if(e.type==='hit'&&e.targetId==='bone'){
         hits.push([e.moveId!,e.amount!,e.targetId]);
         if(hits.length<6)next=n+1;
         else after=g.player.y;
       }
     }
    }
    return {starts,hits,after,finishY:g.player.y};
   }finally{ctl.dispose();g.dispose();}
 };
 const flat=track(false),north=track(true);
 expect(flat.starts).toEqual(['ground_1','ground_2','ground_3','ground_4','ground_5','ground_6']);
 expect(flat.hits).toHaveLength(6);
 expect(north.starts).toEqual(flat.starts);
 expect(north.hits).toEqual(flat.hits);
 expect(north.finishY).toBeLessThan(flat.finishY);
});

it('FR2.5 J hit cancels to U, I cancels only once a skill starts attacking, and the payment adds exactly ten percent',()=>{
 const drive=(mode:'follow'|'early'|'awake')=>{
   const c=Campaign.create('swordsman','standard',null),book=c.currentBook();
   book.skills.oath_wake=1;c.equipSkill('oath_wake',4);
   const load=c.getLoadout();load.passives.cancelRegen=0;
   const g=new CombatSystem({player:load,enemies:[{id:'bone',x:480,y:445,pack:0,
     definition:{...content.enemies.ashbone,speed:0,block:0,hp:1800,poise:1800,moves:[]}}],
     width:1280,difficulty:'standard',spawn:{x:400,y:445}});
   const input=new InputController(new EventTarget() as Window);
   const tap=(k:string)=>{input.setKey(k,true);input.setKey(k,false);};
   const timeline:{tick:number;move?:string;phase?:string;time:number;before:number;after:number}[]=[];
   let hit=-1,firstSkill=-1,firstActive=-1;
   try{
    for(let tick=0;tick<115;tick++){
     if(tick===0)tap('KeyJ');
     if(hit>=0&&tick===hit+1)tap('KeyU');
     if(firstSkill>=0&&tick===firstSkill+1&&mode!=='follow')tap(mode==='awake'?'Space':'KeyI');
     if(firstActive>=0&&tick===firstActive+1&&mode==='follow')tap('KeyI');
     const before=g.player.stamina;
     g.update(1/60,input.sample());
     for(const e of g.drainEvents()){
      if(e.type==='hit'&&e.moveId==='ground_1'&&e.targetId==='bone')hit=tick;
      if(e.actorId==='player'&&e.type==='action'){
       timeline.push({tick,move:e.moveId,phase:e.phase,time:e.time,before,after:g.player.stamina});
       if(e.moveId===load.equipped[0]&&e.phase==='start')firstSkill=tick;
       if(e.moveId===load.equipped[0]&&e.phase==='strike')firstActive=tick;
      }
     }
    }
    return {timeline,hit,firstSkill,firstActive,max:load.stats.maxStamina,skills:load.equipped};
   }finally{input.dispose();g.dispose();}
 };
 const good=drive('follow'),early=drive('early'),awake=drive('awake');
 const [u,i]=good.skills;
 const start=(r:typeof good,move:string|null)=>r.timeline.find(e=>e.phase==='start'&&e.move===move);
 expect(good.firstSkill-good.hit).toBe(5);
 expect(good.firstActive).toBeGreaterThan(good.firstSkill);
 const chained=start(good,i)!;
 expect(chained).toBeDefined();
 expect(chained.tick).toBeGreaterThan(good.firstActive);
 expect(chained.before-chained.after).toBeCloseTo((content.skills[i!].stamina??15)+good.max*.1,8);
 const attempted=start(early,i);
 expect(attempted===undefined||attempted.tick>early.firstActive).toBe(true);
 expect(early.timeline.some(e=>e.move===u&&e.phase==='strike')).toBe(true);
 expect(start(awake,'oath_wake')?.tick).toBe(awake.firstSkill+1);
 expect(awake.firstActive).toBe(-1);
});

it('FR4.1: standard pad buttons are remapped, d-pad never moves, stick full-tilt runs after 300 ms',()=>{
  let ms=0;
  const buttons=Array.from({length:17},()=>({pressed:false}));
  const axes=[0,0,0,0];
  const pad={index:0,id:'standard test controller',connected:true,mapping:'standard',buttons,axes};
  let connected=true;
  const target=Object.assign(new EventTarget(),{performance:{now:()=>ms},navigator:{getGamepads:()=>[connected?pad:null]}}) as unknown as Window;
  const commands:string[]=[];
  const input=new InputController(target,c=>commands.push(c));
  try{
    input.sample();
    for(const [button,kind,slot] of [[0,'jump',null],[1,'dodge',null],[2,'light',null],[3,'skill',0],
        [5,'skill',1],[7,'skill',2],[6,'skill',3],[11,'skill',4],[4,'parry',null],[13,'heal',null]] as const){
      buttons[button].pressed=true;const frame=input.sample();
      expect(frame.events).toEqual([{kind,x:0,y:0,slot,padEpoch:1}]);
      expect([frame.x,frame.y]).toEqual([0,0]);
      buttons[button].pressed=false;input.sample();
    }
    for(const button of [12,8,9]){buttons[button].pressed=true;input.sample();buttons[button].pressed=false;input.sample();}
    expect(commands).toEqual(['interact','map','pause']);
    axes[0]=1;expect(input.sample().running).toBe(false);
    ms=299;expect(input.sample().running).toBe(false);
    ms=300;expect(input.sample().running).toBe(true);
    axes[0]=.5;expect(input.sample().running).toBe(false);
    buttons[2].pressed=true;expect(input.sample().light).toBe(true);
    connected=false;expect(input.sample()).toMatchObject({light:false,lightCancelled:true});
  }finally{input.dispose();}
});

it('FR2.4: sword aerial hold plunges; interrupted and blurred holds never release a charged strike',()=>{
  const loadout=Campaign.create('swordsman','standard',null).getLoadout();
  for(const scenario of ['aerial','blur','mouse-loss'] as const){
    const s=new CombatSystem({player:loadout,enemies:[],width:1280,difficulty:'standard',spawn:{x:400,y:445}});
    const target=new EventTarget();
    const input=new InputController(target as Window,undefined,()=>s.clearInput());
    const names:string[]=[];
    try{
      for(let tick=0;tick<108;tick++){
        if(tick===0&&scenario==='aerial'){input.setKey('KeyK',true);input.setKey('KeyK',false);}
        if(tick===(scenario==='aerial'?3:0))input.setKey(scenario==='mouse-loss'?'MouseLight':'KeyJ',true);
        if(tick===59&&scenario==='blur'){target.dispatchEvent(new Event('blur'));input.setKey('KeyJ',false);}
        if(tick===59&&scenario==='mouse-loss')input.cancelPointerKey('MouseLight');
        s.update(1/60,input.sample());
        for(const e of s.drainEvents())if(e.actorId==='player'&&e.type==='action'&&e.phase==='start')names.push(e.moveId!);
      }
      if(scenario==='aerial'){expect(names).toContain('air_3');expect(names).not.toContain('sword_charge');}
      else expect(names).toEqual(['ground_1','sword_charge']);
    }finally{input.dispose();s.dispose();}
  }
});
