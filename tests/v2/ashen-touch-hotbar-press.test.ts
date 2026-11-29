// Test the actual rendered handler wiring, including synchronous press and
// legacy click paths, without depending on a synthetic browser event package.
import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {ReactElement} from 'react';
import type {UiState} from '../../src/game/Runtime';

vi.mock('react',async imported=>({...await imported<typeof import('react')>(),useRef:<T>(initial:T)=>({current:initial})}));
const calls=vi.hoisted(()=>({cast:vi.fn(),heal:vi.fn(),openPanel:vi.fn()}));
vi.mock('../../src/game/Runtime',()=>({runtime:calls}));
import {CombatHotbar} from '../../src/ui/CombatHotbar';

type Handlers={onPointerDown?:(e:unknown)=>void;onClick:(e?:unknown)=>void};
type SlotElement=ReactElement<unknown,(p:unknown)=>ReactElement<Handlers>>;
function bar(scene='Dungeon',touch=true){
 const view={scene,campaign:{classId:'swordsman',books:{swordsman:{equipped:['cinder_slash','sky_break',null,null,null,null]}}},combat:{player:{cooldowns:{},flasks:2}}} as unknown as UiState;
 const root=CombatHotbar({view,touch})!;
 const [flask,,slots]=root.props.children as [ReactElement<Handlers>,unknown,SlotElement[]];
 const [q,e,empty]=slots.map(slot=>slot.type(slot.props).props);
 return {q,e,empty,flask:flask.props};
}
const pointer=(pointerType:string,button=0,isPrimary=true)=>({pointerType,button,isPrimary,preventDefault:vi.fn()});
const click=(pointerType:string|undefined,detail=1,firesTouchEvents?:boolean)=>({detail,nativeEvent:{pointerType,sourceCapabilities:firesTouchEvents===undefined?undefined:{firesTouchEvents}}});
beforeEach(()=>{calls.cast.mockClear();calls.heal.mockClear();calls.openPanel.mockClear();});

describe('native combat hotbar input semantics',()=>{
 it('queues one edge at physical second-finger press, not at modern or older touch click',()=>{
  const {e}=bar(),touch=pointer('touch',0,false);
  e.onPointerDown!(touch);
  expect(touch.preventDefault).toHaveBeenCalledTimes(1);
  expect(calls.cast.mock.calls).toEqual([[1]]);
  e.onClick(click('touch'));
  e.onClick(click('mouse',1,true)); // compatibility click with sourceCapabilities
  e.onClick(click(undefined)); // legacy MouseEvent, same slot last pointer-down
  expect(calls.cast.mock.calls).toEqual([[1]]);
 });
 it('keeps mouse/pen release and keyboard-AT click, even after a cancelled touch',()=>{
  const {e}=bar();
  e.onPointerDown!(pointer('touch'));
  expect(calls.cast).toHaveBeenCalledTimes(1);
  e.onClick(click(undefined,0)); // keyboard click without pointer type
  e.onClick(click('',0)); // modern keyboard click
  const mouse=pointer('mouse');
  e.onPointerDown!(mouse);
  expect(mouse.preventDefault).not.toHaveBeenCalled();
  expect(calls.cast).toHaveBeenCalledTimes(3);
  e.onClick(click('mouse'));
  const pen=pointer('pen');e.onPointerDown!(pen);e.onClick(click('pen'));
  expect(calls.cast.mock.calls).toEqual([[1],[1],[1],[1],[1]]);
 });
 it('does not install press activation for empty slots, potions, town or desktop hotbars',()=>{
  const live=bar(),town=bar('Town'),desktop=bar('Dungeon',false);
  expect([live.empty.onPointerDown,live.flask.onPointerDown,town.e.onPointerDown,desktop.e.onPointerDown]).toEqual([undefined,undefined,undefined,undefined]);
  live.empty.onClick(click('touch'));expect(calls.openPanel.mock.calls).toEqual([['skills']]);
  live.flask.onClick();expect(calls.heal).toHaveBeenCalledTimes(1);
  town.e.onClick(click('touch'));desktop.e.onClick(click('mouse'));
  expect(calls.cast.mock.calls).toEqual([[1],[1]]);
 });
 it('ignores non-contact touch buttons and does not share legacy state across slots',()=>{
  const {q,e}=bar('Training');q.onPointerDown!(pointer('touch',2,false));
  expect(calls.cast).not.toHaveBeenCalled();
  q.onPointerDown!(pointer('touch',0,false));
  e.onPointerDown!(pointer('mouse'));
  q.onClick(click(undefined));e.onClick(click(undefined));
  expect(calls.cast.mock.calls).toEqual([[0],[1]]);
 });
});
