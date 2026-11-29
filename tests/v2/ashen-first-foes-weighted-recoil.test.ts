import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foeModel,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import type {CombatEvent} from '../../src/shared/types';

const file=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url));
type Edge=readonly [number,string,boolean];
function replay(tape:Edge[],hound=false){
 expect(createHash('sha256').update(file).digest('hex')).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
 const c=new Campaign(JSON.parse(file.toString()),null);
 expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.visited]).toEqual(['swordsman',1,'standard',['path']]);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
   difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);const k=new InputController(new EventTarget() as Window),a=s.enemies[hound?1:0];
 const events:(CombatEvent&{tick:number})[]=[];
 const frames=Array.from({length:hound?270:206},(_,t)=>{
   for(const [tick,key,on] of tape)if(tick===t)k.setKey(key,on);
   s.update(1/60,k.sample());for(const e of s.drainEvents())events.push({...e,tick:t});
   const clip=foeClip(a,nativeFoe(a)!);
   return {clip,show:foePresentationModel(a,clip,0),physical:foeModel(a,clip,0),
     x:a.x,y:a.y,z:a.z,vx:a.vx,dir:a.dir,hp:a.hp,stagger:a.stagger,pose:a.pose};
 });
 k.dispose();s.dispose();
 const hits=events.filter(e=>e.type==='hit').map(e=>[e.tick,e.moveId,e.targetId,e.amount,e.data?.impact]);
 return {frames,hits,starts:events.filter(e=>e.type==='action'&&e.actorId==='player'&&e.phase==='start').map(e=>e.moveId)};
}
it('真首房第二刀的轻触不整身后折，短收架后仍按原节拍迈步',()=>{
 // A deliberate direction after the real contact leaves J2's optional
 // neutral release ineligible. Verify the entire enemy return on that route.
 const x=replay([[91,'KeyJ',true],[112,'KeyD',true],[112,'KeyJ',false],[129,'KeyD',false]]);
 expect(x.starts).toEqual(['ground_1','ground_2']);
 expect(x.hits).toEqual([[111,'ground_2','path/mob0',26,'tap'],[191,'ashbone-0','player',14,'tap']]);
 const f=x.frames;
 expect(f[111]).toMatchObject({clip:'hurt',z:0,hp:74,stagger:.105});expect(f[111].vx).toBeCloseTo(104.85441,4);
 expect(f[117].show).toMatchObject({key:'actor:melee:hurt',frame:0});expect(f[117].physical.frame).toBe(1);
 expect(f[118].show).toMatchObject({key:'actor:melee:hurt',frame:2});
 expect(f[122]).toMatchObject({clip:'walk',stagger:0,show:{key:'actor:melee:walk'}});
 expect(f[117].show.origin).toEqual(f[117].physical.origin);
});
it('真首房第六刀由原有大推力先打出后折，再接原本的跪和倒，不延长硬直',()=>{
 const x=replay([[12,'KeyJ',true],[96,'KeyJ',false]]);
 expect(x.starts).toEqual(['ground_1','ground_2','ground_3','ground_4','ground_5','ground_6']);
 expect(x.hits).toEqual([[77,'ground_5','path/mob0',30,'tap'],[97,'ground_6','path/mob0',38,'break']]);
 const f=x.frames;
 expect(f[97]).toMatchObject({clip:'down',hp:32,z:0,stagger:1.02});expect(f[97].vx).toBeCloseTo(299.58403,4);
 expect(f[97].physical).toMatchObject({key:'actor:melee:down',frame:0});
 expect(f[97].show).toMatchObject({key:'actor:melee:hurt',frame:1});
 expect(f[97].show.origin).toEqual(f[97].physical.origin);
 expect([f[117],f[118],f[121]].map(v=>[v.show.key,v.show.frame])).toEqual([
  ['actor:melee:down',0],['actor:melee:down',1],['actor:melee:down',2],
 ]);
 expect(f[117].x).toBeGreaterThan(f[97].x+10);
 expect(f[121].stagger).toBeCloseTo(.82,5);
});
it('远处空斩不会给敌人送假后仰或盖住他的真实挥击',()=>{
 const x=replay([[12,'KeyJ',true],[27,'KeyJ',false]]);
 expect(x.hits).toEqual([[183,'ashbone-0','player',14,'tap']]);
 expect(x.frames.every(f=>JSON.stringify(f.show)===JSON.stringify(f.physical)||f.show.key==='actor:melee:cast')).toBe(true);
});
it('真犬的轻触收前爪，不借本来抬胸抬头的重受力帧，原扑势继续',()=>{
 const x=replay([[12,'KeyJ',true],[118,'KeyJ',false],[110,'KeyD',true],[148,'KeyD',false],[207,'KeyJ',true],[226,'KeyD',true],[226,'KeyJ',false],[246,'KeyD',false]],true);
 expect(x.hits.filter(h=>h[2]==='path/mob1')).toEqual([[225,'ground_2','path/mob1',26,'tap']]);
 const f=x.frames;
 expect(f[225]).toMatchObject({clip:'hurt',hp:52,z:0,stagger:.105});expect(f[225].vx).toBeCloseTo(104.85441,4);
 expect(f[225].physical).toMatchObject({key:'actor:charger:hurt',frame:0});
 expect(f[225].show).toMatchObject({key:'actor:charger:hurt',frame:1});
 expect(f[232].show).toMatchObject({key:'actor:charger:hurt',frame:2});
 expect(f[236]).toMatchObject({clip:'walk',stagger:0});
 expect(f[237].show).toMatchObject({key:'actor:charger:attack',frame:0});
});
it('同一只真犬撞到J6才用原画抬首、原跪、原落地，保留伤害及硬直',()=>{
 const x=replay([[12,'KeyJ',true],[118,'KeyJ',false],[126,'KeyJ',true],[226,'KeyJ',false]],true);
 expect(x.hits.filter(h=>h[2]==='path/mob1')).toEqual([[223,'ground_6','path/mob1',38,'break']]);
 const f=x.frames;
 expect(f[223]).toMatchObject({clip:'down',z:0,hp:40,stagger:1.02});
 expect(f[223].vx).toBeCloseTo(299.58403,4);
 expect(f[223].physical).toMatchObject({key:'actor:charger:down',frame:0});
 expect(f[223].show).toMatchObject({key:'actor:charger:hurt',frame:0});
 expect([f[243],f[244],f[247]].map(q=>[q.show.key,q.show.frame])).toEqual([
  ['actor:charger:down',0],['actor:charger:down',1],['actor:charger:down',2],
 ]);
 expect(f[243].x).toBeGreaterThan(f[223].x+10);
});
