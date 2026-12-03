import {
  DEFAULT_EFFECT_CENTER,
  EFFECT_MOTION_PATHS,
  type EffectDefinition,
  type EffectMotion,
  type EffectMotionMode,
  type EffectSpec,
  resolveEffectMotion,
} from '@galbe/core';
import { Crosshair, MousePointerClick } from 'lucide-react';
import { updateEffect } from '../../state/objectActions.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { Button, Field, Segmented, Select } from '../../ui/controls.tsx';
import { NumberField } from '../inspector/fields.tsx';
import styles from './EffectsPanel.module.css';

const MODES: { value: EffectMotionMode; label: string; title: string }[] = [
  { value: 'static', label: 'Still', title: 'The centre stays where you put it (or keyframe it).' },
  { value: 'auto', label: 'Auto', title: 'The centre travels a path on its own, in exports too.' },
  {
    value: 'pointer',
    label: 'Pointer',
    title: 'Follows the pointer in the embed player (and Interact mode).',
  },
  {
    value: 'drag',
    label: 'Drag',
    title: 'Follows the pointer while pressed in the embed player (and Interact mode).',
  },
];

const PATH_LABELS: Record<(typeof EFFECT_MOTION_PATHS)[number], string> = {
  orbit: 'Orbit',
  sway: 'Sway (left – right)',
  bob: 'Bob (up – down)',
  figure8: 'Figure eight',
  drift: 'Drift',
};

/**
 * Where a centred effect sits and how it moves: the centre (also draggable on the canvas,
 * keyable like any value), and a motion mode with its path or spring.
 */
export function EffectMotionSection({
  effect,
  definition,
}: {
  effect: EffectSpec;
  definition: EffectDefinition;
}) {
  const center = effect.center ?? DEFAULT_EFFECT_CENTER;
  const motion = resolveEffectMotion(effect);
  const setInteract = useUiStore((state) => state.setInteract);
  const interact = useUiStore((state) => state.interact);
  const setCenter = (axis: 0 | 1, value: number) =>
    updateEffect(effect.id, `${definition.label}: centre`, (draft) => {
      const next: [number, number] = [...(draft.center ?? DEFAULT_EFFECT_CENTER)] as [
        number,
        number,
      ];
      next[axis] = value;
      draft.center = next;
    });
  const setMotion = <K extends keyof EffectMotion>(key: K, label: string, value: EffectMotion[K]) =>
    updateEffect(effect.id, `${definition.label}: ${label}`, (draft) => {
      draft.motion = { ...resolveEffectMotion(draft), [key]: value };
    });

  return (
    <div className={styles.motion} data-testid="effect-motion">
      <h4 className={styles.motionTitle}>
        <Crosshair aria-hidden />
        Centre & motion
      </h4>
      <Field label="Centre" hint="Frame coordinates: 0 = left / top, 1 = right / bottom.">
        <NumberField
          label="X"
          value={center[0]}
          min={-2}
          max={3}
          softMin={0}
          softMax={1}
          step={0.01}
          precision={3}
          defaultValue={0.5}
          onChange={(value) => setCenter(0, value)}
          data-testid="effect-center-x"
        />
        <NumberField
          label="Y"
          value={center[1]}
          min={-2}
          max={3}
          softMin={0}
          softMax={1}
          step={0.01}
          precision={3}
          defaultValue={0.5}
          onChange={(value) => setCenter(1, value)}
          data-testid="effect-center-y"
        />
      </Field>
      <Segmented
        label="Motion"
        value={motion.mode}
        options={MODES}
        onChange={(mode) => setMotion('mode', 'motion', mode)}
      />
      {motion.mode === 'static' && (
        <p className={styles.hint}>
          Drag the crosshair on the canvas to place it. With auto-key on (K), each placement becomes
          a keyframe.
        </p>
      )}
      {motion.mode === 'auto' && (
        <>
          <Field label="Path">
            <Select
              label="Path"
              value={motion.path}
              onChange={(event) =>
                setMotion('path', 'path', event.target.value as EffectMotion['path'])
              }
            >
              {EFFECT_MOTION_PATHS.map((path) => (
                <option key={path} value={path}>
                  {PATH_LABELS[path]}
                </option>
              ))}
            </Select>
          </Field>
          <NumberField
            label="Radius"
            value={motion.radius}
            min={0}
            max={2}
            softMax={0.6}
            precision={3}
            defaultValue={0.2}
            title="Size of the path, in frame heights."
            onChange={(value) => setMotion('radius', 'radius', value)}
          />
          <NumberField
            label="Speed"
            value={motion.speed}
            min={0}
            max={4}
            softMax={1}
            precision={2}
            unit=" /s"
            defaultValue={0.25}
            title="Trips around the path per second, rounded to whole trips per loop so loops stay seamless."
            onChange={(value) => setMotion('speed', 'speed', value)}
          />
        </>
      )}
      {(motion.mode === 'pointer' || motion.mode === 'drag') && (
        <>
          <NumberField
            label="Mass"
            value={motion.mass}
            min={0.1}
            max={5}
            precision={2}
            defaultValue={1}
            title="Heavier centres lag further behind the pointer and swing longer."
            onChange={(value) => setMotion('mass', 'mass', value)}
          />
          <NumberField
            label="Bounce"
            value={motion.bounce}
            min={0}
            max={1}
            precision={2}
            defaultValue={0.3}
            title="0 = smooth, 1 = very bouncy."
            onChange={(value) => setMotion('bounce', 'bounce', value)}
          />
          <p className={styles.hint}>
            Visitors move it in the embed player. Exports use the centre above (keyframe it to
            animate a video).
          </p>
          <Button
            size="sm"
            icon={<MousePointerClick />}
            data-active={interact || undefined}
            onClick={() => setInteract(!interact)}
            data-testid="effect-try-interact"
          >
            {interact ? 'Stop interacting (I)' : 'Try it in the viewport (I)'}
          </Button>
        </>
      )}
    </div>
  );
}
