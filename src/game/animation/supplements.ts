import sawyer from '../../../assets/sprites_v2/toll_sawyer/supplement-v21.json';
import ranged from '../../../assets/sprites_v2/ranged/supplement-v21.json';
import shield from '../../../assets/sprites_v2/shield/supplement-v21.json';
import rootwarden from '../../../assets/sprites_v2/rootwarden/supplement-v21.json';
import charger from '../../../assets/sprites_v2/charger/supplement-v21.json';
import melee from '../../../assets/sprites_v2/melee/supplement-v21.json';
import rootnode from '../../../assets/sprites_v2/rootnode/supplement-v21.json';
import sword from '../../../assets/sprites_v2/hero_sword/supplement-v21.json';
import mage from '../../../assets/sprites_v2/mage/supplement-v21.json';
import type { Supplement } from './rigSheets';

export const supplements = { hero_sword: sword, mage, charger, melee, rootnode, ranged, shield, rootwarden, toll_sawyer: sawyer } as unknown as Record<string, Supplement>;
