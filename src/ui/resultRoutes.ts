import {content} from '../data/content';
import type {Campaign} from '../domain/Campaign';
import {ROOT_IMPRINTS} from '../domain/progression';
import type {RunResult} from '../domain/types';

type Destination={title:string;detail:string};
export interface ResultRoutes{town:Destination;retry:Destination;retryAllowed:boolean;difficulty:string;firstTaken:boolean}

export function resultRoutes(c:Campaign,r:RunResult):ResultRoutes{
 const status=c.missionStatus(r.mission),q=content.quests[r.mission],host=content.npcs[q.host].name;
 const ready=status==='ready',won=r.reason==='victory',run=c.state.run;
 const retryAllowed=run?.id===r.runId&&run.dungeon===r.dungeon&&c.canEnter(r.dungeon);
 const firstTaken=c.state.claims['first:'+r.dungeon]===true;
 const town:Destination=ready?{
  title:'推进剧情',detail:r.dungeon==='rootcourt'?'向璃灯交付根誓印，开放去灰港的船。'
   :r.dungeon==='belltower'?'向弦生交付声誓印，解封通往沉月水都的水路。':'找'+host+'交付「'+q.title+'」。'
 }:status==='complete'?{
  title:'委托已交付',detail:'不必再交一次。回城整备，从舆图选下一站。'
 }:{
  title:'回城整备',detail:!won?'已获物品保留。整备后可继续当前委托。':'回城找'+host+'确认远征委托。'
 };
 let retry:Destination={title:'重开本次远征',detail:'保留现有收获，从入口重新开始。'};
 if(r.dungeon==='rootcourt'){
  const rescued=c.seventhLampHome(),imprint=ROOT_IMPRINTS.find(o=>o.id===c.rootImprint());
  if(imprint)retry={title:'试'+imprint.name,detail:rescued
   ?'拾炭小径有双怪同阵；树洞只剩伏兵，不再护送。'
   :'拾炭小径有双怪同阵；炭窑下门仍可去救小禾。'};
  else if(!rescued)retry={title:won||ready||status==='complete'?'补救援支路':'再闯缠根庭院',detail:'炭窑下门可以接小禾；护送后还要击败赫尔。'};
  else if(firstTaken)retry={title:'练一轮新打法',detail:r.first&&c.rootImprintOptions().length
   ?'先在这里选刻印，再回拾炭小径试。小禾不再需要护送。'
   :'可找璃灯选刻印后再试。小禾已到家，不再护送。'};
 }
 if(r.dungeon==='belltower'){
  if(c.bellRollRecovered())retry={
   title:won||ready||status==='complete'?'再练钟圣错拍':'再去取声誓印',
   detail:'原页已保留，不会重发。也可走墓市上门的回廊。'
  };
  else retry={
   title:won||ready||status==='complete'?'补取第十三响原页':'再闯哑钟圣堂',
   detail:'封蜡墓市下门通铅封衣室。不拿原页也能交主线。'
  };
 }
 if(!retryAllowed)retry={title:'当前不能重开',detail:'先回城找'+host+'确认「'+q.title+'」。'};
 return {town,retry,retryAllowed,difficulty:content.difficulties[run?.difficulty??c.state.difficulty].name,firstTaken};
}
