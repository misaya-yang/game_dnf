import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import {foeClip,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import {enemyBodyTell,showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import type {CombatEvent} from '../../src/shared/types';

const profiles={
  swordsman:['first-rootcourt-path-entry.raw.json','c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26'],
  mage:['first-mage-path-explicit-aim.raw.json','ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364'],
} as const;
const chop='ashbone-0',soldier='path/mob0',view={left:0,right:1280,top:0,bottom:720};
const round=(n:number)=>+n.toFixed(4);
function replay(hero:keyof typeof profiles,steps:number,returnAt?:number){
  const [name,sha]=profiles[hero],raw=readFileSync(new URL('./fixtures/'+name,import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
  const c=new Campaign(JSON.parse(raw),null);
  expect([c.state.classId,c.state.level,c.state.difficulty,c.currentRoom()?.key,c.state.runCounter,c.missionStatus('q1')])
    .toEqual([hero,1,'standard','path',1,'active']);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
  sim.restore(c.checkpoint()!);
  const keys=new InputController(new EventTarget() as Window),p=sim.player,a=sim.enemies[0];
  expect(sim.enemies.map(e=>[e.uid,e.hp])).toEqual([[soldier,100],['path/mob1',78]]);
  const events:Array<CombatEvent&{tick:number}>=[],frames=[];
  try{
    for(let t=0;t<215;t++){
      if(t===0||t===steps)keys.setKey('KeyD',t===0);
      if(returnAt!==undefined&&(t===returnAt||t===returnAt+1)){
        const press=t===returnAt;
        keys.setKey('KeyA',press);keys.setKey('KeyJ',press);
      }
      sim.update(1/60,keys.sample());
      events.push(...sim.drainEvents().map(e=>({...e,tick:t})));
      const dir=a.action?.dir??a.dir;
      const zone=sim.snapshot.zones.find(z=>z.owner===soldier&&z.kind==='tell-melee');
      const m=foePresentationModel(a,foeClip(a,nativeFoe(a)!),0);
      const world=([x,y]:readonly [number,number])=>({x:a.x+(x-m.origin[0])*m.scale*dir*m.facing,y:a.y-a.z+(y-m.origin[1])*m.scale});
      const h=world(m.hand),v=world(m.tip),art={...h,tipX:v.x,tipY:v.y};
      frames.push({
        p:[round(p.x),round(p.y),round(p.z),p.hp],a:[round(a.x),round(a.y),a.hp,dir],
        front:round((p.x-a.x)*dir),priorFront:round((p.previous.x-a.previous.x)*dir),half:body(p).x,
        invulnerable:p.invulnerable,opening:a.statuses.opening||0,phase:a.action?.phase,
        art:{front:[round((h.x-a.x)*dir),round((v.x-a.x)*dir)],body:!!enemyBodyTell(a,art,true,view),
          floor:zone&&showEnemyFloorTell(zone,a,art,view)},
      });
    }
  }finally{sim.dispose();keys.dispose();}
  const mark=(phase:string)=>events.find(e=>e.actorId===soldier&&e.moveId===chop&&e.phase===phase&&e.type==='action');
  const damage=events.filter(e=>e.actorId===soldier&&e.moveId===chop&&e.type==='hit'&&e.targetId==='player')
    .map(e=>[e.tick,e.amount] as const);
  const riposte=events.find(e=>e.actorId==='player'&&e.targetId===soldier&&e.type==='hit'&&e.moveId==='sword_pivot');
  return {frames,events,wind:mark('windup'),strike:mark('strike'),open:mark('opening'),damage,riposte};
}

describe('拾炭小径第一骨卒：站劈刀朝前，完整过肩再回身才赚反击',()=>{
  it('真剑士首档：以步走完整过肩，等最后有效拍结束，普通反向J吃真破绽',()=>{
    const a=replay('swordsman',59,100);
    expect(a.wind).toMatchObject({tick:35,dir:-1});
    expect(a.strike).toMatchObject({tick:91,dir:-1});
    expect(a.frames[90]).toMatchObject({p:[434.6167,445,0,220],a:[414.9635,444.0147,100,-1],invulnerable:0,phase:'startup'});
    expect(a.frames[91]).toMatchObject({
      phase:'active',front:-19.6532,priorFront:-19.6532,half:19,art:{front:[51.3601,113.0803],body:true,floor:false},
    });
    expect(a.damage).toEqual([]);
    expect(a.open).toMatchObject({tick:100,duration:.83});
    expect(a.riposte).toMatchObject({tick:105,amount:38,data:{opening:true,impact:'break'}});
    // Not a room nerf: without any second response the other real foe still lands a rush.
    expect(a.events.some(e=>e.actorId==='path/mob1'&&e.type==='hit'&&e.moveId==='thornhound-0'&&e.amount===18)).toBe(true);
  });

  it('同一完整过肩位置，早一拍反返会真实踩回刀中，不是背面无敌',()=>{
    const good=replay('swordsman',59,100),early=replay('swordsman',59,99);
    expect(early.wind).toEqual(good.wind);
    expect(early.strike).toEqual(good.strike);
    expect(early.frames[98]).toEqual(good.frames[98]);
    expect(early.frames[99].front).toBeGreaterThan(-early.frames[99].half);
    expect(early.damage).toEqual([[99,14]]);
    expect(early.open).toBeUndefined();
    expect(early.riposte).toBeUndefined();
  });

  it('少走一步半身还没过，和一直站在刃前都仍真吃14',()=>{
    const shoulder=replay('swordsman',58,100),front=replay('swordsman',38);
    expect(shoulder.frames[91].front).toBeCloseTo(-15.2698,4);
    expect(front.frames[91].front).toBeGreaterThan(40);
    for(const r of [shoulder,front]){
      expect(r.wind).toMatchObject({tick:35});
      expect(r.strike).toMatchObject({tick:91});
      expect(r.damage).toContainEqual([91,14]);
      expect(r.open).toBeUndefined();
    }
    expect(shoulder.riposte).toMatchObject({tick:112,amount:34,data:{opening:false}});
  });

  it('同一个首房物理边界也适用于原生法师，过一整步不靠闪现，少一步正常吃刀',()=>{
    const clear=replay('mage',58),shoulder=replay('mage',57);
    expect(clear.wind).toEqual(shoulder.wind);
    expect(clear.strike).toMatchObject({tick:91,dir:-1});
    expect(clear.frames[91]).toMatchObject({front:-20.8653,half:19,p:[430.2333,445,0,220],invulnerable:0});
    expect(shoulder.frames[91]).toMatchObject({front:-16.482,p:[425.85,445,0,206]});
    expect(clear.damage.filter(([t])=>t<110)).toEqual([]);
    expect(clear.open).toMatchObject({tick:100,duration:.83});
    expect(shoulder.damage).toContainEqual([91,14]);
  });
});
