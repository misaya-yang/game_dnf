import source from '../../../assets/sprites_v2/hero_sword/manifest.json';
import firstBatchSockets from './sword-sockets.json';
import { supplements } from './supplements';
import type { Direction } from '../../shared/types';

export type Point = readonly [number, number];
export interface PaintedFrame {
  hand: Point;
  tip: Point;
  emit: Point;
  foot: Point;
  contactStart?:Point;
  contactEnd?:Point;
  motionX: number;
  motionY: number;
  lift: number;
  phase?: string;
}
export interface RigSheet {
  role: string;
  id: string;
  key: string;
  layout: number[];
  facing: Direction;
  frames: PaintedFrame[];
  fps: number;
  loop: boolean;
  contact: number;
}
interface SourceFrame {
  hand: number[];
  tip: number[];
  emit?: number[];
  foot?: number[];
  contactStart?:number[];
  contactEnd?:number[];
  motionOffset?: number[];
  bakedElevationPx?: number;
  phase?: string;
}
export interface Supplement {
  frameWidth: number;
  frameHeight: number;
  pivot: number[];
  bodyHeight: number;
  sourceFacing?: Direction;
  actions: Record<string, {
    frameCount: number; fps: number; loop: boolean; frames: SourceFrame[];
    keyFrames?: number[]; sourceFacing?: Direction;
  }>;
}

export const firstExpedition: Readonly<Record<string,string>> = {
  ashbone:'melee', thornhound:'charger', cinderbow:'ranged', rootguard:'shield', toll_sawyer:'toll_sawyer', rootwarden:'rootwarden', ritual_anchor:'rootnode'
};
export const rigSheets: Record<string, Record<string, RigSheet>> = {};
const point = (p: readonly number[]): Point => [p[0], p[1]];
function register(role: string, id: string, layout: number[], facing: Direction,
                  frames: SourceFrame[], fps: number, loop: boolean, contact?: number): void {
  const [,, px, py] = layout;
  const poses = frames.map((frame): PaintedFrame => ({
    hand: point(frame.hand), tip: point(frame.tip), emit: point(frame.emit ?? frame.tip),
    contactStart:frame.contactStart&&point(frame.contactStart), contactEnd:frame.contactEnd&&point(frame.contactEnd),
    foot: point(frame.foot ?? [px, py]), motionX: frame.motionOffset?.[0] ?? 0, motionY: frame.motionOffset?.[1] ?? 0,
    lift: frame.bakedElevationPx ?? 0, phase: frame.phase
  }));
  const firstActive = poses.findIndex(f => f.phase === 'active');
  const mark = contact ?? (firstActive >= 0 ? firstActive : Math.round((poses.length - 1) * .65));
  const table = rigSheets[role] ??= {};
  table[id] = { role, id, key: 'actor:' + role + ':' + id, layout, facing, frames: poses, fps, loop, contact: mark };
}

// One unit of scale for the entire first batch: the idle crown is at y124, the ground at y448.
// Only the frames that were drawn airborne surrender their baked height to the physical Z axis.
const baseLayout = [source.frameWidth, source.frameHeight, source.pivot.x, source.pivot.y, 324];
const sockets: Record<string, Omit<SourceFrame, 'foot'>[]> = firstBatchSockets;
for (const [name, action] of Object.entries(source.actions)) {
  const frames = action.frames.map((f, i) => ({
    ...sockets[name][i], foot: [source.pivot.x, f.soleY], motionOffset: f.motionOffset, bakedElevationPx: f.bakedElevationPx
  }));
  register('hero_sword', name, baseLayout, 1, frames, action.fps, action.loop, action.keyFrames[0]);
}
for (const [role, pack] of Object.entries(supplements)) {
  const layout = [pack.frameWidth, pack.frameHeight, pack.pivot[0], pack.pivot[1], pack.bodyHeight];
  for (const [id, action] of Object.entries(pack.actions)) {
    register(role, id, layout, action.sourceFacing ?? pack.sourceFacing ?? 1,
      action.frames, action.fps, action.loop, action.keyFrames?.[0]);
  }
}
export interface RigPose { sheet: RigSheet; index: number; physicalZ: boolean }

export function poseOrigin(pose: RigPose): Point {
  const {sheet, index, physicalZ} = pose, f = sheet.frames[index];
  return [sheet.layout[2] + f.motionX, sheet.layout[3] + f.motionY - (physicalZ ? f.lift : 0)];
}
export function localSocket(pose: RigPose, key: 'hand' | 'tip' | 'emit' | 'contactStart' | 'contactEnd', worldHeight: number): {x:number;z:number} {
  const s = pose.sheet, p = s.frames[pose.index][key]??s.frames[pose.index].hand, origin = poseOrigin(pose), scale = worldHeight / s.layout[4];
  return {x: (p[0] - origin[0]) * scale * s.facing, z: (origin[1] - p[1]) * scale};
}
