import type {SkillDefinition} from '../../shared/types';

/** The resource ledger is shared with the hotbar, which never gates input itself. */
export function skillCost(skill:SkillDefinition,groundConfirm=false):{kind:'mana'|'stamina';amount:number}{
 if(skill.classId==='mage')return {kind:'mana',amount:skill.mana??12};
 return {kind:'stamina',amount:(skill.stamina??15)-(skill.id==='cinder_slash'&&groundConfirm?3:0)};
}
