import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {restoreCampaign} from '../../src/save/migrate';
import {hitFeel} from '../../src/game/feel/hitFeel';

it('FR1.1 exposes the eleven base levels and the awakening finisher with the complete schema',()=>{
  expect(Object.keys(hitFeel).sort()).toEqual([
    'light','light_mid','launch','finisher','heavy','slam','break','parry','room_clear','guard','player_hurt','ultimate',
  ].sort());
  const fields=['stopFrames','targetShakePx','knockbackPx','knockbackMode','cameraPx','cameraDirection',
    'cameraRecoveryMs','zoom','flashFrames','flashMode','flashOpacity','sparkPx','sparkStyle','timeScale','slowMs'].sort();
  for(const row of Object.values(hitFeel))expect(Object.keys(row).sort()).toEqual(fields);
});

const tap=(keys:InputController)=>{keys.setKey('KeyJ',true);keys.setKey('KeyJ',false);};
const frame=1/60;
function lightContact(rank:'normal'|'elite'|'boss'='normal',poise=1000){
  const c=new Campaign(undefined,null);
  const s=new CombatSystem({player:c.getLoadout(),width:1280,difficulty:'standard',spawn:{x:350,y:445},enemies:[{
    id:'bone',x:415,y:445,pack:0,definition:{...content.enemies.ashbone,speed:0,moves:[],block:0,hp:950,poise,elite:rank==='elite',boss:rank==='boss'},
  }]});
  const keys=new InputController(new EventTarget() as Window);
  let pause=0,contact=false,stopX=0,impact;
  try{
    tap(keys);
    for(let tick=0;tick<100;tick++){
      s.update(frame,keys.sample());
      const hit=s.drainEvents().find(e=>e.type==='hit'&&e.moveId==='ground_1'&&e.targetId==='bone');
      if(hit){contact=true;stopX=s.enemies[0].x;impact=hit.data?.impact;}
      if(contact&&s.snapshot.hitstop>0)pause++;
    }
    expect(contact).toBe(true);
    return {pause,distance:s.enemies[0].x-stopX,impact};
  }finally{keys.dispose();s.dispose();}
}

it('FR1.1 J1 gives four measured fixed-step frames and 14 pixels of recoil',()=>{
  const {pause,distance}=lightContact();
  expect(pause).toBe(4);
  expect(Math.abs(distance-14)).toBeLessThanOrEqual(2);
});

it('FR1.1 the same actual J1 gives an elite 60% recoil and a boss none',()=>{
  const normal=lightContact(),elite=lightContact('elite'),boss=lightContact('boss');
  expect([normal.pause,elite.pause,boss.pause]).toEqual([4,4,4]);
  expect(elite.distance).toBeCloseTo(8.4,2);
  expect(elite.distance/normal.distance).toBeCloseTo(.6,4);
  expect(boss.distance).toBe(0);
});

it('FR7.1 changing the live table affects the next actual J1 contact',()=>{
  const original=hitFeel.light.stopFrames;
  try{
    hitFeel.light.stopFrames=7;
    expect(lightContact().pause).toBe(7);
  }finally{hitFeel.light.stopFrames=original;}
});

it('FR1.1 chooses the longer actual pause when a J1 also breaks poise',()=>{
  const original=hitFeel.break.stopFrames;
  try{
    expect(lightContact('normal',1)).toMatchObject({pause:12,impact:'break'});
    hitFeel.break.stopFrames=1;
    expect(lightContact('normal',1)).toMatchObject({pause:4,impact:'break'});
  }finally{hitFeel.break.stopFrames=original;}
});

it('FR1.1 six fresh J inputs reach a true J6 hit that freezes nine frames',()=>{
  const c=new Campaign(JSON.parse(readFileSync(new URL('../v2/fixtures/first-herl-neutral-confirm.raw.json',import.meta.url),'utf8')),null);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width!,difficulty:c.state.difficulty,
    spawn:{x:176,y:445},seed:c.state.runCounter+17});
  s.restore(c.checkpoint()!);
  const keys=new InputController(new EventTarget() as Window);
  const hits:string[]=[];
  // Approach on the centre line and attack after the reworked Herl opener.
  let next=211,pause=0;
  try{
    for(let tick=0;tick<340;tick++){
      if(tick===0)keys.setKey('KeyD',true);
      if(tick===151)keys.setKey('KeyD',false);
      if(tick===next)tap(keys);
      s.update(frame,keys.sample());
      for(const e of s.drainEvents())if(e.type==='hit'&&e.actorId==='player'&&e.targetId==='chief/chief'&&/^ground_/.test(e.moveId??'')){
        hits.push(e.moveId!);
        if(e.moveId!=='ground_6')next=tick+1;
      }
      if(hits.at(-1)==='ground_6'){
        if(s.snapshot.hitstop<=0)break;
        pause++;
      }
    }
    expect(hits).toEqual(['ground_1','ground_2','ground_3','ground_4','ground_5','ground_6']);
    expect(pause).toBe(9);
  }finally{keys.dispose();s.dispose();}
});

it('FR1.1 one equipped lance cast through two spaced enemies uses the first pause then a two-frame repeat',()=>{
  const saved=JSON.parse(readFileSync(new URL('../v2/fixtures/real-learned-kiln-replay.raw.json',import.meta.url),'utf8'));
  const c=new Campaign(restoreCampaign(saved,null)!,null);
  expect(c.equipSkill('ember_lance',3)).toBe(true);
  const s=new CombatSystem({player:c.getLoadout(),width:1280,difficulty:'standard',spawn:{x:350,y:445},
    enemies:[515,645].map((x,i)=>({id:'bone'+i,x,y:445,pack:0,
      definition:{...content.enemies.ashbone,speed:0,moves:[],block:0,hp:950,poise:1000}}))});
  const keys=new InputController(new EventTarget() as Window);
  const hits:unknown[]=[];
  try{
    keys.setKey('KeyP',true);keys.setKey('KeyP',false);
    for(let tick=0;tick<120;tick++){
      s.update(frame,keys.sample());
      for(const e of s.drainEvents())if(e.type==='hit'&&e.moveId==='ember_lance'){
        hits.push([e.targetId,Math.round(s.snapshot.hitstop/frame)]);
      }
    }
    expect(hits).toEqual([['bone0',4],['bone1',2]]);
  }finally{keys.dispose();s.dispose();}
});

it('FR1.1 buffered J survives more paused frames than the whole ordinary input window',()=>{
  const c=new Campaign(undefined,null);
  const original=hitFeel.light.stopFrames;
  function run(buffer:boolean){
    const s=new CombatSystem({player:c.getLoadout(),width:1280,difficulty:'standard',spawn:{x:350,y:445},enemies:[{
      id:'bone',x:415,y:445,pack:0,definition:{...content.enemies.ashbone,speed:0,moves:[],block:0,hp:950,poise:1000},
    }]});
    const keys=new InputController(new EventTarget() as Window);
    const starts:string[]=[];
    let contact=-1,after=-1;
    try{
      tap(keys);
      for(let tick=0;tick<95;tick++){
        if(contact>=0&&tick===contact+2&&buffer)tap(keys);
        s.update(frame,keys.sample());
        for(const e of s.drainEvents()){
          if(e.type==='hit'&&e.moveId==='ground_1')contact=tick;
          if(e.actorId==='player'&&e.type==='action'&&e.phase==='start'){
            starts.push(e.moveId!);
            if(e.moveId==='ground_2')after=tick;
          }
        }
      }
      expect(contact).toBeGreaterThanOrEqual(0);
      return {starts,delay:after-contact};
    }finally{keys.dispose();s.dispose();}
  }
  try{
    hitFeel.light.stopFrames=26; // Longer than the 9 simulation-frame input window.
    const pressed=run(true),untouched=run(false);
    expect(pressed.starts).toEqual(['ground_1','ground_2']);
    expect(pressed.delay).toBeGreaterThan(26);
    expect(untouched.starts).toEqual(['ground_1']);
  }finally{hitFeel.light.stopFrames=original;}
});

it('FR1.1 a real close rear parry pushes the attacker away and keeps brief neutral riposte',()=>{
  const c=new Campaign(undefined,null);
  function run(reply:boolean){
    const s=new CombatSystem({player:c.getLoadout(),width:1280,difficulty:'standard',spawn:{x:400,y:445},enemies:[{
      id:'hound',x:373,y:445,pack:0,definition:{...content.enemies.thornhound,speed:0,hp:950,poise:1000,
        moves:content.enemies.thornhound.moves.filter(m=>m.id==='thornhound-0')},
    }]});
    const keys=new InputController(new EventTarget() as Window);
    let guarded=false,contact:number|undefined,x=0,hitstop=0,answered=false,riposte=0;
    const tapKey=(key:string)=>{keys.setKey(key,true);keys.setKey(key,false);};
    try{
      for(let t=0;t<190;t++){
        const strike=s.enemies[0].action;
        if(!guarded&&strike?.phase==='startup'&&strike.startup-strike.elapsed<.10){tapKey('ShiftLeft');guarded=true;}
        if(reply&&!answered&&contact!==undefined&&s.snapshot.time-contact>.28){tapKey('KeyJ');answered=true;}
        s.update(frame,keys.sample());
        for(const e of s.drainEvents()){
          if(e.type==='parry'&&e.targetId==='hound'){
            contact=s.snapshot.time;x=s.enemies[0].x;hitstop=Math.round(s.snapshot.hitstop/frame);
            expect(x).toBeLessThan(s.player.x);
          }
          if(e.type==='hit'&&e.moveId==='riposte'&&e.targetId==='hound')riposte+=1;
        }
        if(contact!==undefined&&s.snapshot.time-contact>.76)break;
      }
      expect(guarded).toBe(true);
      expect(contact).toBeDefined();
      expect(s.player.hp).toBe(s.player.maxHp);
      return {distance:x-s.enemies[0].x,hitstop,riposte};
    }finally{keys.dispose();s.dispose();}
  }
  const push=run(false),answer=run(true);
  expect(push.hitstop).toBe(10);
  expect(Math.abs(push.distance-50)).toBeLessThanOrEqual(2);
  expect(push.riposte).toBe(0);
  expect(answer.riposte).toBe(1);
});
