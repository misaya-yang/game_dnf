import {useState} from 'react';
import {content} from '../data/content';
import type {ForgeKind} from '../domain/types';
import {earnedRootImprint} from '../domain/progression';
import {runtime,type Panel,type UiState} from '../game/Runtime';
import {Modal,num} from './components';
import {KeyboardSettings} from './KeyboardSettings';
import {Skills} from './Skills';
import {SkillEffectsSettings} from './SkillEffectsSettings';
import {BellLesson} from './BellLesson';
import {RootImprintChoice} from './RootImprintChoice';
import {EndingChoice} from './EndingChoice';
import {runningBuild} from './buildBadge';
import {boundSkillKey,equipmentImpact,equippedImprintTip} from './progressionGuide';

const statusName={locked:'尚无消息',available:'可接取',active:'进行中',ready:'可交付',complete:'已完成'};
export function Panels({view}:{view:UiState}){return <>{view.panels.map((p,i)=><div key={p.id} className="panel-layer" data-combat-pause={p.kind==='pause'&&!view.training&&view.campaign?.route==='dungeon'&&!!view.campaign.run || undefined} style={{zIndex:50+i*2,visibility:i===view.panels.length-1?'visible':'hidden'}}><PanelBody panel={p} view={view}/></div>)}</>;}
function PanelBody({panel,view}:{panel:Panel;view:UiState}){
 if(panel.kind==='skills')return <Modal title={panel.subject==='retry-prep'?'重试前整备':'技能传承'} wide><Skills retryPrep={panel.subject==='retry-prep'}/></Modal>;
 const title={pause:'火光稍歇',inventory:'行囊与装备',dialogue:panel.subject==='board'?'公会委托':content.npcs[panel.subject||'']?.name||'城镇',journal:'旅途手记',shop:'整备与交易',help:'行路须知',lore:'无王之书',ending:'环心的选择',route:'本次远征',classes:'两种传承','confirm-new':'新的旅程'}[panel.kind];
 return <Modal title={title} wide={['inventory','dialogue','journal','lore','shop','route','ending'].includes(panel.kind)}>
  {panel.kind==='pause'?<Pause view={view}/>:panel.kind==='inventory'?<Inventory view={view}/>:panel.kind==='dialogue'?<Dialogue id={panel.subject||'keeper'} view={view}/>:panel.kind==='shop'?<Shop id={panel.subject||'merchant'} view={view}/>:panel.kind==='journal'?<Journal view={view}/>:panel.kind==='help'?<Help view={view}/>:panel.kind==='lore'?<Lore view={view}/>:panel.kind==='ending'?<Ending view={view}/>:panel.kind==='route'?<Route view={view}/>:panel.kind==='classes'?<Classes view={view}/>:null}
 </Modal>;
}
function Pause({view}:{view:UiState}){
 const c=runtime.campaign!;
 const run=!view.training&&view.campaign?.route==='dungeon'?view.campaign.run:null;
 const consequence=run?.dungeon==='rootcourt'&&run.events.seventh_lamp_rescue&&!c.seventhLampHome()?'小禾尚未归家，重开要重新护送。'
  :run?.dungeon==='belltower'&&c.bellRollRecovered()?'第十三响原页已入行囊，重开仍在。':'';
 const pauseNote=run?'保存回标题：续当前房间；结束远征：经验、烬魂、物品照留，重试从入口开始。'+consequence:'时间停在此刻。关闭界面后，旅途继续。';
 const rootTrial=runtime.canFinishRootImprintTrial();
 const lightChain=c.state.classId==='swordsman'&&(view.training||c.state.route==='town');
 return <div className="pause-content"><p className="muted" style={run?{fontSize:16,lineHeight:1.5}:undefined}>{pauseNote}</p><button className="primary" onClick={()=>runtime.closePanel()}>继续旅途 <kbd>Esc</kbd></button>{rootTrial&&<button type="button" className="root-trial-exit" data-root-trial="pause" onClick={()=>runtime.retreat('root-imprint-trial')}>结束试印 · 保留收获</button>}<div className="menu-grid"><button onClick={()=>runtime.openPanel('journal')}>委托手记</button><button onClick={()=>runtime.openPanel('lore')}>世界与人物</button><button onClick={()=>runtime.openPanel('help')}>操作与连招</button><button onClick={()=>runtime.openPanel('skills')}>技能传承</button></div><fieldset className="settings"><legend>视听</legend><SkillEffectsSettings campaign={c} preview={view.training}/>{([['reducedShake','减轻镜头震动'],['reducedFlash','减轻闪光'],['muted','静音']] as const).map(([id,label])=><label key={id}><input type="checkbox" checked={view.campaign!.settings[id]} onChange={e=>c.setSettings({[id]:e.target.checked})}/>{label}</label>)}<label><input type="checkbox" checked={view.campaign!.settings.damageNumbers!==false} onChange={e=>c.setSettings({damageNumbers:e.target.checked})}/>显示伤害数字</label><label><input type="checkbox" checked={view.campaign!.settings.dangerAssist===true} onChange={e=>c.setSettings({dangerAssist:e.target.checked})}/>危险提示辅助</label></fieldset><KeyboardSettings/>{view.training?<div className="menu-grid"><button onClick={()=>runtime.equipPracticeDrill()}>装配连段练习</button><button onClick={()=>runtime.leaveTraining()}>离开演武场</button></div>:view.campaign?.route==='dungeon'?<button onClick={()=>runtime.retreat()}>结束远征 · 保留已获物品</button>:<button onClick={()=>runtime.startTraining(c.state.classId)}>前往独立演武场</button>}{lightChain&&<button type="button" data-light-chain-practice="" onClick={()=>runtime.startLightChainPractice()}>检验六段轻击</button>}<button className="text-button" onClick={()=>runtime.quit()}>保存并返回标题</button><small className="muted" data-pause-build={runningBuild}>当前构建 {runningBuild}</small></div>;
}
function Inventory({view}:{view:UiState}){
 const c=runtime.campaign!,s=view.campaign!,b=c.currentBook(),load=c.getLoadout(view.training);
 const [filter,setFilter]=useState('all');
 const imprint=!view.training&&earnedRootImprint(s),activeImprint=imprint?equippedImprintTip(s):null;
 const equipment=[b.weapon,s.equipment.armor,s.equipment.charm];
 const rows=Object.entries(s.inventory).filter(([id,n])=>n>0&&(filter==='all'||content.items[id]?.kind===filter));
 return <div className="inventory-layout">
  <aside className="equipment-card">
   <span className="eyebrow">{content.classes[s.classId].name}</span><h2>誓阶 {s.level}</h2>
   <dl>{['武器','护甲','护符'].map((label,i)=><div key={label}><dt>{label}</dt><dd>{equipment[i]?content.items[equipment[i]!]?.name:'未佩戴'}</dd></div>)}</dl>
   <div className="attributes">{[['攻击',load.stats.attack],['减伤',load.stats.defense],['生命上限',load.stats.maxHp],['气力上限',load.stats.maxStamina],...(s.classId==='mage'?[['星辉上限',load.stats.maxMana]]:[])].map(([k,v])=><span key={k}>{k}<b>{k==='减伤'?(Number(v)*100).toFixed(1)+'%':num(Number(v))}</b></span>)}</div>
   <p>烬魂 <strong>{num(s.runes)}</strong></p>
   <small className="muted">换装不补生命、气力或星辉。</small>
   {imprint?<section className="imprint-choice settled" aria-label="根誓刻印">
    <strong>{activeImprint?.name||'根誓刻印待选'}</strong><br/>
    <small>{activeImprint?activeImprint.description:'已击败赫尔。回守火庭找璃灯，可在两种打法中选一个。'}</small>
    {activeImprint?<><br/><small className="muted">常驻，不占护符槽。</small></>:null}
   </section>:null}
   <small className="muted">武器分职业；护甲、护符、烬魂共用。</small>
  </aside>
  <section>
   <nav className="filter-tabs">{[['all','全部'],['weapon','武器'],['armor','护甲'],['talisman','护符'],['consumable','消耗品'],['material','材料']].map(([id,label])=><button key={id} className={filter===id?'selected':''} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}</nav>
   <div className="item-list">{rows.map(([id,n])=>{
    const item=content.items[id];if(!item)return null;
    const equipped=equipment.includes(id),gear=['weapon','armor','talisman'].includes(item.kind),wrong=item.classId&&item.classId!==s.classId;
    const impact=gear&&!equipped&&!wrong?equipmentImpact(s,id,view.training):null;
    const summary=impact?.delta.map(d=>d.label+' '+(d.value>0?'+':'')+d.value+d.unit).join(' · ');
    return <article key={id} className={equipped?'equipped':''} data-inventory-item={id}>
     <span className="item-sigil">{item.kind==='weapon'?'⚔':item.kind==='armor'?'◇':item.kind==='consumable'?'◈':'✧'}</span>
     <div><h3>{item.name} <small>×{n}</small></h3><p>{item.description}</p>
      {impact?<small data-equipment-impact>{impact.replaces?'替换 '+impact.replaces+'：':'装上后：'}{summary||'当前数值不变'}</small>
       :<small>{[item.attack&&'攻击 +'+item.attack,item.defense&&'减伤 +'+item.defense+'%',item.hp&&'生命 +'+item.hp,item.stamina&&'气力 +'+item.stamina].filter(Boolean).join(' · ')}</small>}
     </div>
     <div className="item-actions">{gear?<button disabled={equipped||!!wrong} data-equip={id} onClick={()=>runtime.act(()=>c.equipItem(id),'已装备 '+item.name)}>{equipped?'已装备':wrong?'另一职业':'装备'}</button>:item.kind==='consumable'?<button data-use={id} onClick={()=>runtime.act(()=>c.useItem(id,(effect,power)=>runtime.combat?.useConsumable?.(effect,power)||false),'使用了 '+item.name)}>使用</button>:null}
      {s.route==='town'&&item.sell&&!equipped?<button className="text-button" onClick={()=>runtime.act(()=>c.sell(id),'售出 '+item.sell)}>售出 {item.sell}</button>:null}
     </div>
    </article>;
   })}{!rows.length?<p className="empty-note">行囊里还没有这一类物品。</p>:null}</div>
  </section>
 </div>;
}
function QuestCard({id,host,view}:{id:string;host?:string;view:UiState}){
 const c=runtime.campaign!,q=content.quests[id],st=c.missionStatus(id);
 const routeAtDesk=host&&(!q.side||id==='banner_hem')&&st==='active'&&!view.training&&c.atQuestDesk(q,false,host)&&c.canEnter(q.dungeon);
 return <article className={'quest-card '+st}><span className="eyebrow">{q.side?'支线':'主线'} · {statusName[st]}</span><h3>{q.title}</h3><p>{c.questText(q.id)}</p><div className="quest-reward">{q.reward.xp} 经验 · {q.reward.runes} 烬魂 · {q.reward.skillPoints} 悟点{q.reward.item?' · '+content.items[q.reward.item]?.name:''}</div>{st==='available'&&host?<button className="primary small" data-accept={id} disabled={!c.atQuestDesk(q,false,host)} onClick={()=>runtime.act(()=>c.acceptQuest(id,host),'已接取：'+q.title)}>接取委托</button>:st==='ready'&&host?<button className="primary small" data-report={id} disabled={!c.atQuestDesk(q,true,host)} onClick={()=>runtime.act(()=>c.reportQuest(id,host),'已交付，报酬已收入行囊。')}>交付委托</button>:['active','ready'].includes(st)?<button disabled={view.campaign?.trackedQuest===id} onClick={()=>c.trackQuest(id)}>{view.campaign?.trackedQuest===id?'正在追踪':'追踪委托'}</button>:null}
 {routeAtDesk&&<button type="button" className="small" data-quest-route={id} aria-label={'查看「'+q.title+'」的远征'} onClick={()=>runtime.openMap(q.dungeon)}>查看远征</button>}
 </article>;
}
function Dialogue({id,view}:{id:string;view:UiState}){
 const c=runtime.campaign!,s=view.campaign!,n=content.npcs[id];const [topic,setTopic]=useState<{index:number;greeting:string}|null>(null);
 const qs=Object.values(content.quests).filter(q=>q.town===s.town&&(id==='board'?q.side:q.host===id)&&c.missionStatus(q.id)!=='locked');
 if(id==='inn')return <div className="inn-panel"><span className="eyebrow">{c.currentTown().inn}</span><h2>让盔甲先坐一会儿。</h2><p>{c.townNews()}</p><p>在余火旁歇息，补满生命、气力、星辉与圣露。</p><button className="primary" onClick={()=>{runtime.route();runtime.toast('余火温热，圣露已补满。');}}>歇息后起身</button><button onClick={()=>runtime.openPanel('lore')}>听一听城里的故事</button></div>;
 if(id==='board')return <div className="quest-list"><p className="muted">{c.currentTown().guild} · 失物、归途与未了的承诺。</p>{qs.map(q=><QuestCard key={q.id} id={q.id} host="board" view={view}/>)}{!qs.length&&<p>暂时没有新的委托。先听听驻地负责人的消息。</p>}</div>;
 if(!n)return null;
 const topics=n.dialogue?.topics.filter(t=>!t.requiresBoss||s.defeated.includes(t.requiresBoss))||[],chosen=s.flags['choice_'+id],reply=n.branches?.find(b=>b.id===chosen);
 const {greeting:chapterLine,destination}=c.chapterDialogue(id);
 const greeting=chapterLine||n.classDialogues?.[s.classId]?.greeting||n.dialogue.greeting;
 const selected=topic?.greeting===greeting?topic.index:-1;
 const main=c.nextMainQuest();
 if(main)qs.sort((a,b)=>Number(b.id===main.id)-Number(a.id===main.id));
 return <div className="dialogue-layout"><aside><span className="eyebrow">{n.title}</span><h2>{n.name}</h2><p className="spoken">“{selected>=0?topics[selected]?.text:greeting}”</p>{reply&&<p className="reply">{reply.response}</p>}<div className="topic-list">{topics.map((t,i)=><button key={i} className={selected===i?'selected':''} onClick={()=>setTopic({index:i,greeting})}>{t.title}</button>)}</div>{id==='scribe'&&s.town==='greyharbor'&&view.focused&&view.panels.at(-1)?.kind==='dialogue'&&<BellLesson/>}<div className="npc-services">{destination&&<button className="primary" data-chapter-travel={destination.id} onClick={()=>runtime.followChapter(destination.id)}>前往{content.towns[destination.town].name} · 找{content.npcs[destination.host].name}</button>}{n.shop&&<button onClick={()=>runtime.openPanel('shop',id)}>{id==='smith'?'锻造与装备':'交易'}</button>}{id==='mentor'&&<><button onClick={()=>runtime.openPanel('skills')}>研习传承</button><button onClick={()=>runtime.openPanel('classes')}>切换职业</button><button onClick={()=>runtime.startTraining(s.classId)}>独立演武场</button></>}{id==='keeper'&&<button onClick={()=>runtime.openPanel('lore')}>无王之书</button>}{id==='keeper'&&c.missionStatus('q6')==='complete'&&<button className="primary" onClick={()=>runtime.openPanel('ending')}>{s.ending?'回看结局':'走向环心'}</button>}{id==='wanderer'&&<button disabled={!!s.claims.names||!n.sideQuest?.requires.every(v=>s.defeated.includes(v))} onClick={()=>runtime.act(()=>c.claimNames(),'那些名字被留在了册页上。')}>交还寻名册</button>}</div></aside><section className="dialogue-quests">{id==='keeper'&&<RootImprintChoice/>}{qs.map(q=><QuestCard key={q.id} id={q.id} host={id} view={view}/>)}{!chosen&&n.branches?.filter(b=>!b.requiresBoss||s.defeated.includes(b.requiresBoss)).map(b=><button className="story-choice" key={b.id} onClick={()=>runtime.act(()=>c.replyToNPC(id,b.id))}>{b.label}</button>)}{!qs.length&&<p className="muted">这里的故事会随着旅途变化。</p>}</section></div>;
}
function Journal({view}:{view:UiState}){return <div className="quest-list journal-list">{Object.values(content.quests).map(q=><QuestCard key={q.id} id={q.id} view={view}/>)}</div>;}
function Shop({id,view}:{id:string;view:UiState}){
 const c=runtime.campaign!,s=view.campaign!,npc=content.npcs[id];return <div className="shop-content"><div className="shop-heading"><p>{npc?.name} · <strong>{num(s.runes)} 烬魂</strong></p><span>余铁碎片 {s.inventory.forge_shard||0}</span></div>{id==='smith'&&<><h3>温锻与养护</h3><div className="forge-grid">{(['weapon','armor','flask'] as ForgeKind[]).map(k=><article key={k}><h4>{{weapon:'武器温锻',armor:'护甲加固',flask:'圣露调和'}[k]} +{s.forge[k]}</h4><p>{{weapon:'提升当前职业武器的攻击力。',armor:'提升共享护甲的防御。',flask:'提升每次饮用的恢复量。'}[k]}</p><button disabled={s.runes<c.forgeCost(k)} data-upgrade={k} onClick={()=>runtime.act(()=>c.upgrade(k),'锻造完成。')}>{c.forgeCost(k)} 烬魂</button></article>)}</div><h3>有来处的装备</h3><div className="recipe-list">{Object.values(content.recipes).map(r=><article key={r.id}><div><h4>{r.title}</h4><p>{r.description}</p><small>{r.shards} 余铁 · {r.runes} 烬魂 · 击败 {content.bosses[r.requiresBoss]?.name}</small></div><button disabled={!!s.claims['craft:'+r.id]||!s.defeated.includes(r.requiresBoss)||(s.inventory.forge_shard||0)<r.shards||s.runes<r.runes} onClick={()=>runtime.act(()=>c.craft(r.id),'装备已放入行囊。')}>{s.claims['craft:'+r.id]?'已制成':'锻造'}</button></article>)}</div></>}<h3>货架</h3><div className="shop-items">{npc?.shop?.map(key=>{const it=content.items[key],price=c.price(key,id),locked=!!it.requiresBoss&&!s.defeated.includes(it.requiresBoss);return <article key={key}><div><h4>{it.name}</h4><p>{it.description}</p><small>{locked?'需要击败 '+content.bosses[it.requiresBoss!]?.name:'已持有 '+(s.inventory[key]||0)}</small></div><button disabled={locked||s.runes<price||it.effect==='flask'&&s.maxFlasks>=7} data-buy={key} onClick={()=>runtime.act(()=>c.buy(key,id),'购入 '+it.name)}>{price} 烬魂</button></article>;})}</div><button className="text-button" onClick={()=>runtime.openPanel('inventory')}>整理装备与出售物品</button></div>;
}
function Lore({view}:{view:UiState}){
 const c=runtime.campaign!,s=view.campaign!;return <div className="lore-content"><p className="lore-lead">王死了，替他作主的誓约仍在。你要穿过六处执念，把每个人的名字带回城里。</p>{content.chronicles.map(ch=>{const locked=!!ch.requiresBoss&&!s.defeated.includes(ch.requiresBoss),choice=s.flags['chronicle_'+ch.id];return <article className="chronicle" key={ch.id}><span className="eyebrow">{content.regions[ch.region]?.name} · {locked?'未抵达':'旅途片段'}</span><h3>{ch.title}</h3>{locked?<p>前路还有尚未归来的消息。</p>:<>{ch.lines.map((l,i)=><p key={i}><b>{l.speaker}</b>　{l.text}</p>)}{choice?<p className="reply">{ch.choices.find(v=>v.id===choice)?.answer}</p>:<div className="story-choices">{ch.choices.map(v=><button key={v.id} onClick={()=>runtime.act(()=>c.resolveChronicle(ch.id,v.id))}>{v.label}</button>)}</div>}<small>{ch.codex}</small></>}</article>;})}<h3>执誓者</h3><div className="bestiary">{Object.values(content.bosses).map(b=><article key={b.id}><h4>{b.name}</h4><p>{b.lore||b.description||b.intro}</p><small>{b.counter}</small></article>)}</div></div>;
}
function Ending({view}:{view:UiState}){
 const c=runtime.campaign!,chosen=view.campaign?.ending;
 const [preview,setPreview]=useState<string|null>(null);
 return <div className="ending-content">{chosen?
  <><span className="eyebrow">{content.endings[chosen].subtitle}</span><h2>{content.endings[chosen].title}</h2>
   {c.epilogue().map((t,i)=><p key={i}>{t}</p>)}</>:
  <EndingChoice preview={preview} onPreview={setPreview}
   onConfirm={id=>runtime.act(()=>c.chooseEnding(id))}/>}
 </div>;
}
function Classes({view}:{view:UiState}){return <div className="class-service">{Object.values(content.classes).map(c=><article key={c.id}><h3>{c.name}</h3><p>{c.description}</p><button disabled={view.campaign!.classId===c.id||view.campaign!.route!=='town'} onClick={()=>{if(runtime.campaign?.switchClass(c.id))runtime.route();}}>{view.campaign!.classId===c.id?'当前传承':'接过这份传承'}</button></article>)}<p className="muted">两个职业的技能、悟点、武器与三套装配分别保存。</p></div>;}
function Route({view}:{view:UiState}){
 const c=runtime.campaign!,d=c.currentDungeon(),run=view.campaign?.run;if(!d||!run)return <p>城镇中可按 Tab 选择远征。</p>;
 return <div className="route-content"><h2>{d.name}</h2><p>{d.hook}</p><div className="room-route">{d.rooms.map(r=><article key={r.key} className={r.key===run.room?'selected':run.visited.includes(r.key)?'visited':''}><span>{r.key===run.room?'当前位置':run.visited.includes(r.key)?'已到访':r.optional?'可选支路':'未到访'}</span><h3>{r.name}</h3><p>{r.chief?'执誓者据守':r.feature}</p><small>{r.exits.length?'通往 '+r.exits.map(k=>d.rooms.find(v=>v.key===k)?.name).join(' / '):'远征终点'}</small></article>)}</div><p className="muted">清理敌人并完成房间目标后，走进亮起的门自动前进。岔路由你选择，靠近出口也可按 E。</p></div>;
}
function IceChargeHelp({view}:{view:UiState}){
 const s=view.campaign;
 if(!s||s.classId!=='swordsman'||view.training)return null;
 const preparing=view.scene==='Town'&&s.route==='town'&&s.town==='frostwatch'&&s.quests.q3==='complete';
 const facingBoar=view.scene==='Dungeon'&&s.route==='dungeon'&&view.combat?.enemies.some(e=>e.definitionId==='icecharger'&&!e.dead);
 if(!preparing&&!facingBoar)return null;
 return <section className="journey-lessons" data-encounter-help="ice-charge-riposte" aria-label="裂冰奔兽：剑士反击">
  <h3>裂冰奔兽 · 招架反击 <small>剑士应对</small></h3>
  <p>面对裂冰奔兽，用左 Shift 架住冲锋。先站到能碰到它的位置，招架成功后及时按 J 反击。</p>
 </section>;
}

function Help({view}:{view:UiState}){
 const state=view.campaign,done=state?.tutorial||[],hero=state?.classId;
 const book=state?.books.mage,needle=hero==='mage'&&book?boundSkillKey(book,'rime_bolt'):null;
 const spark=hero==='mage'&&book?boundSkillKey(book,'spark_chain'):null;
 const swordKeys=[
  ['J','点按立即出刀；续按蓄力，松开出重斩或剑潮。第四刀可挑空'],
  ['双击 A / D，再按 J','奔跑中的踏云穿'],
  ['空中按住 J','坠星下劈'],
 ];
 const mageKeys=[
  ['J','点按火、冰、雷三连法弹；继续按住蓄光束，松手发射'],
  ...(needle?[[needle,'凝霜针 · 按实际纵深发射，命中留霜标']]:[]),
 ];
 const keys=[
  ['W A S D','走位 · W/S 只用于纵深'],
  ...(hero==='swordsman'?swordKeys:hero==='mage'?mageKeys:[]),
  ['鼠标右键','直接蓄力，不先出轻击'],
  ['K / L','跳跃 / 闪避'],
  ['左 Shift','剑士招架 / 法师折镜'],
  ['U I O P / 空格','普通技能 / 觉醒'],
  ['Q / E','饮用圣露 / 交互'],
  ['Tab / B / N / Esc','地图 / 行囊 / 传承 / 暂停'],
 ];
 return <div className="help-content">
  <IceChargeHelp view={view}/>
  <div className="key-guide" data-class-controls={hero}>
   {keys.map(([key,text])=><div key={key}><kbd>{key}</kbd><span>{text}</span></div>)}
  </div>
  <div className="combat-advice">
   <h3>先打赢一拍</h3>
   {hero==='swordsman'&&<p>先走到够得着的距离并对齐脚下纵深，J 命中再接招。第四刀实际挑起后按 K 追跳，点按 J 空连；按住 J 结束空连并下劈。</p>}
   {hero==='mage'&&needle&&spark&&<p>{needle} 凝霜针先留霜标，再接 {spark} 叩星电可跨更远一跳。普攻冰弹只减速，不能替代这个霜标。</p>}
   <p>弓手已经放箭，就向上或向下换道，再上前。不要用同一套招式硬顶敌人的起手；首领仪式另有具体提示。</p>
  </div>
  <section className="journey-lessons">
   <h3>行路记录 <small>{content.tutorial.filter(t=>done.includes(t.id)).length} / {content.tutorial.length}</small></h3>
   <p>记录正式旅途中已经完成的操作；所有说明随时可以回看。</p>
   {content.tutorial.map(t=><article key={t.id} className={done.includes(t.id)?'done':''}><b>{done.includes(t.id)?'✓':'○'} {t.title}</b><p>{t.text}</p></article>)}
  </section>
 </div>;
}
