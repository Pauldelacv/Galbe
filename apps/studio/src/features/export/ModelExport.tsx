import { isAnimated } from '@galbe/core';
import type { Model3DFormat } from '@galbe/exporters';
import { Box, Loader2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useDocumentStore } from '../../state/documentStore.ts';
import { notify } from '../../state/toastStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { Button, Field, Segmented, Toggle } from '../../ui/controls.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import styles from './ExportDialog.module.css';
import { export3D } from './export3d.ts';

const SIZES = {
  original: null,
  '10': 0.1,
  '30': 0.3,
  '100': 1,
} as const;
type SizeKey = keyof typeof SIZES;

const formatMetres = (metres: number): string =>
  metres >= 1 ? `${metres.toFixed(2)} m` : `${Math.round(metres * 1000) / 10} cm`;

/** GLB / USDZ export: the visible layers as a 3D model, optionally animated. */
export function ModelExport({ tabs }: { tabs: ReactNode }) {
  const close = () => useUiStore.getState().openDialog(null);
  const animated = useDocumentStore((state) => isAnimated(state.doc));
  const [format, setFormat] = useState<Model3DFormat>('glb');
  const [size, setSize] = useState<SizeKey>('original');
  const [ground, setGround] = useState(false);
  const [animation, setAnimation] = useState(true);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);

  const pickFormat = (next: Model3DFormat) => {
    setFormat(next);
    // AR wants real-world sizes and objects standing on the floor.
    if (next === 'usdz') {
      setSize((current) => (current === 'original' ? '30' : current));
      setGround(true);
    }
  };

  const run = async () => {
    setBusy(true);
    try {
      const result = await export3D({
        format,
        fitSize: SIZES[size],
        ground,
        animation,
        camera,
      });
      const [x, y, z] = result.size;
      notify(
        `Exported ${result.filename} · ${formatMetres(x)} × ${formatMetres(y)} × ${formatMetres(z)}`,
        'success',
      );
      for (const warning of result.warnings) notify(warning, 'info');
      close();
    } catch (error) {
      notify(error instanceof Error ? error.message : '3D export failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Export 3D model"
      onClose={close}
      width={420}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={busy ? <Loader2 className={styles.spin} /> : <Box />}
            onClick={run}
            disabled={busy}
            data-testid="export-confirm"
          >
            {busy ? 'Exporting…' : `Export ${format.toUpperCase()}`}
          </Button>
        </>
      }
    >
      {tabs}
      <Field label="Format">
        <Segmented
          label="3D format"
          value={format}
          onChange={pickFormat}
          options={[
            { value: 'glb', label: 'GLB', title: 'glTF binary — web, Blender, Cinema 4D, Figma…' },
            { value: 'usdz', label: 'USDZ', title: 'Apple AR Quick Look, Reality Composer' },
          ]}
        />
      </Field>
      <Field label="Real size" hint="Longest side of the model">
        <Segmented
          label="Real size"
          value={size}
          onChange={setSize}
          options={[
            { value: 'original', label: '1 u = 1 m', title: 'Keep scene units as metres' },
            { value: '10', label: '10 cm' },
            { value: '30', label: '30 cm' },
            { value: '100', label: '1 m' },
          ]}
        />
      </Field>
      <Field label="Placement">
        <Toggle label="Centre on the ground" checked={ground} onChange={setGround} />
      </Field>
      {animated && (
        <Field label="Animation">
          <Toggle label="Layer motion" checked={animation} onChange={setAnimation} />
        </Field>
      )}
      {format === 'glb' && (
        <Field label="Camera">
          <Toggle label="Include framing" checked={camera} onChange={setCamera} />
        </Field>
      )}
      <p className={styles.hint}>
        {format === 'usdz'
          ? 'Opens in AR on iPhone and iPad. Glass becomes translucent (USD has no refraction). '
          : 'Materials keep their PBR settings: glass, clearcoat, sheen, iridescence, textures. '}
        {animated && animation
          ? 'Visible layers are exported with their motion. '
          : 'Visible layers are exported as shown. '}
        Backgrounds, lighting, effects and overlays stay in Galbe.
      </p>
    </Dialog>
  );
}
