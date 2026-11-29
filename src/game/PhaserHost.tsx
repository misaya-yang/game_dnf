import {useEffect,useRef} from 'react';
import Phaser from 'phaser';
import {Boot,Title,Town,WorldMapScene,Dungeon,Results,Training} from './scenes/Scenes';
import {runtime} from './Runtime';
import {actorGeometry} from './animation/ActorView';
import {swordTrimStatus} from './animation/swordTrim';

export function PhaserHost(){const host=useRef<HTMLDivElement>(null);useEffect(()=>{
 runtime.initialize();const game=new Phaser.Game({type:Phaser.WEBGL,parent:host.current!,width:1280,height:720,backgroundColor:'#080e16',transparent:false,
  render:{antialias:true,pixelArt:false,roundPixels:false,powerPreference:'high-performance'},scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH,width:1280,height:720},
  fps:{target:60,smoothStep:true},audio:{disableWebAudio:false},scene:[Boot,Title,Town,WorldMapScene,Dungeon,Results,Training]});
 const unlock=()=>{const context=(game.sound as Phaser.Sound.WebAudioSoundManager)?.context;if(context?.state==='suspended')void context.resume();};
 window.addEventListener('pointerdown',unlock);window.addEventListener('keydown',unlock);
 const quantile=(v:number[],q:number)=>{if(!v.length)return 0;const sorted=[...v].sort((a,b)=>a-b);return Math.round(sorted[Math.floor((sorted.length-1)*q)]*100)/100;};
 // Read-only copies for reproducing observed failures; this surface has no game commands.
 const diagnostic={snapshot:()=>structuredClone({screen:runtime.getSnapshot().screen,scene:runtime.sceneName,panels:runtime.getSnapshot().panels,paused:runtime.paused,pauseReasons:runtime.pause.keys,training:runtime.training,campaign:runtime.campaign?.state,combat:runtime.combat?.snapshot,interaction:runtime.getSnapshot().interaction}),
  renderer:()=>{const renderer=game.renderer as Phaser.Renderer.WebGL.WebGLRenderer,gl=renderer?.gl,ext=gl?.getExtension('WEBGL_debug_renderer_info');return {phaser:Phaser.VERSION,type:game.config.renderType,webgl:!!gl,maxTextureSize:renderer?.getMaxTextureSize?.()??null,renderer:gl&&ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null};},
  performance:()=>({frameP50:quantile(runtime.timings.frame,.5),frameP95:quantile(runtime.timings.frame,.95),updateP50:quantile(runtime.timings.update,.5),updateP95:quantile(runtime.timings.update,.95),objects:runtime.timings.objects,peakObjects:runtime.timings.peakObjects,transitions:runtime.timings.transitions,samples:runtime.timings.frame.length}),
  art:()=>game.scene.getScenes(true).flatMap(scene=>{
    const snapshot=runtime.combat?.snapshot;if(!snapshot)return [];
    return [snapshot.player,...snapshot.enemies].flatMap(actor=>{
      const geometry=actorGeometry(scene,actor.uid);if(!geometry)return [];
      const sprite=scene.children.getByName('actor:'+actor.uid) as Phaser.GameObjects.Sprite|null;
      return [{uid:actor.uid,pose:actor.pose,action:actor.action&&{...actor.action},geometry:structuredClone(geometry),
        sprite:sprite?{texture:sprite.texture.key,frame:sprite.frame.name,x:sprite.x,y:sprite.y,originX:sprite.originX,originY:sprite.originY,scaleX:sprite.scaleX,scaleY:sprite.scaleY,flipX:sprite.flipX,visible:sprite.visible}:null}];
    });
  }),
  nameplates:()=>game.scene.getScenes(true).flatMap(scene=>scene.children.list.flatMap(node=>{
    const label=node as Phaser.GameObjects.Text;
    if(!label.name?.startsWith('npc-label:'))return [];
    return [{id:label.name.slice(10),text:label.text,x:label.x,y:label.y,width:label.width,height:label.height,
      originY:label.originY,alpha:label.alpha}];
  })),
  textures:()=>{
    const renderer=game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    const resident=renderer.glTextureWrappers.filter(t=>!!t.webGLTexture);
    const images=game.textures.getTextureKeys().map(key=>{const texture=game.textures.get(key);return {key,sources:texture.source.map(s=>({width:s.width,height:s.height})),frames:texture.frameTotal};});
    return {gpuTextureCount:resident.length,swordTrim:swordTrimStatus(game),rgba8BaseLevelEquivalentBytes:resident.reduce((sum,t)=>sum+t.width*t.height*4,0),
      measurement:'Resident WebGL texture dimensions × 4; excludes mipmaps, driver overhead, buffers and browser image copies.',images};
  },
  audio:()=>{const ctx=(game.sound as Phaser.Sound.WebAudioSoundManager).context;return {state:ctx?.state,sampleRate:ctx?.sampleRate,currentTime:ctx?.currentTime};},
  events:()=>structuredClone(runtime.combatLog),scenes:()=>game.scene.getScenes(true).map(s=>({key:s.sys.settings.key,children:s.children.length,listeners:s.events.eventNames().length}))};
 Object.defineProperty(window,'__ASHEN__',{value:Object.freeze(diagnostic),configurable:true,writable:false});
 return ()=>{window.removeEventListener('pointerdown',unlock);window.removeEventListener('keydown',unlock);game.destroy(true);runtime.dispose();delete(window as unknown as Record<string,unknown>).__ASHEN__;};
 },[]);return <div ref={host} id="phaser-game" aria-label="烬誓游戏画面"/>;}
