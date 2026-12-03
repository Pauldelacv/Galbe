import { type EffectSpec, type EffectSpring, getEffectDefinition } from './effects.ts';

/*
 * Pointer and drag motion of effect centres (v0.5), shared by the studio's Interact mode
 * and the embed player. Pure and DOM-free: hosts feed pointer positions in frame
 * coordinates (0,0 top-left, 1,1 bottom-right) and real elapsed time, and read back the
 * centres to draw. Exports never use it: they show each effect at its rest position.
 */

export type FramePosition = readonly [number, number];

export interface SpringState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface SpringCoefficients {
  /** Stiffness per unit mass (ω²). */
  stiffness: number;
  /** Damping per unit mass. */
  damping: number;
}

/**
 * Turns the designer-facing spring (mass, smooth, bounce) into physics. `smooth` sets how
 * long the spring takes to reach its target at mass 1 (0 ≈ 60 ms, 1 ≈ 1.2 s), `bounce` the
 * overshoot (damping ratio from 1 down to 0.08) and `mass` slows everything by √mass.
 */
export function springCoefficients({ mass, smooth, bounce }: EffectSpring): SpringCoefficients {
  const period = 0.06 + Math.min(1, Math.max(0, smooth)) * 1.14;
  const k = ((2 * Math.PI) / period) ** 2;
  const m = Math.max(0.1, mass);
  const zeta = 1 - 0.92 * Math.min(1, Math.max(0, bounce));
  return { stiffness: k / m, damping: (2 * zeta * Math.sqrt(k * m)) / m };
}

/** Advances a 2D spring towards `target` by `dt` seconds (semi-implicit Euler, sub-stepped). */
export function stepSpring(
  state: SpringState,
  target: FramePosition,
  spring: EffectSpring,
  dt: number,
): SpringState {
  const { stiffness, damping } = springCoefficients(spring);
  let { x, y, vx, vy } = state;
  const steps = Math.max(1, Math.ceil(Math.min(dt, 0.25) / (1 / 240)));
  const h = Math.min(dt, 0.25) / steps;
  for (let i = 0; i < steps; i++) {
    vx += (stiffness * (target[0] - x) - damping * vx) * h;
    vy += (stiffness * (target[1] - y) - damping * vy) * h;
    x += vx * h;
    y += vy * h;
  }
  return { x, y, vx, vy };
}

/** True when the spring sits on its target (within a hundredth of a pixel at 1080p). */
export function springSettled(state: SpringState, target: FramePosition, epsilon = 1e-5): boolean {
  return (
    Math.abs(state.x - target[0]) < epsilon &&
    Math.abs(state.y - target[1]) < epsilon &&
    Math.abs(state.vx) < epsilon * 10 &&
    Math.abs(state.vy) < epsilon * 10
  );
}

/** Effects whose centre reacts to the pointer (enabled, with a centre, pointer or drag). */
export function interactiveEffects(effects: readonly EffectSpec[]): EffectSpec[] {
  return effects.filter(
    (effect) =>
      effect.enabled &&
      getEffectDefinition(effect.type)?.center &&
      (effect.motion?.mode === 'pointer' || effect.motion?.mode === 'drag'),
  );
}

/** How close (frame heights) a press must be to a drag effect's centre to grab it. */
export const GRAB_RADIUS = 0.12;

interface Entry {
  state: SpringState;
  grabbed: boolean;
  /** Grab offset, so the centre does not jump to the pointer. */
  offset: [number, number];
}

export interface InteractionFrame {
  /** Current centre of every pointer / drag effect, by effect id. */
  centers: Map<string, [number, number]>;
  /** True while a spring is still moving (hosts keep rendering). */
  active: boolean;
}

/**
 * Pointer state and one spring per interactive effect. Call `move` / `press` / `release`
 * from pointer events and `step` once per rendered frame.
 */
export class EffectInteraction {
  private entries = new Map<string, Entry>();
  private pointer: [number, number] | null = null;
  private pressed = false;

  /** Pointer position in frame coordinates, or null when it left the frame. */
  move(point: FramePosition | null): void {
    this.pointer = point ? [point[0], point[1]] : null;
  }

  /**
   * Starts a press. Grabs the nearest drag effect within `GRAB_RADIUS` of its current
   * centre; returns true when one was grabbed (the host should not orbit then).
   */
  press(point: FramePosition, effects: readonly EffectSpec[], aspect: number): boolean {
    this.move(point);
    this.pressed = true;
    let best: { id: string; distance: number; centre: [number, number] } | null = null;
    for (const effect of interactiveEffects(effects)) {
      if (effect.motion?.mode !== 'drag') continue;
      const centre = this.centreOf(effect);
      const distance = Math.hypot((point[0] - centre[0]) * aspect, point[1] - centre[1]);
      if (distance <= GRAB_RADIUS && (!best || distance < best.distance))
        best = { id: effect.id, distance, centre };
    }
    if (!best) return false;
    const entry = this.entry(best.id, best.centre);
    entry.grabbed = true;
    entry.offset = [best.centre[0] - point[0], best.centre[1] - point[1]];
    return true;
  }

  release(): void {
    this.pressed = false;
    for (const entry of this.entries.values()) entry.grabbed = false;
  }

  get grabbing(): boolean {
    for (const entry of this.entries.values()) if (entry.grabbed) return true;
    return false;
  }

  /** Forgets every spring (effects snap back to rest). */
  reset(): void {
    this.entries.clear();
    this.pointer = null;
    this.pressed = false;
  }

  private centreOf(effect: EffectSpec): [number, number] {
    const entry = this.entries.get(effect.id);
    if (entry) return [entry.state.x, entry.state.y];
    const centre = effect.motion?.center ?? [0.5, 0.5];
    return [centre[0], centre[1]];
  }

  private entry(id: string, at: FramePosition): Entry {
    let entry = this.entries.get(id);
    if (!entry) {
      entry = { state: { x: at[0], y: at[1], vx: 0, vy: 0 }, grabbed: false, offset: [0, 0] };
      this.entries.set(id, entry);
    }
    return entry;
  }

  /**
   * Advances every spring by `dt` seconds. `effects` are the evaluated effects (their
   * `motion.center` is the rest position at the current time).
   */
  step(effects: readonly EffectSpec[], dt: number): InteractionFrame {
    const centers = new Map<string, [number, number]>();
    let active = false;
    const live = new Set<string>();
    for (const effect of interactiveEffects(effects)) {
      const motion = effect.motion!;
      const rest = motion.center;
      const entry = this.entry(effect.id, rest);
      live.add(effect.id);
      let target: FramePosition = rest;
      if (motion.mode === 'pointer' && this.pointer) target = this.pointer;
      if (motion.mode === 'drag' && entry.grabbed && this.pointer && this.pressed)
        target = [this.pointer[0] + entry.offset[0], this.pointer[1] + entry.offset[1]];
      if (!springSettled(entry.state, target)) {
        entry.state = stepSpring(entry.state, target, motion.spring, dt);
        if (springSettled(entry.state, target, 2e-4) && !entry.grabbed)
          entry.state = { x: target[0], y: target[1], vx: 0, vy: 0 };
        active = true;
      }
      centers.set(effect.id, [entry.state.x, entry.state.y]);
    }
    for (const id of this.entries.keys()) if (!live.has(id)) this.entries.delete(id);
    return { centers, active };
  }
}
