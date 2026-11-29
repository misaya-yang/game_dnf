import {useEffect,useRef,useState} from 'react';
import {content} from '../data/content';
import {runtime,type UiState} from '../game/Runtime';
import type {Difficulty} from '../shared/types';
import {asset} from './components';

export function WorldMap({view}:{view:UiState}){
 const c=runtime.campaign!,state=view.campaign!;
 const [selected,setSelected]=useState(()=>view.mapFocus||c.trackedMission()?.dungeon||'rootcourt');
 const [difficulty,setDifficulty]=useState<Difficulty>(state.difficulty);
 const closeButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{closeButton.current?.focus({preventScroll:true});},[]);
 const d=content.dungeons[selected],q=content.quests[d.mission],region=content.regions[d.region];
 const allowed=c.canEnter(d.id),stage=c.missionStatus(q.id),brief=c.expeditionBrief(d.id),host=content.npcs[q.host].name;
 const changedDifficulty=difficulty!==state.difficulty,difficultyName=content.difficulties[difficulty].name;
 const nextStep=stage==='complete'?'委托已交付。可再次远征，首通奖励不会重复发放。'
  :stage==='ready'?'可以直接找'+host+'交付，不必再远征一次。'
  :allowed?'通关后回到'+host+'身边领取报酬。'
  :q.requires&&c.missionStatus(q.requires)!=='complete'?'先完成并交付「'+content.quests[q.requires].title+'」。'
  :'前往'+content.towns[q.town].name+'，靠近'+host+'按 E 接取。';
 return <section className="world-screen full-panel" aria-label="世界地图">
  <header className="page-header"><div><span className="eyebrow">六枚破碎旧誓</span><h1>无王之境</h1><p>选择一条值得带回消息的路。Tab 浏览，Esc 返回。</p></div><button ref={closeButton} type="button" id="closeWorldMap" onClick={()=>runtime.closeMap()}>返回城镇 <kbd>Esc</kbd></button></header>
  <div className="world-layout">
   <div className="world-route">
    <nav className="town-tabs" aria-label="驿路旅行">{Object.values(content.towns).map(t=><button key={t.id} data-town={t.id} className={t.id===state.town?'selected':''} disabled={!c.townUnlocked(t.id)} onClick={()=>runtime.travel(t.id)}><small>{c.townUnlocked(t.id)?t.district:'尚未接通驿路'}</small><b>{t.name}</b></button>)}</nav>
    <div className="regions-grid">{Object.values(content.regions).map((r,i)=><section className={'region-card '+(r.id===d.region?'selected':'')} key={r.id} style={{backgroundImage:`linear-gradient(90deg,rgba(12,16,24,.94),rgba(12,16,24,.3)),url(${asset('bg-'+r.id+'-hd.webp')})`}}>
     <div className="region-heading"><span>0{i+1}</span><h3>{r.name}</h3><small>{r.act}</small></div>
     {Object.values(content.dungeons).filter(v=>v.region===r.id).map(v=><button className={'dungeon-node '+(v.id===selected?'selected':'')} data-dungeon={v.id} key={v.id} aria-pressed={v.id===selected} onClick={()=>setSelected(v.id)}><span className={'node-dot '+(state.clears[v.id]?'cleared':'')}/><span><b>{v.name}</b><small>{v.side?'支线远征':'主线远征'} · {v.rooms.length} 间房</small></span><em>{c.canEnter(v.id)?state.clears[v.id]?'已通关':'可出发':'待接委托'}</em></button>)}
    </section>)}</div>
   </div>
   <aside className="dungeon-detail">
    <div className="dungeon-scroll">
    <img className="region-art" src={asset('bg-'+d.region+'-hd.webp')} alt={region.name}/>
    <span className="eyebrow">{region.act} / {d.side?'支线远征':'主线远征'}</span>
    <h2>{d.name}</h2>
    {brief?<div className="mission-note" aria-label="支路近况"><b>{brief.title}</b><p>{brief.detail}</p></div>:<p>{d.hook}</p>}
    <dl><div><dt>推荐誓阶</dt><dd>Lv.{d.level}</dd></div><div><dt>房间</dt><dd>{d.rooms.length} · {d.rooms.some(r=>r.optional)?'可选支路':'事件与战斗'}</dd></div><div><dt>驻地</dt><dd>{content.towns[d.town].name}</dd></div><div><dt>首次寻获</dt><dd>{content.items[d.firstItem]?.name}{state.claims['first:'+d.id]?'（已领）':''}</dd></div></dl>
    <div className="mission-note"><small>委托 · {host}</small><b>{q.title}</b><p>{nextStep}</p></div>
    </div>
    <div className="dungeon-actions">
    <label className="field-label" htmlFor="difficulty">远征难度{changedDifficulty?<span id="difficulty-change" role="status"> · 当前「{content.difficulties[state.difficulty].name}」，确认出发才会改为「{difficultyName}」</span>:null}</label>
    <select id="difficulty" value={difficulty} onChange={e=>setDifficulty(e.target.value as Difficulty)}>{Object.entries(content.difficulties).map(([id,v])=><option key={id} value={id}>{v.name}</option>)}</select>
    <button className="primary embark" id="enterDungeon" disabled={!allowed} aria-describedby={changedDifficulty?'difficulty-change':undefined} onClick={()=>runtime.enterDungeon(d.id,difficulty)}>{changedDifficulty?'确认以「'+difficultyName+'」难度踏入':'踏入'} {d.name} <span>→</span></button>
    </div>
   </aside>
  </div>
 </section>;
}
