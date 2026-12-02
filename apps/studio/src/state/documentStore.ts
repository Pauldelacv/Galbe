import { createStarterDocument, diffAnimatable, type GalbeDocument, keyChanges } from '@galbe/core';
import { type Draft, produce } from 'immer';
import { create } from 'zustand';

const HISTORY_LIMIT = 200;
const COALESCE_WINDOW_MS = 1200;

export interface UpdateOptions {
  /** Shown in the history (future history panel). */
  label?: string;
  /** false = do not record an undo step (camera moves, selection-like edits). */
  history?: boolean;
  /**
   * Consecutive updates with the same key inside a short window merge into one undo step
   * (keyboard nudges, typing in a text field).
   */
  coalesce?: string;
  /**
   * false = never turn this edit into keyframes (baking the playhead, structural edits).
   * By default, edits of animated properties are keyed at the playhead (see `setKeyer`).
   */
  animate?: boolean;
}

/** Turns value edits into keyframes; installed by the playback module. */
export interface Keyer {
  time: () => number;
  autoKey: () => boolean;
}
let keyer: Keyer | null = null;
export const setKeyer = (value: Keyer | null): void => {
  keyer = value;
};

function keyEdits(before: GalbeDocument, after: GalbeDocument): GalbeDocument {
  if (!keyer) return after;
  const autoKey = keyer.autoKey();
  if (!autoKey && !after.animation.tracks.length) return after;
  const changes = diffAnimatable(before, after);
  if (!changes.length) return after;
  const time = keyer.time();
  return produce(after, (draft) => {
    keyChanges(draft.animation, changes, time, autoKey);
  });
}

interface HistoryEntry {
  doc: GalbeDocument;
  label: string;
}

export interface DocumentState {
  doc: GalbeDocument;
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** Open transaction (slider or gizmo drag): updates apply live, one undo step at the end. */
  transaction: { base: GalbeDocument; label: string; depth: number } | null;
  lastCoalesce: { key: string; at: number } | null;
  /** Increments on every document change; used by autosave. */
  revision: number;
  /**
   * Hover preview (v0.5): what the viewport shows instead of `doc` while the pointer rests
   * on an effect, material, HDRI, LUT or motion preset. Never saved, never in history;
   * cleared by any real edit.
   */
  preview: GalbeDocument | null;
  previewKey: string | null;
  /** The preview plays (motion presets, moving effects) instead of holding the playhead. */
  previewAnimate: boolean;

  /** Replaces the document and clears history (opening a project). */
  load: (doc: GalbeDocument) => void;
  update: (recipe: (draft: Draft<GalbeDocument>) => void, options?: UpdateOptions) => void;
  begin: (label?: string) => void;
  end: () => void;
  undo: () => void;
  redo: () => void;
  /** Moves through history: negative = undo that many steps, positive = redo. */
  step: (delta: number) => void;
}

const pushPast = (past: HistoryEntry[], entry: HistoryEntry) => [
  ...past.slice(-(HISTORY_LIMIT - 1)),
  entry,
];

/** Restoring a snapshot keeps the current camera: orbiting is not an undoable edit. */
const restore = (snapshot: GalbeDocument, current: GalbeDocument): GalbeDocument =>
  snapshot.camera === current.camera ? snapshot : { ...snapshot, camera: current.camera };

export const useDocumentStore = create<DocumentState>()((set, get) => ({
  doc: createStarterDocument(),
  past: [],
  future: [],
  transaction: null,
  lastCoalesce: null,
  revision: 0,
  preview: null,
  previewKey: null,
  previewAnimate: false,

  load: (doc) =>
    set((state) => ({
      doc,
      preview: null,
      previewKey: null,
      past: [],
      future: [],
      transaction: null,
      lastCoalesce: null,
      revision: state.revision + 1,
    })),

  update: (recipe, options = {}) => {
    if (capture) {
      capture.doc = produce(capture.doc, recipe);
      return;
    }
    const state = get();
    let next = produce(state.doc, recipe);
    if (next === state.doc) return;
    if (options.animate !== false) next = keyEdits(state.doc, next);
    const label = options.label ?? 'Edit';
    if (state.transaction || options.history === false) {
      set({ doc: next, revision: state.revision + 1, preview: null, previewKey: null });
      return;
    }
    const now = Date.now();
    const coalesce =
      options.coalesce !== undefined &&
      state.lastCoalesce?.key === options.coalesce &&
      now - state.lastCoalesce.at < COALESCE_WINDOW_MS &&
      state.past.length > 0;
    set({
      doc: next,
      past: coalesce ? state.past : pushPast(state.past, { doc: state.doc, label }),
      future: [],
      lastCoalesce: options.coalesce !== undefined ? { key: options.coalesce, at: now } : null,
      revision: state.revision + 1,
      preview: null,
      previewKey: null,
    });
  },

  begin: (label = 'Edit') =>
    set((state) =>
      state.transaction
        ? { transaction: { ...state.transaction, depth: state.transaction.depth + 1 } }
        : { transaction: { base: state.doc, label, depth: 1 } },
    ),

  end: () =>
    set((state) => {
      const transaction = state.transaction;
      if (!transaction) return {};
      if (transaction.depth > 1)
        return { transaction: { ...transaction, depth: transaction.depth - 1 } };
      if (transaction.base === state.doc) return { transaction: null };
      return {
        transaction: null,
        past: pushPast(state.past, { doc: transaction.base, label: transaction.label }),
        future: [],
        lastCoalesce: null,
      };
    }),

  undo: () => {
    get().end();
    const state = get();
    const entry = state.past.at(-1);
    if (!entry) return;
    set({
      doc: restore(entry.doc, state.doc),
      past: state.past.slice(0, -1),
      future: [{ doc: state.doc, label: entry.label }, ...state.future],
      lastCoalesce: null,
      revision: state.revision + 1,
      preview: null,
      previewKey: null,
    });
  },

  step: (delta) => {
    for (let i = 0; i < Math.abs(delta); i++) {
      if (delta < 0) get().undo();
      else get().redo();
    }
  },

  redo: () => {
    get().end();
    const state = get();
    const entry = state.future[0];
    if (!entry) return;
    set({
      doc: restore(entry.doc, state.doc),
      past: pushPast(state.past, { doc: state.doc, label: entry.label }),
      future: state.future.slice(1),
      lastCoalesce: null,
      revision: state.revision + 1,
      preview: null,
      previewKey: null,
    });
  },
}));

/** Open hover preview: updates land here instead of the document. */
let capture: { doc: GalbeDocument } | null = null;

/** Whether the current update runs for a hover preview (skip UI side effects then). */
export const isPreviewing = (): boolean => capture !== null;

/**
 * Shows what `run` (any action) would do, without doing it: its updates are applied to a
 * copy that the viewport shows until `clearPreview` or the next real edit. Running the same
 * action for real (on click) is then one ordinary history step. `key` identifies the
 * hovered item, so leaving it only clears its own preview.
 */
export function preview(key: string, run: () => void, options: { animate?: boolean } = {}): void {
  const state = useDocumentStore.getState();
  if (state.transaction) return;
  if (state.previewKey === key && state.preview) return;
  capture = { doc: state.doc };
  try {
    run();
  } finally {
    const result = capture.doc;
    capture = null;
    useDocumentStore.setState({
      preview: result === state.doc ? null : result,
      previewKey: key,
      previewAnimate: !!options.animate,
    });
  }
}

/** Ends the hover preview (of `key` only, when given). */
export function clearPreview(key?: string): void {
  const state = useDocumentStore.getState();
  if (!state.previewKey && !state.preview) return;
  if (key !== undefined && state.previewKey !== key) return;
  useDocumentStore.setState({ preview: null, previewKey: null, previewAnimate: false });
}

/** Shorthand for non-React code. */
export const documentApi = {
  get: () => useDocumentStore.getState().doc,
  update: (recipe: (draft: Draft<GalbeDocument>) => void, options?: UpdateOptions) =>
    useDocumentStore.getState().update(recipe, options),
};

/** Debug / end-to-end testing handle (no API guarantees). */
const debug = globalThis as { __galbe?: Record<string, unknown> };
debug.__galbe = Object.assign(debug.__galbe ?? {}, { documents: useDocumentStore });
