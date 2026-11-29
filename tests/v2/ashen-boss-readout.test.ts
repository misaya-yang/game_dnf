import {describe,expect,it} from 'vitest';
import {bossReadout} from '../../src/ui/bossReadout';

describe('首领条清楚区分誓相停拍、真实破绽与实际破架',()=>{
 it('0.68s 换相停拍没有破架效果，不冒报破架',()=>{
  expect(bossReadout({phase:2,stagger:.68,statuses:{}},'三钟落誓')).toBe('三钟落誓');
  expect(bossReadout({phase:2,stagger:.68,statuses:{breakGuard:.2,opening:1}},'三钟落誓')).toBe('露出破绽 · 现在反击');
 });
 it('真实破势的末段仍可反击，离开硬直不因破势防抖而误报',()=>{
  expect(bossReadout({phase:1,stagger:.12,statuses:{breakGuard:.32}})).toContain('架势崩解');
  expect(bossReadout({phase:1,stagger:0,statuses:{breakGuard:.2}})).toBe('第一誓相');
 });
});
