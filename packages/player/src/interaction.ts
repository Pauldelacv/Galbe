/** Pure helpers behind the player's camera and interaction (tested without WebGL). */

export const INTERACTIONS = ['orbit', 'mouse', 'scroll', 'none'] as const;
export type Interaction = (typeof INTERACTIONS)[number];

export const parseInteraction = (value: string | null | undefined): Interaction =>
  (INTERACTIONS as readonly string[]).includes(value ?? '') ? (value as Interaction) : 'orbit';

const DEG = Math.PI / 180;

/**
 * Vertical field of view that shows at least the document frame in a view of another
 * aspect ratio ("contain"): a narrower view widens the angle so nothing is cropped
 * horizontally; a wider view keeps the angle (more background on the sides).
 */
export function fitFov(fov: number, frameAspect: number, viewAspect: number): number {
  if (!(viewAspect > 0) || viewAspect >= frameAspect) return fov;
  const half = Math.tan((fov * DEG) / 2) * (frameAspect / viewAspect);
  return Math.min(170, (2 * Math.atan(half)) / DEG);
}

/** The region of a view that the document frame covers (overlays are drawn in it). */
export function frameRect(
  view: { width: number; height: number },
  frameAspect: number,
): { x: number; y: number; width: number; height: number } {
  const viewAspect = view.width / Math.max(view.height, 1);
  if (viewAspect >= frameAspect) {
    // Wider view: the frame keeps the full height (the camera keeps its vertical angle).
    const width = view.height * frameAspect;
    return { x: (view.width - width) / 2, y: 0, width, height: view.height };
  }
  const height = view.width / frameAspect;
  return { x: 0, y: (view.height - height) / 2, width: view.width, height };
}

/**
 * How far an element has travelled through the viewport: 0 when its top enters at the
 * bottom of the screen, 1 when its bottom leaves at the top.
 */
export function scrollProgress(
  rect: { top: number; height: number },
  viewportHeight: number,
): number {
  const total = viewportHeight + rect.height;
  if (total <= 0) return 0;
  return Math.min(1, Math.max(0, (viewportHeight - rect.top) / total));
}

/** Pointer position relative to an element's centre, in [-1, 1] on both axes. */
export function pointerOffset(
  pointer: { x: number; y: number },
  rect: { left: number; top: number; width: number; height: number },
  reach: { width: number; height: number },
): [number, number] {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const clamp = (value: number) => Math.min(1, Math.max(-1, value));
  return [
    clamp((pointer.x - cx) / Math.max(reach.width / 2, 1)),
    clamp((pointer.y - cy) / Math.max(reach.height / 2, 1)),
  ];
}

/** Frame-rate independent exponential smoothing towards `target`. */
export const damp = (current: number, target: number, rate: number, dt: number): number =>
  target + (current - target) * Math.exp(-rate * dt);

/**
 * Rotates a camera position around its target by a yaw (around the vertical axis) and a
 * pitch (towards the poles), keeping the distance. Angles in radians.
 */
export function orbitPosition(
  position: readonly [number, number, number],
  target: readonly [number, number, number],
  yaw: number,
  pitch: number,
): [number, number, number] {
  const dx = position[0] - target[0];
  const dy = position[1] - target[1];
  const dz = position[2] - target[2];
  const radius = Math.hypot(dx, dy, dz);
  if (radius === 0) return [position[0], position[1], position[2]];
  const theta = Math.atan2(dx, dz) + yaw;
  const limit = Math.PI / 2 - 0.02;
  const phi = Math.min(limit, Math.max(-limit, Math.asin(dy / radius) + pitch));
  const horizontal = Math.cos(phi) * radius;
  return [
    target[0] + Math.sin(theta) * horizontal,
    target[1] + Math.sin(phi) * radius,
    target[2] + Math.cos(theta) * horizontal,
  ];
}

/** Advances playback time; loops or stops at the end. */
export function advanceTime(
  time: number,
  dt: number,
  duration: number,
  loop: boolean,
): { time: number; ended: boolean } {
  const next = time + dt;
  if (next < duration) return { time: next, ended: false };
  if (loop && duration > 0) return { time: next % duration, ended: false };
  return { time: duration, ended: true };
}
