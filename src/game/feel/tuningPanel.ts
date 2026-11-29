import {hitFeel,hitFeelRules,type HitFeel,type HitFeelLevel} from './hitFeel';

type NumericField={key:keyof HitFeel;name:string;max:number;step:number;nullable?:true};
const numeric:NumericField[]=[
  {key:'stopFrames',name:'停顿（帧）',max:90,step:1},
  {key:'targetShakePx',name:'目标抖动（px）',max:64,step:1},
  {key:'knockbackPx',name:'击退（px）',max:600,step:1,nullable:true},
  {key:'cameraPx',name:'镜头推（px）',max:64,step:1},
  {key:'cameraRecoveryMs',name:'镜头回位（ms）',max:2000,step:1},
  {key:'zoom',name:'镜头缩放',max:2,step:.01},
  {key:'flashFrames',name:'闪白（帧）',max:90,step:1},
  {key:'flashOpacity',name:'闪光透明度',max:1,step:.01},
  {key:'sparkPx',name:'火花（px）',max:640,step:1,nullable:true},
  {key:'timeScale',name:'时间倍率',max:1,step:.01},
  {key:'slowMs',name:'慢放（ms）',max:3000,step:1},
];
const choices=[
  ['knockbackMode','击退类型',['horizontal','launch','ground-bounce','move']],
  ['cameraDirection','镜头方向',['hit','up','down','toward-player','none']],
  ['flashMode','闪光方式',['target','fullscreen','edge-red','none']],
  ['sparkStyle','火花类型',['default','ground-crack','shield','move','none']],
] as const;

export function installHitFeelPanel():void{
  const panel=document.createElement('aside');
  panel.id='ashen-v3-hit-feel-editor';
  panel.setAttribute('aria-label','打击感调参');
  panel.style.cssText='position:fixed;top:12px;right:12px;z-index:100000;width:min(370px,90vw);max-height:90vh;overflow:auto;background:#111820;color:#eef4fb;padding:14px;border:1px solid #758694;border-radius:8px;font:14px system-ui';
  panel.hidden=true;
  const title=document.createElement('h2');
  title.textContent='战斗调参 · F10';
  title.style.cssText='margin:0 0 10px;font-size:16px';
  const note=document.createElement('p');
  note.textContent='停顿、镜头、击退立即生效；其余字段供后续里程碑接线。';
  const level=document.createElement('select');
  level.setAttribute('aria-label','命中等级');
  for(const key of Object.keys(hitFeel))level.add(new Option(key,key));
  level.add(new Option('全局规则','rules'));
  const fields=document.createElement('div');
  const exportButton=document.createElement('button');
  exportButton.type='button';
  exportButton.textContent='导出 JSON';
  exportButton.addEventListener('click',()=>{
    const obj=URL.createObjectURL(new Blob([JSON.stringify({levels:hitFeel,rules:hitFeelRules},null,2)+'\n'],{type:'application/json'}));
    const link=document.createElement('a');
    link.download='hit-feel-v3.json';
    link.href=obj;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(obj),1000);
  });
  const addRow=(name:string,control:HTMLElement)=>{
    const label=document.createElement('label');
    label.style.cssText='display:grid;grid-template-columns:1fr 140px;gap:8px;align-items:center;margin:8px 0';
    label.append(name,control);
    fields.append(label);
  };
  const rules=[
    ['repeatStopFrames','后续命中停顿（帧）',90,1],
    ['eliteKnockbackScale','精英击退倍率',1,.01],
    ['bossTargetShakeScale','首领目标抖动倍率',1,.01],
    ['zoomInMs','缩放推进（ms）',2000,1],
    ['zoomOutMs','缩放恢复（ms）',2000,1],
    ['reducedCameraScale','减轻震动倍率',1,.01],
    ['reducedFlashOpacity','减轻闪光亮度',1,.01],
  ] as const;
  const render=()=>{
    fields.replaceChildren();
    if(level.value==='rules'){
      for(const [key,name,max,step] of rules){
        const input=document.createElement('input');
        input.type='number';
        input.min='0';
        input.max=String(max);
        input.step=String(step);
        input.value=String(hitFeelRules[key]);
        input.addEventListener('input',()=>{
          if(input.validity.valid&&Number.isFinite(input.valueAsNumber))hitFeelRules[key]=input.valueAsNumber;
        });
        input.addEventListener('blur',()=>{input.value=String(hitFeelRules[key]);});
        addRow(name,input);
      }
      return;
    }
    const row=hitFeel[level.value as HitFeelLevel];
    for(const f of numeric){
      const input=document.createElement('input');
      input.type='number';
      input.min=f.key==='zoom'||f.key==='timeScale'?'.01':'0';
      input.max=String(f.key==='flashOpacity'&&row.flashMode==='fullscreen'?Math.min(.35,f.max):f.max);
      input.step=String(f.step);
      input.value=row[f.key]===null?'':String(row[f.key]);
      input.addEventListener('input',()=>{
        const current=input.valueAsNumber;
        if(input.validity.badInput)return;
        if(input.value===''&&f.nullable)Object.assign(row,{[f.key]:null});
        else if(input.validity.valid&&Number.isFinite(current))Object.assign(row,{[f.key]:current});
      });
      input.addEventListener('blur',()=>{input.value=row[f.key]===null?'':String(row[f.key]);});
      addRow(f.name,input);
    }
    for(const [key,name,values] of choices){
      const select=document.createElement('select');
      for(const value of values)select.add(new Option(value,value));
      select.value=row[key];
      select.addEventListener('change',()=>{
        Object.assign(row,{[key]:select.value});
        if(key==='flashMode'){
          if(row.flashMode==='fullscreen')row.flashOpacity=Math.min(.35,row.flashOpacity);
          render();
        }
      });
      addRow(name,select);
    }
  };
  level.addEventListener('change',render);
  panel.append(title,note,level,fields,exportButton);
  document.body.append(panel);
  window.addEventListener('keydown',e=>{
    if(e.code!=='F10'||e.repeat)return;
    e.preventDefault();
    e.stopImmediatePropagation();
    panel.hidden=!panel.hidden;
    if(panel.hidden){
      if(panel.contains(document.activeElement))(document.activeElement as HTMLElement).blur();
    }else{render();level.focus();}
  },true);
  for(const type of ['keydown','keyup'] as const)panel.addEventListener(type,e=>e.stopPropagation());
}
