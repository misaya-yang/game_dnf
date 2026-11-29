/** Combat's shallow ground slab: y distance is scaled before testing a disk. */
export const GROUND_DEPTH_SCALE=1.65;
type Point={x:number;y:number};
export const laneDistance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,(a.y-b.y)*GROUND_DEPTH_SCALE);
export const radialContactRadius=(authoredRadius:number,boss=false)=>authoredRadius+(boss?26:8);
/** The warning is read at the player's feet, not at the tip of their sprite. */
export function slamWarningAxes(authoredRadius:number){
  const x=radialContactRadius(authoredRadius);
  return {x,y:x/GROUND_DEPTH_SCALE};
}


// The moving hostile nova is measured in the same scaled foot plane as its collision.
export const ENEMY_NOVA_HALF_BAND=30;
export function expandingNovaWarningAxes(radius:number,progress?:number){
  const wave=(progress??1)*radius;
  const axes=(r:number)=>({x:r,y:r/GROUND_DEPTH_SCALE});
  return {outer:axes(wave+ENEMY_NOVA_HALF_BAND),
    inner:progress===undefined||wave<=ENEMY_NOVA_HALF_BAND?null:axes(wave-ENEMY_NOVA_HALF_BAND)};
}
