import Phaser from 'phaser';
import { sameBox,swordLocalScissor,type Box } from './swordLocalScissor';

type Drawing=Phaser.Renderer.WebGL.DrawingContext;
type Parameters=Phaser.Types.Renderer.WebGL.WebGLGlobalParameters;
type Scissor={enable?:boolean;box:number[]};

/** The sole renderer allowed to set these temporary scissors is this sword's
 * already-immediate, one-quad batch. Do not modify the camera context / manager. */
export class OriginalSwordScissorBatch extends Phaser.Renderer.WebGL.RenderNodes.BatchHandlerQuadSingle{
  private source:Drawing|null=null;
  private readonly drawView=new SwordDrawView();
  private readonly clip:Box=[0,0,0,0];
  private readonly clippedState:Parameters={scissor:{box:this.clip}};
  private readonly restore={box:null as number[]|null};
  private readonly restoreState:Parameters={scissor:this.restore};
  private camera:ReadonlyArray<number>|null=null;
  cut:Box|null=null;

  run(context:Drawing):void{
    // Standard quad shader/vertex ABI only. Unsupported contexts still use
    // the strict shader without scissoring (never hide the sword).
    const state=context.state;
    const parent=state.scissor as Scissor|undefined;
    const view=state.viewport as unknown as number[]|undefined;
    const vertices=this.vertexBufferLayout.buffer.viewF32;
    if(this.source||this.instanceCount!==1||this.floatsPerInstance!==28||
       !this.cut||!vertices||!parent?.enable||parent.box?.length!==4||view?.length!==4||
       !swordLocalScissor(vertices,this.cut,context.width,context.height,view,parent.box,this.clip)){
      super.run(context);return;
    }
    this.source=context;
    this.camera=parent.box;
    this.drawView.source=context;
    this.drawView.afterBegin=this.applyLocalScissor;
    try{
      // Only the pinned BatchHandlerQuad.run / renderer.drawElements see
      // this narrow façade. Other nodes continue to see the original context.
      super.run(this.drawView as unknown as Drawing);
    }finally{
      try{
        if(this.restore.box)context.renderer.glWrapper.updateScissorBox(this.restoreState);
      }finally{
        this.restore.box=null;
        this.camera=null;
        this.source=null;
        this.drawView.source=null;
        this.drawView.afterBegin=null;
      }
    }
  }
  private readonly applyLocalScissor=()=>{
    const wrapper=this.source!.renderer.glWrapper;
    const actual=wrapper.state.scissor as Scissor|undefined;
    // The original beginDraw has just brought the actual framebuffer,
    // viewport and camera state current. Preserve the actual box, and
    // touch no GL bindings, viewport, enables, or camera objects.
    if(actual?.enable&&this.camera&&sameBox(actual.box,this.camera)){
      this.restore.box=actual.box;
      wrapper.updateScissorBox(this.clippedState);
    }
  };
}

/** Supplies the read-only context surface consumed by this one Quad.run.
 * The original beginDraw retains responsibility for framebuffer/GL defaults. */
class SwordDrawView{
  source:Drawing|null=null;
  afterBegin:(()=>void)|null=null;
  get renderer(){return this.source!.renderer;}
  get width(){return this.source!.width;}
  get height(){return this.source!.height;}
  get camera(){return this.source!.camera;}
  get useCanvas(){return this.source!.useCanvas;}
  get state(){return this.source!.state;}
  beginDraw(){this.source!.beginDraw();this.afterBegin!();}
}
