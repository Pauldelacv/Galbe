import type { GalbeDocument } from '@galbe/core';
import { GalbePlayer } from './GalbePlayer.ts';
import { parseInteraction } from './interaction.ts';

const STYLE = /* css */ `
:host {
  display: block;
  position: relative;
  width: 100%;
  aspect-ratio: var(--galbe-aspect, 1 / 1);
  overflow: hidden;
  contain: content;
  -webkit-tap-highlight-color: transparent;
}
:host([hidden]) { display: none; }
.stage { position: absolute; inset: 0; }
.poster {
  position: absolute; inset: 0; width: 100%; height: 100%;
  object-fit: contain; pointer-events: none;
  transition: opacity 0.4s ease;
}
.poster[data-hidden] { opacity: 0; }
.toggle {
  position: absolute; right: 12px; bottom: 12px;
  width: 34px; height: 34px; padding: 0; border: 0; border-radius: 50%;
  display: grid; place-items: center;
  background: rgba(16, 16, 20, 0.55); color: #fff; cursor: pointer;
  opacity: 0; transition: opacity 0.2s ease;
  -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
}
.toggle svg { width: 14px; height: 14px; fill: currentColor; }
:host(:hover) .toggle, .toggle:focus-visible { opacity: 1; }
.toggle:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.toggle[hidden] { display: none; }
.error {
  position: absolute; inset: 0; display: grid; place-items: center; padding: 16px;
  font: 13px/1.4 system-ui, sans-serif; color: #888; text-align: center;
}
.error[hidden] { display: none; }
`;

const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>';
const PAUSE =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z"/></svg>';

// Lets the module load where custom elements do not exist (Node, server rendering).
const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * `<galbe-scene src="scene.galbe" interaction="orbit|mouse|scroll|none" autoplay>` — an
 * interactive Galbe scene in any page. Other attributes: `transparent`, `intensity`
 * (degrees), `assets` (base URL of builtin files), `poster`, `alt`, `no-controls`.
 * Fires `load` (detail: the document) and `error` (detail: the error).
 */
export class GalbeSceneElement extends Base {
  static readonly observedAttributes = [
    'src',
    'interaction',
    'autoplay',
    'transparent',
    'intensity',
    'alt',
    'poster',
    'no-controls',
  ];

  /** The underlying player (null while disconnected). */
  player: GalbePlayer | null = null;
  private root: ShadowRoot | null = null;
  private stage: HTMLDivElement | null = null;
  private posterImage: HTMLImageElement | null = null;
  private toggleButton: HTMLButtonElement | null = null;
  private errorBox: HTMLDivElement | null = null;
  private loading: AbortController | null = null;
  private posterUrl: string | null = null;
  private resolveReady: ((doc: GalbeDocument) => void) | null = null;
  private rejectReady: ((error: unknown) => void) | null = null;
  private readySettled = false;
  /** Resolves when the current `src` has loaded and rendered its first frame. */
  ready: Promise<GalbeDocument> = this.freshReady();

  private freshReady(): Promise<GalbeDocument> {
    this.readySettled = false;
    const promise = new Promise<GalbeDocument>((resolve, reject) => {
      this.resolveReady = (doc) => {
        this.readySettled = true;
        resolve(doc);
      };
      this.rejectReady = (error) => {
        this.readySettled = true;
        reject(error);
      };
    });
    promise.catch(() => {});
    return promise;
  }

  connectedCallback(): void {
    if (this.player) return;
    if (!this.root) {
      this.root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
      this.root.innerHTML = `<style>${STYLE}</style><div class="stage" part="stage"></div><img class="poster" part="poster" alt="" hidden><button class="toggle" part="toggle" type="button" hidden></button><div class="error" part="error" hidden></div>`;
      this.stage = this.root.querySelector('.stage');
      this.posterImage = this.root.querySelector('.poster');
      this.toggleButton = this.root.querySelector('.toggle');
      this.errorBox = this.root.querySelector('.error');
      this.toggleButton!.addEventListener('click', () => {
        const player = this.player;
        if (!player) return;
        if (player.playing) player.pause();
        else player.play();
      });
    }
    if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
    this.player = new GalbePlayer(this.stage!, {
      interaction: parseInteraction(this.getAttribute('interaction')),
      autoplay: this.hasAttribute('autoplay'),
      transparent: this.hasAttribute('transparent'),
      intensity: this.intensity,
      ...(this.getAttribute('assets')
        ? { builtinBaseUrl: new URL(this.getAttribute('assets')!, document.baseURI).href }
        : {}),
    });
    this.player.onPoster = (poster, doc) => {
      this.style.setProperty('--galbe-aspect', `${doc.frame.width} / ${doc.frame.height}`);
      if (!this.hasAttribute('poster') && poster)
        this.showPoster(URL.createObjectURL(poster), true);
    };
    this.player.onPlayingChange = () => this.updateToggle();
    if (this.hasAttribute('poster')) this.showPoster(this.getAttribute('poster')!, false);
    void this.load();
  }

  disconnectedCallback(): void {
    // Moving the element in the DOM disconnects and reconnects it: keep the player then.
    queueMicrotask(() => {
      if (this.isConnected) return;
      this.loading?.abort();
      this.player?.dispose();
      this.player = null;
      this.revokePoster();
    });
  }

  attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
    const player = this.player;
    if (!player || previous === value) return;
    switch (name) {
      case 'src':
        void this.load();
        break;
      case 'interaction':
        player.configure({ interaction: parseInteraction(value) });
        break;
      case 'transparent':
        player.configure({ transparent: value !== null });
        break;
      case 'intensity':
        player.configure({ intensity: this.intensity });
        break;
      case 'autoplay':
        if (value !== null) player.play();
        else player.pause();
        break;
      case 'alt':
        this.updateLabel(player.document);
        break;
      case 'poster':
        if (value) this.showPoster(value, false);
        break;
      case 'no-controls':
        this.updateToggle();
        break;
    }
  }

  private get intensity(): number {
    const value = Number.parseFloat(this.getAttribute('intensity') ?? '');
    return Number.isFinite(value) ? Math.min(90, Math.max(0, value)) : 12;
  }

  private async load(): Promise<void> {
    const player = this.player;
    const src = this.getAttribute('src');
    if (!player || !src) return;
    this.loading?.abort();
    const loading = new AbortController();
    this.loading = loading;
    if (this.readySettled) this.ready = this.freshReady();
    this.errorBox!.hidden = true;
    try {
      const { document } = await player.load(src, { signal: loading.signal });
      if (loading.signal.aborted) return;
      this.updateLabel(document);
      this.updateToggle();
      this.hidePoster();
      this.resolveReady?.(document);
      this.dispatchEvent(new CustomEvent('load', { detail: document }));
    } catch (error) {
      if (loading.signal.aborted) return;
      console.error('[galbe-scene]', error);
      this.errorBox!.textContent = 'This 3D scene could not be loaded.';
      this.errorBox!.hidden = false;
      this.rejectReady?.(error);
      this.dispatchEvent(new CustomEvent('error', { detail: error }));
    } finally {
      if (this.loading === loading) this.loading = null;
    }
  }

  private updateLabel(document: GalbeDocument | null): void {
    const label = this.getAttribute('alt') ?? document?.name ?? '3D scene';
    this.setAttribute('aria-label', label);
  }

  private updateToggle(): void {
    const button = this.toggleButton;
    const player = this.player;
    if (!button || !player) return;
    button.hidden = !player.animated || this.hasAttribute('no-controls');
    button.innerHTML = player.playing ? PAUSE : PLAY;
    button.setAttribute('aria-label', player.playing ? 'Pause animation' : 'Play animation');
  }

  private showPoster(url: string, owned: boolean): void {
    const image = this.posterImage;
    if (!image) return;
    this.revokePoster();
    if (owned) this.posterUrl = url;
    image.src = url;
    image.hidden = false;
    delete image.dataset.hidden;
  }

  private hidePoster(): void {
    const image = this.posterImage;
    if (!image || image.hidden) return;
    image.dataset.hidden = '';
    setTimeout(() => {
      image.hidden = true;
      this.revokePoster();
    }, 450);
  }

  private revokePoster(): void {
    if (this.posterUrl) URL.revokeObjectURL(this.posterUrl);
    this.posterUrl = null;
  }

  // Media-element-like API.
  play(): void {
    this.player?.play();
  }

  pause(): void {
    this.player?.pause();
  }

  get paused(): boolean {
    return !this.player?.playing;
  }

  get currentTime(): number {
    return this.player?.currentTime ?? 0;
  }

  set currentTime(time: number) {
    if (this.player) this.player.currentTime = time;
  }

  get duration(): number {
    return this.player?.duration ?? 0;
  }

  /** The loaded Galbe document. */
  get document(): GalbeDocument | null {
    return this.player?.document ?? null;
  }
}

/** Registers `<galbe-scene>` (or another tag name). Safe to call more than once. */
export function defineGalbeScene(tag = 'galbe-scene'): void {
  if (typeof customElements === 'undefined' || customElements.get(tag)) return;
  customElements.define(tag, class extends GalbeSceneElement {});
}

declare global {
  interface HTMLElementTagNameMap {
    'galbe-scene': GalbeSceneElement;
  }
}
