import type {Campaign} from '../domain/Campaign';

const modes=[{id:'full',label:'完整',effects:true},{id:'reduced',label:'简化',effects:false}] as const;

export function SkillEffectsSettings({campaign,preview}:{campaign:Campaign;preview:boolean}){
 const full=campaign.state.settings.effects;
 return <div style={{gridColumn:'1 / -1',display:'grid',rowGap:6}}>
  <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
   <strong>技能特效</strong>
   <div role="group" aria-label="友方技能特效" style={{display:'flex',gap:5}}>
    {modes.map(({id,label,effects})=><button key={id} type="button" className={full===effects?'primary small':'small'}
     data-effect-choice={id} aria-pressed={full===effects}
     onClick={()=>{if(campaign.state.settings.effects!==effects)campaign.setSettings({effects});}}>{label}</button>)}
   </div>
  </div>
  <small className="muted" role="status" data-skill-effects={full?'full':'reduced'} style={{lineHeight:1.4}}>
   {full?'完整：显示技能轨迹与粒子。':'简化：省去多数友方轨迹和粒子，敌招预警仍显示。'}
   {'减轻闪光独立设置。'}
   {preview?' 演武调整不写入正式档。':campaign.state.route==='town'?' 城镇没有目标，可去演武场看命中特效。':''}
  </small>
 </div>;
}
