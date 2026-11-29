import {expect,it} from 'vitest';
import {CombatSystem,InputController} from '../../src/game/combat';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {EMPTY_INPUT,type ClassId,type CombatEvent,type EnemyDefinition,type EnemySpawn,type InputFrame,type PlayerLoadout} from '../../src/shared/types';

const step=1/60;
function loadout(id:ClassId,slots:string[]=[]):PlayerLoadout{
  const book=currentLoadout(freshState(id,'standard'),true);
  return {...book,equipped:[...slots,...Array<string|null>(6-slots.length).fill(null)]};
}
function run(sim:CombatSystem,frames:number,initial:Partial<InputFrame>={},hold:Partial<InputFrame>={}):CombatEvent[]{
  const events:CombatEvent[]=[];for(let i=0;i<frames;i++){
    sim.update(step,{...EMPTY_INPUT,...hold,...(i===0?initial:{})});events.push(...sim.drainEvents());
  }return events;
}
/** Only the opening filler attack is a fixture. The tested ritual is selected by the real director and uses its catalog geometry. */
function rite(id:string,playerX:number,playerY:number,bossX=650,bossY=445){
  const original=content.bosses[id],spell=original.moves.find(m=>m.kind==='ritual')!;
  const def:EnemyDefinition={...original,speed:0,moves:[{id:'fixture-feint',kind:'beam',name:'试探',damage:1,windup:.2,
    range:1900,depth:1,active:.1,recovery:.20,cooldown:.27},spell]};
  const sim=new CombatSystem({player:loadout('swordsman',['reed_wave']),width:1400,spawn:{x:playerX,y:playerY},difficulty:'standard',
    enemies:[{id:'chief',pack:0,definition:def,x:bossX,y:bossY}],seed:12});
  const cp=sim.checkpoint();cp.enemies[0].hp=Math.round(def.hp*.83);sim.restore(cp);
  for(let i=0;i<950;i++){
    const log=run(sim,1);
    if(log.some(e=>e.type==='action'&&e.phase==='windup'&&e.moveId===spell.id))return {sim,spell,log};
  }
  throw new Error(id+' failed to commit ritual');
}
const hit=(events:CombatEvent[])=>events.filter(e=>e.type==='hit'&&e.moveId==='sunbeast-rite'&&e.targetId==='player');
const cracked=(events:CombatEvent[])=>events.filter(e=>e.type==='message'&&e.text?.includes('炉扣断裂'));
function trace(mode:'approach'|'late'|'stand'){
 const {sim,spell}=rite('sunbeast',452,370);
 const input=new InputController(new EventTarget() as Window),all:CombatEvent[]=[];
 const boss=sim.enemies[0],end=()=>sim.snapshot.zones.find(x=>x.kind==='ritual-line');
 const latch=sim.snapshot.zones.find(x=>x.kind==='ritual-safe')!;
 const xs=[];const inPlace:Array<[number,number,string|undefined,number,number]>=[];let locked=-1;
 try{
  for(let i=0;i<180;i++){
   const p=sim.player;
   const follow=mode==='approach'&&locked<0||mode==='late'&&locked>=0&&i<locked+44;
   input.setKey('KeyD',follow&&p.x<latch.x-3);input.setKey('KeyA',follow&&p.x>latch.x+3);
   input.setKey('KeyS',follow&&p.y<latch.y-3);input.setKey('KeyW',follow&&p.y>latch.y+3||mode==='approach'&&locked>=0&&i<locked+40);
   sim.update(step,input.sample());all.push(...sim.drainEvents());
   if(locked<0&&boss.action?.phase==='active')locked=i;
   const zone=end();
   xs.push(zone?[zone.targetX,zone.targetY]:null);
   inPlace.push([p.x,p.y,boss.action?.phase,latch.x,latch.y]);
  }
  return {all,xs,inPlace,locked,stagger:boss.stagger,spell};
 }finally{input.dispose();sim.dispose();}
}
it('玩家看到炉扣后可以把真实预览引到炉扣；锁线后离开不拖走光束',()=>{
 const r=trace('approach');
 expect(r.xs[20]).not.toEqual(r.xs[2]);expect(r.xs[55]).not.toEqual(r.xs[20]);
 expect(r.locked).toBeGreaterThan(60);
 expect(r.xs[r.locked+30]).toEqual(r.xs[r.locked]);
 expect(r.inPlace[r.locked+30][1]).toBeLessThan(r.inPlace[r.locked][1]);
 expect(r.inPlace.every(v=>v[3]===r.inPlace[0][3]&&v[4]===r.inPlace[0][4])).toBe(true);
 expect(cracked(r.all)).toHaveLength(1);expect(hit(r.all)).toHaveLength(0);expect(r.stagger).toBeGreaterThan(.3);
});
it('晚到不重写锁线，即使眼前走到炉扣；错误路径照常有真伤',()=>{
 const late=trace('late'),stand=trace('stand');
 expect(late.xs[late.locked+30]).toEqual(late.xs[late.locked]);expect(late.xs[late.locked]).toEqual(stand.xs[stand.locked]);
 expect(cracked(late.all)).toHaveLength(0);expect(cracked(stand.all)).toHaveLength(0);
 expect(hit(stand.all)).toHaveLength(1);
});
