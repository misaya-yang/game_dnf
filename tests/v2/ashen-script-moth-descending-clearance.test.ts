import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import {foeClip,foePresentationModel,monsterId,nativeFoe} from '../../src/game/animation/foeRig';
import type {CombatEvent} from '../../src/shared/types';

const moth='script/mob2',dive='moth-0',rnd=(n:number)=>+n.toFixed(5);
function script(jumpAt?:number,answer=false){
  const raw=readFileSync(new URL('./fixtures/first-sword-bell-script-guard.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe('c58dd78fafbaae7044b568cf4ed064bbfc6156d17ef459ebf5dc0a7fe8c70266');
  const c=new Campaign(JSON.parse(raw),null);
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.runCounter,c.missionStatus('q2'),c.currentRoom()?.key])
    .toEqual(['swordsman','standard',5,2,'active','script']);
  const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    seed:c.state.runCounter+17,spawn:{x:176,y:445},difficulty:c.state.difficulty});
  g.restore(c.checkpoint()!);
  const p=g.player,m=g.enemies.find(x=>x.uid===moth)!,input=new InputController(new EventTarget() as Window);
  expect([p.hp,m.hp,m.definitionId]).toEqual([316,105,'moth']);
  const events:Array<CombatEvent&{tick:number}>=[],frames=[];
  const tap=(k:string)=>{input.setKey(k,true);input.setKey(k,false);};
  try{
    for(let t=0;t<268;t++){
      if(t===0||t===160)input.setKey('KeyD',t===0);
      if(t===0||t===9)input.setKey('KeyW',t===0);
      if(t===jumpAt)tap('Space');
      if(answer&&t===242){input.setKey('KeyA',true);tap('KeyJ');}
      if(answer&&t===243)input.setKey('KeyA',false);
      g.update(1/60,input.sample());
      events.push(...g.drainEvents().map(e=>({...e,tick:t})));
      const lane=g.snapshot.zones.find(z=>z.owner===moth&&z.kind==='tell-charge');
      const art=foePresentationModel(m,foeClip(m,nativeFoe(m)??monsterId(m)),0);
      frames.push({p:[rnd(p.x),rnd(p.y),rnd(p.z),p.hp],a:[rnd(m.x),rnd(m.y),rnd(m.z),m.hp],
        pzPrev:rnd(p.previous.z),foeTop:rnd(body(m).height+Math.max(m.z,m.previous.z)),aHeight:body(m).height,
        inv:rnd(p.invulnerable),motion:m.action?.id,phase:m.action?.phase,
        art:[art.key,art.frame,rnd(art.layout[4]*art.scale)],
        tell:lane&&[lane.x,lane.y,lane.targetX,lane.targetY,lane.depth,lane.active]});
    }
  }finally{input.dispose();g.dispose();}
  return {frames,events,
    hit:events.find(e=>e.actorId===moth&&e.moveId===dive&&e.type==='hit'&&e.targetId==='player'),
    land:events.find(e=>e.actorId===moth&&e.moveId===dive&&e.type==='land'),
    wind:events.find(e=>e.actorId===moth&&e.moveId===dive&&e.phase==='windup'),
    strike:events.find(e=>e.actorId===moth&&e.moveId===dive&&e.phase==='strike'),
    open:events.find(e=>e.actorId===moth&&e.moveId===dive&&e.phase==='opening'),
    reply:events.find(e=>e.actorId==='player'&&e.targetId===moth&&e.type==='hit')};
}

const semantic=(e:(CombatEvent&{tick:number})|undefined)=>e&&({...e,id:undefined});
describe('抄钟回廊的食音蛾只击中仍在真实俯冲体高内的脚',()=>{
  it('同一俯冲下端，已整拍过顶的正常跳避开，落地真开窗，同手输入变实追斩',()=>{
    const above=script(188,true),ground=script();
    expect(above.wind).toEqual(ground.wind);
    expect(semantic(above.strike)).toEqual(semantic(ground.strike));
    expect(above.wind).toMatchObject({tick:155});
    expect(above.strike).toMatchObject({tick:198});
    expect(above.frames[213]).toMatchObject({
      p:[865.7787,423.79952,108.84722,316],pzPrev:108.76667,foeTop:87.69514,aHeight:74,
      a:[823.90049,421.33331,11.00006,105],art:['motion:flier',20,74.25],phase:'active',inv:0,
    });
    expect(above.frames[213].tell).toEqual(ground.frames[213].tell);
    expect(above.hit).toBeUndefined();
    expect(above.land).toMatchObject({tick:218,z:0,x:ground.land!.x,y:ground.land!.y,time:ground.land!.time});
    expect(ground.land).toMatchObject({tick:221,z:0});
    expect(above.open).toMatchObject({tick:218,duration:1.05,time:above.land!.time});
    expect(above.reply).toMatchObject({tick:247,moveId:'sword_pivot',amount:59,data:{opening:true}});
    expect(ground.hit).toMatchObject({tick:213,amount:20});
    expect(ground.open).toBeUndefined();
  });

  it('跳晚一步，即使这一拍末端已略高，早端身体仍交叠而实伤20',()=>{
    const enough=script(198),late=script(199);
    expect(enough.wind).toEqual(late.wind);
    expect(semantic(enough.strike)).toEqual(semantic(late.strike));
    expect(enough.frames[213].tell).toEqual(late.frames[213].tell);
    expect(enough.frames[213]).toMatchObject({p:[865.7787,423.79952,92.16667,316],pzPrev:88.55833,foeTop:87.69514,inv:0});
    expect(late.frames[213]).toMatchObject({p:[865.7787,423.79952,88.55833,296],pzPrev:84.59722,foeTop:87.69514});
    expect(enough.hit).toBeUndefined();
    expect(late.hit).toMatchObject({tick:213,amount:20});
    expect(enough.open).toMatchObject({tick:218,duration:1.05});
    expect(late.open).toBeUndefined();
  });

  it('地面和低跳仍吃同一拍原伤，原长走位蓄势与落地完整',()=>{
    const ground=script(),low=script(205);
    expect(low.wind).toEqual(ground.wind);
    expect(semantic(low.strike)).toEqual(semantic(ground.strike));
    expect(semantic(low.land)).toEqual(semantic(ground.land));
    expect(low.frames[213]).toMatchObject({pzPrev:53.42222,p:[865.7787,423.79952,59.5,296],phase:'active'});
    expect(ground.frames[213].p[2]).toBe(0);
    for(const r of [low,ground]){
      expect(r.hit).toMatchObject({tick:213,amount:20});
      expect(r.open).toBeUndefined();
    }
  });
});
