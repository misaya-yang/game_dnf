import Phaser from 'phaser';
import { createSwordCutBounds,type Box } from './swordLocalScissor';
import { OriginalSwordScissorBatch } from './swordScissorBatch';

/** Keep the pre-trim 512-square vertex grid. Only the uniform crop rectangle and atlas UVs change. */
interface OriginalCanvasUV {
  uv:{x:number;y:number;u0:number;v0:number;u1:number;v1:number};
  cut:Box;
  screenCut:Box;
}
type SingleBatch=Phaser.Renderer.WebGL.RenderNodes.BatchHandlerQuadSingle;
class OriginalSwordTexturer extends Phaser.Renderer.WebGL.RenderNodes.RenderNode{
  frame!:Phaser.Textures.Frame;
  readonly frameWidth=512;
  readonly frameHeight=512;
  uvSource!:OriginalCanvasUV['uv'];
  private readonly cached=new WeakMap<Phaser.Textures.Frame,OriginalCanvasUV>();
  constructor(manager:Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager,private readonly batch:SingleBatch){
    super('AshSwordOriginalCanvasTexturer',manager);
  }
  run(context:Phaser.Renderer.WebGL.DrawingContext,object:Phaser.GameObjects.Sprite){
    this.onRunBegin(context);
    const f=this.frame=object.frame;
    let v=this.cached.get(f);
    if(!v){
      const w=f.source.width,h=f.source.height;
      const u0=(f.cutX-f.x)/w,v0=1-(f.cutY-f.y)/h;
      v={uv:{x:0,y:0,u0,v0,u1:u0+512/w,v1:v0-512/h},cut:[f.u0,f.v1,f.u1,f.v0],
         screenCut:createSwordCutBounds(f.x,f.y,f.cutWidth,f.cutHeight)};
      this.cached.set(f,v);
    }
    this.uvSource=v.uv;
    // The single-instance batch is drawn immediately, so this uniform can't spill into any other sprite.
    this.batch.programManager.setUniform('uAshSwordCut',v.cut);
    if(this.batch instanceof OriginalSwordScissorBatch)this.batch.cut=v.screenCut;
    this.onRunEnd(context);
  }
}
type ReadyRaster={batch:SingleBatch;texturer:OriginalSwordTexturer;prepareMs:number};
const raster=new WeakMap<Phaser.Game,ReadyRaster|null>();
const attached=new WeakSet<Phaser.GameObjects.Sprite>();
/** Called only before queueing a supported packed swordsman, never at title or for mage. */
export function prepareSwordTrimRaster(game:Phaser.Game):boolean{
  if(raster.has(game))return !!raster.get(game);
  const begin=performance.now();
  try{
    const renderer=game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    const gl=renderer.gl;
    const p=gl?.getShaderPrecisionFormat(gl.FRAGMENT_SHADER,gl.HIGH_FLOAT);
    if(!p||p.precision<21){raster.set(game,null);return false;}
    const manager=renderer.renderNodes;
    // This isolated B6 experiment defaults only to the qualified exact raster.
    // The shader-only arm is kept as a diagnostic control, not a fallback.
    const fullOnly=new URLSearchParams(globalThis.location?.search||'').get('swordRaster')==='full';
    const vp=gl.getShaderPrecisionFormat(gl.VERTEX_SHADER,gl.HIGH_FLOAT);
    if(!fullOnly&&(!vp||vp.precision<21)){raster.set(game,null);return false;}
    const PrivateBatch=fullOnly
      ?Phaser.Renderer.WebGL.RenderNodes.BatchHandlerQuadSingle:OriginalSwordScissorBatch;
    const batch=new PrivateBatch(manager,{name:'AshSwordOriginalCanvasBatch',shaderName:'AshSwordOriginalCanvas'});
    batch.programManager.addAddition({name:'AshSwordOriginalCanvasMask',additions:{
      fragmentDefine:'uniform highp vec4 uAshSwordCut;',
      texCoord:'if (any(lessThan(texCoord, uAshSwordCut.xy)) || any(greaterThan(texCoord, uAshSwordCut.zw))) { discard; }'
    }});
    // Warm the single-texture shader inside sword loading, before the first usable frame.
    if(!batch.programManager.getCurrentProgramSuite()){raster.set(game,null);return false;}
    const texturer=new OriginalSwordTexturer(manager,batch);
    manager.addNode(batch.name,batch);manager.addNode(texturer.name,texturer);
    raster.set(game,{batch,texturer,prepareMs:performance.now()-begin});
    return true;
  }catch{
    // Unsupported shader/context doesn't make the ordinary sword art unavailable.
    raster.set(game,null);return false;
  }
}
export function bindSwordTrimRaster(object:Phaser.GameObjects.Sprite,packed:boolean):void{
  if(attached.has(object)===packed)return;
  if(packed){
    const nodes=raster.get(object.scene.sys.game);
    if(!nodes)throw new Error('剑士原画布着色器未就绪。');
    object.setRenderNodeRole('Texturer',nodes.texturer).setRenderNodeRole('BatchHandler',nodes.batch);
    attached.add(object);
  }else{
    object.setRenderNodeRole('Texturer',null).setRenderNodeRole('BatchHandler',null);
    attached.delete(object);
  }
}
export function swordTrimRasterStatus(game:Phaser.Game){
  const m=raster.get(game);
  return {mode:m?'original-canvas-shader':raster.has(game)?'unavailable':'not-needed',prepareMs:m?.prepareMs??null,
    scissor:m?.batch instanceof OriginalSwordScissorBatch};
}
