import {useLayoutEffect,useRef,useState} from 'react';
import {runtime,type UiState} from '../game/Runtime';
import {content} from '../data/content';
import type {ClassId,Difficulty} from '../shared/types';
import {runningBuild} from './buildBadge';
import {asset} from './components';
export function Title({view}:{view:UiState}){
 const [creation,setCreation]=useState(false),[practice,setPractice]=useState(false),[classId,setClass]=useState<ClassId>('swordsman'),[difficulty,setDifficulty]=useState<Difficulty>('standard');
 const practiceButton=useRef<HTMLButtonElement>(null),firstPracticeChoice=useRef<HTMLButtonElement>(null),restorePracticeFocus=useRef(false);
 const closePractice=()=>{restorePracticeFocus.current=true;setPractice(false);};
 useLayoutEffect(()=>{
   if(practice)firstPracticeChoice.current?.focus();
   else if(restorePracticeFocus.current){restorePracticeFocus.current=false;practiceButton.current?.focus();}
 },[practice]);
 return <div className="title-screen">
  <div className="title-vignette"/>
  {practice?<section className="character-select" aria-labelledby="practice-title" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();closePractice();}}}>
    <header><small>独立演武 · 不影响正式旅程</small><h2 id="practice-title">选择演武职业</h2></header>
    <div className="class-options">{(['swordsman','mage'] as ClassId[]).map(id=><button type="button"
      key={id} ref={id==='swordsman'?firstPracticeChoice:undefined} className="class-option" data-practice-class={id}
      onClick={()=>{setPractice(false);runtime.startTraining(id);}}>
      <img src={asset(id==='swordsman'?'sprites_v2/hero_sword/ui/select.webp':'characters/'+id+'-select.webp')} alt=""/>
      <div><small>{id==='swordsman'?'近身衔接 · 剑气御剑':'元素联动 · 控场爆发'}</small>
      <h3>{id==='swordsman'?'剑士演武':'法师演武'}</h3><p>{content.classes[id].description}</p></div></button>)}</div>
    <p className="muted">使用演武场专用装配，不替换正式存档。</p>
    <footer><button type="button" onClick={closePractice}>返回标题</button></footer>
   </section>:!creation?<div className="title-copy"><p className="eyebrow">一纸旧誓，万家余火</p><h1>烬誓<span>无王之环</span></h1><p className="title-story">他们替众生签下永生。<br/>你要把名字，一个一个带回来。</p><div className="title-actions"><button className="primary" id="newGame" onClick={()=>setCreation(true)}>开始新的旅程 <span>→</span></button><button id="continueGame" disabled={!view.hasSave} onClick={()=>runtime.continue()}>继续旅程 <small>{view.hasSave?'拾起尚未燃尽的誓言':'尚无旅程记录'}</small></button><button ref={practiceButton} onClick={()=>setPractice(true)}>进入演武场 <small>独立练习 · 不影响旅程</small></button></div><p className="title-footer">原创横版动作 RPG · 双誓同行 <small data-running-build={runningBuild}>· 构建 {runningBuild}</small></p></div>:<section className="character-select"><header><small>新的巡烬者</small><h2>以何种力量，走过长夜？</h2></header><div className="class-options">{(['swordsman','mage'] as ClassId[]).map(id=><button key={id} className={'class-option '+(id===classId?'selected':'')} data-class={id} onClick={()=>setClass(id)} aria-pressed={id===classId}><img src={asset(id==='swordsman'?'sprites_v2/hero_sword/ui/select.webp':'characters/'+id+'-select.webp')} alt=""/><div><small>{id==='swordsman'?'近身衔接 · 剑气御剑':'元素联动 · 控场爆发'}</small><h3>{content.classes[id].name}</h3><p>{content.classes[id].description}</p></div></button>)}</div><div className="difficulty-row">{Object.entries(content.difficulties).map(([id,d])=><button key={id} data-difficulty={id} aria-pressed={difficulty===id} className={difficulty===id?'selected':''} onClick={()=>setDifficulty(id as Difficulty)}><b>{d.name}</b><span>{id==='explore'?'更长预警，留心故事':id==='standard'?'读懂招式，连缀攻势':'紧密节奏，主动破局'}</span></button>)}</div><p className="muted">各城镇可以切换职业。两个职业分别保留传承与配装。{view.hasSave?'开始新旅程会替换当前正式档。':''}</p><footer><button onClick={()=>setCreation(false)}>返回</button><button id="beginJourney" className="primary" onClick={()=>runtime.start(classId,difficulty)}>踏入守火庭 →</button></footer></section>}
 </div>;
}
