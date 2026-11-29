import {useEffect,useRef,useState} from 'react';
import type {Campaign} from '../domain/Campaign';
import {content} from '../data/content';
import {runtime} from '../game/Runtime';

type Controls={campaign:Campaign;training:boolean;retryRunId?:string;armed:boolean;setArmed:(value:boolean)=>void;
 ordinaryRef?:React.Ref<HTMLButtonElement>;keepRef?:React.Ref<HTMLButtonElement>};

// Only this final, explicitly named action may write the book. The original
// right-hand position becomes Keep, so an impatient double click stays harmless.
function bookResetControls({campaign:c,training,retryRunId,armed,setArmed,ordinaryRef,keepRef}:Controls){
 const retryPanelId=retryRunId===undefined?undefined:runtime.getSnapshot().panels.at(-1)?.id;
 const allowed=()=>{
  if(training||runtime.training||runtime.campaign!==c||!c.canResetBook(retryRunId))return false;
  if(retryRunId===undefined)return true;
  const view=runtime.getSnapshot(),panel=view.panels.at(-1);
  return !runtime.transitioning&&view.scene==='Results'&&view.screen==='results'&&
   panel?.kind==='skills'&&panel.subject==='retry-prep'&&panel.id===retryPanelId;
 };
 if(!armed||!allowed())return <footer className="book-footer">
  <span>被动传承常驻；四个普通槽和觉醒槽随时更换。已装备技能移入另一槽时会交换位置。</span>
  <button type="button" key="review" data-book-reset="review" ref={ordinaryRef} disabled={!allowed()} onClick={()=>{if(allowed())setArmed(true);}}>重修传承</button>
 </footer>;
 const slots=c.currentBook().builds.flatMap((v,i)=>v?[i+1]:[]),refund=c.bookResetRefund(),revision=c.state.revision;
 return <footer className="book-footer" aria-label="核对重修传承" style={{gap:12,flexWrap:'wrap'}}>
  <p role="status" style={{margin:0,flex:'1 1 280px',lineHeight:1.5}}>
   重修{content.classes[c.state.classId].name}：退还 {refund} 悟点，六键恢复初始。{slots.length?'配装 '+slots.join('、')+' 将清空。':'没有已存配装会丢失。'}另一职业和首通刻印不变。
   {retryRunId!==undefined?'这趟收获照留，重修不会自动重试。':null}
  </p>
  <div style={{display:'flex',gap:8,marginLeft:'auto'}}>
   <button type="button" data-book-reset="confirm" onClick={()=>{
    if(allowed()&&c.state.revision===revision)
     runtime.act(()=>c.resetBook(retryRunId),'已重修，退还 '+refund+' 悟点');
    setArmed(false);
   }}>确认重修</button>
   <button type="button" data-book-reset="keep" ref={keepRef} onClick={()=>setArmed(false)}>保留配装</button>
  </div>
 </footer>;
}
export function BookResetFooter({campaign,training,retryRunId}:{campaign:Campaign;training:boolean;retryRunId?:string}){
 const [armed,setArmed]=useState(false),ordinaryRef=useRef<HTMLButtonElement>(null),keepRef=useRef<HTMLButtonElement>(null),wasArmed=useRef(false);
 useEffect(()=>{if(armed)keepRef.current?.focus();else if(wasArmed.current)ordinaryRef.current?.focus();wasArmed.current=armed;},[armed]);
 return bookResetControls({campaign,training,retryRunId,armed,setArmed,ordinaryRef,keepRef});
}
