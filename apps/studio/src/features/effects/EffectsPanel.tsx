import {
  createEffect,
  EFFECT_CATEGORIES,
  EFFECT_DEFINITIONS,
  EFFECT_PATHS,
  type EffectDefinition,
  type EffectMotion,
  type EffectParam,
  type EffectSpec,
  effectMotion,
  getEffectDefinition,
  resolveEffectParams,
} from '@galbe/core';
import type { Draft } from 'immer';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileUp,
  GripVertical,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { type DragEvent, useEffect, useRef, useState } from 'react';
import { pickFiles } from '../../lib/files.ts';
import { documentApi, useDocumentStore } from '../../state/documentStore.ts';
import { addEffect, moveEffect, removeEffect, updateEffect } from '../../state/objectActions.ts';
import { endPreview, previewProps } from '../../state/previewStore.ts';
import { notify } from '../../state/toastStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { Button, Field, IconButton, Kbd, Segmented, Select, Toggle } from '../../ui/controls.tsx';
import { ColorField, NumberField } from '../inspector/fields.tsx';
import { importLutFile } from '../objects/importObjects.ts';
import styles from './EffectsPanel.module.css';

const STAGE_HINT =
  'Bloom and depth of field run on the raw HDR image, before tone mapping; the other effects run after it, in the order shown.';

export function EffectsPanel() {
  const effects = useDocumentStore((state) => state.doc.effects);
  const assets = useDocumentStore((state) => state.doc.assets);
  const expanded = useUiStore((state) => state.expandedEffect);
  const setExpanded = useUiStore((state) => state.setExpandedEffect);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(effects.length === 0);

  const onDrop = (event: DragEvent, targetId: string) => {
    event.preventDefault();
    setOver(null);
    if (!dragging || dragging === targetId) return;
    moveEffect(
      dragging,
      effects.findIndex((effect) => effect.id === targetId),
    );
    setDragging(null);
  };

  return (
    <div className={styles.panel} data-testid="effects-panel">
      <div className={styles.add}>
        <Button
          icon={browsing ? <X /> : <Plus />}
          onClick={() => setBrowsing(!browsing)}
          aria-expanded={browsing}
          data-testid="add-effect"
        >
          {browsing ? 'Close' : 'Add effect'}
        </Button>
      </div>
      {browsing && (
        <EffectBrowser
          onPick={(type) => {
            addEffect(type);
            setBrowsing(false);
          }}
          onClose={() => setBrowsing(false)}
        />
      )}

      {!effects.length && !browsing && (
        <div className={styles.empty}>
          <Plus />
          <p>
            No effects yet. Add bloom for glowing materials, film grain, a halftone or a colour
            grade. Effects show in the viewport and in every export.
          </p>
        </div>
      )}

      <ol className={styles.list}>
        {effects.map((effect, index) => {
          const definition = getEffectDefinition(effect.type);
          const open = expanded === effect.id;
          return (
            <li
              key={effect.id}
              className={styles.item}
              data-disabled={!effect.enabled || undefined}
              data-over={over === effect.id || undefined}
              onDragOver={(event) => {
                if (!dragging) return;
                event.preventDefault();
                setOver(effect.id);
              }}
              onDragLeave={() => setOver((current) => (current === effect.id ? null : current))}
              onDrop={(event) => onDrop(event, effect.id)}
              data-testid={`effect-${effect.type}`}
            >
              <div className={styles.header}>
                <span
                  className={styles.grip}
                  draggable
                  onDragStart={(event) => {
                    setDragging(effect.id);
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('application/x-galbe-effect', effect.id);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  title="Drag to reorder"
                >
                  <GripVertical />
                </span>
                <button
                  type="button"
                  className={styles.title}
                  onClick={() => setExpanded(open ? null : effect.id)}
                  aria-expanded={open}
                >
                  {definition?.label ?? effect.type}
                  {definition?.stage === 'hdr' && <span className={styles.stage}>HDR</span>}
                </button>
                <IconButton
                  size="sm"
                  label="Move up"
                  disabled={index === 0}
                  onClick={() => moveEffect(effect.id, index - 1)}
                >
                  <ChevronUp />
                </IconButton>
                <IconButton
                  size="sm"
                  label="Move down"
                  disabled={index === effects.length - 1}
                  onClick={() => moveEffect(effect.id, index + 1)}
                >
                  <ChevronDown />
                </IconButton>
                <IconButton
                  size="sm"
                  label={effect.enabled ? 'Disable' : 'Enable'}
                  onClick={() =>
                    updateEffect(effect.id, 'Toggle effect', (draft) => {
                      draft.enabled = !draft.enabled;
                    })
                  }
                >
                  {effect.enabled ? <Eye /> : <EyeOff />}
                </IconButton>
                <IconButton size="sm" label="Remove" onClick={() => removeEffect(effect.id)}>
                  <Trash2 />
                </IconButton>
              </div>
              {open && definition && (
                <EffectParams effect={effect} definition={definition} assets={assets} />
              )}
              {open && !definition && (
                <p className={styles.hint}>This effect comes from a newer Galbe or a plugin.</p>
              )}
            </li>
          );
        })}
      </ol>
      {effects.length > 1 && <p className={styles.hint}>{STAGE_HINT}</p>}
    </div>
  );
}

/** Adds an effect to the document (the preview's dry run: no UI side effects). */
const insertEffect = (type: string) =>
  documentApi.update((draft) => void draft.effects.push(createEffect(type)), {
    label: 'Add effect',
  });

/**
 * Every effect by category. Hovering a tile previews it on the frame; clicking adds it
 * (one undo step).
 */
function EffectBrowser({
  onPick,
  onClose,
}: {
  onPick: (type: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    searchRef.current?.focus({ preventScroll: true });
    return () => endPreview();
  }, []);
  const needle = query.trim().toLowerCase();
  const matches = (definition: EffectDefinition) =>
    !needle ||
    definition.label.toLowerCase().includes(needle) ||
    definition.description.toLowerCase().includes(needle);
  return (
    <div
      className={styles.browser}
      data-testid="effect-browser"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <label className={styles.search}>
        <Search />
        <input
          ref={searchRef}
          type="search"
          placeholder="Search effects"
          aria-label="Search effects"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {EFFECT_CATEGORIES.map((category) => {
        const definitions = EFFECT_DEFINITIONS.filter(
          (definition) => definition.category === category.id && matches(definition),
        );
        if (!definitions.length) return null;
        return (
          <section key={category.id} className={styles.category}>
            <h4>{category.label}</h4>
            <div className={styles.tiles}>
              {definitions.map((definition) => (
                <button
                  key={definition.type}
                  type="button"
                  className={styles.tile}
                  title={definition.description}
                  onClick={() => onPick(definition.type)}
                  data-testid={`add-effect-${definition.type}`}
                  {...previewProps(`effect:${definition.type}`, () =>
                    insertEffect(definition.type),
                  )}
                >
                  {definition.label}
                  {definition.stage === 'hdr' && <span className={styles.stage}>HDR</span>}
                </button>
              ))}
            </div>
          </section>
        );
      })}
      <p className={styles.hint}>
        Hover an effect to preview it on the frame; click to add it. <Kbd>Esc</Kbd> closes.
      </p>
    </div>
  );
}

function EffectParams({
  effect,
  definition,
  assets,
}: {
  effect: EffectSpec;
  definition: EffectDefinition;
  assets: ReturnType<typeof useDocumentStore.getState>['doc']['assets'];
}) {
  const params = resolveEffectParams(effect);
  const setParam = (key: string, label: string, value: number | boolean | string) =>
    updateEffect(effect.id, `${definition.label}: ${label}`, (draft) => {
      draft.params[key] = value;
    });
  return (
    <div className={styles.params}>
      <p className={styles.hint}>{definition.description}</p>
      {Object.entries(definition.params).map(([key, param]) => {
        const visible = definition.showIf?.[key]?.(params) ?? true;
        if (!visible) return null;
        return (
          <ParamControl
            key={key}
            param={param}
            value={params[key]!}
            assets={assets}
            onChange={(value) => setParam(key, param.label, value)}
            previewKey={`${effect.id}:${key}`}
            onPreview={(value) => setParam(key, param.label, value)}
            onImport={
              param.kind === 'asset'
                ? async () => {
                    const [file] = await pickFiles(param.accept);
                    if (!file) return;
                    try {
                      await importLutFile(file, effect.id);
                    } catch (error) {
                      notify(error instanceof Error ? error.message : 'Invalid LUT file.', 'error');
                    }
                  }
                : undefined
            }
          />
        );
      })}
      {definition.center && <MotionControls effect={effect} label={definition.label} />}
    </div>
  );
}

const MODES = [
  { value: 'fixed', label: 'Fixed', title: 'The centre stays where you put it (or keyframe it).' },
  { value: 'auto', label: 'Auto', title: 'The centre travels along a looping path.' },
  {
    value: 'pointer',
    label: 'Pointer',
    title: 'The centre follows the cursor (Interact mode, embeds).',
  },
  { value: 'drag', label: 'Drag', title: 'Grab the centre and throw it (Interact mode, embeds).' },
] as const;

const PATH_LABELS: Record<(typeof EFFECT_PATHS)[number], string> = {
  orbit: 'Orbit',
  figure8: 'Figure eight',
  sweep: 'Sweep',
  bob: 'Bounce',
  drift: 'Drift',
};

/** Centre and motion of an effect (v0.5): position, auto path, pointer / drag spring. */
function MotionControls({ effect, label }: { effect: EffectSpec; label: string }) {
  const motion = effectMotion(effect);
  const edit = (what: string, recipe: (motion: Draft<EffectMotion>) => void) =>
    updateEffect(effect.id, `${label}: ${what}`, (draft) => {
      if (!draft.motion) draft.motion = structuredClone(effectMotion({}));
      recipe(draft.motion);
    });
  return (
    <div className={styles.motion} data-testid="effect-motion">
      <h4>Centre & motion</h4>
      <NumberField
        label="Centre X"
        value={motion.center[0] * 100}
        min={-50}
        max={150}
        softMin={0}
        softMax={100}
        defaultValue={50}
        unit="%"
        precision={1}
        onChange={(value) =>
          edit('Centre', (draft) => {
            draft.center[0] = value / 100;
          })
        }
      />
      <NumberField
        label="Centre Y"
        value={motion.center[1] * 100}
        min={-50}
        max={150}
        softMin={0}
        softMax={100}
        defaultValue={50}
        unit="%"
        precision={1}
        onChange={(value) =>
          edit('Centre', (draft) => {
            draft.center[1] = value / 100;
          })
        }
      />
      <p className={styles.hint}>Or drag the centre handle on the frame. Keyable.</p>
      <Segmented
        label="Motion"
        value={motion.mode}
        options={MODES}
        onChange={(mode) =>
          edit('Motion', (draft) => {
            draft.mode = mode;
          })
        }
      />
      {motion.mode === 'auto' && (
        <>
          <Field label="Path">
            <Select
              label="Path"
              value={motion.path}
              onChange={(event) =>
                edit('Path', (draft) => {
                  draft.path = event.target.value as EffectMotion['path'];
                })
              }
            >
              {EFFECT_PATHS.map((path) => (
                <option key={path} value={path}>
                  {PATH_LABELS[path]}
                </option>
              ))}
            </Select>
          </Field>
          <NumberField
            label="Radius"
            value={motion.radius * 100}
            min={0}
            max={200}
            softMax={60}
            defaultValue={15}
            unit="%"
            title="How far the centre travels, in frame heights."
            onChange={(value) =>
              edit('Radius', (draft) => {
                draft.radius = value / 100;
              })
            }
          />
          <NumberField
            label="Loops"
            value={motion.cycles}
            min={-32}
            max={32}
            softMin={-4}
            softMax={4}
            step={1}
            precision={0}
            defaultValue={1}
            title="Trips along the path per loop of the timeline (negative: backwards)."
            onChange={(value) =>
              edit('Loops', (draft) => {
                draft.cycles = Math.round(value);
              })
            }
          />
        </>
      )}
      {(motion.mode === 'pointer' || motion.mode === 'drag') && (
        <>
          <NumberField
            label="Mass"
            value={motion.spring.mass}
            min={0.1}
            max={10}
            softMax={4}
            defaultValue={1}
            precision={2}
            title="Heavier centres move more slowly."
            onChange={(value) =>
              edit('Mass', (draft) => {
                draft.spring.mass = value;
              })
            }
          />
          <NumberField
            label="Smooth"
            value={motion.spring.smooth * 100}
            min={0}
            max={100}
            defaultValue={35}
            unit="%"
            title="How long the centre takes to catch up."
            onChange={(value) =>
              edit('Smooth', (draft) => {
                draft.spring.smooth = value / 100;
              })
            }
          />
          <NumberField
            label="Bounce"
            value={motion.spring.bounce * 100}
            min={0}
            max={100}
            defaultValue={30}
            unit="%"
            title="How much the centre overshoots."
            onChange={(value) =>
              edit('Bounce', (draft) => {
                draft.spring.bounce = value / 100;
              })
            }
          />
          <p className={styles.hint}>
            Try it in the viewport with Interact (<Kbd>I</Kbd>) — it works the same in embeds.
            Images and videos show the effect at its centre.
          </p>
        </>
      )}
    </div>
  );
}

function ParamControl({
  param,
  value,
  assets,
  onChange,
  previewKey,
  onPreview,
  onImport,
}: {
  param: EffectParam;
  value: number | boolean | string;
  assets: ReturnType<typeof useDocumentStore.getState>['doc']['assets'];
  onChange: (value: number | boolean | string) => void;
  /** Hover previews (LUT looks): applies `value` in a dry run. */
  previewKey: string;
  onPreview: (value: string) => void;
  onImport?: (() => Promise<void>) | undefined;
}) {
  switch (param.kind) {
    case 'number':
      return (
        <NumberField
          label={param.label}
          value={Number(value)}
          min={param.min}
          max={param.max}
          defaultValue={param.default}
          {...(param.softMin !== undefined ? { softMin: param.softMin } : {})}
          {...(param.softMax !== undefined ? { softMax: param.softMax } : {})}
          {...(param.step !== undefined ? { step: param.step } : {})}
          {...(param.precision !== undefined ? { precision: param.precision } : {})}
          {...(param.unit !== undefined ? { unit: param.unit } : {})}
          {...(param.hint !== undefined ? { title: param.hint } : {})}
          onChange={(next) => onChange(param.integer ? Math.round(next) : next)}
        />
      );
    case 'boolean':
      return <Toggle label={param.label} checked={Boolean(value)} onChange={onChange} />;
    case 'color':
      return <ColorField label={param.label} value={String(value)} onChange={onChange} />;
    case 'select':
      return (
        <Field label={param.label}>
          <Select
            label={param.label}
            value={String(value)}
            onChange={(event) => onChange(event.target.value)}
          >
            {param.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      );
    case 'asset': {
      const current = String(value);
      const custom = current.startsWith('asset:') ? assets[current.slice(6)] : undefined;
      return (
        <Field label={param.label}>
          <div className={styles.looks} role="radiogroup" aria-label={param.label}>
            {param.builtins.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={option.value === current}
                className={styles.look}
                data-active={option.value === current || undefined}
                onClick={() => onChange(option.value)}
                data-testid={`look-${option.value.split('/').pop()}`}
                {...previewProps(`${previewKey}:${option.value}`, () => onPreview(option.value))}
              >
                {option.label}
              </button>
            ))}
            {custom && (
              <button
                type="button"
                role="radio"
                aria-checked
                className={styles.look}
                data-active
                title={custom.name}
              >
                {custom.name}
              </button>
            )}
            {onImport && (
              <button
                type="button"
                className={styles.look}
                onClick={() => void onImport()}
                title="Import a .cube LUT"
              >
                <FileUp /> Import .cube
              </button>
            )}
          </div>
        </Field>
      );
    }
  }
}
