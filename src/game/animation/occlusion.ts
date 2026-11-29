import type Phaser from 'phaser';
import coverage from './visibility-data.json';

const {columns,rows}=coverage,bytesPerRow=columns/8,frameBytes=rows*bytesPerRow;
const original:Record<string,string>=coverage.sheets;
const decoded=new Map<string,Uint8Array>();
// Frames belong to their TextureManager. Evicting a room's sheets also releases its alpha cache.
const paintedMasks=new WeakMap<Phaser.Textures.Frame,Uint8Array>();
let reader:CanvasRenderingContext2D|null;
export interface BodySample {
  atlas:string;frame:number;layout:number[];originX:number;originY:number;
  scale:number;x:number;y:number;dir:number;textureFrame?:Phaser.Textures.Frame;
}
function mask(body:BodySample):Uint8Array{
  if(original[body.atlas]){
    let all=decoded.get(body.atlas);
    if(!all){all=Uint8Array.from(atob(original[body.atlas]),c=>c.charCodeAt(0));decoded.set(body.atlas,all);}
    return all.subarray(body.frame*frameBytes,(body.frame+1)*frameBytes);
  }
  const frame=body.textureFrame!;
  let bits=paintedMasks.get(frame);if(bits)return bits;
  if(!reader){
    const canvas=document.createElement('canvas');canvas.width=columns;canvas.height=rows;
    reader=canvas.getContext('2d',{willReadFrequently:true})!;
    reader.imageSmoothingEnabled=true;reader.imageSmoothingQuality='high';
  }
  reader.clearRect(0,0,columns,rows);
  reader.drawImage(frame.source.image as CanvasImageSource,frame.cutX,frame.cutY,frame.cutWidth,frame.cutHeight,0,0,columns,rows);
  const rgba=reader.getImageData(0,0,columns,rows).data;
  bits=new Uint8Array(frameBytes);
  for(let i=0;i<rows*columns;i++)if(rgba[i*4+3]>99)bits[i>>3]|=1<<(i&7);
  paintedMasks.set(frame,bits);return bits;
}
function opaque(bits:Uint8Array,col:number,row:number){return !!(bits[row*bytesPerRow+(col>>3)]&(1<<(col&7)));}
/** Read a point in the immutable, already decoded authored coverage mask.
 * Missing art returns undefined; callers can keep a conservative fallback. */
export function paintedFrameCovers(body:BodySample,x:number,y:number):boolean|undefined {
  if(!original[body.atlas])return undefined;
  const [w,h]=body.layout;
  const c=Math.floor(((x-body.x)*body.dir/body.scale+body.originX)*columns/w);
  const r=Math.floor(((y-body.y)/body.scale+body.originY)*rows/h);
  return c>=0&&r>=0&&c<columns&&r<rows&&opaque(mask(body),c,r);
}

/** Project occupied torso cells into the displayed foreground frame.
 * Heroes retain the early three-cell test. Small attacking enemies require a
 * substantial fraction of their painted torso, not an incidental tip or wing. */
export function coversPlayer(player:BodySample,front:BodySample,minShare=0):boolean{
  const [pw,ph,,,height]=player.layout,[fw,fh]=front.layout;
  const px=player.originX,py=player.originY,fx=front.originX,fy=front.originY;
  if(Math.abs(front.x-player.x)>height*player.scale*.47+Math.max(fx,fw-fx)*front.scale)return false;
  if(front.y+(fh-fy)*front.scale<player.y-height*player.scale*1.08||front.y-fy*front.scale>player.y-height*player.scale*.20)return false;
  const playerBits=mask(player),frontBits=mask(front);
  let overlaps=0,subjectCells=0;
  for(let r=0;r<rows;r++){
    const ly=(r+.5)*ph/rows-py;
    if(ly < -height*1.08||ly > -height*.20)continue;
    const ey=Math.floor(((player.y+ly*player.scale-front.y)/front.scale+fy)*rows/fh);
    if(!minShare&&(ey<0||ey>=rows))continue;
    for(let c=0;c<columns;c++){
      const lx=(c+.5)*pw/columns-px;
      if(Math.abs(lx)>height*.47||!opaque(playerBits,c,r))continue;
      if(minShare)subjectCells++;
      if(ey<0||ey>=rows)continue;
      const worldX=player.x+player.dir*lx*player.scale;
      const ex=Math.floor(((worldX-front.x)*front.dir/front.scale+fx)*columns/fw);
      if(ex>=0&&ex<columns&&opaque(frontBits,ex,ey)&&++overlaps>=3&&!minShare)return true;
    }
  }
  return overlaps>=3&&overlaps>=subjectCells*minShare;
}
