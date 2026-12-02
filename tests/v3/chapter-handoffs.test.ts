import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {InputController} from '../../src/game/combat/bindings';

describe('room movement',()=>{
  it('carries held remapped and touch directions across loading, discards actions, and observes releases',()=>{
    const input=new InputController(new EventTarget() as Window);
    try{
      expect(input.setKeyboard('right','ArrowRight',false)).toBe(true);
      input.setKey('ArrowRight',true);
      input.setKey('TouchUp',true);
      input.setKey('KeyJ',true);
      input.clearRoomActions();
      expect(input.sample()).toMatchObject({x:1,y:-1,light:false,lightPressed:false});
      input.setKey('ArrowRight',false);
      input.setKey('MouseHeavy',true);
      input.clearRoomActions();
      expect(input.sample()).toMatchObject({x:0,y:-1,heavy:false,heavyPressed:false});
      input.clear();
      expect(input.sample()).toMatchObject({x:0,y:0});
    }finally{input.dispose();}
  });

  it('keeps a held stick moving without replaying a held pad button in the next room',()=>{
    const pad={index:0,id:'test',connected:true,mapping:'standard',axes:[1,0],
      buttons:Array.from({length:16},(_,i)=>({pressed:i===2}))};
    const target=Object.assign(new EventTarget(),{navigator:{getGamepads:()=>[pad]}});
    const input=new InputController(target as unknown as Window);
    try{
      expect(input.sample()).toMatchObject({x:1,light:true,lightPressed:true});
      input.clearRoomActions();
      expect(input.sample()).toMatchObject({x:1,light:false,lightPressed:false});
      pad.axes[0]=0;pad.buttons[2].pressed=false;
      expect(input.sample()).toMatchObject({x:0,lightPressed:false});
      pad.buttons[2].pressed=true;
      expect(input.sample()).toMatchObject({x:0,light:true,lightPressed:true});
    }finally{input.dispose();}
  });
});

const chapters=[
  ['q1','rootcourt','sanctuary','keeper',['kiln','chief']],
  ['q2','belltower','greyharbor','scribe',['vestry','choir','chief']],
  ['q3','tidalwell','moonquay','pilot',['sluice','jetty','chief']],
  ['q4','bonepass','frostwatch','standard',['ribs','camp','chief']],
  ['q5','sunworks','frostwatch','standard',['crucible','store','chain','chief']],
  ['q6','hollowthrone','sanctuary','keeper',['gallery','axis','chief']]
] as const;

it.each(['break','rekindle'] as const)('keeps six commissions, evidence, travel and the %s ending connected after reload',ending=>{
  const entries=new Map<string,string>();
  const disk={getItem:(key:string)=>entries.get(key)??null,setItem:(key:string,value:string)=>{entries.set(key,value);}};
  let c=Campaign.newGame('mage','standard',disk);
  for(const [i,[id,dungeon,town,host,rooms]] of chapters.entries()){
    const previous=chapters[i-1];
    if(previous&&previous[2]!==town){
      const lead=c.chapterDialogue(previous[3]);
      expect(lead.destination?.id).toBe(id);
      expect(c.acceptQuest(id,host)).toBe(false);
      if(id==='q3')expect(lead.greeting).toContain('二十九个名字都抄好了');
      if(id==='q4')expect(lead.greeting).toContain('无名小码头的灯');
      expect(c.travelTown(town)).toBe(true);
    }
    expect(c.chapterDialogue(host).destination).toBeUndefined();
    expect(c.canEnter(dungeon)).toBe(false);
    if(id==='q3')expect(c.chapterDialogue(host).greeting).toContain('名字抄下来了');
    expect(c.acceptQuest(id,host)).toBe(true);
    expect(c.enterDungeon(dungeon)).toBe(true);
    for(const next of [...rooms,null]){
      for(const enemy of c.spawns())expect(c.recordKill(enemy.id,enemy.definition.id)).toBe(true);
      const obj=c.currentRoom()?.objects?.[0];
      if(obj)expect(c.inspectObject(obj.id,obj)).toBe(true);
      if(next)expect(c.enterRoom(next)).toBe(true);
    }
    expect(c.state.result?.reason).toBe('victory');
    expect(c.returnTown()).toBe(true);
    expect(c.chapterDialogue(host).destination).toBeUndefined();
    expect(c.reportQuest(id,host)).toBe(true);
    expect(c.reportQuest(id,host)).toBe(false);
    c=Campaign.load(disk)!;
    expect(c.missionStatus(id)).toBe('complete');
  }
  expect(c.chooseEnding(ending)).toBe(true);
  const cold=Campaign.load(disk)!;
  expect(cold.chapterDialogue('keeper').greeting).toContain(ending==='break'?'早船回来了':'值夜簿');
  expect(cold.nextMainQuest()).toBeNull();
});
