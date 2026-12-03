import {
  type EffectPlacement,
  type EffectSpec,
  effectPlacement,
  getEffectDefinition,
  resolveEffectMotion,
} from '@galbe/core';

/*
 * Live effect interaction (v0.5): centred effects in `pointer` or `drag` mode follow the
 * pointer through a damped spring. Hosts (the studio's Interact mode, the embed player)
 * feed pointer positions in frame coordinates and step the springs every animation frame;
 * the resulting placements override the document's centre for those effects only. Exports
 * never see this: they use `effectPlacement` (the keyframed centre, or the auto path).
 */

export interface SpringSettings {
  /** 0.1 – 5; heavier lags further and swings longer. */
  mass: number;
  /** 0 = smooth (critically damped) … 1 = very bouncy. */
  bounce: number;
}

export interface SpringState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const STIFFNESS = 170;
const MAX_STEP = 1 / 240;

/**
 * Advances a 2D damped spring towards `target` by `dt` seconds (fixed sub-steps, so the
 * motion does not depend on the frame rate). Units are whatever the caller uses.
 */
export function stepSpring(
  state: SpringState,
  target: readonly [number, number],
  dt: number,
  { mass, bounce }: SpringSettings,
): SpringState {
  const m = Math.max(0.05, mass);
  const zeta = 1 - Math.min(1, Math.max(0, bounce)) * 0.9;
  const damping = 2 * zeta * Math.sqrt(STIFFNESS * m);
  let { x, y, vx, vy } = state;
  let remaining = Math.min(Math.max(dt, 0), 0.25);
  while (remaining > 1e-9) {
    const h = Math.min(MAX_STEP, remaining);
    remaining -= h;
    vx += ((-STIFFNESS * (x - target[0]) - damping * vx) / m) * h;
    vy += ((-STIFFNESS * (y - target[1]) - damping * vy) / m) * h;
    x += vx * h;
    y += vy * h;
  }
  return { x, y, vx, vy };
}

const SETTLED = 1e-4;

/** Pointer-driven placements for the centred effects of a document. */
export class EffectInteraction {
  /** Pointer position in frame coordinates (0,0 top-left), or null when it left. */
  pointer: [number, number] | null = null;
  /** Whether the pointer button (or a finger) is down: `drag` effects follow only then. */
  pressed = false;
  private readonly springs = new Map<string, SpringState>();
  private readonly result = new Map<string, EffectPlacement>();

  /** Whether any effect of the list reacts to the pointer. */
  static interactive(effects: readonly EffectSpec[]): boolean {
    return effects.some((spec) => {
      if (!spec.enabled || !getEffectDefinition(spec.type)?.centered) return false;
      const mode = resolveEffectMotion(spec).mode;
      return mode === 'pointer' || mode === 'drag';
    });
  }

  /** Whether any effect of the list is dragged (it then takes pointer presses). */
  static draggable(effects: readonly EffectSpec[]): boolean {
    return effects.some(
      (spec) =>
        spec.enabled &&
        !!getEffectDefinition(spec.type)?.centered &&
        resolveEffectMotion(spec).mode === 'drag',
    );
  }

  /**
   * Steps every interactive effect's spring by `dt` seconds. `effects` are the evaluated
   * effects of the frame (their `center` is the rest position). Returns true while
   * something still moves (keep rendering).
   */
  update(
    dt: number,
    effects: readonly EffectSpec[],
    context: { aspect: number; time: number; animation?: { duration: number; loop: boolean } },
  ): boolean {
    const aspect = context.aspect > 0 ? context.aspect : 1;
    let moving = false;
    const seen = new Set<string>();
    for (const spec of effects) {
      if (!spec.enabled || !getEffectDefinition(spec.type)?.centered) continue;
      const motion = resolveEffectMotion(spec);
      if (motion.mode !== 'pointer' && motion.mode !== 'drag') continue;
      seen.add(spec.id);
      const rest = effectPlacement(spec, context.time, { ...context, aspect }).center;
      const follow =
        this.pointer && (motion.mode === 'pointer' || this.pressed) ? this.pointer : rest;
      // Springs work in frame heights on both axes, so they move the same way in x and y.
      const target: [number, number] = [follow[0] * aspect, follow[1]];
      const current = this.springs.get(spec.id) ?? { x: target[0], y: target[1], vx: 0, vy: 0 };
      const next = stepSpring(current, target, dt, motion);
      const settled =
        Math.abs(next.x - target[0]) < SETTLED &&
        Math.abs(next.y - target[1]) < SETTLED &&
        Math.abs(next.vx) < SETTLED * 10 &&
        Math.abs(next.vy) < SETTLED * 10;
      const state = settled ? { x: target[0], y: target[1], vx: 0, vy: 0 } : next;
      if (!settled) moving = true;
      this.springs.set(spec.id, state);
      this.result.set(spec.id, {
        center: [state.x / aspect, state.y],
        velocity: [state.vx, state.vy],
      });
    }
    for (const id of [...this.springs.keys()]) {
      if (seen.has(id)) continue;
      this.springs.delete(id);
      this.result.delete(id);
    }
    return moving;
  }

  /** Placements to pass to `PostStack.sync` (only the interactive effects). */
  get placements(): ReadonlyMap<string, EffectPlacement> {
    return this.result;
  }

  /** Drops every spring (the centres jump back to rest on the next update). */
  reset(): void {
    this.springs.clear();
    this.result.clear();
  }
}
