import type Phaser from 'phaser';
import source from '../../../assets/sprites_v2/hero_sword/trim-v1/index.json';
import {swordTrimRasterStatus} from './swordTrimRaster';

/** Physical transport only. Collision, authored positions, rig identity, and alpha masks use the original 512² sheet coordinate system. */
const framePages=new Map(source.pages.flatMap(page=>Object.keys(page.atlas.frames).map(name=>[name,page.key] as const)));
export const swordTrimPages=source.pages;
export type SwordTrimFailure='download'|'decode'|'dimensions'|'renderer';
const fallback=new WeakMap<Phaser.Game,{page:string;reason:SwordTrimFailure}>();
export function rememberSwordTrimFailure(game:Phaser.Game,page:string,reason:SwordTrimFailure):boolean{
  if(fallback.has(game))return false;
  fallback.set(game,{page,reason});return true;
}
const forceLegacy=new URLSearchParams(globalThis.location?.search||'').get('swordAtlas')==='legacy';
export const isOriginalSwordSheet=(key:string)=>key.startsWith('actor:hero_sword:');
const physicalName=(logicalKey:string,index:number)=>logicalKey+'/'+index;
export interface DisplayFrame {key:string;frame:string|number}

/** The query is an explicit rollback/debug switch, not an alternate ruleset or save. Canvas and unverified hardware retain original sheets. */
export function usesSwordTrim(scene:Phaser.Scene):boolean{
  if(forceLegacy||fallback.has(scene.game))return false;
  const renderer=scene.game.renderer as Partial<Phaser.Renderer.WebGL.WebGLRenderer>|null;
  return typeof renderer?.getMaxTextureSize==='function'&&renderer.getMaxTextureSize()>=source.maxTextureDimension;
}
export function isSwordTrimPage(key:string):boolean{return swordTrimPages.some(p=>p.key===key);}
export function swordTrimComplete(scene:Phaser.Scene):boolean{
  return swordTrimPages.every(page=>scene.textures.exists(page.key));
}
export function resolveDisplayFrame(scene:Phaser.Scene,logicalKey:string,index:number):DisplayFrame{
  if(!isOriginalSwordSheet(logicalKey)||!usesSwordTrim(scene))return {key:logicalKey,frame:index};
  const name=physicalName(logicalKey,index),key=framePages.get(name);
  if(!key||!scene.textures.exists(key)||!scene.textures.get(key).has(name))
    throw new Error('剑士动作资源未就绪：'+name);
  return {key,frame:name};
}
export function hasDisplaySheet(scene:Phaser.Scene,logicalKey:string):boolean{
  return isOriginalSwordSheet(logicalKey)&&usesSwordTrim(scene)?swordTrimComplete(scene):scene.textures.exists(logicalKey);
}
export function swordTrimStatus(game:Phaser.Game){
  const current=swordTrimPages.filter(p=>game.textures.exists(p.key));
  return {fallback:fallback.get(game)??null,forcedLegacy:forceLegacy,raster:swordTrimRasterStatus(game),ready:current.length===swordTrimPages.length,physicalPages:current.map(p=>({key:p.key,width:p.width,height:p.height})),
    logicalOriginalSheetsRepresented:current.length===swordTrimPages.length?source.logicalSheetCount:0,
    packedFramesActuallyResident:current.reduce((n,p)=>n+game.textures.get(p.key).getFrameNames().length,0)};
}
