# Credits

This is a **non-commercial, educational fan project** (see [LICENSE.md](LICENSE.md)).
It exists to exercise and showcase the PixelRPG engine + editor — not to be
distributed as a game.

## Source material & inspiration

- **The Legend of Zelda™: Ocarina of Time** — original game, characters,
  locations and all related trademarks are the property of **Nintendo**.
  This project is unofficial and is **not affiliated with or endorsed by
  Nintendo** in any way.

## Ported assets & maps

- **Kokiri Forest map** — ported from the Tiled map in
  [Colbydude/OoT2DUnity](https://github.com/Colbydude/OoT2DUnity)
  (`Assets/Tiled/Maps/Kokiri Forest.tmx`), a fan remake of Ocarina of Time
  in Unity by **Colbydude**. Thank you for the meticulously rebuilt map!
- **Link character graphics** — from **OoT 2D 2014** (v.15.2) by the
  [oot-2d.com](http://www.oot-2d.com/) team (`Graphics/Link.png`),
  recomposed onto a uniform sprite grid for the PixelRPG sprite-set format.
- **Tree-house interior tileset** — from **OoT2D: Full Steam Ahead**
  (`oot2d_fsa`, `graphics/finalized/tileset_kokiri_forest_interior.png`,
  authored by **xfixium** and the oot2d_fsa contributors); the room layout
  follows the FSA project's own `links_house` reference screenshot
  (`graphics/screens/kokiri_inside_sample_01.png`), rebuilt with the
  finalized graphics via `tools/build-tree-house.py`.
- **Plum, Corn and Beetle figures** (`spritesets/plum.png`, `corn.png`,
  `beetle.png`) — our own drawings, CC0, made by `scripts/draw-figures.py`
  in the map-editor repository.
- **Merchant, Granny and Child figures** (`spritesets/people-merchant.png`,
  `people-granny.png`, `people-child.png`) — our own drawings, CC0, made by
  the same script.
- The original pixel art in these projects derives from Nintendo's
  *The Legend of Zelda* games; see the Nintendo notice above.

## Engine & editor

- Built with [PixelRPG](https://github.com/PixelRPG/map-editor) —
  Excalibur.js running natively on GJS/GTK4 via
  [gjsify](https://github.com/gjsify/gjsify).

## How to credit additions

When you port further assets or maps into this game, add an entry here
**in the same commit** — source project, author, link, and which files
were derived from it.

### Sounds

All sounds are the engine's built-in starter bank (CC0, converted to mono
OGG; nothing else changed). Credit is optional for CC0 and given anyway.

- **Impact Sounds** by Kenney — footstep, bump, hurt. CC0.
  [kenney.nl/assets/impact-sounds](https://kenney.nl/assets/impact-sounds)
- **RPG Audio** by Kenney — door, chest, pick up. CC0.
  [kenney.nl/assets/rpg-audio](https://kenney.nl/assets/rpg-audio)
- **Interface Sounds** by Kenney — confirm, cancel. CC0.
  [kenney.nl/assets/interface-sounds](https://kenney.nl/assets/interface-sounds)
- **Forest Ambience** by TinyWorlds (Ludum Dare 29 entry) — the forest
  ambience under the maps. CC0.
  [opengameart.org/content/forest-ambience](https://opengameart.org/content/forest-ambience)
