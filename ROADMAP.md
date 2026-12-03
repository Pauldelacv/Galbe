# Galbe — Roadmap

Status legend: ✅ done · 🚧 in progress · ⬜ planned

Each milestone ends with: tests green, the studio launched and checked by hand, and a
short "what works / what's missing / known bugs" note at the bottom of its section.

---

## v0.1 — Foundations & Type ✅

- ✅ Monorepo (pnpm, TypeScript strict, Biome, Vitest, Playwright)
- ✅ `@galbe/core`: versioned Zod scene schema, migrations, ops, presets, `.galbe` zip format
- ✅ `@galbe/assets`: bundled OFL fonts and CC0 HDRIs with a typed manifest
- ✅ `@galbe/engine`: SceneController, font library, text geometry, deformers,
  materials, HDRI environment, contact shadows
- ✅ Studio shell: viewport / tools + layers / inspector, collapsible panels, design tokens
- ✅ Type tool: any font (bundled, Google Fonts catalogue, .ttf/.otf/.woff import),
  extrusion, bevel (size, thickness, segments), letter spacing, line height,
  multi-line, alignment, bend / twist / wave
- ✅ 12 material presets (chrome, glass ×3, gold, steel, plastic, ceramic, clay, rubber,
  pearl, neon) with editable parameters
- ✅ HDRI lighting: 7 presets + import, rotation, intensity, background blur; contact shadows
- ✅ Frame formats (1:1, 4:5, 9:16, 16:9, A4, custom), transparent/colour/HDRI background
- ✅ PNG/JPG/WebP export up to 8K with alpha (tiled rendering)
- ✅ Local save: IndexedDB autosave, project list, `.galbe` import/export
- ✅ Precise sliders, keyboard shortcuts, drag & drop, adaptive quality
- ✅ CI (lint, typecheck, test, build, e2e smoke), Cloudflare Pages deploy workflow
- ✅ README, CONTRIBUTING, CODE_OF_CONDUCT, ASSETS, issue & PR templates
- ✅ Undo/redo (planned for v0.2, landed early: transactions for drags, camera excluded)

## v0.2 — Shape, Object, materials & effects ✅

- ✅ Shape tool: SVG import (file, drop, paste from Figma/Illustrator), holes and fill rules,
  strokes turned into outlines, one material per source colour (or per path), layer gap
- ✅ Parametric primitives: sphere, rounded box, torus, capsule, cylinder, cone, ring,
  noise blob (seeded)
- ✅ Object tool: GLB/GLTF (embedded)/FBX/OBJ import, fit size & pivot normalisation,
  material override
- ✅ Material editor: physical (all parameters) or matcap, multi-edit, per-path materials,
  custom material library (saved locally), PBR textures (drop an ambientCG / Poly Haven
  zip, maps matched by name), UV repeat/offset/rotation, 8 original matcaps + import,
  holographic layer, 2 new presets (holographic foil, satin paint)
- ✅ Additional lights UI (directional, point, spot), reflective floor
- ✅ Post-processing stack (reorderable): bloom, depth of field, colour adjust, LUT (.cube +
  6 built-in looks), chromatic aberration, vignette, film grain, halftone, dithering,
  pixelate, ASCII, glitch; self-describing effect registry (UI generated from params)
- ✅ History panel
- ✅ Multi-selection gizmo, grouping (Ctrl/⌘ G, ⇧ to ungroup), layer re-parenting by drag & drop
- ✅ On-demand 2K/4K HDRIs from Poly Haven for large exports
- ➡️ Procedural node-based materials — moved to Later (needs its own node editor)
- ➡️ Video textures — moved to v0.3 (they need the timeline's deterministic time)
- ➡️ Text/shape geometry in a Web Worker — moved to v0.3 (with per-letter animation)

## v0.3 — Motion & Cover ✅

- ✅ Animation presets: spin, float, swing, wave (per letter), letter-by-letter reveal
  (6 styles, 5 orders, in / out / in-out), material transition
- ✅ Timeline: keyframes on any numeric/colour property (layers, materials, camera, lights,
  environment, effects, backgrounds, overlays), 12 easings + cubic-bezier, duration, fps,
  seamless loops (whole turns/cycles, ping-pong, "close loop" per track), auto-key
- ✅ Animated camera: orbit, truck, dolly (orbiting the viewport keeps working: the base
  camera is solved back through the moves)
- ✅ Video export: deterministic frame stepping, MP4 H.264 (WebCodecs + Mediabunny),
  WebM VP9 with alpha, PNG sequence (zip)
- ✅ Cover tool: gradient (linear, radial, mesh), image and video backgrounds, 2D text
  overlays, safe zones (with 9:16 app UI zones) and grids (thirds, golden ratio, columns)
- ✅ Video textures (from v0.2), driven by the timeline's deterministic time
- ✅ Text and shape geometry built in a Web Worker (from v0.2), for long texts and
  per-letter animation

## v0.4 — 3D export, embeds & templates ✅

- ✅ GLB (GLTFExporter) and USDZ (USDZExporter) export: visible layers baked with their PBR
  materials, real-world size and floor placement for AR, layer animation from the timeline,
  optional camera
- ✅ `@galbe/player`: `<galbe-scene src="…">` web component (orbit, mouse follow, scroll),
  autoplay with a pause button, transparency, poster, reduced-motion aware, one ES module
- ✅ Embed export: HTML snippet, a single self-contained HTML file, or player + scene files
  (builtin fonts, HDRI and matcaps travel inside the scene)
- ✅ 12 original templates shipped as `.galbe` files (chrome mark, glass type, story key
  visual, 3D sticker, neon sign, golden hour, holo badge, soft shapes, liquid chrome, type
  poster, title reveal, glass orb), with a gallery in the studio
- ✅ Fixed in passing: bevelled faces broke on features thinner than the bevel (hairline
  serifs)

## v0.5 — Effects & interaction ✅

- ✅ 20 new effects in the registry: liquid, ripple, waves, melt, stretch, lens distortion,
  kaleidoscope, mirror, pixel sort, risograph, watercolour, oil paint, edge / toon, CRT,
  mosaic (squares, hexagons, dots), trail (frame feedback), gradient map, tilt-shift blur,
  grid repeat, glass lens — 32 effects in all, browsed by category
- ✅ Effect motion, shared by every effect: an effect centre you can move on the frame and a
  motion mode — **auto** (driven by time, deterministic), **pointer** (the centre follows
  the cursor) or **drag** — with a spring (mass, smooth / bounce). Pointer and drag work in
  the viewport and the player; video export uses auto or the keyframed centre
- ✅ Image & video effects: start a project from an image or a video alone (no 3D needed),
  apply the effect stack, export at the source's size and duration
- ✅ Hover preview: hovering an effect, material, HDRI, LUT or motion preset previews it live
  on the canvas; clicking applies it as one history step
- ✅ Copy the frame to the clipboard as a PNG (paste into Figma, Slides, Notion…)
- ✅ Fixed in passing: effect colours (halftone, dither, ASCII, vignette inks) rendered darker
  than picked (they were converted to linear light twice)

## v0.6 — Libraries & materials ⬜

- ⬜ Animations embedded in GLB / FBX files: clip picker, speed, offset, loop / ping-pong /
  hold, driven by the timeline (exports stay frame-exact) and played by the player
- ⬜ Per-part materials on imported models: Alt-click a part to give it its own material, as
  with SVG paths; multi-material models keep one material per part
- ⬜ Texture projection modes: UV, triplanar, box, spherical, cylindrical — triplanar makes
  textures sit cleanly on extruded type and logos
- ⬜ Animated procedural materials as shader presets (flowing iridescence, liquid metal,
  marble, noise gradients…) with keyframable parameters — the node editor stays in Later
- ⬜ Inflate: a puffy, balloon-like profile for Type and Shape, next to extrusion + bevel
- ⬜ Object library: a curated set of CC0 models (Poly Haven, Kenney, Quaternius…),
  browsable by category, downloaded on demand, every file listed in ASSETS.md
- ⬜ Icon search: open-licence icon sets through Iconify (MIT / Apache / CC0 sets only),
  dropped in as SVG shapes, with the licence recorded in the project
- ⬜ The whole Poly Haven HDRI catalogue, browsable and downloaded on demand (1K–4K)
- ⬜ One library panel for everything you save: materials, models, shapes, effect stacks

## v0.7 — AI, with your own key ⬜

`@galbe/ai` (see [ARCHITECTURE.md §8](./ARCHITECTURE.md#8-ai-module-v07)). Off by default and
never required: the key stays in the browser and is sent only to the provider the user
picked.

- ⬜ Provider settings: fal.ai first, then a local ComfyUI (workflows included); every call
  is an explicit action that shows what will be sent and, when the provider publishes it,
  what it costs
- ⬜ Image → 3D and text → 3D: a textured model layer, with style presets (realistic, toy,
  cartoon, low poly, hard surface…) and a texture size (1K / 2K / 4K)
- ⬜ Text → material: a seamless PBR set (colour, normal, roughness) from a prompt or a
  preset (stone, wood, metal, fabric…), added to the material library
- ⬜ Frame → image: the current frame plus a prompt and an optional reference image — place
  the object in a scene, restyle from a reference, transform, product mockup or free
  prompt; the result becomes a background or an export
- ⬜ Image → video: animate a render or an image into a short clip, optionally a seamless
  loop (last frame = first), used as a background, a video texture or an export
- ⬜ Generations library: every result kept locally with its prompt, model and settings,
  reusable in any project

## v0.8 — Motion & Cover, round two ⬜

- ⬜ Curve editor for keyframes (custom cubic-bezier easings, in the format since v0.3)
- ⬜ Audio track: import a sound, waveform on the timeline, muxed into MP4 / WebM exports
- ⬜ Image, SVG and basic-shape overlays (rectangle, ellipse, line), animatable like text
- ⬜ Physics-style motion presets — drop, bounce, jiggle, follow-through — baked into
  keyframes so exports stay deterministic
- ⬜ Glass refracts gradient, image and video backgrounds even with effects on (v0.3 known
  issue)
- ⬜ Real-time playback of keyframed geometry (bevel, deformations) on long texts

## v0.9 — Templates, publishing & onboarding ⬜

- ⬜ About 30 original templates (v0.4's 12 plus new ones using effects, libraries and AI) in
  five groups: backgrounds, illustration, key visuals, logos, typography
- ⬜ Template gallery with a looping preview on hover; "Use" opens a copy; save a template's
  material, model or effect stack to your library
- ⬜ Your own templates: save a project as a template, share template packs as `.galbe`
  files; community templates contributed by pull request and shipped in the gallery
- ⬜ Publishing embeds without a Galbe account: a single-file HTML export, and an optional
  "Publish" to a static host the user controls (documented Cloudflare R2 / Pages template,
  any S3-compatible bucket), so Notion, Framer or Readymag get a URL
- ⬜ A Framer code component and copy-paste snippets for Webflow, Readymag and Notion
- ⬜ Player options (building on v0.4): spring easing (mass, smooth / bounce), rotation axes,
  zoom on / off, auto-rotate direction and speed, a texture budget (1K / 2K / 4K) for light
  embeds, poster image and lazy start, `prefers-reduced-motion`
- ⬜ Onboarding: contextual tips with their shortcuts, a first-run sample scene, short
  tutorial videos

## v1.0 — Stable ⬜

- ⬜ `.galbe` format 1.0: frozen, documented as a spec, migrations from every 0.x file
- ⬜ Firefox and Safari supported and covered by the Playwright suite; embeds tested on iOS
  and Android
- ⬜ Performance budget ([ARCHITECTURE.md §9](./ARCHITECTURE.md#9-performance-budget))
  measured on real hardware: Apple Silicon, a mid-range Windows laptop, an integrated GPU
- ⬜ Accessibility: the whole studio usable from the keyboard, visible focus, contrast,
  labels for screen readers
- ⬜ English and French interface, with an i18n setup open to more languages
- ⬜ Stable, versioned extension API for materials, effects, templates and AI providers,
  documented with examples
- ⬜ Documentation site (user guide, shortcuts, format spec) and a changelog for every release

## Later ⬜

- ⬜ Procedural node-based materials (from v0.2), with their own node editor
- ⬜ On-canvas light helpers and gizmos
- ⬜ Shared team libraries and real-time collaboration — only as an optional, self-hostable
  server; Galbe keeps working with no account

Not planned: accounts, AI credits, telemetry. Galbe stays local-first.

---

## Milestone notes

### v0.5 — 2026-12-03

**Works**

- **20 new effects** (`EFFECT_DEFINITIONS`, now in six categories): liquid, ripple, waves,
  melt, stretch, lens distortion, kaleidoscope, mirror, pixel sort, risograph, watercolour,
  oil paint, edge / toon, CRT, mosaic (squares, hexagons, dots), trail, gradient map,
  tilt-shift, grid repeat and glass lens. Each is a `GalbeEffect` shader in full-frame pixel
  coordinates, so it previews like it exports at any size. Definitions now also declare a
  category, a movable centre, a timeline animation and their reach (`support`), which drives
  tile padding; select params reach shaders as option indices, generically.
- **Time without breaking loops**: animated effects take a whole number of cycles per loop
  (`effectPhase`), so flows, ripples and spins loop seamlessly, and frames stay a pure
  function of (document, time).
- **Effect motion** (`EffectSpec.motion`, optional — older files load unchanged): a centre,
  a mode (fixed, auto, pointer, drag), an auto path (orbit, figure eight, sweep, bounce,
  drift; loops per timeline loop, radius) and a spring (mass, smooth, bounce).
  `evaluateScene` moves auto centres; centres are keyable like any value. Pointer and drag
  run in `EffectInteraction` (core, pure and DOM-free, frame-rate independent springs),
  shared by the studio's **Interact** mode (`I`) and the player, where a press near a drag
  effect's centre grabs it instead of orbiting. Exports always show the rest (or auto /
  keyed) position.
- **Trails** (frame feedback): the trail effect keeps the previous output in ping-pong
  half-float targets. Hosts drive it explicitly (`PostStack.stepFeedback` / `resetFeedback`):
  the viewport and the player step in real time and keep drawing until the trail has faded
  (`feedbackSettle`); videos step one frame at a time from a pre-roll at the end of the loop,
  and images replay the frames before the playhead, so a still shows the trail it has in
  motion.
- **Frame-wide effects** (lens, kaleidoscope, mirror, stretch, grid repeat, trail, CRT) are
  exported in one tile up to 8192 px instead of padded tiles.
- **Studio**: an effect browser by category with search; a centre handle on the frame (drag,
  arrow keys, auto path drawn); a "Centre & motion" section in every centred effect.
- **Image & video projects**: Projects → From image or video makes a document with no 3D,
  the frame at the source's size (long side capped at 8192) and, for a video, the timeline at
  its length; image exports of such projects default to 1×.
- **Hover previews** for effects, material presets, HDRIs, LUT looks and motion presets
  (which play while hovered): `simulate()` runs the real action as a dry run on a scratch
  document, the viewport shows it, the document and the history stay untouched; clicking
  runs the action once (one undo step). Skipped on touch-only devices.
- **Copy frame** (`⌘/Ctrl ⇧ C` or the top bar): the frame at the playhead at 1×, with effects
  and overlays, as a PNG on the clipboard.
- 227 unit tests and 22 Playwright tests (7 new: hover preview and one-step add, every new
  effect rendering alone and all together, centre drag + undo + pointer springs in Interact
  mode, a frame-wide stack exported at 2×, an image project exported at its size, the
  clipboard PNG, and pointer effects in a single-file embed).

**Missing / deferred**

- Pointer and drag movements cannot be recorded as keyframes yet; exports show the effect
  at its centre.
- Video projects export without their audio (exports have no audio track yet).
- Beyond the GPU's texture limit, frame-wide effects fall back to tiles and can show seams.
- The trail follows real time in the viewport and the player (its length depends on the
  frame rate there); exports are exact, one step per timeline frame.

**Known issues**

- While Interact is on, the viewport does not orbit or select (toggle it off with `I`).
- Two risograph inks cannot print black: the darkest tone is their overprint.
- The selection gizmo goes through the effect stack in the viewport (distorted, trailed);
  it never reaches exports.

### v0.4 — 2026-12-02

**Works**

- **3D export** (`@galbe/exporters/scene3d`): `bakeScene` copies the engine's content (hidden
  layers dropped, Galbe-only vertex attributes removed, matrix-driven per-path motion written
  back as TRS), converts materials (holographic → iridescence, matcap → plain PBR, glass →
  translucent for USD, video textures → their current frame), then `placeForExport` scales to
  a real size and stands the model on the floor. `sampleNodeAnimation` samples the timeline's
  effect on layer transforms (keyframes, spin, float, swing, groups) into a clip that GLB and
  USDZ both carry. Verified in Node (GLB JSON chunk, USDZ archive) and in the studio.
- **Player** (`@galbe/player`): `GalbePlayer` renders with the same `SceneController`,
  `PostStack` and overlay drawing as the studio, on demand only, paused off-screen, at
  most 2× DPR. Interactions are pure functions (`fitFov`, `frameRect`, `orbitPosition`,
  `scrollProgress`) tested without WebGL. When the element's aspect differs from the frame,
  the camera widens so the whole frame stays visible, and overlays and effect sizes follow
  the frame's rectangle. The bundle (`dist/galbe-player.js`) is one ES module, 378 kB gzipped.
- **Embeds**: `inlineBuiltins` (core) turns builtin references into project assets, so an
  exported scene needs nothing from Galbe's servers; the single-file export inlines the
  player and the scene (as a data: URL) and works from a double-click, offline. The studio
  build ships the player at `player/galbe-player.js` (built by a Vite plugin).
- **Templates** are written as code (`templates/src/definitions.ts`) with seeded ids, so
  `pnpm --filter @galbe/templates generate` reproduces the `.galbe` files byte for byte (a
  test checks it); gallery previews are rendered by the player itself.
- **Bevels**: when the inward bevel of a glyph or shape folds (a feature thinner than twice
  the bevel), its front and back faces are rebuilt from the region the contracted contour
  really covers (Clipper union, folded parts excluded) instead of a broken triangulation.
  Other shapes keep three's faces unchanged; the cost is not measurable.
- 209 unit tests and 15 Playwright tests (4 new: GLB + USDZ, single-file embed rendered on
  a blank origin with no network request, embed files, a project from a template).

**Missing / deferred**

- Per-letter motion, material and camera animation, lights, backgrounds, effects and
  overlays are not part of 3D files (the export dialog lists what was left out).
- The player is not published to npm yet; the studio's own copy can be hot-linked once the
  studio is deployed (`/player/` is served with CORS).
- No preview of the embed inside the studio (the Preview button opens it in a new tab).

**Known issues**

- USDZ has no refraction: glass becomes translucent, and holographic foil exports as
  iridescence (Quick Look renders it subtly).
- Single-file embeds carry the HDRI (about 1.5 MB): scenes with an environment weigh 2–4 MB.
- Features thinner than the bevel become a bevel ridge (the face there has no flat part).

### v0.3 — 2026-11-24

**Works**

- `evaluateScene(doc, t)` (core) is the single source of motion: keyframe tracks addressed by
  id-based paths, then preset motions on top. The viewport, the image export (at the
  playhead) and the video export all call it, so a frame is a pure function of the document
  and the time.
- Auto-key: with **K** on, editing any number or colour keys it at the playhead (and keys the
  previous value at 0, so the edit animates); a property that already has a track is always
  keyed. The inspector shows the animated values at the playhead.
- Per-letter motion moves each glyph (or each SVG path) around its own centre; the ground and
  contact shadow stay where the rest pose puts them.
- Backgrounds: gradients, images and videos are drawn by one shader in full-frame
  coordinates, in the scene (glass refracts them, shadows fall on them) or composited after
  tone mapping when effects are on — tiled exports stay seamless.
- Video export verified in Chromium: MP4/H.264 and WebM/VP9 with alpha (120 frames, exact
  4.000 s, decoded back and checked), PNG sequences.
- Text and shapes build in a Web Worker (fonts read from IndexedDB inside the worker); the
  previous geometry stays on screen until the new one arrives, and exports wait for it.
- 175 unit tests (core, engine, exporters, studio) and 11 Playwright tests (5 new: presets
  and playback, auto-key, Cover with and without effects, video background, PNG-sequence and
  WebM export).

**Missing / deferred**

- No curve (graph) editor: easings are picked per keyframe; custom cubic-bezier curves exist
  in the format but have no UI yet.
- No audio track.
- Overlays are flat text only (no shapes or images yet), drawn with the browser's 2D text
  engine.

**Known issues**

- With effects enabled, gradient/image/video backgrounds are composited after tone mapping,
  so glass does not refract them (it does when no effect is on).
- Keyframing geometry parameters (bevel, deformation…) rebuilds the mesh every frame: exports
  are exact, but playback of long texts can lag behind real time.
- H.264 encoding depends on the browser build (some Chromium builds ship without it); the
  dialog falls back to WebM or a PNG sequence. Keep the tab visible while a video renders.
- Videos are stored inside the project (IndexedDB and `.galbe` files), so long clips make
  big projects.
- Fixed in passing: hidden toggle inputs overflowed the page, which let focus or
  `scrollIntoView` scroll the whole studio out of view.

### v0.2 — 2026-11-24

**Works**

- Shapes from SVG files or the clipboard (tested with nested transforms, `evenodd` holes,
  strokes); each path extrudes separately and stacks along Z, so overlapping fills never
  z-fight. Alt-click a path in the viewport to edit only its material.
- Eight primitives with live parameters; noise blobs are identical for the same seed.
- GLB/GLTF/FBX/OBJ models load lazily (loaders are split into their own chunks), keep
  their own materials or take the node material.
- Effects preview live and export identically; Galbe's screen-space effects work in
  full-frame pixels, so tiled exports have no seams and sizes scale with resolution.
- Reflective floor, extra lights, matcaps, holographic foil, texture sets, LUTs.
- 144 unit tests (core, engine, exporters, studio) and 6 Playwright tests (3 new: SVG paste
  and per-path materials; primitives, GLB, grouping and history; effects in viewport and
  export).

**Missing / deferred**

- Procedural node materials (Later), video textures and worker geometry (v0.3), see above.
- Multi-file `.gltf` (with external `.bin`/textures) is refused with a hint to use `.glb`.
- SVG gradients and patterns import as a flat colour (the first stop is not used yet: the
  path's fill colour falls back to white).
- No on-canvas helpers for lights yet (they are edited numerically in Scene › Lights).

**Known issues**

- Bloom and depth of field spread over a fixed fraction of the _tile_: exports larger than
  the GPU's render-buffer limit (tiled) can show slightly different glow near tile edges.
  Exports up to the GPU limit (16K on most desktop GPUs) render in one tile.
- The reflective floor mirrors with a planar reflection: very rough settings blur through
  mip levels and can look blocky at extreme blur values.
- Software WebGL (CI) produced NaN depth on some torus fragments in the contact-shadow pass;
  the shaders now discard them, but the root cause was not isolated.

### v0.1 — 2026-11-23

**Works**

- Studio runs locally (`pnpm dev`) and as a static build; starter scene renders chrome type
  with an HDRI and contact shadow.
- Type tool end to end: 16 bundled families, Google Fonts catalogue (downloaded into the
  project), font import, kerning (including GPOS extension lookups) and ligatures,
  bevels, bend/twist/wave without cracks.
- Materials, lighting, backgrounds, formats, camera focal length, tone mapping.
- Export verified at 2× and 4× (tiled 4320 × 4320) with alpha, no seams, editor gizmos hidden.
- Autosave, reload, project list with thumbnails, `.galbe` round trip, drag & drop.
- 98 unit tests (core, engine, exporters, studio logic) and 3 Playwright smoke tests.

**Missing / deferred**

- Additional lights exist in the schema and engine but have no UI yet (v0.2).
- Group nodes exist in the schema; there is no grouping UI yet.
- High-resolution HDRIs (bundled ones are 1K; reflections soften in very large exports).

**Known issues**

- Deformations are rebuilt on the CPU: on long texts (30+ glyphs) dragging a deform
  slider costs ~100 ms per step (a Worker/GPU path is planned).
- Only tested in Chromium (headless, software WebGL). Firefox and Safari are untested, and
  the 60 fps target has not been measured on real Apple hardware yet.
- WOFF2 font import is not supported (TTF, OTF and WOFF are).
- Clear glass over a plain dark background looks dark (physically correct): use an HDRI
  background, a lighter colour or tinted glass.
- One JavaScript bundle (~474 kB gzipped); code splitting comes with the next tools.
