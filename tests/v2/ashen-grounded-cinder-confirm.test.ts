import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {Campaign} from '../../src/domain/Campaign';
import {currentLoadout,freshState} from '../../src/domain/progression';
import type {CampaignState} from '../../src/domain/types';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {bladeSample,sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {localSocket} from '../../src/game/animation/rigSheets';
import type {ActionView,CombatEvent,EnemySpawn} from '../../src/shared/types';

type Edge=readonly [number,string,boolean];
const tap=(t:number,key:string):Edge[]=>[[t,key,true],[t,key,false]];
// This synthetic fresh loadout (unlike the archived two paths) owns
// the existing contact-cancel refund. Discount and refund are separate.
const refund=currentLoadout(freshState('swordsman'),true).passives.cancelRegen||0;
const simpleGuard=[<Edge>[0,'KeyD',true],<Edge>[70,'KeyD',false],...tap(70,'KeyJ')];
const pathClean=[<Edge>[0,'KeyD',true],<Edge>[0,'KeyW',true],<Edge>[1,'KeyW',false],<Edge>[37,'KeyD',false],...tap(37,'KeyJ')];
const dualPre=[<Edge>[0,'KeyD',true],<Edge>[0,'KeyW',true],<Edge>[11,'KeyW',false],
 ...[16,21,27,32,37,43,48,54,59,65,70,76].flatMap(t=>[<Edge>[t,'KeyW',true],<Edge>[t+1,'KeyW',false]]),
 <Edge>[81,'KeyD',false],<Edge>[81,'KeyW',true],<Edge>[82,'KeyW',false]];
const rawHashes={
 hollow:'ae363990d50b9b8ba624735fbac6299deb33ddd3aa01f4f6451121f7d357dc5d',
 path:'c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26'
};
function archive(name:keyof typeof rawHashes){
 const raw=readFileSync(new URL('./fixtures/first-rootcourt-'+name+'-entry.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(rawHashes[name]);
 const campaign=new Campaign(JSON.parse(raw.toString()) as CampaignState,null);
 const s=new CombatSystem({player:campaign.getLoadout(),enemies:campaign.spawns(),
  width:campaign.currentRoom()?.width||1280,difficulty:campaign.state.difficulty,seed:campaign.state.runCounter+17});
 s.restore(campaign.checkpoint()!);
 expect(campaign.state.books.swordsman.equipped[0]).toBe('cinder_slash');
 return s;
}
function play(s:CombatSystem,tape:readonly Edge[],samples=125,observePose=false){
 const input=new InputController(new EventTarget() as Window);
 const reads:Array<CombatEvent & {t:number}>=[];
 const receipts:Array<{t:number;target:string;knock:number|undefined;heavy:boolean|undefined;beforeVX:number;afterVX:number;hit:boolean}>=[], states=[];
 const art:Array<{t:number;dir:number;frame:number;sheet:string;phase:ActionView['phase'];variant:ActionView['variant'];geometry:boolean}>=[];
 let t=0;
 const realHit=s.hit.bind(s);
 s.hit=(target,h)=>{
  const vx=target.vx,result=realHit(target,h);
  if(h.move==='cinder_slash')
   receipts.push({t,target:target.uid,knock:h.knock,heavy:h.heavy,beforeVX:vx,afterVX:target.vx,hit:result});
  return result;
 };
 try{
  for(t=0;t<samples;t++){
   const before=s.player.stamina;
   for(const [at,key,held] of tape)if(t===at)input.setKey(key,held);
   s.update(1/60,input.sample());
   reads.push(...s.drainEvents().map(e=>({...e,t})));
   const act=s.player.action;
   if(observePose&&act?.id==='cinder_slash'){
    const pose=sampleSword(s.player,0),h=localSocket(pose,'hand',SWORD_HEIGHT),v=localSocket(pose,'tip',SWORD_HEIGHT);
    const steel=bladeSample(act.id,(act.elapsed-act.startup)/act.active);
    art.push({t,dir:act.dir,frame:pose.index,sheet:pose.sheet.id,phase:act.phase,variant:act.variant,
      geometry:h.x===steel.handX&&h.z===steel.handZ&&v.x===steel.tipX&&v.z===steel.tipZ});
   }
   states.push({before,after:s.player.stamina,qi:s.player.statuses.swordQi||0,x:s.player.x,y:s.player.y,
    live:s.enemies.filter(e=>!e.dead).map(e=>({id:e.uid,poise:e.poise,stagger:e.stagger,hp:e.hp,opening:e.statuses.opening||0,phase:e.action?.phase}))});
  }
 }finally{s.dispose();input.dispose();}
 const q=reads.find(e=>e.moveId==='cinder_slash'&&e.type==='action'&&e.phase==='start');
 return {reads,receipts,states,art,q,cost:q?states[q.t].before-states[q.t].after:null,confirm:reads.filter(e=>e.moveId==='cinder_slash'&&e.phase==='confirm'),
  hits:(move:string)=>reads.filter(e=>e.moveId===move&&e.type==='hit'&&e.actorId==='player')};
}
describe('余烬斩的确认奖励不是每次钢刃接触都会发放',()=>{
 it('首访根盾前，真实D停→J擦盾→Q保原取消和削血，但仅为普通余烬斩',()=>{
  const r=play(archive('hollow'),[...simpleGuard,...tap(76,'KeyQ')]);
  expect(r.hits('ground_1')).toHaveLength(1);
  expect(r.hits('ground_1')[0]).toMatchObject({t:73,targetId:'hollow/mob0',amount:9,data:{blocked:true,opening:false,impact:'guard'}});
  expect(r.states[73].live[0]).toMatchObject({hp:236,stagger:0,opening:0,phase:'startup'});
  expect(r.states[73].live[0].poise).toBeCloseTo(86.29);
  expect(r.states[73].qi).toBe(1);
  expect(r.q).toMatchObject({t:82,dir:1});
  expect(r.reads.find(e=>e.moveId==='ground_1'&&e.phase==='cancel')).toMatchObject({t:82,kind:'cinder_slash'});
  expect(r.cost).toBe(14);expect(r.confirm).toHaveLength(0);
  expect(r.hits('cinder_slash')[0]).toMatchObject({t:89,targetId:'hollow/mob0',amount:21,heavy:false,data:{blocked:true,impact:'guard'}});
  expect(r.receipts).toEqual([{t:89,target:'hollow/mob0',knock:58,heavy:false,beforeVX:expect.any(Number),afterVX:expect.any(Number),hit:true}]);
  expect(r.receipts[0].beforeVX).toBeCloseTo(6.35218,4);
  expect(r.receipts[0].afterVX).toBeCloseTo(35.95008,4);
  expect(r.states[89].qi).toBe(2);
 });
 it('同一真实木盾J1-5全挡，仍照原按键连到J6；真正断势才奖励余烬斩',()=>{
  const tape=[...dualPre,...[82,86,97,109,124,138].flatMap(t=>tap(t,'KeyJ')),...tap(167,'KeyQ')];
  const r=play(archive('hollow'),tape,203);
  for(let n=1;n<=5;n++){
   expect(r.hits('ground_'+n)).toHaveLength(1);
   expect(r.hits('ground_'+n)[0].data?.blocked).toBe(true);
  }
  expect(r.hits('ground_6')[0]).toMatchObject({t:159,amount:15,data:{blocked:false,impact:'break'}});
  expect(r.reads.find(e=>e.text==='架势崩解')).toMatchObject({t:159,targetId:'hollow/mob0'});
  expect(r.q).toMatchObject({t:177,dir:1});
  expect(r.confirm).toHaveLength(1);expect(r.cost).toBe(11);
  expect(r.hits('cinder_slash')[0]).toMatchObject({t:185,amount:60,heavy:true});
  expect(r.receipts[0]).toMatchObject({knock:146,heavy:true,hit:true});
 });
 it('树洞真挡J3也可打崩架势：受力、伤害和余烬斩价格不变，但命中要带已破势证据',()=>{
  const tape=[...dualPre,...[82,86,97,109,124].flatMap(t=>tap(t,'KeyJ')),
    <Edge>[190,'KeyJ',true],<Edge>[217,'KeyJ',false],...tap(217,'KeyQ')];
  const r=play(archive('hollow'),tape,249);
  const guarded=r.hits('ground_1')[0];expect(guarded.data?.earnedBreak).toBeUndefined();
  const after= r.hits('ground_3').find(e=>e.t===219);
  expect(after).toMatchObject({targetId:'hollow/mob0',amount:12,data:{blocked:true,impact:'guard',earnedBreak:true}});
  expect(r.reads.find(e=>e.text==='架势崩解')).toMatchObject({t:219,targetId:'hollow/mob0',time:after?.time});
  expect(r.reads.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.t,e.amount])).toEqual([[159,23]]);
  expect(r.q).toMatchObject({t:236});expect(r.cost).toBe(11);expect(r.confirm).toHaveLength(1);
  expect(r.hits('cinder_slash')[0]).toMatchObject({t:243,amount:60,heavy:true});
 });
 it('首访小径亡卒真实命中，以及同一实刀造成普击击杀，保留确认',()=>{
  const r=play(archive('path'),[...pathClean,...tap(41,'KeyQ')],85);
  expect(r.hits('ground_1')[0]).toMatchObject({t:40,amount:23,data:{blocked:false,impact:'tap'}});
  expect(r.q).toMatchObject({t:50,dir:1});
  expect(r.confirm).toHaveLength(1);expect(r.cost).toBe(11);
  expect(r.hits('cinder_slash')[0]).toMatchObject({t:58,amount:53,heavy:true});
  expect(r.receipts[0].knock).toBe(146);
  const finisher=fixture('fatal');
  expect(finisher.reads.some(e=>e.type==='kill'&&e.moveId==='ground_1'&&e.targetId==='bone')).toBe(true);
  expect(finisher.confirm).toHaveLength(1);expect(finisher.cost).toBe(11-refund);
 });
 it('关友效也可区分真确认、空拍和挡刀；实击当拍仍取原始钢刃挂点',()=>{
  const cue=play(archive('path'),[...pathClean,...tap(41,'KeyQ')],84,true);
  const plain=play(archive('path'),[...pathClean.slice(0,4),...tap(48,'KeyQ')],84,true);
  const guard=play(archive('hollow'),[...simpleGuard,...tap(76,'KeyQ')],110,true);
  const whiff=play(archive('path'),[...pathClean,[41,'KeyA',true],...tap(41,'KeyQ'),[41,'KeyA',false]],84,true);
  for(const set of [cue,plain,guard,whiff]){
   const rows=set.art.filter(a=>a.phase==='active');
   expect(rows.length).toBeGreaterThan(2);
   expect(rows.every(a=>a.geometry&&a.sheet==='attack_02')).toBe(true);
   for(const hit of set.hits('cinder_slash').filter(e=>e.phase!=='burn'))
    expect(rows.some(a=>a.t===hit.t)).toBe(true);
  }
  for(const set of [cue,whiff]){
   expect(set.art[0]).toMatchObject({frame:1,sheet:'skill_wave',phase:'startup',variant:'cinder-confirm'});
   expect(set.art.find(a=>a.phase==='recovery')).toMatchObject({frame:3,sheet:'attack_06',variant:'cinder-confirm'});
  }
  for(const set of [plain,guard]){
   expect(set.art[0]).toMatchObject({frame:1,sheet:'charge',phase:'startup'});
   expect(set.art.find(a=>a.phase==='recovery')).toMatchObject({frame:3,sheet:'attack_02'});
   expect(set.art.every(a=>!a.variant)).toBe(true);
  }
  expect(cue.art.find(a=>a.t===58)).toMatchObject({frame:2,sheet:'attack_02',phase:'active',geometry:true});
  expect(whiff.q).toMatchObject({dir:-1});expect(whiff.hits('cinder_slash')).toHaveLength(0);
 });
 it('混中时仍确认；一刀擦盾一刀实中，实中先后都不受影响（合成几何）',()=>{
  for(const reverse of [false,true]){
   const r=fixture('mixed',reverse);
   const hits=r.hits('ground_1');
   expect(hits).toHaveLength(2);
   expect(hits.map(e=>[e.targetId,e.data?.blocked])).toEqual(reverse?[['bone',false],['wood',true]]:[['wood',true],['bone',false]]);
   expect(r.confirm).toHaveLength(1);expect(r.cost).toBe(11-refund);
  }
 });
 it('即使显示为挡，如果本次确实结算了架势崩解仍奖励（合成低架势）',()=>{
  const r=fixture('broke');
  expect(r.hits('ground_1')[0]).toMatchObject({targetId:'wood',data:{blocked:true}});
  expect(r.reads.some(e=>e.text==='架势崩解'&&e.targetId==='wood')).toBe(true);
  expect(r.confirm).toHaveLength(1);expect(r.cost).toBe(11-refund);
 });
 it.each(['guard','immune','corpse','miss','stale'] as const)('不冒领确认，也不禁普通余烬斩（%s，合成）',mode=>{
  const r=fixture(mode);
  expect(r.q).toBeDefined();expect(r.confirm).toHaveLength(0);expect(r.cost).toBe(14-(mode==='guard'?refund:0));
  if(mode==='guard')expect(r.hits('ground_1')[0]).toMatchObject({targetId:'wood',data:{blocked:true}});
  else if(mode==='stale'){
   expect(r.hits('ground_1')).toHaveLength(1);
   expect(r.hits('ground_2')).toHaveLength(0);
  }else expect(r.hits('ground_1')).toHaveLength(0);
 });
 it('仅够接斩时，真命中可付11；盾承伤未崩不消费、不起招（合成资源窄带）',()=>{
  const can=fixture('clean',false,11),cannot=fixture('guard',false,11);
  expect(can.confirm).toHaveLength(1);expect(can.cost).toBe(11-refund);
  expect(cannot.q).toBeUndefined();expect(cannot.confirm).toHaveLength(0);
  expect(cannot.states[25].after).toBe(11);
  expect(cannot.reads.filter(e=>e.text==='气力不足')).toHaveLength(1);
 });
});

type Fixture='guard'|'immune'|'corpse'|'miss'|'stale'|'mixed'|'broke'|'clean'|'fatal';
function fixture(mode:Fixture,reverse=false,stamina?:number){
 const inert=(id:string,x:number,y:number,foe:'rootguard'|'ashbone',hp=500,poise=500):EnemySpawn=>
  ({id,x,y,pack:0,definition:{...content.enemies[foe],speed:0,moves:[],hp,poise}});
 const wood=inert('wood',426,445,'rootguard',500,mode==='broke'?7:500);
 const bone=inert('bone',426,454,'ashbone',mode==='fatal'||mode==='stale'?1:500);
 const onStage=mode==='mixed'?(reverse?[bone,wood]:[wood,bone]):
  mode==='broke'||mode==='guard'?[wood]:mode==='miss'?[inert('out',990,445,'ashbone')]:[bone];
 if(mode==='corpse'||mode==='fatal'||mode==='stale')onStage.push(inert('out',990,445,'ashbone'));
 const loadout=currentLoadout(freshState('swordsman'),true);
 const s=new CombatSystem({player:loadout,width:1320,difficulty:'standard',seed:23,spawn:{x:360,y:445},enemies:onStage});
 if(mode==='immune')s.enemies[0].invulnerable=.40;
 if(mode==='corpse'){s.enemies[0].hp=0;s.enemies[0].dead=true;}
 if(stamina!==undefined){s.player.stamina=stamina;s.player.statuses.staminaDelay=.70;}
 return play(s,[...tap(0,'KeyJ'),...(mode==='stale'?[...tap(4,'KeyJ'),...tap(22,'KeyQ')]:tap(6,'KeyQ'))],42);
}
