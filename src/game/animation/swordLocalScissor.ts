/**
 * Build an integer WebGL scissor that provably contains the unchanged full
 * quad's two affine strip mappings over the sampled source region.
 * Packed trim includes two transparent source pixels; extend by one more
 * source texel and two framebuffer pixels for raster/float/MSAA rounding.
 */
export type Box = [number, number, number, number];
export const createSwordCutBounds = (x:number,y:number,width:number,height:number):Box => [
  Math.max(0,x-1)/512,Math.max(0,y-1)/512,
  Math.min(512,x+width+1)/512,Math.min(512,y+height+1)/512
];

const physicalPad=2;
// Avoid promising affine/numeric equivalence for pathological zooms or huge
// offscreen coordinates. Retain the shader-only path in such contexts.
const supportedPhysicalRange=16384;

export function sameBox(a:ReadonlyArray<number>,b:ReadonlyArray<number>):boolean{
  return a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]&&a[3]===b[3];
}

export function swordLocalScissor(
  buffer:Float32Array, cut:Box, width:number,height:number,
  viewport:ReadonlyArray<number>, camera:ReadonlyArray<number>, out:Box
):boolean{
  const vw=viewport[2],vh=viewport[3];
  if(!(width>0&&height>0&&width<=supportedPhysicalRange&&height<=supportedPhysicalRange&&
       vw>0&&vh>0&&vw<=supportedPhysicalRange&&vh<=supportedPhysicalRange&&buffer.length>=23&&
       cut[0]>=0&&cut[0]<cut[2]&&cut[2]<=1&&cut[1]>=0&&cut[1]<cut[3]&&cut[3]<=1))return false;
  for(let i=0;i<4;i++){
    if(!Number.isSafeInteger(viewport[i])||!Number.isSafeInteger(camera[i])||
        Math.abs(viewport[i])>supportedPhysicalRange||Math.abs(camera[i])>supportedPhysicalRange)return false;
  }
  if(!(camera[2]>=0&&camera[3]>=0))return false;
  const sx=vw/width,sy=-vh/height;
  // Actual BatchHandlerQuad ABI in pinned Phaser 4.2.1: BL,TL,BR,TR,
  // each at 7 Float32 slots. The shader's unchanged projection is Ortho
  // [0,width]×[height,0]. WebGL scissor lives in bottom-up viewport pixels.
  const left=viewport[0],top=viewport[1]+vh;
  if(!projectAxis(buffer,cut,0,sx,left,out)||!projectAxis(buffer,cut,1,sy,top,out))return false;
  const cx=camera[0],cy=camera[1];
  const x=Math.max(cx,Math.min(cx+camera[2],Math.floor(out[0]-physicalPad)));
  const y=Math.max(cy,Math.min(cy+camera[3],Math.floor(out[1]-physicalPad)));
  const x1=Math.max(x,Math.min(cx+camera[2],Math.ceil(out[2]+physicalPad)));
  const y1=Math.max(y,Math.min(cy+camera[3],Math.ceil(out[3]+physicalPad)));
  out[0]=x;out[1]=y;out[2]=x1-x;out[3]=y1-y;
  return !sameBox(out,camera);
}
function projectAxis(buffer:Float32Array,c:Box,axis:0|1,scale:number,offset:number,out:Box){
  const bl=offset+scale*buffer[axis],tl=offset+scale*buffer[7+axis];
  const br=offset+scale*buffer[14+axis],tr=offset+scale*buffer[21+axis];
  if(!(Math.max(Math.abs(bl),Math.abs(tl),Math.abs(br),Math.abs(tr))<=supportedPhysicalRange))return false;
  // GL triangle strip joins TL→BR. Overbound BOTH affine triangle maps
  // over the WHOLE logical rectangle, not bilinear mixing of rounded vertices.
  // This also covers roundPixels, shear, rotation, and either facing.
  const u0=c[0],v0=c[1],u1=c[2],v1=c[3];
  const bu=br-bl,bv=bl-tl,tu=tr-tl,tv=br-tr;
  out[axis]=tl+Math.min(
    bu*(bu<0?u1:u0)+bv*(bv<0?v1:v0),
    tu*(tu<0?u1:u0)+tv*(tv<0?v1:v0)
  );
  out[axis+2]=tl+Math.max(
    bu*(bu<0?u0:u1)+bv*(bv<0?v0:v1),
    tu*(tu<0?u0:u1)+tv*(tv<0?v0:v1)
  );
  return true;
}
