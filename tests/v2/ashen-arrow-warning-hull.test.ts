import {expect,it} from 'vitest';
import {shotEntry,shotGroundExtents} from '../../src/game/combat/collision';
import {actorBase} from '../../src/game/combat/model';
import {boltGroundPolygon} from '../../src/game/vfx/boltWarning';

it.each([[1,0],[-1,0],[1,56],[-1,-68]])('弓的脚点警示与射线受击盒同源 %s/%s',(dir,slope)=>{
 const player=actorBase('player',400,445),start={x:390,y:420,z:58},end={x:390+240*dir,y:420+slope,z:58};
 const half=shotGroundExtents(player,12);
 expect(half).toEqual({x:31,y:20.6});
 const poly=boltGroundPolygon(start,end,half);
 for(let i=-8;i<=19;i++)for(let j=-9;j<=17;j++){
   player.x=start.x+i*15.23*dir;player.y=start.y+j*9.23;
   const inWarning=poly.every((p,i)=>{
     const q=poly[(i+1)%poly.length];
     return (q.x-p.x)*(player.y-p.y)-(q.y-p.y)*(player.x-p.x)>=-1e-7;
   });
   expect(inWarning).toBe(Number.isFinite(shotEntry(start,end,player,12)));
 }
});

it('裁危险图层到实步边缘，不误裁仍覆盖边界的碰撞外沿',async()=>{
 const {boltGroundClip,clipBoltCenter,clipBoltPolygon}=await import('../../src/game/vfx/boltWarning');
 const a={x:100,y:330},b={x:1290,y:652};
 const clip=boltGroundClip(1280),half={x:31,y:20.6};
 const rows=clipBoltPolygon(boltGroundPolygon(a,b,half),clip);
 expect(rows.length).toBeGreaterThan(3);
 for(const p of [...rows,...clipBoltCenter(a,b,clip)]){
   expect(p.x).toBeGreaterThanOrEqual(38-1e-7);expect(p.x).toBeLessThanOrEqual(1242+1e-7);
   expect(p.y).toBeGreaterThanOrEqual(332-1e-7);expect(p.y).toBeLessThanOrEqual(566+1e-7);
 }
 expect(clipBoltCenter({x:100,y:315},{x:800,y:315},clip)).toEqual([]);
 expect(clipBoltPolygon(boltGroundPolygon({x:100,y:315},{x:800,y:315},half),clip).length).toBeGreaterThan(0);
});
