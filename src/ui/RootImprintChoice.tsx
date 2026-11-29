import {useState} from 'react';
import {runtime} from '../game/Runtime';
import {equippedImprintTip,rootImprintTactic} from './progressionGuide';

export function RootImprintChoice(){
 const [armed,setArmed]=useState<string|null>(null),c=runtime.campaign;
 if(!c)return null;
 const selected=equippedImprintTip(c.state),options=c.rootImprintOptions();
 if(selected)return <div className="imprint-choice settled"><strong>{selected.name}已铭刻</strong><p>{selected.description} 可在 B 行囊回看。</p></div>;
 if(!options.length)return null;
 const pending=options.find(v=>v.id===armed);
 return <section aria-label="根誓刻印" className="imprint-choice">
  <div><strong>首通刻印</strong><span>两种打法选其一，铭刻后不可更改。以后可在 B 行囊回看。</span></div>
  <div className="imprint-options">{options.map(o=><button key={o.id} aria-pressed={armed===o.id} onClick={()=>setArmed(o.id)}>
   <b>{o.name}</b><small>{rootImprintTactic(o.id,c.state.classId)}</small>
  </button>)}</div>
  {pending&&<button className="primary small" onClick={()=>runtime.act(()=>c.chooseRootImprint(pending.id),'已铭刻：'+pending.name)}>确认铭刻 {pending.name}</button>}
 </section>;
}
