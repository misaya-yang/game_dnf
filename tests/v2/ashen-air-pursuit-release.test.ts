import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const sources={
 path:['first-rootcourt-path-entry','c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26'],
 kiln:['first-sword-kiln-rise-retreat','eadbc9641aa9d4816de9c9f3e0d57d4a1e517e6f44db35042dcb3a43b08e2a9e'],
 script:['first-sword-bell-script-guard','c58dd78fafbaae7044b568cf4ed064bbfc6156d17ef459ebf5dc0a7fe8c70266'],
} as const;
type Route={room:keyof typeof sources;drive:number;slide:number;at:number;delay:number;hold?:number;left?:boolean;two?:boolean};
function play(q:Route,plan:'away'|'neutral'|'toward'){
 const [name,sha]= sources[q.room],raw=readFileSync(new URL('./fixtures/'+name+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.run?.room,c.state.classId,c.state.difficulty]).toEqual([q.room,'swordsman','standard']);
 const r=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 r.restore(c.checkpoint()!);const p=r.player,k=new InputController(new EventTarget() as Window);
 const tap=(x:string)=>{k.setKey(x,true);k.setKey(x,false);};const axis=q.slide<0?'KeyW':'KeyS',goal=q.two?'air_2':'air_1';
 const state=()=>({x:p.x,y:p.y,z:p.z,hp:p.hp,dir:p.dir,st:p.stamina,chase:p.statuses.chase||0,inv:p.invulnerable});
 let lift:CombatEvent|undefined,press=-1,k1=-1,koff=-1,key:string|undefined,first=false,at:ReturnType<typeof state>|undefined,after:ReturnType<typeof state>|undefined;
 let ready:{i:number;event:CombatEvent;x:number;z:number;chase:number;inv:number}|undefined;
 const journal:CombatEvent[]=[];
 try{
  for(let i=0;i<=q.at+143;i++){
   if(i===0){k.setKey('KeyD',true);if(q.slide)k.setKey(axis,true);}
   if(i===q.drive)k.setKey('KeyD',false);
   if(q.slide&&i===Math.abs(q.slide))k.setKey(axis,false);
   if(i===q.at){if(q.left)k.setKey('KeyA',true);tap('KeyE');if(q.left)k.setKey('KeyA',false);}
   if(i===k1)tap('KeyJ');
   if(i===press){
    const foe=r.enemies.find(e=>e.uid===lift?.targetId)!;
    expect(p.z).toBeGreaterThan(1);expect(p.statuses.chase).toBeGreaterThan(0);expect(Math.abs(foe.x-p.x)).toBeGreaterThan(13);
    at=state();const toward=foe.x>p.x?1:-1;key=(plan==='away'?-toward:toward)>0?'KeyD':'KeyA';
    if(plan!=='neutral')k.setKey(key,true);
    tap('KeyJ');koff=i+(q.hold??13);
   }
   if(i===koff&&plan!=='neutral')k.setKey(key!,false);
   r.update(1/60,k.sample());
   for(const e of r.drainEvents()){
    journal.push(e);if(e.actorId!=='player')continue;
    if(e.moveId==='sky_break'&&e.phase==='chase'&&!lift){lift=e;if(q.two)k1=i+7;else press=i+q.delay;}
    if(e.moveId==='air_1'&&e.type==='hit'&&q.two&&!first){first=true;press=i+q.delay;}
    if(e.moveId===goal&&e.phase==='start'&&at&&!ready)ready={i,event:e,x:p.x,z:p.z,chase:p.statuses.chase||0,inv:p.invulnerable};
   }
   if(ready&&i===ready.i+12)after=state();
   if(ready&&i>=ready.i+50)break;
  }
  return {at,after,ready,lift,
   hits:journal.filter(e=>e.type==='hit'&&e.moveId===goal&&e.actorId==='player').map(e=>[e.targetId,e.amount]),
   hurts:journal.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.moveId,e.amount])};
 }finally{r.dispose();k.dispose();}
}
it('炭窑真E已追起，明确向反方向飞切不再被旧目标拽回箭线上，仍要舍弃空中命中',()=>{
 const route={room:'kiln',drive:48,slide:28,at:73,delay:20} as const,away=play(route,'away'),carry=play(route,'neutral'),inward=play(route,'toward');
 expect(away.lift).toEqual(carry.lift);expect(away.at).toEqual(carry.at);expect(away.ready?.i).toBe(100);expect(away.ready?.i).toBe(carry.ready?.i);
 expect(away.ready?.event.dir).toBe(-1);expect(away.ready?.chase).toBe(0);expect(away.ready?.inv).toBe(0);
 expect(away.after!.x-away.at!.x).toBeLessThan(-30);expect(away.hurts).toEqual([]);expect(away.hits).toEqual([]);
 expect(carry.hits).toEqual([['kiln/mob0',26]]);expect(inward.hits).toEqual(carry.hits);expect(carry.ready?.chase).toBeGreaterThan(0);
});
it('抄钟回廊镜向复现：确定了同只左蛾，继续空连40但挨20，明确回右舍攻击保零承伤',()=>{
 const route={room:'script',drive:136,slide:-31,at:150,delay:18,left:true,hold:28} as const,away=play(route,'away'),neutral=play(route,'neutral');
 expect(away.at).toEqual(neutral.at);expect(away.ready?.event.dir).toBe(1);expect(away.after!.x-away.at!.x).toBeGreaterThan(30);
 expect(away.hits).toEqual([]);expect(away.hurts).toEqual([]);expect(neutral.hits).toEqual([['script/mob0',40]]);
 expect(neutral.hurts).toEqual([['moth-0',20]]);
});
it('前方还有安全空连，方向指错不白给命中；返向背刃折翼则保有原追势',()=>{
 const route={room:'kiln',drive:56,slide:14,at:61,delay:10} as const;
 const away=play(route,'away'),toward=play(route,'toward');
 expect(away.hurts).toEqual([]);expect(away.hits).toEqual([]);expect(toward.hits).toEqual([['kiln/mob0',26]]);
 const wing=play({room:'path',drive:30,slide:-8,at:45,delay:2,two:true},'away');
 expect(wing.ready?.event).toMatchObject({moveId:'air_2',dir:-1});expect(wing.ready?.chase).toBeGreaterThan(0);
 expect(wing.hits).toEqual([['path/mob0',29]]);
});

it('缓冲前的轻点只保原攻击朝向，实际可吃招时已放开，不误脱追',()=>{
 const q={room:'kiln',drive:56,slide:14,at:61,delay:8,hold:1} as const,oldTurn=play(q,'away');
 expect(oldTurn.ready?.i).toBe(80);expect(oldTurn.ready?.event.dir).toBe(-1);
 expect(oldTurn.ready?.chase).toBeCloseTo(.37,9);expect(oldTurn.ready?.x).toBeCloseTo(408.42592,4);
});
