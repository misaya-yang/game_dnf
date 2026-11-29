import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import type {CampaignState} from '../../src/domain/types';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url));
const rows:Record<number,[string,boolean][]>={
 0:[['D',true],['W',true]],11:[['W',false]],19:[['W',true]],20:[['W',false]],22:[['W',true]],23:[['W',false]],
 26:[['W',true]],27:[['W',false]],30:[['W',true]],31:[['W',false]],34:[['W',true]],35:[['W',false]],37:[['W',true]],
 38:[['W',false]],41:[['W',true]],42:[['W',false]],45:[['D',false],['W',true]],46:[['W',false],['Space',true],['Space',false]]
};
type Arm='airborne'|'grounded'|'ascending'|'active'|'buffered'|'explicit'|'up'|'frozen'|'hurt';
function replay(arm:Arm){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26');
 // Authoritative, unchanged first-visit save. Negative reaction arms below
 // optionally create only a marked deterministic fixture contact.
 const c=new Campaign(JSON.parse(raw.toString()) as CampaignState,null);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
  seed:c.state.runCounter+17,difficulty:c.state.difficulty});
 s.restore(c.checkpoint()!);
 const i=new InputController(new EventTarget() as Window),p=s.player;
 const edge=(k:string,down:boolean)=>i.setKey(k==='Space'?k:'Key'+k,down);
 const tap=(...ks:string[])=>{ks.forEach(k=>edge(k,true));ks.reverse().forEach(k=>edge(k,false));};
 const read=()=>({z:p.z,vz:p.vz,hp:p.hp,stamina:p.stamina,hitstop:s.snapshot.hitstop,action:p.action?.id??null});
 const states:ReturnType<typeof read>[]=[];
 const land:number[]=[],starts:[number,string,number][]=[],contacts:[number,string,string,number][]=[];
 try{
  for(let t=0;t<142;t++){
   for(const [k,down] of rows[t]||[])edge(k,down);
   if(arm==='active'&&t===94)tap('J');
   if(arm==='buffered'&&t===95){tap('J');tap('S','I');}
   if(arm==='ascending'&&t===61)tap('S','I');
   if(arm==='grounded'&&t===97)tap('S','I');
   if(t===96){
    if(arm==='frozen'||arm==='hurt'){
     // Negative only: the known last-foot sample has a deterministic
     // ongoing time stop (or received interruption), not a free drop.
     const enemy=s.enemies[0],hurt=arm==='hurt';
     s.hit(hurt?p:enemy,{attacker:hurt?enemy:p,move:'diagnostic-contact-only',element:'physical',amount:1,poise:0,dir:1,knock:0});
    }
    if(['airborne','active','frozen','hurt'].includes(arm))tap('S','I');
    if(arm==='explicit')tap('D','S','I');
    if(arm==='up')tap('W','I');
   }
   const pre=read();states.push(pre);
   s.update(1/60,i.sample());const ev:CombatEvent[]=s.drainEvents();
   for(const e of ev){
    if(e.actorId!=='player')continue;
    if(e.type==='land')land.push(t);
    if(e.type==='action'&&e.phase==='start'&&e.moveId!=='jump')starts.push([t,e.moveId||'',pre.stamina-p.stamina]);
    if(e.type==='hit')contacts.push([t,e.targetId||'',e.moveId||'',e.amount||0]);
   }
   if(arm==='airborne'&&t===96){expect(p.z).toBe(0);expect(p.vz).toBe(0);}
  }
  return {states,land,starts,contacts};
 }finally{i.dispose();s.dispose();}
}

describe('末个空中纯下重击方位',()=>{
 it('空中输入先于首次实际落地，同拍是坠星，不误踢；第一次接触仍在落地之后',()=>{
  const r=replay('airborne'),p=r.states[96];
  expect(p.z).toBeCloseTo(4.94722222222);expect(p.vz).toBeLessThan(0);expect(p.action).toBeNull();expect(p.hitstop).toBe(0);
  expect(r.land).toEqual([96]);expect(r.starts).toEqual([[96,'air_3',6]]);
  expect(r.contacts).toEqual([[101,'path/mob0','air_3',37]]);
 });
 it('已经落地的下重击和起跳上升侧下劈各保原规则',()=>{
  const g=replay('grounded');expect(g.states[97].z).toBe(0);expect(g.starts).toEqual([[97,'heel_break',8]]);
  const a=replay('ascending');expect(a.states[61].vz).toBeGreaterThan(0);expect(a.starts).toEqual([[61,'air_3',6]]);
 });
 it.each(['active','buffered'] as const)('已有动作与原有队列不借末空边绕过取消门（%s）',arm=>{
  const r=replay(arm);expect(r.states[96].action).toBe('air_1');expect(r.land).toEqual([96]);
  const active=arm==='active';
  expect(r.starts).toEqual([[active?94:95,'air_1',0],[active?107:108,'heel_break',8]]);
 });
 it('原上挑和带横向的命令不借用纯下重击',()=>{
  expect(replay('up').starts).toEqual([[96,'sword_rise',6]]);
  expect(replay('explicit').starts).toEqual([[96,'sword_lunge',6]]);
 });
 it('命中停顿读取的边按已有规则等待，不继承末空判定',()=>{
  const r=replay('frozen');expect(r.states[96].hitstop).toBeGreaterThan(0);
  expect(r.land).toEqual([100]);expect(r.starts).toEqual([[100,'heel_break',8]]);
 });
 it('相同下降帧先被打断时，过早下重击不绕过硬直',()=>{
  const r=replay('hurt');expect(r.states[96].hitstop).toBeGreaterThan(0);
  expect(r.starts).toHaveLength(0);
 });
});
