import {describe,expect,it} from 'vitest';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';

describe('战斗 HUD 武器名来自当前职业装备，不在每次刷新重新计算整套战斗属性',()=>{
 it.each(['swordsman','mage'] as const)('%s 所有合法武器名与实际战斗载荷一致（城镇和演武）',id=>{
  const s=freshState(id);
  const matches=Object.values(content.items).filter(item=>item.kind==='weapon'&&item.classId===id);
  expect(matches.length).toBeGreaterThan(1);
  for(const w of matches){
   s.books[id].weapon=w.id;
   expect(content.items[s.books[id].weapon].name).toBe(currentLoadout(s).weaponName);
   expect(content.items[s.books[id].weapon].name).toBe(currentLoadout(s,true).weaponName);
  }
 });
});
