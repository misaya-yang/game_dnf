import {describe,expect,it} from 'vitest';
import {actorBase} from '../../src/game/combat/model';
import {foeClip,foeModel} from '../../src/game/animation/foeRig';
import {rigSheets,localSocket} from '../../src/game/animation/rigSheets';
import {bladeSample,sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import type {ActorViewState,ActionView} from '../../src/shared/types';

const act=(id:string,phase:ActionView['phase'],elapsed:number):ActionView=>({
 id,phase,elapsed,kind:'cast',name:id,startup:.10,active:.10,recovery:.20,duration:.40,dir:1,hit:false,progress:elapsed/.4
});
const hero=(action:ActionView,z=0):ActorViewState=>({...actorBase('player',400,445),team:'player',classId:'swordsman',action,z});
describe('战斗画面按动作承诺与真实受力接线',()=>{
 it('命中消耗的刀路来自角色正在展示的图帧，技能蓄势不是普通回刃',()=>{
   const cast=sampleSword(hero(act('cinder_slash','startup',.028)),0);
   const light=sampleSword(hero(act('ground_2','startup',.028)),0);
   expect(cast.sheet.id).toBe('charge');expect(light.sheet.id).toBe('attack_02');
   for(const move of ['ground_2','ground_6','cinder_slash','sky_break']){
     const f=sampleSword(hero(act(move,'active',.15)),0);
     const source=localSocket(f,'tip',SWORD_HEIGHT),hit=bladeSample(move,.5);
     expect(source.x).toBeCloseTo(hit.tipX);expect(source.z).toBeCloseTo(hit.tipZ);
   }
 });
 it('回身轻击有独立转肩起式，镜像招式的接触与闪避拔剑原画一致',()=>{
   const draw='sword_draw',pivot='sword_pivot';
   for(const dir of [-1,1] as const){
     const read=(id:string,phase:ActionView['phase'],t:number)=>sampleSword(hero({...act(id,phase,t),dir}),0);
     const early=read(pivot,'startup',0),step=read(pivot,'startup',.060);
     expect([early.sheet.id,early.index,step.sheet.id,step.index]).toEqual(['turn',0,'turn',1]);
     expect(read(draw,'startup',0).sheet.id).toBe('draw');
     for(const elapsed of [.1001,.124,.151,.185,.1999,.257,.361])
       expect(read(pivot,elapsed<.20?'active':'recovery',elapsed)).toEqual(read(draw,elapsed<.20?'active':'recovery',elapsed));
     for(let i=0;i<=60;i++)expect(bladeSample(pivot,i/60)).toEqual(bladeSample(draw,i/60));
   }
 });
 it('快拔回架经过原末格、横收和低刃，不借新攻击格或改变实刃',()=>{
   for(const dir of [-1,1] as const){
     const at=(id:string,phase:ActionView['phase'],t:number)=>sampleSword(hero({...act(id,phase,t),dir}),0);
     expect([.204,.305,.385].map(t=>{const f=at('stance_draw','recovery',t);return [f.sheet.id,f.index];}))
       .toEqual([['draw',3],['attack_03',3],['recover',2]]);
     expect(at('sword_draw','recovery',.305).sheet.id).toBe('draw');
     for(let i=0;i<=64;i++)
       expect(bladeSample('stance_draw',i/64)).toEqual(bladeSample('sword_draw',i/64));
   }
 });
 it('挑月命中追身才切空中姿态，落碑接触表现为明确落脚',()=>{
   const action=act('sky_break','recovery',.27);
   expect(sampleSword(hero(action),0).sheet.id).toBe('attack_04');
   const rising=sampleSword(hero({...action,hit:true},45),0);
   expect(rising.sheet.id).toBe('air_01');expect(rising.physicalZ).toBe(true);
   expect(sampleSword(hero(act('grave_dive','active',.15)),0).index).toBe(rigSheets.hero_sword.plunge.frames.length-1);
 });
 it('固定步空中落碑先着地时不举剑回头，地面起手和首个打击帧不变',async()=>{
   const {CombatSystem}=await import('../../src/game/combat/CombatSystem');
   const {currentLoadout,freshState}=await import('../../src/domain/progression');
   const {EMPTY_INPUT}=await import('../../src/shared/types');
   for(const hop of [false,true]){
     const book=currentLoadout(freshState('swordsman'));
     book.equipped[2]='grave_dive';book.skills.grave_dive=1;
     const sim=new CombatSystem({player:book,enemies:[],width:1280,difficulty:'standard'});
     if(hop){sim.update(1/60,{...EMPTY_INPUT,jump:true});sim.update(2/60,EMPTY_INPUT);}
     const start=sim.player.z;
     const seen=[];
     for(let i=0;i<16;i++){
       sim.update(1/60,{...EMPTY_INPUT,skill:i===0?2:null});
       const a=sim.player.action;
       if(a?.id!=='grave_dive')continue;
       const f=sampleSword(sim.player,0);
       seen.push({z:sim.player.z,phase:a.phase,key:f.sheet.id,index:f.index,air:!!a.landsFromAir});
     }
     const grounded=seen.filter(f=>f.phase==='startup'&&f.z<=.5);
     expect(grounded.length).toBeGreaterThan(0);
     expect(grounded.every(f=>f.air===hop&&f.key===(hop?'plunge':'heavy')&&(!hop||f.index===2))).toBe(true);
     expect(seen.find(f=>f.phase==='active')).toMatchObject({z:0,key:'plunge',index:3});
     expect(start>1).toBe(hop);
     expect(sim.drainEvents().filter(e=>e.moveId==='grave_dive'&&e.phase==='strike')).toHaveLength(1);
   }
 });
 it('第三次空中轻击在真实落地帧后才逐段回架，不借落碑专属帧抢先',()=>{
   const read=(phase:ActionView['phase'],t:number)=>{const a=sampleSword(hero(act('air_3',phase,t)),0);return [a.sheet.id,a.index];};
   expect(read('active',.14)[0]).toBe('plunge');
   expect(read('recovery',.20)).toEqual(['plunge',3]);
   expect(read('recovery',.30)).toEqual(['recover',0]);
   expect(read('recovery',.37)).toEqual(['recover',2]);
 });
 it('浮空受击不会显示贴地倒下，盾挡不推进为强制倒地',()=>{
   const enemy={...actorBase('qa',500,445),definitionId:'rootguard',visualId:'shield'};
   const airborne:ActorViewState={...enemy,pose:'hurt',z:45,vz:110,stagger:.5};
   expect(foeClip(airborne,'shield')).toBe('hurt');
   expect(foeModel(airborne,'hurt',0).key).toBe('actor:shield:hurt');
   expect(foeClip({...enemy,statuses:{guardRecoil:.05}},'shield')).toBe('hurt');
   expect(foeClip({...enemy,statuses:{breakGuard:.9},pose:'hurt',stagger:.75},'shield')).toBe('down');
 });
});

describe('盾骑倒地的实际判定',()=>{
 it('落地降低受击体积，站高射线穿过，低位仍可中，起身恢复',async()=>{
   const {body,shotEntry}=await import('../../src/game/combat/collision');
   const {GUARD_REACTION,GUARD_FALL,GUARD_FLOOR}=await import('../../src/game/animation/guardReaction');
   const e={...actorBase('qa',500,440),definitionId:'rootguard',visualId:'shield',pose:'hurt' as const};
   const down={...e,statuses:{frontalBreak:GUARD_REACTION-GUARD_FALL-.10}};
   const rise={...e,statuses:{frontalBreak:GUARD_REACTION-GUARD_FALL-GUARD_FLOOR-.20}};
   const ray=(z:number)=>[{x:400,y:e.y,z},{x:600,y:e.y,z}] as const;
   expect(shotEntry(...ray(90),e,0)).toBeLessThan(1);
   expect(shotEntry(...ray(90),down,0)).toBe(Infinity);
   expect(shotEntry(...ray(39),down,0)).toBeLessThan(1);
   expect(body(rise).height).toBeGreaterThan(body(down).height);
 });
});

it('只有当前钟拍画危险区域，不提前覆盖下一步应该前往的位置',async()=>{
 const {currentBellDanger}=await import('../../src/game/vfx/bellWarning');
 const z=(id:number,kind:string,delay:number,active:boolean,life=2,owner='bell')=>({
  id,kind,delay,active,life,owner,x:0,y:0,radius:1,depth:1,width:1,dir:1 as const,team:'enemy' as const,
  progress:0,duration:2,element:'arcane',color:'#fff'
 });
 const outer=z(1,'ritual-ring',.12,false),inner=z(2,'ritual-circle',1.4,false),third=z(3,'ritual-ring',2.5,false);
 expect(currentBellDanger([third,inner,outer,z(4,'tell-slam',0,true)],'bell')).toBe(1);
 expect(currentBellDanger([{...inner,delay:0},{...outer,delay:0,active:true}], 'bell')).toBe(1);
 expect(currentBellDanger([{...outer,life:0},inner,third], 'bell')).toBe(2);
 expect(currentBellDanger([z(5,'ritual-circle',0,true,2,'other')],'bell')).toBeUndefined();
 expect(currentBellDanger([{...outer,active:true,bellSounded:true},inner,third],'bell')).toBe(2);
 expect(currentBellDanger([{...outer,active:true,bellSounded:true}],'bell')).toBeUndefined();
});

it('实体淡出只管实测小禾笼和铅封台，不动其他复用图和护送',async()=>{
 const {revealStoryForeground,revealCaptive}=await import('../../src/game/animation/roomPaintings');
 expect(revealStoryForeground('d_rootcourt_hollow','seventh_lamp_rescue')).toBe(true);
 expect(revealStoryForeground('d_belltower_vestry','bell_roll_note')).toBe(true);
 expect(revealStoryForeground('d_rootcourt_hollow','unknown-cage')).toBe(false);
 expect(revealStoryForeground('d_belltower_market','bell_roll_note')).toBe(false);
 expect(revealStoryForeground('d_waxarchive_stack','deposition')).toBe(true);
 expect(revealStoryForeground('d_waxarchive_stack','unrelated-desk')).toBe(false);
 expect(revealStoryForeground('d_waxarchive_press','stamp')).toBe(false);
 expect(revealStoryForeground('d_unsigned_record','names')).toBe(false);
 expect(revealStoryForeground('d_sevenbridge_cages','seventh_lamp_rescue')).toBe(false);
 expect(revealCaptive('d_rootcourt_hollow')).toBe(true);
 expect(revealCaptive('d_lastferry_tow')).toBe(false);
});
