import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {runtime,type Interaction} from '../../src/game/Runtime';
import {FirstRoomThreshold} from '../../src/game/scenes/firstRoomThreshold';
import {EMPTY_INPUT,type ClassId,type CombatEvent,type InputFrame} from '../../src/shared/types';

function actualRoom(classId:ClassId,atThreshold:boolean){
 const c=Campaign.newGame(classId,'standard',null);
 expect(c.acceptQuest('q1','keeper')).toBe(true);
 expect(c.enterDungeon('rootcourt')).toBe(true);
 const r=c.currentRoom()!;
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:r.width||1280,difficulty:c.state.difficulty,
  seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const threshold=new FirstRoomThreshold(),kills:CombatEvent[]=[];
 const xGate=sim.width-103,yGate=449,spot=()=>Math.hypot(sim.player.x-xGate,(sim.player.y-yGate)*1.32);
 const step=(input:InputFrame)=>{
  sim.update(1/60,input);
  for(const e of sim.drainEvents())if(e.type==='kill'&&e.targetId){
   const foe=sim.enemies.find(a=>a.uid===e.targetId)!;
   expect(c.recordKill(e.targetId,foe.definitionId)).toBe(true);
   sim.applyLoadout(c.getLoadout());kills.push(e);
  }
  return threshold.sample(c.doorOpen('kiln'),spot()<43);
 };
 try{
  expect(r.key).toBe('path');expect(c.doorOpen('kiln')).toBe(false);
  if(atThreshold)for(let t=0;sim.player.x<xGate-4&&t<520;t++)step({...EMPTY_INPUT,x:1});
  let holds=false;
  for(let t=0;t<2400&&!sim.player.dead&&!c.doorOpen('kiln');t++){
   const p=sim.player,foes=sim.enemies.filter(a=>!a.dead).sort((a,b)=>Math.hypot(a.x-p.x,(a.y-p.y)*1.45)-Math.hypot(b.x-p.x,(b.y-p.y)*1.45));
   const e=foes[0];if(!e)break;
   const dx=e.x-p.x,dy=e.y-p.y,xa=Math.abs(dx),ya=Math.abs(dy),dir=dx<0?-1:1,yd=dy<0?-1:1;
   const mage=classId==='mage',x=(!atThreshold&&xa>(mage?190:76))||p.dir!==dir?dir:0;
   const y=ya>(mage?23:13)&&(!atThreshold||Math.abs(p.y+yd*4-yGate)<22)?yd:0;
   const light=xa<(mage?495:115)&&ya<52;
   const actions={...EMPTY_INPUT,x,y,light,lightPressed:light,heal:p.hp<90&&!p.cooldowns.heal&&p.flasks>0};
   if((t%7===0)&&!p.action&&ya<52&&xa<(mage?556:135)){
    const id=mage?'cinder_bolt':'cinder_slash';if(!p.cooldowns[id])actions.skill=0;
   }
   holds=step(actions);
  }
  expect([sim.player.dead,c.doorOpen('kiln'),kills.length],JSON.stringify({hp:sim.player.hp,p:[sim.player.x,sim.player.y],foes:sim.enemies.map(e=>[e.x,e.y,e.hp]),kills})).toEqual([false,true,2]);
  const unlock={foot:{x:sim.player.x,y:sim.player.y,z:sim.player.z},distance:spot(),holds,kills:kills.map(e=>e.targetId)};
  if(!atThreshold)for(let t=0;spot()>=43&&t<520;t++){
   const p=sim.player;holds=step({...EMPTY_INPUT,x:p.x<xGate?1:-1,y:Math.abs(p.y-yGate)>7?(p.y<yGate?1:-1):0});
  }
  const approach={holds,distance:spot()};
  expect(approach.distance).toBeLessThan(43);
  // This calls the same Campaign transition as the existing explicit G
  // handler; automatic entry is deliberately decided separately above.
  expect(c.enterRoom('kiln',sim.checkpoint())).toBe(true);
  expect(c.state.run?.visited).toEqual(['path','kiln']);
  expect(c.state.run?.slain.path).toEqual(unlock.kills);
  return {unlock,approach};
 }finally{sim.dispose();}
}

it('fresh standard mage clears two real enemies on the threshold without automatically leaving the strike behind',()=>{
 const r=actualRoom('mage',true);
 expect(r.unlock.distance).toBeLessThan(43);
 expect(r.unlock.holds).toBe(true);
 expect(r.approach.holds).toBe(true);
});

it('fresh standard sword clears away from the threshold and the first walk into the open way is not blocked',()=>{
 const r=actualRoom('swordsman',false);
 expect(r.unlock.distance).toBeGreaterThan(43);
 expect(r.unlock.holds).toBe(false);
 expect(r.approach.holds).toBe(false);
});

it('leaving and walking back lifts a gate held by arrival before unlock; reload on the open threshold needs G once',()=>{
 const t=new FirstRoomThreshold();
 expect([t.sample(false,true),t.sample(true,true),t.sample(true,true),t.sample(true,false),t.sample(true,true)])
   .toEqual([false,true,true,false,false]);
 expect(new FirstRoomThreshold().sample(true,true)).toBe(true);
});

it('mutable scene marks publish real lock and G changes without aliasing the previous HUD snapshot',()=>{
 const m:Interaction={kind:'door',id:'kiln',name:'废弃炭窑',x:1177,y:449,open:false};
 runtime.interaction(null);
 try{
  runtime.interaction(m);const closed=runtime.getSnapshot();m.open=true;m.entryRequiresUse=true;
  expect(closed.interaction).toMatchObject({open:false});
  runtime.interaction(m);const hold=runtime.getSnapshot();
  expect(hold.revision).toBeGreaterThan(closed.revision);expect(hold.interaction).toMatchObject({open:true,entryRequiresUse:true});
  delete m.entryRequiresUse;
  runtime.interaction(m);expect(runtime.getSnapshot().interaction?.entryRequiresUse).toBeUndefined();
  expect(hold.interaction?.entryRequiresUse).toBe(true);
 }finally{runtime.interaction(null);}
});
