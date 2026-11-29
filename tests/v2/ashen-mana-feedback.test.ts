import {expect,it} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {EMPTY_INPUT} from '../../src/shared/types';

it.each(['技能','蓄力'])('空星辉 %s 只提示真实回蓝，不扣冷却或播放假起手',mode=>{
 const game=new CombatSystem({player:currentLoadout(freshState('mage')),width:1280,enemies:[],difficulty:'standard'});
 game.player.mana=0;game.player.statuses.manaDelay=.48;
 game.update(1/60,mode==='技能'?{...EMPTY_INPUT,skill:0}:{...EMPTY_INPUT,heavy:true,heavyPressed:true});
 const events=game.drainEvents();
 expect(events).toContainEqual(expect.objectContaining({type:'message',text:'星辉不足 · 轻击命中可回星辉'}));
 expect(events.some(e=>e.type==='action'&&e.phase==='start')).toBe(false);
 expect(game.player.cooldowns.cinder_bolt??0).toBe(0);
});
