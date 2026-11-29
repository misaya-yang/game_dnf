import {useEffect,useRef,useState,useSyncExternalStore,type CSSProperties} from 'react';
import {runtime} from '../game/Runtime';
import {PhaserHost} from '../game/PhaserHost';
import {Title} from './Title';
import {HUD} from './HUD';
import {WorldMap} from './WorldMap';
import {Results} from './Results';
import {Panels} from './Panels';
import {TouchControls} from './TouchControls';
import './styles.css';
export function App(){const view=useSyncExternalStore(runtime.subscribe,runtime.getSnapshot),stage=useRef<HTMLDivElement>(null),[scale,setScale]=useState(1),[coarse,setCoarse]=useState(()=>window.matchMedia('(pointer:coarse)').matches);
 useEffect(()=>{const media=window.matchMedia('(pointer:coarse)');const refresh=()=>setCoarse(media.matches);
  refresh();media.addEventListener('change',refresh);return ()=>media.removeEventListener('change',refresh);},[]);
 useEffect(()=>{const observer=new ResizeObserver(entries=>setScale(entries[0].contentRect.width/1280));if(stage.current)observer.observe(stage.current);return ()=>observer.disconnect();},[]);
 return <><main id="stage" ref={stage}><PhaserHost/><div className="ui-root" style={{transform:`scale(${scale})`,'--stage-scale':scale} as CSSProperties}>
  {view.screen==='loading'?<div className="loading-screen"><span className="eyebrow">烬誓 · 无王之环</span><h1>替无名者，留一盏灯。</h1><div className="load-track"><i style={{width:view.loading*100+'%'}}/></div><p>点燃余火　{Math.round(view.loading*100)}%</p></div>:view.screen==='title'?<Title view={view}/>:view.screen==='map'?<WorldMap view={view}/>:view.screen==='results'?<Results view={view}/>:view.combat&&view.campaign?<HUD view={view} nativeCombat={coarse}/>:null}
  <Panels view={view}/>{view.toast&&<div className={'toast'+(view.screen!=='play'||view.panels.length?' toast-menu':'')} role="status">{view.toast}</div>}{!view.focused&&view.screen==='play'&&<div className="focus-pause"><span>旅途已暂停</span><small>回到窗口后继续</small></div>}
  {view.message&&<div className="fatal-message" role="alert"><h2>余火暂未点燃</h2><p>{view.message}</p><button onClick={()=>window.location.reload()}>重新读取</button></div>}
 </div></main>{coarse&&view.screen==='play'&&view.combat&&view.focused&&!view.panels.length&&!view.message&&<TouchControls view={view}/>}</>;
}
