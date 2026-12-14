import { LOGS } from "../scene/fireplace-layout";

export interface LogBurn {
  /** Wood gas each log releases, 0..1. */
  gasRelease: number;
  /** Surface temperature that ignites the gas, solver units. */
  glow: number;
}

export interface BurnState {
  logs: LogBurn[];
  embers: number;
  /** Overall fire output, drives the lights. */
  heat: number;
}

function hashValue(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth 1D value noise in [0, 1]. */
export function sampleSmoothNoise(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hashValue(i) * (1 - u) + hashValue(i + 1) * u;
}

/** Slow swells in how hard each log burns, like gas pockets and settling wood. */
export function measureBurnState(time: number): BurnState {
  const logs = LOGS.map(log => {
    const swell = sampleSmoothNoise(time * 0.11 + log.seed * 7.3);
    const surge = sampleSmoothNoise(time * 0.45 + log.seed * 3.1);
    return {
      gasRelease: 0.65 + 0.3 * swell + 0.08 * surge,
      glow: 0.3 + 0.08 * swell,
    };
  });
  const embers = 0.7 + 0.3 * sampleSmoothNoise(time * 0.2 + 11);
  const heat = logs.reduce((sum, log) => sum + log.gasRelease, 0) / logs.length;
  return { logs, embers, heat };
}
