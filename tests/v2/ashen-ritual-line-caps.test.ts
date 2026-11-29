import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects,ritualLineOutline} from '../../src/game/vfx/CombatEffects';
import type {CombatEvent,CombatSnapshot,ZoneViewState} from '../../src/shared/types';
vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null}));

type Pt={x:number;y:number};
function ringContains(p:Pt,poly:readonly Pt[]){
 let inside=false;
 for(let i=0;i<poly.length;i++){
  const a=poly[i],b=poly[(i+1)%poly.length],dx=b.x-a.x,dy=b.y-a.y;
  const px=p.x-a.x,py=p.y-a.y;
  if(dx*dx+dy*dy>1e-14&&Math.abs(dx*py-dy*px)<1e-7&&px*dx+py*dy>=-1e-9&&px*dx+py*dy<=dx*dx+dy*dy+1e-9)return true;
  if((a.y>p.y)!==(b.y>p.y)&&p.x<a.x+(b.x-a.x)*(p.y-a.y)/(b.y-a.y))inside=!inside;
 }
 return inside;
}
function painted(z:ZoneViewState,snapshot:CombatSnapshot):Pt[]{
 const vertices:Pt[]=[];
 const g=new Proxy({},{get:(_,k)=>(x:number,y:number)=>{if(k==='moveTo'||k==='lineTo')vertices.push({x,y});return g;}});
 const r=Object.assign(Object.create(CombatEffects.prototype),{warning:g,latest:snapshot,settings:{effects:false,reducedFlash:true}});
 r.warningZone(z);return vertices;
}
const raw=readFileSync(new URL('./fixtures/earned-mage-bonepass-chief.raw.json',import.meta.url));
function fight(avoid:boolean){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('38018e06f518b7039ca850e11a18cfa4cbaf9a2dba973ab16beedabc05120e76');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.difficulty,c.state.level,c.state.run?.dungeon,c.state.run?.room]).toEqual(['standard',13,'bonepass','chief']);
 expect(c.state.defeated).toEqual(['rootwarden','bellsaint','tidalwidow']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);expect(s.enemies[0].definitionId).toBe('frostking');
 const k=new InputController(new EventTarget() as Window),journal:CombatEvent[]=[];let warn:ReturnType<typeof snap>|undefined;
 function snap(zone:ZoneViewState,frame:CombatSnapshot,t:number){
  return {t,time:frame.time,foot:{x:frame.player.x,y:frame.player.y},plane:frame.player.z,zone:{...zone},outline:painted(zone,frame)};
 }
 try{
  k.setKey('KeyA',true);
  for(let t=0;t<670;t++){
   if(t===52)k.setKey('KeyA',false);
   if(s.player.y<=415)k.setKey('KeyW',false);
   s.update(1/60,k.sample());
   const es=s.drainEvents(),f=s.snapshot;const pulse=es.find(e=>e.moveId==='frostking-rite'&&e.kind==='ritual-line'&&e.y===445&&e.phase==='pulse');
   const z=f.zones.find(q=>q.kind==='ritual-line'&&q.y===445&&q.delay<=1.65);
   if(!warn&&z){warn=snap(z,f,t);if(avoid)k.setKey('KeyW',true);}
   if(z&&pulse)return {warn,fired:snap(z,f,t),h:es.filter(e=>e.moveId==='frostking-rite'&&e.type==='hit').map(e=>e.amount),priorHurt:journal.filter(e=>e.targetId==='player'&&e.type==='hit').map(e=>e.amount)};
   journal.push(...es);
  }
  throw Error('no genuine first ranks pulse');
 }finally{k.dispose();s.dispose();}
}
it('真实霜王背旗点兵：x=38墙沿仍损37，读红向上换道则0；可见期间与生效拍的警戒边都覆盖实际端帽',()=>{
 const stay=fight(false),leave=fight(true);
 expect(stay.warn).toEqual(leave.warn);
 expect(stay.warn?.zone.x).toBe(55);
 expect(stay.warn!.foot).toEqual({x:38,y:445});
 expect(stay.warn!.zone.delay).toBeGreaterThan(0);
 expect(stay.warn!.outline.every(({x,y})=>x>=38&&x<=1382&&y>=332&&y<=566)).toBe(true);
 expect(ringContains(stay.warn!.foot,stay.warn!.outline)).toBe(true);
 expect(stay.fired.t).toBe(539);expect(leave.fired.t).toBe(539);
 expect(stay.priorHurt).toEqual([41,41]);expect(leave.priorHurt).toEqual(stay.priorHurt);
 expect(stay.h).toEqual([37]);expect(leave.h).toEqual([]);
 expect(stay.fired.plane).toBe(0);expect(leave.fired.plane).toBe(0);
 expect(stay.fired.outline).toEqual(leave.fired.outline);
 expect(ringContains(stay.fired.foot,stay.fired.outline)).toBe(true);
 expect(ringContains(leave.fired.foot,leave.fired.outline)).toBe(false);
});
it('斜、竖、逆向仪式线取实际未缩放线段投影；轮廓内外远离弦逼近误差均一致',()=>{
 const a={x:120,y:403},radius=27;
 for(const b of [{x:900,y:519},{x:825,y:332},{x:120,y:551},{x:44,y:528},{x:44,y:354}]){
  const poly=ritualLineOutline(a,b,radius),dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;
  for(let x=Math.min(a.x,b.x)-30;x<=Math.max(a.x,b.x)+30;x+=2.35){
   for(let y=Math.min(a.y,b.y)-22;y<=Math.max(a.y,b.y)+22;y+=2.73){
    const X=x-a.x,Y=y-a.y,t=Math.max(0,Math.min(1,(X*dx+Y*dy)/l));
    const d=Math.hypot(X-dx*t,(Y-dy*t)*1.45);
    if(Math.abs(d-radius)>.15&&ringContains({x,y},poly)!==(d<=radius))throw new Error(JSON.stringify({a,b,x,y,d}));
   }
  }
 }
});
