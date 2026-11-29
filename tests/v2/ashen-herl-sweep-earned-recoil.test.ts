import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import type {CombatEvent} from '../../src/shared/types';

const boss='chief/chief',sweep='rootwarden-0',gt=1/60,rnd=(v:number)=>+v.toFixed(5);
type Command=readonly [time:number,kind:'hold',keys:readonly string[]]|readonly [time:number,kind:'tap',key:string];
const native=JSON.parse(readFileSync(new URL('./fixtures/do9-native-herl-chief-inputs.json',import.meta.url),'utf8')) as Command[];
type Mode='watch'|'parry'|'wrong'|'too-early'|'too-late'|'physical-miss'|'slam-guard';
function play(mode:Mode){
  const raw=readFileSync(new URL('./fixtures/do9-native-herl-chief.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(raw).digest('hex')).toBe('5869993ebbb372de9d055412b9f34eac6af1807444a5af394472ce5650860b46');
  const c=new Campaign(JSON.parse(raw),null);
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.runCounter,c.currentRoom()?.key,c.missionStatus('q1')])
    .toEqual(['swordsman','standard',2,1,'chief','active']);
  const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},
    seed:c.state.runCounter+17,difficulty:c.state.difficulty});
  g.restore(c.checkpoint()!);
  const p=g.player,h=g.enemies.find(x=>x.uid===boss)!;
  expect([p.hp,h.definitionId,h.hp]).toEqual([215,'rootwarden',1450]);
  const input=new InputController(new EventTarget() as Window);
  const releaseAt={watch:1017,parry:1017,wrong:1017,'too-early':1005,'too-late':1023,'physical-miss':997,'slam-guard':1009}[mode];
  const initialTime=g.snapshot.time,frames=[],ev:Array<CombatEvent&{sample:number}>=[];
  let current:readonly string[]=[],i=0,caughtAt=-1;
  const key=(k:string,held:boolean)=>input.setKey(k,held);
  const tap=(k:string)=>{key(k,true);key(k,false);};
  try{
    for(let sample=0;sample<1070;sample++){
      if(sample<=releaseAt){
        const t=g.snapshot.time-initialTime-(mode==='slam-guard'?0:gt);
        while(i<native.length&&native[i][0]<=t+1e-6){
          const cmd=native[i++];
          if(cmd[1]==='tap')tap(cmd[2]);
          else{
            for(const k of current)if(!cmd[2].includes(k))key(k,false);
            for(const k of cmd[2])if(!current.includes(k))key(k,true);
            current=cmd[2];
          }
        }
      }
      if(sample===releaseAt){
        for(const k of current)key(k,false);
        if(mode==='physical-miss')key('KeyS',true);
        else if(mode!=='watch'){
          const front=h.x>=p.x,face=front===(mode!=='wrong')?'KeyD':'KeyA';
          key(face,true);tap('KeyL');key(face,false);
        }
      }
      if(mode==='physical-miss'&&sample===1030)key('KeyS',false);
      if(mode==='parry'&&caughtAt>=0&&sample===caughtAt+5)tap('KeyJ');
      g.update(gt,input.sample());
      const batch=g.drainEvents();
      if(batch.some(e=>e.type==='parry'&&e.targetId===boss&&e.moveId===sweep))caughtAt=sample;
      ev.push(...batch.map(e=>({...e,sample})));
      const s=g.snapshot,clip=foeClip(h,nativeFoe(h)!);
      const frame=foePresentationModel(h,clip,0);
      frames.push({boss:[rnd(h.x),rnd(h.y),h.hp],p:[rnd(p.x),rnd(p.y),rnd(p.z),p.hp,rnd(p.invulnerable)],
        time:rnd(s.time),freeze:rnd(s.hitstop),pose:h.pose,body:[frame.key,frame.frame],
        opening:rnd(h.statuses.opening||0),stagger:rnd(h.stagger),move:h.action?.id,phase:h.action?.phase});
    }
  }finally{g.dispose();input.dispose();}
  return {frames,caughtAt,ev,
    hurt:ev.filter(e=>e.type==='hit'&&e.targetId==='player'),
    reply:ev.find(e=>e.type==='hit'&&e.actorId==='player'&&e.targetId===boss&&e.moveId==='riposte'&&e.sample>=1019),
    opening:ev.find(e=>e.type==='action'&&e.actorId===boss&&e.moveId===sweep&&e.phase==='opening'),
    strikes:ev.filter(e=>e.type==='action'&&e.actorId===boss&&e.moveId===sweep&&e.phase==='strike')};
}

describe('赫尔断木横扫：真正接刃马上给敌身收势，真正落空仍有原惯性',()=>{
  it('真实王门正向L，受击状态要在接刃停顿中可看见，不让赫尔跳回待机',()=>{
    const a=play('parry');
    expect(a.caughtAt).toBe(1019);
    expect(a.strikes.some(e=>e.sample===1019&&e.dir===-1)).toBe(true);
    expect(a.hurt.filter(e=>e.sample>=1017)).toEqual([]);
    expect(a.frames[1018]).toMatchObject({body:['actor:rootwarden:attack',0],move:sweep,phase:'startup',opening:0});
    const before=a.frames[1018].boss;
    for(let i=1019;i<=1029;i++)expect(a.frames[i]).toMatchObject({
      time:16.55,boss:before,move:undefined,opening:.76,stagger:.76,pose:'hurt',body:['actor:rootwarden:hurt',1],
    });
    expect(a.frames.slice(1019,1030).map(x=>x.freeze)).toEqual([.16667,.15,.13333,.11667,.1,.08333,.06667,.05,.03333,.01667,0]);
    expect(a.frames[1030]).toMatchObject({stagger:.74333,time:16.56667});
    expect(a.reply).toMatchObject({sample:1037,amount:128,data:{opening:true}});
  });

  it('误向、早或迟不能凭输入得到敌回缩；同拍实际扣伤24',()=>{
    for(const mode of ['watch','wrong','too-early','too-late'] as const){
      const m=play(mode);
      expect(m.caughtAt).toBe(-1);
      expect(m.hurt).toContainEqual(expect.objectContaining({sample:1019,moveId:sweep,amount:24}));
      expect(m.frames[1019]).toMatchObject({body:['actor:rootwarden:attack',1],move:sweep,phase:'active',opening:0,stagger:0});
    }
  });

  it('体走出线的真空刀慢慢收回，深根突刺也没有错误的格反动画',()=>{
    const a=play('physical-miss');
    expect(a.hurt).toEqual([]);
    expect(a.caughtAt).toBe(-1);
    expect(a.strikes).toContainEqual(expect.objectContaining({sample:1019}));
    expect(a.frames[1019]).toMatchObject({body:['actor:rootwarden:attack',1],move:sweep,phase:'active',p:[440.0325,521.62067,0,215,0]});
    expect(a.frames[1028]).toMatchObject({body:['actor:rootwarden:attack',2],move:sweep,phase:'recovery',opening:.83,stagger:0});
    expect(a.opening).toMatchObject({sample:1028,duration:.83});
    const slam=play('slam-guard');
    expect(slam.caughtAt).toBe(-1);
    expect(slam.hurt).toContainEqual(expect.objectContaining({sample:1013,moveId:'rootwarden-1',amount:28}));
    expect(slam.frames[1013]).toMatchObject({body:['actor:rootwarden:slam',2],move:'rootwarden-1',phase:'active',opening:0,stagger:0});
  });
});
