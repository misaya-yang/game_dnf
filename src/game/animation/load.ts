import Phaser from 'phaser';
import type { ClassId, EnemyDefinition } from '../../shared/types';
import { content } from '../../data/content';
import { firstExpedition, rigSheets } from './rigSheets';
import motionData from './motion-data.json';
import {resolveDisplayFrame,isSwordTrimPage,isOriginalSwordSheet,rememberSwordTrimFailure,swordTrimComplete,swordTrimPages,usesSwordTrim,type SwordTrimFailure} from './swordTrim';
import {roomPaintings} from './roomPaintings';
import {prepareSwordTrimRaster} from './swordTrimRaster';

export interface Atlas {layout:number[];grips:number[][];tips:number[][]}
export const motions:Readonly<Record<string,Atlas>>=motionData;
interface LoadEntry {consumer:string;key:string;path:string;kind:string;frameWidth?:number;frameHeight?:number;frames?:number}
interface AssetList {files:LoadEntry[]}
const manifestKey='ashen-v2-assets';
const manifestPending=new WeakSet<Phaser.Loader.LoaderPlugin>();
const trimPending=new WeakSet<Phaser.Loader.LoaderPlugin>();
const roomTextures=new Set(Object.values(roomPaintings).flatMap(x=>[x.texture,...x.props??[]]));
export function releaseRoomPaintings(scene:Phaser.Scene,keep:ReadonlySet<string>=new Set()){
  for(const key of roomTextures)if(!keep.has(key)&&scene.textures.exists(key))scene.textures.remove(key);
}
const isActor=(key:string)=>/^(actor|motion|hero|hand):/.test(key);
const addCurated=(keys:Set<string>,id:string)=>{for(const sheet of Object.values(rigSheets['v3_'+id]??{}))keys.add(sheet.key);};
function queueOriginal(scene:Phaser.Scene,data:AssetList,keep:(key:string)=>boolean):void{
  for(const e of data.files){
    if(e.consumer!=='phaser'||!keep(e.key)||scene.textures.exists(e.key))continue;
    if(e.kind==='spritesheet'&&e.frameWidth&&e.frameHeight&&e.frames){
      scene.load.spritesheet(e.key,e.path,{frameWidth:e.frameWidth,frameHeight:e.frameHeight,endFrame:e.frames-1});
    }else scene.load.image(e.key,e.path);
  }
}
function queueSwordTrim(scene:Phaser.Scene,data:AssetList):void{
  const loader=scene.load;
  // A pack is one residency decision. No actor may draw from partly loaded physical pages.
  if(trimPending.has(loader)||swordTrimComplete(scene))return;
  const pages=swordTrimPages.filter(page=>!scene.textures.exists(page.key));
  trimPending.add(loader);
  let switching=false;
  const fail=(key:string,reason:SwordTrimFailure)=>{
    if(switching||!rememberSwordTrimFailure(scene.game,key,reason))return;
    switching=true;
    // The failed file is still in Phaser's processing lifecycle. Add the
    // original atlas files before that loader checks for an empty queue.
    queueOriginal(scene,data,isOriginalSwordSheet);
  };
  const onError=(file:Phaser.Loader.File)=>{
    if(isSwordTrimPage(file.key))fail(file.key,'download');
  };
  const onAdd=(key:string,type:string,_loader:Phaser.Loader.LoaderPlugin,file:Phaser.Loader.File)=>{
    if(type!=='image')return;
    const p=pages.find(page=>page.key===key);if(!p)return;
    const decodeError=file.onProcessError,processComplete=file.onProcessComplete;
    // Phaser 4 does not emit loaderror for Blob/Image decoding failures.
    // Observe only our individual ImageFiles, never globally patch Phaser.
    file.onProcessError=function(){fail(key,'decode');decodeError.call(this);};
    file.onProcessComplete=function(){
      const info=this.data as HTMLImageElement;
      if(info.naturalWidth!==p.width||info.naturalHeight!==p.height){
        fail(key,'dimensions');decodeError.call(this);return;
      }
      processComplete.call(this);
    };
  };
  const clear=()=>{
    loader.off('loaderror',onError);loader.off('addfile',onAdd);loader.off('complete',clear);
    scene.events.off('shutdown',clear);trimPending.delete(loader);
    if(switching)for(const page of swordTrimPages)dropActorTexture(scene,page.key);
  };
  // Add/ProcessError hooks must already be attached when atlas queues each ImageFile.
  loader.once('complete',clear);scene.events.once('shutdown',clear);
  loader.on('loaderror',onError);loader.on('addfile',onAdd);
  for(const page of pages)loader.atlas(page.key,page.image,page.atlas);
}
function queue(scene:Phaser.Scene,keep:(key:string)=>boolean):void{
  const files=(data:AssetList)=>{
    const wantsTrim=swordTrimPages.some(page=>keep(page.key));
    if(wantsTrim&&usesSwordTrim(scene)){
      if(prepareSwordTrimRaster(scene.game))queueSwordTrim(scene,data);
      else rememberSwordTrimFailure(scene.game,'sword-trim-raster','renderer');
    }
    queueOriginal(scene,data,wantsTrim&&!usesSwordTrim(scene)?key=>keep(key)||isOriginalSwordSheet(key):keep);
  };
  if(scene.cache.json.exists(manifestKey)){files(scene.cache.json.get(manifestKey) as AssetList);return;}
  scene.load.once('filecomplete-json-'+manifestKey,(_k:string,_t:string,data:AssetList)=>files(data));
  if(!manifestPending.has(scene.load)){
    manifestPending.add(scene.load);
    scene.load.once('filecomplete-json-'+manifestKey,()=>manifestPending.delete(scene.load));
    scene.load.json(manifestKey,'assets/manifest-v2.json');
  }
}
export function preloadVisuals(scene:Phaser.Scene):void{queue(scene,key=>!isActor(key)&&!roomTextures.has(key));}
function addRig(scene:Phaser.Scene,keys:Set<string>,id:string):void{
  if(id==='hero_sword'&&usesSwordTrim(scene)){
    for(const page of swordTrimPages)keys.add(page.key);
  }else if(rigSheets[id]){
    for(const sheet of Object.values(rigSheets[id]))keys.add(sheet.key);
  }else keys.add('motion:'+id);
}
const registered=new WeakMap<Phaser.Textures.Texture, string[]>();
function dropActorTexture(scene:Phaser.Scene,key:string):void{
  if(!scene.textures.exists(key))return;
  const texture=scene.textures.get(key);
  for(const name of registered.get(texture)??[])if(scene.anims.exists(name))scene.anims.remove(name);
  registered.delete(texture);scene.textures.remove(key);
}
export function releaseActorTextures(scene:Phaser.Scene,keep:ReadonlySet<string>=new Set()):void{
  for(const key of scene.textures.getTextureKeys())if(isActor(key)&&!keep.has(key))dropActorTexture(scene,key);
}
export function preloadCombatActors(scene:Phaser.Scene,job:ClassId,enemies:readonly EnemyDefinition[],roomSceneId?:string):void{
  const painting=roomSceneId?roomPaintings[roomSceneId]:undefined;
  const roomKeep=new Set(painting?[painting.texture,...painting.props??[]]:[]);
  releaseRoomPaintings(scene,roomKeep);
  const keep=new Set<string>(),visited=new Set<string>();
  addRig(scene,keep,job==='swordsman'?'hero_sword':'mage');
  if(job==='swordsman')addCurated(keep,'hero_sword');
  const visit=(d:EnemyDefinition)=>{
    if(visited.has(d.id))return;
    visited.add(d.id);
    const native=firstExpedition[d.id];
    if(native&&rigSheets[native]){addRig(scene,keep,native);addCurated(keep,native);}
    else keep.add('motion:'+d.visualId.replace(/^(enemy|boss)[:-]/,''));
    for(const move of d.moves){
      if(move.summon&&content.enemies[move.summon])visit(content.enemies[move.summon]);
      if(move.kind==='ritual'&&move.mechanic==='root'){
        if(rigSheets.rootnode)addRig(scene,keep,'rootnode');else keep.add('motion:caster');
      }
    }
  };
  for(const d of enemies)visit(d);
  releaseActorTextures(scene,keep);queue(scene,key=>keep.has(key)||roomKeep.has(key));
}
/** Preview selections use the same manifests and can also load an explicit comparison group. */
export function preloadPreviewActors(scene:Phaser.Scene,roles:readonly string[]):void{
  const keep=new Set<string>();
  for(const role of roles)addRig(scene,keep,role==='swordsman'?'hero_sword':role);
  releaseActorTextures(scene,keep);queue(scene,key=>keep.has(key));
}
/** Register only resident textures, once per texture lifetime. Game playback samples frames on the simulation clock. */
export function registerClips(scene:Phaser.Scene):void{
  function register(key:string,clips:ReadonlyArray<readonly [string,number,number,number,boolean]>){
    if(!scene.textures.exists(key))return;
    const texture=scene.textures.get(key);if(registered.has(texture))return;
    const names:string[]=[];
    for(const [id,start,n,fps,loop] of clips){
      const name=key+'/'+id;
      if(!texture.has(String(start+n-1)))throw new Error('动作清单超过实际图集：'+name);
      if(!scene.anims.exists(name))scene.anims.create({key:name,frames:scene.anims.generateFrameNumbers(key,{start,end:start+n-1}),frameRate:fps,repeat:loop?-1:0});
      names.push(name);
    }
    registered.set(texture,names);
  }
  for(const role of Object.values(rigSheets))for(const sheet of Object.values(role))
    register(sheet.key,[[sheet.id,0,sheet.frames.length,sheet.fps,sheet.loop]]);
  if(usesSwordTrim(scene)&&swordTrimComplete(scene)){
    const textures=swordTrimPages.map(page=>scene.textures.get(page.key));
    if(!textures.some(texture=>registered.has(texture))){
      const names:string[]=[];
      for(const sheet of Object.values(rigSheets.hero_sword)){
        const name=sheet.key+'/'+sheet.id;
        const frames=sheet.frames.map((_,i)=>resolveDisplayFrame(scene,sheet.key,i));
        if(!frames.every(frame=>isSwordTrimPage(frame.key)))throw new Error('女剑士无损页和原图集混用。');
        if(!scene.anims.exists(name))scene.anims.create({key:name,frames,frameRate:sheet.fps,repeat:sheet.loop?-1:0});
        names.push(name);
      }
      // Pages are retained/evicted together and share the same logical clips.
      for(const texture of textures)registered.set(texture,names);
    }
  }
  for(const id of Object.keys(motions))if(id!=='mage')register('motion:'+id,[
    ['idle',0,4,5,true],['walk',4,8,14,true],['attack',12,13,22,false],['cast',25,13,22,false],['hurt',38,6,22,false],['down',44,5,18,false]
  ]);
}
