import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {bellDirectionReadout} from '../../src/ui/bossReadout';

const save=readFileSync(new URL('../v2/fixtures/sword-bell-chief-before-hook.raw.json',import.meta.url),'utf8');

function readRite(returnToBell:boolean){
  const campaign=new Campaign(JSON.parse(save),null);
  const game=new CombatSystem({player:campaign.getLoadout(),enemies:campaign.spawns(),width:campaign.currentRoom()!.width!,
    spawn:{x:176,y:445},difficulty:campaign.state.difficulty,seed:campaign.state.runCounter+17});
  game.restore(campaign.checkpoint()!);
  const input=new InputController(new EventTarget() as Window);
  const player=game.player,boss=game.enemies[0],held=new Set<string>();
  const tap=(key:string)=>{input.setKey(key,true);input.setKey(key,false);};
  let center:{x:number;y:number}|undefined,quiet=false;
  const hits:{time:number;kind:string|undefined}[]=[],openings:number[]=[];
  try{
    for(let n=0;n<4500&&!player.dead&&!boss.dead;n++){
      const dx=boss.x-player.x;
      let goalX=boss.x-(dx>=0?48:-48),goalY=boss.y;
      if(center){
        const near=hits.length===0||(returnToBell&&hits.length>=2);
        goalX=center.x+(center.x>225?-1:1)*(near?64:182);
        goalY=center.y;
      }
      const wanted=new Set<string>();
      if(Math.abs(goalX-player.x)>6)wanted.add(goalX>player.x?'KeyD':'KeyA');
      if(Math.abs(goalY-player.y)>5)wanted.add(goalY>player.y?'KeyS':'KeyW');
      for(const key of held)if(!wanted.has(key))input.setKey(key,false);
      for(const key of wanted)if(!held.has(key))input.setKey(key,true);
      held.clear();for(const key of wanted)held.add(key);
      if(boss.phase===1&&Math.abs(dx)<142&&Math.abs(player.y-goalY)<40){
        if(n%12===0)tap('KeyJ');
        if(n%30===0){
          const slot=['cinder_slash','sky_break','ashen_step','reed_wave'].findIndex(s=>s!=='ashen_step'&&!player.cooldowns[s]);
          if(slot>=0)tap(['KeyU','KeyI','KeyO','KeyP'][slot]);
        }
      }
      if(player.hp<player.maxHp*.6&&player.flasks&&!player.cooldowns.heal)tap('KeyQ');
      game.update(1/60,input.sample());
      for(const event of game.drainEvents()){
        if(event.moveId!=='bellsaint-rite')continue;
        if(boss.phase===2&&!center&&event.phase==='windup')center={x:event.x!,y:event.y!};
        if(!center)continue;
        if(event.type==='zone'&&event.phase==='pulse')hits.push({time:event.time,kind:event.kind});
        if(event.phase==='opening')openings.push(event.time);
      }
      if(center&&hits.length===2&&bellDirectionReadout(boss,game.snapshot.zones)?.includes('空拍'))quiet=true;
      if(hits.length===3)break;
    }
    return {hits,openings,quiet};
  }finally{input.dispose();game.dispose();}
}

it.each([true,false])('第二誓相空出整拍，尾钟才判定是否回到钟边 · 回位 %s',returnToBell=>{
  const {hits,openings,quiet}=readRite(returnToBell);
  expect(hits.map(v=>v.kind)).toEqual(['ritual-ring','ritual-circle','ritual-ring']);
  expect(hits[1].time-hits[0].time).toBeCloseTo(1.23,1);
  expect(hits[2].time-hits[1].time).toBeCloseTo(2.46,1);
  expect(quiet).toBe(true);
  expect(openings).toEqual(returnToBell?[hits[2].time]:[]);
});
