import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {ActorViewState,ZoneViewState} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/dxi-sword-tidalwell-chief.raw.json',import.meta.url));
const sha=createHash('sha256').update(raw).digest('hex');
const owner='chief/chief',summon='tidalwidow-5',dive='drownedglider-0',zone='tell-charge';
const left=owner+'-shade-1',right=owner+'-shade-2';
const fmt=(v:number)=>Math.round(v*1e5)/1e5;
function geometry(s:ZoneViewState,p:ActorViewState){
 const dx=(s.targetX??s.x+s.dir*s.width)-s.x,dy=((s.targetY??s.y)-s.y)*1.45;
 const px=p.x-s.x,py=(p.y-s.y)*1.45,len=Math.hypot(dx,dy)||1;
 return [fmt((px*dx+py*dy)/len),fmt((py*dx-px*dy)/len),fmt(len)];
}
function route(gate:number,d:number,k:string|null,duration:number,trace=false){
 const c=new Campaign(JSON.parse(raw.toString()),null);
 const room=c.currentRoom()!;
 const game=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 game.restore(c.checkpoint()!);
 expect([c.state.classId,c.state.difficulty,c.state.run?.dungeon,room.key,c.state.level]).toEqual(['swordsman','standard','tidalwell','chief',8]);
 const input=new InputController(new EventTarget() as Window), held=new Set<string>(),journal:(import('../../src/shared/types').CombatEvent&{t:number})[]=[],frames:{t:number;p:number[];z:{owner:string;active:boolean;geom:number[];zone:(number|undefined)[]}[]}[]=[];
 let lastSkill=-100,spawnAt=-1;const p=game.player;
 const set=(t:number,k:string,on:boolean)=>{input.setKey(k,on);if(on)held.add(k);else held.delete(k);};
 const tap=(t:number,k:string)=>{set(t,k,true);set(t,k,false);};
 const aim=(t:number,wanted:Set<string>)=>{for(const k of held)if(!wanted.has(k))set(t,k,false);for(const k of wanted)if(!held.has(k))set(t,k,true);};
 try{
  for(let t=0;t<=1540;t++){
   if(t>=gate){
    if(t===gate)aim(t,new Set());
    if(t===gate+d&&k) set(t,k,true);
    if(t===gate+d+duration&&k) set(t,k,false);
   }else if(spawnAt<0){
    const f=game.snapshot,enemy=f.enemies.find(e=>e.uid===owner)!;
    const dx=enemy.x-p.x,dy=enemy.y-p.y,face=dx<0?-1:1,next=new Set<string>();
    const eye=f.zones.find(z=>z.tideCue==='eye'),lead=f.zones.find(z=>z.tideCue==='lead');
    if(eye&&eye.delay>0){
     const destX=lead&&(lead.delay>0||lead.active)?Math.max(42,Math.min(f.width-42,eye.x+(eye.x>f.width*.54?-135:135))):eye.x;
     if(Math.abs(destX-p.x)>8)next.add(destX<p.x?'KeyA':'KeyD');
     if(Math.abs(eye.y-p.y)>5)next.add(eye.y<p.y?'KeyW':'KeyS');
    }else{
     if(Math.abs(dx)>66||p.dir!==face&&Math.abs(dx)>9)next.add(dx<0?'KeyA':'KeyD');
     if(Math.abs(dy)>11)next.add(dy<0?'KeyW':'KeyS');
     // Stop pressing attacks before the killing blow so phase two can actually summon.
     if(enemy.hp>750&&Math.abs(dx)<100&&Math.abs(dy)<29&&p.dir===face)next.add('KeyJ');
    }
    aim(t,next);
    if(p.hp<p.maxHp*.64&&p.flasks>0&&!p.action&&t-lastSkill>14){tap(t,'KeyH');lastSkill=t;}
    else if(next.has('KeyJ')&&p.stamina>=18&&t-lastSkill>=22){
     for(const [k,m]of [['KeyQ','cinder_slash'],['KeyE','sky_break'],['KeyR','ashen_step']])if(!((p.cooldowns[m]??0)>0)){
      tap(t,k);lastSkill=t;break;
     }
    }

   }else aim(t,new Set());
   game.update(1/60,input.sample());const delta=game.drainEvents(),f=game.snapshot;
   if(delta.some(e=>e.actorId===owner&&e.moveId===summon&&e.type==='action'&&e.phase==='strike'))spawnAt=t;
   if(t>=1400){
    journal.push(...delta.map(e=>({...e,t})));
    const z=f.zones.filter(z=>(z.owner===left||z.owner===right)&&z.kind===zone).map(z=>({owner:z.owner,active:z.active,geom:geometry(z,p),zone:[z.x,z.y,z.targetX,z.targetY,z.dir,z.depth,z.delay,z.life]}));
    if(z.length||trace)frames.push({t,p:[p.x,p.y,p.z,p.hp,p.invulnerable],z});
   }
  }
 }finally{input.dispose();game.dispose();}
 const hits=journal.filter(e=>[left,right].includes(e.actorId??'')&&e.moveId===dive&&e.type==='hit'&&e.targetId==='player'),
  outside=hits.map(e=>{const fr=frames.find(f=>f.t===e.t),z=fr?.z.find(z=>z.owner===e.actorId);return [e.t,e.amount,e.actorId,z?.geom,fr?.p];});
 return {opts:[gate,d,k,duration],spawnAt,hits:outside,...(trace?{journal,frames}:{})};
}

it('summoned dive honours its visible band, including the exact early/late side step',()=>{
 expect(sha).toBe('8ac4bcf81cb805ba24b455a3f631e74ba75c1e5681cecd184c7b4a354bc020c6');
 const dodge=route(1499,0,'KeyD',18,true),tooLate=route(1500,0,'KeyD',18,true);
 expect(dodge.spawnAt).toBe(1209);
 expect(dodge.frames!.find(v=>v.t===1506)).toMatchObject({p:[expect.any(Number),445,0,256,0],
   z:[{owner:right,active:true,geom:[92.25239,32.14223,149.48226]}]});
 expect(dodge.hits).toEqual([]);
 expect(tooLate.hits).toEqual([[1506,25,right,[93.62529,27.97945,149.48226],expect.any(Array)]]);
 expect(dodge.journal!.filter(e=>e.actorId===right&&e.moveId===dive&&e.phase==='opening')).toMatchObject([{t:1521,duration:1.05}]);
 expect(tooLate.journal!.filter(e=>e.actorId===right&&e.moveId===dive&&e.phase==='opening')).toEqual([]);
});
it('stationary centre still takes the true dive; feet fully past either end do not',()=>{
 const on=route(9999,0,null,0,true),past=route(1483,0,'KeyW',45,true),behind=route(1483,0,'KeyS',45,true);
 expect(on.hits).toEqual([[1506,25,right,[103.23555,-1.16004,149.48226],expect.any(Array)]]);
 expect(past.hits).toEqual([]);expect(behind.hits).toEqual([]);
 const end=(a:typeof on)=>a.frames!.find(x=>x.t===1506)!.z.find(x=>x.owner===right)!.geom;
 expect(end(past)[0]).toBeGreaterThan(end(past)[2]);expect(end(behind)[0]).toBeLessThan(0);
 for(const r of [on,past,behind])expect(r.journal!.find(e=>e.actorId===right&&e.moveId===dive&&e.phase==='strike')).toMatchObject({t:1503});
});
