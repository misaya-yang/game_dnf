import type {EnemyAttackSpec} from '../shared/types';
import type {BeatShape, BossGraph, GraphBeat, GraphMove} from '../game/ai/BossMoveGraph';

type Rhythm = {
  name:string; poses:readonly [BeatShape,BeatShape,BeatShape]; times:readonly [number,number,number];
  range:number; depth:number; step:number;
};
type Cadence = {advance:string; travel:number; chains:readonly [Rhythm,Rhythm]};
const cadences:Record<string,Cadence>={
  bellsaint:{advance:'执绳赶钟',travel:285,chains:[
    {name:'引绳三问',poses:['sweep','return','overhead'],times:[.49,.38,.43],range:169,depth:35,step:91},
    {name:'摆镰截步',poses:['lift','sweep','return'],times:[.61,.43,.37],range:185,depth:41,step:112}]},
  tidalwidow:{advance:'踏浪追舟',travel:325,chains:[
    {name:'退潮拆桨',poses:['return','lunge','lift'],times:[.46,.5,.47],range:155,depth:34,step:142},
    {name:'月钩回船',poses:['sweep','lift','overhead'],times:[.58,.36,.43],range:176,depth:43,step:125}]},
  frostking:{advance:'雪旗下的突阵',travel:355,chains:[
    {name:'折戟列阵',poses:['brace','sweep','overhead'],times:[.72,.53,.57],range:199,depth:42,step:122},
    {name:'白旗折返',poses:['overhead','return','lift'],times:[.64,.46,.52],range:187,depth:39,step:117}]},
  sunbeast:{advance:'逐影扑袭',travel:390,chains:[
    {name:'踏炉撕咬',poses:['brace','lunge','return'],times:[.38,.39,.41],range:142,depth:39,step:165},
    {name:'炽爪折扑',poses:['lift','sweep','overhead'],times:[.44,.36,.42],range:169,depth:44,step:147}]},
  ringless:{advance:'踏过旧影',travel:345,chains:[
    {name:'残誓问剑',poses:['lunge','return','lift'],times:[.48,.36,.46],range:173,depth:38,step:149},
    {name:'镜刃换手',poses:['return','overhead','sweep'],times:[.56,.48,.39],range:191,depth:40,step:105}]}
};
const poses:Record<EnemyAttackSpec['kind'],BeatShape>={
  melee:'sweep',combo:'return',charge:'lunge',slam:'overhead',bolt:'brace',
  beam:'brace',ring:'crown',summon:'root-cast',ritual:'root-cast'
};
function nativeMove(s:EnemyAttackSpec):GraphMove{
  const beat:GraphBeat={...s,id:'entry',attack:s.kind,pose:poses[s.kind],
    windup:s.kind==='ritual'?s.windup:Math.max(.35,Math.min(.9,s.windup)),
    move:s.kind==='charge'?(s.speed??530)*s.active:undefined,
    missRecovery:['charge','melee','combo'].includes(s.kind)?1:undefined,
    unparryable:s.unparryable?true:undefined};
  return {id:s.id,name:s.name,starts:beat.id,phases:s.minPhase===2?[2]:[1,2],
    window:[0,s.range],cooldown:s.cooldown,earliest:s.kind==='ritual'?3.3:0,weight:s.kind==='ritual'?2.8:1.4,beats:[beat]};
}
function chain(id:string,r:Rhythm,damage:number,reactive:boolean):GraphMove{
  const [first,second,third]=r.poses,[lead,turn,end]=r.times;
  const swing=(id:string,pose:BeatShape,windup:number,extra:Partial<GraphBeat>={}):GraphBeat=>({
    id,pose,windup,attack:'melee',range:r.range,depth:r.depth,damage,active:.14,recovery:.13,...extra});
  return {id,name:r.name,phases:[1,2],starts:'lead',window:[0,r.range+115],weight:2.6,cooldown:5.8,
    reacts:reactive?'dodged-twice':undefined,beats:[
      swing('lead',first,lead,{next:[{to:'fold',when:'last-hit'},{to:'fold',when:'near'},{to:'step'}]}),
      swing('fold',second,turn,{next:[{to:'wait',when:'dodged-twice'},{to:'finish'}]}),
      swing('step','lunge',turn,{attack:'charge',active:.27,move:r.step,next:[{to:'wait',when:'dodged-twice'},{to:'finish'}]}),
      swing('finish',third,end,{damage:Math.round(damage*1.2),recovery:.71,missRecovery:.95}),
      swing('wait',third,end+.58,{damage:Math.round(damage*1.2),recovery:.71,missRecovery:1.08})
    ]};
}
export function chapterBossGraph(id:string,attacks:readonly EnemyAttackSpec[]):BossGraph|undefined{
  const c=cadences[id];if(!c)return;
  const damage=Math.round(attacks[0].damage*.68);
  const advance:GraphMove={id:id+'-advance',name:c.advance,starts:'dash',phases:[1,2],window:[0,690],
    weight:1.7,cooldown:5.2,reacts:'heal-near',beats:[
      {id:'dash',attack:'charge',pose:'lunge',range:c.travel,move:c.travel,depth:38,
        damage,windup:.56,active:.40,recovery:.68,missRecovery:.94}
    ]};
  return {transition:1.5,executeTime:1.18,moves:[
    ...attacks.map(nativeMove),advance,
    chain(id+'-cadence',c.chains[0],damage,true),
    chain(id+'-reprise',c.chains[1],damage,false)
  ]};
}
