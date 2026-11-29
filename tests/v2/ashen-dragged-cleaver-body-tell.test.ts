import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import {enemyBodyTell,showEnemyAimReticle,showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import type {CombatEvent} from '../../src/shared/types';

const save=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url),'utf8');
const view={left:0,right:1280,top:0,bottom:720};
it('visible ordinary chase reads the actual low cleaver, but its damage and offscreen warning are still real',()=>{
 expect(createHash('sha256').update(save).digest('hex')).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
 const c=new Campaign(JSON.parse(save),null),sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),
  width:c.currentRoom()?.width??1280,difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 expect([c.state.level,c.state.difficulty,c.currentRoom()?.key]).toEqual([1,'standard','path']);
 sim.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),a=sim.enemies[0];
 const edges=[[0,'KeyD',true],[38,'KeyD',false],[44,'KeyA',true],[56,'KeyA',false]] as const;
 const rows:unknown[]=[];
 const tape:Array<CombatEvent&{tick:number}>=[];
 try{
  for(let i=0;i<255;i++){
   for(const [n,key,on] of edges)if(n===i)k.setKey(key,on);
   sim.update(1/60,k.sample());tape.push(...sim.drainEvents().map(e=>({...e,tick:i})));
   if(a.action?.id!=='ashbone-1'||a.action.phase==='recovery')continue;
   const zone=sim.snapshot.zones.find(z=>z.owner===a.uid&&z.kind==='tell-charge')!;
   const m=foePresentationModel(a,foeClip(a,nativeFoe(a)!),0),d=(a.action.dir??a.dir)*m.facing;
   const point=([x,y]:readonly [number,number])=>({x:a.x+(x-m.origin[0])*m.scale*d,y:a.y-a.z+(y-m.origin[1])*m.scale});
   const hand=point(m.hand),end=point(m.tip),w={...hand,tipX:end.x,tipY:end.y};
   const mark=enemyBodyTell(a,w,true,view);
   expect(zone).toBeDefined();expect(showEnemyFloorTell(zone,a,w,view)).toBe(false);
   expect(showEnemyAimReticle(a)).toBe(false);expect(mark).toMatchObject({color:0xe4ba85,width:1.95});
   expect(showEnemyFloorTell(zone,a,w,{...view,right:20})).toBe(true);
   expect(showEnemyFloorTell(zone,{...a,elite:true},w,view)).toBe(true);
   expect(showEnemyFloorTell(zone,a,undefined,view)).toBe(true);
   for(const v of mark!.points){
    expect(Math.abs((v.x-hand.x)*(end.y-hand.y)-(v.y-hand.y)*(end.x-hand.x))).toBeLessThan(1e-7);
    expect(Math.hypot(v.x-end.x,v.y-end.y)).toBeLessThan(40);
   }
   if(a.action.phase==='startup')expect(m).toMatchObject({key:'actor:melee:cast',frame:0});
   rows.push({t:i,phase:a.action.phase});
  }
 }finally{k.dispose();sim.dispose();}
 expect(rows).toContainEqual({t:169,phase:'startup'});
 expect(rows).toContainEqual({t:224,phase:'active'});
 expect(tape.find(e=>e.moveId==='ashbone-1'&&e.phase==='strike')).toMatchObject({tick:224});
 expect(tape.find(e=>e.moveId==='ashbone-1'&&e.targetId==='player'&&e.type==='hit')).toMatchObject({tick:232,amount:12});
});
