import { Loader2, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  createFromTemplate,
  loadTemplateIndex,
  type TemplateEntry,
  templateUrl,
} from '../../persistence/templates.ts';
import { notify } from '../../state/toastStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { Segmented } from '../../ui/controls.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import styles from './TemplatesDialog.module.css';

const CATEGORIES = [
  { value: 'all', label: 'All' },
  { value: 'type', label: 'Type' },
  { value: 'logo', label: 'Logo' },
  { value: 'social', label: 'Social' },
  { value: 'objects', label: 'Objects' },
  { value: 'motion', label: 'Motion' },
  { value: 'print', label: 'Print' },
] as const;
type Category = (typeof CATEGORIES)[number]['value'];

const FORMAT_LABELS: Record<string, string> = { a4: 'A4', custom: 'Custom' };

/** Gallery of bundled templates: picking one starts a new project from it. */
export function TemplatesDialog() {
  const close = () => useUiStore.getState().openDialog(null);
  const [templates, setTemplates] = useState<TemplateEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [category, setCategory] = useState<Category>('all');
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    loadTemplateIndex().then(setTemplates, () => setFailed(true));
  }, []);

  const start = async (entry: TemplateEntry) => {
    setOpening(entry.id);
    try {
      await createFromTemplate(entry);
      close();
      notify(`New project from “${entry.name}”`, 'success');
    } catch (error) {
      notify(
        error instanceof Error ? error.message : 'This template could not be opened.',
        'error',
      );
    } finally {
      setOpening(null);
    }
  };

  const shown = templates?.filter((entry) => category === 'all' || entry.category === category);

  return (
    <Dialog title="Templates" onClose={close} width={760}>
      <div className={styles.header}>
        <p className={styles.note}>
          Original starting points, made with Galbe. Each one opens as a new project.
        </p>
        <Segmented
          label="Template category"
          value={category}
          onChange={setCategory}
          options={CATEGORIES}
        />
      </div>
      {failed && <p className={styles.note}>Templates could not be loaded.</p>}
      <div className={styles.grid} data-testid="templates">
        {shown?.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={styles.card}
            onClick={() => start(entry)}
            disabled={!!opening}
            title={entry.description}
            data-testid={`template-${entry.id}`}
          >
            <span className={styles.thumb}>
              <img src={templateUrl(entry.preview)} alt="" loading="lazy" />
              {entry.animated && (
                <span className={styles.badge} title="Animated">
                  <Play />
                </span>
              )}
              {opening === entry.id && (
                <span className={styles.busy}>
                  <Loader2 />
                </span>
              )}
            </span>
            <span className={styles.name}>{entry.name}</span>
            <span className={styles.meta}>
              {FORMAT_LABELS[entry.format] ?? entry.format} · {entry.description}
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
