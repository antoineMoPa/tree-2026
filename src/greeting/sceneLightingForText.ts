/**
 * What the shaded greeting text knows about the 3D scene: a small snapshot of the rendered
 * frame (reflections, ambient colour) and where the tree's light sits on screen (key light).
 * main.ts updates it after the first frame and whenever the camera settles.
 */

export interface SceneLighting {
  snapshot: HTMLCanvasElement;
  /** The tree's glow centre on screen, CSS px. */
  lightScreen: { x: number; y: number };
}

export const SCENE_LIGHTING_EVENT = 'scene-lighting-change';

let current: SceneLighting | null = null;

export function updateSceneLightingForText(lighting: SceneLighting): void {
  current = lighting;
  window.dispatchEvent(new Event(SCENE_LIGHTING_EVENT));
}

export function readSceneLightingForText(): SceneLighting | null {
  return current;
}
