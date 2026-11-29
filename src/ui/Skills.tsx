import {acceptsSkill} from '../domain/skillSlots';
import {useEffect,useRef,useState} from 'react';
import {content} from '../data/content';
import {runtime} from '../game/Runtime';
import {Icon,Notice} from './components';
import {BookResetFooter} from './BookResetFooter';
import {boundSkillKey,liveSkillCooldown,mageRelayBindings,SKILL_KEYS} from './progressionGuide';

export function Skills({retryPrep=false}:{retryPrep?:boolean}={}){
 const c=runtime.campaign!,s=c.state,b=c.currentBook(),mage=s.classId==='mage';
 const all=Object.values(content.skills).filter(v=>v.classId===s.classId);
 const [filter,setFilter]=useState('全部'),[selected,setSelected]=useState(()=>{
  const panel=runtime.getSnapshot().panels.at(-1),asked=panel?.kind==='skills'&&panel.subject?content.skills[panel.subject]:null;
  return asked?.classId===s.classId?asked.id:all.find(v=>!b.skills[v.id]&&c.canLearn(v.id))?.id||all[0].id;
 });
 const [slotIntent,setSlotIntent]=useState<number|null>(null),confirmSlot=useRef<HTMLButtonElement>(null);
 const slotButtons=useRef<Array<HTMLButtonElement|null>>([]),returnFocus=useRef<number|null>(null);
 const skill=content.skills[selected]?.classId===s.classId?content.skills[selected]:all[0];
 const rank=b.skills[skill.id]||0,bound=boundSkillKey(b,skill.id),cooldown=liveSkillCooldown(skill,rank,c.getLoadout(runtime.training).passives);
 const list=all.filter(v=>filter==='全部'||filter==='已习得'&&b.skills[v.id]||filter==='可领悟'&&c.canLearn(v.id)||filter==='被动'&&v.kind==='passive'||v.branch===filter);
 const filters=['全部',...content.classes[s.classId].branches,'被动','已习得','可领悟'];
 const relay=mage?mageRelayBindings(b):null;
 const intendedKey=slotIntent===null?null:SKILL_KEYS[slotIntent];
 const newActive=rank===0&&skill.kind==='active',learnSlot=newActive?slotIntent:null;
 const firstEmpty=b.equipped.findIndex((id,i)=>id===null&&acceptsSkill(i,skill.id));
 const target=newActive?learnSlot??(firstEmpty>=0?firstEmpty:null):null;
 const targetKey=target===null?null:SKILL_KEYS[target],targetTaken=learnSlot!==null&&b.equipped[learnSlot]!==null;
 const eligible=!runtime.training&&c.canLearn(skill.id),canConfirm=eligible&&!targetTaken&&(learnSlot===null||acceptsSkill(learnSlot,skill.id));
 const formal=runtime.practiceFormalSkill(skill.id);
 const formalNote=formal&&(formal.rank>0?'正式档已习得 · '+(skill.kind==='passive'?'被动生效':formal.slot>=0?SKILL_KEYS[formal.slot]+' 槽':'尚未装槽')
  :formal.learnable?'正式档可领悟 · '+skill.cost+' 悟点':'正式档尚缺：'+(formal.missing.join('、')||'当前不可领悟'));
 useEffect(()=>{
  // After spending a point the same button becomes a rank-up. Return focus
  // to the newly equipped slot, so the next Enter cannot buy another rank.
  if(returnFocus.current!==null){slotButtons.current[returnFocus.current]?.focus();returnFocus.current=null;}
  else if(slotIntent!==null)confirmSlot.current?.focus();
 },[slotIntent,skill.id,rank]);
 function openSlot(i:number,id:string|null){
  if(id){setSelected(id);setSlotIntent(null);return;}
  // An explicit open slot complements, rather than replaces, a chosen new art.
  // As before, only the lower confirmation is allowed to change the book.
  const suitable=acceptsSkill(i,skill.id)&&(rank>0||eligible)?skill
   :list.find(v=>acceptsSkill(i,v.id)&&b.skills[v.id]>0&&!boundSkillKey(b,v.id))
    ||list.find(v=>acceptsSkill(i,v.id)&&b.skills[v.id]>0);
  if(suitable)setSelected(suitable.id);
  if(i===slotIntent)confirmSlot.current?.focus();else setSlotIntent(i);
 }
 function assign(slot:number,key:string){
  if(runtime.act(()=>c.equipSkill(skill.id,slot),'已装入 '+key+' 槽'))setSlotIntent(null);
 }
 function learn(){
  if(c!==runtime.campaign||runtime.training)return;
  const receipt=(rank?'精进':'习得')+'「'+skill.name+'」'+(targetKey?' · 已装入 '+targetKey:newActive?' · 尚未装槽':'');
  // Confirm the exact destination shown, including the ordinary first vacancy.
  if(runtime.act(()=>c.learn(skill.id,target??undefined),receipt)&&target!==null){
   returnFocus.current=target;setSlotIntent(null);
  }
 }
 return <div className="skillbook" data-retry-prep={retryPrep||undefined}>
  <div className="book-top">
   <div><b>巡烬者的传承</b><span>悟点 {b.points} · 习得 {all.filter(v=>b.skills[v.id]).length} / {all.length}</span></div>
   <div className="book-loadout">{SKILL_KEYS.map((key,i)=>{
    const id=b.equipped[i],name=id?content.skills[id].name:'空槽';
    return <button key={key} ref={el=>{slotButtons.current[i]=el;}} className={slotIntent===i?'selected':undefined} onClick={()=>openSlot(i,id)} title={id?name:'选择装入 '+key+' 槽'} aria-label={key+' 槽 · '+name+(id?'':'，选择装入')} aria-pressed={id?undefined:slotIntent===i}><kbd>{key}</kbd>{id?<Icon id={id}/>:<span>＋</span>}</button>;
   })}</div>
   <div className="builds">{[0,1,2].map(i=><div key={i}><b>配装 {i+1}</b><button data-build-save={i} onClick={()=>runtime.act(()=>c.saveBuild(i),'配装已保存')}>保存</button><button data-build-load={i} disabled={!b.builds[i]} onClick={()=>{if(runtime.act(()=>c.loadBuild(i),'已套用配装'))setSlotIntent(null);}}>套用</button></div>)}</div>
  </div>
  {relay?<div aria-label="霜雷连携" className="notice">
   <b>霜雷连携：</b>{relay.map((part,i)=><span key={part.id}>{i?' → ':''}{part.key?<kbd>{part.key}</kbd>:null}{part.name}{part.key?'':part.learned?'（未装入技能槽）':'（未领悟）'}</span>)}
   <span>。先用冰针命中，再趁霜标还在接雷，下一跳更远。</span>
  </div>:null}
  <div className="book-main">
   <section className="book-catalog">
    <nav className="filters">{filters.map(v=><button key={v} className={v===filter?'selected':''} aria-pressed={v===filter} onClick={()=>setFilter(v)}>{v}</button>)}</nav>
    <div className="skill-grid" style={relay?{maxHeight:300}:undefined}>{list.map(v=><button key={v.id} data-skill={v.id} className={'skill-card '+(v.id===skill.id?'selected ':'')+(!b.skills[v.id]&&!c.canLearn(v.id)?'locked':'')} onClick={()=>setSelected(v.id)}><Icon id={v.id}/><div><small>{v.branch} · {v.kind==='passive'?'被动':v.role}</small><b>{v.name}</b><span>{b.skills[v.id]?'◆'.repeat(b.skills[v.id]):c.canLearn(v.id)?'可领悟':'Lv.'+v.level}</span></div></button>)}</div>
   </section>
   <aside className="skill-detail">
    <div className="detail-hero"><Icon id={skill.id}/><small>{skill.branch} · {skill.role||'被动传承'}</small><h3>{skill.name}</h3><b>{rank} / {skill.maxRank} 阶{bound?' · '+bound+' 槽':''}</b></div>
    <p>{skill.description}</p>
    <dl className="detail-stats">
     <div><dt>{mage?'基础星辉':'基础气力'}</dt><dd>{cooldown===null?'—':mage?skill.mana??12:skill.stamina??15}</dd></div>
     <div><dt>{rank>0?'当前冷却':'初阶冷却'}</dt><dd>{cooldown===null?'—':cooldown.toFixed(1)+' 秒'}</dd></div>
     <div><dt>解锁誓阶</dt><dd>{skill.level}</dd></div>
    </dl>
    {formalNote?<Notice>{formalNote}</Notice>:skill.requiresBoss&&!s.defeated.includes(skill.requiresBoss)?<Notice>{runtime.training?'正式解锁需':''}击败 {content.bosses[skill.requiresBoss].name} 后领悟。</Notice>:null}
    {skill.prerequisites?.length?<p className="muted">前置：{skill.prerequisites.map(id=>content.skills[id].name).join('、')}</p>:null}
    {formal?<button className="primary learn-button" data-practice-return={skill.id} onClick={()=>runtime.leaveTraining(skill.id)}>回城查看此招</button>
     :<button className="primary learn-button" ref={learnSlot!==null&&canConfirm?confirmSlot:null}
       data-learn={skill.id} data-learn-slot={learnSlot===null?undefined:targetKey??undefined} disabled={!canConfirm}
       onClick={learn}>{runtime.training?'演武中已开放':rank>=skill.maxRank?'传承圆满':
        (rank?'升至 '+(rank+1)+' 阶':targetKey?'领悟并装入 '+targetKey:newActive?'领悟（暂不装槽）':'领悟')+' · '+skill.cost+' 悟点'}</button>}
    {rank>0&&skill.kind==='active'?<div className="equip-keys" role="group" aria-label="装配技能至指定槽">
     <small role={intendedKey?'status':undefined}>{intendedKey?intendedKey+' 槽待装：选好招式，再点 '+intendedKey+' 确认。':bound?bound+' 槽已装 · 有招则互换':'未装槽 · 有招则卸下原招'}</small>
     <div>{SKILL_KEYS.map((key,i)=>{
      const occupant=b.equipped[i],same=occupant===skill.id,name=occupant?content.skills[occupant].name:null;
      const consequence=same?'已装 '+skill.name
       :name?bound?'与 '+name+' 互换，原招移到 '+bound+' 槽':'装入 '+skill.name+'，卸下 '+name
       :bound?'移至空槽，原 '+bound+' 槽留空':'装入空槽';
      return <button key={key} ref={slotIntent===i?confirmSlot:null} className={slotIntent===i?'selected':undefined}
       data-equip-skill={skill.id} data-slot={i} aria-label={key} aria-description={consequence} title={consequence} disabled={same||!acceptsSkill(i,skill.id)}
       onClick={()=>assign(i,key)}><span>{key}</span><small aria-hidden="true">{name||'空槽'}</small></button>;
     })}</div>
    </div>
     :intendedKey?<p className="muted" role="status">{intendedKey} 槽待装：{targetTaken?'槽位已被占用，请重新选择。':learnSlot!==null&&canConfirm?'可直接领悟并装入。':'先选一招已学或可领悟的主动招式。'}</p>:null}
   </aside>
  </div>
  <BookResetFooter campaign={c} training={runtime.training} retryRunId={retryPrep?s.result?.runId:undefined}/>
 </div>;
}
