export interface HitFeel {
  stopFrames:number;
  targetShakePx:number;
  knockbackPx:number|null;
  knockbackMode:'horizontal'|'launch'|'ground-bounce'|'move';
  cameraPx:number;
  cameraDirection:'hit'|'up'|'down'|'toward-player'|'none';
  cameraRecoveryMs:number;
  zoom:number;
  flashFrames:number;
  flashMode:'target'|'fullscreen'|'edge-red'|'none';
  flashOpacity:number;
  sparkPx:number|null;
  sparkStyle:'default'|'ground-crack'|'shield'|'move'|'none';
  timeScale:number;
  slowMs:number;
}

const feel=(stopFrames:number,targetShakePx:number,knockbackPx:number|null,cameraPx:number,flashFrames:number,sparkPx:number|null,extra:Partial<HitFeel>={}):HitFeel=>({
  stopFrames,targetShakePx,knockbackPx,knockbackMode:'horizontal',cameraPx,cameraDirection:'hit',cameraRecoveryMs:120,zoom:1,
  flashFrames,flashMode:'target',flashOpacity:1,sparkPx,sparkStyle:'default',timeScale:1,slowMs:0,...extra,
});

export const hitFeel={
  light:feel(4,3,14,2,1,64),
  light_mid:feel(5,4,20,3,2,80),
  launch:feel(6,4,10,5,2,96,{knockbackMode:'launch',cameraDirection:'up'}),
  finisher:feel(9,6,70,8,3,140,{zoom:1.04,timeScale:.35,slowMs:120}),
  heavy:feel(8,6,60,7,3,120),
  slam:feel(8,6,0,8,2,128,{knockbackMode:'ground-bounce',cameraDirection:'down',sparkStyle:'ground-crack'}),
  break:feel(12,8,40,10,4,160,{zoom:1.06,timeScale:.25,slowMs:250}),
  parry:feel(10,0,50,6,2,180,{flashMode:'fullscreen',flashOpacity:.35,timeScale:.3,slowMs:200}),
  room_clear:feel(14,0,null,0,3,null,{knockbackMode:'move',cameraDirection:'none',zoom:1.08,sparkStyle:'move',timeScale:.2,slowMs:400}),
  ultimate:feel(15,7,65,9,4,180,{zoom:1.08,flashMode:'fullscreen',flashOpacity:.69,cameraRecoveryMs:215}),
  guard:feel(3,2,8,1,0,48,{flashMode:'none',flashOpacity:0,sparkStyle:'shield'}),
  player_hurt:feel(5,4,30,4,0,0,{cameraDirection:'toward-player',flashMode:'edge-red',sparkStyle:'none'}),
} satisfies Record<string,HitFeel>;

export const hitFeelRules={
  repeatStopFrames:2,eliteKnockbackScale:.6,bossTargetShakeScale:.5,
  zoomInMs:60,zoomOutMs:200,reducedCameraScale:.3,reducedFlashOpacity:.5,
};

export type HitFeelLevel=keyof typeof hitFeel;
const normalByMove:Readonly<Partial<Record<string,HitFeelLevel>>>={
  ground_1:'light',ground_2:'light',ground_3:'light_mid',ground_4:'launch',ground_5:'light_mid',ground_6:'finisher',
  air_1:'light',air_2:'light',air_3:'finisher',
};

export function impactLevel(move:string,impact:'guard'|'break'|'slam'|'launch'|'heavy'|'tap',enemy:boolean):HitFeelLevel {
  if(!enemy)return 'player_hurt';
  if(move==='boss_execute')return 'break';
  if(move==='ultimate_final')return 'ultimate';
  if(impact==='guard'||impact==='break')return impact;
  return normalByMove[move]??(impact==='tap'?'light':impact);
}

/** Convert total displacement into velocity under the fixed-step exponential drag. */
export const knockbackVelocity=(distance:number,step:number,elite:boolean)=>distance*(elite?hitFeelRules.eliteKnockbackScale:1)*(-Math.expm1(-8*step))/step;
