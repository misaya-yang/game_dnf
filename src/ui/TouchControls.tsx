import {useEffect,useRef,type PointerEvent} from 'react';
import {runtime,type UiState} from '../game/Runtime';
import {CombatHotbar} from './CombatHotbar';
function Key({code,label,className=''}:{code:string;label:string;className?:string}){
 const contacts=useRef(new Set<number>());
 useEffect(()=>{
   const active=contacts.current;
   return ()=>{if(active.size)runtime.input?.cancelPointerKey(code);active.clear();};
 },[code]);
 const done=(id:number,cancelled=false)=>{
  if(!contacts.current.delete(id)||contacts.current.size)return;
  if(cancelled)runtime.input?.cancelPointerKey(code);else runtime.input?.setKey(code,false);
 };
 const down=(e:PointerEvent<HTMLButtonElement>)=>{
   e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
   const first=!contacts.current.size;
   contacts.current.add(e.pointerId);
   if(first)runtime.input?.setKey(code,true);
 };
 const up=(e:PointerEvent<HTMLButtonElement>)=>{e.preventDefault();done(e.pointerId);};
 return <button type="button" className={className} aria-label={label} onPointerDown={down} onPointerUp={up}
   onPointerCancel={e=>{e.preventDefault();done(e.pointerId,true);}} onLostPointerCapture={e=>done(e.pointerId,true)}>{label}</button>;
}
function TouchForks({view}:{view:UiState}){
 const c=runtime.campaign,room=c?.currentRoom(),d=c?.currentDungeon();
 // Canvas door names can sit behind the right touch cluster. Duplicate only a
 // usable pair after combat, at native reading size, with no extra click target.
 if(!c||!d||!room||room.exits.length!==2||!['rootcourt','belltower'].includes(d.id)
    ||view.combat?.enemies.some(e=>!e.dead)||!room.exits.every(id=>c.doorOpen(id)))return null;
 return <aside className="touch-forks" aria-label="已开启的岔路">{room.exits.map((id,i)=>{
   const next=d.rooms.find(r=>r.key===id);if(!next)return null;
   return <span key={id}><b>{i===0?'上路':'下路'}</b>{next.optional?'支路 · ':''}{next.name}</span>;
 })}</aside>;
}
export function TouchControls({view}:{view:UiState}){return <div className="touch-controls"><p className="touch-portrait-hint">横屏视野更宽，招式更容易看清。</p><div className="touch-pad"><Key code="TouchUp" label="↑" className="up"/><Key code="TouchLeft" label="←"/><Key code="TouchDown" label="↓"/><Key code="TouchRight" label="→"/></div><div className="touch-actions"><Key code="TouchInteract" label="交互"/><Key code="TouchJump" label={view.groundLesson==='chase'?'跳追':'跳跃'} className={view.groundLesson==='chase'?'touch-chase-ready':undefined}/><Key code="TouchDodge" label="闪避"/><Key code="TouchParry" label="招架"/><Key code="TouchLight" label="轻击" className="touch-main"/><Key code="TouchHeavy" label="重击"/></div><TouchForks view={view}/><CombatHotbar view={view} touch/></div>;}
