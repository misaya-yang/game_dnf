import {describe,expect,it} from 'vitest';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {currentLoadout,freshState} from '../../src/domain/progression';

describe('physical touchscreen has independent buttons from the keyboard',()=>{
  it.each([
    ['KeyA','TouchLeft','x',-1],['KeyD','TouchRight','x',1],
    ['KeyW','TouchUp','y',-1],['KeyS','TouchDown','y',1],
  ] as const)('%s + %s keeps axis down until both release',(key,touch,axis,value)=>{
    for(const [first,second] of [[key,touch],[touch,key]]){
      const i=new InputController(new EventTarget() as Window);
      i.setKey(first,true);i.setKey(second,true);
      expect(i.sample()[axis]).toBe(value);
      i.setKey(first,false);
      expect(i.sample()[axis]).toBe(value);
      i.setKey(second,false);
      expect(i.sample()[axis]).toBe(0);
      i.dispose();
    }
  });
  it('touch direction lives in the original ordered sword command edge',()=>{
    const i=new InputController(new EventTarget() as Window);
    i.setKey('TouchUp',true);
    i.setKey('TouchHeavy',true);
    i.setKey('TouchUp',false);
    i.setKey('TouchHeavy',false);
    expect(i.sample().events).toEqual([
      {kind:'heavy',slot:null,x:0,y:-1},{kind:'heavy-release',slot:null,x:0,y:0},
    ]);
    i.dispose();
  });
  it('releasing either device alone cannot commit sword charge or use a second light edge',()=>{
    for(const [first,second] of [['KeyI','TouchHeavy'],['TouchHeavy','KeyI']]){
      const i=new InputController(new EventTarget() as Window);
      const s=new CombatSystem({player:currentLoadout(freshState('swordsman')),width:1280,enemies:[],difficulty:'standard'});
      const events:string[]=[];
      const tick=()=>{
        s.update(1/60,i.sample());
        for(const e of s.drainEvents())if(e.type==='action'&&e.actorId==='player'&&e.phase==='start'&&e.moveId)events.push(e.moveId);
      };
      i.setKey(first,true);tick();
      i.setKey(second,true);
      for(let f=0;f<10;f++)tick();
      i.setKey(first,false);
      for(let f=0;f<25;f++)tick();
      expect(events).toEqual(['sword_charge']);
      i.setKey(second,false);tick();tick();
      expect(events).toEqual(['sword_charge','sword_crescent']);
      i.setKey('KeyJ',true);i.setKey('TouchLight',true);
      expect(i.sample().events?.map(e=>e.kind)).toEqual(['light']);
      i.setKey('TouchLight',false);expect(i.sample().light).toBe(true);
      i.setKey('KeyJ',false);expect(i.sample().light).toBe(false);
      i.dispose();s.dispose();
    }
  });
  it('touch interaction and recovery still respond, do not repeat and clear with blur',()=>{
    const ui:string[]=[];
    const i=new InputController(new EventTarget() as Window,v=>ui.push(v));
    i.setKey('TouchInteract',true);i.setKey('KeyG',true);
    i.setKey('TouchJump',true);
    i.setKey('TouchDodge',true);
    i.setKey('TouchParry',true);
    expect(ui).toEqual(['interact']);
    i.setKey('TouchInteract',false);i.setKey('KeyG',false);
    i.setKey('KeyG',true);i.setKey('TouchInteract',true);
    expect(ui).toEqual(['interact','interact']);
    expect(i.sample().events?.map(e=>e.kind)).toEqual(['jump','dodge','parry']);
    expect(i.sample().events).toBeUndefined();
    i.setKey('TouchDown',true);i.clear();
    expect(i.sample()).toMatchObject({y:0,light:false,heavy:false});
    i.dispose();
  });
});
