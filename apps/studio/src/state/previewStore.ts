import type { GalbeDocument } from '@galbe/core';
import { create } from 'zustand';
import { simulate, useDocumentStore } from './documentStore.ts';

/*
 * Hover previews (v0.5): hovering an effect, material, HDRI, LUT or motion preset shows
 * the document as it would be after clicking, without touching the document or the
 * history. Clicking runs the real action (one undo step), which also ends the preview.
 */

interface PreviewState {
  /** The previewed document, shown by the viewport instead of the real one. */
  doc: GalbeDocument | null;
  /** What is being previewed (so leaving another item does not end this preview). */
  key: string | null;
  /**
   * Plays the preview from the playhead (motion presets: a still frame would not show
   * them). `startedAt` is the performance.now() of the hover.
   */
  animate: boolean;
  startedAt: number;
}

export const usePreviewStore = create<PreviewState>()(() => ({
  doc: null,
  key: null,
  animate: false,
  startedAt: 0,
}));

const canHover = () => typeof matchMedia !== 'function' || matchMedia('(hover: hover)').matches;

/** Previews what `action` would do. Ignored on touch-only devices and while dragging. */
export function startPreview(
  key: string,
  action: () => void,
  options: { animate?: boolean } = {},
): void {
  if (!canHover() || useDocumentStore.getState().transaction) return;
  const doc = simulate(action);
  usePreviewStore.setState({
    doc: doc === useDocumentStore.getState().doc ? null : doc,
    key,
    animate: !!options.animate,
    startedAt: performance.now(),
  });
}

/** Ends the preview `key` (or any preview without a key). */
export function endPreview(key?: string): void {
  const state = usePreviewStore.getState();
  if (!state.doc && !state.key) return;
  if (key !== undefined && state.key !== key) return;
  usePreviewStore.setState({ doc: null, key: null, animate: false });
}

/** Pointer handlers for an element that previews `action` while hovered. */
export function previewProps(key: string, action: () => void, options: { animate?: boolean } = {}) {
  return {
    onPointerEnter: () => startPreview(key, action, options),
    onPointerLeave: () => endPreview(key),
  };
}

// Any real edit ends the preview (it was computed from the previous document).
useDocumentStore.subscribe((state, previous) => {
  if (state.doc !== previous.doc) endPreview();
});
