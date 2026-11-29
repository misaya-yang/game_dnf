interface Foot {x:number;y:number;z:number}
interface Nameplate {x:number;y:number;height:number;width:number}
const gap=8;

/** The NPC has the name, not the player walking under it. World-space pixels. */
export function townNameplate(foot:{x:number;y:number},drawingHeight:number,width:number,height:number,p:Foot):Nameplate{
 const base=foot.y-drawingHeight-gap;
 const headUpper=p.y-p.z-124, headLower=p.y-p.z-64;
 const horizontallyNear=Math.abs(foot.x-p.x)<=width/2+38;
 // Clear the whole upper-body band when the hero crosses behind the NPC.
 // Jumping uses the actual visual foot, so the badge cannot return through the face.
 const needsClearance=horizontallyNear&&base+height>=headUpper&&base<=headLower;
 const y=needsClearance?Math.min(base,headUpper-height-gap):base;
 return {x:foot.x,y,width,height};
}
