/** Deterministic PRNG (mulberry32) so the tree looks the same on every load. */
export interface SeededRandom {
  next(): number;
  range(min: number, max: number): number;
  /** Roughly gaussian value centered on 0, in [-1, 1]. */
  centered(): number;
  chance(probability: number): boolean;
}

export function createSeededRandom(seed: number): SeededRandom {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    centered: () => (next() + next() + next()) / 1.5 - 1,
    chance: (probability) => next() < probability,
  };
}
