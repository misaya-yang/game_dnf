/** One beat of the harbour bell, in simulation seconds. */
export const bellPeriod = 1.23;
export const bellScore = ['outer', 'inner', 'rest', 'tail'] as const;
export type BellBeat = typeof bellScore[number];
export type BellTone = 'low' | 'high';
export function bellTone(beat: BellBeat): BellTone | null {
  return beat === 'rest' ? null : beat === 'inner' ? 'high' : 'low';
}
