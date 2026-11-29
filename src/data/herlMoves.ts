import type {BossGraph,GraphBeat} from '../game/ai/BossMoveGraph';

const cut=(id:string,pose:GraphBeat['pose'],windup:number,range:number,damage:number,
  options:Partial<GraphBeat>={}):GraphBeat=>({id,pose,windup,range,damage,depth:39,active:.15,recovery:.24,attack:'melee',...options});
const moves:BossGraph['moves']=[
  {id:'chop_triple',name:'断木三连',phases:[1],starts:'sweep',window:[0,285],cooldown:4.4,weight:4,reacts:'dodged-twice',beats:[
    cut('sweep','sweep',.55,178,25,{recovery:.10,next:[{to:'return'}]}),
    cut('return','return',.35,160,22,{recovery:.08,next:[{to:'hold_long',when:'dodged-twice'},{to:'lift',when:'last-hit'},{to:'hold_short'}]}),
    cut('lift','lift',.46,144,26,{recovery:.78,missRecovery:.88}),
    cut('hold_short','overhead',.50,165,31,{recovery:.7,missRecovery:1}),
    cut('hold_long','overhead',.90,176,32,{recovery:.7,missRecovery:1})]},
  {id:'root_lunge',name:'深根突刺',phases:[1,2],starts:'lunge',window:[0,640],cooldown:4.8,weight:2.3,reacts:'heal-near',beats:[
    cut('lunge','lunge',.50,430,28,{attack:'charge',active:.46,move:400,recovery:.60,missRecovery:.60})]},
  {id:'spike_eruption',name:'根刺破土',phases:[1],starts:'cracks',window:[135,1000],cooldown:6.1,weight:2,beats:[
    cut('cracks','root-cast',.80,1000,21,{attack:'slam',radius:104,recovery:1.02,footprint:'tracking-cracks',unparryable:true})]},
  {id:'armor_charge',name:'朽甲冲锋',phases:[1],starts:'brace',window:[106,710],cooldown:6.0,weight:1.5,beats:[
    cut('brace','brace',.60,640,33,{attack:'charge',active:.72,move:570,recovery:.72,wallRecovery:1.20})]},
  {id:'rootwarden-rite',name:'同根借寿',phases:[1,2],starts:'root',window:[0,1200],cooldown:14,weight:.8,beats:[
    cut('root','root-cast',1.15,1250,26,{attack:'ritual',depth:120,active:3.56,recovery:.94,mechanic:'root'})]},
  {id:'root_feint',name:'劈枝试探',phases:[1],starts:'low',window:[0,245],cooldown:5.0,weight:2.3,beats:[
    cut('low','return',.44,142,20,{recovery:.09,next:[{to:'far',when:'last-hit'},{to:'near',when:'near'},{to:'far'}]}),
    cut('near','lift',.35,138,21,{recovery:.10,next:[{to:'cover'}]}),
    cut('far','lunge',.50,230,18,{attack:'charge',move:180,active:.28,recovery:.09,next:[{to:'cover'}]}),
    cut('cover','overhead',.67,173,27,{recovery:.66,missRecovery:.96})]},
  {id:'root_flail',name:'根须连枷',phases:[2],starts:'open',window:[0,442],cooldown:7.4,weight:4.4,reacts:'dodged-twice',beats:[
    cut('open','sweep',.45,175,24,{recovery:.08,next:[{to:'return'}]}),
    cut('return','return',.35,162,22,{recovery:.08,next:[{to:'third_late',when:'dodged-twice'},{to:'third'}]}),
    cut('third','overhead',.64,188,27,{recovery:.08,next:[{to:'lift'}]}),
    cut('third_late','overhead',.92,185,29,{recovery:.08,next:[{to:'lift'}]}),
    cut('lift','lift',.38,151,25,{recovery:.10,next:[{to:'end_late',when:'last-hit'},{to:'end'}]}),
    cut('end','brace',.68,190,32,{recovery:.90,missRecovery:.90}),
    cut('end_late','brace',.92,195,33,{recovery:.90,missRecovery:.90})]},
  {id:'thorn_crown',name:'万棘加冕',phases:[2],starts:'crown',window:[0,480],cooldown:7.4,weight:2.0,beats:[
    cut('crown','crown',.82,430,33,{attack:'ring',radius:305,active:.65,recovery:.80,footprint:'crown-gaps',unparryable:true})]},
  {id:'hungry_roots',name:'饥根群生',phases:[2],starts:'summon',window:[0,1100],cooldown:12,weight:1.6,beats:[
    cut('summon','root-cast',.88,1100,0,{attack:'summon',active:.25,recovery:1.0,summon:'thornhound',count:2})]},
  {id:'grab',name:'擒抱',phases:[2],starts:'reach',window:[0,198],cooldown:5.8,weight:1.8,beats:[
    cut('reach','snare',.63,135,34,{recovery:.70,missRecovery:1.0,footprint:'throw',unparryable:true})]},
  {id:'dry_bough',name:'枯枝回扫',phases:[2],starts:'rake',window:[0,252],cooldown:5.3,weight:2.4,beats:[
    cut('rake','return',.41,158,22,{recovery:.1,next:[{to:'chase',when:'last-hit'},{to:'rise'}]}),
    cut('rise','lift',.36,138,22,{recovery:.08,next:[{to:'finish'}]}),
    cut('chase','lunge',.52,222,24,{attack:'charge',active:.34,move:190,recovery:.11,next:[{to:'finish'}]}),
    cut('finish','overhead',.60,202,32,{recovery:.82,missRecovery:1.1})]},
];
export const herlGraph:BossGraph={transition:1.5,executeTime:1.18,moves};
