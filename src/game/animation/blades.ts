import { content } from '../../data/content';
import { airChain, forms, groundChain, type BladeShape } from '../combat/motions';

interface Blade {blade:BladeShape;reach:number;heavy:boolean}
const blades=new Map<string,Blade>();
for(const m of [...groundChain,...airChain,...Object.values(forms)]){
  if(m.blade)blades.set(m.id,{blade:m.blade,reach:m.reach,heavy:m.family==='heavy'||!!m.heavyContact});
}
for(const skill of Object.values(content.skills)){
  if(skill.effect==='thrust')blades.set(skill.id,{blade:'thrust',reach:122,heavy:false});
  else if(skill.effect==='launch'||skill.effect==='slash')blades.set(skill.id,{
    blade:skill.effect==='launch'?'rise':'cut',reach:skill.range??170,heavy:false
  });
}
export const bladeForMove=(id:string):Blade|undefined=>blades.get(id);
