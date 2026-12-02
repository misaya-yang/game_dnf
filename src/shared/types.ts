/** Engine-independent contracts. Simulation owns live values; React and Phaser views only read. */
export type ClassId = 'swordsman' | 'mage';
export type Difficulty = 'explore' | 'standard' | 'challenge';
export type Direction = -1 | 1;
export type Element = 'sword' | 'fire' | 'ice' | 'lightning' | 'arcane' | 'physical' | string;
export interface Vec3 { x: number; y: number; z: number }
export type ActionPhase = 'startup' | 'active' | 'recovery';
export type ActorPose = 'idle' | 'run' | 'turn' | 'jump' | 'air' | 'land' | 'attack' | 'heavy' | 'charge' | 'cast' | 'guard' | 'dodge' | 'hurt' | 'knockdown' | 'rise' | 'dead' | 'windup' | 'recover' | 'ritual';
export interface SkillDefinition {
 id: string; name: string; classId: ClassId; kind: 'active' | 'passive'; effect: string;
 description: string; level: number; maxRank: number; cost: number; branch: string;
 power?: number; stamina?: number; mana?: number; cooldown?: number; range?: number;
 radius?: number; width?: number; duration?: number; delay?: number; interval?: number;
 launch?: number; distance?: number; speed?: number; hits?: number; pierce?: number | boolean;
 returning?: boolean; pull?: number; spread?: number; burn?: number; slow?: number; splash?: number;
 poiseDamage?: number; bonus?: number; regen?: number; invulnerable?: number; superArmor?: number;
 healFraction?: number; wardFraction?: number; airBonus?: number; rankPower?: number; rankCooldown?: number;
 color?: string; element?: Element; icon?: string; artKey?: string; profile?: string; style?: string;
 role?: string; lore?: string; default?: boolean; unlockLevel?: number; requiresBoss?: string | null;
 prerequisites?: string[]; type?: string; ultimate?: boolean;
}
export interface PlayerStats {
 maxHp: number; maxStamina: number; maxMana: number; attack: number; defense: number;
 speed: number; staminaRegen: number; manaRegen: number; poise: number;
}
export interface PlayerLoadout {
 classId: ClassId; level: number; stats: PlayerStats; skills: Record<string, number>;
 equipped: Array<string | null>; skillDefinitions: SkillDefinition[]; maxFlasks: number;
 weaponName: string; passives: Record<string, number>;
}
export interface EnemyAttackSpec {
 id: string; name: string; kind: 'melee' | 'charge' | 'bolt' | 'slam' | 'ring' | 'beam' | 'summon' | 'combo' | 'ritual';
 windup: number; active: number; recovery: number; cooldown: number; damage: number; windupBounds?:readonly [number,number];
 range: number; depth: number; radius?: number; speed?: number; hits?: number; interval?: number;
 projectiles?: number; spread?: number; summon?: string; count?: number; minPhase?: number;
 targeted?: boolean; mechanic?: string; color?: string; unparryable?:true;
}
export type EnemyTier = 'grunt' | 'ranged' | 'elite';
export type EnemyMaterial = 'flesh' | 'bone' | 'wood' | 'metal' | 'spirit';
export type EnemyRole = 'melee' | 'shield' | 'ranged' | 'caster' | 'charger' | 'flier' | 'boss';
export interface EnemyDefinition {
 id: string; name: string; kind: EnemyRole; visualId: string; hp: number; damage: number; speed: number;
 range: number; poise: number; xp: number; reward: number; scale: number; color: string;
 material?: EnemyMaterial; tier?:EnemyTier; elite?: boolean; boss?: boolean; block?: number; altitude?: number; description?: string;
 phaseAt?: number; phaseName?: string; intro?: string; defeat?: string; lore?: string;
 moves: EnemyAttackSpec[]; signature?: string;
}
export interface EnemySpawn { id: string; definition: EnemyDefinition; x: number; y: number; pack: number; chief?: boolean; wave?: true; authoredMoves?: true }
export interface ActionView {
 id: string; name: string; kind: string; phase: ActionPhase; landsFromAir?: true; unparryable?:true; variant?:'compact'|'ember-trap'|'cinder-confirm'|'cinder-side-settle'|'ash-step-depth'|'rime-fence'|'storm-lance-down'|'lamp-pursuit'|'lamp-pursuit-turn'; elapsed: number; duration: number;
 startup: number; active: number; recovery: number; dir: Direction; hit: boolean; progress: number; graphPose?:string; repeatInterval?:number;
}
export interface ActorViewState extends Vec3 {
 uid: string; definitionId: string; visualId: string; team: 'player' | 'enemy'; classId?: ClassId;
 name: string; previous: Vec3; dir: Direction; pose: ActorPose; poseTime: number; action: ActionView | null;
 hp: number; maxHp: number; poise: number; maxPoise: number; stamina: number; maxStamina: number;
 mana: number; maxMana: number; flasks: number; vx: number; vy: number; vz: number;
 dead: boolean; invulnerable: number; hitFlash: number; stagger: number; boss: boolean; elite: boolean; tier?:EnemyTier;
 phase: number; scale: number; color: string; cooldowns: Record<string, number>; statuses: Record<string, number>;
 aiState?: string; target?: {x: number; y: number}; charge?: number;
}
export interface ProjectileViewState extends Vec3 {
 id: number; owner: string; team: 'player' | 'enemy'; kind: string; element: Element;
 vx: number; vy: number; radius: number; life: number; duration: number; dir: Direction; color: string;
 targetId?: string; returning?: boolean; width?: number; rotation?: number;
 /** Explicit depth branch encoded only for the actual live shot. */
 manualLane?: true;
 /** Art identity of the actual live starter fire bolt, independent of its palette or target. */
 starterFire?: 'spark' | 'cinder';
 /** Only the released physical Rime Needle, never a ground fence or generic frost fragment. */
 starterRimeNeedle?: true;
 /** True only on the live Jade starter wave, not another imitation projectile. */
 starterReedWave?: true;
 /** Live outward/return projectile whose return lane can still be steered. */
 steerableReturn?: true;
 /** Outbound safe; this specific blade can strike only while returning. */
 committedReturn?: true;
}
export interface ZoneViewState {
 id: number; owner: string; team: 'player' | 'enemy'; kind: string; element: Element;
 x: number; y: number; radius: number; width: number; depth: number; dir: Direction;
 life: number; duration: number; delay: number; progress: number; active: boolean; color: string;
 safe?: boolean; targetX?: number; targetY?: number;
 /** Contact on the moving target of an actual hook pull, in world coordinates. */
 tetherEnd?: Vec3;
 /** Presentation order of one Tidal Widow rite; combat geometry and due times stay authoritative. */
 tideCue?: 'lead'|'eye'|'surge';
 /** Both the safe flag and its harmful ranks share this exact pulse index. */
 ranksCue?: 0|1;
 /** Still-earnable read position for this Bell sequence, not a hit volume. */
 bellRead?: {x:number;y:number;radius:number;depth:number;eligible:boolean};
 /** Set on the actual damage pulse, not when its visual tail expires. */
 bellSounded?: true;
 /** Length of the silent beat before this note's final approach. */
 bellRestBefore?: number;
 /** Exact ground axes when the hit uses a padded radial contact, not the authored circle. */
 groundContactAxes?: {x:number;y:number};
 /** Grounded receiver extents used by the actual swept projectile check. An
  * explicitly empty floor leg is a flight that never reaches this slab. */
 boltFootprint?: {x:number;y:number;floorLeg?:[Pick<Vec3,'x'|'y'>,Pick<Vec3,'x'|'y'>]|null};
 crownGapHeading?:number;
 /** How far a grounded body can overlap the committed beam source from behind. */
 beamRear?: number;
  /** Fixed world height of a released beam; shared by collision and presentation. */
  originZ?: number;
}
export interface BladeSegment {hand:Vec3;tip:Vec3}
export interface BladeContactSweep {from:BladeSegment;contact:BladeSegment;to:BladeSegment}
export interface CombatEvent extends Partial<Vec3> {
 type: 'action' | 'hit' | 'kill' | 'player-death' | 'projectile' | 'zone' | 'phase' | 'sound' | 'shake' | 'heal' | 'message' | 'parry' | 'land' | 'combo' | 'clear';
 id: number; time: number; actorId?: string; targetId?: string; moveId?: string; phase?: string;
 kind?: string; amount?: number; dir?: Direction; element?: Element; color?: string; heavy?: boolean;
 text?: string; duration?: number; radius?: number; width?: number; targetX?: number; targetY?: number;
 bladeSweep?: BladeContactSweep;
 data?: Record<string, number | string | boolean>;
}
export interface CombatSnapshot {
 time: number; width: number; player: ActorViewState; enemies: ActorViewState[];
 awakening?:{id:string;name:string;age:number};
 projectiles: ProjectileViewState[]; zones: ZoneViewState[]; combo: number; comboDamage: number;
 /** Read-only offer from the live, paid Frost Mirror cast, not a second action. */
 mirrorCounter?: 'prepare'|'ready';
 /** This actual Mirror started and remains on ground: a depth-only Needle may plant a fence. */
 mirrorFenceChoice?: true;
 /** Actual grounded attack outcome/available follow-up, never a combat rule. */
 groundLesson?: 'link'|'miss'|'chase';
 /** Exact last samples of ordinary hostile waves on this simulation tick. Read by the warning renderer only, never included in live zones. */
 terminalEnemyRings?: readonly ZoneViewState[];
 hitstop: number; complete: boolean; training: boolean; objects: number;
}
export type CombatInputKind = 'light'|'heavy'|'heavy-release'|'heavy-cancel'|'jump'|'dodge'|'parry'|'heal'|'skill';
/** Per-device edges retain arrival order and the chord at keydown, separate from held state. */
export interface CombatInputEdge {kind:CombatInputKind; x:number; y:number; slot:number|null; padEpoch?:number}
/** A retired pad loses only its own buffered edges; held Heavy can have another source. */
export interface PadInputLoss {epoch:number; heavy:'none'|'continued'|'lost'}
export interface InputFrame {
 events?: readonly CombatInputEdge[];
 padLost?: readonly PadInputLoss[];
 x: number; y: number; running?:boolean; lightCancelled?:boolean; light: boolean; lightPressed: boolean; heavy: boolean; heavyPressed: boolean;
 heavyReleased: boolean; jump: boolean; dodge: boolean; parry: boolean; heal: boolean; skill: number | null;
}
export interface CombatConfig {
 player: PlayerLoadout; enemies: EnemySpawn[]; width: number; difficulty: Difficulty;
 spawn?: {x: number; y: number}; training?: boolean; seed?: number; waves?:boolean;
}
export interface CombatCheckpoint {
 time: number; player: {x: number; y: number; hp: number; stamina: number; mana: number; flasks: number; cooldowns: Record<string, number>};
 /** Already released personal shell; only its remaining pool/time follow this expedition. */
 ward?: {amount: number; remaining: number};
 enemies: Array<{uid: string; hp: number; x: number; y: number; phase: number; dead: boolean}>;
}
export interface CombatPort {
 readonly snapshot: CombatSnapshot;
 clearInput?(): void;
 useConsumable?(effect: string, power: number): boolean;
 update(dt: number, input: InputFrame): void;
 drainEvents(): CombatEvent[];
 applyLoadout(loadout: PlayerLoadout): void;
 checkpoint(): CombatCheckpoint;
 restore(checkpoint: CombatCheckpoint): void;
 dispose(): void;
}
export interface AIObservation {
 time: number; dt: number; self: ActorViewState; player: ActorViewState; allies: readonly ActorViewState[];
 width: number; difficulty: Difficulty; threats: readonly ZoneViewState[];
}
export interface AIIntent {
 x: number; y: number; face?: Direction; state: string; attack?: EnemyAttackSpec;
 target?: {x: number; y: number};
}
export interface VisualSettings { reducedShake: boolean; reducedFlash: boolean; effects: boolean; muted: boolean; damageNumbers?: boolean; dangerAssist?:boolean }
export const EMPTY_INPUT: InputFrame = {x:0,y:0,light:false,lightPressed:false,heavy:false,heavyPressed:false,heavyReleased:false,jump:false,dodge:false,parry:false,heal:false,skill:null};
