import type { FocusEvent, PointerEvent } from 'react';
import { clearPreview, preview } from '../state/documentStore.ts';

/**
 * Props that preview an action while the pointer rests on an element (or keyboard focus
 * reaches it): the viewport shows what `run` would do, and leaving restores the document.
 * Clicking then runs the action for real, as one history step. Touch has no hover, so taps
 * just apply.
 */
export function hoverPreview(key: string, run: () => void, options: { animate?: boolean } = {}) {
  return {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType !== 'touch') preview(key, run, options);
    },
    onPointerLeave: () => clearPreview(key),
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (event.currentTarget.matches(':focus-visible')) preview(key, run, options);
    },
    onBlur: () => clearPreview(key),
  };
}
