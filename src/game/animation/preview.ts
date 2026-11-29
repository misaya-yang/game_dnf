import Phaser from 'phaser';
import { motions, preloadVisuals, preloadPreviewActors, registerClips } from './load';
import { rigSheets, type Point, type RigSheet } from './rigSheets';
import {hasDisplaySheet,isSwordTrimPage,resolveDisplayFrame} from './swordTrim';
import {bindSwordTrimRaster} from './swordTrimRaster';

const names:Record<string,string>={swordsman:'巡烬剑士',mage:'星契法师',melee:'负薪亡卒',ranged:'枯弦猎手',shield:'缠根骑士',charger:'棘背猎犬',toll_sawyer:'拦桥锯手·独耳',rootnode:'寄命根结',
  caster:'提灯司祭',flier:'幽翅蛾',rootwarden:'缠根监守·赫尔',bellsaint:'无声钟圣',tidalwidow:'潮汐孀后',frostking:'霜骸王',sunbeast:'噬日狮',ringless:'无王者',
  idle:'待机',run:'跑步',turn:'转身',jump:'起跳与滞空',land:'落地',guard:'防御',charge:'蓄力',hurt:'受击',down:'倒地',getup:'起身',dash:'冲步',dodge:'回避',drink:'饮药',
  attack_01:'探锋',attack_02:'回刃',attack_03:'贯步',attack_04:'挑烬',attack_05:'回环',attack_06:'断誓',heavy:'重击',draw:'拔剑',air_01:'空中飞切',air_02:'空中折翼',plunge:'下劈',
  skill_wave:'贯穿剑气',skill_return:'折返双波',skill_rush:'突进连斩',skill_blades:'飞剑召回',skill_field:'剑阵',skill_awaken:'五誓觉醒',recover:'归架',
  firebolt:'火弹',frost:'凝霜针',chain:'雷链',pillar:'火柱',field:'领域',meteor:'陨星',ward:'星幕',beam:'光束',iceburst:'冰爆',walk:'移动',attack:'武器攻击',cast:'引导',slam:'地刺',nova:'万棘加冕'};
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const actor=el<HTMLSelectElement>('actor'),clip=el<HTMLSelectElement>('clip'),speed=el<HTMLSelectElement>('speed'),slider=el<HTMLInputElement>('scrub');
const anchors=el<HTMLInputElement>('anchors'),play=el<HTMLButtonElement>('play'),count=el<HTMLOutputElement>('count');
const option=(id:string)=>{const o=document.createElement('option');o.value=id;o.textContent=names[id]??id;return o;};
const roles=new Set(['swordsman','mage',...Object.keys(rigSheets).filter(x=>x!=='hero_sword'),...Object.keys(motions).filter(x=>x!=='mage')]);
for(const id of roles)actor.add(option(id));
interface Entry {key:string;start:number;n:number;layout:number[];fps:number;sheet?:RigSheet;grips?:number[][];tips?:number[][]}
let entries=new Map<string,Entry>(),index=0,playing=true,elapsed=0,view:Preview|undefined;
function updateClips(){
  const job=actor.value,art=rigSheets[job==='swordsman'?'hero_sword':job];entries=new Map();clip.replaceChildren();
  if(art)for(const [id,s] of Object.entries(art))entries.set(id,{key:s.key,start:0,n:s.frames.length,layout:s.layout,fps:s.fps,sheet:s});
  else if(motions[job]){
    const {layout,grips,tips}=motions[job];
    for(const [id,start,n,fps] of [['idle',0,4,5],['walk',4,8,14],['attack',12,13,22],['cast',25,13,22],['hurt',38,6,22],['down',44,5,18]] as const)
      entries.set(id,{key:'motion:'+job,start,n,layout,fps,grips,tips});
  }
  for(const id of entries.keys())clip.add(option(id));reset(false);
  void view?.selectRigs([job]);
}
function reset(paint=true){index=0;elapsed=0;slider.max=String((entries.get(clip.value)?.n??1)-1);if(paint)view?.paint();}
function pause(){playing=false;play.textContent='播放';}
function seek(i:number){pause();const e=entries.get(clip.value);if(!e)return;index=(i+e.n)%e.n;elapsed=index/e.fps;view?.paint();}
actor.onchange=updateClips;clip.onchange=()=>reset();play.onclick=()=>{playing=!playing;play.textContent=playing?'暂停':'播放';};
el('prev').onclick=()=>seek(index-1);el('next').onclick=()=>seek(index+1);
slider.oninput=()=>seek(Number(slider.value));anchors.onchange=()=>view?.paint();updateClips();
class Preview extends Phaser.Scene{
  body!:Phaser.GameObjects.Sprite;guide!:Phaser.GameObjects.Graphics;
  private selection=0;private loading=Promise.resolve();
  constructor(){super('motion-preview');}
  preload(){preloadVisuals(this);preloadPreviewActors(this,[actor.value]);}
  create(){
    registerClips(this);
    const base=this.add.graphics().setDepth(-100).fillStyle(0x1c252c).fillRect(0,0,960,480);
    for(let i=0;i<12;i++)base.lineStyle(1,0x425056,.26).lineBetween(0,80+i*28,960,80+i*28);
    base.lineStyle(1,0xc1aa7c,.60).lineBetween(0,380,960,380);
    this.add.ellipse(480,381,119,14,0x04080b,.47).setDepth(-10);
    this.body=this.add.sprite(480,380,'__DEFAULT').setName('actor:preview');this.guide=this.add.graphics().setDepth(4);view=this;this.paint();
    Object.defineProperty(window,'ashenMotionPreview',{value:this,configurable:true});
    el('status').textContent='金色十字为脚底原点，青线连握点与武器尖端，紫点为发射点。';
    document.body.dataset.renderer=this.game.renderer.type===Phaser.WEBGL?'WebGL':'Canvas';
  }
  selectRigs(jobs:readonly string[]):Promise<void>{
    const token=++this.selection;
    bindSwordTrimRaster(this.body,false);
    this.body.setTexture('__DEFAULT').setVisible(false);this.guide.clear();delete document.body.dataset.sheet;delete document.body.dataset.gpuTexture;
    this.loading=this.loading.then(async()=>{
      if(token!==this.selection)return;
      preloadPreviewActors(this,jobs);
      if(this.load.list.size>0)await new Promise<void>(resolve=>{this.load.once('complete',resolve);this.load.start();});
      if(token!==this.selection)return;
      registerClips(this);this.paint();
    });
    return this.loading;
  }
  paint(){
    const d=entries.get(clip.value);if(!d||!hasDisplaySheet(this,d.key))return;
    index=Math.min(index,d.n-1);const frame=d.start+index,[w,h,px,py,height]=d.layout,scale=270/height;
    const f=d.sheet?.frames[index],ox=px+(f?.motionX??0),oy=py+(f?.motionY??0),mirror=d.sheet?.facing===-1,sign=mirror?-1:1;
    const fx=(x:number)=>480+sign*(x-ox)*scale,fy=(y:number)=>380+(y-oy)*scale;
    const display=resolveDisplayFrame(this,d.key,frame);
    this.body.setTexture(display.key,display.frame).setVisible(true).setOrigin(mirror?1-ox/w:ox/w,oy/h).setFlipX(mirror).setScale(scale);
    bindSwordTrimRaster(this.body,isSwordTrimPage(display.key));
    const g=d.grips?.[frame],t=d.tips?.[frame],hand:Point=f?.hand??[px+(g?.[0]??0),py+(g?.[1]??0)],tip:Point=f?.tip??[px+(t?.[0]??0),py+(t?.[1]??0)];
    this.guide.clear();
    if(anchors.checked){
      this.guide.lineStyle(2,0xdab87e,.9).lineBetween(469,380,491,380).lineBetween(480,371,480,389);
      this.guide.lineStyle(1.3,0x83d9ce,.88).lineBetween(fx(hand[0]),fy(hand[1]),fx(tip[0]),fy(tip[1]));
      this.guide.strokeCircle(fx(hand[0]),fy(hand[1]),4).strokeCircle(fx(tip[0]),fy(tip[1]),3);
      if(f)this.guide.lineStyle(1.2,0xefb3ff,.95).strokeCircle(fx(f.emit[0]),fy(f.emit[1]),5);
    }
    slider.value=String(index);count.value=(index+1)+' / '+d.n+' 帧';
    document.body.dataset.frame=String(frame);document.body.dataset.sheet=d.key;
    document.body.dataset.gpuTexture=display.key;
  }
  update(_time:number,dt:number){
    if(!playing)return;const d=entries.get(clip.value);if(!d||!hasDisplaySheet(this,d.key))return;
    elapsed+=dt*.001*Number(speed.value);const next=Math.floor(elapsed*d.fps)%d.n;if(next!==index){index=next;this.paint();}
  }
}
new Phaser.Game({type:Phaser.AUTO,parent:'stage',width:960,height:480,backgroundColor:'#1c252c',scene:[Preview],banner:false});
