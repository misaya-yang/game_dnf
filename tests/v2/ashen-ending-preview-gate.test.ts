import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Children,createElement,isValidElement,type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {runtime,type UiState} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import {EndingChoice} from '../../src/ui/EndingChoice';
import {Panels} from '../../src/ui/Panels';

const room={
 swordsman:{key:'rekindle',title:'长明守望',raw:'e435c3b167621846680f18434254882dc70e17e300cff8584c9d68825ee2fccc'},
 mage:{key:'break',title:'无王黎明',raw:'dc3abeafa1df6342fbab294748c3e3ecf9c35b7a73af8b50906030510ac19037'}
} as const;
const q5={file:'cxrp-swordsman-post-q5-ending-gate',sha:'42c6e3648ae79ff20fea3b98e21c72498a601c51bac2fe937543344cdd1bc046'};
const close=()=>{runtime.clearPanels();runtime.pause.clear();runtime.campaign=null;};
afterEach(close);
function exact(file:string,hash:string){
 const raw=readFileSync(new URL('./fixtures/'+file+'.raw.json',import.meta.url),'utf8');
 expect(createHash('sha256').update(raw).digest('hex')).toBe(hash);
 let local=raw;
 const storage={getItem:(k:string)=>k===SAVE_KEY?local:null,setItem:(k:string,s:string)=>{if(k===SAVE_KEY)local=s;}};
 const c=Campaign.load(storage)!;runtime.campaign=c;
 return {c,read:()=>local,reopen:()=>Campaign.load(storage)!};
}
function draw(c:Campaign,kind:'ending'|'dialogue'){
 const view:UiState={...runtime.getSnapshot(),campaign:c.state,scene:'Town',training:false,screen:'play',
  panels:[{id:1,kind,subject:kind==='dialogue'?'keeper':undefined}]};
 return renderToStaticMarkup(createElement(Panels,{view}));
}
function button(tree:ReactNode,k:string,v:unknown){
 let action:(()=>void)|undefined;
 function visit(node:ReactNode){
  Children.forEach(node,n=>{
   if(!isValidElement<{children?:ReactNode;onClick?:()=>void}&Record<string,unknown>>(n))return;
   if(n.type==='button'&&n.props[k]===v){expect(action).toBeUndefined();action=n.props.onClick;}
   visit(n.props.children);
  });
 }
 visit(tree);expect(action).toBeTypeOf('function');return action!;
}

it.each(['rekindle','break'])('first action previews, a different preview/cancel stays local; only separately confirming %s notifies commit',final=>{
 const calls:string[]=[];
 let pending:string|null=null;
 const params=()=>({preview:pending,onPreview:(id:string|null)=>{pending=id;},onConfirm:(id:string)=>calls.push(id)});
 const tree=()=>EndingChoice(params());
 const markup=()=>renderToStaticMarkup(createElement(EndingChoice,params()));
 expect(markup()).toContain('不能重选');
 expect(markup()).not.toContain('data-ending-confirm');
 expect(markup()).not.toContain('data-ending-draft');
 button(tree(),'data-ending-preview','rekindle')();
 expect(markup()).toContain('data-ending-draft="rekindle"');
 expect(markup()).toContain('先过这个冬天');
 button(tree(),'data-ending-preview','break')();
 expect(markup()).toContain('data-ending-draft="break"');
 expect(markup()).toContain('眼前有一段路要摸黑走');
 expect(markup()).not.toContain('data-ending-confirm="rekindle"');
 expect(calls).toEqual([]);
 button(tree(),'data-ending-cancel',true)();
 expect(markup()).not.toContain('data-ending-confirm');
 expect(calls).toEqual([]);
 button(tree(),'data-ending-preview',final)();
 expect(calls).toEqual([]);
 button(tree(),'data-ending-confirm',final)();
 expect(calls).toEqual([final]);
});

it.each(['swordsman','mage'] as const)('exact native %s ending cold read retains the earned epilogue, no choice recommit or bonus',hero=>{
 const r=room[hero],{c,read,reopen}=exact('cxrp-'+hero+'-native-ending',r.raw),before=read();
 expect(c.state.classId).toBe(hero);expect(c.missionStatus('q6')).toBe('complete');
 expect(c.state.ending).toBe(r.key);
 expect(draw(c,'dialogue')).toContain('回看结局');
 const html=draw(c,'ending');expect(html).toContain('结局 · '+r.title);
 expect(html).not.toContain('data-ending-preview');
 expect(html).not.toContain('data-ending-confirm');
 expect(c.epilogue().length).toBeGreaterThan(3);
 expect(c.chooseEnding(r.key==='break'?'rekindle':'break')).toBe(false);
 const cold=reopen();
 expect(cold.state.ending).toBe(r.key);
 expect(cold.state.claims).toEqual(c.state.claims);
 expect(cold.state.inventory).toEqual(c.state.inventory);
 expect(read()).toBe(before);
});

it('exact earned Q5 without Q6: no premature ring choice or handout from the dialogue',()=>{
 const {c,read}=exact(q5.file,q5.sha);
 expect(c.missionStatus('q6')).toBe('available');
 expect(c.travelTown('sanctuary')).toBe(true);const before=read();
 expect(draw(c,'dialogue')).not.toContain('走向环心');
 expect(draw(c,'dialogue')).not.toContain('回看结局');
 expect(c.chooseEnding('break')).toBe(false);expect(c.chooseEnding('rekindle')).toBe(false);
 expect(c.state.ending).toBeNull();
 expect(read()).toBe(before);
});

// Browser-earned after the byte-exact native final-chief input, by normal
// trusted keyboard combat and the actual kill/results, return and report.
it.each(['rekindle','break'])('real browser-earned after reported final chief: preview either, confirm %s commits once and only the ending',finish=>{
 const {c,read,reopen}=exact('earned-native-unselected-ending','fb5be0f514213540a4def40c8fe3613baa9bebe760038336575a825f6c6c64ae');
 expect(c.missionStatus('q6')).toBe('complete');
 expect(c.state.town).toBe('sanctuary');expect(c.state.ending).toBeNull();
 expect(c.state.defeated).toContain('ringless');expect(c.state.claims['quest:q6']).toBe(true);
 expect(draw(c,'dialogue')).toContain('走向环心');
 expect(draw(c,'ending')).toContain('data-ending-preview="rekindle"');
 expect(draw(c,'ending')).not.toContain('data-ending-confirm');
 const before=read();let selected:string|null=null;
 const tree=()=>EndingChoice({preview:selected,onPreview:id=>{selected=id;},onConfirm:id=>{expect(c.chooseEnding(id)).toBe(true);}});
 button(tree(),'data-ending-preview','rekindle')();expect(read()).toBe(before);
 button(tree(),'data-ending-preview','break')();expect(read()).toBe(before);
 button(tree(),'data-ending-cancel',true)();expect(read()).toBe(before);
 button(tree(),'data-ending-preview',finish)();expect(read()).toBe(before);
 button(tree(),'data-ending-confirm',finish)();
 const prev=JSON.parse(before),after=JSON.parse(read());
 expect(after).toEqual({...prev,ending:finish,revision:prev.revision+1});
 expect(reopen().state.ending).toBe(finish);
 expect(draw(c,'dialogue')).toContain('回看结局');
 expect(draw(c,'ending')).not.toContain('data-ending-confirm');
});
