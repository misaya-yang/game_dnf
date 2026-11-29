import {content} from '../data/content';

export const ULTIMATE_SLOT=4;
export const SKILL_SLOT_COUNT=5;

export function acceptsSkill(slot:number,id:string|null){
  return Number.isInteger(slot)&&slot>=0&&slot<SKILL_SLOT_COUNT&&
    (id===null||content.skills[id]?.kind==='active'&&Boolean(content.skills[id].ultimate)===(slot===ULTIMATE_SLOT));
}

export function migrateSkillSlots(input:readonly unknown[],learned:Readonly<Record<string,number>>):Array<string|null>{
  const seen=new Set<string>();
  const valid=(value:unknown)=>{
    if(typeof value!=='string'||!learned[value]||content.skills[value]?.kind!=='active'||seen.has(value))return null;
    seen.add(value);return value;
  };
  const ordered=input.map(valid);
  // Once written as a 4+1 bar, empty ordinary slots remain intentional.
  if(input.length===SKILL_SLOT_COUNT&&ordered.every((id,i)=>acceptsSkill(i,id)))return ordered;
  const ordinary=ordered.filter((id):id is string=>!!id&&!content.skills[id].ultimate).slice(0,ULTIMATE_SLOT);
  const ultimate=ordered.find(id=>id!==null&&content.skills[id].ultimate)??null;
  return [...ordinary,...Array<string|null>(ULTIMATE_SLOT-ordinary.length).fill(null),ultimate];
}
