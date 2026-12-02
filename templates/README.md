# Galbe templates

Twelve original starting points, written as code (`src/definitions.ts`) and shipped as
`.galbe` files with a gallery index (`index.json`) and preview images (`previews/`). The
studio copies this folder into its build and opens a template as a new project.

```bash
pnpm --filter @galbe/templates generate    # writes <id>.galbe and index.json
pnpm --filter @galbe/player build
pnpm --filter @galbe/templates previews    # renders previews/<id>.jpg with the player
```

Ids are seeded per template, so generating twice gives identical files; `pnpm test` fails
if a committed file no longer matches its definition. Templates use builtin fonts, HDRIs and
matcaps only (see [ASSETS.md](../ASSETS.md)); their designs and copy are original. See
[CONTRIBUTING.md](../CONTRIBUTING.md#add-a-template) to add one.
