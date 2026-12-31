# @pixelrpg/gjs

GTK4/libadwaita widgets for the PixelRPG map editor. Hosts the [`@pixelrpg/engine`](../engine) inside a GTK widget alongside the editor's UI panels (tileset selector, layers, tools).

Also provides a Gdk-side preview pipeline (`Sprite`, `SpriteSheet`, `ImageTexture`) for rendering sprites in plain GTK widgets via the Gsk snapshot API — distinct from Excalibur's canvas pipeline, both coexist.

## Exports

- `widgets/engine` — GTK widget that hosts the engine's `<canvas>` and forwards GTK pointer events
- `widgets/map-editor` — `MapEditorPanel`, `LayerSelector`, `TilesetSelector`
- `widgets/sprite` — `SpriteWidget`, `SpriteSheetWidget` (Gdk-rendered)
- `sprite/` — preview-pipeline primitives: `Sprite`, `SpriteSheet`, `ImageTexture`
- `*.story.ts` — Storybook stories alongside the widgets, auto-discovered and launched via `gjsify storybook`

## Usage

```typescript
import { Engine, MapEditorPanel } from '@pixelrpg/gjs'

const window = new Adw.ApplicationWindow({ application })
const engine = new Engine()
const editor = new MapEditorPanel({ engine })
window.set_content(editor)
```

CSS: import `@pixelrpg/gjs/index.css` from your application's stylesheet. Lowering of CSS Nesting (`&:hover`) for the GTK CSS parser is handled by gjsify's CSS plugin at build time.

Icons: `data/icons` holds the symbolic icons that a package names and GTK does not bring. An application has to give them to its icon theme: the maker through its resource (`org.pixelrpg.maker.data.gresource.xml`), the storybook through `src/own-icons.story.ts`.

## Build

```bash
gjsify workspace @pixelrpg/gjs build
gjsify workspace @pixelrpg/gjs check
```

## Related

- [`@pixelrpg/engine`](../engine) — the engine being hosted
- [`@gjsify/storybook`](https://www.npmjs.com/package/@gjsify/storybook) — GTK storybook framework used by this package's `.story.ts` files
