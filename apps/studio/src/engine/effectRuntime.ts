import { EffectInteraction } from '@galbe/core';

/*
 * Live effect state of the viewport (v0.5): the springs of pointer / drag effects in
 * Interact mode, and when the image last changed (trails keep rendering until they fade).
 * Exports never read it: they show effects at their rest (or auto / keyed) positions.
 */
export const effectRuntime = {
  interaction: new EffectInteraction(),
  /** Live centres by effect id; the post stack's context reads this map at render time. */
  centers: new Map<string, readonly [number, number]>(),
  /** performance.now() of the last change trails should follow. */
  changedAt: 0,
};

export function markEffectChange(): void {
  effectRuntime.changedAt = performance.now();
}

/** Drops live centres (Interact mode off, project switch). */
export function resetEffectInteraction(): void {
  effectRuntime.interaction.reset();
  effectRuntime.centers.clear();
}
