import type {CSSProperties} from 'react';
import {content} from '../data/content';
import {runtime,type UiState} from '../game/Runtime';
import {asset,num} from './components';
import {RootImprintChoice} from './RootImprintChoice';
import {resultRoutes} from './resultRoutes';

const column:CSSProperties={display:'flex',flexDirection:'column',overflow:'hidden'};
const details:CSSProperties={minHeight:0,flex:'1 1 auto',overflowY:'auto',paddingRight:7};
const dock:CSSProperties={display:'grid',gridTemplateColumns:'minmax(0,1fr) minmax(0,1fr)',gap:12,alignItems:'stretch',flexShrink:0,borderTop:'1px solid var(--line)',paddingTop:11,marginTop:10};
const choice:CSSProperties={display:'flex',flexDirection:'column',justifyContent:'space-between'};
const cue:CSSProperties={margin:'3px 0 8px',fontSize:11,lineHeight:1.55,color:'var(--muted)'};

export function Results({view}:{view:UiState}){
 const r=view.campaign?.result,c=runtime.campaign;if(!r||!c)return null;
 const d=content.dungeons[r.dungeon],q=content.quests[r.mission],won=r.reason==='victory',paths=resultRoutes(c,r);
 const trial=c.isRootImprintTrialReceipt();
 // A revisit only tells a new rescue if this run actually brought Xiaohe home.
 const rootReplay=won&&d.id==='rootcourt'&&!r.first;
 const freshRescue=rootReplay&&c.seventhLampRescuedInRun();
 const replayMessage=freshRescue?'小禾沿着白布回到守火庭。第七盏窗灯这一次为她亮起。'
  :c.seventhLampHome()?'小禾已在守火庭。这趟清的是林中余响，不必再次护送。'
  :'这趟没有把小禾送回守火庭。若要找她，下次从炭窑下门走。';
 const tested=trial?c.rootImprintTrialChoice():null,used=trial&&c.rootImprintTrialUsed();
 const trialOutcome=tested==='pursuit'?(used?'追灯印已追步。':'未记录追灯印追步，下次可试闪避后接轻击。')
  :tested==='counter'?(used?'折枝印已连中旁敌。':'未记录折枝印连中，下次可留着旁敌再招架反击。'):'';
 const reason=won?'远征完成':trial?'一房短试':r.reason==='death'?'战斗失败':'主动撤离';
 return <section className="results-screen full-panel" style={{backgroundImage:`linear-gradient(90deg,rgba(9,14,23,.97),rgba(9,14,23,.84)),url(${asset('bg-'+d.region+'-hd.webp')})`}} aria-label="远征结算">
  <div className="result-intro">
   <span className="eyebrow">远征归来 · {rootReplay?(freshRescue?'本趟救援':'缠根余响'):won?'带回一则消息':trial?'拾炭小径':'余火仍记得你'}</span>
   <h1>{rootReplay?(freshRescue?'第七盏窗灯亮了':'余响已清'):won?'灯还亮着':trial?'试印收尾':r.reason==='death'?'余火接住了你':'暂别这条路'}</h1>
   <p>{d.name} · {reason}</p>
   {!trial&&<span className="result-grade">{r.grade}</span>}
   <p className="result-message">{rootReplay?replayMessage:won?(c.questText(q.id)||q.report):trial?<>这趟只打了拾炭小径，收获照留，不计再次通关。<br/><span data-root-trial-record={used?'used':'unused'}>{trialOutcome}</span></>:'已获得的经验、烬魂与物品全部保留。回城整备或重开远征，由你决定。'}</p>
  </div>
  <div className="result-detail" style={column}>
   <header style={{flexShrink:0}}><h2>{won?'此行所获':trial?'此行已获':'带回的行囊'}</h2><div className="result-header-actions">
    <span>{r.first?'首次通关':won?'再次通关':trial?'试印记录':'远征记录'}</span>
    {paths.retryAllowed&&<button type="button" id="retrySkills" aria-haspopup="dialog" onClick={()=>runtime.prepareRetrySkills()}>整备招式</button>}
   </div></header>
   <div className="result-body" style={details}>
    <div className="reward-grid">
     <div><small>经验</small><strong>+{num(r.xp)}</strong><span>含结算奖励 {r.bonusXP}</span></div>
     <div><small>烬魂</small><strong>+{num(r.runes)}</strong><span>含结算奖励 {r.bonusRunes}</span></div>
     <div><small>誓阶成长</small><strong>{r.entryLevel} <i>→</i> {r.level}</strong><span>获得 {r.sp} 悟点</span></div>
    </div>
    {won&&d.id==='rootcourt'&&r.first?<RootImprintChoice/>:null}
    <div className="result-stats">
     <span>探索房间 <b>{r.visited}/{r.totalRooms}</b></span><span>最高连击 <b>{r.maxCombo}</b></span>
     <span>承受伤害 <b>{num(r.damageTaken)}</b></span>
     <span>用时 <b>{Math.floor(r.seconds/60)}:{String(Math.floor(r.seconds%60)).padStart(2,'0')}</b></span>
    </div>
    <div className="loot-list" style={{maxHeight:'none',overflow:'visible'}}>{Object.entries(r.drops).map(([id,n])=><div key={id}><span>◇</span><b>{content.items[id]?.name||id}</b><em>×{n}</em></div>)}</div>
   </div>
   <footer aria-label="远征去向" style={dock}>
    <div style={choice}>
     <div id="result-town-cue" data-result-town-note>
      <strong>{paths.town.title}</strong><p style={cue}>{paths.town.detail}</p>
     </div>
     <button id="returnTown" className="primary result-route-button" aria-describedby="result-town-cue" onClick={()=>runtime.returnTown()}>回到 {content.towns[r.town].name} <span aria-hidden="true">→</span></button>
    </div>
    <div style={choice}>
     <div id="result-retry-cue" data-result-retry-note>
      <strong>{paths.retry.title}</strong><p style={cue}>{paths.retry.detail}</p>
      {paths.retryAllowed?<p style={cue}>同难度：{paths.difficulty} · 从入口开始{paths.firstTaken?' · 首通奖励不重发':''}</p>:null}
     </div>
     <button id="retryDungeon" className="result-route-button" aria-describedby="result-retry-cue" disabled={!paths.retryAllowed} onClick={()=>runtime.retry()}>再次挑战</button>
    </div>
   </footer>
  </div>
 </section>;
}
