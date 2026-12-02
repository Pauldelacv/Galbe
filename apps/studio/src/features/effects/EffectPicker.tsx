import { EFFECT_CATEGORIES, EFFECT_DEFINITIONS } from '@galbe/core';
import { addEffect } from '../../state/objectActions.ts';
import { PreviewMenu, type PreviewMenuGroup } from '../../ui/PreviewMenu.tsx';
import styles from './EffectsPanel.module.css';

const GROUPS: PreviewMenuGroup[] = EFFECT_CATEGORIES.map((category) => ({
  label: category.label,
  items: EFFECT_DEFINITIONS.filter((definition) => definition.category === category.id).map(
    (definition) => ({
      value: definition.type,
      label: definition.label,
      hint: definition.description,
      ...(definition.stage === 'hdr' ? { badge: 'HDR' } : {}),
      // Moving effects (and trails, which need motion) play while hovered.
      animate: !!definition.animated || !!definition.temporal,
    }),
  ),
}));

/** "Add effect": every effect by category, previewed on hover. */
export function EffectPicker() {
  return (
    <div className={styles.add}>
      <PreviewMenu
        label="Add effect"
        testId="add-effect"
        groups={GROUPS}
        searchable
        onPick={addEffect}
        onPreview={addEffect}
      />
    </div>
  );
}
