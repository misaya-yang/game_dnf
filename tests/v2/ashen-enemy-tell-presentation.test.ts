import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foeModel,monsterId,nativeFoe} from '../../src/game/animation/foeRig';
import {showEnemyFloorTell,showEnemyAimReticle,enemyBodyTell} from '../../src/game/vfx/enemyTellPresentation';
import type {ActorViewState,CombatEvent,ZoneViewState} from '../../src/shared/types';

type Edge=readonly [tick:number,key:string,down:boolean];
function drawn(a:ActorViewState){
 const m=foeModel(a,foeClip(a,nativeFoe(a)??monsterId(a)),0),dir=(a.action?.dir??a.dir)*m.facing;
 const x=(n:number)=>a.x+(n-m.origin[0])*m.scale*dir,y=(n:number)=>a.y-a.z+(n-m.origin[1])*m.scale;
 return {x:x(m.hand[0]),y:y(m.hand[1]),tipX:x(m.tip[0]),tipY:y(m.tip[1])};
}
function live(file:string,focus:string,tape:Edge[],stop:number){
 const c=new Campaign(JSON.parse(readFileSync(new URL('./fixtures/'+file+'.raw.json',import.meta.url),'utf8')),null);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 if(c.checkpoint())s.restore(c.checkpoint()!);
 const a=s.enemies.find(v=>v.uid===focus)!,keys=new InputController(new EventTarget() as Window);
 const events:Array<CombatEvent&{tick:number}>=[],samples=[];
 try{
  for(let t=0;t<=stop;t++){
   for(const [n,key,on] of tape)if(n===t)keys.setKey(key,on);
   s.update(1/60,keys.sample());const f=s.snapshot,p=drawn(a);
   const zones=f.zones.filter(z=>z.owner===focus).map(z=>({kind:z.kind,active:z.active,floor:showEnemyFloorTell(z,a,p)}));
   const body=enemyBodyTell(a,p,true);
   samples.push({t,act:a.action?.id,phase:a.action?.phase,zones,body,p,reticle:showEnemyAimReticle(a),shots:f.projectiles.filter(v=>v.owner===focus).length,
    other:f.zones.filter(z=>z.owner!==focus&&z.team==='enemy').map(z=>({kind:z.kind,floor:showEnemyFloorTell(z,f.enemies.find(e=>e.uid===z.owner))}))});
   events.push(...s.drainEvents().map(e=>({...e,tick:t})));
  }
 }finally{keys.dispose();s.dispose();}
 return {samples,events};
}
const ash='ashbone-0',arr='cinderbow-0',fork='harpooner-0';
it('拾炭小径真亡卒：最后有效斩仍落14；在原画刀尖收束，不画地面红条',()=>{
 const base:Edge[]=[[146,'KeyW',true],[157,'KeyW',false]];
 const retreat=live('first-rootcourt-path-entry','path/mob0',base,220);
 const late=live('first-rootcourt-path-entry','path/mob0',[...base,[209,'KeyS',true]],220);
 for(const r of [late,retreat]){
  const act=r.samples.filter(v=>v.act===ash&&v.phase!=='recovery');
  expect(act[0].t).toBe(145);expect(act.find(v=>v.phase==='active')?.t).toBe(201);
  expect(act.every(v=>v.zones.some(z=>z.kind==='tell-melee'&&!z.floor)&&!!v.body&&!v.reticle)).toBe(true);
  expect(r.samples.filter(v=>v.act===ash&&v.phase==='recovery').every(v=>!v.body)).toBe(true);
  for(const v of act){
   const {p,body}=v,dx=p.tipX-p.x,dy=p.tipY-p.y;
   for(const q of body!.points){
    expect(Math.abs(dx*(q.y-p.y)-dy*(q.x-p.x))).toBeLessThan(1e-7);
    expect(Math.hypot(q.x-p.tipX,q.y-p.tipY)).toBeLessThan(45);
   }
  }
 }
 expect(late.samples[209]).toMatchObject({phase:'active',zones:[{kind:'tell-melee',active:true,floor:false}]});
 expect(late.events.find(v=>v.moveId===ash&&v.targetId==='player'&&v.type==='hit')).toMatchObject({tick:209,amount:14});
 expect(retreat.events.some(v=>v.moveId===ash&&v.targetId==='player'&&v.type==='hit')).toBe(false);
});
it('真炭窑弓只亮本弓；原箭真射，复合鱼叉和落潮脚线仍完整',()=>{
 const bow=live('first-sword-kiln-rise-retreat','kiln/mob1',[[0,'KeyD',true],[0,'KeyS',true],[34,'KeyS',false],
  [42,'KeyD',false],[55,'KeyW',true],[63,'KeyW',false]],178);
 const release=bow.events.find(v=>v.moveId===arr&&v.type==='projectile'&&v.phase==='release');
 expect(release).toMatchObject({tick:102});
 expect(bow.samples[101]).toMatchObject({act:arr,phase:'startup',zones:[{kind:'tell-bolt',floor:false}],body:{color:0xdcb981,width:1.35}});
 expect(bow.samples[102]).toMatchObject({act:arr,phase:'active',body:undefined,shots:1});
 const step=live('tidalwell-steps-first-earned-harpoon','steps/mob0',[[0,'KeyD',true],[39,'KeyD',false],[77,'KeyW',true],[84,'KeyW',false]],160);
 expect(step.samples[38]).toMatchObject({act:fork,body:undefined,zones:[{kind:'tell-bolt',floor:true}]});
 expect(step.samples[81].zones[0]).toMatchObject({active:true,floor:true});
 expect(step.samples.some(v=>v.other.some(z=>z.kind==='tell-ring'&&z.floor))).toBe(true);
 expect(step.events.find(v=>v.moveId===fork&&v.type==='hit'&&v.targetId==='player')).toMatchObject({tick:158,amount:26});
 const boss=live('first-rootcourt-chief-thorn','chief/chief',[[0,'KeyD',true],[7,'KeyD',false],[18,'KeyD',true],[42,'KeyD',false]],205);
 const thorn=boss.samples.find(v=>v.act==='rootwarden-thorn'&&v.phase==='startup')!;
 expect(thorn.zones.some(z=>z.kind==='tell-slam'&&z.floor)).toBe(true);
 expect(thorn.body).toBeUndefined();
});
it('例外证型：离屏/未知来源、boss、独立法术与复合精英不被公式剪掉',()=>{
 const z={owner:'owner',team:'enemy',kind:'tell-combo'} as ZoneViewState;
 const source={uid:'owner',boss:false,elite:true,team:'enemy',target:{x:310,y:425},
  action:{phase:'startup',kind:'combo',elapsed:.3,active:.18,startup:.5}} as ActorViewState;
 const me={...source,elite:false},hand={x:200,y:320,tipX:165,tipY:308};
 const left={left:0,right:80,top:0,bottom:720};
 expect(showEnemyFloorTell(z,source,hand)).toBe(true);
 expect(showEnemyFloorTell(z,{...source,elite:false,boss:true},hand)).toBe(true);
 expect(showEnemyFloorTell(z,undefined)).toBe(true);
 expect(showEnemyFloorTell({...z,kind:'ritual-circle'},me,hand)).toBe(true);
 expect(showEnemyFloorTell({...z,kind:'tell-charge'},me,hand)).toBe(true);
 expect(showEnemyFloorTell(z,me,undefined)).toBe(true);
 expect(showEnemyFloorTell(z,me,hand,left)).toBe(true);
 expect(enemyBodyTell(me,hand,true,left)).toBeUndefined();
 expect(showEnemyFloorTell(z,me,hand)).toBe(false);
 expect(showEnemyAimReticle(me)).toBe(false);
 expect(showEnemyAimReticle(source)).toBe(true);
});

it('近处初次棘犬用真实伏身和短爪光读扑击，不靠贯穿全场的地毯',()=>{
 const r=live('first-rootcourt-path-entry','path/mob1',[],345);
 const crouch=r.samples.find(s=>s.act==='thornhound-0'&&s.phase==='startup')!;
 expect(crouch.zones.some(n=>n.kind==='tell-charge'&&!n.floor)).toBe(true);
 expect(crouch.body?.points).toHaveLength(2);
 expect(r.events.some(x=>x.type==='hit'&&x.moveId==='thornhound-0'&&x.targetId==='player'&&x.amount===18)).toBe(true);
});
