/** Scene-handoff model + real React server markup. Never a claim of browser input. */
import {afterEach,describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import type {ClassId} from '../../src/shared/types';
import {Skills} from '../../src/ui/Skills';

function memory(){
  const m=new Map<string,string>();let writes=0;
  return {getItem:(key:string)=>m.get(key)??null,setItem:(key:string,value:string)=>{m.set(key,value);writes++;},writeCount:()=>writes};
}
const route=(scene:string)=>runtime.attachScene(scene,route);
const renderBook=()=>renderToStaticMarkup(createElement(Skills));
const shownSchool=(id:string)=>new RegExp('<h3>'+content.skills[id].name+'</h3>');
const reportCases=[
  {classId:'swordsman',id:'returning_wave',wrong:'arc_gate',older:'sky_break',locked:'oath_wake',level:14,fileEnv:'ASHEN_Q1_PRACTICE_SWORD',hash:'ab6075cd878eb49b86d6a7dd82841c24f4aa77d9f0024d6938a861b9fafa4d0c'},
  {classId:'mage',id:'arc_gate',wrong:'returning_wave',older:'rime_bolt',locked:'falling_sun',level:16,fileEnv:'ASHEN_Q1_PRACTICE_MAGE',hash:'012c627d29978d25bbfc71cb8a1f8533099bb651b5a39512283f29604e4b3c2b'},
] as const;
function naturalConditions(id:ClassId,storage:ReturnType<typeof memory>){
  const c=Campaign.newGame(id,'standard',storage);
  const clear=()=>{for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);};
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
  clear();expect(c.enterRoom('kiln')).toBe(true);clear();expect(c.enterRoom('hollow')).toBe(true);clear();
  const r=c.currentRoom()!,o=r.objects![0];expect(c.inspectObject(o.id,o)).toBe(true);
  for(let i=0;i<35&&!c.seventhLampRescuedInRun();i++)c.advanceEscort(.1,(c.state.run!.escortX??r.escort!.start)+70,r.escort!.y,false);
  expect(c.seventhLampRescuedInRun()).toBe(true);
  expect(c.enterRoom('chief')).toBe(true);clear();expect(c.returnTown()).toBe(true);
  expect(c.reportQuest('q1','keeper')).toBe(true);expect(c.travelTown('greyharbor')).toBe(true);
}
function recover(id:typeof reportCases[number]){
  const store=memory();vi.stubGlobal('localStorage',store);
  const file=process.env[id.fileEnv];
  if(file){
    const raw=readFileSync(file,'utf8');expect(createHash('sha256').update(raw).digest('hex')).toBe(id.hash);
    store.setItem(SAVE_KEY,raw);
  }else naturalConditions(id.classId,store);
  route('Title');runtime.setScreen('title');runtime.continue();
  expect(runtime.campaign!.state.level).toBe(4);
  expect(runtime.campaign!.state.quests).toEqual({q1:'complete'});
  return store;
}
afterEach(()=>{
 if(runtime.training)runtime.leaveTraining();
 runtime.clearPanels();route('Title');runtime.setScreen('title');vi.unstubAllGlobals();
});
describe('演武的正式条件来自原旅途；明确回城仅预选目标招式',()=>{
  it.each(reportCases)('$classId 公开展示真条件；先等待城镇挂载，再打开同一招，不写档',data=>{
    const store=recover(data),formal=runtime.campaign!;
    expect(formal.canLearn(data.id)).toBe(true);expect(formal.state.defeated).toContain('rootwarden');
    expect(formal.currentBook().skills[data.id]).toBeUndefined();
    const original=store.getItem(SAVE_KEY),writes=store.writeCount();
    runtime.startTraining(data.classId);expect(runtime.getSnapshot().scene).toBe('Training');
    expect(runtime.campaign!.state.defeated).toEqual([]);
    expect(runtime.practiceFormalSkill(data.id)).toEqual({rank:0,slot:-1,learnable:true,missing:[]});
    expect(runtime.practiceFormalSkill(data.older)).toMatchObject({rank:1,slot:1});
    expect(runtime.practiceFormalSkill(data.locked)).toMatchObject({rank:0,learnable:false,missing:expect.arrayContaining(['誓阶 '+data.level])});
    const demo=runtime.campaign!;
    expect(demo.equipSkill(data.id,3)).toBe(true);expect(demo.saveBuild(0)).toBe(true);
    runtime.openPanel('pause');runtime.openPanel('skills',data.id);
    const demoHtml=renderBook();
    expect(demoHtml).toMatch(shownSchool(data.id));
    expect(demoHtml).toContain('正式档可领悟 · 1 悟点');
    expect(demoHtml).not.toContain('击败 赫尔 后领悟');
    expect(demoHtml).toContain('data-practice-return="'+data.id+'"');
    expect(demoHtml).toContain('回城查看此招');
    expect(runtime.leaveTraining(data.wrong)).toBe(false);expect(runtime.training).toBe(true);

    const pending:string[]=[];
    // The navigation callback requests Town but intentionally does not attach it yet.
    runtime.attachScene('Training',key=>pending.push(key));
    expect(runtime.leaveTraining(data.id)).toBe(true);
    expect(pending).toEqual(['Town']);expect(runtime.getSnapshot().scene).toBe('Training');
    expect(runtime.getSnapshot().panels).toEqual([]);expect(runtime.transitioning).toBe(true);
    expect(store.getItem(SAVE_KEY)).toBe(original);expect(store.writeCount()).toBe(writes);

    let checkpoints=0;
    runtime.attachScene('Town',route,{interact(){},checkpoint(){checkpoints++;formal.save();}});
    expect(runtime.campaign).toBe(formal);expect(runtime.getSnapshot().scene).toBe('Town');
    expect(runtime.getSnapshot().panels.map(({kind,subject})=>[kind,subject])).toEqual([['skills',data.id]]);
    expect(checkpoints).toBe(0);expect(runtime.practiceFormalSkill(data.id)).toBeNull();
    const homeHtml=renderBook();expect(homeHtml).toMatch(shownSchool(data.id));
    expect(homeHtml).toContain('data-learn="'+data.id+'"');
    expect(homeHtml).not.toContain('回城查看此招');
    expect(store.getItem(SAVE_KEY)).toBe(original);expect(store.writeCount()).toBe(writes);
    expect(formal.currentBook().equipped[4]).toBeNull();expect(formal.currentBook().builds[0]).toBeNull();

    runtime.closePanel();route('Town');
    expect(runtime.getSnapshot().panels).toEqual([]);
    const destination=data.classId==='swordsman'?'mage':'swordsman';
    expect(formal.switchClass(destination)).toBe(true);runtime.route();
    expect(runtime.getSnapshot().panels).toEqual([]);
    expect(formal.switchClass(data.classId)).toBe(true);runtime.route();
    expect(runtime.getSnapshot().panels).toEqual([]);
    const before=formal.currentBook().points;expect(formal.learn(data.id)).toBe(true);
    expect(formal.currentBook().points).toBe(before-1);
    expect(formal.currentBook().skills[data.id]).toBe(1);
    expect(formal.currentBook().equipped[4]).toBeNull();
    expect(formal.equipSkill(data.id,3)).toBe(true);
    expect(formal.currentBook().equipped[3]).toBe(data.id);
  });

  it('普通退出与直接标题演武没有预选，错误职业或场景不消化旧请求',()=>{
    const data=reportCases[0],store=recover(data);
    const original=store.getItem(SAVE_KEY);
    runtime.startTraining(data.classId);
    runtime.openPanel('skills',data.id);expect(runtime.leaveTraining()).toBe(true);
    expect(runtime.getSnapshot().panels).toEqual([]);expect(store.getItem(SAVE_KEY)).toBe(original);
    runtime.startTraining(data.classId);
    const formal=runtime.campaign!;
    runtime.attachScene('Training',()=>{});
    expect(runtime.leaveTraining(data.id)).toBe(true);
    expect(runtime.getSnapshot().panels).toEqual([]);
    const home=runtime.campaign!;
    expect(home).not.toBe(formal);expect(home.switchClass('mage')).toBe(true);
    route('Town');expect(runtime.getSnapshot().panels).toEqual([]);
    expect(home.switchClass('swordsman')).toBe(true);route('Town');
    expect(runtime.getSnapshot().panels).toEqual([]);

    // Even with a different save on disk, standalone title practice has no origin to resume into.
    route('Title');runtime.setScreen('title');
    runtime.startTraining(data.classId);runtime.openPanel('skills',data.id);
    expect(runtime.practiceFormalSkill(data.id)).toBeNull();
    expect(renderBook()).not.toContain('回城查看此招');
    expect(runtime.leaveTraining(data.id)).toBe(false);expect(runtime.training).toBe(true);
    const saved=store.getItem(SAVE_KEY);expect(runtime.leaveTraining()).toBe(true);
    expect(runtime.getSnapshot().scene).toBe('Title');expect(runtime.getSnapshot().panels).toEqual([]);
    expect(store.getItem(SAVE_KEY)).toBe(saved);
  });
});
