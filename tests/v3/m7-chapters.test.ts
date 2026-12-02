import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {SAVE_KEY} from '../../src/save/storage';

function resume(name:string){
  let raw=readFileSync(new URL('../v2/fixtures/'+name+'.raw.json',import.meta.url),'utf8');
  return Campaign.load({getItem:k=>k===SAVE_KEY?raw:null,setItem:(_,s)=>{raw=s;}})!;
}

const encounters=[
  ['bellsaint','first-mage-bell-chief-audio'],
  ['tidalwidow','earned-mage-tidalwell-chief'],
  ['frostking','earned-mage-bonepass-chief'],
  ['sunbeast','ctq-mage-post-q4'],
  ['ringless','earned-native-sword-final-chief']
] as const;

it.each(encounters)('%s has two playable phases, follows its graph and dies to normal inputs', (id,save)=>{
  const c=resume(save),def=content.bosses[id],graph=def.graph!,manaUser=c.state.classId==='mage';
  for(const phase of [1,2] as const){
    const available=graph.moves.filter(m=>m.phases.includes(phase));
    expect(available.length).toBeGreaterThanOrEqual(5);
    expect(available.filter(m=>m.beats.some(b=>b.next?.length)&&m.beats.length>=3).length).toBeGreaterThanOrEqual(2);
    expect(available.some(m=>m.beats.some(b=>b.mechanic===def.signature))).toBe(true);
  }
  const game=new CombatSystem({player:c.getLoadout(),difficulty:'standard',width:1420,seed:c.state.runCounter+17,
    spawn:{x:176,y:445},enemies:[{id:'chief/chief',definition:def,pack:0,x:925,y:448,chief:true}]});
  const keyboard=new InputController(new EventTarget() as Window),p=game.player,b=game.enemies[0],held=new Set<string>();
  const tap=(k:string)=>{keyboard.setKey(k,true);keyboard.setKey(k,false);};
  const casts=new Set<string>(),actions=new Set<string>();let transition=-1,firstAfter=-1,clear=false;
  try{
    for(let n=0;n<13500&&!b.dead&&!p.dead;n++){
      const dx=b.x-p.x,dy=b.y-p.y,close=Math.abs(dx),slotKeys=['KeyU','KeyI','KeyO','KeyP'];
      const wanted=new Set<string>();
      const collapsed=b.statuses.bossCollapse>.18;
      const reach=manaUser&&!collapsed?336:76;
      if(close>reach||dx*p.dir<0)wanted.add(dx>0?'KeyD':'KeyA');
      if(Math.abs(dy)>12)wanted.add(dy>0?'KeyS':'KeyW');
      for(const k of held)if(!wanted.has(k))keyboard.setKey(k,false);
      for(const k of wanted)if(!held.has(k))keyboard.setKey(k,true);
      held.clear();for(const k of wanted)held.add(k);
      const attack=b.action,imminent=attack?.phase==='startup'&&attack.startup-attack.elapsed<.12;
      if(p.hp<p.maxHp*.55&&p.flasks&&!p.cooldowns.heal&&n%7===0)tap('KeyQ');
      else if(imminent&&!p.cooldowns.dodge&&close<200&&n%4===0)tap('KeyL');
      else if(collapsed&&close<130&&n%5===0)tap('KeyJ');
      else if(close<reach+64&&Math.abs(dy)<45){
        const slots=c.currentBook().equipped;
        const ready=slots.findIndex((s,i)=>i<4&&s&&s!=='ashen_step'&&s!=='rime_step'&&!p.cooldowns[s]);
        if(ready>=0&&n%19===0)tap(slotKeys[ready]);
        else if(n%11===0)tap('KeyJ');
      }
      game.update(1/60,keyboard.sample());
      for(const e of game.drainEvents()){
        if(e.type==='clear')clear=true;
        if(e.type==='hit'&&e.actorId==='player'&&e.moveId)casts.add(e.moveId);
        if(e.type==='phase'&&e.actorId===b.uid){transition=e.time;expect(e.duration).toBe(1.5);}
        if(e.actorId===b.uid&&e.phase==='windup'&&e.moveId){
          actions.add(e.moveId);
          if(transition>=0&&firstAfter<0)firstAfter=e.time;
        }
      }
    }
    expect({boss:b.hp,player:p.hp,moves:[...actions],landed:[...casts]}).toMatchObject({boss:0});
    expect(clear).toBe(true);expect(transition).toBeGreaterThan(0);
    expect(firstAfter-transition).toBeGreaterThanOrEqual(1.49);
    expect(casts.size).toBeGreaterThanOrEqual(2);
    if(manaUser)expect(casts.has('mage_spark')).toBe(true);
  }finally{keyboard.dispose();game.dispose();}
});

it('new later rooms pay the original XP and runes, and old saves keep their living and slain actors',()=>{
  const sample=resume('q1-native-mage-greyharbor');
  expect(sample.acceptQuest('q2','scribe')).toBe(true);
  expect(sample.enterDungeon('belltower')).toBe(true);
  const r=sample.currentRoom()!,foes=sample.spawns();
  expect(r.waves).toBe(true);
  const old=content.dungeons.belltower.rooms[0].foes;
  expect(foes.length).toBeGreaterThan(old.length);
  expect(sample.recordKill(foes.at(-1)!.id)).toBe(false);
  for(const f of foes)expect(sample.recordKill(f.id)).toBe(true);
  expect(sample.state.run!.earned.xp).toBe(old.reduce((sum,v)=>sum+content.enemies[v.type].xp,0));
  expect(sample.state.run!.earned.runes).toBe(old.reduce((sum,v)=>sum+content.enemies[v.type].reward,0));
  expect(sample.recordKill(foes.at(-1)!.id)).toBe(false);
  const oldRun=resume('first-sword-bell-script-guard');
  expect(oldRun.currentRoom()?.waves).toBeFalsy();
  expect(oldRun.spawns().length).toBeLessThanOrEqual(content.dungeons.belltower.rooms[1].foes.length);
});

it('a travelling mage spark freezes four fixed steps on a live target and none on an empty lane',()=>{
  const c=Campaign.newGame('mage','standard',null);
  function cast(y:number){
    const sim=new CombatSystem({player:c.getLoadout(),width:1280,difficulty:'standard',spawn:{x:200,y:440},
      enemies:[{id:'bone',x:388,y,pack:0,definition:{...content.enemies.ashbone,speed:0,hp:950,poise:1000,moves:[]}}]});
    const io=new InputController(new EventTarget() as Window);
    let hits=0,stopped=0,travelled=false;
    try{
      io.setKey('KeyJ',true);io.setKey('KeyJ',false);
      for(let i=0;i<100;i++){
        sim.update(1/60,io.sample());
        travelled||=sim.snapshot.projectiles.some(p=>p.x>240);
        hits+=sim.drainEvents().filter(e=>e.type==='hit'&&e.moveId==='mage_spark'&&e.targetId==='bone').length;
        if(sim.snapshot.hitstop>0)stopped++;
      }
      return {hits,stopped,travelled};
    }finally{io.dispose();sim.dispose();}
  }
  expect(cast(440)).toEqual({hits:1,stopped:4,travelled:true});
  expect(cast(555)).toEqual({hits:0,stopped:0,travelled:true});
});
