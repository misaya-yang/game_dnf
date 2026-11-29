import {content} from '../../data/content';
import type {CombatEvent,EnemySpawn} from '../../shared/types';

export const lightChainGuard='chain-shield';
export const lightChainSpawns=():EnemySpawn[]=>[
 {id:lightChainGuard,definition:content.enemies.rootguard,x:416,y:445,pack:0}
];

const names=['探锋','回刃','贯步','挑烬','回环','断誓'];
type Beat='idle'|'ready'|'active'|'hit'|'guard'|'break'|'miss'|'cut';
const mark:Record<Beat,string>={idle:'·',ready:'起',active:'出',hit:'中',guard:'挡',break:'破',miss:'空',cut:'断'};
/** Practice only. World damage and chain authority never consult this tape. */
export class LightChainPractice{
 beats:Beat[]=Array(6).fill('idle');
 damage=0;
 previous='';
 private next=0;
 private open=-1;
 constructor(private readonly target=lightChainGuard){}
 private line(){
  return this.beats.map((b,i)=>names[i]+' '+mark[b]).join('　')+'　实伤 '+this.damage;
 }
 text(){
  return ['六段轻击 · 走近缠根骑士，连按或长按轻击 · T 复位',this.line(),
    ...(this.previous?['上轮　'+this.previous]:[])].join('\n');
 }
 consume(events:readonly CombatEvent[]):boolean{
  let dirty=false;
  for(const e of events){
   if(e.actorId!=='player')continue;
   const n=Number(/^ground_([1-6])$/.exec(e.moveId??'')?.[1])-1;
   if(e.type==='action'&&e.phase==='start'){
    if(n===0){
     if(this.next>0)this.previous=this.line();
     this.beats=Array(6).fill('idle');this.damage=0;this.next=0;
    }
    if(n===this.next){
     this.beats[n]='ready';this.open=n;this.next=n+1;dirty=true;
    }else {
     // Inserting a skill/pivot/riposte isn't the pure six-light attempt.
     // Continuing from a later ordinal must not create a new apparent chain.
     this.open=-1;this.next=this.next>0?6:0;
    }
    continue;
   }
   if(n<0||!Number.isFinite(n)||n!==this.open)continue;
   const b=this.beats[n];
   if(e.type==='hit'&&e.targetId===this.target&&e.data?.secondary!==true&&(e.amount??0)>0){
    this.beats[n]=e.data?.earnedBreak===true||e.data?.impact==='break'?'break':
      e.data?.blocked===true?'guard':'hit';
    this.damage+=e.amount!;dirty=true;
   }else if(e.type==='action'){
    if(e.phase==='strike'&&b==='ready'){this.beats[n]='active';dirty=true;}
    else if(['end','cancel','withdraw','interrupted','jump','parry'].includes(e.phase??'')){
     if(b==='ready'||b==='active'){
      this.beats[n]=b==='active'&&e.phase!=='interrupted'?'miss':'cut';dirty=true;
     }
     this.open=-1;
    }
   }
  }
  return dirty;
 }
}
