import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {creditXP,currentLoadout,freshState} from '../../src/domain/progression';
import {insideMarkedGroundLane} from '../../src/game/ai/charges';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {EMPTY_INPUT,type CombatEvent,type ZoneViewState} from '../../src/shared/types';

const dt=1/60;
const mark='bellpilgrim-1';
const sign=(x:number,margin=0)=>Math.abs(x)>margin?Math.sign(x):0;
function shieldCommit(where:'inside'|'beyond'){
  const st=freshState('swordsman');creditXP(st,701);
  // Isolate the exact move and orientation seen at the choir cap. The shield
  // still enters the move naturally and the player only moves via input frames.
  const game=new CombatSystem({player:currentLoadout(st),width:1280,seed:43,difficulty:'standard',spawn:{x:585,y:441},
    enemies:[{id:'choir/mob2',definition:content.enemies.bellpilgrim,x:882,y:406,pack:1}]});
  let line:ZoneViewState|undefined,phase:CombatEvent|undefined,damage=0,opening=0,punish=0,footAtStrike:number[]=[];
  let endOffset=0;
  const p=game.player,e=game.enemies[0];
  for(let f=0;f<250;f++){
    const keys={...EMPTY_INPUT};
    if(line&&(!phase||e.action?.phase==='active')){
      const x=line.targetX!-line.x,y=(line.targetY!-line.y)*1.45,len=Math.hypot(x,y);
      const toward=where==='inside'?-22:51;
      const goalX=line.targetX!+x/len*toward,goalY=line.targetY!+y/len*toward/1.45;
      keys.x=sign(goalX-p.x,3);keys.y=sign(goalY-p.y,3);
      endOffset=((p.x-line.x)*x+(p.y-line.y)*1.45*y)/len-len;
    }else if(opening){
      const x=e.x-p.x,y=e.y-p.y;
      keys.x=sign(x,56)||(p.dir!==sign(x)&&Math.abs(x)>4?sign(x):0);
      keys.y=sign(y,8);keys.light=Math.abs(x)<110&&Math.abs(y)<26;
    }
    game.update(dt,keys);
    line??=game.snapshot.zones.find(z=>z.owner===e.uid&&z.kind==='tell-charge');
    for(const event of game.drainEvents()){
      if(event.moveId===mark&&event.type==='action'&&event.phase==='strike'&&!phase){phase=event;footAtStrike=[p.x,p.y];}
      if(event.moveId===mark&&event.type==='hit'&&event.targetId===p.uid)damage+=event.amount??0;
      if(event.moveId===mark&&event.type==='action'&&event.phase==='opening')opening++;
      if(event.type==='hit'&&event.targetId===e.uid&&event.actorId===p.uid&&event.data?.opening)punish++;
    }
    if(e.action?.phase==='recovery'&&where==='inside' || punish>0)break;
  }
  const ret={line,damage,opening,punish,phase,footAtStrike,endOffset};
  game.dispose();return ret;
}

describe('告解板只在它实际画出的冲线内命中',()=>{
  it('地面半宽与斜线端头使用同一度量，端头之后不再有隐藏接触',()=>{
    const from={x:882.49,y:406.389},to={x:535.27,y:433.923};
    expect(insideMarkedGroundLane(from,to,{x:470.88,y:425.03},35)).toBe(false);
    expect(insideMarkedGroundLane(from,to,{x:583,y:429},35)).toBe(true);
    expect(insideMarkedGroundLane(from,to,{x:583,y:470},35)).toBe(false);
    expect(insideMarkedGroundLane(from,to,to,35)).toBe(true);
  });
  it('同样一记冲锋：正常站在红线内仍中原伤，迈过端头再回身可兑现落空',()=>{
    const inside=shieldCommit('inside'),out=shieldCommit('beyond');
    expect(inside.line).toEqual(out.line);
    expect(inside.phase?.time).toEqual(out.phase?.time);
    expect(inside.damage).toBe(18);expect(inside.opening).toBe(0);
    expect(out.damage).toBe(0);expect(out.endOffset).toBeGreaterThan(47);
    expect(out.opening).toBe(1);expect(out.punish).toBeGreaterThan(0);
  });
});
