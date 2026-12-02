import type { ClassId, Difficulty, CombatCheckpoint, VisualSettings } from '../shared/types';

export type MissionStatus = 'locked' | 'available' | 'active' | 'ready' | 'complete';
export type CampaignRoute = 'town' | 'dungeon' | 'results';
export type ResultReason = 'victory' | 'death' | 'retreat';
export type ForgeKind = 'weapon' | 'armor' | 'flask';
export type RootImprintId = 'pursuit' | 'counter';
export interface RootImprintOption {
  readonly id: RootImprintId;
  readonly name: string;
  readonly description: string;
  readonly passive: 'rootImprintPursuit' | 'rootImprintCounter';
}
export interface SkillBook {
  points: number;
  skills: Record<string, number>;
  equipped: Array<string | null>;
  weapon: string;
  builds: Array<Array<string | null> | null>;
}
export interface Earnings { xp: number; runes: number; sp: number; drops: Record<string, number> }
export interface Expedition {
  chapterOneWaves?:true;
  chapterWaves?:true;
  id: string;
  dungeon: string;
  room: string;
  origin: string;
  difficulty: Difficulty;
  entryLevel: number;
  path: string[];
  visited: string[];
  slain: Record<string, string[]>;
  roomEnemies: Record<string, CombatCheckpoint['enemies']>;
  events: Record<string, boolean>;
  escortX: number | null;
  checkpoint: CombatCheckpoint | null;
  earned: Earnings;
  maxCombo: number;
  damageTaken: number;
  seconds: number;
}
export interface RunResult extends Earnings {
  runId: string;
  dungeon: string;
  town: string;
  reason: ResultReason;
  grade: string;
  first: boolean;
  bonusXP: number;
  bonusRunes: number;
  entryLevel: number;
  level: number;
  visited: number;
  totalRooms: number;
  maxCombo: number;
  damageTaken: number;
  seconds: number;
  mission: string;
}
export interface CampaignState {
  version: 2;
  revision: number;
  classId: ClassId;
  difficulty: Difficulty;
  level: number;
  xp: number;
  runes: number;
  maxFlasks: number;
  forge: Record<ForgeKind, number>;
  books: Record<ClassId, SkillBook>;
  inventory: Record<string, number>;
  equipment: {armor: string; charm: string | null};
  town: string;
  townPosition: {x: number; y: number};
  route: CampaignRoute;
  run: Expedition | null;
  result: RunResult | null;
  runCounter: number;
  quests: Record<string, MissionStatus>;
  trackedQuest: string | null;
  clears: Record<string, number>;
  defeated: string[];
  visitedTowns: string[];
  flags: Record<string, boolean | string>;
  claims: Record<string, boolean>;
  ending: string | null;
  tutorial: string[];
  lore: string[];
  deaths: number;
  kills: number;
  playtime: number;
  settings: VisualSettings;
}
