import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import type {CombatEvent} from '../../src/shared/types';
const raw=readFileSync(new URL('./fixtures/first-sword-path-stance-lesson.raw.json',import.meta.url));
const sha=createHash('sha256').update(raw).digest('hex');
function play(mode:'draw'|'light'|'held'){
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect(c.state.difficulty).toBe('standard');expect(c.state.level).toBe(1);expect(c.state.run?.path).toEqual(['path']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width??1280,difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 runtime.campaign=c;runtime.bindCombat(s);runtime.sceneName='Dungeon';
 const inp=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
 function tick(n:number){
  for(let i=0;i<n;i++){
   const px=s.player.x,py=s.player.y,f=inp.sample();
   s.update(1/60,f);const e=s.drainEvents();events.push(...e);
   runtime.handleCombat(e,1/60,(s.player.x-px)*f.x+(s.player.y-py)*f.y,s.snapshot);
  }
 }
 inp.setKey('KeyD',true);
 for(let j=0;j<82&&(s.enemies[0].x-s.player.x)>100;j++)tick(1);
 inp.setKey('KeyD',false);
 const before={time:s.snapshot.time,range:s.enemies[0].x-s.player.x,tutorial:[...c.state.tutorial]};
 if(mode!=='light'){inp.setKey('KeyI',true);tick(10);}
 const windupTutorial=[...c.state.tutorial];
 if(mode!=='held'){inp.setKey('KeyJ',true);inp.setKey('KeyJ',false);tick(15);inp.setKey('KeyI',false);}
 else tick(9);
 const attackEvents=events.filter(e=>e.actorId==='player'&&['action','hit'].includes(e.type)).map(e=>[e.type,e.moveId,e.phase,e.amount,e.targetId,e.time]);
 const out={mode,before,windupTutorial,tutorial:c.state.tutorial,attackEvents,playerDamage:events.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>e.amount)};
 inp.dispose();s.dispose();runtime.bindCombat(null);runtime.campaign=null;return out;
}
it('legally sourced standard level-1 path: actual quick-draw strike counts as attack; windup alone does not',()=>{
 expect(sha).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
 const arr=(['draw','light','held'] as const).map(play);
 const [a,b,c]=arr;
 expect(a.attackEvents.some(z=>z[0]==='action'&&z[1]==='stance_draw'&&z[2]==='strike')).toBe(true);
 expect(a.attackEvents.some(z=>z[0]==='hit'&&z[1]==='stance_draw'&&z[4]==='path/mob0')).toBe(true);
 expect(a.windupTutorial).not.toContain('attack');expect(a.tutorial).toContain('attack');expect(b.tutorial).toContain('attack');expect(c.tutorial).not.toContain('attack');
});
