import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foeModel,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import type {CombatEvent} from '../../src/shared/types';

const file=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url));
const axe='path/mob0';
const tape=[[0,'KeyD',true],[38,'KeyD',false],[44,'KeyA',true],[56,'KeyA',false]] as const;
function play(){
 const c=new Campaign(JSON.parse(file.toString()),null);
 expect([c.state.level,c.state.classId,c.state.difficulty,c.state.run?.visited]).toEqual([1,'swordsman','standard',['path']]);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);const k=new InputController(new EventTarget() as Window),a=s.enemies[0];
 const ev:(CombatEvent&{tick:number})[]=[];
 const frames=Array.from({length:360},(_,t)=>{
   for(const [at,key,on] of tape)if(at===t)k.setKey(key,on);
   s.update(1/60,k.sample());for(const e of s.drainEvents())ev.push({...e,tick:t});
   const clip=foeClip(a,nativeFoe(a)!);
   return {id:a.action?.id,phase:a.action?.phase,physical:foeModel(a,clip,0),view:foePresentationModel(a,clip,0)};
 });
 k.dispose();s.dispose();return {frames,ev};
}
it('真首房原地劈砍与追割从不同身体备刀姿态开始，不依赖地面图形',()=>{
 expect(createHash('sha256').update(file).digest('hex')).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
 const {frames}=play(),swing=frames[35],chase=frames[169];
 expect([swing.id,swing.phase,chase.id,chase.phase]).toEqual(['ashbone-0','startup','ashbone-1','startup']);
 expect([swing.view.key,swing.view.frame,chase.view.key,chase.view.frame]).toEqual(['actor:melee:attack',0,'actor:melee:cast',0]);
 expect(chase.view.origin).toEqual(swing.view.origin);expect(chase.view.scale).toBe(swing.view.scale);
 const localTip=(m:typeof chase.view)=>[(m.tip[0]-m.origin[0])*m.scale,(m.origin[1]-m.tip[1])*m.scale];
 expect(localTip(swing.view)[0]).toBeCloseTo(20.09759259,4);
 expect(localTip(swing.view)[1]).toBeCloseTo(135.03046296,4);
 expect(localTip(chase.view)[0]).toBeCloseTo(-72.64212963,4);
 expect(localTip(chase.view)[1]).toBeCloseTo(57.65435185,4);
 expect(frames.slice(169,224).every(f=>f.view.key==='actor:melee:cast'&&f.view.frame===0)).toBe(true);
});
it('真实接触、攻击拍和所有其他身体姿态不换，只替换追割的显示起势',()=>{
 const {frames,ev}=play();
 const used=frames.filter(f=>f.id!=='ashbone-1'||f.phase!=='startup');
 expect(used.every(f=>JSON.stringify(f.view)===JSON.stringify(f.physical))).toBe(true);
 expect(frames[169].physical).toMatchObject({key:'actor:melee:attack',frame:0});
 expect(ev.filter(e=>e.actorId===axe&&e.phase==='strike'&&e.type==='action').map(e=>[e.tick,e.moveId]))
   .toEqual([[91,'ashbone-0'],[224,'ashbone-1']]);
 expect(ev.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount]))
   .toEqual([[232,'ashbone-1',12],[290,'thornhound-0',18]]);
});
