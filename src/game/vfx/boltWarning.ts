type GroundPoint={x:number;y:number};
/** A line of projectile centers swept against a grounded player's XY contact box. */
export function boltGroundPolygon(start:GroundPoint,end:GroundPoint,half:GroundPoint):GroundPoint[]{
  const points=[start,end].flatMap(p=>[-1,1].flatMap(ax=>[-1,1].map(ay=>({x:p.x+ax*half.x,y:p.y+ay*half.y}))))
    .sort((a,b)=>a.x-b.x||a.y-b.y).filter((p,i,x)=>!i||p.x!==x[i-1].x||p.y!==x[i-1].y);
  const cross=(a:GroundPoint,b:GroundPoint,c:GroundPoint)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const halfHull=(side:GroundPoint[])=>{
    const hull:GroundPoint[]=[];
    for(const p of side){while(hull.length>=2&&cross(hull.at(-2)!,hull.at(-1)!,p)<=0)hull.pop();hull.push(p);}
    return hull.slice(0,-1);
  };
  return [...halfHull(points),...halfHull([...points].reverse())];
}

type GroundRect={left:number;right:number;top:number;bottom:number};
export function boltGroundClip(width:number):GroundRect{return {left:38,right:width-38,top:332,bottom:566};}
const sides=(b:GroundRect)=>[
 ['x',b.left,1],['x',b.right,-1],['y',b.top,1],['y',b.bottom,-1]
] as const;
const mix=(a:GroundPoint,b:GroundPoint,t:number)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
export function clipBoltPolygon(points:GroundPoint[],bounds:GroundRect):GroundPoint[]{
 for(const [axis,edge,sign] of sides(bounds)){
  points=points.flatMap((p,i,all)=>{
   const prev=all[(i+all.length-1)%all.length],pIn=(p[axis]-edge)*sign>=0,qIn=(prev[axis]-edge)*sign>=0;
   if(pIn===qIn)return pIn?[p]:[];
   const hit=mix(prev,p,(edge-prev[axis])/(p[axis]-prev[axis]));
   return pIn?[hit,p]:[hit];
  });
 }
 return points;
}
export function clipBoltCenter(a:GroundPoint,b:GroundPoint,bounds:GroundRect):GroundPoint[]{
 let from=0,to=1;
 for(const [axis,edge,sign] of sides(bounds)){
   const dx=(b[axis]-a[axis])*sign,offset=(a[axis]-edge)*sign;
   if(Math.abs(dx)<1e-8){if(offset<0)return [];continue;}
   const t=-offset/dx;if(dx>0)from=Math.max(from,t);else to=Math.min(to,t);
   if(from>to)return [];
 }
 return [mix(a,b,from),mix(a,b,to)];
}
