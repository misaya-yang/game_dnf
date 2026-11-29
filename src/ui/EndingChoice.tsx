import {content} from '../data/content';

const tradeoffs:Readonly<Record<string,string>>={
 rekindle:'保住西桥的灯，让大家先过这个冬天。往后由你承担守火和交班。',
 break:'放下环火的支撑，眼前有一段路要摸黑走。以后的灯由众人自己点。',
};

// Nothing in the comparison writes to the save. Only the separate confirm
// belongs to the game's permanent ending transaction.
export function EndingChoice({preview,onPreview,onConfirm}:{
 preview:string|null;onPreview:(id:string|null)=>void;onConfirm:(id:string)=>void;
}){
 const pending=preview?content.endings[preview]:undefined;
 return <>
  <p>走过六处执念，你终于能把环放下。璃灯没有替你回答。</p>
  <p className="muted">可先查看两种取舍。确认后会记入这份旅程，之后能回看，不能重选；已得奖励不变。</p>
  <div className="ending-choices" aria-label="查看两种结局的取舍">
   {Object.values(content.endings).map(e=><button key={e.id} type="button" data-ending-preview={e.id}
    aria-pressed={preview===e.id} className={preview===e.id?'selected':undefined} onClick={()=>onPreview(e.id)}>
    <span>{e.choice}</span><small>{e.subtitle}</small>
   </button>)}
  </div>
  {pending&&<section data-ending-draft={pending.id} aria-label="当前只在预览">
   <p aria-live="polite"><strong>{pending.title}</strong><br/>{tradeoffs[pending.id]??pending.subtitle}</p>
   <button type="button" data-ending-cancel onClick={()=>onPreview(null)}>返回比较</button>{' '}
   <button type="button" className="primary" data-ending-confirm={pending.id} onClick={()=>onConfirm(pending.id)}>
    确认{pending.id==='rekindle'?'续火':'断环'}
   </button>
  </section>}
 </>;
}
