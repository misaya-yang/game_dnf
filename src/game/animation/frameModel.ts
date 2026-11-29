import type {Direction} from '../../shared/types';
import {poseOrigin,type RigPose,type Point} from './rigSheets';

export interface FrameModel{
  key:string; frame:number; layout:number[]; origin:Point; scale:number; facing:Direction;
  hand:Point; tip:Point; emit:Point;
}
export function painted(pose:RigPose,height:number):FrameModel{
  const {sheet,index}=pose,f=sheet.frames[index];
  return {key:sheet.key,frame:index,layout:sheet.layout,origin:poseOrigin(pose),scale:height/sheet.layout[4],facing:sheet.facing,
    hand:f.hand,tip:f.tip,emit:f.emit};
}
