import {expect,it} from 'vitest';
import {starterSwordRelease} from '../../src/game/vfx/starterSwordPass';
import type {CombatEvent} from '../../src/shared/types';

const event=(type:CombatEvent['type'],moveId:string,phase:string,actorId='player'):CombatEvent=>({id:1,time:1.7,type,actorId,phase,moveId});
it('starter signature requires a real release or authored follow-through, never a preview, cooldown or hit alone',()=>{
 for(const move of ['cinder_slash','sky_break','ashen_step'])expect(starterSwordRelease(event('action',move,'strike'))).toBe(true);
 expect(starterSwordRelease(event('projectile','reed_wave','release'))).toBe(true);
 expect(starterSwordRelease(event('action','reed_wave','strike'))).toBe(false);
 expect(starterSwordRelease(event('action','sky_break','chase'))).toBe(true);
 expect(starterSwordRelease(event('action','ashen_step','volley'))).toBe(true);
 for(const e of [event('action','sky_break','start'),event('action','sky_break','interrupted'),
  event('hit','sky_break','guard'),event('action','ground_1','strike'),event('action','sky_break','strike','first-foe')])
  expect(starterSwordRelease(e)).toBe(false);
});
