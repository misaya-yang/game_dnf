import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

// Choir is a byte-exact game-written checkpoint, first visit at level 5.
// Vestry was reached from a real paid-Q1 Greyharbor export, accepting Q2 and
// executing the three actual market kills through the campaign and input APIs.
const receipts={
  choir:['first-sword-bell-choir-standard.raw.json','062761b8744f8fc99e0e84a586f7841f37df8f1fa536f5bd10f558377732b8d8'],
  vestry:['first-sword-bell-vestry-natural-cpu.raw.json','f0d992f428fd299853fa64938545c700c1ed0e60a585806d9af07ac63afa9c68'],
  script:['first-sword-bell-script-guard.raw.json','c58dd78fafbaae7044b568cf4ed064bbfc6156d17ef459ebf5dc0a7fe8c70266'],
} as const;
type Location=keyof typeof receipts;
type Edge=readonly [number,string,boolean];
type Play='away'|'toward'|'neutral'|'airJ'|'keepJ'|'Q';
function run(room:Location,play:Play){
  const [fixture,sig]=receipts[room],raw=readFileSync(new URL('./fixtures/'+fixture,import.meta.url));
  expect(createHash('sha256').update(raw).digest('hex')).toBe(sig);
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.room]).toEqual(['swordsman','standard',5,room]);
  expect(c.state.run?.slain.market).toHaveLength(3);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},
    difficulty:'standard',seed:c.state.runCounter+17});
  s.restore(c.checkpoint()!);
  const input=new InputController(new EventTarget() as Window),p=s.player;
  const actAt=room==='choir'?69:room==='vestry'?105:87;
  const beginAt=room==='choir'?20:room==='vestry'?56:40;
  const keys:Edge[]=[[0,'KeyD',true],[beginAt,'KeyJ',true]];
  if(room!=='script'){
    const lean=room==='choir'?'KeyS':'KeyW';
    keys.push([0,lean,true],[12,lean,false]);
  }
  keys.splice(1,0,[room==='choir'?14:beginAt,'KeyD',false]); // movement key offs delivered before J
  const n=actAt+1;
  if(play!=='keepJ'&&play!=='airJ')keys.push([n,'KeyJ',false]);
  if(play==='Q')keys.push([n,'KeyQ',true],[n+1,'KeyQ',false]);
  else if(play!=='keepJ'){
    if(play==='away'||play==='toward')keys.push([n,play==='away'?'KeyA':'KeyD',true]);
    keys.push([n,'Space',true],[n+1,'Space',false]);
    if(play==='away'||play==='toward')keys.push([n+11,play==='away'?'KeyA':'KeyD',false]);
  }
  let contact:{t:number,v:CombatEvent}|undefined,debit:number|undefined;
  let atHit={x:0,y:0,z:0,h:0},after={...atHit};const journal:{t:number,v:CombatEvent}[]=[];
  for(let t=0;t<=actAt+55;t++){
    for(const [at,key,down]of keys)if(at===t)input.setKey(key,down);
    const st=p.stamina;s.update(1/60,input.sample());
    if(t===actAt)atHit={x:p.x,y:p.y,z:p.z,h:p.hp};
    if(t===actAt+18)after={x:p.x,y:p.y,z:p.z,h:p.hp};
    for(const v of s.drainEvents()){
      journal.push({t,v});
      if(v.type==='hit'&&v.actorId==='player'&&v.moveId==='ground_4'&&!contact)contact={t,v};
      if(v.moveId==='cinder_slash'&&v.type==='action'&&v.phase==='start')debit=st-p.stamina;
    }
  }
  const jump=journal.find(({v})=>v.moveId==='jump'&&v.actorId==='player'&&['start','chase'].includes(v.phase||''));
  const hits=(move:string)=>journal.filter(({v})=>v.type==='hit'&&v.actorId==='player'&&v.moveId===move).map(({v})=>[v.targetId,v.amount]);
  const elite=s.enemies.find(e=>e.uid===contact?.v.targetId)?.elite;
  const ev=journal.map(({t,v})=>[t,v.moveId,v.phase,v.dir,v.targetId]);input.dispose();s.dispose();return {contact,jump,hits,elite,debit,atHit,after,ev};
}
it.each([['vestry','vestry/mob0',105,112,true],['choir','choir/mob0',69,76,false]] as const)(
  '%s：同一真J4挑升之后朝后+A/Space出普通后跳，不被牵回去；中立仍追', (room,id,hit,jump,isElite)=>{
    const retreat=run(room,'away'),forward=run(room,'toward'),neutral=run(room,'neutral'),air=run(room,'airJ');
    for(const v of [retreat,forward,neutral,air]){
      expect(v.contact).toMatchObject({t:hit,v:{targetId:id,amount:43,data:{impact:'launch'}}});
      expect(v.elite).toBe(isElite);expect(v.jump?.t).toBe(jump);
      expect(v.atHit).toEqual(retreat.atHit);
    }
    expect(retreat.jump?.v).toMatchObject({phase:'start',dir:-1});expect(retreat.after.x-retreat.atHit.x).toBeLessThan(-20);
    expect(retreat.after.y).toBeCloseTo(retreat.atHit.y,6);expect(retreat.after.h).toBe(retreat.atHit.h);
    for(const follow of [forward,neutral,air])expect(follow.jump?.v).toMatchObject({phase:'chase',dir:1});
    expect(air.hits('air_1')).toContainEqual([id,40]);
  });
it('同一精英可以继续 J5→J6 把他砸回地面或原窗口接11气力确认Q；不强制跳',()=>{
  const ground=run('vestry','keepJ'),fire=run('vestry','Q');
  expect(ground.jump).toBeUndefined();expect(ground.hits('ground_5')).toEqual([['vestry/mob0',47]]);
  expect(ground.hits('ground_6')).toEqual([['vestry/mob0',60]]);
  expect(ground.ev).toContainEqual([143,'ground_6',undefined,1,'vestry/mob0']);
  expect(fire.jump).toBeUndefined();expect(fire.hits('cinder_slash')).toEqual([['vestry/mob0',82]]);
  expect(fire.debit).toBe(11);expect(fire.ev.some(e=>e[1]==='cinder_slash'&&e[2]==='confirm')).toBe(true);
});
it('回廊真盾只格挡并未挑起时，按A+Space不白送J4跳取消',()=>{
  const block=run('script','away');
  expect(block.contact).toMatchObject({t:87,v:{targetId:'script/mob1',amount:19,data:{impact:'guard',blocked:true}}});
  expect(block.jump).toBeUndefined();
});
