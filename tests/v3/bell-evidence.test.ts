import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';

const returnVisits = [
  {save:'sword-bell-chief-before-hook', recovered:true},
  {save:'first-mage-bell-chief-audio', recovered:false}
];

it.each(returnVisits)('弦生能从旧档分辨原页，交付才把名字抄进港簿 · $save',({save,recovered})=>{
  const raw=readFileSync(new URL('../v2/fixtures/'+save+'.raw.json',import.meta.url),'utf8');
  for(const victory of [false,true]){
    const c=new Campaign(JSON.parse(raw),null);
    expect(c.bellRollRecovered()).toBe(recovered);
    if(victory){
      for(const foe of c.spawns())expect(c.recordKill(foe.id,foe.definition.id)).toBe(true);
    }else expect(c.finishRun('retreat')?.reason).toBe('retreat');
    expect(c.returnTown()).toBe(true);
    expect(c.missionStatus('q2')).toBe(victory?'ready':'active');
    const before=c.chapterDialogue('scribe').greeting;
    if(victory){
      expect(before).toContain(recovered?'原页翻过来':'趁印还没盖');
      expect(c.reportQuest('q2','scribe')).toBe(true);
      expect(c.townUnlocked('moonquay')).toBe(true);
      expect(Boolean(c.state.flags.bellRollFiled)).toBe(recovered);
      expect(c.chapterDialogue('scribe').greeting).toContain(recovered?'名字都抄好了':'跟这班船');
    }else{
      expect(before).toContain(recovered?'这页纸我认得':'从墓市的下门走');
      expect(c.state.flags.bellRollFiled).toBeUndefined();
      expect(c.reportQuest('q2','scribe')).toBe(false);
    }
  }
});
