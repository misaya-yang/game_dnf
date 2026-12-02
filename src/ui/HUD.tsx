import {keyLabel,type KeyboardControl} from '../game/combat/bindings';
import {runtime,type UiState} from '../game/Runtime';
import {content} from '../data/content';
import {xpNeeded} from '../domain/progression';
import {asset,num} from './components';
import {CombatHotbar} from './CombatHotbar';
import {chargeReadout} from './chargeReadout';
import {bellDirectionReadout,bossReadout,tideDirectionReadout} from './bossReadout';
import {boundSkillKey} from './progressionGuide';
export function HUD({view,nativeCombat=false}:{view:UiState;nativeCombat?:boolean}){
 const label=(c:KeyboardControl,k:string)=>keyLabel(runtime.input?.keyboardFor(c)??k);
 const s=view.campaign,p=view.combat?.player;if(!s||!p)return null;
 const oath=view.combat?.awakening;
 const d=s.run?content.dungeons[s.run.dungeon]:null,r=runtime.campaign?.currentRoom(),q=runtime.campaign?.trackedMission(),book=s.books[s.classId];
 const remaining=view.combat?.enemies.filter(e=>!e.dead).length||0;
 const place=view.training?'试剑庭':r?.name||content.towns[s.town].name;
 const firstClothLead=d?.id==='rootcourt'&&r?.key==='path'&&s.quests.q1==='active'&&!s.clears.rootcourt;
 const mission=q?runtime.campaign?.missionStatus(q.id):null,contact=q?content.npcs[q.host].name:'';
 const missionAction=mission==='ready'?'交付任务':'接取任务';
 const firstTown=!view.training&&view.scene==='Town'&&s.town==='sanctuary'&&q?.id==='q1'&&mission==='available';
 const inTownTask=firstTown?(nativeCombat?'走到璃灯身边，点「交互」接委托':'走到璃灯身边，按 '+label('interact','KeyE')+' 接委托'):!q?'向璃灯决定最后的誓言':mission==='active'?'按 Tab 选择 '+content.dungeons[q.dungeon].name
  :q.town!==s.town?'舆图 → '+content.towns[q.town].name+' · 找'+contact+missionAction:'向 '+contact+' '+missionAction;
 const forkHint=r?.forkHint&&d&&s.quests[d.mission]==='active'&&!remaining&&runtime.campaign?.roomClear()?r.forkHint:null;
 const task=view.training?'点按轻击 · 按住蓄力 · N 更换技能':r?remaining?'余敌 '+remaining+' · 读懂预兆，逐个击破':firstClothLead?'去废弃炭窑找小禾的白布 · 走右侧光门':r.objects?.some(o=>!s.run?.events[o.id])?'检查房内标记的物件 · 靠近按 '+label('interact','KeyE'):r.escort&&!s.run?.events.escorted?'跟在'+r.escort.name+'身边，护送到安全处':forkHint||'门已开放 · 走入光门前进':inTownTask;
 const charge=view.panels.length?null:chargeReadout(p);
 // Give the first normal sword fight one readable choice, even if the
 // player already tried J. The live charge readout takes over during hold.
 const firstStance=s.classId==='swordsman'&&firstClothLead&&remaining>0&&view.scene==='Dungeon'&&
   !view.training&&view.focused&&!view.panels.length&&!p.dead&&!charge&&!view.combat?.hitstop&&
   (view.combat?.time??99)<12;
 const learnedJ=view.groundLesson==='chase'?(nativeCombat?'第四刀挑空 · 跳追后接轻击':'第四刀挑空 · 松方向按 '+label('jump','KeyK')+' 追，再接 '+label('light','KeyJ'))
  :view.groundLesson==='link'?(nativeCombat?'命中 · 再点轻击接下一刀':'命中 · 再按 '+label('light','KeyJ')+' 接下一刀')
  :view.groundLesson==='miss'?'空挥 · 先对齐再轻击':null;
 const firstRead=firstClothLead&&remaining>0&&view.scene==='Dungeon'&&!view.training&&view.focused&&
   !view.panels.length&&!p.dead&&!charge&&!learnedJ&&(view.combat?.time??99)<12;
 const firstSkills=(s.classId==='mage'?
   [['rime_bolt','直射留霜 / ↑↓布冰栏'],['spark_chain','接霜电击']]:
   [['reed_wave','同线打远'],['cinder_slash','轻击中后接']]).flatMap(([id,use])=>{
     const key=firstRead&&boundSkillKey(book,id);
     return key?[{id,key,use}]:[];
   });
 const cue=!view.panels.length&&view.imprintCue&&view.imprintCue.until>(view.combat?.time??0)?view.imprintCue:null;
 const boss=view.combat?.enemies.find(e=>e.boss&&!e.dead);
 const bellText=boss&&view.focused&&!view.panels.length&&!p.dead&&bellDirectionReadout(boss,view.combat?.zones??[]);
 const tideText=boss&&view.focused&&!view.panels.length&&!p.dead&&tideDirectionReadout(boss,view.combat?.zones??[]);
 const wardHud=s.classId==='mage'&&!p.dead&&view.focused&&!view.panels.length&&(view.scene==='Dungeon'||view.scene==='Training');
 const wardAmount=wardHud&&p.statuses.wardTime>0&&Number.isFinite(p.statuses.ward)?Math.max(0,p.statuses.ward):0;
 const wardPool=wardAmount>0?(wardAmount<.1?'少于 0.1':String(Number(wardAmount.toFixed(1)))):null;
 const mirrorSpent=wardHud&&(view.mirrorSpentUntil??0)>(view.combat?.time??0);
 const wardAbsorbed=wardHud&&!mirrorSpent&&view.wardAbsorbUntil>(view.combat?.time??0);
 const needle=wardHud&&boundSkillKey(book,'rime_bolt'),phase=needle?view.combat?.mirrorCounter:undefined;
 const mirror=mirrorSpent?'spent':phase;
 const needleKey=nativeCombat?'凝霜针':needle,aim='←/→＋'+needleKey;
 const fence=phase&&view.combat?.mirrorFenceChoice?'／↑/↓＋'+needleKey+' 布栏':'';
 const mirrorTip=mirror==='spent'?(view.mirrorSpentBranch==='fence'?'已舍霜壳 · 选择布栏':'已舍霜壳 · 凝霜针抢先'):
   mirror==='ready'?aim+' 抢先'+(fence?'出针'+fence:'')+'，松方向保盾':mirror==='prepare'?'满挡后 '+aim+(fence?' 出针'+fence:' 可换先手'):null;
 const rootTrial=!view.panels.length&&runtime.canFinishRootImprintTrial();
 const trialChoice=remaining>0&&view.scene==='Dungeon'&&!view.training&&view.focused&&!view.panels.length&&!p.dead&&
   runtime.campaign&&!runtime.campaign.rootImprintTrialUsed()?runtime.campaign.rootImprintTrialChoice():null;
 const trialHint=trialChoice==='pursuit'?'闪过一击，松方向立刻轻击追步（L → J）。':
   trialChoice==='counter'&&remaining>1?'留住近旁敌。面向荆犬，招架接轻击（左 Shift → J）。':null;
 const nextLesson=!view.training?content.tutorial.find(t=>!s.tutorial.includes(t.id)):null;
 const lessonTitle=nextLesson?.id==='move'&&r?'移动并调整站位':nextLesson?.id==='result'&&r?(r.chief?'击败首领，带回誓印':'清场后进入下一间'):nextLesson?.title;
 return <div className="hud">
  <section className={'player-hud '+s.classId}><div className="level-medallion"><small>誓阶</small><b>{s.level}</b></div><div className="player-vitals"><div className="vital-label"><strong>{content.classes[s.classId].name}</strong><span>{num(p.hp)} / {num(p.maxHp)}</span></div><div className="bar health"><i style={{width:p.hp/p.maxHp*100+'%'}}/></div><div className="bar stamina"><i style={{width:p.stamina/p.maxStamina*100+'%'}}/></div>{p.maxMana>0&&<div className="bar mana" role="meter" aria-label="星辉" aria-valuemin={0} aria-valuemax={p.maxMana} aria-valuenow={Math.round(p.mana)}><i style={{width:p.mana/p.maxMana*100+'%'}}/></div>}<div className="xp-label"><span>经验 {num(s.xp)} / {xpNeeded(s.level)}</span><strong>悟点 {book.points}</strong></div><div className="bar experience" role="progressbar" aria-label="升级经验" aria-valuemin={0} aria-valuemax={xpNeeded(s.level)} aria-valuenow={s.xp}><i style={{width:s.xp/xpNeeded(s.level)*100+'%'}}/></div>{(p.statuses[s.classId==='mage'?'marks':'swordQi']||0)>0&&<div className="stored-power">{s.classId==='mage'?'星印':'剑气'} {p.statuses[s.classId==='mage'?'marks':'swordQi']} / 3</div>}<div className="currency">◇ {num(s.runes)} <span>{content.items[book.weapon]?.name}</span></div>{wardHud&&<div className="ward-readout" data-active={!!(wardPool||wardAbsorbed||mirrorTip)}>{wardPool&&<span data-ward-pool>霜镜护壳 · 余 {wardPool}</span>}<span role="status" aria-atomic="true" data-ward-absorb={wardAbsorbed||undefined} data-mirror-counter={mirror}>{mirrorTip||(wardAbsorbed?'霜镜已吸收':'')}</span></div>}{cue&&<div className="imprint-cue" data-imprint={cue.id}>{cue.id==='pursuit'?'追灯印 · 追上一步':'折枝印 · 击中旁敌'}</div>}{charge&&<div className="charge-readout" data-stage={charge.stage}><strong>{charge.name}</strong><span>{charge.hint}</span><div className="charge-progress" data-prism-meter={charge.prismGate!=null||undefined} aria-hidden="true"><i style={{width:charge.fill+'%'}}/>{charge.prismGate!=null&&<b data-prism-gate="" style={{left:charge.prismGate+'%'}}/>}</div></div>}</div></section>
  <section className="location-hud"><small>{d?.name||content.towns[s.town].district}</small><h2>{place}</h2><p>{learnedJ?<span data-first-light={view.groundLesson}>{learnedJ}</span>:firstSkills.length>0?<span className="opening-read" data-opening-read={s.classId}>
   <strong>开局招式</strong>
   {firstSkills.map(({id,key,use})=><span data-opening-skill={id} key={id}>
    {!nativeCombat&&<kbd>{key}</kbd>}{content.skills[id].name} <small>{use}</small>
   </span>)}
  </span>:firstStance?<span data-first-stance="">点按出轻击，继续按住蓄力；松开发重击或满蓄剑潮。</span>:trialHint?<span data-root-trial-hint={trialChoice}>{trialHint}</span>:task}</p><nav><button onClick={()=>runtime.openMap()}>舆图 <kbd>Tab</kbd></button><button onClick={()=>runtime.openPanel('skills')}>传承 <kbd>N</kbd></button><button onClick={()=>runtime.openPanel('inventory')}>行囊 <kbd>B</kbd></button><button aria-label="暂停" onClick={()=>runtime.openPanel('pause')}>☰</button></nav>{rootTrial&&<button type="button" className="root-trial-exit" data-root-trial="hud" onClick={()=>runtime.retreat('root-imprint-trial')}>结束试印 · 保留收获</button>}</section>
  {!!view.combat?.combo&&view.combat.combo>1&&<div className="combo-counter"><b>{view.combat.combo>=20?'S':view.combat.combo>=10?'A':'B'}</b><div><strong>{view.combat.combo} 连击</strong><span>伤害 {num(view.combat.comboDamage)}</span></div></div>}
  {oath&&oath.age<.5&&<div className={'awakening-intro '+s.classId} data-awakening={oath.id} aria-hidden="true">
    <img src={asset(s.classId==='swordsman'?'sprites_v2/hero_sword/ui/select.webp':'characters/mage-select.webp')} alt=""/>
    <b>{oath.name}</b>
  </div>}
  {boss&&<section className="boss-hud"><div><strong>{boss.name}</strong><small data-bell-direction={bellText?true:undefined} data-tide-direction={tideText?true:undefined}>{boss.statuses.bossCollapse>0?'架势崩解 · 近身按 '+keyLabel(runtime.input?.keyboardFor('light')??'KeyJ')+' 处决':bellText||tideText||bossReadout(boss,content.bosses[boss.definitionId]?.phaseName)}</small></div><div className="bar health"><i style={{width:boss.hp/boss.maxHp*100+'%'}}/></div><div className="bar poise"><i style={{width:boss.poise/boss.maxPoise*100+'%'}}/></div></section>}
  {view.interaction&&<div className="interact-hint">{r?.sceneId==='d_waxarchive_stack'&&view.interaction.kind==='door'&&view.interaction.open===false?<small>未开放</small>:<kbd>{view.interaction.kind==='door'?view.interaction.entryRequiresUse?(nativeCombat?'交互':label('interact','KeyE')):'→':label('interact','KeyE')}</kbd>}<b>{view.interaction.name}</b></div>}
  <div className="control-hints">{lessonTitle&&<strong className="lesson-next">下一步 · {lessonTitle}</strong>}<span>WASD 移动 · {label('light','KeyJ')} 轻击 / 蓄力</span><span>{label('jump','KeyK')} 跳跃 · {label('dodge','KeyL')} 闪避 · {label('parry','ShiftLeft')} 防御</span><button onClick={()=>runtime.openPanel('help')}>查看战斗手札</button></div>
  {!nativeCombat&&<CombatHotbar view={view}/>}
  {view.training&&<div className="training-tools"><b>演武 · 独立练习</b><button onClick={()=>runtime.sceneBridge?.reset?.()}>重置目标 T</button><button onClick={()=>runtime.openPanel('skills')}>装配传承</button><button onClick={()=>runtime.leaveTraining()}>结束演武</button></div>}
 </div>;
}
