import type {ActorViewState,ZoneViewState} from '../shared/types';
import {currentBellDanger} from '../game/vfx/bellWarning';

export function bossReadout(boss:Pick<ActorViewState,'phase'|'stagger'|'statuses'>,phaseTwo?:string):string{
 if(boss.statuses.opening>0)return '露出破绽 · 现在反击';
 // Brief phase pauses and recoil do not, by themselves, mean the stance broke.
 if(boss.statuses.breakGuard>0&&boss.stagger>0)return '架势崩解 · 抓住反击窗口';
 return boss.phase===2?(phaseTwo||'第二誓相'):'第一誓相';
}

/** Text alternative to the real ground cue. Never predict an earned opening. */
export function bellDirectionReadout(boss:Pick<ActorViewState,'definitionId'|'uid'|'statuses'|'stagger'|'dead'>,
 zones:readonly ZoneViewState[]):string|null{
 if(boss.definitionId!=='bellsaint'||boss.dead||boss.statuses.opening>0||
    (boss.statuses.breakGuard>0&&boss.stagger>0))return null;
 const current=currentBellDanger(zones,boss.uid);
 if(current===undefined)return null;
 const z=zones.find(q=>q.id===current);
 if(!z?.bellRead||z.delay<=0||z.delay>1.25)return null;
 if(z.kind==='ritual-circle')return '内钟 · 离开钟心';
 if(z.kind!=='ritual-ring')return null;
 const name=z.radius===275?'尾钟':'外钟';
 return name+(z.bellRead.eligible?' · 贴近钟心争破绽':' · 避开钟环');
}
