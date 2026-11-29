import Phaser from 'phaser';
import {roomPaintings} from './roomPaintings';

export const backgrounds: Record<string,string> = Object.fromEntries(
  ['sanctuary','ashwood','bellcrypt','drowned','frostpeak','sunforge','throne'].map(id=>[id,`assets/bg-${id}-hd.webp`])
);
for(const id of ['greyharbor','moonquay','frostwatch'])backgrounds[id]=`assets/world/town-${id}-stage.webp`;
export const floorRegions=['sanctuary','ashwood','bellcrypt','drowned','frostpeak','sunforge','throne'];
const props:Record<string,string[]>={sanctuary:['column','grave'],ashwood:['root','fence'],bellcrypt:['column','grave'],drowned:['waterside','column'],frostpeak:['grave','fence'],sunforge:['root','column'],throne:['column','grave']};

type RootStage='path'|'kiln';
// The original scenery's road edge is painted in front of the rear walk
// lane in this one room. Move backplane and its kiln to the same rear verge.
const kilnBackplaneOffset=64;
const kilnFloorFeatherTop=244;
const cloisterRearFloorTop=288,cloisterRearFloorHeight=162;

type Ctx=CanvasRenderingContext2D;
const rootStage=(sceneId?:string):RootStage|undefined=>sceneId==='d_rootcourt_path'?'path':sceneId==='d_rootcourt_kiln'?'kiln':undefined;
const works={
  path:{key:'prop:charcoal-camp',fallback:'prop:banner',x:651,y:387,w:228,footInset:7,tint:0xddd2d3},
  kiln:{key:'prop:charcoal-kiln',fallback:'prop:column',x:896,y:407,w:332,footInset:21,tint:0xdacbd0},
} as const;

function contact(c:Ctx){
  c.save();c.translate(64,16);c.scale(64,16);const feather=c.createRadialGradient(0,0,0,0,0,1);
  feather.addColorStop(0,'rgba(18,16,22,.66)');feather.addColorStop(.62,'rgba(21,19,23,.36)');feather.addColorStop(1,'rgba(25,20,23,0)');
  c.fillStyle=feather;c.fillRect(-1,-1,2,2);c.restore();
}
/** A single feathered mid-value strip counterweights the very busy painted roots and paving.
 * It sits below ALL actors and warning VFX; none of their pixels are post-processed. */
function atmosphere(c:Ctx,stage:RootStage){
  const rgb=stage==='kiln'?'107,110,119':'110,103,112';
  const band=c.createLinearGradient(0,0,0,360);
  const stops:[number,string][]=[
    [0,`rgba(${rgb},0)`],[.22,`rgba(${rgb},0)`],[.38,`rgba(${rgb},.13)`],[.54,`rgba(${rgb},.36)`],
    [.7,`rgba(${rgb},.39)`],[.84,`rgba(${rgb},.20)`],[1,`rgba(${rgb},0)`]
  ];
  for(const [at,color] of stops)band.addColorStop(at,color);
  c.fillStyle=band;c.fillRect(0,0,4,360);
}

export class Backdrop{
  private sky:Phaser.GameObjects.Image;
  private items:Phaser.GameObjects.GameObject[]=[];
  private floor:Phaser.GameObjects.TileSprite | undefined;
  private artOffset=0;
  private plates:string[]=[];
  private combatVeil?:Phaser.GameObjects.Rectangle;
  constructor(private readonly scene:Phaser.Scene,regionId:string,private readonly width:number,townId?:string,roomSceneId?:string){
    const key=townId&&backgrounds[townId]?townId:backgrounds[regionId]?regionId:'sanctuary';
    const title=scene.sys.settings.key==='Title',city=['greyharbor','moonquay','frostwatch'].includes(key);
    const painting=roomSceneId&&!title&&!city?roomPaintings[roomSceneId]:undefined;
    if(painting&&painting.region===key&&scene.textures.exists(painting.texture)){
      // The painted back wall and floor share one projection. Anchor it to world
      // coordinates so the floor does not slip under feet as the camera tracks.
      // Nothing coded into the art indicates a safe or dangerous spot: boss beats move.
      this.sky=scene.add.image(0,0,painting.texture).setName(painting.name)
        .setOrigin(0).setDisplaySize(Math.max(width,1280),720).setDepth(-1000);
      this.items.push(this.sky);return;
    }
    this.sky=scene.add.image(0,0,title?'bg:title':'bg:'+key).setOrigin(0).setScrollFactor(0).setDepth(-1000);
    if(title){this.sky.setDisplaySize(1280,720);this.items.push(this.sky);return;}
    if(city)this.sky.setDisplaySize(1402,720);
    else this.sky.setDisplaySize(1410,755).setY(-218);
    this.items.push(this.sky);
    if(city)return;
    const biome=floorRegions.includes(key)?key:'sanctuary', stage=biome==='ashwood'?rootStage(roomSceneId):undefined;
    // Reposition the feather of the existing paving as well; a literal cliff
    // painted in the source foreground must not look like a blocked route.
    const floorY=stage==='kiln'?kilnFloorFeatherTop:318;
    this.floor=scene.add.tileSprite(0,floorY,1280,stage==='kiln'?720-floorY:450,'floor:'+biome).setOrigin(0).setDepth(-700).setScrollFactor(0);
    this.items.push(this.floor);
    if(biome==='bellcrypt'&&width===1280&&roomSceneId==='d_belltower_script'&&this.addCloisterRearPaving())return;
    if(stage){
      if(stage==='kiln'){this.artOffset=90;this.sky.setX(-this.artOffset).setY(-218-kilnBackplaneOffset).setTint(0xd7dce1);this.floor.setTint(0xe3e6ea);}
      const work=works[stage],painted=scene.textures.exists(work.key);
      const vergeY=work.y-(stage==='kiln'?kilnBackplaneOffset:0);
      // The source cutouts have different transparent foot margins. Seat each opaque
      // silhouette where the original roadway actually meets the painted verge.
      const foot=this.plate('contact',128,32,contact);
      if(foot)this.items.push(scene.add.image(work.x,vergeY-work.footInset-1,foot)
        .setDisplaySize(work.w*.88,14).setScrollFactor(.72,1).setDepth(-699));
      const landmark=scene.add.image(work.x,vergeY,painted?work.key:work.fallback)
        .setName('rootcourt:landmark:'+stage).setOrigin(.5,1).setScrollFactor(.72,1).setDepth(-698);
      const size=painted?work.w:(stage==='path'?41:100);
      landmark.setScale(size/landmark.width).setTint(work.tint).setAlpha(.97);this.items.push(landmark);
      // One 4-pixel-wide ramp per room, below characters/telegraphs, also softens the landmark feet.
      const veil=this.plate('air:'+stage,4,360,c=>atmosphere(c,stage));
      if(veil)this.items.push(scene.add.image(0,0,veil).setName('rootcourt:air').setOrigin(0).setDisplaySize(1280,720).setScrollFactor(0).setDepth(-695));
      return;
    }
    for(let index=0;index<=Math.ceil(width/390);index++){
      const hash=Math.sin((index+13)*17.3)*13.7;
      const px=index*385+65+55*Math.cos(hash),py=358+9*Math.sin(hash),height=48+23*Math.cos(hash*.48);
      const prop=scene.add.image(px,py,'prop:'+props[biome][index%2]).setOrigin(.5,1).setDepth(-730).setScrollFactor(.50,1).setAlpha(.80);
      prop.setScale(height/prop.height).setFlipX(index%2===1);this.items.push(prop);
    }
  }
  private addCloisterRearPaving():boolean{
    // The painted graveyard and generic columns imply a wall inside the
    // walkable rear lane. Carry the same far stone through that narrow strip,
    // leaving the skyline, real ground bounds and near paving in place.
    const source=this.scene.textures.get('floor:bellcrypt').getSourceImage();
    if(!(source instanceof HTMLImageElement||source instanceof HTMLCanvasElement)||source.height<357)return false;
    const w=1280,h=cloisterRearFloorHeight;
    const key=this.plate('rear-paving',w,h,c=>{
      c.drawImage(source,0,92,source.width,265,0,0,w,h);
      const stone=c.getImageData(0,0,w,h);
      for(let i=3;i<stone.data.length;i+=4)stone.data[i]=255;
      c.putImageData(stone,0,0);
      // Retain the blue-grey ambient air of the rear scene instead of laying
      // warm neutral stone under the orange attack marks. Fade it near the deck.
      const air=c.createLinearGradient(0,0,0,h);
      air.addColorStop(0,'rgba(43,65,104,.54)');air.addColorStop(.65,'rgba(43,65,104,.54)');
      air.addColorStop(.86,'rgba(53,70,95,.39)');air.addColorStop(1,'rgba(69,77,91,.16)');
      c.fillStyle=air;c.fillRect(0,0,w,h);
      const feather=c.createLinearGradient(0,0,0,h);
      for(const [y,a] of [[0,0],[.09,.07],[.20,.67],[.26,1],[.78,1],[.90,.68],[1,0]])feather.addColorStop(y,`rgba(0,0,0,${a})`);
      c.globalCompositeOperation='destination-in';c.fillStyle=feather;c.fillRect(0,0,w,h);
      c.globalCompositeOperation='source-over';
    },'cloister-plate:');
    if(!key)return false;
    this.items.push(this.scene.add.image(0,cloisterRearFloorTop,key)
      .setName('bell-cloister:rear-paving').setOrigin(0).setDepth(-699).setScrollFactor(0));
    return true;
  }
  private plate(name:string,w:number,h:number,paint:(c:Ctx)=>void,namespace='rootcourt-plate:'):string|undefined{
    const key=namespace+name,manager=this.scene.textures;
    if(manager.exists(key))return key;
    const skin=manager.createCanvas(key,w,h);if(!skin)return;
    paint(skin.getContext());skin.refresh();this.plates.push(key);return key;
  }
  setCombat(fighting:boolean,dt:number,intro=false){
    if(!fighting&&!intro&&!this.combatVeil)return;
    const veil=this.combatVeil??(this.combatVeil=this.scene.add.rectangle(0,0,1380,820,0x14151a)
      .setOrigin(0).setPosition(-50,-50).setScrollFactor(0).setDepth(-685).setAlpha(0).setName('bg:combat-veil'));
    const goal=intro?.65:fighting?.22:0,alpha=intro?goal:veil.alpha+(goal-veil.alpha)*(1-Math.exp(-Math.max(0,dt)*11));
    veil.setAlpha(Math.abs(alpha-goal)<.003?goal:alpha);
  }
  sync(cameraX:number):void{
    if(this.sky.scrollFactorX===1)return; // Attached to world coordinates, not the screen.
    const travel=Math.min(1,Math.max(0,cameraX/Math.max(1,this.width-1280)));
    this.sky.x=-this.artOffset-(this.sky.displayWidth-1280-this.artOffset)*travel;
    if(this.floor)this.floor.tilePositionX=cameraX*.80;
  }
  destroy():void{
    for(const item of this.items)item.destroy();this.items=[];
    for(const key of this.plates)if(this.scene.textures?.exists(key))this.scene.textures.remove(key);this.plates=[];
  }
}
