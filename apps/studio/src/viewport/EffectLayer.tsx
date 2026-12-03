import {
  DEFAULT_EFFECT_CENTER,
  type EffectSpec,
  effectPlacement,
  getEffectDefinition,
  resolveEffectMotion,
} from '@galbe/core';
import { EffectInteraction } from '@galbe/engine';
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from 'react';
import { useEvaluatedStore } from '../engine/evaluatedStore.ts';
import { refreshViewport, setLivePlacements } from '../engine/frame.ts';
import { useDocumentStore } from '../state/documentStore.ts';
import { updateEffect } from '../state/objectActions.ts';
import { gesture, useUiStore } from '../state/uiStore.ts';
import styles from './Overlays.module.css';

const snap = (value: number) => (Math.abs(value - 0.5) < 0.008 ? 0.5 : value);

/** Pointer position in frame coordinates (0,0 top-left). */
function framePoint(event: { clientX: number; clientY: number }, element: Element) {
  const rect = element.getBoundingClientRect();
  return [
    (event.clientX - rect.left) / Math.max(rect.width, 1),
    (event.clientY - rect.top) / Math.max(rect.height, 1),
  ] as [number, number];
}

/**
 * Effect controls over the frame: the centre of the expanded centred effect (Effects tab),
 * dragged like any value, and the Interact surface that plays pointer / drag effects.
 */
export function EffectLayer() {
  const interact = useUiStore((state) => state.interact);
  const tab = useUiStore((state) => state.inspectorTab);
  const expanded = useUiStore((state) => state.expandedEffect);
  const base = useDocumentStore((state) => state.doc);
  const evaluated = useEvaluatedStore((state) => state.doc);
  const time = useEvaluatedStore((state) => state.time);
  if (interact) return <InteractSurface />;
  if (tab !== 'effects' || !expanded) return null;
  const effect = (evaluated ?? base).effects.find((candidate) => candidate.id === expanded);
  if (!effect?.enabled || !getEffectDefinition(effect.type)?.centered) return null;
  const { frame, animation } = evaluated ?? base;
  const motion = resolveEffectMotion(effect);
  const placed = effectPlacement(effect, time, {
    aspect: frame.width / frame.height,
    animation,
  }).center;
  return (
    <>
      {motion.mode === 'auto' && (
        <span
          className={styles.effectGhost}
          style={{ left: `${placed[0] * 100}%`, top: `${placed[1] * 100}%` }}
          aria-hidden
        />
      )}
      <CenterHandle effect={effect} />
    </>
  );
}

function CenterHandle({ effect }: { effect: EffectSpec }) {
  const [x, y] = effect.center ?? DEFAULT_EFFECT_CENTER;
  const label = getEffectDefinition(effect.type)?.label ?? 'Effect';

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    event.preventDefault();
    const handle = event.currentTarget;
    const frame = handle.parentElement;
    if (!frame) return;
    handle.setPointerCapture(event.pointerId);
    let moved = false;
    const move = (e: PointerEvent) => {
      if (!moved) {
        gesture.begin(`${label}: centre`);
        moved = true;
      }
      const [px, py] = framePoint(e, frame);
      updateEffect(effect.id, `${label}: centre`, (draft) => {
        draft.center = [
          Math.round(snap(Math.min(3, Math.max(-2, px))) * 1000) / 1000,
          Math.round(snap(Math.min(3, Math.max(-2, py))) * 1000) / 1000,
        ];
      });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      if (moved) gesture.end();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  return (
    <div
      className={styles.effectCenter}
      style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
      title={`${label} centre — drag to move`}
      onPointerDown={startDrag}
      data-testid="effect-center-handle"
    />
  );
}

/**
 * Interact mode: the pointer drives pointer / drag effects through their springs, as in
 * the embed player. The surface covers the canvas, so orbiting and selection pause.
 */
function InteractSurface() {
  const interaction = useRef(new EffectInteraction()).current;
  const dirty = useRef(true);
  const effects = useEvaluatedStore((state) => state.doc?.effects);
  const active = effects ? EffectInteraction.interactive(effects) : false;

  useEffect(() => {
    setLivePlacements(interaction.placements);
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      const dt = last ? (now - last) / 1000 : 0;
      last = now;
      const { doc, time } = useEvaluatedStore.getState();
      if (doc) {
        const moving = interaction.update(dt, doc.effects, {
          aspect: doc.frame.width / doc.frame.height,
          time,
          animation: doc.animation,
        });
        if (moving || dirty.current) refreshViewport();
        dirty.current = moving;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      interaction.reset();
      setLivePlacements(undefined);
      refreshViewport();
    };
  }, [interaction]);

  const point = (event: ReactPointerEvent<HTMLDivElement>) => {
    interaction.pointer = framePoint(event, event.currentTarget);
    dirty.current = true;
  };

  return (
    <div
      className={styles.interact}
      data-testid="interact-surface"
      onPointerEnter={point}
      onPointerMove={point}
      onPointerLeave={() => {
        if (interaction.pressed) return;
        interaction.pointer = null;
        dirty.current = true;
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        interaction.pressed = true;
        point(event);
      }}
      onPointerUp={(event) => {
        interaction.pressed = false;
        point(event);
      }}
      onPointerCancel={() => {
        interaction.pressed = false;
        interaction.pointer = null;
        dirty.current = true;
      }}
      onWheel={(event) => event.stopPropagation()}
    >
      <span className={styles.interactHint}>
        {active
          ? 'Interact — move or drag over the frame. I or Esc to stop.'
          : 'Interact — no effect follows the pointer yet: set an effect’s motion to Pointer or Drag.'}
      </span>
    </div>
  );
}
