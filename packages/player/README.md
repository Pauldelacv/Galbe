# @galbe/player

The Galbe embed player: a `<galbe-scene>` web component that shows a `.galbe` scene in any
web page — the same engine as the [Galbe](../../README.md) studio, without React.

```html
<script type="module" src="galbe-player.js"></script>
<galbe-scene src="scene.galbe" interaction="orbit" autoplay></galbe-scene>
```

The studio's **Export › Embed** writes `galbe-player.js` and a self-contained `scene.galbe`
(fonts, images and environment inside), or a single HTML file with both inlined.

## Attributes

| Attribute     | Values                                | Default    | What it does                                                                                                                           |
| ------------- | ------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `src`         | URL (`data:` URLs too)                | —          | The `.galbe` file.                                                                                                                     |
| `interaction` | `orbit` · `mouse` · `scroll` · `none` | `orbit`    | Drag to turn (double-click resets) · lean towards the pointer · the page scroll plays the timeline (or turns a still scene) · nothing. |
| `autoplay`    | boolean                               | off        | Plays the timeline in a loop, unless the visitor prefers reduced motion.                                                               |
| `transparent` | boolean                               | off        | No background: the page shows through.                                                                                                 |
| `intensity`   | degrees                               | `12`       | How far the view turns with the pointer or the scroll.                                                                                 |
| `alt`         | text                                  | name       | Description for screen readers (the element has `role="img"`).                                                                         |
| `poster`      | image URL                             | —          | Shown while loading (otherwise the thumbnail stored in the file).                                                                      |
| `assets`      | URL                                   | `builtin/` | Where Galbe's builtin files are served, for scenes that were not made self-contained.                                                  |
| `no-controls` | boolean                               | off        | Hides the play / pause button of animated scenes.                                                                                      |

Size the element with CSS: set a width and the height follows the scene's format
(`aspect-ratio`); set both to crop or letterbox — the whole frame always stays visible.

## Script API

```js
const scene = document.querySelector('galbe-scene');
await scene.ready; // resolves with the document once the first frame is drawn
scene.play();
scene.pause(); // the timeline
scene.currentTime = 1.5; // seconds
scene.addEventListener('load', (event) => console.log(event.detail.name));
scene.addEventListener('error', (event) => console.error(event.detail));
```

`GalbePlayer` (the class behind the element) can also be used directly with any container:
`new GalbePlayer(element, { interaction: 'mouse' }).load(url)`.

## Behaviour

- Renders only when something changes, stops while off-screen, caps the pixel ratio at 2.
- Touch: horizontal drags orbit, vertical swipes still scroll the page.
- No network access beyond the scene file (and builtins for scenes that reference them).

## Build

```bash
pnpm --filter @galbe/player build   # dist/galbe-player.js — one ES module, no dependencies
```

MIT licence.
