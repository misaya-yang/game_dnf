import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {EnemyDirector} from '../../src/game/ai/EnemyDirector';
import {bladeKeys,bladeSample,releaseSocket} from '../../src/game/animation/weaponGeometry';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeReleaseSocket} from '../../src/game/animation/foeRig';
import {body,meleeContact} from '../../src/game/combat/collision';
import {actorBase} from '../../src/game/combat/model';
import {groundChain} from '../../src/game/combat/motions';
import {EMPTY_INPUT,type AIObservation,type ClassId,type CombatEvent,type EnemySpawn,type InputFrame} from '../../src/shared/types';

const dt=1/60;
function arena(job:ClassId,enemies:EnemySpawn[]=[],slots:string[]=[]){
  const player=currentLoadout(freshState(job),true);
  player.equipped=[...slots,...Array<string|null>(6-slots.length).fill(null)];
  return new CombatSystem({player,width:1320,enemies,spawn:{x:360,y:445},difficulty:'standard',seed:23});
}
function tick(s:CombatSystem,keys:Partial<InputFrame>={}):CombatEvent[]{
  s.update(dt,{...EMPTY_INPUT,...keys});return s.drainEvents();
}
const still=(id:string,x:number):EnemySpawn=>({id,x,y:445,pack:0,definition:{...content.enemies.ashbone,hp:500,poise:500,speed:0,moves:[]}});
describe('2.1 绘制几何、对手承诺与输入',()=>{
  it('剑判定的外缘来自实际透明帧，改变旧 reach 数字不延长刀身；两侧镜像相同',()=>{
    const m={...groundChain[0],reach:1000},root={x:400,y:445,z:0},enemy=actorBase('target',0,445);
    const end=Math.max(...bladeKeys(m.id).flatMap(t=>{const s=bladeSample(m.id,t);return [s.handX,s.tipX];}));
    for(const side of [-1,1] as const){
      enemy.x=root.x+side*(end+body(enemy).x+5);
      expect(meleeContact(m,side,enemy,root,root,0,1)).toBeNull();
      enemy.x-=side*15;
      const hit=meleeContact(m,side,enemy,root,root,0,1);
      expect(hit).not.toBeNull();expect((hit!.x-root.x)*side).toBeLessThanOrEqual(end);
      expect(hit!.z).toBeGreaterThan(0);expect(hit!.z).toBeLessThanOrEqual(body(enemy).height+3);
    }
  });
  it.each([
    ['swordsman','reed_wave','projectile'],['mage','cinder_bolt','projectile'],
    ['mage','spark_chain','arc'],['mage','meridian','beam']
  ] as const)('%s 的 %s 的发射位置等于释放图帧的实际挂点，效力与事件同位', (job,id,kind)=>{
    const sim=arena(job,[still('front',560)],[id]);
    const socket=releaseSocket(id);
    let mark:CombatEvent|undefined;
    for(let i=0;i<80;i++){
      // The motion never changes facing and never steers the emitted spell after release.
      const events=tick(sim,{skill:i===0?0:null});
      mark=events.find(e=>e.moveId===id&&(kind==='arc'?e.phase==='arc':kind==='beam'?e.type==='zone'&&e.phase==='mark':e.type==='projectile'&&e.phase==='release'));
      if(!mark)continue;
      const z=kind==='beam'?sim.snapshot.zones.find(q=>q.kind==='beam')?.originZ:mark.z;
      expect(mark.x).toBeCloseTo(sim.player.x+sim.player.dir*socket.x,6);expect(mark.y).toBeCloseTo(sim.player.y,6);
      expect(z).toBeCloseTo(sim.player.z+socket.z,6);
      if(kind==='arc')expect(mark.data?.targetZ).toBeGreaterThan(0);
      break;
    }
    expect(mark).toBeDefined();sim.dispose();
  });
  it('一次渲染间隔内轻点 W＋I 并点跳，保留挑空方向，追跳仍以真实刀锋接触为条件',()=>{
    const device=new InputController(new EventTarget() as Window);
    for(const key of ['KeyW','KeyI','Space'])device.setKey(key,true);
    for(const key of ['Space','KeyI','KeyW'])device.setKey(key,false);
    const frame=device.sample();expect(frame.y).toBe(-1);expect(device.sample().y).toBe(0);device.dispose();
    const sim=arena('swordsman',[still('lift',424)]),miss=arena('swordsman');
    const play=(game:CombatSystem)=>{const events=tick(game,frame);for(let i=0;i<24;i++)events.push(...tick(game));return events;};
    const hit=play(sim),whiff=play(miss);
    expect(hit.some(e=>e.moveId==='sword_rise'&&e.type==='hit')).toBe(true);
    expect(hit.some(e=>e.moveId==='jump'&&e.phase==='chase')).toBe(true);
    expect(whiff.some(e=>e.moveId==='jump')).toBe(false);
    sim.dispose();miss.dispose();
  });
  it('猎手由弓弦放箭，预警和释放沿同一条预先锁定的线，开弓后横移不会把箭拖走',()=>{
    const spawn={id:'archer',definition:content.enemies.cinderbow,x:690,y:448,pack:0};
    const sim=arena('mage',[spawn]);let mark:{x:number;y:number;z:number;ex:number;ey:number}|undefined,released=false;
    for(let i=0;i<200;i++){
      const log=tick(sim,{y:mark?1:0});
      const tell=sim.snapshot.zones.find(z=>z.kind==='tell-bolt');
      if(tell&&!mark)mark={x:tell.x,y:tell.y,z:tell.originZ!,ex:tell.targetX!,ey:tell.targetY!};
      const ev=log.find(e=>e.type==='projectile'&&e.actorId==='archer');
      if(!ev)continue;
      const archer=sim.enemies[0],socket=foeReleaseSocket(archer,ev.moveId,'bolt'),shot=sim.snapshot.projectiles[0];
      expect(ev.x).toBeCloseTo(archer.x+archer.dir*socket.x,5);expect(ev.z).toBeCloseTo(archer.z+socket.z,5);
      expect(ev.x).toBeCloseTo(mark!.x,5);expect(ev.y).toBeCloseTo(mark!.y,5);expect(ev.z).toBeCloseTo(mark!.z,5);
      expect((mark!.ey-mark!.y)/(mark!.ex-mark!.x)).toBeCloseTo(shot.vy/shot.vx,6);
      expect(sim.player.y).toBeGreaterThan(mark!.y+60);released=true;break;
    }
    expect(released).toBe(true);sim.dispose();
  });
  it('有限令牌在真正中断后释放，同伴仍须留足两次起势的间隔',()=>{
    const left=actorBase('foe-a',385,445),right=actorBase('foe-b',398,449),player=actorBase('player',340,445);
    const allies=[left,right],d={...content.enemies.ashbone,moves:[{...content.enemies.ashbone.moves[0],windup:2.1}]};
    const play=(release:boolean)=>{
      const director=new EnemyDirector(3),firsts:string[]=[];let first=-1,next=-1;
      for(let i=0;i<150;i++)for(const self of allies){
        if(first>=0&&self.uid===firsts[0])continue;
        const o:AIObservation={self,player,allies,width:1280,time:i*dt,dt,difficulty:'explore',threats:[]};
        const action=director.decide(o,d);
        if(action.attack){
          if(first<0){first=i*dt;firsts.push(self.uid);if(release)director.interrupt(self.uid);}
          else if(next<0)next=i*dt;
        }
      }
      return {first,next};
    };
    const open=play(true),full=play(false);
    expect(open.next-open.first).toBeGreaterThanOrEqual(content.difficulties.explore.spacing);
    expect(open.next-open.first).toBeLessThan(1);expect(full.next).toBe(-1);
  });
  it('落空后换位的猎犬留下实际破绽；冲锋期间不再追踪已经横移的落脚点',()=>{
    const hound:EnemySpawn={id:'dog',definition:content.enemies.thornhound,x:528,y:445,pack:0};
    const sim=arena('swordsman',[hound]);let startY=0,endY=0,opening=false,landed=false;
    for(let i=0;i<200;i++){
      const log=tick(sim,{y:startY?1:0});
      if(!startY&&log.some(e=>e.phase==='windup'&&e.kind==='charge')){
        const zone=sim.snapshot.zones.find(z=>z.kind==='tell-charge')!;startY=zone.y;endY=zone.targetY!;
      }
      landed ||=log.some(e=>e.type==='hit'&&e.targetId==='player');
      if(log.some(e=>e.phase==='opening')){opening=true;break;}
    }
    expect(startY).toBeGreaterThan(0);expect(sim.player.y).toBeGreaterThan(endY+40);
    expect(sim.enemies[0].y).toBeCloseTo(endY,3);expect(landed).toBe(false);expect(opening).toBe(true);
    expect(sim.enemies[0].statuses.opening).toBeGreaterThan(.5);sim.dispose();
  });
  it('贴身闪开已经击出的刀才开放提前拔剑，空翻滚没有这段衔接',()=>{
    const foe:EnemySpawn={id:'melee',definition:content.enemies.ashbone,x:420,y:445,pack:0};
    const sim=arena('swordsman',[foe]);let roll=false,evade=0,draw=0;
    for(let i=0;i<160;i++){
      const a=sim.enemies[0].action,shouldRoll=!roll&&a?.phase==='startup'&&a.startup-a.elapsed<.062;
      if(shouldRoll)roll=true;
      const p=sim.player.action;
      const dodgeAge=p?.id==='dodge'?p.elapsed:0;
      const log=tick(sim,{dodge:!!shouldRoll,y:shouldRoll?1:0,lightPressed:roll&&dodgeAge>=.13&&dodgeAge<.15});
      for(const e of log){
        if(e.phase==='evade')evade++;
        if(e.phase==='start'&&e.moveId==='sword_draw'){draw++;expect(dodgeAge+dt).toBeLessThan(.25);}
      }
      if(draw)break;
    }
    expect(evade).toBe(1);expect(draw).toBe(1);expect(sim.player.hp).toBe(sim.player.maxHp);sim.dispose();
    const empty=arena('swordsman');let premature=false;
    for(let i=0;i<15;i++)premature ||=tick(empty,{dodge:i===0,lightPressed:i===9}).some(e=>e.moveId==='sword_draw'&&e.phase==='start');
    expect(premature).toBe(false);empty.dispose();
  });
});

describe('下一版普攻/技能首轮',()=>{
  it('保留同一次采样内 Q、E 的顺序、不同方向，以及节奏变化下的真实槽位顺序',()=>{
    const replay=(split:boolean)=>{
      const input=new InputController(new EventTarget() as Window);
      const steps:InputFrame[]=[];
      input.setKey('KeyA',true);input.setKey('KeyQ',true);input.setKey('KeyQ',false);input.setKey('KeyA',false);
      if(split)steps.push(input.sample());
      input.setKey('KeyD',true);input.setKey('KeyE',true);input.setKey('KeyE',false);input.setKey('KeyD',false);
      steps.push(input.sample());input.dispose();
      return steps.flatMap(f=>f.events??[]);
    };
    expect(replay(false)).toEqual(replay(true));
    expect(replay(false).map(e=>[e.slot,e.x])).toEqual([[0,-1],[1,1]]);
    const game=arena('swordsman',[],['cinder_slash','reed_wave']);
    const inputs:InputFrame={...EMPTY_INPUT,events:replay(false),skill:1};
    const first=tick(game,inputs).find(e=>e.type==='action'&&e.phase==='start');
    expect(first?.moveId).toBe('cinder_slash');expect(first?.dir).toBe(-1);
  });
  it('余烬斩确认事件和减3气力只来自正在命中的地面轻击衔接',()=>{
    const id='cinder_slash',normal=content.skills[id].stamina??15;
    for(const arm of ['linked','whiff','plain','just-short'] as const){
      const game=arena('swordsman',[still('target',arm==='whiff'?990:426)],[id]);
      const initial=arm==='plain'?normal:arm==='just-short'?normal-3.01:normal-3;
      game.player.stamina=initial;game.player.statuses.staminaDelay=.8;
      let cast=false;const result=[];
      for(let i=0;i<23;i++){
        const ready=arm==='plain'||(arm==='whiff'?i===12:game.player.action?.hit===true&&game.player.action.id==='ground_1');
        const q=ready&&!cast;if(q)cast=true;
        result.push(...tick(game,{lightPressed:i===0&&arm!=='plain',skill:q?0:null}));
        if(result.some(e=>e.moveId===id&&e.phase==='start'))break;
      }
      const confirms=result.filter(e=>e.moveId===id&&e.phase==='confirm');
      expect(cast).toBe(true);expect(confirms).toHaveLength(arm==='linked'?1:0);
      const starts=result.filter(e=>e.moveId===id&&e.phase==='start');
      expect(starts).toHaveLength(arm==='plain'||arm==='linked'?1:0);
      const linkRefund=currentLoadout(freshState('swordsman'),true).passives.cancelRegen||0;
      expect(game.player.stamina).toBeCloseTo(arm==='linked'?linkRefund:arm==='plain'?0:initial,8);
      game.dispose();
    }
  });
  it('挑月式有实际刀锋接触才带玩家升空，挥空没有隐式自动跳',()=>{
    for(const contact of [false,true]){
      const game=arena('swordsman',contact?[still('lift',428)]:[],['sky_break']);
      let chase=false,maxZ=0;
      for(let i=0;i<27;i++){const log=tick(game,i===0?{skill:0}:{});
        chase ||=log.some(e=>e.moveId==='sky_break'&&e.phase==='chase');maxZ=Math.max(maxZ,game.player.z);}
      expect(chase).toBe(contact);expect(maxZ>0).toBe(contact);
    }
  });
  it('挑月杀死的敌人可以飘落但不能带玩家追尸，已有上升也不等于这次挑起',()=>{
    for(const mode of ['fatal','existing-rise'] as const){
      const target=still('lift',428);
      if(mode==='fatal')target.definition={...target.definition,hp:1};
      const game=arena('swordsman',[target,still('keep-fight-live',1050)],['sky_break']);
      if(mode==='existing-rise'){game.enemies[0].z=15;game.enemies[0].vz=265;game.enemies[0].statuses.launchGuard=.6;}
      const log=[];let maxZ=0,corpseZ=0;
      for(let i=0;i<28;i++){
        log.push(...tick(game,i===0?{skill:0}:{}));
        maxZ=Math.max(maxZ,game.player.z);corpseZ=Math.max(corpseZ,game.enemies[0].dead?game.enemies[0].z:0);
      }
      expect(log.filter(e=>e.type==='hit'&&e.moveId==='sky_break'&&e.targetId==='lift')).toHaveLength(1);
      expect(log.some(e=>e.moveId==='sky_break'&&e.phase==='chase')).toBe(false);expect(maxZ).toBe(0);
      if(mode==='fatal'){expect(game.enemies[0].dead).toBe(true);expect(corpseZ).toBeGreaterThan(0);}
    }
  });
  it('落碑式核心先中、外沿后中，一人只受一次且伤害有层次',()=>{
    const game=arena('swordsman',[still('center',384),still('edge',447),still('out',540)],['grave_dive']);
    const log=Array.from({length:60},(_,i)=>tick(game,i===0?{skill:0}:{})).flat();
    const hit=log.filter(e=>e.type==='hit'&&e.moveId==='grave_dive');
    expect(hit.map(e=>e.targetId)).toEqual(['center','edge']);
    expect(hit[1].time).toBeGreaterThan(hit[0].time);
    expect(hit[0].amount!).toBeGreaterThan(hit[1].amount!);
  });
});

it('致死重击仍向实际攻击方向击退尸体，死亡不改变判定或二次结算',()=>{
  for(const side of [-1,1] as const){
    const foe=still('one',360+side*65);
    foe.definition={...foe.definition,hp:8};
    const game=arena('swordsman',[foe,still('keep-room-live',1070)]);
    const deathX=game.enemies[0].x;
    // Isolate corpse physics from frame geometry, separately covered above.
    expect(game.hit(game.enemies[0],{attacker:game.player,move:'fixture-heavy',element:'sword',amount:50,poise:60,dir:side,heavy:true})).toBe(true);
    const log=game.drainEvents();
    for(let i=0;i<25;i++)log.push(...tick(game));
    expect(log.filter(e=>e.type==='kill')).toHaveLength(1);expect(game.enemies[0].dead).toBe(true);
    expect((game.enemies[0].x-deathX)*side).toBeGreaterThan(6);
  }
});
