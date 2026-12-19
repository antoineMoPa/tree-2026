import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * Phones send no wheel events: a vertical swipe scrolls through the windows (up = deeper, with
 * momentum) and a pinch zooms. Touch never orbits the room; the mouse still does.
 */

export interface TouchZoom {
  /** Each frame: keeps a flicked scroll going until it slows to a stop. */
  advanceMomentum(delta: number): void;
}

/** Zoom levels per swiped pixel (one level = one window deeper). */
const ZOOM_PER_SWIPED_PIXEL = 0.0009;
/** Zoom levels each time the fingers double their distance. */
const ZOOM_PER_PINCH_DOUBLING = 0.3;
/** Seconds for a flick to lose ~63% of its speed. */
const MOMENTUM_DECAY_SECONDS = 0.325;
/** A finger that rests this long before lifting does not flick. */
const FLICK_TIMEOUT_MS = 80;
/** Zoom levels per second under which momentum stops. */
const MIN_MOMENTUM = 0.002;

export function attachTouchZoom(element: HTMLElement, controls: OrbitControls, zoomBy: (levels: number) => void): TouchZoom {
  controls.touches.ONE = null;
  controls.touches.TWO = null;

  const touches = new Map<number, { x: number; y: number }>();
  /** Once two fingers touched, the last one left on screen does not scroll. */
  let isPinching = false;
  let lastMoveTime = 0;
  /** Zoom levels per second. */
  let momentum = 0;

  const measurePinchDistance = (): number => {
    const [a, b] = [...touches.values()];
    return a && b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 1;
  };

  element.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch') return;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    isPinching = touches.size > 1;
    lastMoveTime = event.timeStamp;
    momentum = 0;
  });

  element.addEventListener('pointermove', (event) => {
    const touch = touches.get(event.pointerId);
    if (!touch) return;
    const previousDistance = measurePinchDistance();
    const swipedUp = touch.y - event.clientY;
    touch.x = event.clientX;
    touch.y = event.clientY;

    if (isPinching) {
      if (touches.size === 2) zoomBy(Math.log2(measurePinchDistance() / previousDistance) * ZOOM_PER_PINCH_DOUBLING);
      return;
    }
    const levels = swipedUp * ZOOM_PER_SWIPED_PIXEL;
    const seconds = Math.max(1, event.timeStamp - lastMoveTime) / 1000;
    momentum += (levels / seconds - momentum) * 0.4;
    lastMoveTime = event.timeStamp;
    zoomBy(levels);
  });

  const releaseTouch = (event: PointerEvent): void => {
    if (!touches.delete(event.pointerId)) return;
    const isFlick = !isPinching && event.type === 'pointerup' && event.timeStamp - lastMoveTime < FLICK_TIMEOUT_MS;
    if (!isFlick) momentum = 0;
  };
  element.addEventListener('pointerup', releaseTouch);
  element.addEventListener('pointercancel', releaseTouch);

  return {
    advanceMomentum(delta) {
      if (momentum === 0 || touches.size > 0) return;
      zoomBy(momentum * delta);
      momentum *= Math.exp(-delta / MOMENTUM_DECAY_SECONDS);
      if (Math.abs(momentum) < MIN_MOMENTUM) momentum = 0;
    },
  };
}
