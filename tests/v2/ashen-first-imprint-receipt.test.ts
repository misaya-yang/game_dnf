/** Result panel and allocation boundary, not a human-play or browser-frame test. */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {afterEach,describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
// Class-specific guard remains inside RootImprintChoice.
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import type {ClassId} from '../../src/shared/types';
import {Results} from '../../src/ui/Results';

const liveReplayHash='229a46d9943e85800dfdfa68367e1f3e62af403f737c5e3525f829d46d60cfd9';
function memory(){
 const m=new Map<string,string>();
 return {getItem:(key:string)=>m.get(key)??null,setItem:(key:string,value:string)=>{m.set(key,value);}};
}
function win(c:Campaign){
 for(const next of ['kiln','chief',null]){
  for(const foe of c.spawns())expect(c.recordKill(foe.id,foe.definition.id)).toBe(true);
  if(next)expect(c.enterRoom(next)).toBe(true);
 }
 expect(c.state.result?.reason).toBe('victory');
}
function first(hero:ClassId,storage=memory()){
 const c=Campaign.newGame(hero,'standard',storage);
 expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
 win(c);expect(c.state.result?.first).toBe(true);return c;
}
function screen(c:Campaign,small=false){
 runtime.campaign=c;
 const child=createElement(Results,{view:{...runtime.getSnapshot(),screen:'results',scene:'Results',campaign:c.state,
   panels:[],combat:null,training:false,imprintCue:null,interaction:null}});
 if(!small)return renderToStaticMarkup(child);
 // Narrow projection uses the existing 1280×720 logical stage at 844×390.
 // Assert body/dock structure below, not actual browser bounding boxes.
 return renderToStaticMarkup(createElement('div',{style:{width:844,height:390}},
   createElement('div',{style:{width:1280,height:720,transform:'scale('+390/720+')'}},child)));
}
afterEach(()=>{runtime.campaign=null;});
const arm=[
 ['swordsman','pursuit','追灯印','用翻滚（K / Shift）闪过攻击，立刻按 J'],
 ['mage','pursuit','追灯印','用折光步（K / Shift，不是技能折镜步）闪过攻击，立刻按 J'],
 ['swordsman','counter','折枝印','面向敌人按 L 招架，成功后立刻按 J'],
 ['mage','counter','折枝印','面向敌人按 L 招架，成功后立刻按 J']
] as const;
function checkSections(html:string,name:string,procedure:string){
 const body=html.indexOf('class="result-body"'),ink=html.indexOf(name+'已铭刻'),footer=html.indexOf('<footer aria-label="远征去向"');
 expect(body).toBeGreaterThan(0);expect(ink).toBeGreaterThan(body);expect(footer).toBeGreaterThan(ink);
 expect(html.slice(body,ink)).toContain('overflow-y:auto');expect(html.slice(body,footer)).toContain(procedure);
 expect(html.slice(footer,html.indexOf('id="returnTown"'))).toContain('flex-shrink:0');
 expect(html.indexOf('id="returnTown"')).toBeGreaterThan(footer);
 expect(html.indexOf('id="retryDungeon"')).toBeGreaterThan(footer);
 expect(html).not.toContain('两种打法选其一，铭刻后不可更改');
 expect(html).not.toContain('确认铭刻');
}
describe('首次首领奖励选定后，只留下所选打法的触发说明',()=>{
 it.each(arm)('%s 首通确认 %s 后立即可回看；冷读同一结算不让重选', (hero,choice,name,procedure)=>{
  const store=memory(),c=first(hero,store);
  const offered=screen(c,true);expect(offered).toContain('两种打法选其一，铭刻后不可更改');
  expect(offered).toContain('追灯印');expect(offered).toContain('折枝印');
  const r=c.state.result,items={...c.state.inventory},points=c.currentBook().points;
  expect(c.chooseRootImprint(choice)).toBe(true);
  expect(c.rootImprintOptions()).toEqual([]);
  expect(c.chooseRootImprint(choice==='pursuit'?'counter':'pursuit')).toBe(false);
  expect(c.state.result).toBe(r);expect(c.state.inventory).toEqual(items);expect(c.currentBook().points).toBe(points);
  const sealedText=store.getItem(SAVE_KEY);
  checkSections(screen(c,true),name,procedure);expect(store.getItem(SAVE_KEY)).toBe(sealedText);
  const cold=Campaign.load(store)!;expect(cold.state.route).toBe('results');expect(cold.rootImprint()).toBe(choice);
  expect(cold.state.result?.runId).toBe(r?.runId);
  checkSections(screen(cold,true),name,procedure);
 });
 it.each(['swordsman','mage'] as const)('%s 延到回城璃灯选刻印后正常二刷：不再出现首通选择或回执，照得普通收益',hero=>{
  const c=first(hero);
  expect(c.returnTown()).toBe(true);
  expect(c.reportQuest('q1','keeper')).toBe(true);
  expect(c.chooseRootImprint('counter')).toBe(true);
  expect(c.enterDungeon('rootcourt')).toBe(true);
  win(c);const r=c.state.result!;
  expect(r.first).toBe(false);expect(r.bonusXP).toBe(Math.round(98*.30));
  expect(r.drops.camp_clasp).toBeUndefined();expect(r.drops.rootseal).toBeUndefined();
  expect(r.sp).toBe(r.level-r.entryLevel);
  expect(c.state.inventory.camp_clasp).toBe(1);expect(c.state.inventory.rootseal).toBe(1);
  const html=screen(c,true);
  expect(html).toContain('试折枝印');expect(html).toContain('首通奖励不重发');
  expect(html).not.toContain('折枝印已铭刻');expect(html).not.toContain('两种打法选其一');
 });
 it('首次未选就再次通关，二刷不造首通回执；回城璃灯仍可补选',()=>{
  const c=first('mage');expect(c.returnTown()).toBe(true);
  expect(c.reportQuest('q1','keeper')).toBe(true);
  expect(c.enterDungeon('rootcourt')).toBe(true);win(c);
  expect(c.state.result?.first).toBe(false);
  expect(c.rootImprintOptions()).toHaveLength(0);
  expect(screen(c,true)).not.toContain('两种打法选其一');
  expect(c.chooseRootImprint('pursuit')).toBe(false);
  expect(c.returnTown()).toBe(true);
  expect(c.rootImprintOptions()).toHaveLength(2);
  expect(c.chooseRootImprint('pursuit')).toBe(true);
 });
 it('真二刷结果可选接入，在实际存档上不伪造首通回执或掉落',()=>{
  const root=process.env.ASHEN_ROOT_ACTUAL_REPLAY;
  if(!root)return;
  const raw=readFileSync(root,'utf8');expect(createHash('sha256').update(raw).digest('hex')).toBe(liveReplayHash);
  const storage=memory();storage.setItem(SAVE_KEY,raw);
  const c=Campaign.load(storage)!,r=c.state.result!;
  expect(r.first).toBe(false);expect(c.rootImprint()).toBe('pursuit');
  expect(r.drops).toEqual({soot_token:4});expect(r.sp).toBe(r.level-r.entryLevel);
  const html=screen(c,true);expect(html).toContain('试追灯印');expect(html).not.toContain('追灯印已铭刻');
 });
});
