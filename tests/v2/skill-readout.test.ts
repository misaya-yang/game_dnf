import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {skillLaneHint,skillReadout,touchLaneSummary} from '../../src/ui/skillReadout';

const ember=content.skills.cinder_slash, bolt=content.skills.cinder_bolt, rise=content.skills.sky_break;
const vitals=(stamina:number,mana:number,cooldowns:Record<string,number>={})=>({stamina,mana,cooldowns});

describe('hotbar distinguishes cooldown, resources and grounded confirm',()=>{
 it('never announces zero before actual availability and includes bounded numerical noise',()=>{
  for(let i=1;i<60;i++)expect(skillReadout(bolt,vitals(100,100,{[bolt.id]:i/60}))?.label).not.toBe('0.0');
  expect(skillReadout(bolt,vitals(100,100,{[bolt.id]:.10000000000000003}))?.label).toBe('0.1');
  expect(skillReadout(bolt,vitals(100,100,{[bolt.id]:.00000000000000003}))?.label).toBe('0.1');
  expect(skillReadout(bolt,vitals(100,100,{[bolt.id]:0}))).toBeNull();
 });
 it('uses the real resource and reserves the discount for the confirm-only band',()=>{
  const cost=ember.stamina??15;
  expect(skillReadout(ember,vitals(cost-3.01,100))?.state).toBe('resource');
  expect(skillReadout(ember,vitals(cost-3,100))?.state).toBe('confirm');
  expect(skillReadout(ember,vitals(cost-.01,100))?.description).toContain('地面轻击命中');
  expect(skillReadout(ember,vitals(cost,0))).toBeNull();
  expect(skillReadout(rise,vitals((rise.stamina??15)-.01,100))?.state).toBe('resource');
  expect(skillReadout(bolt,vitals(100,(bolt.mana??12)-.01))?.description).toBe('星辉不足');
  expect(skillReadout(bolt,vitals(0,bolt.mana??12))).toBeNull();
  expect(skillReadout(bolt,vitals(0,0,{[bolt.id]:.0167}))?.state).toBe('cooldown');
 });
});

describe('only relevant equipped lane arts teach their true chord',()=>{
 it('uses the actual slot on keyboard and gives literal touch timing and tradeoffs',()=>{
  expect(skillLaneHint(content.skills.reed_wave,'C',false)?.description).toBe('只按住 W 或 S（也可用 ↑ 或 ↓），再按 C：斜切邻线，距离较短，只打首敌');
  expect(skillLaneHint(bolt,'V',true)).toMatchObject({note:'只按住 ↑ 或 ↓，再点「灯芯火」手动斜射',
   description:'只按住 ↑ 或 ↓，再点本技能：手动斜射，不借近敌瞄准'});
  expect(skillLaneHint(ember,'F',true)).toBeNull();
  expect(skillReadout(bolt,vitals(100,100,{[bolt.id]:3.13}))).toMatchObject({state:'cooldown',label:'3.2'});
 });
});

it('keeps the ground condition, arrow-facing chord and a single touch summary for both equipped skills',()=>{
 const e=skillLaneHint(rise,'C',true),r=skillLaneHint(content.skills.spark_chain,'V',false);
 expect(e).toMatchObject({mark:'↕',description:'在地面只按住 ↑ 或 ↓，再点本技能：跨一步再挑，真挑起敌人才追身升空'});
 expect(r).toMatchObject({mark:'↔',description:'只按住朝弓手的 A 或 D（也可用 ← 或 →），再按 V：站在拉弓预警线上时优先尝试截弓，不先借霜标传导'});
 expect(touchLaneSummary([e,null,skillLaneHint(content.skills.reed_wave,'F',true)])).toBe('只按住一个方向，再点：↕ 挑月式（地面）／一线潮');
 expect(touchLaneSummary([r,null,skillLaneHint(bolt,'C',true)])).toBe('只按住一个方向，再点：↕ 灯芯火 · ↔ 叩星电（朝弓手）');
 expect(touchLaneSummary([null])).toBeNull();
});

it('the real diagonal three-cut advertises its currently equipped key, only on grounded depth input',()=>{
 const dash=content.skills.ashen_step;
 expect(skillLaneHint(dash,'C',false)).toMatchObject({axis:'depth',mark:'↕',compact:'掠火步（地面）',
  description:'在地面只按住 W 或 S（也可用 ↑ 或 ↓），再按 C：缩短前冲换纵向位移，三刀只扫身体实际走过的线路'});
 // Do not add a third touch-group label to the compact layout. Its
 // slot retains the full authored descriptive help for touch/AT.
 expect(skillLaneHint(dash,'R',true)).toBeNull();
 expect(dash.description).toContain('不按左右时，按住上或下出招');
});
