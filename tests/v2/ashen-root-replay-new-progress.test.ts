import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import {Results} from '../../src/ui/Results';

const fixtures={
 'old-rescue-routine':'13b1ca491a3c8c5b6edd0bd696b5511712e28f119e83975370eed8ab174d38c1',
 'old-missing-routine':'3476c8891449ebb7131dc3e2b7b102525de075c48f7bf98035930d4b0064fa2c',
 'new-escort':'73ce6a2c006321a678a0a709b4baa5b33b2b423ac33bcdf99685dd3f2816fd0f',
 'pending-first-report':'623f0ebf4dc28fe28013f05f178ecc7c01139486e3d0d99437195a993b6c416b',
 'first-genuine':'1815e38f6bd01a144b97e89f008cf10a6fd6be820f38699f1750f7131eb7b8f8',
} as const;
function cold(kind:keyof typeof fixtures){
 // Exact raw receipts captured from real Q1 sources and ordinary keyboard combat through the second boss kill.
 const file=new URL('./fixtures/root-receipt-'+kind+'.raw.json',import.meta.url),raw=readFileSync(file,'utf8');
 expect(createHash('sha256').update(raw).digest('hex')).toBe(fixtures[kind]);
 let save=raw;
 const c=Campaign.load({getItem:k=>k===SAVE_KEY?save:null,setItem:(k,v)=>{if(k===SAVE_KEY)save=v;}})!;
 expect(c.state.route).toBe('results');expect(c.state.result?.reason).toBe('victory');
 const previous=runtime.campaign;
 try{
  runtime.campaign=c;
  const html=renderToStaticMarkup(createElement(Results,{view:{...runtime.getSnapshot(),campaign:c.state}}));
  expect(save).toBe(raw);
  return {c,html,intro:html.slice(html.indexOf('result-intro'),html.indexOf('result-detail')),footer:html.slice(html.indexOf('<footer'))};
 }finally{runtime.campaign=previous;}
}
describe('缠根庭院回访结算只述新进展，不重播已交委托',()=>{
 it('首通已救，再下树洞仅清伏兵：保持真成长/5铜扣，不宣告第二次救人或开船',()=>{
  const {c,html,intro,footer}=cold('old-rescue-routine');
  expect(c.seventhLampHome()).toBe(true);expect(c.seventhLampRescuedInRun()).toBe(false);
  expect(c.state.result).toMatchObject({first:false,entryLevel:4,level:6,sp:2,drops:{soot_token:5}});
  expect(intro).toContain('余响已清');
  expect(intro).not.toMatch(/带回一则消息|第七盏窗灯重新亮起|船也能离岸/);
  expect(html).toContain('4 <i>→</i> 6');expect(html).toContain('获得 2 悟点');
  expect(html).toContain('余烬铜扣');expect(html).toContain('×5');
  expect(footer).toContain('委托已交付');
 });
 it('首趟没救，这次仍走上门：保留去下门找人的提示，不再宣布灰港通船',()=>{
  const {c,intro,footer}=cold('old-missing-routine');
  expect(c.seventhLampHome()).toBe(false);expect(c.state.result?.visited).toBe(3);
  expect(intro).toContain('余响已清');expect(intro).toContain('炭窑下门');
  expect(intro).not.toContain('灰港的船已经通行');
  expect(footer).toContain('委托已交付');
 });
 it.each(['new-escort','pending-first-report'] as const)('%s 有实际新救援，明确说本次点灯；该交付的仍要交',kind=>{
  const {c,intro,footer}=cold(kind);const pending=kind==='pending-first-report';
  expect(c.seventhLampHome()).toBe(true);expect(c.seventhLampRescuedInRun()).toBe(true);
  expect(c.state.result).toMatchObject({first:false,visited:4,drops:{soot_token:4}});
  expect(intro).toContain('第七盏窗灯亮了');expect(intro).toContain('小禾');
  expect(intro).not.toContain('灰港的船也能离岸');
  expect(c.missionStatus('q1')).toBe(pending?'ready':'complete');
  expect(footer).toContain(pending?'向璃灯交付根誓印':'委托已交付');
  if(pending){
   expect(c.state.claims['quest:q1']).toBeUndefined();
   expect(c.returnTown()).toBe(true);
   const keeper=content.towns.sanctuary.peoplePositions.keeper;c.setTownPosition(keeper.x,keeper.y);
   expect(c.reportQuest('q1','keeper')).toBe(true);expect(c.state.claims['quest:q1']).toBe(true);
  }
 });
 it('真首次结算保留首通叙事、根誓刻印选择和首次交付路线',()=>{
  const {c,html,intro,footer}=cold('first-genuine');
  expect(c.state.result?.first).toBe(true);
  expect(intro).toContain('带回一则消息');expect(intro).toContain('灯还亮着');
  expect(html).toContain('首通刻印');
  expect(footer).toContain('向璃灯交付根誓印');
 });
});
