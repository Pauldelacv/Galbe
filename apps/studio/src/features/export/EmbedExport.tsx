import { isAnimated } from '@galbe/core';
import { Check, Copy, ExternalLink, FileCode2, Loader2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import type { EmbedAttributes, EmbedInteraction } from '../../lib/embedHtml.ts';
import { useDocumentStore } from '../../state/documentStore.ts';
import { notify } from '../../state/toastStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { Button, Field, Segmented, Toggle } from '../../ui/controls.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import styles from './ExportDialog.module.css';
import { embedSnippet, exportEmbed, previewEmbed } from './exportEmbed.ts';

const INTERACTION_HINTS: Record<EmbedInteraction, string> = {
  orbit: 'Visitors drag to turn around the scene (double-click resets).',
  mouse: 'The view leans towards the pointer.',
  scroll: 'Scrolling the page plays the timeline (or turns a still scene).',
  none: 'A still or playing scene, without interaction.',
};

const formatBytes = (bytes: number): string =>
  bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e3)} kB`;

/** Embed export: an interactive `<galbe-scene>` for any web page. */
export function EmbedExport({ tabs }: { tabs: ReactNode }) {
  const close = () => useUiStore.getState().openDialog(null);
  const animated = useDocumentStore((state) => isAnimated(state.doc));
  const name = useDocumentStore((state) => state.doc.name);
  const backgroundType = useDocumentStore((state) => state.doc.background.type);
  const [interaction, setInteraction] = useState<EmbedInteraction>('orbit');
  const [autoplay, setAutoplay] = useState(true);
  const [transparent, setTransparent] = useState(backgroundType === 'transparent');
  const [mode, setMode] = useState<'html' | 'zip'>('html');
  const [busy, setBusy] = useState<'export' | 'preview' | null>(null);
  const [copied, setCopied] = useState(false);

  const attributes: EmbedAttributes = {
    interaction,
    autoplay: animated && autoplay,
    transparent,
    alt: name,
  };
  const snippet = embedSnippet(attributes);

  const run = async () => {
    setBusy('export');
    try {
      const doc = useDocumentStore.getState().doc;
      const result = await exportEmbed(doc, attributes, mode);
      notify(`Exported ${result.filename} · scene ${formatBytes(result.sceneBytes)}`, 'success');
      close();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Embed export failed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const preview = async () => {
    setBusy('preview');
    try {
      await previewEmbed(useDocumentStore.getState().doc, attributes);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Preview failed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      notify('The clipboard is not available here: select the code and copy it.', 'error');
    }
  };

  return (
    <Dialog
      title="Export embed"
      onClose={close}
      width={460}
      footer={
        <>
          <Button
            variant="ghost"
            icon={busy === 'preview' ? <Loader2 className={styles.spin} /> : <ExternalLink />}
            onClick={preview}
            disabled={!!busy}
            title="Open the embed in a new tab"
          >
            Preview
          </Button>
          <span style={{ flex: 1 }} />
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={busy === 'export' ? <Loader2 className={styles.spin} /> : <FileCode2 />}
            onClick={run}
            disabled={!!busy}
            data-testid="export-confirm"
          >
            {busy === 'export' ? 'Packing…' : mode === 'html' ? 'Export HTML' : 'Export files'}
          </Button>
        </>
      }
    >
      {tabs}
      <Field label="Interaction">
        <Segmented
          label="Interaction"
          value={interaction}
          onChange={setInteraction}
          options={[
            { value: 'orbit', label: 'Orbit' },
            { value: 'mouse', label: 'Follow' },
            { value: 'scroll', label: 'Scroll' },
            { value: 'none', label: 'None' },
          ]}
        />
      </Field>
      <p className={styles.hint}>{INTERACTION_HINTS[interaction]}</p>
      {animated && interaction !== 'scroll' && (
        <Field label="Animation">
          <Toggle label="Autoplay (loop)" checked={autoplay} onChange={setAutoplay} />
        </Field>
      )}
      <Field label="Background">
        <Toggle label="Transparent" checked={transparent} onChange={setTransparent} />
      </Field>
      <Field label="Output">
        <Segmented
          label="Embed output"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'html', label: 'Single HTML', title: 'One file: player and scene inside' },
            { value: 'zip', label: 'Files (.zip)', title: 'To host the player and scene yourself' },
          ]}
        />
      </Field>
      <p className={styles.hint}>
        {mode === 'html'
          ? 'One .html file that opens anywhere, even offline: send it, or drop it on any host.'
          : 'index.html, galbe-player.js and scene.galbe: upload them and paste the code below in your pages.'}{' '}
        Fonts, images and the environment travel with the scene.
      </p>
      <div className={styles.code}>
        <div className={styles.codeBar}>
          <span>Paste in your page</span>
          <Button size="sm" variant="ghost" icon={copied ? <Check /> : <Copy />} onClick={copy}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <pre data-testid="embed-snippet">{snippet}</pre>
      </div>
    </Dialog>
  );
}
