import {
  type EffectSpec,
  effectMotion,
  effectPathOffset,
  getEffectDefinition,
  interactiveEffects,
} from '@galbe/core';
import type { Draft } from 'immer';
import { type PointerEvent as ReactPointerEvent, useState } from 'react';
import { effectRuntime, markEffectChange } from '../engine/effectRuntime.ts';
import { useEvaluatedStore } from '../engine/evaluatedStore.ts';
import { requestRender } from '../engine/studioEngine.ts';
import { useDocumentStore } from '../state/documentStore.ts';
import { updateEffect } from '../state/objectActions.ts';
import { gesture, useUiStore } from '../state/uiStore.ts';
import styles from './EffectLayer.module.css';

/** Pointer position in frame coordinates (0,0 top-left, 1,1 bottom-right). */
function framePoint(event: { clientX: number; clientY: number }, element: Element) {
  const rect = element.getBoundingClientRect();
  return [
    (event.clientX - rect.left) / Math.max(rect.width, 1),
    (event.clientY - rect.top) / Math.max(rect.height, 1),
  ] as const;
}

/** Sets an effect's rest centre (creating its motion block if needed). */
export function setEffectCenter(id: string, center: [number, number]): void {
  updateEffect(id, 'Effect centre', (draft: Draft<EffectSpec>) => {
    const motion = effectMotion(draft as EffectSpec);
    draft.motion = { ...motion, spring: { ...motion.spring }, center };
  });
}

/**
 * Interact mode: a layer over the frame that feeds the pointer to the effects' springs
 * (pointer effects follow it, drag effects can be grabbed near their centre).
 */
export function InteractLayer({ width, height }: { width: number; height: number }) {
  const effects = useEvaluatedStore((state) => state.doc?.effects);
  const live = interactiveEffects(effects ?? []);
  const { interaction } = effectRuntime;
  const [grabbing, setGrabbing] = useState(false);
  const kick = () => {
    markEffectChange();
    requestRender();
  };
  return (
    <div
      className={styles.interact}
      data-testid="interact-layer"
      data-grabbing={grabbing || undefined}
      onPointerMove={(event) => {
        interaction.move(framePoint(event, event.currentTarget));
        kick();
      }}
      onPointerLeave={() => {
        if (interaction.grabbing) return;
        interaction.move(null);
        kick();
      }}
      onPointerDown={(event) => {
        const point = framePoint(event, event.currentTarget);
        if (interaction.press(point, effects ?? [], width / Math.max(height, 1))) {
          event.currentTarget.setPointerCapture(event.pointerId);
          setGrabbing(true);
        }
        kick();
      }}
      onPointerUp={(event) => {
        interaction.release();
        setGrabbing(false);
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
        kick();
      }}
    >
      {!live.length && (
        <p className={styles.hint}>
          No effect reacts to the pointer yet. Open an effect with a centre (Ripple, Glass lens,
          Liquid…) and set its Motion to Pointer or Drag.
        </p>
      )}
    </div>
  );
}

const PATH_SAMPLES = 96;

/**
 * The expanded effect's centre as a handle on the frame (Effects tab): drag it to move
 * the effect; an auto path is drawn around it.
 */
export function EffectHandle({ width, height }: { width: number; height: number }) {
  const expanded = useUiStore((state) => state.expandedEffect);
  const tab = useUiStore((state) => state.inspectorTab);
  const base = useDocumentStore((state) =>
    state.doc.effects.find((effect) => effect.id === expanded),
  );
  const evaluated = useEvaluatedStore((state) =>
    state.doc?.effects.find((effect) => effect.id === expanded),
  );
  if (tab !== 'effects' || !base || !base.enabled || !getEffectDefinition(base.type)?.center)
    return null;
  const motion = effectMotion(base);
  const shown = effectMotion(evaluated ?? base).center;
  const aspect = width / Math.max(height, 1);

  let path: string | null = null;
  if (motion.mode === 'auto' && motion.radius > 0 && motion.cycles !== 0) {
    const points: string[] = [];
    for (let i = 0; i <= PATH_SAMPLES; i++) {
      const [x, y] = effectPathOffset(motion.path, i / PATH_SAMPLES);
      points.push(
        `${((motion.center[0] + (x * motion.radius) / aspect) * width).toFixed(1)},${((motion.center[1] + y * motion.radius) * height).toFixed(1)}`,
      );
    }
    path = points.join(' ');
  }

  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.preventDefault();
    const target = event.currentTarget;
    const frameElement = target.parentElement!;
    const start = framePoint(event, frameElement);
    const origin = motion.center;
    target.setPointerCapture(event.pointerId);
    let moved = false;
    const move = (e: PointerEvent) => {
      if (!moved) {
        gesture.begin('Move effect centre');
        moved = true;
      }
      const point = framePoint(e, frameElement);
      const snap = (value: number) => (Math.abs(value - 0.5) < 0.008 ? 0.5 : value);
      const clamp = (value: number) => Math.min(1.5, Math.max(-0.5, value));
      setEffectCenter(base.id, [
        snap(clamp(origin[0] + point[0] - start[0])),
        snap(clamp(origin[1] + point[1] - start[1])),
      ]);
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      if (moved) gesture.end();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  return (
    <>
      {path && (
        <svg className={styles.path} viewBox={`0 0 ${width} ${height}`} aria-hidden>
          <polyline points={path} />
          <circle cx={motion.center[0] * width} cy={motion.center[1] * height} r={3} />
        </svg>
      )}
      <button
        type="button"
        className={styles.handle}
        style={{ left: shown[0] * width, top: shown[1] * height }}
        onPointerDown={startDrag}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 0.05 : 0.01;
          const delta: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step],
          };
          const d = delta[event.key];
          if (!d) return;
          event.preventDefault();
          event.stopPropagation();
          setEffectCenter(base.id, [motion.center[0] + d[0], motion.center[1] + d[1]]);
        }}
        aria-label="Effect centre (drag or use the arrow keys)"
        title="Effect centre — drag to move"
        data-testid="effect-center-handle"
      />
    </>
  );
}
