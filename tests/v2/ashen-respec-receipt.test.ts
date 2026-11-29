// Invoke the real skillbook JSX handlers, not browser input. The hook harness only
// keeps local component state across renders; all save writes are real Campaign writes.
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import type {ReactElement} from 'react';
import {Skills} from '../../src/ui/Skills';
import {Campaign} from '../../src/domain/Campaign';
import {initialBook} from '../../src/domain/progression';
import {content} from '../../src/data/content';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';

const hooks=vi.hoisted(()=>({owner:'',i:0,state:new Map<string,unknown>()}));
vi.mock('react',async read=>({...await read<typeof import('react')>(),
 useEffect:()=>{},useRef:<T>(current:T)=>({current}),
 useState:<T>(start:T|(()=>T))=>{
  const key=hooks.owner+':'+hooks.i++;if(!hooks.state.has(key))hooks.state.set(key,typeof start==='function'?(start as ()=>T)():start);
  return [hooks.state.get(key) as T,(v:T)=>{hooks.state.set(key,v);}];
 }
}));
type P=Record<string,unknown>&{children?:unknown;onClick?:()=>void};
function visit(x:unknown,out:{buttons:Map<string,P>;text:string[]}){
 if(Array.isArray(x)){for(const a of x)visit(a,out);return;}
 if(typeof x==='number'||typeof x==='string'){out.text.push(String(x));return;}
 if(!x||typeof x!=='object'||!('type' in x))return;
 const {type,props} = x as ReactElement<P>;
 if(typeof type==='function'){
  if(type.name==='BookResetFooter'){hooks.owner=type.name;hooks.i=0;visit((type as (props:P)=>unknown)(props),out);}
  return;
 }
 if(type==='button'&&typeof props.children==='string')out.buttons.set(props.children,props);
 visit(props.children,out);
}
function screen(){
 hooks.owner='Skills';hooks.i=0;const out={buttons:new Map<string,P>(),text:[] as string[]};visit(Skills(),out);return out;
}
const cases=[
 {id:'swordsman',file:'sword',sha:'b117679cfc921a95d14c76b5f59e26e5dddede283111b47bbc52cc45dbc53f95',one:'ember_lance',two:'swallow_blades',imprint:'pursuit'},
 {id:'mage',file:'mage',sha:'d5473ace330851ae019f614c38e395e8a6c536cffd914a27d3d31785493919c2',one:'storm_lance',two:'kiln_fan',imprint:'counter'}
] as const;
function game(p:(typeof cases)[number]){
 let disk=readFileSync(new URL('./fixtures/equip-growth-'+p.file+'-greyharbor.raw.json',import.meta.url),'utf8');
 expect(createHash('sha256').update(disk).digest('hex')).toBe(p.sha);
 const store={getItem:(k:string)=>k===SAVE_KEY?disk:null,setItem:(k:string,v:string)=>{if(k===SAVE_KEY)disk=v;}};
 const c=Campaign.load(store)!;expect(c.missionStatus('q1')).toBe('complete');
 expect(c.travelTown('sanctuary')).toBe(true);const keeper=c.currentTown().peoplePositions.keeper;
 c.setTownPosition(keeper.x,keeper.y,true);expect(c.chooseRootImprint(p.imprint)).toBe(true);
 const first=c.currentBook().equipped[0]!;
 expect(c.saveBuild(0)).toBe(true);expect(c.learn(p.one)).toBe(true);expect(c.learn(p.one)).toBe(true);
 expect(c.saveBuild(1)).toBe(true);expect(c.learn(p.two)).toBe(true);expect(c.equipSkill(first,5)).toBe(true);
 expect(c.saveBuild(2)).toBe(true);expect(c.currentBook().points).toBe(5);
 expect(new Set(c.currentBook().builds.map(x=>JSON.stringify(x))).size).toBe(3);
 runtime.campaign=c;runtime.training=false;
 return {c,store,disk:()=>disk};
}
beforeEach(()=>{hooks.state.clear();runtime.campaign=null;runtime.training=false;});
describe('首通回城：重修要先核对，不悄悄冲掉玩家三套实配',()=>{
 it.each(cases)('$id：第一次只预览，放弃后可冷读、套用原本三套',p=>{
  const {c,disk,store}=game(p),exact=disk(),before=structuredClone(c.currentBook());
  screen().buttons.get('重修传承')!.onClick!();
  expect(disk()).toBe(exact);expect(c.currentBook()).toEqual(before);
  const preview=screen(),copy=preview.text.join('');expect(copy).toContain('退还 3 悟点');expect(copy).toContain('配装 1、2、3 将清空');
  expect(copy).toContain(content.classes[p.id].name);
  preview.buttons.get('保留配装')!.onClick!();expect(disk()).toBe(exact);expect(screen().buttons.has('确认重修')).toBe(false);
  const cold=Campaign.load(store)!;for(const n of [0,1,2]){expect(cold.loadBuild(n)).toBe(true);expect(cold.getLoadout().equipped).toEqual(before.builds[n]);}
  expect(cold.currentBook().skills[p.one]).toBe(2);expect(cold.rootImprint()).toBe(p.imprint);
 });
 it.each(cases)('$id：确认才执行旧退款，另一职业、已得印和战利品不变，空构筑不能刷退款',p=>{
  const {c,store}=game(p),s=c.state,other=p.id==='mage'?'swordsman':'mage';
  const initial=initialBook(p.id),rewards=JSON.stringify([s.runes,s.inventory,s.books[other],s.claims,s.clears]);
  screen().buttons.get('重修传承')!.onClick!();screen().buttons.get('确认重修')!.onClick!();
  const q=Campaign.load(store)!;expect(q.currentBook()).toEqual({...initial,points:8});
  expect(q.rootImprint()).toBe(p.imprint);expect(JSON.stringify([q.state.runes,q.state.inventory,q.state.books[other],q.state.claims,q.state.clears])).toBe(rewards);
  runtime.campaign=q;screen().buttons.get('重修传承')!.onClick!();expect(screen().text.join('')).toContain('退还 0 悟点');
  screen().buttons.get('确认重修')!.onClick!();expect(q.currentBook().points).toBe(8);
 });
 it.each(cases)('$id：出征或演武不允许初点或迟到的确认改正式档',p=>{
  const {c,disk}=game(p);screen().buttons.get('重修传承')!.onClick!();const past=screen().buttons.get('确认重修')!;
  expect(c.enterDungeon('rootcourt')).toBe(true);const exact=disk();past.onClick!();expect(disk()).toBe(exact);
  expect(screen().buttons.get('重修传承')?.disabled).toBe(true);expect(screen().buttons.has('确认重修')).toBe(false);
  runtime.training=true;expect(screen().buttons.get('重修传承')?.disabled).toBe(true);expect(disk()).toBe(exact);
 });
});
