import {describe,it,expect} from 'vitest';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const settings:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const contact=(impact:string,targetId:string,time=3,actorId='player',element:CombatEvent['element']='sword'):CombatEvent=>({
 id:1,type:'hit',time,x:300,y:445,z:55,actorId,targetId,moveId:'sky_break',element,heavy:false,
 data:{impact,targetVisual:'melee',blocked:impact==='guard'}
});
function calls(events:CombatEvent[],muted=false){
 const notes:number[]=[],noise:number[]=[];
 const rig=Object.assign(Object.create(Soundscape.prototype),{
  muted,last:new Map(),configure:()=>{},ready:()=>true,
  note:(v:number)=>notes.push(v),rustle:(v:number)=>noise.push(v)
 }) as Soundscape;
 rig.consume(events,{...settings,muted});
 return {notes,noise};
}
describe('合击同拍的真实破势不会被同属性第一敌盖住',()=>{
 it('同拍不同敌只播一次，真实破势优先且不受枚举顺序影响',()=>{
  const light=contact('tap','bone'),break1=contact('break','hound');
  const one=calls([break1]);
  expect(one.notes.filter(x=>x===142)).toEqual([142]);expect(one.noise.filter(x=>x===3650)).toEqual([3650]);
  expect(calls([light,break1])).toEqual(one);expect(calls([break1,light])).toEqual(one);
  expect(calls([contact('guard','shield'),break1,contact('break','bone')])).toEqual(one);
 });
 it('真实擦盾后打开架势播放破势，未打开只播原盾响',()=>{
  const closed=contact('guard','shield');
  const open={...closed,data:{...closed.data,earnedBreak:true}};
  for(const r of [calls([open]),calls([contact('tap','bone'),open])]){
   expect(r.notes.filter(x=>x===142)).toEqual([142]);expect(r.noise.filter(x=>x===3650)).toEqual([3650]);
   expect(r.notes).not.toContain(1390);
  }
  expect(calls([closed]).notes).toContain(1390);
  expect(calls([closed]).notes).not.toContain(142);
 });
 it('没有真实破势时保留原声、不同来源或属性仍可分辨，静音不播',()=>{
  const guard=contact('guard','shield'),light=contact('tap','bone');
  expect(calls([guard,light])).toEqual(calls([guard]));
  expect(calls([guard,light]).notes).toContain(1390);
  const enemyBreak=contact('break','player',3,'path/mob0');
  const both=calls([guard,enemyBreak]);
  expect(both.notes).toContain(1390);expect(both.notes).toContain(142);
  const electric=calls([guard,contact('break','bone',3,'player','lightning')]);
  expect(electric.notes).toContain(1390);expect(electric.notes).toContain(142);
  expect(calls([light,contact('break','hound')],true)).toEqual({notes:[],noise:[]});
 });
});
