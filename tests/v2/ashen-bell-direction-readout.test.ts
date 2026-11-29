import {describe,expect,it} from 'vitest';
import {bossReadout,bellDirectionReadout} from '../../src/ui/bossReadout';
import type {ZoneViewState} from '../../src/shared/types';

const boss={definitionId:'bellsaint',uid:'chief/chief',phase:2,stagger:0,statuses:{opening:0,breakGuard:0},dead:false};
const ring=(id:number,kind:string,delay:number,radius=305,eligible=true):ZoneViewState=>({
 id,owner:boss.uid,team:'enemy',kind,element:'arcane',x:900,y:445,radius,depth:89,width:radius*2,dir:1,
 life:delay+.28,duration:delay+.28,delay,progress:0,active:delay<=0,color:'#e68080',
 bellRead:{x:900,y:445,radius:122.18,depth:63.96,eligible}
});
describe('钟圣读数同场景都只教本拍，不靠颜色猜反击资格',()=>{
 it('外、内、尾顺序来自最近未鸣的真实钟，不从Boss相位预判',()=>{
  const outer=ring(1,'ritual-ring',.34),inner=ring(2,'ritual-circle',1.57,149),tail=ring(3,'ritual-ring',2.9,275);
  expect(bellDirectionReadout(boss,[tail,inner,outer])).toBe('外钟 · 贴近钟心争破绽');
  expect(bellDirectionReadout(boss,[{...outer,active:true,bellSounded:true,delay:0},{...inner,delay:.88},tail])).toBe('内钟 · 离开钟心');
  expect(bellDirectionReadout(boss,[{...tail,delay:.61}])).toBe('尾钟 · 贴近钟心争破绽');
  expect(bellDirectionReadout(boss,[ring(4,'ritual-ring',.61,275,false)])).toBe('尾钟 · 避开钟环');
  expect(bellDirectionReadout(boss,[{...outer,delay:1.251},inner,tail])).toBeNull();
 });
 it('已经开窗、破势、别的来源、已鸣余波与未到的拍不抢走原Boss状态',()=>{
  const next=ring(1,'ritual-ring',.43);
  const open={...boss,statuses:{...boss.statuses,opening:.034}};
  const broken={...boss,stagger:.68,statuses:{...boss.statuses,breakGuard:.8}};
  expect(bellDirectionReadout(open,[next])).toBeNull();
  expect(bossReadout(open)).toContain('露出破绽');
  expect(bellDirectionReadout(broken,[next])).toBeNull();
  expect(bossReadout(broken)).toContain('架势崩解');
  expect(bellDirectionReadout(boss,[{...next,bellSounded:true,active:true,delay:0}])).toBeNull();
  expect(bellDirectionReadout(boss,[ring(3,'ritual-ring',0)])).toBeNull();
  expect(bellDirectionReadout(boss,[{...next,bellRead:undefined}])).toBeNull();
  expect(bellDirectionReadout(boss,[{...next,owner:'outer-foe'}])).toBeNull();
  expect(bellDirectionReadout({...boss,definitionId:'rootwarden'},[next])).toBeNull();
 });
});
