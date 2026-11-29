import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {bladeSample,sampleSword,SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {localSocket} from '../../src/game/animation/rigSheets';
import type {CombatEvent, CombatSnapshot} from '../../src/shared/types';

type Pt={x:number;y:number};
type Hand=Pt&{tipX:number;tipY:number};
vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:(s:{hand?:Hand})=>s?.hand}));

const pivot='sword_pivot',draw='sword_draw',pin='c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26';
function observe(){
 const scene:{hand?:Hand}={},pts:Pt[]=[];
 let active=false;
 const gfx=(collect=false)=>{
  const g=new Proxy({},{get:(_,k)=>(...a:number[])=>{
    if(collect&&k==='lineStyle')active=a[1]===0xf6e3b6;
    if(collect&&active&&(k==='moveTo'||k==='lineTo'))pts.push({x:a[0],y:a[1]});
    return g;
  }});return g;
 };
 const fx=Object.assign(Object.create(CombatEffects.prototype),{settings:{effects:false,reducedShake:true,reducedFlash:true},
  scene,ink:gfx(true),trail:gfx(),ground:gfx(),warning:gfx(),shots:new Map(),fields:new Map(),stamps:[],arcs:[],trapBursts:[],dashContacts:[],
  emit:{preUpdate(){},killAll(){}},free:[]});
 return (s:CombatSnapshot,events:CombatEvent[],hand:Hand|undefined)=>{
  pts.length=0;active=false;scene.hand=hand;fx.consume(events);fx.sync(s,1/60);
  return pts.map(q=>({...q}));
 };
}
function run(approach:number,action:typeof pivot|typeof draw,face:1|-1=1){
 const file=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url));
 expect(createHash('sha256').update(file).digest('hex')).toBe(pin);
 const c=new Campaign(JSON.parse(file.toString()),null);
 expect([c.state.difficulty,c.state.level,c.state.run?.room,c.state.settings.effects]).toEqual(['standard',1,'path',false]);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,spawn:{x:176,y:445},difficulty:c.state.difficulty,seed:c.state.runCounter+17});
 sim.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),paint=observe();
 const edge=(key:string,pressed:boolean)=>k.setKey('Key'+key,pressed);
 const tap=(key:string)=>{edge(key,true);edge(key,false);};
 const direction=face>0?'D':'A',opposite=face>0?'A':'D',records=[];
 try{
  if(approach)edge('D',true);
  for(let t=0;t<approach+65;t++){
   if(t===approach){
    if(approach)edge('D',false);
    if(action===pivot)tap(opposite);else{edge(direction,true);tap('K');}
   }
   if(t===approach+1&&action===pivot){edge(direction,true);tap('J');edge(direction,false);}
   if(t===approach+16&&action===draw){tap('J');edge(direction,false);}
   sim.update(1/60,k.sample());const s=sim.snapshot,p=s.player,ev=sim.drainEvents(),r=sampleSword(p,0);
   const h=localSocket(r,'hand',SWORD_HEIGHT),tip=localSocket(r,'tip',SWORD_HEIGHT),d=p.action?.dir??p.dir;
   const hand={x:p.x+d*h.x,y:p.y-p.z-h.z,tipX:p.x+d*tip.x,tipY:p.y-p.z-tip.z};
   const hit=ev.find(e=>e.actorId==='player'&&e.moveId===action&&e.type==='hit');
   records.push({hit,t,time:s.time,pose:[r.sheet.id,r.index],phase:p.action?.phase,hand,marks:paint(s,ev,hand),foot:[p.x,p.y,p.z]});
  }
 }finally{k.dispose();sim.dispose();}
 return records;
}
it('反身 J 与闪接 J 同样打到原画 draw/1，命中当拍两种真刀痕均穿过同一物理接触点',()=>{
 for(let i=0;i<=80;i++)expect(bladeSample(pivot,i/80)).toEqual(bladeSample(draw,i/80));
 for(const [move,node,face,amount,t] of [[pivot,40,1,30,46],[pivot,63,-1,30,69],[draw,0,1,38,21]] as const){
  const rows=run(node,move,face),beat=rows[t];expect(beat.hit).toMatchObject({targetId:'path/mob0',amount,dir:face});
  expect(beat.pose).toEqual(['draw',1]);expect(beat.phase).toBe('active');
  expect(rows.find(q=>q.marks.length)?.t).toBe(t);
  expect(beat.marks).toHaveLength(3);expect(beat.marks[1]).toEqual({x:beat.hit!.x,y:beat.hit!.y!-beat.hit!.z!});
  const {x,y}=beat.marks[1],hand=beat.hand,dx=hand.tipX-hand.x,dy=hand.tipY-hand.y,b=Math.hypot(dx,dy);
  const projections=beat.marks.map(p=>[(p.x-x)*dx/b+(p.y-y)*dy/b, (-(p.x-x)*dy/b+(p.y-y)*dx/b)*face]);
  const want=move===pivot?[[-7,-4],[0,0],[-3,6]]:[[-6,0],[0,0],[9,0]];
  projections.forEach(([a,b],i)=>{expect(a).toBeCloseTo(want[i][0],8);expect(b).toBeCloseTo(want[i][1],8);});
  expect(rows.filter(q=>q.marks.length).every(q=>q.time-beat.time<.067)).toBe(true);
 }
});
it('真实走位空挥依然经过同源画帧，但不因出手、镜像或收招留下刀痕',()=>{
 for(const [move,n,dir] of [[pivot,20,1],[draw,18,1],[draw,0,-1]] as const){
  const rows=run(n,move,dir);
  expect(rows.some(q=>q.phase==='active'&&q.pose[0]==='draw'&&q.pose[1]===1)).toBe(true);
  expect(rows.some(q=>q.hit||q.marks.length)).toBe(false);
 }
});
