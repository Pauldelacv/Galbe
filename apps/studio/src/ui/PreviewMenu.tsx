import { Plus, Search } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { hoverPreview } from '../lib/hoverPreview.ts';
import { clearPreview, useDocumentStore } from '../state/documentStore.ts';
import { Button } from './controls.tsx';
import styles from './PreviewMenu.module.css';

export interface PreviewMenuItem {
  value: string;
  label: string;
  hint?: string;
  /** Short tag shown after the label (e.g. "HDR"). */
  badge?: string;
  /** Whether hovering plays the preview (motion, moving effects). */
  animate?: boolean;
}

export interface PreviewMenuGroup {
  label: string;
  items: readonly PreviewMenuItem[];
}

/**
 * An "Add …" button that unfolds a list of choices, each previewed live in the viewport on
 * hover (see `hoverPreview`). Picking one runs it for real and folds the list. The choices
 * are `${testId}-${value}` for tests.
 */
export function PreviewMenu({
  label,
  testId,
  groups,
  onPick,
  onPreview,
  searchable,
  icon = <Plus />,
}: {
  label: string;
  testId: string;
  groups: readonly PreviewMenuGroup[];
  onPick: (value: string) => void;
  /** The action previewed on hover (usually the same as `onPick`). */
  onPreview?: (value: string) => void;
  searchable?: boolean;
  icon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const prefix = `${testId}:${useId()}`;

  const close = (refocus = false) => {
    setOpen(false);
    setQuery('');
    if (useDocumentStore.getState().previewKey?.startsWith(prefix)) clearPreview();
    if (refocus) trigger.current?.focus();
  };

  // Folds when clicking elsewhere.
  // biome-ignore lint/correctness/useExhaustiveDependencies: close is stable enough here
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: clean up on unmount only
  useEffect(
    () => () => {
      if (useDocumentStore.getState().previewKey?.startsWith(prefix)) clearPreview();
    },
    [],
  );

  const needle = query.trim().toLowerCase();
  const shown = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          !needle ||
          item.label.toLowerCase().includes(needle) ||
          item.hint?.toLowerCase().includes(needle) ||
          group.label.toLowerCase().includes(needle),
      ),
    }))
    .filter((group) => group.items.length);

  return (
    <div className={styles.menu} ref={root}>
      <Button
        ref={trigger}
        icon={icon}
        aria-expanded={open}
        data-testid={testId}
        className={styles.trigger}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {label}
      </Button>
      {open && (
        <div
          className={styles.list}
          data-testid={`${testId}-list`}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              close(true);
            }
          }}
          onPointerLeave={() => {
            if (useDocumentStore.getState().previewKey?.startsWith(prefix)) clearPreview();
          }}
        >
          {searchable && (
            <label className={styles.search}>
              <Search aria-hidden />
              <input
                // biome-ignore lint/a11y/noAutofocus: the list opens to be searched
                autoFocus
                value={query}
                placeholder="Search…"
                aria-label="Search"
                data-testid={`${testId}-search`}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  const first = shown[0]?.items[0];
                  if (event.key === 'Enter' && first) {
                    onPick(first.value);
                    close(true);
                  }
                }}
              />
            </label>
          )}
          {shown.map((group) => (
            <section key={group.label} className={styles.group} aria-label={group.label}>
              <h4 className={styles.groupLabel}>{group.label}</h4>
              <div className={styles.items}>
                {group.items.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={styles.item}
                    title={item.hint}
                    data-testid={`${testId}-${item.value}`}
                    {...(onPreview
                      ? hoverPreview(`${prefix}:${item.value}`, () => onPreview(item.value), {
                          animate: !!item.animate,
                        })
                      : {})}
                    onClick={() => {
                      onPick(item.value);
                      close();
                    }}
                  >
                    <span className={styles.itemLabel}>{item.label}</span>
                    {item.badge && <span className={styles.badge}>{item.badge}</span>}
                  </button>
                ))}
              </div>
            </section>
          ))}
          {!shown.length && <p className={styles.none}>Nothing matches “{query}”.</p>}
        </div>
      )}
    </div>
  );
}
