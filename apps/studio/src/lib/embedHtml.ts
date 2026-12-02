/** HTML written by the Embed export (pure string building, tested in Node). */

export type EmbedInteraction = 'orbit' | 'mouse' | 'scroll' | 'none';

export interface EmbedAttributes {
  interaction: EmbedInteraction;
  autoplay: boolean;
  transparent: boolean;
  /** Text alternative for screen readers. */
  alt: string;
}

const escapeAttribute = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const escapeText = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** `<galbe-scene …>` for a scene URL. */
export function sceneTag(src: string, attributes: EmbedAttributes): string {
  const parts = [`src="${escapeAttribute(src)}"`, `interaction="${attributes.interaction}"`];
  if (attributes.autoplay) parts.push('autoplay');
  if (attributes.transparent) parts.push('transparent');
  if (attributes.alt.trim()) parts.push(`alt="${escapeAttribute(attributes.alt.trim())}"`);
  return `<galbe-scene ${parts.join(' ')}></galbe-scene>`;
}

/** The two lines to paste in a page (files served next to it). */
export function embedSnippet(
  attributes: EmbedAttributes,
  { player = 'galbe-player.js', scene = 'scene.galbe' } = {},
): string {
  return `<script type="module" src="${escapeAttribute(player)}"></script>\n${sceneTag(scene, attributes)}`;
}

/**
 * Inline scripts end at the first `</script`, wherever it appears (strings included);
 * `<\/` means the same thing in JavaScript strings, templates and regular expressions.
 */
export const escapeInlineScript = (code: string): string => code.replace(/<\/(script)/gi, '<\\/$1');

export interface PageOptions {
  title: string;
  attributes: EmbedAttributes;
  /** Frame width / height. */
  aspect: number;
  /** Page colour around the scene. */
  background: string;
  /** Either a URL to the player module or its source (inlined). */
  player: { src: string } | { source: string };
  /** Scene URL (a data: URL makes the page self-contained). */
  scene: string;
}

/** A page that shows the scene as large as the window allows. */
export function embedPage({
  title,
  attributes,
  aspect,
  background,
  player,
  scene,
}: PageOptions): string {
  const script =
    'src' in player
      ? `<script type="module" src="${escapeAttribute(player.src)}"></script>`
      : `<script type="module">\n${escapeInlineScript(player.source)}\n</script>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Galbe">
<title>${escapeText(title)}</title>
<style>
  html, body { margin: 0; height: 100%; background: ${background}; }
  body { display: grid; place-items: center; }
  galbe-scene { width: min(100vw, calc(100vh * ${aspect.toFixed(5)})); }
</style>
</head>
<body>
${sceneTag(scene, attributes)}
${script}
</body>
</html>
`;
}

/** Instructions shipped in the zip. */
export function embedReadme(name: string, attributes: EmbedAttributes): string {
  return `Galbe embed — ${name}

Files
  index.html        a page that shows the scene
  galbe-player.js   the player: one file, no dependencies
  scene.galbe       the scene, with its fonts, images and environment

Upload the three files to any web server. Browsers do not load modules from file://,
so open index.html through a server (for a local test: npx serve, python -m http.server…).

To add the scene to your own page, keep galbe-player.js and scene.galbe next to it and paste:

${embedSnippet(attributes)}

Attributes
  interaction   orbit (drag to turn) | mouse (follows the pointer) | scroll (the page
                scroll plays the animation) | none
  autoplay      plays the animation in a loop (not when visitors ask for reduced motion)
  transparent   no background: the page shows through
  intensity     how far the view turns with the pointer or the scroll, in degrees (12)
  alt           a description for screen readers
  no-controls   hides the play / pause button of animated scenes

Size it with CSS: set a width, the height follows the scene's format.
Script API: element.play(), element.pause(), element.currentTime, element.ready (Promise),
and the "load" and "error" events.
`;
}
