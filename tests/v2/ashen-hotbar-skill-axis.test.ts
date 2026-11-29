import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {freshState,currentLoadout} from '../../src/domain/progression';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {runtime,type UiState} from '../../src/game/Runtime';
import type {ClassId} from '../../src/shared/types';
import {CombatHotbar} from '../../src/ui/CombatHotbar';

function game(klass:ClassId){
 const c=freshState(klass),active=c.books[c.classId].equipped;
 const moved=klass==='swordsman'?'sky_break':'spark_chain',other=klass==='swordsman'?'reed_wave':'cinder_bolt';
 const slot=active.indexOf(moved),swap=active[5];active[slot]=swap;active[5]=moved;
 const s=new CombatSystem({player:currentLoadout(c),width:1280,difficulty:'standard',enemies:[]});
 s.player.cooldowns[moved]=1.2;
 const view:UiState={...runtime.getSnapshot(),scene:'Dungeon',screen:'play',focused:true,campaign:c,combat:s.snapshot};
 function render(touch:boolean,props:Partial<UiState>={}){
  return renderToStaticMarkup(createElement(CombatHotbar,{view:{...view,...props},touch}));
 }
 return {s,active,view,moved,other,render};
}
const buttons=(html:string)=>html.match(/<button/g)?.length;
it.each([['swordsman','挑月式','↕','地面','一线潮'],['mage','叩星电','↔','朝弓手','灯芯火']] as const)
 ('%s 手机同一行可见两招，重装到 V 的轴徽及消耗文字对两种布局都正确',(klass,name,axis,condition,legacy)=>{
 const {s,render,active}=game(klass);
 try{
  const coarse=render(true),fine=render(false),paused=render(true,{panels:[{id:1,kind:'pause'}]}),town=render(true,{scene:'Town'});
  for(const markup of [coarse,fine]){
   expect(buttons(markup)).toBe(7);
   const actual=markup.match(/aria-label="V [^"]+"[^>]*>(.*?)<\/button>/)?.[1];
   expect(actual).toBeDefined();expect(actual).toContain('>'+axis+'</span>');
   expect(markup).toContain('aria-label="V '+name+'"');
   expect(markup).toContain('aria-description="冷却 1.2 秒；');
  }
  const banner=coarse.match(/class="hotbar-lane-note" aria-hidden="true">([^<]+)<\/span>/g);
  expect(banner).toHaveLength(1);
  expect(banner?.[0]).toContain(name+'（'+condition+'）');
  expect(banner?.[0]).toContain(legacy);
  expect(banner?.[0].split('\n')).toHaveLength(1);
  expect(fine).toContain('再按 V：');
  expect(fine).not.toContain('hotbar-lane-note');
  expect(town).not.toContain('hotbar-lane-note');
  expect(paused).not.toContain('hotbar-lane-note');
  active[5]=null;const single=render(true);
  expect(single).toContain('只按住 ↑ 或 ↓，再点「'+legacy+'」');
  expect(single).not.toContain(name+'（'+condition+'）');
 }finally{s.dispose();}
});

it('燕归匣使用自己实际装配的键；正上方向独立分组，不会误教向下',()=>{
 const {s,active,render}=game('swordsman');
 try{
  active[4]='swallow_blades';
  let fine=render(false),coarse=render(true);
  expect(fine).toContain('aria-label="C 燕归匣"');
  expect(fine).toContain('只按住 W（也可用 ↑），再按 C：去程不伤，回程能切盾背');
  const summaries=coarse.match(/class="hotbar-lane-note" aria-hidden="true">[^<]+<\/span>/g);
  expect(summaries).toHaveLength(1);
  expect(summaries?.[0]).toContain('↑ 燕归匣');
  expect(summaries?.[0]).not.toMatch(/↕ [^·]*燕归匣/);
  active[4]=null;active[0]='swallow_blades';
  fine=render(false);expect(fine).toContain('只按住 W（也可用 ↑），再按 Q：去程不伤，回程能切盾背');
 }finally{s.dispose();}
});

it('驻月短刺只教地面和下键；换槽后仍与燕归上键分开',()=>{
 const {s,active,render}=game('swordsman');
 try{
  active[4]='swallow_blades';active[5]='moon_thrust';
  const fine=render(false),coarse=render(true);
  expect(fine).toContain('在地面只按住 S（也可用 ↓），再按 V：短进');
  expect(coarse).toMatch(/↑ 燕归匣 · ↓ 踏星穿月（地面）/);
  const banner=coarse.match(/class="hotbar-lane-note" aria-hidden="true">([^<]+)<\/span>/)?.[1];
  expect(banner?.split(' · ').find(x=>x.startsWith('↑ '))).toBe('↑ 燕归匣');
 }finally{s.dispose();}
});
