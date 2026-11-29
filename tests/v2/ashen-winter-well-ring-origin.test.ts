import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {currentLoadout} from '../../src/domain/progression';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {ENEMY_NOVA_HALF_BAND,laneDistance} from '../../src/game/combat/groundGeometry';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent,ZoneViewState} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));

const STEP=1/60;
function run(skill:'KeyC'|'KeyV'|null,y:number){
  // Controlled regression only: use the authored ring, fixed-foot opponents and
  // default keys. The independent dungeon replay uses unchanged real room spawns.
  const d=content.enemies.drownedglider,r=d.moves.find(m=>m.id==='drownedglider-1')!;
  const book=currentLoadout(Campaign.newGame('mage','standard',null).state,true);
  book.equipped[4]='winter_well';book.equipped[5]='ash_carpet';
  const sim=new CombatSystem({player:book,difficulty:'standard',width:1280,spawn:{x:450,y},seed:12,enemies:[
    {id:'real-glider',definition:{...d,speed:0,moves:[r],hp:500},x:345,y:440,pack:0},
    {id:'other',definition:{...content.enemies.harpooner,speed:0,moves:[],hp:500},x:472,y:418,pack:0}
  ]});
  const key=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
  const tap=(c:string)=>{key.setKey(c,true);key.setKey(c,false);};
  const ink:Array<{x:number;y:number;width:number;height:number}>=[];
  const graphics={fillStyle(){return this;},lineStyle(){return this;},strokeEllipse(x:number,y:number,width:number,height:number){ink.push({x,y,width,height});return this;}};
  // Run exactly the active-warning drawing method with a Graphics recorder,
  // not a pixel/browser assertion. Other display passes remain unchanged.
  const visual=Object.assign(Object.create(CombatEffects.prototype),{warning:graphics}) as {warningZone(z:ZoneViewState):void};
  let wind:CombatEvent|undefined,release:CombatEvent|undefined,hit:CombatEvent|undefined,atSpawn:number|undefined,
    pAtContact:number|undefined,progress:number|undefined,pRadius:number|undefined,asked=false;
  try{
    for(let i=0;i<180;i++){
      if(wind&&skill&&!asked){tap(skill);asked=true;}
      sim.update(STEP,key.sample());
      const e=sim.drainEvents();events.push(...e);
      wind??=e.find(v=>v.actorId==='real-glider'&&v.type==='zone'&&v.kind==='tell-ring'&&v.phase==='mark');
      const ring=sim.snapshot.zones.find(q=>q.owner==='real-glider'&&q.kind==='ring');
      if(!release&&ring){
        release=e.find(v=>v.actorId==='real-glider'&&v.type==='zone'&&v.kind==='ring'&&v.phase==='mark')!;
        visual.warningZone(ring);
        atSpawn=laneDistance(sim.enemies[0],ring);
        expect(ring).toMatchObject({x:release.x,y:release.y,radius:r.radius});
      }
      const arrival=e.find(v=>v.actorId==='real-glider'&&v.moveId===r.id&&v.type==='hit'&&v.targetId==='player');
      if(arrival&&ring){
        hit=arrival;progress=ring.progress;pRadius=ring.radius;
        const player={x:arrival.x!,y:arrival.y!};
        pAtContact=laneDistance(player,ring);
      }
    }
    return {wind,release,hit,atSpawn,pAtContact,progress,pRadius,ink,events};
  }finally{key.dispose();sim.dispose();}
}

describe('寒井移走浮灵并不移走它已经定下的扩张环',()=>{
  it('反向牵引正在咏唱的浮灵，环仍由同一风起点击中、不是脚下的新位置',()=>{
    const a=run('KeyC',445);
    expect(a.events).toContainEqual(expect.objectContaining({actorId:'player',moveId:'winter_well',phase:'mark',x:472,y:418}));
    expect(a.wind?.moveId).toBe('drownedglider-1');
    expect(a.release).toMatchObject({x:a.wind!.x,y:a.wind!.y,moveId:'drownedglider-1'});
    expect(a.atSpawn).toBeGreaterThan(40);
    expect(a.hit?.amount).toBe(18);
    const front=a.pRadius!*a.progress!;
    expect(Math.abs(a.pAtContact!-front)).toBeLessThan(ENEMY_NOVA_HALF_BAND);
    expect(a.ink[0]).toMatchObject({x:a.wind!.x,y:a.wind!.y});
    expect(a.hit?.time).toBeCloseTo(run(null,445).hit!.time,10);
  });
  it('不施法和同方向施放火印均不凭空改变敌招预警或伤害窗口',()=>{
    const stand=run(null,445),fire=run('KeyV',445);
    expect(fire.events).toContainEqual(expect.objectContaining({actorId:'player',moveId:'ash_carpet',phase:'mark',x:472,y:418}));
    for(const a of [stand,fire]){
      expect(a.wind?.moveId).toBe('drownedglider-1');
      expect(a.release).toMatchObject({x:a.wind!.x,y:a.wind!.y,moveId:'drownedglider-1'});
      expect(a.atSpawn).toBeCloseTo(0,8);
      expect(a.ink[0]).toMatchObject({x:a.wind!.x,y:a.wind!.y});
      expect(a.hit?.amount).toBe(18);
      expect(a.hit?.time).toBeCloseTo(stand.hit!.time,10);
    }
  });
});
