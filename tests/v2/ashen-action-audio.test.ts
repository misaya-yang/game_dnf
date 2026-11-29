import {describe,expect,it,vi} from 'vitest';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
function probe(){
 const sound=new Soundscape({} as never);
 const internals=sound as unknown as {ready():boolean;note(...args:unknown[]):void;rustle(...args:unknown[]):void};
 const ready=vi.spyOn(internals,'ready').mockReturnValue(true);
 const note=vi.spyOn(internals,'note').mockImplementation(()=>{});
 const cloth=vi.spyOn(internals,'rustle').mockImplementation(()=>{});
 return {sound,ready,note,cloth};
}
const cue=(id:number,phase:string,kind?:string):CombatEvent=>({id,type:'action',time:id,actorId:'player',phase,kind});

describe('短声音对应真实动作，不随友方视觉特效关闭',()=>{
 it('只有截弦确认播放弦响；不对普通施放/失手假播放',()=>{
  const {sound,cloth,note}=probe();
  sound.consume([cue(1,'intercept','not-a-bow')],low);
  expect(cloth).not.toHaveBeenCalled();expect(note).not.toHaveBeenCalled();
  sound.consume([cue(2,'intercept','bow-cut')],low);
  expect(cloth).toHaveBeenCalledExactlyOnceWith(3150,850,.066,.105);
  expect(note).toHaveBeenCalledTimes(1);
 });
 it('静音仍静音，快拔起式和弦断不是同一个合成响度',()=>{
  const {sound,cloth,note,ready}=probe();
  sound.consume([cue(1,'intercept','bow-cut')],{...low,muted:true});
  expect(ready).not.toHaveBeenCalled();
  sound.consume([cue(2,'stance-draw')],low);
  expect(cloth).toHaveBeenCalledExactlyOnceWith(930,2300,.063,.065);
  expect(note).not.toHaveBeenCalled();
 });
 it('牵钩发射与真正收链分开，空钩不响收链，原一线潮仍用原风切',()=>{
  const {sound,cloth,note}=probe();
  const hook={...cue(1,'release','hook'),type:'projectile' as const,moveId:'ember_hook',element:'sword' as const};
  sound.consume([{...cue(1,'strike','projectile'),moveId:'ember_hook'},hook],low);
  expect(cloth).toHaveBeenCalledExactlyOnceWith(2830,1470,.095,.10);
  expect(note).toHaveBeenCalledTimes(2);
  sound.consume([{...hook,id:2,time:2,type:'zone',phase:'mark',kind:'tether'}],low);
  expect(cloth).toHaveBeenLastCalledWith(2170,930,.070,.085);
  expect(note).toHaveBeenLastCalledWith(550,280,.077,.046,'triangle');
  sound.consume([{...hook,id:3,time:3,kind:'wave',moveId:'reed_wave'}],low);
  expect(note).toHaveBeenLastCalledWith(790,411,.20,.045,'sine');
  const count=note.mock.calls.length;
  sound.consume([{...hook,id:4,time:4}],{...low,muted:true});
  expect(note).toHaveBeenCalledTimes(count);
 });
 it('只有真余烬斩接斩才响一个短刀扣，普通Q与假事件没有反馈',()=>{
  const {sound,cloth,note}=probe();
  const confirm={...cue(1,'confirm'),moveId:'cinder_slash'};
  sound.consume([{...confirm,phase:'start'},{...confirm,moveId:'sky_break'},{...confirm,actorId:'warden',time:2}],low);
  expect(note).not.toHaveBeenCalled();
  sound.consume([{...confirm,id:5,time:3},{...confirm,id:6,time:3.009}],low);
  expect(note).toHaveBeenCalledExactlyOnceWith(1246,1010,.073,.042,'triangle');
  expect(cloth).toHaveBeenCalledExactlyOnceWith(2290,1430,.051,.046);
  sound.consume([{...confirm,id:7,time:4}],{...low,muted:true});
  expect(note).toHaveBeenCalledTimes(1);
 });
 it('精准躲开真实攻击才响确认，空按、非玩家声源和静音都不响',()=>{
  const {sound,cloth,note}=probe();
  const ev={...cue(1,'evade'),moveId:'dodge'};
  sound.consume([{...ev,phase:'start'},{...ev,actorId:'shield'},{...ev,moveId:'rime_step',time:2}],low);
  expect(note).not.toHaveBeenCalled();
  sound.consume([{...ev,time:3}],low);
  expect(cloth).toHaveBeenCalledExactlyOnceWith(1270,2460,.073,.068);
  expect(note).toHaveBeenCalledExactlyOnceWith(670,925,.080,.036,'triangle',.008);
  sound.consume([{...ev,time:4,moveId:'mage_blink'}],{...low,muted:true});
  expect(note).toHaveBeenCalledTimes(1);
 });
});

describe('赫尔吸到根结不是玩家回血',()=>{
 it('只有根脉真正回血时出现下坠木鸣，且不被普通治疗合并',()=>{
  const {sound,note,cloth}=probe();
  const root:CombatEvent={id:41,type:'heal',time:2,actorId:'chief/chief',moveId:'rootwarden-rite',amount:80};
  sound.consume([{...root,type:'action',phase:'windup'},{...root,id:42,time:2.1,type:'zone',phase:'pulse',element:'arcane'}],low);
  const before=note.mock.calls.length;
  sound.consume([root,{...root,id:43,time:2.01},{...root,id:44,actorId:'player',moveId:'drink',amount:66}],low);
  expect(note.mock.calls.slice(before).map(c=>c[0])).toEqual([208,147,392,494,588]);
  expect(cloth).toHaveBeenLastCalledWith(550,180,.24,.13);
  sound.consume([{...root,time:3}],{...low,muted:true});
  expect(note.mock.calls.length).toBe(before+5);
 });
});

it('斜切与火弹只在真实出手时响，斜火仍保留同一低频推力，静音照旧',()=>{
 const {sound,note,cloth}=probe();
 const shot:CombatEvent={id:45,type:'projectile',time:4,actorId:'player',kind:'wave',phase:'release',moveId:'reed_wave',element:'sword'};
 const fire:CombatEvent={...shot,id:46,time:5,moveId:'cinder_bolt',kind:'bolt',element:'fire'};
 sound.consume([shot,fire],low);
 expect(note.mock.calls.map(c=>c[0])).toEqual([790]);
 expect(cloth.mock.calls.slice(-2).map(c=>c[0])).toEqual([585,1840]);
 sound.consume([{...shot,id:47,time:6,data:{manualLane:true}},{...fire,id:48,time:7,data:{manualLane:true}}],low);
 expect(note.mock.calls.map(c=>c[0])).toEqual([790,973]);
 expect(cloth.mock.calls.slice(-3).map(c=>c[0])).toEqual([2450,585,2535]);
 sound.consume([{...fire,time:8,data:{manualLane:true}}],{...low,muted:true});
 expect(note.mock.calls.length).toBe(2);
 expect(cloth.mock.calls.length).toBe(6);
});

it('柴刀确实撞箭才响在场木裂与刀鸣，和玩家破弓不复用',()=>{
 const {sound,note,cloth}=probe();
 const cut:CombatEvent={id:98,type:'action',time:5,actorId:'kiln/mob1',targetId:'kiln/mob0',kind:'bolt-cover',phase:'intercept',moveId:'cinderbow-0',element:'physical'};
 sound.consume([{...cut,phase:'strike'}],low);
 const n=note.mock.calls.length;
 sound.consume([cut],low);
 expect(note.mock.calls.slice(n)).toEqual([[752,502,.10,.062,'triangle']]);
 expect(cloth).toHaveBeenLastCalledWith(2870,1160,.078,.125);
 sound.consume([{...cut,time:6}],{...low,muted:true});
 expect(note.mock.calls.length).toBe(n+1);
});
