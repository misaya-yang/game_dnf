interface RoomPainting{region:string;texture:string;name:string;props?:readonly string[]}
export const roomPaintings:Readonly<Record<string,RoomPainting>>={
  d_belltower_chief:{region:'bellcrypt',texture:'bg:bell-vault',name:'bell-vault:interior'},
  d_belltower_vestry:{region:'bellcrypt',texture:'bg:bell-vestry',name:'bell-vestry:interior',props:['prop:lead-seal-desk','prop:lead-seal-desk-open']},
};


export const isVestryThreatDesk=(sceneId:string|undefined,objectId:string)=>
  sceneId==='d_belltower_vestry'&&objectId==='bell_roll_note';
// Do not spread the readability treatment to unrelated reused props or escort art.
export const revealStoryForeground=(sceneId:string|undefined,objectId:string)=>
  sceneId==='d_rootcourt_hollow'&&objectId==='seventh_lamp_rescue'||
  isVestryThreatDesk(sceneId,objectId)||
  sceneId==='d_waxarchive_stack'&&objectId==='deposition';
export const revealCaptive=(sceneId:string|undefined)=>sceneId==='d_rootcourt_hollow';

// The small moth is the observed disappearing attack source. Never fade remote enemies,
// every desk in the game, or this desk merely because a resting/defeated moth is nearby.
export const isLiveMothAttack=(a:{definitionId:string;dead:boolean;action:{phase:string}|null})=>
  a.definitionId==='moth'&&!a.dead&&(a.action?.phase==='startup'||a.action?.phase==='active');
