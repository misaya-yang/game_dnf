export type Intent = 'light' | 'heavy' | 'skill' | 'jump' | 'dodge' | 'parry' | 'drink';
export const CHARGE_SECONDS=.82, CHARGED_RATIO=.40/CHARGE_SECONDS, CHARGE_BRANCH_SECONDS=.08;
export type MotionFamily = 'light' | 'heavy' | 'cast' | 'defense' | 'drink' | 'charge';
export type BladeShape = 'cut' | 'back' | 'thrust' | 'rise' | 'wheel' | 'heavy' | 'fall';

export interface Motion {
  id: string; name: string; family: MotionFamily;
  startup: number; active: number; recovery: number;
  reach: number; lane: number; travel: number; power: number; poise: number; knock: number;
  blade?: BladeShape; launch?: number; slam?: boolean; landing?: boolean; heavyContact?: boolean;
}
const authored = (id: string, name: string, blade: BladeShape, startup: number, active: number,
  recovery: number, reach: number, lane: number, travel: number, power: number, poise: number, knock: number,
  extra: Partial<Motion> = {}): Motion =>
  ({id,name,family:'light',blade,startup,active,recovery,reach,lane,travel,power,poise,knock,...extra});

export const groundChain = [
  authored('ground_1','探锋','cut',.050,.078,.135,113,29,16,.93,13,23),
  authored('ground_2','回刃','back',.053,.083,.145,130,36,9,1.04,16,16),
  authored('ground_3','贯步','thrust',.096,.094,.165,147,26,43,1.18,20,71),
  authored('ground_4','挑烬','rise',.110,.102,.15,122,34,17,1.09,23,24,{launch:410}),
  authored('ground_5','回环','wheel',.070,.112,.16,148,38,22,1.20,21,34),
  authored('ground_6','断誓','heavy',.157,.116,.25,152,34,33,1.53,54,245,{slam:true,heavyContact:true})
];
export const airChain = [
  authored('air_1','飞切','cut',.063,.072,.13,125,34,21,1.03,15,26,{launch:165}),
  authored('air_2','折翼','back',.074,.076,.14,140,35,16,1.17,19,32,{launch:195}),
  authored('air_3','坠星','fall',.072,.088,.18,142,38,16,1.47,35,160,{landing:true,slam:true,heavyContact:true})
];
export const forms = {
  stance:authored('stance_draw','抱锋快拔','cut',.056,.091,.21,137,37,34,1.17,34,55,{family:'heavy'}),
  heel:authored('heel_break','踏盾踢','heavy',.128,.071,.245,98,23,10,1.00,66,122,{family:'heavy',heavyContact:true}),
  lunge:authored('sword_lunge','踏云穿','thrust',.086,.09,.16,143,26,90,1.28,26,67),
  pivot:authored('sword_pivot','回身摘灯','back',.078,.098,.16,139,36,20,1.21,26,65),
  rise:authored('sword_rise','揽月挑','rise',.098,.09,.16,132,34,23,1.17,30,14,{launch:495}),
  draw:authored('sword_draw','流光拔剑','cut',.060,.085,.14,149,35,45,1.50,36,99),
  aerial:authored('sword_crosswind','穿云折','thrust',.065,.085,.13,134,31,65,1.18,22,31,{launch:170}),
  heavy:authored('sword_heavy','压锋断石','heavy',.148,.10,.22,151,36,43,1.87,61,183,{family:'heavy'})
};
export function castMotion(id:string,name:string,startup:number,active:number,recovery:number):Motion {
  return {id,name,family:'cast',startup,active,recovery,reach:0,lane:0,travel:0,power:1,poise:0,knock:0};
}
export const lengthOf=(m:Motion)=>m.startup+m.active+m.recovery;
export const activeEnd=(m:Motion)=>m.startup+m.active;
export const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));
export function rootAt(m:Motion,elapsed:number,windBack=0):number{
  if(!m.travel)return 0;
  // The short A/D+I thrust carries its blade through the advance, rather
  // than spending its reach walking past a close target before steel is live.
  const press=m.id==='sword_lunge'?.32:m.id==='moon_thrust'||m.id==='ashen_step'?.08:m.blade==='thrust'?.82:m.blade==='heavy'?.26:.58;
  if(elapsed<m.startup){
    const t=clamp(elapsed/Math.max(.001,m.startup),0,1);
    const ordinary=m.travel*(press*t*t-(m.blade==='heavy'?.09:0)*Math.sin(t*Math.PI));
    if(!windBack)return ordinary;
    const u=t<.42?t/.42:(1-t)/.58;
    // Load the heel before the downstroke. The added offset is gone before
    // the active interval, so the original contact arc and recovery remain.
    return ordinary-windBack*u*u*(3-2*u);
  }
  const t=clamp((elapsed-m.startup)/Math.max(.001,m.active),0,1);
  return m.travel*(press+(1-press)*t*(2-t));
}

// 秒数以动作的有效帧起点为基准，命中提前开放衔接，空挥必须承担收招。
const cancelTable:Record<'light'|'heavy'|'cast',Record<'chain'|'escape'|'drink',readonly [number,number]>>={
  light:{chain:[.069,.142],escape:[.030,.108],drink:[.085,.158]},
  heavy:{chain:[.102,.193],escape:[.078,.165],drink:[.124,.20]},
  cast:{chain:[.095,.153],escape:[.075,.137],drink:[.114,.168]}
};
export function canCancel(m:Motion,elapsed:number,hit:boolean,intent:Intent,canChase:boolean):boolean{
  if(m.family==='charge')return (intent==='dodge'||intent==='parry'||m.id==='sword_charge'&&intent==='light')&&elapsed>=CHARGE_BRANCH_SECONDS;
  if(m.family==='defense')return m.id==='dodge'&&intent==='light'&&elapsed>=.26;
  if(m.family==='drink'||elapsed<m.startup)return false;
  if(intent==='jump')return canChase&&hit;
  if(m.id==='stance_draw'){
    const since=elapsed-m.startup;
    if(!hit)return since>=m.active+m.recovery-.025; // Commit to the miss; no mash-based escape.
    if(intent==='light'||intent==='skill')return since>=.072;
  }
  const lane=intent==='drink'?'drink':intent==='dodge'||intent==='parry'?'escape':'chain';
  const weight=m.heavyContact&&lane==='chain'?(hit?.035:.055):0;
  const lightOnHit=hit&&lane==='chain'&&intent==='light'
    ? ({ground_1:.050,ground_2:.050,ground_3:.075,ground_4:.085,ground_5:.064} as Record<string,number>)[m.id]
    : undefined;
  const after=(lightOnHit??cancelTable[m.family][lane][hit?0:1])+weight;
  return elapsed>=m.startup+after;
}
